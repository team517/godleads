// Reuniones propias, tipo Calendly (22-12-2026).
//   Pública (sin sesión): info · slots · book · manage · confirm · rsvp · reschedule · cancel. Con la cita ya hecha,
//     quien reservó entra con el código que va en su invitación.
//   Trabajador (con su enlace de invitación): invite · invite_connect · invite_calendar · invite_remove.
//   Portal (admin): todo lo de panel.ts.
//   Cron (cada 5 minutos): pone al día lo que cambia en Google y manda el seguimiento.
//   GET ?via=…: la vuelta de Google al conectar un calendario.
// Al reservar se crea el evento en el Google Calendar de quien atiende (por Unipile) con enlace de Meet, y
// Google manda la invitación. También se apunta en gcal_meetings (Seguimiento y Embudo) y en el CRM.
// Regla: si no se puede leer el calendario de alguien, esa persona NO ofrece horas (mejor ninguna que una ocupada).
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.2";
import { cronOrServiceAuthorised, userFromRequest, unauthorized } from "../_shared/cron-auth.ts";
import { cleanGuest, guestEventUrl, realName, validTz } from "../_shared/booking.ts";
import { answers, firstOf, inLang, publicTexts, UUID_RE, type AnswerResult, type BookingLink } from "../_shared/booking-links.ts";
import { CalendarDown, cfgOf, cors, DAY, Fail, fail, findLink, hostsOf, iso, json, linkById, linkOf, LINK_COLS, loadTeam, NO_CALENDAR, SERVICE_ROLE, SUPABASE_URL, type Admin, type Booking, type Host, type LinkRow, type Member, type Team } from "./base.ts";
import { availability, book, cancel, candidates, markConfirmed, minutesOf, move, moveSlots, push, slotsOf, toCrm, whenText } from "./core.ts";
import { afterBooked, PANEL, panel, removeAccount, setCalendar, translateOne } from "./panel.ts";
import { callback, connectUrl } from "./connect.ts";
import { checkCalendar, runFollow } from "./follow.ts";
import { importEvents } from "./events.ts";

// Una persona puede reservar las que quiera, también con el mismo correo. Estos topes solo paran a un robot que
// quisiera llenar la agenda (y mandar invitaciones de Google a desconocidos): nadie llega a ellos reservando.
const MAX_PER_IP_DAY = 40, MAX_PER_PAGE_DAY = 300, MAX_MOVES = 20;

