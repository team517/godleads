// LinkedIn sobre Unipile (28-11-2026): utilidades puras que comparten linkedin-api, linkedin-engine
// y linkedin-webhook (y las pruebas). Nada de red aquí.
import { replaceVariables } from "./personalize.ts";

export const INVITE_NOTE_MAX = 300;      // cuentas de pago; las gratuitas, 200 (docs de Unipile)
export const INVITE_NOTE_MAX_FREE = 200;
export const DAILY_INVITES_MAX = 50;    // tope de Unipile V2: 50 invitaciones al día por cuenta
export const MESSAGE_MAX = 8000;

/** El identificador público de un perfil: "https://www.linkedin.com/in/Ana-Lopez-12/?x=1" → "ana-lopez-12".
 *  También vale el identificador suelto. Empresas, Sales Navigator o enlaces raros → null. */
export function publicIdFromUrl(raw: string | null | undefined): string | null {
  let s = String(raw || "").trim();
  if (!s) return null;
  const m = /linkedin\.com\/in\/([^/?#\s]+)/i.exec(s);
  if (m) s = m[1];
  else if (/[/:.]/.test(s) || /\s/.test(s)) return null;
  // A veces viene codificado dos veces (%25c3%25a1 → %c3%a1 → á). LinkedIn admite emojis y símbolos
  // (® ™) en los enlaces personalizados: se aceptan; sólo se rechaza lo que no puede ser un perfil.
  for (let i = 0; i < 2 && /%[0-9a-f]{2}/i.test(s); i++) {
    try { s = decodeURIComponent(s); } catch { break; }
  }
  s = s.trim().replace(/\/+$/, "").toLowerCase();
  return /^[^\s/?#&%"'<>]{2,100}$/u.test(s) && !/^[._-]/.test(s) ? s : null;
}

export const profileUrl = (publicId: string) => `https://www.linkedin.com/in/${encodeURIComponent(publicId)}/`;

export interface LeadFields { first_name?: string | null; last_name?: string | null; company_name?: string | null; title?: string | null }

/** Rellena {{first_name}}, {{company_name}}… igual que en los correos: nunca deja un {{…}} visible. */
export function renderText(body: string, lead: LeadFields): string {
  const f: Record<string, string> = {};
  if (lead.first_name) f.first_name = lead.first_name;
  if (lead.last_name) f.last_name = lead.last_name;
  if (lead.first_name || lead.last_name) f.full_name = [lead.first_name, lead.last_name].filter(Boolean).join(" ");
  if (lead.company_name) f.company_name = lead.company_name;
  if (lead.title) f.title = lead.title;
  return replaceVariables(body || "", f, "es").replace(/[ \t]+\n/g, "\n").trim();
}

/** La nota de invitación tiene un máximo (300; 200 en cuentas gratuitas): si las variables la alargan,
 *  se corta en una palabra. */
export function fitInviteNote(text: string, max = INVITE_NOTE_MAX): string {
  const t = (text || "").trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max - 1);
  const sp = cut.lastIndexOf(" ");
  return `${(sp > max * 0.66 ? cut.slice(0, sp) : cut).replace(/[\s,;:.-]+$/, "")}…`;
}

/** Hora local de la cuenta. weekday: 1 = lunes … 7 = domingo. */
export function localClock(now: Date, timeZone: string): { hour: number; minute: number; weekday: number; date: string } {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-GB", {
    timeZone, hour12: false, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", weekday: "short",
  }).formatToParts(now).map((p) => [p.type, p.value]));
  const wd = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(String(parts.weekday)) + 1;
  return { hour: Number(parts.hour) % 24, minute: Number(parts.minute), weekday: wd, date: `${parts.year}-${parts.month}-${parts.day}` };
}

/** Instante UTC en que empieza el día local (para contar lo hecho "hoy"). */
export function startOfLocalDay(now: Date, timeZone: string): Date {
  const c = localClock(now, timeZone);
  return new Date(now.getTime() - (c.hour * 60 + c.minute) * 60_000 - now.getUTCSeconds() * 1000 - now.getUTCMilliseconds());
}

export interface SendWindow { send_start_hour: number; send_end_hour: number; send_days: number[]; timezone: string }

