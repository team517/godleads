// Reservar, mover, pasar a otra persona y cancelar. Una hora se ofrece mientras quede alguien libre; a quién
// le toca lo decide `pickHost`. Antes de crear nada se vuelve a mirar el calendario de verdad y se aparta el
// hueco de esa persona, así que dos reservas a la vez nunca caen en el mismo sitio.
import { unipile, UnipileError, type UnipileConfig } from "../_shared/unipile.ts";
import { MAIL_KINDS, SENT_COL } from "../_shared/gcal.ts";
import { bothHours, dayIn, freeSlots, inZone, mergeBusy, pageUrl, type Busy, type Guest } from "../_shared/booking.ts";
import { afterMove, busyMinutes, commonSlots, linkEventTexts, pageFor, pickHost, unionSlots, type Answer, type BookingLink, type HostStat } from "../_shared/booking-links.ts";
import { cfgOf, CalendarDown, DAY, enc, eventsPath, Fail, forgetBusy, hostsOf, iso, linkById, linkOf, listEvents, memberBusy, NO_CALENDAR, RECONNECT, SERVICE_ROLE, SUPABASE_URL, type Admin, type Booking, type CalEvent, type CalRow, type Host, type LinkRow, type Team } from "./base.ts";

export interface Avail { by: Record<string, string[]>; busy: Record<string, Busy[]>; failed: string[]; sessions: Record<string, { count: number; b: Booking }> }

/** Horas libres de cada persona. `only` limita a unas cuantas; `minutes` conserva la duración de una
 *  cita ya hecha y `skip` es la que se está cambiando: su propio hueco no cuenta como ocupado. */
export async function availability(admin: Admin, cfg: UnipileConfig, l: BookingLink, hosts: Host[], o: { fresh: boolean; minutes?: number; skip?: Booking }): Promise<Avail> {
  const out: Avail = { by: {}, busy: {}, failed: [], sessions: {} };
  if (!hosts.length) throw new CalendarDown(NO_CALENDAR);
  const ids = hosts.map((h) => h.m.id), minutes = o.minutes || l.minutes, link = { ...l, minutes };
  const [{ data: holds, error: e1 }, { data: rows, error: e2 }] = await Promise.all([
    admin.from("booking_holds").select("member_id, start_at, end_at").in("member_id", ids).gt("expires_at", iso()),
    admin.from("bookings").select("*").overlaps("member_ids", ids).in("status", ["confirmed", "review"]).gt("start_at", iso(Date.now() - DAY)).limit(2000),
  ]);
  // Sin saber lo que ya hay reservado no se ofrece nada: «no lo sé» nunca es «libre».
  if (e1 || e2) throw e1 || e2;
  const mineHold = (x: { member_id: string; start_at: string }) => !!o.skip && x.member_id === o.skip.member_id && Date.parse(x.start_at) === Date.parse(o.skip.start_at);
  const live = (rows || []) as Booking[];
  let down: CalendarDown | null = null;
  await Promise.all(hosts.map(async (h) => {
    try {
      const g = await memberBusy(admin, cfg, h, l.max_days, o.fresh, o.skip);
      const mine = live.filter((b) => b.member_ids.includes(h.m.id) && b.id !== o.skip?.id);
      const span = (x: { start_at: string; end_at: string }) => ({ start: Date.parse(x.start_at), end: Date.parse(x.end_at) });
      const busy = mergeBusy([...g, ...mine.map(span), // En grupo dos personas pueden estar apuntándose a la vez: de eso se encarga `joinGroup`.
        ...(l.type === "grupo" ? [] : ((holds || []) as { member_id: string; start_at: string; end_at: string }[]).filter((x) => x.member_id === h.m.id && !mineHold(x)).map(span))]);
      out.busy[h.m.id] = busy;
      // En grupo, diez personas a la misma hora son una sola reunión.
      const starts = [...new Set(mine.map((b) => `${Date.parse(b.start_at)}|${b.event_id || b.id}`))].map((k) => Number(k.split("|")[0]));
      out.by[h.m.id] = freeSlots(pageFor(link, h.m), minutes, busy, Date.now(), starts);
    } catch (e) { if (!(e instanceof CalendarDown)) throw e; down = e; out.failed.push(h.m.id); }
  }));
  if (down && (out.failed.length === hosts.length || l.type === "equipo")) throw down;
  if (l.type === "grupo") {
    const min = Date.now() + l.notice_hours * 3_600_000;
    for (const b of live) {
      if (b.link_id !== l.id || !out.by[b.member_id || ""]) continue;
      const k = iso(Date.parse(b.start_at)), s = (out.sessions[k] ||= { count: 0, b });
      s.count++;
      if (!s.b.event_id && b.event_id) s.b = b;
    }
    for (const [k, s] of Object.entries(out.sessions)) {
      const list = out.by[s.b.member_id!] = out.by[s.b.member_id!].filter((x) => x !== k);
      if (s.count < l.seats && Date.parse(k) >= min) list.push(k);
      list.sort();
    }
  }
  return out;
}
export const slotsOf = (l: BookingLink, a: Avail): string[] => (l.type === "equipo" ? commonSlots(a.by, l.members.filter((m) => a.by[m])) : unionSlots(a.by));

