// Funny Verified (29-12-2026): el motor. Manda SÓLO los correos (sin nombres ni empresas) al proveedor, sigue
// cómo va y guarda el resultado. Sin dependencias de Deno, para poder probarlo entero con una base de datos falsa.
import { COSTE_VERIFICAR } from "./coins.ts";

export const BUCKET = "funny-verified";
export const MAX_CORREOS = 250_000;
const API = "https://bulkapi.millionverifier.com";

export type Resultado = "ok" | "catch_all" | "unknown" | "invalid" | "disposable";
export const RESULTADOS: Resultado[] = ["ok", "catch_all", "unknown", "invalid", "disposable"];
/** Nuestro estado de siempre en los contactos. */
export const ESTADO: Record<Resultado, "valid" | "risky" | "invalid"> = { ok: "valid", catch_all: "risky", unknown: "risky", invalid: "invalid", disposable: "invalid" };

const CORREO = /^[^\s@,;<>"']+@[^\s@,;<>"']+\.[a-z0-9-]{2,}$/i;
/** Una celda → el correo tal y como se manda (en minúsculas y sin adornos), o null. La web usa la misma. */
export function correoLimpio(v: unknown): string | null {
  const e = String(v ?? "").trim().replace(/^["'<]+|["'>,;.]+$/g, "").replace(/^mailto:/i, "").toLowerCase();
  return e.length <= 254 && CORREO.test(e) ? e : null;
}
/** Correos únicos y bien escritos de un archivo con uno por línea. */
export function correosDe(texto: string): string[] {
  const s = new Set<string>();
  for (const l of texto.replace(/^\ufeff/, "").split(/\r\n|\n|\r/)) {
    const e = correoLimpio(l);
    if (e) s.add(e);
  }
  return [...s];
}

/** El informe del proveedor (CSV con columnas email y result) → correo → resultado. null si no se entiende. */
export function leerInforme(csv: string): Map<string, Resultado> | null {
  const filas = csv.replace(/^\ufeff/, "").split(/\r\n|\n|\r/).filter(Boolean);
  if (!filas.length) return null;
  const sep = filas[0].includes(";") && !filas[0].includes(",") ? ";" : ",";
  const celdas = (l: string) => l.split(sep).map((c) => c.trim().replace(/^"|"$/g, ""));
  const cab = celdas(filas[0]).map((c) => c.toLowerCase());
  const e = cab.indexOf("email"), r = cab.indexOf("result");
  if (e < 0 || r < 0) return null;
  const m = new Map<string, Resultado>();
  for (const l of filas.slice(1)) {
    const c = celdas(l), res = String(c[r] || "").toLowerCase().replace(/[\s-]+/g, "_").replace("catchall", "catch_all") as Resultado;
    if (c[e]) m.set(c[e].toLowerCase(), RESULTADOS.includes(res) ? res : "unknown");
  }
  return m;
}

export interface Fichero { file_id: string; status: string; percent: number; ok: number; catch_all: number; unknown: number; invalid: number; disposable: number; seg: number | null; error: string }
const num = (v: unknown) => Math.max(0, Math.round(Number(v) || 0));
function fichero(j: Record<string, unknown>): Fichero {
  return { file_id: String(j.file_id ?? ""), status: String(j.status ?? ""), percent: Math.min(100, num(j.percent)), ok: num(j.ok), catch_all: num(j.catch_all), unknown: num(j.unknown),
    invalid: num(j.invalid), disposable: num(j.disposable), seg: j.estimated_time_sec == null ? null : num(j.estimated_time_sec), error: String(j.error ?? "") };
}

export class ErrorProveedor extends Error {}

/** El proveedor. La clave sólo sale del servidor hacia él, y nunca aparece en un error. */
export function proveedor(clave: string, f: typeof fetch = fetch) {
  const pide = async (ruta: string, params: Record<string, string>, init?: RequestInit) => {
    const q = new URLSearchParams({ key: clave, ...params });
    let r: Response;
    try { r = await f(`${API}${ruta}?${q}`, { ...init, signal: AbortSignal.timeout(90_000) }); }
    catch { throw new ErrorProveedor("sin_conexion"); }
    if (!r.ok) throw new ErrorProveedor(`http_${r.status}`);
    return r;
  };
  const json = async (r: Response) => {
    const t = await r.text();
    try { return JSON.parse(t) as Record<string, unknown>; } catch { throw new ErrorProveedor("respuesta_rara"); }
  };
  return {
    async sube(nombre: string, correos: string[]) {
      const fd = new FormData();
      fd.append("file_contents", new Blob(["email\n" + correos.join("\n") + "\n"], { type: "text/csv" }), nombre);
      const j = await json(await pide("/bulkapi/v2/upload", {}, { method: "POST", body: fd }));
      if (!j.file_id) throw new ErrorProveedor(String(j.error || "sin_id").slice(0, 200));
      return fichero(j);
    },
    async mira(id: string) {
      const j = await json(await pide("/bulkapi/v2/fileinfo", { file_id: id }));
      if (!j.file_id) throw new ErrorProveedor(String(j.error || "sin_id").slice(0, 200));
      return fichero(j);
    },
    /** Por si la subida llegó pero no pudimos apuntar su número. */
    async busca(nombre: string): Promise<Fichero | null> {
      const j = await json(await pide("/bulkapi/v2/filelist", { name: nombre, limit: "5" }));
      if (typeof j.error === "string" && j.error) throw new ErrorProveedor(j.error.slice(0, 200));
      const lista = Object.values(j).find(Array.isArray) as Record<string, unknown>[] | undefined;
      const x = lista?.find((q) => String(q?.file_name ?? "").includes(nombre));
      return x?.file_id ? fichero(x) : null;
    },
    async baja(id: string) {
      const r = await pide("/bulkapi/v2/download", { file_id: id, filter: "all" });
      const t = await r.text();
      if (t.startsWith("{")) { let e = "descarga"; try { e = String(JSON.parse(t).error || e); } catch { /* */ } throw new ErrorProveedor(e.slice(0, 200)); }
      const m = leerInforme(t);
      if (!m) throw new ErrorProveedor("informe_raro");
      return m;
    },
    async para(id: string) {
      const j = await json(await pide("/bulkapi/stop", { file_id: id }));
      if (j.error) throw new ErrorProveedor(String(j.error).slice(0, 200));
    },
  };
}
export type Proveedor = ReturnType<typeof proveedor>;

/* eslint-disable @typescript-eslint/no-explicit-any */
export interface Entorno { db: any; prov: Proveedor | null; avisa?: (userId: string, titulo: string, texto: string, url: string) => Promise<void>; ahora?: () => number }
type Fila = Record<string, any>;
type Resp = { status: number; body: Record<string, unknown> };
const T = "email_verifications";
const iso = (e: Entorno) => new Date((e.ahora ?? Date.now)()).toISOString();
const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PUBLICO = ["id", "user_id", "name", "source", "list_id", "email_column", "total_rows", "unique_emails", "status", "percent", "seconds_left", ...RESULTADOS, "notify", "coins_charged", "coins_refunded", "error", "created_at", "updated_at", "finished_at"];
export const publica = (f: Fila) => Object.fromEntries(PUBLICO.map((k) => [k, f[k] ?? null]));
const miles = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ".");

/** Coins ilimitadas AQUÍ: sólo estas tres cuentas (29-12-2026, decisión del dueño: «los otros tienen que pagar»).
 *  Cada verificación cuesta dinero de verdad, así que no vale la lista general de cuentas ilimitadas. */
export const SIN_COSTE = ["hello@onepulso.blog", "support@onepulso.online", "equipo@onepulso.online"];
const sinCoste = (email: unknown) => SIN_COSTE.includes(String(email || "").trim().toLowerCase());
/** Quién paga: null = nadie. El acceso de un cliente lo paga su agencia, como siempre, salvo que sea una de esas tres. */
export async function pagador(db: any, u: { id: string; email: string }): Promise<string | null> {
  if (sinCoste(u.email)) return null;
  const { data: p } = await db.from("profiles").select("client_login_of").eq("user_id", u.id).maybeSingle();
  if (!p?.client_login_of) return u.id;
  const { data: c } = await db.from("clients").select("owner_user_id").eq("id", p.client_login_of).maybeSingle();
  if (!c?.owner_user_id) return u.id;
  const { data: a } = await db.auth.admin.getUserById(c.owner_user_id);
  return sinCoste(a?.user?.email) ? u.id : c.owner_user_id;
}
const saldoDe = async (db: any, id: string) => Number((await db.from("profiles").select("coins").eq("user_id", id).maybeSingle()).data?.coins ?? 0);
export async function saldo(e: Entorno, u: { id: string; email: string }): Promise<Resp> {
  const p = await pagador(e.db, u);
  return { status: 200, body: { free: !p, coins: p ? await saldoDe(e.db, p) : 0, ready: !!e.prov } };
}
async function devuelve(e: Entorno, f: Fila, n: number) {
  if (!f.payer_id || n <= 0) return;
  const { error } = await e.db.rpc("refund_coins", { p_user: f.payer_id, p_amount: n });
  if (error) console.error("funny-verified: devolución pendiente", f.id, n, error.message);
}

async function lee(e: Entorno, id: string, userId?: string): Promise<Fila | null> {
  let q = e.db.from(T).select("*").eq("id", id);
  if (userId) q = q.eq("user_id", userId);
  const { data, error } = await q.maybeSingle();
  if (error) throw new Error(error.message);
  return data ?? null;
}
/** Cambia la fila sólo si sigue abierta. Devuelve la fila si ganó este cambio (así nunca se devuelve ni se avisa dos veces). */
async function cambia(e: Entorno, id: string, v: Fila): Promise<Fila | null> {
  const { data, error } = await e.db.from(T).update({ ...v, updated_at: iso(e) }).eq("id", id).in("status", ["sending", "running"]).select("*");
  if (error) throw new Error(error.message);
  return data?.[0] ?? null;
}
async function falla(e: Entorno, f: Fila, texto: string, tecnico: string): Promise<Fila> {
  const g = await cambia(e, f.id, { status: "error", error: texto, provider_error: tecnico, coins_refunded: f.coins_charged, finished_at: iso(e) });
  if (g) await devuelve(e, f, f.coins_charged);
  return g ?? (await lee(e, f.id)) ?? f;
}
// El proveedor se cae de vez en cuando (31-12-2026: 502 en toda su web). Eso no es un fallo de la lista: se guarda y se reintenta sola.
const PASAJERO = /^(sin_conexion|respuesta_rara|http_(408|429|5\d\d))$/;
const TOPE_ENVIO = 24 * 3600_000, ENTRE_ENVIOS = 3 * 60_000;
export const ESPERA = "El sistema que comprueba los correos no responde ahora mismo. Tu lista está guardada y lo volvemos a intentar cada pocos minutos.";
export const CANCELADA = "Cancelada antes de empezar. No te ha costado nada.";
const NO_AHORA = "No hemos podido verificar esta lista ahora. No te ha costado nada; prueba otra vez en un rato.";

const ARCHIVOS = ["original.csv.gz", "correos.csv", "resultado.csv"];
const quitaArchivos = (e: Entorno, userId: string, id: string) => e.db.storage.from(BUCKET).remove(ARCHIVOS.map((x) => `${userId}/${id}/${x}`));

/** Empezar. Si no llega a empezar, la lista que se acaba de subir no se queda guardada. */
export async function empieza(e: Entorno, u: { id: string; email: string }, b: Fila): Promise<Resp> {
  const r = await arranca(e, u, b);
  if (r.status >= 400 && r.status !== 404 && ID.test(String(b.id || ""))) await quitaArchivos(e, u.id, String(b.id));
  return r;
}
/** Empezar: lee los correos, cobra 1 coin por correo único y manda la lista. Repetir la llamada no cobra dos veces. */
async function arranca(e: Entorno, u: { id: string; email: string }, b: Fila): Promise<Resp> {
  const id = String(b.id || "");
  if (!ID.test(id)) return { status: 400, body: { error: "Falta la lista." } };
  const ya = await lee(e, id);
  if (ya) return ya.user_id === u.id ? { status: 200, body: { verification: publica(ya) } } : { status: 404, body: { error: "No encontramos esa lista." } };
  if (!e.prov) return { status: 503, body: { error: "Funny Verified todavía no está activado. Escríbenos y lo ponemos en marcha." } };
  const { data: blob } = await e.db.storage.from(BUCKET).download(`${u.id}/${id}/correos.csv`);
  if (!blob) return { status: 400, body: { error: "La lista no ha terminado de subir. Vuelve a intentarlo." } };
  const correos = correosDe(await blob.text());
  if (!correos.length) return { status: 400, body: { error: "En esa lista no hay ningún correo." } };
  if (correos.length > MAX_CORREOS) return { status: 400, body: { error: `Como mucho ${miles(MAX_CORREOS)} correos por lista. Divídela en dos.` } };
  let lista: string | null = null;
  if (b.source === "list" && ID.test(String(b.list_id || ""))) {
    const { data } = await e.db.from("lead_lists").select("id").eq("id", b.list_id).eq("user_id", u.id).maybeSingle();
    lista = data?.id ?? null;
  }
  const { error: dup } = await e.db.from(T).insert({
    id, user_id: u.id, name: String(b.name || "Lista").trim().slice(0, 200) || "Lista", source: lista ? "list" : "file", list_id: lista,
    email_column: String(b.email_column || "email").slice(0, 200), total_rows: Math.max(correos.length, num(b.total_rows)), unique_emails: correos.length, notify: b.notify !== false, status: "sending",
  });
  if (dup) { const f = await lee(e, id, u.id); if (f) return { status: 200, body: { verification: publica(f) } }; throw new Error(dup.message); }
  let f = (await lee(e, id))!;
  const coste = correos.length * COSTE_VERIFICAR;
  const quita = () => e.db.from(T).delete().eq("id", id);
  let paga: string | null;
  try {
    paga = await pagador(e.db, u);
    if (paga) {
      const { data, error } = await e.db.rpc("spend_coins", { p_user: paga, p_amount: coste });
      if (error) throw new Error(`spend_coins: ${error.message}`);
      if (data == null) { await quita(); return { status: 402, body: { error: "coins", required: coste, available: await saldoDe(e.db, paga) } }; }
    }
  } catch (x) { await quita(); throw x; }
  if (paga) f = (await cambia(e, id, { payer_id: paga, coins_charged: coste })) ?? f;
  try {
    const p = await e.prov.sube(`${id}.csv`, correos);
    f = (await cambia(e, id, { status: "running", provider_file_id: p.file_id, provider_status: p.status, percent: Math.min(99, p.percent), seconds_left: p.seg })) ?? f;
  } catch (x) {
    // Puede haber llegado igual: el repaso la busca por su nombre antes de volver a mandarla.
    if (x instanceof ErrorProveedor && PASAJERO.test(x.message)) f = (await cambia(e, id, { provider_error: x.message, provider_status: "subiendo", error: ESPERA })) ?? f;
    else f = await falla(e, f, NO_AHORA, String((x as Error)?.message || x).slice(0, 200));
  }
  return { status: 200, body: { verification: publica(f), gratis: !paga } };
}

async function termina(e: Entorno, f: Fila, p: Fichero): Promise<Fila> {
  const parada = p.status === "canceled";
  const m = await e.prov!.baja(f.provider_file_id);
  const { data: blob } = await e.db.storage.from(BUCKET).download(`${f.user_id}/${f.id}/correos.csv`);
  if (!blob) return await falla(e, f, NO_AHORA, "falta_correos");
  const correos = correosDe(await blob.text());
  const n: Record<Resultado, number> = { ok: 0, catch_all: 0, unknown: 0, invalid: 0, disposable: 0 };
  const lineas = ["email,result"], estados: { e: string; s: string }[] = [];
  let sinMirar = 0;
  for (const c of correos) {
    const r = m.get(c);
    if (!r) sinMirar++;
    n[r ?? "unknown"]++;
    lineas.push(`${c},${r ?? "unknown"}`);
    if (r) estados.push({ e: c, s: ESTADO[r] });
  }
  // Un informe casi vacío de una lista que dice estar terminada no es un resultado: se reintenta en la siguiente vuelta.
  if (!parada && sinMirar > correos.length / 2) throw new ErrorProveedor("informe_incompleto");
  const { error: eg } = await e.db.storage.from(BUCKET).upload(`${f.user_id}/${f.id}/resultado.csv`, new Blob([lineas.join("\n")], { type: "text/csv" }), { upsert: true, contentType: "text/csv" });
  if (eg) throw new Error(eg.message);
  // Al parar, lo que no se llegó a mirar vuelve como «unknown»: se devuelve lo que no estaba ya contado como tal.
  const devolver = Math.min(f.coins_charged, COSTE_VERIFICAR * (parada ? Math.max(0, n.unknown - num(f.unknown)) : sinMirar));
  const g = await cambia(e, f.id, { status: parada ? "stopped" : "done", percent: 100, seconds_left: 0, ...n, provider_status: p.status, provider_error: null, coins_refunded: devolver, finished_at: iso(e) });
  if (!g) return (await lee(e, f.id)) ?? f;
  await devuelve(e, f, devolver);
  if (f.list_id && !parada) {
    for (let i = 0; i < estados.length; i += 2000) await e.db.rpc("apply_email_verification", { p_user: f.user_id, p_list: f.list_id, p_rows: estados.slice(i, i + 2000) });
  }
  if (f.notify && !parada) await e.avisa?.(f.user_id, "Tu lista ya está verificada", `${f.name}: ${miles(n.ok)} correos válidos de ${miles(correos.length)}.`, `/verificar?lista=${f.id}`);
  return g;
}

/** Vuelve a mandar una lista que no llegó. Sólo la manda quien gana el turno: dos envíos a la vez se pagarían dos veces. */
async function reenvia(e: Entorno, f: Fila): Promise<Fila> {
  const { data, error } = await e.db.from(T).update({ provider_status: "subiendo", updated_at: iso(e) }).eq("id", f.id).eq("status", "sending").eq("updated_at", f.updated_at).select("*");
  if (error) throw new Error(error.message);
  if (!data?.length) return (await lee(e, f.id)) ?? f;
  const { data: blob } = await e.db.storage.from(BUCKET).download(`${f.user_id}/${f.id}/correos.csv`);
  if (!blob) return await falla(e, f, NO_AHORA, "falta_correos");
  const p = await e.prov!.sube(`${f.id}.csv`, correosDe(await blob.text()));
  return (await cambia(e, f.id, { status: "running", provider_file_id: p.file_id, provider_status: p.status, provider_error: null, error: null, percent: Math.min(99, p.percent), seconds_left: p.seg })) ?? f;
}

/** Mira cómo va una lista abierta y la cierra si ha terminado. */
export async function avanza(e: Entorno, f: Fila): Promise<Fila> {
  if (!["sending", "running"].includes(f.status) || !e.prov) return f;
  const ahora = (e.ahora ?? Date.now)(), edad = ahora - Date.parse(f.created_at);
  try {
    if (!f.provider_file_id) {
      if (ahora - Date.parse(f.provider_status === "subiendo" ? f.updated_at : f.created_at) < ENTRE_ENVIOS) return f;      // aún puede estar subiendo
      const p = await e.prov.busca(f.id);
      if (!p) return edad > TOPE_ENVIO ? await falla(e, f, NO_AHORA, f.provider_error || "no_llego") : await reenvia(e, f);
      return (await cambia(e, f.id, { status: "running", provider_file_id: p.file_id, provider_status: p.status, provider_error: null, error: null })) ?? f;
    }
    const p = await e.prov.mira(f.provider_file_id);
    if (p.status === "finished" || p.status === "canceled") return await termina(e, f, p);
    if (p.status === "error") return await falla(e, f, NO_AHORA, p.error || "error");
    return (await cambia(e, f.id, {
      percent: Math.min(99, p.percent), seconds_left: p.seg, provider_status: p.status, provider_error: null,
      // Tras pedir que pare, «unknown» ya puede incluir lo no mirado: se conserva el de antes para devolver bien.
      ...(f.stop_asked_at ? {} : { ok: p.ok, catch_all: p.catch_all, unknown: p.unknown, invalid: p.invalid, disposable: p.disposable }),
    })) ?? (await lee(e, f.id)) ?? f;
  } catch (x) {
    const m = String((x as Error)?.message || x).slice(0, 200);
    // Sin haber llegado a empezar: si el proveedor está caído se espera (un día como mucho); si la rechaza, se dice ya.
    if (!f.provider_file_id && x instanceof ErrorProveedor) {
      if (edad > TOPE_ENVIO || !PASAJERO.test(m)) return await falla(e, f, NO_AHORA, m);
      return (await cambia(e, f.id, { provider_error: m, provider_status: "subiendo", error: ESPERA })) ?? f;
    }
    // Dos días sin conseguirlo: se devuelve todo. Antes, un fallo suelto sólo se apunta y se reintenta.
    if (edad > 48 * 3600_000) return await falla(e, f, NO_AHORA, m);
    return (await cambia(e, f.id, { provider_error: m })) ?? f;
  }
}

export async function mira(e: Entorno, userId: string, id: string): Promise<Resp> {
  const f = ID.test(id) ? await lee(e, id, userId) : null;
  if (!f) return { status: 404, body: { error: "No encontramos esa lista." } };
  return { status: 200, body: { verification: publica(await avanza(e, f)) } };
}

export async function para(e: Entorno, userId: string, id: string): Promise<Resp> {
  let f = ID.test(id) ? await lee(e, id, userId) : null;
  if (!f) return { status: 404, body: { error: "No encontramos esa lista." } };
  f = await avanza(e, f);                     // deja apuntado lo que lleva mirado justo antes de parar
  if (f.status === "sending" && !f.provider_file_id && f.error) f = await falla(e, f, CANCELADA, "cancelada");      // esperando a que vuelva el proveedor
  if (f.status !== "running" || !f.provider_file_id || !e.prov) return { status: 200, body: { verification: publica(f) } };
  try { await e.prov.para(f.provider_file_id); }
  catch { return { status: 502, body: { error: "No se ha podido parar. Prueba otra vez." } }; }
  f = (await cambia(e, id, { stop_asked_at: iso(e) })) ?? f;
  return { status: 200, body: { verification: publica(await avanza(e, f)), parando: true } };
}

/** Borra una lista terminada: su fila y sus archivos. */
export async function borra(e: Entorno, userId: string, id: string): Promise<Resp> {
  const f = ID.test(id) ? await lee(e, id, userId) : null;
  if (!f) return { status: 200, body: { ok: true } };
  if (["sending", "running"].includes(f.status)) return { status: 409, body: { error: "Aún se está verificando. Detenla primero." } };
  const { error } = await quitaArchivos(e, userId, id);
  if (error) return { status: 502, body: { error: "No se ha podido borrar. Prueba otra vez." } };
  await e.db.from(T).delete().eq("id", id).eq("user_id", userId);
  return { status: 200, body: { ok: true } };
}

/** El repaso de cada minuto. */
export async function repasa(e: Entorno, topeMs = 50_000): Promise<number> {
  const ini = Date.now();
  const { data, error } = await e.db.from(T).select("*").in("status", ["sending", "running"]).order("updated_at").limit(40);
  if (error) throw new Error(error.message);
  let n = 0;
  for (const f of data || []) { if (Date.now() - ini > topeMs) break; await avanza(e, f); n++; }
  return n;
}
