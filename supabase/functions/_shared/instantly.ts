// Alta automática de buzones en Instantly para warm-up (01-12-2026, petición del dueño).
//
// Cuando un buzón pasa a "conectado" (login real OK en verify-email-connection), se da de alta en la
// cuenta de Instantly del dueño (una sola, la clave INSTANTLY_API_KEY) y se le enciende el warm-up.
// Es silencioso: no hay nada en la interfaz y el cliente no se entera. La función sync-instantly-warmup
// ya LEÍA la puntuación de Instantly cruzando por email; esto es la otra mitad, CREAR el buzón allí.
//
// Nunca se registran las contraseñas: se leen de email_accounts y se mandan a Instantly por HTTPS desde
// el servidor, sin pasar por el navegador ni por los logs.
import { createClient } from "npm:@supabase/supabase-js@2.57.2";

const V2 = "https://api.instantly.ai/api/v2";
const KEY = () => Deno.env.get("INSTANTLY_API_KEY") || "";

// Arranque controlado (01-12-2026): de momento SÓLO se mandan a Instantly los buzones que llevan esta
// etiqueta, para probar con unos pocos sin cargar IONOS ni gastar plazas de más. Para abrirlo a todos,
// basta con quitar el filtro por etiqueta en instantly-sync y en verify-email-connection.
export const INSTANTLY_TAG = "instantly";
export function hasInstantlyTag(tags: unknown): boolean {
  return Array.isArray(tags) && tags.some((t) => String(t).trim().toLowerCase() === INSTANTLY_TAG);
}

// deno-lint-ignore no-explicit-any
type Any = any;

export interface InstantlyAccountRow {
  id: string;
  email: string;
  first_name: string | null;
  last_name: string | null;
  imap_host: string | null; imap_port: number | null; imap_username: string | null; imap_password: string | null;
  smtp_host: string | null; smtp_port: number | null; smtp_username: string | null; smtp_password: string | null;
  daily_limit: number | null;
  warmup_limit: number | null;
  warmup_increment: number | null;
  instantly_attempts?: number | null;
}

// Espera creciente entre intentos (minutos), con un poco de azar para no sincronizar todos a la vez.
// Así un fallo pasajero (IONOS cortando logins de una IP nueva) se reintenta pronto y, si sigue fallando,
// cada vez se espera más, dándole tiempo a IONOS a desbloquear, sin machacarlo.
const BACKOFF_MIN = [5, 15, 45, 120, 360, 720, 1440]; // 5 min → 24 h
const MAX_ATTEMPTS = 8; // tras esto, se deja de insistir (no se machaca a IONOS para siempre)
function nextRetryAt(attempts: number): string {
  if (attempts >= MAX_ATTEMPTS) return new Date(Date.now() + 30 * 24 * 60 * 60_000).toISOString(); // parar (30 días)
  const base = BACKOFF_MIN[Math.min(attempts - 1, BACKOFF_MIN.length - 1)];
  const jitter = 0.8 + Math.random() * 0.4; // ±20 %
  return new Date(Date.now() + base * jitter * 60_000).toISOString();
}

async function call(path: string, method: string, body?: unknown): Promise<{ status: number; json: Any; text: string }> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 12000);
  try {
    const res = await fetch(`${V2}${path}`, {
      method,
      headers: { Authorization: `Bearer ${KEY()}`, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      signal: ctl.signal,
    });
    const text = await res.text();
    let json: Any = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* la API puede devolver texto plano */ }
    return { status: res.status, json, text };
  } finally {
    clearTimeout(t);
  }
}

/** El error ya existe = el buzón ya estaba dado de alta en Instantly (no es un fallo). */
function alreadyExists(status: number, text: string): boolean {
  return status === 409 || /already\s*(exist|added)|duplicate|ya existe/i.test(text || "");
}

/** Una plaza de buzón de más de las contratadas: el plan de Instantly no da para más. */
export function noSlotsLeft(status: number, text: string): boolean {
  return status === 402 || /slot|seat|limit reached|no active|upgrade|payment required|plan/i.test(text || "");
}

/** El warm-up con el que se da de alta: la rampa suave de siempre y una tasa de respuesta sana. */
function warmupFor(acc: InstantlyAccountRow) {
  const inc = Math.max(0, Math.min(4, acc.warmup_increment ?? 1));
  return {
    limit: Math.max(10, Math.min(200, acc.warmup_limit ?? 40)),
    increment: String(inc) as "0" | "1" | "2" | "3" | "4",
    reply_rate: 0.3,
  };
}

