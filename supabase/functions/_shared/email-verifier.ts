// Verificador de correos externo (13-12-2026): servicio propio Reacher
// (github.com/reacherhq/check-if-email-exists, MIT, Rust), desplegado en EasyPanel.
//
// Comprueba sintaxis, dominio y MX, desechables, buzones de rol y, hablando por SMTP con el
// servidor del dominio, si el buzón existe, si está desactivado o lleno y si el dominio es
// catch-all. Guía de despliegue: infra/email-verifier/README.md.
//
// Si no hay URL configurada o el servicio no contesta, verify-leads sigue con sus
// comprobaciones locales de siempre: nunca se marca ni se borra nada por un fallo del servicio.
//
// Secretos (Supabase): EMAIL_VERIFIER_URL     https://verificador.midominio.com
//                      EMAIL_VERIFIER_SECRET  valor de RCH__HEADER_SECRET (cabecera x-reacher-secret)
//                      EMAIL_VERIFIER_AUTH    opcional, "usuario:contraseña" si además hay Basic Auth

export interface ReacherError { type: string; message: string }
export interface ReacherOutput {
  input: string;
  is_reachable?: "safe" | "risky" | "invalid" | "unknown" | string;
  misc?: { is_disposable?: boolean; is_role_account?: boolean; is_b2c?: boolean; gravatar_url?: string | null } | ReacherError;
  mx?: { accepts_mail?: boolean; records?: string[] } | ReacherError;
  smtp?: { can_connect_smtp?: boolean; has_full_inbox?: boolean; is_catch_all?: boolean; is_deliverable?: boolean; is_disabled?: boolean } | ReacherError;
  syntax?: { is_valid_syntax?: boolean; domain?: string; username?: string; suggestion?: string | null } | ReacherError;
  debug?: unknown;
}

export interface VerifierVerdict {
  status: "valid" | "risky" | "invalid";
  reason: string;
  /** true cuando el veredicto viene de una conversación SMTP real con el servidor del dominio. */
  mailboxChecked: boolean;
}

export interface VerifierConfig { url: string; secret: string | null; auth: string | null }

export const VERIFIER_TIMEOUT_MS = 30_000;
/** Identidad usada en la conversación SMTP (misma que la sonda local de verify-leads). */
export const PROBE_FROM = "verify@onepulso.online";
export const PROBE_HELO = "onepulso.online";

function isErr(x: unknown): x is ReacherError {
  return !!x && typeof x === "object" && typeof (x as ReacherError).type === "string" && typeof (x as ReacherError).message === "string" && !("accepts_mail" in (x as object)) && !("is_valid_syntax" in (x as object)) && !("can_connect_smtp" in (x as object)) && !("is_disposable" in (x as object));
}

/** Lee la configuración de las variables de entorno. Null = servicio no configurado. */
export function verifierConfigFrom(env: { get(k: string): string | undefined }): VerifierConfig | null {
  const url = (env.get("EMAIL_VERIFIER_URL") || "").trim().replace(/\/+$/, "");
  if (!/^https?:\/\/[^\s/]+/i.test(url)) return null;
  const secret = (env.get("EMAIL_VERIFIER_SECRET") || "").trim();
  const auth = (env.get("EMAIL_VERIFIER_AUTH") || "").trim();
  return { url, secret: secret || null, auth: auth.includes(":") ? auth : null };
}

/**
 * Correo canónico para alias conocidos: gmail ignora puntos y lo que va tras "+"; outlook/hotmail/live
 * y yahoo también tienen etiquetas ("+" y "-"). Devuelve null si no es un alias.
 */
export function canonicalAlias(email: string): string | null {
  const e = email.trim().toLowerCase();
  const at = e.lastIndexOf("@");
  if (at <= 0) return null;
  let local = e.slice(0, at);
  const domain = e.slice(at + 1);
  let base = local;
  if (domain === "gmail.com" || domain === "googlemail.com") base = local.split("+")[0].replace(/\./g, "");
  else if (/^(outlook|hotmail|live)\.[a-z.]+$/.test(domain)) base = local.split("+")[0];
  else if (/^(yahoo|ymail|rocketmail)\.[a-z.]+$/.test(domain)) base = local.split("-")[0];
  else return null;
  if (!base || base === local) return null;
  local = base;
  const out = `${local}@${domain === "googlemail.com" ? "gmail.com" : domain}`;
  return out === e ? null : out;
}

function hint(s?: string | null): string {
  const t = (s || "").trim();
  return t ? ` (¿quisiste decir ${t}?)` : "";
}

/**
 * Traduce la respuesta de Reacher al vocabulario de verify-leads. `is_reachable` manda: con
 * "unknown" nunca se invalida (verify-leads no borra por suposiciones).
 */
