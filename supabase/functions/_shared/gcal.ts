// Google Calendar → confirmación de reuniones (07-12-2026, petición del dueño).
//
// Se conecta con la «Dirección secreta en formato iCal» del calendario (solo lectura, sin OAuth). En
// cada repaso se miran las reuniones que ORGANIZA el usuario con gente de fuera:
//   · invitado que aún no ha aceptado → un correo pidiéndole que acepte la invitación;
//   · invitado que ya ha aceptado      → un correo de gracias recordándole el día y la hora.
// Cada correo sale UNA vez por persona y reunión (si la reunión cambia de hora, se vuelve a empezar).
// Aquí está la parte pura (leer el .ics, decidir y redactar), con pruebas en src/test/gcal.test.ts.
import { localToUtc } from "./calendly.ts";

export interface IcsAttendee { email: string; name: string | null; partstat: string; cutype: string | null; role: string | null }
export interface IcsEvent {
  uid: string; summary: string | null; status: string | null;
  start: string | null; end: string | null; allDay: boolean; recurring: boolean;
  created: string | null; organizer: { email: string; name: string | null } | null; attendees: IcsAttendee[];
  url?: string | null;
  booking?: string | null;
}

/** Enlace de la videollamada (Meet, Zoom, Teams…) entre los textos del evento; si no, una ubicación que sea un enlace. */
const VIDEO = /https:\/\/(?:meet\.google\.com|[\w-]+\.zoom\.us|zoom\.us|teams\.microsoft\.com|teams\.live\.com|whereby\.com|[\w-]+\.webex\.com|meet\.jit\.si)\/[^\s<>"')\]]+/i;
/** Enlace para volver a agendar: el «Reschedule» de Calendly si viene en el evento, si no la página de reservas
 *  (Calendly, Cal.com, Google, HubSpot, TidyCal…). Así se sabe de qué calendario vino la reunión. */
const RESCHEDULE = /https:\/\/calendly\.com\/reschedulings\/[^\s<>"')\]]+/i;
const BOOKING = /https:\/\/(?:calendly\.com\/(?!cancellations|reschedulings|app\/|event_types)[\w.-]+(?:\/[\w.-]+)?|cal\.com\/[\w.-]+(?:\/[\w.-]+)?|calendar\.app\.google\/[\w-]+|calendar\.google\.com\/calendar\/(?:u\/\d+\/)?appointments\/[^\s<>"')\]]+|meetings(?:-eu1)?\.hubspot\.com\/[\w./-]+|tidycal\.com\/[\w./-]+|zcal\.co\/[\w./-]+|savvycal\.com\/[\w./-]+|(?:www\.)?funnyleads\.com\/reunion(?:\/[\w-]+)?)/i;
export function bookingLink(...texts: (string | null | undefined)[]): string | null {
  for (const t of texts) { const m = RESCHEDULE.exec(String(t || "")); if (m) return m[0].replace(/[.,;]+$/, ""); }
  for (const t of texts) { const m = BOOKING.exec(String(t || "")); if (m) return m[0].replace(/[.,;]+$/, ""); }
  return null;
}
/** De qué herramienta viene un enlace de reservas (para enseñarlo en pantalla). */
export function bookingSource(url: string | null | undefined): string | null {
  const u = String(url || "");
  if (!u) return null;
  if (/calendly\.com/i.test(u)) return "Calendly";
  if (/funnyleads\.com\/reunion/i.test(u)) return "Funnyleads";
  if (/cal\.com/i.test(u)) return "Cal.com";
  if (/calendar\.app\.google|calendar\.google\.com/i.test(u)) return "Google Calendar";
  if (/hubspot/i.test(u)) return "HubSpot";
  if (/tidycal/i.test(u)) return "TidyCal";
  if (/zcal/i.test(u)) return "zcal";
  if (/savvycal/i.test(u)) return "SavvyCal";
  return "Enlace propio";
}

export function meetingLink(...texts: (string | null | undefined)[]): string | null {
  for (const t of texts) { const m = VIDEO.exec(String(t || "")); if (m) return m[0].replace(/[.,;]+$/, ""); }
  for (const t of texts) { const v = String(t || "").trim(); if (/^https:\/\/\S+$/i.test(v)) return v; }
  return null;
}
export interface IcsCalendar { name: string | null; timezone: string | null; events: IcsEvent[] }

/** Une las líneas partidas (RFC 5545: la continuación empieza por espacio o tabulador). */
function unfold(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.replace(/\r\n/g, "\n").replace(/\r/g, "\n").split("\n")) {
    if ((raw.startsWith(" ") || raw.startsWith("\t")) && out.length) out[out.length - 1] += raw.slice(1);
    else out.push(raw);
  }
  return out;
}

interface Prop { name: string; params: Record<string, string>; value: string }
/** NOMBRE;PARAM=VALOR;PARAM="VA:LOR":valor — el primer «:» fuera de comillas separa el valor. */
export function parseLine(line: string): Prop | null {
  let q = false, cut = -1;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') q = !q;
    else if (c === ":" && !q) { cut = i; break; }
  }
  if (cut < 0) return null;
  const head = line.slice(0, cut), value = line.slice(cut + 1);
  const parts: string[] = [];
  let cur = ""; q = false;
  for (const c of head) {
    if (c === '"') { q = !q; continue; }
    if (c === ";" && !q) { parts.push(cur); cur = ""; continue; }
    cur += c;
  }
  parts.push(cur);
  const params: Record<string, string> = {};
  for (const p of parts.slice(1)) {
    const eq = p.indexOf("=");
    if (eq > 0) params[p.slice(0, eq).toUpperCase()] = p.slice(eq + 1);
  }
  return { name: parts[0].toUpperCase(), params, value };
}

const unescapeText = (v: string) => v.replace(/\\n/gi, "\n").replace(/\\([,;\\])/g, "$1");
const mailOf = (v: string) => {
  const m = /^mailto:(.+)$/i.exec(v.trim());
  const e = (m ? m[1] : v).trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : "";
};

/** Fecha del .ics → ISO en UTC. Con Z es UTC; con TZID se convierte; sin nada, la zona del calendario. */
export function icsDate(p: Prop, calTz: string | null): { iso: string | null; allDay: boolean } {
  const v = p.value.trim();
  if (p.params.VALUE === "DATE" || /^\d{8}$/.test(v)) {
    const m = /^(\d{4})(\d{2})(\d{2})$/.exec(v);
    return { iso: m ? `${m[1]}-${m[2]}-${m[3]}T00:00:00.000Z` : null, allDay: true };
  }
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})(Z?)$/.exec(v);
  if (!m) return { iso: null, allDay: false };
  if (m[7] === "Z") return { iso: new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6])).toISOString(), allDay: false };
  const tz = p.params.TZID || calTz || "UTC";
  try { return { iso: localToUtc(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}`, tz), allDay: false }; }
  catch { return { iso: localToUtc(`${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}`, "UTC"), allDay: false }; }
}

export function parseIcs(text: string): IcsCalendar {
  const cal: IcsCalendar = { name: null, timezone: null, events: [] };
  let ev: IcsEvent | null = null;
  let depth = 0;           // dentro de VEVENT, los VALARM no cuentan
  let extra: string[] = []; // textos donde buscar el enlace de la videollamada
  for (const line of unfold(text)) {
    const p = parseLine(line);
    if (!p) continue;
    if (p.name === "BEGIN") {
      if (p.value.toUpperCase() === "VEVENT") { ev = { uid: "", summary: null, status: null, start: null, end: null, allDay: false, recurring: false, created: null, organizer: null, attendees: [], url: null }; depth = 0; extra = []; }
      else if (ev) depth++;
      continue;
    }
    if (p.name === "END") {
      if (p.value.toUpperCase() === "VEVENT" && ev) { ev.url = meetingLink(...extra); ev.booking = bookingLink(...extra); if (ev.uid) cal.events.push(ev); ev = null; }
      else if (ev) depth--;
      continue;
    }
    if (!ev) {
      if (p.name === "X-WR-CALNAME") cal.name = unescapeText(p.value).trim() || null;
      if (p.name === "X-WR-TIMEZONE") cal.timezone = p.value.trim() || null;
      continue;
    }
    if (depth > 0) continue;
    switch (p.name) {
      case "UID": ev.uid = p.value.trim(); break;
      case "SUMMARY": ev.summary = unescapeText(p.value).trim() || null; break;
      case "STATUS": ev.status = p.value.trim().toUpperCase(); break;
      case "DTSTART": { const d = icsDate(p, cal.timezone); ev.start = d.iso; ev.allDay = d.allDay; break; }
      case "DTEND": ev.end = icsDate(p, cal.timezone).iso; break;
      case "CREATED": ev.created = icsDate(p, "UTC").iso; break;
      case "RRULE": case "RECURRENCE-ID": ev.recurring = true; break;
      case "X-GOOGLE-CONFERENCE": extra.unshift(p.value.trim()); break;
      case "LOCATION": case "DESCRIPTION": extra.push(unescapeText(p.value)); break;
      case "ORGANIZER": { const e = mailOf(p.value); if (e) ev.organizer = { email: e, name: p.params.CN ? unescapeText(p.params.CN) : null }; break; }
      case "ATTENDEE": {
        const e = mailOf(p.value);
        if (e) ev.attendees.push({ email: e, name: p.params.CN ? unescapeText(p.params.CN) : null, partstat: (p.params.PARTSTAT || "NEEDS-ACTION").toUpperCase(), cutype: p.params.CUTYPE?.toUpperCase() || null, role: p.params.ROLE?.toUpperCase() || null });
        break;
      }
    }
  }
  return cal;
}

/** Correos públicos: con ellos no se puede decir «es de mi empresa» por el dominio. */
const PUBLIC_DOMAINS = new Set(["gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "hotmail.es", "live.com", "msn.com", "yahoo.com", "yahoo.es", "icloud.com", "me.com", "proton.me", "protonmail.com", "gmx.com", "gmx.es", "aol.com"]);
const domainOf = (e: string) => e.split("@")[1] || "";

/** ¿Este invitado es de fuera (a quien hay que escribir)? */
export function isExternalAttendee(a: IcsAttendee, own: Set<string>): boolean {
  if (own.has(a.email)) return false;
  if (a.cutype && a.cutype !== "INDIVIDUAL") return false;                          // salas, grupos, recursos
  if (/resource\.calendar\.google\.com$|group\.calendar\.google\.com$/.test(a.email)) return false;
  if (/^(no-?reply|notifications?|calendar-notification)@/.test(a.email)) return false;
  const d = domainOf(a.email);
  if (!PUBLIC_DOMAINS.has(d)) for (const o of own) if (domainOf(o) === d) return false;  // compañeros
  return true;
}

export interface MeetingRow {
  event_uid: string; attendee_email: string; attendee_name: string | null; partstat: string;
  start_at: string; end_at: string | null; summary: string | null; organizer_email: string; event_status: string;
  created_on_calendar: string | null; meeting_url: string | null; booking_url: string | null;
}

/** Reuniones con gente de fuera que organiza el usuario, en la ventana [ahora, ahora + días]. `team`: compañeros;
 *  no se les escribe, pero las reuniones que organizan ELLOS no son del usuario. */
export function meetingsFrom(cal: IcsCalendar, own: Set<string>, now = Date.now(), days = 60, team: Iterable<string> = []): MeetingRow[] {
  const inside = new Set([...own, ...team]);
  const rows: MeetingRow[] = [];
  for (const e of cal.events) {
    if (!e.start || e.allDay || e.recurring || !e.organizer) continue;
    if (!own.has(e.organizer.email)) continue;                     // solo las que organizas tú
    const t = Date.parse(e.start);
    if (!(t > now) || t > now + days * 86_400_000) continue;
    for (const a of e.attendees) {
      if (!isExternalAttendee(a, inside)) continue;
      rows.push({
        event_uid: e.uid, attendee_email: a.email, attendee_name: a.name && !a.name.includes("@") ? a.name : null,
        partstat: a.partstat, start_at: e.start, end_at: e.end, summary: e.summary, organizer_email: e.organizer.email,
        event_status: e.status === "CANCELLED" ? "cancelled" : "confirmed", created_on_calendar: e.created, meeting_url: e.url || null, booking_url: e.booking || null,
      });
    }
  }
  return rows;
}

/** Quita a los invitados que añadió quien reservó (página de reservas): no son otra reunión. */
export function withoutGuests<T extends { event_uid: string; attendee_email: string }>(rows: T[], booked: { event_uid: string | null; guests?: string[] | null }[]): T[] {
  const out = new Set(booked.flatMap((b) => (b.event_uid ? (b.guests || []).map((g) => `${b.event_uid}|${g.toLowerCase()}`) : [])));
  return out.size ? rows.filter((r) => !out.has(`${r.event_uid}|${r.attendee_email.toLowerCase()}`)) : rows;
}

/** Margen antes de pedir la confirmación (tiempo para que la acepte sola) y antelación mínima. */
export const ASK_AFTER_MIN = 20;
export const MIN_LEAD_MIN = 90;
// Seguimiento (09-12-2026, petición del dueño): que se acuerde sin ser pesado.
export const NUDGE_AFTER_H = 48;      // «¿has visto la invitación?» si sigue sin aceptar 2 días después
export const NUDGE_MIN_AHEAD_H = 30;  // …y solo si la reunión aún queda lejos (si no, ya va el del día antes)
export const R1D_FROM_H = 26;         // recordatorio del día antes: entre 26 h y 3 h antes
export const R1D_UNTIL_H = 3;
export const R1D_MIN_BOOKED_H = 36;   // si se agendó con menos antelación, basta con el de 30 min
export const R30_FROM_MIN = 40;       // «empezamos en 30 minutos»: entre 40 y 10 min antes (el repaso va cada 5)
export const R30_UNTIL_MIN = 10;
export const GAP_H = 12;              // nunca dos correos a la misma persona en menos de 12 h…
export const R30_GAP_MIN = 45;        // …salvo el de 30 min (basta con 45 min desde el anterior)
export const QUIET_FROM = 21, QUIET_TO = 8;   // de noche no se escribe (salvo el de 30 min)

export type MailKind = "ask" | "thanks" | "nudge" | "r1d" | "r30";
export const MAIL_KINDS: MailKind[] = ["ask", "thanks", "nudge", "r1d", "r30"];
export const SENT_COL: Record<MailKind, string> = { ask: "ask_sent_at", thanks: "thanks_sent_at", nudge: "nudge_sent_at", r1d: "r1d_sent_at", r30: "r30_sent_at" };
export interface Steps { nudge: boolean; r1d: boolean; r30: boolean }
export const DEFAULT_STEPS: Steps = { nudge: true, r1d: true, r30: true };

export interface MailState {
  partstat: string; start_at: string; event_status: string; created_on_calendar: string | null;
  ask_sent_at: string | null; thanks_sent_at: string | null; nudge_sent_at?: string | null; r1d_sent_at?: string | null; r30_sent_at?: string | null; skip?: boolean;
  flow_state?: Record<string, { at: string; skipped?: boolean }> | null;
}
const isPending = (p: string) => p === "NEEDS-ACTION" || p === "TENTATIVE";
/** Hora local (0-23) en la zona del calendario. */
export function localHour(now: number, tz: string): number {
  try { return Number(new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", hour12: false }).format(new Date(now))) % 24; }
  catch { return new Date(now).getUTCHours(); }
}
export const isQuiet = (now: number, tz: string) => { const h = localHour(now, tz); return h >= QUIET_FROM || h < QUIET_TO; };
/** Último correo que se le mandó (ms) o 0. */
export function lastMailAt(m: MailState): number {
  const flow = Object.values(m.flow_state || {}).filter((x) => !x.skipped).map((x) => x.at);
  return Math.max(0, ...[m.ask_sent_at, m.thanks_sent_at, m.nudge_sent_at, m.r1d_sent_at, m.r30_sent_at, ...flow].map((v) => (v ? Date.parse(v) : 0)));
}

/** ¿Qué correo toca ahora a este invitado? (null = ninguno) */
export function nextMail(m: MailState, now = Date.now(), steps: Steps = DEFAULT_STEPS, tz = "Europe/Madrid"): MailKind | null {
  if (m.skip || m.event_status === "cancelled" || m.partstat === "DECLINED") return null;
  const start = Date.parse(m.start_at);
  const ahead = start - now;
  const last = lastMailAt(m);
  // 30 minutos antes (a todos los que no han rechazado; también de noche: la reunión es a esa hora).
  if (steps.r30 && !m.r30_sent_at && ahead <= R30_FROM_MIN * 60_000 && ahead >= R30_UNTIL_MIN * 60_000 && now - last >= R30_GAP_MIN * 60_000) return "r30";
  if (ahead < MIN_LEAD_MIN * 60_000) return null;                          // demasiado tarde para lo demás
  if (isQuiet(now, tz)) return null;                                         // de noche, no
  if (m.partstat === "ACCEPTED" && !m.thanks_sent_at) return "thanks";
  if (isPending(m.partstat) && !m.ask_sent_at) {
    const created = m.created_on_calendar ? Date.parse(m.created_on_calendar) : 0;
    return now - created >= ASK_AFTER_MIN * 60_000 ? "ask" : null;
  }
  const rested = now - last >= GAP_H * 3_600_000;
  if (steps.nudge && isPending(m.partstat) && m.ask_sent_at && !m.nudge_sent_at && rested
    && now - Date.parse(m.ask_sent_at) >= NUDGE_AFTER_H * 3_600_000 && ahead >= NUDGE_MIN_AHEAD_H * 3_600_000) return "nudge";
  const booked = m.created_on_calendar ? start - Date.parse(m.created_on_calendar) : Infinity;
  if (steps.r1d && !m.r1d_sent_at && rested && ahead <= R1D_FROM_H * 3_600_000 && ahead >= R1D_UNTIL_H * 3_600_000
    && booked >= R1D_MIN_BOOKED_H * 3_600_000) return "r1d";
  return null;
}

/** Correos que se pueden mandar a mano a este invitado (en el orden del menú). */
export function manualKinds(m: { partstat: string; event_status: string }): MailKind[] {
  if (m.event_status === "cancelled" || m.partstat === "DECLINED") return [];
  return m.partstat === "ACCEPTED" ? ["thanks", "r1d", "r30"] : ["ask", "nudge", "r1d", "r30"];
}

export const DEFAULT_TEMPLATES = {
  ask_subject: "Confirma nuestra reunión del {{dia}}",
  ask_body: "Hola {{nombre}},\n\nTe escribo por la reunión que tenemos el {{dia}} a las {{hora}}.\n\n¿Podrías aceptar la invitación del calendario? Así nos aseguramos de que la tienes reservada y no se nos pasa a ninguno de los dos. Solo tienes que abrir la invitación y pulsar «Sí».\n\n¡Muchas gracias y hablamos pronto!",
  thanks_subject: "¡Gracias! Nos vemos el {{dia}}",
  thanks_body: "Hola {{nombre}},\n\nMuchas gracias por confirmar la reunión.\n\nTe recuerdo que nos vemos el {{dia}} a las {{hora}}. Tenlo presente y, si te surge cualquier cosa, respóndeme a este correo y lo movemos.\n\n¡Hasta entonces!",
  nudge_subject: "¿Te llegó la invitación del {{dia}}?",
  nudge_body: "Hola {{nombre}},\n\nTe escribo otra vez por nuestra reunión del {{dia}} a las {{hora}}: todavía me aparece la invitación sin aceptar.\n\n¿Puedes abrirla y pulsar «Sí»? Así me aseguro de que te va bien. Si prefieres otro día u otra hora, respóndeme y lo cambiamos sin problema.\n\n¡Gracias!",
  r1d_subject: "Recordatorio: nos vemos {{cuando}} a las {{hora}}",
  r1d_body: "Hola {{nombre}},\n\nTe recuerdo que nos vemos {{cuando}}, {{dia}}, a las {{hora}}.{{acepta}}{{enlace}}\n\nSi te surge cualquier cosa, respóndeme a este correo y buscamos otro hueco.\n\n¡Nos vemos!",
  r30_subject: "Empezamos en 30 minutos",
  r30_body: "Hola {{nombre}},\n\nEn 30 minutos empezamos nuestra reunión (a las {{hora}}).{{enlace}}{{acepta}}\n\n¡Hasta ahora!",
};
export type TemplateKey = keyof typeof DEFAULT_TEMPLATES;

/** «hoy», «mañana» o «el jueves», según el día de la reunión respecto a ahora (en la zona del calendario). */
export function whenWord(iso: string, tz: string, now = Date.now()): string {
  const day = (t: number) => { try { return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(t)); } catch { return new Date(t).toISOString().slice(0, 10); } };
  const a = Date.parse(day(now)), b = Date.parse(day(Date.parse(iso)));
  const diff = Math.round((b - a) / 86_400_000);
  if (diff <= 0) return "hoy";
  if (diff === 1) return "mañana";
  return `el ${whenParts(iso, tz).dia.split(" ")[0]}`;
}

/** Variables extra de los recordatorios: {{acepta}} (solo si no ha aceptado) y {{enlace}} (si hay videollamada). */
export function extraVars(partstat: string, url: string | null): { acepta: string; enlace: string } {
  return {
    acepta: isPending(partstat) ? "\n\nTodavía me aparece la invitación sin aceptar: si puedes, ábrela y pulsa «Sí» para que te quede guardada en el calendario." : "",
    enlace: url ? `\n\nEnlace de la reunión: ${url}` : "",
  };
}

/** «martes 9 de diciembre» y «10:00», en la zona del calendario. */
export function whenParts(iso: string, tz: string): { dia: string; hora: string } {
  const d = new Date(iso);
  const zone = (() => { try { new Intl.DateTimeFormat("es-ES", { timeZone: tz }); return tz; } catch { return "Europe/Madrid"; } })();
  const dia = new Intl.DateTimeFormat("es-ES", { timeZone: zone, weekday: "long", day: "numeric", month: "long" }).format(d).replace(",", "");
  const hora = new Intl.DateTimeFormat("es-ES", { timeZone: zone, hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
  return { dia, hora };
}

/** Día y hora para quien recibe el correo: los de SU zona si se sabe cuál es (reservó en nuestra página).
 *  Si no marca lo mismo que la del calendario, se dice de dónde es la hora: «16:00 (hora de Londres)». */
export function whenForGuest(iso: string, calTz: string, guestTz: string | null | undefined, city: (tz: string) => string): { dia: string; hora: string; tz: string } {
  const tz = guestTz || calTz;
  const w = whenParts(iso, tz), host = whenParts(iso, calTz);
  return { dia: w.dia, hora: w.hora === host.hora && w.dia === host.dia ? w.hora : `${w.hora} (hora de ${city(tz)})`, tz };
}

/** Rellena {{nombre}}, {{dia}}, {{hora}}, {{titulo}}. Sin nombre queda «Hola,» (no «Hola ,»). */
export function fillTemplate(tpl: string, v: { nombre: string | null; dia: string; hora: string; titulo: string | null; cuando?: string; acepta?: string; enlace?: string; agenda?: string }): string {
  const first = (v.nombre || "").trim().split(/\s+/)[0] || "";
  return tpl
    .replace(/\{\{\s*enlace_agenda\s*\}\}/gi, v.agenda || "")
    .replace(/\{\{\s*cuando\s*\}\}/gi, v.cuando || "")
    .replace(/\{\{\s*acepta\s*\}\}/gi, v.acepta || "")
    .replace(/\{\{\s*enlace\s*\}\}/gi, v.enlace || "")
    .replace(/\{\{\s*nombre\s*\}\}/gi, first)
    .replace(/\{\{\s*dia\s*\}\}/gi, v.dia)
    .replace(/\{\{\s*hora\s*\}\}/gi, v.hora)
    .replace(/\{\{\s*titulo\s*\}\}/gi, v.titulo || "")
    .replace(/[ \t]+([,.!?])/g, "$1")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n");
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** Texto del correo → HTML sencillo (párrafos), con la firma del buzón si la tiene. */
export function bodyHtml(text: string, signatureHtml: string | null): string {
  const paras = text.trim().split(/\n{2,}/).map((p) => `<p>${esc(p).replace(/\n/g, "<br>")}</p>`).join("");
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:14px;line-height:1.55;color:#1f2937">${paras}${signatureHtml ? `<div>${signatureHtml}</div>` : ""}</div>`;
}

/** Solo se aceptan direcciones secretas de Google Calendar (nada de URLs cualesquiera). */
export function normalizeIcsUrl(raw: string): string | null {
  let u = String(raw || "").trim();
  if (/^webcals?:\/\//i.test(u)) u = u.replace(/^webcals?:\/\//i, "https://");
  try {
    const url = new URL(u);
    if (url.protocol !== "https:" || url.hostname !== "calendar.google.com") return null;
    if (!/^\/calendar\/ical\/[^/]+\/private-[a-z0-9]+\/basic\.ics$/i.test(url.pathname)) return null;
    return `https://calendar.google.com${url.pathname}`;
  } catch { return null; }
}

// ── «Conectar con Google» (OAuth): los eventos llegan de la API de Google Calendar ─────────────────
// Se pasan a la misma forma que el .ics para que el resto (quién es de fuera, qué correo toca) sea igual.
// El identificador es el iCalUID, el mismo que en el .ics: así pasar de iCal a Google no repite correos.

export interface ApiAttendee { email?: string; displayName?: string; responseStatus?: string; resource?: boolean; self?: boolean }
export interface ApiEvent {
  id?: string; iCalUID?: string; status?: string; summary?: string; created?: string; recurringEventId?: string; recurrence?: string[];
  start?: { dateTime?: string; date?: string; timeZone?: string }; end?: { dateTime?: string; date?: string; timeZone?: string };
  organizer?: { email?: string; displayName?: string; self?: boolean }; attendees?: ApiAttendee[];
  hangoutLink?: string; location?: string; description?: string; conferenceData?: { entryPoints?: { entryPointType?: string; uri?: string }[] };
}

const PARTSTAT: Record<string, string> = { needsAction: "NEEDS-ACTION", accepted: "ACCEPTED", tentative: "TENTATIVE", declined: "DECLINED" };
const isoOf = (v?: string) => { if (!v) return null; const t = Date.parse(v); return Number.isFinite(t) ? new Date(t).toISOString() : null; };

export function apiEventToIcs(e: ApiEvent): IcsEvent | null {
  const uid = e.iCalUID || e.id;
  if (!uid) return null;
  const allDay = !e.start?.dateTime && !!e.start?.date;
  const org = e.organizer?.email ? mailOf(e.organizer.email) : "";
  return {
    uid, summary: e.summary?.trim() || null, status: e.status ? e.status.toUpperCase() : null,
    start: allDay ? (e.start?.date ? `${e.start.date}T00:00:00.000Z` : null) : isoOf(e.start?.dateTime),
    end: isoOf(e.end?.dateTime) || (e.end?.date ? `${e.end.date}T00:00:00.000Z` : null),
    allDay, recurring: !!e.recurringEventId || !!e.recurrence?.length, created: isoOf(e.created),
    url: meetingLink(e.hangoutLink, e.conferenceData?.entryPoints?.find((x) => x.entryPointType === "video")?.uri, e.location, e.description),
    booking: bookingLink(e.description, e.location),
    organizer: org ? { email: org, name: e.organizer?.displayName || null } : null,
    attendees: (e.attendees || []).flatMap((a) => {
      const email = a.email ? mailOf(a.email) : "";
      if (!email) return [];
      return [{ email, name: a.displayName || null, partstat: PARTSTAT[a.responseStatus || ""] || "NEEDS-ACTION", cutype: a.resource ? "RESOURCE" : "INDIVIDUAL", role: null }];
    }),
  };
}

export function calendarFromApi(pages: { timeZone?: string; summary?: string; items?: ApiEvent[] }[]): IcsCalendar {
  const events: IcsEvent[] = [];
  for (const p of pages) for (const it of p.items || []) { const ev = apiEventToIcs(it); if (ev) events.push(ev); }
  return { name: pages[0]?.summary || null, timezone: pages[0]?.timeZone || null, events };
}

/** Correo de la cuenta de Google a partir del id_token (no hace falta verificar la firma: viene directo de Google por TLS). */
export function emailFromIdToken(idToken: string | undefined | null): string | null {
  try {
    const part = String(idToken || "").split(".")[1];
    if (!part) return null;
    const b64 = part.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(part.length / 4) * 4, "=");
    const e = String(JSON.parse(atob(b64)).email || "").toLowerCase();
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e) ? e : null;
  } catch { return null; }
}

