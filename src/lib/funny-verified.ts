// Funny Verified en el navegador (29-12-2026): leer la lista, prepararla, y juntar el resultado con tus columnas.
import { findEmailColumn } from "@/lib/email-column";
import { parseCSV } from "@/lib/csv-parser";
import { isOldXls, isXlsx, readContactsFile } from "@/lib/spreadsheet";
import { tsvToCsv } from "@/lib/lead-file";
import { fmtNum } from "@/lib/coins";
import { BUCKET, correoLimpio, MAX_CORREOS, RESULTADOS, type Resultado } from "../../supabase/functions/_shared/funny-verified";

export { BUCKET, correoLimpio, MAX_CORREOS, type Resultado };
export const ACEPTA = ".csv,.xlsx,.txt,.tsv,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export type Tabla = { cab: string[]; filas: string[][] };
export type Grupo = "v" | "d" | "n";
export const GRUPOS: Grupo[] = ["v", "d", "n"];
export const GRUPO: Record<Resultado, Grupo> = { ok: "v", catch_all: "d", unknown: "d", invalid: "n", disposable: "n" };
export const NOMBRE: Record<Grupo, { uno: string; varios: string; que: string }> = {
  v: { uno: "Válido", varios: "Válidos", que: "El buzón existe y recibe correo." },
  d: { uno: "Dudoso", varios: "Dudosos", que: "Su servidor no deja saberlo seguro." },
  n: { uno: "No válido", varios: "No válidos", que: "Rebotarían. No les escribas." },
};
export function porQue(r: Resultado, parada = false): string {
  if (r === "unknown") return parada ? "No llegó a comprobarse" : "El servidor no contesta";
  return { ok: "El buzón existe", catch_all: "El dominio lo acepta todo", invalid: "No existe o está mal escrito", disposable: "Correo de usar y tirar" }[r];
}

export interface Verificacion {
  id: string; name: string; source: "file" | "list"; list_id: string | null; email_column: string; total_rows: number; unique_emails: number;
  status: "sending" | "running" | "done" | "stopped" | "error"; percent: number; seconds_left: number | null;
  ok: number; catch_all: number; unknown: number; invalid: number; disposable: number;
  notify: boolean; coins_charged: number; coins_refunded: number; error: string | null; created_at: string; finished_at: string | null;
}
export const enMarcha = (v: Verificacion) => v.status === "sending" || v.status === "running";
export const cuentas = (v: Verificacion): Record<Grupo, number> => ({ v: v.ok, d: v.catch_all + v.unknown, n: v.invalid + v.disposable });
export const pct = (n: number, t: number) => (t > 0 ? Math.round((n / t) * 100) : 0);

/** «Quedan unos 2 minutos.» */
export function queda(v: Verificacion): string {
  if (v.status === "sending" && v.error) return v.error;
  if (v.status === "sending" || (v.percent === 0 && !v.seconds_left)) return "Empieza en unos segundos.";
  const m = Math.ceil((v.seconds_left ?? 0) / 60);
  if (!v.seconds_left) return v.percent > 90 ? "Ya casi está." : "";
  if (m <= 1) return "Queda menos de 1 minuto.";
  if (m < 90) return `Quedan unos ${m} minutos.`;
  return `Quedan unas ${Math.round(m / 60)} horas.`;
}

/** Texto de un archivo → tabla. Si no trae cabecera (un TXT con un correo por línea), se la pone. */
export function tablaDeTexto(texto: string): Tabla {
  const l1 = texto.slice(0, (texto.indexOf("\n") + 1 || texto.length + 1) - 1), n = (c: string) => l1.split(c).length;
  const filas = parseCSV(n("\t") > 1 && n("\t") >= Math.max(n(","), n(";")) ? tsvToCsv(texto) : texto);
  if (!filas.length) return { cab: [], filas: [] };
  const ancho = filas.reduce((a, f) => Math.max(a, f.length), 0);
  const iCorreo = filas[0].findIndex((c) => correoLimpio(c)), sinCab = iCorreo >= 0;
  const cuerpo = (sinCab ? filas : filas.slice(1)).map((f) => (f.length < ancho ? [...f, ...Array<string>(ancho - f.length).fill("")] : f));
  const vistos = new Map<string, number>();
  const base = Array.from({ length: ancho }, (_, i) => (i === iCorreo ? "email" : (!sinCab && filas[0][i]?.trim()) || `columna ${i + 1}`));
  const cab = base.map((h) => { const k = (vistos.get(h) || 0) + 1; vistos.set(h, k); return k > 1 ? `${h}_${k}` : h; });
  return { cab, filas: cuerpo };
}

const bytes = (f: File) => new Promise<ArrayBuffer>((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result as ArrayBuffer); r.onerror = () => no(new Error("No se ha podido leer el archivo.")); r.readAsArrayBuffer(f); });
export async function leerArchivo(f: File): Promise<Tabla> {
  if (isOldXls(f)) throw new Error("Ese Excel es del formato antiguo (.xls). Ábrelo y guárdalo como .xlsx o CSV.");
  if (!isXlsx(f) && !/\.(csv|txt|tsv)$/i.test(f.name) && !f.type.startsWith("text/")) throw new Error(`«${f.name}» no es un CSV, un Excel ni un TXT.`);
  if (!f.size) throw new Error(`«${f.name}» está vacío.`);
  if (isXlsx(f)) return tablaDeTexto(tsvToCsv(await readContactsFile(f)));
  const b = new Uint8Array(await bytes(f));
  let t: string;
  try { t = new TextDecoder("utf-8", { fatal: true }).decode(b); } catch { t = new TextDecoder("windows-1252").decode(b); }
  return tablaDeTexto(t);
}