/** Quién puede atender: el equipo del enlace o, si una respuesta lo decide, solo esa persona. */
export function candidates(l: BookingLink, team: Team, member: string | null): Host[] {
  const all = hostsOf(l, team), hosts = member ? all.filter((h) => h.m.id === member) : all;
  if (!hosts.length) throw new CalendarDown(NO_CALENDAR);
  if (l.type === "equipo" && hosts.length < l.members.filter((m) => team.has(m)).length) throw new CalendarDown("Falta conectar el calendario de alguien del equipo.");
  return hosts;
}

/* ---------- Apartar el hueco ---------- */

type Hold = { ids: string[] };
export const release = async (admin: Admin, h: Hold | null) => { for (const id of h?.ids || []) await admin.from("booking_holds").delete().eq("id", id); };
/** Aparta el hueco y, YA apartado, vuelve a mirar lo reservado: si alguien se adelantó mientras se leía Google, se
 *  nota aquí. `any` no lo mira (apuntarse o borrarse de una reunión de grupo que ya existe). */
async function hold(admin: Admin, members: string[], start: string, end: string, buffer: number, o: { skip?: string; any?: boolean } = {}): Promise<Hold | null> {
  const h: Hold = { ids: [] };
  for (const m of members) {
    const { data, error } = await admin.rpc("booking_hold", { p_member: m, p_start: start, p_end: end, p_buffer_min: buffer });
    if (error) { await release(admin, h); throw error; }
    if (!data) { await release(admin, h); return null; }
    h.ids.push(data as string);
  }
  if (!o.any) {
    try { if (await overlapping(admin, members, start, end, buffer, o.skip)) { await release(admin, h); return null; } }
    catch (e) { await release(admin, h); throw e; }
  }
  return h;
}
async function overlapping(admin: Admin, members: string[], start: string, end: string, buffer: number, skip?: string): Promise<boolean> {
  const { data, error } = await admin.from("bookings").select("id").overlaps("member_ids", members).in("status", ["confirmed", "review"])
    .lt("start_at", iso(Date.parse(end) + buffer * 60_000)).gt("end_at", iso(Date.parse(start) - buffer * 60_000)).limit(5);
  if (error) throw error;
  return ((data || []) as { id: string }[]).some((b) => b.id !== skip);
}
/** En grupo, de uno en uno: se espera a que termine quien se esté apuntando o borrando. */
async function groupTurn(admin: Admin, member: string, start: string, end: string): Promise<Hold | null> {
  for (let n = 0; n < 15; n++) { const h = await hold(admin, [member], start, end, 0, { any: true }); if (h) return h; await new Promise((r) => setTimeout(r, 700)); }
  return null;
}
const dropHolds = async (admin: Admin, member: string | null, start: string) => { if (member) await admin.from("booking_holds").delete().eq("member_id", member).eq("start_at", start); };

/* ---------- El evento ---------- */

const when = (t: string) => ({ type: "datetime", date_time: t, timezone: "UTC" });
export const guestOf = (b: Booking): Guest => ({ name: b.name, first_name: b.first_name, email: b.email, guests: b.guests || [], company: b.company, phone: b.phone, notes: b.notes, timezone: b.timezone, lang: b.lang });

