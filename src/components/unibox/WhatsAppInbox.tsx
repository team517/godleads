import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertTriangle, ArrowLeft, Check, Eye, EyeOff, ListChecks, Loader2, Megaphone, MessageSquare, Paperclip, Plus, RefreshCw, Search, Send, Users, X } from "lucide-react";
import { toast } from "sonner";
import { ScheduleSendButton } from "@/components/unibox/ScheduleSendButton";
import { ScheduledBubbles, useChatScheduled } from "@/components/unibox/ChatScheduled";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { WhatsAppLogo } from "@/components/whatsapp/WhatsAppLogo";
import { formatPhone, normalizePhone, waCall, WA_LEAD_STATUS, type WaLeadStatus } from "@/lib/whatsapp";
import { notifyWhatsAppUnreadChanged } from "@/lib/whatsapp-unread";

/* Unibox › WhatsApp (30-11-2026): todas las conversaciones de tus WhatsApp conectados. Lo nuevo llega
   por el aviso de Unipile (o al sincronizar) y se guarda en whatsapp_chats / whatsapp_messages; esta
   pantalla lee de ahí (cada 15 s) y trae lo último de Unipile al abrir una conversación. */

interface Chat {
  id: string; account_id: string; chat_id: string; is_group: boolean;
  attendee_name: string | null; attendee_phone: string | null;
  lead_id: string | null; campaign_id: string | null;
  last_message_text: string | null; last_message_at: string | null; last_message_is_sender: boolean | null; unread_count: number;
  hidden_at: string | null;
}
interface Msg { id: string; message_id: string; is_sender: boolean; sender_name: string | null; text: string | null; attachments: { name?: string | null; type?: string | null }[]; sent_at: string }
type Filter = "all" | "unread" | "campaigns" | "groups" | "hidden";

