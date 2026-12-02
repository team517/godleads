// Subir contactos desde Excel (02-12-2026): la primera hoja del .xlsx se pasa a texto separado por
// tabuladores, el mismo formato que ya entiende el lector de CSV (parseCsv detecta el tabulador).
// La librería se carga solo al subir un Excel, para no hacer más pesada la web.

export const SPREADSHEET_ACCEPT = ".csv,.xlsx,text/csv,text/plain,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export const isXlsx = (f: File) => /\.xlsx$/i.test(f.name) || f.type === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
export const isOldXls = (f: File) => /\.xls$/i.test(f.name);

/** Una celda de Excel → texto (números sin decimales sobrantes, fechas en ISO, sin saltos ni tabuladores). */
export function cellText(v: unknown): string {
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return isNaN(v.getTime()) ? "" : v.toISOString().slice(0, 10);
  if (typeof v === "number") return Number.isInteger(v) ? String(v) : String(v);
  return String(v).replace(/[\t\r\n]+/g, " ").trim();
}

/** Filas de una hoja → texto con tabuladores (quita filas vacías). */
export function rowsToTsv(rows: unknown[][]): string {
  return rows.map((r) => r.map(cellText)).filter((r) => r.some((c) => c !== "")).map((r) => r.join("\t")).join("\n");
}

// FileReader funciona en todos los navegadores (y en las pruebas, donde File no trae .text()/.arrayBuffer()).
const readAs = <T,>(f: Blob, how: "text" | "buffer") => new Promise<T>((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result as T);
  r.onerror = () => reject(r.error || new Error("No se ha podido leer el archivo."));
  if (how === "text") r.readAsText(f); else r.readAsArrayBuffer(f);
});

/** Archivo subido (CSV o Excel) → texto para el importador. */
export async function readContactsFile(f: File): Promise<string> {
  if (isOldXls(f)) throw new Error("Ese Excel es del formato antiguo (.xls). Ábrelo y guárdalo como .xlsx o CSV.");
  if (!isXlsx(f)) return await readAs<string>(f, "text");
  const { readSheet } = await import("read-excel-file/browser");
  try {
    const rows = await readSheet(await readAs<ArrayBuffer>(f, "buffer"));
    return rowsToTsv(rows as unknown[][]);
  } catch {
    throw new Error("No se ha podido leer el Excel. Comprueba que no tiene contraseña o guárdalo como CSV.");
  }
}
