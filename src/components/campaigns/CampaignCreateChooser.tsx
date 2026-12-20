import { useEffect, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { ChevronRight, Loader2 } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useSubscription } from "@/contexts/SubscriptionContext";
import { canUseLinkedIn } from "@/lib/linkedin";
import { openChatbot } from "@/lib/chatbot-events";
import "./campaigns-design.css";

/* «¿Qué quieres crear?» y el modal «¿Cómo quieres crear tu campaña?» (diseño Crear / CrearModal,
   18-12-2026). Cada tarjeta abre el flujo que ya existe: Cold email y Reactivar leads crean una
   campaña de email (a mano o escrita por Funny), LinkedIn y Email + LinkedIn van a /linkedin (sólo
   si el plan lo incluye), Seguimiento de propuestas a /seguimiento y Agente de IA a /ai-prompts. */

export type CreateMode = "manual" | "ai";
export type CreateKind = "cold" | "reactivar";

const FUNNY_ICON = "/brand/funny-icono-app.webp";
/** Quién ve «Seguimiento» (igual que el menú lateral: AppSidebar → path === "/seguimiento"). */

const MAIL = "M3 6h18v12H3zM3 7l9 6 9-6";
const DOC = "M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5";
const CAL = "M4 5h16v15H4zM4 10h16M9 3v4M15 3v4";
const SPARK = "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z";

type Node = "mail" | "li" | "doc" | "cal" | "ai";

function FlowIcon({ n }: { n: Node }) {
  if (n === "li") return <span className="fc-flow-ic" style={{ background: "var(--dk-b-0a66c2)", color: "var(--dk-f-ffffff)", fontSize: 12, fontWeight: 700 }}>in</span>;
  const look: Record<Exclude<Node, "li">, { bg: string; fg: string; d: string; w?: number }> = {
    mail: { bg: "var(--dk-b-eef0ff)", fg: "var(--dk-f-1d33fd)", d: MAIL },
    doc: { bg: "var(--dk-b-fff4e5)", fg: "var(--dk-f-b45309)", d: DOC },
    cal: { bg: "var(--dk-b-e7f6ee)", fg: "var(--dk-f-0c7a4b)", d: CAL },
    ai: { bg: "linear-gradient(135deg, #03E4FF, #1D33FD 55%, #D001FB)", fg: "var(--dk-f-ffffff)", d: SPARK, w: 2.2 },
  };
  const l = look[n];
  return (
    <span className="fc-flow-ic" style={{ background: l.bg, color: l.fg }}>
      <svg viewBox="0 0 24 24" width={n === "ai" ? 13 : 14} height={n === "ai" ? 13 : 14} fill="none" stroke="currentColor" strokeWidth={l.w ?? 2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={l.d} /></svg>
    </span>
  );
}

function Flow({ nodes, reco }: { nodes: Node[]; reco?: boolean }) {
  return (
    <span className="fc-flow">
      <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
        {nodes.map((n, i) => (
          <span key={i} style={{ display: "contents" }}>
            {i > 0 && <span className="fc-flow-line" />}
            <FlowIcon n={n} />
          </span>
        ))}
      </span>
      {reco && <span className="fc-reco-badge">Recomendado</span>}
    </span>
  );
}

type Card = { id: string; title: string; text: string; ideal: string; time: string; nodes: Node[]; reco?: boolean; onPick: () => void };

function TypeCard({ c }: { c: Card }) {
  return (
    <button type="button" className={c.reco ? "fc-type reco" : "fc-type"} onClick={c.onPick} data-kind={c.id}>
      <span className="fc-type-in">
        <Flow nodes={c.nodes} reco={c.reco} />
        <span style={{ display: "block", fontSize: 19, fontWeight: 600, letterSpacing: "-.01em", marginTop: 16 }}>{c.title}</span>
        <span style={{ display: "block", fontSize: 15, color: "var(--dk-f-52525b)", lineHeight: 1.45, marginTop: 4 }}>{c.text}</span>
        <span style={{ display: "flex", alignItems: "center", gap: 8, marginTop: "auto", paddingTop: 16, fontSize: 13.5, color: "var(--dk-f-3f3f46)" }}>
          <span style={{ color: "var(--dk-f-71717a)" }}>Ideal para</span> {c.ideal}<span style={{ marginLeft: "auto", color: "var(--dk-f-71717a)" }}>{c.time}</span>
        </span>
      </span>
    </button>
  );
}

function Group({ title, first, children }: { title: string; first?: boolean; children: ReactNode }) {
  return (
    <>
      <div style={{ fontSize: 17, color: "var(--dk-f-27272a)", margin: first ? "38px 0 14px" : "34px 0 14px" }}>{title}</div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(300px, 100%), 1fr))", gap: 16 }}>{children}</div>
    </>
  );
}

const KIND_LABEL: Record<CreateKind, string> = { cold: "Cold email", reactivar: "Reactivar leads" };

