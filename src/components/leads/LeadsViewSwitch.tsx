// Las dos vistas de Leads (02-12-2026): tus contactos y el procesamiento de búsquedas de Apollo.
import { Sparkles, Users } from "lucide-react";

export function LeadsViewSwitch({ value, onChange }: { value: "contactos" | "procesar"; onChange: (v: "contactos" | "procesar") => void }) {
  const tab = (k: "contactos" | "procesar", label: string, Icon: typeof Users) => (
    <button type="button" role="tab" aria-selected={value === k} onClick={() => onChange(k)}
      className={`inline-flex h-10 items-center gap-2 rounded-xl px-4 text-[14px] font-semibold transition-colors ${value === k
        ? "bg-white text-violet-700 shadow-sm ring-1 ring-violet-200 dark:bg-card dark:text-violet-300 dark:ring-border"
        : "text-slate-600 hover:text-violet-700 dark:text-muted-foreground"}`}>
      <Icon className="h-4 w-4" /> {label}
    </button>
  );
  return (
    <div role="tablist" aria-label="Vista de Leads" className="flex w-fit gap-1 rounded-2xl bg-violet-100/60 p-1 dark:bg-muted/50">
      {tab("contactos", "Contactos", Users)}
      {tab("procesar", "Procesamiento de leads", Sparkles)}
    </div>
  );
}
