import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useProfile } from "@/contexts/ProfileContext";
import { useSubscription } from "@/contexts/SubscriptionContext";
import { useConfirm } from "@/hooks/useConfirm";
import ChatbotMarkdown from "@/components/chatbot/ChatbotMarkdown";
import { useDictation } from "@/components/chatbot/useDictation";
import { CsvCardView } from "@/components/funny-ia/LeadCards";
import { DictadoVivo } from "@/components/chatbot/Dictado";
import { ActionCardView, D, LeadsCardView, MetricsCardView, NotaCard, RepliesCardView, conVariables, gradAccion, ico } from "@/components/funny-ia/AiCards";
import { PersonalizarModal, PilotoDialog, useAiSettings, useFuentesMemoria } from "@/components/funny-ia/Personalizar";
import { LAUNCH_TERMS, writeLaunchTerms } from "@/lib/launch-terms";
import {
  CHIPS_CHAT, CHIPS_TAREAS, STARTERS, TOOLS_CUADRO, agruparChats, conversacionTexto, nEs, pensado, prepararCsv, saludo,
  type AiCard, type AiChat, type AiMessage, type PreparedFile,
} from "@/lib/funny-ai";
import { detalleAccion, type ActionCard, type Modo } from "../../supabase/functions/_shared/funny-ai-rules";
import { RevelaFunny } from "@/components/funny-escribe/FunnyEscribe";
import { CambioCard, MiniPantalla, PermisoCard, useCambios, useFunnyHace, type DecidePermiso } from "@/components/funny-ia/FunnyHace";
import { CapturasMsg, MiniCapturas, SoltarAqui, useCapturas, usePegarCapturas, useSoltar } from "@/components/funny-ia/Capturas";
import { llamarFunny } from "@/lib/funny-hace";
import { borrarCapturas, esImagen, subirCapturas } from "@/lib/funny-capturas";
import "@/components/funny-ia/funny-ia.css";

/* Funny IA · diseño «cuentas y funny ia» (18-12-2026), calcado de FunnyIA.dc.html: columna con
   Nuevo chat / Buscar chats / Tareas / Personalizar Funny, chats guardados y el interruptor de piloto
   automático; portada con las 4 sugerencias; conversación con «Pensado durante N s», tarjetas y
   acciones (copiar, votar, regenerar); Tareas con lo pendiente de aprobar, lo que está en marcha y
   lo hecho hoy. Todo con datos reales de la cuenta. */

const db = supabase as any;
export const FIA_LOGO = "/brand/funny-icono-app.webp";

type View = "home" | "thread" | "tasks";
type Pending = { file: PreparedFile; id: string | null };
type TaskAction = ActionCard & { chat_id: string; created_at: string; decided_at: string | null };
type Running = { id: string; name: string; sent: number; total: number };

const callFunnyAi = llamarFunny;

/** Lo que se pinta de un chat: mensajes del usuario y respuestas con texto o tarjetas. */
const visibles = (rows: AiMessage[]) => rows.filter((m) => m.role === "user" || (m.role === "assistant" && ((m.content || "").trim() || (m.cards && m.cards.length))));
const MSG_COLS = "id, role, content, cards, attachment, meta, feedback, created_at";
const ACT_COLS = "id, chat_id, kind, title, status, auto, payload, result, error, created_at, decided_at";

const PATH = {
  pencil: "M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z",
  tasks: "M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2",
  brain: "M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 5 3 3 0 0 0 6 1V5a3 3 0 0 0-3-1zM15 4a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 5 3 3 0 0 1-6 1",
  chev: "M6 9l6 6 6-6",
  share: "M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7M16 6l-4-4-4 4M12 2v13",
  dots: "M5 12h.01M12 12h.01M19 12h.01",
  mic: "M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3",
  up: "M12 19V5M6 11l6-6 6 6",
  menu: "M4 6h16M4 12h16M4 18h16",
  x: "M6 6l12 12M18 6L6 18",
  table: "M3 5h18v14H3zM3 10h18M9 5v14",
  thumbUp: "M7 10v10H4V10zM7 10l4-7a2 2 0 0 1 2 2v4h5.5a2 2 0 0 1 2 2.3l-1.2 7A2 2 0 0 1 17.3 20H7",
  thumbDown: "M17 14V4h3v10zM17 14l-4 7a2 2 0 0 1-2-2v-4H5.5a2 2 0 0 1-2-2.3l1.2-7A2 2 0 0 1 6.7 4H17",
};
const RUN_GRAD = [
  { bg: "linear-gradient(135deg,#03C8F0,#1D33FD)", d: D.send },
  { bg: "linear-gradient(135deg,#6A1BFD,#9B5CFF)", d: D.mail },
  { bg: "linear-gradient(135deg,#F59E0B,#F97316)", d: D.bolt },
];
const PASADO: [RegExp, string][] = [[/^Crear /, "Creé "], [/^Reescribir /, "Reescribí "], [/^Cambiar /, "Cambié "], [/^Añadir /, "Añadí "], [/^Pausar /, "Pausé "], [/^Lanzar /, "Lancé "], [/^Programar /, "Programé "]];
const enPasado = (t: string) => PASADO.reduce((s, [re, r]) => s.replace(re, r), t);
const hora = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" }) : "");
const hoy0 = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.toISOString(); };

