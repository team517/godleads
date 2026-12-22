// Reservas propias, tipo Calendly (22-12-2026).
//   Pública (sin sesión): info · slots · book · manage · reschedule · cancel. Con la cita ya hecha, quien
//     reservó entra con el código que va en su invitación.
//   Portal (admin): settings · save · preview · host_cancel.
// Al reservar se crea el evento en el Google Calendar del anfitrión (por Unipile, la misma conexión que ya
// lee sus reuniones) con enlace de Meet, y Google manda la invitación. La reunión se apunta además en
// gcal_meetings, así que confirmaciones, recordatorios, embudo y no-shows de Seguimiento funcionan igual que
// con cualquier otra, y en el CRM.
// Regla: si no se puede leer el calendario, NO se ofrecen huecos (mejor ninguno que uno ocupado).
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.2";
import { userFromRequest, unauthorized } from "../_shared/cron-auth.ts";
import { unipile, UnipileError, type UnipileConfig } from "../_shared/unipile.ts";
import { MAIL_KINDS, SENT_COL, type UpEvent } from "../_shared/gcal.ts";
import {
  BOOKING_URL, DEFAULT_PAGE, bothHours, busyFrom, cleanGuest, cleanPage, dayIn, eventTexts, freeSlots, pageUrl, validTz,
  type BookingPage, type Busy, type Guest, type Lang,
} from "../_shared/booking.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });
/** Error con código: la página pública pone el texto en el idioma de quien mira. */
const fail = (code: string, status = 400, error = code) => json({ code, error }, status);
// deno-lint-ignore no-explicit-any
type Admin = any; // eslint-disable-line @typescript-eslint/no-explicit-any

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const DAY = 86_400_000;
const CACHE_MS = 60_000;
const MAX_PER_IP_DAY = 6, MAX_FUTURE_PER_EMAIL = 3, MAX_PER_PAGE_DAY = 60, MAX_MOVES = 6;
const NO_CALENDAR = "Conecta tu Google Calendar para que se creen las reuniones.";
const RECONNECT = "La conexión con Google Calendar se ha caído. Vuelve a conectarla en Seguimiento › Reuniones.";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Conn = { user_id: string; auth_type: string; unipile_account_id: string | null; unipile_calendar_id: string | null; timezone: string | null; calendar_email: string | null; google_email: string | null };
type PageRow = { user_id: string; slug: string; is_main: boolean; active: boolean; config: Record<string, unknown> };
type Booking = {
  id: string; user_id: string; manage_token: string; name: string; email: string; company: string | null; phone: string | null; notes: string | null; timezone: string; lang: Lang;
  start_at: string; end_at: string; status: string; moves: number; calendar_id: string | null; event_id: string | null; event_uid: string | null; meeting_url: string | null;
};
type CalEvent = UpEvent & { id: string; transparency?: string };
class CalendarDown extends Error {}

const pageOf = (r: PageRow): BookingPage => cleanPage({ ...DEFAULT_PAGE, ...(r.config || {}), slug: r.slug, active: r.active }).page || { ...DEFAULT_PAGE, slug: r.slug, active: false };
const enc = encodeURIComponent;

async function findPage(admin: Admin, slug: string): Promise<PageRow | null> {
  const q = admin.from("booking_pages").select("user_id, slug, is_main, active, config");
  const { data, error } = await (slug ? q.eq("slug", slug) : q.eq("is_main", true)).maybeSingle();
  if (error) throw error;
  return (data as PageRow | null) || null;
}

/* ---------- Google Calendar ---------- */

async function calendarOf(admin: Admin, userId: string): Promise<{ cfg: UnipileConfig; conn: Conn; acc: string; calId: string } | null> {
  const [{ data: c }, { data: k }] = await Promise.all([
    admin.from("gcal_connections").select("user_id, auth_type, unipile_account_id, unipile_calendar_id, timezone, calendar_email, google_email").eq("user_id", userId).maybeSingle(),
    admin.from("linkedin_platform").select("api_key").eq("id", true).maybeSingle(),
  ]);
  const conn = c as Conn | null, key = (k as { api_key: string | null } | null)?.api_key;
  // La dirección secreta iCal y el acceso propio de Google son de solo lectura: con ellos no se crean eventos.
  if (!conn || conn.auth_type !== "unipile" || !conn.unipile_account_id || !conn.unipile_calendar_id || !key) return null;
  return { cfg: { apiKey: key }, conn, acc: conn.unipile_account_id, calId: conn.unipile_calendar_id };
}
type Cal = NonNullable<Awaited<ReturnType<typeof calendarOf>>>;
const eventsPath = (cal: Cal, calId = cal.calId) => `/${enc(cal.acc)}/calendars/${enc(calId)}/events`;