// ── «Iniciar sesión con Google» por Unipile (07-12-2026) ──────────────────────────────────────────
// Unipile pone su propio acceso de Google (verificado por Google), así que no hace falta crear claves en
// Google Cloud. Sus eventos (API v2) se pasan a la misma forma que el .ics.
export interface UpDate { type?: string; date_time?: string; date?: string; timezone?: string }
export interface UpAttendee { email?: string; display_name?: string; is_self?: boolean; is_organizer?: boolean; is_resource?: boolean; type?: string; response_status?: string }
export interface UpEvent {
  id?: string; ical_uid?: string; master_event_id?: string | null; created_at?: string; title?: string; is_cancelled?: boolean; is_all_day?: boolean;
  start?: UpDate; end?: UpDate; recurrence?: string[]; organizer?: { email?: string; display_name?: string } | null; attendees?: UpAttendee[]; timezone?: string;
  conference?: { url?: string } | null; location?: string | null; body?: string | null;
}
const UP_STATUS: Record<string, string> = { yes: "ACCEPTED", no: "DECLINED", maybe: "TENTATIVE", noreply: "NEEDS-ACTION" };

/** Fecha de Unipile → ISO UTC. Con desfase o Z se lee tal cual; sin él, en su zona (o la del calendario). */
export function upDateIso(d: UpDate | undefined, calTz: string | null): { iso: string | null; allDay: boolean } {
  if (!d) return { iso: null, allDay: false };
  if (d.type === "date" || (!d.date_time && d.date)) return { iso: d.date ? `${d.date.slice(0, 10)}T00:00:00.000Z` : null, allDay: true };
  const v = String(d.date_time || "");
  if (!v) return { iso: null, allDay: false };
  if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(v)) return { iso: isoOf(v), allDay: false };
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(v);
  if (!m) return { iso: null, allDay: false };
  try { return { iso: localToUtc(`${m[1]}T${m[2]}`, d.timezone || calTz || "UTC"), allDay: false }; }
  catch { return { iso: localToUtc(`${m[1]}T${m[2]}`, "UTC"), allDay: false }; }
}

