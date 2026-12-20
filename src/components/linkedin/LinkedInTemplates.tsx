// LinkedIn (18-12-2026): «¿Cómo quieres empezar?» (diseño LinkedInPlantillas). Las plantillas son los
// flujos reales del motor (FLOW_TEMPLATES) y los flujos guardados del usuario; la miniatura se dibuja
// con los pasos de verdad.
import { useMemo, useState } from "react";
import { FLOW_TEMPLATES, type FlowTemplate } from "@/lib/linkedin";
import { SAVED_PREFIX, savedToTemplate, type SavedFlow } from "@/lib/saved-flows";
import { BackBtn, CHIP, Ico, IC, LiImg } from "./design";
import { buildGraph, flowDays, miniGraph, NODE_META, TPL_CATS, templateView, type TplCat } from "./workflow-graph";

export const SCRATCH_FLOW = "desde-cero";

function MiniPreview({ t }: { t: FlowTemplate }) {
  const { nodes, ed } = useMemo(() => miniGraph(buildGraph(t.steps, { withdrawDays: 21 })), [t]);
  return (
    <>
      <svg width="100%" height="150" style={{ position: "absolute", inset: 0 }} aria-hidden="true"><path d={ed} fill="none" stroke="#B9B2EE" strokeWidth="2" /></svg>
      {nodes.map(({ x, y, n }, i) => {
        const m = NODE_META[n.t];
        return (
          <span key={i} className="lkd-tp-mn" style={{ left: x, top: y, background: m.img ? "var(--dk-b-ffffff)" : m.bg, borderRadius: n.t === "cond" || n.t === "wait" ? "50%" : 10 }}>
            {m.img ? <img src={m.img} alt="" style={{ width: 18, height: 18, borderRadius: 4, objectFit: "contain" }} /> : <Ico d={m.d} size={15} sw={2} />}
          </span>
        );
      })}
    </>
  );
}

export function LinkedInTemplates({ onBack, backLabel = "LinkedIn", onUse, saved, onRemoveSaved, title = "¿Cómo quieres empezar?", subtitle }: {
  onBack: () => void; backLabel?: string;
  onUse: (flowId: string) => void;
  saved: SavedFlow[] | null;
  onRemoveSaved?: (flowId: string) => void;
  title?: string; subtitle?: string;
}) {
  const [cat, setCat] = useState<TplCat | "all">("all");
  const savedT = useMemo(() => (saved || []).map(savedToTemplate), [saved]);
  const all = useMemo(() => [...FLOW_TEMPLATES, ...savedT], [savedT]);
  const cats = TPL_CATS.filter(([k]) => k === "all" || all.some((t) => templateView(t).cat === k));
  const list = all.filter((t) => cat === "all" || templateView(t).cat === cat);

  return (
    <div className="lkd-view lkd-pad" style={{ padding: "24px 36px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <BackBtn label={backLabel} onClick={onBack} />
        <div>
          <h1 style={{ margin: 0, fontSize: 26, fontWeight: 700, letterSpacing: "-.02em" }}>{title}</h1>
          <div style={{ fontSize: 15, color: "var(--dk-f-71717a)" }}>{subtitle || "Elige un workflow ya probado o créalo desde cero"}</div>
        </div>
      </div>
      <div style={{ display: "flex", gap: 8, marginTop: 18, flexWrap: "wrap" }} role="tablist" aria-label="Categorías de plantillas">
        {cats.map(([k, t]) => <button key={k} type="button" role="tab" aria-selected={cat === k} className={`lkd-cat${cat === k ? " on" : ""}`} onClick={() => setCat(k)}>{t}</button>)}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(310px, 100%), 1fr))", gap: 16, marginTop: 16 }}>
        {cat === "all" && (
          <button type="button" className="lkd-tp-card" onClick={() => onUse(SCRATCH_FLOW)} style={{ border: "1.5px dashed var(--dk-l-c9c3f5)" }}>
            <div className="lkd-tp-prev" style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 14 }}>
              <span className="lkd-tp-mn" style={{ position: "static", width: 44, height: 44, borderRadius: 14 }}><LiImg size={26} radius={5} /></span>
              <span style={{ width: 40, borderTop: "2px dashed var(--dk-l-b9b2ee)" }} />
              <span style={{ width: 44, height: 44, borderRadius: "50%", border: "2px dashed var(--dk-l-a9a3e6)", color: "var(--dk-f-6a1bfd)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 24, fontWeight: 700, background: "var(--dk-b-ffffff)", boxSizing: "border-box" }}>+</span>
              <span className="lkd-tp-go">Empezar →</span>
            </div>
            <div style={{ padding: "16px 18px 18px" }}>
              <b style={{ fontSize: 17 }}>Desde cero</b>
              <div style={{ fontSize: 14, color: "var(--dk-f-52525b)", marginTop: 6, lineHeight: 1.45 }}>Un lienzo en blanco: añade visitas, invitaciones, mensajes y emails a tu manera.</div>
              <div style={{ fontSize: 13, color: "var(--dk-f-71717a)", marginTop: 12 }}>Lienzo en blanco</div>
            </div>
          </button>
        )}
        {list.map((t) => {
          const v = templateView(t);
          const days = flowDays(t.steps);
          const isSaved = t.id.startsWith(SAVED_PREFIX);
          return (
            <div key={t.id} role="button" tabIndex={0} className="lkd-tp-card" onClick={() => onUse(t.id)}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onUse(t.id); } }} aria-label={`Usar plantilla ${v.name}`}>
              <div className="lkd-tp-prev">
                <MiniPreview t={t} />
                <span className="lkd-tp-go">Usar plantilla →</span>
                {isSaved && onRemoveSaved && (
                  <button type="button" className="lkd-tp-del" aria-label={`Borrar la plantilla ${v.name}`} title="Borrar plantilla guardada"
                    onClick={(e) => { e.stopPropagation(); onRemoveSaved(t.id); }}><Ico d={IC.trash} size={15} /></button>
                )}
              </div>
              <div style={{ padding: "16px 18px 18px" }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <b style={{ fontSize: 17 }}>{v.name}</b>
                  {v.tag && <span className="lkd-chip" style={CHIP[v.tone]}>{v.tag}</span>}
                </div>
                <div style={{ fontSize: 14, color: "var(--dk-f-52525b)", marginTop: 6, lineHeight: 1.45 }}>{v.desc}</div>
                <div style={{ display: "flex", gap: 12, fontSize: 13, color: "var(--dk-f-71717a)", marginTop: 12 }}>
                  <span>{t.steps.length} {t.steps.length === 1 ? "paso" : "pasos"} · {days === 1 ? "1 día" : `${days} días`}</span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