const GREEN = "#25D366";
// Iniciales por letras (no por "unidades" de texto): un emoji en el nombre ya no sale como "�".
const initials = (n?: string | null) => (n || "").split(/\s+/).map((w) => Array.from(w).find((ch) => /[\p{L}\p{N}]/u.test(ch)) || "").filter(Boolean).slice(0, 2).join("").toUpperCase() || "?";
const shortTime = (iso?: string | null) => {
  if (!iso) return "";
  const d = new Date(iso); const now = new Date();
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
const chatName = (c: Pick<Chat, "attendee_name" | "attendee_phone" | "is_group">) => c.attendee_name || (c.attendee_phone ? formatPhone(c.attendee_phone) : c.is_group ? "Grupo" : "Contacto de WhatsApp");
const attachmentLabel = (a: { name?: string | null; type?: string | null }) => a?.name || (/^image\//.test(a?.type || "") || a?.type === "img" ? "Foto" : /^audio\//.test(a?.type || "") || a?.type === "audio" ? "Audio" : /^video\//.test(a?.type || "") || a?.type === "video" ? "Vídeo" : "Archivo");

function Avatar({ chat, size = 44 }: { chat: Pick<Chat, "attendee_name" | "attendee_phone" | "is_group">; size?: number }) {
  const badge = Math.max(14, Math.round(size * 0.38));
  return (
    <span className="relative flex-shrink-0" style={{ width: size, height: size }}>
      <span className="flex h-full w-full items-center justify-center rounded-full bg-[#25D366]/15 font-semibold text-[#128C4A] dark:bg-[#25D366]/20 dark:text-green-300" style={{ fontSize: size / 2.8 }}>
        {chat.is_group ? <Users style={{ width: size / 2.4, height: size / 2.4 }} /> : chat.attendee_name ? initials(chat.attendee_name) : "#"}
      </span>
      <span className="absolute -bottom-0.5 -right-0.5 overflow-hidden rounded-[5px] ring-2 ring-card"><WhatsAppLogo size={badge} /></span>
    </span>
  );
}

export { useWhatsAppUnread } from "@/lib/whatsapp-unread";

export function WhatsAppInbox() {
  const navigate = useNavigate();
  const [accounts, setAccounts] = useState<{ id: string; name: string | null; phone: string | null; status: string }[] | null>(null);
  const [chats, setChats] = useState<Chat[] | null>(null);
  const [campaigns, setCampaigns] = useState<Map<string, string>>(new Map());
  const [leadStatus, setLeadStatus] = useState<Map<string, WaLeadStatus>>(new Map());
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
  const sched = useChatScheduled("whatsapp", openId);
  const [sending, setSending] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const [newPhone, setNewPhone] = useState("");
  const [newText, setNewText] = useState("");
  const [starting, setStarting] = useState(false);
  const logRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const seenRef = useRef<Map<string, string> | null>(null);
  const openIdRef = useRef<string | null>(null);
  openIdRef.current = openId;
  const [fresh, setFresh] = useState<Set<string>>(new Set());

  const loadChats = useCallback(async () => {
    const [{ data: accs }, { data: cs }, { data: camps }] = await Promise.all([
      (supabase as any).from("whatsapp_accounts").select("id, name, phone, status").neq("status", "deleted"),
      (supabase as any).from("whatsapp_chats").select("*").order("last_message_at", { ascending: false, nullsFirst: false }).limit(500),
      (supabase as any).from("whatsapp_campaigns").select("id, name"),
    ]);
    setAccounts(accs || []);
    const list = (cs || []) as Chat[];
    const prev = seenRef.current;
    if (prev) {
      const arrived = list.filter((c) => !c.hidden_at && c.unread_count !== 0 && !c.last_message_is_sender && c.last_message_at && c.last_message_at !== prev.get(c.id) && c.id !== openIdRef.current);
      for (const c of arrived.slice(0, 3)) toast(`${chatName(c)} · WhatsApp`, { description: (c.last_message_text || "").slice(0, 120), icon: <WhatsAppLogo size={18} /> });
      if (arrived.length) {
        setFresh((f) => new Set([...f, ...arrived.map((c) => c.id)]));
        notifyWhatsAppUnreadChanged();
        setTimeout(() => setFresh((f) => { const nx = new Set(f); arrived.forEach((c) => nx.delete(c.id)); return nx; }), 8000);
      }
    }
    seenRef.current = new Map(list.map((c) => [c.id, c.last_message_at || ""]));
    setChats(list);
    setCampaigns(new Map(((camps || []) as { id: string; name: string }[]).map((c) => [c.id, c.name])));
    const leadIds = [...new Set(list.map((c) => c.lead_id).filter(Boolean))] as string[];
    if (leadIds.length) {
      const m = new Map<string, WaLeadStatus>();
      for (let i = 0; i < leadIds.length; i += 200) {
        const { data: ls } = await (supabase as any).from("whatsapp_leads").select("id, status").in("id", leadIds.slice(i, i + 200));
        for (const l of (ls || []) as { id: string; status: WaLeadStatus }[]) m.set(l.id, l.status);
      }
      setLeadStatus(m);
    }
  }, []);

  const sync = useCallback(async (force = false) => {
    setSyncing(true);
    try {
      const r = await waCall<{ errors: string[] }>("inbox_sync", { force });
      if (force && r.errors?.length) toast.error(r.errors[0]);
      await loadChats();
      notifyWhatsAppUnreadChanged();
    } catch (e) {
      if (force) toast.error((e as Error).message);
    } finally {
      setSyncing(false);
    }
  }, [loadChats]);

  useEffect(() => { void loadChats().then(() => sync(false)); }, [loadChats, sync]);
  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) void loadChats(); }, 15_000);
    // Sin avisos al instante, lo nuevo se trae de Unipile cada 2 min mientras la bandeja está abierta.
    const s = setInterval(() => { if (!document.hidden) void sync(false); }, 120_000);
    return () => { clearInterval(t); clearInterval(s); };
  }, [loadChats, sync]);

  const openChat = useCallback(async (id: string, force = false) => {
    setOpenId(id);
    setLoadingThread(true);
    if (!force) setMsgs(null);
    setChats((cs) => (cs || []).map((c) => (c.id === id ? { ...c, unread_count: 0 } : c)));
    try {
      const r = await waCall<{ messages: Msg[]; warning: string | null; chat: Chat }>("inbox_messages", { chat_ref: id, force });
      setMsgs(r.messages);
      notifyWhatsAppUnreadChanged();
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

  useEffect(() => {
    if (!openId) return;
    const t = setInterval(async () => {
      if (document.hidden) return;
      const { data } = await (supabase as any).from("whatsapp_messages").select("id, message_id, is_sender, sender_name, text, attachments, sent_at").eq("chat_ref", openId).order("sent_at").limit(500);
      if (data && data.length !== (msgs?.length || 0)) {
        setMsgs(data as Msg[]);
        await (supabase as any).from("whatsapp_chats").update({ unread_count: 0 }).eq("id", openId);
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
      await waCall("inbox_send", { chat_ref: openId, text });
      setDraft("");
      const { data } = await (supabase as any).from("whatsapp_messages").select("id, message_id, is_sender, sender_name, text, attachments, sent_at").eq("chat_ref", openId).order("sent_at").limit(500);
      setMsgs((data || []) as Msg[]);
      void loadChats();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSending(false);
      inputRef.current?.focus();
    }
  };

  /** Ocultar (o volver a mostrar) conversaciones en la Unibox. En WhatsApp no se borra nada. */
  const setHidden = async (ids: string[], hide: boolean, undo = true) => {
    if (!ids.length) return;
    const at = hide ? new Date().toISOString() : null;
    const before = new Map((chats || []).filter((c) => ids.includes(c.id)).map((c) => [c.id, c.hidden_at]));
    setChats((cs) => (cs || []).map((c) => (ids.includes(c.id) ? { ...c, hidden_at: at } : c)));
    if (hide && openId && ids.includes(openId)) { setOpenId(null); setMsgs(null); }
    let failed = false;
    for (let i = 0; i < ids.length; i += 200) {
      const { error } = await (supabase as any).from("whatsapp_chats").update({ hidden_at: at }).in("id", ids.slice(i, i + 200));
      if (error) { failed = true; toast.error(error.message); break; }
    }
    if (failed) { setChats((cs) => (cs || []).map((c) => (before.has(c.id) ? { ...c, hidden_at: before.get(c.id) ?? null } : c))); return; }
    notifyWhatsAppUnreadChanged();
    const label = ids.length === 1 ? "Conversación" : `${ids.length} conversaciones`;
    if (undo) {
      toast.success(hide ? `${label} oculta${ids.length === 1 ? "" : "s"} de la Unibox` : `${label} de vuelta en la Unibox`, {
        description: hide ? "En tu WhatsApp sigue igual. Si te escriben, vuelve a aparecer." : undefined,
        action: { label: "Deshacer", onClick: () => void setHidden(ids, !hide, false) },
      });
    }
  };

  const startChat = async () => {
    const phone = normalizePhone(newPhone);
    if (!phone) { toast.error("El número no es válido. Ponlo con prefijo (+34…)."); return; }
    if (!newText.trim()) { toast.error("Escribe el mensaje."); return; }
    setStarting(true);
    try {
      const r = await waCall<{ chat_ref: string | null }>("inbox_start", { phone, text: newText.trim() });
      setNewOpen(false); setNewPhone(""); setNewText("");
      toast.success("WhatsApp enviado");
      await loadChats();
      if (r.chat_ref) void openChat(r.chat_ref);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setStarting(false);
    }
  };

  const counts = useMemo(() => {
    const visible = (chats || []).filter((c) => !c.hidden_at);
    return {
      all: visible.length,
      unread: visible.filter((c) => c.unread_count !== 0).length,
      campaigns: visible.filter((c) => c.campaign_id).length,
      groups: visible.filter((c) => c.is_group).length,
      hidden: (chats || []).length - visible.length,
    };
  }, [chats]);
  const shown = useMemo(() => {
    const term = q.trim().toLowerCase();
    const digits = term.replace(/[^0-9]/g, "");
    return (chats || []).filter((c) =>
      (filter === "hidden" ? !!c.hidden_at : !c.hidden_at) &&
      (filter === "all" || filter === "hidden" || (filter === "unread" ? c.unread_count !== 0 : filter === "groups" ? c.is_group : !!c.campaign_id)) &&
      (!term || `${c.attendee_name || ""} ${c.last_message_text || ""}`.toLowerCase().includes(term) || (digits.length >= 3 && (c.attendee_phone || "").includes(digits))));
  }, [chats, filter, q]);
  const open = (chats || []).find((c) => c.id === openId) || null;
  const accountName = (id: string) => { const a = accounts?.find((x) => x.id === id); return a ? (a.name || formatPhone(a.phone)) : "tu WhatsApp"; };

  if (accounts !== null && accounts.length === 0) {
    return (
      <div className="flex min-h-0 flex-1 flex-col items-center justify-center rounded-md border border-border/60 bg-card px-6 py-16 text-center shadow-rest">
        <span className="overflow-hidden rounded-2xl shadow-lg shadow-[#25D366]/25"><WhatsAppLogo size={56} /></span>
        <h3 className="mt-5 font-display text-lg font-semibold tracking-[-0.03em]">Conecta tu WhatsApp</h3>
        <p className="mt-1.5 max-w-sm text-sm text-muted-foreground">Aquí verás y contestarás todas tus conversaciones de WhatsApp, junto a tus correos y LinkedIn.</p>
        <Button className="mt-5 gap-2" onClick={() => navigate("/whatsapp")}>Ir a WhatsApp</Button>
      </div>
    );
  }

  const FILTERS: { key: Filter; label: string; n: number }[] = [
    { key: "all", label: "Todas", n: counts.all },
    { key: "unread", label: "Sin leer", n: counts.unread },
    { key: "campaigns", label: "De campañas", n: counts.campaigns },
    { key: "groups", label: "Grupos", n: counts.groups },
    ...(counts.hidden ? [{ key: "hidden" as Filter, label: "Ocultas", n: counts.hidden }] : []),
  ];

  let lastDay = "";
  return (
    <div className="flex min-h-[560px] min-h-0 flex-1 overflow-hidden rounded-md border border-border/60 bg-card shadow-rest">
      <aside className={`${open ? "hidden lg:flex" : "flex"} w-full flex-col border-r border-border/60 lg:w-[380px] lg:flex-shrink-0`}>
        <div className="space-y-2.5 border-b border-border/60 p-3">
          <div className="flex items-center gap-2">
            <div className="relative flex-1">
              <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar en WhatsApp" className="h-9 pl-8 text-sm" />
            </div>
            <Button variant={selecting ? "default" : "outline"} size="icon" className={`h-9 w-9 flex-shrink-0 ${selecting ? "bg-[#128C4A] text-white hover:bg-[#0f7a40]" : ""}`}
              onClick={() => (selecting ? stopSelecting() : setSelecting(true))} title={selecting ? "Salir de la selección" : "Seleccionar varias conversaciones"} aria-label="Seleccionar varias" aria-pressed={selecting}>
              <ListChecks className="h-4 w-4" />
            </Button>
            <Button variant="outline" size="icon" className="h-9 w-9 flex-shrink-0" onClick={() => setNewOpen(true)} title="Escribir a un número nuevo" aria-label="Nuevo WhatsApp"><Plus className="h-4 w-4" /></Button>
            <Button variant="outline" size="icon" className="h-9 w-9 flex-shrink-0" onClick={() => void sync(true)} disabled={syncing} title="Traer conversaciones de WhatsApp" aria-label="Actualizar conversaciones">
              <RefreshCw className={`h-4 w-4 ${syncing ? "animate-spin" : ""}`} />
            </Button>
          </div>
          <div className="flex gap-1.5 overflow-x-auto no-scrollbar">
            {FILTERS.map((f) => (
              <button key={f.key} type="button" onClick={() => setFilter(f.key)}
                className={`inline-flex flex-shrink-0 items-center gap-1 rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${filter === f.key ? "border-transparent bg-[#128C4A] text-white" : "border-border bg-card text-muted-foreground hover:bg-muted/60"}`}>
                {f.key === "campaigns" && <Megaphone className="h-3 w-3" />}{f.key === "hidden" && <EyeOff className="h-3 w-3" />}{f.label}
                {f.key === "unread" && f.n > 0 && filter !== "unread"
                  ? <span className="rounded-full bg-[#25D366] px-1.5 text-[10.5px] font-bold text-white">{f.n}</span>
                  : <span className="opacity-70">{f.n}</span>}
              </button>
            ))}
          </div>
        </div>
        {(accounts || []).some((a) => a.status !== "ok") && (
          <button type="button" onClick={() => navigate("/whatsapp?v=cuentas")}
            className="flex items-center gap-2 border-b border-destructive/20 bg-destructive/5 px-3 py-2 text-left text-xs text-destructive hover:bg-destructive/10">
            <AlertTriangle className="h-3.5 w-3.5 flex-shrink-0" />
            <span className="flex-1">Tu WhatsApp se ha desconectado: no llegan ni salen mensajes.</span>
            <b>Reconectar</b>
          </button>
        )}
        {selecting && (
          <div className="flex flex-wrap items-center gap-2 border-b border-border/60 bg-[#25D366]/[0.07] px-3 py-2 text-xs">
            <button type="button" onClick={() => setSelected(selected.size === shown.length && shown.length > 0 ? new Set() : new Set(shown.map((c) => c.id)))}
              className="inline-flex items-center gap-2 rounded-md px-1 py-1 font-semibold text-foreground hover:bg-muted/60">
              <span className={`flex h-4 w-4 items-center justify-center rounded border ${selected.size && selected.size === shown.length ? "border-[#128C4A] bg-[#128C4A] text-white" : selected.size ? "border-[#128C4A] bg-[#128C4A]/30" : "border-muted-foreground/50 bg-card"}`}>
                {selected.size > 0 && <Check className="h-3 w-3" strokeWidth={3} />}
              </span>
              {selected.size === shown.length && shown.length > 0 ? "Quitar todas" : `Todas (${shown.length})`}
            </button>
            <span className="text-muted-foreground">{selected.size ? `${selected.size} seleccionada${selected.size === 1 ? "" : "s"}` : "Toca las conversaciones"}</span>
            <span className="ml-auto flex items-center gap-1">
              <Button size="sm" className="h-7 gap-1.5 bg-[#128C4A] text-xs text-white hover:bg-[#0f7a40]" disabled={!selected.size}
                onClick={() => { void setHidden([...selected], filter !== "hidden"); stopSelecting(); }}>
                {filter === "hidden" ? <><Eye className="h-3.5 w-3.5" /> Mostrar</> : <><EyeOff className="h-3.5 w-3.5" /> Ocultar</>}
              </Button>
              <Button variant="ghost" size="icon" className="h-7 w-7" onClick={stopSelecting} aria-label="Cancelar selección"><X className="h-4 w-4" /></Button>
            </span>
          </div>
        )}
        {!selecting && (filter === "groups" || filter === "hidden") && shown.length > 0 && (
          <div className="flex items-center justify-between gap-2 border-b border-border/60 bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
            <span>{filter === "hidden" ? "No salen en la Unibox. Si te escriben, vuelven solas." : `${shown.length} grupo${shown.length === 1 ? "" : "s"}`}</span>
            <Button variant="ghost" size="sm" className="h-7 gap-1.5 text-xs" onClick={() => void setHidden(shown.map((c) => c.id), filter !== "hidden")}>
              {filter === "hidden" ? <><Eye className="h-3.5 w-3.5" /> Mostrar todas</> : <><EyeOff className="h-3.5 w-3.5" /> Ocultar {shown.length === 1 ? "el grupo" : "todos"}</>}
            </Button>
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto">
          {chats === null ? (
            <div className="flex justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
          ) : shown.length === 0 ? (
            <div className="px-6 py-14 text-center text-sm text-muted-foreground">
              {chats.length === 0 ? (syncing ? "Trayendo tus conversaciones de WhatsApp…" : "Aún no hay conversaciones. Pulsa actualizar para traerlas.") : "Nada con este filtro."}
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
                      title={c.hidden_at ? "Volver a mostrar en la Unibox" : "Ocultar de la Unibox (no se borra de WhatsApp)"}
                      aria-label={c.hidden_at ? "Volver a mostrar" : "Ocultar conversación"}
                      className="absolute right-2 top-1/2 z-10 hidden h-8 w-8 -translate-y-1/2 items-center justify-center rounded-full border border-border/70 bg-card text-muted-foreground shadow-sm transition-colors hover:bg-muted hover:text-foreground focus-visible:flex group-hover/row:flex">
                      {c.hidden_at ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
                    </button>}
                    <button type="button" onClick={() => (selecting ? toggleSel(c.id) : void openChat(c.id))} aria-pressed={selecting ? selected.has(c.id) : undefined}
                      className={`relative flex w-full items-start gap-3 border-b border-border/40 px-3 py-3 text-left transition-colors ${
                        selecting && selected.has(c.id) ? "bg-[#25D366]/[0.12] dark:bg-[#25D366]/20"
                        : active ? "bg-[#25D366]/[0.10] dark:bg-[#25D366]/15"
                        : unread ? "bg-[#25D366]/[0.05] hover:bg-[#25D366]/[0.09] dark:bg-[#25D366]/10 dark:hover:bg-[#25D366]/15"
                        : "hover:bg-muted/50"} ${fresh.has(c.id) ? "ring-2 ring-inset ring-[#25D366]/50" : ""}`}>
                      {unread && <span aria-hidden className="absolute inset-y-2 left-0 w-[3px] rounded-r-full bg-[#25D366]" />}
                      {selecting && (
                        <span className={`mt-3 flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-md border-2 transition-colors ${selected.has(c.id) ? "border-[#128C4A] bg-[#128C4A] text-white" : "border-muted-foreground/40 bg-card"}`} aria-hidden>
                          {selected.has(c.id) && <Check className="h-3.5 w-3.5" strokeWidth={3} />}
                        </span>
                      )}
                      <Avatar chat={c} />
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline gap-2">
                          <span className={`truncate text-sm ${unread ? "font-bold text-foreground" : "font-semibold text-foreground/90"}`}>{chatName(c)}</span>
                          <span className={`ml-auto flex-shrink-0 text-[11px] ${unread ? "font-bold text-[#128C4A] dark:text-green-300" : "text-muted-foreground"}`}>{shortTime(c.last_message_at)}</span>
                        </span>
                        <span className="mt-0.5 flex items-center gap-2">
                          <span className={`line-clamp-1 flex-1 text-[13px] ${unread ? "font-semibold text-foreground" : "text-muted-foreground"}`}>
                            {c.last_message_is_sender ? <span className="text-muted-foreground">Tú: </span> : null}{c.last_message_text || "…"}
                          </span>
                          {unread && (
                            <span className="flex h-[22px] min-w-[22px] flex-shrink-0 items-center justify-center rounded-full px-1.5 text-[11.5px] font-bold text-white shadow-sm ring-2 ring-card" style={{ background: GREEN }} aria-label={`${unreadN} sin leer`}>
                              {unreadN > 99 ? "99+" : unreadN}
                            </span>
                          )}
                        </span>
                        {c.campaign_id && (
                          <span className="mt-1.5 inline-flex max-w-full items-center gap-1 rounded-md bg-primary/10 px-1.5 py-0.5 text-[10.5px] font-semibold text-primary">
                            <Megaphone className="h-2.5 w-2.5 flex-shrink-0" /><span className="truncate">{campaigns.get(c.campaign_id) || "Campaña"}</span>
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

      <section className={`${open ? "flex" : "hidden lg:flex"} min-w-0 flex-1 flex-col`}>
        {!open ? (
          <div className="flex flex-1 flex-col items-center justify-center px-10 text-center">
            <span className="overflow-hidden rounded-2xl"><WhatsAppLogo size={52} /></span>
            <h3 className="mt-4 font-display text-lg font-semibold tracking-[-0.03em]">Tus mensajes de WhatsApp</h3>
            <p className="mt-1.5 max-w-xs text-sm text-muted-foreground">Elige una conversación para leerla y contestar desde aquí.</p>
          </div>
        ) : (
          <>
            <header className="flex items-center gap-3 border-b border-border/60 px-3 py-2.5 sm:px-4">
              <Button variant="ghost" size="icon" className="h-8 w-8 lg:hidden" onClick={() => { setOpenId(null); setMsgs(null); }} aria-label="Volver"><ArrowLeft className="h-4 w-4" /></Button>
              <Avatar chat={open} size={40} />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="truncate font-semibold">{chatName(open)}</span>
                  {open.lead_id && leadStatus.get(open.lead_id) && (
                    <span className={`rounded-md px-1.5 py-0.5 text-[10.5px] font-semibold ${WA_LEAD_STATUS[leadStatus.get(open.lead_id)!].cls}`}>{WA_LEAD_STATUS[leadStatus.get(open.lead_id)!].label}</span>
                  )}
                </div>
                <p className="truncate text-xs text-muted-foreground">
                  {[open.attendee_name && open.attendee_phone ? formatPhone(open.attendee_phone) : null, open.campaign_id ? `Campaña: ${campaigns.get(open.campaign_id) || ""}` : `Por ${accountName(open.account_id)}`].filter(Boolean).join(" · ")}
                </p>
              </div>
              {open.campaign_id && (
                <button type="button" onClick={() => navigate(`/whatsapp?c=${open.campaign_id}`)} className="hidden items-center gap-1 rounded-md bg-primary/10 px-2 py-1 text-[11px] font-semibold text-primary hover:bg-primary/15 sm:inline-flex">
                  <Megaphone className="h-3 w-3" />{campaigns.get(open.campaign_id) || "Campaña"}
                </button>
              )}
              <Button variant="ghost" size="sm" className="h-8 gap-1.5 px-2 text-xs text-muted-foreground hover:text-foreground" onClick={() => void setHidden([open.id], !open.hidden_at)}
                title={open.hidden_at ? "Volver a mostrar en la Unibox" : "Ocultar de la Unibox (no se borra de WhatsApp)"}>
                {open.hidden_at ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}<span className="hidden sm:inline">{open.hidden_at ? "Mostrar" : "Ocultar"}</span>
              </Button>
              <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => void openChat(open.id, true)} disabled={loadingThread} title="Traer lo último de WhatsApp" aria-label="Actualizar conversación">
                <RefreshCw className={`h-4 w-4 ${loadingThread ? "animate-spin" : ""}`} />
              </Button>
            </header>

            <div ref={logRef} className="min-h-0 flex-1 space-y-1 overflow-y-auto bg-[#efeae2] px-3 py-4 dark:bg-[#0b141a] sm:px-6">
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
                    {showDay && <div className="my-3 flex justify-center"><span className="rounded-lg bg-white/90 px-3 py-1 text-[11px] font-medium capitalize text-[#54656f] shadow-sm dark:bg-[#182229] dark:text-[#8696a0]">{d}</span></div>}
                    <div className={`flex ${m.is_sender ? "justify-end" : "justify-start"}`}>
                      <div className={`max-w-[82%] rounded-lg px-3 py-1.5 text-[14.5px] leading-relaxed shadow-sm sm:max-w-[70%] ${m.is_sender ? "rounded-tr-sm bg-[#d9fdd3] text-[#111b21] dark:bg-[#005c4b] dark:text-[#e9edef]" : "rounded-tl-sm bg-white text-[#111b21] dark:bg-[#202c33] dark:text-[#e9edef]"}`}>
                        {open.is_group && !m.is_sender && m.sender_name && <p className="text-[12px] font-semibold text-[#128C4A] dark:text-green-300">{m.sender_name}</p>}
                        {m.text && <p className="whitespace-pre-wrap break-words">{m.text}</p>}
                        {(m.attachments || []).map((a, i) => (
                          <p key={i} className="mt-1 flex items-center gap-1 text-xs text-[#54656f] dark:text-[#8696a0]"><Paperclip className="h-3 w-3" />{attachmentLabel(a)}</p>
                        ))}
                        <p className="mt-0.5 text-right text-[10.5px] text-[#667781] dark:text-[#8696a0]" title={new Date(m.sent_at).toLocaleString("es-ES")}>
                          {new Date(m.sent_at).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })}
              {msgs !== null && (
                <ScheduledBubbles items={sched.items} tone="whatsapp" onCancel={(id) => void sched.cancel(id)}
                  onSendNow={async (m) => {
                    try {
                      await waCall("inbox_send", { chat_ref: openId, text: m.text });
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
                <Textarea ref={inputRef} value={draft} onChange={(e) => setDraft(e.target.value)} rows={1} maxLength={4000}
                  onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }}
                  placeholder={`Escribe a ${open.attendee_name?.split(" ")[0] || (open.is_group ? "el grupo" : "este contacto")}…`}
                  className="max-h-40 min-h-[44px] flex-1 resize-none rounded-xl text-sm" />
                <ScheduleSendButton disabled={!draft.trim()} busy={sending} triggerClassName="h-11 gap-1.5 rounded-xl px-3 text-sm"
                  note="Sale a esa hora por WhatsApp desde el número de esta conversación."
                  onSchedule={async (when) => { const ok = await sched.schedule(draft.trim(), when); if (ok) setDraft(""); return ok; }} />
                <Button onClick={() => void send()} disabled={sending || !draft.trim()} className="h-11 gap-1.5 rounded-xl bg-[#128C4A] px-4 text-white hover:bg-[#0f7a40]">
                  {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}<span className="hidden sm:inline">Enviar</span>
                </Button>
              </div>
              <p className="mt-1.5 flex items-center gap-1 text-[11px] text-muted-foreground">
                <WhatsAppLogo size={11} className="rounded-[3px]" /> Se envía por WhatsApp desde {accountName(open.account_id)} · Intro para enviar, Mayús+Intro para salto de línea
              </p>
            </div>
          </>
        )}
      </section>

      <Dialog open={newOpen} onOpenChange={setNewOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><WhatsAppLogo size={22} className="rounded-md" /> Nuevo WhatsApp</DialogTitle>
            <DialogDescription>Escribe a un número desde tu WhatsApp conectado. Sin prefijo se entiende +34.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <Input value={newPhone} onChange={(e) => setNewPhone(e.target.value)} placeholder="+34 600 11 22 33" inputMode="tel" autoFocus />
            {newPhone.trim() && (normalizePhone(newPhone)
              ? <p className="-mt-1 text-xs text-muted-foreground">Se enviará a <b className="text-foreground">{formatPhone(normalizePhone(newPhone))}</b></p>
              : <p className="-mt-1 text-xs text-destructive">El número no parece válido.</p>)}
            <Textarea value={newText} onChange={(e) => setNewText(e.target.value)} rows={4} maxLength={4000} placeholder="Escribe el mensaje…" />
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setNewOpen(false)}>Cancelar</Button>
            <Button onClick={() => void startChat()} disabled={starting || !normalizePhone(newPhone) || !newText.trim()} className="gap-1.5 bg-[#128C4A] text-white hover:bg-[#0f7a40]">
              {starting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />} Enviar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
