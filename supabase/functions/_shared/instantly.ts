// Calentamiento (warm-up) de buzones con la cuenta de Instantly del dueño (01-12-2026).
//
// Un buzón se da de alta en Instantly con EXACTAMENTE las credenciales con las que se conectó aquí (las del
// Bulk Connect / CSV, guardadas en email_accounts) y se le enciende el warm-up. Una sola clave global
// INSTANTLY_API_KEY. Nada de esto se ve como "Instantly" en la interfaz.
//
// Lección del diagnóstico (01-12): las credenciales funcionan (Instantly las da por conectadas), pero
// encender el warm-up justo al crear la cuenta a veces se perdía: el trabajo en segundo plano de Instantly
// corría antes de que la cuenta estuviera lista y el buzón se quedaba "En pausa" para siempre. Ahora:
// encender + ESPERAR a que termine el trabajo + COMPROBAR que calienta; si no, se reintenta, y un vigilante
// (cron instantly-sync) vuelve a encender los que se queden en pausa. "Calentando" = lo que dice Instantly.
//
// Nunca se registran las contraseñas: se leen de email_accounts y van a Instantly por HTTPS desde el servidor.
import { createClient } from "npm:@supabase/supabase-js@2.57.2";

const V2 = "https://api.instantly.ai/api/v2";
const KEY = () => Deno.env.get("INSTANTLY_API_KEY") || "";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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

/** Las columnas que necesita syncAccountToInstantly (para el select). */
export const INSTANTLY_ACCOUNT_COLS =
  "id, email, first_name, last_name, imap_host, imap_port, imap_username, imap_password, smtp_host, smtp_port, smtp_username, smtp_password, daily_limit, warmup_limit, warmup_increment, instantly_attempts";

// Espera creciente entre intentos de ALTA (minutos), con azar para no sincronizar todos a la vez.
const BACKOFF_MIN = [5, 15, 45, 120, 360, 720, 1440]; // 5 min → 24 h
const MAX_ATTEMPTS = 8; // tras esto se deja de insistir (no se machaca a IONOS para siempre)
function nextRetryAt(attempts: number): string {
  if (attempts >= MAX_ATTEMPTS) return new Date(Date.now() + 30 * 24 * 60 * 60_000).toISOString();
  const base = BACKOFF_MIN[Math.min(attempts - 1, BACKOFF_MIN.length - 1)];
  return new Date(Date.now() + base * (0.8 + Math.random() * 0.4) * 60_000).toISOString();
}

export async function call(path: string, method: string, body?: unknown, timeoutMs = 15000): Promise<{ status: number; json: Any; text: string }> {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(`${V2}${path}`, {
      method,
      headers: { Authorization: `Bearer ${KEY()}`, "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      signal: ctl.signal,
    });
    const text = await res.text();
    let json: Any = null;
    try { json = text ? JSON.parse(text) : null; } catch { /* texto plano */ }
    return { status: res.status, json, text };
  } finally {
    clearTimeout(t);
  }
}

function alreadyExists(status: number, text: string): boolean {
  return status === 409 || /already\s*(exist|added)|duplicate|ya existe/i.test(text || "");
}
export function noSlotsLeft(status: number, text: string): boolean {
  return status === 402 || /slot|seat|limit reached|no active|upgrade|payment required/i.test(text || "");
}

/** El warm-up con el que se da de alta: rampa suave y una tasa de respuesta sana. */
function warmupFor(acc: InstantlyAccountRow) {
  const inc = Math.max(0, Math.min(4, acc.warmup_increment ?? 1));
  return { limit: Math.max(10, Math.min(200, acc.warmup_limit ?? 40)), increment: String(inc) as "0" | "1" | "2" | "3" | "4", reply_rate: 0.3 };
}

/* ── Lectura ───────────────────────────────────────────────────────────────────────────────── */

/** Estado y puntuación de un buzón en Instantly (GET /accounts/{email}). */
export async function getInstantlyAccount(email: string): Promise<{ status: number; json: Any }> {
  const { status, json } = await call(`/accounts/${encodeURIComponent(email)}`, "GET");
  return { status, json };
}

