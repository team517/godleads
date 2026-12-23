// Reservas propias de Funnyleads (22-12-2026): lo que decide qué huecos salen y a qué hora los ve cada
// uno. Puro y sin red: lo usan la función `booking`, la página pública /reunion y Portal › Reuniones.
//
// Todas las horas viajan en UTC. El horario se escribe en la zona del anfitrión y cada persona ve el
// hueco en la suya, así que el cambio de hora de España o de Reino Unido no mueve ninguna cita.
import { localToUtc } from "./calendly.ts";
import { upDateIso, type UpEvent } from "./gcal.ts";

export const BOOKING_URL = "https://www.funnyleads.com/reunion";
/** Página principal: la que sale en /reunion, sin nada más. */
export const MAIN_SLUG = "funnyleads";
const DAY = 86_400_000, MIN = 60_000;

/** Tramos «HH:mm»–«HH:mm» por día ISO: 1 = lunes … 7 = domingo. */
export type Range = [string, string];
export type Week = Record<string, Range[]>;

export interface BookingPage {
  slug: string;
  active: boolean;
  title: string;
  host_name: string;
  description: string | null;
  /** Para quien ve la página en inglés. Sin título propio sale «Meeting with …»; sin texto, nada. */
  title_en: string | null;
  description_en: string | null;
  timezone: string;
  week: Week;
  /** Duraciones que se ofrecen, en minutos. */
  durations: number[];
  /** Cada cuántos minutos empieza un hueco. */
  step_min: number;
  /** Descanso antes y después de cada cita. */
  buffer_min: number;
  /** Antelación mínima, en horas. */
  notice_hours: number;
  /** Hasta cuántos días vista se puede reservar. */
  max_days: number;
  /** Tope de reuniones reservadas al día (0 = sin tope). */
  max_per_day: number;
  /** Días sueltos cerrados, «YYYY-MM-DD» en la zona del anfitrión. */
  blocked: string[];
  ask_phone: boolean;
}

export const DEFAULT_PAGE: BookingPage = {
  slug: MAIN_SLUG, active: false, title: "Reunión con Funnyleads", host_name: "Funnyleads", description: null, title_en: null, description_en: null,
  timezone: "Europe/Madrid",
  week: { "1": [["09:00", "14:00"], ["16:00", "19:00"]], "2": [["09:00", "14:00"], ["16:00", "19:00"]], "3": [["09:00", "14:00"], ["16:00", "19:00"]], "4": [["09:00", "14:00"], ["16:00", "19:00"]], "5": [["09:00", "14:00"]], "6": [], "7": [] },
  durations: [30], step_min: 30, buffer_min: 10, notice_hours: 4, max_days: 30, max_per_day: 0, blocked: ["2026-12-25", "2027-01-01"], ask_phone: false,
};

/* ---------- Zonas horarias ---------- */

export function validTz(tz: unknown): tz is string {
  if (typeof tz !== "string" || !tz || tz.length > 64) return false;
  try { new Intl.DateTimeFormat("en-US", { timeZone: tz }); return true; } catch { return false; }
}

const dtf = new Map<string, Intl.DateTimeFormat>();
function fmt(key: string, make: () => Intl.DateTimeFormat): Intl.DateTimeFormat {
  let f = dtf.get(key);
  if (!f) { f = make(); dtf.set(key, f); }
  return f;
}
/** Día y hora de un instante en una zona: { day: «YYYY-MM-DD», time: «HH:mm» }. */
export function inZone(t: number, tz: string): { day: string; time: string } {
  const p = fmt(`p|${tz}`, () => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })).formatToParts(new Date(t));
  const g = (k: string) => p.find((x) => x.type === k)?.value || "00";
  return { day: `${g("year")}-${g("month")}-${g("day")}`, time: `${g("hour")}:${g("minute")}` };
}
/** Diferencia con UTC en minutos en ese instante (verano e invierno incluidos). */
export function offsetMin(t: number, tz: string): number {
  const { day, time } = inZone(t, tz);
  return Math.round((Date.parse(`${day}T${time}:00Z`) - Math.floor(t / MIN) * MIN) / MIN);
}
export function gmtLabel(t: number, tz: string): string {
  const o = offsetMin(t, tz), a = Math.abs(o);
  return `GMT${o < 0 ? "-" : "+"}${Math.floor(a / 60)}${a % 60 ? `:${String(a % 60).padStart(2, "0")}` : ""}`;
}

