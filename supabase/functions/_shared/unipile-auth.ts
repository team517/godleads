// Conexión propia de LinkedIn y WhatsApp con la API v2 de Unipile (02-12-2026).
//
// El usuario conecta desde pantallas de Funnyleads y por detrás se crea la cuenta en el Unipile del dueño:
//   · POST /v2/auth/intent      → empieza (QR de WhatsApp, código por número, o usuario+contraseña de LinkedIn)
//   · POST /v2/auth/checkpoint  → resuelve un paso (código) o, con code "", ESPERA (long-poll) a que el
//                                  usuario escanee el QR / apruebe en la app; devuelve la cuenta, un QR nuevo
//                                  (el de antes caducó a los 60 s), otro paso, o LOADING (volver a esperar).
//   · POST /v2/auth/checkpoint/request → otro método (p. ej. código por SMS en vez de por la app)
//   · POST /v2/auth/checkpoint/resend  → reenviar el código
// Nada se guarda: las contraseñas solo pasan de camino a Unipile y nunca se registran.
import { unipile, UnipileError, type UnipileConfig } from "./unipile.ts";

// deno-lint-ignore no-explicit-any
type Any = any;

export type AuthStep =
  | { kind: "account"; account: Any }
  | { kind: "qr"; intentId: string; qrcode: string }
  | { kind: "checkpoint"; intentId: string; type: string; checkpoint: Any }
  | { kind: "error"; code: string; message: string; retryable: boolean };

/** Respuesta de Unipile → un paso que entiende la interfaz. */
export function normalizeAuth(r: Any, fallbackIntent = ""): AuthStep {
  const obj = String(r?.object || "");
  if (obj === "Account" || (r?.id && String(r.id).startsWith("acc_") && r?.provider && r?.status)) return { kind: "account", account: r };
  if (obj === "AuthenticationQrCode" || typeof r?.qrcode === "string") return { kind: "qr", intentId: String(r?.intent_id || fallbackIntent), qrcode: String(r.qrcode) };
  if (obj === "AuthenticationCheckpoint" || r?.checkpoint) {
    const cp = r?.checkpoint || {};
    return { kind: "checkpoint", intentId: String(r?.intent_id || fallbackIntent), type: String(cp.type || "UNKNOWN"), checkpoint: cp };
  }
  return { kind: "error", code: "unknown_response", message: "Respuesta inesperada al conectar. Vuelve a intentarlo.", retryable: true };
}

/** Error de Unipile → mensaje para el usuario (sin nombrar al proveedor). */
export function authError(e: unknown): AuthStep {
  if (e instanceof UnipileError) {
    const t = e.type || "";
    if (e.status === 0 && /no ha contestado a tiempo/.test(e.message)) return { kind: "error", code: "waiting", message: "Sigue esperando…", retryable: true };
    if (t === "provider/invalid_credentials") return { kind: "error", code: "invalid_credentials", message: "El email o la contraseña no son correctos.", retryable: true };
    if (t === "provider/invalid_checkpoint_code") return { kind: "error", code: "invalid_code", message: "El código no es correcto. Revísalo y vuelve a probar.", retryable: true };
    if (t === "provider/timeout") return { kind: "error", code: "expired", message: "Ha pasado demasiado tiempo. Empieza de nuevo.", retryable: true };
    if (t === "provider/unknown_authentication_context") return { kind: "error", code: "needs_web", message: "LinkedIn pide verificar este inicio de sesión de otra forma. Usa la conexión segura.", retryable: false };
    if (t === "api/already_exists") return { kind: "error", code: "already_exists", message: String(e.message || ""), retryable: false };
    if (t === "api/inactive_subscription") return { kind: "error", code: "inactive", message: "Los canales no están disponibles ahora mismo. Avisa a soporte.", retryable: false };
    if (t === "api/account_restricted") return { kind: "error", code: "restricted", message: "Esta cuenta no se puede conectar.", retryable: false };
    if (e.status === 429) return { kind: "error", code: "rate", message: "Demasiados intentos seguidos. Espera un minuto y vuelve a probar.", retryable: true };
    if (e.status === 404) return { kind: "error", code: "expired", message: "Este intento ya no existe. Empieza de nuevo.", retryable: true };
    return { kind: "error", code: "provider", message: "No se ha podido conectar ahora mismo. Vuelve a intentarlo en un momento.", retryable: true };
  }
  return { kind: "error", code: "network", message: "No se ha podido conectar ahora mismo. Vuelve a intentarlo.", retryable: true };
}

/** Empieza la conexión. */
export async function startIntent(cfg: UnipileConfig, provider: "whatsapp" | "linkedin", credentials: Record<string, unknown>, extra: Record<string, unknown> = {}): Promise<AuthStep> {
  try {
    const r = await unipile<Any>(cfg, "POST", "/auth/intent", { json: { provider, credentials, ...extra }, timeoutMs: 60_000 });
    return normalizeAuth(r);
  } catch (e) { return authError(e); }
}

/** Resuelve un paso con un código, o con code "" espera (long-poll) a que el usuario escanee / apruebe. */
export async function solveCheckpoint(cfg: UnipileConfig, intentId: string, code: string, credential?: string): Promise<AuthStep> {
  try {
    const json: Record<string, unknown> = { intent_id: intentId, code };
    if (credential) json.credential = credential;
    // La espera la corta Unipile a los ~60 s (QR nuevo); el margen evita cortarla nosotros antes.
    const r = await unipile<Any>(cfg, "POST", "/auth/checkpoint", { json, timeoutMs: code === "" ? 85_000 : 60_000 });
    return normalizeAuth(r, intentId);
  } catch (e) { return authError(e); }
}

/** Pide otro método (challenge = el id elegido de CHALLENGE_SELECTION, o nada para "otro"). */
export async function requestCheckpoint(cfg: UnipileConfig, intentId: string, challenge?: string): Promise<AuthStep> {
  try {
    const json: Record<string, unknown> = { intent_id: intentId };
    if (challenge) json.challenge = challenge;
    const r = await unipile<Any>(cfg, "POST", "/auth/checkpoint/request", { json, timeoutMs: 60_000 });
    return normalizeAuth(r, intentId);
  } catch (e) { return authError(e); }
}

/** Reenvía el código del paso actual. */
export async function resendCheckpoint(cfg: UnipileConfig, intentId: string): Promise<{ ok: boolean; message?: string }> {
  try { await unipile(cfg, "POST", "/auth/checkpoint/resend", { json: { intent_id: intentId } }); return { ok: true }; }
  catch (e) { const s = authError(e); return { ok: false, message: s.kind === "error" ? s.message : undefined }; }
}

/** Lo que la interfaz necesita de un paso (nunca la cuenta entera de Unipile). */
export function publicStep(s: AuthStep): Any {
  if (s.kind === "qr") return { step: "qr", intent_id: s.intentId, qrcode: s.qrcode };
  if (s.kind === "checkpoint") {
    const cp = s.checkpoint || {};
    return {
      step: "checkpoint", intent_id: s.intentId, type: s.type,
      // Solo lo que se enseña: canal/plataforma del código, número a elegir en la app, imagen del captcha,
      // opciones de método, código de emparejamiento de WhatsApp.
      channel: cp.channel ?? null, platform: cp.platform ?? null, code: cp.code ?? null,
      image: typeof cp.image === "string" ? cp.image : null,
      options: Array.isArray(cp.challenges) ? cp.challenges : Array.isArray(cp.options) ? cp.options : null,
    };
  }
  if (s.kind === "error") return { step: "error", code: s.code, message: s.message, retryable: s.retryable };
  return { step: "account" };
}
