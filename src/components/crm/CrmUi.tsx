/* Piezas pequeñas del CRM (diseño «CRM · Embudo de contactos», 20-12-2026). */
import { CalendarClock, Clock, Mail, Phone, Star, FileText, type LucideIcon } from "lucide-react";
import { avatarColor, dueTone, initials, stageDef, SOURCE_LABEL, type CrmContact, type CrmStage, type DueTone } from "@/lib/crm";
import { format, isToday, isTomorrow } from "date-fns";
import { es } from "date-fns/locale";

export const CARD = "rounded-[16px] border border-[#E6E6EF] bg-white dark:border-[#2A3346] dark:bg-[#161B2A]";
export const MUTED = "text-[#71717A] dark:text-[#9FA9C2]";
export const BTN_PRIMARY = "inline-flex items-center justify-center gap-2 rounded-[12px] px-4 py-2.5 text-[14.5px] font-bold text-white bg-[linear-gradient(90deg,#1D33FD,#6A1BFD)] shadow-[0_10px_22px_rgba(29,51,253,.28)] transition hover:-translate-y-px hover:shadow-[0_14px_28px_rgba(29,51,253,.36)] disabled:opacity-60 disabled:hover:translate-y-0";
export const BTN_GHOST = "inline-flex items-center justify-center gap-2 rounded-[12px] border border-[#E4E4E7] bg-white px-3.5 py-2.5 text-[14.5px] font-semibold text-[#18181B] transition hover:border-[#C9CBF5] dark:border-[#323C52] dark:bg-[#161B2A] dark:text-[#EFF1F5] dark:hover:border-[#4B5A80]";

export function CrmAvatar({ c, size = 36 }: { c: Pick<CrmContact, "name" | "email">; size?: number }) {
  return (
    <span aria-hidden="true" className="inline-flex shrink-0 items-center justify-center rounded-full font-extrabold tracking-wide text-white"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.36), background: avatarColor(c.email) }}>
      {initials(c)}
    </span>
  );
}

export function StageChip({ stage, className = "" }: { stage: CrmStage; className?: string }) {
  const s = stageDef(stage);
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[12.5px] font-bold ${s.chip} ${className}`}>
      <i className="h-[7px] w-[7px] rounded-full" style={{ background: s.color }} />{s.label}
    </span>
  );
}

export function SourceChip({ c }: { c: Pick<CrmContact, "source" | "source_label"> }) {
  const tone = c.source === "importado" || c.source === "manual"
    ? "bg-[#F4F4F8] text-[#52525B] dark:bg-white/10 dark:text-[#C9D0E0]"
    : c.source === "linkedin" ? "bg-[#E8F3FB] text-[#0A66C2] dark:bg-sky-500/15 dark:text-sky-300"
    : "bg-[#EEF0FF] text-[#1D33FD] dark:bg-indigo-500/15 dark:text-indigo-300";
  const icon = c.source === "importado" ? "↑ " : c.source === "linkedin" ? "in " : c.source === "manual" ? "" : "✉ ";
  return (
    <span className={`inline-flex max-w-full items-center truncate whitespace-nowrap rounded-[7px] px-[7px] py-[2px] text-[11.5px] font-bold ${tone}`} title={c.source_label || SOURCE_LABEL[c.source]}>
      {icon}{c.source_label || SOURCE_LABEL[c.source]}
    </span>
  );
}

const TONE: Record<DueTone, string> = {
  late: "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300",
  today: "bg-[#FFF4E5] text-[#B45309] dark:bg-amber-500/15 dark:text-amber-300",
  soon: "bg-[#EEF0FF] text-[#1D33FD] dark:bg-indigo-500/15 dark:text-indigo-300",
  later: "bg-[#F4F4F8] text-[#3F3F46] dark:bg-white/10 dark:text-[#C9D0E0]",
  none: "bg-[#F4F4F8] text-[#71717A] dark:bg-white/5 dark:text-[#9FA9C2]",
};
export const toneClass = (t: DueTone) => TONE[t];

export function whenLabel(at: string | null): string {
  if (!at) return "";
  const d = new Date(at); if (Number.isNaN(d.getTime())) return "";
  const hm = format(d, "H:mm");
  const withTime = hm !== "0:00";
  if (isToday(d)) return withTime ? `Hoy · ${hm}` : "Hoy";
  if (isTomorrow(d)) return withTime ? `Mañana · ${hm}` : "Mañana";
  const day = format(d, "EEE d MMM", { locale: es }).replace(".", "");
  return withTime ? `${day} · ${hm}` : day;
}

/** Icono del próximo paso según lo que diga. */
export function nextIcon(text: string | null, meeting: boolean): LucideIcon {
  if (meeting) return CalendarClock;
  const t = (text || "").toLowerCase();
  if (/llam|tel[eé]fono/.test(t)) return Phone;
  if (/propuesta|contrato|presupuesto/.test(t)) return FileText;
  if (/follow|email|correo|escrib|respond/.test(t)) return Mail;
  if (/renov|referid|bienvenid/.test(t)) return Star;
  return Clock;
}

export function NextStepPill({ text, at, meeting = false, stack = false, className = "" }: { text: string | null; at: string | null; meeting?: boolean; stack?: boolean; className?: string }) {
  if (!text && !at) {
    return <span className={`flex w-full items-center gap-1.5 rounded-[10px] px-2 py-1.5 text-[12.5px] font-semibold ${TONE.none} ${className}`}><Clock className="h-[13px] w-[13px]" />Sin próximo paso</span>;
  }
  const Icon = nextIcon(text, meeting);
  const tone = meeting && dueTone(at) !== "late" ? "soon" : dueTone(at);
  // En tarjetas estrechas: qué hay que hacer arriba y cuándo debajo, sin cortar ninguno.
  if (stack) return (
    <span className={`flex w-full min-w-0 flex-col gap-0.5 rounded-[10px] px-2 py-1.5 text-[12.5px] font-semibold ${TONE[tone]} ${className}`}>
      <span className="flex min-w-0 items-center gap-1.5"><Icon className="h-[13px] w-[13px] shrink-0" strokeWidth={2.2} /><span className="min-w-0 flex-1 truncate">{text || "Tarea"}</span></span>
      {at && <b className="pl-[19px] text-[12px] font-extrabold">{whenLabel(at)}</b>}
    </span>
  );
  return (
    <span className={`flex w-full min-w-0 items-center gap-1.5 rounded-[10px] px-2 py-1.5 text-[12.5px] font-semibold ${TONE[tone]} ${className}`}>
      <Icon className="h-[13px] w-[13px] shrink-0" strokeWidth={2.2} />
      <span className="min-w-0 flex-1 truncate">{text || "Tarea"}</span>
      {at && <b className="shrink-0 whitespace-nowrap font-extrabold">{whenLabel(at)}</b>}
    </span>
  );
}
