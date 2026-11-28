import { Check, ChartNoAxesColumn, ChevronRight, Link2, Mail, MessageSquare, UserPlus, Users, Zap } from "lucide-react";
import { FLOW_TEMPLATES, STEP_META, type FlowTemplate, type LiStep } from "@/lib/linkedin";
import { LinkedInLogo } from "./LinkedInLogo";
import { MailMark } from "./BrandMarks";

/** Días de espera del flujo (suma de esperas). */
const flowDays = (t: FlowTemplate) => t.steps.reduce((s, x) => s + (Number(x.delay_days) || 0), 0);

const TILE = "flex h-14 w-14 flex-shrink-0 self-start items-center justify-center rounded-2xl bg-violet-100/80 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300";

/** Icono grande de cada flujo (a la izquierda de la tarjeta). */
function FlowIcon({ id }: { id: string }) {
  if (id === "multicanal") {
    return (
      <span className="flex flex-shrink-0 items-center gap-1 self-start pt-1">
        <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-sky-50 dark:bg-sky-500/10"><LinkedInLogo size={28} className="rounded-md" /></span>
        <span className="text-sm font-semibold text-slate-500">+</span>
        <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-white shadow-sm ring-1 ring-slate-200/70 dark:bg-white/90"><MailMark size={26} /></span>
      </span>
    );
  }
  if (id === "solo-correo") return <span className={`${TILE} bg-white shadow-sm ring-1 ring-slate-200/70 dark:bg-white/90`}><MailMark size={34} /></span>;
  const Icon = id === "sin-nota" ? UserPlus : id === "solo-conectar" ? Link2 : id === "contactos" ? Users : Zap;
  return <span className={TILE}><Icon className="h-7 w-7" strokeWidth={1.8} /></span>;
}

/** Cada paso de la línea del flujo, como en el diseño. */
function StepDot({ step, followUp }: { step: LiStep; followUp: boolean }) {
  const base = "flex h-9 w-9 items-center justify-center rounded-full";
  const label = followUp ? "Correo de seguimiento" : STEP_META[step.kind].label;
  const inner = (() => {
    switch (step.kind) {
      case "visit": return <span className={`${base} bg-sky-100 dark:bg-sky-500/15`}><LinkedInLogo size={20} className="rounded-[5px]" /></span>;
      case "invite": return <span className={`${base} bg-violet-100 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300`}><UserPlus className="h-[18px] w-[18px]" /></span>;
      case "message": return <span className={`${base} bg-emerald-100 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300`}><MessageSquare className="h-[18px] w-[18px]" /></span>;
      case "email": return followUp
        ? <span className={`${base} bg-emerald-100 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300`}><Mail className="h-[18px] w-[18px]" /></span>
        : <span className={`${base} bg-white shadow-sm ring-1 ring-slate-200 dark:bg-white/90`}><MailMark size={20} /></span>;
    }
  })();
  return <span title={label} className="flex">{inner}<span className="sr-only">{label}</span></span>;
}

function FlowLine({ t }: { t: FlowTemplate }) {
  return (
    <div className="flex flex-wrap items-center gap-x-0.5 gap-y-2">
      {t.steps.map((s, i) => (
        <span key={i} className="flex items-center gap-0.5">
          {i > 0 && <ChevronRight className="h-4 w-4 text-slate-700 dark:text-slate-400" strokeWidth={2.4} aria-hidden />}
          <StepDot step={s} followUp={s.kind === "email" && !(s.subject || "").trim() && t.steps.slice(0, i).some((x) => x.kind === "email")} />
        </span>
      ))}
    </div>
  );
}

const BADGE: Record<string, string> = {
  multicanal: "bg-amber-100 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
};

export function FlowTemplatePicker({ value, onChange }: { value: string; onChange: (id: string) => void }) {
  return (
    <div role="radiogroup" aria-label="Flujo de la campaña" className="grid gap-4 md:grid-cols-2">
      {FLOW_TEMPLATES.map((t) => {
        const on = value === t.id;
        const days = flowDays(t);
        const n = (k: string) => t.steps.filter((s) => s.kind === k).length;
        const msgs = n("message"), mails = n("email");
        return (
          <button key={t.id} type="button" role="radio" aria-checked={on} onClick={() => onChange(t.id)}
            className={`group relative flex flex-col gap-3 rounded-2xl border-2 p-4 sm:flex-row sm:gap-4 text-left transition-all duration-200 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-violet-300/50 sm:p-5 ${on
              ? "border-violet-500 bg-white shadow-[0_12px_36px_-14px_rgba(124,58,237,0.55)] dark:bg-card"
              : "border-violet-100/90 bg-white/75 hover:-translate-y-0.5 hover:border-violet-300 hover:bg-white hover:shadow-md dark:border-border dark:bg-card/70"}`}>
            <span className={`absolute right-4 top-4 flex h-6 w-6 items-center justify-center rounded-full border-2 transition-colors ${on ? "border-violet-600 bg-violet-600 text-white" : "border-slate-300 bg-white dark:border-slate-600 dark:bg-transparent"}`}>
              {on && <Check className="h-3.5 w-3.5" strokeWidth={3.2} />}
            </span>
            <FlowIcon id={t.id} />
            <div className="min-w-0 flex-1 space-y-2.5">
              <div className="pr-8">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                  <p className="text-[17px] font-bold tracking-tight text-[#16122e] dark:text-foreground">{t.name}</p>
                  {t.badge && <span className={`rounded-md px-2 py-0.5 text-xs font-semibold ${BADGE[t.id] || "bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300"}`}>{t.badge}</span>}
                </div>
                <p className="mt-1 text-sm leading-snug text-slate-600 dark:text-muted-foreground">{t.description}</p>
              </div>
              <FlowLine t={t} />
              <p className="flex flex-wrap items-center gap-x-1.5 text-[13px] text-slate-600 dark:text-muted-foreground">
                <ChartNoAxesColumn className="h-4 w-4 text-slate-500" />
                <span>{t.steps.length} pasos</span>
                <span aria-hidden>·</span><span>{days} días de espera</span>
                {msgs > 0 && <><span aria-hidden>·</span><span>{msgs} mensaje{msgs === 1 ? "" : "s"}</span></>}
                {mails > 0 && <><span aria-hidden>·</span><span>{mails} correo{mails === 1 ? "" : "s"}</span></>}
              </p>
            </div>
          </button>
        );
      })}
    </div>
  );
}
