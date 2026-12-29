// Lo que la pantalla de Funny Verified pide al servidor. Aparte, para poder verla con datos de ejemplo sin tocar nada real.
import { supabase } from "@/integrations/supabase/client";
import { leerLeads } from "@/lib/leads-csv";
import { importInChunks } from "@/lib/lead-import-rows";
import { parseCSVToObjects } from "@/lib/csv-parser";
import { aCsv, BUCKET, COLUMNA_RESULTADO, GRUPO, leerResultado, tablaDeTexto, type Preparada, type Resultado, type Salida, type Tabla, type Verificacion } from "@/lib/funny-verified";

export interface Saldo { free: boolean; coins: number; ready: boolean }
export interface MiLista { id: string; name: string; n: number }
export interface MiCampana { id: string; name: string; status: string }
export interface Empezar { id: string; nombre: string; tabla: Tabla; columna: string; lista: Preparada; avisa: boolean; listaId: string | null }
export class FaltanCoins extends Error { constructor(public required: number, public available: number) { super("coins"); } }

export interface ApiVerified {
  saldo(): Promise<Saldo>;
  todas(): Promise<Verificacion[]>;
  empieza(x: Empezar): Promise<Verificacion>;
  mira(id: string): Promise<Verificacion>;
  para(id: string): Promise<Verificacion>;
  borra(id: string): Promise<void>;
  resultado(v: Verificacion): Promise<{ tabla: Tabla; res: Map<string, Resultado> }>;
  misListas(): Promise<MiLista[]>;
  leeLista(id: string): Promise<Tabla>;
  misCampanas(): Promise<MiCampana[]>;
  aCampana(destino: { id: string } | { nueva: string }, t: Tabla, columna: string, s: Salida[], paso: (n: number) => void): Promise<{ id: string; entraron: number; fallaron: number }>;
  aLista(nombre: string, t: Tabla, columna: string, s: Salida[], paso: (n: number) => void): Promise<{ id: string; entraron: number; fallaron: number }>;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
const db = supabase as any;
const COLS = "id, name, source, list_id, email_column, total_rows, unique_emails, status, percent, seconds_left, ok, catch_all, unknown, invalid, disposable, notify, coins_charged, coins_refunded, error, created_at, finished_at";
const ESTADO = { v: "valid", d: "risky", n: "invalid" } as const;

async function yo(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const id = data.session?.user.id;
  if (!id) throw new Error("Vuelve a iniciar sesión.");
  return id;
}
async function llama<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("funny-verified", { body });
  if (!error) return data as T;
  let d: any = null;
  try { d = await (error as any).context?.json?.(); } catch { /* sin cuerpo */ }
  if (d?.error === "coins") throw new FaltanCoins(Number(d.required), Number(d.available));
  throw new Error(d?.error && d.error !== "Unauthorized" ? String(d.error) : "No hemos podido conectar. Prueba otra vez.");
}

async function gzip(t: string): Promise<Blob> {
  try { return await new Response(new Blob([t]).stream().pipeThrough(new CompressionStream("gzip"))).blob(); } catch { return new Blob([t]); }
}
export async function gunzip(b: Blob): Promise<string> {
  const c = new Uint8Array(await b.slice(0, 2).arrayBuffer());
  if (c[0] !== 0x1f || c[1] !== 0x8b) return await b.text();
  return await new Response(b.stream().pipeThrough(new DecompressionStream("gzip"))).text();
}
async function sube(ruta: string, b: Blob, tipo: string) {
  const { error } = await supabase.storage.from(BUCKET).upload(ruta, b, { contentType: tipo });
  // Ya estaba: un intento anterior de esta misma lista llegó hasta aquí.
  if (error && !/exists|duplicate/i.test(error.message)) throw new Error("La lista no ha terminado de subir. Prueba otra vez.");
}
const baja = async (ruta: string) => {
  const { data, error } = await supabase.storage.from(BUCKET).download(ruta);
  if (error || !data) throw new Error("No hemos podido abrir esta lista. Prueba otra vez.");
  return data;
};

/** Las filas elegidas con los nombres de columna de siempre (first_name, company_name…) y su estado. */
export function filasLeads(t: Tabla, columna: string, s: Salida[]): { email: string; custom_fields: Record<string, string>; verification_status: string }[] {
  const estado = new Map(s.map((x) => [x.correo, ESTADO[GRUPO[x.r]]])), quita = t.cab.indexOf(COLUMNA_RESULTADO), c = t.cab.indexOf(columna);
  // El correo ya limpio en su sitio, y con el nombre «email» para que no haya duda de cuál es.
  const pon = (f: string[], v: string) => f.map((x, i) => (i === c ? v : x)).filter((_, i) => i !== quita);
  const cab = t.cab.map((h, i) => (i !== c && h.trim().toLowerCase() === "email" ? `${h}_2` : h));
  const r = parseCSVToObjects(aCsv([pon(cab, "email"), ...s.map((x) => pon(x.fila, x.correo))]));
  if ("error" in r) return [];
  return r.rows.map((o) => {
    const { email, ...resto } = o, e = email.toLowerCase();
    return { email: e, custom_fields: Object.fromEntries(Object.entries(resto).filter(([, v]) => v?.trim()).map(([k, v]) => [k, v.trim()])), verification_status: estado.get(e) ?? "risky" };
  });
}

