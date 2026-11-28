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
  try { s = decodeURIComponent(s); } catch { /* se queda como venía */ }
  s = s.trim().replace(/\/+$/, "").toLowerCase();
  return /^[\p{L}\p{N}][\p{L}\p{N}_-]{1,99}$/u.test(s) ? s : null;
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

export type StepKind = "visit" | "invite" | "message";
export interface StepLite { kind: StepKind; body: string; delay_days: number }

/** Problemas de una secuencia antes de lanzarla (null = lista). */
export function sequenceProblem(steps: StepLite[]): string | null {
  if (!steps.length) return "Añade al menos un paso.";
  const invites = steps.filter((s) => s.kind === "invite").length;
  if (invites > 1) return "Solo puede haber una invitación por secuencia.";
  const firstInvite = steps.findIndex((s) => s.kind === "invite");
  const firstMessage = steps.findIndex((s) => s.kind === "message");
  if (firstInvite >= 0 && firstMessage >= 0 && firstMessage < firstInvite) return "Los mensajes van después de la invitación: solo se puede escribir a quien ya es contacto.";
  for (const s of steps) {
    if (s.kind === "message" && !s.body.trim()) return "Hay un mensaje vacío.";
    if (s.kind === "invite" && s.body.length > INVITE_NOTE_MAX) return `La nota de la invitación pasa de ${INVITE_NOTE_MAX} caracteres.`;
    if (s.body.length > MESSAGE_MAX) return "Un mensaje es demasiado largo.";
    if (!Number.isInteger(s.delay_days) || s.delay_days < 0 || s.delay_days > 60) return "Las esperas van de 0 a 60 días.";
  }
  return null;
}
