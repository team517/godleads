import { TextoFunny, TintaFunny } from "@/components/funny-escribe/FunnyEscribe";
import { memo, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronLeft, Copy, FileText, Folder, Forward, Loader2, MoreHorizontal, Paperclip, RefreshCw, Reply, Star } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { cleanBodyText, decodeSubject, quotedMail, renderableHtml } from "@/lib/unibox-text";
import { sentBodyHtml } from "@/lib/sent-body";
import { bubbleTime, dayLabel, detailDate, type Conversation, type LeadStatus } from "@/lib/mobile-inbox";
import { companyLabel } from "@/components/unibox/ContactIdentity";
import { attachmentUrl, type ThreadMessage } from "./mail-actions";
import { Avatar, Spark, SquareButton } from "./ui";
import { STATUS_BY_ID } from "@/lib/mobile-inbox";
import { isAutoResent, type InlineImage } from "@/lib/unibox-text";
import MailHtml from "@/components/unibox/MailHtml";
import QuotedMailCard from "@/components/unibox/QuotedMailCard";

interface Props {
  conv: Conversation;
  status: LeadStatus;
  thread: ThreadMessage[] | null;
  threadError: string | null;
  accountEmail: string;
  onBack: () => void;
  onMove: () => void;
  /** Nombre de la carpeta donde está (si está en alguna). */
  folderName?: string | null;
  onImportant: () => void;
  onMore: () => void;
  onInfo: () => void;
  onStatus: () => void;
  onReply: () => void;
  onForward: () => void;
  onCopied: (what: string) => void;
  /** «Reservar Calendly» (sólo con Calendly conectado), encima de Responder / Reenviar. */
  calendly?: ReactNode;
  /** «Usar respuesta» de Funny: abre Responder con este texto. */
  onDraft: (body: string) => void;
  onError: (text: string) => void;
}

