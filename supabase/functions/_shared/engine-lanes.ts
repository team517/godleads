// Carriles del motor de envío (11-12-2026). Puro —sin red ni Deno— para poder probarlo.
//
// Hasta ahora había UNA pasada por minuto para toda la plataforma (un solo candado), con un ritmo
// de 45 correos/min y ~28 s de preparación por pasada. Una cuenta de 1.350 buzones (20.000/día ≈
// 37/min) no cabe ahí sin quitarle sitio a los demás. Un CARRIL es una pasada paralela e
// independiente (su propio candado y su propio cron) que atiende sólo a las cuentas que se le
// asignan; el carril principal («main») atiende a todas las demás EXACTAMENTE como hasta ahora.
//
// Lo que no cambia en ningún carril: 1 correo por buzón y pasada, 6–9 min entre correos del mismo
// buzón, su límite diario y la rampa, el reparto del cupo de cada campaña a lo largo de su franja.
// Lo que añade esto:
//   · ritmo propio por carril, con RAMPA (empieza bajo y sube cada día sin incidentes; un incidente
//     de IONOS lo devuelve al inicio) — como el warm-up de un buzón, pero para la plataforma;
//   · techo GLOBAL por minuto, sumando todos los carriles, que se reserva en la base antes de cada
//     ráfaga (engine_rate_claim). El principal se apunta pero nunca espera (sus clientes van igual
//     que siempre); los carriles dedicados sólo ocupan lo que queda libre bajo el techo.

export const MAIN_LANE = "main";
/** Ritmo de siempre del carril principal (RITMO_MINUTO, fijado el 22-10-2026). */
export const MAIN_LANE_RATE = 45;
/** Techo histórico por campaña y pasada en el carril principal (engine-scale.ts). */
export const MAIN_CAMPAIGN_TICK_CAP = 24;
/** Techo global por defecto si engine_config no dice otra cosa: por encima del máximo visto
 *  (52/min) para que el carril principal solo nunca lo note. */
export const DEFAULT_GLOBAL_PER_MIN = 55;
/** Tras un incidente (421/503/tormenta 535) la rampa vuelve al inicio y no se vuelve a anotar otro
 *  incidente durante esta ventana (evita escribir en cada pasada de una misma tormenta). */
export const INCIDENT_DEDUP_MIN = 10;

export interface LaneRow {
  lane: string;
  user_ids: string[] | null;
  enabled: boolean | null;
  rate_start: number | null;
  rate_target: number | null;
  rate_step_per_day: number | null;
  ramp_since: string | null;
  last_incident_at: string | null;
  concurrency: number | null;
  /** Días COMPLETOS en que el carril ha enviado desde el inicio de la rampa (30-12-2026), y el último de ellos. */
  ramp_days?: number | null;
  ramp_day?: string | null;
}

export interface GlobalRateConfig {
  per_min?: number | null;
}

const LANE_NAME_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;

/** Nombre del carril que pide la petición del cron ({ lane: "x" }); sin él o inválido → principal. */
export function laneFromBody(body: unknown): string {
  const raw = body && typeof body === "object" ? (body as Record<string, unknown>).lane : undefined;
  const s = String(raw ?? "").trim().toLowerCase();
  return LANE_NAME_RE.test(s) ? s : MAIN_LANE;
}

export function isValidLaneName(name: string): boolean {
  return LANE_NAME_RE.test(String(name || ""));
}

/** Nombre del candado: el principal conserva el de siempre. */
export function lockNameFor(lane: string): string {
  return lane === MAIN_LANE ? "process-campaign-queue" : `process-campaign-queue:${lane}`;
}

export type LaneScope =
  | { kind: "main"; excludeUsers: string[] }
  | { kind: "lane"; includeUsers: string[]; row: LaneRow }
  | { kind: "unknown" };

/**
 * A quién atiende esta pasada.
 * · main: a todos los usuarios que NO estén en un carril habilitado.
 * · carril habilitado: sólo a sus usuarios.
 * · carril desconocido o apagado: a nadie (la pasada termina sin tocar nada).
 */
export function resolveLaneScope(lane: string, rows: LaneRow[] | null | undefined): LaneScope {
  const enabled = (rows || []).filter((r) => r && r.enabled !== false && isValidLaneName(r.lane) && r.lane !== MAIN_LANE);
  if (lane === MAIN_LANE) {
    const ex = new Set<string>();
    for (const r of enabled) for (const u of r.user_ids || []) if (u) ex.add(String(u));
    return { kind: "main", excludeUsers: [...ex] };
  }
  const row = enabled.find((r) => r.lane === lane);
  if (!row) return { kind: "unknown" };
  const inc = [...new Set((row.user_ids || []).filter(Boolean).map(String))];
  return { kind: "lane", includeUsers: inc, row };
}

const DAY_MS = 86_400_000;

/** Hoy (AAAA-MM-DD) en hora de España: el día con el que se cuenta la rampa del carril. */
export function laneToday(nowMs = Date.now()): string {
  return new Date(nowMs).toLocaleDateString("en-CA", { timeZone: "Europe/Madrid" });
}

