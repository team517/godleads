// Repaso de cada 5 minutos: (1) lo que se ha movido, cancelado o aceptado en Google se apunta en la reserva,
// esté en el calendario de quien esté; (2) sale el correo del seguimiento del enlace que toque.
import { sendSmtpReply } from "../_shared/smtp.ts";
import { unipile, UnipileError, type UnipileConfig } from "../_shared/unipile.ts";
import { bodyHtml, upDateIso } from "../_shared/gcal.ts";
import { manageUrl, realName } from "../_shared/booking.ts";
import { afterMove, askConfirm, calMail, dueStep, fillStep, firstAsk, firstOf, inLang, LINK_TEXT, saidOf, stepName, stepText, type BookingLink } from "../_shared/booking-links.ts";
import { accent, BRAND_COLOR } from "../_shared/booking-look.ts";
import { cfgOf, DAY, enc, eventsPath, iso, linkOf, listEvents, LINK_COLS, loadTeam, RECONNECT, type Admin, type Booking, type CalEvent, type Host, type LinkRow, type Team } from "./base.ts";
import { linkUrl } from "./core.ts";

const PART: Record<string, string> = { yes: "ACCEPTED", no: "DECLINED", maybe: "TENTATIVE", noreply: "NEEDS-ACTION" };
const RETRY_MS = 60 * 60_000, MAX_MAILS = 40;

type Mailbox = { id: string; email: string; first_name: string | null; last_name: string | null; smtp_host: string; smtp_port: number; smtp_username: string; smtp_password: string; signature_html: string | null; status: string };
const BOX_COLS = "id, email, first_name, last_name, smtp_host, smtp_port, smtp_username, smtp_password, signature_html, status";
/** Desde dónde se escribe: el correo elegido en el enlace, el de quien atiende o el de Seguimiento. */
async function mailboxFor(admin: Admin, userId: string, l: BookingLink, h: Host | null): Promise<Mailbox | null> {
  const [{ data }, { data: conn }] = await Promise.all([
    admin.from("email_accounts").select(BOX_COLS).eq("user_id", userId).eq("status", "connected"),
    admin.from("gcal_connections").select("mailbox_id").eq("user_id", userId).maybeSingle(),
  ]);
  const boxes = (data || []) as Mailbox[], mail = h?.target?.account_email?.toLowerCase();
  return boxes.find((b) => b.id === l.mailbox_id) || boxes.find((b) => b.email.toLowerCase() === mail) || boxes.find((b) => b.id === conn?.mailbox_id) || null;
}
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
export function mailHtml(text: string, cta: { text: string; url: string; /** El de confirmar va en verde. */ yes?: boolean } | null, signature: string | null, color?: string, links: { url: string; text?: string }[] = []): string {
  const c = accent(color || BRAND_COLOR);
  const btn = cta ? `<p style="margin:20px 0"><a href="${esc(cta.url)}" style="display:inline-block;background:${cta.yes ? "#0B7A45" : c.bg};color:${cta.yes ? "#FFFFFF" : c.on};text-decoration:none;font-weight:bold;padding:11px 18px;border-radius:9px">${esc(cta.text)}</a></p>` : "";
  // Las direcciones que ponemos nosotros se pueden pulsar, y las largas se leen con palabras.
  let html = bodyHtml(text, null);
  for (const l of links) html = html.split(esc(l.url)).join(`<a href="${esc(l.url)}" style="color:${c.ink};font-weight:bold">${esc(l.text || l.url.replace(/^https?:\/\//, ""))}</a>`);
  return html.replace(/<\/div>$/, `${btn}${signature ? `<div>${signature}</div>` : ""}</div>`);
}

/** Manda un paso del seguimiento. Se aparta antes de enviar: dos repasos a la vez no lo mandan dos veces. */
/** Con quién firma el correo: su nombre o, si aún no lo ha escrito, la marca del enlace. */
const hostIn = (h: Host | null, l: BookingLink) => realName(h?.m.name) || l.brand || "Funnyleads";

