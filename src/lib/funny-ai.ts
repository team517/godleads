// Funny IA (18-12-2026): lo puro de la pantalla /ia — preparar el CSV de leads que se adjunta,
// agrupar los chats por fecha y las sugerencias. La lógica del agente está en
// supabase/functions/_shared/funny-ai-rules.ts.
import { parseCSVToObjects } from "@/lib/csv-parser";
import { dedupeImportRows, type ImportRow } from "@/lib/lead-import-rows";
import { findEmailStatusColumn, rowEmailStatus } from "@/lib/email-status";
import { PLANTILLA_COLUMNAS, aliasPlantilla, elegirColumnasPlantilla } from "@/lib/variable-resolver";
import { repairMojibakeBytes } from "@/lib/reply-text";
import { MAX_FILE_ROWS } from "../../supabase/functions/_shared/funny-ai-rules";
import type { Captura } from "../../supabase/functions/_shared/funny-capturas";
import type { Escena } from "../../supabase/functions/_shared/funny-hace";

export type AiChat = { id: string; title: string; created_at: string; updated_at: string };
export type AiMeta = { ms?: number; steps?: string[] } | null;
export type AiMessage = {
  id: string; role: "user" | "assistant" | "tool"; content: string; cards: AiCard[] | null;
  attachment: { file_id?: string; name?: string; rows?: number; imagenes?: Captura[] } | null; meta?: AiMeta; feedback?: number | null; created_at: string;
};
export type MetricsRow = { id: string; nombre: string; estado: string; enviados: number; contactados: number; respuestas: number; positivas: number; rebotes: number; tasa_respuesta: number; tasa_rebote: number };
export type ReplyGroup = "interesados" | "preguntas" | "otras" | "no_interesados";
export type AiCard =
  | { type: "metrics"; campaign_id: string | null; totales: Omit<MetricsRow, "id" | "nombre" | "estado">; campanas: MetricsRow[]; serie: { dia: string; envios: number; respuestas: number }[] | null }
  | { type: "action"; action_id: string; detail: string[]; leads?: number | null; archivo?: string | null; previo?: number[] | null }
  | { type: "replies"; dias: number; total: number; recuento: Record<ReplyGroup, number>; top: { de: string; empresa: string; campana: string | null; etiqueta: string; grupo: ReplyGroup }[] }
  | { type: "leads"; descripcion: string; cargos: string[]; sectores: string[]; ubicaciones: string[]; cantidad: number }
  | { type: "csv"; lista_id: string | null; campana_id: string | null; nombre: string; total: number }
  | { type: "web"; url: string; title: string }
  | { type: "memory"; text: string }
  | { type: "permiso"; estado: "pide" | "dado" | "no"; campana_id: string | null; pasos: { texto: string; escena: Escena }[] }
  | { type: "cambio" | "pendiente"; change_id: string; summary: string; campaign_id?: string; campaign_name?: string; posicion?: number; letra?: string; asunto?: string; cuerpo?: string;
      aviso?: string; lineas?: string[]; mensajes?: { posicion: number; asunto: string; cuerpo: string }[] };

export type PreparedFile = { name: string; columns: string[]; rows: ImportRow[] };

/** CSV adjunto → filas listas para importar: las columnas de la plantilla (como «Importar plantilla»,
 *  con la mejor columna del CSV para cada una) y además el resto de columnas del archivo (cargo,
 *  LinkedIn…), para que la IA pueda personalizar con ellas. */
export function prepararCsv(name: string, text: string): PreparedFile | { error: string } {
  const parsed = parseCSVToObjects(text);
  if ("error" in parsed) return { error: parsed.error };
  const { headers } = parsed;
  const origen = elegirColumnasPlantilla(headers, parsed.rows, [...PLANTILLA_COLUMNAS], aliasPlantilla);
  if (!origen.email) return { error: "No encuentro la columna de email en el archivo." };
  const statusCol = findEmailStatusColumn(headers);
  const usadas = new Set([statusCol, ...Object.values(origen)].filter(Boolean) as string[]);
  const extra = headers.filter((h) => !usadas.has(h) && /^[a-z0-9_]{1,40}$/.test(h));
  const fix = (v: unknown) => repairMojibakeBytes(String(v ?? "")).trim();
  const rows = dedupeImportRows(parsed.rows.map((row) => {
    const custom_fields: Record<string, string> = {};
    for (const col of PLANTILLA_COLUMNAS) { const k = origen[col]; const v = k ? fix(row[k]) : ""; if (v) custom_fields[col] = v; }
    for (const h of extra) { const v = fix(row[h]); if (v && !(h in custom_fields)) custom_fields[h] = v.slice(0, 2000); }
    return { email: fix(row[origen.email!]).toLowerCase(), custom_fields, verification_status: rowEmailStatus(row, statusCol) };
  })).filter((r) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(r.email));
  if (!rows.length) return { error: "No he encontrado ninguna fila con un email válido." };
  if (rows.length > MAX_FILE_ROWS) return { error: `Como mucho ${MAX_FILE_ROWS.toLocaleString("es-ES")} leads por archivo. Para más, impórtalos desde Listas.` };
  const columns = [...new Set(rows.flatMap((r) => Object.keys(r.custom_fields)))];
  return { name: name.slice(0, 120), columns, rows };
}

