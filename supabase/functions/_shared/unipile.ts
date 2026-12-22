// Cliente mínimo de la API V2 de Unipile (28-11-2026). Docs: https://developer.unipile.com/v2.0
// Base fija https://api.unipile.com/v2 (en la V2 ya no hay DSN). Autenticación: cabecera X-API-KEY.
// Los métodos de una cuenta van por /v2/{account_id}/… y los errores siguen RFC 7807:
// { object: "Error", type: "provider/…" | "api/…", status, title, detail }.

export const UNIPILE_BASE = "https://api.unipile.com/v2";

export interface UnipileConfig { apiKey: string }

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
  opts: { query?: Record<string, string | number | boolean | undefined>; json?: unknown; timeoutMs?: number } = {},
): Promise<T> {
  const url = new URL(`${UNIPILE_BASE}${path}`);
  for (const [k, v] of Object.entries(opts.query || {})) if (v !== undefined && v !== "") url.searchParams.set(k, String(v));
  const headers: Record<string, string> = { "X-API-KEY": cfg.apiKey, accept: "application/json" };
  // Unipile guarda una hora lo que lee: un calendario se pide siempre al momento, o no se vería quién acaba de aceptar.
  if (method === "GET" && /\/calendars\//.test(path)) headers["cache-control"] = "no-cache";
  let body: string | undefined;
  if (opts.json !== undefined) { headers["content-type"] = "application/json"; body = JSON.stringify(opts.json); }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? TIMEOUT_MS);
  let r: Response;
  try {
    r = await fetch(url, { method, headers, body, signal: ctrl.signal });
  } catch (e) {
    throw new UnipileError(0, "network", (e as Error).name === "AbortError" ? "El servicio de canales no ha contestado a tiempo" : `No se pudo conectar con el servicio de canales: ${(e as Error).message}`);
  } finally {
    clearTimeout(timer);
  }
  const text = await r.text();
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!r.ok) {
    const type = data?.type || null;
    const detail = [data?.title, data?.detail].filter(Boolean).join(": ") || text.slice(0, 200) || `HTTP ${r.status}`;
    const retry = Number(r.headers.get("retry-after")) || null;
    throw new UnipileError(r.status, type, String(detail).slice(0, 500), retry);
  }
  return data as T;
}

/** El mensaje que se enseña al usuario por un error de Unipile. */
export function unipileErrorText(e: unknown): string {
  if (e instanceof UnipileError) {
    if (e.status === 401) return "La conexión se ha caído o hay que volver a conectar la cuenta.";
    if (e.status === 403 && /inactive_subscription/.test(e.type || "")) return "Los canales no están disponibles ahora mismo. Avisa a soporte.";
    return `${e.message}${e.type ? ` (${e.type})` : ""}`;
  }
  return (e as Error)?.message || String(e);
}

/** Firma de los webhooks V2: cabecera `unipile-signature: t=<segundos>,v0=<hex>`, con
 *  v0 = HMAC-SHA256(secreto, `${t}.${cuerpo}`). Se rechazan firmas de hace más de 5 minutos. */
export async function verifyUnipileSignature(secret: string, header: string | null, rawBody: string, nowMs = Date.now()): Promise<boolean> {
  if (!secret || !header) return false;
  const parts = Object.fromEntries(header.split(",").map((p) => p.trim().split("=", 2) as [string, string]));
  const t = Number(parts.t);
  const v0 = String(parts.v0 || "").toLowerCase();
  if (!Number.isFinite(t) || !/^[0-9a-f]{64}$/.test(v0)) return false;
  if (Math.abs(nowMs / 1000 - t) > 300) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${parts.t}.${rawBody}`)));
  const hex = Array.from(sig, (b) => b.toString(16).padStart(2, "0")).join("");
  let diff = 0;
  for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ v0.charCodeAt(i);
  return diff === 0;
}