export async function sendStep(admin: Admin, b: Booking, row: LinkRow, h: Host | null, id: string): Promise<boolean> {
  const l = linkOf(row), now = iso();
  const { data: got } = await admin.from("bookings").update({ sending_at: now }).eq("id", b.id).or(`sending_at.is.null,sending_at.lt.${iso(Date.now() - 10 * 60_000)}`).select("id, follow_state, status, start_at, confirmed_at, partstat");
  if (!got?.length) return false;
  const state = { ...((got[0].follow_state || {}) as Booking["follow_state"]) };
  const done = async (patch: Record<string, unknown>) => { await admin.from("bookings").update({ sending_at: null, updated_at: iso(), ...patch }).eq("id", b.id); };
  // Mientras se leía Google pudo cancelarse o cambiar de hora: entonces este correo ya no toca.
  if (state[id] || got[0].status !== "confirmed" || Date.parse(got[0].start_at) !== Date.parse(b.start_at)) { await done({}); return false; }
  const box = await mailboxFor(admin, b.user_id, l, h);
  if (!box) { await done({ follow_error: "No hay un correo desde el que escribir: elígelo en el paso Seguimiento del enlace.", follow_error_at: now }); return false; }
  // Si confirma entre medias, este correo ya no se lo pide.
  const said = saidOf(got[0]);
  if (id === "cal" && said === "cal") { await done({}); return false; }
  const t = id === "cal" ? calMail(said, b.lang) : askConfirm(stepText(l.follow, id, b.lang), said, firstAsk(l.follow, state, id));
  // Lo que abra desde el correo sale en el idioma en el que reservó.
  const mine = `${manageUrl(b.manage_token)}&l=${b.lang}`, change = `${mine}&cambiar=1`, book = `${linkUrl(row)}?l=${b.lang}`;
  const v = { change, book, name: b.name, first: b.first_name, company: b.company, start_at: b.start_at, timezone: b.timezone, lang: t.lang, host: hostIn(h, l), host_tz: l.timezone, title: inLang(l, l.title, t.lang), minutes: Math.round((Date.parse(b.end_at) - Date.parse(b.start_at)) / 60_000), link: b.meeting_url };
  const step = l.follow.steps.find((s) => s.id === id);
  const subject = fillStep(t.subject, v), text = fillStep(t.body, v);
  const url = { cita: mine, confirmar: `${mine}&ok=1`, aceptar: `${mine}&cal=1`, entrar: b.meeting_url, reservar: book, no: null }[t.btn];
  const links = [{ url: change, text: LINK_TEXT[t.lang].change }, { url: book, text: LINK_TEXT[t.lang].book }, ...(b.meeting_url ? [{ url: b.meeting_url }] : [])];
  const from = [box.first_name, box.last_name].filter(Boolean).join(" ").trim() || hostIn(h, l) || null;
  const r = await sendSmtpReply(box.smtp_host, box.smtp_port, box.smtp_username, box.smtp_password, box.email, b.email, subject, mailHtml(text, t.cta && url ? { text: t.cta, url, yes: t.btn === "confirmar" || t.btn === "aceptar" } : null, box.signature_html, l.color, links), null, null, from);
  if (r.ok) { state[id] = { at: iso() }; await done({ follow_state: state, follow_error: null, follow_error_at: null }); }
  else await done({ follow_error: (r.error || "No se pudo enviar").slice(0, 300), follow_error_at: iso() });
  const { data: m } = b.event_uid ? await admin.from("gcal_meetings").select("id").eq("user_id", b.user_id).eq("event_uid", b.event_uid).eq("attendee_email", b.email).maybeSingle() : { data: null };
  await admin.from("gcal_mail_log").insert({ user_id: b.user_id, meeting_id: m?.id || null, kind: "flow", step_id: id, step_name: step ? stepName(step) : id === "cal" ? "Aceptar en su calendario" : "Confirmación", to_email: b.email, from_email: box.email, subject, body: text, manual: false, ok: r.ok, error: r.ok ? null : (r.error || "").slice(0, 300) });
  return r.ok;
}

/** ¿Sobra el paso? El de «solo si no contesta», si ya contestó; y otra hora, a quien ya volvió a reservar. */
async function pointless(admin: Admin, b: Booking, l: BookingLink, id: string): Promise<boolean> {
  const s = l.follow.steps.find((x) => x.id === id);
  if (s?.quiet) {
    const { data } = await admin.from("inbox_messages").select("id").eq("user_id", b.user_id).eq("from_email", b.email).eq("is_sent", false).gt("received_at", b.end_at).limit(1);
    if (data?.length) return true;
  }
  if (s?.when === "novino") {
    const { data } = await admin.from("bookings").select("id").eq("user_id", b.user_id).eq("email", b.email).in("status", ["confirmed", "review"]).gt("start_at", b.start_at).limit(1);
    return !!data?.length;
  }
  return false;
}

