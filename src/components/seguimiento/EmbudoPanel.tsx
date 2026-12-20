import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { CalendarCheck2, CalendarX2, Check, Clock, Loader2, Mail, RotateCcw, Send, UserX, Video } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { gcalCall, GoogleCalendarMark, type GcalStatus } from "@/components/settings/GoogleCalendarCard";
import { FlujoSinAceptar } from "@/components/seguimiento/FlujoSinAceptar";
import { HistorialInvitado } from "@/components/seguimiento/HistorialInvitado";
import { D, Ic, SegHero, colorOf, initialsOf } from "./SegUi";

/* Embudo de ventas (09-12-2026, petición del dueño): conectado a Google Calendar. Cada lead es una bola en
   la capa donde está (agendada → aceptó → reunión → show → etapas propias). Tras la reunión se marca show o
   no-show; a los no-show se les reenvía solo el enlace del calendario del que vinieron para volver a agendar. */

export interface FunnelLead {
  email: string; name: string | null; place: string; rebooked: boolean; reached: number; manual_stage: string | null; note: string | null;
  mails: number; last_mail_at: string | null; agenda: string | null; agenda_source: string | null; agenda_from_event: boolean;
  noshow_sent: number; noshow_next: string | null;
  current: { id: string; summary: string | null; start_at: string; end_at: string | null; partstat: string; outcome: string | null; meeting_url: string | null; last_error: string | null } | null;
  meetings: { id: string; summary: string | null; start_at: string; partstat: string; event_status: string; outcome: string | null }[];
}
export interface NoShowMail {
  id: number; meeting_id: string | null; to_email: string; name: string | null; step_name: string | null; subject: string | null; body: string | null;
  ok: boolean; error: string | null; manual: boolean; created_at: string;
}
interface FunnelResp {
  stages: { id: string; name: string }[]; leads: FunnelLead[]; noshow_auto: boolean; auto_send: boolean;
  noshow_mails?: NoShowMail[]; mail_kinds?: Record<string, number>;
  rebook_url: string | null; calendly_url: string | null; timezone: string | null;
}

const CORE = [
  { id: "invited", name: "Agendada", hint: "Invitación enviada, sin aceptar" },
  { id: "accepted", name: "Aceptó", hint: "Ha aceptado la invitación" },
  { id: "meeting", name: "Reunión", hint: "Ya pasó: márcala como show o no-show" },
  { id: "show", name: "Show", hint: "Se presentó a la reunión" },
];
export const PLACE_LABEL: Record<string, string> = {
  invited: "Agendada · sin aceptar", accepted: "Aceptó", meeting: "Reunión por marcar", show: "Show", no_show: "No-show", declined: "Rechazó o canceló", lost: "Perdido",
};

/** Capas del embudo (las fijas y las propias) con cuántos están ahí ahora y cuántos han llegado. Puro. */
export function funnelLayers(leads: FunnelLead[], stages: { id: string; name: string }[]) {
  const layers = [...CORE.map((c) => ({ ...c, custom: false })), ...stages.map((s) => ({ id: s.id, name: s.name, hint: "Etapa tuya: muévelos a mano", custom: true }))];
  return layers.map((l, i) => {
    const reached = leads.filter((x) => x.reached >= i).length;
    const prev = i ? leads.filter((x) => x.reached >= i - 1).length : reached;
    return { ...l, index: i, here: leads.filter((x) => x.place === l.id), reached, rate: i && prev ? Math.round((reached / prev) * 100) : null };
  });
}

/** Estadísticas del embudo a partir de las reuniones de cada lead. Puro. */
export function funnelStats(leads: FunnelLead[], now = Date.now()) {
  const seen = new Set<string>();
  const all = leads.flatMap((l) => l.meetings.map((m) => ({ ...m, email: l.email }))).filter((m) => (seen.has(m.id) ? false : (seen.add(m.id), true)));
  const live = all.filter((m) => m.event_status !== "cancelled");
  const accepted = live.filter((m) => m.partstat === "ACCEPTED").length;
  const declined = live.filter((m) => m.partstat === "DECLINED").length;
  const pending = live.length - accepted - declined;
  const past = live.filter((m) => Date.parse(m.start_at) <= now && m.partstat !== "DECLINED");
  const show = past.filter((m) => m.outcome === "show").length;
  const noShow = past.filter((m) => m.outcome === "no_show").length;
  const unmarked = past.length - show - noShow;
  // Recuperados: tras un no-show, otra reunión suya posterior (no cancelada).
  const nsLeads = leads.filter((l) => l.meetings.some((m) => m.outcome === "no_show"));
  const recovered = nsLeads.filter((l) => {
    const ns = l.meetings.filter((m) => m.outcome === "no_show").map((m) => Date.parse(m.start_at));
    const first = Math.min(...ns);
    return l.meetings.some((m) => m.event_status !== "cancelled" && Date.parse(m.start_at) > first && m.outcome !== "no_show");
  }).length;
  const pct = (a: number, b: number) => (b ? Math.round((a / b) * 100) : null);
  return {
    meetings: live.length, cancelled: all.length - live.length, accepted, declined, pending, acceptRate: pct(accepted, live.length),
    past: past.length, show, noShow, unmarked, showRate: pct(show, show + noShow),
    noShowLeads: nsLeads.length, recovered, recoverRate: pct(recovered, nsLeads.length),
  };
}


