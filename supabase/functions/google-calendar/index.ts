// Google Calendar (07-12-2026). Conecta el calendario con su «Dirección secreta en formato iCal» (solo
// lectura) y, en las reuniones que organiza el usuario con gente de fuera:
//   · si el invitado no ha aceptado la invitación → le escribe pidiéndole que la acepte;
//   · si ya la ha aceptado → le da las gracias y le recuerda el día y la hora.
// Acciones: status / connect / settings / disconnect / meetings / sync / send / skip. El cron (cada
// 10 min) hace el repaso de todos. La dirección secreta NUNCA vuelve al navegador ni va a los registros.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.2";
import { cronOrServiceAuthorised, userFromRequest, unauthorized } from "../_shared/cron-auth.ts";
import { sendSmtpReply } from "../_shared/smtp.ts";
import {
  bodyHtml, DEFAULT_TEMPLATES, fillTemplate, meetingsFrom, nextMail, normalizeIcsUrl, parseIcs, whenParts,
  type MailKind, type MeetingRow,
} from "../_shared/gcal.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });
// deno-lint-ignore no-explicit-any
type Admin = any;
const RUN_BUDGET_MS = 50_000;
const MAX_MAILS_PER_RUN = 25;          // por usuario y vuelta: un tope por si algo raro
const MAX_ICS_BYTES = 15 * 1024 * 1024;

type Conn = {
  user_id: string; ics_url: string; calendar_name: string | null; calendar_email: string | null; timezone: string | null;
  mailbox_id: string | null; auto_send: boolean; ask_subject: string | null; ask_body: string | null;
  thanks_subject: string | null; thanks_body: string | null; last_sync_at: string | null; last_error: string | null;
};
type Mailbox = { id: string; email: string; first_name: string | null; last_name: string | null; smtp_host: string; smtp_port: number; smtp_username: string; smtp_password: string; signature_html: string | null; status: string };
type Meeting = MeetingRow & { id: string; user_id: string; skip: boolean; ask_sent_at: string | null; thanks_sent_at: string | null; sending_at: string | null; last_error: string | null; error_at: string | null };

async function fetchIcs(url: string): Promise<string> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 20_000);
  try {
    const r = await fetch(url, { signal: ctrl.signal, headers: { accept: "text/calendar" } });
    if (r.status === 404 || r.status === 403 || r.status === 401) throw new Error("Google ya no da acceso con esa dirección secreta (¿la has restablecido?). Vuelve a conectarlo.");
    if (!r.ok) throw new Error(`Google Calendar no responde ahora mismo (${r.status}).`);
    const len = Number(r.headers.get("content-length") || 0);
    if (len > MAX_ICS_BYTES) throw new Error("El calendario es demasiado grande para leerlo.");
    const text = await r.text();
    if (!/BEGIN:VCALENDAR/i.test(text)) throw new Error("Esa dirección no devuelve un calendario. Copia la «Dirección secreta en formato iCal».");
    return text.length > MAX_ICS_BYTES ? text.slice(0, MAX_ICS_BYTES) : text;
  } catch (e) {
    if ((e as Error).name === "AbortError") throw new Error("Google Calendar ha tardado demasiado en contestar.");
    throw e;
  } finally { clearTimeout(t); }
}

/** Correos «míos»: el del usuario, sus buzones y el del calendario. */
async function ownEmails(admin: Admin, conn: Conn, userEmail: string | null): Promise<{ own: Set<string>; boxes: Mailbox[] }> {
  const { data } = await admin.from("email_accounts")
    .select("id, email, first_name, last_name, smtp_host, smtp_port, smtp_username, smtp_password, signature_html, status").eq("user_id", conn.user_id);
  const boxes = (data || []) as Mailbox[];
  const own = new Set<string>(boxes.map((b) => b.email.toLowerCase()));
  for (const e of [userEmail, conn.calendar_email, conn.calendar_name]) if (e && e.includes("@")) own.add(e.toLowerCase());
  return { own, boxes };
}

