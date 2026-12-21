import { useState } from "react";
import { ChevronDown, CornerDownRight } from "lucide-react";
import type { QuotedMail } from "@/lib/unibox-text";

/** El correo al que responde un mensaje, aparte y en orden (21-12-2026): una línea con el asunto,
 *  quién y cuándo, y al abrirla De / Para / Fecha / Asunto y su texto. Antes la cita salía pegada
 *  a la respuesta, con sus cabeceras como si fueran parte del mensaje. */
export default function QuotedMailCard({ quote, own, className = "" }: {
  quote: QuotedMail;
  /** El citado es un correo nuestro (sale «Tu correo» / «Tú»). */
  own?: boolean;
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const who = own ? "Tú" : quote.from || quote.fromEmail;
  const title = quote.subject
    ? <>En respuesta a {own ? "tu correo " : ""}<span className="font-bold text-[#18181B] dark:text-foreground">«{quote.subject}»</span></>
    : <>En respuesta a {own ? "tu correo" : "un correo anterior"}</>;
  const meta = [who, quote.date].filter(Boolean).join(" · ");
  const rows: [string, string][] = [
    ["De", quote.from && quote.fromEmail && quote.from !== quote.fromEmail ? `${quote.from} <${quote.fromEmail}>` : quote.from || quote.fromEmail],
    ["Para", quote.to],
    ["Fecha", quote.date],
    ["Asunto", quote.subject],
  ].filter(([, v]) => v) as [string, string][];

  return (
    <div className={`overflow-hidden rounded-xl border border-[#ECECF4] bg-[#FAFAFC] dark:border-white/10 dark:bg-white/[.04] ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left transition-colors hover:bg-[#F3F3F8] dark:hover:bg-white/[.06]"
      >
        <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-[#EEF0FF] text-[#1D33FD] dark:bg-primary/15 dark:text-primary">
          <CornerDownRight className="h-3.5 w-3.5" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] text-[#52525B] dark:text-muted-foreground">{title}</span>
          {meta && <span className="block truncate text-[12px] text-[#A1A1AA]">{meta}</span>}
        </span>
        <span className="flex flex-shrink-0 items-center gap-1 text-[12px] font-semibold text-[#1D33FD] dark:text-primary">
          {open ? "Ocultar" : "Ver"}
          <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`} />
        </span>
      </button>
      {open && (
        <div className="border-t border-[#ECECF4] px-3.5 pb-3.5 pt-3 dark:border-white/10">
          {rows.length > 0 && (
            <dl className="grid grid-cols-[4.25rem_1fr] gap-x-3 gap-y-1 text-[12.5px]">
              {rows.map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-[#A1A1AA]">{k}</dt>
                  <dd className="min-w-0 break-words text-[#3F3F46] dark:text-foreground/90">{v}</dd>
                </div>
              ))}
            </dl>
          )}
          {quote.body && (
            <div className={`whitespace-pre-wrap break-words border-l-2 border-[#DCDFFE] pl-3 text-[13.5px] leading-[1.65] text-[#52525B] dark:border-white/15 dark:text-muted-foreground ${rows.length ? "mt-3" : ""}`}>
              {quote.body}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