export function ThreadView(p: Props) {
  const scrollRef = useRef<HTMLDivElement>(null);

  // Mientras llega el hilo se enseña ya el mensaje de la lista (abre al instante).
  const messages: ThreadMessage[] = useMemo(() => {
    if (p.thread && p.thread.length) return p.thread;
    const m = p.conv.latest;
    return [{ ...m, _type: "received", _date: m.received_at } as ThreadMessage];
  }, [p.thread, p.conv.latest]);

  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const lastId = messages[messages.length - 1]?.id;

  // Al abrir (y cuando llega el hilo completo) se baja hasta el último mensaje.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el || messages.length < 2) return;
    const target = el.querySelector<HTMLElement>(`[data-mid="${lastId}"]`);
    if (target) el.scrollTo({ top: Math.max(0, target.offsetTop - 12) });
  }, [lastId, messages.length]);

  /* Deslizar desde el borde izquierdo para volver (en la app instalada del iPhone no hay gesto). */
  const edge = useRef<{ x: number; y: number; on: boolean }>({ x: 0, y: 0, on: false });
  const [dx, setDx] = useState(0);
  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    edge.current = { x: t.clientX, y: t.clientY, on: t.clientX < 28 };
  };
  const onTouchMove = (e: React.TouchEvent) => {
    if (!edge.current.on) return;
    const t = e.touches[0];
    const d = t.clientX - edge.current.x;
    if (Math.abs(t.clientY - edge.current.y) > 40 && d < 30) { edge.current.on = false; setDx(0); return; }
    setDx(Math.max(0, d));
  };
  const onTouchEnd = () => {
    if (!edge.current.on) return;
    edge.current.on = false;
    if (dx > 100) p.onBack();
    else setDx(0);
  };

  const s = STATUS_BY_ID[p.status];
  const company = companyLabel(p.conv.email);
  const lastReceived = useMemo(() => [...messages].reverse().find((m) => m._type === "received") || null, [messages]);
  // Funny propone respuesta cuando lo último que hay es de ellos (y no es un fuera de oficina ni un "no").
  const funnyOn = !!lastReceived && messages[messages.length - 1]?.id === lastReceived.id
    && !["out_of_office", "not_interested", "wrong_person", "closed"].includes(p.status);

  return (
    <div
      className="m-page flex h-full flex-col"
      style={dx ? { transform: `translate3d(${dx}px,0,0)`, transition: "none" } : { transition: "transform 200ms ease" }}
      onTouchStart={onTouchStart}
      onTouchMove={onTouchMove}
      onTouchEnd={onTouchEnd}
    >
      {/* Cabecera: volver, la persona y más opciones */}
      <div className="flex items-center gap-[11px] px-4 pb-2.5 pt-[calc(12px+env(safe-area-inset-top))]">
        <SquareButton label="Volver" onClick={p.onBack} className="!rounded-full"><ChevronLeft className="h-[22px] w-[22px]" strokeWidth={2.2} /></SquareButton>
        <button type="button" onClick={p.onInfo} className="m-press flex min-w-0 flex-1 items-center gap-[11px] text-left" aria-label={`Ficha de ${p.conv.name}`}>
          <span className="block shrink-0 overflow-hidden rounded-[13px]"><Avatar name={p.conv.name} email={p.conv.email} size={42} /></span>
          <span className="min-w-0">
            <span className="block truncate text-[17px] font-extrabold leading-tight tracking-[-0.01em] text-[#18181B]">{p.conv.name}</span>
            <span className="mt-px block truncate text-[12.5px] text-[#71717A]">{company ? `${company} · ${p.conv.email}` : p.conv.email}</span>
          </span>
        </button>
        <SquareButton label="Más opciones" onClick={p.onMore} className="!rounded-full"><MoreHorizontal className="h-[21px] w-[21px]" strokeWidth={2.4} /></SquareButton>
      </div>

      {/* Estado, carpeta e importante */}
      <div className="flex gap-2 overflow-x-auto px-4 pb-3 [scrollbar-width:none]">
        <button type="button" onClick={p.onStatus} aria-label={`Estado: ${s.label}. Cambiar`}
          className="m-press flex h-[34px] shrink-0 items-center gap-1.5 rounded-full pl-3 pr-2.5 text-[13.5px] font-bold"
          style={{ background: s.pill, color: s.color }}>
          <span className="h-2 w-2 rounded-full" style={{ background: s.color }} />
          {s.label}
          <ChevronDown className="h-[15px] w-[15px]" strokeWidth={2.5} />
        </button>
        <button type="button" onClick={p.onMove}
          className="m-press flex h-[34px] min-w-0 max-w-[48%] shrink-0 items-center gap-1.5 rounded-full border border-[#E6E6EF] bg-white px-3 text-[13.5px] font-semibold text-[#3F3F46]">
          <Folder className="h-[15px] w-[15px] shrink-0" strokeWidth={2} />
          <span className="truncate">{p.folderName || "Mover"}</span>
        </button>
        <button type="button" onClick={p.onImportant} aria-pressed={p.conv.important}
          className={`m-press flex h-[34px] shrink-0 items-center gap-1.5 rounded-full border px-3 text-[13.5px] font-semibold ${p.conv.important ? "border-[#FCD9A8] bg-[#FFF4E5] text-[#B45309]" : "border-[#E6E6EF] bg-white text-[#3F3F46]"}`}>
          <Star className={`h-[15px] w-[15px] ${p.conv.important ? "fill-[#F5A524] text-[#F5A524]" : ""}`} strokeWidth={2} />
          Importante
        </button>
      </div>

      {/* Mensajes, como un chat */}
      <div ref={scrollRef} className="m-scroll relative min-h-0 flex-1 border-t border-[#F1F1F6] px-4 pb-5 pt-1">
        {messages.map((m, i) => {
          const day = dayLabel(m._date);
          const showDay = i === 0 || dayLabel(messages[i - 1]._date) !== day;
          return (
            <div key={m.id}>
              {showDay && (
                <div className="flex justify-center pb-2.5 pt-4">
                  <span className="rounded-full bg-[#F1F1F6] px-3 py-1 text-[11.5px] font-bold uppercase tracking-[0.04em] text-[#71717A]">{day}</span>
                </div>
              )}
              <MessageCard
                m={m}
                open={m.id === lastId || expanded.has(m.id)}
                onToggle={() => setExpanded((prev) => { const n = new Set(prev); if (n.has(m.id)) n.delete(m.id); else n.add(m.id); return n; })}
                contactEmail={p.conv.email}
                contactName={p.conv.name}
                accountEmail={p.accountEmail}
                status={p.status}
                onCopied={p.onCopied}
              />
            </div>
          );
        })}
        {p.thread === null && !p.threadError && (
          <div className="flex justify-center py-3"><span className="m-spin h-5 w-5 rounded-full border-2 border-[#C9CBF5] border-t-[#1D33FD]" /></div>
        )}
        {p.threadError && <p className="py-2 text-center text-[13.5px] text-[#E11D48]">No se pudo cargar toda la conversación: {p.threadError}</p>}
        {funnyOn && lastReceived && (
          <FunnyProposal key={lastReceived.id} messageId={lastReceived.id} name={p.conv.name} onUse={p.onDraft} onError={p.onError} />
        )}
      </div>

      {/* Responder / Reenviar */}
      <div className="border-t border-[#ECECF4] bg-white/90 px-4 pb-[calc(12px+env(safe-area-inset-bottom))] pt-3 backdrop-blur">
        {p.calendly && <div className="mb-2.5 grid grid-cols-2 gap-2.5">{p.calendly}</div>}
        <div className="flex gap-2.5">
          <button type="button" onClick={p.onReply}
            className="m-press m-gradient flex h-[50px] flex-1 items-center justify-center gap-2 rounded-[16px] text-[16px] font-bold text-white">
            <Reply className="h-[20px] w-[20px]" strokeWidth={2.2} />
            Responder
          </button>
          <button type="button" onClick={p.onForward}
            className="m-press m-btn-outline flex h-[50px] items-center justify-center gap-2 rounded-[16px] px-4 text-[15px] font-bold text-[#18181B]">
            <Forward className="h-[19px] w-[19px]" strokeWidth={2.1} />
            Reenviar
          </button>
        </div>
      </div>
    </div>
  );
}