async function listEvents(cal: Cal, calId: string, from: number, to: number): Promise<CalEvent[]> {
  const out: CalEvent[] = [];
  let cursor = "";
  for (let i = 0; i < 20; i++) {
    const r = await unipile<{ data?: CalEvent[]; next_cursor?: string | null }>(cal.cfg, "GET", eventsPath(cal, calId), {
      query: { start: new Date(from).toISOString(), end: new Date(to).toISOString(), is_cancelled: false, expand_recurring: true, limit: 250, cursor: cursor || undefined },
    });
    out.push(...(r?.data || []));
    cursor = r?.next_cursor || "";
    if (!cursor || !(r?.data || []).length) return out;
  }
  throw new CalendarDown("demasiados eventos");
}

/** Lo ocupado en todos los calendarios del anfitrión (el principal y los suyos: personal, familia…). */
async function readBusy(cal: Cal, days: number): Promise<Busy[]> {
  const now = Date.now();
  try {
    const r = await unipile<{ data?: { id: string; is_owned_by_user?: boolean; timezone?: string }[] }>(cal.cfg, "GET", `/${enc(cal.acc)}/calendars`, { query: { limit: 50 } });
    const list = (r?.data || []).filter((c) => c.is_owned_by_user || c.id === cal.calId);
    if (!list.some((c) => c.id === cal.calId)) list.push({ id: cal.calId, timezone: cal.conn.timezone || undefined });
    // Margen a los lados: así entran también unas vacaciones que empezaron la semana pasada.
    const all = await Promise.all(list.map(async (c) => busyFrom(await listEvents(cal, c.id, now - 14 * DAY, now + (days + 14) * DAY), c.timezone || cal.conn.timezone)));
    return all.flat();
  } catch (e) {
    console.error("booking: no se puede leer el calendario", e instanceof UnipileError ? e.status : (e as Error).message);
    throw new CalendarDown(e instanceof UnipileError && (e.status === 401 || e.status === 404) ? RECONNECT : "Google Calendar no responde ahora mismo.");
  }
}

async function slotsFor(admin: Admin, userId: string, page: BookingPage, minutes: number, fresh: boolean): Promise<string[]> {
  const cal = await calendarOf(admin, userId);
  if (!cal) throw new CalendarDown(NO_CALENDAR);
  let busy: Busy[] | null = null;
  if (!fresh) {
    const { data } = await admin.from("booking_busy_cache").select("busy, days, at").eq("user_id", userId).maybeSingle();
    if (data && data.days >= page.max_days && Date.now() - Date.parse(data.at) < CACHE_MS) busy = data.busy as Busy[];
  }
  if (!busy) {
    busy = await readBusy(cal, page.max_days);
    await admin.from("booking_busy_cache").upsert({ user_id: userId, busy, days: page.max_days, at: new Date().toISOString() });
  }
  const nowIso = new Date().toISOString();
  const [{ data: holds }, { data: live }] = await Promise.all([
    admin.from("booking_holds").select("start_at, end_at").eq("user_id", userId).gt("expires_at", nowIso),
    admin.from("bookings").select("start_at").eq("user_id", userId).eq("status", "confirmed").gt("start_at", new Date(Date.now() - DAY).toISOString()).limit(1000),
  ]);
  const held = ((holds || []) as { start_at: string; end_at: string }[]).map((h) => ({ start: Date.parse(h.start_at), end: Date.parse(h.end_at) }));
  return freeSlots(page, minutes, [...busy, ...held], Date.now(), ((live || []) as { start_at: string }[]).map((b) => Date.parse(b.start_at)));
}
const forgetBusy = (admin: Admin, userId: string) => admin.from("booking_busy_cache").delete().eq("user_id", userId);