export type Lang = "es" | "en";
const CITY_ES: Record<string, string> = {
  "Europe/London": "Londres", "Europe/Paris": "París", "Europe/Berlin": "Berlín", "Europe/Rome": "Roma", "Europe/Lisbon": "Lisboa", "Europe/Dublin": "Dublín",
  "Europe/Brussels": "Bruselas", "Europe/Amsterdam": "Ámsterdam", "Europe/Zurich": "Zúrich", "Europe/Vienna": "Viena", "Europe/Athens": "Atenas", "Europe/Stockholm": "Estocolmo",
  "Europe/Copenhagen": "Copenhague", "Europe/Warsaw": "Varsovia", "Europe/Prague": "Praga", "Europe/Bucharest": "Bucarest", "Europe/Moscow": "Moscú", "Europe/Istanbul": "Estambul",
  "Atlantic/Canary": "Canarias", "America/New_York": "Nueva York", "America/Los_Angeles": "Los Ángeles", "America/Mexico_City": "Ciudad de México", "America/Bogota": "Bogotá",
  "America/Sao_Paulo": "São Paulo", "America/Panama": "Panamá", "Asia/Dubai": "Dubái", "Asia/Tokyo": "Tokio", "Asia/Singapore": "Singapur",
};
const CITY_EN: Record<string, string> = { "Atlantic/Canary": "Canary Islands", "America/New_York": "New York" };
/** «Londres», «Madrid», «Buenos Aires»… */
export function tzCity(tz: string, lang: Lang = "es"): string {
  const known = (lang === "es" ? CITY_ES : CITY_EN)[tz];
  return known || (tz.split("/").pop() || tz).replace(/_/g, " ");
}
export function hourIn(iso: string, tz: string): string { return inZone(Date.parse(iso), tz).time; }
/** El nombre de quien atiende, si es un nombre de verdad: «Tú» es lo que ponemos a quien aún no lo ha escrito. */
export const realName = (n?: string | null): string => { const s = String(n || "").trim(); return /^t[uú]$/i.test(s) ? "" : s; };
/** «martes 12 de enero» / «Tuesday 12 January», en esa zona. */
export function dayIn(iso: string, tz: string, lang: Lang = "es"): string {
  return fmt(`d|${lang}|${tz}`, () => new Intl.DateTimeFormat(lang === "es" ? "es-ES" : "en-GB", { timeZone: tz, weekday: "long", day: "numeric", month: "long" })).format(new Date(iso)).replace(",", "");
}
/** ¿Marcan distinta hora ese día? Madrid y París no; Madrid y Londres sí. */
export function differs(iso: string, a: string, b: string): boolean {
  const t = Date.parse(iso);
  return offsetMin(t, a) !== offsetMin(t, b);
}

/* ---------- Lo que ya está ocupado ---------- */

export interface Busy { start: number; end: number }

/** Eventos de Google (vía Unipile) → tramos ocupados. Cuentan también los personales y los que no tienen
 *  invitados. No cuentan los cancelados, los marcados «disponible» ni los que el dueño ha rechazado. */
export function busyFrom(events: (UpEvent & { transparency?: string })[], calTz: string | null): Busy[] {
  const out: Busy[] = [];
  const tz = calTz || "UTC";
  for (const e of events) {
    if (e.is_cancelled || e.transparency === "transparent") continue;
    if ((e.attendees || []).some((a) => a.is_self && a.response_status === "no")) continue;
    const s = upDateIso(e.start, e.timezone || calTz), f = upDateIso(e.end, e.timezone || calTz);
    if (!s.iso) continue;
    if (s.allDay || e.is_all_day) {
      // Día entero: de las 00:00 a las 00:00 del día siguiente al último, en la zona del calendario
      // (Unipile da el último día incluido).
      const first = s.allDay ? s.iso.slice(0, 10) : inZone(Date.parse(s.iso), tz).day;
      const last = f.iso ? (f.allDay ? f.iso.slice(0, 10) : inZone(Date.parse(f.iso) - 1, tz).day) : first;
      const a = localToUtc(`${first}T00:00`, tz), b = localToUtc(`${addDays(last < first ? first : last, 1)}T00:00`, tz);
      if (a && b) out.push({ start: Date.parse(a), end: Date.parse(b) });
      continue;
    }
    const start = Date.parse(s.iso), end = f.iso ? Date.parse(f.iso) : start + 30 * MIN;
    if (end > start) out.push({ start, end });
  }
  return mergeBusy(out);
}
/** Reuniones que se repiten y Google no ha desplegado: todas sus fechas posibles entre `from` y `to`. Ante la
 *  duda sobra alguna (no mira cada cuántas semanas, ni las quitadas a mano): así nunca se ofrece una hora ocupada. */
