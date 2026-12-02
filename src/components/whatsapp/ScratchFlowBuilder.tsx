// "Desde cero" (02-12-2026): el usuario arma su flujo. Empieza siempre con un WhatsApp y cada seguimiento
// lo elige él: otro WhatsApp, un correo o un paso de LinkedIn (visitar, invitar o mensaje).
import { ArrowDown, Eye, MessageSquare, Plus, Trash2, UserPlus } from "lucide-react";
import { Input } from "@/components/ui/input";
import { FLOW_TEMPLATES, type LiStep, type StepKind } from "@/lib/linkedin";
import { WA_FLOW_TEMPLATES } from "@/lib/whatsapp";
import { LinkedInLogo } from "@/components/linkedin/LinkedInLogo";
import { MailMark } from "@/components/linkedin/BrandMarks";
import { WhatsAppLogo } from "./WhatsAppLogo";

export const SCRATCH_ID = "desde-cero";
export const SCRATCH_MAX_STEPS = 8;
const LI_KINDS: StepKind[] = ["visit", "invite", "message"];
export const isLinkedInKind = (k: StepKind) => LI_KINDS.includes(k);

// Textos de partida (se cambian después en la campaña), sacados de los flujos ya preparados.
const pick = (kind: StepKind, nth = 0) => [...WA_FLOW_TEMPLATES, ...FLOW_TEMPLATES].flatMap((t) => t.steps).filter((s) => s.kind === kind && (kind !== "email" || (s.subject || "").trim()))[nth];
const WA_TEXTS = (() => { const all = WA_FLOW_TEMPLATES.flatMap((t) => t.steps).filter((s) => s.kind === "whatsapp").map((s) => s.body); return [...new Set(all)]; })();
const EMAIL_FOLLOW = "{{first_name}}, te escribo de nuevo por si se te pasó mi mensaje. ¿Tiene sentido que lo hablemos o prefieres que te escriba más adelante?\n\nUn saludo,";

export function scratchStart(): LiStep[] {
  return [{ step_order: 0, kind: "whatsapp", delay_days: 0, body: WA_TEXTS[0] || "", subject: "" }];
}

/** Paso nuevo con texto de partida y una espera razonable. */
export function newScratchStep(steps: LiStep[], kind: StepKind): LiStep {
  const same = steps.filter((s) => s.kind === kind).length;
  let body = "", subject = "";
  if (kind === "whatsapp") body = WA_TEXTS[Math.min(same + 1, WA_TEXTS.length - 1)] || "";
  if (kind === "email") {
    const first = pick("email");
    if (same === 0) { body = first?.body || ""; subject = first?.subject || ""; } else body = EMAIL_FOLLOW; // vacío = mismo hilo
  }
  if (kind === "invite") body = pick("invite")?.body || "";
  if (kind === "message") body = FLOW_TEMPLATES.flatMap((t) => t.steps).filter((s) => s.kind === "message")[Math.min(same, 1)]?.body || "";
  const delay = kind === "visit" ? 1 : kind === "invite" ? 1 : kind === "message" ? 2 : 3;
  return { step_order: steps.length, kind, delay_days: delay, body, subject };
}

const LI_ACTIONS: { kind: StepKind; label: string; Icon: typeof Eye }[] = [
  { kind: "invite", label: "Invitación", Icon: UserPlus },
  { kind: "message", label: "Mensaje", Icon: MessageSquare },
  { kind: "visit", label: "Visitar perfil", Icon: Eye },
];

const NAME: Record<StepKind, string> = { whatsapp: "WhatsApp", email: "Correo", visit: "LinkedIn · Visitar perfil", invite: "LinkedIn · Invitación", message: "LinkedIn · Mensaje" };

function Logo({ kind, size = 26 }: { kind: StepKind; size?: number }) {
  if (kind === "whatsapp") return <WhatsAppLogo size={size} className="rounded-md" />;
  if (kind === "email") return <MailMark size={size} />;
  return <LinkedInLogo size={size} className="rounded-md" />;
}
const TILE: Record<string, string> = {
  whatsapp: "bg-green-50 dark:bg-green-500/10",
  email: "bg-white shadow-sm ring-1 ring-slate-200/70 dark:bg-white/90",
  li: "bg-sky-50 dark:bg-sky-500/10",
};
const tileOf = (k: StepKind) => (k === "whatsapp" ? TILE.whatsapp : k === "email" ? TILE.email : TILE.li);

