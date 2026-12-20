// LinkedIn (18-12-2026): el editor de workflow del diseño (LinkedInWorkflow / LinkedInMultiWF /
// LinkedInMensaje): lienzo con puntos, nodos, ramas Sí/No, zoom y panel lateral del paso elegido.
// Por debajo sigue siendo la secuencia lineal del motor (pasos con esperas); ver workflow-graph.ts.
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { INVITE_NOTE_MAX, STEP_META, type LiStep, type StepKind } from "@/lib/linkedin";
import { buildGraph, curve, flowDays, GEO, NEG, NODE_META, type NodeType, type WfNode } from "./workflow-graph";
import { Ico, IC } from "./design";
import { LI_VARS, previewSegments, toDisplay, toStore } from "./variables";

const MESSAGE_MAX = 8000;
const dias = (n: number) => (n === 1 ? "1 día" : `${n} días`);

function Tile({ t, badge = 36, icon = 18, imgSize = 32 }: { t: NodeType; badge?: number; icon?: number; imgSize?: number }) {
  const m = NODE_META[t];
  return m.img
    ? <img src={m.img} alt="" style={{ width: imgSize, height: imgSize, borderRadius: 8, objectFit: "contain" }} />
    : <span className="lkd-wf-badge" style={{ background: m.bg, width: badge, height: badge }}><Ico d={m.d} size={icon} sw={2} /></span>;
}

const CANVAS_H = 650;
const ADD: { kind: StepKind; t: NodeType; label: string }[] = [
  { kind: "visit", t: "visit", label: "Visitar perfil" },
  { kind: "follow", t: "follow", label: "Seguir perfil" },
  { kind: "invite", t: "invite", label: "Invitación" },
  { kind: "message", t: "msg", label: "Mensaje" },
  { kind: "email", t: "email", label: "Email" },
];

