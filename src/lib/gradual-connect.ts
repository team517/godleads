// Subir y conectar MUCHAS cuentas poco a poco (25-12-2026).
//
// Qué pasó: un CSV de 1.193 cuentas se metía en UN solo INSERT. Cada cuenta que vuelve recupera su
// historial (campañas, leads, enviados, respuestas), así que tardaba más de los 8 s que da la base de
// datos y se cancelaba entero: "timeout" y ninguna cuenta dentro. Y comprobarlas todas seguidas hace
// que IONOS frene los inicios de sesión. Aquí van por tandas pequeñas, con reintentos y descansos.

export const INSERT_CHUNK = 5;
export const INSERT_PARALLEL = 2;
export const VERIFY_PARALLEL = 3;

const espera = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
type Sleep = (ms: number) => Promise<void>;

async function enParalelo<T>(cola: T[], n: number, hacer: (x: T) => Promise<void>) {
  await Promise.all(Array.from({ length: Math.min(n, cola.length) }, async () => {
    while (cola.length) await hacer(cola.shift()!);
  }));
}

/**
 * Mete `rows` por tandas. La tanda que falla se reintenta de una en una; antes de reintentar se pregunta
 * con `missing` cuáles faltan DE VERDAD (si se cortó la red pudo haber entrado: así nunca se duplica).
 */
export async function insertGradually<T>(
  rows: T[],
  insert: (batch: T[]) => PromiseLike<{ error?: { message?: string } | null }>,
  missing: (batch: T[]) => Promise<T[]>,
  opts: { onProgress?: (done: number, total: number) => void; sleep?: Sleep; retries?: number } = {},
): Promise<{ inserted: number; failed: T[]; error: string | null }> {
  const sleep = opts.sleep ?? espera;
  let done = 0;
  let error: string | null = null;
  let falladas: T[] = [];
  const probar = async (batch: T[]) => {
    try {
      const r = await insert(batch);
      if (!r?.error) { done += batch.length; opts.onProgress?.(done, rows.length); return; }
      error = r.error.message || "error";
    } catch (e) { error = (e as Error)?.message || String(e); }
    falladas.push(...batch);
  };
  const tandas: T[][] = [];
  for (let i = 0; i < rows.length; i += INSERT_CHUNK) tandas.push(rows.slice(i, i + INSERT_CHUNK));
  await enParalelo(tandas, INSERT_PARALLEL, probar);
  for (let vuelta = 0; falladas.length && vuelta < (opts.retries ?? 3); vuelta++) {
    await sleep(2000 * (vuelta + 1));
    const antes = falladas;
    let quedan: T[];
    try { quedan = await missing(antes); } catch { continue; } // sin saberlo seguro, no se mete nada
    done += antes.length - quedan.length;
    opts.onProgress?.(done, rows.length);
    falladas = [];
    await enParalelo(quedan.map((r) => [r]), 1, probar);
  }
  return { inserted: rows.length - falladas.length, failed: falladas, error: falladas.length ? error : null };
}

export interface VerifyReply { status?: string; transient?: boolean; paused?: boolean }
export interface VerifySummary { connected: number; rejected: number; /** las seguirá probando el servidor */ left: number }

const VENTANA = 10;
const MALAS_PARA_DESCANSAR = 6;
const DESCANSO_MS = 60_000;
const DESCANSOS_MAX = 5;
/** Rechazos seguidos (contraseña) para dejar de insistir: muchos fallos juntos y el proveedor nos corta a todos. */
export const RECHAZOS_SEGUIDOS_MAX = 12;

/**
 * Comprueba el login de cada cuenta, pocas a la vez. Un tiempo agotado no es un fallo: se vuelve a probar
 * al final. Si casi todo empieza a fallar, el proveedor está frenando: se descansa un minuto y se sigue.
 */
export async function verifyGradually(
  ids: string[],
  verify: (id: string) => Promise<VerifyReply | null | undefined>,
  opts: { onProgress?: (done: number, total: number, resting: boolean) => void; sleep?: Sleep; rounds?: number } = {},
): Promise<VerifySummary> {
  const sleep = opts.sleep ?? espera;
  const total = ids.length;
  let connected = 0, rejected = 0, descansos = 0, seguidos = 0, parar = false;
  let ultimas: boolean[] = []; // true = tiempo agotado / pausa del proveedor
  let descanso: Promise<void> | null = null;
  const avisar = (r = false) => opts.onProgress?.(connected + rejected, total, r);
  let cola = [...ids];
  for (let vuelta = 0; cola.length && !parar && vuelta < (opts.rounds ?? 4); vuelta++) {
    if (vuelta > 0) { avisar(true); await sleep(20_000); avisar(); }
    const otraVez: string[] = [];
    const trabajador = async () => {
      while (cola.length && !parar) {
        if (descanso) { await descanso; continue; }
        const id = cola.shift()!;
        let r: VerifyReply | null | undefined = null;
        try { r = await verify(id); } catch { /* corte de red: se repite */ }
        const ok = r?.status === "connected" && !r.transient;
        const pasajero = !ok && (!r || !!r.transient || !!r.paused || !r.status);
        if (ok) { connected++; seguidos = 0; } else if (pasajero) otraVez.push(id); else { rejected++; seguidos++; }
        avisar();
        if (seguidos >= RECHAZOS_SEGUIDOS_MAX) { parar = true; return; }
        ultimas = [...ultimas, pasajero].slice(-VENTANA);
        if (!descanso && (r?.paused || ultimas.filter(Boolean).length >= MALAS_PARA_DESCANSAR)) {
          if (++descansos > DESCANSOS_MAX) { parar = true; return; }
          ultimas = [];
          avisar(true);
          descanso = sleep(DESCANSO_MS).then(() => { descanso = null; avisar(); });
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(VERIFY_PARALLEL, cola.length) }, trabajador));
    if (descanso) await descanso;
    cola = [...cola, ...otraVez];
  }
  return { connected, rejected, left: total - connected - rejected };
}