/** Lee el calendario y pone al día la tabla de reuniones. Devuelve cuántas hay. */
async function syncUser(admin: Admin, conn: Conn, userEmail: string | null): Promise<{ meetings: number; boxes: Mailbox[] }> {
  const cal = parseIcs(await fetchIcs(conn.ics_url));
  const { own, boxes } = await ownEmails(admin, conn, userEmail);
  const rows = meetingsFrom(cal, own);
  const nowIso = new Date().toISOString();
  const { data: prevData } = await admin.from("gcal_meetings").select("id, event_uid, attendee_email, start_at")
    .eq("user_id", conn.user_id).gte("start_at", new Date(Date.now() - 86_400_000).toISOString());
  const prev = new Map(((prevData || []) as { id: string; event_uid: string; attendee_email: string; start_at: string }[]).map((p) => [`${p.event_uid}|${p.attendee_email}`, p]));
  const seen = new Set<string>();
  for (const r of rows) {
    const key = `${r.event_uid}|${r.attendee_email}`;
    seen.add(key);
    const p = prev.get(key);
    const patch: Record<string, unknown> = { ...r, user_id: conn.user_id, seen_at: nowIso, updated_at: nowIso };
    // Si la reunión cambia de hora, se vuelve a empezar: nueva confirmación y nuevas gracias.
    if (p && Math.abs(Date.parse(p.start_at) - Date.parse(r.start_at)) > 60_000) { patch.ask_sent_at = null; patch.thanks_sent_at = null; patch.last_error = null; patch.error_at = null; }
    await admin.from("gcal_meetings").upsert(patch, { onConflict: "user_id,event_uid,attendee_email" });
  }
  // Las que ya no están en el calendario (borradas o ya sin ese invitado): quedan como canceladas.
  const gone = [...prev.entries()].filter(([k]) => !seen.has(k)).map(([, p]) => p.id);
  if (gone.length) await admin.from("gcal_meetings").update({ event_status: "cancelled", updated_at: nowIso }).in("id", gone).gt("start_at", nowIso);
  const patch: Record<string, unknown> = { last_sync_at: nowIso, last_error: null, updated_at: nowIso };
  if (cal.timezone && cal.timezone !== conn.timezone) patch.timezone = cal.timezone;
  await admin.from("gcal_connections").update(patch).eq("user_id", conn.user_id);
  return { meetings: rows.length, boxes };
}

/** Buzón que envía: el del organizador si está conectado; si no, el elegido en la tarjeta. */
function pickMailbox(boxes: Mailbox[], conn: Conn, organizer: string): Mailbox | null {
  const ok = boxes.filter((b) => b.status === "connected");
  return ok.find((b) => b.email.toLowerCase() === organizer) || ok.find((b) => b.id === conn.mailbox_id) || null;
}

async function sendOne(admin: Admin, conn: Conn, boxes: Mailbox[], m: Meeting, kind: MailKind): Promise<{ ok: boolean; error?: string }> {
  // Se reserva antes de enviar: dos repasos a la vez nunca mandan el mismo correo dos veces.
  const col = kind === "ask" ? "ask_sent_at" : "thanks_sent_at";
  const stale = new Date(Date.now() - 10 * 60_000).toISOString();
  const { data: claimed } = await admin.from("gcal_meetings").update({ sending_at: new Date().toISOString() })
    .eq("id", m.id).is(col, null).or(`sending_at.is.null,sending_at.lt.${stale}`).select("id");
  if (!claimed?.length) return { ok: false, error: "ya en curso" };
  const box = pickMailbox(boxes, conn, m.organizer_email);
  if (!box) {
    const error = "No hay buzón para enviar: conecta el del organizador o elige uno en Configuración › Conexiones.";
    await admin.from("gcal_meetings").update({ sending_at: null, last_error: error, error_at: new Date().toISOString() }).eq("id", m.id);
    return { ok: false, error };
  }
  const { dia, hora } = whenParts(m.start_at, conn.timezone || "Europe/Madrid");
  const v = { nombre: m.attendee_name, dia, hora, titulo: m.summary };
  const subject = fillTemplate((kind === "ask" ? conn.ask_subject : conn.thanks_subject) || DEFAULT_TEMPLATES[`${kind}_subject`], v);
  const text = fillTemplate((kind === "ask" ? conn.ask_body : conn.thanks_body) || DEFAULT_TEMPLATES[`${kind}_body`], v);
  const fromName = [box.first_name, box.last_name].filter(Boolean).join(" ").trim() || null;
  const r = await sendSmtpReply(box.smtp_host, box.smtp_port, box.smtp_username, box.smtp_password, box.email, m.attendee_email, subject, bodyHtml(text, box.signature_html), null, null, fromName);
  const now = new Date().toISOString();
  if (r.ok) {
    await admin.from("gcal_meetings").update({ [col]: now, sending_at: null, last_error: null, error_at: null, sent_from: box.email, updated_at: now }).eq("id", m.id);
    await admin.from("gcal_mail_log").insert({ user_id: conn.user_id, meeting_id: m.id, kind, to_email: m.attendee_email, from_email: box.email, subject, ok: true });
  } else {
    await admin.from("gcal_meetings").update({ sending_at: null, last_error: (r.error || "No se pudo enviar").slice(0, 300), error_at: now, updated_at: now }).eq("id", m.id);
    await admin.from("gcal_mail_log").insert({ user_id: conn.user_id, meeting_id: m.id, kind, to_email: m.attendee_email, from_email: box.email, subject, ok: false, error: (r.error || "").slice(0, 300) });
  }
  return r;
}

