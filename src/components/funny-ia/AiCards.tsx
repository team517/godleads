import { useState } from "react";
import { Link } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { FlLineChart } from "@/components/fl/FlLineChart";
import { LAUNCH_TERMS, writeLaunchTerms } from "@/lib/launch-terms";
import { nEs, pctEs, type AiCard } from "@/lib/funny-ai";
import type { ActionCard, ActionKind } from "../../../supabase/functions/_shared/funny-ai-rules";

/* Tarjetas de Funny IA (18-12-2026): la acción que propone la IA (con «Aplicar» / «Descartar», o ya
   aplicada sola con «Acceso total») y las métricas que ha consultado. */

const ico = (d: string, size = 18) => (
  <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>
);
export const ICONOS = {
  campana: "M3 11l18-8-8 18-2-8z",
  secuencia: "M4 6h16M4 12h10M4 18h7",
  opciones: "M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M14 4v4M8 10v4M16 16v4",
  leads: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8",
  pausa: "M8 5v14M16 5v14",
  lanzar: "M5 12h14M13 6l6 6-6 6",
  grafica: "M3 3v18h18M8 17V10M13 17V6M18 17v-4",
  check: "M5 12l5 5 9-10",
};

const KIND: Record<ActionKind, { d: string; bg: string; fg: string }> = {
  create_campaign: { d: ICONOS.campana, bg: "#EEF0FF", fg: "#1D33FD" },
  update_sequence: { d: ICONOS.secuencia, bg: "#F3E8FF", fg: "#6A1BFD" },
  update_settings: { d: ICONOS.opciones, bg: "#F4F4F5", fg: "#3F3F46" },
  add_leads: { d: ICONOS.leads, bg: "#E7F6EE", fg: "#0C7A4B" },
  pause_campaign: { d: ICONOS.pausa, bg: "#FFF4E5", fg: "#B45309" },
  launch_campaign: { d: ICONOS.lanzar, bg: "#EEF0FF", fg: "#1D33FD" },
};

const STATUS: Record<ActionCard["status"], { label: string; bg: string; fg: string }> = {
  pending: { label: "Pendiente de confirmar", bg: "#FFF4E5", fg: "#B45309" },
  applied: { label: "Aplicado", bg: "#E7F6EE", fg: "#0C7A4B" },
  rejected: { label: "Descartado", bg: "#F4F4F5", fg: "#71717A" },
  failed: { label: "No se pudo aplicar", bg: "#FDECEF", fg: "#BE123C" },
};

export function ActionCardView({ action, detail, onDecide, busy }: {
  action: ActionCard; detail: string[];
  onDecide: (id: string, accept: boolean, acceptTerms?: boolean) => Promise<void>;
  busy: boolean;
}) {
  const k = KIND[action.kind];
  const st = STATUS[action.status];
  const isLaunch = action.kind === "launch_campaign";
  const [terms, setTerms] = useState<boolean[]>(LAUNCH_TERMS.map(() => false));
  const steps = "steps" in action.payload ? action.payload.steps : null;
  const campaignId = (action.result?.campaign_id as string | undefined) || ("campaign_id" in action.payload ? action.payload.campaign_id : undefined);
  const pending = action.status === "pending";

  return (
    <div className="fia-card fia-rise" data-testid="fia-action" data-status={action.status}>
      <div className="fia-card-h">
        <span className="fia-card-ico" style={{ background: k.bg, color: k.fg }}>{ico(k.d)}</span>
        <div style={{ minWidth: 0 }}>
          <div className="fia-card-t">{action.title}</div>
          {action.auto && action.status !== "pending" && <div className="fia-card-s">Aplicado solo · Acceso total</div>}
        </div>
        <span className="fia-pill" style={{ background: st.bg, color: st.fg }}>{st.label}</span>
      </div>
      {detail.length > 0 && <ul className="fia-detail">{detail.map((d) => <li key={d}>{d}</li>)}</ul>}
      {action.status === "failed" && action.error && <p style={{ margin: "0 16px 12px 64px", fontSize: 14, color: "#BE123C" }}>{action.error}</p>}
      {steps && steps.length > 0 && (
        <details className="fia-steps">
          <summary>Ver los {steps.length} {steps.length === 1 ? "correo" : "correos"}</summary>
          {steps.map((s, i) => (
            <div key={i} className="fia-step">
              <div className="fia-step-h"><span>Correo {i + 1}</span><span>{i === 0 ? "Al empezar" : `${s.delay_days} ${s.delay_days === 1 ? "día" : "días"} después`}</span></div>
              <div className="fia-step-subj">{i === 0 ? s.subject : <span style={{ color: "#71717A", fontWeight: 500 }}>En el mismo hilo (Re: …)</span>}</div>
              <div className="fia-step-body">{s.body}</div>
            </div>
          ))}
        </details>
      )}
      {pending && isLaunch && (
        <div className="fia-terms">
          <b style={{ fontSize: 14 }}>Antes de lanzar</b>
          {LAUNCH_TERMS.map((t, i) => (
            <label key={i}>
              <input type="checkbox" checked={terms[i]} onChange={(e) => setTerms((p) => p.map((x, j) => (j === i ? e.target.checked : x)))} />
              <span>{t}</span>
            </label>
          ))}
        </div>
      )}
      {(pending || (action.status === "applied" && campaignId)) && (
        <div className="fia-card-f">
          {pending ? (
            <>
              <button type="button" className="fia-btn" disabled={busy || (isLaunch && !terms.every(Boolean))}
                onClick={() => {
                  if (isLaunch && campaignId) writeLaunchTerms(campaignId, terms);
                  void onDecide(action.id, true, isLaunch ? true : undefined);
                }}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : ico(ICONOS.check, 16)}{isLaunch ? "Lanzar campaña" : "Aplicar"}
              </button>
              <button type="button" className="fia-ghost" disabled={busy} onClick={() => void onDecide(action.id, false)}>Descartar</button>
              <span style={{ fontSize: 13, color: "#71717A", marginLeft: "auto" }}>{isLaunch ? "Empieza a enviar en su horario." : "Puedes cambiarlo después en la campaña."}</span>
            </>
          ) : (
            <Link to="/campaigns" state={{ abrir: campaignId }} className="fia-ghost">Abrir campaña</Link>
          )}
        </div>
      )}
    </div>
  );
}

