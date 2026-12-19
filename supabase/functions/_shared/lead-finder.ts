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
export const BUSINESS_TYPES = ["agency", "software_saas", "it_services", "consulting", "staffing_recruiting", "manufacturer"] as const;

export const INDUSTRY_ES: Record<string, string> = {
  "Agriculture & Mining": "Agricultura y minería", "Business Services": "Servicios a empresas", "Computers & Electronics": "Informática y electrónica",
  "Consumer Services": "Servicios al consumidor", Education: "Educación", "Energy & Utilities": "Energía y suministros", "Financial Services": "Servicios financieros",
  Government: "Administración pública", "Healthcare, Pharmaceuticals, & Biotech": "Salud, farmacia y biotecnología", Manufacturing: "Industria y fabricación",
  "Media & Entertainment": "Medios y entretenimiento", "Non-Profit": "Sin ánimo de lucro", Other: "Otros", "Real Estate & Construction": "Inmobiliaria y construcción",
  Retail: "Comercio minorista", "Software & Internet": "Software e internet", Telecommunications: "Telecomunicaciones", "Transportation & Storage": "Transporte y logística",
  "Travel, Recreation, and Leisure": "Viajes, ocio y turismo", "Wholesale & Distribution": "Mayoristas y distribución",
};
export const DEPT_ES: Record<string, string> = {
  Engineering: "Ingeniería", "Finance & Administration": "Finanzas y administración", "Human Resources": "Recursos humanos", "IT & IS": "Informática (IT)",
  Marketing: "Marketing", Operations: "Operaciones", Sales: "Ventas", Support: "Soporte", Other: "Otros",
};
export const LEVEL_ES: Record<string, string> = {
  "C-Level": "Dirección general (C-Level)", "VP-Level": "Vicepresidencia", "Director-Level": "Director", "Manager-Level": "Mánager", Owner: "Propietario",
  Partner: "Socio", Senior: "Senior", Staff: "Empleado", "Entry level": "Júnior",
};
export const SIZE_ES: Record<string, string> = {
  "0 - 25": "1 a 25", "25 - 100": "25 a 100", "100 - 250": "100 a 250", "250 - 1000": "250 a 1.000", "1K - 10K": "1.000 a 10.000",
  "10K - 50K": "10.000 a 50.000", "50K - 100K": "50.000 a 100.000", "> 100K": "Más de 100.000",
};
export const BUSINESS_ES: Record<string, string> = {
  agency: "Agencia (marketing / creativa)", software_saas: "Software / SaaS", it_services: "Servicios IT", consulting: "Consultoría",
  staffing_recruiting: "Selección de personal", manufacturer: "Fabricante",
};
export const COUNTRIES: [string, string][] = [
  ["España", "Spain"], ["Portugal", "Portugal"], ["Francia", "France"], ["Italia", "Italy"], ["Alemania", "Germany"], ["Reino Unido", "United Kingdom"],
  ["Irlanda", "Ireland"], ["Países Bajos", "Netherlands"], ["Bélgica", "Belgium"], ["Suiza", "Switzerland"], ["Austria", "Austria"], ["Suecia", "Sweden"],
  ["Polonia", "Poland"], ["Estados Unidos", "United States"], ["Canadá", "Canada"], ["México", "Mexico"], ["Colombia", "Colombia"], ["Argentina", "Argentina"],
  ["Chile", "Chile"], ["Perú", "Peru"], ["Brasil", "Brazil"],
];
export const COUNTRY_ES: Record<string, string> = Object.fromEntries(COUNTRIES.map(([es, en]) => [en, es]));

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
  businessTypes?: string[];
  /** Pestaña «Empresas»: un solo contacto por empresa. */
  onePerCompany?: boolean;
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
  const businessTypes = cleanList(r.businessTypes, BUSINESS_TYPES); if (businessTypes.length) f.businessTypes = businessTypes;
  if (r.onePerCompany === true) f.onePerCompany = true;
  return f;
}

