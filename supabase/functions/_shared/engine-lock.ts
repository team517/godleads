// Candado del motor de envíos con LATIDO (23-12-2026).
//
// Sólo puede haber una pasada enviando a la vez: dos juntas mandarían seguimientos dobles. Hasta ahora el
// candado se cogía para 240 s y se soltaba al acabar. Pero si la plataforma mata la pasada a mitad (tope de
// CPU, HTTP 546: ~5 veces al día) el «finally» no llega a ejecutarse y NADIE enviaba durante 4-6 minutos.
//
// Ahora se coge para poco tiempo (LOCK_TTL_S) y la pasada lo renueva cada BEAT_MS mientras vive. Si muere,
// los latidos paran y el candado caduca solo en poco más de un minuto. Lo contrario también está cubierto:
//  · cada renovación exige que el candado siga siendo el NUESTRO (compara la hora que escribimos);
//  · si deja de serlo, o si llevamos STALE_MS sin poder renovar, `lost()` pasa a true y la pasada no
//    empieza más envíos. STALE_MS + el envío más largo que pueda quedar en marcha cabe dentro del TTL.
export const LOCK_TTL_S = 75;
export const BEAT_MS = 12_000;
export const STALE_MS = 40_000;

// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Admin = any;

export interface EngineLock {
  /** true = ya no es seguro empezar envíos nuevos. */
  lost(): boolean;
  /** Para los latidos y suelta el candado (sólo si sigue siendo nuestro). */
  release(): Promise<void>;
}

/** null = otra pasada lo tiene (o no se ha podido comprobar: sin candado no se envía nunca). */
export async function acquireEngineLock(admin: Admin, name: string): Promise<{ lock: EngineLock | null; error: boolean }> {
  const t0 = Date.now();
  const { data: got, error } = await admin.rpc("acquire_job_lock", { p_name: name, p_ttl_seconds: LOCK_TTL_S });
  if (error || got !== true) return { lock: null, error: !!error };

  let mine: string | null = null; // la última hora que escribimos: es la prueba de que sigue siendo nuestro
  let lastOk = t0;                // se cuenta desde ANTES de pedirlo, así nunca se cree tener más del que hay
  let gone = false;
  let stopped = false;
  let running: Promise<void> | null = null;

  const beat = async () => {
    const at = Date.now();
    const until = new Date(at + LOCK_TTL_S * 1000).toISOString();
    try {
      let q = admin.from("processing_locks").update({ locked_until: until }).eq("name", name);
      // La primera vez no sabemos la hora exacta que puso la base: vale con que no haya caducado.
      q = mine ? q.eq("locked_until", mine) : q.gt("locked_until", new Date(at).toISOString());
      const { data, error: e } = await q.select("name");
      if (e) { console.warn(`candado ${name}: no se pudo renovar (${e.message})`); return; }
      if (!data?.length) { gone = true; console.error(`candado ${name}: ya no es de esta pasada, no se envía más`); return; }
      mine = until;
      lastOk = at;
    } catch (e) { console.warn(`candado ${name}: no se pudo renovar (${(e as Error)?.message})`); }
  };
  const tick = () => {
    if (stopped || gone || running) return;
    running = beat().finally(() => { running = null; });
  };
  tick();
  const timer = setInterval(tick, BEAT_MS);

  return {
    error: false,
    lock: {
      lost: () => gone || Date.now() - lastOk > STALE_MS,
      release: async () => {
        stopped = true;
        clearInterval(timer);
        if (running) await running;
        if (gone) return; // es de otra pasada: soltarlo dejaría entrar a una tercera
        try { await admin.rpc("release_job_lock", { p_name: name }); } catch { /* caduca solo */ }
      },
    },
  };
}