export function unipileEventToIcs(e: UpEvent, calTz: string | null): IcsEvent | null {
  const uid = e.ical_uid || e.id;
  if (!uid) return null;
  const s = upDateIso(e.start, e.timezone || calTz);
  const org = e.organizer?.email ? mailOf(e.organizer.email) : "";
  return {
    uid, summary: e.title?.trim() || null, status: e.is_cancelled ? "CANCELLED" : "CONFIRMED",
    start: s.iso, end: upDateIso(e.end, e.timezone || calTz).iso, allDay: s.allDay || !!e.is_all_day,
    recurring: !!e.master_event_id || !!e.recurrence?.length, created: isoOf(e.created_at),
    url: meetingLink(e.conference?.url, e.location, e.body),
    booking: bookingLink(e.body, e.location),
    organizer: org ? { email: org, name: e.organizer?.display_name || null } : null,
    attendees: (e.attendees || []).flatMap((a) => {
      const email = a.email ? mailOf(a.email) : "";
      if (!email) return [];
      return [{ email, name: a.display_name || null, partstat: UP_STATUS[a.response_status || ""] || "NEEDS-ACTION", cutype: a.is_resource || a.type === "resource" ? "RESOURCE" : "INDIVIDUAL", role: null }];
    }),
  };
}

/** Calendario a partir de las páginas de eventos de Unipile. `self` = correos que la cuenta dice que son suyos. */
export function calendarFromUnipile(events: UpEvent[], calTz: string | null): IcsCalendar & { self: string[] } {
  const self = new Set<string>();
  const out: IcsEvent[] = [];
  for (const e of events) {
    for (const a of e.attendees || []) if (a.is_self && a.email) { const m = mailOf(a.email); if (m) self.add(m); }
    const ev = unipileEventToIcs(e, calTz);
    if (ev) out.push(ev);
  }
  return { name: null, timezone: calTz, events: out, self: [...self] };
}

