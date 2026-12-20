import { useMemo, useState } from "react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ReplyAgentLog } from "@/components/reply-agent/ReplyAgentLog";
import {
  DIAS_DETALLE, curvasComunes, fechaCorta, haceCuanto, lineaActividad, metricasAgente, serieDiaria,
  type AgentCard, type AgentLogRow, type FeedKind,
} from "@/lib/agents-view";
import { AgentTile, Glyph, GRAD, InfoTip, P, StatusChip } from "./AgentParts";

/* Detalle de un agente de respuestas con el diseño (paginas/Agentes.html, vista «detail»): cabecera
   con Pausar/Configurar, pestañas, seis cifras, la gráfica de 30 días y la actividad. Todo sale de
   auto_reply_log de ESTE agente; sin actividad se ve en cero, nunca con cifras de ejemplo. */

export type DetailTab = "resumen" | "conversaciones";
/** Pestañas que abren el asistente de configuración en su paso. */
const CONFIG_TABS = [["Configuración", 2], ["Conocimiento", 3], ["Integraciones", 4]] as const;

const FEED_LOOK: Record<FeedKind, { d: string; color: string }> = {
  sent: { d: P.reply, color: "var(--dk-f-1d33fd)" },
  draft: { d: P.pen, color: "var(--dk-f-6a1bfd)" },
  failed: { d: P.alert, color: "var(--dk-f-dc2626)" },
  discarded: { d: P.x, color: "var(--dk-f-71717a)" },
  skipped: { d: P.checkCircle, color: "var(--dk-f-a1a1aa)" },
};
const FEED_FILTERS: Record<"all" | "sent" | "draft" | "failed", string> = { all: "Todo", sent: "Enviadas", draft: "Borradores", failed: "Errores" };

export interface AgentDetailProps {
  card: AgentCard;
  logs: AgentLogRow[];
  loading?: boolean;
  pending: number;
  justCreated?: boolean;
  tab: DetailTab;
  onTab: (t: DetailTab) => void;
  onBack: () => void;
  onToggle: () => void;
  onConfigure: (step: number) => void;
  /** Para la gráfica y el «hace X»: se puede fijar en las vistas de ejemplo. */
  now?: Date;
}

const fmt = (n: number) => n.toLocaleString("es-ES");