export function WorkflowCanvas({ steps, onChange, locked, withdrawDays, onWithdrawDays, title, leadsSub, onChangeTemplate, tools }: {
  steps: LiStep[]; onChange: (s: LiStep[]) => void; locked: boolean;
  withdrawDays: number; onWithdrawDays: (n: number) => void;
  /** Nombre que sale arriba a la izquierda (plantilla o campaña). */
  title: string;
  /** Texto bajo «Nuevo lead» (p. ej. «300 leads»). */
  leadsSub?: string;
  onChangeTemplate?: () => void;
  /** Botones extra en la barra de arriba (guardar como plantilla…). */
  tools?: ReactNode;
}) {
  const graph = useMemo(() => buildGraph(steps, { withdrawDays, leadsSub }), [steps, withdrawDays, leadsSub]);
  const [sel, setSel] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [varOpen, setVarOpen] = useState(false);
  const [varQ, setVarQ] = useState("");
  const [zoomSet, setZoomSet] = useState<number | null>(null);
  const [width, setWidth] = useState(1100);
  const wrapRef = useRef<HTMLDivElement>(null);
  const taRef = useRef<HTMLTextAreaElement>(null);
  const [caret, setCaret] = useState<number | null>(null);

  useEffect(() => {
    const el = wrapRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Si el nodo elegido desaparece (se quita la espera o el paso), se cierra el panel.
  useEffect(() => { if (sel && !graph.nodes.some((n) => n.id === sel)) setSel(null); }, [graph, sel]);

  const { nodes, edges } = graph;
  const rows = nodes.map((n) => n.row), minR = Math.min(0, ...rows), maxR = Math.max(0, ...rows), maxC = Math.max(0, ...nodes.map((n) => n.col));
  const y0 = 70 + (-minR) * GEO.cy;
  const P0 = (n: WfNode) => ({ x: GEO.x0 + n.col * GEO.cx, y: y0 + n.row * GEO.cy });
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const eGeo = (a?: WfNode, b?: WfNode) => { if (!a || !b) return null; const p = P0(a), q = P0(b); return { x1: p.x + GEO.w / 2 + GEO.t / 2, y1: p.y + GEO.t / 2, x2: q.x + GEO.w / 2 - GEO.t / 2, y2: q.y + GEO.t / 2 }; };
  const geo = edges.map((e) => ({ e, g: eGeo(byId.get(e[0]), byId.get(e[1])) }));
  const edD = geo.filter(({ e }) => !NEG.includes(e[2] || "")).map(({ g }) => (g ? curve(g.x1, g.y1, g.x2, g.y2) : "")).join(" ");
  const edDash = geo.filter(({ e }) => NEG.includes(e[2] || "")).map(({ g }) => (g ? curve(g.x1, g.y1, g.x2, g.y2) : "")).join(" ");
  const elbls = geo.filter(({ e, g }) => e[2] && g).map(({ e, g }) => ({ x: (g!.x1 + g!.x2) / 2, y: (g!.y1 + g!.y2) / 2, t: e[2]!, neg: NEG.includes(e[2]!) }));

  const tailNode = byId.get(graph.tail)!;
  const tp = P0(tailNode), tcx = tp.x + GEO.w / 2 + GEO.t / 2;
  const plus = locked ? null : { x: tcx + 34, y: tp.y + GEO.t / 2 - 13 - (graph.tailYes ? 46 : 0) };
  const plusD = plus ? curve(tcx, tp.y + GEO.t / 2, plus.x, plus.y + 13) : "";

  const cw = GEO.x0 + maxC * GEO.cx + GEO.w + 110, chh = y0 + maxR * GEO.cy + 150;
  const node = sel ? byId.get(sel) || null : null;
  // El panel del paso se pone encima del lienzo (como en el diseño): el zoom no cambia al abrirlo.
  const avail = Math.max(320, width - 20);
  const fit = Math.min(1, avail / cw, (CANVAS_H - 40) / chh);
  const zoom = Math.max(0.4, Math.min(1.4, zoomSet ?? fit));

  const hasInvite = steps.some((s) => s.kind === "invite");
  const hasFollow = steps.some((s) => s.kind === "follow");
  const set = (i: number, patch: Partial<LiStep>) => onChange(steps.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const add = (kind: StepKind) => {
    const i = steps.length;
    onChange([...steps, { step_order: i, kind, delay_days: i ? (kind === "message" ? 2 : kind === "email" ? 3 : 1) : 0, body: "", subject: "" }]);
    setAddOpen(false);
    setSel(`p${i}`);
  };
  const remove = (i: number) => { onChange(steps.filter((_, j) => j !== i).map((s, k) => ({ ...s, step_order: k }))); setSel(null); };
  const move = (i: number, d: -1 | 1) => {
    const j = i + d;
    if (j < 0 || j >= steps.length) return;
    const next = [...steps];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next.map((s, k) => ({ ...s, step_order: k })));
    setSel(`p${j}`);
  };
  const pick = (id: string) => { setSel(id); setAddOpen(false); setVarOpen(false); };

  // ── panel ──
  const stepIdx = node?.step;
  const step = stepIdx !== undefined ? steps[stepIdx] : undefined;
  const isText = !!step && (node!.t === "invite" || node!.t === "msg" || node!.t === "email" || node!.t === "whatsapp");
  const display = step ? toDisplay(step.body) : "";
  const insertVar = (label: string) => {
    if (stepIdx === undefined || !step) return;
    const token = `{${label}}`;
    const pos = caret ?? display.length;
    const nextDisplay = display.slice(0, pos) + token + display.slice(pos);
    set(stepIdx, { body: toStore(nextDisplay) });
    setVarOpen(false);
    const at = pos + token.length;
    requestAnimationFrame(() => { const el = taRef.current; if (el) { el.focus(); el.setSelectionRange(at, at); setCaret(at); } });
  };
  const max = step?.kind === "invite" ? INVITE_NOTE_MAX : MESSAGE_MAX;
  const over = !!step && (step.body.length > max);
  const stepNo = (i: number) => String(i + 1);
  const afterInvite = stepIdx !== undefined && stepIdx > 0 && steps[stepIdx - 1]?.kind === "invite";
  const waitFrom = stepIdx === 0 ? "desde que lanzas la campaña" : afterInvite ? "desde que acepta la invitación" : "desde el paso anterior";
  const q = varQ.trim().toLowerCase();
  const varItems = LI_VARS.filter((v) => !q || v.label.toLowerCase().includes(q));

  const kindLabel = (n: WfNode) => n.t === "wait" ? `Antes del paso ${stepNo(n.step!)} · Espera`
    : n.t === "cond" ? "Tras la invitación · Condición"
    : n.t === "end" ? "Si no acepta · Final"
    : n.t === "start" ? "Inicio"
    : `Paso ${stepNo(n.step!)} · ${NODE_META[n.t].kind}`;

  return (
    <div className="lkd-wf-wrap" ref={wrapRef} style={{ marginTop: 16 }}>
      <div className="lkd-wf-scroll" onClick={() => { setAddOpen(false); }}>
        <div style={{ position: "relative", width: cw * zoom, height: chh * zoom, marginTop: Math.max(0, (CANVAS_H - chh * zoom) / 2 - 10), overflow: "visible" }}>
        <div style={{ position: "absolute", left: 0, top: 0, width: cw, height: chh, transform: `scale(${zoom})`, transformOrigin: "0 0" }}>
          <svg width={cw} height={chh} style={{ position: "absolute", left: 0, top: 0, overflow: "visible" }} aria-hidden="true">
            <path d={edD} fill="none" stroke="#B9B2EE" strokeWidth="2" />
            <path d={edDash} fill="none" stroke="#D4D4DC" strokeWidth="2" strokeDasharray="6 6" />
            {plusD && <path d={plusD} fill="none" stroke="#D6D3F5" strokeWidth="1.5" strokeDasharray="4 5" />}
          </svg>
          {elbls.map((e, i) => (
            <span key={i} className="lkd-wf-elbl" style={{ left: e.x, top: e.y, background: e.neg ? "var(--dk-b-fdecec)" : "var(--dk-b-e7f6ee)", color: e.neg ? "var(--dk-f-b42318)" : "var(--dk-f-0c7a4b)" }}>{e.t}</span>
          ))}
          {nodes.map((n) => {
            const p = P0(n);
            const on = !!node && (node.id === n.id || (node.step !== undefined && node.step === n.step && node.t === n.t));
            return (
              <button key={n.id} type="button" className={`lkd-wf-node${n.t === "cond" || n.t === "wait" ? " round" : ""}${on ? " on" : ""}`}
                style={{ left: p.x, top: p.y }} aria-pressed={on} aria-label={`${n.label}${n.sub ? ` · ${n.sub}` : ""}`}
                onClick={(e) => { e.stopPropagation(); pick(n.id); }}>
                <span className="lkd-wf-tile"><Tile t={n.t} /></span>
                <span className="lkd-wf-lbl">{n.label}</span>
                {n.sub && <span className="lkd-wf-sub">{n.sub}</span>}
              </button>
            );
          })}
          {plus && (
            <button type="button" className="lkd-wf-plus" style={{ left: plus.x, top: plus.y }} aria-label="Añadir paso" aria-expanded={addOpen}
              onClick={(e) => { e.stopPropagation(); setAddOpen((o) => !o); setSel(null); }}>+</button>
          )}
          {plus && addOpen && (
            <div className="lkd-wf-menu" style={{ left: plus.x + 34, top: Math.max(8, plus.y - 60) }} onClick={(e) => e.stopPropagation()}>
              <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: ".05em", color: "var(--dk-f-71717a)", padding: "6px 8px" }}>AÑADIR PASO</div>
              {ADD.map((a) => {
                const off = (a.kind === "invite" && hasInvite) || (a.kind === "follow" && hasFollow);
                const m = NODE_META[a.t];
                return (
                  <button key={a.kind} type="button" className="lkd-wf-mi" disabled={off} title={off ? "Ya hay uno en la secuencia" : undefined} onClick={() => add(a.kind)}>
                    <span className="b" style={{ background: m.img ? "var(--dk-b-f4f4f8)" : m.bg }}>{m.img ? <img src={m.img} alt="" style={{ width: 18, height: 18, objectFit: "contain" }} /> : <Ico d={m.d} size={14} sw={2} />}</span>
                    {a.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>
        </div>
      </div>

      <div className="lkd-wf-tool" style={{ left: 14, top: 14, maxWidth: `calc(100% - ${node ? 610 : 250}px)`, overflow: "hidden" }}>
        <span style={{ padding: "0 6px", fontSize: 13.5, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          <b>{title}</b><span style={{ color: "var(--dk-f-71717a)" }}> · {steps.length} {steps.length === 1 ? "paso" : "pasos"} · {dias(flowDays(steps))}</span>
        </span>
        {onChangeTemplate && !locked && (
          <button type="button" className="lkd-wf-tb" onClick={onChangeTemplate}><Ico d={IC.swap} size={14} />Cambiar plantilla</button>
        )}
        {!node && tools}
      </div>
      <div className="lkd-wf-tool" style={{ right: node ? 394 : 14, top: 14 }}>
        <button type="button" className="lkd-wf-tb" onClick={() => setZoomSet(Math.max(0.4, zoom - 0.1))} aria-label="Alejar"><Ico d={IC.zoomOut} /></button>
        <span style={{ fontSize: 13, fontWeight: 700, minWidth: 40, textAlign: "center" }}>{Math.round(zoom * 100)}%</span>
        <button type="button" className="lkd-wf-tb" onClick={() => setZoomSet(Math.min(1.4, zoom + 0.1))} aria-label="Acercar"><Ico d={IC.zoomIn} /></button>
        <button type="button" className="lkd-wf-tb" onClick={() => setZoomSet(null)}>Ajustar</button>
      </div>
      {locked && !node && (
        <div style={{ position: "absolute", zIndex: 3, left: "50%", bottom: 18, transform: "translateX(-50%)", background: "var(--dk-b-ffffff)", border: "1px solid var(--dk-l-e4e4ef)", borderRadius: 999, padding: "9px 16px", fontSize: 13.5, color: "var(--dk-f-52525b)", boxShadow: "0 14px 34px var(--dk-s-1d33fd1a)", whiteSpace: "nowrap", maxWidth: "90%", overflow: "hidden", textOverflow: "ellipsis" }}>
          La campaña ya está en marcha: puedes cambiar textos y esperas, pero no añadir ni quitar pasos.
        </div>
      )}

      {node && (
        <div className="lkd-wf-panel" role="dialog" aria-label={node.label}>
          <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "16px 18px", borderBottom: "1px solid var(--dk-l-ececf2)" }}>
            <span className="lkd-wf-tile" style={{ width: 46, height: 46, borderRadius: 14, boxShadow: "none" }}><Tile t={node.t} badge={30} icon={15} imgSize={26} /></span>
            <span style={{ flex: 1, minWidth: 0 }}><b style={{ display: "block", fontSize: 16.5 }}>{node.label}</b><span style={{ fontSize: 13, color: "var(--dk-f-71717a)" }}>{kindLabel(node)}</span></span>
            <button type="button" className="lkd-wf-tb" onClick={() => { setSel(null); setVarOpen(false); }} aria-label="Cerrar"><Ico d={IC.close} size={18} /></button>
          </div>
          <div style={{ flex: 1, overflow: "auto", padding: "16px 18px", display: "flex", flexDirection: "column", gap: 14 }}>
            {isText && step && stepIdx !== undefined && (
              <>
                <div>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
                    <span style={{ fontSize: 13, fontWeight: 600, color: "var(--dk-f-52525b)" }}>{step.kind === "invite" ? "Nota de la invitación (opcional)" : step.kind === "email" ? "Asunto y cuerpo" : "Mensaje"}</span>
                    <span style={{ fontSize: 12.5, fontWeight: 700, color: over ? "var(--dk-f-dc2626)" : "var(--dk-f-71717a)" }}>{display.length} / {max === MESSAGE_MAX ? "8.000" : max}</span>
                  </div>
                  {step.kind === "email" && (
                    <input className="lkd-in" value={toDisplay(step.subject || "")} onChange={(e) => set(stepIdx, { subject: toStore(e.target.value).slice(0, 250) })} aria-label="Asunto"
                      placeholder={steps.slice(0, stepIdx).some((x) => x.kind === "email") ? "Asunto (vacío = responde en el mismo hilo)" : "Asunto del email"}
                      style={{ borderRadius: 11, padding: "9px 12px", fontSize: 14.5, marginTop: 6 }} />
                  )}
                  <textarea ref={taRef} className="lkd-ta" style={{ marginTop: 6, minHeight: 130, fontSize: 14.5, borderColor: over ? "var(--dk-l-dc2626)" : undefined }} value={display} aria-label={step.kind === "invite" ? "Nota de la invitación" : "Texto del mensaje"}
                    placeholder={step.kind === "invite" ? "Sin nota, LinkedIn deja enviar más invitaciones." : step.kind === "email" ? "Texto del email. Se añade la firma de tu buzón." : "Escribe el mensaje…"}
                    onChange={(e) => { set(stepIdx, { body: toStore(e.target.value) }); setCaret(e.target.selectionStart); }}
                    onSelect={(e) => setCaret((e.target as HTMLTextAreaElement).selectionStart)} />
                  <div style={{ position: "relative", display: "flex", gap: 6, marginTop: 8, alignItems: "center", flexWrap: "wrap" }}>
                    <button type="button" className={`lkd-add${varOpen ? " on-v" : ""}`} onClick={() => setVarOpen((o) => !o)} style={{ padding: "7px 11px", fontSize: 13.5 }} aria-expanded={varOpen}>
                      <Ico d={IC.braces} size={15} />Variables<Ico d={IC.chevron} size={13} />
                    </button>
                    {varOpen && (
                      <div className="lkd-vp">
                        <div style={{ padding: 10, borderBottom: "1px solid var(--dk-l-f0f0f5)" }}>
                          <div style={{ display: "flex", alignItems: "center", gap: 8, border: "1px solid var(--dk-l-e4e4ef)", borderRadius: 10, padding: "7px 10px", color: "var(--dk-f-71717a)" }}>
                            <Ico d={IC.search} size={15} />
                            <input value={varQ} onChange={(e) => setVarQ(e.target.value)} placeholder="Buscar variable" autoFocus aria-label="Buscar variable" style={{ border: 0, outline: "none", font: "inherit", fontSize: 14, flex: 1, minWidth: 0 }} />
                          </div>
                        </div>
                        <div style={{ maxHeight: 300, overflow: "auto", padding: "4px 0" }}>
                          {varItems.length ? <>
                            <div style={{ fontSize: 11.5, fontWeight: 800, letterSpacing: ".06em", color: "var(--dk-f-a1a1aa)", padding: "8px 12px 4px" }}>LEAD</div>
                            {varItems.map((v) => (
                              <button key={v.key} type="button" className="lkd-vp-i" onClick={() => insertVar(v.label)}>
                                <code>{`{${v.label}}`}</code><span style={{ fontSize: 13, color: "var(--dk-f-71717a)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{v.example}</span>
                              </button>
                            ))}
                          </> : <div style={{ padding: "10px 12px", fontSize: 13.5, color: "var(--dk-f-71717a)" }}>No hay ninguna variable con ese nombre.</div>}
                        </div>
                      </div>
                    )}
                  </div>
                  <div style={{ fontSize: 12.5, color: "var(--dk-f-71717a)", marginTop: 8 }}>Si a un lead le falta un dato, usamos un valor por defecto (p. ej. «tu equipo»).</div>
                </div>
                <div style={{ background: "var(--dk-b-f4f2ee)", borderRadius: 16, padding: 12 }}>
                  <div style={{ fontSize: 12, fontWeight: 700, color: "var(--dk-f-71717a)", marginBottom: 8 }}>ASÍ LO VERÁ {LI_VARS[0].example.toUpperCase()}</div>
                  <div style={{ background: "var(--dk-b-ffffff)", borderRadius: 12, padding: 12, fontSize: 14, lineHeight: 1.55, color: "var(--dk-f-27272a)", whiteSpace: "pre-line" }}>
                    {step.kind === "email" && (step.subject || "").trim() && <b style={{ display: "block", marginBottom: 6 }}>{previewSegments(toDisplay(step.subject || "")).map((g, i) => <span key={i} style={g.hl ? HL : undefined}>{g.t}</span>)}</b>}
                    {display.trim()
                      ? previewSegments(display).map((g, i) => <span key={i} style={g.hl ? HL : undefined}>{g.t}</span>)
                      : <span style={{ color: "var(--dk-f-a1a1aa)" }}>{step.kind === "invite" ? "Sin nota: solo la invitación." : "Mensaje vacío."}</span>}
                  </div>
                </div>
                <div className="lkd-row" style={{ padding: "12px 14px", fontSize: 14.5 }}>
                  <span style={{ flex: 1 }}>{step.kind === "invite" ? `Si no acepta en ${dias(withdrawDays)}, se retira la invitación` : "Solo se envía si todavía no ha respondido"}</span>
                  {step.kind === "invite"
                    ? <button type="button" className="lkd-wf-tb" style={{ color: "var(--dk-f-1d33fd)" }} onClick={() => pick("c")}>Cambiar</button>
                    : <span className="lkd-chip" style={{ background: "var(--dk-b-e7f6ee)", color: "var(--dk-f-0c7a4b)" }}>Siempre</span>}
                </div>
              </>
            )}

            {node.t === "wait" && stepIdx !== undefined && step && (
              <>
                <div className="lkd-row" style={{ flexDirection: "column", alignItems: "flex-start", gap: 10 }}>
                  <span style={{ fontWeight: 600 }}>Esperar</span>
                  <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <span className="lkd-stp">
                      <button type="button" aria-label="Un día menos" onClick={() => set(stepIdx, { delay_days: Math.max(0, step.delay_days - 1) })}>−</button>
                      <b>{step.delay_days}</b>
                      <button type="button" aria-label="Un día más" disabled={step.delay_days >= 60} onClick={() => set(stepIdx, { delay_days: Math.min(60, step.delay_days + 1) })}>+</button>
                    </span>días
                  </span>
                </div>
                <div style={{ fontSize: 14.5, color: "var(--dk-f-52525b)", lineHeight: 1.55, background: "var(--dk-b-f7f7fb)", borderRadius: 14, padding: 14 }}>
                  Cuenta {waitFrom}. Funny solo actúa en los días y horas de envío de la cuenta.
                </div>
              </>
            )}

            {node.t === "cond" && (
              <>
                <div>
                  <div style={{ fontSize: 13, fontWeight: 600, color: "var(--dk-f-52525b)", marginBottom: 8 }}>Comprobar si el lead…</div>
                  <div className="lkd-pick on" style={{ padding: "11px 14px" }}><span style={{ fontSize: 14.5, fontWeight: 600 }}>Acepta la invitación</span><span className="rd" /></div>
                </div>
                <div className="lkd-row" style={{ flexDirection: "column", alignItems: "flex-start", gap: 10 }}>
                  <span style={{ fontWeight: 600 }}>Esperar como máximo</span>
                  <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
                    <span className="lkd-stp">
                      <button type="button" aria-label="Un día menos" disabled={withdrawDays <= 7} onClick={() => onWithdrawDays(Math.max(7, withdrawDays - 1))}>−</button>
                      <b>{withdrawDays}</b>
                      <button type="button" aria-label="Un día más" disabled={withdrawDays >= 60} onClick={() => onWithdrawDays(Math.min(60, withdrawDays + 1))}>+</button>
                    </span>días
                  </span>
                </div>
                <div style={{ display: "flex", gap: 8, fontSize: 13.5, color: "var(--dk-f-52525b)", background: "var(--dk-b-f5f6ff)", borderRadius: 12, padding: "10px 12px" }}>
                  <Ico d={IC.cond} style={{ flex: "none", marginTop: 1 }} />Arriba sigue si acepta; abajo, si no: se retira la invitación{steps.some((s, j) => s.kind === "email" && j > steps.findIndex((x) => x.kind === "invite")) ? " y sigue por email" : ""}.
                </div>
              </>
            )}

            {(node.t === "start" || node.t === "end" || node.t === "visit" || node.t === "follow") && (
              <div style={{ fontSize: 14.5, color: "var(--dk-f-52525b)", lineHeight: 1.55, background: "var(--dk-b-f7f7fb)", borderRadius: 14, padding: 14 }}>
                {node.t === "start" ? "Aquí entran los leads de la campaña. Los añades o cambias en el paso «Leads»."
                  : node.t === "end" ? `Si no acepta en ${dias(withdrawDays)}, Funny retira la invitación para no acumular pendientes. Si la secuencia tiene emails, le siguen llegando.`
                  : node.t === "visit" ? "Funny visita su perfil para que te vea en «Quién ha visto tu perfil». No envía nada."
                  : STEP_META.follow.help}
              </div>
            )}

            {stepIdx !== undefined && step && node.t !== "wait" && step.delay_days === 0 && (
              // Sin espera delante (o la quitaste): se puede volver a poner desde aquí.
              <button type="button" className="lkd-add" onClick={() => set(stepIdx, { delay_days: 1 })} style={{ alignSelf: "flex-start", padding: "7px 11px", fontSize: 13.5 }}>
                <Ico d={IC.clock} size={15} />Añadir espera antes
              </button>
            )}
            {!locked && stepIdx !== undefined && node.t !== "wait" && (
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                <button type="button" className="lkd-add" disabled={stepIdx === 0} onClick={() => move(stepIdx, -1)} style={{ padding: "7px 11px", fontSize: 13.5 }}><Ico d={IC.left} size={15} />Mover antes</button>
                <button type="button" className="lkd-add" disabled={stepIdx === steps.length - 1} onClick={() => move(stepIdx, 1)} style={{ padding: "7px 11px", fontSize: 13.5 }}>Mover después<Ico d={IC.right} size={15} /></button>
              </div>
            )}
            {!locked && stepIdx !== undefined && node.t !== "wait" && (
              <button type="button" className="lkd-add" onClick={() => remove(stepIdx)} style={{ alignSelf: "flex-start", color: "var(--dk-f-dc2626)", borderColor: "var(--dk-l-f5d0d0)" }}><Ico d={IC.trash} size={15} />Eliminar paso</button>
            )}
            {node.t === "wait" && stepIdx !== undefined && (
              <button type="button" className="lkd-add" onClick={() => set(stepIdx, { delay_days: 0 })} style={{ alignSelf: "flex-start", color: "var(--dk-f-dc2626)", borderColor: "var(--dk-l-f5d0d0)" }}><Ico d={IC.trash} size={15} />Quitar espera</button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

const HL = { background: "var(--dk-b-f1eeff)", color: "var(--dk-f-6a1bfd)", borderRadius: 5, padding: "0 3px", fontWeight: 600 } as const;