/** Correo de una cuenta de Unipile (lo busca en sus datos de conexión y en el nombre del calendario). */
export function unipileAccountEmail(account: unknown, calendars: { name?: string; id?: string; is_default?: boolean }[] = []): string | null {
  const found: string[] = [];
  const walk = (v: unknown, depth: number) => {
    if (depth > 4 || found.length) return;
    if (typeof v === "string") { const m = mailOf(v); if (m) found.push(m); return; }
    if (v && typeof v === "object") for (const k of Object.keys(v as object)) {
      if (/token|secret|password|cookie/i.test(k)) continue;
      walk((v as Record<string, unknown>)[k], depth + 1);
    }
  };
  const a = (account || {}) as Record<string, unknown>;
  walk(a.name, 0); walk(a.connection_params, 0); walk(a.username, 0); walk(a.email, 0);
  const def = calendars.find((c) => c.is_default) || calendars[0];
  if (!found.length && def) { walk(def.name, 0); walk(def.id, 0); }
  return found[0] || null;
}

// ── Flujo de seguimiento para los que NO aceptan (09-12-2026, petición del dueño) ─────────────────
// Como una campaña con follow-ups: pasos en orden, cada uno con cuándo sale, asunto y texto. Se para en
// cuanto la persona acepta (pasa a «gracias» + recordatorios) o rechaza. Reglas para no ser pesado:
//   · cada paso sale una vez y en orden; si se juntan varios, sale solo el último y los otros se saltan;
//   · un paso «antes de la reunión» que ya había pasado al agendar se salta (no tiene sentido);
//   · mínimo 2 h entre correos y nada de noche, salvo los de 1 h o menos antes de la reunión;
//   · nada se manda pasada la hora de la reunión.
export type FlowAnchor = "booking" | "previous" | "before";
export type FlowUnit = "min" | "hours" | "days";
export interface FlowStep { id: string; name: string; anchor: FlowAnchor; wait: number; unit: FlowUnit; subject: string; body: string; enabled?: boolean }
export type FlowState = Record<string, { at: string; skipped?: boolean }>;
export const FLOW_MAX_STEPS = 10;
export const FLOW_GAP_MIN = 120;
export const FLOW_NEAR_MIN = 60;        // «1 h o menos antes»: también de noche y con 45 min desde el anterior
export const FLOW_MERGE_H = 12;         // un follow-up no sale si otro paso posterior (no el de última hora) llega en < 12 h
const isNear = (s: FlowStep) => s.anchor === "before" && flowWaitMs(s) <= FLOW_NEAR_MIN * 60_000;
/** ¿Este follow-up se junta con uno posterior que llega enseguida? (entonces sale solo el posterior) */
function mergesLater(flow: FlowStep[], due: (number | null)[], i: number, at: number): boolean {
  if (flow[i].anchor !== "previous") return false;
  for (let j = i + 1; j < flow.length; j++) if (due[j] !== null && !isNear(flow[j]) && (due[j] as number) <= at + FLOW_MERGE_H * 3_600_000) return true;
  return false;
}
const UNIT_MS: Record<FlowUnit, number> = { min: 60_000, hours: 3_600_000, days: 86_400_000 };
export const flowWaitMs = (s: Pick<FlowStep, "wait" | "unit">) => Math.max(0, Number(s.wait) || 0) * (UNIT_MS[s.unit] || UNIT_MS.hours);

