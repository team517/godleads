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
  for (const line of unfold(text)) {
    const p = parseLine(line);
    if (!p) continue;
    if (p.name === "BEGIN") {
      if (p.value.toUpperCase() === "VEVENT") { ev = { uid: "", summary: null, status: null, start: null, end: null, allDay: false, recurring: false, created: null, organizer: null, attendees: [] }; depth = 0; }
      else if (ev) depth++;
      continue;
    }
    if (p.name === "END") {
      if (p.value.toUpperCase() === "VEVENT" && ev) { if (ev.uid) cal.events.push(ev); ev = null; }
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
  created_on_calendar: string | null;
}

/** Reuniones con gente de fuera que organiza el usuario, en la ventana [ahora, ahora + días]. */
export function meetingsFrom(cal: IcsCalendar, own: Set<string>, now = Date.now(), days = 60): MeetingRow[] {
  const rows: MeetingRow[] = [];
  for (const e of cal.events) {
    if (!e.start || e.allDay || e.recurring || !e.organizer) continue;
    if (!own.has(e.organizer.email)) continue;                     // solo las que organizas tú
    const t = Date.parse(e.start);
    if (!(t > now) || t > now + days * 86_400_000) continue;
    for (const a of e.attendees) {
      if (!isExternalAttendee(a, own)) continue;
      rows.push({
        event_uid: e.uid, attendee_email: a.email, attendee_name: a.name && !a.name.includes("@") ? a.name : null,
        partstat: a.partstat, start_at: e.start, end_at: e.end, summary: e.summary, organizer_email: e.organizer.email,
        event_status: e.status === "CANCELLED" ? "cancelled" : "confirmed", created_on_calendar: e.created,
      });
    }
  }
  return rows;
}

/** Margen antes de pedir la confirmación (tiempo para que la acepte sola) y antelación mínima. */
export const ASK_AFTER_MIN = 20;
export const MIN_LEAD_MIN = 90;

export type MailKind = "ask" | "thanks";
/** ¿Qué correo toca ahora a este invitado? (null = ninguno) */
export function nextMail(m: { partstat: string; start_at: string; event_status: string; created_on_calendar: string | null; ask_sent_at: string | null; thanks_sent_at: string | null; skip?: boolean }, now = Date.now()): MailKind | null {
  if (m.skip || m.event_status === "cancelled") return null;
  if (Date.parse(m.start_at) - now < MIN_LEAD_MIN * 60_000) return null;   // demasiado tarde para escribir
  if (m.partstat === "ACCEPTED") return m.thanks_sent_at ? null : "thanks";
  if (m.partstat === "NEEDS-ACTION" || m.partstat === "TENTATIVE") {
    if (m.ask_sent_at) return null;
    const created = m.created_on_calendar ? Date.parse(m.created_on_calendar) : 0;
    return now - created >= ASK_AFTER_MIN * 60_000 ? "ask" : null;
  }
  return null;                                                              // rechazada: nada
}

export const DEFAULT_TEMPLATES = {
  ask_subject: "Confirma nuestra reunión del {{dia}}",
  ask_body: "Hola {{nombre}},\n\nTe escribo por la reunión que tenemos el {{dia}} a las {{hora}}.\n\n¿Podrías aceptar la invitación del calendario? Así nos aseguramos de que la tienes reservada y no se nos pasa a ninguno de los dos. Solo tienes que abrir la invitación y pulsar «Sí».\n\n¡Muchas gracias y hablamos pronto!",
  thanks_subject: "¡Gracias! Nos vemos el {{dia}}",
  thanks_body: "Hola {{nombre}},\n\nMuchas gracias por confirmar la reunión.\n\nTe recuerdo que nos vemos el {{dia}} a las {{hora}}. Tenlo presente y, si te surge cualquier cosa, respóndeme a este correo y lo movemos.\n\n¡Hasta entonces!",
};

/** «martes 9 de diciembre» y «10:00», en la zona del calendario. */
export function whenParts(iso: string, tz: string): { dia: string; hora: string } {
  const d = new Date(iso);
  const zone = (() => { try { new Intl.DateTimeFormat("es-ES", { timeZone: tz }); return tz; } catch { return "Europe/Madrid"; } })();
  const dia = new Intl.DateTimeFormat("es-ES", { timeZone: zone, weekday: "long", day: "numeric", month: "long" }).format(d).replace(",", "");
  const hora = new Intl.DateTimeFormat("es-ES", { timeZone: zone, hour: "2-digit", minute: "2-digit", hour12: false }).format(d);
  return { dia, hora };
}

/** Rellena {{nombre}}, {{dia}}, {{hora}}, {{titulo}}. Sin nombre queda «Hola,» (no «Hola ,»). */
export function fillTemplate(tpl: string, v: { nombre: string | null; dia: string; hora: string; titulo: string | null }): string {
  const first = (v.nombre || "").trim().split(/\s+/)[0] || "";
  return tpl
    .replace(/\{\{\s*nombre\s*\}\}/gi, first)
    .replace(/\{\{\s*dia\s*\}\}/gi, v.dia)
    .replace(/\{\{\s*hora\s*\}\}/gi, v.hora)
    .replace(/\{\{\s*titulo\s*\}\}/gi, v.titulo || "")
    .replace(/[ \t]+([,.!?])/g, "$1")
    .replace(/[ \t]{2,}/g, " ");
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