/** Estado REAL de un buzón: si está en Instantly, su warm-up (1 = calentando) y su conexión (1 = activa). */
export async function readInstantlyState(email: string): Promise<{ exists: boolean; ws: number | null; st: number | null; score: number | null; start: string | null; json: Any }> {
  try {
    const g = await getInstantlyAccount(email);
    if (g.status !== 200 || !g.json?.email) return { exists: false, ws: null, st: null, score: null, start: null, json: null };
    const j = g.json;
    return {
      exists: true,
      ws: typeof j.warmup_status === "number" ? j.warmup_status : null,
      st: typeof j.status === "number" ? j.status : null,
      score: typeof j.stat_warmup_score === "number" ? Math.round(j.stat_warmup_score) : null,
      start: j.timestamp_warmup_start || null,
      json: j,
    };
  } catch {
    return { exists: false, ws: null, st: null, score: null, start: null, json: null };
  }
}

/** Todas las cuentas del espacio de Instantly (paginado de 100 en 100). complete=false si algo falló. */
export async function listAllInstantlyAccounts(maxPages = 80): Promise<{ items: Any[]; complete: boolean }> {
  const items: Any[] = [];
  let after: string | null = null;
  for (let p = 0; p < maxPages; p++) {
    const qs = new URLSearchParams({ limit: "100" });
    if (after) qs.set("starting_after", after);
    const r = await call(`/accounts?${qs.toString()}`, "GET");
    if (r.status !== 200) return { items, complete: false };
    const page: Any[] = r.json?.items || [];
    items.push(...page);
    after = r.json?.next_starting_after ? String(r.json.next_starting_after) : null;
    if (!after || page.length === 0) return { items, complete: true };
  }
  return { items, complete: false };
}

/** Cruza TODAS las cuentas de Instantly con email_accounts: marca dentro las que están (fueguito), guarda el
 *  estado real de warm-up y de conexión, y desmarca las que ya no están (solo si la lectura fue completa). */
export async function reconcileFromInstantly(admin: Any): Promise<{ total: number; complete: boolean; updated: number; cleared: number }> {
  const { items, complete } = await listAllInstantlyAccounts();
  const payload = items.filter((it) => it?.email).map((it) => ({
    email: String(it.email).toLowerCase(),
    ws: typeof it.warmup_status === "number" ? it.warmup_status : null,
    score: typeof it.stat_warmup_score === "number" ? it.stat_warmup_score : null,
    st: typeof it.status === "number" ? it.status : null,
  }));
  if (!payload.length && !complete) return { total: 0, complete, updated: 0, cleared: 0 };
  const { data } = await admin.rpc("instantly_reconcile", { p_items: payload, p_full: complete && payload.length > 0 });
  return { total: payload.length, complete, updated: Number(data?.updated || 0), cleared: Number(data?.cleared || 0) };
}

/** Analítica de warm-up (envíos, recibidos, bandeja/spam y salud), por día y en total. */
export async function warmupAnalytics(emails: string[]): Promise<{ status: number; json: Any }> {
  const { status, json } = await call("/accounts/warmup-analytics", "POST", { emails: emails.slice(0, 100) });
  return { status, json };
}

/* ── Encender / apagar el warm-up ─────────────────────────────────────────────────────────── */

/** Enciende el warm-up y ESPERA a que Instantly termine su trabajo en segundo plano. Devuelve, por correo,
 *  si quedó encendido ("success") o no. Hasta 100 correos por trabajo (se trocea solo). */