/**
 * Ritmo (correos/min) que le toca HOY a un carril: empieza en rate_start y sube rate_step_per_day por cada
 * DÍA EN QUE HA ENVIADO, sin pasar de rate_target. Un incidente lo devuelve al inicio (la base pone los días
 * a cero). Contar días enviados y no de calendario (30-12-2026) evita que un carril encendido semanas antes
 * de lanzar —o parado un puente— arranque ya a tope. Sin esos datos, como antes: días de calendario desde
 * ramp_since o el último incidente. Con datos raros devuelve algo seguro (≥1).
 */
export function laneRateNow(row: Pick<LaneRow, "rate_start" | "rate_target" | "rate_step_per_day" | "ramp_since" | "last_incident_at" | "ramp_days" | "ramp_day">, nowMs = Date.now()): number {
  const start = Math.max(1, Math.floor(Number(row.rate_start) || 10));
  const target = Math.max(start, Math.floor(Number(row.rate_target) || start));
  const step = Math.max(0, Math.floor(Number(row.rate_step_per_day) || 0));
  if (typeof row.ramp_days === "number" && Number.isFinite(row.ramp_days)) {
    const ayerOAntes = row.ramp_day && String(row.ramp_day).slice(0, 10) < laneToday(nowMs) ? 1 : 0;
    return Math.min(target, start + (Math.max(0, Math.floor(row.ramp_days)) + ayerOAntes) * step);
  }
  const since = Math.max(
    Number.isFinite(Date.parse(String(row.ramp_since))) ? Date.parse(String(row.ramp_since)) : nowMs,
    row.last_incident_at && Number.isFinite(Date.parse(row.last_incident_at)) ? Date.parse(row.last_incident_at) : 0,
  );
  const days = Math.max(0, Math.floor((nowMs - since) / DAY_MS));
  return Math.min(target, start + days * step);
}

/** Techo global por minuto (todos los carriles juntos). 0 o ausente → el de por defecto. */
export function globalPerMin(cfg: GlobalRateConfig | null | undefined): number {
  const n = Math.floor(Number(cfg?.per_min));
  return Number.isFinite(n) && n > 0 ? n : DEFAULT_GLOBAL_PER_MIN;
}

/**
 * Topes de una pasada según el carril. El principal conserva los de siempre (24 × concurrencia
 * por pasada, 24 por campaña). Un carril dedicado a UNA cuenta no tiene con quién intercalar: su
 * tope por campaña sigue a su ritmo (con el mismo margen 1,25 de perTickCampaignCap) y la pasada
 * admite al menos ese número.
 */
export function laneTickLimits(lane: string, ratePerMin: number, concurrency: number): { maxSendsPerInvocation: number; campaignCapMax: number } {
  const c = Math.max(1, Math.floor(concurrency) || 1);
  const base = 24 * c;
  if (lane === MAIN_LANE) return { maxSendsPerInvocation: base, campaignCapMax: MAIN_CAMPAIGN_TICK_CAP };
  const withMargin = Math.ceil(Math.max(1, ratePerMin) * 1.25);
  return { maxSendsPerInvocation: Math.max(base, withMargin), campaignCapMax: Math.max(MAIN_CAMPAIGN_TICK_CAP, withMargin) };
}

/** Leads nuevos que se leen por campaña y pasada. Un carril propio puede llevar 40 campañas con textos largos:
 *  con 250 le sobra (sólo revisa 200) y la pasada gasta la mitad de memoria y CPU. El principal, como siempre. */
export function pendingFetchCap(lane: string): number { return lane === MAIN_LANE ? 500 : 250; }

/** Espera al candado (sólo carriles): si la pasada anterior acaba unos segundos tarde —p. ej. porque esperó
 *  hueco en el techo global— la nueva no pierde el minuto entero. El principal no espera, como siempre. */
export const LANE_LOCK_RETRY_MS = 1500;
export function laneLockRetries(lane: string): number { return lane === MAIN_LANE ? 0 : 8; }

/** Milisegundos hasta el próximo minuto en punto (+ un pequeño margen). */
export function msToNextMinute(nowMs = Date.now(), marginMs = 150): number {
  return 60_000 - (nowMs % 60_000) + marginMs;
}

/** ¿Toca anotar un incidente nuevo? (no si ya hay uno en la ventana de deduplicación). */
export function shouldRecordIncident(lastIncidentAt: string | null | undefined, nowMs = Date.now()): boolean {
  const t = lastIncidentAt ? Date.parse(lastIncidentAt) : NaN;
  return !Number.isFinite(t) || nowMs - t > INCIDENT_DEDUP_MIN * 60_000;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Filtro PostgREST para `not in`: lista de uuids entre paréntesis (lo que no sea un uuid se descarta). */
export function notInList(ids: string[]): string {
  return `(${ids.map((s) => String(s).trim()).filter((s) => UUID_RE.test(s)).join(",")})`;
}