const initials = (l: FunnelLead) => initialsOf(l.name, l.email);
const when = (iso: string) => new Date(iso).toLocaleString("es-ES", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
/** Colores de cada capa del diseño (texto, fondo del degradado, borde); la última, verde. */
const FXC = [["var(--dk-f-7c3aed)", "var(--dk-b-f3eeff)", "var(--dk-l-e4d9ff)"], ["var(--dk-f-4f46e5)", "var(--dk-b-eef0ff)", "var(--dk-l-daddfe)"], ["var(--dk-f-2563eb)", "var(--dk-b-eaf2ff)", "var(--dk-l-d2e3fd)"], ["var(--dk-f-0891b2)", "var(--dk-b-e6f8fb)", "var(--dk-l-c9eef5)"], ["var(--dk-f-0284c7)", "var(--dk-b-e8f5fd)", "var(--dk-l-cde8f8)"], ["var(--dk-f-16a34a)", "var(--dk-b-e9f8ef)", "var(--dk-l-c8eed6)"]];
const layerColor = (i: number, n: number) => (n > 1 && i === n - 1 ? FXC[5] : FXC[Math.min(i, 4)]);
/** Nombre corto de dónde está cada lead («Ahora en «Reunión»»). */
const CORE_NAME: Record<string, string> = { invited: "Agendada", accepted: "Aceptó", meeting: "Reunión", show: "Show", no_show: "No-show", declined: "Rechazó o canceló", lost: "Perdidos" };

function Bubble({ lead, onClick, size = 32, on = false, side = false, delay = 0 }: { lead: FunnelLead; onClick: () => void; size?: number; on?: boolean; side?: boolean; delay?: number }) {
  return (
    <button type="button" onClick={onClick} title={`${lead.name || lead.email} · ${PLACE_LABEL[lead.place] || "Etapa propia"}`} aria-label={lead.name || lead.email}
      className={side ? "seg-fn-sav" : `seg-fx-av${on ? " on" : ""}`} style={{ width: size, height: size, fontSize: Math.round(size * 0.36), background: colorOf(lead.email), animationDelay: `${delay}ms` }}>
      {initials(lead)}
      {lead.place === "meeting" && <span className="q" aria-hidden="true" style={side ? { position: "absolute", right: -4, top: -5, width: 14, height: 14, borderRadius: "50%", background: "#FBBF24", color: "#18181B", fontSize: 9, fontWeight: 900, display: "flex", alignItems: "center", justifyContent: "center", border: "1.5px solid var(--dk-l-ffffff)" } : undefined}>?</span>}
      {lead.rebooked && lead.place !== "meeting" && <span className="r" aria-hidden="true" style={side ? { position: "absolute", right: -4, top: -5, width: 14, height: 14, borderRadius: "50%", background: "#16A34A", color: "#FFFFFF", display: "flex", alignItems: "center", justifyContent: "center", border: "1.5px solid var(--dk-l-ffffff)" } : undefined}><Ic d={D.undo} size={8} sw={3} /></span>}
    </button>
  );
}

export interface EmbudoPanelProps {
  /** Nº de personas en el embudo, para la cifra de la pestaña. */
  onCount?: (n: number) => void;
  /** «Follow-up» de un lead: lleva a Follow-ups con esa persona. */
  onFollowup?: (email: string) => void;
}

export function EmbudoPanel({ onCount, onFollowup }: EmbudoPanelProps = {}) {
  const [conn, setConn] = useState<GcalStatus | null>(null);
  const [data, setData] = useState<FunnelResp | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const s = await gcalCall({ action: "status" });
      setConn(s);
      if (s.connected) setData(await gcalCall<FunnelResp>({ action: "funnel" }));
    } catch (e: any) { toast.error(e.message); setConn((c) => c || { connected: false }); }
  }, []);
  useEffect(() => { void load(); const t = setInterval(() => { if (!document.hidden) void load(); }, 60_000); return () => clearInterval(t); }, [load]);
  useEffect(() => { if (data) onCount?.(data.leads.length); }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

  const outcome = async (l: FunnelLead, o: "show" | "no_show" | null) => {
    if (!l.current) return;
    setBusy(l.email);
    try {
      await gcalCall({ action: "outcome", id: l.current.id, outcome: o });
      toast.success(o === "show" ? `${l.name || l.email}: show` : o === "no_show" ? `${l.name || l.email}: no-show${data?.noshow_auto && data?.auto_send ? " · le reenviaremos el enlace para agendar" : ""}` : "Sin marcar");
      await load();
    } catch (e: any) { toast.error(e.message); }
    finally { setBusy(null); }
  };
  const moveTo = async (l: FunnelLead, stage: string | null) => {
    setBusy(l.email);
    try { await gcalCall({ action: "lead_stage", email: l.email, stage }); await load(); toast.success(stage ? `Movido a «${stage === "lost" ? "Perdido" : data?.stages.find((s) => s.id === stage)?.name}»` : "Vuelve a su etapa automática"); }
    catch (e: any) { toast.error(e.message); }
    finally { setBusy(null); }
  };
  const sendNoShow = async (l: FunnelLead) => {
    if (!l.current) return false;
    try { const r = await gcalCall<{ step: string }>({ action: "noshow_send", id: l.current.id }); toast.success(`«${r.step}» enviado a ${l.email}`); return true; }
    catch (e: any) { toast.error(e.message); return false; }
  };

  return <EmbudoView conn={conn} data={data} busy={busy} onLoad={load} onOutcome={outcome} onMove={moveTo} onNoShowSend={sendNoShow}
    onSaved={(s) => { setConn(s); void load(); }} onFollowup={onFollowup} />;
}

export interface EmbudoViewProps {
  conn: GcalStatus | null; data: FunnelResp | null; busy: string | null;
  onLoad: () => Promise<void>; onOutcome: (l: FunnelLead, o: "show" | "no_show" | null) => void; onMove: (l: FunnelLead, s: string | null) => void;
  onNoShowSend: (l: FunnelLead) => Promise<boolean>; onSaved: (s: GcalStatus) => void; onFollowup?: (email: string) => void;
}

