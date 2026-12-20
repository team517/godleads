/* Ficha del contacto del CRM: etapa, valor, próximo paso, registrar llamadas / notas, follow-ups de
   Seguimiento, reuniones de Google Calendar y toda la actividad. */
import { useEffect, useMemo, useState } from "react";
import { addDays, format, nextMonday, formatDistanceToNowStrict } from "date-fns";
import { es } from "date-fns/locale";
import { toast } from "sonner";
import {
  CalendarClock, CalendarPlus, Check, Copy, ExternalLink, Inbox, Linkedin, Loader2, Mail, MapPin, Pencil, Phone, PhoneMissed,
  Send, StickyNote, Trash2, X,
} from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  ACTIVITY_COLOR, ACTIVITY_LABEL, LOST, STAGES, SOURCE_LABEL, displayName, meetingLive, money, nextOf, stageDef, valueOf,
  type CrmActivity, type CrmActivityKind, type CrmContact, type CrmFollowupLite, type CrmMeeting, type CrmStage,
} from "@/lib/crm";
import { addActivity, loadActivities } from "@/lib/crm-api";
import { BTN_GHOST, BTN_PRIMARY, CrmAvatar, MUTED, NextStepPill, SourceChip, StageChip, whenLabel } from "./CrmUi";

const localInput = (d: Date) => format(d, "yyyy-MM-dd'T'HH:mm");
const at10 = (d: Date) => { const x = new Date(d); x.setHours(10, 0, 0, 0); return x; };

export interface DrawerProps {
  contact: CrmContact | null;
  userId: string;
  ticket: number;
  meetings: CrmMeeting[];
  followups: CrmFollowupLite[];
  gcalConnected: boolean;
  onClose: () => void;
  onPatch: (c: CrmContact, patch: Partial<CrmContact>, okMsg?: string) => Promise<CrmContact | null>;
  onStage: (c: CrmContact, s: CrmStage) => Promise<void>;
  onDelete: (c: CrmContact) => Promise<void>;
  onSchedule: (c: CrmContact) => void;
  onFollowup: (c: CrmContact) => void;
  onUnibox: (c: CrmContact) => void;
  activityTick: number;
}

const INPUT = "w-full rounded-[10px] border border-[#E4E4E7] bg-white px-3 py-2 text-[14px] outline-none placeholder:text-[#A1A1AA] dark:placeholder:text-[#5B6680] transition focus:border-[#1D33FD] focus:ring-2 focus:ring-[#1D33FD]/15 dark:border-[#323C52] dark:bg-[#0F1420] dark:text-[#EFF1F5]";
const SECTION = "border-t border-[#EEEEF3] px-5 py-4 dark:border-[#232B3D] sm:px-6";
const H = "mb-2.5 text-[12px] font-extrabold uppercase tracking-[.08em] text-[#71717A] dark:text-[#9FA9C2]";

export function CrmDrawer(p: DrawerProps) {
  const c = p.contact;
  return (
    <Sheet open={!!c} onOpenChange={(o) => { if (!o) p.onClose(); }}>
      <SheetContent side="right" className="w-full overflow-y-auto border-l border-[#E6E6EF] p-0 dark:border-[#2A3346] dark:bg-[#121726] sm:max-w-[560px] [&>button]:hidden">
        {c && <DrawerBody key={c.id} {...p} contact={c} />}
      </SheetContent>
    </Sheet>
  );
}

