import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { ArrowUp, ImagePlus, Loader2, Mic, Plus, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import ChatbotMarkdown from "@/components/chatbot/ChatbotMarkdown";
import { useDictation } from "@/components/chatbot/useDictation";
import { RevelaFunny } from "@/components/funny-escribe/FunnyEscribe";
import { ActionCardView } from "./AiCards";
import { CsvCardView } from "./LeadCards";
import { DictadoVivo } from "@/components/chatbot/Dictado";
import { CambioCard, MiniPantalla, PermisoCard, useCambios, useFunnyHace, type DecidePermiso } from "./FunnyHace";
import { CapturasMsg, MiniCapturas, SoltarAqui, useCapturas, usePegarCapturas, useSoltar } from "./Capturas";
import { esImagen, subirCapturas } from "@/lib/funny-capturas";
import { useAuth } from "@/contexts/AuthContext";
import { llamarFunny, type EventoFunny } from "@/lib/funny-hace";
import type { AiMessage } from "@/lib/funny-ai";
import type { ActionCard } from "../../../supabase/functions/_shared/funny-ai-rules";
import "./funny-ia.css";

/* «Editar con Funny» (28-12-2026): Funny al lado de la secuencia. Se le dice qué se quiere y lo escribe en
   los correos de verdad, a la vista. Es la misma Funny de /ia (misma memoria y mismo permiso); aquí sabe qué
   campaña tienes delante. La conversación de cada campaña se guarda y se retoma. */

const LOGO = "/brand/funny-icono-app.webp";
const db = supabase as any;
const clave = (id: string) => `funny-seq:${id}`;
const leeChat = (id: string) => { try { return localStorage.getItem(clave(id)); } catch { return null; } };
const guardaChat = (id: string, chat: string | null) => { try { if (chat) localStorage.setItem(clave(id), chat); else localStorage.removeItem(clave(id)); } catch { /* sin almacenamiento */ } };

export function sugerenciasSecuencia(correos: number, personas: string[]): string[] {
  if (!correos) return ["Escríbeme la secuencia entera, con 3 correos", "Hazla como la de mi mejor campaña"];
  return [
    personas.length > 1 ? `Que ${personas[0]} envíe la versión A y ${personas[1]} la B` : "Crea una versión B del primer correo con otro enfoque",
    "Haz los correos más cortos y directos",
    "Añade un seguimiento a los 4 días",
    "Revisa la secuencia y mejora lo que flojee",
  ];
}

export function PanelFunny({ campaignId, nombre, correos, personas, antes, onCambio, onClose }: {
  campaignId: string; nombre?: string; correos: number; personas: string[];
  /** Guarda lo que se estuviera escribiendo antes de que Funny mire la secuencia. */
  antes?: () => Promise<unknown>;
  /** Algo de esta campaña ha cambiado: hay que releerla. */
  onCambio: () => void; onClose: () => void;
}) {
  const [chatId, setChatId] = useState<string | null>(() => leeChat(campaignId));
  const [msgs, setMsgs] = useState<AiMessage[]>([]);
  const [acciones, setAcciones] = useState<Record<string, ActionCard>>({});
  const [cargando, setCargando] = useState(!!chatId);
  const [texto, setTexto] = useState("");
  const [nueva, setNueva] = useState<string | null>(null);
  const [decidiendo, setDecidiendo] = useState(false);
  const fin = useRef<HTMLDivElement>(null), caja = useRef<HTMLTextAreaElement>(null);
  const alCambiar = useCallback((e: Extract<EventoFunny, { e: "hecho" }>) => { if (e.cambia && (!e.campaign_id || e.campaign_id === campaignId)) onCambio(); }, [campaignId, onCambio]);
  const { hablar, activo, pasos, va, pensando } = useFunnyHace(alCambiar);
  const { estados, cargar, actuar } = useCambios(onCambio);
  const { user } = useAuth();
  const capt = useCapturas();
  const nCaps = capt.caps.length + capt.preparando;
  const imagen = useRef<HTMLInputElement>(null);
  const [subiendo, setSubiendo] = useState(false);
  const onImagenes = (fs: File[]) => {
    const im = fs.filter(esImagen);
    if (im.length) { void capt.anadir(im); caja.current?.focus(); } else if (fs.length) toast.error("Aquí puedes soltar capturas. La lista de leads, en la pestaña Leads.");
  };
  usePegarCapturas(caja, onImagenes);
  const soltar = useSoltar(onImagenes);
  const voz = useDictation((t) => setTexto((p) => (p ? `${p.trimEnd()} ${t}` : t)));

  useEffect(() => {
    if (!chatId || msgs.length) { setCargando(false); return; }
    let vivo = true;
    void (async () => {
      const [{ data: m }, { data: a }] = await Promise.all([
        db.from("ai_messages").select("id, role, content, cards, attachment, meta, feedback, created_at").eq("chat_id", chatId).eq("hidden", false).in("role", ["user", "assistant"]).order("created_at", { ascending: false }).limit(60),
        db.from("ai_actions").select("*").eq("chat_id", chatId),
      ]);
      if (!vivo) return;
      const vis = ((m || []) as AiMessage[]).reverse().filter((x) => x.content?.trim() || x.cards?.length || x.attachment?.imagenes?.length);
      if (!vis.length) { guardaChat(campaignId, null); setChatId(null); }
      setMsgs(vis); setAcciones(Object.fromEntries(((a || []) as ActionCard[]).map((x) => [x.id, x]))); setCargando(false);
      void cargar(vis);
    })();
    return () => { vivo = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { fin.current?.scrollIntoView?.({ behavior: "smooth", block: "end" }); }, [msgs.length, activo, va, pensando]);
  useEffect(() => { const t = caja.current; if (t) { t.style.height = "auto"; t.style.height = `${Math.min(150, t.scrollHeight)}px`; } }, [texto]);
  useEffect(() => { caja.current?.focus(); }, []);

  const turno = async (cuerpo: Record<string, unknown>, tmp?: AiMessage) => {
    await antes?.();
    const r = await hablar({ ...cuerpo, campaign_id: campaignId });
    setChatId(r.chat_id); guardaChat(campaignId, r.chat_id);
    const vis = r.messages.filter((m) => m.role === "user" || m.content?.trim() || m.cards?.length);
    setNueva([...vis].reverse().find((m) => m.role === "assistant" && m.content?.trim())?.id || null);
    setMsgs((p) => [...p.filter((m) => m.id !== tmp?.id && !vis.some((v) => v.id === m.id)), ...(tmp && !vis.some((v) => v.role === "user") ? [tmp] : []), ...vis]);
    if (r.actions?.length) setAcciones((p) => ({ ...p, ...Object.fromEntries(r.actions.map((a) => [a.id, a])) }));
    if (vis.some((m) => m.cards?.some((c) => c.type === "cambio"))) onCambio();
  };
  const enviar = async (raw?: string) => {
    const t = (raw ?? `${texto.trimEnd()} ${voz.oyendo}`).trim();
    const caps = capt.caps;
    if ((!t && !caps.length) || capt.preparando || subiendo || activo) return;
    voz.cancel();
    const tmp: AiMessage = { id: `tmp-${Date.now()}`, role: "user", content: t, cards: null, attachment: null, created_at: new Date().toISOString() };
    try {
      if (caps.length) {
        if (!user) return;
        setSubiendo(true);
        try { tmp.attachment = { imagenes: await subirCapturas(user.id, caps) }; } finally { setSubiendo(false); }
      }
      setMsgs((p) => [...p, tmp]); setTexto(""); capt.vaciar();
      await turno({ action: "send", chat_id: chatId, text: t, file_id: null, mode: null, ...(tmp.attachment ? { images: tmp.attachment.imagenes } : {}) }, tmp);
    } catch (e) { setMsgs((p) => p.filter((m) => m.id !== tmp.id)); setTexto(t); if (caps.length) capt.devolver(caps); toast.error((e as Error).message); }
  };
  const permiso = async (m: AiMessage, d: DecidePermiso) => {
    const pon = (estado: "dado" | "no" | "pide") => setMsgs((p) => p.map((x) => (x.id === m.id ? { ...x, cards: (x.cards || []).map((c) => (c.type === "permiso" ? { ...c, estado } : c)) } : x)));
    setDecidiendo(true); pon(d === "no" ? "no" : "dado");
    try {
      if (d === "no") await llamarFunny({ action: "deny", message_id: m.id });
      else await turno({ action: "permit", message_id: m.id, always: d === "siempre" });
    } catch (e) { toast.error((e as Error).message); if (d === "no") pon("pide"); }
    finally { setDecidiendo(false); }
  };
  const decidir = async (id: string, si: boolean, condiciones?: boolean) => {
    setDecidiendo(true);
    try {
      const r = await llamarFunny<{ ok: boolean; action: ActionCard; message: AiMessage | null }>({ action: si ? "apply" : "reject", action_id: id, accept_terms: condiciones });
      setAcciones((p) => ({ ...p, [id]: r.action }));
      if (r.message) setMsgs((p) => [...p, r.message!]);
      onCambio();
    } catch (e) { toast.error((e as Error).message); } finally { setDecidiendo(false); }
  };
  const otra = () => { guardaChat(campaignId, null); setChatId(null); setMsgs([]); setAcciones({}); caja.current?.focus(); };
  const ultimo = [...msgs].reverse().find((m) => m.role === "assistant")?.id;

  return (
    <aside className="fh-panel gp-suelta" aria-label="Editar con Funny" data-testid="panel-funny" onKeyDown={(e) => { if (e.key === "Escape") onClose(); }} {...soltar.props}>
      {soltar.encima && <SoltarAqui>Suelta aquí tu captura</SoltarAqui>}
      <input ref={imagen} type="file" accept="image/*" multiple hidden onChange={(e) => { onImagenes(Array.from(e.target.files || [])); e.target.value = ""; }} />
      <div className="fh-panel-c">
        <img src={LOGO} alt="" />
        <span><b>Editar con Funny</b>{nombre && <small>{nombre}</small>}</span>
        {msgs.length > 0 && !activo && <button type="button" className="fh-x" onClick={otra} title="Empezar otra conversación" aria-label="Empezar otra conversación"><Plus className="h-[18px] w-[18px]" /></button>}
        <button type="button" className="fh-x" onClick={onClose} aria-label="Cerrar"><X className="h-[18px] w-[18px]" /></button>
      </div>
      <div className="fh-panel-m">
        {cargando ? <Loader2 className="m-auto h-5 w-5 animate-spin" /> : !msgs.length && !activo ? (
          <div className="fh-hola">
            <b>¿Qué cambio en esta campaña?</b>
            <div className="fh-chips">{sugerenciasSecuencia(correos, personas).map((s) => <button key={s} type="button" className="fh-chip" onClick={() => void enviar(s)}>{s}</button>)}</div>
          </div>
        ) : msgs.map((m) => m.role === "user" ? (
          <Fragment key={m.id}>
            {!!m.attachment?.imagenes?.length && <CapturasMsg imagenes={m.attachment.imagenes} />}
            {m.content && <div className="yo">{m.content}</div>}
          </Fragment>
        ) : (
          <div key={m.id} className="el">
            {m.content?.trim() && <RevelaFunny activo={nueva === m.id} onFin={() => setNueva(null)}><ChatbotMarkdown>{m.content}</ChatbotMarkdown></RevelaFunny>}
            {(m.cards || []).map((c, i) => {
              if (c.type === "permiso") return <PermisoCard key={i} card={c} busy={decidiendo || activo} viejo={m.id !== ultimo} onDecide={(d) => void permiso(m, d)} />;
              if (c.type === "cambio" || c.type === "pendiente") return <CambioCard key={c.change_id} card={c} estado={estados[c.change_id]} onAccion={actuar} enlace={!!c.campaign_id && c.campaign_id !== campaignId} />;
              if (c.type === "csv") return <CsvCardView key={i} card={c} />;
              if (c.type === "action" && acciones[c.action_id]) return <ActionCardView key={c.action_id} action={acciones[c.action_id]} card={c} busy={decidiendo} onDecide={decidir} />;
              return null;
            })}
          </div>
        ))}
        {activo && <MiniPantalla pasos={pasos} va={va} pensando={pensando} compacta alEmpezar={msgs[msgs.length - 1]?.attachment?.imagenes?.length ? "Mirando tu captura…" : undefined} />}
        <div ref={fin} />
      </div>
      <div className={nCaps || voz.listening ? "fh-caja con" : "fh-caja"}>
        {voz.listening && <DictadoVivo oyendo={voz.oyendo} onParar={voz.stop} />}
        <MiniCapturas caps={capt.caps} preparando={capt.preparando} onQuitar={capt.quitar} />
        <button type="button" className="fh-x" onClick={() => imagen.current?.click()} aria-label="Adjuntar una captura" title="Adjuntar una captura"><ImagePlus className="h-[18px] w-[18px]" /></button>
        <textarea ref={caja} rows={1} value={texto} maxLength={4000} placeholder={nCaps ? "¿Qué hago con esto?" : "Dile a Funny qué quieres…"} aria-label="Mensaje para Funny" onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void enviar(); } }} />
        {voz.supported && !voz.listening && <button type="button" className="fh-x" onClick={voz.toggle} aria-label="Dictar" title="Dictar"><Mic className="h-[18px] w-[18px]" /></button>}
        <button type="button" className="fh-manda" onClick={() => void enviar()} disabled={activo || subiendo || !!capt.preparando || (!texto.trim() && !voz.oyendo && !nCaps)} aria-label="Enviar">{activo || subiendo ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowUp className="h-[18px] w-[18px]" strokeWidth={2.6} />}</button>
      </div>
    </aside>
  );
}
