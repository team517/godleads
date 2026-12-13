// Verificador de correos externo (13-12-2026): servicio propio basado en
// github.com/umuterturk/email-verifier (MIT, Go), desplegado en EasyPanel.
//
// Comprueba sintaxis, dominio, MX, desechables (lista mantenida), buzones de rol,
// alias (gmail con puntos/+, etc.) y sugiere erratas de dominio. NO hace SMTP ni
// detecta catch-all: eso lo sigue intentando verify-leads por su cuenta.
//
// Si no hay URL configurada o el servicio no contesta, verify-leads sigue con sus
// comprobaciones locales de siempre: nunca se marca ni se borra nada por un fallo
// del servicio.
//
// Secretos (Supabase): EMAIL_VERIFIER_URL (p. ej. https://verificador.midominio.com)
//                      EMAIL_VERIFIER_AUTH (opcional, "usuario:contraseña" del Basic Auth de EasyPanel)

export interface VerifierResult {
  email: string;
  status?: string;
  score?: number;
  validations?: {
    syntax?: boolean;
    domain_exists?: boolean;
    mx_records?: boolean;
    mailbox_exists?: boolean;
    is_disposable?: boolean;
    is_role_based?: boolean;
  };
  aliasOf?: string;
  typoSuggestion?: string;
}

export interface VerifierVerdict {
  /** "invalid": el correo no puede recibir; "ok": dominio con MX, sigue la comprobación local. */
  verdict: "invalid" | "ok";
  reason: string;
  role: boolean;
  alias: string | null;
}

export interface VerifierConfig { url: string; auth: string | null }

/** Máximo de correos por petición al servicio (documentado por el proyecto). */
export const VERIFIER_BATCH = 100;
export const VERIFIER_TIMEOUT_MS = 15_000;

/** Lee la configuración de las variables de entorno. Null = servicio no configurado. */
export function verifierConfigFrom(env: { get(k: string): string | undefined }): VerifierConfig | null {
  const url = (env.get("EMAIL_VERIFIER_URL") || "").trim().replace(/\/+$/, "");
  if (!/^https?:\/\/[^\s/]+/i.test(url)) return null;
  const auth = (env.get("EMAIL_VERIFIER_AUTH") || "").trim();
  return { url, auth: auth.includes(":") ? auth : null };
}

function typoHint(r: VerifierResult): string {
  const t = (r.typoSuggestion || "").trim();
  return t && t.toLowerCase() !== r.email.toLowerCase() ? ` (¿quisiste decir ${t}?)` : "";
}

/** Traduce la respuesta del servicio a un veredicto con el mismo vocabulario que verify-leads. */
export function interpretVerifier(r: VerifierResult): VerifierVerdict {
  const v = r.validations || {};
  const role = v.is_role_based === true;
  const alias = r.aliasOf && r.aliasOf.toLowerCase() !== r.email.toLowerCase() ? r.aliasOf.toLowerCase() : null;
  const status = String(r.status || "").toUpperCase();

  switch (status) {
    case "MISSING_EMAIL":
    case "INVALID_FORMAT":
      return { verdict: "invalid", reason: "formato inválido", role, alias };
    case "INVALID_DOMAIN":
      return { verdict: "invalid", reason: "dominio no existe" + typoHint(r), role, alias };
    case "NO_MX_RECORDS":
      return { verdict: "invalid", reason: "el dominio no recibe correo (sin MX)" + typoHint(r), role, alias };
    case "DISPOSABLE":
      return { verdict: "invalid", reason: "email temporal / desechable", role, alias };
    case "INVALID":
      return { verdict: "invalid", reason: "email inválido" + typoHint(r), role, alias };
    case "VALID":
    case "PROBABLY_VALID":
      return { verdict: "ok", reason: "dominio y MX correctos", role, alias };
  }
  // Estado desconocido: nos guiamos por las comprobaciones sueltas, y ante la duda, "ok"
  // (verify-leads nunca borra por una suposición).
  if (v.syntax === false) return { verdict: "invalid", reason: "formato inválido", role, alias };
  if (v.is_disposable === true) return { verdict: "invalid", reason: "email temporal / desechable", role, alias };
  if (v.domain_exists === false) return { verdict: "invalid", reason: "dominio no existe" + typoHint(r), role, alias };
  if (v.mx_records === false) return { verdict: "invalid", reason: "el dominio no recibe correo (sin MX)" + typoHint(r), role, alias };
  return { verdict: "ok", reason: "dominio y MX correctos", role, alias };
}

export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

/**
 * Consulta el servicio en lotes de 100. Devuelve un mapa correo → resultado. Los correos que no
 * aparezcan en el mapa (lote caído, timeout, respuesta rara) los verifica verify-leads en local.
 */
export async function verifyWithService(
  cfg: VerifierConfig,
  emails: string[],
  fetchFn: FetchLike = fetch,
  log: (msg: string) => void = console.warn,
): Promise<Map<string, VerifierResult>> {
  const out = new Map<string, VerifierResult>();
  const unique = Array.from(new Set(emails.map((e) => e.trim().toLowerCase()).filter(Boolean)));
  const headers: Record<string, string> = { "Content-Type": "application/json", Accept: "application/json" };
  if (cfg.auth) headers.Authorization = "Basic " + btoa(cfg.auth);

  for (let i = 0; i < unique.length; i += VERIFIER_BATCH) {
    const chunk = unique.slice(i, i + VERIFIER_BATCH);
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), VERIFIER_TIMEOUT_MS);
    try {
      const res = await fetchFn(`${cfg.url}/api/validate/batch`, {
        method: "POST", headers, body: JSON.stringify({ emails: chunk }), signal: ctrl.signal,
      });
      if (!res.ok) { log(`verificador: HTTP ${res.status} en lote ${i / VERIFIER_BATCH + 1}`); continue; }
      const data = await res.json().catch(() => null) as { results?: VerifierResult[] } | null;
      const results = Array.isArray(data?.results) ? data!.results! : [];
      // El servicio conserva el orden; aun así se casa por el correo devuelto, y por posición si falta.
      results.forEach((r, idx) => {
        const key = String(r?.email || chunk[idx] || "").trim().toLowerCase();
        if (key && chunk.includes(key) && r && typeof r === "object") out.set(key, { ...r, email: key });
      });
    } catch (e) {
      log(`verificador: sin respuesta en lote ${i / VERIFIER_BATCH + 1}: ${(e as Error)?.message || e}`);
    } finally { clearTimeout(timer); }
  }
  return out;
}
