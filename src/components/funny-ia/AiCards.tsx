import { Fragment, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { FlLineChart } from "@/components/fl/FlLineChart";
import { LAUNCH_TERMS, writeLaunchTerms } from "@/lib/launch-terms";
import { nEs, palabras, pctEs, type AiCard, type ReplyGroup } from "@/lib/funny-ai";
import { llamarFunny } from "@/lib/funny-hace";
import { toast } from "sonner";
import { DescargaVivo, type Descarga } from "./LeadCards";
import { ico } from "./iconos";
import type { ActionCard, ActionKind, Paso } from "../../../supabase/functions/_shared/funny-ai-rules";

/* Tarjetas de Funny IA, calcadas del diseño «cuentas y funny ia» (18-12-2026): plan de campaña,
   correos («Email 1 · versión corta»), resumen de respuestas, búsqueda de leads, aprobaciones de
   Tareas y métricas. Todo con datos reales: nada se aplica sin «Aprobar» salvo con piloto automático. */

export { ico };

export const D = {
  sparkle: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z",
  people: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8",
  mail: "M3 6h18v12H3zM3 7l9 6 9-6",
  rocket: "M5 15c-1 1-1.5 4-1.5 4s3-.5 4-1.5M9 15l-3-3c1-3 4-8 12-9-1 8-6 11-9 12zM14 9h.01",
  check: "M5 12l5 5 9-10",
  refresh: "M20 11a8 8 0 0 0-14.9-3M4 5v4h4M4 13a8 8 0 0 0 14.9 3M20 19v-4h-4",
  edit: "M4 20h4L19 9l-4-4L4 16zM14 6l4 4",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-3.5-3.5",
  send: "M3 11l18-8-8 18-2-8z",
  clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2",
  sliders: "M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M14 4v4M8 10v4M16 16v4",
  pause: "M8 5v14M16 5v14",
  chart: "M3 3v18h18M8 17V10M13 17V6M18 17v-4",
  reply: "M9 14L4 9l5-5M4 9h10a6 6 0 0 1 6 6v5",
  globe: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18",
  bolt: "M13 2L4 14h7l-1 8 9-12h-7z",
  plus: "M12 5v14M5 12h14",
  copy: "M9 9h11v11H9zM5 15H4V4h11v1",
  down: "M12 4v11M7 11l5 5 5-5M5 20h14",
  move: "M4 8h13M13 4l4 4-4 4M20 16H7M11 12l-4 4 4 4",
  undo: "M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3",
};

const GRAD: Record<ActionKind, { bg: string; d: string }> = {
  create_campaign: { bg: "linear-gradient(135deg,#6A1BFD,#D001FB)", d: D.send },
  update_sequence: { bg: "linear-gradient(135deg,#1D33FD,#6A1BFD)", d: D.mail },
  update_settings: { bg: "linear-gradient(135deg,#52525B,#18181B)", d: D.sliders },
  add_leads: { bg: "linear-gradient(135deg,#03C8F0,#1D33FD)", d: D.people },
  pause_campaign: { bg: "linear-gradient(135deg,#F59E0B,#F97316)", d: D.pause },
  launch_campaign: { bg: "linear-gradient(135deg,#6A1BFD,#D001FB)", d: D.rocket },
  schedule_campaign: { bg: "linear-gradient(135deg,#0E96FE,#6A1BFD)", d: D.clock },
  download_leads: { bg: "linear-gradient(135deg,#03C8F0,#1D33FD)", d: D.down },
  list_to_campaign: { bg: "linear-gradient(135deg,#03C8F0,#1D33FD)", d: D.people },
  move_leads: { bg: "linear-gradient(135deg,#1D33FD,#6A1BFD)", d: D.move },
};
export const gradAccion = (k: ActionKind) => GRAD[k];

const TAG = {
  listo: { bg: "var(--dk-b-e7f6ee)", fg: "var(--dk-f-0c7a4b)" },
  aprobar: { bg: "var(--dk-b-fff4e5)", fg: "var(--dk-f-b45309)" },
  gris: { bg: "var(--dk-b-f4f4f7)", fg: "var(--dk-f-52525b)" },
  error: { bg: "var(--dk-b-fdecef)", fg: "var(--dk-f-be123c)" },
};
const Tag = ({ t, c, style }: { t: string; c: keyof typeof TAG; style?: React.CSSProperties }) => (
  <span className="fa-tag" style={{ background: TAG[c].bg, color: TAG[c].fg, ...style }}>{t}</span>
);

function estadoTag(a: ActionCard): { t: string; c: keyof typeof TAG } {
  if (a.status === "pending") return { t: "Por aprobar", c: "aprobar" };
  if (a.status === "rejected") return { t: "Rechazado", c: "gris" };
  if (a.status === "failed") return { t: "No se pudo", c: "error" };
  if (a.result?.deshecho !== undefined) return { t: "Deshecho", c: "gris" };
  return { t: a.auto ? "Hecho solo" : a.kind === "create_campaign" ? "Creada" : a.kind === "launch_campaign" ? "Lanzada" : a.kind === "schedule_campaign" ? "Programada" : "Hecho", c: "listo" };
}

/** {{first_name}} y {Nombre} resaltadas como en el diseño. */
export function conVariables(t: string): ReactNode {
  const parts = String(t || "").split(/(\{\{[^{}]{1,40}\}\}|\{[A-Za-zÁÉÍÓÚáéíóúñÑ_ ]{1,30}\})/g);
  return parts.map((p, i) => (/^\{/.test(p) ? <span key={i} className="fa-var">{p}</span> : <Fragment key={i}>{p}</Fragment>));
}

const cuando = (i: number, s: Paso) => (i === 0 ? "AL EMPEZAR" : `${s.delay_days} ${s.delay_days === 1 ? "DÍA" : "DÍAS"} DESPUÉS`);

export function Correos({ steps }: { steps: Paso[] }) {
  return (
    <>
      {steps.map((s, i) => (
        <div key={i} className="fa-mail">
          <div className="h">EMAIL {i + 1} · {cuando(i, s)}</div>
          <div style={{ fontWeight: 700, marginBottom: 8, whiteSpace: "normal" }}>
            Asunto: {i === 0 ? conVariables(s.subject) : <span style={{ color: "var(--dk-f-71717a)", fontWeight: 500 }}>en el mismo hilo (Re: …)</span>}
          </div>
          {conVariables(s.body)}
        </div>
      ))}
    </>
  );
}

type Decide = (id: string, accept: boolean, acceptTerms?: boolean) => Promise<void>;

export function ActionCardView({ action: deFuera, card, onDecide, busy, onAsk, muestra }: {
  action: ActionCard;
  card: Extract<AiCard, { type: "action" }>;
  onDecide: Decide; busy: boolean;
  onAsk?: (texto: string) => void;
  /** Sólo para las pantallas de ejemplo: una descarga inventada. */
  muestra?: Descarga;
}) {
  const [deshecha, setDeshecha] = useState<ActionCard | null>(null);
  const [vuelve, setVuelve] = useState(false);
  const action = deshecha || deFuera;
  const [verCorreos, setVerCorreos] = useState(false);
  const [terms, setTerms] = useState<boolean[]>(LAUNCH_TERMS.map(() => false));
  const p = action.payload;
  const pending = action.status === "pending";
  const tag = estadoTag(action);
  const campaignId = (action.result?.campaign_id as string | undefined) || ("campaign_id" in p ? p.campaign_id || undefined : undefined);
  const abrir = action.status === "applied" && campaignId ? <Link to="/campaigns" state={{ abrir: campaignId }} className="fa-b">Abrir campaña</Link> : null;
  const err = action.status === "failed" && action.error ? <div style={{ padding: "0 16px 12px", fontSize: 14, color: "var(--dk-f-be123c)" }}>{action.error}</div> : null;
  // Funciones (no componentes) para que React no vuelva a montar el botón en cada pintado.
  const btnOk = (children: ReactNode, onClick: () => void, disabled = false) => (
    <button type="button" className="fa-b p" disabled={busy || disabled} onClick={onClick}>
      {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : ico(D.check, 15, 3)}{children}
    </button>
  );
  const btnNo = <button type="button" className="fa-b" disabled={busy} onClick={() => void onDecide(action.id, false)}>Rechazar</button>;

  // «Email 1 · versión corta»: reescribir la secuencia.
  if (p.kind === "update_sequence") {
    const antes = card.previo?.[0];
    const ahora = p.steps[0] ? palabras(p.steps[0].body) : 0;
    return (
      <div className="fa-card" data-testid="fia-action" data-status={action.status}>
        <div className="fa-ch">
          <span style={{ color: "var(--dk-f-1d33fd)", display: "flex" }}>{ico(D.mail)}</span>
          <b style={{ fontSize: 15.5 }}>{p.steps.length === 1 ? "Email 1" : `${p.steps.length} emails`} · {action.title.replace(/^Reescribir la secuencia de /, "")}</b>
          <span style={{ marginLeft: "auto", fontSize: 13, color: "var(--dk-f-71717a)", whiteSpace: "nowrap" }}>
            {antes && antes !== ahora ? <><s>{antes}</s> → </> : null}<b style={{ color: "var(--dk-f-16a34a)" }}>{ahora} palabras</b>
          </span>
        </div>
        <Correos steps={p.steps} />
        {err}
        <div className="fa-btns">
          {pending ? (
            <>
              {btnOk("Usar esta versión", () => void onDecide(action.id, true))}
              {onAsk && <button type="button" className="fa-b" disabled={busy} onClick={async () => { await onDecide(action.id, false); onAsk("Escríbeme otra versión de estos correos."); }}>{ico(D.refresh, 15)}Otra versión</button>}
            </>
          ) : action.status === "applied" ? <span className="fa-b ok">{ico(D.check, 15, 3)}Actualizado en la secuencia</span> : <Tag t={tag.t} c={tag.c} />}
          {abrir}
        </div>
      </div>
    );
  }

  // «Plan · …»: crear una campaña entera.
  if (p.kind === "create_campaign") {
    const filas: { bg: string; d: string; t: string; s: string; tag: ReactNode }[] = [
      card.leads != null
        ? { bg: "linear-gradient(135deg,#03C8F0,#1D33FD)", d: D.people, t: `${nEs(card.leads)} leads`, s: card.archivo ? `De ${card.archivo} · entran al crear la campaña` : "Se importan al crear la campaña", tag: <Tag t="Listo" c="listo" /> }
        : { bg: "linear-gradient(135deg,#03C8F0,#1D33FD)", d: D.people, t: "Sin leads todavía", s: "Pídeme que los descargue o súbelos en CSV con el +", tag: <Tag t="Falta" c="gris" /> },
      { bg: "linear-gradient(135deg,#1D33FD,#6A1BFD)", d: D.mail, t: `Secuencia de ${p.steps.length} ${p.steps.length === 1 ? "email" : "emails"}`, s: p.steps[0]?.subject ? `Asunto: «${p.steps[0].subject}»` : "En tu tono", tag: <Tag t="Listo" c="listo" /> },
    ];
    const op = card.detail.filter((l) => /^(Buzones|Hasta|Límite|Envía|Para al|Sigue)/.test(l));
    if (op.length) filas.push({ bg: "linear-gradient(135deg,#0A66C2,#1D33FD)", d: D.clock, t: "Envíos", s: op.join(" · "), tag: <Tag t="Listo" c="listo" /> });
    filas.push({ bg: "linear-gradient(135deg,#6A1BFD,#D001FB)", d: D.rocket, t: "Se crea en borrador", s: "No envía nada hasta que la lances", tag: <Tag t={pending ? "Por aprobar" : tag.t} c={pending ? "aprobar" : tag.c} /> });
    return (
      <div className="fa-card" data-testid="fia-action" data-status={action.status}>
        <div className="fa-ch">
          <span style={{ color: "var(--dk-f-6a1bfd)", display: "flex" }}>{ico(D.sparkle)}</span>
          <b style={{ fontSize: 15.5 }}>Plan · {p.name}</b>
          <Tag t={tag.t} c={tag.c} style={{ marginLeft: "auto" }} />
        </div>
        {filas.map((f) => (
          <div key={f.t} className="fa-step">
            <span className="i" style={{ background: f.bg }}>{ico(f.d, 15, 2.2)}</span>
            <span style={{ flex: 1, minWidth: 0 }}><b style={{ display: "block", fontSize: 14.5 }}>{f.t}</b><span style={{ fontSize: 13, color: "var(--dk-f-71717a)" }}>{f.s}</span></span>
            {f.tag}
          </div>
        ))}
        {verCorreos && <div style={{ borderTop: "1px solid var(--dk-l-f1f1f6)" }}><Correos steps={p.steps} /></div>}
        {err}
        <div className="fa-btns">
          {pending ? <>{btnOk("Aprobar y crear", () => void onDecide(action.id, true))}{btnNo}</>
            : action.status === "applied" ? <span className="fa-b ok">{ico(D.check, 15, 3)}{action.auto ? "Creada sola · piloto automático" : "Campaña creada en borrador"}</span> : null}
          <button type="button" className="fa-b" onClick={() => setVerCorreos((v) => !v)}>{verCorreos ? "Ocultar los correos" : `Ver ${p.steps.length === 1 ? "el correo" : `los ${p.steps.length} correos`}`}</button>
          {abrir}
        </div>
      </div>
    );
  }

  // Deshacer los leads que se metieron o movieron (vuelven los que aún no han recibido nada).
  const deshacer = async () => {
    setVuelve(true);
    try { const r = await llamarFunny<{ action: ActionCard; nota: string }>({ action: "undo_leads", action_id: action.id }); setDeshecha(r.action); toast.success(r.nota); }
    catch (e) { toast.error((e as Error).message); } finally { setVuelve(false); }
  };
  const seDeshace = action.status === "applied" && !!action.result?.move_id && action.result?.deshecho === undefined;
  const descarga = p.kind === "download_leads", pedida = descarga && action.status === "applied" && !!action.result?.job_id;

  // Lanzar, pausar, opciones, descargar, meter y mover leads.
  const g = GRAD[p.kind];
  const programa = p.kind === "schedule_campaign", isLaunch = p.kind === "launch_campaign" || programa;
  return (
    <div className="fa-card" data-testid="fia-action" data-status={action.status}>
      <div className="fa-ch">
        <span className="i" style={{ width: 30, height: 30, borderRadius: 9, background: g.bg, color: "var(--dk-f-ffffff)", display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}>{ico(g.d, 15, 2.2)}</span>
        <b style={{ fontSize: 15.5, whiteSpace: "normal", overflowWrap: "anywhere" }}>{action.title}</b>
        {!pedida && <Tag t={tag.t} c={tag.c} style={{ marginLeft: "auto" }} />}
      </div>
      {!pedida && card.detail.map((l) => (
        <div key={l} className="fa-step" style={{ padding: "9px 16px" }}>
          <span style={{ width: 6, height: 6, borderRadius: 99, background: "var(--dk-b-c7ccff)", flex: "none" }} />
          <span style={{ flex: 1, minWidth: 0, color: "var(--dk-f-3f3f46)" }}>{l}</span>
        </div>
      ))}
      {pedida && <DescargaVivo jobId={String(action.result!.job_id)} muestra={muestra} />}
      {err}
      {pending && isLaunch && (
        <div className="fa-terms">
          <b style={{ fontSize: 14 }}>Antes de lanzar</b>
          {LAUNCH_TERMS.map((t, i) => (
            <label key={i}>
              <input type="checkbox" checked={terms[i]} onChange={(e) => setTerms((x) => x.map((v, j) => (j === i ? e.target.checked : v)))} />
              <span>{t}</span>
            </label>
          ))}
        </div>
      )}
      {(!pedida || abrir) && <div className="fa-btns">
        {pending ? (
          <>
            {btnOk(programa ? "Aprobar y programar" : isLaunch ? "Aprobar y lanzar" : descarga ? "Descargar" : "Aprobar", () => {
              if (isLaunch && campaignId) writeLaunchTerms(campaignId, terms);
              void onDecide(action.id, true, isLaunch ? true : undefined);
            }, isLaunch && !terms.every(Boolean))}
            {btnNo}
          </>
        ) : action.status === "applied" && !pedida && action.result?.deshecho === undefined ? <span className="fa-b ok">{ico(D.check, 15, 3)}{action.auto ? "Hecho solo · piloto automático" : programa ? "Programada" : isLaunch ? "Lanzada" : "Aplicado"}</span> : null}
        {abrir}
        {seDeshace && <button type="button" className="fa-b" disabled={vuelve} onClick={() => void deshacer()}>{vuelve ? <Loader2 className="h-4 w-4 animate-spin" /> : ico(D.undo, 15, 2.2)}Deshacer</button>}
      </div>}
    </div>
  );
}

const GRUPOS: { k: ReplyGroup; t: string; bg: string; fg: string }[] = [
  { k: "interesados", t: "Interesados", bg: "var(--dk-b-e7f6ee)", fg: "var(--dk-f-0c7a4b)" },
  { k: "preguntas", t: "Preguntas", bg: "var(--dk-b-eef0ff)", fg: "var(--dk-f-1d33fd)" },
  { k: "otras", t: "Otras", bg: "var(--dk-b-fff4e5)", fg: "var(--dk-f-b45309)" },
  { k: "no_interesados", t: "No interesados", bg: "var(--dk-b-f4f4f7)", fg: "var(--dk-f-52525b)" },
];

/** Resumen de respuestas: las 4 baldosas del diseño, con el recuento real. */
export function RepliesCardView({ card }: { card: Extract<AiCard, { type: "replies" }> }) {
  return (
    <div className="fa-card" data-testid="fia-replies">
      <div className="gp-tiles">
        {GRUPOS.map((g) => (
          <div key={g.k} style={{ background: g.bg, borderRadius: 12, padding: 10 }}>
            <div style={{ fontSize: 22, fontWeight: 800, color: g.fg }}>{nEs(card.recuento?.[g.k] || 0)}</div>
            <div style={{ fontSize: 12.5, color: "var(--dk-f-52525b)" }}>{g.t}</div>
          </div>
        ))}
      </div>
      {card.top?.length > 0 && card.top.map((r, i) => {
        const g = GRUPOS.find((x) => x.k === r.grupo) || GRUPOS[2];
        return (
          <div key={i} className="fa-step">
            <span className="i" style={{ background: "linear-gradient(135deg,var(--dk-b-1d33fd),var(--dk-b-4f46e5))" }}>{ico(D.reply, 15, 2.2)}</span>
            <span style={{ flex: 1, minWidth: 0 }}>
              <b style={{ display: "block", fontSize: 14.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.de}{r.empresa ? ` · ${r.empresa}` : ""}</b>
              <span style={{ fontSize: 13, color: "var(--dk-f-71717a)" }}>{r.campana || "Sin campaña"}</span>
            </span>
            <span className="fa-tag" style={{ background: g.bg, color: g.fg }}>{r.etiqueta}</span>
          </div>
        );
      })}
      <div className="fa-btns">
        <Link to="/unibox" className="fa-b">Abrir la Unibox</Link>
        <span style={{ fontSize: 13, color: "var(--dk-f-8a8a96)" }}>Últimos {card.dias} días · {nEs(card.total)} respuestas</span>
      </div>
    </div>
  );
}

/** Búsqueda de leads preparada: se abre en el buscador (o se piden al equipo). */
export function LeadsCardView({ card, canFind }: { card: Extract<AiCard, { type: "leads" }>; canFind: boolean }) {
  const filas = [
    { t: "Cargos", v: card.cargos },
    { t: "Sectores", v: card.sectores },
    { t: "Ubicaciones", v: card.ubicaciones },
  ].filter((f) => f.v?.length);
  return (
    <div className="fa-card" data-testid="fia-leads">
      <div className="fa-ch">
        <span style={{ color: "var(--dk-f-1d33fd)", display: "flex" }}>{ico(D.people)}</span>
        <b style={{ fontSize: 15.5 }}>{nEs(card.cantidad)} leads · búsqueda preparada</b>
      </div>
      <div className="fa-step">
        <span className="i" style={{ background: "linear-gradient(135deg,var(--dk-b-03c8f0),var(--dk-b-1d33fd))" }}>{ico(D.search, 15, 2.2)}</span>
        <span style={{ flex: 1, minWidth: 0 }}><b style={{ display: "block", fontSize: 14.5 }}>{card.descripcion}</b></span>
      </div>
      {filas.map((f) => (
        <div key={f.t} className="fa-step" style={{ flexWrap: "wrap" }}>
          <span style={{ fontSize: 13, color: "var(--dk-f-71717a)", width: 92, flex: "none" }}>{f.t}</span>
          <span style={{ display: "flex", gap: 6, flexWrap: "wrap", flex: 1 }}>{f.v.map((x) => <span key={x} className="fa-tag" style={{ background: "var(--dk-b-f1f2ff)", color: "var(--dk-f-1d33fd)" }}>{x}</span>)}</span>
        </div>
      ))}
      <div className="fa-btns">
        {canFind ? (
          <Link to="/leads/contactos?tab=buscar" state={{ buscarIa: card.descripcion }} className="fa-b p">{ico(D.search, 15, 2.4)}Buscar estos leads</Link>
        ) : (
          <Link to="/leads" className="fa-b p">{ico(D.plus, 15, 2.4)}Pedir estos leads</Link>
        )}
        <button type="button" className="fa-b" onClick={() => void navigator.clipboard?.writeText(card.descripcion)}>{ico(D.copy, 15)}Copiar búsqueda</button>
      </div>
    </div>
  );
}

/** Una línea con icono (web leída, recuerdo guardado). */
export function NotaCard({ d, bg, t, s, href }: { d: string; bg: string; t: string; s: string; href?: string }) {
  return (
    <div className="gp-ok" style={{ marginTop: 12 }}>
      <span className="i" style={{ background: bg }}>{ico(d, 16, 2.2)}</span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <b style={{ display: "block", fontSize: 14.5 }}>{t}</b>
        {href ? <a href={href} target="_blank" rel="noopener noreferrer" style={{ fontSize: 13, color: "var(--dk-f-1d33fd)", overflowWrap: "anywhere" }}>{s}</a> : <span style={{ fontSize: 13, color: "var(--dk-f-71717a)" }}>{s}</span>}
      </span>
    </div>
  );
}

export function MetricsCardView({ card }: { card: Extract<AiCard, { type: "metrics" }> }) {
  const t = card.totales;
  const filas = card.campanas.filter((c) => c.enviados > 0 || c.estado === "active").slice(0, 8);
  const serie = (card.serie || []).map((p) => ({ ...p, label: new Date(`${p.dia}T12:00:00`).toLocaleDateString("es-ES", { day: "numeric", month: "short" }) }));
  const tiles = [
    { t: "Enviados", v: nEs(t.enviados), bg: "var(--dk-b-eef0ff)", fg: "var(--dk-f-1d33fd)" },
    { t: "Respuestas", v: nEs(t.respuestas), bg: "var(--dk-b-e7f6ee)", fg: "var(--dk-f-0c7a4b)" },
    { t: "Tasa de respuesta", v: pctEs(t.tasa_respuesta), bg: "var(--dk-b-f1eeff)", fg: "var(--dk-f-6a1bfd)" },
    { t: "Rebote", v: pctEs(t.tasa_rebote), bg: t.tasa_rebote > 3 ? "var(--dk-b-fdecef)" : "var(--dk-b-f4f4f7)", fg: t.tasa_rebote > 3 ? "var(--dk-f-be123c)" : "var(--dk-f-52525b)" },
  ];
  return (
    <div className="fa-card" data-testid="fia-metrics">
      <div className="fa-ch">
        <span style={{ color: "var(--dk-f-1d33fd)", display: "flex" }}>{ico(D.chart)}</span>
        <b style={{ fontSize: 15.5 }}>{card.campaign_id && card.campanas[0] ? card.campanas[0].nombre : "Tus campañas"}</b>
        <span style={{ marginLeft: "auto", fontSize: 13, color: "var(--dk-f-71717a)" }}>Datos reales</span>
      </div>
      <div className="gp-tiles">
        {tiles.map((x) => (
          <div key={x.t} style={{ background: x.bg, borderRadius: 12, padding: 10 }}>
            <div style={{ fontSize: 22, fontWeight: 800, color: x.fg }}>{x.v}</div>
            <div style={{ fontSize: 12.5, color: "var(--dk-f-52525b)" }}>{x.t}</div>
          </div>
        ))}
      </div>
      {serie.length > 1 && (
        <div style={{ padding: "4px 16px 14px" }}>
          <FlLineChart data={serie} dataKey="envios" color="#1D33FD" label="Envíos por día" total={nEs(serie.reduce((s, p) => s + p.envios, 0))} fill height={130} />
        </div>
      )}
      {!card.campaign_id && filas.length > 0 && (
        <div style={{ overflowX: "auto", borderTop: "1px solid var(--dk-l-f1f1f6)" }}>
          <table className="fa-mt">
            <thead><tr><th>Campaña</th><th className="n">Enviados</th><th className="n">Respuestas</th><th className="n">Tasa</th><th className="n">Rebote</th></tr></thead>
            <tbody>
              {filas.map((c) => (
                <tr key={c.id}>
                  <td style={{ maxWidth: 260, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    <Link to="/campaigns" state={{ abrir: c.id }} style={{ color: "var(--dk-f-18181b)", fontWeight: 600 }}>{c.nombre}</Link>
                  </td>
                  <td className="n">{nEs(c.enviados)}</td><td className="n">{nEs(c.respuestas)}</td>
                  <td className="n">{pctEs(c.tasa_respuesta)}</td>
                  <td className="n" style={{ color: c.tasa_rebote > 3 ? "var(--dk-f-be123c)" : undefined }}>{pctEs(c.tasa_rebote)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