export default function FunnyIA() {
  const { user } = useAuth();
  const { profile } = useProfile();
  const { isAdmin } = useSubscription();
  const confirm = useConfirm();
  const navigate = useNavigate();
  const uid = user?.id;
  const { settings, save, refrescar } = useAiSettings();
  const fm = useFuentesMemoria();
  const canFind = isAdmin || !!(profile as any)?.lead_finder_enabled;
  const nombre = (((profile as any)?.full_name as string | undefined) || (user?.user_metadata?.full_name as string | undefined) || "").trim().split(/\s+/)[0] || "";

  const [chats, setChats] = useState<AiChat[] | null>(null);
  const [chatId, setChatId] = useState<string | null>(null);
  const [view, setView] = useState<View>("home");
  const [messages, setMessages] = useState<AiMessage[]>([]);
  const [actions, setActions] = useState<Record<string, ActionCard>>({});
  const [loadingChat, setLoadingChat] = useState(false);
  const [input, setInput] = useState("");
  const [tool, setTool] = useState<Modo | null>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [sending, setSending] = useState(false);
  const [escribe, setEscribe] = useState<string | null>(null); // la respuesta que el logo está escribiendo
  const [deciding, setDeciding] = useState<string | null>(null);
  const [menu, setMenu] = useState<"mode" | "more" | null>(null);
  const [biz, setBiz] = useState(false);
  const [piloto, setPiloto] = useState(false);
  const [finding, setFinding] = useState(false);
  const [query, setQuery] = useState("");
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null);
  const [sideOpen, setSideOpen] = useState(false);
  const [think, setThink] = useState<Record<string, boolean>>({});
  const [pendingN, setPendingN] = useState(0);
  const [tasks, setTasks] = useState<{ pend: TaskAction[]; done: TaskAction[]; running: Running[]; titles: Record<string, string> } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const { hablar, activo, pasos, va, pensando } = useFunnyHace();
  const { estados: cambios, cargar: cargarCambios, actuar: actuarCambio } = useCambios();
  const capt = useCapturas();
  const nCaps = capt.caps.length + capt.preparando;
  const dict = useDictation((t) => setInput((p) => (p ? `${p.trimEnd()} ${t}` : t)));

  const loadChats = useCallback(async () => {
    const { data } = await db.from("ai_chats").select("id, title, created_at, updated_at").order("updated_at", { ascending: false }).limit(200);
    setChats((data || []) as AiChat[]);
  }, []);
  const loadPendingN = useCallback(async () => {
    const { count } = await db.from("ai_actions").select("id", { count: "exact", head: true }).eq("status", "pending");
    setPendingN(count || 0);
  }, []);
  useEffect(() => { if (uid) { void loadChats(); void loadPendingN(); } else setChats([]); }, [uid, loadChats, loadPendingN]);

  const loadTasks = useCallback(async () => {
    const [{ data: pend }, { data: done }, { data: camps }] = await Promise.all([
      db.from("ai_actions").select(ACT_COLS).eq("status", "pending").order("created_at", { ascending: false }).limit(20),
      db.from("ai_actions").select(ACT_COLS).eq("status", "applied").gte("decided_at", hoy0()).order("decided_at", { ascending: false }).limit(20),
      db.from("campaigns").select("id, name").eq("status", "active").order("updated_at", { ascending: false }).limit(6),
    ]);
    const cs = (camps || []) as { id: string; name: string }[];
    let running: Running[] = [];
    if (cs.length) {
      const { data: counts } = await db.rpc("campaign_lead_counts", { p_campaign_ids: cs.map((c) => c.id) });
      const m = new Map(((counts || []) as { campaign_id: string; leads_total: number; leads_sent: number }[]).map((r) => [r.campaign_id, r]));
      running = cs.map((c) => ({ id: c.id, name: c.name, sent: Number(m.get(c.id)?.leads_sent || 0), total: Number(m.get(c.id)?.leads_total || 0) }));
    }
    const ids = [...new Set([...(pend || []), ...(done || [])].map((a: TaskAction) => a.chat_id))];
    const { data: ch } = ids.length ? await db.from("ai_chats").select("id, title").in("id", ids) : { data: [] };
    setTasks({ pend: (pend || []) as TaskAction[], done: (done || []) as TaskAction[], running, titles: Object.fromEntries(((ch || []) as AiChat[]).map((c) => [c.id, c.title])) });
    setPendingN((pend || []).length);
  }, []);

  const openChat = useCallback(async (id: string) => {
    setView("thread"); setChatId(id); setSideOpen(false); setMenu(null); setBiz(false); setLoadingChat(true); setMessages([]); setActions({});
    const [{ data: m }, { data: a }] = await Promise.all([
      db.from("ai_messages").select(MSG_COLS).eq("chat_id", id).eq("hidden", false).order("created_at").limit(500),
      db.from("ai_actions").select(ACT_COLS).eq("chat_id", id),
    ]);
    setMessages(visibles((m || []) as AiMessage[]));
    setActions(Object.fromEntries(((a || []) as ActionCard[]).map((x) => [x.id, x])));
    setLoadingChat(false);
    void cargarCambios((m || []) as AiMessage[]);
  }, [cargarCambios]);

  const newChat = () => { setView("home"); setChatId(null); setMessages([]); setActions({}); setSideOpen(false); setMenu(null); setBiz(false); setInput(""); setTimeout(() => taRef.current?.focus(), 0); };
  const goTasks = () => { setView("tasks"); setChatId(null); setSideOpen(false); setMenu(null); setBiz(false); setTasks(null); void loadTasks(); };

  useEffect(() => { endRef.current?.scrollIntoView?.({ behavior: "smooth", block: "end" }); }, [messages.length, sending, view, va, pensando]);
  useEffect(() => {
    const ta = taRef.current; if (!ta) return;
    ta.style.height = "auto"; ta.style.height = `${Math.min(ta.scrollHeight, 220)}px`;
  }, [input, view]);
  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest?.("[data-gp-menu]")) setMenu(null); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [menu]);

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    if (!/\.(csv|txt)$/i.test(f.name)) { toast.error("Puedo abrir imágenes y listas de leads en CSV (en Excel: Guardar como › CSV)."); return; }
    if (f.size > 15 * 1024 * 1024) { toast.error("El archivo pesa más de 15 MB."); return; }
    const r = prepararCsv(f.name, await f.text());
    if ("error" in r) { toast.error(r.error); return; }
    setPending({ file: r, id: null });
    taRef.current?.focus();
  };
  /** Lo que llega del botón «+», de arrastrar o de pegar: las imágenes son capturas y el resto, el CSV de leads. */
  const onArchivos = (fs: File[]) => {
    const im = fs.filter(esImagen), otros = fs.filter((f) => !esImagen(f));
    if (im.length) { void capt.anadir(im); taRef.current?.focus(); }
    if (otros.length) void onFile(otros[0]);
  };
  usePegarCapturas(taRef, onArchivos);
  const soltar = useSoltar(onArchivos);

  const send = async (raw?: string, nuevo = false) => {
    const text = (raw ?? `${input.trimEnd()} ${dict.oyendo}`).trim();
    const caps = capt.caps;
    if ((!text && !pending && !caps.length) || capt.preparando || sending || !user) return;
    dict.cancel();
    const target = nuevo || view !== "thread" ? null : chatId;
    setSending(true);
    let fileId: string | null = null;
    const temp: AiMessage = { id: `tmp-${Date.now()}`, role: "user", content: text, cards: null, created_at: new Date().toISOString(), attachment: null };
    try {
      if (pending) {
        fileId = pending.id;
        if (!fileId) {
          const { data, error } = await db.from("ai_files").insert({ user_id: user.id, name: pending.file.name, columns: pending.file.columns, row_count: pending.file.rows.length, rows: pending.file.rows }).select("id").single();
          if (error || !data) throw new Error("No se pudo subir el archivo. Inténtalo de nuevo.");
          fileId = data.id as string;
          setPending((p) => (p ? { ...p, id: fileId } : p));
        }
        temp.attachment = { file_id: fileId!, name: pending.file.name, rows: pending.file.rows.length };
      }
      if (caps.length) temp.attachment = { ...temp.attachment, imagenes: await subirCapturas(user.id, caps) };
      if (!target) { setChatId(null); setMessages([temp]); setActions({}); } else setMessages((p) => [...p, temp]);
      setView("thread");
      setInput("");
      capt.vaciar();
      const imagenes = temp.attachment?.imagenes;
      const r = await hablar({ action: "send", chat_id: target, text: text || (fileId ? "Te adjunto mis leads." : ""), file_id: fileId, mode: tool, ...(imagenes ? { images: imagenes } : {}) });
      setPending(null);
      setTool(null);
      setChatId(r.chat_id);
      const nuevos = visibles(r.messages);
      setEscribe([...nuevos].reverse().find((m) => m.role === "assistant" && m.content?.trim())?.id || null);
      setMessages((p) => [...p.filter((m) => m.id !== temp.id), ...nuevos]);
      if (r.actions?.length) setActions((p) => ({ ...p, ...Object.fromEntries(r.actions.map((a) => [a.id, a])) }));
      void loadChats(); void loadPendingN();
    } catch (e) {
      setMessages((p) => p.filter((m) => m.id !== temp.id));
      if (!target) setView(view === "tasks" ? "tasks" : "home");
      setInput(text);
      if (caps.length) capt.devolver(caps);
      toast.error((e as Error).message);
    } finally {
      setSending(false);
    }
  };

  const decide = async (id: string, accept: boolean, acceptTerms?: boolean) => {
    setDeciding(id);
    try {
      const r = await callFunnyAi<{ ok: boolean; action: ActionCard; message: AiMessage | null }>({ action: accept ? "apply" : "reject", action_id: id, accept_terms: acceptTerms });
      setActions((p) => ({ ...p, [id]: r.action }));
      if (r.message && view === "thread" && r.action && (r.action as TaskAction).chat_id === chatId) setMessages((p) => [...p, r.message!]);
      setTasks((t) => (t ? { ...t, pend: t.pend.map((a) => (a.id === id ? { ...a, ...r.action } as TaskAction : a)) } : t));
      if (accept && r.ok) toast.success("Hecho");
      else if (accept) toast.error("No se pudo aplicar");
      void loadPendingN();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setDeciding(null);
    }
  };

  const feedback = async (m: AiMessage, v: 1 | -1) => {
    const next = m.feedback === v ? null : v;
    setMessages((p) => p.map((x) => (x.id === m.id ? { ...x, feedback: next } : x)));
    try { await callFunnyAi({ action: "feedback", message_id: m.id, value: next }); if (next) toast.success("Gracias, lo tendré en cuenta"); }
    catch { setMessages((p) => p.map((x) => (x.id === m.id ? { ...x, feedback: m.feedback } : x))); toast.error("No se pudo guardar tu voto"); }
  };

  const regenerate = async () => {
    if (!chatId || sending) return;
    const lastUser = [...messages].reverse().find((m) => m.role === "user");
    if (!lastUser) return;
    setSending(true);
    setMessages((p) => p.slice(0, p.findIndex((m) => m.id === lastUser.id) + 1));
    try {
      await hablar({ action: "regenerate", chat_id: chatId });
      await openChat(chatId);
      void loadPendingN();
    } catch (e) {
      toast.error((e as Error).message);
      void openChat(chatId);
    } finally {
      setSending(false);
    }
  };

  /** «Permitir que haga cambios»: se guarda el permiso y Funny hace justo lo que había enseñado. */
  const permiso = async (m: AiMessage, d: DecidePermiso) => {
    if (sending) return;
    const pon = (estado: "pide" | "dado" | "no") => setMessages((p) => p.map((x) => (x.id === m.id ? { ...x, cards: (x.cards || []).map((c) => (c.type === "permiso" ? { ...c, estado } : c)) } : x)));
    pon(d === "no" ? "no" : "dado");
    if (d === "no") { try { await callFunnyAi({ action: "deny", message_id: m.id }); } catch (e) { pon("pide"); toast.error((e as Error).message); } return; }
    setSending(true);
    try {
      const r = await hablar({ action: "permit", message_id: m.id, always: d === "siempre" });
      if (d === "siempre") refrescar({ autonomy: "full", autopilot_terms_at: null });
      const nuevos = visibles(r.messages);
      setEscribe([...nuevos].reverse().find((x) => x.content?.trim())?.id || null);
      setMessages((p) => [...p, ...nuevos]);
      if (r.actions?.length) setActions((p) => ({ ...p, ...Object.fromEntries(r.actions.map((a) => [a.id, a])) }));
      void loadChats(); void loadPendingN();
    } catch (e) { toast.error((e as Error).message); if (chatId) void openChat(chatId); }
    finally { setSending(false); }
  };

  const copy = async (t: string, ok = "Copiado") => {
    try { await navigator.clipboard.writeText(t); toast.success(ok); } catch { toast.error("No se pudo copiar"); }
  };

  const removeChat = async () => {
    const c = chats?.find((x) => x.id === chatId);
    if (!c) return;
    setMenu(null);
    const ok = await confirm({ title: "¿Borrar este chat?", description: `«${c.title}» y sus mensajes. Las campañas que creó siguen ahí.`, confirmText: "Borrar", destructive: true });
    if (!ok) return;
    const { error } = await db.from("ai_chats").delete().eq("id", c.id);
    if (error) { toast.error("No se pudo borrar"); return; }
    setChats((p) => (p || []).filter((x) => x.id !== c.id));
    void borrarCapturas(messages.flatMap((m) => (m.attachment?.imagenes || []).map((x) => x.path)));
    newChat();
    void loadPendingN();
  };
  const saveRename = async () => {
    if (!renaming) return;
    const title = renaming.title.trim().slice(0, 80);
    const id = renaming.id;
    setRenaming(null);
    if (!title) return;
    const { error } = await db.from("ai_chats").update({ title }).eq("id", id);
    if (error) { toast.error("No se pudo renombrar"); return; }
    setChats((p) => (p || []).map((c) => (c.id === id ? { ...c, title } : c)));
  };

  // Tres maneras de trabajar: pregunta siempre · hace los cambios (lanzar se pregunta) · además lanza solo.
  type Manera = "pregunta" | "cambia" | "piloto";
  const manera: Manera = settings?.autonomy !== "full" ? "pregunta" : settings.autopilot_terms_at ? "piloto" : "cambia";
  const auto = manera === "piloto";
  const setManera = async (m: Manera) => {
    setMenu(null);
    if (m === manera) return;
    if (m === "piloto") { setPiloto(true); return; }
    if (await save(m === "cambia" ? { autonomy: "full", autopilot_terms_at: null } : { autonomy: "confirm" })) toast.success(m === "cambia" ? "Funny hará los cambios que le pidas" : "Copiloto: te pedirá permiso antes de aplicar nada");
  };

  const grupos = useMemo(() => {
    const q = query.trim().toLowerCase();
    return agruparChats((chats || []).filter((c) => !q || c.title.toLowerCase().includes(q)));
  }, [chats, query]);
  const chatTitle = chatId ? chats?.find((c) => c.id === chatId)?.title || "" : "";
  const crumb = view === "tasks" ? "Tareas" : view === "thread" ? chatTitle : "";
  const lastAssistant = [...messages].reverse().find((m) => m.role === "assistant")?.id;
  const nFuentes = fm.sources?.length || 0;
  const ph = tool ? TOOLS_CUADRO.find((t) => t.k === tool)!.ph : view === "home" ? "Pregúntale lo que quieras a Funny" : "Escribe a Funny…";

  const Composer = ({ big }: { big?: boolean }) => (
    <div className="gp-box" style={big ? { padding: "16px 14px 12px 20px" } : undefined}>
      {pending && (
        <div className="gp-att" data-testid="fia-pending-file">
          <span style={{ color: "var(--dk-f-0c7a4b)", display: "flex" }}>{ico(PATH.table, 15)}</span>
          <span><b>{pending.file.name}</b> · {nEs(pending.file.rows.length)} leads · {pending.file.columns.length} columnas</span>
          <button type="button" className="gp-icb" style={{ width: 26, height: 26 }} onClick={() => setPending(null)} aria-label="Quitar archivo">{ico(PATH.x, 14)}</button>
        </div>
      )}
      <MiniCapturas caps={capt.caps} preparando={capt.preparando} onQuitar={capt.quitar} />
      <textarea ref={taRef} rows={big ? 2 : 1} value={input} placeholder={nCaps ? (nCaps === 1 ? "¿Qué hago con esta captura?" : "¿Qué hago con estas capturas?") : pending ? "¿Qué hago con estos leads?" : ph} aria-label="Mensaje para Funny" maxLength={4000}
        style={big ? { minHeight: 52 } : undefined}
        onChange={(e) => setInput(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }} />
      {dict.listening && <DictadoVivo oyendo={dict.oyendo} onParar={dict.stop} />}
      <div className="gp-row">
        <button type="button" className="gp-plus" onClick={() => fileRef.current?.click()} aria-label="Adjuntar capturas o leads (CSV)" title="Adjuntar capturas o leads (CSV)">{ico(D.plus, 18, 2)}</button>
        {TOOLS_CUADRO.map((t) => (
          <button key={t.k} type="button" className={tool === t.k ? "gp-tool on" : "gp-tool"} aria-pressed={tool === t.k} title={t.t}
            onClick={() => { setTool((x) => (x === t.k ? null : t.k)); taRef.current?.focus(); }}>{ico(t.d, 15, 2)}<span className="t">{t.t}</span></button>
        ))}
        <span style={{ marginLeft: "auto" }} />
        {dict.supported && !dict.listening && <button type="button" className="gp-icb" onClick={dict.toggle} aria-label="Dictar" title="Dictar">{ico(PATH.mic)}</button>}
        <button type="button" className={(input.trim() || dict.oyendo || pending || nCaps) ? "gp-send go" : "gp-send"} onClick={() => void send()} disabled={sending || !!capt.preparando || (!input.trim() && !dict.oyendo && !pending && !nCaps)} aria-label="Enviar">
          {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : ico(PATH.up, 18, 2.4)}
        </button>
      </div>
    </div>
  );

  return (
    <div className="gp" data-testid="funny-ia">
      <input ref={fileRef} type="file" accept="image/*,.csv,text/csv,.txt" multiple hidden onChange={(e) => { onArchivos(Array.from(e.target.files || [])); e.target.value = ""; }} />

      {/* ── Columna de Funny IA ── */}
      <aside className={`gp-side${sideOpen ? " open" : ""}`} aria-label="Chats de Funny IA">
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "4px 8px 12px" }}>
          <img src={FIA_LOGO} alt="" style={{ width: 28, height: 28, borderRadius: 9 }} />
          <b style={{ fontSize: 16, letterSpacing: "-.01em" }}>Funny IA</b>
          <button type="button" className="gp-icb" style={{ marginLeft: "auto" }} onClick={newChat} aria-label="Nuevo chat">{ico(PATH.pencil)}</button>
          <button type="button" className="gp-icb gp-mob" onClick={() => setSideOpen(false)} aria-label="Cerrar">{ico(PATH.x)}</button>
        </div>
        <button type="button" className={view === "home" ? "gp-nav on" : "gp-nav"} onClick={newChat}>{ico(PATH.pencil, 17)}Nuevo chat</button>
        <button type="button" className={finding ? "gp-nav on" : "gp-nav"} onClick={() => { setFinding((f) => !f); setQuery(""); }} aria-expanded={finding}>{ico(D.search, 17)}Buscar chats</button>
        {finding && <input className="gp-find" autoFocus type="search" placeholder="Buscar en tus chats" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Buscar chats" onKeyDown={(e) => { if (e.key === "Escape") { setFinding(false); setQuery(""); } }} />}
        <button type="button" className={view === "tasks" ? "gp-nav on" : "gp-nav"} onClick={goTasks}>{ico(PATH.tasks, 17)}Tareas{pendingN > 0 && <span className="n">{pendingN}</span>}</button>
        <button type="button" className={biz ? "gp-nav on" : "gp-nav"} onClick={() => { setBiz(true); setSideOpen(false); setMenu(null); }}>{ico(PATH.brain, 17)}Personalizar Funny</button>
        <div style={{ flex: 1, minHeight: 0, overflow: "auto", marginTop: 14 }}>
          {chats === null && <div style={{ padding: 20, display: "flex", justifyContent: "center" }}><Loader2 className="h-4 w-4 animate-spin" /></div>}
          {chats && !chats.length && <div style={{ fontSize: 13.5, color: "var(--dk-f-8a8a96)", padding: "8px 10px" }}>Aquí se guardan tus conversaciones.</div>}
          {chats && chats.length > 0 && !grupos.length && <div style={{ fontSize: 13.5, color: "var(--dk-f-8a8a96)", padding: "8px 10px" }}>Ningún chat con «{query}».</div>}
          {grupos.map((g) => (
            <div key={g.label}>
              <div style={{ fontSize: 12.5, fontWeight: 600, color: "var(--dk-f-8a8a96)", padding: "12px 10px 4px" }}>{g.label}</div>
              {g.chats.map((c) => renaming?.id === c.id ? (
                <input key={c.id} className="gp-rename" autoFocus value={renaming.title} aria-label="Nombre del chat"
                  onChange={(e) => setRenaming({ id: c.id, title: e.target.value })} onBlur={() => void saveRename()}
                  onKeyDown={(e) => { if (e.key === "Enter") void saveRename(); if (e.key === "Escape") setRenaming(null); }} />
              ) : (
                <button key={c.id} type="button" className={view === "thread" && c.id === chatId ? "gp-ch on" : "gp-ch"} title={c.title}
                  onClick={() => void openChat(c.id)} onDoubleClick={() => setRenaming({ id: c.id, title: c.title })}>{c.title}</button>
              ))}
            </div>
          ))}
        </div>
        <div style={{ border: "1px solid var(--dk-l-ecebfa)", background: "var(--dk-b-ffffff)", borderRadius: 14, padding: "11px 12px", display: "flex", alignItems: "center", gap: 10, marginTop: 8 }}>
          <span style={{ width: 30, height: 30, borderRadius: 9, background: "var(--dk-b-f1eeff)", color: "var(--dk-f-6a1bfd)", display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}>{ico(D.bolt, 15, 2.2)}</span>
          <span style={{ flex: 1, minWidth: 0 }}><b style={{ display: "block", fontSize: 13.5 }}>Piloto automático</b><span style={{ fontSize: 12, color: "var(--dk-f-71717a)" }}>{auto ? "Lanza solo, dentro de tus límites" : manera === "cambia" ? "Hace cambios; lanzar te lo pregunta" : "Te pide permiso antes de enviar"}</span></span>
          <button type="button" className={auto ? "ag-sw on" : "ag-sw off"} role="switch" aria-checked={auto} disabled={!settings} onClick={() => void setManera(auto ? "pregunta" : "piloto")} aria-label="Piloto automático" data-testid="fia-autonomy"><i /></button>
        </div>
      </aside>

      {/* ── Principal ── */}
      <main className="gp-main" {...soltar.props}>
        {soltar.encima && <SoltarAqui>Suelta aquí tus capturas o tu lista de leads</SoltarAqui>}
        <div className="gp-top">
          <button type="button" className="gp-icb gp-mob" onClick={() => setSideOpen(true)} aria-label="Ver chats">{ico(PATH.menu)}</button>
          <button type="button" className="gp-mode" data-gp-menu onClick={() => setMenu((m) => (m === "mode" ? null : "mode"))} aria-expanded={menu === "mode"}>
            {auto ? "Funny · Piloto automático" : manera === "cambia" ? "Funny · Con permiso" : "Funny · Copiloto"}<span style={{ color: "var(--dk-f-8a8a96)", display: "flex" }}>{ico(PATH.chev, 16, 2.2)}</span>
          </button>
          {menu === "mode" && (
            <div className="gp-menu" data-gp-menu role="menu">
              {([["pregunta", "Funny · Copiloto", "Propone y prepara todo. Tú apruebas cada cosa."], ["cambia", "Funny · Con permiso", "Hace en tu panel los cambios que le pidas. Lanzar te lo pregunta."], ["piloto", "Funny · Piloto automático", "Además lanza campañas solo, dentro de tus límites."]] as const).map(([a, t, s]) => (
                <button key={t} type="button" className="gp-opt" role="menuitemradio" aria-checked={manera === a} onClick={() => void setManera(a)}>
                  <span style={{ flex: 1 }}><b style={{ fontSize: 15 }}>{t}</b><small>{s}</small></span>
                  {manera === a && <span style={{ color: "var(--dk-f-1d33fd)", display: "flex", marginTop: 2 }}>{ico(D.check, 17, 2.6)}</span>}
                </button>
              ))}
            </div>
          )}
          <span className="gp-hide-sm" style={{ fontSize: 14, color: "var(--dk-f-a1a1aa)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{crumb}</span>
          <span style={{ marginLeft: "auto", display: "flex", gap: 4 }}>
            <button type="button" className="ag-ghost gp-hide-sm" style={{ padding: "7px 12px", fontSize: 14 }} disabled={view !== "thread" || !chatId}
              onClick={() => void copy(conversacionTexto(chatTitle || "Chat con Funny", messages), "Conversación copiada para compartir")}>{ico(PATH.share, 15)}Compartir</button>
            <button type="button" className="gp-icb" data-gp-menu aria-label="Más" aria-expanded={menu === "more"} onClick={() => setMenu((m) => (m === "more" ? null : "more"))}>{ico(PATH.dots, 18, 3)}</button>
          </span>
          {menu === "more" && (
            <div className="gp-menu right" data-gp-menu role="menu">
              {view === "thread" && chatId && <>
                <button type="button" className="gp-opt" role="menuitem" onClick={() => { setMenu(null); setRenaming({ id: chatId, title: chatTitle }); setSideOpen(true); }}>Renombrar chat</button>
                <button type="button" className="gp-opt" role="menuitem" onClick={() => void copy(conversacionTexto(chatTitle || "Chat con Funny", messages), "Conversación copiada")}>Copiar conversación</button>
                <button type="button" className="gp-opt" role="menuitem" style={{ color: "var(--dk-f-be123c)" }} onClick={() => void removeChat()}>Borrar chat</button>
              </>}
              <button type="button" className="gp-opt" role="menuitem" onClick={() => { setMenu(null); setBiz(true); }}>Personalizar Funny</button>
            </div>
          )}
        </div>

        {view === "home" && (
          <div className="gp-scroll" style={{ display: "flex", flexDirection: "column", justifyContent: "center" }}>
            <div style={{ maxWidth: 780, width: "100%", margin: "0 auto", padding: "0 28px 40px" }}>
              <div className="gp-orb"><img src={FIA_LOGO} alt="" /></div>
              <h1 style={{ textAlign: "center", fontSize: 34, fontWeight: 700, letterSpacing: "-.03em", margin: "26px 0 8px", lineHeight: 1.15 }}>¿En qué te ayudo hoy{nombre ? `, ${nombre}` : ""}?</h1>
              <div style={{ textAlign: "center", fontSize: 15.5, color: "var(--dk-f-71717a)", marginBottom: 26 }}>
                Pídeme leads, una campaña entera o que revise tus resultados.{" "}
                {settings?.company ? (
                  <>Conozco <button type="button" onClick={() => setBiz(true)} style={{ border: 0, background: "var(--dk-b-f1eeff)", color: "var(--dk-f-6a1bfd)", font: "inherit", fontWeight: 700, borderRadius: 8, padding: "1px 8px", cursor: "pointer" }}>{settings.company}</button>{nFuentes ? ` y tus ${nFuentes} ${nFuentes === 1 ? "fuente" : "fuentes"}.` : "."}</>
                ) : (
                  <><button type="button" onClick={() => setBiz(true)} style={{ border: 0, background: "var(--dk-b-f1eeff)", color: "var(--dk-f-6a1bfd)", font: "inherit", fontWeight: 700, borderRadius: 8, padding: "1px 8px", cursor: "pointer" }}>Cuéntame tu negocio</button> y afinaré cada email.</>
                )}
              </div>
              {Composer({ big: true })}
              <div className="gp-starters">
                {STARTERS.map((s) => (
                  <button key={s.k} type="button" className="gp-sugc" disabled={sending} onClick={() => void send(s.t, true)}>
                    <span style={{ display: "flex", alignItems: "center", gap: 8, color: s.c }}>{ico(s.d, 16, 2)}<span style={{ color: s.c, fontWeight: 700, fontSize: 12.5 }}>{s.k}</span></span>
                    <b>{s.t}</b>
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {view !== "home" && (
          <>
            <div className="gp-scroll">
              <div className="gp-col">
                {view === "tasks" ? (
                  <Tareas data={tasks} nombre={nombre} deciding={deciding} onDecide={decide} onOpen={(id) => void openChat(id)} />
                ) : loadingChat ? (
                  <div style={{ display: "flex", justifyContent: "center", padding: 60 }}><Loader2 className="h-6 w-6 animate-spin" /></div>
                ) : (
                  messages.map((m) => m.role === "user" ? (
                    <UserMsg key={m.id} m={m} />
                  ) : (
                    <div key={m.id} className="gp-ai">
                      <img src={FIA_LOGO} alt="" />
                      <div className="body">
                        {!!(m.meta?.steps?.length) && (
                          <>
                            <button type="button" className="gp-think" onClick={() => setThink((t) => ({ ...t, [m.id]: !t[m.id] }))} aria-expanded={!!think[m.id]}>
                              {ico(D.sparkle, 15)}{pensado(m.meta?.ms)}<span style={{ display: "flex", transform: think[m.id] ? "rotate(180deg)" : "none" }}>{ico(PATH.chev, 14, 2.2)}</span>
                            </button>
                            {think[m.id] && <div className="gp-steps">{m.meta!.steps!.map((s) => <div key={s}><span style={{ color: "var(--dk-f-16a34a)", display: "flex" }}>{ico(D.check, 13, 3)}</span>{s}</div>)}</div>}
                          </>
                        )}
                        {m.content?.trim() && <div className="txt"><RevelaFunny activo={escribe === m.id} onFin={() => setEscribe(null)}><ChatbotMarkdown>{m.content}</ChatbotMarkdown></RevelaFunny></div>}
                        {((m.cards || []) as AiCard[]).map((c, i) => {
                          if (c.type === "metrics") return <MetricsCardView key={i} card={c} />;
                          if (c.type === "replies") return <RepliesCardView key={i} card={c} />;
                          if (c.type === "leads") return <LeadsCardView key={i} card={c} canFind={canFind} />;
                          if (c.type === "csv") return <CsvCardView key={i} card={c} />;
                          if (c.type === "web") return <NotaCard key={i} d={D.globe} bg="linear-gradient(135deg,#03C8F0,#1D33FD)" t={`Leí ${c.title}`} s={c.url} href={c.url} />;
                          if (c.type === "memory") return <NotaCard key={i} d={D.sparkle} bg="linear-gradient(135deg,#6A1BFD,#9B5CFF)" t="Lo guardé en mi memoria" s={c.text} />;
                          if (c.type === "permiso") return <PermisoCard key={i} card={c} busy={sending} viejo={m.id !== lastAssistant} onDecide={(d) => void permiso(m, d)} />;
                          if (c.type === "cambio" || c.type === "pendiente") return <CambioCard key={c.change_id} card={c} estado={cambios[c.change_id]} onAccion={actuarCambio} />;
                          if (c.type !== "action") return null;
                          const a = actions[c.action_id];
                          return a ? <ActionCardView key={c.action_id} action={a} card={c} busy={deciding === a.id} onDecide={decide} onAsk={(t) => void send(t)} /> : null;
                        })}
                        {!m.id.startsWith("tmp-") && (
                          <div className="gp-acts">
                            <button type="button" aria-label="Copiar" title="Copiar" onClick={() => void copy(m.content || "")} disabled={!m.content?.trim()}>{ico(D.copy, 16)}</button>
                            <button type="button" aria-label="Buena respuesta" title="Buena respuesta" className={m.feedback === 1 ? "on" : ""} aria-pressed={m.feedback === 1} onClick={() => void feedback(m, 1)}>{ico(PATH.thumbUp, 16)}</button>
                            <button type="button" aria-label="Mala respuesta" title="Mala respuesta" className={m.feedback === -1 ? "on" : ""} aria-pressed={m.feedback === -1} onClick={() => void feedback(m, -1)}>{ico(PATH.thumbDown, 16)}</button>
                            {m.id === lastAssistant && <button type="button" aria-label="Regenerar" title="Regenerar" disabled={sending} onClick={() => void regenerate()}>{ico(D.refresh, 16)}</button>}
                          </div>
                        )}
                      </div>
                    </div>
                  ))
                )}
                {sending && (
                  <div className="gp-ai"><div className="body"><MiniPantalla pasos={activo ? pasos : []} va={activo ? va : -1} pensando={pensando} alEmpezar={mirando(messages)} /></div></div>
                )}
                <div ref={endRef} />
              </div>
            </div>
            <div className="gp-bot">
              {!sending && (
                <div style={{ maxWidth: 780, margin: "0 auto 10px", display: "flex", gap: 8, overflow: "hidden" }}>
                  {(view === "tasks" ? CHIPS_TAREAS : CHIPS_CHAT).map((t) => <button key={t} type="button" className="gp-pill" onClick={() => void send(t)}>{t}</button>)}
                </div>
              )}
              {Composer({})}
              <div className="gp-note">Funny puede equivocarse. Comprueba cada cambio y lo puedes deshacer. Nada se envía a tus leads sin tu aprobación, salvo con el piloto automático.</div>
            </div>
          </>
        )}

        {biz && settings && <PersonalizarModal settings={settings} save={save} fm={fm} onClose={() => setBiz(false)} />}
        {piloto && (
          <PilotoDialog onClose={() => setPiloto(false)} onConfirm={async () => {
            if (await save({ autonomy: "full", autopilot_terms_at: new Date().toISOString() })) {
              setPiloto(false);
              toast.success("Piloto automático activado");
            }
          }} />
        )}
      </main>
      {sideOpen && <div className="gp-mob" style={{ position: "absolute", inset: 0, zIndex: 35, background: "var(--dk-b-0f0f1e33)" }} onClick={() => setSideOpen(false)} />}
    </div>
  );
}

/** Mientras contesta a un mensaje con capturas se dice que las está mirando. */
const mirando = (ms: AiMessage[]) => { const n = ms[ms.length - 1]?.attachment?.imagenes?.length || 0; return n ? (n === 1 ? "Mirando tu captura…" : "Mirando tus capturas…") : undefined; };

function UserMsg({ m }: { m: AiMessage }) {
  return (
    <>
      {!!m.attachment?.imagenes?.length && <CapturasMsg imagenes={m.attachment.imagenes} />}
      {m.attachment?.file_id && (
        <div className="gp-file"><span className="i">{ico(PATH.table, 15)}</span><span><b>{m.attachment.name}</b> · {nEs(m.attachment.rows || 0)} leads</span></div>
      )}
      {m.content && <div className="gp-me">{m.content}</div>}
    </>
  );
}

/** Lo que Funny enseña de una acción pendiente en Tareas (asunto y principio del correo, o el detalle). */
function vistaPrevia(a: ActionCard): ReactNode {
  const p = a.payload;
  if ("steps" in p && p.steps[0]) {
    const s = p.steps[0];
    const cuerpo = s.body.replace(/\s+/g, " ").trim();
    return <>Primer email: «{conVariables(s.subject ? `${s.subject} · ` : "")}{conVariables(cuerpo.length > 160 ? `${cuerpo.slice(0, 157)}…` : cuerpo)}»</>;
  }
  return detalleAccion(p).join(" · ");
}

function Tareas({ data, nombre, deciding, onDecide, onOpen }: {
  data: { pend: TaskAction[]; done: TaskAction[]; running: Running[]; titles: Record<string, string> } | null;
  nombre: string; deciding: string | null;
  onDecide: (id: string, accept: boolean, acceptTerms?: boolean) => Promise<void>;
  onOpen: (chatId: string) => void;
}) {
  const [terms, setTerms] = useState<Record<string, boolean[]>>({});
  if (!data) return <div style={{ display: "flex", justifyContent: "center", padding: 60 }}><Loader2 className="h-6 w-6 animate-spin" /></div>;
  const abiertas = data.pend.filter((a) => a.status === "pending").length;
  // Función (no componente): así no se vuelve a montar (ni a animar) cada vez que marcas algo.
  const ai = (key: string, text: string, children?: ReactNode) => (
    <div key={key} className="gp-ai"><img src={FIA_LOGO} alt="" /><div className="body"><div className="txt">{text}</div>{children}</div></div>
  );
  const intro = data.pend.length
    ? `${saludo(nombre)}. Necesito tu OK en ${abiertas === 1 ? "esta cosa" : `estas ${nEs(abiertas)} cosas`}:`
    : `${saludo(nombre)}. No tengo nada pendiente de tu OK.`;
  return (
    <>
      {ai("pend", intro, data.pend.length > 0 && (
          <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 12 }} data-testid="fia-tareas-pend">
            {data.pend.map((a) => {
              const g = gradAccion(a.kind);
              const open = a.status === "pending";
              const launch = a.kind === "launch_campaign" || a.kind === "schedule_campaign";
              const t = terms[a.id] || LAUNCH_TERMS.map(() => false);
              const campaignId = "campaign_id" in a.payload ? a.payload.campaign_id : undefined;
              return (
                <div key={a.id} className="fa-card" style={{ marginTop: 0 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "14px 16px 0" }}>
                    <span style={{ width: 36, height: 36, borderRadius: 11, background: g.bg, color: "var(--dk-f-ffffff)", display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}>{ico(g.d, 17, 2.2)}</span>
                    <span style={{ flex: 1, minWidth: 0 }}><b style={{ display: "block", fontSize: 15 }}>{a.title}</b><span style={{ fontSize: 13, color: "var(--dk-f-71717a)" }}>{data.titles[a.chat_id] || "Chat con Funny"} · {hora(a.created_at)}</span></span>
                  </div>
                  <div style={{ margin: "12px 16px 0", background: "var(--dk-b-f7f7fb)", borderRadius: 12, padding: "11px 14px", fontSize: 14, lineHeight: 1.55, color: "var(--dk-f-3f3f46)" }}>{vistaPrevia(a)}</div>
                  {open && launch && (
                    <div className="fa-terms" style={{ background: "transparent", borderTop: 0, paddingBottom: 0 }}>
                      {LAUNCH_TERMS.map((x, i) => (
                        <label key={i}><input type="checkbox" checked={t[i]} onChange={(e) => setTerms((s) => ({ ...s, [a.id]: t.map((v, j) => (j === i ? e.target.checked : v)) }))} /><span>{x}</span></label>
                      ))}
                    </div>
                  )}
                  <div className="fa-btns" style={{ borderTop: 0 }}>
                    {open ? (
                      <>
                        <button type="button" className="fa-b p" disabled={deciding === a.id || (launch && !t.every(Boolean))}
                          onClick={() => { if (launch && campaignId) writeLaunchTerms(campaignId, t); void onDecide(a.id, true, launch ? true : undefined); }}>
                          {deciding === a.id ? <Loader2 className="h-4 w-4 animate-spin" /> : ico(D.check, 15, 3)}Aprobar
                        </button>
                        <button type="button" className="fa-b" disabled={deciding === a.id} onClick={() => void onDecide(a.id, false)}>Rechazar</button>
                        <button type="button" className="fa-b" onClick={() => onOpen(a.chat_id)}>{ico(D.edit, 15)}Editar</button>
                      </>
                    ) : (
                      <span className={`fa-b ${a.status === "applied" ? "ok" : a.status === "failed" ? "ko" : ""}`}>{a.status === "applied" ? "✓ Aprobado" : a.status === "failed" ? "No se pudo aplicar" : "Rechazado"}</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
      ))}
      {ai("run", data.running.length ? "Ahora mismo estoy con esto:" : "Ahora mismo no hay ninguna campaña enviando.", data.running.length > 0 && (
          <div className="fa-card" style={{ padding: "6px 16px" }} data-testid="fia-tareas-running">
            {data.running.map((r, i) => {
              const g = RUN_GRAD[i % RUN_GRAD.length];
              const pct = r.total > 0 ? Math.min(100, Math.round((r.sent / r.total) * 100)) : 0;
              return (
                <div key={r.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 0" }}>
                  <span style={{ width: 32, height: 32, borderRadius: 10, background: g.bg, color: "var(--dk-f-ffffff)", display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}>{ico(g.d, 16, 2.2)}</span>
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <span style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 14.5 }}>
                      <b style={{ fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>Enviando «{r.name}»</b>
                      <span style={{ color: "var(--dk-f-71717a)", whiteSpace: "nowrap" }} title={`${nEs(r.sent)} de ${nEs(r.total)} leads contactados`}>{pct}%</span>
                    </span>
                    <div className="fa-bar"><i style={{ width: `${pct}%` }} /></div>
                  </span>
                </div>
              );
            })}
          </div>
      ))}
      {ai("done", data.done.length ? "Y esto ya está hecho hoy:" : "Hoy todavía no he aplicado nada.", data.done.length > 0 && (
          <div style={{ marginTop: 10, display: "flex", flexDirection: "column", gap: 6 }} data-testid="fia-tareas-done">
            {data.done.map((a) => (
              <div key={a.id} style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 15, color: "var(--dk-f-27272a)" }}>
                <span style={{ width: 22, height: 22, borderRadius: "50%", background: "var(--dk-b-e7f6ee)", color: "var(--dk-f-16a34a)", display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}>{ico(D.check, 12, 3)}</span>
                <span style={{ flex: 1, minWidth: 0 }}>{enPasado(a.title)}</span>
                <span style={{ fontSize: 13, color: "var(--dk-f-a1a1aa)" }}>{hora(a.decided_at)}</span>
              </div>
            ))}
          </div>
      ))}
    </>
  );
}
