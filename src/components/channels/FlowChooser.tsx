// Elegir el flujo al crear una campaña (02-12-2026): plantillas (con "Desde cero" a todo lo ancho) o
// "Flujos guardados" del usuario, con un botón para pasar de una a otra. Igual en LinkedIn y en WhatsApp.
import { useEffect, useState } from "react";
import { Bookmark, LayoutTemplate, Target } from "lucide-react";
import type { FlowTemplate } from "@/lib/linkedin";
import { SAVED_PREFIX, savedToTemplate, type SavedFlow } from "@/lib/saved-flows";
import { FlowTemplatePicker } from "@/components/linkedin/FlowTemplatePicker";

export function FlowChooser({ value, onChange, templates, scratch, saved, onRemove, wide = [] }: {
  value: string; onChange: (id: string) => void;
  templates: FlowTemplate[]; scratch: FlowTemplate; saved: SavedFlow[] | null;
  onRemove: (id: string) => void; wide?: string[];
}) {
  const [view, setView] = useState<"templates" | "saved">("templates");
  const count = saved?.length || 0;
  // Si el elegido es uno guardado (o se acaba de borrar el último), se enseña la pestaña que toca.
  useEffect(() => { if (value.startsWith(SAVED_PREFIX)) setView("saved"); }, [value]);
  useEffect(() => { if (view === "saved" && saved && !saved.length && value.startsWith(SAVED_PREFIX)) setView("templates"); }, [saved, view, value]);

  const tab = (k: "templates" | "saved", label: string, Icon: typeof Bookmark, n?: number) => (
    <button type="button" role="tab" aria-selected={view === k} onClick={() => setView(k)}
      className={`inline-flex h-10 items-center gap-2 rounded-xl px-4 text-[14px] font-semibold transition-colors ${view === k
        ? "bg-white text-violet-700 shadow-sm ring-1 ring-violet-200 dark:bg-card dark:text-violet-300 dark:ring-border"
        : "text-slate-600 hover:bg-white/70 hover:text-violet-700 dark:hover:text-[#AD86EA] dark:text-muted-foreground dark:hover:bg-card/60"}`}>
      <Icon className="h-4 w-4" /> {label}
      {n !== undefined && <span className={`rounded-md px-1.5 py-0.5 text-xs tabular-nums ${view === k ? "bg-violet-100 text-violet-700 dark:bg-violet-500/20 dark:text-violet-300" : "bg-slate-200/70 text-slate-600 dark:bg-muted dark:text-muted-foreground"}`}>{n}</span>}
    </button>
  );

  return (
    <div className="relative mt-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="flex items-center gap-2.5 text-xl font-bold tracking-tight text-[#16122e] dark:text-foreground sm:text-[22px]">
          <Target className="h-6 w-6 text-violet-600 dark:text-[#AA80F3]" /> {view === "saved" ? "Tus flujos guardados" : "Elige un flujo de campaña"}
        </h3>
        <div role="tablist" aria-label="Tipo de flujo" className="flex gap-1 rounded-2xl bg-violet-100/60 p-1 dark:bg-muted/50">
          {tab("templates", "Plantillas", LayoutTemplate)}
          {tab("saved", "Flujos guardados", Bookmark, count)}
        </div>
      </div>

      <div className="mt-4">
        {view === "templates" ? (
          <FlowTemplatePicker value={value} onChange={onChange} templates={[...templates, scratch]} wide={[...wide, scratch.id]} />
        ) : saved === null ? (
          <div className="h-32 animate-pulse rounded-2xl bg-white/60 dark:bg-card/50" />
        ) : saved.length ? (
          <FlowTemplatePicker value={value} onChange={onChange} templates={saved.map(savedToTemplate)} wide={[]} onRemove={onRemove} />
        ) : (
          <div className="flex flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-violet-200 bg-white/60 px-6 py-10 text-center dark:border-border dark:bg-card/50">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-violet-100 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300"><Bookmark className="h-6 w-6" /></span>
            <p className="font-semibold text-[#16122e] dark:text-foreground">Aún no tienes flujos guardados</p>
            <p className="max-w-md text-[13.5px] text-slate-600 dark:text-muted-foreground">Dentro de una campaña, en Secuencia, pulsa «Guardar flujo» y lo tendrás aquí con sus pasos, textos y esperas.</p>
            <button type="button" onClick={() => { setView("templates"); onChange(scratch.id); }} className="mt-1 text-[13.5px] font-semibold text-violet-700 hover:underline dark:text-violet-300">Empezar desde cero</button>
          </div>
        )}
      </div>
    </div>
  );
}
