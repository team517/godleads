// Variables en las plantillas de respuesta de la Unibox (30-12-2026): {{first_name}}, {{company_name}}…
// Se rellenan con los datos del lead al que se responde, con la MISMA función que usan las campañas
// (replaceVariables), así que sinónimos, respaldos («Hola ,» → «Hola,») y limpieza son idénticos.
import { fallbackFor, replaceVariables, variablesUsed } from "@/lib/personalize";

/** Las variables que se ofrecen en el editor (las que más traen las listas de leads). */
export const REPLY_VARS: { key: string; label: string }[] = [
  { key: "first_name", label: "Nombre" },
  { key: "last_name", label: "Apellido" },
  { key: "company_name", label: "Empresa" },
  { key: "title", label: "Cargo" },
  { key: "industry", label: "Sector" },
  { key: "city", label: "Ciudad" },
  { key: "country", label: "País" },
  { key: "website", label: "Web" },
];

export const varToken = (key: string) => `{{${key}}}`;

export function hasReplyVars(text: string): boolean {
  return variablesUsed(text || "").length > 0;
}

/** Quita el «Nombre Apellido» de un remitente tipo "Juan Pérez" o "Pérez, Juan". */
function splitName(fromName: string): { first: string; last: string } {
  const clean = String(fromName || "").replace(/["<>]/g, "").replace(/\S+@\S+/g, "").trim();
  if (!clean) return { first: "", last: "" };
  if (clean.includes(",")) {
    const [last, first] = clean.split(",").map((s) => s.trim());
    return { first: (first || "").split(/\s+/)[0] || "", last: last || "" };
  }
  const parts = clean.split(/\s+/);
  return { first: parts[0] || "", last: parts.slice(1).join(" ") };
}

/**
 * Los datos de la persona a la que se responde: los campos del lead (si está en alguna lista) y, si
 * falta el nombre, el del remitente del correo. El email siempre va.
 */
export function contactFields(leadFields: Record<string, unknown> | null | undefined, email: string, fromName?: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(leadFields || {})) {
    if (v == null || typeof v === "object") continue;
    out[k] = String(v);
  }
  if (email && !out.email) out.email = email;
  const n = splitName(fromName || "");
  if (!String(out.first_name || out.firstName || out.nombre || "").trim() && n.first) out.first_name = n.first;
  if (!String(out.last_name || out.lastName || "").trim() && n.last) out.last_name = n.last;
  // Sin empresa en el lead no se inventa (el dominio no es el nombre): replaceVariables la quita o
  // usa su respaldo, igual que en las campañas.
  return out;
}

/** Rellena las {{variables}} de un texto con los datos del contacto. Sin variables, lo deja igual. */
export function fillReplyVars(text: string, fields: Record<string, string>): string {
  if (!text || !hasReplyVars(text)) return text;
  return replaceVariables(text, fields);
}

/** Valor que tendrá una variable para este contacto ("" si no hay dato). */
export function varPreview(key: string, fields: Record<string, string>): string {
  const v = replaceVariables(`«${varToken(key)}»`, fields, "es").slice(1, -1).trim();
  const fb = fallbackFor(key, "es");
  return fb && v === fb.trim() ? "" : v;
}
