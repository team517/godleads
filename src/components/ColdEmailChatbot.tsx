import { FunnyPensando } from "@/components/funny-escribe/FunnyEscribe";
import { useState, useRef, useEffect, useCallback, Suspense } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Loader2, BarChart3, Mail } from "lucide-react";
import { lazyWithRetry } from "@/lib/lazy-retry";
import type { ChartData } from "@/components/chatbot/ChatbotCharts";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useLocation, useNavigate } from "react-router-dom";
import { isMobileAppPath } from "@/lib/mobile-app";
import { contextoParaPulseBot, esOrdenDeAplicar, esPeticionDeCambio, siguePulseBot } from "@/lib/chatbot-intent";
import { TarjetaCambioMini, type AccionCambio, type TarjetaCambioT } from "@/components/chatbot/TarjetaCambioMini";
import { TeamAvatars } from "@/components/chatbot/TeamAvatars";
import { ChatMessagesList } from "@/components/chatbot/ChatMessagesList";
import { ChatHelpCenter } from "@/components/chatbot/ChatHelpCenter";
import { AiTile, Ico, ICO, OptionRow, TeamStack, type ChatScreen } from "@/components/chatbot/chat-ui";
import { FunnyFab, FUNNY_ICON_SRC, chatbotWithoutFab } from "@/components/chatbot/FunnyFab";
import { FunnyVideoCard } from "@/components/chatbot/FunnyVideoCard";
import { DictadoVivo } from "@/components/chatbot/Dictado";
import { useDictation } from "@/components/chatbot/useDictation";
import { useProfile } from "@/contexts/ProfileContext";
import { quiereHablarConElEquipo } from "../../supabase/functions/_shared/chat-hub-rules";
import {
  callChatHub, createConversation, deleteConversation, listConversations, loadMessages, rememberTeamThread, rememberVisitorConversation,
  saveMessage, teamContact, teamPoll, teamSend, teamUnread, visitorConversation, visitorId as getVisitorId,
  type ChatConversation, type StoredMessage, type TeamMessage,
} from "@/lib/chat-hub-client";
import type { IaTarjeta } from "@/lib/ia-mod-view";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { format, subDays, parseISO } from "date-fns";
import { cn } from "@/lib/utils";
import { OPEN_CHATBOT, announceChatState, takeChatDraft } from "@/lib/chatbot-events";
import { DEMO_URL } from "@/lib/landing-links";
import { webLang } from "@/lib/web-lang";

// recharts (~100 KB gz) y react-markdown (~50 KB gz) se bajan sólo cuando hay una gráfica o una
// respuesta que pintar — no con el chat, y mucho menos con el botón flotante.
const ChatbotChart = lazyWithRetry(() => import("@/components/chatbot/ChatbotCharts"));
const ChatbotMarkdown = lazyWithRetry(() => import("@/components/chatbot/ChatbotMarkdown"));

/** Modos del chat (10-11-2026): Conversación (consultor + analíticas; visitantes: asistente de
 *  Funnyleads) y Modo edición (PulseBot sobre las campañas de quien habla; sólo con sesión). */
export type ChatMode = "chat" | "edicion";

type Msg = {
  role: "user" | "assistant" | "charts" | "system";
  /** Id guardado (mensajes del hilo con el equipo: evita duplicarlos al sondear). */
  id?: string;
  /** Quién del equipo respondió (chat en directo). */
  author?: string | null;
  content: string;
  images?: string[];
  charts?: ChartData[];
  analyticsSummary?: string;
  /** Tarjetas de PulseBot (cambios en campañas con Confirmar / Deshacer, métricas…). */
  cards?: IaTarjeta[];
  /** Quién contestó: el consultor (stream), PulseBot (herramientas sobre la cuenta), el asistente
   *  de visitantes o el equipo (confirmación de petición). */
  via?: "pulsebot" | "visitante" | "equipo" | "cliente_equipo";
  /** Acción que ofrece el mensaje: pasar a Modo edición con ese texto, abrir "Hablar con el equipo"
   *  o pedir (sin formulario) el correo al que avisar a un visitante. */
  action?: { kind: "modo_edicion"; text: string } | { kind: "equipo" } | { kind: "login" } | { kind: "pedir_email" };
};

/* PulseBot en modo propio: la misma IA con herramientas de "Modificaciones IA", pero sobre la
   cuenta de QUIEN habla. Ve sus campañas y mensajes, propone el cambio con antes/después y lo
   aplica (en campañas activas, tras Confirmar). */
async function llamarPulseBot<T = any>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("ia-modificaciones", { body: { ...body, self: true } });
  if (error) {
    let msg = error.message;
    try { const j = await (error as any).context?.json?.(); if (j?.error) msg = j.error; } catch { /* sin cuerpo */ }
    throw new Error(msg);
  }
  if ((data as any)?.error) throw new Error((data as any).error);
  return data as T;
}