/** El flujo de siempre (lo que hacía antes, ahora editable). */
export function defaultFlow(t: Partial<Record<keyof typeof DEFAULT_TEMPLATES, string | null>> = {}): FlowStep[] {
  const T = (k: keyof typeof DEFAULT_TEMPLATES) => t[k] || DEFAULT_TEMPLATES[k];
  return [
    { id: "s1", name: "Pedir que acepte", anchor: "booking", wait: 20, unit: "min", subject: T("ask_subject"), body: T("ask_body") },
    { id: "s2", name: "Insistir", anchor: "previous", wait: 2, unit: "days", subject: T("nudge_subject"), body: T("nudge_body") },
    { id: "s3", name: "Recordatorio del día antes", anchor: "before", wait: 1, unit: "days", subject: T("r1d_subject"), body: T("r1d_body") },
    { id: "s4", name: "Empezamos en 30 minutos", anchor: "before", wait: 30, unit: "min", subject: T("r30_subject"), body: T("r30_body") },
  ];
}

/** Valida y limpia un flujo que llega del navegador. Devuelve el flujo o el error. */
export function cleanFlow(raw: unknown): { steps?: FlowStep[]; error?: string } {
  if (!Array.isArray(raw)) return { error: "El flujo no es válido." };
  if (raw.length > FLOW_MAX_STEPS) return { error: `Como mucho ${FLOW_MAX_STEPS} pasos.` };
  const seen = new Set<string>();
  const steps: FlowStep[] = [];
  for (const [i, r] of raw.entries()) {
    const o = (r || {}) as Record<string, unknown>;
    let id = String(o.id || "").replace(/[^\w-]/g, "").slice(0, 40) || `s${Date.now().toString(36)}${i}`;
    while (seen.has(id)) id = `${id}x`;
    seen.add(id);
    const anchor = (["booking", "previous", "before"] as const).includes(o.anchor as FlowAnchor) ? o.anchor as FlowAnchor : "previous";
    const unit = (["min", "hours", "days"] as const).includes(o.unit as FlowUnit) ? o.unit as FlowUnit : "hours";
    const wait = Math.round(Number(o.wait));
    const subject = String(o.subject || "").trim().slice(0, 200);
    const body = String(o.body || "").trim().slice(0, 4000);
    const name = String(o.name || "").trim().slice(0, 60) || `Paso ${i + 1}`;
    if (!Number.isFinite(wait) || wait < 0 || wait > 1000) return { error: `Paso ${i + 1}: el tiempo no es válido.` };
    if (anchor === "before" && wait * UNIT_MS[unit] < 10 * 60_000) return { error: `Paso ${i + 1}: «antes de la reunión» tiene que ser al menos 10 minutos antes.` };
    if (!subject || !body) return { error: `Paso ${i + 1}: falta el asunto o el texto.` };
    steps.push({ id, name, anchor, wait, unit, subject, body, enabled: o.enabled !== false });
  }
  return { steps };
}