export async function enableWarmupAndWait(emails: string[], maxMs = 16000): Promise<Record<string, "success" | "failed" | "unknown">> {
  const out: Record<string, "success" | "failed" | "unknown"> = {};
  const list = [...new Set(emails.map((e) => String(e).toLowerCase()))];
  for (let i = 0; i < list.length; i += 100) {
    const chunk = list.slice(i, i + 100);
    for (const e of chunk) out[e] = "unknown";
    const en = await call("/accounts/warmup/enable", "POST", { emails: chunk });
    const jobId = en.json?.id;
    if (!jobId) continue;
    const deadline = Date.now() + maxMs;
    while (Date.now() < deadline) {
      await sleep(1500);
      const jb = await call(`/background-jobs/${jobId}`, "GET");
      const st = String(jb.json?.status || "");
      for (const p of (jb.json?.data?.processed_emails || []) as Any[]) {
        if (p?.email) out[String(p.email).toLowerCase()] = p.status === "success" ? "success" : "failed";
      }
      if (st && !["pending", "in-progress", "in_progress", "processing"].includes(st)) break;
    }
  }
  return out;
}

/** Apaga el warm-up de uno o varios buzones. */
export async function disableWarmup(emails: string[]): Promise<boolean> {
  if (!emails.length) return true;
  const { status } = await call("/accounts/warmup/disable", "POST", { emails: emails.slice(0, 100) });
  return status >= 200 && status < 300;
}

/** Reanuda un buzón que está en pausa en Instantly (estado de cuenta 2). */
export async function resumeAccount(email: string): Promise<boolean> {
  const { status } = await call(`/accounts/${encodeURIComponent(email)}/resume`, "POST");
  return status >= 200 && status < 300;
}

/** Estado de cuenta de Instantly: 1 activa · 2 en pausa · 3 mantenimiento · -1 error de conexión ·
 *  -2 error de rebote · -3 error de envío. Los negativos = Instantly no consigue entrar con sus credenciales. */
export const isConnBroken = (st: number | null | undefined) => typeof st === "number" && st < 0;

/** Quita el buzón de Instantly del todo (libera la plaza). */
export async function deleteInstantlyAccount(email: string): Promise<boolean> {
  const { status, text } = await call(`/accounts/${encodeURIComponent(email)}`, "DELETE");
  return (status >= 200 && status < 300) || status === 404 || /not found|no existe/i.test(text || "");
}

/* ── Alta ─────────────────────────────────────────────────────────────────────────────────── */

/** Da de alta el buzón en Instantly con sus mismas credenciales. Si YA está, no se toca (exists=true). */
export async function createInInstantly(acc: InstantlyAccountRow): Promise<{ ok: boolean; created: boolean; exists: boolean; noSlots: boolean; error: string | null; ws?: number | null; st?: number | null }> {
  const cur = await readInstantlyState(acc.email);
  if (cur.exists) return { ok: true, created: false, exists: true, noSlots: false, error: null, ws: cur.ws, st: cur.st };
  const local = String(acc.email || "").split("@")[0] || "";
  const body = {
    email: acc.email,
    first_name: (acc.first_name || "").trim() || local || "Mailbox",
    last_name: (acc.last_name || "").trim() || "Funnyleads",
    provider_code: 1, // IMAP/SMTP propio (IONOS y similares)
    imap_host: acc.imap_host, imap_port: acc.imap_port, imap_username: acc.imap_username || acc.email, imap_password: acc.imap_password,
    smtp_host: acc.smtp_host, smtp_port: acc.smtp_port, smtp_username: acc.smtp_username || acc.email, smtp_password: acc.smtp_password,
    daily_limit: Math.max(1, acc.daily_limit ?? 40),
    enable_slow_ramp: true,
    warmup: warmupFor(acc),
  };
  const r = await call("/accounts", "POST", body, 25000);
  if (r.status >= 200 && r.status < 300) return { ok: true, created: true, exists: false, noSlots: false, error: null };
  if (alreadyExists(r.status, r.text)) return { ok: true, created: false, exists: true, noSlots: false, error: null };
  if (noSlotsLeft(r.status, r.text)) return { ok: false, created: false, exists: false, noSlots: true, error: "Sin plazas en Instantly" };
  return { ok: false, created: false, exists: false, noSlots: false, error: `Instantly ${r.status}: ${(r.json?.message || r.text || "").slice(0, 160)}` };
}

export interface SyncResult { email: string; ok: boolean; warming: boolean; created: boolean; exists: boolean; noSlots: boolean; banned?: boolean; error: string | null }

