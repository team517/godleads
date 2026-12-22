// Google Calendar (07-12-2026). Se conecta con «Iniciar sesión con Google»: por Unipile (su acceso de
// Google ya verificado, sin crear claves en Google Cloud) o, si algún día se ponen GOOGLE_CLIENT_ID /
// GOOGLE_CLIENT_SECRET, con el acceso propio. La dirección secreta iCal antigua se sigue leyendo si
// alguien la tenía. En las reuniones que organiza el usuario con gente de fuera:
//   · si el invitado no ha aceptado la invitación → le escribe pidiéndole que la acepte;
//   · si ya la ha aceptado → le da las gracias y le recuerda el día y la hora.
// Acciones: status / connect_url (oauth_url) / settings / disconnect / meetings / sync / send / skip. GET con ?code=…
// es la vuelta de Google; GET con ?account_id=… la de Unipile. El cron (cada 10 min) hace el repaso de todos. Los tokens y la dirección
// secreta NUNCA vuelven al navegador ni van a los registros.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.2";
import { cronOrServiceAuthorised, userFromRequest, unauthorized } from "../_shared/cron-auth.ts";
import { sendSmtpReply } from "../_shared/smtp.ts";
import { signOauthState, verifyOauthState } from "../_shared/signed-state.ts";
import { unipile, UnipileError, type UnipileConfig } from "../_shared/unipile.ts";
import {
  bodyHtml, calendarFromApi, calendarFromUnipile, DEFAULT_STEPS, DEFAULT_TEMPLATES, emailFromIdToken, extraVars, fillTemplate, MAIL_KINDS,
  bookingSource, cleanFlow, cleanStages, defaultFlow, defaultNoShowFlow, DEFAULT_FUNNEL_STAGES, funnelPlace, nextNoShowStep, reachedIndex, type FunnelStage, flowMarks, flowProgress, flowStateOf, nextFlowStep, type FlowState, type FlowStep,
  manualKinds, meetingsFrom, nextMail, parseIcs, SENT_COL, unipileAccountEmail, whenForGuest, whenParts, whenWord, withoutGuests,
  type IcsCalendar, type MailKind, type MeetingRow, type Steps, type TemplateKey,
} from "../_shared/gcal.ts";
import { tzCity } from "../_shared/booking.ts";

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

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const CLIENT_ID = Deno.env.get("GOOGLE_CLIENT_ID") ?? "";
const CLIENT_SECRET = Deno.env.get("GOOGLE_CLIENT_SECRET") ?? "";
const REDIRECT_URI = `${SUPABASE_URL}/functions/v1/google-calendar`;
// Firma propia de Calendar (distinta de la de Google Forms): un «state» de una no vale para la otra.
const STATE_SECRET = `gcal:${Deno.env.get("OAUTH_STATE_SECRET") || SERVICE_ROLE}`;
const SCOPES = "openid email https://www.googleapis.com/auth/calendar.events.readonly";
const APP_URL = "https://www.funnyleads.com";
const RECONNECT = "Google ha retirado el permiso. Pulsa «Iniciar sesión con Google» otra vez.";

type Conn = {
  user_id: string; ics_url: string | null; auth_type: string; google_email: string | null; refresh_token: string | null;
  access_token: string | null; token_expiry: string | null; unipile_account_id: string | null; unipile_calendar_id: string | null; calendar_name: string | null; calendar_email: string | null; timezone: string | null;
  mailbox_id: string | null; auto_send: boolean; last_sync_at: string | null; last_error: string | null;
  steps: Partial<Steps> | null; pending_flow: unknown;
  funnel_stages: unknown; noshow_flow: unknown; noshow_auto: boolean; rebook_url: string | null;
} & Partial<Record<TemplateKey, string | null>>;
/** Flujo para los que no aceptan: el que haya guardado el dueño o el de siempre (con sus textos). */
const flowOf = (c: Conn): FlowStep[] => (c.pending_flow ? cleanFlow(c.pending_flow).steps : null) || defaultFlow(c);
const PENDING = new Set(["NEEDS-ACTION", "TENTATIVE"]);
const stagesOf = (c: Conn): FunnelStage[] => (c.funnel_stages ? cleanStages(c.funnel_stages).stages : null) || DEFAULT_FUNNEL_STAGES;
const noshowFlowOf = (c: Conn): FlowStep[] => (c.noshow_flow ? cleanFlow(c.noshow_flow).steps : null) || defaultNoShowFlow();
/** Página de reservas de Calendly si está conectado (último recurso para volver a agendar). */
async function calendlyUrl(admin: Admin, userId: string): Promise<string | null> {
  const { data } = await admin.from("calendly_connections").select("scheduling_url").eq("user_id", userId).maybeSingle();
  return (data as { scheduling_url: string | null } | null)?.scheduling_url || null;
}
/** Enlace para volver a agendar: el que venía en el evento, el puesto a mano o el de Calendly. */
const rebookFor = (m: { booking_url: string | null }, conn: Conn, cal: string | null) => m.booking_url || conn.rebook_url || cal || null;
const stepsOf = (c: Conn): Steps => ({ ...DEFAULT_STEPS, ...(c.steps || {}) });
const TEMPLATE_KEYS = Object.keys(DEFAULT_TEMPLATES) as TemplateKey[];
type Mailbox = { id: string; email: string; first_name: string | null; last_name: string | null; smtp_host: string; smtp_port: number; smtp_username: string; smtp_password: string; signature_html: string | null; status: string };
type Meeting = MeetingRow & {
  id: string; user_id: string; skip: boolean; ask_sent_at: string | null; thanks_sent_at: string | null;
  nudge_sent_at: string | null; r1d_sent_at: string | null; r30_sent_at: string | null;
  sending_at: string | null; last_error: string | null; error_at: string | null; flow_state: FlowState | null;
  booking_url: string | null; attendee_timezone?: string | null; outcome: string | null; outcome_at: string | null; noshow_state: FlowState | null;
};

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