const CHAT_URL = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/cold-email-chat`;

/** La sugerencia que abre las analíticas con gráficos (se reconoce por el texto, sin emoji). */
const ANALYTICS_PROMPT = "Analiza mis campañas con gráficos";
const quickPrompts = [
  ANALYTICS_PROMPT,
  "¿Cómo mejoro mi tasa de respuesta?",
  "Dame 5 asuntos con alta tasa de apertura",
  "Escríbeme un email de prospección para SaaS B2B",
  "Crea una secuencia de 3 seguimientos",
];
const editPrompts = [
  "Cambia el asunto del primer correo de mi campaña",
  "Acorta el segundo seguimiento",
  "Pon 3 días de espera entre los pasos",
];
const visitorPrompts = [
  "¿Qué es Funnyleads?",
  "¿Cuánto cuesta?",
  "¿Cómo funciona el warm-up ilimitado?",
  "Quiero una demo",
];
const visitorPromptsEn = [
  "What is Funnyleads?",
  "How much does it cost?",
  "How does unlimited warm-up work?",
  "I want a demo",
];

/** Mientras baja el formateador (sólo la primera vez) el texto se enseña sin los ** ni # del
 *  Markdown, para que no asomen asteriscos durante un instante. */
export function textoSinMarcas(t: string): string {
  return String(t || "").replace(/\*\*(.+?)\*\*/g, "$1").replace(/^#{1,6}\s+/gm, "").replace(/^[-*]\s+/gm, "• ");
}

/** Lo que se ha dicho hasta ahora, para la transcripción de una petición y para guardar. */
function toStored(m: Msg): StoredMessage | null {
  // Los mensajes del hilo con el equipo los guarda el servidor (chat-hub), no el navegador.
  if (m.role === "charts" || m.role === "system" || m.via === "equipo" || m.via === "cliente_equipo") return null;
  return { role: m.role, content: m.content || "", cards: m.cards && m.cards.length ? m.cards : undefined, via: m.via || null };
}
function fromStored(m: StoredMessage): Msg | null {
  if (m.role === "system") return m.via === "equipo" ? { role: "system", id: m.id, content: m.content } : null;
  return {
    role: m.role, id: m.id, content: m.content, author: m.author_name ?? null,
    cards: Array.isArray(m.cards) ? (m.cards as IaTarjeta[]) : undefined, via: (m.via as Msg["via"]) || undefined,
  };
}
/** Un mensaje del hilo con el equipo, tal como lo devuelve chat-hub. */
function fromTeam(m: TeamMessage): Msg {
  return fromStored(m as StoredMessage) || { role: "system", id: m.id, content: m.content };
}

/** Cada cuánto se sondea el hilo con el equipo con el chat abierto, y los no leídos con él cerrado. */
export const TEAM_POLL_MS = 4000;
export const TEAM_UNREAD_POLL_MS = 30000;

/** `initialOpen`: el botón flotante vive en ChatbotLauncher y monta este componente ya abierto
 *  al primer clic; desde entonces el chat se queda montado (conversación incluida) y pinta su
 *  propio botón al cerrarse, como siempre. */
export function ColdEmailChatbot({ initialOpen = false, initialUnread = 0 }: { initialOpen?: boolean; initialUnread?: number } = {}) {
  const [open, setOpen] = useState(initialOpen);
  // «Pregunta a la IA» de la barra de arriba: abre el chat en el modo conversación.
  useEffect(() => {
    // Con texto (p. ej. «Funny te ayuda a elegir» en Campañas): conversación con la IA y el texto
    // ya escrito en la caja, listo para enviar. También al montarse justo después del aviso.
    const conTexto = () => { const t = takeChatDraft(); if (t) { setTeamOpen(false); setMode("chat"); setScreen("chat"); setInput(t); } };
    const abrir = () => { setOpen(true); conTexto(); };
    conTexto();
    window.addEventListener(OPEN_CHATBOT, abrir);
    return () => window.removeEventListener(OPEN_CHATBOT, abrir);
  }, []);
  // Rediseño 11-11-2026: Inicio / Mensajes / Ayuda (barra de abajo) y la conversación. Si el
  // equipo ha respondido, se abre directamente en el hilo con el equipo.
  const [screen, setScreen] = useState<ChatScreen>(initialUnread > 0 ? "chat" : "home");
  const [menuOpen, setMenuOpen] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [input, setInput] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const [pendingImages, setPendingImages] = useState<string[]>([]);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);
  // Estado real de cada cambio de PulseBot (pending / applied / undone / cancelled), por change_id.
  const [estadosCambio, setEstadosCambio] = useState<Record<string, string>>({});
  const [viaPulseBot, setViaPulseBot] = useState(false);
  const [mode, setMode] = useState<ChatMode>("chat");
  // "Hablar con el equipo": chat en directo con personas del equipo (fotos del equipo en vez de la
  // marca). teamThreadId = conversación con el hilo abierto; se sondea para traer sus respuestas.
  const [teamOpen, setTeamOpen] = useState(initialUnread > 0);
  const [teamThreadId, setTeamThreadId] = useState<string | null>(null);
  const [teamUnreadCount, setTeamUnreadCount] = useState(initialUnread);
  const teamSinceRef = useRef<string | null>(null);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const askedEmailRef = useRef(false);
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const conversationRef = useRef<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const { user } = useAuth();
  const { profile } = useProfile();
  const location = useLocation();
  const navigate = useNavigate();
  const isVisitor = !user;
  // Los visitantes de la web en inglés ven el chat en inglés; con sesión, en español como el panel.
  const en = isVisitor && webLang() === "en";
  const t = (es: string, ing: string) => (en ? ing : es);
  // Micrófono del campo: el texto dictado se añade a lo que ya hubiera escrito.
  const dictado = useDictation((t) => setInput((prev) => (prev.trim() ? `${prev.trimEnd()} ${t}` : t)), en ? "en-GB" : "es-ES");
  // The Unibox reader lives bottom-right too — hide this floating bubble there
  // so it never covers the "Responder" button. Y en la bienvenida del primer acceso tampoco
  // pinta nada: esa pantalla es sólo cuatro preguntas.
  // Modificaciones IA ya ES el chat de PulseBot: el botón flotante tapaba su panel derecho.
  // La app del móvil (/m) tiene su propia barra abajo: el botón flotante la taparía.
  // Web pública: el botón de Funny lo pinta la propia página (el del diseño); aquí sólo el chat abierto.
  const onWeb = chatbotWithoutFab(location.pathname);
  useEffect(() => { announceChatState(open); }, [open]);
  const hideHere = location.pathname.startsWith("/unibox") || location.pathname.startsWith("/bienvenida") || location.pathname.startsWith("/modificaciones-ia") || /^\/(_diseno\/app\/)?ia(\/|$)/.test(location.pathname) || isMobileAppPath(location.pathname);

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [messages, teamOpen, screen]);

  useEffect(() => {
    if (open && inputRef.current && (screen === "chat" || screen === "home")) {
      setTimeout(() => inputRef.current?.focus(), 300);
    }
  }, [open, screen]);

  // El menú "⋯" se cierra al cambiar de pantalla.
  useEffect(() => { setMenuOpen(false); }, [screen, teamOpen, open]);

  // Sin sesión no hay Modo edición: si se cierra sesión con él activo, vuelve a Conversación.
  useEffect(() => { if (isVisitor && mode === "edicion") setMode("chat"); }, [isVisitor, mode]);

  /** Pinta una conversación ya guardada; si tiene el hilo con el equipo abierto, vuelve a él. */
  const cargarHilo = (convId: string, msgs: Msg[], teamStatus: string | null | undefined) => {
    seenIdsRef.current = new Set(msgs.map((m) => m.id).filter(Boolean) as string[]);
    setMessages(msgs);
    setConversation(convId);
    if (teamStatus === "open" || teamStatus === "closed") {
      setTeamThreadId(convId);
      teamSinceRef.current = new Date().toISOString();
      if (teamStatus === "open") setTeamOpen(true);
      rememberTeamThread(convId, user?.id ?? null);
    }
  };

  // Al abrir: el visitante recupera su última conversación (por chat-hub); el usuario con sesión,
  // un hilo abierto con el equipo si lo tiene (por RLS). Así nadie pierde la respuesta del equipo.
  useEffect(() => {
    if (!open || messages.length > 0) return;
    let cancelado = false;
    if (isVisitor) {
      const convId = visitorConversation();
      if (!convId) return;
      teamPoll({ conversationId: convId, visitorId: getVisitorId() })
        .then((r) => {
          if (cancelado) return;
          const prev = (r.messages || []).map(fromTeam);
          if (prev.length) cargarHilo(convId, prev, r.team_status);
        })
        .catch(() => { /* sin historial: se empieza de cero */ });
    } else {
      (supabase as any).from("chat_conversations").select("id, team_status").eq("team_status", "open")
        .order("last_message_at", { ascending: false }).limit(1)
        .then(async ({ data }: { data: { id: string; team_status: string }[] | null }) => {
          const c = data?.[0];
          if (!c || cancelado) return;
          const prev = (await loadMessages(c.id)).map(fromStored).filter(Boolean) as Msg[];
          if (!cancelado && prev.length) cargarHilo(c.id, prev, c.team_status);
        }, () => { /* sin hilo */ });
    }
    return () => { cancelado = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, isVisitor]);

  // Hilo abierto y conversación a la vista: cada 4 s se traen las respuestas nuevas del equipo.
  useEffect(() => {
    if (!open || !teamThreadId || screen !== "chat") return;
    let vivo = true;
    const tick = async () => {
      try {
        const r = await teamPoll({ conversationId: teamThreadId, visitorId: isVisitor ? getVisitorId() : null, since: teamSinceRef.current });
        if (!vivo) return;
        const nuevos = (r.messages || []).filter((m) => !seenIdsRef.current.has(m.id));
        if (nuevos.length) {
          nuevos.forEach((m) => seenIdsRef.current.add(m.id));
          setMessages((prev) => [...prev, ...nuevos.map(fromTeam)]);
        }
        const ultimo = (r.messages || []).at(-1)?.created_at;
        if (ultimo) teamSinceRef.current = ultimo;
        setTeamUnreadCount(0);
      } catch { /* se reintenta en el siguiente */ }
    };
    void tick();
    const t = window.setInterval(() => void tick(), TEAM_POLL_MS);
    return () => { vivo = false; window.clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, teamThreadId, isVisitor, screen]);

  // Chat cerrado (o en Inicio / Mensajes / Ayuda) con un hilo abierto: cada 30 s se mira si el
  // equipo ha respondido (número en el botón flotante y en la pestaña Mensajes). Sin marcar leído.
  useEffect(() => {
    if ((open && screen === "chat") || !teamThreadId) return;
    let vivo = true;
    const tick = () => teamUnread(isVisitor ? getVisitorId() : null)
      .then((r) => { if (vivo) setTeamUnreadCount(r.unread || 0); }, () => { /* */ });
    void tick();
    const t = window.setInterval(() => void tick(), TEAM_UNREAD_POLL_MS);
    return () => { vivo = false; window.clearInterval(t); };
  }, [open, teamThreadId, isVisitor, screen]);

  const setConversation = (id: string | null) => { conversationRef.current = id; setConversationId(id); };

  /** Conversación guardada de un usuario con sesión; se crea con el primer mensaje. */
  const ensureConversation = useCallback(async (): Promise<string | null> => {
    if (!user) return null;
    if (conversationRef.current) return conversationRef.current;
    try {
      const id = await createConversation(user.id, mode === "edicion" ? "edicion" : "chat");
      setConversation(id);
      return id;
    } catch (e) {
      console.warn("chat: no se pudo crear la conversación:", (e as Error).message);
      return null;
    }
  }, [user, mode]);

  const persist = useCallback(async (m: Msg) => {
    const stored = toStored(m);
    if (!stored || !stored.content.trim()) return;
    const id = await ensureConversation();
    if (id) await saveMessage(id, stored);
  }, [ensureConversation]);

  const nuevaConversacion = () => {
    setMessages([]); setEstadosCambio({}); setConversation(null); setTeamOpen(false);
    setTeamThreadId(null); teamSinceRef.current = null; seenIdsRef.current = new Set(); askedEmailRef.current = false;
    rememberTeamThread(null, null);
    if (isVisitor) rememberVisitorConversation(null);
  };

  /** Pestaña Mensajes: las conversaciones guardadas. El visitante sólo ve la suya actual. */
  const cargarMensajes = async () => {
    setHistoryLoading(true);
    try {
      if (isVisitor) {
        const actual = conversationRef.current || visitorConversation();
        if (!actual) { setConversations([]); return; }
        const r = await callChatHub<{ conversations: ChatConversation[] }>({ action: "visitor_history", visitor_id: getVisitorId() });
        setConversations((r.conversations || []).filter((c) => c.id === actual)
          .map((c) => ({ ...c, team_status: c.team_status ?? (actual === teamThreadId ? (teamOpen ? "open" : "closed") : null) })));
      } else {
        setConversations(await listConversations());
      }
    } catch { setConversations([]); } finally { setHistoryLoading(false); }
  };

  const irA = (s: ChatScreen) => {
    setScreen(s);
    if (s === "messages") void cargarMensajes();
  };

  const abrirConversacion = async (c: ChatConversation) => {
    const id = c.id;
    // La que ya está en pantalla: sólo se vuelve a ella.
    if (id === conversationRef.current && messages.length > 0) {
      if (c.team_status === "open") setTeamOpen(true);
      setScreen("chat");
      return;
    }
    setHistoryLoading(true);
    try {
      let prev: Msg[];
      let status = c.team_status;
      if (isVisitor) {
        const r = await teamPoll({ conversationId: id, visitorId: getVisitorId() });
        prev = (r.messages || []).map(fromTeam);
        status = r.team_status;
      } else {
        prev = (await loadMessages(id)).map(fromStored).filter(Boolean) as Msg[];
      }
      setTeamOpen(false); setTeamThreadId(null);
      cargarHilo(id, prev, status);
      setMode(c.mode === "edicion" && user ? "edicion" : "chat");
      setScreen("chat");
    } catch (e) {
      console.warn("chat: no se pudo abrir la conversación:", (e as Error).message);
    } finally { setHistoryLoading(false); }
  };

  const borrarConversacion = async (id: string) => {
    try {
      await deleteConversation(id);
      setConversations((prev) => prev.filter((c) => c.id !== id));
      if (conversationRef.current === id) nuevaConversacion();
    } catch (e) { console.warn("chat: no se pudo borrar:", (e as Error).message); }
  };

  const handleFileUpload = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files) return;
    Array.from(files).forEach(file => {
      if (!file.type.startsWith("image/")) return;
      const reader = new FileReader();
      reader.onload = (ev) => {
        if (ev.target?.result) {
          setPendingImages(prev => [...prev, ev.target!.result as string]);
        }
      };
      reader.readAsDataURL(file);
    });
    e.target.value = "";
  }, []);

  const removePendingImage = useCallback((idx: number) => {
    setPendingImages(prev => prev.filter((_, i) => i !== idx));
  }, []);

  // Fetch analytics and generate charts
  const fetchAnalyticsCharts = useCallback(async (): Promise<{ charts: ChartData[]; summary: string } | null> => {
    if (!user) return null;
    setAnalyticsLoading(true);

    try {
      // Fetch campaigns
      const { data: campaigns } = await supabase
        .from("campaigns")
        .select("id, name, status")
        .order("created_at", { ascending: false })
        .limit(15);

      if (!campaigns || campaigns.length === 0) {
        setAnalyticsLoading(false);
        return null;
      }

      const campaignIds = campaigns.map(c => c.id);

      // Fetch sent emails in batches
      let allEmails: any[] = [];
      for (let i = 0; i < campaignIds.length; i += 5) {
        const batch = campaignIds.slice(i, i + 5);
        const { data } = await supabase
          .from("sent_emails")
          .select("campaign_id, status, sent_at, replied_at, bounced_at, opened_at, to_email, subject")
          .in("campaign_id", batch)
          .limit(1000);
        if (data) allEmails.push(...data);
      }

      // Campaign comparison chart
      const campaignComparison = campaigns.map(c => {
        const emails = allEmails.filter(e => e.campaign_id === c.id);
        const sent = emails.filter(e => e.status === "sent" || e.replied_at || e.opened_at).length;
        const replied = emails.filter(e => e.replied_at).length;
        const opened = emails.filter(e => e.opened_at).length;
        const bounced = emails.filter(e => e.bounced_at).length;
        const name = c.name.length > 18 ? c.name.slice(0, 16) + "…" : c.name;
        return { name, sent, replied, opened, bounced, replyRate: sent > 0 ? +((replied / sent) * 100).toFixed(1) : 0 };
      }).filter(c => c.sent > 0);

      // Daily activity (last 30 days)
      const thirtyDaysAgo = subDays(new Date(), 30);
      void thirtyDaysAgo;
      const dailyMap = new Map<string, { sent: number; replied: number; bounced: number }>();
      for (let d = 0; d <= 30; d++) {
        const key = format(subDays(new Date(), 30 - d), "yyyy-MM-dd");
        dailyMap.set(key, { sent: 0, replied: 0, bounced: 0 });
      }
      allEmails.forEach(e => {
        if (e.sent_at) {
          const day = format(parseISO(e.sent_at), "yyyy-MM-dd");
          const entry = dailyMap.get(day);
          if (entry) {
            entry.sent++;
            if (e.replied_at) entry.replied++;
            if (e.bounced_at) entry.bounced++;
          }
        }
      });
      const dailyData = Array.from(dailyMap.entries()).map(([date, vals]) => ({
        date: format(parseISO(date), "dd/MM"),
        ...vals,
      }));

      // Status distribution pie
      const totalSent = allEmails.filter(e => e.status === "sent" || e.replied_at || e.opened_at).length;
      const totalReplied = allEmails.filter(e => e.replied_at).length;
      const totalBounced = allEmails.filter(e => e.bounced_at).length;
      const totalOpened = allEmails.filter(e => e.opened_at && !e.replied_at).length;
      const totalNoResponse = totalSent - totalReplied - totalBounced - totalOpened;
      const pieData = [
        { name: "Respondidos", value: totalReplied },
        { name: "Abiertos", value: Math.max(0, totalOpened) },
        { name: "Sin respuesta", value: Math.max(0, totalNoResponse) },
        { name: "Rebotados", value: totalBounced },
      ].filter(d => d.value > 0);

      const charts: ChartData[] = [];

      if (campaignComparison.length > 0) {
        charts.push({ type: "campaign_comparison", title: "Rendimiento por campaña", data: campaignComparison });
      }
      if (dailyData.some(d => d.sent > 0)) {
        charts.push({ type: "daily_activity", title: "Actividad últimos 30 días", data: dailyData });
      }
      if (pieData.length > 0) {
        charts.push({ type: "status_pie", title: "Distribución de estados", data: pieData });
      }

      const replyRate = totalSent > 0 ? ((totalReplied / totalSent) * 100).toFixed(1) : "0";
      const openRate = totalSent > 0 ? (((totalOpened + totalReplied) / totalSent) * 100).toFixed(1) : "0";
      const bounceRate = totalSent > 0 ? ((totalBounced / totalSent) * 100).toFixed(1) : "0";

      const summary = `📊 Analíticas extraídas:
