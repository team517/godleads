import { Check, ChevronRight, Plus } from "lucide-react";
import { FLOW_TEMPLATES, STEP_META, type FlowTemplate } from "@/lib/linkedin";
import { STEP_ICON, STEP_TONE } from "./step-style";

/** Días que tarda el flujo, más o menos (suma de esperas). */
const flowDays = (t: FlowTemplate) => t.steps.reduce((s, x) => s + (Number(x.delay_days) || 0), 0);

function FlowLine({ t }: { t: FlowTemplate }) {
  if (!t.steps.length) {
    return (
      <div className="flex items-center gap-1.5">
        <span className="flex h-8 w-8 items-center justify-center rounded-full border border-dashed text-muted-foreground"><Plus className="h-4 w-4" /></span>
        <span className="text-xs text-muted-foreground">Añade tus pasos</span>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-y-1.5">
      {t.steps.map((s, i) => {
        const Icon = STEP_ICON[s.kind];
        return (
          <span key={i} className="flex items-center">
            {i > 0 && <ChevronRight className="mx-0.5 h-3.5 w-3.5 text-muted-foreground/50" aria-hidden />}
            <span title={STEP_META[s.kind].label} className={`flex h-8 w-8 items-center justify-center rounded-full ring-1 ${STEP_TONE[s.kind]}`}>
              <Icon className="h-4 w-4" />
              <span className="sr-only">{STEP_META[s.kind].label}</span>
            </span>
          </span>
        );
      })}
    </div>
  );
}

export function FlowTemplatePicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  return (
    <div role="radiogroup" aria-label="Flujo de la campaña" className="grid gap-2.5 sm:grid-cols-2">
      {FLOW_TEMPLATES.map((t) => {
        const on = value === t.id;
        const days = flowDays(t);
        const counts = t.steps.reduce<Record<string, number>>((m, s) => ({ ...m, [s.kind]: (m[s.kind] || 0) + 1 }), {});
        return (
          <button key={t.id} type="button" role="radio" aria-checked={on} onClick={() => onChange(t.id)}
            className={`group relative flex flex-col gap-3 rounded-2xl border bg-card p-4 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary ${on ? "border-primary shadow-md shadow-primary/10 ring-1 ring-primary" : "hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-sm"}`}>
            <span className={`absolute right-3 top-3 flex h-5 w-5 items-center justify-center rounded-full border transition-colors ${on ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background"}`}>
              {on && <Check className="h-3 w-3" strokeWidth={3} />}
            </span>
            <div className="pr-7">
              <div className="flex flex-wrap items-center gap-2">
                <p className={`font-semibold ${on ? "text-primary" : "text-foreground"}`}>{t.name}</p>
                {t.badge && (
                  <span className={`rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold ${t.id === "multicanal" ? "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300" : "bg-primary/10 text-primary"}`}>{t.badge}</span>
                )}
              </div>
              <p className="mt-1 text-xs leading-relaxed text-muted-foreground">{t.description}</p>
            </div>
            <FlowLine t={t} />
            {t.steps.length > 0 && (
              <p className="text-[11px] text-muted-foreground">
                {t.steps.length} pasos · {days} días de espera
                {counts.message ? ` · ${counts.message} mensaje${counts.message === 1 ? "" : "s"}` : ""}
                {counts.email ? ` · ${counts.email} correo` : ""}
              </p>
            )}
          </button>
        );
      })}
    </div>
  );
}