export const apiReal: ApiVerified = {
  saldo: () => llama<Saldo>({ action: "saldo" }),
  async todas() {
    const { data, error } = await db.from("email_verifications").select(COLS).order("created_at", { ascending: false }).limit(200);
    if (error) throw new Error("No hemos podido cargar tus listas.");
    return data || [];
  },
  async empieza(x) {
    const base = `${await yo()}/${x.id}`;
    await Promise.all([
      sube(`${base}/correos.csv`, new Blob([x.lista.correos.join("\n")], { type: "text/csv" }), "text/csv"),
      sube(`${base}/original.csv.gz`, await gzip(aCsv([x.tabla.cab, ...x.lista.filas])), "application/gzip"),
    ]);
    const d = await llama<{ verification: Verificacion }>({ action: "start", id: x.id, name: x.nombre, email_column: x.columna, total_rows: x.lista.total, notify: x.avisa, ...(x.listaId ? { source: "list", list_id: x.listaId } : {}) });
    return d.verification;
  },
  mira: async (id) => (await llama<{ verification: Verificacion }>({ action: "refresh", id })).verification,
  para: async (id) => (await llama<{ verification: Verificacion }>({ action: "stop", id })).verification,
  borra: async (id) => { await llama({ action: "delete", id }); },
  async resultado(v) {
    const base = `${await yo()}/${v.id}`;
    const [o, r] = await Promise.all([baja(`${base}/original.csv.gz`), baja(`${base}/resultado.csv`)]);
    return { tabla: tablaDeTexto(await gunzip(o)), res: leerResultado(await r.text()) };
  },
  async misListas() {
    const { data, error } = await db.from("lead_lists").select("id, name, leads(count)").eq("user_id", await yo()).order("created_at", { ascending: false });
    if (error) throw new Error("No hemos podido cargar tus listas.");
    return (data || []).map((l: any) => ({ id: l.id, name: l.name, n: l.leads?.[0]?.count ?? 0 }));
  },
  async leeLista(id) {
    const leads = await leerLeads({ lista_id: id }), cols: string[] = [], vistas = new Set(["email"]);
    for (const l of leads) for (const k of Object.keys(l.custom_fields || {})) if (!vistas.has(k)) { vistas.add(k); cols.push(k); }
    return { cab: ["email", ...cols], filas: leads.map((l) => [l.email, ...cols.map((c) => String((l.custom_fields || {})[c] ?? ""))]) };
  },
  async misCampanas() {
    const { data, error } = await db.from("campaigns").select("id, name, status").eq("user_id", await yo()).order("created_at", { ascending: false });
    if (error) throw new Error("No hemos podido cargar tus campañas.");
    return data || [];
  },
  async aCampana(destino, t, columna, s, paso) {
    const uid = await yo();
    let id = "id" in destino ? destino.id : "";
    if ("nueva" in destino) {
      const { data, error } = await db.from("campaigns").insert({ user_id: uid, name: destino.nueva.trim(), status: "draft" }).select("id").single();
      if (error || !data) throw new Error("No se ha podido crear la campaña.");
      id = data.id;
    }
    const r = await importInChunks(filasLeads(t, columna, s), async (tanda) => {
      const { data, error } = await db.rpc("import_campaign_leads", { p_campaign: id, p_rows: tanda });
      if (error) throw new Error(error.message);
      return { added: Number(data?.added) || 0, updated: Number(data?.updated) || 0 };
    }, { chunkSize: 1000, concurrency: 3, onProgress: paso });
    return { id, entraron: r.added + r.updated, fallaron: r.failed.length };
  },
  async aLista(nombre, t, columna, s, paso) {
    const uid = await yo();
    const { data: l, error } = await db.from("lead_lists").insert({ user_id: uid, name: nombre.trim() }).select("id").single();
    if (error || !l) throw new Error("No se ha podido crear la lista.");
    const r = await importInChunks(filasLeads(t, columna, s), async (tanda) => {
      const { data, error: e } = await db.from("leads").insert(tanda.map((x) => ({ ...x, user_id: uid, list_id: l.id }))).select("id");
      if (e) throw new Error(e.message);
      return { added: data?.length || 0, updated: 0 };
    }, { chunkSize: 1000, concurrency: 3, onProgress: paso });
    return { id: l.id, entraron: r.added, fallaron: r.failed.length };
  },
};