function DrawerBody({ contact: c, userId, ticket, meetings, followups, gcalConnected, onClose, onPatch, onStage, onDelete, onSchedule, onFollowup, onUnibox, activityTick }: DrawerProps & { contact: CrmContact }) {
  const [acts, setActs] = useState<CrmActivity[] | null>(null);
  const [tab, setTab] = useState<"actividad" | "notas">("actividad");
  const [kind, setKind] = useState<CrmActivityKind>("nota");
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);
  const [editInfo, setEditInfo] = useState(false);
  const [info, setInfo] = useState(() => ({ name: c.name || "", company: c.company || "", title: c.title || "", phone: c.phone || "", linkedin: c.linkedin || "", website: c.website || "", city: c.city || "" }));
  const [nsText, setNsText] = useState(c.next_step || "");
  const [nsAt, setNsAt] = useState(c.next_step_at ? localInput(new Date(c.next_step_at)) : "");
  const [valueStr, setValueStr] = useState(c.value == null ? "" : String(c.value));
  const [confirmDel, setConfirmDel] = useState(false);
  const [askRecall, setAskRecall] = useState(false);

  useEffect(() => {
    let off = false;
    loadActivities(c.id).then((a) => { if (!off) setActs(a); }).catch(() => { if (!off) setActs([]); });
    return () => { off = true; };
  }, [c.id, activityTick]);
  useEffect(() => { setNsText(c.next_step || ""); setNsAt(c.next_step_at ? localInput(new Date(c.next_step_at)) : ""); }, [c.next_step, c.next_step_at]);
  useEffect(() => { setValueStr(c.value == null ? "" : String(c.value)); }, [c.value]);

  const myMeetings = useMemo(() => meetings.filter((m) => m.attendee_email === c.email), [meetings, c.email]);
  const myFus = useMemo(() => followups.filter((f) => f.contact_email === c.email), [followups, c.email]);
  const next = nextOf(c, myMeetings, myFus);
  const s = stageDef(c.stage);
  const value = valueOf(c, ticket);
  const name = displayName(c);
  const first = name.split(/\s+/)[0];

  const log = async (k: CrmActivityKind, t: string | null, meta: Record<string, unknown> = {}) => {
    const a = await addActivity(userId, c.id, k, t, meta);
    setActs((prev) => [a, ...(prev || [])]);
    return a;
  };

  const saveComposer = async () => {
    const t = text.trim();
    if (!t && kind === "nota") { toast.error("Escribe la nota primero"); return; }
    setSaving(true);
    try {
      await log(kind, t || null);
      setText("");
      toast.success(kind === "llamada" ? "Llamada registrada" : kind === "tarea" ? "Tarea registrada" : "Nota guardada");
    } catch { toast.error("No se pudo guardar. Inténtalo otra vez."); }
    setSaving(false);
  };

  const noAnswer = async () => {
    try {
      await log("no_contesta", text.trim() || null);
      setText("");
      setAskRecall(true);
      toast("No contesta · apuntado");
    } catch { toast.error("No se pudo guardar. Inténtalo otra vez."); }
  };
  const recall = async (d: Date, label: string) => {
    setAskRecall(false);
    await onPatch(c, { next_step: `Volver a llamar a ${first}`, next_step_at: d.toISOString() }, `Próximo paso: ${label}`);
  };

  const saveNext = async (textV = nsText, atV = nsAt) => {
    const when = atV ? new Date(atV) : null;
    if (atV && Number.isNaN(when!.getTime())) { toast.error("Fecha no válida"); return; }
    await onPatch(c, { next_step: textV.trim() || (when ? "Tarea" : null), next_step_at: when ? when.toISOString() : null }, "Próximo paso guardado");
  };
  const doneNext = async () => {
    try {
      await log("tarea", `Hecho: ${c.next_step || "tarea"}`);
      await onPatch(c, { next_step: null, next_step_at: null }, "Hecho ✓");
    } catch { toast.error("No se pudo guardar"); }
  };
  const quick = (d: Date) => setNsAt(localInput(at10(d)));

  const saveValue = async () => {
    const t = valueStr.trim();
    const n = t === "" ? null : Number(t.replace(/\./g, "").replace(",", "."));
    if (n != null && (!Number.isFinite(n) || n < 0)) { toast.error("Pon un número, por ejemplo 2500"); return; }
    if (n === c.value) return;
    await onPatch(c, { value: n }, n == null ? "Usará tu ticket medio" : "Valor guardado");
  };

  const saveInfo = async () => {
    const patch: Partial<CrmContact> = {};
    (Object.keys(info) as (keyof typeof info)[]).forEach((k) => { const v = info[k].trim() || null; if (v !== (c[k] || null)) (patch as Record<string, unknown>)[k] = v; });
    if (Object.keys(patch).length) await onPatch(c, patch, "Datos guardados");
    setEditInfo(false);
  };

  const copy = (v: string) => { void navigator.clipboard?.writeText(v).then(() => toast.success("Copiado")); };
  const phoneHref = c.phone ? `tel:${c.phone.replace(/[^\d+]/g, "")}` : null;
  const liHref = c.linkedin ? (/^https?:\/\//.test(c.linkedin) ? c.linkedin : `https://${c.linkedin.replace(/^\/+/, "")}`) : null;
  const webHref = c.website ? (/^https?:\/\//.test(c.website) ? c.website : `https://${c.website}`) : null;
  const notes = (acts || []).filter((a) => a.kind === "nota");
  const list = tab === "notas" ? notes : acts || [];

  return (
    <div className="flex min-h-full flex-col text-[#18181B] dark:text-[#EFF1F5]">
      {/* Cabecera */}
      <div className="relative px-5 pb-4 pt-5 sm:px-6" style={{ background: `linear-gradient(180deg, ${s.color}14, transparent)` }}>
        <button type="button" onClick={onClose} className="absolute right-4 top-4 rounded-full p-1.5 text-[#71717A] transition hover:bg-black/5 hover:text-[#18181B] dark:hover:bg-white/10 dark:hover:text-white" aria-label="Cerrar">
          <X className="h-5 w-5" />
        </button>
        <div className="flex items-start gap-3.5 pr-8">
          <CrmAvatar c={c} size={54} />
          <div className="min-w-0 flex-1">
            <SheetTitle className="truncate text-[21px] font-extrabold tracking-[-0.02em]">{name}</SheetTitle>
            <SheetDescription className={`mt-0.5 truncate text-[14px] ${MUTED}`}>
              {[c.title, c.company].filter(Boolean).join(" · ") || c.email}
            </SheetDescription>
            <div className="mt-2 flex flex-wrap items-center gap-1.5"><StageChip stage={c.stage} /><SourceChip c={c} /></div>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-4 gap-2">
          <ActionBtn icon={CalendarPlus} label="Agendar" onClick={() => onSchedule(c)} primary />
          <ActionBtn icon={Send} label="Follow-up" onClick={() => onFollowup(c)} />
          <ActionBtn icon={Phone} label="Llamar" href={phoneHref} disabledTitle="Añade su teléfono en Datos" />
          <ActionBtn icon={Linkedin} label="LinkedIn" href={liHref} external disabledTitle="Añade su LinkedIn en Datos" />
        </div>
      </div>

      {/* Etapa */}
      <div className={SECTION}>
        <p className={H}>Etapa</p>
        <div className="flex gap-1">
          {STAGES.map((st, i) => {
            const idx = STAGES.findIndex((x) => x.key === c.stage);
            const on = c.stage !== "perdido" && i <= idx;
            return (
              <button key={st.key} type="button" onClick={() => c.stage !== st.key && onStage(c, st.key)} title={`Mover a ${st.label}`}
                className={`min-w-0 flex-1 rounded-[9px] px-1 py-2 text-[12px] font-bold transition ${on ? "text-white" : "bg-[#F4F4F8] text-[#71717A] hover:bg-[#EBEBF3] dark:bg-white/5 dark:text-[#9FA9C2] dark:hover:bg-white/10"}`}
                style={on ? { background: st.color } : undefined}>
                <span className="block truncate">{st.short}</span>
              </button>
            );
          })}
        </div>
        <div className="mt-2 flex items-center justify-between text-[12.5px]">
          <span className={MUTED}>{c.stage === "cliente" && c.won_at ? `Cliente desde el ${format(new Date(c.won_at), "d MMM yyyy", { locale: es })}` : c.stage === "perdido" ? "Marcado como perdido" : `Probabilidad de cierre: ${Math.round(s.prob * 100)} %`}</span>
          {c.stage === "perdido"
            ? <button type="button" className="font-semibold text-[#1D33FD] hover:underline dark:text-[#8E9BFF]" onClick={() => onStage(c, "interesado")}>Recuperar</button>
            : c.stage !== "cliente" && <button type="button" className="font-semibold text-[#71717A] hover:text-rose-600 dark:text-[#9FA9C2]" onClick={() => onStage(c, LOST.key)}>Marcar como perdido</button>}
        </div>
      </div>

      {/* Valor */}
      <div className={`${SECTION} grid grid-cols-2 gap-3`}>
        <div>
          <p className={H}>Valor del trato</p>
          <div className="relative">
            <input inputMode="decimal" className={`${INPUT} pr-8 font-bold`} value={valueStr} placeholder={ticket ? String(ticket) : "0"}
              onChange={(e) => setValueStr(e.target.value)} onBlur={saveValue} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }} aria-label="Valor del trato en euros" />
            <span className={`pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[14px] ${MUTED}`}>€</span>
          </div>
          <p className={`mt-1 text-[11.5px] ${MUTED}`}>{c.value == null ? (ticket ? "Vacío = tu ticket medio" : "Pon tu ticket medio arriba") : "Valor propio de este contacto"}</p>
        </div>
        <div>
          <p className={H}>{c.stage === "cliente" ? "Ganado" : "Previsión"}</p>
          <p className="text-[24px] font-extrabold leading-[38px] tracking-[-0.02em]" style={{ color: c.stage === "perdido" ? undefined : s.color }}>{money(c.stage === "perdido" ? 0 : value * s.prob)}</p>
          <p className={`mt-1 text-[11.5px] ${MUTED}`}>{c.stage === "cliente" ? "Cerrado" : `${money(value)} × ${Math.round(s.prob * 100)} %`}</p>
        </div>
      </div>

      {/* Próximo paso */}
      <div className={SECTION}>
        <div className="flex items-center justify-between"><p className={H}>Próximo paso</p>{next.kind !== "tarea" && next.kind !== "none" && <span className={`mb-2.5 text-[11.5px] ${MUTED}`}>{next.kind === "reunion" ? "De tu Google Calendar" : "De Seguimiento"}</span>}</div>
        <NextStepPill text={next.text} at={next.at} meeting={next.kind === "reunion"} className="!py-2 !text-[13.5px]" />
        <div className="mt-3 rounded-[12px] border border-[#EEEEF3] p-3 dark:border-[#232B3D]">
          <input className={INPUT} value={nsText} onChange={(e) => setNsText(e.target.value)} placeholder={`Ej.: Llamar a ${first} para cerrar propuesta`} aria-label="Qué hay que hacer" />
          <div className="mt-2 flex flex-wrap items-center gap-1.5">
            <input type="datetime-local" className={`${INPUT} !w-auto !py-1.5 text-[13px]`} value={nsAt} onChange={(e) => setNsAt(e.target.value)} aria-label="Cuándo" />
            {[["Mañana", addDays(new Date(), 1)], ["En 3 días", addDays(new Date(), 3)], ["Lunes", nextMonday(new Date())], ["1 semana", addDays(new Date(), 7)]].map(([l, d]) => (
              <button key={l as string} type="button" onClick={() => quick(d as Date)} className="rounded-full bg-[#F4F4F8] px-2.5 py-1 text-[12px] font-semibold text-[#3F3F46] transition hover:bg-[#EEF0FF] hover:text-[#1D33FD] dark:bg-white/5 dark:text-[#C9D0E0]">{l as string}</button>
            ))}
          </div>
          <div className="mt-2.5 flex flex-wrap gap-2">
            <button type="button" className={`${BTN_PRIMARY} !px-3 !py-1.5 !text-[13px]`} onClick={() => saveNext()}>Guardar</button>
            {(c.next_step || c.next_step_at) && <button type="button" className={`${BTN_GHOST} !px-3 !py-1.5 !text-[13px]`} onClick={doneNext}><Check className="h-4 w-4 text-emerald-600" />Hecho</button>}
            {(c.next_step || c.next_step_at) && <button type="button" className={`text-[13px] font-semibold ${MUTED} hover:text-rose-600`} onClick={() => saveNext("", "")}>Quitar</button>}
          </div>
        </div>
      </div>

      {/* Registrar */}
      <div className={SECTION}>
        <p className={H}>Registrar</p>
        <div className="mb-2 flex flex-wrap gap-1.5">
          {([["nota", "Nota", StickyNote], ["llamada", "Llamada", Phone], ["tarea", "Tarea hecha", Check]] as const).map(([k, l, I]) => (
            <button key={k} type="button" onClick={() => setKind(k)} aria-pressed={kind === k}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12.5px] font-bold transition ${kind === k ? "bg-[#18181B] text-white dark:bg-white dark:text-[#18181B]" : "bg-[#F4F4F8] text-[#3F3F46] hover:bg-[#EBEBF3] dark:bg-white/5 dark:text-[#C9D0E0]"}`}>
              <I className="h-3.5 w-3.5" />{l}
            </button>
          ))}
          <button type="button" onClick={noAnswer} className="inline-flex items-center gap-1.5 rounded-full bg-rose-50 px-3 py-1.5 text-[12.5px] font-bold text-rose-700 transition hover:bg-rose-100 dark:bg-rose-500/15 dark:text-rose-300">
            <PhoneMissed className="h-3.5 w-3.5" />No contesta
          </button>
        </div>
        {askRecall && (
          <div className="mb-2 flex flex-wrap items-center gap-1.5 rounded-[12px] bg-rose-50 px-3 py-2 text-[13px] dark:bg-rose-500/10" role="status">
            <span className="mr-1 font-semibold text-rose-800 dark:text-rose-200">¿Volver a llamarle?</span>
            {([["Mañana 10:00", at10(addDays(new Date(), 1)), "mañana a las 10:00"], ["En 2 días", at10(addDays(new Date(), 2)), "en 2 días"], ["Lunes", at10(nextMonday(new Date())), "el lunes"]] as const).map(([l, d, msg]) => (
              <button key={l} type="button" onClick={() => void recall(d, msg)} className="rounded-full bg-white px-2.5 py-1 text-[12.5px] font-bold text-rose-700 ring-1 ring-rose-200 transition hover:bg-rose-100 dark:bg-white/10 dark:text-rose-200 dark:ring-rose-500/30">{l}</button>
            ))}
            <button type="button" onClick={() => setAskRecall(false)} className="ml-auto text-[12.5px] font-semibold text-rose-700/70 hover:text-rose-800 dark:text-rose-200/70">No</button>
          </div>
        )}
        <textarea className={`${INPUT} min-h-[74px] resize-y`} value={text} onChange={(e) => setText(e.target.value)}
          placeholder={kind === "llamada" ? "¿Qué te dijo? Ej.: Le interesa, quiere precio para 3 sedes" : kind === "tarea" ? "Qué hiciste" : "Escribe una nota…"}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void saveComposer(); }} aria-label="Texto" />
        <div className="mt-2 flex justify-end">
          <button type="button" className={`${BTN_PRIMARY} !px-3.5 !py-1.5 !text-[13px]`} disabled={saving} onClick={saveComposer}>
            {saving && <Loader2 className="h-4 w-4 animate-spin" />}Guardar
          </button>
        </div>
      </div>

      {/* Reuniones y follow-ups */}
      {(myMeetings.length > 0 || myFus.length > 0 || gcalConnected) && (
        <div className={SECTION}>
          <p className={H}>Reuniones y follow-ups</p>
          <div className="space-y-1.5">
            {myMeetings.map((m) => (
              <div key={`${m.start_at}-${m.summary}`} className="flex items-center gap-2.5 rounded-[11px] bg-[#F6F7FF] px-3 py-2 dark:bg-indigo-500/10">
                <CalendarClock className="h-4 w-4 shrink-0 text-[#1D33FD] dark:text-indigo-300" />
                <div className="min-w-0 flex-1">
                  <p className={`truncate text-[13.5px] font-semibold ${meetingLive(m) ? "" : "line-through opacity-60"}`}>{m.summary || "Reunión"}</p>
                  <p className={`text-[12px] ${MUTED}`}>{whenLabel(m.start_at)}{!meetingLive(m) ? " · cancelada" : new Date(m.start_at) < new Date() ? " · hecha" : ""}</p>
                </div>
                {m.meeting_url && meetingLive(m) && <a href={m.meeting_url} target="_blank" rel="noreferrer" className="text-[12.5px] font-bold text-[#1D33FD] hover:underline dark:text-indigo-300">Unirse</a>}
              </div>
            ))}
            {myFus.map((f) => (
              <div key={`${f.scheduled_at}-${f.status}`} className="flex items-center gap-2.5 rounded-[11px] bg-[#F8F4FF] px-3 py-2 dark:bg-violet-500/10">
                <Send className="h-4 w-4 shrink-0 text-[#6A1BFD] dark:text-violet-300" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[13.5px] font-semibold">{f.subject || "Follow-up"}</p>
                  <p className={`text-[12px] ${MUTED}`}>{f.status === "sent" ? "Enviado" : "Programado"} · {whenLabel(f.scheduled_at)}</p>
                </div>
              </div>
            ))}
            {!myMeetings.length && !myFus.length && <p className={`text-[13px] ${MUTED}`}>Aún nada. Las reuniones de tu Google Calendar con {first} y sus follow-ups aparecen aquí solos.</p>}
          </div>
        </div>
      )}

      {/* Datos */}
      <div className={SECTION}>
        <div className="flex items-center justify-between">
          <p className={H}>Datos de contacto</p>
          {!editInfo
            ? <button type="button" onClick={() => setEditInfo(true)} className="mb-2.5 inline-flex items-center gap-1 text-[12.5px] font-semibold text-[#1D33FD] hover:underline dark:text-[#8E9BFF]"><Pencil className="h-3.5 w-3.5" />Editar</button>
            : <div className="mb-2.5 flex gap-3"><button type="button" onClick={() => setEditInfo(false)} className={`text-[12.5px] font-semibold ${MUTED}`}>Cancelar</button><button type="button" onClick={saveInfo} className="text-[12.5px] font-bold text-[#1D33FD] dark:text-[#8E9BFF]">Guardar</button></div>}
        </div>
        {editInfo ? (
          <div className="grid grid-cols-2 gap-2">
            {([["name", "Nombre"], ["company", "Empresa"], ["title", "Cargo"], ["phone", "Teléfono"], ["linkedin", "LinkedIn"], ["website", "Web"], ["city", "Ciudad"]] as const).map(([k, l]) => (
              <label key={k} className={k === "linkedin" ? "col-span-2" : ""}>
                <span className={`mb-1 block text-[12px] font-semibold ${MUTED}`}>{l}</span>
                <input className={`${INPUT} !py-1.5`} value={info[k]} onChange={(e) => setInfo((v) => ({ ...v, [k]: e.target.value }))} />
              </label>
            ))}
          </div>
        ) : (
          <dl className="space-y-1.5 text-[14px]">
            <InfoRow icon={Mail} v={c.email} onCopy={() => copy(c.email)} href={`mailto:${c.email}`} />
            <InfoRow icon={Phone} v={c.phone} empty="Sin teléfono" onCopy={c.phone ? () => copy(c.phone!) : undefined} href={phoneHref} />
            <InfoRow icon={Linkedin} v={c.linkedin?.replace(/^https?:\/\/(www\.)?/, "") || null} empty="Sin LinkedIn" href={liHref} external />
            <InfoRow icon={ExternalLink} v={c.website?.replace(/^https?:\/\/(www\.)?/, "") || null} empty="Sin web" href={webHref} external />
            {c.city && <InfoRow icon={MapPin} v={c.city} />}
          </dl>
        )}
        <div className={`mt-3 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px] ${MUTED}`}>
          <span>Origen: <b className="font-semibold text-[#3F3F46] dark:text-[#C9D0E0]">{c.source_label || SOURCE_LABEL[c.source]}</b></span>
          <span>En el CRM desde {format(new Date(c.created_at), "d MMM yyyy", { locale: es })}</span>
        </div>
        <button type="button" onClick={() => onUnibox(c)} className="mt-3 inline-flex items-center gap-1.5 text-[13px] font-semibold text-[#1D33FD] hover:underline dark:text-[#8E9BFF]"><Inbox className="h-4 w-4" />Ver conversación en Unibox</button>
      </div>

      {/* Actividad */}
      <div className={`${SECTION} flex-1`}>
        <div className="mb-3 flex gap-4 border-b border-[#EEEEF3] dark:border-[#232B3D]">
          {([["actividad", "Actividad"], ["notas", `Notas${notes.length ? ` · ${notes.length}` : ""}`]] as const).map(([k, l]) => (
            <button key={k} type="button" onClick={() => setTab(k)} className={`-mb-px border-b-2 pb-2 text-[14px] font-bold transition ${tab === k ? "border-[#1D33FD] text-[#18181B] dark:text-white" : `border-transparent ${MUTED}`}`}>{l}</button>
          ))}
        </div>
        {acts === null ? <p className={`flex items-center gap-2 text-[13px] ${MUTED}`}><Loader2 className="h-4 w-4 animate-spin" />Cargando…</p>
          : list.length === 0 ? <p className={`text-[13px] ${MUTED}`}>{tab === "notas" ? "Sin notas todavía." : "Sin actividad todavía."}</p>
          : (
            <ol className="relative space-y-3.5 border-l-2 border-[#EEEEF3] pl-4 dark:border-[#232B3D]">
              {list.map((a) => (
                <li key={a.id} className="relative">
                  <i className="absolute -left-[22px] top-1.5 h-2.5 w-2.5 rounded-full ring-4 ring-white dark:ring-[#121726]" style={{ background: ACTIVITY_COLOR[a.kind] }} />
                  <p className="text-[13px]"><b className="font-bold">{ACTIVITY_LABEL[a.kind]}</b><span className={`ml-2 ${MUTED}`} title={format(new Date(a.at), "d MMM yyyy, H:mm", { locale: es })}>{formatDistanceToNowStrict(new Date(a.at), { locale: es, addSuffix: true })}</span></p>
                  {a.text && <p className="mt-0.5 whitespace-pre-wrap break-words text-[13.5px] leading-snug text-[#3F3F46] dark:text-[#C9D0E0]">{a.text}</p>}
                </li>
              ))}
            </ol>
          )}
      </div>

      <div className="flex items-center justify-between border-t border-[#EEEEF3] px-5 py-3 dark:border-[#232B3D] sm:px-6">
        <span className={`text-[12px] ${MUTED}`}>Última actividad {formatDistanceToNowStrict(new Date(c.last_activity_at), { locale: es, addSuffix: true })}</span>
        <button type="button" onClick={() => setConfirmDel(true)} className="inline-flex items-center gap-1.5 text-[12.5px] font-semibold text-[#A1A1AA] transition hover:text-rose-600"><Trash2 className="h-3.5 w-3.5" />Quitar del CRM</button>
      </div>

      <AlertDialog open={confirmDel} onOpenChange={setConfirmDel}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Quitar a {name} del CRM?</AlertDialogTitle>
            <AlertDialogDescription>Se borran su ficha, notas y actividad del CRM. Sus correos en Unibox y sus follow-ups no se tocan.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction className="bg-rose-600 hover:bg-rose-700" onClick={() => void onDelete(c)}>Quitar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function ActionBtn({ icon: I, label, onClick, href, external, primary, disabledTitle }: { icon: typeof Mail; label: string; onClick?: () => void; href?: string | null; external?: boolean; primary?: boolean; disabledTitle?: string }) {
  const cls = `flex flex-col items-center justify-center gap-1 rounded-[12px] px-1 py-2.5 text-[12.5px] font-bold transition ${primary
    ? "bg-[linear-gradient(90deg,#1D33FD,#6A1BFD)] text-white shadow-[0_8px_18px_rgba(29,51,253,.25)] hover:-translate-y-px"
    : "border border-[#E4E4E7] bg-white text-[#18181B] hover:border-[#C9CBF5] dark:border-[#323C52] dark:bg-[#161B2A] dark:text-[#EFF1F5]"}`;
  const inner = <><I className="h-[18px] w-[18px]" strokeWidth={2.1} />{label}</>;
  if (onClick) return <button type="button" className={cls} onClick={onClick}>{inner}</button>;
  if (!href) return <span className={`${cls} cursor-not-allowed opacity-45`} title={disabledTitle}>{inner}</span>;
  return <a className={cls} href={href} {...(external ? { target: "_blank", rel: "noreferrer" } : {})}>{inner}</a>;
}

function InfoRow({ icon: I, v, empty, href, external, onCopy }: { icon: typeof Mail; v: string | null; empty?: string; href?: string | null; external?: boolean; onCopy?: () => void }) {
  return (
    <div className="group flex min-w-0 items-center gap-2.5">
      <I className="h-4 w-4 shrink-0 text-[#A1A1AA]" />
      {v ? (href ? <a href={href} {...(external ? { target: "_blank", rel: "noreferrer" } : {})} className="min-w-0 truncate font-medium hover:text-[#1D33FD] hover:underline">{v}</a> : <span className="min-w-0 truncate font-medium">{v}</span>)
        : <span className="text-[#A1A1AA]">{empty}</span>}
      {v && onCopy && <button type="button" onClick={onCopy} className="opacity-0 transition group-hover:opacity-100" aria-label="Copiar"><Copy className="h-3.5 w-3.5 text-[#A1A1AA] hover:text-[#1D33FD]" /></button>}
    </div>
  );
}
