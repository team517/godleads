import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useConfirm } from "@/hooks/useConfirm";
import ChatbotMarkdown from "@/components/chatbot/ChatbotMarkdown";
import { useDictation } from "@/components/chatbot/useDictation";
import { ActionCardView, MetricsCardView, ICONOS } from "@/components/funny-ia/AiCards";
import { AiSettingsPanel, FiaVideo, useAiSettings } from "@/components/funny-ia/AiSettingsPanel";
import { SUGERENCIAS, agruparChats, nEs, prepararCsv, type AiCard, type AiChat, type AiMessage, type PreparedFile } from "@/lib/funny-ai";
import type { ActionCard } from "../../supabase/functions/_shared/funny-ai-rules";
import "@/components/funny-ia/funny-ia.css";

/* Funny IA (18-12-2026): la IA del portal. Chats guardados a la izquierda, vídeo y sugerencias al
   empezar, y un agente que lee métricas y campañas, recibe CSV de leads y PROPONE cambios (crear
   campaña, secuencia, opciones, añadir leads, pausar, lanzar) en tarjetas con «Aplicar». Con
   «Acceso total» los aplica solo, salvo lanzar campañas, que siempre se confirma. */

const db = supabase as any;
const FIA_LOGO = "/brand/funnyleads-mark.svg";

const S = (d: string, size = 18): ReactNode => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);
const I = {
  nuevo: "M12 5v14M5 12h14",
  libro: "M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM4 19V5M8 7h7",
  ajustes: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
  clip: "M21.4 11.1l-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5",
  mic: "M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3zM19 10v2a7 7 0 0 1-14 0v-2M12 19v3",
  enviar: "M12 19V5M5 12l7-7 7 7",
  dots: "M5 12h.01M12 12h.01M19 12h.01",
  x: "M18 6 6 18M6 6l12 12",
  menu: "M4 6h16M4 12h16M4 18h16",
  tabla: "M3 5h18v14H3zM3 10h18M9 5v14",
};
const SUG_ICO: Record<string, { d: string; bg: string; fg: string }> = {
  campana: { d: ICONOS.campana, bg: "#EEF0FF", fg: "#1D33FD" },
  leads: { d: ICONOS.leads, bg: "#E7F6EE", fg: "#0C7A4B" },
  editar: { d: ICONOS.secuencia, bg: "#F3E8FF", fg: "#6A1BFD" },
  grafica: { d: ICONOS.grafica, bg: "#EEF0FF", fg: "#1D33FD" },
  rebote: { d: "M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z", bg: "#FDECEF", fg: "#BE123C" },
  comparar: { d: "M8 3v18M16 3v18M3 8h5M16 16h5", bg: "#FFF4E5", fg: "#B45309" },
};

type View = "chat" | "ajustes" | "conocimiento";
type Pending = { file: PreparedFile; id: string | null };

async function callFunnyAi<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("funny-ai", { body });
  if (error) {
    let msg = "No se pudo conectar con la IA.";
    try { const j = await (error as any).context?.json?.(); if (j?.error) msg = j.error; } catch { /* sin cuerpo */ }
    throw new Error(msg);
  }
  return data as T;
}

/** Lo que se pinta de un chat: mensajes del usuario y respuestas con texto o tarjetas. */
const visibles = (rows: AiMessage[]) => rows.filter((m) => m.role === "user" || (m.role === "assistant" && ((m.content || "").trim() || (m.cards && m.cards.length))));