/** Da de alta el buzón en Instantly. Devuelve created=true si lo creó, exists=true si YA estaba.
 *  Primero MIRA si ya está (consulta rápida): si está, no se vuelve a crear y se enciende al instante —
 *  así una cuenta ya activada sale con el fueguito al momento, sin esperar. Si no está, se crea (un solo
 *  intento: Instantly valida el IMAP y puede tardar/fallar; los reintentos los hace el cron con calma). */
async function createInInstantly(acc: InstantlyAccountRow): Promise<{ ok: boolean; created: boolean; exists: boolean; noSlots: boolean; error: string | null }> {
  // 1. ¿Ya está en Instantly? (rápido, no crea nada)
  try {
    const g = await getInstantlyAccount(acc.email);
    if (g.status === 200 && g.json?.email) return { ok: true, created: false, exists: true, noSlots: false, error: null };
  } catch { /* si la comprobación falla, se intenta crear igual */ }

  // 2. No está: se crea.
  const local = String(acc.email || "").split("@")[0] || "";
  const body = {
    email: acc.email,
    first_name: (acc.first_name || "").trim() || local || "Mailbox",
    last_name: (acc.last_name || "").trim() || "Funnyleads",
    provider_code: 1, // IMAP/SMTP propio (los buzones de IONOS)
    imap_host: acc.imap_host, imap_port: acc.imap_port, imap_username: acc.imap_username, imap_password: acc.imap_password,
    smtp_host: acc.smtp_host, smtp_port: acc.smtp_port, smtp_username: acc.smtp_username, smtp_password: acc.smtp_password,
    daily_limit: Math.max(1, acc.daily_limit ?? 40),
    enable_slow_ramp: true,
    warmup: warmupFor(acc),
  };
  const r = await call("/accounts", "POST", body);
  if (r.status >= 200 && r.status < 300) return { ok: true, created: true, exists: false, noSlots: false, error: null };
  if (alreadyExists(r.status, r.text)) return { ok: true, created: false, exists: true, noSlots: false, error: null };
  if (noSlotsLeft(r.status, r.text)) return { ok: false, created: false, exists: false, noSlots: true, error: "Sin plazas en Instantly" };
  return { ok: false, created: false, exists: false, noSlots: false, error: `Instantly ${r.status}: ${(r.json?.message || r.text || "").slice(0, 160)}` };
}

/** Enciende el warm-up de uno o varios buzones (asíncrono en Instantly; aquí sólo se lanza). */
export async function enableWarmup(emails: string[]): Promise<boolean> {
  if (!emails.length) return true;
  const { status } = await call("/accounts/warmup/enable", "POST", { emails: emails.slice(0, 100) });
  return status >= 200 && status < 300;
}

/** Apaga el warm-up de uno o varios buzones. */
export async function disableWarmup(emails: string[]): Promise<boolean> {
  if (!emails.length) return true;
  const { status } = await call("/accounts/warmup/disable", "POST", { emails: emails.slice(0, 100) });
  return status >= 200 && status < 300;
}

/** Quita el buzón de Instantly del todo (libera la plaza). Devuelve ok si ya no está allí. */
export async function deleteInstantlyAccount(email: string): Promise<boolean> {
  const { status, text } = await call(`/accounts/${encodeURIComponent(email)}`, "DELETE");
  return (status >= 200 && status < 300) || status === 404 || /not found|no existe/i.test(text || "");
}

/** Desconecta el calentamiento de un buzón: apaga el warm-up, lo saca de Instantly y limpia las marcas
 *  en email_accounts para que el fueguito vuelva a apagarse. Nunca lanza. */
