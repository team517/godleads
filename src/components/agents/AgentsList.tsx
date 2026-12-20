import { useEffect, useState, type KeyboardEvent } from "react";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  curvaActividad, filtrarAgentes, type AgentCard, type AgentKind, type AgentStatus, type BuiltinAgent,
} from "@/lib/agents-view";
import { AgentTile, BUILTIN_ICON, Chip, FUNNY_ICON, Glyph, GRAD, P, ReplyDemo, StatusChip } from "./AgentParts";

/* Lista de «Agentes IA» con el diseño (paginas/Agentes.html, vista «list»): cabecera, el bloque
   «Nuevo» con el vídeo del agente, buscar/filtrar, las tarjetas de tus agentes y la de crear uno.
   Debajo, los agentes que ya trabajan dentro de Funnyleads (buscador, entregabilidad…). */

export interface AgentsListProps {
  cards: AgentCard[];
  loading: boolean;
  /** Cifras reales para el bloque de arriba. */
  stats: { sent30: number; pending: number };
  builtins: BuiltinAgent[];
  onOpen: (c: AgentCard) => void;
  onEdit: (c: AgentCard) => void;
  onToggle: (c: AgentCard) => void;
  onDelete: (c: AgentCard) => void;
  onCreate: () => void;
  onOpenLog: () => void;
  onBuiltin: (b: BuiltinAgent) => void;
}

const KIND_LABEL: Record<AgentKind | "all", string> = { all: "Todos los tipos", reply: "Agentes de respuestas", assistant: "Asistentes del Unibox" };
const STATUS_LABEL: Record<AgentStatus | "all", string> = { all: "Todos los estados", active: "Activos", paused: "En pausa", draft: "Sin etiquetas" };

const typeOf = (c: AgentCard) => (c.kind === "reply" ? `Agente de respuestas · ${c.tags[0] || "Borradores"}` : "Asistente del Unibox");
const colorOf = (c: AgentCard) => (c.kind === "reply" ? "#1D33FD" : "#D001FB");
const gradOf = (c: AgentCard) => (c.kind === "reply" ? GRAD.reply : GRAD.assistant);
const fmt = (n: number) => n.toLocaleString("es-ES");

