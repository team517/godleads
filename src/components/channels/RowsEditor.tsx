import { useRef } from "react";
import { AlertCircle, CheckCircle2, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";

/* Contactos "por filas" (30-11-2026): una tabla como Excel. Se escribe cada contacto en su fila
   (Enter baja a la siguiente) o se pega un bloque copiado de Excel/Sheets: cada columna va a su sitio. */

export interface RowColumn { key: string; label: string; placeholder?: string; required?: boolean; className?: string; inputMode?: "text" | "tel" | "email" | "url" }
export type Row = Record<string, string>;
export type RowCheck = { ok: true; note?: string } | { ok: false; reason: string } | null;

export const emptyRows = (n = 5): Row[] => Array.from({ length: n }, () => ({}));
const isEmpty = (r: Row) => !Object.values(r).some((v) => (v || "").trim());

export function RowsEditor({ columns, rows, onChange, check }: {
  columns: RowColumn[]; rows: Row[]; onChange: (rows: Row[]) => void;
  /** null = fila vacía; ok o el motivo por el que no vale. */
  check: (row: Row) => RowCheck;
}) {
  const ref = useRef<HTMLTableSectionElement>(null);
  const focus = (r: number, c: number) => requestAnimationFrame(() => ref.current?.querySelector<HTMLInputElement>(`input[data-r="${r}"][data-c="${c}"]`)?.focus());
  const set = (r: number, key: string, v: string) => {
    const next = rows.map((row, i) => (i === r ? { ...row, [key]: v } : row));
    // Siempre queda una fila vacía al final para seguir escribiendo.
    if (r === next.length - 1 && v.trim()) next.push({});
    onChange(next);
  };
  const remove = (r: number) => {
    const next = rows.filter((_, i) => i !== r);
    onChange(next.length ? next : emptyRows(1));
  };
  // Pegar un bloque de Excel (tabuladores y saltos de línea): rellena desde la celda donde se pega.
  const paste = (r: number, c: number, e: React.ClipboardEvent<HTMLInputElement>) => {
    const text = e.clipboardData.getData("text/plain");
    if (!/[\t\n]/.test(text.trim())) return;
    e.preventDefault();
    const lines = text.replace(/\r/g, "").split("\n").filter((l) => l.trim());
    const next = rows.map((x) => ({ ...x }));
    lines.forEach((line, i) => {
      const cells = line.split("\t");
      const target = r + i;
      while (next.length <= target) next.push({});
      cells.forEach((v, j) => { const col = columns[c + j]; if (col) next[target][col.key] = v.trim(); });
    });
    if (!isEmpty(next[next.length - 1])) next.push({});
    onChange(next);
  };

  return (
    <div className="overflow-hidden rounded-xl border bg-card">
      <div className="max-h-[42dvh] overflow-auto">
        <table className="w-full min-w-[560px] border-collapse text-sm">
          <thead className="sticky top-0 z-10 bg-muted/70 backdrop-blur">
            <tr className="text-left text-[11.5px] font-semibold text-muted-foreground">
              <th className="w-9 px-2 py-2 text-center">#</th>
              {columns.map((c) => <th key={c.key} className={`px-2 py-2 ${c.className || ""}`}>{c.label}{c.required && <span className="text-destructive"> *</span>}</th>)}
              <th className="w-16 px-2 py-2" />
            </tr>
          </thead>
          <tbody ref={ref}>
            {rows.map((row, r) => {
              const st = check(row);
              return (
                <tr key={r} className="group border-t">
                  <td className="px-2 text-center text-xs tabular-nums text-muted-foreground">{r + 1}</td>
                  {columns.map((col, c) => (
                    <td key={col.key} className="p-0">
                      <input data-r={r} data-c={c} value={row[col.key] || ""} placeholder={r === 0 ? col.placeholder : ""} inputMode={col.inputMode}
                        onChange={(e) => set(r, col.key, e.target.value)} onPaste={(e) => paste(r, c, e)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") { e.preventDefault(); if (r === rows.length - 1) onChange([...rows, {}]); focus(r + 1, c); }
                          if (e.key === "ArrowDown" && r < rows.length - 1) { e.preventDefault(); focus(r + 1, c); }
                          if (e.key === "ArrowUp" && r > 0) { e.preventDefault(); focus(r - 1, c); }
                        }}
                        className="h-10 w-full border-0 bg-transparent px-2 text-sm outline-none placeholder:text-muted-foreground/60 focus:bg-primary/5 focus:ring-2 focus:ring-inset focus:ring-primary/40" />
                    </td>
                  ))}
                  <td className="px-2">
                    <div className="flex items-center justify-end gap-1">
                      {st && (st.ok
                        ? <Tooltip><TooltipTrigger asChild><CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-[#6FF6CC]" /></TooltipTrigger><TooltipContent className="text-xs">{st.note || "Listo"}</TooltipContent></Tooltip>
                        : <Tooltip><TooltipTrigger asChild><AlertCircle className="h-4 w-4 text-amber-500 dark:text-[#F6C879]" /></TooltipTrigger><TooltipContent className="max-w-xs text-xs">{"reason" in st ? st.reason : ""}</TooltipContent></Tooltip>)}
                      {!isEmpty(row) && (
                        <button type="button" onClick={() => remove(r)} className="rounded p-0.5 text-muted-foreground opacity-0 transition-opacity hover:text-destructive group-hover:opacity-100 focus-visible:opacity-100" aria-label={`Quitar fila ${r + 1}`}><X className="h-3.5 w-3.5" /></button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t bg-muted/30 px-3 py-2 text-[11.5px] text-muted-foreground">
        <span>Enter baja a la siguiente fila · puedes pegar varias filas copiadas de Excel o Google Sheets</span>
        <Button type="button" variant="ghost" size="sm" className="h-7 gap-1 text-xs" onClick={() => onChange([...rows, ...emptyRows(5)])}><Plus className="h-3.5 w-3.5" /> 5 filas más</Button>
      </div>
    </div>
  );
}