async function ipHash(req: Request): Promise<string | null> {
  const ip = (req.headers.get("x-forwarded-for") || "").split(",")[0].trim();
  if (!ip) return null;
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`booking:${SERVICE_ROLE}:${ip}`));
  return [...new Uint8Array(d)].slice(0, 16).map((x) => x.toString(16).padStart(2, "0")).join("");
}
/** El correo y el CRM, sin hacer esperar a quien reserva. */
async function later(p: Promise<unknown>) {
  const rt = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  const safe = p.catch((e) => console.error("booking: después", (e as Error)?.message || e));
  if (rt?.waitUntil) rt.waitUntil(safe); else await safe;
}
async function byToken(admin: Admin, token: unknown): Promise<Booking | null> {
  if (!UUID_RE.test(String(token || ""))) return null;
  const { data } = await admin.from("bookings").select("*").eq("manage_token", String(token)).maybeSingle();
  return data && ["confirmed", "review", "cancelled"].includes(data.status) ? (data as Booking) : null;
}
/** La reserva que esta misma persona acaba de hacer a esa hora. Si aún se está creando, espera a que acabe. */
async function sameAgain(admin: Admin, link: string, email: string, start: string, ip: string): Promise<Booking | null> {
  for (let n = 0; n < 6; n++) {
    const { data } = await admin.from("bookings").select("*").eq("link_id", link).eq("email", email).eq("start_at", start).eq("ip_hash", ip).in("status", ["pending", "confirmed", "review"]).gt("created_at", iso(Date.now() - 10 * 60_000)).limit(5);
    const list = (data || []) as Booking[], ok = list.find((b) => b.status !== "pending");
    if (ok || !list.length) return ok || null;
    await new Promise((r) => setTimeout(r, 1500));
  }
  return null;
}
const face = (h: Host) => ({ name: realName(h.m.name), photo: h.m.photo });
function publicBooking(b: Booking, l: BookingLink | null, team: Team) {
  const h = team.get(b.member_id || "");
  return {
    token: b.manage_token, name: b.name, first: b.first_name || firstOf(b.name), email: b.email, guests: b.guests || [], timezone: b.timezone, start_at: b.start_at, end_at: b.end_at, status: b.status, meeting_url: b.meeting_url, minutes: minutesOf(b), past: Date.parse(b.end_at) < Date.now(),
    confirmed: !!b.confirmed_at || b.partstat === "ACCEPTED", in_cal: b.partstat === "ACCEPTED", cal_url: b.status === "confirmed" ? guestEventUrl(b.event_id, b.email) : null, title: b.title, en: l?.en?.[b.title] ? { [b.title]: l.en[b.title] } : {}, type: b.link_type, place: b.place, address: b.place === "sitio" ? l?.address || null : null, host_timezone: l?.timezone || b.timezone,
    logo: l?.logo || null, brand: l?.brand || null, color: l?.color,
    hosts: b.link_type === "equipo" && l ? hostsOf(l, team).map(face) : h ? [face(h)] : [],
  };
}
const guestsOn = (l: BookingLink) => l.ask_guests && l.type !== "grupo";
/** Lo que se enseña del enlace. Las reglas de cada respuesta NO salen: nadie ve qué contestar para pasar. */
const publicLink = (l: BookingLink, team: Team) => ({
  active: true, type: l.type, title: l.title, description: l.description, timezone: l.timezone, minutes: l.minutes, place: l.place, address: l.place === "sitio" ? l.address : null, max_days: l.max_days, when: l.when,
  ask_phone: l.place === "tel" && !l.questions.some((q) => q.kind === "tel"), hosts: l.faces ? hostsOf(l, team).map(face) : [],
  questions: l.questions.map((q) => ({ id: q.id, kind: q.kind, text: q.text, options: q.options.map((o) => o.text), optional: !!q.optional })), logo: l.logo, brand: l.brand, color: l.color, ask_guests: guestsOn(l), ask_company: l.ask_company, ask_notes: l.ask_notes,
  en: Object.fromEntries(publicTexts(l).filter((s) => l.en?.[s]).map((s) => [s, l.en[s]])),
});
const nofitOf = (l: BookingLink) => ({ kind: l.nofit, text: l.nofit_text, text_en: l.nofit_text ? inLang(l, l.nofit_text, "en") : null, url: l.nofit === "web" ? l.nofit_url : null });
/** Quien atiende por respuesta, si tiene calendario; si aún no lo ha conectado, le toca a otro. */
const memberOf = (a: AnswerResult, team: Team) => (a.member && team.get(a.member)?.target ? a.member : null);

