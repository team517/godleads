// Escalado del motor de envío para campañas GRANDES (decenas de miles de leads, cientos de
// buzones). Puro —sin red ni Deno— para poder probarlo.
//
// Nada de aquí cambia la cadencia de un buzón (1 correo por pasada, 6–9 min de espera, 30/día):
// eso lo sigue mandando el motor. Aquí sólo se decide cuántos buzones DISTINTOS de una misma
// campaña pueden enviar en la misma pasada, y cómo pedir listas largas sin romper la API.

/** Tope histórico: 4 correos por campaña y pasada. Es el suelo — ninguna campaña baja de aquí. */
export const MIN_SENDS_PER_CAMPAIGN_PER_TICK = 4;
/** Techo: un tercio del presupuesto de una pasada (72) → siempre se intercalan ≥3 campañas. */
export const MAX_SENDS_PER_CAMPAIGN_PER_TICK = 24;
/** Margen sobre el ritmo lineal, para recuperar el paso tras una pasada saltada o un buzón en espera. */
const CATCH_UP = 1.25;

/**
 * Cuántos correos puede enviar UNA campaña en una pasada (el cron es de 1 minuto).
 *
 * Con el tope fijo de 4 una campaña no pasaba de ~2.160 correos/día tuviera los buzones que
 * tuviera: con 300 buzones a 30/día (9.000/día) habría usado un 24 % de su capacidad. Ahora el
 * tope sigue a la capacidad diaria REAL de la campaña (suma de los límites de sus buzones, ya
 * con slow-ramp), repartida en su ventana de envío.
 *
 *   1.551/día en 9 h → 2,9/min × 1,25 = 3,6 → 4   (la mayor de hoy: igual que siempre)
 *   9.000/día en 9 h → 16,7/min × 1,25 = 20,8 → 21
 *  12.000/día en 9 h → 22,2/min × 1,25 = 27,8 → 24  (techo)
 */
export function perTickCampaignCap(campaignDailyLimit: number, windowMinutes: number, maxCap: number = MAX_SENDS_PER_CAMPAIGN_PER_TICK): number {
  const limit = Number(campaignDailyLimit);
  const minutes = Number(windowMinutes);
  // maxCap (11-12-2026): el techo es 24 en el carril principal; un carril dedicado a una sola cuenta
  // pasa el suyo (su ritmo con margen), porque ahí no hay otras campañas con las que intercalar.
  const top = Math.max(MIN_SENDS_PER_CAMPAIGN_PER_TICK, Math.floor(Number(maxCap)) || MAX_SENDS_PER_CAMPAIGN_PER_TICK);
  if (!Number.isFinite(limit) || !Number.isFinite(minutes) || limit <= 0 || minutes <= 0) {
    return MIN_SENDS_PER_CAMPAIGN_PER_TICK;
  }
  const needed = Math.ceil((limit / minutes) * CATCH_UP);
  return Math.max(MIN_SENDS_PER_CAMPAIGN_PER_TICK, Math.min(top, needed));
}

/**
 * Trocea una lista de ids para un `.in()`. La API corta la URL entre 21 y 32 KB (medido:
 * 600 uuids → 200, 900 → HTTP 400) y una campaña con ~900 buzones se quedaba SIN cuentas y no
 * enviaba nada, sin error. 200 uuids ≈ 7 KB: holgado.
 */
/** Pausa automática de un buzón tras fallos seguidos del servidor (02-11-2026): 15, 30, 60 y
 *  120 min como mucho. Vuelve solo al cumplirse; un envío bueno pone el nivel a cero. */
export const BACKOFF_MAX_LEVEL = 4;
export function backoffMinutes(level: number): number {
  const l = Math.min(Math.max(1, Math.floor(Number(level) || 1)), BACKOFF_MAX_LEVEL);
  return 15 * Math.pow(2, l - 1);
}
/** ¿Está el buzón en pausa automática ahora mismo? */
export function inBackoff(acc: { backoff_until?: string | null }, nowMs = Date.now()): boolean {
  const t = acc?.backoff_until ? Date.parse(acc.backoff_until) : NaN;
  return Number.isFinite(t) && t > nowMs;
}

export const IN_CHUNK = 200;
export function chunkIds<T>(ids: T[], size: number = IN_CHUNK): T[][] {
  const n = Math.max(1, Math.floor(size) || IN_CHUNK);
  const out: T[][] = [];
  for (let i = 0; i < ids.length; i += n) out.push(ids.slice(i, i + n));
  return out;
}

/** Orden que ya usaba el motor para sus cuentas: las que menos han enviado hoy, primero. */
export function sortBySentToday<T extends { sent_today?: number | null }>(accounts: T[]): T[] {
  return [...accounts].sort((a, b) => (a.sent_today || 0) - (b.sent_today || 0));
}

/**
 * Medianoche de HOY en la zona horaria de la campaña, como instante ISO.
 * Antes se usaba `new Date("YYYY-MM-DDT00:00:00")`, que el servidor (UTC) lee como medianoche
 * UTC: para una campaña de Nueva York "hoy" empezaba a las 20:00 del día anterior y los envíos
 * de esa tarde contaban para el día siguiente (mañana vacía y menos envíos). En Madrid/París con
 * 9-18 no se notaba. Cambios de hora incluidos (se recalcula el desfase en el instante hallado).
 */
export function zonedMidnightIso(now: Date, tz: string): string {
  const dateStr = now.toLocaleDateString("en-CA", { timeZone: tz }); // YYYY-MM-DD local
  const [y, m, d] = dateStr.split("-").map(Number);
  const offsetAt = (ms: number) => {
    const p = new Intl.DateTimeFormat("en-US", {
      timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    }).formatToParts(new Date(ms));
    const g = (t: string) => Number(p.find((x) => x.type === t)?.value || 0);
    return Date.UTC(g("year"), g("month") - 1, g("day"), g("hour") % 24, g("minute"), g("second")) - ms;
  };
  const guess = Date.UTC(y, m - 1, d, 0, 0, 0);
  let t = guess - offsetAt(guess);
  t = guess - offsetAt(t); // segunda pasada: acierta aunque ese día cambie la hora
  return new Date(t).toISOString();
}

/** Minutos de gracia: una campaña cuyo primer envío del día cae en este margen "empezó a su hora". */
export const LATE_START_GRACE_MIN = 15;

/**
 * Tramo del día sobre el que una campaña reparte su cupo.
 * · Empezó a su hora (o en los primeros 15 min): toda la franja, exactamente como siempre.
 * · Se activó más tarde (p. ej. a las 13:00 con franja 9-18): desde su PRIMER envío de hoy hasta
 *   el cierre. Así no "cree" que va retrasada y no suelta de golpe lo que tocaba desde las 9.
 * @param firstSendMinAgo minutos desde su primer envío de hoy; null si hoy aún no ha enviado.
 */
export function paceWindow(totalWindowMinutes: number, elapsedWindowMinutes: number, firstSendMinAgo: number | null) {
  const total = Math.max(1, totalWindowMinutes);
  const elapsed = Math.max(0, Math.min(total, elapsedWindowMinutes));
  let startMin = 0;
  if (elapsed > LATE_START_GRACE_MIN) {
    const startedAt = firstSendMinAgo == null ? elapsed : Math.max(0, elapsed - Math.max(0, firstSendMinAgo));
    if (startedAt > LATE_START_GRACE_MIN) startMin = startedAt;
  }
  const spanMinutes = Math.max(1, total - startMin);
  const fraction = Math.min(1, (elapsed - startMin + 1) / spanMinutes);
  return { startMin, spanMinutes, fraction };
}
