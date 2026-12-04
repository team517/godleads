import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { liCall, LEAD_STATUS } from "@/lib/linkedin";
import { formatPhone, waCall, WA_LEAD_STATUS } from "@/lib/whatsapp";
import { notifyLinkedInUnreadChanged } from "@/lib/linkedin-unread";
import { notifyWhatsAppUnreadChanged } from "@/lib/whatsapp-unread";

/* Bandejas de LinkedIn y WhatsApp en la app del móvil (04-12-2026). Lo mismo que las pestañas del
   ordenador (LinkedInInbox / WhatsAppInbox): las conversaciones se leen de linkedin_chats /
   whatsapp_chats y sus mensajes de *_messages; al abrir una se trae lo último de Unipile y contestar
   sale por la función linkedin-api / whatsapp-api. Sólo se carga y se consulta mientras se mira. */

export type Channel = "linkedin" | "whatsapp";

export interface ChatRow {
  id: string; account_id: string; chat_id: string;
  is_group?: boolean;
  attendee_name: string | null;
  attendee_phone?: string | null;
  attendee_public_identifier?: string | null;
  attendee_picture_url?: string | null;
  attendee_headline?: string | null;
  lead_id: string | null; campaign_id: string | null;
  last_message_text: string | null; last_message_at: string | null; last_message_is_sender: boolean | null;
  unread_count: number;
  hidden_at?: string | null;
}
export interface ChatMsg {
  id: string; message_id: string; is_sender: boolean; sender_name?: string | null; text: string | null;
  attachments: { name?: string | null; type?: string | null }[] | null; sent_at: string;
}
export type ChatFilter = "all" | "unread" | "campaigns" | "groups" | "hidden";

/** Colores y textos de cada canal: así se distinguen a simple vista. */
export const CHANNELS = {
  linkedin: {
    label: "LinkedIn", color: "#0280BA", dark: "#02639A", tint: "#E7F3FA", soft: "#F2F8FC",
    via: "Se envía por LinkedIn", empty: "Aún no hay conversaciones de LinkedIn.",
  },
  whatsapp: {
    label: "WhatsApp", color: "#25D366", dark: "#128C4A", tint: "#E6F8EE", soft: "#F1FBF5",
    via: "Se envía por WhatsApp", empty: "Aún no hay conversaciones de WhatsApp.",
  },
} as const;