/** «Funny te propone»: pide a la IA (la misma del Unibox de escritorio) una respuesta al último mensaje. */
function FunnyProposal({ messageId, name, onUse, onError }: { messageId: string; name: string; onUse: (body: string) => void; onError: (t: string) => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [writing, setWriting] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);
  const first = (name || "").split(/\s+/)[0] || "";
  // Al llegar la propuesta, que se vea entera (con «Usar respuesta»).
  useEffect(() => { if (text) boxRef.current?.scrollIntoView({ block: "end", behavior: "smooth" }); }, [text]);

  const ask = async () => {
    setBusy(true);
    try {
      const { data, error } = await supabase.functions.invoke("ai-reply", { body: { message_id: messageId } });
      let msg = (data as { error?: string } | null)?.error || "";
      if (error) {
        const ctx = (error as { context?: Response }).context;
        try { msg = (await ctx?.json())?.error || msg; } catch { /* sin cuerpo */ }
        msg = msg || "Funny no ha podido preparar la respuesta. Inténtalo otra vez.";
      }
      const suggestion = String((data as { suggestion?: string } | null)?.suggestion || "").trim();
      if (msg || !suggestion) onError(msg || "Funny no ha encontrado qué proponer.");
      else { setWriting(true); setText(suggestion); }
    } catch {
      onError("Sin conexión. Inténtalo otra vez.");
    }
    setBusy(false);
  };

  return (
    <div ref={boxRef} className="m-ring m-fade-in mt-4 scroll-mb-4 rounded-[20px] p-3.5">
      <div className="flex items-center gap-2">
        <span className="m-gradient flex h-[26px] w-[26px] items-center justify-center rounded-[8px] text-white" style={{ boxShadow: "none" }}><Spark size={14} /></span>
        <span className="text-[11.5px] font-extrabold uppercase tracking-[0.08em] text-[#6A1BFD]">{busy || writing ? "Funny está escribiendo…" : "Funny te propone"}</span>
      </div>
      {busy ? (
        <TintaFunny className="mt-3" />
      ) : !text ? (
        <>
          <p className="mt-2.5 text-[14px] leading-[1.45] text-[#3F3F46]">
            Prepara una respuesta para {first || "este contacto"} con el tono de tu negocio. La revisas antes de enviarla.
          </p>
          <button type="button" onClick={() => void ask()} disabled={busy}
            className="m-press m-gradient mt-3 flex h-[42px] w-full items-center justify-center gap-2 rounded-[13px] text-[14.5px] font-bold text-white disabled:opacity-70">
            {busy ? <Loader2 className="m-spin h-[18px] w-[18px]" /> : <Spark size={17} />}
            {busy ? "Escribiendo…" : "Preparar respuesta"}
          </button>
        </>
      ) : (
        <>
          <TextoFunny key={text} texto={text} onFin={() => setWriting(false)} className={`mt-2.5 whitespace-pre-wrap text-[14.5px] leading-[1.5] text-[#18181B] [overflow-wrap:anywhere] ${writing ? "" : "max-h-[220px] overflow-y-auto"}`} />
          <div className="mt-3 flex gap-2">
            <button type="button" onClick={() => onUse(text)}
              className="m-press m-gradient flex h-[42px] flex-1 items-center justify-center rounded-[13px] text-[14.5px] font-bold text-white">
              Usar respuesta
            </button>
            <button type="button" onClick={() => void ask()} disabled={busy} aria-label="Proponer otra"
              className="m-press m-btn-outline flex h-[42px] items-center justify-center gap-1.5 rounded-[13px] px-3.5 text-[14px] font-bold text-[#18181B] disabled:opacity-60">
              {busy ? <Loader2 className="m-spin h-4 w-4" /> : <RefreshCw className="h-4 w-4" strokeWidth={2.2} />}
              Otra
            </button>
          </div>
        </>
      )}
    </div>
  );
}