export default function FunnyIA() {
  const { user } = useAuth();
  const confirm = useConfirm();
  const { settings, save } = useAiSettings();
  const [chats, setChats] = useState<AiChat[] | null>(null);
  const [chatId, setChatId] = useState<string | null>(null);
  const [messages, setMessages] = useState<AiMessage[]>([]);
  const [actions, setActions] = useState<Record<string, ActionCard>>({});
  const [loadingChat, setLoadingChat] = useState(false);
  const [view, setView] = useState<View>("chat");
  const [tab, setTab] = useState<"crear" | "analizar">("crear");
  const [input, setInput] = useState("");
  const [pending, setPending] = useState<Pending | null>(null);
  const [sending, setSending] = useState(false);
  const [deciding, setDeciding] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null);
  const [sideOpen, setSideOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const dict = useDictation((t) => setInput((p) => (p ? `${p.trimEnd()} ${t}` : t)));

  const loadChats = useCallback(async () => {
    const { data } = await db.from("ai_chats").select("id, title, created_at, updated_at").order("updated_at", { ascending: false }).limit(200);
    setChats((data || []) as AiChat[]);
  }, []);
  useEffect(() => { if (user?.id) void loadChats(); }, [user?.id, loadChats]);

  const openChat = useCallback(async (id: string) => {
    setView("chat"); setChatId(id); setSideOpen(false); setLoadingChat(true); setMessages([]); setActions({});
    const [{ data: m }, { data: a }] = await Promise.all([
      db.from("ai_messages").select("id, role, content, cards, attachment, created_at").eq("chat_id", id).order("created_at").limit(500),
      db.from("ai_actions").select("id, kind, title, status, auto, payload, result, error").eq("chat_id", id),
    ]);
    setMessages(visibles((m || []) as AiMessage[]));
    setActions(Object.fromEntries(((a || []) as ActionCard[]).map((x) => [x.id, x])));
    setLoadingChat(false);
  }, []);

  const newChat = () => { setView("chat"); setChatId(null); setMessages([]); setActions({}); setSideOpen(false); setTimeout(() => taRef.current?.focus(), 0); };

  useEffect(() => { endRef.current?.scrollIntoView?.({ behavior: "smooth", block: "end" }); }, [messages.length, sending]);
  useEffect(() => {
    const ta = taRef.current; if (!ta) return;
    ta.style.height = "auto"; ta.style.height = `${Math.min(ta.scrollHeight, 220)}px`;
  }, [input]);

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    if (!/\.(csv|txt)$/i.test(f.name)) { toast.error("Sube un archivo CSV (en Excel: Guardar como › CSV)."); return; }
    if (f.size > 15 * 1024 * 1024) { toast.error("El archivo pesa más de 15 MB."); return; }
    const r = prepararCsv(f.name, await f.text());
    if ("error" in r) { toast.error(r.error); return; }
    setPending({ file: r, id: null });
    taRef.current?.focus();
  };

  const send = async (raw?: string) => {
    const text = (raw ?? input).trim();
    if ((!text && !pending) || sending || !user) return;
    setSending(true);
    let fileId: string | null = null;
    try {
      if (pending) {
        fileId = pending.id;
        if (!fileId) {
          const { data, error } = await db.from("ai_files").insert({ user_id: user.id, name: pending.file.name, columns: pending.file.columns, row_count: pending.file.rows.length, rows: pending.file.rows }).select("id").single();
          if (error || !data) throw new Error(`No se pudo subir el archivo: ${error?.message || "error"}`);
          fileId = data.id as string;
          setPending((p) => (p ? { ...p, id: fileId } : p));
        }
      }
      const temp: AiMessage = { id: `tmp-${Date.now()}`, role: "user", content: text, cards: null, created_at: new Date().toISOString(), attachment: pending ? { file_id: fileId!, name: pending.file.name, rows: pending.file.rows.length } : null };
      setMessages((p) => [...p, temp]);
      setInput("");
      const r = await callFunnyAi<{ chat_id: string; messages: AiMessage[]; actions: ActionCard[] }>({ action: "send", chat_id: chatId, text: text || "Te adjunto mis leads.", file_id: fileId });
      setPending(null);
      if (!chatId) setChatId(r.chat_id);
      setMessages((p) => [...p.filter((m) => m.id !== temp.id), ...visibles(r.messages)]);
      if (r.actions?.length) setActions((p) => ({ ...p, ...Object.fromEntries(r.actions.map((a) => [a.id, a])) }));
      void loadChats();
    } catch (e) {
      setMessages((p) => p.filter((m) => !m.id.startsWith("tmp-")));
      setInput(text);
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
      if (r.message) setMessages((p) => [...p, r.message!]);
      if (accept && r.ok) toast.success("Aplicado");
      else if (accept) toast.error("No se pudo aplicar");
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setDeciding(null);
    }
  };

  const removeChat = async (c: AiChat) => {
    const ok = await confirm({ title: "¿Borrar este chat?", description: `«${c.title}» y sus mensajes. Las campañas que creó siguen ahí.`, confirmText: "Borrar", destructive: true });
    if (!ok) return;
    const { error } = await db.from("ai_chats").delete().eq("id", c.id);
    if (error) { toast.error("No se pudo borrar"); return; }
    if (chatId === c.id) newChat();
    setChats((p) => (p || []).filter((x) => x.id !== c.id));
  };

  const saveRename = async () => {
    if (!renaming) return;
    const title = renaming.title.trim().slice(0, 80);
    setRenaming(null);
    if (!title) return;
    const { error } = await db.from("ai_chats").update({ title }).eq("id", renaming.id);
    if (error) { toast.error("No se pudo renombrar"); return; }
    setChats((p) => (p || []).map((c) => (c.id === renaming.id ? { ...c, title } : c)));
  };

  const grupos = useMemo(() => {
    const q = search.trim().toLowerCase();
    return agruparChats((chats || []).filter((c) => !q || c.title.toLowerCase().includes(q)));
  }, [chats, search]);

  const autonomy = settings?.autonomy ?? "confirm";
  const toggleAutonomy = async () => {
    const next = autonomy === "full" ? "confirm" : "full";
    if (next === "full") {
      const ok = await confirm({ title: "¿Dar acceso total a Funny?", description: "Creará campañas, subirá leads y cambiará opciones sin preguntarte. Lanzar o reanudar una campaña te lo seguirá preguntando siempre.", confirmText: "Dar acceso total" });
      if (!ok) return;
    }
    if (await save({ autonomy: next })) toast.success(next === "full" ? "Acceso total activado" : "Ahora te pedirá confirmación");
  };

  const chatTitle = chatId ? chats?.find((c) => c.id === chatId)?.title : null;
  const nombre = (user?.user_metadata?.full_name as string | undefined)?.split(" ")[0] || "";
  const empty = view === "chat" && !chatId && messages.length === 0;

  return (
    <div className="fia" data-testid="funny-ia">
      {/* ── Chats ── */}
      <aside className={`fia-side${sideOpen ? " open" : ""}`} aria-label="Chats de Funny IA">
        <div className="fia-side-top">
          <div className="fia-brand">
            <img src={FIA_LOGO} alt="" width={28} height={28} style={{ borderRadius: 8 }} />
            Funny IA
            <button type="button" className="fia-icon fia-mobile-chats" style={{ marginLeft: "auto", position: "static" }} onClick={() => setSideOpen(false)} aria-label="Cerrar chats">{S(I.x)}</button>
          </div>
          <button type="button" className="fia-nav" onClick={newChat} aria-current={view === "chat" && !chatId ? "page" : undefined}>{S(I.nuevo)}Nuevo chat</button>
          <button type="button" className="fia-nav" onClick={() => { setView("conocimiento"); setSideOpen(false); }} aria-current={view === "conocimiento" ? "page" : undefined}>{S(I.libro)}Conocimiento</button>
          <button type="button" className="fia-nav" onClick={() => { setView("ajustes"); setSideOpen(false); }} aria-current={view === "ajustes" ? "page" : undefined}>{S(I.ajustes)}Ajustes</button>
        </div>
        <div className="fia-search"><input type="search" placeholder="Buscar chats" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Buscar chats" /></div>
        <div className="fia-list">
          {chats === null && <div style={{ padding: 20, display: "flex", justifyContent: "center" }}><Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /></div>}
          {chats && !chats.length && <p style={{ fontSize: 14, color: "#71717A", padding: "8px 10px" }}>Aquí se guardan tus conversaciones.</p>}
          {chats && chats.length > 0 && !grupos.length && <p style={{ fontSize: 14, color: "#71717A", padding: "8px 10px" }}>Ningún chat con «{search}».</p>}
          {grupos.map((g) => (
            <div key={g.label}>
              <div className="fia-group">{g.label}</div>
              {g.chats.map((c) => (
                <div key={c.id} className="fia-chat" aria-current={c.id === chatId && view === "chat" ? "true" : undefined}>
                  {renaming?.id === c.id ? (
                    <input className="fia-rename" autoFocus value={renaming.title} aria-label="Nombre del chat"
                      onChange={(e) => setRenaming({ id: c.id, title: e.target.value })}
                      onBlur={() => void saveRename()}
                      onKeyDown={(e) => { if (e.key === "Enter") void saveRename(); if (e.key === "Escape") setRenaming(null); }} />
                  ) : (
                    <>
                      <button type="button" className="fia-chat-open" onClick={() => void openChat(c.id)} title={c.title}>{c.title}</button>
                      <ChatMenu onRename={() => setRenaming({ id: c.id, title: c.title })} onDelete={() => void removeChat(c)} />
                    </>
                  )}
                </div>
              ))}
            </div>
          ))}
        </div>
      </aside>

      {/* ── Principal ── */}
      <main className="fia-main">
        <div className="fia-top">
          <button type="button" className="fia-icon fia-mobile-chats" onClick={() => setSideOpen(true)} aria-label="Ver chats">{S(I.menu)}</button>
          {view === "chat" && (empty ? (
            <div className="fia-seg" role="group" aria-label="Qué quieres hacer">
              <button type="button" aria-pressed={tab === "crear"} onClick={() => setTab("crear")}>Crear</button>
              <button type="button" aria-pressed={tab === "analizar"} onClick={() => setTab("analizar")}>Analizar</button>
            </div>
          ) : <div className="fia-title">{chatTitle || "Nuevo chat"}</div>)}
          {view !== "chat" && <div className="fia-title">{view === "ajustes" ? "Ajustes" : "Conocimiento"}</div>}
        </div>

        {view !== "chat" ? (
          <div className="fia-scroll"><AiSettingsPanel view={view} settings={settings} onSave={save} /></div>
        ) : (
          <>
            <div className="fia-scroll">
              <div className="fia-col">
                {empty ? (
                  <div className="fia-hero fia-rise">
                    <h1 className="fia-hello">
                      <img src={FIA_LOGO} alt="" width={40} height={40} style={{ borderRadius: 12 }} />
                      {tab === "crear" ? `¿Qué campaña montamos${nombre ? `, ${nombre}` : ""}?` : "¿Qué quieres saber de tus campañas?"}
                    </h1>
                    <p className="fia-sub">{tab === "crear"
                      ? "Cuéntame qué vendes y a quién. Escribo la secuencia, subo tus leads y dejo la campaña lista para lanzar."
                      : "Te enseño tus números reales y te digo qué cambiaría para tener más respuestas."}</p>
                    <ul className="fia-sugg">
                      {SUGERENCIAS[tab].map((s) => {
                        const ic = SUG_ICO[s.icon];
                        return (
                          <li key={s.text}>
                            <button type="button" onClick={() => (s.icon === "leads" ? fileRef.current?.click() : void send(s.text))} disabled={sending}>
                              <span className="fia-sugg-ico" style={{ background: ic.bg, color: ic.fg }}>{S(ic.d)}</span>{s.text}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                    <FiaVideo title="Cómo funciona Funny IA" text="Pídele una campaña, súbele tus leads en CSV y aplica sus propuestas con un clic. Tú decides si confirma cada cambio o tiene acceso total." />
                  </div>
                ) : loadingChat ? (
                  <div style={{ display: "flex", justifyContent: "center", padding: 60 }}><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
                ) : (
                  <>
                    {messages.map((m) => <Message key={m.id} m={m} actions={actions} deciding={deciding} onDecide={decide} />)}
                    {sending && (
                      <div className="fia-msg fia-rise">
                        <img src={FIA_LOGO} alt="" className="fia-avatar" />
                        <div className="fia-thinking"><span className="fia-dotsanim"><i /><i /><i /></span>Funny está pensando…</div>
                      </div>
                    )}
                  </>
                )}
                <div ref={endRef} />
              </div>
            </div>

            <div className="fia-composer-wrap">
              <div className="fia-composer-col">
                <div className="fia-composer">
                  {pending && (
                    <div className="fia-chip" data-testid="fia-pending-file">
                      <span className="fia-attach-ico">{S(I.tabla, 15)}</span>
                      <span><b>{pending.file.name}</b> · {nEs(pending.file.rows.length)} leads · {pending.file.columns.length} columnas</span>
                      <button type="button" className="fia-icon" style={{ width: 26, height: 26 }} onClick={() => setPending(null)} aria-label="Quitar archivo">{S(I.x, 14)}</button>
                    </div>
                  )}
                  <textarea ref={taRef} rows={1} value={input} placeholder={pending ? "¿Qué hago con estos leads?" : "Pídele una campaña, métricas o un cambio…"}
                    aria-label="Mensaje para Funny IA" maxLength={4000}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }} />
                  <div className="fia-composer-row">
                    <input ref={fileRef} type="file" accept=".csv,text/csv,.txt" hidden onChange={(e) => { void onFile(e.target.files?.[0]); e.target.value = ""; }} />
                    <button type="button" className="fia-icon" onClick={() => fileRef.current?.click()} aria-label="Adjuntar leads (CSV)" title="Adjuntar leads (CSV)">{S(I.clip)}</button>
                    {dict.supported && <button type="button" className={`fia-icon${dict.listening ? " on" : ""}`} onClick={dict.toggle} aria-label={dict.listening ? "Parar dictado" : "Dictar"} title="Dictar">{S(I.mic)}</button>}
                    <button type="button" className="fia-mode" onClick={() => void toggleAutonomy()} disabled={!settings} title="Cambiar cómo aplica los cambios" data-testid="fia-autonomy">
                      <span className="dot" style={{ background: autonomy === "full" ? "#22C55E" : "#1D33FD" }} />
                      {autonomy === "full" ? "Acceso total" : "Te pide confirmación"}
                    </button>
                    <span style={{ flex: 1 }} />
                    <button type="button" className="fia-send" onClick={() => void send()} disabled={sending || (!input.trim() && !pending)} aria-label="Enviar">
                      {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : S(I.enviar)}
                    </button>
                  </div>
                </div>
                <div className="fia-foot">
                  <span>Funny puede equivocarse: revisa los correos antes de lanzar.</span>
                  <span>Lanzar una campaña siempre te lo pregunta.</span>
                </div>
              </div>
            </div>
          </>
        )}
      </main>
    </div>
  );
}

function ChatMenu({ onRename, onDelete }: { onRename: () => void; onDelete: () => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);
  const item = { display: "block", width: "100%", border: 0, background: "transparent", font: "inherit", fontSize: 14, textAlign: "left" as const, padding: "8px 12px", borderRadius: 8, cursor: "pointer" };
  return (
    <div ref={ref} style={{ position: "relative" }}>
      <button type="button" className="fia-dots" onClick={() => setOpen((o) => !o)} aria-label="Opciones del chat" aria-expanded={open}>{S(I.dots)}</button>
      {open && (
        <div role="menu" style={{ position: "absolute", right: 0, top: 30, zIndex: 30, background: "#FFFFFF", border: "1px solid #E4E4E7", borderRadius: 12, padding: 4, minWidth: 150, boxShadow: "0 12px 30px rgba(0,0,0,.12)" }}>
          <button type="button" role="menuitem" style={item} onClick={() => { setOpen(false); onRename(); }}>Renombrar</button>
          <button type="button" role="menuitem" style={{ ...item, color: "#BE123C" }} onClick={() => { setOpen(false); onDelete(); }}>Borrar</button>
        </div>
      )}
    </div>
  );
}

function Message({ m, actions, deciding, onDecide }: {
  m: AiMessage; actions: Record<string, ActionCard>; deciding: string | null;
  onDecide: (id: string, accept: boolean, acceptTerms?: boolean) => Promise<void>;
}) {
  if (m.role === "user") return (
    <div className="fia-msg fia-msg-user fia-rise">
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", maxWidth: "80%" }}>
        {m.attachment && (
          <div className="fia-attach"><span className="fia-attach-ico">{S(I.tabla, 15)}</span><span><b>{m.attachment.name}</b> · {nEs(m.attachment.rows)} leads</span></div>
        )}
        {m.content && <div className="fia-bubble" style={{ maxWidth: "100%" }}>{m.content}</div>}
      </div>
    </div>
  );
  const cards = (m.cards || []) as AiCard[];
  return (
    <div className="fia-msg fia-rise">
      <img src={FIA_LOGO} alt="" className="fia-avatar" />
      <div className="fia-body">
        {m.content?.trim() && <ChatbotMarkdown>{m.content}</ChatbotMarkdown>}
        {cards.map((c, i) => {
          if (c.type === "metrics") return <MetricsCardView key={i} card={c} />;
          const a = actions[c.action_id];
          return a ? <ActionCardView key={c.action_id} action={a} detail={c.detail} busy={deciding === a.id} onDecide={onDecide} /> : null;
        })}
      </div>
    </div>
  );
}