const MSG_FIELDS: Record<Channel, string> = {
  linkedin: "id, message_id, is_sender, text, attachments, sent_at",
  whatsapp: "id, message_id, is_sender, sender_name, text, attachments, sent_at",
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as unknown as { from: (t: string) => any };

export const callChannel = <T = unknown>(ch: Channel, action: string, extra: Record<string, unknown> = {}) =>
  (ch === "linkedin" ? liCall<T>(action, extra) : waCall<T>(action, extra));
const notifyUnread = (ch: Channel) => (ch === "linkedin" ? notifyLinkedInUnreadChanged() : notifyWhatsAppUnreadChanged());

/** Nombre que se enseña de una conversación. */
export function chatTitle(ch: Channel, c: ChatRow): string {
  if (c.attendee_name) return c.attendee_name;
  if (ch === "whatsapp") return c.attendee_phone ? formatPhone(c.attendee_phone) : c.is_group ? "Grupo" : "Contacto de WhatsApp";
  return "Contacto de LinkedIn";
}

/** Estado del lead en su campaña (etiqueta y clases), si lo tiene. */
export function leadStatusInfo(ch: Channel, status: string | undefined): { label: string; cls: string } | null {
  if (!status) return null;
  const map = (ch === "linkedin" ? LEAD_STATUS : WA_LEAD_STATUS) as Record<string, { label: string; cls: string }>;
  return map[status] || null;
}

/** Filtra y cuenta las conversaciones (lo mismo que en el ordenador). Puro, para los tests. */
export function filterChats(ch: Channel, chats: ChatRow[], filter: ChatFilter, q: string): ChatRow[] {
  const term = q.trim().toLowerCase();
  const digits = term.replace(/[^0-9]/g, "");
  return chats.filter((c) =>
    (filter === "hidden" ? !!c.hidden_at : !c.hidden_at) &&
    (filter === "all" || filter === "hidden" || (filter === "unread" ? c.unread_count !== 0 : filter === "groups" ? !!c.is_group : !!c.campaign_id)) &&
    (!term
      || `${c.attendee_name || ""} ${c.attendee_headline || ""} ${c.last_message_text || ""}`.toLowerCase().includes(term)
      || (ch === "whatsapp" && digits.length >= 3 && (c.attendee_phone || "").includes(digits))));
}
export function chatCounts(chats: ChatRow[]) {
  const visible = chats.filter((c) => !c.hidden_at);
  return {
    all: visible.length,
    unread: visible.filter((c) => c.unread_count !== 0).length,
    campaigns: visible.filter((c) => c.campaign_id).length,
    groups: visible.filter((c) => c.is_group).length,
    hidden: chats.length - visible.length,
  };
}

export function useChatChannel(ch: Channel, enabled: boolean, active: boolean) {
  const [accounts, setAccounts] = useState<{ id: string; name: string | null; phone?: string | null; status: string }[] | null>(null);
  const [chats, setChats] = useState<ChatRow[] | null>(null);
  const [campaigns, setCampaigns] = useState<Map<string, string>>(new Map());
  const [leadStatus, setLeadStatus] = useState<Map<string, string>>(new Map());
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [openId, setOpenId] = useState<string | null>(null);
  const [msgs, setMsgs] = useState<ChatMsg[] | null>(null);
  const [loadingThread, setLoadingThread] = useState(false);
  const openRef = useRef<string | null>(null);
  openRef.current = openId;

  const loadChats = useCallback(async () => {
    const [accs, cs, camps] = await Promise.all([
      db.from(`${ch}_accounts`).select(ch === "whatsapp" ? "id, name, phone, status" : "id, name, status").neq("status", "deleted"),
      db.from(`${ch}_chats`).select("*").order("last_message_at", { ascending: false, nullsFirst: false }).limit(ch === "whatsapp" ? 500 : 400),
      db.from(`${ch}_campaigns`).select("id, name"),
    ]);
    if (cs.error) { setError(cs.error.message); setChats((prev) => prev || []); setAccounts((prev) => prev || accs.data || []); return; }
    setError(null);
    setAccounts(accs.data || []);
    const list = (cs.data || []) as ChatRow[];
    setChats(list);
    setCampaigns(new Map(((camps.data || []) as { id: string; name: string }[]).map((c) => [c.id, c.name])));
    const leadIds = [...new Set(list.map((c) => c.lead_id).filter(Boolean))] as string[];
    if (leadIds.length) {
      const m = new Map<string, string>();
      for (let i = 0; i < leadIds.length; i += 200) {
        const { data: ls } = await db.from(`${ch}_leads`).select("id, status").in("id", leadIds.slice(i, i + 200));
        for (const l of (ls || []) as { id: string; status: string }[]) m.set(l.id, l.status);
      }
      setLeadStatus(m);
    }
  }, [ch]);

  const sync = useCallback(async (force = false): Promise<string | null> => {
    setSyncing(true);
    try {
      const r = await callChannel<{ errors?: string[] }>(ch, "inbox_sync", { force });
      await loadChats();
      notifyUnread(ch);
      return force && r?.errors?.length ? r.errors[0] : null;
    } catch (e) {
      await loadChats().catch(() => undefined);
      return force ? (e as Error).message : null;
    } finally {
      setSyncing(false);
    }
  }, [ch, loadChats]);

  // Primera vez que se mira: lo guardado al momento y, detrás, lo nuevo de Unipile.
  const started = useRef(false);
  useEffect(() => {
    if (!enabled || !active || started.current) return;
    started.current = true;
    void loadChats().then(() => sync(false));
  }, [enabled, active, loadChats, sync]);
  // Mientras se mira: lo guardado cada 15 s (y en WhatsApp, lo nuevo de Unipile cada 2 min).
  useEffect(() => {
    if (!enabled || !active) return;
    const t = window.setInterval(() => { if (!document.hidden) void loadChats(); }, 15_000);
    const s = ch === "whatsapp" ? window.setInterval(() => { if (!document.hidden) void sync(false); }, 120_000) : 0;
    const onVisible = () => { if (!document.hidden) void loadChats(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { window.clearInterval(t); if (s) window.clearInterval(s); document.removeEventListener("visibilitychange", onVisible); };
  }, [enabled, active, ch, loadChats, sync]);

  const readMessages = useCallback(async (id: string) => {
    const { data } = await db.from(`${ch}_messages`).select(MSG_FIELDS[ch]).eq("chat_ref", id).order("sent_at").limit(500);
    return (data || []) as ChatMsg[];
  }, [ch]);

  /** Abre una conversación: lo guardado al instante y lo último de Unipile detrás. */
  const openChat = useCallback(async (id: string, force = false): Promise<string | null> => {
    setOpenId(id);
    openRef.current = id;
    setLoadingThread(true);
    if (!force) {
      setMsgs(null);
      void readMessages(id).then((m) => { if (openRef.current === id && m.length) setMsgs((cur) => cur ?? m); });
    }
    setChats((cs) => (cs || []).map((c) => (c.id === id ? { ...c, unread_count: 0 } : c)));
    try {
      const r = await callChannel<{ messages: ChatMsg[]; warning: string | null; chat: ChatRow }>(ch, "inbox_messages", { chat_ref: id, force });
      if (openRef.current !== id) return null;
      setMsgs(r.messages || []);
      notifyUnread(ch);
      if (r.chat) setChats((cs) => (cs || []).map((c) => (c.id === id ? r.chat : c)));
      return r.warning || null;
    } catch (e) {
      if (openRef.current === id) setMsgs((cur) => cur ?? []);
      return (e as Error).message;
    } finally {
      if (openRef.current === id) setLoadingThread(false);
    }
  }, [ch, readMessages]);
  const closeChat = useCallback(() => { setOpenId(null); openRef.current = null; setMsgs(null); }, []);

  // Lo nuevo de la conversación abierta (ya guardado por el aviso de Unipile), cada 10 s.
  const msgCount = msgs?.length || 0;
  useEffect(() => {
    if (!openId) return;
    const t = window.setInterval(async () => {
      if (document.hidden) return;
      const data = await readMessages(openId);
      if (openRef.current === openId && data.length !== msgCount) {
        setMsgs(data);
        await db.from(`${ch}_chats`).update({ unread_count: 0 }).eq("id", openId);
        notifyUnread(ch);
      }
    }, 10_000);
    return () => window.clearInterval(t);
  }, [openId, msgCount, ch, readMessages]);

  /** Contestar en la conversación abierta. Devuelve el error (o null si salió). */
  const send = useCallback(async (text: string): Promise<string | null> => {
    const id = openRef.current;
    if (!id || !text.trim()) return null;
    try {
      await callChannel(ch, "inbox_send", { chat_ref: id, text: text.trim() });
      const data = await readMessages(id);
      if (openRef.current === id) setMsgs(data);
      void loadChats();
      return null;
    } catch (e) {
      return (e as Error).message;
    }
  }, [ch, readMessages, loadChats]);

  /** Ocultar (o volver a mostrar) en la Unibox. En LinkedIn / WhatsApp no se borra nada. */
  const setHidden = useCallback(async (ids: string[], hide: boolean): Promise<string | null> => {
    const at = hide ? new Date().toISOString() : null;
    const before = new Map((chats || []).filter((c) => ids.includes(c.id)).map((c) => [c.id, c.hidden_at ?? null]));
    setChats((cs) => (cs || []).map((c) => (ids.includes(c.id) ? { ...c, hidden_at: at } : c)));
    const { error: err } = await db.from(`${ch}_chats`).update({ hidden_at: at }).in("id", ids);
    if (err) {
      setChats((cs) => (cs || []).map((c) => (before.has(c.id) ? { ...c, hidden_at: before.get(c.id) ?? null } : c)));
      return err.message;
    }
    notifyUnread(ch);
    return null;
  }, [chats, ch]);

  /** WhatsApp: escribir a un número nuevo. Devuelve la conversación creada (si la hay). */
  const startChat = useCallback(async (phone: string, text: string): Promise<string | null> => {
    const r = await waCall<{ chat_ref: string | null }>("inbox_start", { phone, text });
    await loadChats();
    return r?.chat_ref || null;
  }, [loadChats]);

  const open = useMemo(() => (chats || []).find((c) => c.id === openId) || null, [chats, openId]);
  const accountLabel = useCallback((id: string) => {
    const a = accounts?.find((x) => x.id === id);
    if (!a) return ch === "linkedin" ? "tu cuenta" : "tu WhatsApp";
    return a.name || (a.phone ? formatPhone(a.phone) : ch === "linkedin" ? "tu cuenta" : "tu WhatsApp");
  }, [accounts, ch]);

  return {
    channel: ch, accounts, chats, campaigns, leadStatus, syncing, error,
    sync, reload: loadChats,
    openId, open, msgs, loadingThread, openChat, closeChat, send, setHidden, startChat, accountLabel,
  };
}

export type ChatChannelState = ReturnType<typeof useChatChannel>;