const MessageCard = memo(function MessageCard({ m, open, onToggle, contactEmail, contactName, accountEmail, status, onCopied }: {
  m: ThreadMessage; open: boolean; onToggle: () => void; contactEmail: string; contactName: string; accountEmail: string;
  status: LeadStatus; onCopied: (what: string) => void;
}) {
  const [details, setDetails] = useState(false);
  const sent = m._type === "sent";
  const subject = decodeSubject(m.subject ?? null) || "(sin asunto)";
  const from = sent ? accountEmail : (m.from_email || contactEmail);
  const to = sent ? (m.to_email || contactEmail) : (firstAddress(m.to_emails) || accountEmail);
  const cc = sent ? "" : otherAddresses(m.to_emails, m.cc_emails, accountEmail);
  const who = sent ? (m._forward ? `Reenviado a ${m.to_email}` : "Tú") : (contactName || from);
  const tone = STATUS_BY_ID[status];

  const html = useMemo(() => {
    if (!open) return "";
    if (sent) return sentBodyHtml(m.body);
    return renderableHtml(m.body_html ?? null);
  }, [open, sent, m.body, m.body_html]);
  const plain = useMemo(() => (open && !html ? cleanBodyText(m.body_text ?? m.body ?? null, true) : ""), [open, html, m.body_text, m.body]);
  // El correo al que responde, aparte y en orden (como en el escritorio).
  const quote = useMemo(() => (open && !sent ? quotedMail({ body_html: m.body_html ?? null, body_text: m.body_text ?? null }) : null), [open, sent, m.body_html, m.body_text]);

  const badge = sent && m.bounced_at && (isAutoResent(m.error_message)
    ? <span className="shrink-0 rounded-full bg-[#E6E6EF] px-2 py-0.5 text-[11px] font-bold text-[#71717A]">Reenviado</span>
    : <span className="shrink-0 rounded-full bg-[#FFE5EB] px-2 py-0.5 text-[11px] font-bold text-[#E11D48]">No entregado</span>);

  // Lo tuyo a la derecha en gris; lo suyo a la izquierda en blanco con el color de su estado.
  const side = sent ? "ml-auto rounded-[20px] rounded-br-[6px] bg-[#F1F1F6]" : "mr-auto rounded-[20px] rounded-bl-[6px] border border-[#ECECF4] bg-white shadow-[0_6px_20px_rgba(11,11,30,.05)]";
  const accent = sent ? undefined : { borderLeft: `3px solid ${tone.color}` };

  if (!open) {
    const snippet = cleanBodyText(m.body_text ?? (sent ? stripTags(m.body) : null) ?? null).replace(/\s+/g, " ").slice(0, 140);
    return (
      <button type="button" data-mid={m.id} onClick={onToggle}
        className={`m-press mb-2.5 block w-[86%] px-3.5 py-2.5 text-left ${side}`} style={accent}>
        <span className="flex items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-[12.5px] font-bold text-[#71717A]">{who}</span>
          {badge}
          <span className="shrink-0 text-[11.5px] text-[#A1A1AA]">{bubbleTime(m._date)}</span>
        </span>
        <span className="mt-0.5 line-clamp-2 text-[14px] leading-[1.4] text-[#3F3F46]">{snippet || subject}</span>
      </button>
    );
  }

  return (
    <article data-mid={m.id} className={`m-fade-in mb-2.5 w-[94%] px-4 pb-4 pt-3 ${side}`} style={accent}>
      <div className="flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-[12.5px] font-bold text-[#71717A]">{who}</span>
        {badge}
        <button type="button" onClick={() => setDetails((v) => !v)} className="m-press flex shrink-0 items-center gap-0.5 text-[11.5px] text-[#A1A1AA]" aria-expanded={details}>
          {bubbleTime(m._date)}<ChevronDown className={`h-3.5 w-3.5 transition-transform ${details ? "rotate-180" : ""}`} />
        </button>
      </div>
      <p className="mt-1 text-[15px] font-bold leading-[1.3] text-[#18181B] [overflow-wrap:anywhere]">{subject}</p>
      {details && (
        <div className="m-fade-in mt-2.5 space-y-1.5">
          <p className="px-1 text-[12.5px] text-[#71717A]">{detailDate(m._date)}</p>
          <AddressRow label="De" value={from} onCopied={onCopied} />
          <AddressRow label="Para" value={to} onCopied={onCopied} />
          {cc && <AddressRow label="Cc" value={cc} onCopied={onCopied} />}
        </div>
      )}
      {sent && m.bounced_at && isAutoResent(m.error_message) && (
        <div className="mt-3 rounded-[12px] border border-[#E6E6EF] bg-white px-3.5 py-2.5 text-[13px] leading-snug text-[#71717A]">
          <span className="font-bold">Reenviado solo.</span> El servidor del destinatario rechazó la IP de salida de este envío y se ha vuelto a enviar automáticamente desde el mismo buzón.
        </div>
      )}
      {sent && m.bounced_at && !isAutoResent(m.error_message) && (
        <div className="mt-3 rounded-[12px] border border-[#FAD3DB] bg-[#FFF3F5] px-3.5 py-2.5 text-[13px] leading-snug text-[#B4233C]">
          <span className="font-bold">No entregado.</span> {m.error_message || "El servidor del destinatario devolvió el correo."}
        </div>
      )}
      <div className="mt-2.5">
        {html
          ? <MailHtml className="m-mail" html={html} attachments={sent ? null : (m.attachments as InlineImage[] | null | undefined)} messageId={sent ? null : m.id} />
          : <div className="m-mail m-mail-plain">{plain || <span className="text-[#A1A1AA]">(sin texto)</span>}</div>}
      </div>
      {quote && <QuotedMailCard quote={quote} own={!!quote.fromEmail && quote.fromEmail.toLowerCase() === String(accountEmail || "").toLowerCase()} className="mt-2.5" />}
      {!sent && Array.isArray(m.attachments) && m.attachments.length > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {m.attachments.filter((a) => a && a.path && !a.oversized && !(a as { inline?: boolean }).inline).map((a) => (
            <button key={a.path} type="button"
              onClick={async () => { const url = await attachmentUrl(a.path); if (url) window.open(url, "_blank", "noopener"); }}
              className="m-press flex max-w-full items-center gap-2 rounded-[11px] border border-[#E6E6EF] bg-[#F4F4F8] px-3 py-2 text-left">
              {/^image\//.test(a.mime || "") ? <Paperclip className="h-4 w-4 shrink-0 text-[#6A1BFD]" /> : <FileText className="h-4 w-4 shrink-0 text-[#6A1BFD]" />}
              <span className="min-w-0 truncate text-[13.5px] font-semibold text-[#18181B]">{a.name}</span>
            </button>
          ))}
        </div>
      )}
    </article>
  );
});