/** Chats agrupados como en el diseño: Hoy, Últimos 7 días y Anteriores. */
export function agruparChats(chats: AiChat[], now = new Date()): { label: string; chats: AiChat[] }[] {
  const d0 = new Date(now); d0.setHours(0, 0, 0, 0);
  const semana = d0.getTime() - 6 * 86_400_000;
  const g: Record<string, AiChat[]> = { Hoy: [], "Últimos 7 días": [], Anteriores: [] };
  for (const c of [...chats].sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))) {
    const t = Date.parse(c.updated_at);
    g[t >= d0.getTime() ? "Hoy" : t >= semana ? "Últimos 7 días" : "Anteriores"].push(c);
  }
  return Object.entries(g).filter(([, v]) => v.length).map(([label, v]) => ({ label, chats: v }));
}

/** Las 4 tarjetas de la portada (diseño: Campaña, Leads, Resultados, Respuestas). El color va como
 *  variable de dark-inline.css: el mismo de día y uno más claro de noche. */
export const STARTERS = [
  { k: "Campaña", c: "var(--dk-f-6a1bfd)", d: "M3 11l18-8-8 18-2-8z", t: "Consígueme reuniones con CEOs de SaaS en Madrid" },
  { k: "Leads", c: "var(--dk-f-1d33fd)", d: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-3.5-3.5", t: "Descarga 1.000 leads y mételos en una campaña nueva" },
  { k: "Resultados", c: "var(--dk-f-0c7a4b)", d: "M3 3v18h18M8 17V10M13 17V6M18 17v-4", t: "¿Qué tal han ido las respuestas esta semana?" },
  { k: "Respuestas", c: "var(--dk-f-b45309)", d: "M9 14L4 9l5-5M4 9h10a6 6 0 0 1 6 6v5", t: "Prepara la respuesta a mi último interesado" },
] as const;

/** Sugerencias encima del cuadro de escribir. */
export const CHIPS_CHAT = ["Descarga 1.000 leads más", "Resume las respuestas de hoy", "¿Qué asunto funciona mejor?"];
export const CHIPS_TAREAS = ["¿Cómo van mis campañas?", "Resume las respuestas de hoy", "¿Qué debería mejorar?"];

/** Botones del cuadro: Buscar leads / Crear campaña / Investigar (y su texto de ayuda). */
export const TOOLS_CUADRO = [
  { k: "leads", t: "Descargar leads", d: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-3.5-3.5", ph: "¿A quién quieres llegar? Cargo, sector y zona…" },
  { k: "camp", t: "Crear campaña", d: "M3 11l18-8-8 18-2-8z", ph: "Cuéntame el objetivo de la campaña…" },
  { k: "web", t: "Investigar", d: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18", ph: "Pega una web o el nombre de una empresa…" },
] as const;

/** «Pensado durante 12 s» (o «1 min 5 s»). */
export function pensado(ms: number | undefined | null): string {
  const s = Math.max(1, Math.round((Number(ms) || 0) / 1000));
  return s < 60 ? `Pensado durante ${s} s` : `Pensado durante ${Math.floor(s / 60)} min${s % 60 ? ` ${s % 60} s` : ""}`;
}

/** Saludo según la hora (Tareas: «Buenos días, Lucía»). */
export function saludo(nombre: string, now = new Date()): string {
  const h = now.getHours();
  const base = h < 6 ? "Buenas noches" : h < 14 ? "Buenos días" : h < 21 ? "Buenas tardes" : "Buenas noches";
  return nombre ? `${base}, ${nombre}` : base;
}

const adjuntoTexto = (a: AiMessage["attachment"]) => {
  const n = a?.imagenes?.length || 0;
  const l = [a?.name, n ? (n === 1 ? "una captura" : `${n} capturas`) : ""].filter(Boolean).join(" y ");
  return l ? ` (adjunto: ${l})` : "";
};

/** La conversación en texto, para «Compartir» (copiar). */
export function conversacionTexto(title: string, msgs: AiMessage[]): string {
  const l = [`# ${title}`, ""];
  for (const m of msgs) {
    if (m.role === "user") l.push(`**Tú:** ${m.content}${adjuntoTexto(m.attachment)}`, "");
    else if (m.role === "assistant" && m.content.trim()) l.push(`**Funny:** ${m.content}`, "");
  }
  return l.join("\n").trim();
}

/** Palabras de un texto (para «142 → 74 palabras»). */
export const palabras = (t: string) => String(t || "").split(/\s+/).filter(Boolean).length;

export const pctEs = (n: number) => `${(Math.round(n * 10) / 10).toLocaleString("es-ES")}%`;
/** 1.250 (con punto también en los miles: es-ES no agrupa los números de 4 cifras). */
export const nEs = (n: number) => {
  const v = Number(n || 0);
  const [ent, dec] = Math.abs(v).toString().split(".");
  return `${v < 0 ? "-" : ""}${ent.replace(/\B(?=(\d{3})+(?!\d))/g, ".")}${dec ? `,${dec.slice(0, 2)}` : ""}`;
};