export function MetricsCardView({ card }: { card: Extract<AiCard, { type: "metrics" }> }) {
  const t = card.totales;
  const filas = card.campanas.filter((c) => c.enviados > 0 || c.estado === "active").slice(0, 8);
  const serie = (card.serie || []).map((p) => ({ ...p, label: new Date(`${p.dia}T12:00:00`).toLocaleDateString("es-ES", { day: "numeric", month: "short" }) }));
  return (
    <div className="fia-card fia-rise" data-testid="fia-metrics">
      <div className="fia-card-h">
        <span className="fia-card-ico" style={{ background: "#EEF0FF", color: "#1D33FD" }}>{ico(ICONOS.grafica)}</span>
        <div>
          <div className="fia-card-t">{card.campaign_id && card.campanas[0] ? card.campanas[0].nombre : "Tus campañas"}</div>
          <div className="fia-card-s">Datos reales, ahora mismo</div>
        </div>
      </div>
      <div className="fia-kpis">
        <div className="fia-kpi"><b>{nEs(t.enviados)}</b><span>Enviados</span></div>
        <div className="fia-kpi"><b>{nEs(t.contactados)}</b><span>Contactados</span></div>
        <div className="fia-kpi"><b>{nEs(t.respuestas)}</b><span>Respuestas</span></div>
        <div className="fia-kpi"><b>{pctEs(t.tasa_respuesta)}</b><span>Tasa de respuesta</span></div>
        <div className="fia-kpi"><b style={{ color: t.tasa_rebote > 3 ? "#BE123C" : undefined }}>{pctEs(t.tasa_rebote)}</b><span>Rebote</span></div>
      </div>
      {serie.length > 1 && (
        <div style={{ padding: "14px 16px", borderTop: "1px solid #ECECEE" }}>
          <FlLineChart data={serie} dataKey="envios" color="#1D33FD" label="Envíos por día" total={nEs(serie.reduce((s, p) => s + p.envios, 0))} fill height={130} />
        </div>
      )}
      {!card.campaign_id && filas.length > 0 && (
        <div style={{ overflowX: "auto" }}>
          <table className="fia-mt">
            <thead><tr><th>Campaña</th><th className="n">Enviados</th><th className="n">Respuestas</th><th className="n">Tasa</th><th className="n">Rebote</th></tr></thead>
            <tbody>
              {filas.map((c) => (
                <tr key={c.id}>
                  <td style={{ maxWidth: 260, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    <Link to="/campaigns" state={{ abrir: c.id }} style={{ color: "#18181B", fontWeight: 600 }}>{c.nombre}</Link>
                  </td>
                  <td className="n">{nEs(c.enviados)}</td><td className="n">{nEs(c.respuestas)}</td>
                  <td className="n">{pctEs(c.tasa_respuesta)}</td>
                  <td className="n" style={{ color: c.tasa_rebote > 3 ? "#BE123C" : undefined }}>{pctEs(c.tasa_rebote)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
