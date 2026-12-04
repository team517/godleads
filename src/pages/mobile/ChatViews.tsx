import { memo, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, ChevronLeft, Clock3, Copy, ExternalLink, Eye, EyeOff, Loader2, Megaphone, MessageSquare, MoreHorizontal, Paperclip, Plus, RefreshCw, Search, Send, Users, X } from "lucide-react";
import { LinkedInLogo } from "@/components/linkedin/LinkedInLogo";
import { WhatsAppLogo } from "@/components/whatsapp/WhatsAppLogo";
import { formatPhone, normalizePhone } from "@/lib/whatsapp";
import { CHANNELS, chatCounts, chatTitle, filterChats, leadStatusInfo, type Channel, type ChatChannelState, type ChatFilter, type ChatMsg, type ChatRow } from "./useChatChannel";
import { useVisualViewport } from "./Composer";
import { Sheet, SheetRow, SquareButton } from "./ui";

/* Pantallas de LinkedIn y WhatsApp de la app del móvil (04-12-2026): el mismo diseño que la Unibox de
   correo (tarjetas blancas, botones cuadrados, hojas desde abajo), pero cada canal con su logo, su
   color y sus burbujas, para que se sepa al instante dónde se está. */

type Notify = (text: string, tone?: "ok" | "error") => void;

export function ChannelLogo({ channel, size = 24, className = "" }: { channel: Channel; size?: number; className?: string }) {
  return channel === "linkedin"
    ? <LinkedInLogo size={size} className={className} />
    : <WhatsAppLogo size={size} className={className} />;
}

