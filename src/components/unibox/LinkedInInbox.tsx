import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertTriangle, ArrowLeft, Check, ExternalLink, Eye, EyeOff, ListChecks, Loader2, Megaphone, MessageSquare, Paperclip, RefreshCw, Search, Send, X } from "lucide-react";
import { formatDistanceToNowStrict } from "date-fns";
import { es } from "date-fns/locale";
import { toast } from "sonner";
import { ScheduleSendButton } from "@/components/unibox/ScheduleSendButton";
import { ScheduledBubbles, useChatScheduled } from "@/components/unibox/ChatScheduled";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { LinkedInLogo } from "@/components/linkedin/LinkedInLogo";
import { LEAD_STATUS, liCall, type LeadStatus } from "@/lib/linkedin";
import { notifyLinkedInUnreadChanged } from "@/lib/linkedin-unread";

/* Unibox › LinkedIn (28-11-2026): todas las conversaciones de LinkedIn de tus cuentas conectadas.
   Lo nuevo llega por el aviso de Unipile y se guarda en linkedin_chats / linkedin_messages; esta
   pantalla lee de ahí (cada 15 s) y sólo le pide a Unipile al abrir una conversación sin nada
   guardado o al pulsar actualizar. Contestar sale por LinkedIn desde la cuenta de la conversación. */

interface Chat {
  id: string; account_id: string; chat_id: string;
  attendee_name: string | null; attendee_public_identifier: string | null; attendee_picture_url: string | null; attendee_headline: string | null;
  lead_id: string | null; campaign_id: string | null;
  last_message_text: string | null; last_message_at: string | null; last_message_is_sender: boolean | null; unread_count: number;
  hidden_at?: string | null;
}
interface Msg { id: string; message_id: string; is_sender: boolean; text: string | null; attachments: { name?: string | null }[]; sent_at: string }
type Filter = "all" | "unread" | "campaigns" | "hidden";

// Iniciales por letras (no por "unidades" de texto): un emoji en el nombre ya no sale como "�".
const initials = (n?: string | null) => (n || "").split(/\s+/).map((w) => Array.from(w).find((ch) => /[\p{L}\p{N}]/u.test(ch)) || "").filter(Boolean).slice(0, 2).join("").toUpperCase() || "?";
const shortTime = (iso?: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  const now = new Date();
  if (d.toDateString() === now.toDateString()) return d.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
  if (now.getTime() - d.getTime() < 6 * 86_400_000) return d.toLocaleDateString("es-ES", { weekday: "short" });
  return d.toLocaleDateString("es-ES", { day: "numeric", month: "short" });
};
const dayLabel = (iso: string) => {
  const d = new Date(iso); const now = new Date(); const y = new Date(); y.setDate(now.getDate() - 1);
  if (d.toDateString() === now.toDateString()) return "Hoy";
  if (d.toDateString() === y.toDateString()) return "Ayer";
  return d.toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" });
};

function Avatar({ chat, size = 44 }: { chat: Pick<Chat, "attendee_name" | "attendee_picture_url">; size?: number }) {
  const badge = Math.max(14, Math.round(size * 0.38));
  return (
    <span className="relative flex-shrink-0" style={{ width: size, height: size }}>
      {chat.attendee_picture_url
        ? <img src={chat.attendee_picture_url} alt="" className="h-full w-full rounded-full object-cover" />
        : <span className="flex h-full w-full items-center justify-center rounded-full bg-[#0280BA]/10 font-semibold text-[#0280BA] dark:bg-[#0280BA]/25 dark:text-sky-300" style={{ fontSize: size / 2.8 }}>{initials(chat.attendee_name)}</span>}
      <span className="absolute -bottom-0.5 -right-0.5 overflow-hidden rounded-[4px] ring-2 ring-card"><LinkedInLogo size={badge} /></span>
    </span>
  );
}

export { useLinkedInUnread } from "@/lib/linkedin-unread";