- ${campaigns.length} campañas, ${totalSent} emails enviados
- Reply rate: ${replyRate}% | Open rate: ${openRate}% | Bounce rate: ${bounceRate}%
- Top campaña: "${campaignComparison[0]?.name}" con ${campaignComparison[0]?.replyRate}% reply rate
${campaignComparison.map(c => `  • "${c.name}": ${c.sent} enviados, ${c.replied} respondidos (${c.replyRate}%)`).join("\n")}

Analiza estos datos y dame recomendaciones concretas para mejorar mis resultados y conseguir más reuniones.`;

      setAnalyticsLoading(false);
      return { charts, summary };
    } catch (e) {
      console.error("Error fetching analytics:", e);
      setAnalyticsLoading(false);
      return null;
    }
  }, [user]);

  // Sin useCallback: así usa la conversación de ahora, no la del primer render.
  const injectAnalytics = async () => {
    const result = await fetchAnalyticsCharts();
    if (!result || result.charts.length === 0) {
      setMessages(prev => [...prev, { role: "assistant", content: "No tienes campañas con datos suficientes para generar gráficos." }]);
      return;
    }

    // Add charts message
    const chartMsg: Msg = { role: "charts", content: "", charts: result.charts };
    setMessages(prev => [...prev, chartMsg]);

    // Auto-send the summary to AI for analysis (al consultor, nunca al Modo edición)
    void sendMessage(result.summary, true, { ai: true });
  };

  const pushAssistant = (m: Omit<Msg, "role"> & { role?: Msg["role"] }) => setMessages((prev) => [...prev, { role: "assistant", ...m } as Msg]);

  /** `ai`: el mensaje va al Asistente IA aunque haya un hilo con el equipo abierto (desde Inicio). */
  const sendMessage = async (text: string, isAutoAnalytics = false, opts: { ai?: boolean } = {}) => {
    if ((!text.trim() && pendingImages.length === 0) || isLoading) return;
    if (!isAutoAnalytics) dictado.cancel();

    const userMsg: Msg = {
      role: "user",
      content: text.trim(),
      images: pendingImages.length > 0 ? [...pendingImages] : undefined,
    };

    // Check if user is asking for analytics/charts
    const isAskingForCharts = !isAutoAnalytics && !isVisitor && /analítica|gráfico|gráfica|chart|analiza mis campaña|rendimiento|métricas|estadística/i.test(text);

    // ── Hablando con el equipo: el mensaje va a las personas (chat-hub), nunca a la IA ──
    if (teamOpen && !isAutoAnalytics && !opts.ai) {
      setInput("");
      setPendingImages([]);
      await enviarAlEquipo(text.trim());
      return;
    }

    const newMessages = [...messages, userMsg];
    if (!isAutoAnalytics) {
      setMessages(newMessages);
      void persist(userMsg);
    }
    setInput("");
    setPendingImages([]);

    // ── Visitante sin cuenta: asistente comercial de Funnyleads (chat-hub) ──
    if (isVisitor) {
      await enviarComoVisitante(text.trim());
      return;
    }

    // "Hablar con el equipo": si lo pide con palabras, se le ofrece el formulario además de responder.
    const pideEquipo = !isAutoAnalytics && quiereHablarConElEquipo(text);

    // ── Modo edición: todo va a PulseBot (herramientas sobre la cuenta) ──
    if (mode === "edicion" && !opts.ai) {
      await enviarAPulseBot(text.trim(), messages);
      if (pideEquipo) pushAssistant({ content: "Si prefieres hablarlo con una persona del equipo, cuéntanoslo aquí y te escribimos.", action: { kind: "equipo" } });
      return;
    }

    // ── Conversación: una petición de cambio NO se aplica aquí; se ofrece el Modo edición ──
    const ultimoAsistente = [...messages].reverse().find((m) => m.role === "assistant");
    if (!isAutoAnalytics && !userMsg.images && (esPeticionDeCambio(text) || esOrdenDeAplicar(text) || siguePulseBot(text, ultimoAsistente?.via === "pulsebot"))) {
      pushAssistant({
        content: "Eso es un cambio en tus campañas. Para aplicarlo de verdad, con el antes y el después y tu confirmación, necesito el **Modo edición**.",
        action: { kind: "modo_edicion", text: text.trim() },
      });
      return;
    }

    if (isAskingForCharts) {
      const result = await fetchAnalyticsCharts();
      if (result && result.charts.length > 0) {
        const chartMsg: Msg = { role: "charts", content: "", charts: result.charts };
        setMessages(prev => [...prev, chartMsg]);
        // Replace the user message content with analytics summary for AI
        const enrichedMessages = [...newMessages.slice(0, -1), { ...userMsg, content: `${text}\n\n${result.summary}` }];
        await streamToAI(enrichedMessages);
        if (pideEquipo) pushAssistant({ content: "Y si quieres verlo con una persona del equipo, déjanos tus datos aquí.", action: { kind: "equipo" } });
        return;
      }
    }

    await streamToAI(isAutoAnalytics ? [...messages, userMsg] : newMessages);
    if (pideEquipo) pushAssistant({ content: "Si quieres hablarlo con una persona del equipo, cuéntanoslo aquí y te escribimos.", action: { kind: "equipo" } });
  };

  /** Pasar a Modo edición y aplicar el texto que el usuario había pedido en Conversación. */
  const activarEdicionY = async (text: string) => {
    if (isVisitor) return;
    setMode("edicion");
    setMessages((prev) => prev.map((m) => (m.action?.kind === "modo_edicion" && m.action.text === text ? { ...m, action: undefined } : m)));
    await enviarAPulseBot(text, messages);
  };

  /** Chat en directo: el mensaje al equipo se guarda en el servidor, que avisa a team@. */
  const enviarAlEquipo = async (texto: string) => {
    if (!texto) return;
    const local: Msg = { role: "user", content: texto, via: "cliente_equipo" };
    setMessages((prev) => [...prev, local]);
    setIsLoading(true);
    try {
      const r = await teamSend({
        conversationId: conversationRef.current, visitorId: isVisitor ? getVisitorId() : null, message: texto,
        page: typeof window !== "undefined" ? window.location.pathname : undefined,
      });
      seenIdsRef.current.add(r.message.id);
      teamSinceRef.current = r.message.created_at;
      setMessages((prev) => prev.map((m) => (m === local ? { ...m, id: r.message.id } : m)));
      setConversation(r.conversation_id);
      setTeamThreadId(r.conversation_id);
      rememberTeamThread(r.conversation_id, user?.id ?? null);
      if (isVisitor) rememberVisitorConversation(r.conversation_id);
      if (r.needs_email && !askedEmailRef.current) {
        askedEmailRef.current = true;
        pushAssistant({ via: "equipo", author: "Equipo de Funnyleads", content: t("¡Recibido! ¿A qué correo te avisamos si cierras la ventana?", "Got it! Which email should we use to let you know if you close this window?"), action: { kind: "pedir_email" } });
      }
    } catch (e) {
      pushAssistant({ role: "system", content: en ? "It couldn't be sent. Please try again." : `No se ha podido enviar: ${e instanceof Error ? e.message : "inténtalo de nuevo"}` });
    } finally {
      setIsLoading(false);
    }
  };

  const guardarCorreoContacto = async (email: string) => {
    const conv = conversationRef.current;
    if (!conv) return false;
    try {
      const r = await teamContact({ conversationId: conv, visitorId: isVisitor ? getVisitorId() : null, email });
      setMessages((prev) => prev.map((m) => (m.action?.kind === "pedir_email" ? { ...m, action: undefined } : m)));
      setMessages((prev) => [...prev, { role: "system", content: `${t("Te avisaremos en", "We'll let you know at")} ${r.contact_email}` }]);
      return true;
    } catch (e) {
      pushAssistant({ role: "system", content: en ? "We couldn't save your email" : e instanceof Error ? e.message : "No se pudo guardar el correo" });
      return false;
    }
  };

  const enviarComoVisitante = async (texto: string) => {
    setIsLoading(true);
    try {
      const r = await callChatHub<{ conversation_id: string; reply: string; suggest_team?: boolean }>({
        action: "visitor_chat", visitor_id: getVisitorId(), conversation_id: conversationRef.current, message: texto,
      });
      setConversation(r.conversation_id);
      rememberVisitorConversation(r.conversation_id);
      pushAssistant({ content: r.reply, via: "visitante", action: r.suggest_team ? { kind: "equipo" } : undefined });
    } catch (e) {
      const msg = e instanceof Error ? e.message : "No se pudo responder";
      const texto = !en ? msg : /límite/i.test(msg) ? "You've reached the message limit for now. Talk to our team and we'll help you." : "I couldn't reply right now. Please try again.";
      pushAssistant({ content: texto, via: "visitante", action: /límite/i.test(msg) ? { kind: "equipo" } : undefined });
    } finally {
      setIsLoading(false);
    }
  };

  const enviarAPulseBot = async (texto: string, previos: Msg[]) => {
    setIsLoading(true);
    setViaPulseBot(true);
    try {
      // Lo hablado con el consultor justo antes va como contexto de un solo uso (no se guarda).
      // Si lo último que dijo el asistente fue del consultor (no de PulseBot), PulseBot necesita ver qué se proponía
      // para poder aplicarlo cuando el usuario escribe "aplícalo".
      const ultimoAsistente = [...previos].reverse().find((m) => m.role === "assistant");
      const contexto = ultimoAsistente?.via === "pulsebot" ? "" : contextoParaPulseBot(previos);
      const r = await llamarPulseBot<{ message: { content: string; cards?: IaTarjeta[] }; changes?: Record<string, string> }>({ action: "chat", message: texto, contexto });
      if (r.changes) setEstadosCambio((prev) => ({ ...prev, ...r.changes }));
      const m: Msg = { role: "assistant", content: r.message?.content || "", cards: r.message?.cards || [], via: "pulsebot" };
      setMessages((prev) => [...prev, m]);
      void persist(m);
    } catch (e) {
      setMessages((prev) => [...prev, { role: "assistant", content: `❌ ${e instanceof Error ? e.message : "No se pudo aplicar el cambio"}`, via: "pulsebot" }]);
    } finally {
      setIsLoading(false);
      setViaPulseBot(false);
    }
  };

  const accionCambio = async (change_id: string, action: AccionCambio) => {
    try {
      const r = await llamarPulseBot<{ status: string; summary?: string | null; error?: string }>({ action, change_id });
      setEstadosCambio((prev) => ({ ...prev, [change_id]: r.status }));
      // "applied" sólo llega tras releer lo guardado; "failed" trae el motivo y no se ha tocado nada.
      const texto = r.summary || (r.status === "failed" ? `No se ha podido aplicar: ${r.error || "error desconocido"}` : "");
      if (texto) setMessages((prev) => [...prev, { role: "assistant", content: texto, via: "pulsebot" }]);
    } catch (e) {
      setMessages((prev) => [...prev, { role: "assistant", content: `❌ ${e instanceof Error ? e.message : "No se pudo"}`, via: "pulsebot" }]);
    }
  };

  const streamToAI = async (allMessages: Msg[]) => {
    setIsLoading(true);
    let assistantSoFar = "";

    try {
      const { data: { session } } = await supabase.auth.getSession();
      const authToken = session?.access_token;

      const apiMessages = allMessages
        .filter(m => m.role !== "charts")
        .map(m => {
          if (m.images && m.images.length > 0) {
            return {
              role: m.role,
              content: [
                { type: "text" as const, text: m.content || "Analiza esta imagen:" },
                ...m.images.map(img => ({ type: "image_url" as const, image_url: { url: img } })),
              ],
            };
          }
          return { role: m.role as string, content: m.content };
        });

      const resp = await fetch(CHAT_URL, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${authToken || import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY}`,
        },
        body: JSON.stringify({ messages: apiMessages }),
      });

      if (!resp.ok || !resp.body) {
        const err = await resp.json().catch(() => ({ error: "Error de conexión" }));
        setMessages(prev => [...prev, { role: "assistant", content: `❌ ${err.error || "Error inesperado"}` }]);
        setIsLoading(false);
        return;
      }

      const reader = resp.body.getReader();
      const decoder = new TextDecoder();
      let textBuffer = "";
      let streamDone = false;

      const applyDelta = (content: string) => {
        assistantSoFar += content;
        setMessages(prev => {
          const last = prev[prev.length - 1];
          if (last?.role === "assistant" && !last.via && !last.action) {
            return prev.map((m, i) => (i === prev.length - 1 ? { ...m, content: assistantSoFar } : m));
          }
          return [...prev, { role: "assistant", content: assistantSoFar }];
        });
      };

      while (!streamDone) {
        const { done, value } = await reader.read();
        if (done) break;
        textBuffer += decoder.decode(value, { stream: true });

        let newlineIndex: number;
        while ((newlineIndex = textBuffer.indexOf("\n")) !== -1) {
          let line = textBuffer.slice(0, newlineIndex);
          textBuffer = textBuffer.slice(newlineIndex + 1);

          if (line.endsWith("\r")) line = line.slice(0, -1);
          if (line.startsWith(":") || line.trim() === "") continue;
          if (!line.startsWith("data: ")) continue;

          const jsonStr = line.slice(6).trim();
          if (jsonStr === "[DONE]") { streamDone = true; break; }

          try {
            const parsed = JSON.parse(jsonStr);
            const content = parsed.choices?.[0]?.delta?.content as string | undefined;
            if (content) applyDelta(content);
          } catch {
            textBuffer = line + "\n" + textBuffer;
            break;
          }
        }
      }

      if (textBuffer.trim()) {
        for (let raw of textBuffer.split("\n")) {
          if (!raw) continue;
          if (raw.endsWith("\r")) raw = raw.slice(0, -1);
          if (raw.startsWith(":") || raw.trim() === "") continue;
          if (!raw.startsWith("data: ")) continue;
          const jsonStr = raw.slice(6).trim();
          if (jsonStr === "[DONE]") continue;
          try {
            const parsed = JSON.parse(jsonStr);
            const content = parsed.choices?.[0]?.delta?.content as string | undefined;
            if (content) applyDelta(content);
          } catch { /* ignore */ }
        }
      }
      if (assistantSoFar.trim()) void persist({ role: "assistant", content: assistantSoFar });
    } catch (e) {
      console.error("Chat error:", e);
      setMessages(prev => [...prev, { role: "assistant", content: "❌ Error de conexión. Inténtalo de nuevo." }]);
    }

    setIsLoading(false);
  };

  /** Avatar del asistente en las burbujas: la baldosa de Funny, o las personas del equipo. */
  const BotAvatar = ({ team }: { team: boolean }) =>
    team ? <TeamAvatars size={22} className="mt-1" /> : <AiTile size={28} className="mt-0.5" />;

  const prompts = en ? visitorPromptsEn : isVisitor ? visitorPrompts : mode === "edicion" ? editPrompts : quickPrompts;
  const nombre = isVisitor ? "" : String(profile?.full_name || "").trim().split(/\s+/)[0] || "";
  const puedeAdjuntar = !isVisitor && mode === "chat" && !teamOpen;
  const enEquipo = screen === "chat" && teamOpen;

  const cerrar = () => { setOpen(false); setExpanded(false); };
  /** "Habla con nuestro equipo": el chat en directo de siempre, en la pantalla de conversación. */
  const abrirEquipo = () => { setTeamOpen(true); setScreen("chat"); };
  /** Desde Inicio: conversación con Funny con ese mensaje (consultor o, sin sesión, el asistente
   *  de visitantes). Nunca al equipo ni al Modo edición. */
  const preguntarIA = (texto: string) => {
    if (!texto.trim() || isLoading) return;
    setTeamOpen(false); setMode("chat"); setScreen("chat");
    void sendMessage(texto, false, { ai: true });
  };
  const analizarCampanas = () => { setTeamOpen(false); setMode("chat"); setScreen("chat"); setMenuOpen(false); void injectAnalytics(); };
  /** «Ver planes»: el visitante va a la página de precios; con sesión, a su plan en Ajustes. */
  const verPlanes = () => { cerrar(); navigate(isVisitor ? t("/precios", "/en/pricing") : "/settings?tab=plan"); };
  const reservarDemo = () => { window.open(DEMO_URL, "_blank", "noopener,noreferrer"); };

  const renderChart = (chart: ChartData, isFullscreen: boolean) => (
    <Suspense fallback={<div style={{ height: isFullscreen ? 260 : 180 }} className="flex items-center justify-center text-xs text-muted-foreground"><Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> Cargando gráfico…</div>}>
      <ChatbotChart chart={chart} isFullscreen={isFullscreen} />
    </Suspense>
  );

  /* ── Menú "⋮" de la cabecera: todo lo que no cabe en el Inicio del diseño ─────────────────── */
  const itemMenu = (icon: React.ReactNode, label: string, onClick: () => void, n = 0) => (
    <button key={label} type="button" role="menuitem" className="flc-mi" onClick={() => { setMenuOpen(false); onClick(); }}>
      <span className="flc-mi-i" aria-hidden="true">{icon}</span>{label}
      {n > 0 && <span className="flc-mi-n" aria-label={`${n} ${t("sin leer", "unread")}`}>{n > 9 ? "9+" : n}</span>}
    </button>
  );
  const menu = (
    <div role="menu" aria-label={t("Opciones del chat", "Chat options")} className="flc-menu">
      {!isVisitor && !enEquipo && itemMenu(<Ico d={ICO.pencil} size={16} />, mode === "edicion" ? "Salir del Modo edición" : "Modo edición",
        () => { setMode(mode === "edicion" ? "chat" : "edicion"); setTeamOpen(false); setScreen("chat"); })}
      {!isVisitor && itemMenu(analyticsLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Ico d={ICO.chart} size={16} />, "Analizar mis campañas con gráficos", analizarCampanas)}
      {enEquipo
        ? itemMenu(<AiTile size={16} />, t("Volver a Funny IA", "Back to Funny AI"), () => setTeamOpen(false))
        : itemMenu(<Ico d={ICO.users} size={16} />, t("Hablar con el equipo", "Talk to the team"), abrirEquipo)}
      {screen !== "messages" && itemMenu(<Ico d={ICO.inbox} size={16} />, t("Tus conversaciones", "Your conversations"), () => irA("messages"), teamUnreadCount)}
      {screen !== "help" && itemMenu(<Ico d={ICO.help} size={16} />, t("Centro de ayuda", "Help centre"), () => irA("help"))}
      {itemMenu(<Ico d={expanded ? ICO.shrink : ICO.expand} size={16} />, expanded ? t("Reducir", "Shrink") : t("Ampliar", "Expand"), () => setExpanded(!expanded))}
      {itemMenu(<Ico d={ICO.plus} size={16} />, t("Nueva conversación", "New conversation"), () => { nuevaConversacion(); setMode("chat"); setScreen("chat"); })}
      {itemMenu(<Ico d={ICO.close} size={16} />, t("Cerrar el chat", "Close the chat"), cerrar)}
    </div>
  );

  /* ── Cabecera: Funny IA (o el equipo) con «⋮» y «×»; fuera del Inicio, la flecha de volver ── */
  const cabecera = (
    <div className={cn("flc-top", screen !== "home" && "flc-back")} style={{ zIndex: 25 }}>
      {screen !== "home" && (
        <button type="button" className="flc-ib" onClick={() => setScreen("home")} aria-label={t("Volver al inicio", "Back to start")}>
          <Ico d={ICO.back} size={20} width={2.2} />
        </button>
      )}
      {enEquipo ? <TeamStack size={26} /> : <img className="flc-top-icon" src={FUNNY_ICON_SRC} alt="" width={32} height={32} />}
      <span style={{ flex: 1, minWidth: 0 }}>
        <b className="flc-top-title">{enEquipo ? t("Equipo de Funnyleads", "Funnyleads team") : t("Funny IA", "Funny AI")}</b>
        <span className="flc-top-sub">
          <span className="flc-dot" aria-hidden="true" />
          {enEquipo ? t("Respondemos en menos de 10 minutos", "We reply in under 10 minutes") : t("En línea · responde en segundos", "Online · replies in seconds")}
        </span>
      </span>
      <button type="button" className="flc-ib" onClick={() => setMenuOpen((v) => !v)} aria-label={t("Más opciones", "More options")} aria-haspopup="menu" aria-expanded={menuOpen}>
        <Ico d={ICO.more} size={20} width={2.6} />
      </button>
      <button type="button" className="flc-ib" onClick={cerrar} aria-label={t("Cerrar chat", "Close chat")}>
        <Ico d={ICO.close} size={19} width={2} />
      </button>
      {menuOpen && menu}
    </div>
  );

  /* ── Campo de abajo: «Pregúntale a Funny…», adjuntar, dictar y enviar ───────────────────── */
  const composer = ({ onSubmit, placeholder, canAttach, canSend, disabled = false }: {
    onSubmit: () => void; placeholder: string; canAttach: boolean; canSend: boolean; disabled?: boolean;
  }) => (
    <form className="flc-in" onSubmit={(e) => { e.preventDefault(); onSubmit(); }}>
      {pendingImages.length > 0 && (
        <div className="flc-thumbs">
          {pendingImages.map((img, i) => (
            <div key={i} className="group relative">
              <img src={img} alt="" className="h-14 w-14 rounded-xl border border-[#ECECF4] dark:border-[#323C52] object-cover" />
              <button type="button" onClick={() => removePendingImage(i)} aria-label="Quitar imagen"
                className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-[#18181B] dark:bg-[#E9ECF1] text-xs text-white dark:text-[#161B2A]">
                ×
              </button>
            </div>
          ))}
        </div>
      )}
      <input ref={inputRef} className="flc-field" value={input} onChange={(e) => setInput(e.target.value)}
        placeholder={placeholder} aria-label={placeholder} disabled={disabled} />
      {dictado.listening && <DictadoVivo oyendo={dictado.oyendo} onParar={dictado.stop} />}
      <div className="flc-row">
        {canAttach && (
          <button type="button" className="flc-ib" onClick={() => fileRef.current?.click()} aria-label="Adjuntar imagen" title="Adjuntar imagen">
            <Ico d={ICO.attach} />
          </button>
        )}
        <span style={{ flex: 1 }} />
        {dictado.supported && !dictado.listening && (
          <button type="button" className="flc-ib" onClick={dictado.toggle} aria-label={t("Dictar", "Dictate")} title={t("Dictar", "Dictate")}>
            <Ico d={ICO.mic} />
          </button>
        )}
        <button type="submit" className="flc-send" aria-label={t("Enviar", "Send")} disabled={!canSend || isLoading}>
          <Ico d={ICO.send} width={2.2} />
        </button>
      </div>
    </form>
  );

  /* ── Inicio (el «ABIERTO» del diseño) ───────────────────────────────────────────────────── */
  const pantallaInicio = (
    <>
      <div className="flc-body">
        <FunnyVideoCard en={en} />
        <div className="flc-h">{t("Conoce el nuevo Funnyleads", "Meet the new Funnyleads")}</div>
        <div className="flc-hs">{t("Te lo enseñamos en un minuto.", "We'll show you in a minute.")}</div>
        <div className="flc-note">
          <div style={{ display: "flex", gap: 10 }}>
            <span style={{ color: "var(--dk-f-6a1bfd)", display: "flex", paddingTop: 1 }}><Ico d={ICO.coins} size={20} /></span>
            <span>
              <b style={{ display: "block", fontSize: 15, fontWeight: 600 }}>{t("Preguntar a Funny es gratis", "Asking Funny is free")}</b>
              <span style={{ display: "block", fontSize: 13.5, color: "var(--dk-f-52525b)", marginTop: 2, lineHeight: 1.4 }}>{t("Conseguir leads, verificar y personalizar con IA usa Funny Coins.", "Getting leads, verifying and personalising with AI uses Funny Coins.")}</span>
            </span>
          </div>
          <button type="button" className="flc-note-btn" onClick={verPlanes}>{t("Ver planes", "See plans")}</button>
        </div>
        <OptionRow icon={<Ico d={ICO.chat} />} title={t("Habla con nuestro equipo", "Talk to our team")} sub={t("Te respondemos en menos de 10 minutos", "We reply in under 10 minutes")} onClick={abrirEquipo} badge={teamUnreadCount} />
        <OptionRow icon={<Ico d={ICO.calendar} />} title={t("Reserva una demo", "Book a demo")} sub="15 min · Google Meet" onClick={reservarDemo} />
        <OptionRow icon={<Ico d={ICO.help} />} title={t("Centro de ayuda", "Help centre")} sub={t("Encuentra respuestas rápidas", "Find quick answers")} onClick={() => irA("help")} />
        <OptionRow icon={<Ico d={ICO.inbox} />} title={t("Tus conversaciones", "Your conversations")} sub={t("Retoma una conversación anterior", "Pick up an earlier conversation")} onClick={() => irA("messages")} />
      </div>
      {composer({ onSubmit: () => preguntarIA(`${input.trimEnd()} ${dictado.oyendo}`.trim()), placeholder: t("Pregúntale a Funny…", "Ask Funny anything…"), canAttach: !isVisitor, canSend: !!(input.trim() || dictado.oyendo) })}
    </>
  );

  /* ── Conversación ───────────────────────────────────────────────────────────────────────── */
  const pantallaChat = (isFullscreen: boolean) => (
    <>
      {mode === "edicion" && !teamOpen && (
        <div className="flc-edit">
          <span className="inline-flex min-w-0 items-center gap-1.5"><Ico d={ICO.pencil} size={14} /> <span className="truncate">Modo edición · cambios en tus campañas con confirmación</span></span>
          <button type="button" onClick={() => setMode("chat")}>Salir</button>
        </div>
      )}

      <div ref={scrollRef} className={cn("flc-msgs", isFullscreen && "px-8")}>
        {messages.length === 0 && !teamOpen && (
          <>
            <div className="flc-row-ai">
              <BotAvatar team={false} />
              <div className="flc-b-ai">
                {mode === "edicion" ? (
                  <p>Modo edición activo. Dime qué cambiar en tus campañas (asuntos, mensajes, esperas, variantes, leads) y te enseño el <strong>antes y el después</strong> para que lo confirmes antes de aplicarlo.</p>
                ) : (
                  <>
                    <p>{en ? "Hi, I'm Funny. Tell me what you need to do or how you'd like us to help, and I'll guide you step by step." : `Hola${nombre ? `, ${nombre}` : ""}, soy Funny. Cuéntame qué necesitas hacer o en qué te gustaría que te ayudemos, y te guiaré paso a paso.`}</p>
                    <p className="mt-2">{t("Cuanta más información compartas, mejor podré ayudarte.", "The more you share, the better I can help.")}</p>
                  </>
                )}
              </div>
            </div>
            <div className={cn("flex flex-wrap gap-2 pl-[38px]", isFullscreen && "max-w-3xl")}>
              {prompts.map((prompt) => (
                <button key={prompt} type="button" className="flc-chip"
                  onClick={() => {
                    if (prompt === ANALYTICS_PROMPT) void injectAnalytics();
                    else if (isVisitor && /demo/i.test(prompt)) setTeamOpen(true);
                    else void sendMessage(prompt);
                  }}>
                  {prompt === ANALYTICS_PROMPT && <BarChart3 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                  {prompt}
                </button>
              ))}
            </div>
          </>
        )}

        {messages.map((msg, i) => {
          if (msg.role === "charts" && msg.charts) {
            return (
              <div key={i} className="flc-row-ai">
                <BotAvatar team={false} />
                <div className={cn("flc-b-ai", isFullscreen ? "!max-w-[85%] min-w-[500px]" : "!max-w-[88%]")}>
                  <p className="mb-3 text-[10.5px] font-extrabold uppercase tracking-[.06em] text-[#6A1BFD] dark:text-[#A67BF7]">Analíticas de campañas</p>
                  <div className="space-y-3">
                    {msg.charts.map((chart, j) => (
                      <div key={j} className="rounded-xl border border-[#ECECF4] dark:border-[#323C52] bg-white dark:bg-[#161B2A] p-3">
                        <p className="mb-2 text-xs font-semibold">{chart.title}</p>
                        {renderChart(chart, isFullscreen)}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            );
          }

          if (msg.role === "system") {
            return <span key={msg.id || i} className="flc-sys">{msg.content}</span>;
          }

          if (msg.role === "user") {
            return (
              <div key={i} className={cn("flc-b-me", isFullscreen && "!max-w-[70%]")}>
                {msg.images && msg.images.length > 0 && (
                  <div className="mb-2 flex flex-wrap gap-2">
                    {msg.images.map((img, j) => <img key={j} src={img} alt="Adjunto" className="max-h-40 max-w-[200px] rounded-xl border border-white/30 object-cover" />)}
                  </div>
                )}
                {msg.content ? <span className="whitespace-pre-wrap break-words">{msg.content}</span> : null}
              </div>
            );
          }

          const teamBubble = msg.via === "equipo";
          return (
            <div key={i} className="flc-row-ai">
              <BotAvatar team={teamBubble} />
              <div className={cn("flc-b-ai", isFullscreen && "!max-w-[75%]")}>
                <div className="prose max-w-none text-[14.5px] leading-[1.5] text-inherit prose-p:my-2 first:prose-p:mt-0 prose-strong:text-inherit prose-ul:my-2 prose-ol:my-2 prose-li:my-1 prose-headings:text-inherit prose-a:text-[#1D33FD] dark:prose-a:text-[#7B87F7] [&>h1]:text-base [&>h2]:text-[15px] [&>h3]:text-[15px] [&>blockquote]:rounded-lg [&>blockquote]:border-[#1D33FD]/30 [&>blockquote]:bg-[#EEF0FF] [&>blockquote]:py-1 [&>pre]:rounded-lg [&>pre]:bg-white [&>pre]:text-xs [&>*:first-child]:mt-0 [&>*:last-child]:mb-0">
                  {msg.via === "pulsebot" && <span className="flc-who not-prose">Funny IA · tus campañas</span>}
                  {teamBubble && <span className="flc-who not-prose">{msg.author && msg.author !== "Equipo de Funnyleads" ? `${msg.author} · ${t("Equipo de Funnyleads", "Funnyleads team")}` : t("Equipo de Funnyleads", "Funnyleads team")}</span>}
                  {/* Mientras baja react-markdown (sólo la primera vez) el texto se lee en plano. */}
                  <Suspense fallback={<p className="whitespace-pre-wrap">{textoSinMarcas(msg.content)}</p>}>
                    <ChatbotMarkdown>{msg.content}</ChatbotMarkdown>
                  </Suspense>
                  {(msg.cards || []).map((card, j) => (
                    card.type === "cambio" || card.type === "pendiente"
                      ? <TarjetaCambioMini key={card.change_id || j} t={card as TarjetaCambioT} estado={estadosCambio[card.change_id] || (card.type === "pendiente" ? "pending" : "applied")} onAccion={accionCambio} />
                      : card.type === "adjunto" ? null
                      : (card as { summary?: string }).summary
                        ? <p key={j} className="mt-2 rounded-lg border border-[#ECECF4] dark:border-[#323C52] bg-white dark:bg-[#161B2A] px-3 py-2 text-[12.5px] text-[#52525B] dark:text-[#B9C0D2]">{(card as { summary?: string }).summary}</p>
                        : null
                  ))}
                  {msg.action?.kind === "modo_edicion" && (
                    <button type="button" className="flc-act flc-primary not-prose" onClick={() => void activarEdicionY((msg.action as { text: string }).text)} disabled={isLoading}>
                      <Ico d={ICO.pencil} size={14} /> Activar Modo edición y aplicarlo
                    </button>
                  )}
                  {msg.action?.kind === "pedir_email" && <CorreoContacto en={en} onGuardar={guardarCorreoContacto} />}
                  {msg.action?.kind === "equipo" && !teamOpen && (
                    <button type="button" className="flc-act flc-outline not-prose" onClick={() => setTeamOpen(true)}>
                      <Ico d={ICO.users} size={14} /> {t("Hablar con el equipo", "Talk to the team")}
                    </button>
                  )}
                </div>
              </div>
            </div>
          );
        })}

        {isLoading && messages[messages.length - 1]?.role !== "assistant" && (
          <div className="flc-row-ai">
            {teamOpen ? (
              <>
                <BotAvatar team />
                <span className="flc-typing" role="status">
                  <span className="flc-dots" aria-hidden="true"><i /><i /><i /></span>
                  {t("Enviando…", "Sending…")}
                </span>
              </>
            ) : <FunnyPensando className="text-[13.5px]">{viaPulseBot ? "Revisando tu campaña…" : t("Funny está escribiendo…", "Funny is typing…")}</FunnyPensando>}
          </div>
        )}

        {teamOpen && !teamThreadId && (
          <div className="flc-row-ai">
            <BotAvatar team />
            <div className="flc-b-ai">
              <span className="flc-who">{t("Equipo de Funnyleads", "Funnyleads team")}</span>
              {t("Escríbenos aquí: te responde una persona del equipo en este mismo chat. Si cierras la ventana, te avisamos por correo.", "Write to us here: a person from the team will reply in this same chat. If you close the window, we'll let you know by email.")}
            </div>
          </div>
        )}
      </div>

      {composer({
        onSubmit: () => void sendMessage(`${input.trimEnd()} ${dictado.oyendo}`.trim()),
        placeholder: teamOpen ? t("Escribe un mensaje al equipo…", "Write a message to the team…") : mode === "edicion" ? "Dime qué cambiar en tus campañas…" : t("Pregúntale a Funny…", "Ask Funny anything…"),
        canAttach: puedeAdjuntar,
        canSend: !!(input.trim() || dictado.oyendo) || pendingImages.length > 0,
        disabled: isLoading,
      })}
    </>
  );

  /* ── Panel: cabecera fija y la pantalla activa ──────────────────────────────────────────── */
  const chatContent = (isFullscreen: boolean) => (
    <div className={cn("flc-panel", isFullscreen && "flc-full")} role={isFullscreen ? undefined : "dialog"} aria-label={t("Chat con Funny", "Chat with Funny")}>
      {menuOpen && <div className="absolute inset-0 z-20" onClick={() => setMenuOpen(false)} aria-hidden="true" />}
      <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={handleFileUpload} />
      {cabecera}
      {screen === "home" && pantallaInicio}
      {screen === "messages" && (
        <ChatMessagesList
          conversations={conversations}
          currentId={conversationId}
          unreadId={teamUnreadCount > 0 ? teamThreadId : null}
          loading={historyLoading}
          isVisitor={isVisitor}
          en={en}
          onOpen={(c) => void abrirConversacion(c)}
          onNew={() => { nuevaConversacion(); setMode("chat"); setScreen("chat"); }}
          onDelete={isVisitor ? undefined : (id) => void borrarConversacion(id)}
        />
      )}
      {screen === "help" && <ChatHelpCenter en={en} onTalkToTeam={abrirEquipo} />}
      {screen === "chat" && pantallaChat(isFullscreen)}
    </div>
  );

  if (hideHere) return null;

  return (
    <>
      {/* Botón flotante: la baldosa de Funny (en la web pública lo pinta la propia página) */}
      {!open && !onWeb && (
        <FunnyFab en={en} unread={teamUnreadCount}
          onOpen={() => { setOpen(true); if (teamUnreadCount > 0) { setTeamOpen(true); setScreen("chat"); } }} />
      )}

      {/* Ampliado */}
      <Dialog open={open && expanded} onOpenChange={(o) => { if (!o) setExpanded(false); }}>
        <DialogContent className="h-[85vh] max-w-4xl gap-0 overflow-hidden rounded-[22px] border-[#ECECF4] dark:border-[#323C52] p-0 sm:rounded-[22px] [&>button]:hidden">
          <DialogTitle className="sr-only">{t("Chat con Funny", "Chat with Funny")}</DialogTitle>
          {chatContent(true)}
        </DialogContent>
      </Dialog>

      {/* Ventana del chat: 420 px y esquinas de 22 px; en el móvil, pantalla completa */}
      {open && !expanded && chatContent(false)}
    </>
  );
}

/** "¿A qué correo te avisamos?": una sola línea dentro de la burbuja del equipo, no un formulario. */
function CorreoContacto({ onGuardar, en = false }: { onGuardar: (email: string) => Promise<boolean>; en?: boolean }) {
  const [email, setEmail] = useState("");
  const [guardando, setGuardando] = useState(false);
  const valido = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim());
  return (
    <form
      className="not-prose mt-2 flex items-center gap-1.5"
      onSubmit={async (e) => { e.preventDefault(); if (!valido || guardando) return; setGuardando(true); await onGuardar(email.trim()); setGuardando(false); }}
    >
      <label htmlFor="fl-contacto" className="sr-only">{en ? "Your email" : "Tu correo"}</label>
      <Input id="fl-contacto" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder={en ? "you@company.com" : "tu@empresa.com"} className="h-8 flex-1 bg-background text-sm" />
      <Button type="submit" size="sm" className="h-8 gap-1" disabled={!valido || guardando}>
        {guardando ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Mail className="h-3.5 w-3.5" />} {en ? "Notify me" : "Avisadme"}
      </Button>
    </form>
  );
}