/** El modal: nombre de la campaña y cómo se escribe (a mano o con Funny). */
export function CreateModeModal({ kind, creating, onClose, onCreate }: {
  kind: CreateKind;
  creating: boolean;
  onClose: () => void;
  onCreate: (mode: CreateMode, name: string) => void;
}) {
  const [name, setName] = useState(kind === "reactivar" ? "Reactivación · " : "");
  const nameRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const el = nameRef.current;
    if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); }
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !creating) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [creating, onClose]);
  const ok = name.trim().length > 0 && !creating;
  const pick = (mode: CreateMode) => { if (ok) onCreate(mode, name.trim()); else nameRef.current?.focus(); };

  return (
    <div className="fc-overlay fc-root" onMouseDown={(e) => { if (e.target === e.currentTarget && !creating) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-labelledby="fc-create-title" className="fc-modal">
        <button type="button" aria-label="Cerrar" onClick={onClose} disabled={creating}
          style={{ position: "absolute", right: 18, top: 16, border: 0, background: "transparent", color: "var(--dk-f-52525b)", fontSize: 22, lineHeight: 1, cursor: "pointer" }}>×</button>
        <div id="fc-create-title" style={{ fontSize: 23, fontWeight: 600, letterSpacing: "-.01em" }}>¿Cómo quieres crear tu campaña?</div>
        <div style={{ display: "flex", alignItems: "baseline", gap: 6, fontSize: 16, color: "var(--dk-f-52525b)", marginTop: 6, flexWrap: "wrap" }}>
          <span style={{ whiteSpace: "nowrap" }}>{KIND_LABEL[kind]} ·</span>
          <input
            ref={nameRef}
            value={name}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") pick("manual"); }}
            placeholder="Nombre de la campaña"
            aria-label="Nombre de la campaña"
            maxLength={120}
            style={{ flex: "1 1 220px", minWidth: 0, border: 0, borderBottom: "1px dashed var(--dk-l-c9cbf5)", outline: "none", font: "inherit", fontSize: 16, color: "var(--dk-f-18181b)", background: "transparent", padding: "0 0 2px" }}
          />
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(240px, 100%), 1fr))", gap: 14, marginTop: 20 }}>
          <button type="button" className="fc-mode" onClick={() => pick("manual")} disabled={creating}>
            <span style={{ width: 40, height: 40, borderRadius: 11, background: "var(--dk-b-f4f4f5)", display: "flex", alignItems: "center", justifyContent: "center" }}>
              {creating ? <Loader2 className="h-[18px] w-[18px] animate-spin" /> : (
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#18181B" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 20l4-1 11-11-3-3L5 16zM14 6l3 3" /></svg>
              )}
            </span>
            <span style={{ display: "block", fontSize: 17, fontWeight: 600, marginTop: 12 }}>Escribir manualmente</span>
            <span style={{ display: "block", fontSize: 14.5, color: "var(--dk-f-52525b)", marginTop: 4, lineHeight: 1.45 }}>Empiezas con los pasos vacíos y escribes cada mensaje.</span>
          </button>
          <button type="button" className="fc-mode reco" onClick={() => pick("ai")} disabled={creating}>
            <span>
              <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <img src={FUNNY_ICON} alt="" style={{ width: 40, height: 40, display: "block", borderRadius: 11 }} />
                <span className="fc-reco-badge">Recomendado</span>
              </span>
              <span style={{ display: "block", fontSize: 17, fontWeight: 600, marginTop: 12 }}>Que Funny la escriba</span>
              <span style={{ display: "block", fontSize: 14.5, color: "var(--dk-f-52525b)", marginTop: 4, lineHeight: 1.45 }}>Cuéntale tu cliente ideal y tu oferta y escribe la secuencia por ti, lista para probar versiones A/B.</span>
            </span>
          </button>
        </div>
      </div>
    </div>
  );
}

