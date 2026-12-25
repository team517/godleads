// Archivo de leads (CSV o Excel) → texto CSV para la importación en formato plantilla.
import { isOldXls, isXlsx, readContactsFile } from "@/lib/spreadsheet";

export const LEAD_FILE_ACCEPT = ".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** null si el archivo sirve; si no, el motivo en palabras del usuario. */
export function leadFileProblem(f: File): string | null {
  if (isOldXls(f)) return "Ese Excel es del formato antiguo (.xls). Ábrelo y guárdalo como .xlsx o CSV.";
  if (!isXlsx(f) && !/\.csv$/i.test(f.name) && f.type !== "text/csv") return `«${f.name}» no es un CSV ni un Excel (.xlsx).`;
  if (f.size === 0) return `«${f.name}» está vacío.`;
  return null;
}

const quote = (v: string) => (/[",;\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
/** Texto con tabuladores (lo que sale de un Excel) → CSV con comas, sin que una coma parta una celda. */
export const tsvToCsv = (tsv: string) => tsv.split("\n").map((l) => l.split("\t").map(quote).join(",")).join("\n");

const readBuffer = (f: File) => new Promise<ArrayBuffer>((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result as ArrayBuffer);
  r.onerror = () => reject(r.error || new Error("No se ha podido leer el archivo."));
  r.readAsArrayBuffer(f);
});

/** Lee el archivo. Un CSV guardado por Excel en Windows no viene en UTF-8: sin esto se rompen tildes y eñes. */
export async function readLeadFile(f: File): Promise<string> {
  const problem = leadFileProblem(f);
  if (problem) throw new Error(problem);
  if (isXlsx(f)) return tsvToCsv(await readContactsFile(f));
  const bytes = new Uint8Array(await readBuffer(f));
  try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); }
  catch { return new TextDecoder("windows-1252").decode(bytes); }
}