/** Token de acceso vigente (lo renueva con el de refresco si ha caducado). */
async function accessToken(admin: Admin, conn: Conn): Promise<string> {
  if (conn.access_token && conn.token_expiry && Date.parse(conn.token_expiry) - Date.now() > 120_000) return conn.access_token;
  if (!conn.refresh_token) throw new Error(RECONNECT);
  if (!CLIENT_ID || !CLIENT_SECRET) throw new Error("Falta configurar el acceso a Google en el servidor.");
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET, refresh_token: conn.refresh_token, grant_type: "refresh_token" }),
  });
  const tok = await r.json().catch(() => ({}));
  if (!r.ok || !tok.access_token) {
    if (tok.error === "invalid_grant" || tok.error === "unauthorized_client") throw new Error(RECONNECT);
    throw new Error(`Google no ha renovado el acceso ahora mismo (${tok.error || r.status}).`);
  }
  const expiry = new Date(Date.now() + (Number(tok.expires_in) || 3600) * 1000).toISOString();
  await admin.from("gcal_connections").update({ access_token: tok.access_token, token_expiry: expiry }).eq("user_id", conn.user_id);
  conn.access_token = tok.access_token; conn.token_expiry = expiry;
  return tok.access_token;
}

/** Eventos de los próximos 60 días del calendario principal, por la API de Google. */
async function fetchApiCalendar(admin: Admin, conn: Conn): Promise<IcsCalendar> {
  const token = await accessToken(admin, conn);
  const pages: any[] = [];
  let pageToken = "";
  for (let i = 0; i < 10; i++) {
    const u = new URL("https://www.googleapis.com/calendar/v3/calendars/primary/events");
    u.searchParams.set("timeMin", new Date().toISOString());
    u.searchParams.set("timeMax", new Date(Date.now() + 61 * 86_400_000).toISOString());
    u.searchParams.set("singleEvents", "true");
    u.searchParams.set("orderBy", "startTime");
    u.searchParams.set("maxResults", "250");
    if (pageToken) u.searchParams.set("pageToken", pageToken);
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 20_000);
    let r: Response;
    try { r = await fetch(u, { headers: { Authorization: `Bearer ${token}` }, signal: ctrl.signal }); }
    catch (e) { throw new Error((e as Error).name === "AbortError" ? "Google Calendar ha tardado demasiado en contestar." : "No se ha podido hablar con Google Calendar."); }
    finally { clearTimeout(t); }
    if (r.status === 401 || r.status === 403) throw new Error(RECONNECT);
    if (!r.ok) throw new Error(`Google Calendar no responde ahora mismo (${r.status}).`);
    const page = await r.json();
    pages.push(page);
    pageToken = page.nextPageToken || "";
    if (!pageToken) break;
  }
  return calendarFromApi(pages);
}

/** Clave de Unipile (la misma que usa LinkedIn; la pone el dueño en LinkedIn › Configuración). */
async function unipileCfg(admin: Admin): Promise<UnipileConfig | null> {
  const { data } = await admin.from("linkedin_platform").select("api_key").eq("id", true).maybeSingle();
  const key = (data as { api_key: string | null } | null)?.api_key;
  return key ? { apiKey: key } : null;
}

type UpCalendar = { id: string; name?: string; is_default?: boolean; is_owned_by_user?: boolean; timezone?: string };
async function unipileCalendars(cfg: UnipileConfig, accountId: string): Promise<UpCalendar[]> {
  const r = await unipile<{ data?: UpCalendar[] }>(cfg, "GET", `/${encodeURIComponent(accountId)}/calendars`, { query: { limit: 50 } });
  return r?.data || [];
}
const mainCalendar = (cals: UpCalendar[]) => cals.find((c) => c.is_default) || cals.find((c) => c.is_owned_by_user) || cals[0] || null;

/** Eventos de los próximos 60 días del calendario principal, por Unipile. */
async function fetchUnipileCalendar(admin: Admin, conn: Conn): Promise<IcsCalendar & { self: string[] }> {
  const cfg = await unipileCfg(admin);
  if (!cfg || !conn.unipile_account_id) throw new Error(RECONNECT);
  try {
    let calId = conn.unipile_calendar_id, tz = conn.timezone;
    if (!calId) {
      const main = mainCalendar(await unipileCalendars(cfg, conn.unipile_account_id));
      if (!main) throw new Error("No se encuentra ningún calendario en esa cuenta de Google.");
      calId = main.id; tz = main.timezone || tz;
      await admin.from("gcal_connections").update({ unipile_calendar_id: calId, timezone: tz }).eq("user_id", conn.user_id);
    }
    const events: any[] = [];
    let cursor = "";
    for (let i = 0; i < 20; i++) {
      const r = await unipile<{ data?: any[]; next_cursor?: string | null }>(cfg, "GET",
        `/${encodeURIComponent(conn.unipile_account_id)}/calendars/${encodeURIComponent(calId)}/events`, {
          query: { start: new Date().toISOString(), end: new Date(Date.now() + 61 * 86_400_000).toISOString(), limit: 50, cursor: cursor || undefined },
        });
      events.push(...(r?.data || []));
      cursor = r?.next_cursor || "";
      if (!cursor || !(r?.data || []).length) break;
    }
    return calendarFromUnipile(events, tz);
  } catch (e) {
    if (e instanceof UnipileError && (e.status === 401 || e.status === 404)) throw new Error(RECONNECT);
    if (e instanceof UnipileError) throw new Error(`Google Calendar no responde ahora mismo (${e.status || "red"}).`);
    throw e;
  }
}

/** Correos «míos»: el del usuario, sus buzones y el del calendario. */
async function ownEmails(admin: Admin, conn: Conn, userEmail: string | null): Promise<{ own: Set<string>; boxes: Mailbox[]; team: string[] }> {
  const [{ data }, { data: cals }] = await Promise.all([
    admin.from("email_accounts")
      .select("id, email, first_name, last_name, smtp_host, smtp_port, smtp_username, smtp_password, signature_html, status").eq("user_id", conn.user_id),
    // El equipo de Reuniones: a un compañero invitado no se le hace seguimiento. Aparte de los míos, porque las
    // reuniones que organiza él con sus clientes no son mías.
    admin.from("booking_calendars").select("account_email").eq("user_id", conn.user_id),
  ]);
  const boxes = (data || []) as Mailbox[];
  const own = new Set<string>(boxes.map((b) => b.email.toLowerCase()));
  for (const e of [userEmail, conn.calendar_email, conn.calendar_name, conn.google_email]) if (e && e.includes("@")) own.add(e.toLowerCase());
  return { own, boxes, team: ((cals || []) as { account_email: string | null }[]).flatMap((c) => (c.account_email ? [c.account_email.toLowerCase()] : [])) };
}