export function interpretVerifier(r: ReacherOutput, roleLocal = false): VerifierVerdict {
  const syntax = isErr(r.syntax) ? null : (r.syntax || {});
  const mx = isErr(r.mx) ? null : (r.mx || {});
  const misc = isErr(r.misc) ? null : (r.misc || {});
  const smtp = isErr(r.smtp) ? null : (r.smtp || null);
  const reach = String(r.is_reachable || "unknown").toLowerCase();
  const role = roleLocal || misc?.is_role_account === true;
  const sug = syntax?.suggestion || null;

  if (syntax && syntax.is_valid_syntax === false) return { status: "invalid", reason: "formato inválido" + hint(sug), mailboxChecked: false };
  if (misc && misc.is_disposable === true) return { status: "invalid", reason: "email temporal / desechable", mailboxChecked: false };
  if (mx && mx.accepts_mail === false) return { status: "invalid", reason: "el dominio no recibe correo (sin MX)" + hint(sug), mailboxChecked: false };

  const connected = !!smtp && smtp.can_connect_smtp === true;
  if (!connected) {
    // Sin conversación SMTP (puerto 25 cortado, servidor que no contesta, error del servicio):
    // nos quedamos en el nivel de dominio, igual que hacía verify-leads en local.
    return role
      ? { status: "risky", reason: "email genérico/rol (dominio y MX correctos, buzón no confirmado)", mailboxChecked: false }
      : { status: "valid", reason: "dominio y MX correctos (buzón no confirmado por SMTP)", mailboxChecked: false };
  }

  if (reach === "invalid") {
    if (smtp!.is_disabled) return { status: "invalid", reason: "buzón desactivado (confirmado por SMTP)", mailboxChecked: true };
    if (smtp!.is_deliverable === false) return { status: "invalid", reason: "el buzón no existe (confirmado por SMTP)", mailboxChecked: true };
    return { status: "invalid", reason: "correo inválido (confirmado por SMTP)", mailboxChecked: true };
  }
  if (reach === "unknown") {
    return role
      ? { status: "risky", reason: "email genérico/rol (buzón no confirmable por SMTP)", mailboxChecked: false }
      : { status: "valid", reason: "dominio y MX correctos (buzón no confirmable por SMTP)", mailboxChecked: false };
  }
  // safe / risky: el servidor contestó sobre el buzón.
  if (smtp!.is_catch_all) return { status: "risky", reason: "dominio catch-all: acepta todo, buzón no confirmable", mailboxChecked: true };
  if (smtp!.has_full_inbox) return { status: "risky", reason: "buzón lleno (confirmado por SMTP)", mailboxChecked: true };
  if (smtp!.is_disabled) return { status: "invalid", reason: "buzón desactivado (confirmado por SMTP)", mailboxChecked: true };
  if (smtp!.is_deliverable === false) return { status: "invalid", reason: "el buzón no existe (confirmado por SMTP)", mailboxChecked: true };
  if (role) return { status: "risky", reason: "buzón confirmado pero es genérico/rol", mailboxChecked: true };
  if (reach === "risky") return { status: "risky", reason: "buzón existe pero el servidor lo marca como arriesgado", mailboxChecked: true };
  return { status: "valid", reason: "buzón confirmado por SMTP", mailboxChecked: true };
}

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

/**
 * Verifica UN correo en el servicio. Null si el servicio no contesta o responde algo raro:
 * verify-leads lo verifica entonces en local.
 */
export async function verifyOneWithService(
  cfg: VerifierConfig,
  email: string,
  fetchFn: FetchLike = fetch,
  log: (msg: string) => void = console.warn,
): Promise<ReacherOutput | null> {
  const to = email.trim().toLowerCase();
  if (!to) return null;
  const headers: Record<string, string> = { "Content-Type": "application/json", Accept: "application/json" };
  if (cfg.secret) headers["x-reacher-secret"] = cfg.secret;
  if (cfg.auth) headers.Authorization = "Basic " + btoa(cfg.auth);
  const body = JSON.stringify({ to_email: to, from_email: PROBE_FROM, hello_name: PROBE_HELO });

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), VERIFIER_TIMEOUT_MS);
  try {
    // /v0 contesta en la misma petición; /v1 queda de respaldo por si una versión futura retira /v0.
    let res = await fetchFn(`${cfg.url}/v0/check_email`, { method: "POST", headers, body, signal: ctrl.signal });
    if (res.status === 404 || res.status === 410) res = await fetchFn(`${cfg.url}/v1/check_email`, { method: "POST", headers, body, signal: ctrl.signal });
    if (!res.ok) { log(`verificador: HTTP ${res.status}`); return null; }
    const data = await res.json().catch(() => null) as ReacherOutput | null;
    if (!data || typeof data !== "object" || typeof data.is_reachable !== "string") { log("verificador: respuesta sin is_reachable"); return null; }
    return { ...data, input: String(data.input || to).toLowerCase() };
  } catch (e) {
    log(`verificador: sin respuesta: ${(e as Error)?.message || e}`);
    return null;
  } finally { clearTimeout(timer); }
}
