// De «directores de marketing de empresas de 11 a 200 personas en España» a la búsqueda de personas de Apollo que se manda
// a procesar (28-12-2026). Funny da los filtros; aquí se validan y se monta el enlace con el mismo formato de los que ya
// han funcionado. Puro: lo usan la función funny-ai y las pruebas.
import { COUNTRIES } from "./lead-finder.ts";
import { LEADS_MAX, LEADS_MIN } from "./credits.ts";

/** Tramos de empleados de Apollo. Sólo éstos: con un tramo inventado (51-200) el proveedor devolvió el pedido. */
export const TRAMOS: [number, number | null][] = [[1, 10], [11, 20], [21, 50], [51, 100], [101, 200], [201, 500], [501, 1000], [1001, 2000], [2001, 5000], [5001, 10000], [10001, null]];
export const NIVELES: Record<string, string> = {
  dueño: "owner", fundador: "founder", direccion_general: "c_suite", socio: "partner", vicepresidente: "vp", responsable_area: "head", director: "director", manager: "manager", senior: "senior",
};

export type BusquedaApollo = { url: string; cantidad: number; nombre: string; filtros: { k: string; v: string[] }[] };

const limpia = (v: unknown, max: number, largo = 80): string[] => {
  const out: string[] = [];
  for (const x of Array.isArray(v) ? v : typeof v === "string" && v ? v.split(",") : []) {
    const s = String(x ?? "").replace(/[\u0000-\u001f<>]/g, " ").replace(/\s+/g, " ").trim().slice(0, largo);
    if (s && !out.some((o) => o.toLowerCase() === s.toLowerCase())) out.push(s);
    if (out.length >= max) break;
  }
  return out;
};
const sinAcentos = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
const PAIS = new Map<string, string>([...COUNTRIES.map(([es, en]) => [sinAcentos(es), en] as [string, string]), ["ee. uu.", "United States"], ["estados unidos de america", "United States"], ["uk", "United Kingdom"], ["inglaterra", "United Kingdom"], ["holanda", "Netherlands"]]);
/** «Barcelona, España» → «Barcelona, Spain». */
export const lugarApollo = (s: string) => s.split(",").map((p) => PAIS.get(sinAcentos(p)) || p.trim()).filter(Boolean).join(", ");

/** Los tramos de «de 11 a 200 personas». «Más de 50» no coge el de 21 a 50 sólo por rozarlo. */
export function tramosDe(min: unknown, max: unknown): [number, number | null][] {
  const a = Number(min) > 0 ? Math.round(Number(min)) : 0, b = Number(max) > 0 ? Math.round(Number(max)) : 0;
  if (!a && !b) return [];
  const dentro = TRAMOS.filter(([x, y]) => (y === null || y > a) && (!b || x < b));
  return dentro.length ? dentro : TRAMOS.filter(([x, y]) => (y === null || y >= a) && (!b || x <= b)).slice(0, 1);
}

/** El proveedor entrega de mil en mil. */
export const milesDe = (n: unknown) => Math.min(LEADS_MAX, Math.max(LEADS_MIN, Math.ceil((Number(n) || LEADS_MIN) / 1000) * 1000));

/** Filtros de Funny → búsqueda lista para pedir, o qué falta. */
export function busquedaApollo(a: Record<string, unknown>): BusquedaApollo | { error: string } {
  const cargos = limpia(a.cargos, 25), noCargos = limpia(a.excluir_cargos, 15);
  const niveles = limpia(a.niveles, 9).filter((n) => NIVELES[n]);
  const lugares = limpia(a.ubicaciones, 10).map(lugarApollo);
  const claves = limpia(a.sectores, 20), noClaves = limpia(a.excluir_sectores, 15);
  const tramos = tramosDe(a.empleados_min, a.empleados_max);
  if (!cargos.length && !niveles.length) return { error: "Faltan los cargos: di a qué personas quiere llegar (p. ej. CEO, director de marketing), en español y en inglés." };
  if (!lugares.length) return { error: "Falta dónde: al menos un país o ciudad." };
  const nombre = String(a.nombre || "").replace(/[^\p{L}\p{N} _()-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 45).trim() || "Leads de Funny";
  const q: [string, string][] = [["page", "1"], ["contactEmailStatusV2[]", "verified"]];
  for (const x of cargos) q.push(["personTitles[]", x]);
  for (const x of noCargos) q.push(["personNotTitles[]", x]);
  for (const x of niveles) q.push(["personSeniorities[]", NIVELES[x]]);
  for (const x of lugares) q.push(["personLocations[]", x]);
  for (const [x, y] of tramos) q.push(["organizationNumEmployeesRanges[]", y === null ? `${x}` : `${x},${y}`]);
  for (const x of claves) q.push(["qOrganizationKeywordTags[]", x]);
  if (claves.length) q.push(["includedOrganizationKeywordFields[]", "tags"], ["includedOrganizationKeywordFields[]", "name"]);
  for (const x of noClaves) q.push(["qNotOrganizationKeywordTags[]", x]);
  if (noClaves.length) q.push(["excludedOrganizationKeywordFields[]", "tags"], ["excludedOrganizationKeywordFields[]", "name"]);
  const url = `https://app.apollo.io/#/people?${q.map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&")}`;
  if (url.length > 3900) return { error: "Son demasiados filtros a la vez: deja los más importantes." };
  const primero = tramos[0], ultimo = tramos[tramos.length - 1];
  const filtros = [
    { k: "Cargos", v: cargos }, { k: "Nivel", v: niveles.map((n) => n.replace(/_/g, " ")) }, { k: "Dónde", v: lugares }, { k: "Sector", v: claves },
    { k: "Empleados", v: tramos.length ? [ultimo[1] === null ? `${primero[0]} o más` : `De ${primero[0]} a ${ultimo[1]}`] : [] },
    { k: "Sin", v: [...noCargos, ...noClaves] },
  ].filter((f) => f.v.length);
  return { url, cantidad: milesDe(a.cantidad), nombre, filtros };
}
