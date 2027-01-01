// El «candado» de la sesión (01-01-2027).
//
// supabase-js protege la sesión con un candado del navegador (navigator.locks) que comparten TODAS las
// pestañas de la app. Si una pestaña se queda con él cogido —el navegador la ha dormido en segundo
// plano, o su renovación de sesión espera una respuesta que no llega— las demás no pueden ni leer el
// token: a los 10 s cada consulta falla con «Acquiring an exclusive Navigator LockManager lock … timed
// out waiting 10000ms» y el panel se llena de errores (captura del 31-12-2026).
//
// Arreglo: se sigue usando el candado compartido (así dos pestañas no renuevan a la vez), pero si no
// se consigue en el tiempo de espera, se le QUITA a quien lo tiene (steal) en vez de fallar. La
// pestaña colgada pierde el candado; la que está delante sigue funcionando.
import { navigatorLock, processLock } from "@supabase/supabase-js";

type LockFn = <R>(name: string, acquireTimeout: number, fn: () => Promise<R>) => Promise<R>;

interface LockDeps {
  /** navigator.locks del navegador (inyectable para las pruebas). */
  locks?: LockManager | null;
  /** El candado normal de supabase-js. */
  primary?: LockFn;
  /** Sin navigator.locks (navegadores viejos, pruebas): candado dentro de la pestaña. */
  fallback?: LockFn;
  onSteal?: (name: string) => void;
}

const isAcquireTimeout = (e: unknown) => !!(e && typeof e === "object" && (e as { isAcquireTimeout?: boolean }).isAcquireTimeout);

export function makeResilientLock(deps: LockDeps = {}): LockFn {
  const locks = deps.locks === undefined ? (typeof navigator !== "undefined" ? navigator.locks ?? null : null) : deps.locks;
  const primary = deps.primary ?? (navigatorLock as unknown as LockFn);
  const fallback = deps.fallback ?? (processLock as unknown as LockFn);
  return async <R>(name: string, acquireTimeout: number, fn: () => Promise<R>): Promise<R> => {
    if (!locks) return fallback(name, acquireTimeout, fn);
    try {
      return await primary(name, acquireTimeout, fn);
    } catch (e) {
      // Sólo cuando NO se consiguió el candado; un error de dentro de fn se devuelve tal cual.
      if (!isAcquireTimeout(e)) throw e;
      deps.onSteal?.(name);
      return (await locks.request(name, { mode: "exclusive", steal: true }, () => fn())) as R;
    }
  };
}

/** fetch con tiempo máximo para las llamadas de sesión (/auth/v1): una renovación que no responde
 *  no puede quedarse con el candado para siempre. */
export function withAuthTimeout(fetchImpl: typeof fetch, ms = 15000): typeof fetch {
  return (input: any, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input?.url;
    if (!/\/auth\/v1\//.test(String(url || "")) || init?.signal) return fetchImpl(input, init);
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), ms);
    return fetchImpl(input, { ...(init || {}), signal: ctrl.signal }).finally(() => clearTimeout(t));
  };
}
