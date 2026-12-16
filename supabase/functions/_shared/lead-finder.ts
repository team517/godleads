// Buscador de contactos (16-12-2026): filtros propios → search_filters de Instantly SuperSearch,
// y lo que se devuelve al navegador. Módulo puro (sin Deno) para poder probarlo con vitest.

export const INDUSTRIES = [
  "Agriculture & Mining", "Business Services", "Computers & Electronics", "Consumer Services", "Education",
  "Energy & Utilities", "Financial Services", "Government", "Healthcare, Pharmaceuticals, & Biotech", "Manufacturing",
  "Media & Entertainment", "Non-Profit", "Other", "Real Estate & Construction", "Retail", "Software & Internet",
  "Telecommunications", "Transportation & Storage", "Travel, Recreation, and Leisure", "Wholesale & Distribution",
] as const;
export const DEPARTMENTS = ["Engineering", "Finance & Administration", "Human Resources", "IT & IS", "Marketing", "Operations", "Sales", "Support", "Other"] as const;
export const LEVELS = ["C-Level", "VP-Level", "Director-Level", "Manager-Level", "Owner", "Partner", "Senior", "Staff", "Entry level"] as const;
export const SIZES = ["0 - 25", "25 - 100", "100 - 250", "250 - 1000", "1K - 10K", "10K - 50K", "50K - 100K", "> 100K"] as const;

export type FinderLocation = { city?: string; country?: string };
export type FinderFilters = {
  titles?: string[];
  locations?: FinderLocation[];
  industries?: string[];
  departments?: string[];
  levels?: string[];
  sizes?: string[];
  companies?: string[];
  keywords?: string;
};

const MAX_ITEMS = 10;
const MAX_LEN = 80;

function cleanList(v: unknown, allowed?: readonly string[]): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const x of v) {
    if (typeof x !== "string") continue;
    const s = x.replace(/\s+/g, " ").trim().slice(0, MAX_LEN);
    if (!s || out.includes(s)) continue;
    if (allowed && !allowed.includes(s)) continue;
    out.push(s);
    if (out.length >= MAX_ITEMS) break;
  }
  return out;
}

/** Valida y normaliza lo que manda el navegador (nada de campos extra, listas cortas). */
export function cleanFilters(raw: unknown): FinderFilters {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const locations: FinderLocation[] = [];
  if (Array.isArray(r.locations)) {
    for (const l of r.locations as unknown[]) {
      if (!l || typeof l !== "object") continue;
      const city = typeof (l as FinderLocation).city === "string" ? (l as FinderLocation).city!.trim().slice(0, MAX_LEN) : "";
      const country = typeof (l as FinderLocation).country === "string" ? (l as FinderLocation).country!.trim().slice(0, MAX_LEN) : "";
      if (!city && !country) continue;
      const loc: FinderLocation = {};
      if (city) loc.city = city;
      if (country) loc.country = country;
      if (!locations.some((x) => x.city === loc.city && x.country === loc.country)) locations.push(loc);
      if (locations.length >= MAX_ITEMS) break;
    }
  }
  const keywords = typeof r.keywords === "string" ? r.keywords.replace(/\s+/g, " ").trim().slice(0, 100) : "";
  const f: FinderFilters = {};
  const titles = cleanList(r.titles); if (titles.length) f.titles = titles;
  if (locations.length) f.locations = locations;
  const industries = cleanList(r.industries, INDUSTRIES); if (industries.length) f.industries = industries;
  const departments = cleanList(r.departments, DEPARTMENTS); if (departments.length) f.departments = departments;
  const levels = cleanList(r.levels, LEVELS); if (levels.length) f.levels = levels;
  const sizes = cleanList(r.sizes, SIZES); if (sizes.length) f.sizes = sizes;
  const companies = cleanList(r.companies); if (companies.length) f.companies = companies;
  if (keywords) f.keywords = keywords;
  return f;
}

export function hasAnyFilter(f: FinderFilters): boolean {
  return Object.keys(f).length > 0;
}

/** Los filtros en el formato de Instantly (POST /supersearch-enrichment/preview-leads-from-supersearch). */
export function toSearchFilters(f: FinderFilters): Record<string, unknown> {
  const s: Record<string, unknown> = {};
  if (f.titles?.length) s.title = { include: f.titles };
  if (f.locations?.length) s.locations = { include: f.locations };
  if (f.industries?.length) s.industry = { include: f.industries };
  if (f.departments?.length) s.department = f.departments;
  if (f.levels?.length) s.level = f.levels;
  if (f.sizes?.length) s.employeeCount = f.sizes;
  if (f.companies?.length) s.company_name = { include: f.companies };
  if (f.keywords) s.keyword_filter = { include: f.keywords };
  return s;
}

/** Clave estable para la caché: mismo filtro escrito en otro orden = misma búsqueda. */
export function canonicalFilters(f: FinderFilters): string {
  const sortObj = (v: unknown): unknown => {
    if (Array.isArray(v)) return v.map(sortObj).map((x) => JSON.stringify(x)).sort().map((x) => JSON.parse(x));
    if (v && typeof v === "object") return Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, sortObj((v as Record<string, unknown>)[k])]));
    return typeof v === "string" ? v.toLowerCase() : v;
  };
  return JSON.stringify(sortObj(f));
}

export type FinderLead = {
  name: string;
  title: string;
  location: string;
  company: string;
  company_logo: string | null;
  company_domain: string | null;
  linkedin: string | null;
  has_linkedin: boolean;
  hidden: boolean;
};

// deno-lint-ignore no-explicit-any
type Any = any;

/** Lo que se manda al navegador. A quien no es admin no le llega la URL de LinkedIn (es lo que
 *  más vale para copiar la lista fuera): solo si la tiene. Nunca hay correos (Instantly no los da). */
export function toFinderLeads(raw: Any, revealLinkedIn: boolean): FinderLead[] {
  const list: Any[] = Array.isArray(raw?.leads) ? raw.leads : [];
  return list.slice(0, 50).map((l) => {
    const name = String(l?.fullName || [l?.firstName, l?.lastName].filter(Boolean).join(" ") || "").trim();
    const li = typeof l?.linkedIn === "string" && l.linkedIn.trim() ? l.linkedIn.trim() : null;
    const dom = typeof l?.companyDomain === "string" ? l.companyDomain.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0] : "";
    const logo = typeof l?.companyLogo === "string" && /^https:\/\//i.test(l.companyLogo) ? l.companyLogo : null;
    return {
      name: name || "Nombre oculto",
      title: String(l?.jobTitle || "").trim(),
      location: String(l?.location || "").trim(),
      company: String(l?.companyName || "").trim(),
      company_logo: logo,
      company_domain: dom && dom.includes(".") ? dom : null,
      linkedin: revealLinkedIn && li ? (/^https?:\/\//i.test(li) ? li : `https://${li}`) : null,
      has_linkedin: !!li,
      hidden: !!l?.identityHidden,
    };
  });
}

/** Límite de búsquedas por cuenta (anti-copia masiva). Los admins tienen más margen. */
export function searchLimits(isAdmin: boolean): { perHour: number; perDay: number } {
  return isAdmin ? { perHour: 200, perDay: 1000 } : { perHour: 30, perDay: 150 };
}
