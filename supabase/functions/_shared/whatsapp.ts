// WhatsApp QUITADO de Funnyleads (05-12-2026, petición del dueño tras una restricción por spam):
// no se conecta, no se envía y no se guarda nada nuevo. Los datos viejos se conservan. Para volver a
// activarlo: true aquí, recuperar de git la parte de la web (pages/WhatsApp, components/whatsapp…) y
// reactivar el cron whatsapp-engine.
export const WHATSAPP_ENABLED = false;
export const WHATSAPP_OFF_MESSAGE = "WhatsApp ya no está disponible en Funnyleads.";

// WhatsApp (30-11-2026): funciones puras que usan el motor, la API y la web (sin red ni base de datos).

/** Número → formato internacional sólo dígitos (34600111222) o null. Sin prefijo se asume España
 *  (9 cifras que empiezan por 6, 7, 8 o 9). Acepta "+34 600 11 12 22", "0034…", "(600) 111-222"… */
export function normalizePhone(raw: string | number | null | undefined, defaultCountry = "34"): string | null {
  let s = String(raw ?? "").trim();
  if (!s) return null;
  // Varios números en la celda ("600111222 / 911222333"): el primero.
  s = s.split(/[\/,;|]| o | or /i)[0].trim();
  const plus = s.startsWith("+");
  let d = s.replace(/[^0-9]/g, "");
  if (!d) return null;
  if (!plus && d.startsWith("00")) d = d.slice(2);
  else if (!plus && d.length === 9 && /^[6-9]/.test(d)) d = defaultCountry + d;
  // España con el 34 y un 0 de más o sin él: 340600… no existe.
  if (/^34\d{9}$/.test(d) && !/^34[6-9]/.test(d)) return null;
  if (!/^[1-9]\d{7,14}$/.test(d)) return null;
  return d;
}

/** ¿Es un móvil (sirve para WhatsApp)? En España, 6xx y 7xx. Fuera, se acepta (no se sabe). */
export function looksMobile(phone: string): boolean {
  if (/^34\d{9}$/.test(phone)) return /^34[67]/.test(phone);
  return true;
}

/** Id de WhatsApp para empezar una conversación con un número (docs Unipile V2). */
export const waUserId = (phone: string) => `${phone}@s.whatsapp.net`;

/** De un id de WhatsApp (34600111222@s.whatsapp.net) o "+34 600…" al número; los @lid no son números. */
export function phoneFromWaId(id: string | null | undefined): string | null {
  const s = String(id || "");
  const m = /^(\d{8,15})@s\.whatsapp\.net$/.exec(s);
  if (m) return m[1];
  if (/@/.test(s)) return null;
  return normalizePhone(s);
}

/** Para enseñar: +34 600 11 12 22 (España) o +código resto. */
export function formatPhone(phone: string | null | undefined): string {
  const p = String(phone || "");
  if (/^34\d{9}$/.test(p)) return `+34 ${p.slice(2, 5)} ${p.slice(5, 7)} ${p.slice(7, 9)} ${p.slice(9)}`;
  return p ? `+${p}` : "";
}

/** Topes anti-bloqueo. Conversaciones NUEVAS al día: rampa las dos primeras semanas. */
export const WA_NEW_CHATS_DEFAULT = 20;
export const WA_NEW_CHATS_MAX = 40;
export const WA_MESSAGES_DEFAULT = 60;
export const WA_RAMP = [{ days: 7, max: 10 }, { days: 14, max: 15 }];
export const WA_GAP_MIN = 4, WA_GAP_MAX = 12;          // minutos al azar entre envíos
export const WA_BODY_MAX = 4000;
/** Unipile: tras conectar o reconectar un WhatsApp, esperar hasta 24 h antes de escribir a nadie. */
export const WA_WARMUP_HOURS = 24;
/** Si en 7 días se empiezan ≥15 conversaciones y responde <5 %, WhatsApp puede limitar el número:
 *  ese día como mucho 5 nuevas (Unipile: "too many new chats without replies"). */
export const WA_LOW_REPLY = { minNew: 15, rate: 0.05, cap: 5 };

/** Hasta cuándo no se escribe tras conectar (o null si ya se puede). */
export function waWarmupUntil(connectedAt: string | null | undefined, nowMs = Date.now()): Date | null {
  const t = connectedAt ? Date.parse(connectedAt) : NaN;
  if (!Number.isFinite(t)) return null;
  const until = t + WA_WARMUP_HOURS * 3_600_000;
  return until > nowMs ? new Date(until) : null;
}

export function newChatsLeftToday(o: { daily: number; sentToday: number; daysSinceFirst: number | null }): number {
  let cap = Math.min(o.daily, WA_NEW_CHATS_MAX);
  const d = o.daysSinceFirst;
  if (d === null || d < WA_RAMP[0].days) cap = Math.min(cap, WA_RAMP[0].max);
  else if (d < WA_RAMP[1].days) cap = Math.min(cap, WA_RAMP[1].max);
  return Math.max(0, cap - o.sentToday);
}

export type WaStepKind = "whatsapp" | "email";
export interface WaStepLite { kind: WaStepKind; body: string; delay_days: number; subject?: string }

/** Qué falta para poder lanzar una secuencia de WhatsApp (o null si está bien). */
export function waSequenceProblem(steps: WaStepLite[]): string | null {
  if (!steps.length) return "Añade al menos un paso.";
  let emailsBefore = 0;
  for (const s of steps) {
    if (s.kind === "whatsapp" && !s.body.trim()) return "Hay un WhatsApp vacío.";
    if (s.kind === "whatsapp" && s.body.length > WA_BODY_MAX) return "Un WhatsApp es demasiado largo.";
    if (s.kind === "email") {
      if (!s.body.trim()) return "Hay un correo sin texto.";
      if (!emailsBefore && !(s.subject || "").trim()) return "El primer correo necesita asunto.";
      emailsBefore++;
    }
    if (!Number.isInteger(s.delay_days) || s.delay_days < 0 || s.delay_days > 60) return "Las esperas van de 0 a 60 días.";
  }
  if (!steps.some((s) => s.kind === "whatsapp")) return "Añade al menos un WhatsApp.";
  return null;
}

/** Clasifica un error de Unipile al escribir por WhatsApp. */
export function classifyWaError(status: number, type: string | null | undefined, detail: string | null | undefined):
  "no_whatsapp" | "rate" | "auth" | "banned" | "retry" {
  const t = `${type || ""} ${detail || ""}`.toLowerCase();
  if (status === 404 || /resource_not_found|not.?on.?whatsapp|no whatsapp|recipient.*(not found|invalid)/.test(t)) return "no_whatsapp";
  if (status === 429 || /rate.?limit|too many/.test(t)) return "rate";
  if (status === 401 || /disconnected|credentials|logged.?out|unauthor/.test(t)) return "auth";
  if (/banned|restricted|blocked.*account|spam/.test(t)) return "banned";
  return "retry";
}

/** ¿Vuelve a empezar la espera de 24 h al pasar a «conectado»? (05-12-2026) Solo si es una conexión
 *  nueva o estuvo caída más de una hora; un corte de minutos no congela las campañas un día. */
export function shouldRestartWarmup(prev: { status?: string | null; connected_at?: string | null; disconnected_at?: string | null; updated_at?: string | null } | null, now = Date.now()): boolean {
  if (!prev || !prev.connected_at) return true;
  if (prev.status === "ok") return false;
  const since = Date.parse(prev.disconnected_at || prev.updated_at || "");
  return !Number.isFinite(since) || now - since > 3_600_000;
}
