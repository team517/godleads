// Empresa y puntuación de un contacto (15-12-2026).
//
// Logo: sale del dominio del correo (todo lead tiene email). Los dominios de correo
// personal (gmail, hotmail…) no tienen logo de empresa: iniciales.
// Score 0–100 a partir de lo que ya sabemos del lead: verificación, datos que trae y
// lo que ha pasado con él en nuestras campañas (envíos, aperturas, respuestas, rebotes).

export type LeadActivity = {
  lead_id: string;
  sent: number;
  opened: number;
  replied: number;
  bounced: number;
  failed: number;
  campaigns: number;
  unsubscribed: boolean;
  last_sent_at: string | null;
  last_opened_at: string | null;
  last_replied_at: string | null;
  last_bounced_at: string | null;
  last_subject?: string | null;
  last_snippet?: string | null;
  campaign_names?: string[] | null;
};

export const EMPTY_ACTIVITY: Omit<LeadActivity, "lead_id"> = {
  sent: 0, opened: 0, replied: 0, bounced: 0, failed: 0, campaigns: 0, unsubscribed: false,
  last_sent_at: null, last_opened_at: null, last_replied_at: null, last_bounced_at: null,
};

export const FREEMAIL = new Set([
  "gmail.com", "googlemail.com", "hotmail.com", "hotmail.es", "hotmail.fr", "hotmail.it", "outlook.com", "outlook.es",
  "live.com", "live.es", "msn.com", "yahoo.com", "yahoo.es", "yahoo.fr", "yahoo.co.uk", "ymail.com", "icloud.com",
  "me.com", "mac.com", "aol.com", "protonmail.com", "proton.me", "pm.me", "gmx.com", "gmx.de", "gmx.es", "mail.com",
  "zoho.com", "yandex.com", "yandex.ru", "telefonica.net", "movistar.es", "orange.es", "wanadoo.es", "terra.es", "ono.com",
]);

export function domainOf(email: string | null | undefined): string | null {
  const d = (email || "").trim().toLowerCase().split("@")[1];
  return d && d.includes(".") ? d : null;
}

export function isFreemail(domain: string | null): boolean {
  return !!domain && FREEMAIL.has(domain);
}

const COMPANY_KEYS = ["company", "empresa", "company_name", "organization", "organization_name", "organisation", "compañía", "compania", "account", "company name", "company name for emails", "nombre de la empresa"];
const TITLE_KEYS = ["title", "cargo", "job_title", "job title", "puesto", "position", "headline", "role"];
const FIRST_KEYS = ["first_name", "first name", "nombre", "firstname", "name"];
const LAST_KEYS = ["last_name", "last name", "apellido", "apellidos", "lastname"];

function pick(fields: Record<string, unknown> | null | undefined, keys: string[]): string {
  if (!fields) return "";
  const lower = new Map(Object.entries(fields).map(([k, v]) => [k.trim().toLowerCase(), v]));
  for (const k of keys) {
    const v = lower.get(k);
    if (typeof v === "string" && v.trim()) return v.trim();
  }
  return "";
}

/** Nombre del contacto: del CSV o, si no viene, de la parte local del correo («ana.perez» → «Ana Perez»). */
export function contactName(lead: { email: string; custom_fields?: Record<string, unknown> | null }): string {
  const first = pick(lead.custom_fields, FIRST_KEYS), last = pick(lead.custom_fields, LAST_KEYS);
  const full = [first, last].filter(Boolean).join(" ").trim();
  if (full) return full;
  const local = (lead.email || "").split("@")[0] || "";
  const words = local.split(/[._\-+]+/).filter((w) => w && !/^\d+$/.test(w));
  return words.map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase()).join(" ") || lead.email;
}

export function titleOf(lead: { custom_fields?: Record<string, unknown> | null }): string {
  return pick(lead.custom_fields, TITLE_KEYS);
}

/** ¿Esta clave del CSV es «la empresa»? (para no pintarla dos veces en la tabla). */
export function isCompanyKey(key: string): boolean {
  return COMPANY_KEYS.includes(key.trim().toLowerCase());
}

/** Nombre de la empresa a mostrar y dominio para el logo. */
export function companyOf(lead: { email: string; custom_fields?: Record<string, unknown> | null }): { name: string; domain: string | null; personal: boolean } {
  const domain = domainOf(lead.email);
  const personal = isFreemail(domain);
  const fromFields = pick(lead.custom_fields, COMPANY_KEYS);
  const name = fromFields || (domain && !personal ? prettyDomain(domain) : "") || (personal ? "Correo personal" : "");
  return { name, domain, personal };
}

