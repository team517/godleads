import { useRef } from "react";
import { ArrowDown, ArrowUp, Clock, Eye, MessageSquare, Plus, Trash2, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { delayLabel, INVITE_NOTE_MAX, renderText, SAMPLE_LEAD, STEP_META, VARIABLES, type LiStep, type StepKind } from "@/lib/linkedin";

const ICON: Record<StepKind, typeof Eye> = { visit: Eye, invite: UserPlus, message: MessageSquare };
const TONE: Record<StepKind, string> = {
  visit: "bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300",
  invite: "bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300",
  message: "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
};

function StepBody({ step, onBody }: { step: LiStep; onBody: (v: string) => void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const insert = (key: string) => {
    const el = ref.current;
    const token = `{{${key}}}`;
    if (!el) { onBody(step.body + token); return; }
    const s = el.selectionStart ?? step.body.length, e = el.selectionEnd ?? step.body.length;
    const next = step.body.slice(0, s) + token + step.body.slice(e);
    onBody(next);
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(s + token.length, s + token.length); });
  };
  const isInvite = step.kind === "invite";
  const preview = renderText(step.body, SAMPLE_LEAD);
  const over = isInvite && step.body.length > INVITE_NOTE_MAX;
  const previewOver = isInvite && preview.length > INVITE_NOTE_MAX;

  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <div className="space-y-2">
        <Textarea
          ref={ref}
          value={step.body}
          onChange={(e) => onBody(e.target.value)}
          rows={isInvite ? 4 : 6}
          placeholder={isInvite ? "Nota opcional. Sin nota, LinkedIn deja enviar más invitaciones." : "Escribe el mensaje…"}
          className={`resize-y text-sm leading-relaxed ${over ? "border-destructive focus-visible:ring-destructive" : ""}`}
        />
        <div className="flex flex-wrap items-center gap-1.5">
          {VARIABLES.map((v) => (
            <button key={v.key} type="button" onClick={() => insert(v.key)}
              className="rounded-md border border-dashed border-primary/40 bg-primary/5 px-2 py-0.5 text-[11px] font-medium text-primary hover:bg-primary/10">
              + {v.label}
            </button>
          ))}
          {isInvite && (
            <span className={`ml-auto text-[11px] tabular-nums ${over ? "font-semibold text-destructive" : "text-muted-foreground"}`}>{step.body.length}/{INVITE_NOTE_MAX}</span>
          )}
        </div>
      </div>
      <div className="rounded-lg border bg-muted/30 p-3">
        <p className="mb-1.5 text-[10.5px] font-semibold uppercase tracking-wide text-muted-foreground">Así le llega a {SAMPLE_LEAD.first_name} ({SAMPLE_LEAD.company_name})</p>
        {preview
          ? <p className="whitespace-pre-wrap text-sm leading-relaxed text-foreground">{preview}</p>
          : <p className="text-sm italic text-muted-foreground">{isInvite ? "Invitación sin nota." : "Mensaje vacío."}</p>}
        {previewOver && <p className="mt-2 text-[11px] text-amber-700 dark:text-amber-400">Con nombres largos puede pasar de {INVITE_NOTE_MAX}: se recortará en una palabra.</p>}
      </div>
    </div>
  );
}

/**
 * La secuencia de una campaña. `locked` = ya lanzada: se pueden cambiar textos y esperas, pero no
 * añadir, quitar ni reordenar pasos (cada contacto va por un paso concreto).
 */