export function AgentDetail({ card, logs, loading, pending, justCreated, tab, onTab, onBack, onToggle, onConfigure, now }: AgentDetailProps) {
  const ahora = useMemo(() => now || new Date(), [now]);
  const [feedFilter, setFeedFilter] = useState<keyof typeof FEED_FILTERS>("all");
  const m = metricasAgente(logs, pending);
  const auto = card.tags[0] === "Envío automático";

  const chart = useMemo(() => {
    const generadas = serieDiaria(logs.map((l) => l.created_at), ahora, DIAS_DETALLE);
    const enviadas = serieDiaria(logs.filter((l) => l.status === "sent").map((l) => l.created_at), ahora, DIAS_DETALLE);
    const [g, e] = curvasComunes([generadas, enviadas], 640, 150, 12);
    const day = (back: number) => { const d = new Date(ahora); d.setDate(d.getDate() - back); return fechaCorta(d); };
    return { g, e, ticks: [day(DIAS_DETALLE - 1), day(19), day(9), day(0)] };
  }, [logs, ahora]);

  const feed = logs
    .filter((l) => feedFilter === "all" || l.status === feedFilter)
    .slice(0, 8);

  const metrics: { k: string; color: string; v: string; sub?: string; tip: string }[] = [
    { k: "Enviadas", color: "#22C55E", v: fmt(m.enviadas), sub: `de ${fmt(m.total)} respuestas generadas`, tip: "Respuestas que han llegado al lead en los últimos 30 días." },
    { k: "Resueltas sin ti", color: "#03C8F0", v: m.sinTi === null ? "—" : `${m.sinTi}%`, sub: auto ? "envío automático" : "todo pasa por tu revisión", tip: "Parte de lo generado que salió sola, sin que la revisaras (envío automático)." },
    { k: "Generadas", color: "#1D33FD", v: fmt(m.total), sub: `${fmt(m.enviadas)} enviadas · ${fmt(m.borradores)} borradores`, tip: "Todo lo que el agente ha redactado en los últimos 30 días." },
    { k: "Necesitan revisión", color: "#F97316", v: fmt(m.pendientes), sub: "borradores en el Unibox", tip: "Borradores que esperan tu aprobación en el Unibox." },
    { k: "Descartadas", color: "#A855F7", v: fmt(m.descartadas), sub: "borradores que quitaste", tip: "Borradores que decidiste no enviar." },
    { k: "Errores", color: "#DC2626", v: fmt(m.fallidas), sub: `${fmt(m.omitidas)} omitidas`, tip: "Envíos que fallaron (rebote o buzón caído) y respuestas que el agente decidió no escribir." },
  ];

  return (
    <div className="ag-view ag-pad">
      {justCreated && (
        <div style={{ display: "flex", alignItems: "center", gap: 10, background: "var(--dk-b-e7f6ee)", color: "var(--dk-f-0b5d35)", borderRadius: 14, padding: "12px 16px", marginBottom: 16, fontSize: 15, fontWeight: 600 }} role="status">
          <Glyph d={P.check} size={18} sw={2.6} />
          {card.status === "active"
            ? "Tu agente está activo. Empezará a responder en tus campañas en unos minutos."
            : "Tu agente está guardado en pausa. Actívalo cuando quieras que empiece a responder."}
        </div>
      )}

      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <button type="button" className="ag-ghost" onClick={onBack} style={{ padding: "8px 12px" }}><Glyph d={P.chevLeft} size={16} />Agentes</button>
        <AgentTile bg={GRAD.reply} />
        <span style={{ minWidth: 0 }}>
          <b style={{ display: "block", fontSize: 21 }}>{card.name}</b>
          <span style={{ fontSize: 14, color: "var(--dk-f-71717a)" }}>Agente de respuestas · {auto ? "Envío automático" : "Borradores"}</span>
        </span>
        <StatusChip status={card.status} />
        <span style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
          <button type="button" className="ag-ghost" onClick={onToggle}>
            <Glyph d={card.status === "active" ? P.pause : P.play} size={15} sw={2.4} />{card.status === "active" ? "Pausar" : "Activar"}
          </button>
          <button type="button" className="ag-ghost" onClick={() => onConfigure(2)}><Glyph d={P.gear} size={16} />Configurar</button>
        </span>
      </div>

      <div role="tablist" style={{ display: "flex", gap: 22, marginTop: 18, boxShadow: "inset 0 -1px 0 var(--dk-s-ececf2)", overflowX: "auto", overflowY: "hidden", scrollbarWidth: "none" }}>
        <button type="button" role="tab" aria-selected={tab === "resumen"} className={`ag-tab${tab === "resumen" ? " on" : ""}`} onClick={() => onTab("resumen")}>Resumen</button>
        <button type="button" role="tab" aria-selected={tab === "conversaciones"} className={`ag-tab${tab === "conversaciones" ? " on" : ""}`} onClick={() => onTab("conversaciones")}>Conversaciones</button>
        {CONFIG_TABS.map(([label, step]) => (
          <button key={label} type="button" role="tab" aria-selected={false} className="ag-tab" onClick={() => onConfigure(step)}>{label}</button>
        ))}
      </div>

      {tab === "conversaciones" ? (
        <div style={{ marginTop: 20 }}><ReplyAgentLog ruleId={card.id} /></div>
      ) : (
        <div style={{ display: "flex", gap: 18, marginTop: 20, flexWrap: "wrap", alignItems: "flex-start" }}>
          <div style={{ flex: "1 1 600px", minWidth: 0 }}>
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(200px, 100%), 1fr))", gap: 12 }}>
              {metrics.map((x) => (
                <div key={x.k} className="ag-metric">
                  <div className="k"><i style={{ background: x.color }} />{x.k}<InfoTip text={x.tip} /></div>
                  <div className="v">{loading ? "·" : x.v}</div>
                  {x.sub && <div style={{ fontSize: 13.5, color: "var(--dk-f-71717a)", marginTop: 2 }}>{x.sub}</div>}
                </div>
              ))}
            </div>
            <div className="ag-box" style={{ padding: 22, marginTop: 12 }}>
              <div style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 10 }}>
                <span><b style={{ display: "block", fontSize: 19 }}>Rendimiento del agente</b><span style={{ fontSize: 14, color: "var(--dk-f-71717a)" }}>Actividad diaria en los últimos 30 días</span></span>
                <span style={{ marginLeft: "auto", fontSize: 14, fontWeight: 600, color: "var(--dk-f-3f3f46)", border: "1px solid var(--dk-l-e4e4e7)", borderRadius: 12, padding: "7px 12px" }}>Últimos 30 días</span>
              </div>
              <div style={{ display: "flex", gap: 20, marginTop: 16, fontSize: 14 }}>
                <span style={{ display: "flex", alignItems: "center", gap: 6 }}><i style={{ width: 9, height: 9, borderRadius: "50%", background: "var(--dk-b-22c55e)", display: "block" }} />Enviadas <b>{fmt(m.enviadas)}</b></span>
                <span style={{ display: "flex", alignItems: "center", gap: 6 }}><i style={{ width: 9, height: 9, borderRadius: "50%", background: "var(--dk-b-1d33fd)", display: "block" }} />Generadas <b>{fmt(m.total)}</b></span>
              </div>
              <svg viewBox="0 0 640 170" preserveAspectRatio="none" style={{ width: "100%", height: 190, display: "block", marginTop: 10 }} role="img" aria-label={`Actividad diaria: ${m.total} respuestas generadas y ${m.enviadas} enviadas en 30 días`}>
                <defs><linearGradient id={`agg-${card.id}`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#22C55E" stopOpacity=".22" /><stop offset="1" stopColor="#22C55E" stopOpacity="0" /></linearGradient></defs>
                <path d="M0 40H640M0 80H640M0 120H640" stroke="#EFEFF4" className="dk-grid" strokeDasharray="3 5" />
                <path d="M0 150H640" stroke="#E4E4EC" className="dk-grid" />
                <path d={chart.e.area} fill={`url(#agg-${card.id})`} />
                <path d={chart.e.line} fill="none" stroke="#22C55E" strokeWidth="2.4" vectorEffect="non-scaling-stroke" />
                <path d={chart.g.line} fill="none" stroke="#1D33FD" strokeWidth="2.2" vectorEffect="non-scaling-stroke" />
              </svg>
              <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, color: "var(--dk-f-71717a)", marginTop: 4 }}>
                {chart.ticks.map((t, i) => <span key={i}>{t}</span>)}
              </div>
            </div>
          </div>

          <div className="ag-box" style={{ flex: "1 1 340px", minWidth: 0, padding: 20 }}>
            <div style={{ display: "flex", alignItems: "center" }}>
              <b style={{ fontSize: 19 }}>Actividad</b>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button type="button" className="ag-ghost" style={{ marginLeft: "auto", padding: "6px 12px", fontSize: 14 }}>{FEED_FILTERS[feedFilter]}<Glyph d={P.chevDown} size={14} /></button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-40">
                  {(Object.keys(FEED_FILTERS) as (keyof typeof FEED_FILTERS)[]).map((k) => (
                    <DropdownMenuItem key={k} onClick={() => setFeedFilter(k)} className="justify-between">{FEED_FILTERS[k]}{k === feedFilter && <Glyph d={P.check} size={14} sw={2.4} />}</DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
            <div style={{ marginTop: 8 }}>
              {loading ? (
                [0, 1, 2, 3].map((i) => <div key={i} className="ag-skel" style={{ height: 22, borderRadius: 8, margin: "14px 4px" }} />)
              ) : feed.length === 0 ? (
                <div style={{ padding: "26px 6px", fontSize: 14, color: "var(--dk-f-71717a)", lineHeight: 1.5 }}>
                  {logs.length === 0
                    ? "Aún no hay actividad. Aquí verás cada respuesta que el agente prepare o envíe."
                    : "No hay actividad de este tipo en los últimos 30 días."}
                </div>
              ) : feed.map((l) => {
                const a = lineaActividad(l);
                const look = FEED_LOOK[a.kind];
                return (
                  <div key={l.id} className="ag-feed" title={l.error_message || undefined}>
                    <span style={{ color: look.color, display: "flex" }}><Glyph d={look.d} size={18} /></span>
                    <span style={{ flex: 1, minWidth: 0, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{a.text}</span>
                    <span style={{ fontSize: 12.5, color: "var(--dk-f-71717a)", whiteSpace: "nowrap" }}>{haceCuanto(l.created_at, ahora)}</span>
                  </div>
                );
              })}
              {!loading && logs.length > 0 && (
                <button type="button" onClick={() => onTab("conversaciones")} style={{ marginTop: 10, border: 0, background: "none", padding: 4, font: "inherit", fontSize: 14, fontWeight: 700, color: "var(--dk-f-1d33fd)", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 6 }}>
                  Ver todas las conversaciones<Glyph d={P.arrowRight} size={14} sw={2.2} />
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default AgentDetail;