export function inWindow(w: SendWindow, now: Date): boolean {
  const c = localClock(now, w.timezone);
  return (w.send_days || []).includes(c.weekday) && c.hour >= w.send_start_hour && c.hour < w.send_end_hour;
}

/** Próxima apertura del horario (a la hora en punto de inicio de un día permitido). */
export function nextWindowStart(w: SendWindow, now: Date): Date {
  for (let h = 1; h <= 24 * 8; h++) {
    const t = new Date(Math.floor(now.getTime() / 3_600_000) * 3_600_000 + h * 3_600_000);
    const c = localClock(t, w.timezone);
    if (c.hour === w.send_start_hour && (w.send_days || []).includes(c.weekday)) return t;
  }
  return new Date(now.getTime() + 86_400_000);
}

/** Minutos al azar entre dos acciones de la misma cuenta: LinkedIn detecta los ritmos regulares. */
export const jitterMs = (minMin: number, maxMin: number, rnd: () => number = Math.random) =>
  Math.round((minMin + rnd() * (maxMin - minMin)) * 60_000);

export type UnipileErrorKind =
  | "limit"           // tope temporal de LinkedIn: la cuenta para hasta mañana
  | "rate"            // demasiadas peticiones: se espera un rato
  | "auth"            // la cuenta se ha desconectado o está restringida: hay que reconectarla
  | "already_invited" // ya estaba invitado: se sigue como invitado
  | "already_connected"
  | "not_first_degree"
  | "note_too_long"   // la nota pasa del máximo de la cuenta (200 en gratuitas)
  | "lead"            // ese contacto no se puede (no existe, bloqueado…): se salta
  | "retry";          // fallo pasajero: se vuelve a intentar más tarde

/** Errores de Unipile V2 (type "provider/…" | "api/…", más el detalle de LinkedIn) → qué hacer. */
export function classifyUnipileError(status: number, type?: string | null, detail?: string | null): UnipileErrorKind {
  const t = String(type || "").toLowerCase();
  const d = String(detail || "").toLowerCase();
  if (/cannot_resend_yet|limit_exceeded|connection_limit_reached|invitation limit|weekly limit|limit (is )?reached/.test(`${t} ${d}`)) return "limit";
  if (status === 429 || /too_many_requests/.test(t)) return "rate";
  if (/already_invited|already invited|invitation (is )?(already )?pending|cannot_resend_within_24hrs|recently invited/.test(`${t} ${d}`)) return "already_invited";
  if (/already_connected|already connected|already a (relation|connection)/.test(`${t} ${d}`)) return "already_connected";
  if (/first.?degree|not (a )?(connection|relation)|not_allowed_inmail/.test(`${t} ${d}`)) return "not_first_degree";
  if (/too_many_characters|too long|characters|max(imum)? length/.test(`${t} ${d}`)) return "note_too_long";
  if (status === 401 || /invalid_credentials|invalid_authorization|expired_authorization|disconnected|account_restricted/.test(t)) return "auth";
  if (status === 409) return "already_invited";
  if (status === 404 || status === 400 || status === 422 || /resource_not_found|invalid_parameters|unprocessable_entity|blocked/.test(t)) return "lead";
  return "retry";
}

export type StepKind = "visit" | "invite" | "message" | "email" | "whatsapp" | "follow";
export const DAILY_FOLLOWS_DEFAULT = 30;   // seguir: LinkedIn no publica tope; 20-40 al día es lo habitual en las herramientas
export const WEEKLY_FOLLOWS_DEFAULT = 100;

// ── Seguir con ritmo humano (13-12-2026) ─────────────────────────────────────────────────────────
// El tope semanal se reparte entre los días de envío que quedan (hoy incluido), de modo que se agota
// el último día; y lo que toca hoy se reparte por toda la franja horaria en vez de salir de golpe.

/** Instante UTC en que empieza la semana local (lunes a las 0:00). */
export function startOfLocalWeek(now: Date, timeZone: string): Date {
  const c = localClock(now, timeZone);
  return new Date(startOfLocalDay(now, timeZone).getTime() - (c.weekday - 1) * 86_400_000);
}