export default function CampaignCreateChooser({ creating, onCreate, onBack }: {
  creating: boolean;
  /** Crea la campaña de email y la abre (en la Secuencia; con «ai», con el asistente de IA abierto). */
  onCreate: (mode: CreateMode, name: string, kind: CreateKind) => void;
  /** Volver a la lista (sólo si hay campañas). */
  onBack?: () => void;
}) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { tier } = useSubscription();
  const liOn = canUseLinkedIn(user?.email, tier);
  const segOn = !!user; // Seguimiento es para todos desde el 19-12-2026
  const [objective, setObjective] = useState("");
  const [modal, setModal] = useState<CreateKind | null>(null);

  const recommend = () => {
    const goal = objective.trim();
    openChatbot(goal
      ? `Quiero crear una campaña. Mi objetivo: ${goal}. ¿Qué tipo de campaña me recomiendas (cold email, LinkedIn, email + LinkedIn, seguimiento, reactivar leads o agente de IA) y por qué?`
      : "Quiero crear una campaña. ¿Qué tipo me recomiendas (cold email, LinkedIn, email + LinkedIn, seguimiento, reactivar leads o agente de IA)?");
  };

  const captacion: Card[] = [
    { id: "cold", title: "Cold email", text: "Secuencia de emails en varios pasos para llegar a tu cliente ideal.", ideal: "volumen", time: "5 min", nodes: ["mail", "mail", "mail"], onPick: () => setModal("cold") },
    ...(liOn ? [
      { id: "linkedin", title: "LinkedIn", text: "Visita el perfil, invita con nota y envía mensajes si acepta.", ideal: "decisores", time: "5 min", nodes: ["li", "li", "li"] as Node[], onPick: () => navigate("/linkedin?v=plantillas") },
      { id: "multicanal", title: "Email + LinkedIn", text: "Si no responde al email, conecta por LinkedIn. Más puntos de contacto.", ideal: "más respuestas", time: "8 min", nodes: ["mail", "li", "mail"] as Node[], reco: true, onPick: () => navigate("/linkedin?v=plantillas") },
    ] : []),
  ];
  const cierre: Card[] = [
    ...(segOn ? [{ id: "seguimiento", title: "Seguimiento de propuestas", text: "Recordatorios automáticos hasta que el cliente responda a tu propuesta.", ideal: "cerrar ventas", time: "3 min", nodes: ["doc", "mail", "li", "cal"] as Node[], onPick: () => navigate("/seguimiento") }] : []),
    { id: "reactivar", title: "Reactivar leads", text: "Vuelve a escribir a quien dijo “ahora no” o dejó de responder.", ideal: "leads dormidos", time: "3 min", nodes: ["mail", "mail"], onPick: () => setModal("reactivar") },
    { id: "agente", title: "Agente de IA", text: "Describe tu objetivo: busca leads, escribe, responde y agenda por ti.", ideal: "ir en automático", time: "2 min", nodes: liOn ? ["ai", "mail", "li", "cal"] : ["ai", "mail", "cal"], onPick: () => navigate("/ai-prompts") },
  ];

  return (
    <div className="fc-root fc-view fc-bleed fc-crear">
      {onBack && (
        <div className="fc-crumb" style={{ marginBottom: 18 }}>
          <button type="button" className="fc-crumb-link" onClick={onBack}>Campañas</button>
          <ChevronRight className="h-3.5 w-3.5" aria-hidden />
          <span style={{ color: "var(--dk-f-18181b)", fontWeight: 600 }}>Nueva campaña</span>
        </div>
      )}
      <div style={{ display: "flex", gap: 32, alignItems: "flex-end", flexWrap: "wrap" }}>
        <div style={{ flex: "1 1 360px" }}>
          <h1 style={{ margin: 0, fontSize: 40, fontWeight: 700, letterSpacing: "-.02em", lineHeight: 1.15 }}>¿Qué quieres crear?</h1>
          <div style={{ fontSize: 17, color: "var(--dk-f-52525b)", marginTop: 8, lineHeight: 1.45 }}>Elige un tipo de campaña o cuéntale tu objetivo a Funny y te recomienda la mejor.</div>
        </div>
        <form
          onSubmit={(e) => { e.preventDefault(); recommend(); }}
          style={{ flex: "1 1 420px", display: "flex", gap: 14, alignItems: "center", background: "var(--dk-b-ffffff)", border: "1px solid var(--dk-l-e4e4e7)", borderRadius: 18, padding: "12px 12px 12px 14px", boxShadow: "0 6px 20px var(--dk-s-1d33fd14)" }}
        >
          <img src={FUNNY_ICON} alt="Funny, el asistente" style={{ width: 48, height: 48, display: "block", flex: "none", borderRadius: 13 }} />
          <label style={{ flex: 1, minWidth: 0 }}>
            <span style={{ display: "block", fontSize: 13, fontWeight: 600, color: "var(--dk-f-1d33fd)" }}>Funny te ayuda a elegir</span>
            <input
              value={objective}
              onChange={(e) => setObjective(e.target.value)}
              placeholder="Quiero reuniones con CEOs de SaaS en España…"
              aria-label="Cuéntale tu objetivo a Funny"
              style={{ display: "block", width: "100%", fontSize: 15, color: "var(--dk-f-18181b)", marginTop: 2, border: 0, outline: "none", padding: 0, background: "transparent", font: "inherit", textOverflow: "ellipsis" }}
            />
          </label>
          <button type="submit" style={{ border: 0, background: "var(--dk-b-18181b)", color: "var(--dk-i-ffffff)", borderRadius: 11, padding: "10px 14px", fontSize: 14, fontWeight: 600, flex: "none", cursor: "pointer" }}>Recomendar</button>
        </form>
      </div>

      <Group title="Captación" first>{captacion.map((c) => <TypeCard key={c.id} c={c} />)}</Group>
      <Group title="Seguimiento y cierre">{cierre.map((c) => <TypeCard key={c.id} c={c} />)}</Group>

      {modal && (
        <CreateModeModal
          kind={modal}
          creating={creating}
          onClose={() => setModal(null)}
          onCreate={(mode, name) => onCreate(mode, name, modal)}
        />
      )}
    </div>
  );
}