const initials = (n?: string | null) => (n || "").split(/\s+/).map((w) => Array.from(w).find((ch) => /[\p{L}\p{N}]/u.test(ch)) || "").filter(Boolean).slice(0, 2).join("").toUpperCase() || "?";
export const chatTime = (iso?: string | null, now = new Date()) => {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return "Ayer";
  if (now.getTime() - d.getTime() < 6 * 86_400_000) return d.toLocaleDateString("es-ES", { weekday: "short" }).replace(/\.$/, "");
  return d.toLocaleDateString("es-ES", { day: "numeric", month: "short" }).replace(/\.$/, "");
};
const dayLabel = (iso: string) => {
  const d = new Date(iso); const now = new Date(); const y = new Date(); y.setDate(now.getDate() - 1);
  if (d.toDateString() === now.toDateString()) return "Hoy";
  if (d.toDateString() === y.toDateString()) return "Ayer";
  return d.toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" });
};
const attachmentLabel = (a: { name?: string | null; type?: string | null }) => a?.name
  || (/^image\//.test(a?.type || "") || a?.type === "img" ? "Foto" : /^audio\//.test(a?.type || "") || a?.type === "audio" ? "Audio" : /^video\//.test(a?.type || "") || a?.type === "video" ? "Vídeo" : "Archivo");

export function ChatAvatar({ channel, chat, size = 46 }: { channel: Channel; chat: ChatRow; size?: number }) {
  const c = CHANNELS[channel];
  const badge = Math.max(15, Math.round(size * 0.38));
  const [broken, setBroken] = useState(false);
  return (
    <span className="relative shrink-0" style={{ width: size, height: size }} aria-hidden>
      {chat.attendee_picture_url && !broken
        ? <img src={chat.attendee_picture_url} alt="" loading="lazy" onError={() => setBroken(true)} className="h-full w-full rounded-full object-cover" />
        : (
          <span className="flex h-full w-full items-center justify-center rounded-full font-semibold"
            style={{ background: c.tint, color: c.dark, fontSize: Math.round(size / 2.7) }}>
            {chat.is_group ? <Users style={{ width: size / 2.3, height: size / 2.3 }} /> : chat.attendee_name ? initials(chat.attendee_name) : "#"}
          </span>
        )}
      <span className="absolute -bottom-0.5 -right-0.5 overflow-hidden rounded-[5px] ring-2 ring-white">
        <ChannelLogo channel={channel} size={badge} />
      </span>
    </span>
  );
}

/* ───────────────────────── Lista ───────────────────────── */

export function ChatList({ st, onOpen, onNew, notify }: { st: ChatChannelState; onOpen: (id: string) => void; onNew?: () => void; notify: Notify }) {
  const ch = st.channel;
  const brand = CHANNELS[ch];
  const [filter, setFilter] = useState<ChatFilter>("all");
  const [q, setQ] = useState("");
  const counts = useMemo(() => chatCounts(st.chats || []), [st.chats]);
  const shown = useMemo(() => filterChats(ch, st.chats || [], filter, q), [ch, st.chats, filter, q]);
  useEffect(() => { if (filter === "hidden" && counts.hidden === 0) setFilter("all"); }, [filter, counts.hidden]);

  const scrollRef = useRef<HTMLDivElement>(null);
  const [limit, setLimit] = useState(60);
  useEffect(() => { setLimit(60); scrollRef.current?.scrollTo({ top: 0 }); }, [filter]);
  const onScroll = () => {
    const el = scrollRef.current;
    if (el && shown.length > limit && el.scrollTop + el.clientHeight > el.scrollHeight - 900) setLimit((l) => l + 60);
  };

  const refresh = async () => {
    const err = await st.sync(true);
    if (err) notify(err, "error");
  };
  const pull = usePullToRefresh(scrollRef, refresh);

  const FILTERS: { key: ChatFilter; label: string; n: number }[] = [
    { key: "all", label: "Todas", n: counts.all },
    { key: "unread", label: "Sin leer", n: counts.unread },
    { key: "campaigns", label: "De campañas", n: counts.campaigns },
    ...(ch === "whatsapp" && counts.groups ? [{ key: "groups" as ChatFilter, label: "Grupos", n: counts.groups }] : []),
    ...(counts.hidden ? [{ key: "hidden" as ChatFilter, label: "Ocultas", n: counts.hidden }] : []),
  ];
  const down = (st.accounts || []).filter((a) => a.status !== "ok");
  const noAccounts = st.accounts !== null && st.accounts.length === 0;
  const items = shown.length > limit ? shown.slice(0, limit) : shown;

  return (
    <div className="flex h-full flex-col" data-channel={ch}>
      {/* Cabecera con el logo y el color del canal */}
      <div className="px-4 pb-1 pt-[calc(14px+env(safe-area-inset-top))]">
        <div className="flex items-center gap-3">
          <span className="overflow-hidden rounded-[10px]" style={{ boxShadow: `0 6px 16px ${brand.color}40` }}><ChannelLogo channel={ch} size={36} /></span>
          <div className="min-w-0 flex-1">
            <h1 className="text-[21px] font-bold leading-tight tracking-[-0.01em] text-[#0E1330]">{brand.label}</h1>
            <p className="truncate text-[13px] text-[#7A809B]">
              {st.chats === null ? "Cargando…" : counts.unread ? <><b style={{ color: brand.dark }}>{counts.unread} sin leer</b> · {counts.all} conversaciones</> : `${counts.all} conversaciones`}
            </p>
          </div>
          {onNew && !noAccounts && (
            <SquareButton label={`Nuevo ${brand.label}`} onClick={onNew}><Plus className="h-[21px] w-[21px]" strokeWidth={2.2} /></SquareButton>
          )}
          {!noAccounts && (
            <SquareButton label="Actualizar conversaciones" onClick={() => { if (!st.syncing) void refresh(); }}>
              <RefreshCw className={`h-[19px] w-[19px] ${st.syncing ? "m-spin" : ""}`} strokeWidth={2} style={st.syncing ? { color: brand.dark } : undefined} />
            </SquareButton>
          )}
        </div>
        {!noAccounts && (
          <label className="m-field mt-3 flex h-[46px] items-center gap-2.5 rounded-[13px] px-3.5">
            <Search className="h-[19px] w-[19px] shrink-0 text-[#5B6283]" strokeWidth={2} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Buscar en ${brand.label}...`}
              inputMode="search" enterKeyHint="search" autoCapitalize="none" autoCorrect="off" spellCheck={false}
              className="h-full min-w-0 flex-1 bg-transparent text-[16px] text-[#0E1330] outline-none placeholder:text-[#8A90AC]"
              style={{ caretColor: brand.color }} />
            {q && (
              <button type="button" aria-label="Borrar búsqueda" onClick={() => setQ("")} className="m-press flex h-6 w-6 items-center justify-center rounded-full bg-[#EEF0F6] text-[#6B7192]">
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </label>
        )}
      </div>

      {!noAccounts && (
        <div className="m-scroll flex shrink-0 gap-2 overflow-x-auto px-4 pb-2.5 pt-2" role="tablist" aria-label="Filtros">
          {FILTERS.map((f) => {
            const on = filter === f.key;
            return (
              <button key={f.key} type="button" role="tab" aria-selected={on} onClick={() => setFilter(f.key)}
                className={`m-press flex h-[34px] shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[14px] font-semibold ${on ? "text-white" : "border border-[#E3E7F2] bg-white text-[#4A5175]"}`}
                style={on ? { background: brand.dark, boxShadow: `0 4px 12px ${brand.color}45` } : undefined}>
                {f.key === "campaigns" && <Megaphone className="h-3.5 w-3.5" />}{f.key === "hidden" && <EyeOff className="h-3.5 w-3.5" />}
                {f.label}
                {f.key === "unread" && f.n > 0 && !on
                  ? <span className="rounded-full px-1.5 text-[11px] font-bold leading-[18px] text-white" style={{ background: brand.color }}>{f.n}</span>
                  : <span className={on ? "text-white/80" : "text-[#9AA0BA]"}>{f.n}</span>}
              </button>
            );
          })}
        </div>
      )}

      {down.length > 0 && (
        <div className="mx-3 mb-1 flex items-start gap-2.5 rounded-[14px] border border-[#FAD3DB] bg-[#FFF5F7] px-3.5 py-2.5 text-[13.5px] leading-snug text-[#B4233C]">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{ch === "whatsapp" ? "Tu WhatsApp se ha desconectado" : down.length === 1 ? `${down[0].name || "Tu cuenta de LinkedIn"} se ha desconectado` : `${down.length} cuentas de LinkedIn desconectadas`}: no llegan ni salen mensajes. Reconéctalo desde el ordenador.</span>
        </div>
      )}

      <div ref={scrollRef} onScroll={onScroll} className="m-scroll relative min-h-0 flex-1" {...pull.handlers}>
        <div className="m-ptr flex items-end justify-center overflow-hidden" style={{ height: pull.px }}>
          <span className={`mb-3 h-6 w-6 rounded-full border-[2.5px] border-[#DCE1EE] ${pull.busy ? "m-spin" : ""}`}
            style={{ borderTopColor: brand.color, transform: pull.busy ? undefined : `rotate(${pull.px * 4}deg)`, opacity: Math.min(1, pull.px / 40) }} />
        </div>
        {noAccounts ? (
          <ConnectState channel={ch} />
        ) : st.chats === null ? (
          <div className="space-y-[10px] px-2.5 pt-1">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="m-card flex items-center gap-3 rounded-[18px] p-3.5">
                <span className="m-skeleton h-[46px] w-[46px] shrink-0 rounded-full" />
                <div className="flex-1 space-y-2.5">
                  <span className="m-skeleton block h-3.5 w-2/5 rounded" />
                  <span className="m-skeleton block h-3.5 w-4/5 rounded" />
                </div>
              </div>
            ))}
          </div>
        ) : shown.length === 0 ? (
          <div className="m-fade-in flex flex-col items-center px-8 pt-[12vh] text-center">
            <span className="flex h-16 w-16 items-center justify-center rounded-full" style={{ background: brand.tint }}>
              <MessageSquare className="h-7 w-7" style={{ color: brand.dark }} strokeWidth={1.8} />
            </span>
            <p className="mt-4 text-[16px] font-semibold text-[#0E1330]">
              {(st.chats || []).length === 0 ? (st.syncing ? `Trayendo tus conversaciones de ${brand.label}…` : brand.empty) : q ? "Nada con esa búsqueda" : "Nada con este filtro"}
            </p>
            {(st.chats || []).length === 0 && !st.syncing && <p className="mt-1.5 text-[14.5px] text-[#6E7491]">Tira hacia abajo para traerlas.</p>}
            {st.error && <p className="mt-2 text-[13.5px] text-[#E5354F]">{st.error}</p>}
          </div>
        ) : (
          <div className="space-y-[10px] px-2.5 pb-6 pt-1">
            {filter === "hidden" && <p className="px-2 pb-1 text-[13px] text-[#7A809B]">No salen en la Unibox. Si te escriben, vuelven solas.</p>}
            {items.map((c) => (
              <ChatRowItem key={c.id} channel={ch} c={c} campaign={c.campaign_id ? st.campaigns.get(c.campaign_id) || "Campaña" : null} onOpen={onOpen} />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

const ChatRowItem = memo(function ChatRowItem({ channel, c, campaign, onOpen }: { channel: Channel; c: ChatRow; campaign: string | null; onOpen: (id: string) => void }) {
  const brand = CHANNELS[channel];
  const unread = c.unread_count !== 0;
  const n = c.unread_count > 0 ? c.unread_count : 1;
  return (
    <button type="button" onClick={() => onOpen(c.id)} data-chat={c.id}
      className="m-row m-card m-press relative flex w-full items-center gap-3 overflow-hidden rounded-[18px] py-3 pl-3 pr-3 text-left"
      style={unread ? { background: brand.soft, borderColor: `${brand.color}2E` } : undefined}>
      {unread && <span aria-hidden className="absolute inset-y-3 left-0 w-[3px] rounded-r-full" style={{ background: brand.color }} />}
      <ChatAvatar channel={channel} chat={c} />
      <span className="min-w-0 flex-1">
        <span className="flex items-baseline gap-2">
          <span className={`min-w-0 truncate text-[15.5px] text-[#0E1330] ${unread ? "font-bold" : "font-semibold"}`}>{chatTitle(channel, c)}</span>
          <span className={`ml-auto shrink-0 text-[12px] ${unread ? "font-bold" : "text-[#7C819A]"}`} style={unread ? { color: brand.dark } : undefined}>{chatTime(c.last_message_at)}</span>
        </span>
        <span className="mt-[3px] flex items-center gap-2">
          <span className={`line-clamp-1 min-w-0 flex-1 text-[14.5px] leading-[1.35] [overflow-wrap:anywhere] ${unread ? "font-medium text-[#1B2140]" : "text-[#6E7491]"}`}>
            {c.last_message_is_sender && <span className="text-[#8A90AC]">Tú: </span>}{c.last_message_text || "…"}
          </span>
          {unread && (
            <span className="flex h-[21px] min-w-[21px] shrink-0 items-center justify-center rounded-full px-1.5 text-[11.5px] font-bold text-white" style={{ background: brand.color }} aria-label={`${n} sin leer`}>
              {n > 99 ? "99+" : n}
            </span>
          )}
        </span>
        {campaign && (
          <span className="mt-1.5 inline-flex max-w-full items-center gap-1 rounded-[7px] bg-[#EEF2FE] px-1.5 py-[3px] text-[11.5px] font-semibold text-[#3B6CF6]">
            <Megaphone className="h-3 w-3 shrink-0" /><span className="truncate">{campaign}</span>
          </span>
        )}
      </span>
    </button>
  );
});

function ConnectState({ channel }: { channel: Channel }) {
  const brand = CHANNELS[channel];
  return (
    <div className="m-fade-in flex flex-col items-center px-8 pt-[10vh] text-center">
      <span className="overflow-hidden rounded-[18px]" style={{ boxShadow: `0 14px 34px ${brand.color}45` }}><ChannelLogo channel={channel} size={68} /></span>
      <h2 className="mt-6 text-[21px] font-bold tracking-[-0.01em] text-[#0E1330]">Conecta tu {brand.label}</h2>
      <p className="mt-2 max-w-[300px] text-[15px] leading-[1.45] text-[#6E7491]">
        Conéctalo desde el ordenador, en el apartado {brand.label} de Funnyleads. Después verás y contestarás aquí todas tus conversaciones.
      </p>
    </div>
  );
}

/* ───────────────────────── Conversación ───────────────────────── */

export function ChatThread({ st, onBack, notify }: { st: ChatChannelState; onBack: () => void; notify: Notify }) {
  const ch = st.channel;
  const brand = CHANNELS[ch];
  const chat = st.open;
  const vv = useVisualViewport();
  const kbOpen = !!vv && vv.h < window.innerHeight - 120;
  const style = vv && kbOpen ? { height: vv.h, transform: `translate3d(0, ${vv.top}px, 0)` } : { height: "100%" };

  const [draft, setDraft] = useState("");
  const [pending, setPending] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const draftKey = chat ? `m-chat-draft:${ch}:${chat.id}` : "";

  // Borrador de esta conversación (si se salió sin enviar).
  useEffect(() => {
    if (!draftKey) return;
    try { setDraft(localStorage.getItem(draftKey) || ""); } catch { setDraft(""); }
  }, [draftKey]);
  const changeDraft = (v: string) => {
    setDraft(v);
    try { if (v.trim()) localStorage.setItem(draftKey, v); else localStorage.removeItem(draftKey); } catch { /* sin almacenamiento */ }
  };
  // El cuadro crece con el texto (hasta 5 líneas).
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
  }, [draft]);
  // Abajo del todo al llegar mensajes, al enviar y al abrir el teclado.
  useEffect(() => {
    const el = logRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [st.msgs, pending, kbOpen]);

  /* Deslizar desde el borde izquierdo para volver (como en la conversación de correo). */
  const edge = useRef<{ x: number; y: number; on: boolean }>({ x: 0, y: 0, on: false });
  const [dx, setDx] = useState(0);
  const swipe = {
    onTouchStart: (e: React.TouchEvent) => { const t = e.touches[0]; edge.current = { x: t.clientX, y: t.clientY, on: t.clientX < 28 }; },
    onTouchMove: (e: React.TouchEvent) => {
      if (!edge.current.on) return;
      const t = e.touches[0]; const d = t.clientX - edge.current.x;
      if (Math.abs(t.clientY - edge.current.y) > 40 && d < 30) { edge.current.on = false; setDx(0); return; }
      setDx(Math.max(0, d));
    },
    onTouchEnd: () => { if (!edge.current.on) return; edge.current.on = false; if (dx > 100) onBack(); else setDx(0); },
  };

  if (!chat) return <div className="m-page h-full" />;

  const send = async () => {
    const text = draft.trim();
    if (!text || pending) return;
    setPending(text);
    changeDraft("");
    const err = await st.send(text);
    setPending(null);
    if (err) { changeDraft(text); notify(err, "error"); }
    inputRef.current?.focus({ preventScroll: true });
  };
  const refresh = async () => { const w = await st.openChat(chat.id, true); if (w) notify(w, "error"); };
  const toggleHidden = async () => {
    setMenu(false);
    const hide = !chat.hidden_at;
    const err = await st.setHidden([chat.id], hide);
    if (err) { notify(err, "error"); return; }
    notify(hide ? `Oculta de la Unibox. En tu ${brand.label} sigue igual.` : "De vuelta en la Unibox");
    if (hide) onBack();
  };

  const status = chat.lead_id ? leadStatusInfo(ch, st.leadStatus.get(chat.lead_id)) : null;
  const campaign = chat.campaign_id ? st.campaigns.get(chat.campaign_id) || "Campaña" : null;
  const subtitle = ch === "whatsapp"
    ? (chat.attendee_name && chat.attendee_phone ? formatPhone(chat.attendee_phone) : chat.is_group ? "Grupo" : brand.label)
    : (chat.attendee_headline || brand.label);
  const first = chat.attendee_name?.split(" ")[0] || (chat.is_group ? "el grupo" : "este contacto");

  let lastDay = "";
  return (
    <div className="m-page absolute inset-x-0 top-0 flex flex-col"
      style={{ ...style, ...(dx ? { transform: `translate3d(${dx}px,${kbOpen && vv ? vv.top : 0}px,0)`, transition: "none" } : {}) }}
      {...swipe}>
      {/* Cabecera */}
      <div className="relative z-10 flex items-center gap-2.5 border-b border-[#EEF0F6] bg-white px-4 pb-3 pt-[calc(14px+env(safe-area-inset-top))]">
        <SquareButton label="Volver" onClick={onBack}><ChevronLeft className="h-[22px] w-[22px]" strokeWidth={2} /></SquareButton>
        <ChatAvatar channel={ch} chat={chat} size={42} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[16.5px] font-semibold leading-tight text-[#0E1330]">{chatTitle(ch, chat)}</div>
          <div className="mt-0.5 flex items-center gap-1.5 text-[13px] text-[#6E7491]">
            <ChannelLogo channel={ch} size={13} className="shrink-0 rounded-[3px]" />
            <span className="truncate">{subtitle}</span>
          </div>
        </div>
        <SquareButton label="Más opciones" onClick={() => setMenu(true)}><MoreHorizontal className="h-[21px] w-[21px]" strokeWidth={2.4} /></SquareButton>
      </div>
      {(status || campaign) && (
        <div className="flex items-center gap-2 overflow-x-auto border-b border-[#EEF0F6] bg-white px-4 py-2">
          {status && <span className={`shrink-0 rounded-[7px] px-2 py-[3px] text-[12px] font-semibold ${status.cls}`}>{status.label}</span>}
          {campaign && (
            <span className="inline-flex min-w-0 items-center gap-1 rounded-[7px] bg-[#EEF2FE] px-2 py-[3px] text-[12px] font-semibold text-[#3B6CF6]">
              <Megaphone className="h-3 w-3 shrink-0" /><span className="truncate">{campaign}</span>
            </span>
          )}
        </div>
      )}

      {/* Mensajes, con las burbujas de cada canal */}
      <div ref={logRef} className="m-scroll min-h-0 flex-1 px-3 pb-3 pt-2" style={{ background: ch === "whatsapp" ? "#EFEAE2" : "#F3F6F8" }}>
        {st.msgs === null ? (
          <div className="flex justify-center py-14"><Loader2 className="m-spin h-6 w-6" style={{ color: brand.dark }} /></div>
        ) : st.msgs.length === 0 && !pending ? (
          <div className="flex flex-col items-center px-6 py-16 text-center text-[14.5px] text-[#6E7491]">
            <MessageSquare className="mb-2 h-7 w-7 opacity-50" />
            {st.loadingThread ? "Trayendo los mensajes…" : "Aún no hay mensajes en esta conversación."}
          </div>
        ) : (
          <div className="space-y-1.5">
            {st.msgs.map((m) => {
              const d = dayLabel(m.sent_at);
              const showDay = d !== lastDay;
              lastDay = d;
              return (
                <div key={m.id}>
                  {showDay && <DayPill channel={ch} label={d} />}
                  <Bubble channel={ch} m={m} group={!!chat.is_group} />
                </div>
              );
            })}
            {pending && (
              <Bubble channel={ch} pending group={false}
                m={{ id: "pending", message_id: "", is_sender: true, text: pending, attachments: null, sent_at: new Date().toISOString() }} />
            )}
          </div>
        )}
      </div>

      {/* Escribir */}
      <div className="border-t border-[#EEF0F6] bg-white px-3 pt-2.5" style={{ paddingBottom: kbOpen ? 8 : "calc(10px + env(safe-area-inset-bottom))" }}>
        <div className="flex items-end gap-2">
          <textarea ref={inputRef} value={draft} onChange={(e) => changeDraft(e.target.value)} rows={1} maxLength={ch === "whatsapp" ? 4000 : 8000}
            placeholder={`Escribe a ${first}…`} aria-label="Mensaje"
            className="max-h-[132px] min-h-[46px] min-w-0 flex-1 resize-none rounded-[23px] border border-[#E3E7F2] bg-[#F6F7FB] px-4 py-[11px] text-[16px] leading-[1.4] text-[#0E1330] outline-none placeholder:text-[#9AA0BA] focus:bg-white"
            style={{ caretColor: brand.color }} />
          <button type="button" aria-label="Enviar" disabled={!draft.trim() || !!pending}
            onPointerDown={(e) => e.preventDefault()} onClick={() => void send()}
            className="m-press flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-full text-white disabled:opacity-45"
            style={{ background: brand.dark, boxShadow: draft.trim() ? `0 6px 16px ${brand.color}55` : "none" }}>
            {pending ? <Loader2 className="m-spin h-5 w-5" /> : <Send className="h-[20px] w-[20px] translate-x-[1px]" strokeWidth={2} />}
          </button>
        </div>
        {!kbOpen && (
          <p className="mt-1.5 flex items-center gap-1.5 truncate px-1 text-[11.5px] text-[#8A90AC]">
            <ChannelLogo channel={ch} size={11} className="shrink-0 rounded-[3px]" /> {brand.via} desde {st.accountLabel(chat.account_id)}
          </p>
        )}
      </div>

      <Sheet open={menu} onClose={() => setMenu(false)}>
        <SheetRow icon={<RefreshCw className="h-5 w-5" style={{ color: brand.dark }} />} label="Traer lo último"
          hint={`Pide los mensajes nuevos a ${brand.label}`} onClick={() => { setMenu(false); void refresh(); }} />
        {ch === "linkedin" && chat.attendee_public_identifier && (
          <SheetRow icon={<ExternalLink className="h-5 w-5" style={{ color: brand.dark }} />} label="Ver perfil en LinkedIn"
            onClick={() => { setMenu(false); window.open(`https://www.linkedin.com/in/${encodeURIComponent(chat.attendee_public_identifier!)}/`, "_blank", "noopener"); }} />
        )}
        {ch === "whatsapp" && chat.attendee_phone && (
          <SheetRow icon={<Copy className="h-5 w-5 text-[#6B7192]" />} label="Copiar número" hint={formatPhone(chat.attendee_phone)}
            onClick={() => { setMenu(false); void navigator.clipboard?.writeText(`+${String(chat.attendee_phone).replace(/^\+/, "")}`).then(() => notify("Número copiado"), () => notify("No se pudo copiar", "error")); }} />
        )}
        <SheetRow icon={chat.hidden_at ? <Eye className="h-5 w-5 text-[#6B7192]" /> : <EyeOff className="h-5 w-5 text-[#6B7192]" />}
          label={chat.hidden_at ? "Volver a mostrar en la Unibox" : "Ocultar de la Unibox"}
          hint={chat.hidden_at ? undefined : `No se borra de ${brand.label}. Si te escriben, vuelve a salir.`}
          onClick={() => void toggleHidden()} />
      </Sheet>
    </div>
  );
}

function DayPill({ channel, label }: { channel: Channel; label: string }) {
  return (
    <div className="my-3 flex justify-center">
      <span className={`rounded-[9px] px-3 py-1 text-[12px] font-medium capitalize shadow-[0_1px_1px_rgba(0,0,0,.06)] ${channel === "whatsapp" ? "bg-white/95 text-[#54656F]" : "bg-white text-[#6E7491]"}`}>{label}</span>
    </div>
  );
}

const Bubble = memo(function Bubble({ channel, m, group, pending }: { channel: Channel; m: ChatMsg; group: boolean; pending?: boolean }) {
  const mine = m.is_sender;
  const time = new Date(m.sent_at).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
  const wa = channel === "whatsapp";
  const cls = wa
    ? (mine ? "rounded-[12px] rounded-tr-[4px] bg-[#D9FDD3] text-[#111B21]" : "rounded-[12px] rounded-tl-[4px] bg-white text-[#111B21]")
    : (mine ? "rounded-[18px] rounded-br-[6px] bg-[#0280BA] text-white" : "rounded-[18px] rounded-bl-[6px] border border-[#E3E8EE] bg-white text-[#1B2140]");
  const meta = wa ? "text-[#667781]" : mine ? "text-white/75" : "text-[#8A90AC]";
  return (
    <div className={`flex ${mine ? "justify-end" : "justify-start"} ${pending ? "opacity-70" : ""}`}>
      <div className={`max-w-[84%] px-3 py-[7px] text-[15.5px] leading-[1.4] shadow-[0_1px_1px_rgba(11,20,26,.08)] ${cls}`}>
        {wa && group && !mine && m.sender_name && <p className="text-[12.5px] font-semibold text-[#128C4A]">{m.sender_name}</p>}
        {m.text && <p className="whitespace-pre-wrap [overflow-wrap:anywhere]">{m.text}</p>}
        {(m.attachments || []).map((a, i) => (
          <p key={i} className={`mt-1 flex items-center gap-1 text-[13px] ${meta}`}><Paperclip className="h-3.5 w-3.5" />{attachmentLabel(a)}</p>
        ))}
        <p className={`mt-0.5 flex items-center justify-end gap-1 text-[11px] ${meta}`}>
          {pending && <Clock3 className="h-3 w-3" />}{time}
        </p>
      </div>
    </div>
  );
});

/* ───────────────────────── Nuevo WhatsApp ───────────────────────── */

export function NewWhatsAppSheet({ open, onClose, onStart }: { open: boolean; onClose: () => void; onStart: (phone: string, text: string) => Promise<boolean> }) {
  const [phone, setPhone] = useState("");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (!open) { setBusy(false); } }, [open]);
  const norm = normalizePhone(phone);
  const go = async () => {
    if (!norm || !text.trim() || busy) return;
    setBusy(true);
    const ok = await onStart(norm, text.trim());
    setBusy(false);
    if (ok) { setPhone(""); setText(""); }
  };
  return (
    <Sheet open={open} onClose={onClose} title="Nuevo WhatsApp">
      <div className="space-y-2.5 px-2 pb-2">
        <p className="px-1 text-[13.5px] text-[#6E7491]">Escribe a un número desde tu WhatsApp conectado. Sin prefijo se entiende +34.</p>
        <input value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="+34 600 11 22 33" inputMode="tel" autoComplete="off" aria-label="Número"
          className="h-12 w-full rounded-[12px] border border-[#E3E7F2] bg-[#F8F9FD] px-3.5 text-[16px] outline-none focus:border-[#25D366]" />
        {phone.trim() && (norm
          ? <p className="px-1 text-[13px] text-[#6E7491]">Se enviará a <b className="text-[#0E1330]">{formatPhone(norm)}</b></p>
          : <p className="px-1 text-[13px] text-[#E5354F]">El número no parece válido.</p>)}
        <textarea value={text} onChange={(e) => setText(e.target.value)} rows={4} maxLength={4000} placeholder="Escribe el mensaje…" aria-label="Mensaje"
          className="w-full resize-none rounded-[12px] border border-[#E3E7F2] bg-[#F8F9FD] px-3.5 py-3 text-[16px] leading-[1.4] outline-none focus:border-[#25D366]" />
        <button type="button" disabled={!norm || !text.trim() || busy} onClick={() => void go()}
          className="m-press flex h-12 w-full items-center justify-center gap-2 rounded-[13px] bg-[#128C4A] text-[16px] font-semibold text-white shadow-[0_8px_20px_rgba(37,211,102,.3)] disabled:opacity-50 disabled:shadow-none">
          {busy ? <Loader2 className="m-spin h-5 w-5" /> : <Send className="h-[18px] w-[18px]" />} Enviar
        </button>
      </div>
    </Sheet>
  );
}

/* Tirar hacia abajo para actualizar. */
function usePullToRefresh(ref: React.RefObject<HTMLDivElement>, onRefresh: () => Promise<unknown>) {
  const st = useRef<{ y: number; on: boolean }>({ y: 0, on: false });
  const [px, setPx] = useState(0);
  const [busy, setBusy] = useState(false);
  const handlers = {
    onTouchStart: (e: React.TouchEvent) => { if ((ref.current?.scrollTop || 0) <= 0) st.current = { y: e.touches[0].clientY, on: true }; },
    onTouchMove: (e: React.TouchEvent) => {
      if (!st.current.on) return;
      const d = e.touches[0].clientY - st.current.y;
      setPx(d <= 0 ? 0 : Math.min(110, d * 0.5));
    },
    onTouchEnd: async () => {
      if (!st.current.on) return;
      st.current.on = false;
      if (px >= 54) {
        setBusy(true); setPx(56);
        try { await onRefresh(); } finally { setBusy(false); setPx(0); }
      } else setPx(0);
    },
  };
  return { px, busy, handlers };
}