export function unfold<T extends UpEvent>(e: T, calTz: string | null, from: number, to: number): T[] {
  const rule = (e.recurrence || []).find((r) => /^RRULE:/i.test(r));
  const tz = e.start?.timezone || e.timezone || calTz || "UTC", s = upDateIso(e.start, e.timezone || calTz), f = upDateIso(e.end, e.timezone || calTz);
  if (!rule || !s.iso) return [e];
  const get = (k: string) => new RegExp(`[:;]${k}=([^;]+)`, "i").exec(rule)?.[1].toUpperCase() || "";
  const first = s.allDay ? s.iso.slice(0, 10) : inZone(Date.parse(s.iso), tz).day, time = s.allDay ? "00:00" : inZone(Date.parse(s.iso), tz).time;
  const long = f.iso ? Date.parse(f.iso) - Date.parse(s.iso) : 30 * MIN;
  const until = /^(\d{4})(\d{2})(\d{2})/.exec(get("UNTIL")), stop = until ? addDays(until.slice(1).join("-"), 1) : "9999";
  const week = (d: string) => ["SU", "MO", "TU", "WE", "TH", "FR", "SA"][new Date(`${d}T00:00:00Z`).getUTCDay()];
  const freq = get("FREQ"), days = get("BYDAY").split(",").filter(Boolean).map((x) => x.slice(-2)), dates = get("BYMONTHDAY").split(",").filter(Boolean), months = get("BYMONTH").split(",").filter(Boolean).map(Number);
  const falls = (d: string) => (freq === "YEARLY" && !(months.length ? months : [Number(first.slice(5, 7))]).includes(Number(d.slice(5, 7))) ? false
    : days.length ? days.includes(week(d))
    : freq === "WEEKLY" ? week(d) === week(first)
    : freq === "MONTHLY" || freq === "YEARLY" ? (dates.some((x) => x.startsWith("-")) ? Number(d.slice(8)) >= 25 : (dates.length ? dates.map(Number) : [Number(first.slice(8))]).includes(Number(d.slice(8))))
    : true);
  const out: T[] = [];
  for (let d = inZone(Math.max(from - long, Date.parse(s.iso) - DAY), tz).day; Date.parse(`${d}T00:00:00Z`) < to + DAY && d <= stop; d = addDays(d, 1)) {
    if (d < first || !(d === first || falls(d))) continue;
    if (s.allDay) { out.push({ ...e, recurrence: undefined, start: { type: "date", date: d }, end: f.iso ? { type: "date", date: addDays(d, Math.round(long / DAY)) } : e.end }); continue; }
    const at = localToUtc(`${d}T${time}`, tz);
    if (at) out.push({ ...e, recurrence: undefined, start: { type: "datetime", date_time: at }, end: { type: "datetime", date_time: new Date(Date.parse(at) + long).toISOString() } });
  }
  return out;
}
/** Junta los tramos que se pisan. */
export function mergeBusy(list: Busy[]): Busy[] {
  const out: Busy[] = [];
  for (const b of [...list].sort((x, y) => x.start - y.start)) {
    const last = out[out.length - 1];
    if (last && b.start <= last.end) last.end = Math.max(last.end, b.end);
    else out.push({ ...b });
  }
  return out;
}

/* ---------- Huecos ---------- */