/** ¿Hay algún filtro de verdad? (el modo «Empresas» solo no cuenta). */
export function hasAnyFilter(f: FinderFilters): boolean {
  return Object.keys(f).some((k) => k !== "onePerCompany");
}

/** Los filtros en el formato de Instantly (POST /supersearch-enrichment/preview-leads-from-supersearch). */
export function toSearchFilters(f: FinderFilters, excludeCompanies: string[] = []): Record<string, unknown> {
  const s: Record<string, unknown> = {};
  if (f.titles?.length) s.title = { include: f.titles };
  if (f.locations?.length) s.locations = { include: f.locations };
  if (f.industries?.length) s.industry = { include: f.industries };
  if (f.departments?.length) s.department = f.departments;
  if (f.levels?.length) s.level = f.levels;
  if (f.sizes?.length) s.employeeCount = f.sizes;
  if (f.companies?.length || excludeCompanies.length) {
    s.company_name = {
      ...(f.companies?.length ? { include: f.companies } : {}),
      ...(excludeCompanies.length ? { exclude: excludeCompanies } : {}),
    };
  }
  if (f.keywords) s.keyword_filter = { include: f.keywords };
  if (f.businessTypes?.length) s.businessType = { include: f.businessTypes };
  if (f.onePerCompany) s.show_one_lead_per_company = true;
  return s;
}

/** Título corto de una búsqueda («CEO, Fundador · España · Software e internet»). */
export function describeFilters(f: FinderFilters): string {
  const parts: string[] = [];
  if (f.titles?.length) parts.push(f.titles.slice(0, 2).join(", ") + (f.titles.length > 2 ? "…" : ""));
  else if (f.levels?.length) parts.push(f.levels.slice(0, 2).map((v) => LEVEL_ES[v] || v).join(", "));
  else if (f.departments?.length) parts.push(f.departments.slice(0, 2).map((v) => DEPT_ES[v] || v).join(", "));
  if (f.companies?.length) parts.push(f.companies.slice(0, 2).join(", "));
  if (f.locations?.length) parts.push(f.locations.slice(0, 2).map((l) => l.city || COUNTRY_ES[l.country || ""] || l.country).join(", "));
  if (f.industries?.length) parts.push(f.industries.slice(0, 1).map((v) => INDUSTRY_ES[v] || v).join(""));
  else if (f.businessTypes?.length) parts.push(BUSINESS_ES[f.businessTypes[0]] || f.businessTypes[0]);
  if (f.sizes?.length) parts.push(`${SIZE_ES[f.sizes[0]] || f.sizes[0]} empleados`);
  if (f.keywords) parts.push(`«${f.keywords}»`);
  return parts.join(" · ") || "Búsqueda";
}

/** Instrucciones para la IA que convierte una frase en filtros (respuesta en JSON). */
export function aiSystemPrompt(): string {
  return [
    "Conviertes la descripción de un público objetivo B2B en filtros de búsqueda de contactos.",
    "Responde SOLO con un objeto JSON. Claves opcionales:",
    "titles: array de cargos (máx 6). Incluye la forma en español y en inglés si el mercado lo pide (p. ej. \"Director de Compras\", \"Procurement Manager\").",
    "countries: array de países en inglés (p. ej. \"Spain\"). cities: array de ciudades.",
    `industries: subconjunto exacto de ${JSON.stringify(INDUSTRIES)}.`,
    `levels: subconjunto exacto de ${JSON.stringify(LEVELS)}.`,
    `departments: subconjunto exacto de ${JSON.stringify(DEPARTMENTS)}.`,
    `sizes: subconjunto exacto de ${JSON.stringify(SIZES)} (número de empleados).`,
    `businessTypes: subconjunto exacto de ${JSON.stringify(BUSINESS_TYPES)}.`,
    "companies: array de nombres de empresas concretas, solo si se nombran.",
    "keywords: texto corto (máx 4 palabras) con el producto o nicho si no encaja en lo anterior.",
    "Usa los MÍNIMOS filtros: casi siempre basta con titles + países/ciudades + (como mucho) una industria.",
    "Si pones titles, NO pongas levels ni departments. Usa keywords solo si el nicho no cabe en industries ni businessTypes.",
    "No inventes datos que no se pidan. Si no se menciona país, no pongas país.",
  ].join("\n");
}