async function invited(admin: Admin, token: unknown): Promise<{ m: Member; h: Host }> {
  if (!UUID_RE.test(String(token || ""))) throw new Fail("not_found", 404);
  const { data } = await admin.from("booking_members").select("*").eq("invite_token", String(token)).eq("removed", false).maybeSingle();
  const m = data as Member | null;
  if (!m || !(Date.parse(m.invite_expires_at || "") > Date.now())) throw new Fail("not_found", 404);
  const h = (await loadTeam(admin, m.user_id)).get(m.id);
  if (!h) throw new Fail("not_found", 404);
  return { m, h };
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const admin: Admin = createClient(SUPABASE_URL, SERVICE_ROLE, { auth: { persistSession: false } });
  if (req.method === "GET") { const u = new URL(req.url); return u.searchParams.get("via") ? await callback(admin, u) : fail("method", 405); }
  if (req.method !== "POST") return fail("method", 405);
  // deno-lint-ignore no-explicit-any
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  let body: any = {};
  try { const raw = await req.text(); if (raw.length > 180_000) return fail("too_big", 413); body = JSON.parse(raw || "{}") || {}; if (raw.length > 30_000 && !["save_member", "save_link"].includes(body.action)) return fail("too_big", 413); } catch { return fail("bad_request"); }
  const action = String(body.action || "");

  try {
    if (!action) {
      if (!cronOrServiceAuthorised(req, body)) return unauthorized(cors);
      const done = await runFollow(admin);
      const events = await importEvents(admin, Date.now() + 25_000).catch((e) => { console.error("booking: reuniones del equipo", (e as Error)?.message || e); return 0; });
      const { data: rows } = await admin.from("booking_links").select(LINK_COLS).eq("active", true);
      const english = await translateOne(admin, (rows || []) as LinkRow[]).catch((e) => { console.error("booking: inglés", (e as Error)?.message || e); return false; });
      return json({ ok: true, ...done, events, english });
    }

    /* ===== Portal (admin) ===== */
    if (PANEL.includes(action)) {
      const user = await userFromRequest(req);
      if (!user) return unauthorized(cors);
      const { data: roles } = await admin.from("user_roles").select("role").eq("user_id", user.id).eq("role", "admin").limit(1);
      if (!roles?.length) return fail("forbidden", 403, "Solo para administradores.");
      return await panel(admin, user.id, action, body, req.headers.get("Authorization") || "");
    }

    /* ===== Trabajador invitado ===== */
    if (action.startsWith("invite_") || action === "invite_info") {
      const { m, h } = await invited(admin, body.token);
      if (action === "invite_connect") return json({ url: await connectUrl(admin, m, true) });
      if (action === "invite_calendar") await setCalendar(admin, h, body.id, body);
      else if (action === "invite_remove") await removeAccount(admin, h, String(body.account_id || ""));
      const now = action === "invite_info" ? h : (await loadTeam(admin, m.user_id)).get(m.id)!;
      return json({ name: m.name, photo: m.photo, calendars: now.cals.map((c) => ({ id: c.id, account_id: c.account_id, email: c.account_email, name: c.name, writable: c.writable, check_busy: c.check_busy, is_target: c.is_target, last_error: c.last_error })) });
    }

    /* ===== Pública ===== */
    const slug = String(body.slug || "").toLowerCase().slice(0, 40);
    const open = async (): Promise<{ row: LinkRow; l: BookingLink; team: Team }> => {
      const row = await findLink(admin, slug), l = row && linkOf(row);
      if (!row || !l?.active) throw new Fail("closed", 404);
      return { row, l, team: await loadTeam(admin, row.user_id) };
    };

    if (action === "info") {
      const row = await findLink(admin, slug), l = row && linkOf(row);
      if (!row || !l?.active) return json({ active: false });
      return json(publicLink(l, await loadTeam(admin, row.user_id)));
    }

    if (action === "slots") {
      if (body.token) {
        // Al cambiar una cita, las horas son las de quien la atiende (o su equipo) y su duración.
        const b = await byToken(admin, body.token), row = b && (await linkById(admin, b.link_id));
        if (!b || b.status !== "confirmed") return fail("not_found", 404);
        if (!row) return fail("closed", 404);
        return json({ slots: (await moveSlots(admin, b, linkOf(row), await loadTeam(admin, b.user_id), { fresh: false })).slots });
      }
      const { l, team } = await open();
      let member: string | null = null;
      if (l.questions.length && l.when === "antes") {
        const a = answers(l, body.answers);
        if (a.missing) return fail("bad_answer", 400, "bad_answer", { question: a.missing });
        if (!a.fits && l.nofit !== "yo") return json({ slots: [], nofit: nofitOf(l) });
        member = memberOf(a, team);
      }
      const cfg = await cfgOf(admin);
      if (!cfg) throw new CalendarDown(NO_CALENDAR);
      return json({ slots: slotsOf(l, await availability(admin, cfg, l, candidates(l, team, member), { fresh: false })) });
    }

    if (action === "book") {
      // Aquí había una casilla trampa («website»): la rellenaba el autocompletado del navegador y una persona de verdad
      // se quedaba sin reunión y sin aviso. Lo que llegue en ella no se mira.
      const { row, l, team } = await open();
      const a = answers(l, body.answers);
      if (a.missing) return fail("bad_answer", 400, "bad_answer", { question: a.missing });
      const phone = body.phone || a.list.find((x) => x.kind === "tel")?.a || "";
      const { guest, error } = cleanGuest({ ...body, timezone: validTz(body.timezone) ? body.timezone : l.timezone, phone, guests: guestsOn(l) ? body.guests : [] }, { ask_phone: l.place === "tel" });
      if (!guest) return fail(`bad_${error}`);
      if (!a.fits && l.nofit !== "yo") return json({ ok: false, nofit: nofitOf(l) });
      const t = Date.parse(String(body.start || ""));
      if (!Number.isFinite(t)) return fail("bad_request");

      const ip = await ipHash(req), since = iso(Date.now() - DAY);
      const count = (q: Admin) => q.then((r: { count: number | null }) => r.count || 0);
      const base = () => admin.from("bookings").select("id", { count: "exact", head: true }).eq("user_id", row.user_id);
      // Se le cortó la conexión y la página lo repite: es la misma reunión, no otra (ni «esa hora está cogida»).
      const again = ip ? await sameAgain(admin, l.id!, guest.email, iso(t), ip) : null;
      if (again) return json({ ok: true, booking: publicBooking(again, l, team) });
      const [byIp, byPage] = await Promise.all([
        ip ? count(base().eq("ip_hash", ip).gt("created_at", since)) : 0,
        count(base().gt("created_at", since)),
      ]);
      if (byIp >= MAX_PER_IP_DAY || byPage >= (l.type === "grupo" ? MAX_PER_PAGE_DAY * 4 : MAX_PER_PAGE_DAY)) return fail("too_many", 429);

      const b = await book(admin, { row, l, team, guest, list: a.list, member: memberOf(a, team), start: iso(t), end: iso(t + l.minutes * 60_000), review: !a.fits, ip });
      if (b.status === "review") await later(push(row.user_id, `Reunión por decidir: ${b.name}`, `Quiere reservar «${l.title}» el ${whenText(b, l.timezone)}. Acéptala o recházala.`));
      else await later((async () => { await afterBooked(admin, b, row, team); await push(row.user_id, `Reunión nueva: ${b.name}`, `${l.title}, ${whenText(b, l.timezone)}${realName(team.get(b.member_id || "")?.m.name) ? `, con ${team.get(b.member_id || "")!.m.name}` : ""}`); })());
      return json({ ok: true, booking: publicBooking(b, l, team) });
    }

    if (["manage", "confirm", "rsvp", "cancel", "reschedule"].includes(action)) {
      const b = await byToken(admin, body.token);
      if (!b) return fail("not_found", 404);
      const [row, team] = await Promise.all([linkById(admin, b.link_id), loadTeam(admin, b.user_id)]);
      const l = row && linkOf(row);
      const tz = l?.timezone || b.timezone;
      if (action === "manage") return json({ booking: publicBooking(b, l, team), can_move: !!l?.active && b.status === "confirmed", slug: row && !row.is_main ? row.slug : "" });
      if (action === "rsvp") return json({ ok: true, booking: publicBooking(Date.parse(b.start_at) < Date.now() ? b : await checkCalendar(admin, b), l, team) });
      if (b.status !== "confirmed" && !(b.status === "review" && action === "cancel")) return fail("cancelled", 409);
      if (Date.parse(b.start_at) < Date.now()) return fail("past", 409);

      if (action === "confirm") {
        const at = b.confirmed_at || iso();
        if (!b.confirmed_at) {
          await admin.from("bookings").update({ confirmed_at: at, updated_at: at }).eq("id", b.id);
          await toCrm(admin, b, "Ha confirmado que vendrá a la reunión", false);
          if (l) await later(markConfirmed(admin, b, l));
        }
        return json({ ok: true, booking: publicBooking({ ...b, confirmed_at: at }, l, team) });
      }
      if (action === "cancel") {
        await cancel(admin, b, "guest");
        await toCrm(admin, b, `Ha cancelado la reunión del ${whenText(b, tz)}`, false);
        await later(push(b.user_id, `Reunión cancelada: ${b.name}`, `Era el ${whenText(b, tz)}.`));
        return json({ ok: true, booking: publicBooking({ ...b, status: "cancelled" }, l, team) });
      }
      if (!row || !l?.active) return fail("closed", 404);
      if (b.moves >= MAX_MOVES) return fail("too_many", 429);
      const t = Date.parse(String(body.start || ""));
      if (!Number.isFinite(t)) return fail("bad_request");
      const next = await move(admin, b, row, team, iso(t), validTz(body.timezone) ? body.timezone : b.timezone, false);
      await toCrm(admin, next, `Ha cambiado la reunión al ${whenText(next, tz)}`, true);
      await later(push(b.user_id, `Reunión cambiada: ${b.name}`, `Ahora es el ${whenText(next, tz)}.`));
      return json({ ok: true, booking: publicBooking(next, l, team) });
    }
    return fail("bad_request");
  } catch (e) {
    if (action === "book" && (e instanceof Fail || e instanceof CalendarDown)) console.warn("booking: no reservada", e instanceof Fail ? e.code : "calendar", e.message);
    if (e instanceof Fail) return fail(e.code, e.status, e.message, e.extra);
    if (e instanceof CalendarDown) return fail("calendar", 503, e.message);
    console.error("booking", action, (e as Error)?.message || e);
    return fail("server", 500, "Algo ha fallado. Inténtalo otra vez.");
  }
});