/** Pone una reserva al día con lo que dice Google, que manda en la hora, en si sigue en pie y en si aceptó. */
async function apply(admin: Admin, b: Booking, ev: CalEvent | null): Promise<Booking> {
  // Solo si la reserva sigue como se leyó: si entre tanto ha pasado a otra persona o a otra hora, este evento es el viejo.
  const save = async (p: Record<string, unknown>): Promise<boolean> => {
    const { data } = await admin.from("bookings").update({ ...p, updated_at: iso() }).eq("id", b.id).eq("event_id", b.event_id).eq("start_at", b.start_at).eq("status", "confirmed").select("id");
    return !!data?.length;
  };
  const stale = { ...b, status: "stale" };
  if (!ev || ev.is_cancelled) {
    if (!(await save({ status: "cancelled", cancelled_by: "host" }))) return stale;
    if (b.event_uid) await admin.from("gcal_meetings").update({ event_status: "cancelled", updated_at: iso() }).eq("user_id", b.user_id).eq("event_uid", b.event_uid).eq("attendee_email", b.email);
    return { ...b, status: "cancelled" };
  }
  const s = upDateIso(ev.start, ev.timezone || null).iso, e = upDateIso(ev.end, ev.timezone || null).iso;
  const who = (ev.attendees || []).find((a) => a.email?.toLowerCase() === b.email);
  const patch: Partial<Booking> = {};
  if (s && e && Math.abs(Date.parse(s) - Date.parse(b.start_at)) > 60_000) {
    Object.assign(patch, { start_at: s, end_at: e, follow_state: afterMove(b.follow_state), confirmed_at: null, outcome: null, outcome_at: null });
  }
  const part = PART[who?.response_status || ""];
  if (part && part !== b.partstat) patch.partstat = part;
  if (ev.conference?.url && ev.conference.url !== b.meeting_url) patch.meeting_url = ev.conference.url;
  if (!Object.keys(patch).length) return b;
  if (!(await save(patch))) return stale;
  if (b.event_uid) {
    const { follow_state: _f, confirmed_at: _c, ...g } = patch;
    await admin.from("gcal_meetings").update({ ...g, updated_at: iso() }).eq("user_id", b.user_id).eq("event_uid", b.event_uid).eq("attendee_email", b.email);
  }
  return { ...b, ...patch };
}

/** Mira en Google si acaba de aceptar: así la página se lo dice en el momento, sin esperar al repaso. */
export async function checkCalendar(admin: Admin, b: Booking): Promise<Booking> {
  const cfg = await cfgOf(admin);
  if (!cfg || b.status !== "confirmed" || b.partstat === "ACCEPTED" || !b.event_id || !b.account_id || !b.calendar_id) return b;
  try {
    const n = await apply(admin, b, await unipile<CalEvent>(cfg, "GET", `${eventsPath({ account_id: b.account_id, calendar_id: b.calendar_id })}/${enc(b.event_id)}`));
    return n.status === "stale" ? b : n;
  } catch (e) { console.warn("booking: mirar si ha aceptado", e instanceof UnipileError ? e.status : (e as Error).message); return b; }
}