/** Lo que pinta la pestaña (sin cargar nada): así se puede ver con datos de ejemplo. */
export function EmbudoView({ conn, data, busy, onLoad, onOutcome, onMove, onNoShowSend, onSaved, onFollowup }: EmbudoViewProps) {
  const [sel, setSel] = useState<string | null>(null);
  const [sheet, setSheet] = useState<string | null>(null);
  const [hist, setHist] = useState<string | null>(null);
  const [design, setDesign] = useState(false);
  const [expanded, setExpanded] = useState<string[]>([]);
  const [mail, setMail] = useState<NoShowMail | null>(null);
  const [resending, setResending] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [allMark, setAllMark] = useState(false);

  const leads = useMemo(() => data?.leads || [], [data]);
  const stages = useMemo(() => data?.stages || [], [data]);
  const layers = useMemo(() => funnelLayers(leads, stages), [leads, stages]);
  const exits = useMemo(() => ({
    no_show: leads.filter((l) => l.place === "no_show"),
    declined: leads.filter((l) => l.place === "declined"),
    lost: leads.filter((l) => l.place === "lost"),
  }), [leads]);
  const toMark = leads.filter((l) => l.place === "meeting");
  const stats = useMemo(() => funnelStats(leads), [leads]);
  const nsMails = data?.noshow_mails || [];
  const lead = sel ? leads.find((l) => l.email === sel) || null : null;
  const sheetLead = sheet ? leads.find((l) => l.email === sheet) || null : null;
  const auto = !!(data?.noshow_auto && data?.auto_send);

  const resend = async (l: FunnelLead) => { setResending(l.email); try { if (await onNoShowSend(l)) await onLoad(); } finally { setResending(null); } };
  const resendAll = async () => {
    const list = exits.no_show.filter((l) => l.current && l.agenda);
    if (!list.length) { toast.error("No hay enlace para volver a agendar: ponlo en «Diseñar embudo»."); return; }
    if (!window.confirm(`¿Reenviar ahora el enlace para volver a agendar a ${list.length === 1 ? list[0].name || list[0].email : `${list.length} personas`}?`)) return;
    setResending("all");
    try { for (const l of list) await onNoShowSend(l); await onLoad(); } finally { setResending(null); }
  };

  const hero = <SegHero kind="fn" />;
  if (!conn) return <div className="seg-body seg-view">{hero}<p style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14, color: "var(--dk-f-71717a)" }}><Loader2 className="h-4 w-4 animate-spin" /> Cargando embudo…</p></div>;
  if (!conn.connected) {
    return (
      <div className="seg-body seg-view">
        {hero}
        <div className="seg-card" style={{ padding: "40px 24px", display: "flex", flexDirection: "column", alignItems: "center", gap: 12, textAlign: "center" }}>
          <GoogleCalendarMark size={52} />
          <b style={{ fontSize: 19 }}>Conecta tu Google Calendar</b>
          <p style={{ maxWidth: 460, fontSize: 15, color: "var(--dk-f-52525b)", lineHeight: 1.5, margin: 0 }}>El embudo se llena solo con tus reuniones: quién agenda, quién acepta, quién se presenta y quién no.</p>
          <Link to="/settings?tab=conexiones" className="seg-btn" style={{ marginTop: 6, color: "var(--dk-f-ffffff)" }}>Ir a Configuración › Conexiones</Link>
        </div>
      </div>
    );
  }

  const n = layers.length;
  const total = leads.length || 1;
  const placeName = (l: FunnelLead) => CORE_NAME[l.place] || stages.find((s) => s.id === l.place)?.name || PLACE_LABEL[l.place] || l.place;

  return (
    <div className="seg-body seg-view" style={{ gap: 22 }}>
      {hero}
      <div style={{ display: "flex", gap: 20, flexWrap: "wrap", alignItems: "flex-start" }}>
        <div className="seg-card" style={{ flex: "1 1 600px", minWidth: 0, padding: "20px 22px 24px", borderRadius: 26 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <span style={{ color: "var(--dk-f-6a1bfd)", display: "flex" }}><Ic d={D.funnel} size={20} /></span>
            <b style={{ fontSize: 18 }}>Embudo de ventas</b>
            <span style={{ fontSize: 13, color: "var(--dk-f-71717a)" }}>{leads.length} {leads.length === 1 ? "persona" : "personas"} · últimos 4 meses</span>
            <span style={{ marginLeft: "auto", display: "flex", gap: 8, alignItems: "center" }}>
              <button type="button" className="seg-add" disabled={refreshing} onClick={async () => { setRefreshing(true); try { await onLoad(); } finally { setRefreshing(false); } }} style={{ border: 0, color: "var(--dk-f-6a1bfd)", background: "transparent" }}>
                {refreshing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Ic d={D.sync} />}Actualizar
              </button>
              <button type="button" className={design ? "seg-mt-send on" : "seg-mt-send"} onClick={() => setDesign((v) => !v)} aria-pressed={design}><Ic d={D.sliders} />Diseñar embudo</button>
            </span>
          </div>

          {toMark.length > 0 && (
            <div style={{ marginTop: 14, background: "var(--dk-b-fff8e6)", borderRadius: 16, padding: "12px 14px" }}>
              <b style={{ fontSize: 14.5, display: "flex", alignItems: "center", gap: 8 }}><span style={{ width: 18, height: 18, borderRadius: "50%", background: "var(--dk-b-fbbf24)", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 11, fontWeight: 900 }}>?</span>{toMark.length} reunión{toMark.length === 1 ? "" : "es"} por marcar: ¿se presentaron?</b>
              {toMark.length > 3 && <button type="button" onClick={() => setAllMark((v) => !v)} style={{ border: 0, background: "transparent", padding: 0, font: "inherit", fontSize: 13, fontWeight: 600, color: "var(--dk-f-6a1bfd)", cursor: "pointer", marginTop: 2 }}>{allMark ? "Ver menos" : `Ver las ${toMark.length}`}</button>}
              <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 8 }}>
                {toMark.slice(0, allMark ? 50 : 3).map((l) => (
                  <div key={l.email} style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                    <Bubble lead={l} onClick={() => setSel(l.email)} size={30} side />
                    <button type="button" onClick={() => setSel(l.email)} style={{ flex: "1 1 180px", minWidth: 0, border: 0, background: "transparent", padding: 0, font: "inherit", textAlign: "left", cursor: "pointer", color: "var(--dk-f-18181b)" }}>
                      <b style={{ display: "block", fontSize: 14, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{l.name || l.email}</b>
                      <span style={{ display: "block", fontSize: 12.5, color: "var(--dk-f-71717a)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{l.current?.summary || "Reunión"} · {l.current ? when(l.current.start_at) : ""}</span>
                    </button>
                    <button type="button" className="seg-add" style={{ padding: "6px 11px", fontSize: 13, color: "var(--dk-f-0c7a4b)", borderColor: "var(--dk-l-cdebdb)" }} disabled={busy === l.email} onClick={() => onOutcome(l, "show")}><Ic d={D.check} size={13} sw={2.6} />Show</button>
                    <button type="button" className="seg-add" style={{ padding: "6px 11px", fontSize: 13, color: "var(--dk-f-dc2626)", borderColor: "var(--dk-l-f5d0d0)" }} disabled={busy === l.email} onClick={() => onOutcome(l, "no_show")}><Ic d={D.userX} size={13} />No-show</button>
                  </div>
                ))}
              </div>
            </div>
          )}

          <div style={{ marginTop: 22 }} aria-label="Embudo">
            {layers.map((l, i) => {
              const [c, bg, bd] = layerColor(i, n);
              const w = Math.round(100 - i * (52 / Math.max(1, n - 1)));
              const lim = expanded.includes(l.id) ? 999 : 9;
              const next = layers[i + 1];
              return (
                <div key={l.id}>
                  <div className="seg-fx-row">
                    <div className="seg-fx-bar" style={{ width: `${w}%`, background: `linear-gradient(90deg,${bg},var(--dk-b-ffffff))`, border: `1px solid ${bd}` }} title={l.hint}>
                      <span style={{ width: 10, height: 10, borderRadius: "50%", background: c, flex: "none" }} />
                      <span style={{ minWidth: 0 }}><b style={{ display: "block", fontSize: 15, color: "var(--dk-f-111114)" }}>{l.name}</b><span style={{ fontSize: 12.5, color: "var(--dk-f-6b6b76)" }}>{l.here.length} aquí</span></span>
                      <span style={{ display: "flex", alignItems: "center", marginLeft: "auto", paddingLeft: 8, flexWrap: "wrap", justifyContent: "flex-end", rowGap: 4 }}>
                        {l.here.slice(0, lim).map((x, j) => <Bubble key={x.email} lead={x} onClick={() => setSel(x.email)} on={sel === x.email} delay={j * 40} />)}
                        {l.here.length > lim && <button type="button" className="seg-fx-av" onClick={() => setExpanded((e) => [...e, l.id])} style={{ background: "var(--dk-b-ffffff)", color: "var(--dk-f-3f3f46)", borderColor: bd }} aria-label={`Ver ${l.here.length - lim} más`}>+{l.here.length - lim}</button>}
                      </span>
                      <b style={{ fontSize: 15, color: c, width: 46, textAlign: "right", flex: "none" }}>{Math.round((l.reached / total) * 100)}%</b>
                    </div>
                  </div>
                  {next && (
                    <div className="seg-fx-conv">
                      <Ic d={D.arrowDown} size={13} />
                      <span><b>{next.rate ?? 0} %</b> pasan a «{next.name}»</span>
                      {l.reached - next.reached > 0 && <span style={{ color: "var(--dk-f-e5484d)" }}>· se quedan {l.reached - next.reached}</span>}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          {!leads.length ? (
            <p style={{ marginTop: 14, textAlign: "center", fontSize: 14, color: "var(--dk-f-71717a)" }}>Todavía no hay reuniones con gente de fuera: cuando agenden, aparecerán aquí.</p>
          ) : (
            <div style={{ display: "flex", gap: 14, flexWrap: "wrap", fontSize: 13, color: "var(--dk-f-52525b)", marginTop: 14, justifyContent: "center" }}>
              <span style={{ display: "flex", alignItems: "center", gap: 6 }}><span style={{ width: 16, height: 16, borderRadius: "50%", background: "var(--dk-b-fbbf24)", display: "inline-flex", alignItems: "center", justifyContent: "center", fontSize: 10, fontWeight: 900 }}>?</span>Falta marcar si se presentó</span>
              <span>Haz clic en una persona para moverla de etapa</span>
            </div>
          )}
        </div>

        <div style={{ flex: "0 1 360px", minWidth: 300, display: "flex", flexDirection: "column", gap: 14 }}>
          {lead && (
            <LeadCard key={lead.email} lead={lead} stages={stages} busy={busy === lead.email} auto={auto} placeName={placeName(lead)}
              resending={resending === lead.email} onResend={() => void resend(lead)}
              onClose={() => setSel(null)} onOutcome={onOutcome} onMove={onMove} onFollowup={onFollowup} onSheet={() => setSheet(lead.email)} />
          )}
          <div className="seg-fn-side">
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}><span style={{ color: "var(--dk-f-dc2626)", display: "flex" }}><Ic d={D.userX} size={20} /></span><b style={{ fontSize: 17, color: "var(--dk-f-dc2626)" }}>No-show</b><span className="seg-count">{stats.noShow}</span></div>
            <div style={{ fontSize: 14, color: "var(--dk-f-52525b)", marginTop: 6, lineHeight: 1.5 }}>
              {stats.noShow ? <>{stats.noShow} reunión{stats.noShow === 1 ? "" : "es"} sin presentarse · {exits.no_show.length} pendiente{exits.no_show.length === 1 ? "" : "s"} · {stats.recovered} volvi{stats.recovered === 1 ? "ó" : "eron"} a agendar. </> : "Ninguno marcado todavía: márcalos al hacer clic en cada persona. "}
              {auto ? "Les reenviamos el enlace para volver a agendar." : "Reenvío del enlace apagado."}
            </div>
            <div className="seg-fn-box">{exits.no_show.map((l) => <Bubble key={l.email} lead={l} onClick={() => setSel(l.email)} side />)}</div>
            <div style={{ borderTop: "1px solid var(--dk-l-ececf2)", marginTop: 12, paddingTop: 10, fontSize: 12.5, fontWeight: 800, letterSpacing: ".05em", color: "var(--dk-f-71717a)", textTransform: "uppercase" }}>Correos enviados · {nsMails.length}</div>
            {!nsMails.length ? <p style={{ fontSize: 13, color: "var(--dk-f-71717a)", margin: "8px 0 0" }}>Aún no se ha enviado ninguno.</p> : (
              <div style={{ maxHeight: 260, overflowY: "auto" }}>
                {nsMails.map((m) => (
                  <button key={m.id} type="button" onClick={() => setMail(m)} style={{ display: "flex", gap: 10, padding: "9px 0", width: "100%", border: 0, background: "transparent", font: "inherit", textAlign: "left", cursor: "pointer", color: "var(--dk-f-18181b)" }}>
                    <span style={{ color: m.ok ? "var(--dk-f-8b8bf5)" : "var(--dk-f-dc2626)", display: "flex", marginTop: 2 }}><Ic d={m.ok ? D.mail : D.alert} size={15} /></span>
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <span style={{ display: "flex", justifyContent: "space-between", gap: 8 }}><b style={{ fontSize: 14, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{m.name || m.to_email}</b><span style={{ fontSize: 12.5, color: "var(--dk-f-71717a)", flex: "none" }}>{new Date(m.created_at).toLocaleDateString("es-ES", { day: "numeric", month: "short" })}</span></span>
                      <span style={{ display: "block", fontSize: 13, color: "var(--dk-f-71717a)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{m.step_name || "No-show"} · {m.subject}</span>
                    </span>
                  </button>
                ))}
              </div>
            )}
            {exits.no_show.length > 0 && (
              <button type="button" className="seg-add" onClick={() => void resendAll()} disabled={resending !== null} style={{ marginTop: 4, fontSize: 13.5 }}>
                {resending === "all" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Ic d={D.send} size={14} />}Reenviar enlace para reagendar
              </button>
            )}
          </div>
          {[
            { key: "declined", title: "Rechazó o canceló", d: D.calX, text: "Dijeron que no a la invitación.", list: exits.declined },
            { key: "lost", title: "Perdidos", d: D.x, text: "Los que marcas tú como perdidos.", list: exits.lost },
          ].map((x) => (
            <div key={x.key} className="seg-fn-side">
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}><span style={{ color: "var(--dk-f-52525b)", display: "flex" }}><Ic d={x.d} size={19} /></span><b style={{ fontSize: 17 }}>{x.title}</b><span className="seg-count">{x.list.length}</span></div>
              <div style={{ fontSize: 14, color: "var(--dk-f-52525b)", marginTop: 6 }}>{x.text}</div>
              {x.list.length > 0 && <div className="seg-fn-box">{x.list.map((l) => <Bubble key={l.email} lead={l} onClick={() => setSel(l.email)} side />)}</div>}
            </div>
          ))}
        </div>
      </div>

      {design && data && <DisenoEmbudo conn={conn} data={data} onSaved={onSaved} />}

      <Estadisticas stats={stats} kinds={data?.mail_kinds || {}} leads={leads.length} />

      <Dialog open={!!mail} onOpenChange={(v) => { if (!v) setMail(null); }}>
        <DialogContent className="max-w-lg rounded-[22px] font-sans">
          <DialogHeader>
            <DialogTitle className="pr-6">{mail?.subject || "(sin asunto)"}</DialogTitle>
            <DialogDescription>
              Para {mail?.name ? `${mail.name} · ` : ""}{mail?.to_email} · {mail ? when(mail.created_at) : ""} · {mail?.step_name || "No-show"}{mail?.manual ? " · a mano" : ""}
            </DialogDescription>
          </DialogHeader>
          {mail && !mail.ok && <p className="text-sm text-red-600 dark:text-[#EB8484]">No se pudo enviar{mail.error ? `: ${mail.error}` : ""}</p>}
          <p style={{ whiteSpace: "pre-wrap", background: "var(--dk-b-f7f7fb)", borderRadius: 14, padding: 16, fontSize: 14, lineHeight: 1.6, margin: 0 }}>{mail?.body || "(sin texto guardado)"}</p>
        </DialogContent>
      </Dialog>

      <LeadSheet lead={sheetLead} stages={stages} busy={busy === sheetLead?.email} auto={auto}
        onClose={() => setSheet(null)} onOutcome={onOutcome} onMove={onMove} onReload={onLoad}
        onHistory={(id) => { setSheet(null); setHist(id); }} />
      <HistorialInvitado meetingId={hist} onClose={() => setHist(null)} />
    </div>
  );
}

/** La ficha corta del lead elegido (columna derecha), como en el diseño: show/no-show, mover y follow-up. */
function LeadCard({ lead, stages, busy, auto, placeName, resending, onResend, onClose, onOutcome, onMove, onFollowup, onSheet }: {
  lead: FunnelLead; stages: { id: string; name: string }[]; busy: boolean; auto: boolean; placeName: string; resending: boolean; onResend: () => void;
  onClose: () => void; onOutcome: (l: FunnelLead, o: "show" | "no_show" | null) => void; onMove: (l: FunnelLead, s: string | null) => void;
  onFollowup?: (email: string) => void; onSheet: () => void;
}) {
  const cur = lead.current;
  const si = stages.findIndex((s) => s.id === lead.place);
  const adv = lead.place === "show" && stages[0] ? stages[0] : si >= 0 && stages[si + 1] ? stages[si + 1] : null;
  const back: { t: string; go: () => void } | null =
    si > 0 ? { t: `Volver a «${stages[si - 1].name}»`, go: () => onMove(lead, stages[si - 1].id) }
    : si === 0 ? { t: "Volver a «Show»", go: () => onMove(lead, null) }
    : lead.place === "lost" ? { t: "Volver a su etapa", go: () => onMove(lead, null) }
    : (lead.place === "show" || lead.place === "no_show") && cur?.outcome ? { t: "Volver a «Reunión»", go: () => onOutcome(lead, null) }
    : null;
  return (
    <div className="seg-fn-side seg-fn-sel seg-view" role="region" aria-label={`Ficha de ${lead.name || lead.email}`}>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <span className="seg-fn-sav" style={{ width: 46, height: 46, fontSize: 15, background: colorOf(lead.email), cursor: "default" }} aria-hidden="true">{initials(lead)}</span>
        <span style={{ flex: 1, minWidth: 0 }}>
          <b style={{ display: "block", fontSize: 16.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={lead.email}>{lead.name || lead.email}</b>
          <span style={{ fontSize: 13, color: "var(--dk-f-71717a)" }}>Ahora en «{placeName}»</span>
        </span>
        <button type="button" className="seg-x" onClick={onClose} aria-label="Cerrar" style={{ color: "var(--dk-f-71717a)" }}><Ic d={D.x} size={17} /></button>
      </div>
      {lead.place === "meeting" && cur && (
        <div style={{ marginTop: 12, background: "var(--dk-b-fff8e6)", borderRadius: 14, padding: 12 }}>
          <b style={{ fontSize: 14.5 }}>¿Se presentó a la reunión?</b>
          <div style={{ fontSize: 12.5, color: "var(--dk-f-71717a)", marginTop: 2 }}>{cur.summary || "Reunión"} · {when(cur.start_at)}</div>
          <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
            <button type="button" className="seg-btn" disabled={busy} onClick={() => onOutcome(lead, "show")} style={{ padding: "8px 14px", fontSize: 14 }}><Ic d={D.check} size={15} sw={2.6} />Sí, vino</button>
            <button type="button" className="seg-ghost" disabled={busy} onClick={() => onOutcome(lead, "no_show")} style={{ padding: "8px 14px", fontSize: 14, color: "var(--dk-f-dc2626)" }}>No-show</button>
          </div>
        </div>
      )}
      {lead.place === "no_show" && (
        <div style={{ marginTop: 12, background: "var(--dk-b-fdf2f2)", borderRadius: 14, padding: 12, display: "flex", flexDirection: "column", gap: 6 }}>
          <b style={{ fontSize: 14.5, color: "var(--dk-f-b42318)" }}>No se presentó</b>
          <span style={{ fontSize: 13, color: "var(--dk-f-52525b)", lineHeight: 1.45 }}>
            {lead.agenda
              ? <>Enlace para volver a agendar: <a href={lead.agenda} target="_blank" rel="noreferrer" style={{ color: "var(--dk-f-6a1bfd)", wordBreak: "break-all" }}>{lead.agenda}</a> <span style={{ whiteSpace: "nowrap" }}>({lead.agenda_source}{lead.agenda_from_event ? ", del calendario de donde vino" : ", el de tus ajustes"})</span></>
              : <>No sé de qué calendario vino: pon tu enlace para agendar en «Diseñar embudo».</>}
          </span>
          <span style={{ fontSize: 13, color: "var(--dk-f-71717a)" }}>
            {lead.noshow_sent ? `Ya le hemos escrito ${lead.noshow_sent} ${lead.noshow_sent === 1 ? "vez" : "veces"}. ` : ""}
            {auto ? (lead.noshow_next ? `Ahora sale: ${lead.noshow_next}.` : "El flujo sigue solo hasta que vuelva a agendar.") : "El envío automático está apagado."}
          </span>
          <button type="button" className="seg-add" style={{ alignSelf: "flex-start", fontSize: 13.5 }} disabled={resending || !lead.agenda} onClick={onResend}>
            {resending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Ic d={D.send} size={14} />}Reenviar el enlace ahora
          </button>
        </div>
      )}
      <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>
        {adv && <button type="button" className="seg-add" disabled={busy} onClick={() => onMove(lead, adv.id)} style={{ color: "var(--dk-f-1d33fd)", borderColor: "var(--dk-l-dde0ff)" }}>Mover a «{adv.name}»<Ic d={D.arrowRight} size={14} sw={2.4} /></button>}
        {back && <button type="button" className="seg-add" disabled={busy} onClick={back.go}>{back.t}</button>}
        {onFollowup && <button type="button" className="seg-add" onClick={() => onFollowup(lead.email)}><Ic d={D.cal} size={15} />Follow-up</button>}
        {lead.place !== "lost" && <button type="button" className="seg-add" disabled={busy} onClick={() => onMove(lead, "lost")} style={{ color: "var(--dk-f-dc2626)", borderColor: "var(--dk-l-f5d0d0)" }}>Marcar perdido</button>}
        <button type="button" className="seg-add" onClick={onSheet}><Ic d={D.list} size={15} />Ver ficha</button>
      </div>
    </div>
  );
}

function LeadSheet({ lead, stages, busy, auto, onClose, onOutcome, onMove, onReload, onHistory }: {
  lead: FunnelLead | null; stages: { id: string; name: string }[]; busy: boolean; auto: boolean;
  onClose: () => void; onOutcome: (l: FunnelLead, o: "show" | "no_show" | null) => void; onMove: (l: FunnelLead, s: string | null) => void;
  onReload: () => Promise<void>; onHistory: (meetingId: string) => void;
}) {
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  useEffect(() => { setNote(lead?.note || ""); }, [lead?.email, lead?.note]);
  if (!lead) return <Sheet open={false} onOpenChange={() => onClose()}><SheetContent /></Sheet>;
  const cur = lead.current;
  const started = cur ? Date.parse(cur.start_at) <= Date.now() : false;
  const saveNote = async () => {
    if ((lead.note || "") === note) return;
    try { await gcalCall({ action: "lead_stage", email: lead.email, note }); toast.success("Nota guardada"); await onReload(); } catch (e: any) { toast.error(e.message); }
  };
  const sendNoShow = async () => {
    if (!cur) return;
    setSending(true);
    try { const r = await gcalCall<{ step: string }>({ action: "noshow_send", id: cur.id }); toast.success(`«${r.step}» enviado a ${lead.email}`); await onReload(); }
    catch (e: any) { toast.error(e.message); }
    finally { setSending(false); }
  };
  return (
    <Sheet open onOpenChange={(v) => { if (!v) onClose(); }}>
      <SheetContent className="w-full overflow-y-auto font-sans sm:max-w-md">
        <SheetHeader className="text-left">
          <div className="flex items-center gap-3">
            <Bubble lead={lead} onClick={() => undefined} size={48} side />
            <div className="min-w-0">
              <SheetTitle className="truncate">{lead.name || lead.email}</SheetTitle>
              <SheetDescription className="truncate">{lead.email}</SheetDescription>
            </div>
          </div>
        </SheetHeader>

        <div className="mt-5 space-y-4">
          <div className="flex flex-wrap gap-2">
            <span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary">{PLACE_LABEL[lead.place] || stages.find((s) => s.id === lead.place)?.name || lead.place}</span>
            {lead.rebooked && <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 dark:bg-[rgba(16,185,129,0.15)] px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:text-[#6FF6D0]"><RotateCcw className="h-3 w-3" /> Volvió a agendar</span>}
            <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-xs"><Mail className="h-3 w-3" /> {lead.mails} correo{lead.mails === 1 ? "" : "s"}</span>
          </div>

          {cur && (
            <div className="space-y-2 rounded-xl border border-border p-3">
              <p className="text-sm font-medium">{cur.summary || "Reunión"}</p>
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Clock className="h-3 w-3" /> {when(cur.start_at)}</p>
              {cur.meeting_url && <a href={cur.meeting_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-primary hover:underline"><Video className="h-3 w-3" /> Enlace de la reunión</a>}
              {started ? (
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button size="sm" variant={cur.outcome === "show" ? "default" : "outline"} className={cn("h-9 flex-1 gap-1.5", cur.outcome === "show" && "bg-emerald-600 hover:bg-emerald-700")} disabled={busy} onClick={() => onOutcome(lead, cur.outcome === "show" ? null : "show")}>
                    <Check className="h-4 w-4" /> Show
                  </Button>
                  <Button size="sm" variant={cur.outcome === "no_show" ? "default" : "outline"} className={cn("h-9 flex-1 gap-1.5", cur.outcome === "no_show" && "bg-red-600 hover:bg-red-700")} disabled={busy} onClick={() => onOutcome(lead, cur.outcome === "no_show" ? null : "no_show")}>
                    <UserX className="h-4 w-4" /> No-show
                  </Button>
                </div>
              ) : <p className="text-[11px] text-muted-foreground">Cuando empiece la reunión podrás marcar si se presentó.</p>}
              {cur.last_error && <p className="text-xs text-red-600 dark:text-[#EB8484]">{cur.last_error}</p>}
            </div>
          )}

          {lead.place === "no_show" && (
            <div className="space-y-2 rounded-xl border border-red-200 bg-red-50/60 p-3 dark:border-red-500/30 dark:bg-red-950/20">
              <p className="text-sm font-semibold text-red-800 dark:text-red-300">No se presentó</p>
              <p className="text-xs text-muted-foreground">
                {lead.agenda
                  ? <>Enlace para volver a agendar: <a href={lead.agenda} target="_blank" rel="noreferrer" className="break-all text-primary hover:underline">{lead.agenda}</a> <span className="whitespace-nowrap">({lead.agenda_source}{lead.agenda_from_event ? ", del calendario de donde vino" : ", el de tus ajustes"})</span></>
                  : <>No sé de qué calendario vino: pon tu enlace para agendar en «Diseñar embudo».</>}
              </p>
              <p className="text-xs text-muted-foreground">
                {lead.noshow_sent ? `Ya le hemos escrito ${lead.noshow_sent} ${lead.noshow_sent === 1 ? "vez" : "veces"}. ` : ""}
                {auto ? (lead.noshow_next ? `Ahora sale: ${lead.noshow_next}.` : "El flujo sigue solo hasta que vuelva a agendar.") : "El envío automático está apagado."}
              </p>
              <Button size="sm" className="h-8 gap-1.5" disabled={sending || !lead.agenda} onClick={() => void sendNoShow()}>
                {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />} Reenviar el enlace ahora
              </Button>
            </div>
          )}

          <div className="space-y-1.5">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Etapa</p>
            <Select value={lead.manual_stage || "auto"} onValueChange={(v) => onMove(lead, v === "auto" ? null : v)} disabled={busy}>
              <SelectTrigger aria-label="Etapa del lead"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="auto">Automática (según el calendario)</SelectItem>
                {stages.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                <SelectItem value="lost">Perdido</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Notas</p>
            <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} onBlur={() => void saveNote()} placeholder="Lo que quieras recordar de este lead" aria-label="Notas del lead" />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Reuniones</p>
              {cur && <Button variant="ghost" size="sm" className="h-7 gap-1 text-xs" onClick={() => onHistory(cur.id)}><Mail className="h-3 w-3" /> Ver correos</Button>}
            </div>
            <ul className="space-y-1.5">
              {lead.meetings.map((m) => (
                <li key={m.id} className="flex items-center gap-2 rounded-lg border border-border px-2.5 py-1.5 text-xs">
                  {m.event_status === "cancelled" ? <CalendarX2 className="h-3.5 w-3.5 text-muted-foreground" /> : <CalendarCheck2 className="h-3.5 w-3.5 text-primary" />}
                  <span className="min-w-0 flex-1 truncate">{m.summary || "Reunión"} · {when(m.start_at)}</span>
                  <span className="text-muted-foreground">{m.event_status === "cancelled" ? "cancelada" : m.outcome === "show" ? "show" : m.outcome === "no_show" ? "no-show" : m.partstat === "ACCEPTED" ? "aceptada" : m.partstat === "DECLINED" ? "rechazada" : "sin aceptar"}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** Diseñar el embudo: etapas propias y qué pasa con los no-show. */
function DisenoEmbudo({ conn, data, onSaved }: { conn: GcalStatus; data: FunnelResp; onSaved: (s: GcalStatus) => void }) {
  const [stages, setStages] = useState(data.stages);
  const [url, setUrl] = useState(data.rebook_url || "");
  const [busy, setBusy] = useState(false);
  useEffect(() => { setStages(data.stages); }, [JSON.stringify(data.stages)]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = JSON.stringify(stages) !== JSON.stringify(data.stages);
  const save = async (patch: Record<string, unknown>, msg: string) => {
    setBusy(true);
    try { const s = await gcalCall<GcalStatus>({ action: "settings", ...patch }); onSaved(s); toast.success(msg); }
    catch (e: any) { toast.error(e.message); }
    finally { setBusy(false); }
  };
  const move = (i: number, d: -1 | 1) => setStages((xs) => { const a = [...xs]; [a[i], a[i + d]] = [a[i + d], a[i]]; return a; });
  const noshowOn = conn.noshow_auto !== false;

  return (
    <div className="seg-view" style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div className="seg-card" style={{ padding: 18 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}><span style={{ color: "var(--dk-f-6a1bfd)", display: "flex" }}><Ic d={D.sliders} size={19} /></span><b style={{ fontSize: 17 }}>Capas del embudo</b></div>
        <div style={{ fontSize: 14, color: "var(--dk-f-71717a)", margin: "6px 0 12px" }}>Las cuatro primeras se mueven solas con el calendario. Después de «Show» van las tuyas (propuesta, negociación, cliente…): a esas mueves tú a cada lead desde su ficha.</div>
        <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
          {CORE.map((c, i) => (
            <li key={c.id} style={{ display: "flex", alignItems: "center", gap: 10, background: "var(--dk-b-f7f7fb)", borderRadius: 14, padding: "10px 12px", fontSize: 14 }}>
              <span className="seg-num" style={{ background: "var(--dk-b-e4e2fb)", color: "var(--dk-f-4c1d95)" }}>{i + 1}</span>
              <b style={{ fontWeight: 600 }}>{c.name}</b><span style={{ color: "var(--dk-f-71717a)", fontSize: 13 }}>· {c.hint}</span><span style={{ marginLeft: "auto", fontSize: 12, color: "var(--dk-f-71717a)" }}>automática</span>
            </li>
          ))}
          {stages.map((s, i) => (
            <li key={s.id} style={{ display: "flex", alignItems: "center", gap: 8, border: "1px solid var(--dk-l-eeeef4)", borderRadius: 14, padding: "6px 10px" }}>
              <span className="seg-num">{CORE.length + i + 1}</span>
              <input className="seg-field" aria-label={`Nombre de la etapa ${i + 1}`} value={s.name} maxLength={40} style={{ flex: 1, padding: "7px 10px" }} onChange={(e) => setStages((xs) => xs.map((x) => (x.id === s.id ? { ...x, name: e.target.value } : x)))} />
              <button type="button" className="seg-x" style={{ color: "var(--dk-f-71717a)" }} aria-label="Subir" disabled={i === 0} onClick={() => move(i, -1)}><Ic d={D.up} size={15} /></button>
              <button type="button" className="seg-x" style={{ color: "var(--dk-f-71717a)" }} aria-label="Bajar" disabled={i === stages.length - 1} onClick={() => move(i, 1)}><Ic d={D.down} size={15} /></button>
              <button type="button" className="seg-x" style={{ color: "var(--dk-f-dc2626)" }} aria-label={`Quitar «${s.name}»`} onClick={() => setStages((xs) => xs.filter((x) => x.id !== s.id))}><Ic d={D.trash} size={15} /></button>
            </li>
          ))}
        </ol>
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 8, marginTop: 12 }}>
          <button type="button" className="seg-add" disabled={stages.length >= 8} onClick={() => setStages((xs) => [...xs, { id: `e${Date.now().toString(36)}`, name: "Nueva etapa" }])}><Ic d={D.plus} size={14} sw={2.2} />Añadir etapa</button>
          <button type="button" className="seg-btn" style={{ padding: "9px 14px", fontSize: 14 }} disabled={!dirty || busy} onClick={() => void save({ funnel_stages: stages }, "Embudo guardado")}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}Guardar capas</button>
        </div>
      </div>

      <div className="seg-card" style={{ padding: 18 }}>
        <div style={{ display: "flex", alignItems: "flex-start", gap: 16 }}>
          <div style={{ flex: 1 }}>
            <b style={{ fontSize: 17 }}>Reenviar el enlace a los no-show</b>
            <div style={{ fontSize: 14, color: "var(--dk-f-71717a)", marginTop: 4, lineHeight: 1.5 }}>Al marcar un no-show le escribimos con el enlace del calendario de donde vino la reunión (el «Reprogramar» de Calendly, tu página de Cal.com o de Google…). Se para en cuanto vuelve a agendar.</div>
          </div>
          <button type="button" role="switch" aria-checked={noshowOn} aria-label="Reenviar el enlace a los no-show" className={`seg-sw ${noshowOn ? "on" : "off"}`} disabled={busy} onClick={() => void save({ noshow_auto: !noshowOn }, !noshowOn ? "Reenvío a no-show activado" : "Reenvío a no-show apagado")}><i /></button>
        </div>
        <div style={{ marginTop: 12 }}>
          <div style={{ fontSize: 13.5, fontWeight: 600, marginBottom: 6 }}>Si la reunión no trae enlace, usar este</div>
          <div style={{ display: "flex", gap: 8 }}>
            <input className="seg-field" value={url} onChange={(e) => setUrl(e.target.value)} placeholder={data.calendly_url || "https://calendly.com/tu-usuario/30min"} aria-label="Enlace para agendar por defecto" />
            <button type="button" className="seg-add" disabled={busy || url === (data.rebook_url || "")} onClick={() => void save({ rebook_url: url }, "Enlace guardado")}>Guardar</button>
          </div>
          {data.calendly_url && !data.rebook_url && <p style={{ fontSize: 12.5, color: "var(--dk-f-71717a)", margin: "6px 0 0" }}>Si lo dejas vacío, se usa tu página de Calendly conectada: <a style={{ color: "var(--dk-f-6a1bfd)" }} href={data.calendly_url} target="_blank" rel="noreferrer">{data.calendly_url}</a></p>}
          {!data.auto_send && <p style={{ fontSize: 12.5, color: "var(--dk-f-b45309)", margin: "6px 0 0" }}>Ojo: «Enviar los correos solo» está apagado en Conexiones › Google Calendar, así que no sale nada solo.</p>}
        </div>
      </div>

      <FlujoSinAceptar status={conn} onSaved={onSaved} mode="noshow" />
    </div>
  );
}

/* Estadísticas (10-12-2026): cifras clave y dos reparto-del-total en barra segmentada fina, con su lista de
   cifras al lado. Colores de la marca: azul, ámbar y verde. */
const MAIL_KIND_LABEL: Record<string, string> = { ask: "Pedir que acepte", flow: "Pasos del flujo «sin aceptar»", nudge: "Insistir", thanks: "Gracias", r1d: "Recordatorio día antes", r30: "Aviso 30 min", noshow: "No-show (volver a agendar)" };
const SLOT = { 1: "#1D33FD", 2: "#F59E0B", 3: "#16A34A" } as const;

function SplitBar({ title, total, parts, note }: { title: string; total: number; parts: { label: string; n: number; slot: 1 | 2 | 3 }[]; note?: string }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8 }}>
        <b style={{ fontSize: 15 }}>{title}</b>
        <span style={{ fontSize: 13, color: "var(--dk-f-71717a)" }}>{total} en total</span>
      </div>
      <div style={{ display: "flex", height: 10, width: "100%", gap: 2, overflow: "hidden" }} role="img" aria-label={`${title}: ${parts.map((p) => `${p.label} ${p.n}`).join(", ")}`}>
        {total ? parts.filter((p) => p.n > 0).map((p) => (
          <span key={p.label} title={`${p.label}: ${p.n} (${Math.round((p.n / total) * 100)} %)`} style={{ height: "100%", borderRadius: 4, width: `${(p.n / total) * 100}%`, background: SLOT[p.slot] }} />
        )) : <span style={{ height: "100%", width: "100%", borderRadius: 4, background: "var(--dk-b-f1f1f5)" }} />}
      </div>
      <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 4 }}>
        {parts.map((p) => (
          <li key={p.label} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14 }}>
            <span style={{ width: 10, height: 10, borderRadius: 3, background: SLOT[p.slot], flex: "none" }} aria-hidden />
            <span style={{ flex: 1, color: "var(--dk-f-3f3f46)" }}>{p.label}</span>
            <b style={{ fontVariantNumeric: "tabular-nums" }}>{p.n}</b>
            <span style={{ width: 44, textAlign: "right", color: "var(--dk-f-71717a)", fontVariantNumeric: "tabular-nums" }}>{total ? `${Math.round((p.n / total) * 100)} %` : "—"}</span>
          </li>
        ))}
      </ul>
      {note && <p style={{ fontSize: 12.5, color: "var(--dk-f-71717a)", margin: 0 }}>{note}</p>}
    </div>
  );
}

function Estadisticas({ stats, kinds, leads }: { stats: ReturnType<typeof funnelStats>; kinds: Record<string, number>; leads: number }) {
  const mailRows = Object.entries(kinds).map(([k, n]) => ({ k, n, label: MAIL_KIND_LABEL[k] || k })).sort((a, b) => b.n - a.n);
  const maxMail = Math.max(1, ...mailRows.map((r) => r.n));
  const totalMails = mailRows.reduce((a, r) => a + r.n, 0);
  const tiles = [
    { label: "Aceptan la invitación", v: stats.acceptRate === null ? "—" : `${stats.acceptRate} %`, sub: `${stats.accepted} de ${stats.meetings} reuniones`, c: "#16A34A" },
    { label: "Se presentan (show rate)", v: stats.showRate === null ? "—" : `${stats.showRate} %`, sub: stats.show + stats.noShow ? `${stats.show} show · ${stats.noShow} no-show` : "márcalas para verlo", c: "#1D33FD" },
    { label: "Recuperados tras no-show", v: stats.recoverRate === null ? "—" : `${stats.recoverRate} %`, sub: `${stats.recovered} de ${stats.noShowLeads} volvieron a agendar`, c: "#D97706" },
    { label: "Correos enviados", v: String(totalMails), sub: leads ? `${(totalMails / leads).toFixed(1).replace(".", ",")} por lead` : "—", c: "#6A1BFD" },
  ];
  return (
    <div className="seg-card" style={{ padding: 20, display: "flex", flexDirection: "column", gap: 20 }}>
      <div>
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}><span style={{ color: "var(--dk-f-6a1bfd)", display: "flex" }}><Ic d="M3 3v18h18M8 17V10M13 17V6M18 17v-4" size={19} /></span><b style={{ fontSize: 17 }}>Estadísticas</b></div>
        <div style={{ fontSize: 14, color: "var(--dk-f-71717a)", marginTop: 4 }}>Reuniones de los últimos 4 meses y las próximas, solo con gente de fuera.</div>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(190px, 100%), 1fr))", gap: 12 }}>
        {tiles.map((t) => (
          <div key={t.label} className="seg-metric">
            <div className="k"><i style={{ background: t.c }} />{t.label}</div>
            <div className="v" style={{ fontVariantNumeric: "tabular-nums" }}>{t.v}</div>
            <div style={{ fontSize: 13, color: "var(--dk-f-71717a)" }}>{t.sub}</div>
          </div>
        ))}
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(300px, 100%), 1fr))", gap: 24 }}>
        <SplitBar title="¿Aceptan la invitación?" total={stats.meetings}
          parts={[{ label: "Aceptan", n: stats.accepted, slot: 1 }, { label: "No responden", n: stats.pending, slot: 2 }, { label: "Rechazan", n: stats.declined, slot: 3 }]}
          note={stats.cancelled ? `Aparte, ${stats.cancelled} cancelada${stats.cancelled === 1 ? "" : "s"}.` : undefined} />
        <SplitBar title="¿Se presentan?" total={stats.past}
          parts={[{ label: "Show", n: stats.show, slot: 1 }, { label: "No-show", n: stats.noShow, slot: 2 }, { label: "Sin marcar", n: stats.unmarked, slot: 3 }]}
          note="Reuniones que ya han pasado (sin contar las rechazadas)." />
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <b style={{ fontSize: 15 }}>Correos enviados por tipo</b>
        {!mailRows.length ? <p style={{ fontSize: 13, color: "var(--dk-f-71717a)", margin: 0 }}>Todavía no se ha enviado ninguno.</p> : (
          <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 6 }}>
            {mailRows.map((r) => (
              <li key={r.k} style={{ display: "grid", gridTemplateColumns: "minmax(0,200px) 1fr auto", alignItems: "center", gap: 12, fontSize: 14 }} title={`${r.label}: ${r.n}`}>
                <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", color: "var(--dk-f-3f3f46)" }}>{r.label}</span>
                <span style={{ height: 10, borderRadius: 4, width: `${Math.max(2, (r.n / maxMail) * 100)}%`, background: "linear-gradient(90deg,var(--dk-b-1d33fd),var(--dk-b-6a1bfd))" }} />
                <b style={{ width: 32, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{r.n}</b>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