function Spark({ card, height = 60, bordered = true }: { card: AgentCard; height?: number; bordered?: boolean }) {
  const { line, vacia } = curvaActividad(card.series, 240, 60, 4);
  return (
    <svg viewBox="0 0 240 60" preserveAspectRatio="none" role="img"
      aria-label={vacia ? "Sin actividad en los últimos 14 días" : "Actividad de los últimos 14 días"}
      style={{ width: "100%", height, display: "block", ...(bordered ? { borderTop: "1px dashed var(--dk-l-e6e6ef)", borderBottom: "1px dashed var(--dk-l-e6e6ef)" } : {}) }}>
      <path d={line} fill="none" stroke={vacia ? "#D4D4DC" : colorOf(card)} strokeWidth="2.2" strokeLinejoin="round" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

function CardMenu({ card, onEdit, onToggle, onDelete }: { card: AgentCard; onEdit: () => void; onToggle: () => void; onDelete: () => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="ag-dots" aria-label={`Opciones de ${card.name}`} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
          <Glyph d={P.dots} size={20} sw={3} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44" onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
        <DropdownMenuItem onClick={onEdit}><Glyph d={P.pen} size={15} className="mr-2" /> Configurar</DropdownMenuItem>
        {card.kind === "reply" && (
          <DropdownMenuItem onClick={onToggle}>
            <Glyph d={card.status === "active" ? P.pause : P.play} size={15} className="mr-2" />
            {card.status === "active" ? "Pausar" : "Activar"}
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem onClick={onDelete} className="text-destructive focus:text-destructive"><Glyph d={P.trash} size={15} className="mr-2" /> Eliminar</DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function FilterMenu<T extends string>({ icon, value, labels, onChange }: { icon: string; value: T; labels: Record<T, string>; onChange: (v: T) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="ag-ghost flat">
          <Glyph d={icon} size={16} />{labels[value]}<Glyph d={P.chevDown} size={15} />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56">
        {(Object.keys(labels) as T[]).map((k) => (
          <DropdownMenuItem key={k} onClick={() => onChange(k)} className="justify-between">
            {labels[k]}{k === value && <Glyph d={P.check} size={14} sw={2.4} />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const onEnter = (fn: () => void) => (e: KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); fn(); } };

export function AgentsList(props: AgentsListProps) {
  const { cards, loading, stats, builtins, onOpen, onEdit, onToggle, onDelete, onCreate, onOpenLog, onBuiltin } = props;
  const [q, setQ] = useState("");
  const [kind, setKind] = useState<AgentKind | "all">("all");
  const [status, setStatus] = useState<AgentStatus | "all">("all");
  const [view, setView] = useState<"grid" | "list">(() => { try { return (localStorage.getItem("agents:view") as "grid" | "list") || "grid"; } catch { return "grid"; } });
  useEffect(() => { try { localStorage.setItem("agents:view", view); } catch { /* sin almacenamiento */ } }, [view]);

  const shown = filtrarAgentes(cards, { q, kind, status });
  const filtering = !!q.trim() || kind !== "all" || status !== "all";
  const menu = (c: AgentCard) => <CardMenu card={c} onEdit={() => onEdit(c)} onToggle={() => onToggle(c)} onDelete={() => onDelete(c)} />;

  return (
    <div className="ag-view ag-pad">
      {/* Cabecera */}
      <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 28, fontWeight: 700, letterSpacing: "-.02em" }}>Agentes IA</h1>
          <div style={{ fontSize: 15, color: "var(--dk-f-71717a)", marginTop: 2 }}>Agentes que responden, buscan y agendan por ti</div>
        </div>
        <span style={{ marginLeft: "auto", display: "flex", gap: 10, flexWrap: "wrap" }}>
          <button type="button" className="ag-ghost" onClick={onOpenLog}><Glyph d={P.log} size={16} />Registro</button>
          <button type="button" className="ag-btn" onClick={onCreate}><Glyph d={P.plus} size={17} sw={2.4} />Crear agente</button>
        </span>
      </div>

      {/* Bloque «Nuevo» + vídeo */}
      <div style={{ display: "flex", gap: 18, marginTop: 22, flexWrap: "wrap", alignItems: "stretch" }}>
        <div className="ag-box" style={{ flex: "1 1 420px", minWidth: 0, borderRadius: 22, padding: 24, display: "flex", flexDirection: "column", justifyContent: "center" }}>
          <Chip style={{ alignSelf: "flex-start" }}><Glyph d={P.sparkle} size={13} />Nuevo</Chip>
          <div style={{ fontSize: 24, fontWeight: 700, letterSpacing: "-.02em", marginTop: 12, lineHeight: 1.2 }}>Tu agente contesta en segundos, con tu tono y tus precios</div>
          <div style={{ fontSize: 15, color: "var(--dk-f-52525b)", marginTop: 8, lineHeight: 1.5 }}>Clasifica cada respuesta, contesta las dudas, gestiona objeciones y propone hora en tu Calendly. Tú apruebas lo importante.</div>
          <div style={{ display: "flex", gap: 18, marginTop: 16, fontSize: 14, flexWrap: "wrap" }}>
            <span><b style={{ fontSize: 20 }}>24/7</b> <span style={{ color: "var(--dk-f-71717a)" }}>activo</span></span>
            <span title="Respuestas que tus agentes han enviado en los últimos 30 días"><b style={{ fontSize: 20 }}>{fmt(stats.sent30)}</b> <span style={{ color: "var(--dk-f-71717a)" }}>{stats.sent30 === 1 ? "respuesta enviada" : "respuestas enviadas"} · 30 días</span></span>
            <span title="Borradores que esperan tu aprobación en el Unibox"><b style={{ fontSize: 20 }}>{fmt(stats.pending)}</b> <span style={{ color: "var(--dk-f-71717a)" }}>por revisar</span></span>
          </div>
        </div>
        <div style={{ flex: "1 1 420px", minWidth: 0 }}><ReplyDemo /></div>
      </div>

      {/* Buscar y filtrar */}
      <div style={{ display: "flex", gap: 10, marginTop: 24, flexWrap: "wrap", alignItems: "center" }}>
        <label style={{ flex: "0 1 280px", minWidth: 200, display: "flex", alignItems: "center", gap: 8, background: "var(--dk-b-ffffff)", border: "1px solid var(--dk-l-e4e4e7)", borderRadius: 12, padding: "10px 12px", color: "var(--dk-f-71717a)", fontSize: 15 }} className="ag-search">
          <Glyph d={P.search} size={16} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar agentes" aria-label="Buscar agentes"
            style={{ border: 0, outline: "none", background: "transparent", font: "inherit", color: "var(--dk-f-18181b)", width: "100%", padding: 0 }} />
        </label>
        <FilterMenu icon={P.types} value={kind} labels={KIND_LABEL} onChange={setKind} />
        <FilterMenu icon={P.filter} value={status} labels={STATUS_LABEL} onChange={setStatus} />
        <span className="ag-hide-m" style={{ marginLeft: "auto", display: "flex", background: "var(--dk-b-f1f1f5)", borderRadius: 12, padding: 3 }}>
          {([["list", P.list, "Ver en lista"], ["grid", P.grid, "Ver en tarjetas"]] as const).map(([v, d, label]) => (
            <button key={v} type="button" title={label} aria-label={label} aria-pressed={view === v} onClick={() => setView(v)}
              style={{ width: 36, height: 32, border: 0, borderRadius: 9, display: "flex", alignItems: "center", justifyContent: "center", cursor: "pointer", color: view === v ? "var(--dk-f-18181b)" : "var(--dk-f-71717a)", background: view === v ? "var(--dk-b-ffffff)" : "transparent", boxShadow: view === v ? "0 1px 3px var(--dk-s-00000014)" : "none" }}>
              <Glyph d={d} size={16} />
            </button>
          ))}
        </span>
      </div>

      {/* Tus agentes */}
      {loading ? (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(280px, 100%), 1fr))", gap: 16, marginTop: 18 }}>
          {[0, 1, 2].map((i) => <div key={i} className="ag-skel" style={{ height: 274 }} />)}
        </div>
      ) : shown.length === 0 && filtering ? (
        <div style={{ marginTop: 18, border: "2px dashed var(--dk-l-e6e6ef)", borderRadius: 22, padding: "48px 20px", textAlign: "center", fontSize: 15, color: "var(--dk-f-71717a)" }}>
          Ningún agente coincide con la búsqueda.
        </div>
      ) : view === "grid" ? (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(280px, 100%), 1fr))", gap: 16, marginTop: 18 }}>
          {shown.map((c) => (
            <div key={c.id} role="button" tabIndex={0} className="ag-card" onClick={() => onOpen(c)} onKeyDown={onEnter(() => onOpen(c))} aria-label={`Abrir ${c.name}`} title={c.description}>
              <span style={{ display: "flex", alignItems: "center", gap: 8, width: "100%" }}>
                <AgentTile bg={gradOf(c)} />
                <span style={{ marginLeft: "auto" }}><StatusChip status={c.status} /></span>
                {menu(c)}
              </span>
              <b style={{ fontSize: 17.5, marginTop: 14, display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.name}</b>
              <span style={{ fontSize: 14, color: "var(--dk-f-71717a)" }}>{typeOf(c)}</span>
              <span style={{ fontSize: 12, letterSpacing: ".06em", fontWeight: 700, color: "var(--dk-f-3f3f46)", marginTop: 16 }}>
                {c.kind === "reply" ? "RESPUESTAS · 14 DÍAS" : "ETIQUETAS DE BUZÓN"}
              </span>
              {c.kind === "reply" ? (
                <span style={{ marginTop: 8 }}><Spark card={c} /></span>
              ) : (
                <span style={{ marginTop: 8, height: 60, borderTop: "1px dashed var(--dk-l-e6e6ef)", borderBottom: "1px dashed var(--dk-l-e6e6ef)", display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", overflow: "hidden" }}>
                  {c.tags.map((t) => <Chip key={t} bg="var(--dk-b-f4f4f7)" fg="var(--dk-f-3f3f46)">{t}</Chip>)}
                </span>
              )}
              <span style={{ display: "flex", marginTop: 14, width: "100%" }}>
                <span style={{ flex: 1 }}><b style={{ fontSize: 20 }}>{fmt(c.metricA.value)}</b> <span style={{ fontSize: 13.5, color: "var(--dk-f-71717a)" }}>{c.kind === "reply" ? "Enviadas" : c.metricA.label}</span></span>
                <span style={{ flex: 1, borderLeft: "1px solid var(--dk-l-ececf2)", paddingLeft: 14 }}><b style={{ fontSize: 20 }}>{fmt(c.metricB.value)}</b> <span style={{ fontSize: 13.5, color: "var(--dk-f-71717a)" }}>{c.kind === "reply" ? "Por revisar" : c.metricB.label}</span></span>
              </span>
            </div>
          ))}
          {!filtering && (
            <button type="button" className="ag-card" onClick={onCreate} style={{ border: "2px dashed var(--dk-l-d6d3f5)", background: "var(--dk-b-fbfaff)", alignItems: "center", justifyContent: "center", minHeight: 260, gap: 10, color: "var(--dk-f-6a1bfd)" }}>
              <span style={{ width: 52, height: 52, borderRadius: 16, background: "linear-gradient(135deg, var(--dk-b-1d33fd), var(--dk-b-6a1bfd))", color: "var(--dk-f-ffffff)", display: "flex", alignItems: "center", justifyContent: "center" }}><Glyph d={P.plus} size={24} sw={2.4} /></span>
              <b style={{ fontSize: 16 }}>Crear agente</b>
              <span style={{ fontSize: 13.5, color: "var(--dk-f-71717a)" }}>En 3 minutos, sin código</span>
            </button>
          )}
        </div>
      ) : (
        <div className="ag-box" style={{ marginTop: 18, padding: 0, borderRadius: 22, overflow: "hidden" }}>
          {shown.length === 0 && (
            <div style={{ padding: "36px 20px", textAlign: "center", fontSize: 15, color: "var(--dk-f-71717a)" }}>
              Aún no tienes agentes. <button type="button" onClick={onCreate} style={{ border: 0, background: "none", color: "var(--dk-f-1d33fd)", fontWeight: 700, cursor: "pointer", font: "inherit" }}>Crea el primero</button>
            </div>
          )}
          {shown.map((c, i) => (
            <div key={c.id} role="button" tabIndex={0} onClick={() => onOpen(c)} onKeyDown={onEnter(() => onOpen(c))}
              style={{ display: "flex", alignItems: "center", gap: 14, padding: "14px 18px", borderTop: i ? "1px solid var(--dk-l-f0f0f5)" : 0, cursor: "pointer", flexWrap: "wrap" }}>
              <AgentTile bg={gradOf(c)} size={36} radius={11} inner={20} />
              <span style={{ flex: "1 1 200px", minWidth: 0 }}>
                <b style={{ display: "block", fontSize: 15.5 }}>{c.name}</b>
                <span style={{ fontSize: 13.5, color: "var(--dk-f-71717a)" }}>{typeOf(c)}</span>
              </span>
              <StatusChip status={c.status} />
              <span className="ag-hide-m" style={{ width: 160 }}>{c.kind === "reply" ? <Spark card={c} height={36} bordered={false} /> : null}</span>
              <span style={{ width: 110, fontSize: 13.5, color: "var(--dk-f-71717a)" }}><b style={{ display: "block", fontSize: 17, color: "var(--dk-f-18181b)" }}>{fmt(c.metricA.value)}</b>{c.kind === "reply" ? "Enviadas" : c.metricA.label}</span>
              <span style={{ width: 100, fontSize: 13.5, color: "var(--dk-f-71717a)" }}><b style={{ display: "block", fontSize: 17, color: "var(--dk-f-18181b)" }}>{fmt(c.metricB.value)}</b>{c.kind === "reply" ? "Por revisar" : c.metricB.label}</span>
              {menu(c)}
            </div>
          ))}
        </div>
      )}

      {/* Agentes que ya trabajan dentro de Funnyleads */}
      {builtins.length > 0 && (
        <section style={{ marginTop: 34 }} aria-labelledby="ag-builtin-title">
          <div id="ag-builtin-title" style={{ fontSize: 18, fontWeight: 700, letterSpacing: "-.01em" }}>Agentes de Funnyleads</div>
          <div style={{ fontSize: 15, color: "var(--dk-f-71717a)", marginTop: 2 }}>Ya trabajan dentro de tu cuenta. Ábrelos para ponerlos a tu gusto.</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(240px, 100%), 1fr))", gap: 14, marginTop: 14 }}>
            {builtins.map((b) => {
              const go = () => { if (!b.soon) onBuiltin(b); };
              return (
                <div key={b.key} role={b.soon ? undefined : "button"} tabIndex={b.soon ? undefined : 0} aria-disabled={b.soon || undefined}
                  className={`ag-card${b.soon ? " soon" : ""}`} onClick={go} onKeyDown={b.soon ? undefined : onEnter(go)} style={{ padding: 18, gap: 4 }}>
                  <span style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", marginBottom: 10 }}>
                    {b.key === "funny"
                      ? <img src={FUNNY_ICON} alt="" style={{ width: 42, height: 42, borderRadius: 13 }} />
                      : <AgentTile bg={GRAD[b.key === "web" ? "web" : b.key]} icon={BUILTIN_ICON[b.key]} />}
                    <span style={{ marginLeft: "auto" }}>
                      {b.soon
                        ? <Chip bg="var(--dk-b-f1f1f5)" fg="var(--dk-f-71717a)">Próximamente</Chip>
                        : b.key === "funny" ? <StatusChip status="active" label="Siempre activo" /> : null}
                    </span>
                  </span>
                  <b style={{ fontSize: 16.5 }}>{b.name}</b>
                  <span style={{ fontSize: 14, color: "var(--dk-f-71717a)", lineHeight: 1.45 }}>{b.desc}</span>
                  {!b.soon && (
                    <span style={{ marginTop: "auto", paddingTop: 12, display: "inline-flex", alignItems: "center", gap: 6, fontSize: 14, fontWeight: 700, color: "var(--dk-f-1d33fd)" }}>
                      {b.chat ? "Hablar con Funny" : "Abrir"}<Glyph d={P.arrowRight} size={14} sw={2.2} />
                    </span>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}

export default AgentsList;