/** Crea el evento en el calendario de esa persona. Si la red se corta a mitad, mira si llegó a crearse. */
async function createEvent(cfg: UnipileConfig, l: BookingLink, h: Host, b: Booking, others: string[]): Promise<CalEvent> {
  const cal = h.target!, t = linkEventTexts(l, guestOf(b), b.answers || [], b.start_at, b.manage_token, l.timezone);
  try {
    return await unipile<CalEvent>(cfg, "POST", eventsPath(cal), {
      json: {
        title: t.title, body: t.body, timezone: l.timezone, start: when(b.start_at), end: when(b.end_at), transparency: "opaque", visibility: "public", notify: "all",
        attendees: [...new Set([b.email, ...others, ...(b.guests || []).filter((g) => g !== h.target!.account_email?.toLowerCase())])].map((email) => ({ email, type: "required" })),
        ...(l.type === "grupo" ? { is_attendees_list_hidden: true } : {}),
        ...(b.place === "meet" ? { conference: { provider: "google_meet" } } : {}),
        ...(b.place === "sitio" && l.address ? { location: l.address } : {}), ...(b.place === "tel" && b.phone ? { location: `${b.lang === "en" ? "Phone" : "Teléfono"}: ${b.phone}` } : {}),
      },
    });
  } catch (e) {
    if (e instanceof UnipileError && (e.status === 0 || e.status >= 500)) {
      const mine = (x: CalEvent) => (l.type === "grupo" ? x.title === t.title && (x.attendees || []).some((a) => a.email?.toLowerCase() === b.email) : String(x.body || "").includes(b.manage_token));
      const found = await listEvents(cfg, cal, Date.parse(b.start_at) - DAY, Date.parse(b.end_at) + DAY).then((list) => list.find(mine)).catch(() => undefined);
      if (found) return found;
    }
    throw e;
  }
}
/** El enlace de Meet puede tardar un par de segundos en aparecer. */
async function withMeet(cfg: UnipileConfig, cal: CalRow, ev: CalEvent, wanted: boolean): Promise<CalEvent> {
  for (let i = 0; wanted && i < 3 && !ev.conference?.url; i++) {
    await new Promise((r) => setTimeout(r, 1200));
    try { ev = await unipile<CalEvent>(cfg, "GET", `${eventsPath(cal)}/${enc(ev.id)}`); } catch { break; }
  }
  return ev;
}
const eventRef = (b: Booking) => ({ account_id: b.account_id!, calendar_id: b.calendar_id! });
/** ¿Seguro que ese evento ya no está en pie? Que falte la cuenta entera (la desconectaron) no quiere decir eso. */
async function isGone(cfg: UnipileConfig, b: Booking): Promise<boolean> {
  try { return !!(await unipile<CalEvent>(cfg, "GET", `${eventsPath(eventRef(b))}/${enc(b.event_id!)}`))?.is_cancelled; }
  catch (e) { if (!(e instanceof UnipileError && (e.status === 404 || e.status === 410))) return false; }
  try { await unipile(cfg, "GET", `/accounts/${enc(b.account_id!)}`); return true; } catch { return false; }
}
const NO_CANCEL = "No se ha podido cancelar en Google Calendar. Comprueba que sigue conectado y prueba otra vez.";
async function cancelEvent(cfg: UnipileConfig, b: Booking) {
  try { await unipile(cfg, "POST", `${eventsPath(eventRef(b))}/${enc(b.event_id!)}/cancel`, { json: {} }); }
  // Ya no estaba en el calendario (o se canceló y se cortó la respuesta): queda cancelada igual.
  catch { if (!(await isGone(cfg, b))) throw new CalendarDown(NO_CANCEL); }
}
/** Correos de quien atiende con otro (todo el equipo): les llega la misma invitación. */
const mates = (l: BookingLink, hosts: Host[], main: string) => (l.type === "equipo" ? hosts.filter((h) => h.m.id !== main).map((h) => h.target?.account_email).filter((e): e is string => !!e) : []);

/** Añade o quita a alguien de una reunión de grupo. Se manda SIEMPRE la lista entera, nunca solo el cambio. */
async function setSeat(cfg: UnipileConfig, ref: Booking, email: string, on: boolean): Promise<CalEvent> {
  const path = `${eventsPath(eventRef(ref))}/${enc(ref.event_id!)}`;
  const ev = await unipile<CalEvent>(cfg, "GET", path);
  if (ev.is_cancelled) throw new Fail("slot_taken", 409);
  const list = (ev.attendees || []).filter((a) => a.email && !a.is_organizer && !a.is_resource).map((a) => a.email!.toLowerCase());
  const next = on ? [...new Set([...list, email])] : list.filter((x) => x !== email);
  if (next.length === list.length && on) return ev;
  return { ...ev, ...(await unipile<CalEvent>(cfg, "PATCH", path, { json: { attendees: next.map((e) => ({ email: e, type: "required" })), notify: "all" } })), id: ev.id };
}
async function sameEvent(admin: Admin, b: Booking): Promise<Booking[]> {
  if (!b.event_id) return [];
  const { data, error } = await admin.from("bookings").select("*").eq("user_id", b.user_id).eq("event_id", b.event_id).eq("status", "confirmed");
  if (error) throw error;
  return ((data || []) as Booking[]).filter((x) => x.id !== b.id);
}

/* ---------- Seguimiento, CRM y aviso ---------- */

export const linkUrl = (l: Pick<LinkRow, "slug" | "is_main"> | null) => (l ? pageUrl(l.slug, l.is_main) : pageUrl("", true));

/** La reunión en Seguimiento y Embudo. `skip`: sus correos los manda el seguimiento del enlace, no el general. */
export async function toFollowup(admin: Admin, b: Booking, host: Host | null, link: LinkRow | null, moved: boolean) {
  if (!b.event_uid) return;
  const now = iso();
  const row: Record<string, unknown> = {
    user_id: b.user_id, booking_id: b.id, event_uid: b.event_uid, attendee_email: b.email, attendee_name: b.name, attendee_timezone: b.timezone, partstat: b.partstat, skip: true,
    start_at: b.start_at, end_at: b.end_at, summary: b.title, organizer_email: (host?.target?.account_email || "").toLowerCase(), event_status: "confirmed",
    meeting_url: b.meeting_url, booking_url: linkUrl(link), seen_at: now, updated_at: now,
  };
  if (moved) { for (const k of MAIL_KINDS) row[SENT_COL[k]] = null; Object.assign(row, { flow_state: {}, noshow_state: {}, outcome: null, outcome_at: null, last_error: null, error_at: null }); }
  else row.created_on_calendar = now;
  const { error } = await admin.from("gcal_meetings").upsert(row, { onConflict: "user_id,event_uid,attendee_email" });
  if (error) console.error("booking: gcal_meetings", error.message);
}
const offFollowup = (admin: Admin, b: Booking) => (b.event_uid ? admin.from("gcal_meetings").update({ event_status: "cancelled", updated_at: iso() }).eq("user_id", b.user_id).eq("event_uid", b.event_uid).eq("attendee_email", b.email) : null);