/** Estado del flujo con lo enviado antes de que existiera (ask/nudge) contado como sus primeros pasos. */
export function flowStateOf(m: { flow_state?: FlowState | null; ask_sent_at?: string | null; nudge_sent_at?: string | null }, flow: FlowStep[]): FlowState {
  const st: FlowState = { ...(m.flow_state || {}) };
  if (!Object.keys(st).length) {
    const on = flow.filter((s) => s.enabled !== false);
    if (m.ask_sent_at && on[0]) st[on[0].id] = { at: m.ask_sent_at };
    if (m.nudge_sent_at && on[1]) st[on[1].id] = { at: m.nudge_sent_at };
  }
  return st;
}

/** Cuándo tocaría cada paso (ms) o null si ya salió/se saltó o no va a salir nunca (un «antes de la
 *  reunión» que ya había pasado al agendar, o cualquiera que caería después de la reunión). Los pasos
 *  «después del anterior» cuentan desde el último paso enviado o saltado, y esperan a que ese salga. */
export function flowDue(flow: FlowStep[], st: FlowState, created: number, start: number): (number | null)[] {
  let prevAt: number | null = created;
  return flow.map((s) => {
    if (s.enabled === false) return null;
    let due: number | null;
    if (s.anchor === "booking") due = created + flowWaitMs(s);
    else if (s.anchor === "before") { due = start - flowWaitMs(s); if (due <= created) due = null; }
    else due = prevAt === null ? null : prevAt + flowWaitMs(s);
    if (due !== null && due >= start - 5 * 60_000) due = null;
    const done = st[s.id];
    if (done) { prevAt = Date.parse(done.at); return null; }
    if (due !== null) prevAt = null;       // el siguiente «después del anterior» espera a este
    return due;
  });
}