const when = (iso: string) => ({ type: "datetime", date_time: iso, timezone: "UTC" });

/** Crea el evento. Si la red se corta a mitad, mira si llegó a crearse antes de darlo por perdido. */
async function createEvent(cal: Cal, page: BookingPage, g: Guest, start: string, end: string, token: string): Promise<CalEvent> {
  const t = eventTexts(g, page, start, token);
  try {
    return await unipile<CalEvent>(cal.cfg, "POST", eventsPath(cal), {
      json: {
        title: t.title, body: t.body, attendees: [{ email: g.email, type: "required" }], timezone: page.timezone,
        start: when(start), end: when(end), transparency: "opaque", visibility: "public", conference: { provider: "google_meet" }, notify: "all",
      },
    });
  } catch (e) {
    if (e instanceof UnipileError && (e.status === 0 || e.status >= 500)) {
      const found = await listEvents(cal, cal.calId, Date.parse(start) - DAY, Date.parse(end) + DAY).then((l) => l.find((x) => String(x.body || "").includes(token))).catch(() => undefined);
      if (found) return found;
    }
    throw e;
  }
}
/** El enlace de Meet puede tardar un par de segundos en aparecer. */
async function withMeet(cal: Cal, ev: CalEvent): Promise<CalEvent> {
  for (let i = 0; i < 3 && !ev.conference?.url; i++) {
    await new Promise((r) => setTimeout(r, 1200));
    try { ev = await unipile<CalEvent>(cal.cfg, "GET", `${eventsPath(cal)}/${enc(ev.id)}`); } catch { break; }
  }
  return ev;
}

/* ---------- Seguimiento y CRM ---------- */

/** La reunión, tal como la leería el repaso de Google Calendar: así no hay que esperar a que pase. */
async function toFollowup(admin: Admin, cal: Cal, b: Booking, summary: string, moved: boolean) {
  const now = new Date().toISOString();
  const row: Record<string, unknown> = {
    user_id: b.user_id, event_uid: b.event_uid, attendee_email: b.email, attendee_name: b.name, attendee_timezone: b.timezone, partstat: "NEEDS-ACTION",
    start_at: b.start_at, end_at: b.end_at, summary, organizer_email: (cal.conn.calendar_email || cal.conn.google_email || "").toLowerCase(), event_status: "confirmed",
    meeting_url: b.meeting_url, booking_url: BOOKING_URL, seen_at: now, updated_at: now,
  };
  if (moved) { for (const k of MAIL_KINDS) row[SENT_COL[k]] = null; Object.assign(row, { flow_state: {}, noshow_state: {}, outcome: null, outcome_at: null, last_error: null, error_at: null }); }
  else row.created_on_calendar = now;
  const { error } = await admin.from("gcal_meetings").upsert(row, { onConflict: "user_id,event_uid,attendee_email" });
  if (error) console.error("booking: gcal_meetings", error.message);
}

/** Alta o avance en el CRM. No toca a quien ya está más adelante. Si falla, la reserva sigue en pie. */
async function toCrm(admin: Admin, b: Booking, text: string, booked: boolean) {
  try {
    const { data: prev } = await admin.from("crm_contacts").select("id, stage, name, company, phone").eq("user_id", b.user_id).eq("email", b.email).maybeSingle();
    let id = prev?.id as string | undefined;
    const now = new Date().toISOString();
    if (!prev) {
      if (!booked) return;
      const { data, error } = await admin.from("crm_contacts").insert({ user_id: b.user_id, email: b.email, name: b.name, company: b.company, phone: b.phone, stage: "reunion", source: "manual", source_label: "Página de reservas", last_activity_at: now }).select("id").single();
      if (error) throw error;
      id = data.id;
    } else {
      const patch: Record<string, unknown> = { last_activity_at: now };
      if (booked && (prev.stage === "interesado" || prev.stage === "perdido")) patch.stage = "reunion";
      if (!prev.name) patch.name = b.name;
      if (!prev.company && b.company) patch.company = b.company;
      if (!prev.phone && b.phone) patch.phone = b.phone;
      await admin.from("crm_contacts").update(patch).eq("id", id);
    }
    await admin.from("crm_activities").insert({ user_id: b.user_id, contact_id: id, kind: "reunion", text: text.slice(0, 600), meta: { booking_id: b.id, start_at: b.start_at, meeting_url: b.meeting_url } });
  } catch (e) { console.error("booking: crm", (e as Error)?.message || e); }
}