/** Días de envío que quedan en la semana, contando hoy si es día de envío (weekday 1 = lunes … 7 = domingo). */
export function sendDaysLeftInWeek(weekday: number, sendDays: number[]): number {
  let n = 0;
  for (let d = weekday; d <= 7; d++) if ((sendDays || []).includes(d)) n++;
  return n;
}

/**
 * Cuántos "seguir" tocan hoy: lo que queda del tope semanal (al empezar el día) repartido entre los
 * días de envío que faltan, sin pasar del tope diario. Si un día se hace menos, los siguientes
 * absorben la diferencia (hasta el tope diario).
 */
export function followShareToday(o: { daily: number; weekly: number | null; sentToday: number; sentWeek: number; daysLeft: number }): number {
  if (o.daily <= 0) return 0;
  if (o.weekly == null || o.weekly <= 0) return o.daily;
  const leftAtDayStart = Math.max(0, o.weekly - Math.max(0, o.sentWeek - o.sentToday));
  const share = o.daysLeft > 0 ? Math.ceil(leftAtDayStart / o.daysLeft) : 0;
  return Math.max(0, Math.min(o.daily, share));
}

/**
 * Ritmo dentro del horario: el n-ésimo "seguir" del día tiene su hueco a partir de n × (franja / cupo).
 * Puede adelantarse hasta un 35 % del hueco, al azar, para no caer siempre en el mismo minuto.
 * Devuelve si toca ahora y, si no, los minutos hasta el hueco.
 */
export function followSlot(o: { share: number; sentToday: number; minutesIntoWindow: number; windowMinutes: number }, rnd: () => number = Math.random): { due: boolean; waitMin: number } {
  if (o.share <= 0 || o.sentToday >= o.share) return { due: false, waitMin: 0 };
  if (o.windowMinutes <= 0) return { due: true, waitMin: 0 };
  const slot = o.windowMinutes / o.share;
  const nextAt = o.sentToday * slot;
  const early = slot * 0.35 * rnd();
  if (o.minutesIntoWindow + early >= nextAt) return { due: true, waitMin: 0 };
  return { due: false, waitMin: Math.max(1, Math.ceil(nextAt - o.minutesIntoWindow - early)) };
}
export interface StepLite { kind: StepKind; body: string; delay_days: number; subject?: string }

/** Correo de un contacto: válido o null. */
export function cleanEmail(raw: string | null | undefined): string | null {
  const s = String(raw || "").trim().toLowerCase().replace(/^mailto:/, "");
  return /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[a-z]{2,}$/.test(s) && s.length <= 254 ? s : null;
}

/** Problemas de una secuencia antes de lanzarla (null = lista). */
export function sequenceProblem(steps: StepLite[]): string | null {
  if (!steps.length) return "Añade al menos un paso.";
  const invites = steps.filter((s) => s.kind === "invite").length;
  if (invites > 1) return "Solo puede haber una invitación por secuencia.";
  if (steps.filter((s) => s.kind === "follow").length > 1) return "Solo puede haber un «Seguir» por secuencia.";
  const firstInvite = steps.findIndex((s) => s.kind === "invite");
  const firstMessage = steps.findIndex((s) => s.kind === "message");
  if (firstInvite >= 0 && firstMessage >= 0 && firstMessage < firstInvite) return "Los mensajes van después de la invitación: solo se puede escribir a quien ya es contacto.";
  let emailsBefore = 0;
  for (const s of steps) {
    if (s.kind === "message" && !s.body.trim()) return "Hay un mensaje vacío.";
    if (s.kind === "whatsapp" && !s.body.trim()) return "Hay un WhatsApp vacío.";
    if (s.kind === "whatsapp" && s.body.length > 4000) return "Un WhatsApp es demasiado largo.";
    if (s.kind === "email") {
      if (!s.body.trim()) return "Hay un correo sin texto.";
      if (!emailsBefore && !(s.subject || "").trim()) return "El primer correo necesita asunto.";
      emailsBefore++;
    }
    if (s.kind === "invite" && s.body.length > INVITE_NOTE_MAX) return `La nota de la invitación pasa de ${INVITE_NOTE_MAX} caracteres.`;
    if (s.body.length > MESSAGE_MAX) return "Un mensaje es demasiado largo.";
    if (!Number.isInteger(s.delay_days) || s.delay_days < 0 || s.delay_days > 60) return "Las esperas van de 0 a 60 días.";
  }
  return null;
}