/** ¿Qué paso del flujo toca ahora? Devuelve el paso y los que se saltan (anteriores sin enviar). */
export function nextFlowStep(
  m: { partstat: string; start_at: string; event_status: string; created_on_calendar: string | null; skip?: boolean; flow_state?: FlowState | null; ask_sent_at?: string | null; nudge_sent_at?: string | null; thanks_sent_at?: string | null; r1d_sent_at?: string | null; r30_sent_at?: string | null },
  flow: FlowStep[], now = Date.now(), tz = "Europe/Madrid",
): { step: FlowStep; skip: string[] } | null {
  if (m.skip || m.event_status === "cancelled" || !isPending(m.partstat)) return null;
  const start = Date.parse(m.start_at);
  if (!(start > now)) return null;
  const st = flowStateOf(m, flow);
  const created = m.created_on_calendar ? Date.parse(m.created_on_calendar) : now - 86_400_000 * 365;
  const due = flowDue(flow, st, created, start);
  let pick = -1;
  for (let i = 0; i < flow.length; i++) if (due[i] !== null && (due[i] as number) <= now) pick = i;
  if (pick < 0) return null;
  const step = flow[pick];
  if (mergesLater(flow, due, pick, now)) return null;
  const near = isNear(step);
  const last = Math.max(lastMailAt(m as MailState), ...Object.values(st).filter((x) => !x.skipped).map((x) => Date.parse(x.at)));
  if (!near) {
    if (isQuiet(now, tz)) return null;
    if (start - now < MIN_LEAD_MIN * 60_000 && step.anchor !== "before") return null;
    if (last && now - last < FLOW_GAP_MIN * 60_000) return null;
  } else if (last && now - last < R30_GAP_MIN * 60_000) return null;
  const skip = flow.slice(0, pick).filter((s) => s.enabled !== false && !st[s.id]).map((s) => s.id);
  return { step, skip };
}

/** Plan de ejemplo: cuándo saldría cada paso para una reunión agendada en `created` para `start`. */
export function planFlow(flow: FlowStep[], created: number, start: number): (number | null)[] {
  const st: FlowState = {};
  const out: (number | null)[] = flow.map(() => null);
  // Se simula paso a paso: el que toque primero «sale» y los anteriores sin enviar se saltan.
  for (let guard = 0; guard < flow.length * 2; guard++) {
    const due = flowDue(flow, st, created, start);
    let best = -1;
    for (let i = 0; i < flow.length; i++) if (due[i] !== null && (best < 0 || (due[i] as number) < (due[best] as number) || ((due[i] as number) === (due[best] as number) && i > best))) best = i;
    if (best < 0) break;
    const at = due[best] as number;
    // Si a esa hora ya tocaban otros posteriores, sale el último de ellos.
    let pick = best;
    for (let i = best + 1; i < flow.length; i++) if (due[i] !== null && (due[i] as number) <= at) pick = i;
    if (mergesLater(flow, due, pick, at)) { st[flow[pick].id] = { at: new Date(at).toISOString(), skipped: true }; continue; }
    for (let i = 0; i < pick; i++) if (flow[i].enabled !== false && !st[flow[i].id]) st[flow[i].id] = { at: new Date(at).toISOString(), skipped: true };
    st[flow[pick].id] = { at: new Date(at).toISOString() };
    out[pick] = at;
  }
  return out;
}

/** Si un paso del flujo hace de «día antes» o de «30 min antes», se marca como tal: si luego acepta, no se le repite. */
export function flowMarks(step: FlowStep): ("r1d_sent_at" | "r30_sent_at")[] {
  if (step.anchor !== "before") return [];
  const w = flowWaitMs(step);
  if (w <= FLOW_NEAR_MIN * 60_000) return ["r30_sent_at"];
  if (w >= R1D_UNTIL_H * 3_600_000 && w <= 36 * 3_600_000) return ["r1d_sent_at"];
  return [];
}

/** Progreso del flujo para la pantalla: lo enviado/saltado y el próximo paso con su hora. */
export function flowProgress(
  m: Parameters<typeof nextFlowStep>[0], flow: FlowStep[], now = Date.now(), tz = "Europe/Madrid",
): { done: { id: string; name: string; at: string; skipped?: boolean }[]; next: { id: string; name: string; at: string } | null } {
  const st = flowStateOf(m, flow);
  const done = flow.filter((s) => st[s.id]).map((s) => ({ id: s.id, name: s.name, ...st[s.id] }));
  if (m.skip || m.event_status === "cancelled" || !isPending(m.partstat)) return { done, next: null };
  const start = Date.parse(m.start_at);
  const created = m.created_on_calendar ? Date.parse(m.created_on_calendar) : now - 86_400_000 * 365;
  const due = flowDue(flow, st, created, start);
  let best = -1;
  for (let i = 0; i < flow.length; i++) if (due[i] !== null && (best < 0 || (due[i] as number) < (due[best] as number))) best = i;
  if (best < 0) return { done, next: null };
  // De noche no sale (salvo el de última hora): se enseña la hora a la que saldrá de verdad.
  let at = Math.max(due[best] as number, now);
  if (!isNear(flow[best])) for (let k = 0; k < 60 && isQuiet(at, tz); k++) at = Math.ceil((at + 1) / 900_000) * 900_000;
  return { done, next: { id: flow[best].id, name: flow[best].name, at: new Date(at).toISOString() } };
}