/** Instantly ha sacado el buzón de su red de calentamiento (-1 = desactivado por reputación, -3 = suspensión
 *  permanente). Eso NO se intenta saltar: ni se recrea la cuenta ni se insiste en encenderla. */
export const isWarmupBanned = (ws: number | null | undefined) => ws === -1 || ws === -3;
export const BANNED_MSG = "Calentamiento desactivado por baja reputación del buzón (afectaba a la red de calentamiento). No se puede reactivar.";

/** Anota un alta fallida con espera creciente (sin plazas: 1 h y no cuenta como intento). */
export async function markAltaFailed(admin: Any, acc: InstantlyAccountRow, msg: string, noSlots = false): Promise<void> {
  const attempts = (acc.instantly_attempts ?? 0) + 1;
  const retryAt = noSlots ? new Date(Date.now() + 60 * 60_000).toISOString() : nextRetryAt(attempts);
  try {
    await admin.from("email_accounts").update({
      instantly_error: (msg || "error").slice(0, 300),
      instantly_attempts: noSlots ? (acc.instantly_attempts ?? 0) : attempts,
      instantly_retry_at: retryAt,
    }).eq("id", acc.id);
  } catch { /* nada */ }
}

/** Guarda en email_accounts el estado real que tiene el buzón en Instantly. */
async function saveState(admin: Any, id: string, s: { ws: number | null; st: number | null; score: number | null }) {
  const warming = s.ws === 1 && (s.st == null || s.st === 1);
  await admin.from("email_accounts").update({
    instantly_synced_at: new Date().toISOString(),
    warmup_status_instantly: s.ws,
    instantly_account_status: s.st,
    ...(s.score != null ? { warmup_score: s.score } : {}),
    warmup_synced_at: new Date().toISOString(),
    instantly_error: warming ? null : isWarmupBanned(s.ws) ? BANNED_MSG : "El calentamiento está en pausa; se reintenta solo.",
    instantly_retry_at: warming ? null : new Date(Date.now() + (isWarmupBanned(s.ws) ? 7 * 24 * 60 : 10) * 60_000).toISOString(),
    instantly_attempts: 0,
  }).eq("id", id);
}

/** Activar de verdad: alta (si no está) + encender warm-up + esperar + COMPROBAR. Si no queda calentando,
 *  se reintenta el encendido una vez (Instantly a veces necesita unos segundos tras crear la cuenta).
 *  Nunca lanza: lo que falle queda anotado y el vigilante lo retoma. */
export interface SyncOpts {
  /** El buzón conecta aquí (login verificado): si en Instantly da error de conexión se desconecta y se
   *  vuelve a conectar limpio con estas credenciales. Nunca con un warm-up vetado. */
  reconnect?: boolean;
}