/** Repaso de un usuario: leer el calendario y mandar lo que toque (si el envío solo está activado). */
async function runUser(admin: Admin, conn: Conn, userEmail: string | null, deadline: number): Promise<{ meetings: number; sent: number; failed: number }> {
  const { meetings, boxes } = await syncUser(admin, conn, userEmail);
  let sent = 0, failed = 0;
  if (!conn.auto_send) return { meetings, sent, failed };
  const { data } = await admin.from("gcal_meetings").select("*").eq("user_id", conn.user_id).eq("event_status", "confirmed")
    .eq("skip", false).gt("start_at", new Date().toISOString()).order("start_at").limit(200);
  for (const m of (data || []) as Meeting[]) {
    if (Date.now() > deadline || sent + failed >= MAX_MAILS_PER_RUN) break;
    const kind = nextMail(m);
    if (!kind) continue;
    // Un error de envío se reintenta en la vuelta siguiente, pero no más de una vez por hora.
    if (m.error_at && Date.now() - Date.parse(m.error_at) < 60 * 60_000) continue;
    const r = await sendOne(admin, conn, boxes, m, kind);
    if (r.ok) sent++; else if (r.error !== "ya en curso") failed++;
  }
  return { meetings, sent, failed };
}

async function runAll(admin: Admin) {
  const deadline = Date.now() + RUN_BUDGET_MS;
  const { data } = await admin.from("gcal_connections").select("*").order("last_sync_at", { ascending: true, nullsFirst: true }).limit(50);
  const out = { users: 0, meetings: 0, sent: 0, failed: 0, errors: 0 };
  for (const conn of (data || []) as Conn[]) {
    if (Date.now() > deadline) break;
    try {
      const { data: u } = await admin.auth.admin.getUserById(conn.user_id);
      const r = await runUser(admin, conn, u?.user?.email || null, deadline);
      out.users++; out.meetings += r.meetings; out.sent += r.sent; out.failed += r.failed;
    } catch (e) {
      out.errors++;
      await admin.from("gcal_connections").update({ last_error: String((e as Error)?.message || e).slice(0, 300), last_sync_at: new Date().toISOString() }).eq("user_id", conn.user_id);
    }
  }
  return out;
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  let body: any = {};
  try { body = await req.json(); } catch { body = {}; }

  if (cronOrServiceAuthorised(req, body)) {
    try { return json({ ok: true, ...(await runAll(admin)) }); } catch (e) { return json({ error: String((e as Error)?.message || e) }, 500); }
  }
  const user = await userFromRequest(req);
  if (!user) return unauthorized(cors);
  const action = String(body.action || "status");

  try {
    const { data: row } = await admin.from("gcal_connections").select("*").eq("user_id", user.id).maybeSingle();
    const conn = row as Conn | null;
    const publicInfo = async (c: Conn) => {
      const { data: boxes } = await admin.from("email_accounts").select("id, email, status").eq("user_id", user.id).order("email").limit(500);
      return {
        connected: true, calendar: c.calendar_name, timezone: c.timezone, mailbox_id: c.mailbox_id, auto_send: c.auto_send,
        templates: {
          ask_subject: c.ask_subject || DEFAULT_TEMPLATES.ask_subject, ask_body: c.ask_body || DEFAULT_TEMPLATES.ask_body,
          thanks_subject: c.thanks_subject || DEFAULT_TEMPLATES.thanks_subject, thanks_body: c.thanks_body || DEFAULT_TEMPLATES.thanks_body,
        },
        last_sync_at: c.last_sync_at, last_error: c.last_error,
        mailboxes: ((boxes || []) as { id: string; email: string; status: string }[]).filter((b) => b.status === "connected").map((b) => ({ id: b.id, email: b.email })),
      };
    };

    if (action === "status") return json(conn ? await publicInfo(conn) : { connected: false });

    if (action === "connect") {
      const url = normalizeIcsUrl(String(body.url || ""));
      if (!url) return json({ error: "Pega la «Dirección secreta en formato iCal» de Google Calendar (empieza por https://calendar.google.com/calendar/ical/ y acaba en basic.ics)." }, 400);
      const cal = parseIcs(await fetchIcs(url));
      const calEmail = cal.name && cal.name.includes("@") ? cal.name.toLowerCase() : decodeURIComponent(url.split("/")[5] || "").toLowerCase();
      const now = new Date().toISOString();
      const { error } = await admin.from("gcal_connections").upsert({
        user_id: user.id, ics_url: url, calendar_name: cal.name, calendar_email: calEmail.includes("@") ? calEmail : null,
        timezone: cal.timezone, last_error: null, updated_at: now,
      }, { onConflict: "user_id" });
      if (error) return json({ error: error.message }, 500);
      const { data: fresh } = await admin.from("gcal_connections").select("*").eq("user_id", user.id).single();
      // Primera lectura ya (sin enviar nada todavía: eso lo hace el repaso).
      try { await syncUser(admin, fresh as Conn, user.email); } catch { /* se verá en last_error */ }
      const { data: again } = await admin.from("gcal_connections").select("*").eq("user_id", user.id).single();
      return json(await publicInfo(again as Conn));
    }

    if (!conn) return json({ error: "Conecta primero tu Google Calendar en Configuración › Conexiones." }, 400);

    if (action === "settings") {
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (typeof body.auto_send === "boolean") patch.auto_send = body.auto_send;
      if (body.mailbox_id !== undefined) {
        const id = body.mailbox_id ? String(body.mailbox_id) : null;
        if (id) {
          const { data: b } = await admin.from("email_accounts").select("id").eq("id", id).eq("user_id", user.id).maybeSingle();
          if (!b) return json({ error: "Ese buzón no es tuyo." }, 400);
        }
        patch.mailbox_id = id;
      }
      for (const k of ["ask_subject", "ask_body", "thanks_subject", "thanks_body"] as const) {
        if (typeof body[k] === "string") {
          const v = body[k].trim().slice(0, k.endsWith("subject") ? 200 : 4000);
          // Igual que la plantilla de siempre (o vacía) → se guarda vacía y se usa la de siempre.
          patch[k] = !v || v === DEFAULT_TEMPLATES[k] ? null : v;
        }
      }
      await admin.from("gcal_connections").update(patch).eq("user_id", user.id);
      const { data: again } = await admin.from("gcal_connections").select("*").eq("user_id", user.id).single();
      return json(await publicInfo(again as Conn));
    }

    if (action === "disconnect") {
      await admin.from("gcal_connections").delete().eq("user_id", user.id);
      return json({ connected: false });
    }

    if (action === "sync") {
      const r = await runUser(admin, conn, user.email, Date.now() + RUN_BUDGET_MS);
      return json({ ok: true, ...r });
    }

    if (action === "meetings") {
      const { data } = await admin.from("gcal_meetings")
        .select("id, event_uid, summary, start_at, end_at, attendee_email, attendee_name, partstat, event_status, skip, ask_sent_at, thanks_sent_at, last_error, sent_from, created_on_calendar")
        .eq("user_id", user.id).gte("start_at", new Date(Date.now() - 2 * 86_400_000).toISOString()).order("start_at").limit(300);
      const now = Date.now();
      return json({
        auto_send: conn.auto_send, last_sync_at: conn.last_sync_at, last_error: conn.last_error, timezone: conn.timezone,
        meetings: ((data || []) as Meeting[]).map((m) => ({ ...m, next: nextMail(m, now) })),
      });
    }

    if (action === "send" || action === "skip") {
      const { data: m } = await admin.from("gcal_meetings").select("*").eq("id", String(body.id || "")).eq("user_id", user.id).maybeSingle();
      if (!m) return json({ error: "Reunión no encontrada." }, 404);
      if (action === "skip") {
        await admin.from("gcal_meetings").update({ skip: !!body.skip, updated_at: new Date().toISOString() }).eq("id", (m as Meeting).id);
        return json({ ok: true });
      }
      const kind = nextMail({ ...(m as Meeting), skip: false });
      if (!kind) return json({ error: "Ahora no toca ningún correo para esta reunión." }, 400);
      const { boxes } = await ownEmails(admin, conn, user.email);
      const r = await sendOne(admin, conn, boxes, m as Meeting, kind);
      if (!r.ok) return json({ error: r.error || "No se pudo enviar." }, 502);
      return json({ ok: true, kind });
    }

    return json({ error: "Acción desconocida." }, 400);
  } catch (e) {
    return json({ error: String((e as Error)?.message || e).slice(0, 300) }, 500);
  }
});