// ── Embudo de ventas (09-12-2026, petición del dueño) ──────────────────────────────────────────────
// Cada lead (un correo) avanza: invitado → aceptó → reunión (por marcar) → show → etapas propias (p. ej.
// propuesta, cliente). Salidas: no-show (con su flujo para volver a agendar), rechazó/canceló y perdido.
export interface FunnelStage { id: string; name: string }
export const DEFAULT_FUNNEL_STAGES: FunnelStage[] = [{ id: "propuesta", name: "Propuesta" }, { id: "cliente", name: "Cliente" }];
export const CORE_LAYERS = [
  { id: "invited", name: "Agendada" },
  { id: "accepted", name: "Aceptó" },
  { id: "meeting", name: "Reunión" },
  { id: "show", name: "Show" },
] as const;
export type FunnelPlace = "invited" | "accepted" | "meeting" | "show" | "no_show" | "declined" | "lost" | string;

export function cleanStages(raw: unknown): { stages?: FunnelStage[]; error?: string } {
  if (!Array.isArray(raw)) return { error: "Etapas no válidas." };
  if (raw.length > 8) return { error: "Como mucho 8 etapas propias." };
  const seen = new Set<string>(["invited", "accepted", "meeting", "show", "no_show", "declined", "lost"]);
  const out: FunnelStage[] = [];
  for (const [i, r] of raw.entries()) {
    const o = (r || {}) as Record<string, unknown>;
    const name = String(o.name || "").trim().slice(0, 40);
    if (!name) return { error: `Etapa ${i + 1}: ponle un nombre.` };
    let id = String(o.id || "").replace(/[^\w-]/g, "").slice(0, 40) || `e${i}${name.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 12)}`;
    while (seen.has(id)) id = `${id}x`;
    seen.add(id);
    out.push({ id, name });
  }
  return { stages: out };
}

export interface FunnelMeeting {
  id: string; start_at: string; end_at: string | null; partstat: string; event_status: string; created_on_calendar: string | null;
  outcome: string | null; outcome_at: string | null;
}
/** Dónde está un lead ahora, a partir de sus reuniones (la más reciente manda) y de la etapa a mano. */
export function funnelPlace(meetings: FunnelMeeting[], manual: string | null | undefined, stages: FunnelStage[], now = Date.now()): { place: FunnelPlace; current: FunnelMeeting | null; rebooked: boolean } {
  const live = meetings.filter((m) => m.event_status !== "cancelled").sort((a, b) => Date.parse(a.start_at) - Date.parse(b.start_at));
  const upcoming = live.filter((m) => Date.parse(m.end_at || m.start_at) > now && m.partstat !== "DECLINED");
  const past = live.filter((m) => Date.parse(m.end_at || m.start_at) <= now);
  const rebooked = upcoming.length > 0 && past.some((m) => m.outcome === "no_show");
  if (manual === "lost") return { place: "lost", current: upcoming[0] || past[past.length - 1] || null, rebooked };
  if (manual && stages.some((s) => s.id === manual)) return { place: manual, current: past[past.length - 1] || upcoming[0] || null, rebooked };
  if (upcoming.length) {
    const m = upcoming[0];
    return { place: m.partstat === "ACCEPTED" ? "accepted" : "invited", current: m, rebooked };
  }
  const last = past[past.length - 1];
  if (last) {
    if (last.outcome === "show") return { place: "show", current: last, rebooked };
    if (last.outcome === "no_show") return { place: "no_show", current: last, rebooked };
    if (last.partstat === "DECLINED") return { place: "declined", current: last, rebooked };
    return { place: "meeting", current: last, rebooked };
  }
  const any = [...meetings].sort((a, b) => Date.parse(b.start_at) - Date.parse(a.start_at))[0] || null;
  return { place: "declined", current: any, rebooked };   // solo reuniones canceladas o rechazadas
}

/** Hasta qué capa del embudo ha llegado (para la conversión entre capas). -1 = no cuenta. */
export function reachedIndex(place: FunnelPlace, stages: FunnelStage[], hadShow: boolean): number {
  const core = ["invited", "accepted", "meeting", "show"];
  const i = core.indexOf(place);
  if (i >= 0) return i;
  const j = stages.findIndex((s) => s.id === place);
  if (j >= 0) return 4 + j;
  if (place === "no_show") return 2;
  if (place === "declined") return 0;
  if (place === "lost") return hadShow ? 3 : 0;
  return -1;
}

/** Flujo de no-show: lo de siempre, editable igual que el de «sin aceptar». */
export function defaultNoShowFlow(): FlowStep[] {
  return [
    { id: "n1", name: "Te reenvío el enlace", anchor: "booking", wait: 15, unit: "min",
      subject: "¿Buscamos otro hueco, {{nombre}}?",
      body: "Hola {{nombre}},\n\nHe visto que al final no hemos podido reunirnos hoy. ¡No pasa nada! Te vuelvo a dejar el enlace para que elijas el día y la hora que mejor te vengan:\n\n{{enlace_agenda}}\n\n¡Hablamos pronto!" },
    { id: "n2", name: "Último recordatorio", anchor: "previous", wait: 2, unit: "days",
      subject: "Te dejo el enlace por aquí",
      body: "Hola {{nombre}},\n\nTe escribo por última vez por si se te pasó: si te sigue interesando hablar, aquí puedes reservar en un minuto:\n\n{{enlace_agenda}}\n\nSi ahora no es buen momento, dímelo y lo dejamos para más adelante." },
  ];
}

/** ¿Qué paso del flujo de no-show toca? Se para si vuelve a agendar. */
export function nextNoShowStep(
  m: { outcome: string | null; outcome_at: string | null; skip?: boolean; noshow_state?: FlowState | null } & Partial<MailState>,
  flow: FlowStep[], rebooked: boolean, now = Date.now(), tz = "Europe/Madrid",
): { step: FlowStep; skip: string[] } | null {
  if (m.skip || rebooked || m.outcome !== "no_show" || !m.outcome_at) return null;
  const st: FlowState = { ...(m.noshow_state || {}) };
  const from = Date.parse(m.outcome_at);
  if (now - from > 30 * 86_400_000) return null;                    // pasado un mes, ya no
  const steps = flow.filter((s) => s.anchor !== "before");
  const due = flowDue(steps, st, from, from + 60 * 86_400_000);
  let pick = -1;
  for (let i = 0; i < steps.length; i++) if (due[i] !== null && (due[i] as number) <= now) pick = i;
  if (pick < 0) return null;
  if (isQuiet(now, tz)) return null;
  const last = Math.max(0, ...Object.values(st).filter((x) => !x.skipped).map((x) => Date.parse(x.at)));
  if (last && now - last < FLOW_GAP_MIN * 60_000) return null;
  return { step: steps[pick], skip: steps.slice(0, pick).filter((s) => s.enabled !== false && !st[s.id]).map((s) => s.id) };
}