/* ---------- Citas ---------- */

async function ipHash(req: Request): Promise<string | null> {
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
  if (!ip) return null;
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`booking:${SERVICE_ROLE}:${ip}`));
  return [...new Uint8Array(d)].slice(0, 16).map((x) => x.toString(16).padStart(2, "0")).join("");
}

async function byToken(admin: Admin, token: unknown): Promise<Booking | null> {
  if (!UUID.test(String(token || ""))) return null;
  const { data } = await admin.from("bookings").select("*").eq("manage_token", String(token)).maybeSingle();
  const b = data as Booking | null;
  if (!b || (b.status !== "confirmed" && b.status !== "cancelled")) return null;
  // Si el anfitrión la movió o la canceló en Google, manda Google.
  if (b.status === "confirmed" && b.event_uid) {
    const { data: m } = await admin.from("gcal_meetings").select("start_at, end_at, event_status, meeting_url").eq("user_id", b.user_id).eq("event_uid", b.event_uid).eq("attendee_email", b.email).maybeSingle();
    if (m) return { ...b, start_at: m.start_at, end_at: m.end_at || b.end_at, meeting_url: m.meeting_url || b.meeting_url, status: m.event_status === "cancelled" ? "cancelled" : "confirmed" };
  }
  return b;
}
const publicBooking = (b: Booking, page: BookingPage) => ({
  token: b.manage_token, name: b.name, email: b.email, timezone: b.timezone, start_at: b.start_at, end_at: b.end_at, status: b.status, meeting_url: b.meeting_url,
  minutes: Math.round((Date.parse(b.end_at) - Date.parse(b.start_at)) / 60_000), past: Date.parse(b.end_at) < Date.now(), host_name: page.host_name, host_timezone: page.timezone, title: page.title, title_en: page.title_en || `Meeting with ${page.host_name}`,
});

