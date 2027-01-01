import { useEffect, useRef } from "react";
import { RefreshCw } from "lucide-react";

/** Errores pasajeros (el candado de sesión ocupado por otra pestaña, un corte de red, un tiempo de
 *  espera): se reintentan solos y se explican en claro en vez de enseñar el texto técnico. */
export function transientError(error?: string | null): string | null {
  const e = String(error || "");
  if (!e) return null;
  if (/LockManager|lock:sb-|acquir\w* .*lock/i.test(e)) return "la sesión estaba ocupada en otra pestaña";
  if (/failed to fetch|networkerror|network request failed|load failed|err_network|err_internet/i.test(e)) return "sin conexión por un momento";
  if (/timed? ?out|timeout|aborted|aborterror|tiempo de espera/i.test(e)) return "el servidor tardó demasiado";
  return null;
}

/**
 * Aviso de "esto no se pudo cargar" con su propio Reintentar, para ponerlo DENTRO del widget que ha
 * fallado (una tarjeta, una gráfica) en vez de tumbar toda la página. `stale` = se está enseñando el
 * último dato bueno: el aviso es discreto y dice que no se pudo actualizar.
 * Si el error es pasajero, se reintenta solo una vez a los 3 s (01-01-2027).
 */
export default function RetryNotice({ what, error, onRetry, stale, className = "" }: {
  what: string;
  error?: string | null;
  onRetry: () => void;
  stale?: boolean;
  className?: string;
}) {
  const friendly = transientError(error);
  const retried = useRef<string | null>(null);
  const retryRef = useRef(onRetry);
  retryRef.current = onRetry;
  useEffect(() => {
    if (!friendly || retried.current === error) return;
    retried.current = error ?? "";
    const t = setTimeout(() => retryRef.current(), 3000);
    return () => clearTimeout(t);
  }, [friendly, error]);

  return (
    <div role="alert" className={`flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-muted-foreground ${className}`}>
      <span>
        {stale ? `No se pudo actualizar ${what}` : `No se pudo cargar ${what}`}
        {friendly ? <span className="text-muted-foreground/70"> · {friendly}; lo reintento solo…</span>
          : error ? <span className="text-muted-foreground/70"> · {error}</span> : null}
      </span>
      <button type="button" onClick={onRetry} className="inline-flex items-center gap-1 font-semibold text-primary hover:underline">
        <RefreshCw className="h-3.5 w-3.5" /> Reintentar
      </button>
    </div>
  );
}
