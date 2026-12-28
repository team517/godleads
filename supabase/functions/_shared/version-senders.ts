/* Qué cuentas envían cada versión (A, B, C…) de un correo (28-12-2026, petición del dueño:
 * «Carla solo puede enviar la versión A y Carol solo la versión B, sin equivocarse»).
 *
 * Cada versión puede llevar sus REMITENTES: por nombre de quien envía (Carla), por etiqueta de la
 * cuenta o por correos sueltos. La A los guarda en `campaign_steps.senders`; las demás, dentro de
 * la propia variante (`senders`; `tag_filter` es la forma antigua, una sola etiqueta).
 *
 * La regla, sin excepciones:
 *   · una cuenta que encaja en alguna versión envía SOLO esa(s) versión(es);
 *   · una cuenta que no encaja en ninguna envía las versiones que no tienen remitentes;
 *   · si no queda ninguna, esa cuenta NO envía este correo. Nunca se usa la versión de otra.
 * Sin remitentes puestos todo queda exactamente igual que siempre.
 *
 * Puro (sin red): lo usan el motor de envío, la pantalla y Funny IA, y se prueba aparte. */

export interface Remitentes {
  /** Nombre de quien envía («Carla» o «Carla Ruiz»), sin distinguir mayúsculas ni acentos. */
  names?: string[];
  tags?: string[];
  emails?: string[];
}
export interface CuentaEnvio { email?: string | null; first_name?: string | null; last_name?: string | null; tags?: string[] | null }
export interface PasoVersiones { body?: string | null; senders?: unknown; variants?: unknown; variants_off?: unknown }

export const normalNombre = (v: unknown) =>
  String(v ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim().replace(/\s+/g, " ");

const lista = (v: unknown): string[] => {
  const out: string[] = [];
  const vistos = new Set<string>();
  for (const x of Array.isArray(v) ? v : []) {
    const s = String(x ?? "").trim(), k = normalNombre(s);
    if (k && !vistos.has(k)) { vistos.add(k); out.push(s); }
  }
  return out;
};

/** Los remitentes de una versión, limpios. null = la envía cualquier cuenta. */
export function leerRemitentes(v: unknown, tagAntiguo?: unknown): Remitentes | null {
  const o = (v && typeof v === "object" && !Array.isArray(v) ? v : {}) as Record<string, unknown>;
  const names = lista(o.names), emails = lista(o.emails), tags = lista([...(Array.isArray(o.tags) ? o.tags : []), ...(tagAntiguo ? [tagAntiguo] : [])]);
  if (!names.length && !tags.length && !emails.length) return null;
  return { ...(names.length ? { names } : {}), ...(tags.length ? { tags } : {}), ...(emails.length ? { emails } : {}) };
}

export function cuentaEncaja(r: Remitentes, c: CuentaEnvio): boolean {
  const correo = normalNombre(c.email);
  if ((r.emails || []).some((e) => normalNombre(e) === correo)) return true;
  const nombre = normalNombre(c.first_name), completo = normalNombre(`${c.first_name ?? ""} ${c.last_name ?? ""}`);
  if (nombre && (r.names || []).some((n) => { const k = normalNombre(n); return k === nombre || k === completo; })) return true;
  const suyas = new Set((c.tags || []).map(normalNombre));
  return (r.tags || []).some((t) => suyas.has(normalNombre(t)));
}

const variantesDe = (paso: PasoVersiones): Record<string, unknown>[] => (Array.isArray(paso?.variants) ? paso.variants : []).map((v) => (v || {}) as Record<string, unknown>);

/** Remitentes de cada versión que se envía, en el orden del motor: [A, ...variantes encendidas]. */
export const remitentesDePaso = (paso: PasoVersiones): (Remitentes | null)[] =>
  [leerRemitentes(paso?.senders), ...variantesDe(paso).map((v) => leerRemitentes(v.senders, v.tag_filter))];

/** ¿Este correo reparte sus versiones por cuentas? */
export const hayReparto = (paso: PasoVersiones): boolean => remitentesDePaso(paso).some((r) => r !== null);

/** Versiones (0 = A, 1 = primera variante encendida…) que puede enviar esta cuenta. [] = ninguna. */
export function versionesDeCuenta(paso: PasoVersiones, cuenta: CuentaEnvio): number[] {
  const rs = remitentesDePaso(paso), variantes = variantesDe(paso);
  const suyas: number[] = [], libres: number[] = [];
  rs.forEach((r, i) => { if (!r) libres.push(i); else if (cuentaEncaja(r, cuenta)) suyas.push(i); });
  if (!suyas.length) return libres;
  // Una versión suya sin texto no se envía (heredaría el de la A, que es de otra persona).
  return suyas.filter((i) => i === 0 || String(variantes[i - 1].body ?? "").trim() !== "");
}

/** La misma cuenta, vista en toda la secuencia: dos cuentas con la misma firma envían lo mismo. */
export const firmaDeCuenta = (pasos: PasoVersiones[], cuenta: CuentaEnvio): string =>
  pasos.map((p) => versionesDeCuenta(p, cuenta).join(",")).join("|");

/** Quién envía cada versión, y qué cuentas se quedan sin ninguna. */
export function repartoDe<C extends CuentaEnvio>(paso: PasoVersiones, cuentas: C[]): { porVersion: C[][]; sinVersion: C[] } {
  const porVersion: C[][] = remitentesDePaso(paso).map(() => []);
  const sinVersion: C[] = [];
  for (const c of cuentas) {
    const v = versionesDeCuenta(paso, c);
    if (!v.length) sinVersion.push(c);
    for (const i of v) porVersion[i].push(c);
  }
  return { porVersion, sinVersion };
}

/** En pocas palabras: «Carla», «Carla y 2 más», «etiqueta ventas». */
export function textoRemitentes(r: Remitentes | null): string {
  if (!r) return "Cualquier cuenta";
  const partes = [...(r.names || []), ...(r.tags || []).map((t) => `etiqueta ${t}`), ...(r.emails || [])];
  return partes.length <= 2 ? partes.join(" y ") : `${partes[0]} y ${partes.length - 1} más`;
}
