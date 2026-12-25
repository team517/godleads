// Reconexión automática de cuentas: cuándo volver a probar una cuenta desconectada.
// Parte pura (se prueba con vitest).
//
// Una cuenta pasa a "error" / "auth_failed" cuando el motor recibe un 535 o una verificación falla
// de forma definitiva, y ahí se quedaba para siempre aunque el fallo fuera pasajero (IONOS frena las
// verificaciones en masa, bloqueos que luego se levantan…). Ahora se vuelve a probar sola, cada vez
// más espaciado para no insistir, y en cuanto funciona vuelve a "connected".

/** "pending" = subida pero nunca comprobada (p. ej. tras volver a subir cuentas): también se prueba,
 *  y si entra queda conectada. Si falla, su estado NO se toca (sólo se apunta el intento). */
export const ESTADOS_DESCONECTADOS = ["error", "auth_failed", "pending"];
/** Cuántas cuentas se prueban en cada pasada (cada 5 min) y cuántas a la vez: no agobiar al proveedor. */
// 17-11-2026: de 20 a 8 y de 5 a 3 a la vez. Con 438 buzones caídos de golpe, 20 cada 5 min eran ~4
// logins fallidos por minuto contra IONOS, que corta la IP de nuestro servidor (también los envíos).
export const POR_PASADA = 8;
export const A_LA_VEZ = 3;
/** Recién subidas (25-12-2026): casi todas tienen bien la contraseña y un login que ENTRA no molesta al
 *  proveedor, así que van a otro ritmo (1.193 en unas 2,5 h, no en 12). Lo que hay que limitar son los
 *  RECHAZOS: con 5 en una pasada se para, y se descuentan de las caídas que se prueban después. */
export const NUEVAS_POR_PASADA = 40;
export const RECHAZOS_NUEVAS_MAX = 5;

const MIN = 60_000;
/** Esperas tras cada intento fallido: 15 min, 1 h, 3 h y luego cada 6 h (un inicio de sesión cada
 *  6 h no molesta a nadie y, cuando el proveedor desbloquea, la cuenta vuelve en pocas horas). */
const ESPERAS = [15 * MIN, 60 * MIN, 180 * MIN, 360 * MIN];
/** Una cuenta que lleva estos días bien sin volver a caerse empieza de cero la próxima vez. */
export const OLVIDAR_TRAS_MS = 3 * 24 * 3600_000;

/** Fallo de red / tiempo agotado: no dice nada de la cuenta, se reintenta pronto sin contarlo. */
export const esTransitorio = (err: string | null | undefined) =>
  /timeout|timed?\s*out|econnreset|connection reset|network|temporar|try again|\b(421|451|454|503)\b|abort/i.test(String(err || ""));

/** Cuánto esperar tras el intento número `intentos` (1 = primer fallo), en milisegundos. */
export function esperaSiguiente(intentos: number, transitorio: boolean): number {
  if (transitorio) return 15 * MIN;
  return ESPERAS[Math.min(Math.max(intentos - 1, 0), ESPERAS.length - 1)];
}

export interface Seguimiento { account_id: string; intentos: number; next_at: string | null; reconectada_at?: string | null; updated_at?: string | null }

/**
 * Qué cuentas desconectadas toca probar ya. Sin seguimiento = recién caída, se prueba la primera.
 * Tras una reconexión se deja `next_at` puesto: si la cuenta vuelve a caerse enseguida no se prueba
 * al momento (así una cuenta que va y viene no entra en bucle de conectar/desconectar).
 */
export function aProbar(desconectadas: string[], seguimiento: Seguimiento[], ahora: number, max = POR_PASADA): string[] {
  const porId = new Map(seguimiento.map((s) => [s.account_id, s]));
  const cuando = (id: string) => {
    const s = porId.get(id);
    return s?.next_at ? Date.parse(s.next_at) : 0;
  };
  return desconectadas
    .filter((id) => cuando(id) <= ahora)
    .sort((a, b) => cuando(a) - cuando(b))
    .slice(0, max);
}