export function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
}
/** 1 = lunes … 7 = domingo. */
export const isoWeekday = (day: string): number => ((new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7) + 1;
const toMin = (hm: string) => { const [h, m] = hm.split(":").map(Number); return h * 60 + m; };
const toHm = (n: number) => `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;

/** Huecos libres (ISO UTC) de una duración. `booked` = inicio de las reservas vivas, para el tope diario. */
export function freeSlots(page: BookingPage, minutes: number, busy: Busy[], now: number, booked: number[] = []): string[] {
  const out: string[] = [];
  if (!page.durations.includes(minutes)) return out;
  const tz = page.timezone, buf = page.buffer_min * MIN;
  const from = now + page.notice_hours * 60 * MIN, today = inZone(now, tz).day;
  const closed = new Set(page.blocked);
  const perDay = new Map<string, number>();
  for (const t of booked) { const d = inZone(t, tz).day; perDay.set(d, (perDay.get(d) || 0) + 1); }
  for (let i = 0; i <= page.max_days; i++) {
    const day = addDays(today, i);
    if (closed.has(day)) continue;
    if (page.max_per_day > 0 && (perDay.get(day) || 0) >= page.max_per_day) continue;
    for (const [a, b] of page.week[String(isoWeekday(day))] || []) {
      for (let m = toMin(a); m + minutes <= toMin(b); m += page.step_min) {
        const local = toHm(m), iso = localToUtc(`${day}T${local}`, tz);
        if (!iso) continue;
        const start = Date.parse(iso), end = start + minutes * MIN;
        // La noche del cambio de hora hay horas que no existen: no se ofrecen.
        const back = inZone(start, tz);
        if (back.day !== day || back.time !== local) continue;
        if (start < from) continue;
        if (busy.some((x) => start - buf < x.end && end + buf > x.start)) continue;
        out.push(iso);
      }
    }
  }
  return [...new Set(out)].sort();
}

/** Agrupa los huecos por día, tal como caen en la zona de quien mira. */
export function slotsByDay(slots: string[], tz: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const s of slots) { const d = inZone(Date.parse(s), tz).day; const l = out.get(d); if (l) l.push(s); else out.set(d, [s]); }
  return out;
}

/* ---------- Ajustes que llegan del portal ---------- */

const HM = /^([01]\d|2[0-3]):[0-5]\d$/;
const text = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const int = (v: unknown, lo: number, hi: number, def: number) => { const n = Math.round(Number(v)); return v === null || v === "" || !Number.isFinite(n) ? def : Math.min(hi, Math.max(lo, n)); };

export function cleanPage(raw: unknown): { page: BookingPage | null; error: string | null } {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const bad = (error: string) => ({ page: null, error });
  const slug = text(r.slug, 40).toLowerCase() || MAIN_SLUG;
  if (!/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/.test(slug)) return bad("El enlace solo puede llevar letras, números y guiones.");
  if (!validTz(r.timezone)) return bad("Elige una zona horaria.");
  const week: Week = {};
  const src = (r.week && typeof r.week === "object" ? r.week : {}) as Record<string, unknown>;
  const NAMES = ["", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];
  for (let d = 1; d <= 7; d++) {
    const list = Array.isArray(src[String(d)]) ? (src[String(d)] as unknown[]).slice(0, 6) : [];
    const ranges: Range[] = [];
    for (const x of list) {
      const [a, b] = Array.isArray(x) ? [String(x[0]), String(x[1])] : ["", ""];
      if (!HM.test(a) || !HM.test(b)) return bad(`Revisa las horas del ${NAMES[d]}.`);
      if (b <= a) return bad(`El ${NAMES[d]}, la hora de fin tiene que ser posterior a la de inicio.`);
      ranges.push([a, b]);
    }
    ranges.sort((x, y) => x[0].localeCompare(y[0]));
    for (let i = 1; i < ranges.length; i++) if (ranges[i][0] < ranges[i - 1][1]) return bad(`El ${NAMES[d]} tiene dos tramos que se pisan.`);
    week[String(d)] = ranges;
  }
  const durations = [...new Set((Array.isArray(r.durations) ? r.durations : []).map(Number).filter((n) => Number.isInteger(n) && n >= 10 && n <= 240 && n % 5 === 0))].sort((a, b) => a - b).slice(0, 5);
  if (!durations.length) return bad("Elige al menos una duración.");
  const blocked = [...new Set((Array.isArray(r.blocked) ? r.blocked : []).map(String).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && !Number.isNaN(Date.parse(`${d}T00:00:00Z`))))].sort().slice(0, 200);
  return {
    error: null,
    page: {
      slug, active: r.active === true, title: text(r.title, 90) || DEFAULT_PAGE.title, host_name: text(r.host_name, 60) || DEFAULT_PAGE.host_name,
      description: String(r.description ?? "").trim().slice(0, 600) || null, title_en: text(r.title_en, 90) || null, description_en: String(r.description_en ?? "").trim().slice(0, 600) || null, timezone: r.timezone, week, durations,
      step_min: [15, 20, 30, 60].includes(Number(r.step_min)) ? Number(r.step_min) : 30,
      buffer_min: int(r.buffer_min, 0, 120, 10), notice_hours: int(r.notice_hours, 0, 336, 4), max_days: int(r.max_days, 1, 90, 30),
      max_per_day: int(r.max_per_day, 0, 50, 0), blocked, ask_phone: r.ask_phone === true,
    },
  };
}

/* ---------- Datos de quien reserva ---------- */

/** `first_name`: el nombre tal cual lo escribió («María José»), para saludar bien. `guests`: a quién más se invita. */
export interface Guest { name: string; first_name?: string | null; email: string; guests?: string[]; company: string | null; phone: string | null; notes: string | null; timezone: string; lang: Lang }
export type GuestError = "name" | "first" | "last" | "email" | "phone" | "timezone" | "guests";
export const MAX_GUESTS = 10;
const EMAIL = /^[^\s@<>"(),;:\\[\]]+@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)+$/i;

export const isEmail = (s: string) => s.length <= 160 && EMAIL.test(s);
/** Correos sueltos, separados por comas, espacios o saltos de línea; también «Ana <ana@acme.es>». */
export function splitEmails(raw: string): string[] {
  const l = raw.split(/[\s,;<>]+/).map((x) => x.replace(/^mailto:/i, "").toLowerCase()).filter(Boolean);
  return raw.includes("<") ? l.filter((x) => x.includes("@")) : l;   // lo demás son los nombres
}
/** Los invitados de más: válidos, sin repetir y sin quien reserva. null = hay alguno mal o son demasiados. */
export function cleanGuests(raw: unknown, own: string): string[] | null {
  const l = [...new Set((Array.isArray(raw) ? raw : []).map((x) => String(x ?? "").trim().toLowerCase()).filter(Boolean))].filter((x) => x !== own.trim().toLowerCase());
  return l.length <= MAX_GUESTS && l.every(isEmail) ? l : null;
}
// Un nombre con un enlace es spam: acabaría en una invitación con nuestro remitente.
const SPAM_NAME = /https?:|www\.|[<>]|\.(?:com|net|org|info|biz|xyz|io|co|ru|top|shop|site|online|store|app|dev|link|click|es|eu|uk)\b/i;

export function cleanGuest(raw: unknown, page: Pick<BookingPage, "ask_phone">): { guest: Guest | null; error: GuestError | null } {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  // Nombre y apellidos van por separado; una página abierta desde antes todavía los manda juntos.
  const split = r.first !== undefined || r.last !== undefined, first = text(r.first, 40), last = text(r.last, 60);
  const name = split ? `${first} ${last}`.trim() : text(r.name, 80), email = text(r.email, 160).toLowerCase(), phone = text(String(r.phone ?? "").replace(/[^\d+()\s.-]/g, ""), 30);
  if (split && (!first || SPAM_NAME.test(first))) return { guest: null, error: "first" };
  if (split && (!last || SPAM_NAME.test(last))) return { guest: null, error: "last" };
  if (name.length < 2 || SPAM_NAME.test(name)) return { guest: null, error: "name" };
  if (!EMAIL.test(email)) return { guest: null, error: "email" };
  const guests = cleanGuests(r.guests, email);
  if (!guests) return { guest: null, error: "guests" };
  if (page.ask_phone && phone.replace(/\D/g, "").length < 6) return { guest: null, error: "phone" };
  if (!validTz(r.timezone)) return { guest: null, error: "timezone" };
  return { error: null, guest: { name, first_name: split ? first : null, email, guests, company: text(r.company, 80).replace(/[<>]/g, "") || null, phone: phone || null, notes: String(r.notes ?? "").replace(/[\r<>]/g, "").trim().slice(0, 800) || null, timezone: r.timezone, lang: r.lang === "en" ? "en" : "es" } };
}

/* ---------- Textos del evento ---------- */

/** «16:00 (Londres) · 17:00 (Madrid)»; si marcan lo mismo, solo una. */
export function bothHours(iso: string, guestTz: string, hostTz: string, lang: Lang = "es"): string {
  const mine = `${hourIn(iso, guestTz)} (${tzCity(guestTz, lang)})`;
  if (!differs(iso, guestTz, hostTz)) return mine;
  const other = inZone(Date.parse(iso), hostTz).day !== inZone(Date.parse(iso), guestTz).day ? `${dayIn(iso, hostTz, lang)}, ` : "";
  return `${mine} · ${other}${hourIn(iso, hostTz)} (${tzCity(hostTz, lang)})`;
}
export const manageUrl = (token: string) => `${BOOKING_URL}?cita=${encodeURIComponent(token)}`;
export const pageUrl = (slug: string, main: boolean) => (main ? BOOKING_URL : `${BOOKING_URL}/${slug}`);

/** Correos que seguro que no usan Google Calendar. En los de empresa no se sabe: se les ofrece igual, con la otra vía al lado. */
const NOT_GOOGLE = /^(outlook|hotmail|live|msn|yahoo|ymail|icloud|me|mac|aol|gmx|proton|protonmail)\.[a-z.]+$/;
/** Su reunión, abierta en SU Google Calendar: allí tiene el «Sí». Es el mismo enlace que manda Google en la invitación. */
export function guestEventUrl(eventId: string | null, email: string): string | null {
  const m = email.trim().toLowerCase(), dom = m.split("@")[1] || "";
  if (!eventId || !/^[\w@.+-]+$/.test(`${eventId}${m}`) || NOT_GOOGLE.test(dom)) return null;
  // En su enlace, Google abrevia «@gmail.com» a «@m».
  return `https://calendar.google.com/calendar/event?action=VIEW&eid=${btoa(`${eventId} ${m.replace(/@(gmail|googlemail)\.com$/, "@m")}`).replace(/=+$/, "").replace(/\+/g, "-").replace(/\//g, "_")}`;
}