/** Alta o avance en el CRM. No toca a quien ya está más adelante. Si falla, la reserva sigue en pie. */
export async function toCrm(admin: Admin, b: Booking, text: string, booked: boolean) {
  try {
    const { data: prev } = await admin.from("crm_contacts").select("id, stage, name, company, phone, website").eq("user_id", b.user_id).eq("email", b.email).maybeSingle();
    let id = prev?.id as string | undefined;
    const now = iso(), web = (b.answers || []).find((a) => a.kind === "web")?.a || null;
    if (!prev) {
      if (!booked) return;
      const { data, error } = await admin.from("crm_contacts").insert({ user_id: b.user_id, email: b.email, name: b.name, company: b.company, phone: b.phone, website: web, stage: "reunion", source: "manual", source_label: "Página de reservas", last_activity_at: now }).select("id").single();
      if (error) throw error;
      id = data.id;
    } else {
      const patch: Record<string, unknown> = { last_activity_at: now };
      if (booked && (prev.stage === "interesado" || prev.stage === "perdido")) patch.stage = "reunion";
      if (!prev.name) patch.name = b.name;
      if (!prev.company && b.company) patch.company = b.company;
      if (!prev.phone && b.phone) patch.phone = b.phone;
      if (!prev.website && web) patch.website = web;
      await admin.from("crm_contacts").update(patch).eq("id", id);
    }
    await admin.from("crm_activities").insert({ user_id: b.user_id, contact_id: id, kind: "reunion", text: text.slice(0, 600), meta: { booking_id: b.id, start_at: b.start_at, meeting_url: b.meeting_url } });
  } catch (e) { console.error("booking: crm", (e as Error)?.message || e); }
}
export async function push(userId: string, title: string, body: string) {
  try { await fetch(`${SUPABASE_URL}/functions/v1/send-push`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${SERVICE_ROLE}` }, body: JSON.stringify({ user_id: userId, title, body, url: "/reuniones" }) }); } catch { /* el aviso es un extra */ }
}
export const answersText = (list: Answer[]) => list.map((a) => `${a.q} ${a.a}`).join("\n");

/* ---------- Elegir a quién le toca ---------- */

async function chooser(admin: Admin, l: BookingLink, userId: string, email: string, a: Avail, start: string) {
  const since = iso(Date.now() - 30 * DAY);
  const [{ data: rows }, { data: prev }] = await Promise.all([
    l.id ? admin.from("bookings").select("member_id, created_at").eq("link_id", l.id).in("status", ["confirmed", "review"]).gt("created_at", since).limit(2000) : { data: [] },
    l.same ? admin.from("bookings").select("member_id").eq("user_id", userId).eq("email", email).eq("status", "confirmed").order("created_at", { ascending: false }).limit(1) : { data: [] },
  ]);
  const stats: Record<string, HostStat> = {};
  for (const r of (rows || []) as { member_id: string | null; created_at: string }[]) if (r.member_id) { const s = (stats[r.member_id] ||= { count: 0, last: 0 }); s.count++; s.last = Math.max(s.last, Date.parse(r.created_at)); }
  const day = inZone(Date.parse(start), l.timezone).day, t = Date.parse(start);
  // El día, contado de 14 h antes a 14 h después: basta para comparar quién va más cargado.
  const load = Object.fromEntries(Object.entries(a.busy).map(([id, b]) => [id, busyMinutes(b.filter((x) => inZone(x.start, l.timezone).day === day), t - 14 * 3_600_000, t + 14 * 3_600_000)]));
  return (free: string[]) => pickHost({ mode: l.mode, order: l.members, free, weights: l.weights, stats, load, previous: (prev as { member_id: string | null }[] | null)?.[0]?.member_id, same: l.same });
}

/* ---------- Reservar ---------- */

export interface BookInput { row: LinkRow; l: BookingLink; team: Team; guest: Guest; list: Answer[]; member: string | null; start: string; end: string; review: boolean; ip: string | null }

export async function book(admin: Admin, i: BookInput): Promise<Booking> {
  const { l, row } = i, cfg = await cfgOf(admin);
  const hosts = candidates(l, i.team, i.member);
  if (!cfg) throw new CalendarDown(NO_CALENDAR);
  // Se vuelve a mirar el calendario de verdad, no la copia de hace un minuto.
  const a = await availability(admin, cfg, l, hosts, { fresh: true });
  if (!slotsOf(l, a).includes(i.start)) throw new Fail("slot_taken", 409);
  const base = {
    user_id: row.user_id, link_id: row.id, link_type: l.type, title: l.title, place: l.place, name: i.guest.name, first_name: i.guest.first_name || null, email: i.guest.email, guests: l.type === "grupo" ? [] : i.guest.guests || [], company: i.guest.company, phone: i.guest.phone, notes: i.guest.notes,
    answers: i.list, timezone: i.guest.timezone, lang: i.guest.lang, start_at: i.start, end_at: i.end, ip_hash: i.ip,
  };
  const insert = async (member: string, status: string, all = [member]): Promise<Booking> => {
    const { data, error } = await admin.from("bookings").insert({ ...base, member_id: member, member_ids: all, status }).select("*").single();
    if (error) throw error;
    return data as Booking;
  };

  if (l.type === "grupo") return await joinGroup(admin, cfg, l, row, hosts[0], i.start, i.end, () => insert(hosts[0].m.id, i.review ? "review" : "pending"), true);

  let free = hosts.map((h) => h.m.id).filter((id) => a.by[id]?.includes(i.start));
  const choose = await chooser(admin, l, row.user_id, i.guest.email, a, i.start);
  let lastError: unknown = null;
  while (free.length) {
    const id = l.type === "equipo" ? hosts[0].m.id : choose(free)!, h = i.team.get(id)!;
    const held = await hold(admin, l.type === "equipo" ? free : [id], i.start, i.end, l.buffer_min);
    if (!held) { if (l.type === "equipo") break; free = free.filter((x) => x !== id); continue; }   // se le acaban de adelantar: el siguiente
    let b: Booking | null = null;
    try {
      b = await insert(id, i.review ? "review" : "pending", l.type === "equipo" ? free : [id]);
      if (i.review) { await release(admin, held); return b; }
      b = await place(admin, cfg, l, h, b, mates(l, hosts, id));
      await forgetBusy(admin, l.type === "equipo" ? free : [id]);
      await toFollowup(admin, b, h, row, false);
      return b;
    } catch (e) {
      await release(admin, held);
      const msg = e instanceof UnipileError ? `${e.status} ${e.type || ""} ${e.message}` : String((e as Error)?.message || e);
      console.error("booking: crear evento", msg.slice(0, 300));
      if (b) await admin.from("bookings").update({ status: "failed", last_error: msg.slice(0, 300), updated_at: iso() }).eq("id", b.id);
      if (!(e instanceof UnipileError)) throw e;
      lastError = e;
      // Google dice que no con esta persona (permiso retirado…): se prueba con la siguiente libre.
      if (l.type === "equipo" || e.status === 0 || e.status >= 500) break;
      await admin.from("booking_calendars").update({ last_error: RECONNECT }).eq("id", h.target!.id);
      free = free.filter((x) => x !== id);
    }
  }
  if (lastError) throw new Fail("calendar", 502);
  throw new Fail("slot_taken", 409);
}

/** Crea el evento y deja la cita confirmada. Desde ahí la cita existe: lo demás no puede tumbarla. */
async function place(admin: Admin, cfg: UnipileConfig, l: BookingLink, h: Host, b: Booking, others: string[]): Promise<Booking> {
  let ev = await createEvent(cfg, l, h, b, others);
  const save = { status: "confirmed", member_id: h.m.id, member_ids: l.type === "equipo" ? b.member_ids : [h.m.id], account_id: h.target!.account_id, calendar_id: h.target!.calendar_id, event_id: ev.id, event_uid: ev.ical_uid || ev.id, meeting_url: ev.conference?.url || null };
  const { error } = await admin.from("bookings").update({ ...save, updated_at: iso() }).eq("id", b.id);
  if (error) console.error("booking: guardar", error.message);
  b = { ...b, ...save };
  if (!b.meeting_url && b.place === "meet") {
    ev = await withMeet(cfg, h.target!, ev, true);
    if (ev.conference?.url) { b.meeting_url = ev.conference.url; await admin.from("bookings").update({ meeting_url: b.meeting_url }).eq("id", b.id); }
  }
  return b;
}

/** ¿Tiene ya esa persona, a esa hora, una reunión que no sea de este mismo grupo? */
async function othersThere(admin: Admin, l: BookingLink, member: string, start: string, end: string): Promise<boolean> {
  const { data, error } = await admin.from("bookings").select("link_id, start_at").overlaps("member_ids", [member]).in("status", ["confirmed", "review"]).lt("start_at", end).gt("end_at", start).limit(200);
  if (error) throw error;
  return ((data || []) as { link_id: string | null; start_at: string }[]).some((b) => b.link_id !== l.id || Date.parse(b.start_at) !== Date.parse(start));
}

/** Una plaza en una reunión de grupo: la primera persona crea la reunión, las demás se añaden a ella. */
async function joinGroup(admin: Admin, cfg: UnipileConfig, l: BookingLink, row: LinkRow, h: Host, start: string, end: string, make: () => Promise<Booking>, isNew: boolean): Promise<Booking> {
  // De una en una: si dos se apuntan a la vez, la segunda espera a que termine la primera.
  const held = await groupTurn(admin, h.m.id, start, end);
  if (!held) throw new Fail("slot_taken", 409);
  let b: Booking | null = null;
  try {
    const { data, error } = await admin.from("bookings").select("*").eq("link_id", l.id).eq("start_at", start).eq("status", "confirmed");
    if (error) throw error;
    const now = (data || []) as Booking[], ref = now.find((x) => x.event_id);
    if (now.length >= l.seats) throw new Fail("slot_taken", 409);
    // La primera persona abre la reunión: a esa hora no puede haber otra cosa. (`review` es una petición de este mismo grupo.)
    if (!ref && (await othersThere(admin, l, h.m.id, start, end))) throw new Fail("slot_taken", 409);
    b = await make();
    if (isNew && b.status === "review") return b;
    if (now.some((x) => x.email === b!.email && x.id !== b!.id)) throw new Fail("already", 409);
    if (!ref) b = await place(admin, cfg, l, h, b, []);
    else {
      await setSeat(cfg, ref, b.email, true);
      const save = { status: "confirmed", member_id: h.m.id, member_ids: [h.m.id], account_id: ref.account_id, calendar_id: ref.calendar_id, event_id: ref.event_id, event_uid: ref.event_uid, meeting_url: ref.meeting_url };
      await admin.from("bookings").update({ ...save, updated_at: iso() }).eq("id", b.id);
      b = { ...b, ...save };
    }
    await forgetBusy(admin, [h.m.id]);
    await toFollowup(admin, b, h, row, false);
    return b;
  } catch (e) {
    if (isNew && b && b.status !== "confirmed") await admin.from("bookings").update({ status: "failed", last_error: String((e as Error)?.message || e).slice(0, 300), updated_at: iso() }).eq("id", b.id);
    if (e instanceof UnipileError) throw new Fail("calendar", 502);
    throw e;
  } finally { await release(admin, held); }
}

/** El dueño acepta una reserva que esperaba su decisión: ahora sí se crea en Google. */
export async function approve(admin: Admin, b: Booking, team: Team): Promise<Booking> {
  const row = await linkById(admin, b.link_id), cfg = await cfgOf(admin);
  if (!row || !cfg) throw new CalendarDown(NO_CALENDAR);
  const l = linkOf(row), hosts = hostsOf(l, team), h = team.get(b.member_id || "");
  if (Date.parse(b.start_at) < Date.now()) throw new Fail("past", 400, "Esa hora ya ha pasado.");
  if (l.type === "grupo") return await joinGroup(admin, cfg, l, row, h || hosts[0], b.start_at, b.end_at, async () => b, false);
  if (!h?.target) throw new CalendarDown(NO_CALENDAR);
  const need = l.type === "equipo" ? hosts : [h];
  const a = await availability(admin, cfg, { ...l, notice_hours: 0 }, need, { fresh: true, minutes: minutesOf(b), skip: b });
  if (need.some((x) => (a.busy[x.m.id] || []).some((y) => y.start < Date.parse(b.end_at) && y.end > Date.parse(b.start_at)))) throw new Fail("slot_taken", 409, "Esa hora ya se ha ocupado en Google Calendar. Recházala o libera el hueco.");
  const held = await hold(admin, need.map((x) => x.m.id), b.start_at, b.end_at, 0, { skip: b.id });
  if (!held) throw new Fail("slot_taken", 409, "Esa hora se está reservando ahora mismo.");
  try { b = await place(admin, cfg, l, h, b, mates(l, hosts, h.m.id)); }
  catch (e) { await release(admin, held); if (e instanceof UnipileError) throw new CalendarDown("Google no ha dejado crear la reunión. Inténtalo otra vez."); throw e; }
  await forgetBusy(admin, need.map((x) => x.m.id));
  await toFollowup(admin, b, h, row, false);
  return b;
}

/* ---------- Mover, pasar a otro y cancelar ---------- */

export const minutesOf = (b: Pick<Booking, "start_at" | "end_at">) => Math.round((Date.parse(b.end_at) - Date.parse(b.start_at)) / 60_000);

/** Quién puede atender esta cita si cambia de hora: el mismo reparto que al reservar. */
export function movers(b: Booking, l: BookingLink, team: Team): Host[] {
  const own = team.get(b.member_id || "");
  if (l.type === "turnos") { const list = hostsOf(l, team); return own?.target && !list.includes(own) ? [own, ...list] : list; }
  if (l.type === "equipo") return hostsOf(l, team);
  return own?.target ? [own] : [];
}
export async function moveSlots(admin: Admin, b: Booking, l: BookingLink, team: Team, o: { fresh: boolean; host?: boolean }): Promise<{ slots: string[]; a: Avail; hosts: Host[]; l: BookingLink }> {
  const cfg = await cfgOf(admin), hosts = movers(b, l, team);
  if (!cfg || !hosts.length) throw new CalendarDown(RECONNECT);
  // Sin el calendario de quien la atiende no se toca: habría que crearla en otro sitio y la de antes se quedaría viva.
  const own = team.get(b.member_id || "");
  if (!own?.target) throw new CalendarDown(RECONNECT);
  // Quien organiza puede mover sin la antelación que se pide a los demás.
  const link = { ...l, minutes: minutesOf(b), ...(o.host ? { notice_hours: 0, max_days: Math.max(l.max_days, 60) } : {}), ...(l.type === "turnos" ? { members: hosts.map((h) => h.m.id) } : {}) };
  const a = await availability(admin, cfg, link, hosts, { fresh: o.fresh, minutes: link.minutes, skip: l.type === "grupo" ? undefined : b });
  if (a.failed.includes(own.m.id)) throw new CalendarDown(`No se puede leer el Google Calendar de ${own.m.name} ahora mismo.`);
  return { slots: slotsOf(link, a).filter((s) => Date.parse(s) !== Date.parse(b.start_at)), a, hosts, l: link };
}

export async function move(admin: Admin, b: Booking, row: LinkRow, team: Team, start: string, tz: string, byHost: boolean): Promise<Booking> {
  const { slots, a, hosts, l } = await moveSlots(admin, b, linkOf(row), team, { fresh: true, host: byHost });
  if (!slots.includes(start)) throw new Fail("slot_taken", 409, "Esa hora ya no está libre.");
  const end = iso(Date.parse(start) + minutesOf(b) * 60_000), cfg = (await cfgOf(admin))!;
  if (l.type === "grupo") {
    const h = hosts[0], old = { ...b };
    const next = await joinGroup(admin, cfg, l, row, h, start, end, async () => ({ ...b, start_at: start, end_at: end, timezone: tz, status: "pending" }), false);
    try { await leave(admin, cfg, old); }
    catch (e) {
      // No se puede dejar la plaza de antes: se deshace la nueva, para que no se quede apuntado a las dos.
      await leave(admin, cfg, { ...next, start_at: start, end_at: end }).catch((x) => console.error("booking: deshacer la plaza nueva", (x as Error).message));
      await putBack(admin, old, next);
      throw e;
    }
    return await moved(admin, old, { ...next, start_at: start, end_at: end, timezone: tz }, h, row);
  }
  // Sigue con la misma persona si puede; si no, con quien le toque de los que están libres a esa hora.
  const free = hosts.map((h) => h.m.id).filter((id) => a.by[id]?.includes(start));
  const id = l.type === "equipo" ? b.member_id! : free.includes(b.member_id || "") ? b.member_id! : pickHost({ mode: "prioridad", order: l.members, free })!;
  const need = l.type === "equipo" ? hosts.map((h) => h.m.id) : [id];
  await dropHolds(admin, b.member_id, b.start_at);   // si la acaba de reservar, su propio hueco sigue apartado
  const held = await hold(admin, need, start, end, l.buffer_min, { skip: b.id });
  if (!held) throw new Fail("slot_taken", 409);
  try {
    const next = { ...b, start_at: start, end_at: end, timezone: tz };
    const done = await relocate(admin, cfg, l, team.get(id)!, b, next, mates(l, hosts, id));
    await forgetBusy(admin, [...need, b.member_id]);
    return await moved(admin, b, done, team.get(id)!, row);
  } catch (e) { await release(admin, held); if (e instanceof UnipileError) { console.error("booking: mover", e.status, e.type); throw new Fail("calendar", 502, "Google Calendar no ha dejado cambiarla. Inténtalo otra vez."); } throw e; }
}
/** Al confirmar, la reunión sale con «✓» en el Google Calendar de quien atiende. Google no deja contestar por el
 *  invitado, y no se avisa a nadie: es solo una marca. En grupo no, que es de varios. */
export async function markConfirmed(admin: Admin, b: Booking, l: BookingLink): Promise<void> {
  const cfg = await cfgOf(admin);
  if (!cfg || !b.event_id || !b.account_id || !b.calendar_id || b.link_type === "grupo") return;
  await unipile(cfg, "PATCH", `${eventsPath(eventRef(b))}/${enc(b.event_id)}`, { json: { title: `✓ ${linkEventTexts(l, guestOf(b), [], b.start_at, b.manage_token, l.timezone).title}`, notify: "none" } });
}
/** Pasa la reunión a otra persona, a la misma hora. */
export async function transfer(admin: Admin, b: Booking, row: LinkRow, team: Team, to: string): Promise<Booking> {
  const h = team.get(to), cfg = await cfgOf(admin), l = linkOf(row);
  if (!cfg || !h?.target) throw new CalendarDown(NO_CALENDAR);
  if (l.type === "equipo" || l.type === "grupo") throw new Fail("bad_request", 400, "Esta reunión es de varias personas: no se puede pasar a otra.");
  if (!(await freeAt(admin, cfg, l, [h], b)).includes(to)) throw new Fail("slot_taken", 409, `${h.m.name} ya tiene algo a esa hora.`);
  const held = await hold(admin, [to], b.start_at, b.end_at, 0, { skip: b.id });
  if (!held) throw new Fail("slot_taken", 409, "Esa hora se está reservando ahora mismo.");
  try {
    const done = await relocate(admin, cfg, l, h, b, b, []);
    await forgetBusy(admin, [to, b.member_id]);
    return await moved(admin, b, done, h, row);
  } catch (e) { await release(admin, held); if (e instanceof UnipileError) throw new CalendarDown("Google Calendar no ha dejado pasarla. Inténtalo otra vez."); throw e; }
}
/** Quién está libre a la hora de esta cita (aunque sea fuera de su horario: lo decide el dueño). */
export async function freeAt(admin: Admin, cfg: UnipileConfig, l: BookingLink, hosts: Host[], b: Booking): Promise<string[]> {
  if (!hosts.length) return [];
  const a = await availability(admin, cfg, { ...l, type: "turnos" }, hosts, { fresh: true, minutes: minutesOf(b), skip: b }).catch((e) => { if (e instanceof CalendarDown) return null; throw e; });
  if (!a) return [];
  return hosts.map((h) => h.m.id).filter((id) => a.busy[id] && !a.busy[id].some((x) => x.start < Date.parse(b.end_at) && x.end > Date.parse(b.start_at)));
}

/** Lleva la cita a su nueva hora: en el mismo calendario se cambia el evento; en otro, se crea allí y luego se quita el de antes. */
async function relocate(admin: Admin, cfg: UnipileConfig, l: BookingLink, h: Host, old: Booking, next: Booking, others: string[]): Promise<Booking> {
  const same = h.target!.account_id === old.account_id && h.target!.calendar_id === old.calendar_id;
  if (h.m.id === old.member_id && old.event_id) {
    const t = linkEventTexts(l, guestOf(next), next.answers || [], next.start_at, next.manage_token, l.timezone);
    await unipile(cfg, "PATCH", `${eventsPath(same ? h.target! : eventRef(old))}/${enc(old.event_id)}`, { json: { start: when(next.start_at), end: when(next.end_at), timezone: l.timezone, body: t.body, ...(old.confirmed_at ? { title: t.title } : {}), notify: "all" } });
    return next;
  }
  const done = await place(admin, cfg, l, h, next, others);
  if (!old.event_id) return done;
  try { await cancelEvent(cfg, old); return done; }
  catch (e) {
    // La de antes no se deja quitar: se deshace la nueva. Nunca se quedan dos reuniones en pie.
    await cancelEvent(cfg, done).catch((x) => console.error("booking: deshacer la nueva", (x as Error).message));
    await putBack(admin, old, done);
    throw e;
  }
}
async function putBack(admin: Admin, old: Booking, next: Booking) {
  const { status, member_id, member_ids, account_id, calendar_id, event_id, event_uid, meeting_url } = old;
  await admin.from("bookings").update({ status, member_id, member_ids, account_id, calendar_id, event_id, event_uid, meeting_url, updated_at: iso() }).eq("id", old.id);
  if (next.event_uid !== old.event_uid) await offFollowup(admin, next);
  await forgetBusy(admin, [old.member_id, next.member_id]);
}
async function moved(admin: Admin, old: Booking, next: Booking, h: Host, row: LinkRow): Promise<Booking> {
  // Los avisos de antes de la reunión vuelven a empezar con la hora nueva.
  const follow_state = old.start_at !== next.start_at ? afterMove(next.follow_state) : { ...(next.follow_state || {}) };
  const patch = { start_at: next.start_at, end_at: next.end_at, timezone: next.timezone, moves: old.moves + (old.start_at === next.start_at ? 0 : 1), partstat: "NEEDS-ACTION", confirmed_at: null, follow_state, outcome: null, outcome_at: null, follow_error: null };
  await admin.from("bookings").update({ ...patch, updated_at: iso() }).eq("id", next.id);
  await dropHolds(admin, old.member_id, old.start_at);
  if (old.event_uid !== next.event_uid) await offFollowup(admin, old);
  const b = { ...next, ...patch };
  await toFollowup(admin, b, h, row, true);
  return b;
}
/** Quita a una persona de una reunión: si era la última (o no es de grupo), se cancela el evento. En grupo va por
 *  turnos, y `then` (apuntarlo en la reserva) pasa dentro del turno: el siguiente ya lo ve. */
async function leave(admin: Admin, cfg: UnipileConfig, b: Booking, then?: () => Promise<void>) {
  if (!b.event_id || !b.account_id) return await then?.();
  if (b.link_type !== "grupo") { await cancelEvent(cfg, b); return await then?.(); }
  const turn = b.member_id ? await groupTurn(admin, b.member_id, b.start_at, b.end_at) : null;
  if (b.member_id && !turn) throw new CalendarDown("Alguien más se está apuntando ahora mismo. Prueba otra vez en unos segundos.");
  try {
    if (!(await sameEvent(admin, b)).length) await cancelEvent(cfg, b);
    else {
      try { await setSeat(cfg, b, b.email, false); }
      catch (e) { if (!(e instanceof Fail) && !(e instanceof UnipileError && (await isGone(cfg, b)))) throw e instanceof UnipileError ? new CalendarDown(NO_CANCEL) : e; }
    }
    await then?.();
  } finally { await release(admin, turn); }
}
export async function cancel(admin: Admin, b: Booking, by: "guest" | "host"): Promise<void> {
  const off = async () => { const { error } = await admin.from("bookings").update({ status: "cancelled", cancelled_by: by, updated_at: iso() }).eq("id", b.id); if (error) throw error; };
  if (b.status === "confirmed") {
    const cfg = await cfgOf(admin);
    if (!cfg || !b.event_id) throw new CalendarDown(RECONNECT);
    await leave(admin, cfg, b, off);
  } else await off();
  await offFollowup(admin, b);
  await dropHolds(admin, b.member_id, b.start_at);
  await forgetBusy(admin, b.member_ids);
}
export const whenText = (b: Booking, tz: string) => `${dayIn(b.start_at, tz)}, ${bothHours(b.start_at, b.timezone, tz)}`;
