import { useRef } from "react";
import { ArrowDown, ArrowUp, Clock, Eye, Mail, MessageSquare, Plus, Trash2, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { delayLabel, INVITE_NOTE_MAX, renderText, SAMPLE_LEAD, STEP_META, VARIABLES, type LiStep, type StepKind } from "@/lib/linkedin";

import { STEP_ICON as ICON, STEP_TONE as TONE } from "./step-style";

function StepBody({ step, onBody, onSubject, threaded = false }: { step: LiStep; onBody: (v: string) => void; onSubject: (v: string) => void; threaded?: boolean }) {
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
  const isEmail = step.kind === "email";
  const preview = renderText(step.body, SAMPLE_LEAD);
  const previewSubject = isEmail ? renderText(step.subject || "", SAMPLE_LEAD) : "";
  const over = isInvite && step.body.length > INVITE_NOTE_MAX;
  const previewOver = isInvite && preview.length > INVITE_NOTE_MAX;

  return (
    <div className="grid gap-3 lg:grid-cols-2">
      <div className="space-y-2">
        {isEmail && (
          <Input value={step.subject || ""} onChange={(e) => onSubject(e.target.value)} maxLength={250} placeholder={threaded ? "Asunto (vacío = responde en el mismo hilo)" : "Asunto del correo"}
            className="rounded-xl border-amber-300/70 bg-background font-medium focus-visible:ring-amber-300/40" aria-label="Asunto del correo" />
        )}
        <Textarea
          ref={ref}
          value={step.body}
          onChange={(e) => onBody(e.target.value)}
          rows={isInvite ? 4 : 6}
          placeholder={isInvite ? "Nota opcional. Sin nota, LinkedIn deja enviar más invitaciones." : isEmail ? "Texto del correo. Se añade la firma de tu buzón." : "Escribe el mensaje…"}
          className={`resize-y rounded-xl border-primary/40 bg-background text-[15px] leading-relaxed focus-visible:border-primary focus-visible:ring-primary/30 ${over ? "border-destructive focus-visible:ring-destructive" : ""}`}
        />
        <div className="flex flex-wrap items-center gap-1.5">
          {VARIABLES.map((v) => (
            <button key={v.key} type="button" onClick={() => insert(v.key)}
              className="rounded-full border border-primary/30 bg-background px-3 py-1 text-xs font-medium text-primary transition-colors hover:border-primary/60 hover:bg-primary/5">
              + {v.label}
            </button>
          ))}
          {isInvite && (
            <span className={`ml-auto text-xs tabular-nums ${over ? "font-semibold text-destructive" : "text-muted-foreground"}`}>{step.body.length}/{INVITE_NOTE_MAX}</span>
          )}
        </div>
      </div>
      <div className="rounded-xl border bg-muted/20 p-4">
        <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Así le llega a {SAMPLE_LEAD.first_name} ({SAMPLE_LEAD.company_name})</p>
        {isEmail && <p className="mb-2 border-b pb-2 text-sm font-semibold text-foreground">{previewSubject || <span className="font-normal italic text-muted-foreground">{threaded ? "Re: (asunto del correo anterior)" : "Sin asunto"}</span>}</p>}
        {preview
          ? <p className="whitespace-pre-wrap text-[15px] leading-relaxed text-foreground">{preview}</p>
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
  const add = (kind: StepKind) => onChange([...steps, { step_order: steps.length, kind, delay_days: steps.length ? (kind === "message" ? 2 : kind === "email" ? 3 : 1) : 0, body: "", subject: "" }]);
  const hasInvite = steps.some((s) => s.kind === "invite");

  return (
    <div className="space-y-0">
      {steps.map((s, i) => {
        const Icon = ICON[s.kind];
        return (
          <div key={s.id || `n-${i}`} className="relative pl-14 sm:pl-16">
            {/* raíl */}
            <span className="absolute bottom-0 left-[23px] top-0 w-px bg-border sm:left-[27px]" aria-hidden />
            {/* espera */}
            <div className="relative flex flex-wrap items-center gap-2.5 py-3 text-sm text-muted-foreground">
              <span className="absolute -left-[45px] flex h-7 w-7 items-center justify-center rounded-full bg-background text-muted-foreground sm:-left-[51px]"><Clock className="h-4 w-4" /></span>
              <span>Esperar</span>
              <Input type="number" min={0} max={60} value={s.delay_days}
                onChange={(e) => set(i, { delay_days: Math.max(0, Math.min(60, Math.round(Number(e.target.value) || 0))) })}
                className="h-9 w-16 rounded-xl bg-background text-center text-sm font-medium" aria-label={`Días de espera antes del paso ${i + 1}`} />
              <span>días</span>
              <span className="rounded-lg bg-muted px-2.5 py-1 text-xs font-medium text-foreground/80">{delayLabel(steps, i)}</span>
            </div>
            {/* paso */}
            <div className="relative rounded-2xl border bg-card p-4 shadow-sm sm:p-5">
              <span className={`absolute -left-[56px] top-3.5 flex h-12 w-12 items-center justify-center rounded-full ring-4 sm:-left-[64px] sm:h-14 sm:w-14 ${TONE[s.kind]}`}><Icon className="h-5 w-5 sm:h-6 sm:w-6" /></span>
              <div className={`flex items-start justify-between gap-3 ${s.kind !== "visit" ? "mb-4" : ""}`}>
                <div className="min-w-0">
                  <p className="text-base font-semibold text-foreground">Paso {i + 1} · {STEP_META[s.kind].label}</p>
                  <p className="text-sm text-muted-foreground">{STEP_META[s.kind].help}</p>
                </div>
                {!locked && (
                  <div className="flex flex-shrink-0 items-center gap-1">
                    <Button variant="ghost" size="icon" className="h-8 w-8 text-primary hover:bg-primary/10 hover:text-primary disabled:text-muted-foreground/40" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Subir"><ArrowUp className="h-4 w-4" /></Button>
                    <Button variant="ghost" size="icon" className="h-8 w-8 text-primary hover:bg-primary/10 hover:text-primary disabled:text-muted-foreground/40" disabled={i === steps.length - 1} onClick={() => move(i, 1)} aria-label="Bajar"><ArrowDown className="h-4 w-4" /></Button>
                    <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:bg-destructive/10 hover:text-destructive" onClick={() => remove(i)} aria-label="Quitar paso"><Trash2 className="h-4 w-4" /></Button>
                  </div>
                )}
              </div>
              {s.kind !== "visit" && <StepBody step={s} onBody={(v) => set(i, { body: v })} onSubject={(v) => set(i, { subject: v })} threaded={steps.slice(0, i).some((x) => x.kind === "email")} />}
            </div>
          </div>
        );
      })}

      {!locked ? (
        <div className="relative pl-14 pt-4 sm:pl-16">
          <span className="absolute left-[23px] top-0 h-4 w-px bg-border sm:left-[27px]" aria-hidden />
          <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-dashed p-3">
            <span className="mr-1 flex items-center gap-1.5 text-xs font-medium text-muted-foreground"><Plus className="h-3.5 w-3.5" /> Añadir paso</span>
            <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => add("visit")}><Eye className="h-3.5 w-3.5" /> Visitar perfil</Button>
            <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => add("invite")} disabled={hasInvite} title={hasInvite ? "Ya hay una invitación" : undefined}><UserPlus className="h-3.5 w-3.5" /> Invitación</Button>
            <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => add("message")}><MessageSquare className="h-3.5 w-3.5" /> Mensaje</Button>
            <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => add("email")}><Mail className="h-3.5 w-3.5" /> Correo</Button>
          </div>
        </div>
      ) : (
        <p className="pl-14 pt-4 text-xs text-muted-foreground sm:pl-16">La campaña ya está en marcha: puedes cambiar textos y esperas, pero no añadir, quitar ni reordenar pasos.</p>
      )}
    </div>
  );
}