export const columnaCorreo = (t: Tabla) => findEmailColumn(t.cab, t.filas.length, (r, c) => t.filas[r]?.[c]);

export interface Preparada { total: number; correos: string[]; filas: string[][]; sobra: Set<number> }
/** Se queda con la primera fila de cada correo. `sobra` = filas repetidas o sin correo (de las primeras, para la muestra). */
export function prepara(t: Tabla, col: number): Preparada {
  const vistos = new Set<string>(), filas: string[][] = [], sobra = new Set<number>();
  t.filas.forEach((f, i) => {
    const e = correoLimpio(f[col]);
    if (!e || vistos.has(e)) { if (i < 50) sobra.add(i); return; }
    vistos.add(e); filas.push(f);
  });
  return { total: t.filas.length, correos: [...vistos], filas, sobra };
}

const NOM = /^(first[\s_-]*name|name|nombre|full[\s_-]*name|persona|contacto)/i, EMP = /compan|empresa|organi[sz]a/i, CIU = /city|ciudad|locali|location/i;
/** Las columnas de la muestra: la del correo y hasta tres más que ayuden a reconocer la lista. */
export function columnasMuestra(t: Tabla, col: number): number[] {
  const llena = (i: number) => t.filas.slice(0, 20).some((f) => f[i]?.trim());
  const busca = (re: RegExp) => t.cab.findIndex((h, i) => i !== col && re.test(h) && llena(i));
  const s = [busca(NOM), busca(EMP), busca(CIU)].filter((i) => i >= 0);
  for (let i = 0; i < t.cab.length && s.length < 3; i++) if (i !== col && !s.includes(i) && llena(i)) s.push(i);
  const o = [...new Set(s)].slice(0, 3);
  return o.length ? [...o.slice(0, 2), col, ...o.slice(2)] : [col];
}

const celda = (v: string) => (/[",;\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
export const aCsv = (filas: readonly (readonly string[])[]) => filas.map((f) => f.map((c) => celda(c ?? "")).join(",")).join("\r\n");

export function leerResultado(csv: string): Map<string, Resultado> {
  const m = new Map<string, Resultado>();
  for (const l of csv.split("\n").slice(1)) { const i = l.lastIndexOf(","), r = l.slice(i + 1).trim() as Resultado; if (i > 0 && RESULTADOS.includes(r)) m.set(l.slice(0, i), r); }
  return m;
}

export type Salida = { correo: string; persona: string; r: Resultado; fila: string[] };
/** La lista guardada + su resultado. */
export function junta(t: Tabla, columna: string, res: Map<string, Resultado>): Salida[] {
  const c = Math.max(0, t.cab.indexOf(columna)), no = t.cab.findIndex((h) => NOM.test(h)), ap = t.cab.findIndex((h) => /^(last[\s_-]*name|apellido|surname)/i.test(h));
  return t.filas.flatMap((fila) => {
    const correo = correoLimpio(fila[c]);
    if (!correo) return [];
    return [{ correo, persona: [no >= 0 ? fila[no] : "", ap >= 0 ? fila[ap] : ""].filter(Boolean).join(" ").trim(), r: res.get(correo) ?? "unknown", fila }];
  });
}

export const COLUMNA_RESULTADO = "resultado";
/** Lo que se descarga: tus columnas y, junto al correo, una más con el resultado. */
export function paraDescargar(t: Tabla, columna: string, salidas: Salida[], grupos: ReadonlySet<Grupo>): string[][] {
  const c = Math.max(0, t.cab.indexOf(columna)), quita = t.cab.indexOf(COLUMNA_RESULTADO);
  const fila = (f: string[], v: string) => f.flatMap((x, i) => (i === c ? [x, v] : i === quita ? [] : [x]));
  return [fila(t.cab, COLUMNA_RESULTADO), ...salidas.filter((s) => grupos.has(GRUPO[s.r])).map((s) => fila(s.fila, NOMBRE[GRUPO[s.r]].uno))];
}

export const sinExtension = (n: string) => n.replace(/\.(csv|xlsx|txt|tsv)$/i, "");
export function bajar(b: Blob, nombre: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(b); a.download = nombre.replace(/[\\/:*?"<>|]+/g, " ").trim();
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}

/** «Hoy a las 9:12», «Ayer a las 17:40», «22 de diciembre». */
export function cuando(iso: string, ahora = new Date()): string {
  const d = new Date(iso), dia = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime(), n = Math.round((dia(ahora) - dia(d)) / 86_400_000);
  if (n > 1) return d.toLocaleDateString("es-ES", { day: "numeric", month: "long", ...(d.getFullYear() !== ahora.getFullYear() ? { year: "numeric" } : {}) });
  return `${n === 1 ? "Ayer" : "Hoy"} a las ${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;
}
export const nCorreos = (n: number) => `${fmtNum(n)} ${n === 1 ? "correo" : "correos"}`;