function AddressRow({ label, value, onCopied }: { label: string; value: string; onCopied: (what: string) => void }) {
  return (
    <div className="flex h-[34px] items-center gap-2.5 rounded-[10px] bg-[#F7F7FA] pl-3 pr-1.5">
      <span className="w-[36px] shrink-0 text-[13px] font-bold text-[#18181B]">{label}</span>
      <span className="min-w-0 flex-1 truncate text-[13.5px] text-[#71717A]">{value}</span>
      <button type="button" aria-label={`Copiar ${value}`}
        onClick={() => { void navigator.clipboard?.writeText(value).then(() => onCopied(value), () => onCopied("")); }}
        className="m-press flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-[#71717A]">
        <Copy className="h-[15px] w-[15px]" strokeWidth={1.9} />
      </button>
    </div>
  );
}

function firstAddress(list: string | null | undefined): string {
  const m = String(list || "").match(/[^\s<>,;"]+@[^\s<>,;"]+/);
  return m ? m[0].toLowerCase() : "";
}

function otherAddresses(to: string | null | undefined, cc: string | null | undefined, account: string): string {
  const all = `${to || ""},${cc || ""}`.match(/[^\s<>,;"]+@[^\s<>,;"]+/g) || [];
  const own = account.toLowerCase();
  const first = firstAddress(to);
  const rest = Array.from(new Set(all.map((a) => a.toLowerCase()))).filter((a) => a !== own && a !== first);
  return rest.join(", ");
}

function stripTags(s: string | null | undefined): string | null {
  return s ? s.replace(/<[^>]+>/g, " ") : null;
}