/* ---------- Lista de Portal › Reuniones ---------- */

export interface CalMeeting { id: string; event_uid: string; attendee_email: string; attendee_name: string | null; start_at: string; end_at: string | null; summary: string | null; partstat: string; event_status: string; outcome: string | null; meeting_url: string | null; booking_url: string | null }
export interface BookingRow {
  id: string; event_uid: string | null; link_id: string | null; member_id: string | null; member_ids?: string[] | null; link_type: string; title: string; place: string; name: string; first_name?: string | null; email: string; guests?: string[] | null; company: string | null; phone: string | null; notes: string | null;
  answers: { q: string; a: string; kind: string }[]; timezone: string; start_at: string; end_at: string; status: string; meeting_url: string | null; manage_token: string; cancelled_by: string | null; created_at: string;
  partstat: string; confirmed_at: string | null; outcome: string | null; outcome_at: string | null; follow_state: Record<string, { at: string; skipped?: boolean }> | null; follow_error: string | null;
}
/** Una reunión del calendario de alguien del equipo que no salió de un enlace (tabla `booking_events`). */
export interface EventRow { id: string; event_key: string; event_uid: string; member_ids: string[]; guest_email: string | null; guest_name: string | null; guests: string[]; summary: string | null; start_at: string; end_at: string | null; partstat: string; event_status: string; meeting_url: string | null; outcome: string | null }
/** `done`: pasada y sin nadie de fuera, no hay nada que apuntar. */
export type MeetState = "review" | "pending" | "accepted" | "declined" | "to_mark" | "show" | "no_show" | "cancelled" | "done";
export interface MeetItem {
  key: string; meeting_id: string | null; event_id: string | null; name: string; email: string; company: string | null; phone: string | null; notes: string | null;
  /** Zona del invitado: solo se sabe si reservó en nuestra página. */
  guest_tz: string | null;
  start_at: string; end_at: string | null; meeting_url: string | null; state: MeetState; title: string | null;
  /** Ha pulsado «Sí» en su propio calendario. */
  in_cal: boolean;
  /** Quién la atiende. Vacío: el dueño (lo que llega de su propio calendario). */
  hosts: string[];
  /** Los demás invitados de fuera. */
  guests: string[];
  /** Reunión solo del equipo. */
  inner: boolean;
  /** La reserva, si vino de uno de tus enlaces. */
  booking: BookingRow | null;
}

