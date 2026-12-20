import { useRef, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Clock, Eye, MessageSquare, Plus, Trash2, UserPlus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { delayLabel, INVITE_NOTE_MAX, renderText, SAMPLE_LEAD, STEP_META, VARIABLES, type LiStep, type StepKind } from "@/lib/linkedin";

import { STEP_ICON as ICON, STEP_TONE as TONE } from "./step-style";
import { LinkedInLogo } from "./LinkedInLogo";
import { MailMark } from "./BrandMarks";

type Meta = Record<string, { label: string; help: string }>;
// WhatsApp quitado (05-12-2026): ya no se puede añadir como paso.
const ALL_KINDS: StepKind[] = ["visit", "follow", "invite", "message", "email"];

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
          placeholder={isInvite ? "Nota opcional. Sin nota, LinkedIn deja enviar más invitaciones." : isEmail ? "Texto del correo. Se añade la firma de tu buzón." : step.kind === "whatsapp" ? "Escribe el WhatsApp… (*negrita* y _cursiva_ como en WhatsApp)" : "Escribe el mensaje…"}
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
      <div className={`rounded-xl border p-4 ${step.kind === "whatsapp" ? "bg-[#efeae2] dark:bg-[#433928]" : "bg-muted/20"}`}>
        <p className={`mb-2 text-[11px] font-semibold uppercase tracking-wider ${step.kind === "whatsapp" ? "text-[#54656f] dark:text-[#AAB7BF]" : "text-muted-foreground"}`}>Así le llega a {SAMPLE_LEAD.first_name} ({SAMPLE_LEAD.company_name})</p>
        {isEmail && <p className="mb-2 border-b pb-2 text-sm font-semibold text-foreground">{previewSubject || <span className="font-normal italic text-muted-foreground">{threaded ? "Re: (asunto del correo anterior)" : "Sin asunto"}</span>}</p>}
        {preview && step.kind === "whatsapp"
          ? <div className="ml-auto w-fit max-w-[92%] rounded-lg rounded-tr-sm bg-[#d9fdd3] px-3 py-2 text-[14.5px] leading-relaxed text-[#111b21] shadow-sm dark:bg-[#005c4b] dark:text-[#e9edef]"><p className="whitespace-pre-wrap">{preview}</p><p className="mt-0.5 text-right text-[10.5px] text-[#667781] dark:text-[#AEB9BF]">10:24 ✓✓</p></div>
          : preview
          ? <p className="whitespace-pre-wrap text-[15px] leading-relaxed text-foreground">{preview}</p>
          : <p className="text-sm italic text-muted-foreground">{isInvite ? "Invitación sin nota." : "Mensaje vacío."}</p>}
        {previewOver && <p className="mt-2 text-[11px] text-amber-700 dark:text-amber-400">Con nombres largos puede pasar de {INVITE_NOTE_MAX}: se recortará en una palabra.</p>}
      </div>
    </div>
  );
}

// Botones de "Añadir paso" con el logo de cada canal (02-12-2026).
const ADD_TILES: { kind: StepKind; label: string; tile: string; logo: ReactNode; badge?: ReactNode }[] = [
  { kind: "email", label: "Correo", tile: "bg-white shadow-sm ring-1 ring-slate-200/70 dark:ring-[rgba(73,93,121,0.7)] dark:bg-white/90", logo: <MailMark size={24} /> },
  { kind: "invite", label: "LinkedIn · Invitación", tile: "bg-sky-50 dark:bg-sky-500/10", logo: <LinkedInLogo size={26} className="rounded-md" />, badge: <UserPlus className="h-3 w-3" /> },
  { kind: "message", label: "LinkedIn · Mensaje", tile: "bg-sky-50 dark:bg-sky-500/10", logo: <LinkedInLogo size={26} className="rounded-md" />, badge: <MessageSquare className="h-3 w-3" /> },
  { kind: "visit", label: "LinkedIn · Visitar perfil", tile: "bg-sky-50 dark:bg-sky-500/10", logo: <LinkedInLogo size={26} className="rounded-md" />, badge: <Eye className="h-3 w-3" /> },
];

/**
 * La secuencia de una campaña. `locked` = ya lanzada: se pueden cambiar textos y esperas, pero no
 * añadir, quitar ni reordenar pasos (cada contacto va por un paso concreto).
 */