/** «acme-corp.com» → «Acme Corp»; «mail.empresa.es» → «Empresa». */
export function prettyDomain(domain: string): string {
  const parts = domain.split(".");
  // Quita subdominios de correo y el TLD (y el segundo nivel genérico tipo .com.mx / .co.uk).
  let core = parts.length >= 3 && ["com", "co", "org", "net", "gob", "edu", "ac"].includes(parts[parts.length - 2]) ? parts[parts.length - 3] : parts[parts.length - 2] || parts[0];
  if (parts.length >= 3 && ["mail", "email", "correo", "mx", "smtp", "www"].includes(parts[0]) && core === parts[0]) core = parts[1];
  return core.split(/[-_]/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join(" ");
}

export function initialsOf(name: string): string {
  const words = name.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w));
  return words.slice(0, 2).map((w) => Array.from(w).find((ch) => /[\p{L}\p{N}]/u.test(ch) || "") || "").join("").toUpperCase() || "?";
}

/** Logo por dominio sin clave ni coste (servicio de favicons de Google; si no hay, 404 → iniciales). */
export function logoUrl(domain: string, size = 64): string {
  return `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=${size}`;
}

/** Color estable por dominio para las iniciales. */
export function hueOf(key: string): number {
  let h = 0;
  for (const ch of key) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h % 360;
}

export type ScoreLevel = "high" | "medium" | "low";
export type ScoreReason = { label: string; points: number; when?: string | null };
export type LeadScore = { score: number; level: ScoreLevel; reasons: ScoreReason[] };

export const SCORE_LEVEL: Record<ScoreLevel, { label: string; bars: number }> = {
  high: { label: "Alto", bars: 3 },
  medium: { label: "Medio", bars: 2 },
  low: { label: "Bajo", bars: 1 },
};

export function levelOf(score: number): ScoreLevel {
  return score >= 70 ? "high" : score >= 40 ? "medium" : "low";
}

/**
 * Puntuación del contacto. Parte de 40 (un lead del que no sabemos nada es «medio-bajo»).
 * Lo que más pesa es lo que ha hecho: responder sube mucho, rebotar o darse de baja hunde.
 */
export function scoreLead(
  lead: { email: string; status?: string | null; verification_status?: string | null; custom_fields?: Record<string, unknown> | null },
  act: Omit<LeadActivity, "lead_id"> = EMPTY_ACTIVITY,
): LeadScore {
  const reasons: ScoreReason[] = [];
  let s = 40;
  const add = (label: string, points: number, when?: string | null) => { if (points) { s += points; reasons.push({ label, points, when }); } };

  // Correo
  const v = lead.verification_status;
  if (v === "valid") add("Correo verificado", 15);
  else if (v === "risky") add("Correo arriesgado", -10);
  else if (v === "invalid") add("Correo inválido", -40);
  else reasons.push({ label: "Correo sin verificar", points: 0 });
  const { personal } = companyOf(lead);
  if (personal) add("Correo personal, no de empresa", -5);

  // Datos que trae
  const f = lead.custom_fields;
  if (pick(f, FIRST_KEYS) || pick(f, LAST_KEYS)) add("Tiene nombre", 5);
  if (pick(f, COMPANY_KEYS)) add("Tiene empresa", 5);
  if (pick(f, TITLE_KEYS)) add("Tiene cargo", 5);

  // Lo que ha pasado
  const replied = act.replied > 0 || lead.status === "replied";
  const bounced = act.bounced > 0 || lead.status === "bounced";
  if (act.unsubscribed) add("Se dio de baja", -60);
  if (bounced) add(`Rebotó${act.bounced > 1 ? ` (${act.bounced})` : ""}`, -50, act.last_bounced_at);
  if (replied) add(`Respondió${act.replied > 1 ? ` (${act.replied})` : ""}`, 35, act.last_replied_at);
  if (act.opened > 0) add(`Abrió ${act.opened === 1 ? "un correo" : `${act.opened} correos`}`, Math.min(10 + (act.opened - 1) * 5, 25), act.last_opened_at);
  if (act.sent > 0) {
    reasons.push({ label: `${act.sent === 1 ? "1 correo enviado" : `${act.sent} correos enviados`}${act.campaigns > 1 ? ` en ${act.campaigns} campañas` : ""}`, points: 0, when: act.last_sent_at });
    if (!replied && !bounced && act.opened === 0 && act.sent >= 3) add("Sin reacción tras varios correos", -10);
  }
  if (act.failed > 0 && !bounced) add(`${act.failed === 1 ? "Un envío falló" : `${act.failed} envíos fallaron`}`, -5);

  const score = Math.max(0, Math.min(100, s));
  return { score, level: levelOf(score), reasons };
}
