// Funny IA (18-12-2026): lo puro de la pantalla /ia — preparar el CSV de leads que se adjunta,
// agrupar los chats por fecha y las sugerencias. La lógica del agente está en
// supabase/functions/_shared/funny-ai-rules.ts.
import { parseCSVToObjects } from "@/lib/csv-parser";
import { dedupeImportRows, type ImportRow } from "@/lib/lead-import-rows";
import { findEmailStatusColumn, rowEmailStatus } from "@/lib/email-status";
import { PLANTILLA_COLUMNAS, aliasPlantilla, elegirColumnasPlantilla } from "@/lib/variable-resolver";
import { repairMojibakeBytes } from "@/lib/reply-text";
import { MAX_FILE_ROWS } from "../../supabase/functions/_shared/funny-ai-rules";

export type AiChat = { id: string; title: string; created_at: string; updated_at: string };
export type AiMessage = { id: string; role: "user" | "assistant" | "tool"; content: string; cards: AiCard[] | null; attachment: { file_id: string; name: string; rows: number } | null; created_at: string };
export type MetricsRow = { id: string; nombre: string; estado: string; enviados: number; contactados: number; respuestas: number; positivas: number; rebotes: number; tasa_respuesta: number; tasa_rebote: number };
export type AiCard =
  | { type: "metrics"; campaign_id: string | null; totales: Omit<MetricsRow, "id" | "nombre" | "estado">; campanas: MetricsRow[]; serie: { dia: string; envios: number; respuestas: number }[] | null }
  | { type: "action"; action_id: string; detail: string[] };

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

/** Chats agrupados como en el diseño: Hoy, Ayer, Últimos 7 días, Anteriores. */
export function agruparChats(chats: AiChat[], now = new Date()): { label: string; chats: AiChat[] }[] {
  const d0 = new Date(now); d0.setHours(0, 0, 0, 0);
  const ayer = d0.getTime() - 86_400_000;
  const semana = d0.getTime() - 6 * 86_400_000;
  const g: Record<string, AiChat[]> = { Hoy: [], Ayer: [], "Últimos 7 días": [], Anteriores: [] };
  for (const c of [...chats].sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))) {
    const t = Date.parse(c.updated_at);
    g[t >= d0.getTime() ? "Hoy" : t >= ayer ? "Ayer" : t >= semana ? "Últimos 7 días" : "Anteriores"].push(c);
  }
  return Object.entries(g).filter(([, v]) => v.length).map(([label, v]) => ({ label, chats: v }));
}

export const SUGERENCIAS = {
  crear: [
    { icon: "campana", text: "Crea una campaña para agencias de marketing de Madrid con 3 correos" },
    { icon: "leads", text: "Te subo mis leads: prepárame una campaña para ellos" },
    { icon: "editar", text: "Reescribe la secuencia de mi última campaña para que suene más cercana" },
  ],
  analizar: [
    { icon: "grafica", text: "¿Cómo han ido mis campañas los últimos 30 días?" },
    { icon: "rebote", text: "¿Qué campaña tiene más rebotes y qué hago?" },
    { icon: "comparar", text: "Compara mis dos mejores campañas y dime qué copiar" },
  ],
} as const;

export const pctEs = (n: number) => `${(Math.round(n * 10) / 10).toLocaleString("es-ES")}%`;
export const nEs = (n: number) => Number(n || 0).toLocaleString("es-ES");