export function ScratchFlowBuilder({ steps, onChange }: { steps: LiStep[]; onChange: (s: LiStep[]) => void }) {
  const renum = (s: LiStep[]) => s.map((x, i) => ({ ...x, step_order: i }));
  const set = (i: number, patch: Partial<LiStep>) => onChange(steps.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const remove = (i: number) => onChange(renum(steps.filter((_, j) => j !== i)));
  const add = (kind: StepKind) => { if (steps.length < SCRATCH_MAX_STEPS) onChange([...steps, newScratchStep(steps, kind)]); };
  const hasInvite = steps.some((s) => s.kind === "invite");
  const changeLi = (i: number, kind: StepKind) => {
    const fresh = newScratchStep(steps.filter((_, j) => j !== i), kind);
    set(i, { kind, body: fresh.body, subject: "" });
  };
  const full = steps.length >= SCRATCH_MAX_STEPS;

  return (
    <div className="rounded-2xl border-2 border-violet-200/90 bg-white/85 p-4 dark:border-border dark:bg-card/70 sm:p-5">
      <p className="text-[15px] font-semibold text-[#16122e] dark:text-foreground">Tu flujo</p>
      <p className="text-[13px] text-slate-600 dark:text-muted-foreground">Empieza con un WhatsApp. Después añade los seguimientos que quieras. Solo se envían a quien no haya contestado.</p>

      <ol className="mt-4 space-y-0">
        {steps.map((s, i) => (
          <li key={i}>
            {i > 0 && (
              <div className="flex items-center gap-2 py-1.5 pl-[18px] text-[13px] text-slate-600 dark:text-muted-foreground">
                <ArrowDown className="h-4 w-4 text-slate-400" />
                <span>si no contesta, esperar</span>
                <Input type="number" min={0} max={60} value={s.delay_days} aria-label={`Días de espera antes del paso ${i + 1}`}
                  onChange={(e) => set(i, { delay_days: Math.max(0, Math.min(60, Math.round(Number(e.target.value) || 0))) })}
                  className="h-8 w-14 rounded-lg bg-white px-1 text-center text-[13px] font-semibold dark:bg-background" />
                <span>días</span>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200/80 bg-white px-3 py-2.5 dark:border-border dark:bg-background">
              <span className={`flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl ${tileOf(s.kind)}`}><Logo kind={s.kind} /></span>
              <div className="min-w-0 flex-1">
                <p className="text-[14.5px] font-semibold text-[#16122e] dark:text-foreground">Paso {i + 1} · {isLinkedInKind(s.kind) ? "LinkedIn" : NAME[s.kind]}</p>
                {i === 0 && <p className="text-[12.5px] text-slate-500">Primer mensaje por WhatsApp</p>}
                {s.kind === "email" && i > 0 && <p className="text-[12.5px] text-slate-500">{steps.slice(0, i).some((x) => x.kind === "email") ? "Responde en el mismo hilo" : "Desde tu buzón, con tu firma"}</p>}
                {s.kind === "whatsapp" && i > 0 && <p className="text-[12.5px] text-slate-500">Recordatorio por WhatsApp</p>}
              </div>
              {isLinkedInKind(s.kind) && (
                <div role="radiogroup" aria-label="Acción de LinkedIn" className="flex flex-wrap gap-1">
                  {LI_ACTIONS.map(({ kind, label, Icon }) => {
                    const on = s.kind === kind;
                    const blocked = kind === "invite" && hasInvite && !on;
                    return (
                      <button key={kind} type="button" role="radio" aria-checked={on} disabled={blocked} title={blocked ? "Ya hay una invitación" : undefined}
                        onClick={() => changeLi(i, kind)}
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[12.5px] font-semibold transition-colors disabled:opacity-40 ${on ? "bg-[#0A66C2] text-white" : "bg-sky-50 text-[#0A66C2] hover:bg-sky-100 dark:bg-sky-500/10"}`}>
                        <Icon className="h-3.5 w-3.5" /> {label}
                      </button>
                    );
                  })}
                </div>
              )}
              {i > 0 && (
                <button type="button" onClick={() => remove(i)} aria-label={`Quitar paso ${i + 1}`}
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-destructive/10 hover:text-destructive"><Trash2 className="h-4 w-4" /></button>
              )}
            </div>
          </li>
        ))}
      </ol>

      <div className="mt-4 rounded-xl border border-dashed border-violet-300/80 p-3 dark:border-border">
        <p className="mb-2.5 flex items-center gap-1.5 text-[13px] font-semibold text-violet-700 dark:text-violet-300"><Plus className="h-4 w-4" /> {full ? `Máximo ${SCRATCH_MAX_STEPS} pasos` : "Añadir seguimiento"}</p>
        <div className="grid grid-cols-3 gap-2">
          {([["whatsapp", "WhatsApp"], ["email", "Correo"], [hasInvite ? "message" : "invite", "LinkedIn"]] as [StepKind, string][]).map(([kind, label]) => (
            <button key={label} type="button" disabled={full} onClick={() => add(kind)} aria-label={`Añadir ${label}`}
              className="flex flex-col items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-2 py-3 text-[13px] font-semibold text-[#16122e] transition hover:-translate-y-0.5 hover:border-violet-300 hover:shadow-md disabled:pointer-events-none disabled:opacity-40 dark:border-border dark:bg-background dark:text-foreground">
              <span className={`flex h-10 w-10 items-center justify-center rounded-xl ${tileOf(kind)}`}><Logo kind={kind} size={26} /></span>
              {label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