/** Lee de una vez cada calendario con reuniones próximas y pone al día todas las suyas. */
export async function syncBookings(admin: Admin, cfg: UnipileConfig, list: Booking[], deadline: number): Promise<Booking[]> {
  const groups = new Map<string, Booking[]>();
  for (const b of list) if (b.account_id && b.calendar_id && b.event_id) { const k = `${b.account_id}|${b.calendar_id}`; groups.set(k, [...(groups.get(k) || []), b]); }
  const out = new Map(list.map((b) => [b.id, b]));
  for (const g of groups.values()) {
    if (Date.now() > deadline) break;
    const ref = { account_id: g[0].account_id!, calendar_id: g[0].calendar_id! };
    try {
      const starts = g.map((b) => Date.parse(b.start_at));
      const byId = new Map((await listEvents(cfg, ref, Math.min(...starts) - DAY, Math.max(...starts) + DAY)).map((e) => [e.id, e]));
      for (const b of g) {
        let ev: CalEvent | null | undefined = byId.get(b.event_id!);
        // No sale en la lista: o se ha borrado o se ha movido lejos. Se pregunta por ella antes de darla por cancelada.
        if (!ev) {
          try { ev = await unipile<CalEvent>(cfg, "GET", `${eventsPath(ref)}/${enc(b.event_id!)}`); }
          catch (e) { if (e instanceof UnipileError && (e.status === 404 || e.status === 410)) ev = null; else continue; }
        }
        out.set(b.id, await apply(admin, b, ev));
      }
    } catch (e) {
      const gone = e instanceof UnipileError && (e.status === 401 || e.status === 404);
      if (gone) await admin.from("booking_calendars").update({ last_error: RECONNECT }).eq("account_id", ref.account_id).eq("calendar_id", ref.calendar_id);
      console.error("booking: sync", e instanceof UnipileError ? e.status : (e as Error).message);
    }
  }
  return [...out.values()];
}

export async function runFollow(admin: Admin): Promise<{ synced: number; sent: number }> {
  const deadline = Date.now() + 50_000, now = Date.now();
  const [{ data: up }, { data: past }, { data: rows }] = await Promise.all([
    admin.from("bookings").select("*").eq("status", "confirmed").gt("start_at", iso(now - 3_600_000)).order("start_at").limit(1000),
    // Después de la reunión solo sale algo cuando se ha marcado si vino.
    admin.from("bookings").select("*").eq("status", "confirmed").gt("outcome_at", iso(now - 35 * DAY)).order("start_at").limit(1000),
    admin.from("booking_links").select(LINK_COLS),
  ]);
  const links = new Map(((rows || []) as LinkRow[]).map((r) => [r.id, r]));
  const cfg = await cfgOf(admin);
  const next = cfg ? await syncBookings(admin, cfg, (up || []) as Booking[], now + 25_000) : ((up || []) as Booking[]);
  const seen = new Set(next.map((b) => b.id));
  const teams = new Map<string, Team>();
  let sent = 0;
  for (const b of [...next, ...((past || []) as Booking[]).filter((x) => !seen.has(x.id))]) {
    if (Date.now() > deadline || sent >= MAX_MAILS) break;
    const row = links.get(b.link_id || "");
    if (!row || b.status !== "confirmed") continue;
    if (b.follow_error_at && now - Date.parse(b.follow_error_at) < RETRY_MS) continue;
    const l = linkOf(row), id = dueStep(l.follow, b, now);
    if (!id) continue;
    if (await pointless(admin, b, l, id)) { await admin.from("bookings").update({ follow_state: { ...b.follow_state, [id]: { at: iso(), skipped: true } } }).eq("id", b.id); continue; }
    if (!teams.has(b.user_id)) teams.set(b.user_id, await loadTeam(admin, b.user_id));
    if (await sendStep(admin, b, row, teams.get(b.user_id)!.get(b.member_id || "") || null, id)) sent++;
  }
  return { synced: next.length, sent };
}

/** Correo suelto a quien pidió hora y no se le ha aceptado. */
export async function sendDecline(admin: Admin, b: Booking, row: LinkRow | null, h: Host | null): Promise<boolean> {
  if (!row) return false;
  const l = linkOf(row), box = await mailboxFor(admin, b.user_id, l, h);
  if (!box) return false;
  const en = b.lang === "en", first = b.first_name || firstOf(b.name);
  const text = en
    ? `Hi ${first},\n\nThank you for your interest. We can't take the meeting you asked for this time.\n\nIf anything changes, just reply to this email.`
    : `Hola ${first},\n\nGracias por tu interés. Esta vez no podemos atender la reunión que pediste.\n\nSi cambia algo, responde a este correo.`;
  const from = [box.first_name, box.last_name].filter(Boolean).join(" ").trim() || hostIn(h, l) || null;
  const r = await sendSmtpReply(box.smtp_host, box.smtp_port, box.smtp_username, box.smtp_password, box.email, b.email, en ? "About your meeting request" : "Sobre la reunión que pediste", mailHtml(text, null, box.signature_html), null, null, from);
  return r.ok;
}