/** Lee el calendario y pone al día la tabla de reuniones. Devuelve cuántas hay. */
async function syncUser(admin: Admin, conn: Conn, userEmail: string | null): Promise<{ meetings: number; boxes: Mailbox[] }> {
  const readAt = Date.now();
  const cal: IcsCalendar & { self?: string[] } = conn.auth_type === "unipile" ? await fetchUnipileCalendar(admin, conn)
    : conn.auth_type === "oauth" ? await fetchApiCalendar(admin, conn)
    : conn.ics_url ? parseIcs(await fetchIcs(conn.ics_url)) : (() => { throw new Error(RECONNECT); })();
  const { own, boxes, team } = await ownEmails(admin, conn, userEmail);
  for (const e of cal.self || []) own.add(e);
  // A quien invitó la persona que reservó no se le hace seguimiento: la reunión es de quien la pidió.
  const { data: booked } = await admin.from("bookings").select("event_uid, guests").eq("user_id", conn.user_id).eq("status", "confirmed").gt("start_at", new Date().toISOString());
  const rows = withoutGuests(meetingsFrom(cal, own, undefined, undefined, team), booked || []);
  const nowIso = new Date().toISOString();
  const { data: prevData } = await admin.from("gcal_meetings").select("id, event_uid, attendee_email, start_at, created_at, booking_id")
    .eq("user_id", conn.user_id).gte("start_at", new Date(Date.now() - 86_400_000).toISOString());
  const prev = new Map(((prevData || []) as { id: string; event_uid: string; attendee_email: string; start_at: string; created_at: string; booking_id: string | null }[]).map((p) => [`${p.event_uid}|${p.attendee_email}`, p]));
  const seen = new Set<string>();
  for (const r of rows) {
    const key = `${r.event_uid}|${r.attendee_email}`;
    seen.add(key);
    const p = prev.get(key);
    const patch: Record<string, unknown> = { ...r, user_id: conn.user_id, seen_at: nowIso, updated_at: nowIso };
    // Unipile no devuelve el nombre del invitado: no se borra el que dejó al reservar.
    if (!r.attendee_name) delete patch.attendee_name;
    // Si la reunión cambia de hora, se vuelve a empezar: nueva confirmación y nuevas gracias.
    if (p && Math.abs(Date.parse(p.start_at) - Date.parse(r.start_at)) > 60_000) { for (const k of MAIL_KINDS) patch[SENT_COL[k]] = null; patch.flow_state = {}; patch.outcome = null; patch.outcome_at = null; patch.noshow_state = {}; patch.last_error = null; patch.error_at = null; }
    await admin.from("gcal_meetings").upsert(patch, { onConflict: "user_id,event_uid,attendee_email" });
  }
  // Las que ya no están en el calendario (borradas o ya sin ese invitado): quedan como canceladas.
  // Las de Reuniones no: pueden estar en el calendario de otra persona y las pone al día la función `booking`.
  const gone = [...prev.entries()].filter(([k, p]) => !seen.has(k) && !p.booking_id && Date.parse(p.created_at) < readAt).map(([, p]) => p.id);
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

type Send = { kind: MailKind } | { step: FlowStep; skip: string[]; flow: FlowStep[]; noshow?: boolean; agenda?: string | null };
async function sendOne(admin: Admin, conn: Conn, boxes: Mailbox[], m: Meeting, what: Send, manual = false): Promise<{ ok: boolean; error?: string }> {
  // Se reserva antes de enviar: dos repasos a la vez nunca mandan el mismo correo dos veces (a mano sí se
  // puede repetir uno ya enviado).
  const step = "step" in what ? what.step : null;
  const kind = "kind" in what ? what.kind : null;
  const stale = new Date(Date.now() - 10 * 60_000).toISOString();
  let claim = admin.from("gcal_meetings").update({ sending_at: new Date().toISOString() }).eq("id", m.id).or(`sending_at.is.null,sending_at.lt.${stale}`);
  if (!manual && kind) claim = claim.is(SENT_COL[kind], null);
  const noshow = "step" in what && !!what.noshow;
  const stateCol = noshow ? "noshow_state" : "flow_state";
  const { data: claimed } = await claim.select("id, flow_state, noshow_state");
  if (!claimed?.length) return { ok: false, error: "ya en curso" };
  // Paso de un flujo: con la fila ya reservada se mira si ese paso salió entre tanto.
  const fresh = claimed[0] as { flow_state: FlowState | null; noshow_state: FlowState | null };
  if (step && !manual && fresh[stateCol]?.[step.id]) {
    await admin.from("gcal_meetings").update({ sending_at: null }).eq("id", m.id);
    return { ok: false, error: "ya en curso" };
  }
  if (step) m = { ...m, flow_state: fresh.flow_state, noshow_state: fresh.noshow_state };
  const box = pickMailbox(boxes, conn, m.organizer_email);
  if (!box) {
    const error = "No hay buzón para enviar: conecta el del organizador o elige uno en Configuración › Conexiones.";
    await admin.from("gcal_meetings").update({ sending_at: null, last_error: error, error_at: new Date().toISOString() }).eq("id", m.id);
    return { ok: false, error };
  }
  const tz = conn.timezone || "Europe/Madrid";
  // Quien reservó en /reunion desde otro país lee su hora, no la nuestra.
  const { dia, hora, tz: guestTz } = whenForGuest(m.start_at, tz, m.attendee_timezone, tzCity);
  const v = { nombre: m.attendee_name, dia, hora, titulo: m.summary, cuando: whenWord(m.start_at, guestTz), ...extraVars(m.partstat, m.meeting_url), agenda: ("agenda" in what && what.agenda) || "" };
  const subject = fillTemplate(step ? step.subject : conn[`${kind!}_subject`] || DEFAULT_TEMPLATES[`${kind!}_subject`], v);
  const text = fillTemplate(step ? step.body : conn[`${kind!}_body`] || DEFAULT_TEMPLATES[`${kind!}_body`], v);
  const log = { user_id: conn.user_id, meeting_id: m.id, kind: kind || (noshow ? "noshow" : "flow"), step_id: step?.id || null, step_name: step?.name || null, to_email: m.attendee_email, from_email: box.email, subject, body: text, manual };
  const fromName = [box.first_name, box.last_name].filter(Boolean).join(" ").trim() || null;
  const r = await sendSmtpReply(box.smtp_host, box.smtp_port, box.smtp_username, box.smtp_password, box.email, m.attendee_email, subject, bodyHtml(text, box.signature_html), null, null, fromName);
  const now = new Date().toISOString();
  if (r.ok) {
    const patch: Record<string, unknown> = { sending_at: null, last_error: null, error_at: null, sent_from: box.email, updated_at: now };
    if (kind) patch[SENT_COL[kind]] = now;
    else {
      // El paso queda enviado; los anteriores que no salieron (se juntaron) quedan saltados.
      const st = noshow ? { ...(m.noshow_state || {}) } : flowStateOf(m, (what as { flow: FlowStep[] }).flow);
      for (const id of (what as { skip: string[] }).skip) if (!st[id]) st[id] = { at: now, skipped: true };
      st[step!.id] = { at: now };
      patch[stateCol] = st;
      if (!noshow) for (const c of flowMarks(step!)) patch[c] = now;
    }
    await admin.from("gcal_meetings").update(patch).eq("id", m.id);
    await admin.from("gcal_mail_log").insert({ ...log, ok: true });
  } else {
    await admin.from("gcal_meetings").update({ sending_at: null, last_error: (r.error || "No se pudo enviar").slice(0, 300), error_at: now, updated_at: now }).eq("id", m.id);
    await admin.from("gcal_mail_log").insert({ ...log, ok: false, error: (r.error || "").slice(0, 300) });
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
    // Sin aceptar → su flujo de seguimiento; aceptada → gracias y recordatorios.
    const tz = conn.timezone || "Europe/Madrid";
    let what: Send | null = null;
    if (PENDING.has(m.partstat)) { const f = flowOf(conn); const n = nextFlowStep(m, f, Date.now(), tz); if (n) what = { ...n, flow: f }; }
    else { const k = nextMail(m, Date.now(), stepsOf(conn), tz); if (k) what = { kind: k }; }
    if (!what) continue;
    // Un error de envío se reintenta en la vuelta siguiente, pero no más de una vez por hora.
    if (m.error_at && Date.now() - Date.parse(m.error_at) < 60 * 60_000) continue;
    const r = await sendOne(admin, conn, boxes, m, what);
    if (r.ok) sent++; else if (r.error !== "ya en curso") failed++;
  }
  // No-shows: se les reenvía el enlace para volver a agendar (se para si vuelven a agendar).
  if (conn.noshow_auto !== false) {
    const { data: ns } = await admin.from("gcal_meetings").select("*").eq("user_id", conn.user_id).eq("outcome", "no_show").eq("skip", false)
      .gt("outcome_at", new Date(Date.now() - 30 * 86_400_000).toISOString()).limit(100);
    if (ns?.length) {
      const cal = await calendlyUrl(admin, conn.user_id);
      const flow = noshowFlowOf(conn);
      const tz = conn.timezone || "Europe/Madrid";
      for (const m of ns as Meeting[]) {
        if (Date.now() > deadline || sent + failed >= MAX_MAILS_PER_RUN) break;
        if (await rebookedAfter(admin, conn.user_id, m)) continue;
        const n = nextNoShowStep(m, flow, false, Date.now(), tz);
        if (!n) continue;
        if (m.error_at && Date.now() - Date.parse(m.error_at) < 60 * 60_000) continue;
        const agenda = rebookFor(m, conn, cal);
        if (!agenda) {
          await admin.from("gcal_meetings").update({ last_error: "Sin enlace para volver a agendar: ponlo en Embudo › Ajustes.", error_at: new Date().toISOString() }).eq("id", m.id);
          continue;
        }
        const r = await sendOne(admin, conn, boxes, m, { ...n, flow, noshow: true, agenda });
        if (r.ok) sent++; else if (r.error !== "ya en curso") failed++;
      }
    }
  }
  return { meetings, sent, failed };
}

/** ¿Ha vuelto a agendar después de este no-show? (otra reunión suya, posterior y no cancelada) */
async function rebookedAfter(admin: Admin, userId: string, m: Meeting): Promise<boolean> {
  const { data } = await admin.from("gcal_meetings").select("id").eq("user_id", userId).eq("attendee_email", m.attendee_email)
    .neq("id", m.id).neq("event_status", "cancelled").gt("start_at", m.start_at).limit(1);
  return !!data?.length;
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

/** Vuelta de Unipile (?via=unipile&account_id=acc_…&state=…, o &error_title=… si falla). */
async function unipileCallback(admin: Admin, url: URL): Promise<Response> {
  const back = (ok: boolean, reason = "") =>
    Response.redirect(`${APP_URL}/settings?tab=conexiones&gcal=${ok ? "ok" : "error"}${reason ? `&gcal_reason=${encodeURIComponent(reason)}` : ""}`, 302);
  const accountId = url.searchParams.get("account_id") || "";
  const state = url.searchParams.get("state") || "";
  if (url.searchParams.get("error_title") || url.searchParams.get("error")) return back(false, "cancelado");
  const userId = await verifyOauthState(state, STATE_SECRET);
  if (!userId) return back(false, "caducado");
  if (!/^acc_[\w-]+$/.test(accountId)) return back(false, "enlace");
  const cfg = await unipileCfg(admin);
  if (!cfg) return back(false, "config");
  try {
    const a = await unipile<Record<string, any>>(cfg, "GET", `/accounts/${encodeURIComponent(accountId)}`);
    // Solo una cuenta recién conectada y que no sea ya de otro (nadie se queda el calendario de otro).
    const created = Date.parse(String(a?.created_at || ""));
    if (Number.isFinite(created) && Date.now() - created > 60 * 60_000) return back(false, "enlace");
    const { data: taken } = await admin.from("gcal_connections").select("user_id").eq("unipile_account_id", accountId).neq("user_id", userId).maybeSingle();
    const { data: used } = await admin.from("booking_calendars").select("user_id").eq("account_id", accountId).neq("user_id", userId).limit(1);
    if (taken || used?.length) return back(false, "enlace");
    const cals = await unipileCalendars(cfg, accountId);
    const main = mainCalendar(cals);
    if (!main) return back(false, "permiso");
    const email = unipileAccountEmail(a, cals);
    const { data: prev } = await admin.from("gcal_connections").select("unipile_account_id").eq("user_id", userId).maybeSingle();
    const old = (prev as { unipile_account_id: string | null } | null)?.unipile_account_id;
    const now = new Date().toISOString();
    const { error } = await admin.from("gcal_connections").upsert({
      user_id: userId, auth_type: "unipile", ics_url: null, refresh_token: null, access_token: null, token_expiry: null,
      unipile_account_id: accountId, unipile_calendar_id: main.id, google_email: email, calendar_email: email,
      calendar_name: email || main.name || null, timezone: main.timezone || null, last_error: null, updated_at: now,
    }, { onConflict: "user_id" });
    if (error) return back(false, "guardar");
    // Si antes tenía otra cuenta conectada, esa se quita (no ocupa sitio en Unipile).
    // Si la usa Reuniones: con el mismo correo, la nueva ocupa su sitio; con otro, sigue como un calendario más.
    let keep = false;
    if (old && old !== accountId) {
      const { data: cal } = await admin.from("booking_calendars").select("account_email").eq("account_id", old).limit(1);
      if (cal?.length && cal[0].account_email === email) {
        await admin.from("booking_calendars").update({ account_id: accountId, last_error: null }).eq("account_id", old);
        await admin.from("bookings").update({ account_id: accountId }).eq("account_id", old);
      } else keep = !!cal?.length;
    }
    if (old && old !== accountId && !keep) { try { await unipile(cfg, "DELETE", `/accounts/${encodeURIComponent(old)}`); } catch { /* ya no estaba */ } }
    try {
      const { data: fresh } = await admin.from("gcal_connections").select("*").eq("user_id", userId).single();
      const { data: u } = await admin.auth.admin.getUserById(userId);
      await syncUser(admin, fresh as Conn, u?.user?.email || null);
    } catch (e) {
      await admin.from("gcal_connections").update({ last_error: String((e as Error)?.message || e).slice(0, 300) }).eq("user_id", userId);
    }
    return back(true);
  } catch {
    return back(false, "google");
  }
}

/** Vuelta de Google: canjea el código, guarda el acceso y devuelve al usuario a Conexiones. */
async function oauthCallback(admin: Admin, url: URL): Promise<Response> {
  const back = (ok: boolean, reason = "") =>
    Response.redirect(`${APP_URL}/settings?tab=conexiones&gcal=${ok ? "ok" : "error"}${reason ? `&gcal_reason=${encodeURIComponent(reason)}` : ""}`, 302);
  const code = url.searchParams.get("code") || "";
  const state = url.searchParams.get("state") || "";
  if (url.searchParams.get("error")) return back(false, url.searchParams.get("error") === "access_denied" ? "cancelado" : "google");
  if (!code || !state) return back(false, "enlace");
  // El usuario sale del «state» firmado por nosotros (vigente 15 min), nunca de un dato suelto.
  const userId = await verifyOauthState(state, STATE_SECRET);
  if (!userId) return back(false, "caducado");
  if (!CLIENT_ID || !CLIENT_SECRET) return back(false, "config");
  try {
    const r = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ code, client_id: CLIENT_ID, client_secret: CLIENT_SECRET, redirect_uri: REDIRECT_URI, grant_type: "authorization_code" }),
    });
    const tok = await r.json().catch(() => ({}));
    if (!r.ok || !tok.access_token) return back(false, "google");
    if (!String(tok.scope || "").includes("calendar.events.readonly") && !String(tok.scope || "").includes("auth/calendar")) return back(false, "permiso");
    const { data: prev } = await admin.from("gcal_connections").select("refresh_token").eq("user_id", userId).maybeSingle();
    const refresh = tok.refresh_token || (prev as { refresh_token: string | null } | null)?.refresh_token || null;
    if (!refresh) return back(false, "permiso");
    const email = emailFromIdToken(tok.id_token);
    const now = new Date().toISOString();
    const { error } = await admin.from("gcal_connections").upsert({
      user_id: userId, auth_type: "oauth", ics_url: null, google_email: email, calendar_email: email, calendar_name: email,
      refresh_token: refresh, access_token: tok.access_token,
      token_expiry: new Date(Date.now() + (Number(tok.expires_in) || 3600) * 1000).toISOString(),
      last_error: null, updated_at: now,
    }, { onConflict: "user_id" });
    if (error) return back(false, "guardar");
    // Primera lectura ya (sin enviar nada: eso lo hace el repaso de cada 10 minutos).
    try {
      const { data: fresh } = await admin.from("gcal_connections").select("*").eq("user_id", userId).single();
      const { data: u } = await admin.auth.admin.getUserById(userId);
      await syncUser(admin, fresh as Conn, u?.user?.email || null);
    } catch (e) {
      await admin.from("gcal_connections").update({ last_error: String((e as Error)?.message || e).slice(0, 300) }).eq("user_id", userId);
    }
    return back(true);
  } catch {
    return back(false, "google");
  }
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });
  if (req.method === "GET") {
    const u = new URL(req.url);
    const viaUnipile = !u.searchParams.has("code") && (u.searchParams.has("via") || u.searchParams.has("account_id") || u.searchParams.has("error_title"));
    return viaUnipile ? await unipileCallback(admin, u) : await oauthCallback(admin, u);
  }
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
        connected: true, calendar: c.google_email || c.calendar_email || c.calendar_name, auth_type: c.auth_type, timezone: c.timezone, mailbox_id: c.mailbox_id, auto_send: c.auto_send,
        templates: Object.fromEntries(TEMPLATE_KEYS.map((k) => [k, c[k] || DEFAULT_TEMPLATES[k]])),
        steps: stepsOf(c),
        flow: flowOf(c), flow_custom: !!c.pending_flow, flow_default: defaultFlow(c),
        funnel_stages: stagesOf(c), noshow_flow: noshowFlowOf(c), noshow_custom: !!c.noshow_flow, noshow_auto: c.noshow_auto !== false, rebook_url: c.rebook_url,
        last_sync_at: c.last_sync_at, last_error: c.last_error,
        mailboxes: ((boxes || []) as { id: string; email: string; status: string }[]).filter((b) => b.status === "connected").map((b) => ({ id: b.id, email: b.email })),
      };
    };

    const ownOauth = !!(CLIENT_ID && CLIENT_SECRET);
    const up = ownOauth ? null : await unipileCfg(admin);
    const oauthReady = ownOauth || !!up;
    if (action === "status") return json(conn ? { ...(await publicInfo(conn)), oauth_ready: oauthReady } : { connected: false, oauth_ready: oauthReady });

    if ((action === "connect_url" || action === "oauth_url") && !ownOauth) {
      if (!up) return json({ error: "La conexión con Google aún no está configurada en el servidor.", code: "no_google_client" }, 400);
      try {
        const r = await unipile<{ link?: string; url?: string }>(up, "POST", "/auth/link", {
          json: {
            // Directo a Google (sin elegir proveedor) y SOLO el calendario: sin esto Unipile pide también
            // leer y enviar Gmail (comprobado en vivo el 07-12-2026).
            providers: ["google"],
            config: { google: { oauth_scope: ["https://www.googleapis.com/auth/calendar", "https://www.googleapis.com/auth/calendar.events"] } },
            redirect_uri: `${REDIRECT_URI}?via=unipile`,
            expires_on: new Date(Date.now() + 15 * 60_000).toISOString(),
            state: await signOauthState(user.id, STATE_SECRET),
          },
        });
        const link = r?.link || r?.url;
        if (!link) return json({ error: "No se ha podido preparar el inicio de sesión. Vuelve a intentarlo." }, 502);
        return json({ url: link });
      } catch (e) {
        return json({ error: "No se ha podido preparar el inicio de sesión con Google ahora mismo. Vuelve a intentarlo en un momento." }, 502);
      }
    }

    if (action === "connect_url" || action === "oauth_url") {
      const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
      u.searchParams.set("client_id", CLIENT_ID);
      u.searchParams.set("redirect_uri", REDIRECT_URI);
      u.searchParams.set("response_type", "code");
      u.searchParams.set("scope", SCOPES);
      u.searchParams.set("access_type", "offline");
      u.searchParams.set("prompt", "consent");
      u.searchParams.set("include_granted_scopes", "true");
      if (user.email) u.searchParams.set("login_hint", user.email);
      u.searchParams.set("state", await signOauthState(user.id, STATE_SECRET));
      return json({ url: u.toString() });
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
      if (body.steps && typeof body.steps === "object") {
        const cur = stepsOf(conn);
        for (const k of Object.keys(DEFAULT_STEPS) as (keyof Steps)[]) if (typeof body.steps[k] === "boolean") cur[k] = body.steps[k];
        patch.steps = cur;
      }
      // Embudo: etapas propias, flujo de no-show, si sale solo y el enlace de reserva por defecto.
      if (body.funnel_stages !== undefined) {
        if (body.funnel_stages === null) patch.funnel_stages = null;
        else { const f = cleanStages(body.funnel_stages); if (f.error) return json({ error: f.error }, 400); patch.funnel_stages = f.stages; }
      }
      if (body.noshow_flow !== undefined) {
        if (body.noshow_flow === null) patch.noshow_flow = null;
        else {
          const f = cleanFlow(body.noshow_flow);
          if (f.error) return json({ error: f.error }, 400);
          if (f.steps!.some((x) => x.anchor === "before")) return json({ error: "En el flujo de no-show los pasos van «después del no-show» o «después del paso anterior»." }, 400);
          patch.noshow_flow = f.steps;
        }
      }
      if (typeof body.noshow_auto === "boolean") patch.noshow_auto = body.noshow_auto;
      if (body.rebook_url !== undefined) {
        const u = String(body.rebook_url || "").trim();
        if (u && !/^https:\/\/\S+$/i.test(u)) return json({ error: "El enlace para agendar tiene que empezar por https://" }, 400);
        patch.rebook_url = u ? u.slice(0, 500) : null;
      }
      // Flujo para los que no aceptan (null = volver al de siempre).
      if (body.flow !== undefined) {
        if (body.flow === null) patch.pending_flow = null;
        else {
          const f = cleanFlow(body.flow);
          if (f.error) return json({ error: f.error }, 400);
          if (!f.steps!.some((x) => x.enabled !== false)) return json({ error: "Deja al menos un paso activado (o apaga «Enviar los correos solo»)." }, 400);
          patch.pending_flow = f.steps;
        }
      }
      for (const k of TEMPLATE_KEYS) {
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
      // Se le devuelve el permiso a Google (si falla, da igual: se borra igualmente).
      let kept = false;
      if (conn.unipile_account_id) {
        // Si la usa Reuniones, allí sigue (con sus citas pendientes) y se quita desde allí.
        const { data: used, error } = await admin.from("booking_calendars").select("id").eq("account_id", conn.unipile_account_id).limit(1);
        kept = !!used?.length || (!!error && error.code !== "42P01" && error.code !== "PGRST205");
        const up = kept ? null : await unipileCfg(admin);
        if (up) { try { await unipile(up, "DELETE", `/accounts/${encodeURIComponent(conn.unipile_account_id)}`); } catch { /* ya no estaba */ } }
      }
      const tok = conn.refresh_token || conn.access_token;
      if (tok) { try { await fetch("https://oauth2.googleapis.com/revoke", { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ token: tok }) }); } catch { /* nada */ } }
      await admin.from("gcal_connections").delete().eq("user_id", user.id);
      return json({ connected: false, kept });
    }

    if (action === "sync") {
      const r = await runUser(admin, conn, user.email, Date.now() + RUN_BUDGET_MS);
      return json({ ok: true, ...r });
    }

    if (action === "meetings") {
      const { data } = await admin.from("gcal_meetings")
        .select("id, event_uid, summary, start_at, end_at, attendee_email, attendee_name, partstat, event_status, skip, ask_sent_at, thanks_sent_at, nudge_sent_at, r1d_sent_at, r30_sent_at, meeting_url, last_error, sent_from, created_on_calendar, flow_state")
        .eq("user_id", user.id).gte("start_at", new Date(Date.now() - 2 * 86_400_000).toISOString()).order("start_at").limit(300);
      const now = Date.now();
      return json({
        auto_send: conn.auto_send, last_sync_at: conn.last_sync_at, last_error: conn.last_error, timezone: conn.timezone,
        steps: stepsOf(conn),
        meetings: ((data || []) as Meeting[]).map((m) => {
          const tz = conn.timezone || "Europe/Madrid";
          if (!PENDING.has(m.partstat) || m.event_status === "cancelled") return { ...m, next: nextMail(m, now, stepsOf(conn), tz), manual: manualKinds(m) };
          const f = flowOf(conn);
          const due = nextFlowStep(m, f, now, tz);
          return {
            ...m, next: null, manual: [], flow: flowProgress(m, f, now, tz), next_step: due ? { id: due.step.id, name: due.step.name } : null,
            manual_steps: f.filter((x) => x.enabled !== false).map((x) => ({ id: x.id, name: x.name })),
          };
        }),
      });
    }

    // Embudo: cada lead (un correo) con sus reuniones, dónde está y cómo va.
    if (action === "funnel") {
      const since = new Date(Date.now() - 120 * 86_400_000).toISOString();
      const { data: rows } = await admin.from("gcal_meetings")
        .select("id, event_uid, summary, start_at, end_at, attendee_email, attendee_name, partstat, event_status, skip, created_on_calendar, outcome, outcome_at, noshow_state, booking_url, meeting_url, ask_sent_at, thanks_sent_at, r1d_sent_at, r30_sent_at, flow_state, last_error")
        .eq("user_id", user.id).gte("start_at", since).order("start_at").limit(2000);
      const { data: manual } = await admin.from("gcal_funnel_leads").select("email, stage, note").eq("user_id", user.id);
      const man = new Map(((manual || []) as { email: string; stage: string | null; note: string | null }[]).map((x) => [x.email, x]));
      const { data: logs } = await admin.from("gcal_mail_log").select("to_email, created_at, kind").eq("user_id", user.id).eq("ok", true).gte("created_at", since).limit(5000);
      const mails = new Map<string, { n: number; last: string }>();
      const mailKinds: Record<string, number> = {};
      for (const l of (logs || []) as { to_email: string; created_at: string; kind: string }[]) {
        mailKinds[l.kind] = (mailKinds[l.kind] || 0) + 1;
        l.to_email = l.to_email.toLowerCase();
        const c = mails.get(l.to_email) || { n: 0, last: l.created_at };
        c.n++; if (l.created_at > c.last) c.last = l.created_at;
        mails.set(l.to_email, c);
      }
      const stages = stagesOf(conn);
      const cal = await calendlyUrl(admin, user.id);
      const nsFlow = noshowFlowOf(conn);
      const now = Date.now();
      const byEmail = new Map<string, Meeting[]>();
      for (const r of (rows || []) as Meeting[]) { const k = r.attendee_email.toLowerCase(); const a = byEmail.get(k) || []; a.push(r); byEmail.set(k, a); }
      const leads = [...byEmail.entries()].map(([email, ms]) => {
        const mm = man.get(email);
        const f = funnelPlace(ms, mm?.stage, stages, now);
        const cur = f.current as Meeting | null;
        const name = [...ms].reverse().find((x) => x.attendee_name)?.attendee_name || null;
        const hadShow = ms.some((x) => x.outcome === "show");
        const ns = f.place === "no_show" && cur ? nextNoShowStep(cur, nsFlow, false, now, conn.timezone || "Europe/Madrid") : null;
        const agenda = cur ? rebookFor(cur, conn, cal) : null;
        return {
          email, name, place: f.place, rebooked: f.rebooked, reached: reachedIndex(f.place, stages, hadShow), manual_stage: mm?.stage || null, note: mm?.note || null,
          mails: mails.get(email)?.n || 0, last_mail_at: mails.get(email)?.last || null,
          agenda, agenda_source: bookingSource(agenda), agenda_from_event: !!cur?.booking_url,
          noshow_sent: cur?.outcome === "no_show" ? Object.entries(cur.noshow_state || {}).filter(([, v]) => !v.skipped).length : 0,
          noshow_next: ns ? ns.step.name : null,
          current: cur ? { id: cur.id, summary: cur.summary, start_at: cur.start_at, end_at: cur.end_at, partstat: cur.partstat, outcome: cur.outcome, meeting_url: cur.meeting_url, last_error: cur.last_error } : null,
          meetings: [...ms].sort((a, b) => Date.parse(b.start_at) - Date.parse(a.start_at)).map((x) => ({ id: x.id, summary: x.summary, start_at: x.start_at, partstat: x.partstat, event_status: x.event_status, outcome: x.outcome })),
        };
      });
      // Correos de no-show enviados (con su texto, para verlos al hacer clic).
      const { data: nsl } = await admin.from("gcal_mail_log").select("id, meeting_id, to_email, step_name, subject, body, ok, error, manual, created_at")
        .eq("user_id", user.id).eq("kind", "noshow").gte("created_at", since).order("created_at", { ascending: false }).limit(200);
      const nameOf = new Map(leads.map((l) => [l.email, l.name]));
      const noshow_mails = ((nsl || []) as { id: number; meeting_id: string | null; to_email: string; step_name: string | null; subject: string | null; body: string | null; ok: boolean; error: string | null; manual: boolean; created_at: string }[])
        .map((x) => ({ ...x, name: nameOf.get(x.to_email.toLowerCase()) || null }));
      return json({ stages, leads, noshow_mails, mail_kinds: mailKinds, noshow_auto: conn.noshow_auto !== false, auto_send: conn.auto_send, rebook_url: conn.rebook_url, calendly_url: cal, timezone: conn.timezone });
    }

    // Show / no-show de una reunión (null = sin marcar).
    if (action === "outcome") {
      const { data: m } = await admin.from("gcal_meetings").select("id, start_at, outcome, booking_id").eq("id", String(body.id || "")).eq("user_id", user.id).maybeSingle();
      if (!m) return json({ error: "Reunión no encontrada." }, 404);
      const o = body.outcome === "show" || body.outcome === "no_show" ? body.outcome : null;
      if (o && Date.parse((m as { start_at: string }).start_at) > Date.now()) return json({ error: "La reunión todavía no ha empezado." }, 400);
      const changed = (m as { outcome: string | null }).outcome !== o;
      await admin.from("gcal_meetings").update({
        outcome: o, outcome_at: o ? new Date().toISOString() : null, ...(changed ? { noshow_state: {}, last_error: null, error_at: null } : {}), updated_at: new Date().toISOString(),
      }).eq("id", (m as { id: string }).id);
      // Si vino de Reuniones, su seguimiento (gracias o proponer otra hora) sale de ahí.
      const bid = (m as { booking_id: string | null }).booking_id;
      if (bid) await admin.from("bookings").update({ outcome: o, outcome_at: o ? new Date().toISOString() : null, updated_at: new Date().toISOString() }).eq("id", bid).eq("user_id", user.id);
      return json({ ok: true, outcome: o });
    }

    // Etapa de un lead a mano (una etapa propia o «lost»; null = la que toque sola).
    if (action === "lead_stage") {
      const email = String(body.email || "").trim().toLowerCase();
      if (!email) return json({ error: "Falta el lead." }, 400);
      const stage = body.stage === null || body.stage === "" ? null : String(body.stage);
      if (stage && stage !== "lost" && !stagesOf(conn).some((x) => x.id === stage)) return json({ error: "Esa etapa no existe." }, 400);
      const note = body.note === undefined ? undefined : String(body.note || "").slice(0, 2000) || null;
      const { data: prev } = await admin.from("gcal_funnel_leads").select("stage, note").eq("user_id", user.id).eq("email", email).maybeSingle();
      await admin.from("gcal_funnel_leads").upsert({
        user_id: user.id, email, stage: body.stage === undefined ? (prev as { stage: string | null } | null)?.stage ?? null : stage,
        note: note === undefined ? (prev as { note: string | null } | null)?.note ?? null : note, updated_at: new Date().toISOString(),
      });
      return json({ ok: true });
    }

    // A mano: un paso del flujo de no-show ahora mismo.
    if (action === "noshow_send") {
      const { data: m } = await admin.from("gcal_meetings").select("*").eq("id", String(body.id || "")).eq("user_id", user.id).maybeSingle();
      if (!m) return json({ error: "Reunión no encontrada." }, 404);
      const mt = m as Meeting;
      if (mt.outcome !== "no_show") return json({ error: "Marca antes la reunión como no-show." }, 400);
      const flow = noshowFlowOf(conn);
      const i = Math.max(0, flow.findIndex((x) => x.id === String(body.step || "")));
      const step = flow[i];
      if (!step) return json({ error: "El flujo de no-show está vacío." }, 400);
      const agenda = rebookFor(mt, conn, await calendlyUrl(admin, user.id));
      if (!agenda) return json({ error: "No sé a qué enlace mandarle para volver a agendar: ponlo en Embudo › Ajustes." }, 400);
      const st = mt.noshow_state || {};
      const skip = flow.slice(0, i).filter((x) => x.enabled !== false && !st[x.id]).map((x) => x.id);
      const { boxes } = await ownEmails(admin, conn, user.email);
      const r = await sendOne(admin, conn, boxes, mt, { step, skip, flow, noshow: true, agenda }, true);
      if (!r.ok) return json({ error: r.error || "No se pudo enviar." }, 502);
      return json({ ok: true, step: step.name });
    }

    // Historial de un invitado: todos los correos que se le han mandado (de esta reunión y de otras).
    if (action === "history") {
      const { data: m } = await admin.from("gcal_meetings").select("*").eq("id", String(body.id || "")).eq("user_id", user.id).maybeSingle();
      if (!m) return json({ error: "Reunión no encontrada." }, 404);
      const mt = m as Meeting;
      const { data: logs } = await admin.from("gcal_mail_log")
        .select("id, meeting_id, kind, step_name, to_email, from_email, subject, body, ok, error, manual, created_at")
        .eq("user_id", user.id).eq("to_email", mt.attendee_email).order("created_at", { ascending: true }).limit(200);
      const ids = [...new Set(((logs || []) as { meeting_id: string | null }[]).map((l) => l.meeting_id).filter(Boolean))] as string[];
      const { data: others } = ids.length ? await admin.from("gcal_meetings").select("id, summary, start_at").in("id", ids) : { data: [] };
      const byId = new Map(((others || []) as { id: string; summary: string | null; start_at: string }[]).map((o) => [o.id, o]));
      const tz = conn.timezone || "Europe/Madrid";
      const items = ((logs || []) as { id: number; meeting_id: string | null; kind: string; step_name: string | null; from_email: string | null; subject: string | null; body: string | null; ok: boolean; error: string | null; manual: boolean; created_at: string }[]).map((l) => {
        const mm = (l.meeting_id && byId.get(l.meeting_id)) || null;
        let text = l.body, approx = false;
        // Los de antes del 09-12-2026 no guardaban el texto: se rehace con la plantilla (aproximado).
        if (!text && (MAIL_KINDS as string[]).includes(l.kind)) {
          const k = l.kind as MailKind;
          const when = whenParts(mm?.start_at || mt.start_at, tz);
          text = fillTemplate(conn[`${k}_body`] || DEFAULT_TEMPLATES[`${k}_body`], { nombre: mt.attendee_name, ...when, titulo: mm?.summary || mt.summary });
          approx = true;
        }
        return {
          id: l.id, at: l.created_at, kind: l.kind, name: l.step_name, from_email: l.from_email, subject: l.subject, body: text, approx,
          ok: l.ok, error: l.error, manual: l.manual, this_meeting: l.meeting_id === mt.id,
          meeting: mm ? { summary: mm.summary, start_at: mm.start_at } : null,
        };
      });
      const pending = PENDING.has(mt.partstat) && mt.event_status !== "cancelled";
      return json({
        attendee: { email: mt.attendee_email, name: mt.attendee_name, partstat: mt.partstat },
        meeting: { summary: mt.summary, start_at: mt.start_at, meeting_url: mt.meeting_url },
        items,
        next: pending && !mt.skip && conn.auto_send ? flowProgress(mt, flowOf(conn), Date.now(), tz).next : null,
      });
    }

    if (action === "send" || action === "skip") {
      const { data: m } = await admin.from("gcal_meetings").select("*").eq("id", String(body.id || "")).eq("user_id", user.id).maybeSingle();
      if (!m) return json({ error: "Reunión no encontrada." }, 404);
      if (action === "skip") {
        await admin.from("gcal_meetings").update({ skip: !!body.skip, updated_at: new Date().toISOString() }).eq("id", (m as Meeting).id);
        return json({ ok: true });
      }
      if (Date.parse((m as Meeting).start_at) < Date.now()) return json({ error: "Esta reunión ya ha empezado." }, 400);
      // A mano, un paso del flujo (a quien no ha aceptado): los anteriores que no salieron quedan saltados.
      if (body.step) {
        if (!PENDING.has((m as Meeting).partstat) || (m as Meeting).event_status === "cancelled") return json({ error: "Esta persona ya ha respondido a la invitación: el flujo de «sin aceptar» ya no se le aplica." }, 400);
        const f = flowOf(conn);
        const i = f.findIndex((x) => x.id === String(body.step) && x.enabled !== false);
        if (i < 0) return json({ error: "Ese paso ya no existe en el flujo." }, 400);
        const st = flowStateOf(m as Meeting, f);
        const skip = f.slice(0, i).filter((x) => x.enabled !== false && !st[x.id]).map((x) => x.id);
        const { boxes } = await ownEmails(admin, conn, user.email);
        const r = await sendOne(admin, conn, boxes, m as Meeting, { step: f[i], skip, flow: f }, true);
        if (!r.ok) return json({ error: r.error || "No se pudo enviar." }, 502);
        return json({ ok: true, step: f[i].name });
      }
      // A mano: el correo que se elija (de los que tienen sentido para su estado), aunque no toque por horario.
      const asked = String(body.kind || "") as MailKind;
      const allowed = manualKinds(m as Meeting);
      const kind = (allowed.includes(asked) ? asked : null) || nextMail({ ...(m as Meeting), skip: false }, Date.now(), stepsOf(conn), conn.timezone || "Europe/Madrid");
      if (!kind) return json({ error: allowed.length ? "Elige qué correo quieres mandarle." : "A esta persona no se le puede escribir (ha rechazado o la reunión está cancelada)." }, 400);
      const { boxes } = await ownEmails(admin, conn, user.email);
      const r = await sendOne(admin, conn, boxes, m as Meeting, { kind }, true);
      if (!r.ok) return json({ error: r.error || "No se pudo enviar." }, 502);
      return json({ ok: true, kind });
    }

    return json({ error: "Acción desconocida." }, 400);
  } catch (e) {
    return json({ error: String((e as Error)?.message || e).slice(0, 300) }, 500);
  }
});
