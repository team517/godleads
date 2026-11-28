// Cliente mínimo de la API de Unipile (28-11-2026). Docs: https://developer.unipile.com
// Autenticación: cabecera X-API-KEY. Base: https://{DSN}/api/v1.

export interface UnipileConfig { dsn: string; apiKey: string }

export class UnipileError extends Error {
  constructor(public status: number, public type: string | null, message: string, public retryAfter: number | null = null) {
    super(message);
  }
}

const TIMEOUT_MS = 25_000;

export async function unipile<T = any>(
  cfg: UnipileConfig,
  method: "GET" | "POST" | "DELETE" | "PATCH",
  path: string,
  opts: { query?: Record<string, string | number | boolean | undefined>; json?: unknown; form?: Record<string, string | string[]> } = {},
): Promise<T> {
  const url = new URL(`https://${cfg.dsn}/api/v1${path}`);
  for (const [k, v] of Object.entries(opts.query || {})) if (v !== undefined && v !== "") url.searchParams.set(k, String(v));
  const headers: Record<string, string> = { "X-API-KEY": cfg.apiKey, accept: "application/json" };
  let body: BodyInit | undefined;
  if (opts.json !== undefined) { headers["content-type"] = "application/json"; body = JSON.stringify(opts.json); }
  else if (opts.form) {
    const fd = new FormData();
    for (const [k, v] of Object.entries(opts.form)) {
      if (Array.isArray(v)) for (const x of v) fd.append(k, x);
      else fd.append(k, v);
    }
    body = fd;
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  let r: Response;
  try {
    r = await fetch(url, { method, headers, body, signal: ctrl.signal });
  } catch (e) {
    throw new UnipileError(0, "network", (e as Error).name === "AbortError" ? "Unipile no ha contestado a tiempo" : `No se pudo conectar con Unipile: ${(e as Error).message}`);
  } finally {
    clearTimeout(timer);
  }
  const text = await r.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!r.ok) {
    const type = data?.type || data?.error?.type || null;
    const detail = data?.detail || data?.title || data?.message || text.slice(0, 200) || `HTTP ${r.status}`;
    throw new UnipileError(r.status, type, String(detail), Number(data?.retry_after) || null);
  }
  return data as T;
}

/** El mensaje que se enseña al usuario por un error de Unipile. */
export function unipileErrorText(e: unknown): string {
  if (e instanceof UnipileError) {
    if (e.status === 401) return "Unipile rechaza la clave o la cuenta se ha desconectado.";
    if (e.status === 403) return `Unipile no permite esta acción con tu plan (${e.message}).`;
    return `${e.message}${e.type ? ` (${e.type})` : ""}`;
  }
  return (e as Error)?.message || String(e);
}