export async function syncAccountToInstantly(admin: Any, acc: InstantlyAccountRow, opts: SyncOpts = {}): Promise<SyncResult> {
  const base = { email: acc.email, ok: false, warming: false, created: false, exists: false, noSlots: false };
  if (!KEY()) return { ...base, error: "INSTANTLY_API_KEY sin configurar" };
  if (!acc.imap_host || !acc.smtp_host || !acc.imap_password || !acc.smtp_password) return { ...base, error: "faltan credenciales IMAP/SMTP" };

  const fail = async (msg: string, noSlots = false): Promise<SyncResult> => {
    const attempts = (acc.instantly_attempts ?? 0) + 1;
    const retryAt = noSlots ? new Date(Date.now() + 60 * 60_000).toISOString() : nextRetryAt(attempts);
    try {
      await admin.from("email_accounts").update({
        instantly_error: (msg || "error").slice(0, 300),
        instantly_attempts: noSlots ? (acc.instantly_attempts ?? 0) : attempts,
        instantly_retry_at: retryAt,
      }).eq("id", acc.id);
    } catch { /* nada */ }
    return { ...base, noSlots, error: msg };
  };

  try {
    const r = await createInInstantly(acc);
    if (!r.ok) return await fail(r.error || "error", r.noSlots);

    // ¿Ya calienta? (cuenta que ya estaba en Instantly)
    let s = await readInstantlyState(acc.email);
    if (s.exists && isWarmupBanned(s.ws)) {
      await saveState(admin, acc.id, s);
      return { ...base, ok: true, warming: false, exists: true, banned: true, error: BANNED_MSG };
    }
    // Ya estaba pero Instantly no consigue entrar (credenciales viejas, bloqueo pasado…): se desconecta y se
    // vuelve a conectar con las de aquí, que sí funcionan. Solo si el buzón conecta aquí y una sola vez.
    if (s.exists && !r.created && isConnBroken(s.st) && opts.reconnect) {
      return await recoverAccountInstantly(admin, acc);
    }
    // En pausa como cuenta (no el warm-up): se reanuda antes de encender.
    if (s.exists && s.st === 2) {
      await resumeAccount(acc.email).catch(() => false);
      await sleep(1500);
      s = await readInstantlyState(acc.email);
    }
    if (!(s.ws === 1 && (s.st == null || s.st === 1))) {
      if (r.created) await sleep(3000); // recién creada: Instantly necesita un momento antes de encender
      await enableWarmupAndWait([acc.email]);
      s = await readInstantlyState(acc.email);
      if (s.exists && s.ws !== 1) { // segundo intento
        await sleep(3000);
        await enableWarmupAndWait([acc.email]);
        s = await readInstantlyState(acc.email);
      }
    }
    if (!s.exists) return await fail("El buzón no aparece en Instantly tras darlo de alta");
    await saveState(admin, acc.id, s);
    const warming = s.ws === 1 && (s.st == null || s.st === 1);
    return { ...base, ok: true, warming, created: r.created, exists: r.exists, error: warming ? null : "en pausa" };
  } catch (e) {
    return await fail(e instanceof Error ? e.message : String(e));
  }
}

/** Recupera un buzón con problema de CONEXIÓN en Instantly: lo quita y lo vuelve a dar de alta limpio con
 *  las credenciales actuales. (Un simple "en pausa" no se recrea: se vuelve a encender.) */
export async function recoverAccountInstantly(admin: Any, acc: InstantlyAccountRow): Promise<SyncResult> {
  const cur = await readInstantlyState(acc.email);
  if (cur.exists && isWarmupBanned(cur.ws)) {
    // Vetado por Instantly: recrearlo sería saltarse el veto. Se deja como está.
    await saveState(admin, acc.id, cur);
    return { email: acc.email, ok: true, warming: false, created: false, exists: true, noSlots: false, banned: true, error: BANNED_MSG };
  }
  let gone = false;
  try { gone = await deleteInstantlyAccount(acc.email); } catch { /* se intenta recrear igual */ }
  if (gone) {
    await admin.from("email_accounts").update({ instantly_synced_at: null, warmup_status_instantly: null, instantly_account_status: null }).eq("id", acc.id);
    await sleep(2000); // Instantly tarda un momento en liberar el correo antes de poder darlo de alta otra vez
  }
  return await syncAccountToInstantly(admin, acc, { reconnect: false });
}

/** Desconectar: apaga el warm-up, saca el buzón de Instantly y limpia las marcas (fueguito apagado). */
export async function deactivateAccountInstantly(admin: Any, acc: { id: string; email: string }): Promise<{ ok: boolean; error: string | null }> {
  if (!KEY()) return { ok: false, error: "INSTANTLY_API_KEY sin configurar" };
  try {
    await disableWarmup([acc.email]);
    const gone = await deleteInstantlyAccount(acc.email);
    await admin.from("email_accounts").update({
      instantly_synced_at: null, instantly_requested_at: null, instantly_retry_at: null, instantly_attempts: 0,
      instantly_error: null, warmup_status_instantly: null, instantly_account_status: null, warmup_score: null,
    }).eq("id", acc.id);
    return { ok: gone, error: gone ? null : "No se pudo quitar de Instantly" };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}

export { createClient };