/** Junta las reservas de tus enlaces con las demás reuniones del Google Calendar tuyo y de tu equipo. */
export function mergeMeetings(meets: CalMeeting[], books: BookingRow[], now: number, events: EventRow[] = []): MeetItem[] {
  const used = new Set<string>(), booked = new Set<string>(), out: MeetItem[] = [];
  // Las que se repiten comparten uid y no pueden juntarse con otra: cada fecha es una.
  const once = new Map(events.filter((e) => e.event_key === e.event_uid).map((e) => [e.event_uid, e]));
  const stateOf = (m: { partstat: string; outcome: string | null }, end: number, cancelled: boolean): MeetState =>
    cancelled ? "cancelled" : m.outcome === "show" || m.outcome === "no_show" ? m.outcome : end < now ? "to_mark" : m.partstat === "ACCEPTED" ? "accepted" : m.partstat === "DECLINED" ? "declined" : "pending";
  for (const b of books) {
    // La reunión es una: ni quien reservó ni sus invitados salen otra vez por separado.
    if (b.event_uid) for (const e of [b.email, ...(b.guests || [])]) used.add(`${b.event_uid}|${e.toLowerCase()}`);
    if (b.event_uid) booked.add(b.event_uid);
    if (b.status !== "confirmed" && b.status !== "cancelled" && b.status !== "review") continue;
    const end = Date.parse(b.end_at);
    // Una petición que nadie decidió a tiempo ya no se puede aceptar.
    const state = b.status === "review" ? (Date.parse(b.start_at) < now ? "cancelled" : "review") : stateOf({ partstat: b.confirmed_at ? "ACCEPTED" : b.partstat, outcome: b.outcome }, end, b.status === "cancelled");
    out.push({ key: `b:${b.id}`, meeting_id: null, event_id: null, hosts: b.link_type === "equipo" && b.member_ids?.length ? b.member_ids : b.member_id ? [b.member_id] : [], guests: b.guests || [], inner: false, name: b.name, email: b.email, company: b.company, phone: b.phone, notes: b.notes, guest_tz: b.timezone, start_at: b.start_at, end_at: b.end_at, meeting_url: b.meeting_url, state, title: b.title, in_cal: b.partstat === "ACCEPTED", booking: b });
  }
  for (const m of meets) {
    if (used.has(`${m.event_uid}|${m.attendee_email.toLowerCase()}`)) continue;
    const ev = once.get(m.event_uid);
    // Quitó a ese invitado o la rehizo otra persona, pero la reunión sigue en pie: sale la del equipo.
    if (ev?.event_status === "confirmed" && m.event_status === "cancelled") continue;
    booked.add(m.event_uid);
    out.push({
      key: `m:${m.id}`, meeting_id: m.id, event_id: null, hosts: ev?.member_ids || [], guests: [], inner: false, name: m.attendee_name || m.attendee_email.split("@")[0], email: m.attendee_email, company: null, phone: null, notes: null, guest_tz: null,
      start_at: m.start_at, end_at: m.end_at, meeting_url: m.meeting_url, state: stateOf(m, Date.parse(m.end_at || m.start_at), m.event_status === "cancelled"), title: m.summary, in_cal: m.partstat === "ACCEPTED", booking: null,
    });
  }
  for (const e of events) {
    if (e.event_key === e.event_uid && booked.has(e.event_uid)) continue;
    const inner = !e.guest_email, state = stateOf(e, Date.parse(e.end_at || e.start_at), e.event_status === "cancelled");
    out.push({
      key: `e:${e.id}`, meeting_id: null, event_id: e.id, hosts: e.member_ids, guests: e.guests, inner,
      name: e.guest_name || e.guest_email?.split("@")[0] || e.summary || "Reunión del equipo", email: e.guest_email || "", company: null, phone: null, notes: null, guest_tz: null,
      start_at: e.start_at, end_at: e.end_at, meeting_url: e.meeting_url, state: inner && state === "to_mark" ? "done" : state, title: inner ? "Reunión del equipo" : e.summary, in_cal: e.partstat === "ACCEPTED", booking: null,
    });
  }
  return out.sort((a, b) => Date.parse(a.start_at) - Date.parse(b.start_at));
}