/** Subidas y aún sin ningún rechazo: las que toca conectar por primera vez. */
export function esNueva(c: { id: string; status?: string | null }, porId: Map<string, Seguimiento>): boolean {
  return c.status === "pending" && (porId.get(c.id)?.intentos ?? 0) === 0;
}

/** Resultado de un intento → cómo queda el seguimiento. */
export function trasIntento(prev: Seguimiento | undefined, id: string, ok: boolean, error: string | null, ahora: number) {
  const intentos = prev?.intentos ?? 0;
  if (ok) {
    // Se guarda cuándo podría volver a probarse si se cae otra vez (con la espera que ya llevaba).
    return {
      account_id: id, intentos, last_error: null,
      next_at: new Date(ahora + (intentos > 0 ? esperaSiguiente(intentos, false) : 0)).toISOString(),
      reconectada_at: new Date(ahora).toISOString(),
    };
  }
  const transitorio = esTransitorio(error);
  const n = transitorio ? intentos : intentos + 1;
  return {
    account_id: id, intentos: n, last_error: (error || "").slice(0, 300),
    next_at: new Date(ahora + esperaSiguiente(Math.max(n, 1), transitorio)).toISOString(),
    reconectada_at: prev?.reconectada_at ?? null,
  };
}

/** Seguimientos que ya se pueden olvidar: cuenta conectada y lleva días sin volver a caerse. */
export function olvidables(seguimiento: Seguimiento[], conectadas: Set<string>, ahora: number): string[] {
  return seguimiento
    .filter((s) => {
      const desde = s.reconectada_at || s.updated_at;
      return conectadas.has(s.account_id) && !!desde && ahora - Date.parse(desde) > OLVIDAR_TRAS_MS;
    })
    .map((s) => s.account_id);
}

// ── Que el verde sea verdad (24-12-2026) ─────────────────────────────────────────────────────
// Un buzón "connected" cuya lectura IMAP fallaba se quedaba en verde para siempre (107 buzones, uno
// sin leerse desde septiembre), y la salida (SMTP) de los que no envían no la comprobaba nadie.

/** Clientes cuyas cuentas no se desconectan nunca solas (la misma excepción que el motor de envío). */
export const NUNCA_DESCONECTAR = new Set<string>(["e6d759aa-c8e0-4bc3-820f-2d64d88cda06"]);

/** Logins IMAP rechazados seguidos (≈4 h con las esperas 15 min → 1 h → 3 h) para dejar de estar en verde. */
export const FALLOS_IMAP_PARA_ERROR = 4;
export const caePorImap = (c: { status?: string | null; user_id?: string | null }, fallos: number) =>
  c.status === "connected" && fallos >= FALLOS_IMAP_PARA_ERROR && !NUNCA_DESCONECTAR.has(String(c.user_id || ""));

/** Repaso de las conectadas: cuántas por pasada (cada 5 min) y cada cuánto vuelve a tocarle a una. */
export const REPASO_POR_PASADA = 24;
export const REPASO_CADA_MS = 24 * 3600_000;

export interface Conectada { id: string; last_send_at?: string | null; last_health_check?: string | null }

/** A quién toca repasar: ni ha enviado ni se ha comprobado en el último día, y no está esperando
 *  tras un intento fallido. Primero las que nunca han enviado, luego las que más llevan sin hacerlo. */
export function aRepasar(cuentas: Conectada[], seguimiento: Seguimiento[], ahora: number, max = REPASO_POR_PASADA): string[] {
  const espera = new Map(seguimiento.map((s) => [s.account_id, s.next_at ? Date.parse(s.next_at) : 0]));
  const ms = (t?: string | null) => (t ? Date.parse(t) || 0 : 0);
  return cuentas
    .filter((c) => Math.max(ms(c.last_send_at), ms(c.last_health_check)) < ahora - REPASO_CADA_MS && (espera.get(c.id) || 0) <= ahora)
    .sort((a, b) => ms(a.last_send_at) - ms(b.last_send_at) || ms(a.last_health_check) - ms(b.last_health_check))
    .slice(0, max)
    .map((c) => c.id);
}
