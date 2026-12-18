// Datos de un contacto que vienen en las columnas del CSV (custom_fields): ubicación, LinkedIn,
// teléfono y sector. Las claves se comparan sin mayúsculas ni espacios de más.

type Fields = Record<string, unknown> | null | undefined;

function pickAny(fields: Fields, keys: string[]): string {
  if (!fields) return "";
  const lower = new Map(Object.entries(fields).map(([k, v]) => [k.trim().toLowerCase(), v]));
  for (const k of keys) {
    const v = lower.get(k);
    if (typeof v === "string" && v.trim()) return v.trim();
    if (typeof v === "number") return String(v);
  }
  return "";
}

export const LOCATION_KEYS = ["location", "ubicación", "ubicacion", "localización", "localizacion"];
export const CITY_KEYS = ["city", "ciudad", "person city", "localidad", "municipio"];
export const STATE_KEYS = ["state", "provincia", "region", "región", "person state"];
export const COUNTRY_KEYS = ["country", "país", "pais", "person country"];
export const LINKEDIN_KEYS = ["linkedin", "linkedin_url", "linkedin url", "person linkedin url", "linkedin profile", "perfil linkedin", "linkedin_profile", "li_url"];
export const PHONE_KEYS = ["phone", "teléfono", "telefono", "mobile", "móvil", "movil", "phone_number", "phone number", "mobile phone", "work direct phone", "corporate phone", "tel"];
export const SECTOR_KEYS = ["industry", "sector", "industria"];

/** «Madrid, España»: la ubicación si viene entera; si no, ciudad (o provincia) + país. */
export function locationOf(lead: { custom_fields?: Fields }): string {
  const f = lead.custom_fields;
  const whole = pickAny(f, LOCATION_KEYS);
  if (whole) return whole;
  const place = pickAny(f, CITY_KEYS) || pickAny(f, STATE_KEYS);
  const country = pickAny(f, COUNTRY_KEYS);
  return [place, country].filter(Boolean).join(", ");
}

/** URL completa del perfil de LinkedIn (con https://) o "". */
export function linkedinOf(lead: { custom_fields?: Fields }): string {
  const raw = pickAny(lead.custom_fields, LINKEDIN_KEYS);
  if (!raw || !/linkedin\.com\//i.test(raw)) return "";
  return /^https?:\/\//i.test(raw) ? raw : `https://${raw.replace(/^\/+/, "")}`;
}

/** «linkedin.com/in/ana-perez» (lo que se ve en la tabla). */
export function shortLinkedin(url: string): string {
  return url.replace(/^https?:\/\/(www\.|[a-z]{2}\.)?/i, "").replace(/\/+$/, "").replace(/\?.*$/, "");
}

export function phoneOf(lead: { custom_fields?: Fields }): string {
  return pickAny(lead.custom_fields, PHONE_KEYS);
}

export function sectorOf(lead: { custom_fields?: Fields }): string {
  return pickAny(lead.custom_fields, SECTOR_KEYS);
}

/** Estado del contacto (leads.status) → etiqueta, orden (mejor = más alto) y colores del diseño. */
export const LEAD_STATUS: Record<string, { label: string; rank: number; fg: string; bg: string }> = {
  replied: { label: "Respondió", rank: 6, fg: "#0C7A4B", bg: "#E7F6EE" },
  active: { label: "En campaña", rank: 5, fg: "#1D33FD", bg: "#EEF0FF" },
  completed: { label: "Secuencia terminada", rank: 4, fg: "#3F3F46", bg: "#F1F1F3" },
  new: { label: "Sin contactar", rank: 3, fg: "#52525B", bg: "#F4F4F5" },
  skipped: { label: "Omitido", rank: 2, fg: "#52525B", bg: "#F4F4F5" },
  failed: { label: "Fallo de envío", rank: 2, fg: "#B45309", bg: "#FEF3C7" },
  unsubscribed: { label: "Baja", rank: 1, fg: "#B45309", bg: "#FEF3C7" },
  bounced: { label: "Rebotado", rank: 0, fg: "#B91C1C", bg: "#FEE2E2" },
};

export function leadStatusMeta(status: string | null | undefined) {
  return LEAD_STATUS[(status || "new").toLowerCase()] || LEAD_STATUS.new;
}