export function SequenceEditor({ steps, onChange, locked, kinds = ALL_KINDS, meta = STEP_META }: {
  steps: LiStep[]; onChange: (s: LiStep[]) => void; locked: boolean;
  /** Pasos que se pueden añadir (WhatsApp: sólo "whatsapp" y "email"). */
  kinds?: StepKind[];
  /** Nombre y explicación de cada paso (los de WhatsApp hablan de WhatsApp, no de LinkedIn). */
  meta?: Meta;
}) {
  const set = (i: number, patch: Partial<LiStep>) => onChange(steps.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= steps.length) return;
    const next = [...steps];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next.map((s, k) => ({ ...s, step_order: k })));
  };
  const remove = (i: number) => onChange(steps.filter((_, j) => j !== i).map((s, k) => ({ ...s, step_order: k })));
  const add = (kind: StepKind) => onChange([...steps, { step_order: steps.length, kind, delay_days: steps.length ? (kind === "message" ? 2 : kind === "email" || kind === "whatsapp" ? 3 : 1) : 0, body: "", subject: "" }]);
  const hasInvite = steps.some((s) => s.kind === "invite");
  const hasFollow = steps.some((s) => s.kind === "follow");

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
                  <p className="text-base font-semibold text-foreground">Paso {i + 1} · {(meta[s.kind] || STEP_META[s.kind]).label}</p>
                  <p className="text-sm text-muted-foreground">{(meta[s.kind] || STEP_META[s.kind]).help}</p>
                </div>
                {!locked && (
                  <div className="flex flex-shrink-0 items-center gap-1">
                    <Button variant="ghost" size="icon" className="h-8 w-8 text-primary hover:bg-primary/10 hover:text-primary disabled:text-muted-foreground/40" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Subir"><ArrowUp className="h-4 w-4" /></Button>
                    <Button variant="ghost" size="icon" className="h-8 w-8 text-primary hover:bg-primary/10 hover:text-primary disabled:text-muted-foreground/40" disabled={i === steps.length - 1} onClick={() => move(i, 1)} aria-label="Bajar"><ArrowDown className="h-4 w-4" /></Button>
                    <Button variant="ghost" size="icon" className="h-8 w-8 text-muted-foreground hover:bg-destructive/10 hover:text-destructive" onClick={() => remove(i)} aria-label="Quitar paso"><Trash2 className="h-4 w-4" /></Button>
                  </div>
                )}
              </div>
              {s.kind !== "visit" && s.kind !== "follow" && <StepBody step={s} onBody={(v) => set(i, { body: v })} onSubject={(v) => set(i, { subject: v })} threaded={steps.slice(0, i).some((x) => x.kind === "email")} />}
            </div>
          </div>
        );
      })}

      {!locked ? (
        <div className="relative pl-14 pt-4 sm:pl-16">
          <span className="absolute left-[23px] top-0 h-4 w-px bg-border sm:left-[27px]" aria-hidden />
          <div className="rounded-2xl border border-dashed border-primary/30 p-3 sm:p-4">
            <p className="mb-3 flex items-center gap-1.5 text-[13px] font-semibold text-primary"><Plus className="h-4 w-4" /> {steps.length ? "Añadir seguimiento" : "Añadir el primer paso"}</p>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
              {ADD_TILES.filter((t) => kinds.includes(t.kind)).map((t) => {
                const off = (t.kind === "invite" && hasInvite) || (t.kind === "follow" && hasFollow);
                return (
                  <button key={t.kind} type="button" onClick={() => add(t.kind)} disabled={off} title={off ? "Ya hay una invitación" : undefined} aria-label={`Añadir ${t.label}`}
                    className="flex flex-col items-center gap-1.5 rounded-xl border bg-card px-2 py-3 text-[13px] font-semibold text-foreground transition hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md disabled:pointer-events-none disabled:opacity-40">
                    <span className={`relative flex h-10 w-10 items-center justify-center rounded-xl ${t.tile}`}>
                      {t.logo}
                      {t.badge && <span className="absolute -bottom-1 -right-1 flex h-[18px] w-[18px] items-center justify-center rounded-full bg-white dark:bg-[#161B2A] text-[#0A66C2] dark:text-[#74B5F6] shadow ring-1 ring-slate-200 dark:ring-[#495D79]">{t.badge}</span>}
                    </span>
                    <span className="text-center leading-tight">{t.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        <p className="pl-14 pt-4 text-xs text-muted-foreground sm:pl-16">La campaña ya está en marcha: puedes cambiar textos y esperas, pero no añadir, quitar ni reordenar pasos.</p>
      )}
    </div>
  );
}