export function SequenceEditor({ steps, onChange, locked }: { steps: LiStep[]; onChange: (s: LiStep[]) => void; locked: boolean }) {
  const set = (i: number, patch: Partial<LiStep>) => onChange(steps.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= steps.length) return;
    const next = [...steps];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next.map((s, k) => ({ ...s, step_order: k })));
  };
  const remove = (i: number) => onChange(steps.filter((_, j) => j !== i).map((s, k) => ({ ...s, step_order: k })));
  const add = (kind: StepKind) => onChange([...steps, { step_order: steps.length, kind, delay_days: steps.length ? (kind === "message" ? 2 : 1) : 0, body: "" }]);
  const hasInvite = steps.some((s) => s.kind === "invite");

  return (
    <div className="space-y-0">
      {steps.map((s, i) => {
        const Icon = ICON[s.kind];
        return (
          <div key={s.id || `n-${i}`} className="relative pl-12">
            {/* raíl */}
            <span className="absolute bottom-0 left-[19px] top-0 w-px bg-border" aria-hidden />
            {/* espera */}
            <div className="relative flex flex-wrap items-center gap-2 py-3 text-xs text-muted-foreground">
              <span className="absolute -left-[37px] flex h-6 w-6 items-center justify-center rounded-full border bg-background"><Clock className="h-3 w-3" /></span>
              <span>Esperar</span>
              <Input type="number" min={0} max={60} value={s.delay_days}
                onChange={(e) => set(i, { delay_days: Math.max(0, Math.min(60, Math.round(Number(e.target.value) || 0))) })}
                className="h-7 w-16 text-center text-xs" aria-label={`Días de espera antes del paso ${i + 1}`} />
              <span>días</span>
              <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-foreground/80">{delayLabel(steps, i)}</span>
            </div>
            {/* paso */}
            <div className="relative rounded-xl border bg-card p-4 shadow-sm">
              <span className={`absolute -left-[44px] top-4 flex h-9 w-9 items-center justify-center rounded-full ring-4 ring-background ${TONE[s.kind]}`}><Icon className="h-4 w-4" /></span>
              <div className="mb-3 flex items-start justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold">Paso {i + 1} · {STEP_META[s.kind].label}</p>
                  <p className="text-xs text-muted-foreground">{STEP_META[s.kind].help}</p>
                </div>
                {!locked && (
                  <div className="flex flex-shrink-0 items-center gap-0.5">
                    <Button variant="ghost" size="icon" className="h-7 w-7" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Subir"><ArrowUp className="h-3.5 w-3.5" /></Button>
                    <Button variant="ghost" size="icon" className="h-7 w-7" disabled={i === steps.length - 1} onClick={() => move(i, 1)} aria-label="Bajar"><ArrowDown className="h-3.5 w-3.5" /></Button>
                    <Button variant="ghost" size="icon" className="h-7 w-7 text-muted-foreground hover:text-destructive" onClick={() => remove(i)} aria-label="Quitar paso"><Trash2 className="h-3.5 w-3.5" /></Button>
                  </div>
                )}
              </div>
              {s.kind !== "visit" && <StepBody step={s} onBody={(v) => set(i, { body: v })} />}
            </div>
          </div>
        );
      })}

      {!locked ? (
        <div className="relative pl-12 pt-4">
          <span className="absolute left-[19px] top-0 h-4 w-px bg-border" aria-hidden />
          <div className="flex flex-wrap items-center gap-2 rounded-xl border border-dashed p-3">
            <span className="mr-1 flex items-center gap-1.5 text-xs font-medium text-muted-foreground"><Plus className="h-3.5 w-3.5" /> Añadir paso</span>
            <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => add("visit")}><Eye className="h-3.5 w-3.5" /> Visitar perfil</Button>
            <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => add("invite")} disabled={hasInvite} title={hasInvite ? "Ya hay una invitación" : undefined}><UserPlus className="h-3.5 w-3.5" /> Invitación</Button>
            <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => add("message")}><MessageSquare className="h-3.5 w-3.5" /> Mensaje</Button>
          </div>
        </div>
      ) : (
        <p className="pl-12 pt-4 text-xs text-muted-foreground">La campaña ya está en marcha: puedes cambiar textos y esperas, pero no añadir, quitar ni reordenar pasos.</p>
      )}
    </div>
  );
}