export async function deactivateAccountInstantly(admin: Any, acc: { id: string; email: string }): Promise<{ ok: boolean; error: string | null }> {
  if (!KEY()) return { ok: false, error: "INSTANTLY_API_KEY sin configurar" };
  try {
    await disableWarmup([acc.email]);
    const gone = await deleteInstantlyAccount(acc.email);
    await admin.from("email_accounts").update({
      instantly_synced_at: null, instantly_requested_at: null, instantly_retry_at: null,
      instantly_attempts: 0, instantly_error: null, warmup_status_instantly: null, warmup_score: null,
    }).eq("id", acc.id);
    return { ok: gone, error: gone ? null : "No se pudo quitar de Instantly" };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

/** Estado y puntuación de un buzón en Instantly (GET /accounts/{email}). */
export async function getInstantlyAccount(email: string): Promise<{ status: number; json: Any }> {
  const { status, json } = await call(`/accounts/${encodeURIComponent(email)}`, "GET");
  return { status, json };
}

/** Analítica de warm-up de uno o varios buzones (POST /accounts/warmup-analytics): envíos, recibidos,
 *  cuántos cayeron en bandeja o en spam y la salud, por día y en total. */
export async function warmupAnalytics(emails: string[]): Promise<{ status: number; json: Any }> {
  const { status, json } = await call("/accounts/warmup-analytics", "POST", { emails: emails.slice(0, 100) });
  return { status, json };
}

export interface SyncResult { email: string; ok: boolean; created: boolean; exists: boolean; noSlots: boolean; error: string | null }

/** Da de alta el buzón en Instantly y le enciende el warm-up; anota el resultado en email_accounts.
 *  Nunca lanza: si algo falla, deja el motivo en instantly_error y lo reintentará el cron. */
export async function syncAccountToInstantly(admin: Any, acc: InstantlyAccountRow): Promise<SyncResult> {
  if (!KEY()) return { email: acc.email, ok: false, created: false, exists: false, noSlots: false, error: "INSTANTLY_API_KEY sin configurar" };
  // Sin credenciales completas no se puede: se salta sin marcarlo como error permanente.
  if (!acc.imap_host || !acc.smtp_host || !acc.imap_password || !acc.smtp_password) {
    return { email: acc.email, ok: false, created: false, exists: false, noSlots: false, error: "faltan credenciales IMAP/SMTP" };
  }
  const fail = async (msg: string, noSlots = false): Promise<SyncResult> => {
    const attempts = (acc.instantly_attempts ?? 0) + 1;
    // Sin plazas: no es culpa del buzón; se espera 1 h y NO cuenta como intento gastado.
    const retryAt = noSlots ? new Date(Date.now() + 60 * 60_000).toISOString() : nextRetryAt(attempts);
    try {
      await admin.from("email_accounts").update({
        instantly_error: (msg || "error").slice(0, 300),
        instantly_attempts: noSlots ? (acc.instantly_attempts ?? 0) : attempts,
        instantly_retry_at: retryAt,
      }).eq("id", acc.id);
    } catch { /* nada */ }
    return { email: acc.email, ok: false, created: false, exists: false, noSlots, error: msg };
  };
  try {
    const r = await createInInstantly(acc);
    if (r.ok) {
      await enableWarmup([acc.email]);
      await admin.from("email_accounts").update({
        instantly_synced_at: new Date().toISOString(), instantly_error: null, instantly_retry_at: null,
      }).eq("id", acc.id);
      return { email: acc.email, ok: true, created: r.created, exists: r.exists, noSlots: false, error: null };
    }
    return await fail(r.error || "error", r.noSlots);
  } catch (e) {
    return await fail(e instanceof Error ? e.message : String(e));
  }
}

/** Recupera un buzón que Instantly dejó "Bloqueado"/"En pausa" (no conseguía operarlo, normalmente porque
 *  IONOS le cortó el login): lo quita de Instantly y lo vuelve a dar de alta limpio. Si vuelve a fallar,
 *  la espera creciente de syncAccountToInstantly lo reintentará más tarde. */
export async function recoverAccountInstantly(admin: Any, acc: InstantlyAccountRow): Promise<SyncResult> {
  try { await deleteInstantlyAccount(acc.email); } catch { /* si no se puede borrar, se intenta recrear igual */ }
  await admin.from("email_accounts").update({ instantly_synced_at: null, warmup_status_instantly: null }).eq("id", acc.id);
  return await syncAccountToInstantly(admin, acc);
}

/** Las columnas que necesita syncAccountToInstantly (para el select). */
export const INSTANTLY_ACCOUNT_COLS =
  "id, email, first_name, last_name, imap_host, imap_port, imap_username, imap_password, smtp_host, smtp_port, smtp_username, smtp_password, daily_limit, warmup_limit, warmup_increment, instantly_attempts";

export { createClient };
