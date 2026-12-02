// Ir y volver entre Leads y el procesamiento de búsquedas de Apollo (02-12-2026). Sin pestaña de
// "Contactos": en Leads sale el botón "Procesamiento de leads"; dentro, "Volver a Leads".
import { ArrowLeft, Sparkles } from "lucide-react";

export function LeadsViewSwitch({ value, onChange }: { value: "contactos" | "procesar"; onChange: (v: "contactos" | "procesar") => void }) {
  if (value === "procesar") {
    return (
      <button type="button" onClick={() => onChange("contactos")}
        className="inline-flex h-10 w-fit items-center gap-2 rounded-xl px-3 text-[14px] font-semibold text-slate-600 transition-colors hover:bg-violet-50 hover:text-violet-700 dark:text-muted-foreground dark:hover:bg-muted">
        <ArrowLeft className="h-4 w-4" /> Volver a Leads
      </button>
    );
  }
  return (
    <button type="button" onClick={() => onChange("procesar")}
      className="inline-flex h-9 w-fit items-center gap-2 rounded-lg bg-white px-3.5 text-[13.5px] font-semibold text-violet-700 shadow-sm ring-1 ring-violet-200 transition-colors hover:bg-violet-50 dark:bg-card dark:text-violet-300 dark:ring-border">
      <Sparkles className="h-4 w-4" /> Procesamiento de leads
    </button>
  );
}