export function LinkedInInbox() {
  const navigate = useNavigate();
  const [accounts, setAccounts] = useState<{ id: string; name: string | null; status: string; picture_url: string | null }[] | null>(null);
  // Cuentas (13-12-2026): como los buzones de correo, se ven todas juntas o una sola. La respuesta sale
  // siempre por la cuenta de esa conversación.
  const [accountFilter, setAccountFilter] = useState<string>("all");
  const [chats, setChats] = useState<Chat[] | null>(null);
  const [campaigns, setCampaigns] = useState<Map<string, string>>(new Map());
  const [leadStatus, setLeadStatus] = useState<Map<string, LeadStatus>>(new Map());
  const [filter, setFilter] = useState<Filter>("all");
  // Selección de varias conversaciones (para ocultarlas o mostrarlas de golpe).
  const [selecting, setSelecting] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const toggleSel = (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const stopSelecting = () => { setSelecting(false); setSelected(new Set()); };
  useEffect(() => { setSelected(new Set()); }, [filter]);
  const [q, setQ] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [msgs, setMsgs] = useState<Msg[] | null>(null);
  const [loadingThread, setLoadingThread] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [draft, setDraft] = useState("");
  const sched = useChatScheduled("linkedin", openId);
  const [sending, setSending] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  // Para avisar de mensajes NUEVOS que llegan con la bandeja abierta (no de los que ya estaban).
  const seenRef = useRef<Map<string, string> | null>(null);
  const openIdRef = useRef<string | null>(null);
  openIdRef.current = openId;
  const [fresh, setFresh] = useState<Set<string>>(new Set());

  const loadChats = useCallback(async () => {
    const [{ data: accs }, { data: cs }, { data: camps }] = await Promise.all([
      (supabase as any).from("linkedin_accounts").select("id, name, status, picture_url").neq("status", "deleted").order("created_at"),
      (supabase as any).from("linkedin_chats").select("*").order("last_message_at", { ascending: false, nullsFirst: false }).limit(400),
      (supabase as any).from("linkedin_campaigns").select("id, name"),
    ]);
    setAccounts(accs || []);
    const list = (cs || []) as Chat[];
    // ¿Ha llegado algo desde la última vez? Aviso con su nombre y la conversación resaltada un rato.
    const prev = seenRef.current;
    if (prev) {
      const arrived = list.filter((c) => !c.hidden_at && c.unread_count !== 0 && !c.last_message_is_sender && c.last_message_at
        && c.last_message_at !== prev.get(c.id) && c.id !== openIdRef.current);
      for (const c of arrived.slice(0, 3)) {
        toast(`${c.attendee_name || "Nuevo mensaje"} · LinkedIn`, { description: (c.last_message_text || "").slice(0, 120), icon: <LinkedInLogo size={18} /> });
      }
      if (arrived.length) {
        setFresh((f) => new Set([...f, ...arrived.map((c) => c.id)]));
        notifyLinkedInUnreadChanged();
        setTimeout(() => setFresh((f) => { const n = new Set(f); arrived.forEach((c) => n.delete(c.id)); return n; }), 8000);
      }
    }
    seenRef.current = new Map(list.map((c) => [c.id, c.last_message_at || ""]));
    setChats(list);
    setCampaigns(new Map(((camps || []) as { id: string; name: string }[]).map((c) => [c.id, c.name])));
    const leadIds = [...new Set(list.map((c) => c.lead_id).filter(Boolean))] as string[];
    if (leadIds.length) {
      const m = new Map<string, LeadStatus>();
      for (let i = 0; i < leadIds.length; i += 200) {
        const { data: ls } = await (supabase as any).from("linkedin_leads").select("id, status").in("id", leadIds.slice(i, i + 200));
        for (const l of (ls || []) as { id: string; status: LeadStatus }[]) m.set(l.id, l.status);
      }
      setLeadStatus(m);
    }
  }, []);

  const sync = useCallback(async (force = false) => {
    setSyncing(true);
    try {
      const r = await liCall<{ errors: string[] }>("inbox_sync", { force });
      if (force && r.errors?.length) toast.error(r.errors[0]);
      await loadChats();
    } catch (e) {
      if (force) toast.error((e as Error).message);
    } finally {
      setSyncing(false);
    }
  }, [loadChats]);

  useEffect(() => { void loadChats().then(() => sync(false)); }, [loadChats, sync]);
  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) void loadChats(); }, 15_000);
    return () => clearInterval(t);
  }, [loadChats]);

  const openChat = useCallback(async (id: string, force = false) => {
    setOpenId(id);
    setLoadingThread(true);
    if (!force) setMsgs(null);
    setChats((cs) => (cs || []).map((c) => (c.id === id ? { ...c, unread_count: 0 } : c)));
    try {
      const r = await liCall<{ messages: Msg[]; warning: string | null; chat: Chat }>("inbox_messages", { chat_ref: id, force });
      setMsgs(r.messages);
      notifyLinkedInUnreadChanged();
      if (r.chat) setChats((cs) => (cs || []).map((c) => (c.id === id ? r.chat : c)));
      if (r.warning) toast.warning(r.warning);
    } catch (e) {
      toast.error((e as Error).message);
      setMsgs([]);
    } finally {
      setLoadingThread(false);
      setTimeout(() => inputRef.current?.focus(), 50);
    }
  }, []);

  // Lo nuevo de la conversación abierta (ya guardado por el aviso), sin gastar lecturas de Unipile.
  useEffect(() => {
    if (!openId) return;
    const t = setInterval(async () => {
      if (document.hidden) return;
      const { data } = await (supabase as any).from("linkedin_messages").select("id, message_id, is_sender, text, attachments, sent_at").eq("chat_ref", openId).order("sent_at").limit(500);
      if (data && data.length !== (msgs?.length || 0)) {
        setMsgs(data as Msg[]);
        await (supabase as any).from("linkedin_chats").update({ unread_count: 0 }).eq("id", openId);
      }
    }, 10_000);
    return () => clearInterval(t);
  }, [openId, msgs?.length]);

  useEffect(() => { const el = logRef.current; if (el) el.scrollTop = el.scrollHeight; }, [msgs]);

  const send = async () => {
    const text = draft.trim();
    if (!text || !openId || sending) return;
    setSending(true);
    try {
      await liCall("inbox_send", { chat_ref: openId, text });
      setDraft("");
      const { data } = await (supabase as any).from("linkedin_messages").select("id, message_id, is_sender, text, attachments, sent_at").eq("chat_ref", openId).order("sent_at").limit(500);
      setMsgs((data || []) as Msg[]);
      void loadChats();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSending(false);
      inputRef.current?.focus();
    }
  };

  /** Ocultar (o volver a mostrar) conversaciones en la Unibox. En LinkedIn no se borra nada. */
  const setHidden = async (ids: string[], hide: boolean, undo = true) => {
    if (!ids.length) return;
    const at = hide ? new Date().toISOString() : null;
    const before = new Map((chats || []).filter((c) => ids.includes(c.id)).map((c) => [c.id, c.hidden_at ?? null]));
    setChats((cs) => (cs || []).map((c) => (ids.includes(c.id) ? { ...c, hidden_at: at } : c)));
    if (hide && openId && ids.includes(openId)) { setOpenId(null); setMsgs(null); }
    for (let i = 0; i < ids.length; i += 200) {
      const { error } = await (supabase as any).from("linkedin_chats").update({ hidden_at: at }).in("id", ids.slice(i, i + 200));
      if (error) { toast.error(error.message); setChats((cs) => (cs || []).map((c) => (before.has(c.id) ? { ...c, hidden_at: before.get(c.id) ?? null } : c))); return; }
    }
    notifyLinkedInUnreadChanged();
    const label = ids.length === 1 ? "Conversación" : `${ids.length} conversaciones`;
    if (undo) toast.success(hide ? `${label} oculta${ids.length === 1 ? "" : "s"} de la Unibox` : `${label} de vuelta en la Unibox`, {
      description: hide ? "En LinkedIn sigue igual. Si te escriben, vuelve a aparecer." : undefined,
      action: { label: "Deshacer", onClick: () => void setHidden(ids, !hide, false) },
    });
  };

  const byAccount = useMemo(() => {
    const m = new Map<string, { n: number; unread: number }>();
    for (const c of (chats || []).filter((c) => !c.hidden_at)) {
      const e = m.get(c.account_id) || { n: 0, unread: 0 };
      e.n++; if (c.unread_count !== 0) e.unread++;
      m.set(c.account_id, e);
    }
    return m;
  }, [chats]);
  const counts = useMemo(() => {
    const visible = (chats || []).filter((c) => !c.hidden_at && (accountFilter === "all" || c.account_id === accountFilter));
    return {
      all: visible.length,
      unread: visible.filter((c) => c.unread_count !== 0).length,
      campaigns: visible.filter((c) => c.campaign_id).length,
      hidden: (chats || []).filter((c) => c.hidden_at && (accountFilter === "all" || c.account_id === accountFilter)).length,
    };
  }, [chats, accountFilter]);
  const shown = useMemo(() => {
    const term = q.trim().toLowerCase();
    return (chats || []).filter((c) =>
      (accountFilter === "all" || c.account_id === accountFilter) &&
      (filter === "hidden" ? !!c.hidden_at : !c.hidden_at) &&
      (filter === "all" || filter === "hidden" || (filter === "unread" ? c.unread_count !== 0 : !!c.campaign_id)) &&
      (!term || `${c.attendee_name || ""} ${c.attendee_headline || ""} ${c.last_message_text || ""}`.toLowerCase().includes(term)));
  }, [chats, filter, q, accountFilter]);
  const open = (chats || []).find((c) => c.id === openId) || null;
  const accountName = (id: string) => accounts?.find((a) => a.id === id)?.name || "tu cuenta";
  const manyAccounts = (accounts || []).length > 1;
  useEffect(() => { if (accountFilter !== "all" && accounts && !accounts.some((a) => a.id === accountFilter)) setAccountFilter("all"); }, [accounts, accountFilter]);

  // Sin LinkedIn conectado todavía.
  if (accounts !== null && accounts.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center rounded-md border border-border/60 bg-card px-6 py-16 text-center shadow-rest">
        <span className="overflow-hidden rounded-2xl shadow-lg shadow-[#0280BA]/20"><LinkedInLogo size={56} /></span>
        <h3 className="mt-5 font-display text-lg font-semibold tracking-[-0.03em]">Conecta tu LinkedIn</h3>
        <p className="mt-1.5 max-w-sm text-sm text-muted-foreground">Aquí verás y contestarás todas tus conversaciones de LinkedIn, junto a tus correos.</p>
        <Button className="mt-5 gap-2" onClick={() => navigate("/linkedin")}>Ir a LinkedIn</Button>
      </div>
    );
  }

  const FILTERS: { key: Filter; label: string; n: number }[] = [
    { key: "all", label: "Todas", n: counts.all },
    { key: "unread", label: "Sin leer", n: counts.unread },
    { key: "campaigns", label: "De campañas", n: counts.campaigns },
    ...(counts.hidden ? [{ key: "hidden" as Filter, label: "Ocultas", n: counts.hidden }] : []),
  ];
  const down = (accounts || []).filter((a) => a.status !== "ok");

  let lastDay = "";
  return (
    <div className="flex min-h-[560px] min-h-0 flex-1 overflow-hidden rounded-md border border-border/60 bg-card shadow-rest">
      {/* Lista */}
      <aside className={`${open ? "hidden lg:flex" : "flex"} w-full flex-col border-r border-border/60 lg:w-[380px] lg:flex-shrink-0`}>
        <div className="space-y-2.5 border-b border-border/60 p-3">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar en LinkedIn" className="h-9 pl-8 text-sm" />
            </div>
            <Button variant={selecting ? "default" : "outline"} size="icon" className={`h-9 w-9 flex-shrink-0 ${selecting ? "bg-[#0280BA] text-white hover:bg-[#02639a]" : ""}`}
              onClick={() => (selecting ? stopSelecting() : setSelecting(true))} title={selecting ? "Salir de la selección" : "Seleccionar varias conversaciones"} aria-label="Seleccionar varias" aria-pressed={selecting}>
              <ListChecks className="h-4 w-4" />
            </Button>
            <Button variant="outline" size="icon" className="h-9 w-9 flex-shrink-0" onClick={() => void sync(true)} disabled={syncing} title="Traer conversaciones de LinkedIn" aria-label="Actualizar conversaciones">
              <RefreshCw className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`} />
            </Button>
          </div>
          {manyAccounts && (
            <div className="flex gap-1.5 overflow-x-auto no-scrollbar" role="radiogroup" aria-label="Cuenta de LinkedIn">
              <button type="button" role="radio" aria-checked={accountFilter === "all"} onClick={() => setAccountFilter("all")}
                className={`inline-flex flex-shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold transition-colors ${accountFilter === "all" ? "border-transparent bg-foreground text-background" : "border-border bg-card text-muted-foreground hover:bg-muted/60"}`}>
                Todas las cuentas <span className="opacity-70">{(accounts || []).length}</span>
              </button>
              {(accounts || []).map((a) => {
                const on = accountFilter === a.id;
                const st = byAccount.get(a.id) || { n: 0, unread: 0 };
                const initials = (a.name || "?").split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
                return (
                  <button key={a.id} type="button" role="radio" aria-checked={on} onClick={() => setAccountFilter(on ? "all" : a.id)} title={a.status !== "ok" ? "Cuenta desconectada" : undefined}
                    className={`inline-flex max-w-[190px] flex-shrink-0 items-center gap-1.5 rounded-full border py-0.5 pl-0.5 pr-2.5 text-xs font-semibold transition-colors ${on ? "border-transparent bg-[#0280BA] text-white" : "border-border bg-card text-muted-foreground hover:bg-muted/60"}`}>
                    {a.picture_url
                      ? <img src={a.picture_url} alt="" className="h-5 w-5 flex-shrink-0 rounded-full object-cover" />
                      : <span className={`flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full text-[9px] font-bold ${on ? "bg-white/25" : "bg-[#0280BA]/10 dark:bg-[rgba(2,128,186,0.15)] text-[#0280BA] dark:text-[#72CDF6]"}`}>{initials}</span>}
                    <span className="truncate">{a.name || "Cuenta"}</span>
                    {a.status !== "ok" && <AlertTriangle className={`h-3 w-3 flex-shrink-0 ${on ? "text-white" : "text-destructive"}`} />}
                    {st.unread > 0 && !on
                      ? <span className="rounded-full bg-[#0280BA] px-1.5 text-[10.5px] font-bold text-white">{st.unread}</span>
                      : <span className="opacity-70">{st.n}</span>}
                  </button>
                );
              })}
            </div>
          )}
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
            {FILTERS.map((f) => (
              <button key={f.key} type="button" onClick={() => setFilter(f.key)}
                className={`inline-flex flex-shrink-0 items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${filter === f.key ? "border-transparent bg-[#0280BA] text-white" : "border-border bg-card text-muted-foreground hover:bg-muted/60"}`}>
                {f.key === "campaigns" && <Megaphone className="h-3 w-3" />}{f.key === "hidden" && <EyeOff className="h-3 w-3" />}{f.label}
                {f.key === "unread" && f.n > 0 && filter !== "unread"
                  ? <span className="rounded-full bg-[#0280BA] px-1.5 text-[10.5px] font-bold text-white">{f.n}</span>
                  : <span className="opacity-70">{f.n}</span>}
              </button>
            ))}
          </div>
        </div>
        {down.length > 0 && (
          <button type="button" onClick={() => navigate("/linkedin?v=cuentas")}
            className="flex items-center gap-2 border-b border-destructive/20 bg-destructive/5 px-3 py-2 text-left text-xs text-destructive hover:bg-destructive/10">
            <AlertTriangle className="h-3.5 w-3.5 flex-shrink-0" />
            <span className="flex-1">{down.length === 1 ? `${down[0].name || "Tu cuenta"} se ha desconectado: no llegan ni salen mensajes.` : `${down.length} cuentas desconectadas.`}</span>
            <b>Reconectar</b>
          </button>
        )}
        {selecting && (
          <div className="flex flex-wrap items-center gap-2 border-b border-border/60 bg-[#0280BA]/[0.06] px-3 py-2 text-xs">
            <button type="button" onClick={() => setSelected(selected.size === shown.length && shown.length > 0 ? new Set() : new Set(shown.map((c) => c.id)))}
              className="inline-flex items-center gap-2 rounded-md px-1 py-1 font-semibold text-foreground hover:bg-muted/60">
              <span className={`flex h-4 w-4 items-center justify-center rounded border ${selected.size && selected.size === shown.length ? "border-[#0280BA] dark:border-[#5CC4F5] bg-[#0280BA] text-white" : selected.size ? "border-[#0280BA] dark:border-[#5CC4F5] bg-[#0280BA]/30" : "border-muted-foreground/50 bg-card"}`}>
                {selected.size > 0 && <Check className="h-3 w-3" strokeWidth={3} />}
              </span>
              {selected.size === shown.length && shown.length > 0 ? "Quitar todas" : `Todas (${shown.length})`}
            </button>
            <span className="text-muted-foreground">{selected.size ? `${selected.size} seleccionada${selected.size === 1 ? "" : "s"}` : "Toca las conversaciones"}</span>
            <span className="ml-auto flex items-center gap-1">
              <Button size="sm" className="h-7 gap-1.5 bg-[#0280BA] text-xs text-white hover:bg-[#02639a]" disabled={!selected.size}
                onClick={() => { void setHidden([...selected], filter !== "hidden"); stopSelecting(); }}>
                {filter === "hidden" ? <><Eye className="h-3.5 w-3.5" /> Mostrar</> : <><EyeOff className="h-3.5 w-3.5" /> Ocultar</>}
              </Button>
              <Button variant="ghost" size="icon" className="h-7 w-7" onClick={stopSelecting} aria-label="Cancelar selección"><X className="h-4 w-4" /></Button>
            </span>
          </div>
        )}
        {!selecting && filter === "hidden" && shown.length > 0 && (
          <div className="flex items-center justify-between gap-2 border-b border-border/60 bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
            <span>No salen en la Unibox. Si te escriben, vuelven solas.</span>
            <Button variant="ghost" size="sm" className="h-7 gap-1.5 text-xs" onClick={() => void setHidden(shown.map((c) => c.id), false)}><Eye className="h-3.5 w-3.5" /> Mostrar todas</Button>
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto">
          {chats === null ? (
            <div className="flex justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
          ) : shown.length === 0 ? (
            <div className="px-6 py-14 text-center text-sm text-muted-foreground">
              {chats.length === 0 ? (syncing ? "Trayendo tus conversaciones de LinkedIn…" : "Aún no hay conversaciones. Pulsa actualizar para traerlas.") : "Nada con este filtro."}
            </div>
          ) : (
            <ul>
              {shown.map((c) => {
                const active = c.id === openId;
                const unread = c.unread_count !== 0;
                const unreadN = c.unread_count > 0 ? c.unread_count : 1;
                return (
                  <li key={c.id} className="group/row relative">
                    {!selecting && <button type="button" onClick={() => void setHidden([c.id], !c.hidden_at)}
                      title={c.hidden_at ? "Volver a mostrar en la Unibox" : "Ocultar de la Unibox (no se borra de LinkedIn)"}
                      aria-label={c.hidden_at ? "Volver a mostrar" : "Ocultar conversación"}
                      className="absolute right-2 top-1/2 z-10 hidden h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-border/70 bg-card text-muted-foreground shadow-sm transition-colors hover:bg-muted hover:text-foreground focus-visible:flex group-hover/row:flex">
                      {c.hidden_at ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
                    </button>}
                    <button type="button" onClick={() => (selecting ? toggleSel(c.id) : void openChat(c.id))} aria-pressed={selecting ? selected.has(c.id) : undefined}
                      className={`relative flex w-full items-start gap-3 border-b border-border/40 px-3 py-3 text-left transition-colors ${
                        selecting && selected.has(c.id) ? "bg-[#0280BA]/[0.12] dark:bg-[#0280BA]/20"
                        : active ? "bg-[#0280BA]/[0.08] dark:bg-[#0280BA]/15"
                        : unread ? "bg-[#0280BA]/[0.045] hover:bg-[#0280BA]/[0.08] dark:bg-[#0280BA]/10 dark:hover:bg-[#0280BA]/15"
                        : "hover:bg-muted/50"} ${fresh.has(c.id) ? "ring-2 ring-inset ring-[#0280BA]/40" : ""}`}>
                      {unread && <span aria-hidden className="absolute inset-y-2 left-0 w-[3px] rounded-r-full bg-[#0280BA]" />}
                      {selecting && (
                        <span className={`mt-3 flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-md border-2 transition-colors ${selected.has(c.id) ? "border-[#0280BA] dark:border-[#5CC4F5] bg-[#0280BA] text-white" : "border-muted-foreground/40 bg-card"}`} aria-hidden>
                          {selected.has(c.id) && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
                        </span>
                      )}
                      <Avatar chat={c} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline gap-2">
                          <span className={`truncate text-sm ${unread ? "font-bold text-foreground" : "font-semibold text-foreground/90"}`}>{c.attendee_name || "Contacto de LinkedIn"}</span>
                          <span className={`ml-auto flex-shrink-0 text-[11px] ${unread ? "font-bold text-[#0280BA] dark:text-sky-300" : "text-muted-foreground"}`}>{shortTime(c.last_message_at)}</span>
                        </span>
                        <span className="mt-0.5 flex items-center gap-2">
                          <span className={`line-clamp-1 flex-1 text-[13px] ${unread ? "font-semibold text-foreground" : "text-muted-foreground"}`}>
                            {c.last_message_is_sender ? <span className="text-muted-foreground">Tú: </span> : null}{c.last_message_text || "…"}
                          </span>
                          {unread && (
                            <span className="flex h-[22px] min-w-[22px] flex-shrink-0 items-center justify-center rounded-full bg-[#0280BA] px-1.5 text-[11.5px] font-bold text-white shadow-sm shadow-[#0280BA]/30 ring-2 ring-card" aria-label={`${unreadN} sin leer`}>
                              {unreadN > 99 ? "99+" : unreadN}
                            </span>
                          )}
                        </span>
                        {(c.campaign_id || (manyAccounts && accountFilter === "all")) && (
                          <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            {c.campaign_id && (
                              <span className="inline-flex max-w-full items-center gap-1 rounded-md bg-primary/10 px-1.5 py-0.5 text-[10.5px] font-semibold text-primary">
                                <Megaphone className="h-2.5 w-2.5 flex-shrink-0" /><span className="truncate">{campaigns.get(c.campaign_id) || "Campaña"}</span>
                              </span>
                            )}
                            {manyAccounts && accountFilter === "all" && (
                              <span className="inline-flex max-w-full items-center gap-1 rounded-md bg-[#0280BA]/10 dark:bg-[rgba(2,128,186,0.15)] px-1.5 py-0.5 text-[10.5px] font-semibold text-[#0280BA] dark:text-sky-300">
                                <LinkedInLogo size={9} /><span className="truncate">{accountName(c.account_id)}</span>
                              </span>
                            )}
                          </span>
                        )}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </aside>

      {/* Conversación */}
      <section className={`${open ? "flex" : "hidden lg:flex"} min-w-0 flex-1 flex-col`}>
        {!open ? (
          <div className="flex flex-1 flex-col items-center justify-center px-10 text-center">
            <span className="overflow-hidden rounded-2xl"><LinkedInLogo size={52} /></span>
            <h3 className="mt-4 font-display text-lg font-semibold tracking-[-0.03em]">Tus mensajes de LinkedIn</h3>
            <p className="mt-1.5 max-w-xs text-sm text-muted-foreground">Elige una conversación para leerla y contestar desde aquí.</p>
          </div>
        ) : (
          <>
            <header className="flex items-center gap-3 border-b border-border/60 px-3 py-2.5 sm:px-4">
              <Button variant="ghost" size="icon" className="h-8 w-8 lg:hidden" onClick={() => { setOpenId(null); setMsgs(null); }} aria-label="Volver"><ArrowLeft className="h-4 w-4" /></Button>
              <Avatar chat={open} size={40} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate font-semibold">{open.attendee_name || "Contacto de LinkedIn"}</span>
                  {open.lead_id && leadStatus.get(open.lead_id) && (
                    <span className={`rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold ${LEAD_STATUS[leadStatus.get(open.lead_id)!].cls}`}>{LEAD_STATUS[leadStatus.get(open.lead_id)!].label}</span>
                  )}
                </div>
                <p className="truncate text-xs text-muted-foreground">
                  {manyAccounts && <span className="font-semibold text-[#0280BA] dark:text-sky-300">{accountName(open.account_id)} · </span>}
                  {open.attendee_headline || (open.campaign_id ? `Campaña: ${campaigns.get(open.campaign_id) || ""}` : `Por ${accountName(open.account_id)}`)}
                </p>
              </div>
              {open.campaign_id && (
                <button type="button" onClick={() => navigate(`/linkedin?c=${open.campaign_id}`)} className="hidden items-center gap-1 rounded-md bg-primary/10 px-2 py-1 text-[11px] font-semibold text-primary hover:bg-primary/15 sm:inline-flex">
                  <Megaphone className="h-3 w-3" />{campaigns.get(open.campaign_id) || "Campaña"}
                </button>
              )}
              <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground" onClick={() => void setHidden([open.id], !open.hidden_at)}
                title={open.hidden_at ? "Volver a mostrar en la Unibox" : "Ocultar de la Unibox (no se borra de LinkedIn)"}>
                {open.hidden_at ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}<span className="hidden sm:inline">{open.hidden_at ? "Mostrar" : "Ocultar"}</span>
              </Button>
              {open.attendee_public_identifier && (
                <a href={`https://www.linkedin.com/in/${encodeURIComponent(open.attendee_public_identifier)}/`} target="_blank" rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[#0280BA] hover:bg-[#0280BA]/10 dark:hover:bg-[rgba(2,128,186,0.15)] dark:text-sky-300" title="Ver su perfil en LinkedIn">
                  <ExternalLink className="h-3.5 w-3.5" /><span className="hidden sm:inline">Perfil</span>
                </a>
              )}
              <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => void openChat(open.id, true)} disabled={loadingThread} title="Traer lo último de LinkedIn" aria-label="Actualizar conversación">
                <RefreshCw className={`h-4 w-4 ${loadingThread ? "animate-spin" : ""}`} />
              </Button>
            </header>

            <div ref={logRef} className="min-h-0 flex-1 space-y-1 overflow-y-auto bg-muted/20 px-3 py-4 sm:px-6">
              {msgs === null ? (
                <div className="flex justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
              ) : msgs.length === 0 ? (
                <div className="flex flex-col items-center py-16 text-center text-sm text-muted-foreground"><MessageSquare className="mb-2 h-6 w-6 opacity-50" />Aún no hay mensajes en esta conversación.</div>
              ) : msgs.map((m) => {
                const d = dayLabel(m.sent_at);
                const showDay = d !== lastDay;
                lastDay = d;
                return (
                  <div key={m.id}>
                    {showDay && <div className="my-3 flex justify-center"><span className="rounded-full bg-card px-3 py-1 text-[11px] font-medium capitalize text-muted-foreground shadow-rest">{d}</span></div>}
                    <div className={`flex ${m.is_sender ? "justify-end" : "justify-start"}`}>
                      <div className={`max-w-[82%] rounded-2xl px-3.5 py-2 text-sm leading-relaxed shadow-rest sm:max-w-[70%] ${m.is_sender ? "rounded-br-md bg-[#0280BA] text-white" : "rounded-bl-md border border-border/60 bg-card text-foreground"}`}>
                        {m.text && <p className="whitespace-pre-wrap break-words">{m.text}</p>}
                        {(m.attachments || []).map((a, i) => (
                          <p key={i} className={`mt-1 flex items-center gap-1 text-xs ${m.is_sender ? "text-white/85" : "text-muted-foreground"}`}><Paperclip className="h-3 w-3" />{a?.name || "Adjunto"}</p>
                        ))}
                        <p className={`mt-0.5 text-right text-[10.5px] ${m.is_sender ? "text-white/70" : "text-muted-foreground"}`} title={new Date(m.sent_at).toLocaleString("es-ES")}>
                          {new Date(m.sent_at).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })}
              {msgs !== null && (
                <ScheduledBubbles items={sched.items} tone="linkedin" onCancel={(id) => void sched.cancel(id)}
                  onSendNow={async (m) => {
                    try {
                      await liCall("inbox_send", { chat_ref: openId, text: m.text });
                      await (supabase as any).from("chat_scheduled_messages").update({ status: "cancelled" }).eq("id", m.id);
                      toast.success("Enviado");
                      void openChat(openId!, true);
                    } catch (e) { toast.error((e as Error).message); }
                    await sched.reload();
                  }} />
              )}
            </div>

            <div className="border-t border-border/60 p-3">
              <div className="flex items-end gap-2">
                <Textarea ref={inputRef} value={draft} onChange={(e) => setDraft(e.target.value)} rows={1} maxLength={8000}
                  onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }}
                  placeholder={`Escribe a ${open.attendee_name?.split(" ")[0] || "este contacto"}…`}
                  className="max-h-40 min-h-[44px] flex-1 resize-none rounded-xl text-sm" />
                <ScheduleSendButton disabled={!draft.trim()} busy={sending} triggerClassName="h-11 gap-1.5 rounded-xl px-3 text-sm"
                  note="Sale a esa hora por LinkedIn desde la cuenta de esta conversación."
                  onSchedule={async (when) => { const ok = await sched.schedule(draft.trim(), when); if (ok) setDraft(""); return ok; }} />
                <Button onClick={() => void send()} disabled={sending || !draft.trim()} className="h-11 gap-1.5 rounded-xl bg-[#0280BA] px-4 hover:bg-[#02639a]">
                  {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}<span className="hidden sm:inline">Enviar</span>
                </Button>
              </div>
              <p className="mt-1.5 flex items-center gap-1 text-[11px] text-muted-foreground">
                <LinkedInLogo size={11} /> Se envía por LinkedIn desde {accountName(open.account_id)} · Intro para enviar, Mayús+Intro para salto de línea
              </p>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