// ── Limpieza de contactos (28-11-2026) ───────────────────────────────────────────────────────────
// Igual que en las campañas de correo (Maquibou): la empresa sin "S.L."/"S.A." ni eslóganes, para
// que "{{company_name}}" se lea natural en la nota ("en Erhardt", no "en ERHARDT PROYECTOS, S.L.U.").
const LEGAL = String.raw`(?:s\.?\s?l\.?\s?u\.?|s\.\s?l\.?|sl|s\.?\s?a\.?\s?u\.?|s\.\s?a\.?|sa|s\.a\.l\.?|s\.l\.l\.?|s\.c\.c\.l\.?|sccl|s\.?\s?coop\.?|sociedad limitada(?: unipersonal)?|sociedad an[oó]nima|ltd\.?|llc|gmbh|inc\.?|corp\.?)`;
const LEGAL_END = new RegExp(String.raw`(?:[,\s]+)${LEGAL}\s*\.?\s*$`, "i");

export function cleanCompanyName(raw: string | null | undefined): string {
  let s = String(raw || "").replace(/\s+/g, " ").trim();
  if (!s) return "";
  const orig = s;
  for (let i = 0; i < 2; i++) { const t = s.replace(LEGAL_END, "").replace(/[\s,.-]+$/, ""); if (t.length >= 2) s = t; }
  for (const sep of [" - ", " | ", " – ", " — ", ", "]) {
    const head = s.split(sep)[0].trim();
    if (s.includes(sep) && head.length >= 3) s = head;
  }
  // Todo en mayúsculas y largo → Título ("TRANSPORTES IBERIA" → "Transportes Iberia"); siglas cortas se quedan.
  if (s.length > 4 && s === s.toUpperCase() && /[A-ZÁÉÍÓÚÑ]{5,}/.test(s)) {
    s = s.toLowerCase().replace(/(^|[\s-])([\p{L}])/gu, (_m, a, b) => a + b.toUpperCase());
  }
  return s.length >= 2 ? s : orig;
}

/** Nombre de pila usable en un saludo: sin iniciales sueltas, sin MAYÚSCULAS, primer nombre. */
export function cleanFirstName(raw: string | null | undefined): string {
  const s = String(raw || "").replace(/\s+/g, " ").trim();
  if (!s || /^[\p{L}]\.?$/u.test(s) || /\d|@/.test(s)) return "";
  const t = s.length > 2 && s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s-])([\p{L}])/gu, (_m, a, b) => a + b.toUpperCase()) : s;
  return t.slice(0, 60);
}

// ── Cupo de invitaciones (anti-bloqueos) ─────────────────────────────────────────────────────────
// Datos: Unipile admite 50 invitaciones/día por cuenta; LinkedIn ~100-200/semana en cuentas activas y
// recomienda subir poco a poco en cuentas nuevas. Las cuentas GRATUITAS sólo pueden poner nota en
// ~5 invitaciones al MES (200 caracteres) y ~150 a la semana sin nota (docs de Unipile).
export const WEEKLY_INVITES_DEFAULT = 100;   // Unipile V2: gratuitas ~150/semana sin nota; de pago ~200
export const FREE_NOTES_PER_MONTH = 5;

/** Invitaciones que aún caben hoy: tope diario (con rampa las 2 primeras semanas) y tope semanal. */
export function invitesLeftToday(o: { daily: number; weekly: number; sentToday: number; sentWeek: number; daysSinceFirstInvite: number | null }): number {
  const d = o.daysSinceFirstInvite;
  // Rampa: semana 1 → 10/día; semana 2 → 15/día; después, lo configurado (guía de Unipile V2).
  const rampCap = d === null || d < 7 ? 10 : d < 14 ? 15 : Infinity;
  const dailyCap = Math.min(o.daily, rampCap, 50);
  return Math.max(0, Math.min(dailyCap - o.sentToday, o.weekly - o.sentWeek));
}