/** Lo que devuelve la IA → filtros válidos (lo que no encaje en las listas se descarta). */
export function aiToFilters(raw: unknown): FinderFilters {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const countries = Array.isArray(r.countries) ? (r.countries as unknown[]).filter((x): x is string => typeof x === "string" && !!x.trim()) : [];
  const cities = Array.isArray(r.cities) ? (r.cities as unknown[]).filter((x): x is string => typeof x === "string" && !!x.trim()) : [];
  const locations: FinderLocation[] = cities.length
    ? cities.map((c) => (countries.length === 1 ? { city: c, country: countries[0] } : { city: c }))
    : countries.map((c) => ({ country: c }));
  const f = cleanFilters({ ...r, locations });
  // Con cargos, nivel y departamento sobran y solo quitan resultados.
  if (f.titles?.length) { delete f.levels; delete f.departments; }
  return f;
}

/** Versiones cada vez más amplias de una búsqueda de la IA, por si la primera no encuentra nada. */
export function relaxSteps(f: FinderFilters): FinderFilters[] {
  const out: FinderFilters[] = [f];
  let cur: FinderFilters = { ...f };
  for (const k of ["keywords", "businessTypes", "sizes", "industries", "companies"] as const) {
    if (cur[k] === undefined) continue;
    cur = { ...cur };
    delete cur[k];
    if (hasAnyFilter(cur)) out.push(cur);
  }
  return out;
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

/** Sugerencias al abrir el buscador (17-12-2026): unas pocas búsquedas fijas que se guardan en caché
 *  24 h, así abrir la pestaña no gasta llamadas a Instantly ni búsquedas del cliente. */
export const DISCOVER_PRESETS: { label: string; filters: FinderFilters }[] = [
  { label: "CEOs en España", filters: { titles: ["CEO"], locations: [{ country: "Spain" }] } },
  { label: "Fundadores en España", filters: { titles: ["Founder", "Fundador"], locations: [{ country: "Spain" }] } },
  { label: "Directores comerciales en España", filters: { titles: ["Director Comercial", "Sales Director"], locations: [{ country: "Spain" }] } },
  { label: "Gerentes en España", filters: { titles: ["Gerente"], locations: [{ country: "Spain" }] } },
  { label: "Directores de marketing en España", filters: { titles: ["Director de Marketing", "Marketing Director"], locations: [{ country: "Spain" }] } },
  { label: "Dueños de pequeñas empresas en España", filters: { levels: ["Owner"], sizes: ["0 - 25"], locations: [{ country: "Spain" }] } },
  { label: "CEOs de software en España", filters: { titles: ["CEO"], industries: ["Software & Internet"], locations: [{ country: "Spain" }] } },
  { label: "Directores generales de industria en España", filters: { titles: ["Director General"], industries: ["Manufacturing"], locations: [{ country: "Spain" }] } },
  { label: "Directores de compras en fabricantes", filters: { titles: ["Director de Compras", "Procurement Manager"], businessTypes: ["manufacturer"], locations: [{ country: "Spain" }] } },
  { label: "Responsables de logística en España", filters: { titles: ["Director de Logística", "Supply Chain Manager"], locations: [{ country: "Spain" }] } },
  { label: "Fundadores de agencias de marketing", filters: { titles: ["Founder", "CEO"], businessTypes: ["agency"], locations: [{ country: "Spain" }] } },
  { label: "Directores de RR. HH. en empresas medianas", filters: { departments: ["Human Resources"], levels: ["Director-Level"], sizes: ["100 - 250", "250 - 1000"], locations: [{ country: "Spain" }] } },
];

/** Mezcla para que cada vez se vean en otro orden. */
export function shuffled<T>(list: T[], rnd: () => number = Math.random): T[] {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

/** Paso de página (17-12-2026). Instantly enseña 50 contactos por búsqueda y no tiene páginas: la
 *  tanda N repite la búsqueda quitando las empresas que ya salieron en las tandas anteriores. */
export const PAGE_SIZE = 25;
export const BATCH_SIZE = 50;
export const MAX_BATCHES = 10;

/** Empresas de una tanda (en el formato de Instantly), sin repetir y sin vacías. */
export function batchCompanies(raw: Any): string[] {
  const list: Any[] = Array.isArray(raw?.leads) ? raw.leads : [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const l of list) {
    const c = String(l?.companyName || "").trim().slice(0, 120);
    if (c && !seen.has(c.toLowerCase())) { seen.add(c.toLowerCase()); out.push(c); }
  }
  return out;
}

/** Páginas que se pueden enseñar con lo cargado: `batches[i]` = contactos de la tanda i. */
export function pageCount(total: number, batches: number[], hasMore: boolean): number {
  const loaded = batches.reduce((a, n) => a + n, 0);
  const cap = MAX_BATCHES * BATCH_SIZE;
  const reachable = hasMore ? Math.min(total, cap) : loaded;
  return Math.max(1, Math.ceil(Math.min(reachable, total || loaded) / PAGE_SIZE));
}

/** Página (desde 1) → tanda y posición dentro de ella. */
export function pageToBatch(page: number): { batch: number; offset: number } {
  const start = (Math.max(1, Math.floor(page)) - 1) * PAGE_SIZE;
  return { batch: Math.floor(start / BATCH_SIZE), offset: start % BATCH_SIZE };
}

/* ── Guardar leads (19-12-2026): 1 Funny Coin cada uno, para campañas de LinkedIn ─────────── */

export type SavePick = { i: number; name: string; company: string };
export type SaveRow = {
  i: number; public_identifier: string; linkedin_url: string; full_name: string | null; first_name: string | null; last_name: string | null;
  title: string | null; company_name: string | null; company_domain: string | null; location: string | null;
};

const norm = (s: unknown) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const clip = (s: unknown, n: number) => { const v = String(s ?? "").replace(/\s+/g, " ").trim(); return v ? v.slice(0, n) : null; };

/** Qué leads de la tanda se guardan: el navegador manda la posición y el nombre/empresa que vio (sin LinkedIn);
 *  el servidor rehace la tanda y solo acepta los que siguen en su sitio, visibles y con perfil de LinkedIn.
 *  `publicId` es publicIdFromUrl (se pasa para que este módulo siga sin depender de nada). */
export function rowsToSave(leads: FinderLead[], picks: SavePick[], publicId: (u: string) => string | null): { rows: SaveRow[]; skipped: number } {
  const rows: SaveRow[] = [];
  const seen = new Set<string>();
  let skipped = 0;
  for (const p of (Array.isArray(picks) ? picks : []).slice(0, 50)) {
    const l = Number.isInteger(p?.i) && p.i >= 0 && p.i < leads.length ? leads[p.i] : null;
    if (!l || l.hidden || !l.linkedin || norm(l.name) !== norm(p?.name) || norm(l.company) !== norm(p?.company)) { skipped++; continue; }
    const pid = publicId(l.linkedin);
    if (!pid || seen.has(pid)) { skipped++; continue; }
    seen.add(pid);
    const parts = l.name.split(" ").filter(Boolean);
    rows.push({
      i: p.i, public_identifier: pid, linkedin_url: `https://www.linkedin.com/in/${encodeURIComponent(pid)}/`,
      full_name: clip(l.name, 160), first_name: clip(parts[0], 80), last_name: clip(parts.slice(1).join(" "), 120),
      title: clip(l.title, 200), company_name: clip(l.company, 160), company_domain: clip(l.company_domain, 120), location: clip(l.location, 160),
    });
  }
  return { rows, skipped };
}