async function cancelBooking(admin: Admin, b: Booking, by: "guest" | "host"): Promise<void> {
  const cal = await calendarOf(admin, b.user_id);
  if (!cal || !b.event_id) throw new CalendarDown(RECONNECT);
  const path = `${eventsPath(cal, b.calendar_id || cal.calId)}/${enc(b.event_id)}`;
  try { await unipile(cal.cfg, "POST", `${path}/cancel`, { json: {} }); }
  catch (e) {
    // Ya no estaba en el calendario: queda cancelada igual.
    if (!(e instanceof UnipileError && (e.status === 404 || e.status === 410))) throw new CalendarDown("No se ha podido cancelar en Google Calendar.");
  }
  const now = new Date().toISOString();
  await admin.from("bookings").update({ status: "cancelled", cancelled_by: by, updated_at: now }).eq("id", b.id);
  if (b.event_uid) await admin.from("gcal_meetings").update({ event_status: "cancelled", updated_at: now }).eq("user_id", b.user_id).eq("event_uid", b.event_uid);
  await admin.from("booking_holds").delete().eq("user_id", b.user_id).eq("start_at", b.start_at);
  await forgetBusy(admin, b.user_id);
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  if (req.method !== "POST") return fail("method", 405);
  const admin: Admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });
  // deno-lint-ignore no-explicit-any
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let body: any = {};
  try { const raw = await req.text(); if (raw.length > 20_000) return fail("too_big", 413); body = JSON.parse(raw) || {}; } catch { return fail("bad_request"); }
  const action = String(body.action || "");

  try {
    /* ===== Portal (admin) ===== */
    if (["settings", "save", "preview", "host_cancel"].includes(action)) {
      const user = await userFromRequest(req);
      if (!user) return unauthorized(cors);
      const { data: roles } = await admin.from("user_roles").select("role").eq("user_id", user.id).eq("role", "admin").limit(1);
      if (!roles?.length) return fail("forbidden", 403, "Solo para administradores.");
      const { data: rowData, error: rowErr } = await admin.from("booking_pages").select("user_id, slug, is_main, active, config").eq("user_id", user.id).maybeSingle();
      if (rowErr) throw rowErr;
      const row = rowData as PageRow | null;

      if (action === "settings") {
        const { data: c } = await admin.from("gcal_connections").select("auth_type, calendar_email, calendar_name, timezone, last_error").eq("user_id", user.id).maybeSingle();
        const ready = !!(await calendarOf(admin, user.id));
        const page = row ? pageOf(row) : { ...DEFAULT_PAGE, timezone: validTz(c?.timezone) ? c.timezone : DEFAULT_PAGE.timezone };
        const { data: main } = await admin.from("booking_pages").select("user_id").eq("is_main", true).maybeSingle();
        const isMain = row ? row.is_main : !main;
        return json({ page, saved: !!row, is_main: isMain, url: pageUrl(page.slug, isMain), calendar: { connected: !!c, can_create: ready, name: c?.calendar_email || c?.calendar_name || null, last_error: c?.last_error || null } });
      }

      if (action === "save") {
        const { page, error } = cleanPage(body.page);
        if (!page) return fail("invalid", 400, error || "Revisa los datos.");
        if (page.active && !(await calendarOf(admin, user.id))) return fail("no_calendar", 400, NO_CALENDAR);
        if (page.active && !Object.values(page.week).some((r) => r.length)) return fail("invalid", 400, "Pon al menos un tramo de horas para abrir la página.");
        const { slug, active, ...config } = page;
        const { data: main } = await admin.from("booking_pages").select("user_id").eq("is_main", true).maybeSingle();
        const isMain = row ? row.is_main : !main;
        const { error: e } = await admin.from("booking_pages").upsert({ user_id: user.id, slug, active, config, is_main: isMain, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
        if (e) return e.code === "23505" ? fail("slug_taken", 409, "Ese enlace ya está en uso. Prueba con otro.") : fail("save", 500, "No se ha podido guardar. Inténtalo otra vez.");
        return json({ ok: true, page, is_main: isMain, url: pageUrl(slug, isMain) });
      }

      if (action === "preview") {
        const page = row ? pageOf(row) : DEFAULT_PAGE;
        return json({ slots: await slotsFor(admin, user.id, page, page.durations[0], true), minutes: page.durations[0], timezone: page.timezone });
      }

      const { data: own } = await admin.from("bookings").select("manage_token").eq("id", String(body.id || "")).eq("user_id", user.id).maybeSingle();
      const b = own ? await byToken(admin, own.manage_token) : null;
      if (!b) return fail("not_found", 404, "Reunión no encontrada.");
      if (b.status === "confirmed") {
        if (Date.parse(b.end_at) < Date.now()) return fail("past", 400, "Esa reunión ya ha pasado.");
        await cancelBooking(admin, b, "host");
        await toCrm(admin, b, `Reunión cancelada por nosotros (era el ${dayIn(b.start_at, page0(row).timezone)})`, false);
      }
      return json({ ok: true });
    }

    /* ===== Pública ===== */
    const slug = String(body.slug || "").toLowerCase().slice(0, 40);

    if (action === "info") {
      const row = await findPage(admin, slug);
      if (!row || !row.active) return json({ active: false });
      const p = pageOf(row);
      return json({ active: true, title: p.title, title_en: p.title_en || `Meeting with ${p.host_name}`, host_name: p.host_name, description: p.description, description_en: p.description_en, timezone: p.timezone, durations: p.durations, ask_phone: p.ask_phone, max_days: p.max_days });
    }

    if (action === "slots") {
      // Al cambiar una cita, los huecos son los de su anfitrión y su duración.
      const b = body.token ? await byToken(admin, body.token) : null;
      if (body.token && !b) return fail("not_found", 404);
      const row = b ? await pageByUser(admin, b.user_id) : await findPage(admin, slug);
      if (!row || !row.active) return fail("closed", 404);
      const page = pageOf(row);
      const minutes = b ? minutesOf(b) : Number(body.minutes);
      return json({ slots: await slotsFor(admin, row.user_id, forMinutes(page, b ? minutes : null), minutes, false) });
    }

    if (action === "book") {
      if (body.website) return json({ ok: true });                    // casilla trampa: solo la rellenan los robots
      const row = await findPage(admin, slug);
      if (!row || !row.active) return fail("closed", 404);
      const page = pageOf(row), minutes = Number(body.minutes);
      const { guest, error } = cleanGuest(body, page);
      if (!guest) return fail(`bad_${error}`);
      const t = Date.parse(String(body.start || ""));
      if (!Number.isFinite(t) || !page.durations.includes(minutes)) return fail("bad_request");
      const start = new Date(t).toISOString(), end = new Date(t + minutes * 60_000).toISOString();

      const ip = await ipHash(req), since = new Date(Date.now() - DAY).toISOString(), nowIso = new Date().toISOString();
      const count = (q: Admin) => q.then((r: { count: number | null }) => r.count || 0);
      const base = () => admin.from("bookings").select("id", { count: "exact", head: true }).eq("user_id", row.user_id);
      const [byIp, byMail, byPage] = await Promise.all([
        ip ? count(base().eq("ip_hash", ip).gt("created_at", since)) : 0,
        count(base().eq("email", guest.email).eq("status", "confirmed").gt("start_at", nowIso)),
        count(base().gt("created_at", since)),
      ]);
      if (byMail >= MAX_FUTURE_PER_EMAIL) return fail("too_many_email", 429);
      if (byIp >= MAX_PER_IP_DAY || byPage >= MAX_PER_PAGE_DAY) return fail("too_many", 429);

      const cal = await calendarOf(admin, row.user_id);
      if (!cal) throw new CalendarDown(NO_CALENDAR);
      // Se vuelve a mirar el calendario de verdad, no la copia de hace un minuto.
      if (!(await slotsFor(admin, row.user_id, page, minutes, true)).includes(start)) return fail("slot_taken", 409);
      const { data: hold, error: holdErr } = await admin.rpc("booking_hold", { p_user: row.user_id, p_start: start, p_end: end, p_buffer_min: page.buffer_min });
      if (holdErr) throw holdErr;
      if (!hold) return fail("slot_taken", 409);

      const { data: ins, error: insErr } = await admin.from("bookings").insert({
        user_id: row.user_id, name: guest.name, email: guest.email, company: guest.company, phone: guest.phone, notes: guest.notes, timezone: guest.timezone, lang: guest.lang,
        start_at: start, end_at: end, calendar_id: cal.calId, ip_hash: ip,
      }).select("*").single();
      if (insErr) { await admin.from("booking_holds").delete().eq("id", hold); throw insErr; }
      let b = ins as Booking;
      let ev: CalEvent;
      try { ev = await createEvent(cal, page, guest, start, end, b.manage_token); }
      catch (e) {
        const msg = e instanceof UnipileError ? `${e.status} ${e.type || ""} ${e.message}` : String((e as Error)?.message || e);
        console.error("booking: crear evento", msg.slice(0, 300));
        await admin.from("bookings").update({ status: "failed", last_error: msg.slice(0, 300), updated_at: new Date().toISOString() }).eq("id", b.id);
        await admin.from("booking_holds").delete().eq("id", hold);
        return fail("calendar", 502);
      }
      // Desde aquí la cita existe: se guarda antes de nada y lo demás no puede tumbarla.
      const save = { status: "confirmed", event_id: ev.id, event_uid: ev.ical_uid || ev.id, meeting_url: ev.conference?.url || null };
      const { error: upErr } = await admin.from("bookings").update({ ...save, updated_at: new Date().toISOString() }).eq("id", b.id);
      if (upErr) console.error("booking: guardar", upErr.message);
      b = { ...b, ...save };
      if (!b.meeting_url) {
        ev = await withMeet(cal, ev);
        if (ev.conference?.url) { b.meeting_url = ev.conference.url; await admin.from("bookings").update({ meeting_url: b.meeting_url }).eq("id", b.id); }
      }
      await toFollowup(admin, cal, b, eventTexts(guest, page, start, b.manage_token).title, false);
      await toCrm(admin, b, `Ha reservado una reunión: ${dayIn(start, page.timezone)}, ${bothHours(start, guest.timezone, page.timezone)}${guest.notes ? `\n${guest.notes}` : ""}`, true);
      await forgetBusy(admin, row.user_id);
      return json({ ok: true, booking: publicBooking(b, page) });
    }

    if (action === "manage" || action === "cancel" || action === "reschedule") {
      const b = await byToken(admin, body.token);
      const row = b ? await pageByUser(admin, b.user_id) : null;
      if (!b || !row) return fail("not_found", 404);
      const page = pageOf(row);
      if (action === "manage") return json({ booking: publicBooking(b, page), can_move: row.active });
      if (b.status !== "confirmed") return fail("cancelled", 409);
      if (Date.parse(b.start_at) < Date.now()) return fail("past", 409);

      if (action === "cancel") {
        await cancelBooking(admin, b, "guest");
        await toCrm(admin, b, `Ha cancelado la reunión del ${dayIn(b.start_at, page.timezone)} a las ${bothHours(b.start_at, b.timezone, page.timezone)}`, false);
        return json({ ok: true, booking: publicBooking({ ...b, status: "cancelled" }, page) });
      }

      if (!row.active) return fail("closed", 404);
      if (b.moves >= MAX_MOVES) return fail("too_many", 429);
      const t = Date.parse(String(body.start || "")), minutes = minutesOf(b);
      if (!Number.isFinite(t)) return fail("bad_request");
      const start = new Date(t).toISOString(), end = new Date(t + minutes * 60_000).toISOString();
      const tz = validTz(body.timezone) ? body.timezone : b.timezone;
      const cal = await calendarOf(admin, b.user_id);
      if (!cal || !b.event_id) throw new CalendarDown(RECONNECT);
      if (!(await slotsFor(admin, b.user_id, forMinutes(page, minutes), minutes, true)).includes(start)) return fail("slot_taken", 409);
      const { data: hold, error: holdErr } = await admin.rpc("booking_hold", { p_user: b.user_id, p_start: start, p_end: end, p_buffer_min: page.buffer_min });
      if (holdErr) throw holdErr;
      if (!hold) return fail("slot_taken", 409);
      const guest: Guest = { name: b.name, email: b.email, company: b.company, phone: b.phone, notes: b.notes, timezone: tz, lang: b.lang };
      const texts = eventTexts(guest, page, start, b.manage_token);
      try {
        await unipile(cal.cfg, "PATCH", `${eventsPath(cal, b.calendar_id || cal.calId)}/${enc(b.event_id)}`, { json: { start: when(start), end: when(end), timezone: page.timezone, body: texts.body, notify: "all" } });
      } catch (e) {
        console.error("booking: mover", e instanceof UnipileError ? `${e.status} ${e.type}` : e);
        await admin.from("booking_holds").delete().eq("id", hold);
        return fail("calendar", 502);
      }
      const next: Booking = { ...b, start_at: start, end_at: end, timezone: tz };
      await admin.from("bookings").update({ start_at: start, end_at: end, timezone: tz, moves: b.moves + 1, updated_at: new Date().toISOString() }).eq("id", b.id);
      await admin.from("booking_holds").delete().eq("user_id", b.user_id).eq("start_at", b.start_at);
      await toFollowup(admin, cal, next, texts.title, true);
      await toCrm(admin, next, `Ha cambiado la reunión al ${dayIn(start, page.timezone)}, ${bothHours(start, tz, page.timezone)}`, true);
      await forgetBusy(admin, b.user_id);
      return json({ ok: true, booking: publicBooking(next, page) });
    }
    return fail("bad_request");
  } catch (e) {
    if (e instanceof CalendarDown) return fail("calendar", 503, e.message);
    console.error("booking", action, (e as Error)?.message || e);
    return fail("server", 500, "Algo ha fallado. Inténtalo otra vez.");
  }
});

const page0 = (row: PageRow | null): BookingPage => (row ? pageOf(row) : DEFAULT_PAGE);
const minutesOf = (b: Booking) => Math.round((Date.parse(b.end_at) - Date.parse(b.start_at)) / 60_000);
/** Una cita ya hecha conserva su duración aunque hoy no se ofrezca. */
const forMinutes = (p: BookingPage, minutes: number | null): BookingPage => (minutes === null ? p : { ...p, durations: [minutes] });
async function pageByUser(admin: Admin, userId: string): Promise<PageRow | null> {
  const { data } = await admin.from("booking_pages").select("user_id, slug, is_main, active, config").eq("user_id", userId).maybeSingle();
  return (data as PageRow | null) || null;
}
