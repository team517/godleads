// Fueguito de calentamiento (warm-up) al lado de cada cuenta de correo (01-12-2026).
//
// Estados (siempre los REALES de Instantly; el vigilante los refresca cada 10 min):
//   · Calentando  → llama en color (degradado Funnyleads). Solo si Instantly confirma warm-up activo.
//   · En pausa    → llama ámbar, con el motivo (conexión, warm-up parado…). Se reintenta solo.
//   · Activando   → llama en color latiendo, mientras se da de alta y se enciende.
//   · Apagado     → llama gris. Al pulsar: "Activar calentamiento".
// La llama es el dibujo del diseño (public/brand/warmup-flame*.webp). Nada dice "Instantly".
import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Loader2, Mail, Inbox, ShieldCheck, Send, Check, Info, X, Power, TrendingUp, TrendingDown, RefreshCw, BarChart3, ChevronDown, PauseCircle, PlugZap, Flame } from "lucide-react";
import { toast } from "sonner";

export interface WarmupDay { date: string; sent: number; received: number; inbox: number; spam: number }
export interface WarmupDetail {
  ok: boolean; enrolled: boolean; requested?: boolean; warming?: boolean; autoEnabling?: boolean; connOk?: boolean; banned?: boolean;
  reason?: string | null; statusLabel?: string; tone?: "warm" | "paused";
  score?: number | null; healthLabel?: string | null; startedAt?: string | null; perDayTarget?: number | null;
  total?: { sent: number; received: number; inbox: number; spam: number };
  today?: { sent: number; received: number; inbox: number; spam: number };
  days?: WarmupDay[];
}

const FLAME = "/brand/warmup-flame.webp";
const FLAME_PAUSED = "/brand/warmup-flame-paused.webp";
const GRAD_TEXT = "linear-gradient(90deg,#7C3AED 0%,#A855F7 45%,#EC4899 100%)";
const GRAD_BAR = "linear-gradient(90deg,#8B5CF6 0%,#6366F1 45%,#38BDF8 100%)";
const GRAD_BTN = "linear-gradient(90deg,#2FC6EE 0%,#8B6BFF 55%,#FF6FC5 100%)";

type Look = "warm" | "paused" | "activating" | "off" | "banned";
const isBanned = (ws: number | null | undefined) => ws === -1 || ws === -3;

/** La llama del diseño en el estado que toque. */
function FlameImg({ look, size }: { look: Look; size: number }) {
  const src = look === "paused" || look === "banned" ? FLAME_PAUSED : FLAME;
  const style: React.CSSProperties = look === "off" ? { filter: "grayscale(1)", opacity: 0.45 }
    : look === "banned" ? { filter: "grayscale(0.55)", opacity: 0.6 } : {};
  return (
    <img src={src} alt="" width={size} height={size} draggable={false}
      className={look === "activating" ? "animate-pulse" : undefined}
      style={{ width: size, height: size, objectFit: "contain", ...style }} />
  );
}

function Pill({ children, tone = "green" }: { children: React.ReactNode; tone?: "green" | "amber" }) {
  const cls = tone === "amber" ? "bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300" : "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300";
  return <span className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[12.5px] font-semibold ${cls}`}>{children}</span>;
}

function StatCard({ icon, label, value, sub, badge, highlight }: { icon: React.ReactNode; label: string; value: string; sub?: string; badge?: React.ReactNode; highlight?: boolean }) {
  return (
    <div className={`relative flex gap-4 rounded-2xl border bg-white p-4 dark:bg-card sm:p-5 ${highlight ? "border-[#C4B5FD] shadow-[0_6px_20px_rgba(124,58,237,0.10)] ring-1 ring-[#EDE9FE] dark:border-primary/50 dark:ring-primary/20" : "border-[#ECE8F6] dark:border-border"}`}>
      <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-[#F1EDFF] text-[#7C3AED] dark:bg-primary/15 dark:text-primary sm:h-14 sm:w-14">{icon}</span>
      <div className="min-w-0 pt-0.5">
        <div className="text-[14px] font-semibold text-[#0F172B] dark:text-foreground sm:text-[15px]">{label}</div>
        <div className="text-[28px] font-extrabold leading-tight tracking-tight text-[#0F172B] dark:text-foreground sm:text-[32px]">{value}</div>
        {sub && <div className="text-[13px] text-[#45556C] dark:text-muted-foreground">{sub}</div>}
      </div>
      {badge && <div className="absolute right-4 top-4 sm:right-5 sm:top-5">{badge}</div>}
    </div>
  );
}

/** Los últimos 7 días (con ceros los que no tengan envíos), para que el gráfico tenga siempre su forma. */
function last7(days: WarmupDay[]): WarmupDay[] {
  const map = new Map(days.map((d) => [d.date, d]));
  const out: WarmupDay[] = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date(Date.now() - i * 86400000).toISOString().slice(0, 10);
    out.push(map.get(d) || { date: d, sent: 0, received: 0, inbox: 0, spam: 0 });
  }
  return out;
}

/** Barras en degradado + línea de evolución con sus puntos y área, como el diseño. */
function WarmupChart({ days }: { days: WarmupDay[] }) {
  const W = 640, H = 230, padL = 34, padR = 8, padT = 14, padB = 30;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  // Eje con saltos "redondos" (5, 10, 20, 25, 50…): 0-10-20-30-40 como el diseño.
  const maxV = Math.max(20, ...days.map((d) => d.sent));
  const stepRaw = maxV / 4;
  const step = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000].find((c) => c >= stepRaw) || Math.ceil(stepRaw / 1000) * 1000;
  const niceMax = step * 4;
  const ticks = [0, 1, 2, 3, 4].map((k) => step * k);
  const slot = plotW / days.length;
  const barW = Math.min(64, slot * 0.68);
  const x = (i: number) => padL + slot * i + slot / 2;
  const y = (v: number) => padT + plotH - (v / niceMax) * plotH;
  const pts = days.map((d, i) => `${x(i)},${y(d.sent)}`).join(" ");
  const area = `M${x(0)},${y(0)} L${days.map((d, i) => `${x(i)},${y(d.sent)}`).join(" L")} L${x(days.length - 1)},${y(0)} Z`;
  const fmt = (d: string) => new Date(`${d}T12:00:00`).toLocaleDateString("es-ES", { day: "numeric", month: "short" }).replace(".", "");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label="Envíos de calentamiento por día">
      <defs>
        <linearGradient id="flw-bar" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#9B6BFF" /><stop offset="55%" stopColor="#8B9BFF" /><stop offset="100%" stopColor="#7DD3FC" />
        </linearGradient>
        <linearGradient id="flw-area" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#8B5CF6" stopOpacity="0.16" /><stop offset="100%" stopColor="#8B5CF6" stopOpacity="0" />
        </linearGradient>
      </defs>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} stroke="#ECEAF5" strokeWidth="1" className="dk-grid" />
          <text x={padL - 10} y={y(t) + 4} textAnchor="end" fontSize="12" fill="#475569" className="dk-axis">{t}</text>
        </g>
      ))}
      {days.map((d, i) => {
        const h = Math.max(0, y(0) - y(d.sent));
        return h > 0 ? <rect key={`b${d.date}`} x={x(i) - barW / 2} y={y(d.sent)} width={barW} height={h} rx="9" fill="url(#flw-bar)" /> : null;
      })}
      <path d={area} fill="url(#flw-area)" />
      <polyline fill="none" stroke="#7C3AED" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" points={pts} />
      {days.map((d, i) => <circle key={`p${d.date}`} cx={x(i)} cy={y(d.sent)} r="5.5" fill="#fff" stroke="#7C3AED" strokeWidth="3" />)}
      {days.map((d, i) => <text key={`x${d.date}`} x={x(i)} y={H - 8} textAnchor="middle" fontSize="12.5" fill="#475569" className="dk-axis">{fmt(d.date)}</text>)}
    </svg>
  );
}

const STEPS = ["Conectando el buzón", "Encendiendo el calentamiento", "Comprobando que calienta"];

export function WarmupFlame({ accountId, enrolled: enrolledProp, requested, status, connStatus, onChanged }: {
  accountId: string; enrolled: boolean; requested?: boolean; status?: number | null; connStatus?: number | null; onChanged?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<WarmupDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<"activate" | "recover" | "off" | null>(null);
  const [step, setStep] = useState(0);
  // Estado que se ve en la lista (se actualiza al momento al activar, sin recargar).
  const [st, setSt] = useState({ enrolled: enrolledProp, requested: !!requested, ws: status ?? null, conn: connStatus ?? null });
  useEffect(() => { setSt({ enrolled: enrolledProp, requested: !!requested, ws: status ?? null, conn: connStatus ?? null }); }, [enrolledProp, requested, status, connStatus]);

  const look: Look = busy === "activate" || busy === "recover" ? "activating"
    : st.enrolled ? (st.ws == null ? "activating" : isBanned(st.ws) ? "banned" : st.ws === 1 && (st.conn == null || st.conn === 1) ? "warm" : "paused")
    : st.requested ? "activating" : "off";

  const pollRef = useRef<number | null>(null);
  const stopPoll = () => { if (pollRef.current) { window.clearTimeout(pollRef.current); pollRef.current = null; } };
  useEffect(() => () => stopPoll(), []);

  const load = useCallback(async (silent = false) => {
    if (!silent) { setLoading(true); setError(null); }
    try {
      const { data: d, error: e } = await supabase.functions.invoke("instantly-warmup-detail", { body: { account_id: accountId } });
      if (e) throw e;
      const det = d as WarmupDetail;
      setData(det);
      if (det.enrolled) setSt((p) => ({ ...p, enrolled: true, ws: det.warming ? 1 : (p.ws === 1 ? 0 : p.ws ?? 0), conn: det.connOk === false ? -1 : 1 }));
      else setSt((p) => ({ ...p, enrolled: false, requested: !!det.requested }));
      // Mientras se esté activando o reencendiendo, se vuelve a mirar sola cada pocos segundos.
      stopPoll();
      if ((det.enrolled && !det.warming && det.autoEnabling) || (!det.enrolled && det.requested)) {
        pollRef.current = window.setTimeout(() => { void load(true); }, 7000);
      }
    } catch (err: any) {
      if (!silent) setError(err?.message || "No se pudo cargar el calentamiento");
    } finally { if (!silent) setLoading(false); }
  }, [accountId]);

  const openPanel = () => { setOpen(true); void load(); };
  useEffect(() => { if (!open) stopPoll(); }, [open]);

  const activate = useCallback(async (recover = false) => {
    setBusy(recover ? "recover" : "activate"); setStep(0);
    const t1 = window.setTimeout(() => setStep(1), 3500);
    const t2 = window.setTimeout(() => setStep(2), 9000);
    try {
      const { data: d, error: e } = await supabase.functions.invoke("instantly-warmup-activate", { body: { account_id: accountId, recover } });
      if (e) throw e;
      const r = d as { ok?: boolean; active?: boolean; inInstantly?: boolean; noSlots?: boolean; error?: string | null };
      if (r.active) { toast.success("Calentamiento activado"); setSt((p) => ({ ...p, enrolled: true, requested: true, ws: 1, conn: 1 })); }
      else if (r.noSlots) toast.error("No quedan plazas de calentamiento disponibles.");
      else if ((r as { banned?: boolean }).banned) { toast.message("Este buzón tiene el calentamiento desactivado por baja reputación; no se puede reactivar."); setSt((p) => ({ ...p, enrolled: true, requested: true, ws: -1 })); }
      else if (r.inInstantly) { toast.message("Buzón conectado. El calentamiento se está encendiendo…"); setSt((p) => ({ ...p, enrolled: true, requested: true, ws: 0 })); }
      else { toast.message("No se pudo conectar ahora. Queda en pausa y se reintenta solo."); setSt((p) => ({ ...p, requested: true })); }
      onChanged?.();
      await load(true);
    } catch (err: any) {
      toast.error(err?.message || "No se pudo activar el calentamiento");
    } finally { window.clearTimeout(t1); window.clearTimeout(t2); setBusy(null); }
  }, [accountId, load, onChanged]);

  // Vetados: la vía que sí funciona es el Slow ramp de la plataforma (envíos bajos que suben poco a poco).
  const [rampBusy, setRampBusy] = useState(false);
  const [rampOn, setRampOn] = useState(false);
  const recoverReputation = useCallback(async () => {
    setRampBusy(true);
    try {
      const { error: e } = await supabase.from("email_accounts").update({
        warmup_enabled: true, warmup_increment: 1, warmup_day: 2, warmup_limit: 15, daily_limit: 15,
        warmup_started_at: new Date().toISOString(),
      } as any).eq("id", accountId);
      if (e) throw e;
      setRampOn(true);
      toast.success("Slow ramp activado: empieza con 2 envíos al día y sube de 1 en 1 hasta 15.");
      onChanged?.();
    } catch (err: any) { toast.error(err?.message || "No se pudo activar el Slow ramp"); }
    finally { setRampBusy(false); }
  }, [accountId, onChanged]);

  const deactivate = useCallback(async () => {
    if (!window.confirm("¿Desconectar el calentamiento de este buzón? Se apaga el warm-up y se quita.")) return;
    setBusy("off");
    try {
      const { error: e } = await supabase.functions.invoke("instantly-warmup-deactivate", { body: { account_id: accountId } });
      if (e) throw e;
      stopPoll(); setData(null); setOpen(false);
      setSt({ enrolled: false, requested: false, ws: null, conn: null });
      toast.success("Calentamiento desconectado");
      onChanged?.();
    } catch (err: any) { toast.error(err?.message || "No se pudo desconectar"); }
    finally { setBusy(null); }
  }, [accountId, onChanged]);

  // ── Cálculos para el panel (todos con datos reales) ──
  const enrolledView = !!data?.enrolled;
  const warming = !!data?.warming;
  const total = data?.total; const today = data?.today;
  const days7 = last7(data?.days || []);
  const inboxPct = total && total.sent > 0 ? Math.round((total.inbox / total.sent) * 100) : null;
  const spamPct = total && total.sent > 0 ? Math.round((total.spam / total.sent) * 100) : null;
  const sentOk = !!today && today.sent > 0 && (data?.perDayTarget ? today.sent >= data.perDayTarget * 0.8 : true);
  const recvDelta = (() => {
    const a = days7[6], b = days7[5];
    if (!a || !b || b.received <= 0) return null;
    return Math.round(((a.received - b.received) / b.received) * 100);
  })();
  const progressDays = data?.startedAt ? Math.max(1, Math.round((Date.now() - Date.parse(data.startedAt)) / 86400000)) : null;
  const maturity = progressDays != null ? Math.min(100, Math.round((progressDays / 30) * 100)) : 0;
  const score = data?.score ?? null;
  const panelLook: Look = enrolledView ? (warming ? "warm" : data?.banned ? "banned" : data?.autoEnabling ? "activating" : "paused") : look;
  const health = !warming ? { t: data?.banned ? "Desactivado" : data?.autoEnabling ? "Activando" : "En pausa", tone: "amber" as const, icon: data?.autoEnabling ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <PauseCircle className="h-3.5 w-3.5" /> }
    : score != null && score >= 80 ? { t: "Óptima", tone: "green" as const, icon: <Check className="h-3.5 w-3.5" /> }
    : score != null && score >= 50 ? { t: "Mejorando", tone: "amber" as const, icon: <TrendingUp className="h-3.5 w-3.5" /> }
    : { t: "Calentando", tone: "green" as const, icon: <Check className="h-3.5 w-3.5" /> };

  const Header = () => (
    <div className="flex items-start gap-4">
      <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl sm:h-16 sm:w-16"
        style={{ background: "linear-gradient(145deg,var(--dk-b-f4f0ff),var(--dk-b-e9e3ff))", boxShadow: "0 6px 18px var(--dk-s-7c3aed29)" }}>
        <FlameImg look={panelLook === "off" ? "warm" : panelLook} size={40} />
      </span>
      <div className="min-w-0 flex-1 pt-0.5">
        <h2 className="text-[22px] font-extrabold tracking-tight text-[#0F172B] dark:text-foreground sm:text-[26px]">Warmup <span className="font-bold">(Calentamiento)</span></h2>
        <p className="text-[14px] text-[#45556C] dark:text-muted-foreground sm:text-[15px]">Mejora la reputación de tu cuenta con actividad real y gradual.</p>
      </div>
      <button onClick={() => setOpen(false)} aria-label="Cerrar"
        className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[#E5E1F3] bg-white text-[#334155] transition-colors hover:bg-[#F6F4FD] dark:hover:bg-[#232939] dark:border-border dark:bg-card dark:text-foreground">
        <X className="h-5 w-5" />
      </button>
    </div>
  );

  const DisconnectLink = () => (
    <button type="button" onClick={deactivate} disabled={busy === "off"}
      className="inline-flex items-center gap-1.5 text-[13px] font-medium text-[#64748B] dark:text-[#ABB5C3] transition-colors hover:text-destructive disabled:opacity-60">
      {busy === "off" ? <><Loader2 className="h-3.5 w-3.5 animate-spin" /> Desconectando…</> : <><Power className="h-3.5 w-3.5" /> Desconectar calentamiento</>}
    </button>
  );

  return (
    <>
      <button type="button" onClick={openPanel}
        title={look === "warm" ? "Calentando — ver cómo va" : look === "banned" ? "No disponible: calentamiento desactivado por baja reputación" : look === "paused" ? "En pausa — ver por qué" : look === "activating" ? "Activando el calentamiento…" : "Activar calentamiento"}
        aria-label={look === "warm" ? "Calentamiento activo" : look === "banned" ? "Calentamiento no disponible" : look === "paused" ? "Calentamiento en pausa" : look === "activating" ? "Activando calentamiento" : "Activar calentamiento"}
        className="inline-flex shrink-0 items-center justify-center rounded-md p-0.5 transition-transform hover:scale-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40">
        <FlameImg look={look} size={20} />
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[94vh] max-w-[680px] gap-0 overflow-y-auto rounded-[28px] border-[#ECE8F6] p-0 dark:border-border [&>button.absolute]:hidden"
          style={{ background: "linear-gradient(180deg,var(--dk-b-ffffff) 0%,var(--dk-b-faf8ff) 100%)" }}>
          <div className="space-y-5 p-5 sm:p-7 dark:bg-card">
            <Header />

            {loading && !data && <div className="flex items-center justify-center gap-2 py-16 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Cargando…</div>}
            {error && !data && <div className="py-12 text-center text-sm text-destructive">{error}</div>}

            {/* ── Apagado / activando: activar ── */}
            {data && !enrolledView && (
              <div className="relative overflow-hidden rounded-[24px] border border-[#EBE6FB] px-6 py-8 text-center dark:border-border"
                style={{ background: "linear-gradient(120deg,var(--dk-b-f5f2ff) 0%,var(--dk-b-efeaff) 55%,var(--dk-b-f4f0ff) 100%)" }}>
                <div className="mx-auto mb-3 flex justify-center" style={{ filter: busy ? "drop-shadow(0 16px 22px rgba(99,102,241,.35))" : undefined }}>
                  <FlameImg look={busy || st.requested ? "activating" : "off"} size={96} />
                </div>
                {busy || st.requested ? (
                  <div className="mx-auto max-w-sm space-y-2.5 text-left">
                    {STEPS.map((s, i) => {
                      const done = busy ? i < step : false, now = busy ? i === step : i === 0;
                      return (
                        <div key={s} className={`flex items-center gap-3 rounded-xl border bg-white/80 px-3.5 py-2.5 text-[14px] dark:bg-white/5 ${now ? "border-[#C4B5FD] dark:border-[#46338F] text-[#0F172B] dark:text-foreground" : "border-[#ECE8F6] text-[#64748B] dark:text-[#ABB5C3] dark:border-border"}`}>
                          {done ? <Check className="h-4 w-4 text-emerald-500 dark:text-[#77F3CA]" /> : now ? <Loader2 className="h-4 w-4 animate-spin text-[#7C3AED] dark:text-[#AA80F3]" /> : <span className="h-4 w-4 rounded-full border-2 border-[#DDD6FE] dark:border-[#43338F]" />}
                          {s}
                        </div>
                      );
                    })}
                    {!busy && <p className="pt-1 text-center text-[13px] text-[#64748B] dark:text-[#ABB5C3]">Se está activando en segundo plano. Esto se actualiza solo.</p>}
                  </div>
                ) : (
                  <>
                    <h3 className="text-[20px] font-extrabold tracking-tight text-[#0F172B] dark:text-foreground">Activa el calentamiento de este buzón</h3>
                    <p className="mx-auto mt-1.5 max-w-md text-[14.5px] text-[#45556C] dark:text-muted-foreground">Se conecta con los mismos datos con los que lo subiste y empieza a calentar solo, con actividad real y gradual.</p>
                    <button type="button" onClick={() => activate(false)}
                      className="mt-5 inline-flex items-center gap-2 rounded-2xl px-6 py-3 text-[15px] font-bold text-white shadow-[0_10px_24px_rgba(139,107,255,0.35)] transition-transform hover:scale-[1.02]"
                      style={{ background: GRAD_BTN }}>
                      <Flame className="h-4 w-4" /> Activar calentamiento
                    </button>
                  </>
                )}
              </div>
            )}

            {/* ── Dentro del calentamiento: el panel del diseño ── */}
            {data && enrolledView && (
              <>
                {/* Estado + progreso + llama + salud */}
                <div className="relative overflow-hidden rounded-[24px] border border-[#EBE6FB] p-5 dark:border-border sm:p-6"
                  style={{ background: "linear-gradient(120deg,var(--dk-b-f6f3ff) 0%,var(--dk-b-efeaff) 55%,var(--dk-b-f3efff) 100%)" }}>
                  <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 600 200" preserveAspectRatio="none" aria-hidden="true">
                    <path d="M200,0 C300,10 330,120 440,110 C520,103 560,40 600,30 L600,0 Z" fill="#FFFFFF" opacity="0.5" className="dark:opacity-[.06]" />
                  </svg>
                  <div className="relative grid items-center gap-4 sm:grid-cols-[1fr_auto_auto]">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-[14.5px] font-medium text-[#45556C] dark:text-muted-foreground">
                        <span className="h-2.5 w-2.5 rounded-full" style={{ background: warming ? "var(--dk-b-10b981)" : "var(--dk-b-f59e0b)" }} /> Estado
                      </div>
                      <div className="mt-0.5 text-[28px] font-extrabold tracking-tight text-[#0F172B] dark:text-foreground sm:text-[30px]">{warming ? "Calentando" : data.banned ? "No disponible" : "En pausa"}</div>
                      {!warming && data.reason && <p className="mt-0.5 text-[13px] text-amber-700 dark:text-amber-300">{data.reason}</p>}
                      <div className="mt-3 inline-flex items-center gap-1.5 rounded-full border border-[#ECE8FB] bg-white px-3 py-1 text-[13px] text-[#45556C] dark:border-border dark:bg-white/5 dark:text-muted-foreground">
                        Progreso del warmup <Info className="h-3.5 w-3.5" />
                      </div>
                      <div className="mt-2.5 h-3 w-full max-w-[300px] overflow-hidden rounded-full border border-[#ECE8FB] bg-white dark:border-border dark:bg-white/10">
                        <div className="h-full rounded-full transition-[width] duration-700" style={{ width: `${Math.max(warming ? 6 : 3, maturity)}%`, background: GRAD_BAR }} />
                      </div>
                    </div>
                    <div className="hidden justify-center sm:flex" style={{ filter: "drop-shadow(0 18px 24px rgba(99,102,241,0.33))" }}>
                      <FlameImg look={panelLook} size={124} />
                    </div>
                    <div className="rounded-2xl border border-white bg-white/75 px-5 py-4 text-center shadow-[0_10px_28px_rgba(124,58,237,0.12)] backdrop-blur dark:border-white/10 dark:bg-white/5">
                      <div className="flex items-center justify-center gap-1 text-[13.5px] font-medium text-[#45556C] dark:text-muted-foreground">Salud de la cuenta <Info className="h-3.5 w-3.5" /></div>
                      <div className="mt-1 text-[42px] font-extrabold leading-none" style={{ background: GRAD_TEXT, WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent" }}>
                        {score != null ? `${score}%` : "—"}
                      </div>
                      <div className="mt-2.5 flex justify-center"><Pill tone={health.tone}>{health.icon}{health.t}</Pill></div>
                    </div>
                  </div>
                </div>

                {/* En pausa: reactivar ya (además se reintenta solo) */}
                {/* Vetado por la red de calentamiento: se explica, sin botón (reactivarlo no es posible). */}
                {!warming && data.banned && (
                  <div className="flex flex-col gap-3 rounded-2xl border border-amber-200 bg-amber-50/70 px-4 py-3 dark:border-amber-500/30 dark:bg-amber-500/10 sm:flex-row sm:items-center sm:justify-between">
                    <p className="flex items-start gap-2 text-[13.5px] text-amber-800 dark:text-amber-300">
                      <PauseCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>Este buzón no puede entrar en la red de calentamiento. Lo que sí funciona: bajar sus envíos y subirlos poco a poco para que recupere reputación.</span>
                    </p>
                    <button type="button" onClick={recoverReputation} disabled={rampBusy || rampOn}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-xl px-4 py-2 text-[13.5px] font-bold text-white shadow-sm disabled:opacity-60" style={{ background: GRAD_BTN }}>
                      {rampBusy ? <><Loader2 className="h-4 w-4 animate-spin" /> Aplicando…</> : rampOn ? <><Check className="h-4 w-4" /> Slow ramp activado</> : <><TrendingUp className="h-4 w-4" /> Recuperar con Slow ramp</>}
                    </button>
                  </div>
                )}

                {!warming && !data.autoEnabling && !data.banned && (
                  <div className="flex flex-col items-start justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/70 px-4 py-3 dark:border-amber-500/30 dark:bg-amber-500/10 sm:flex-row sm:items-center">
                    <p className="flex items-center gap-2 text-[13.5px] text-amber-800 dark:text-amber-300">
                      {data.connOk === false ? <PlugZap className="h-4 w-4 shrink-0" /> : <PauseCircle className="h-4 w-4 shrink-0" />}
                      {data.connOk === false ? "Se reconecta solo. Puedes reconectarlo ahora." : "Se reactiva solo. Puedes reactivarlo ahora."}
                    </p>
                    <button type="button" onClick={() => activate(data.connOk === false)} disabled={!!busy}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-xl px-4 py-2 text-[13.5px] font-bold text-white shadow-sm disabled:opacity-60" style={{ background: GRAD_BTN }}>
                      {busy === "activate" || busy === "recover" ? <><Loader2 className="h-4 w-4 animate-spin" /> {STEPS[step]}…</> : <><RefreshCw className="h-4 w-4" /> {data.connOk === false ? "Reconectar" : "Reactivar"}</>}
                    </button>
                  </div>
                )}

                {/* Tarjetas */}
                <div className="grid gap-3 sm:grid-cols-2 sm:gap-4">
                  <StatCard icon={<Send className="h-6 w-6" strokeWidth={1.8} />} label="Enviados hoy" value={String(today?.sent ?? 0)} highlight={sentOk}
                    sub={data.perDayTarget ? `Objetivo: ${data.perDayTarget}/día` : undefined}
                    badge={sentOk ? <span className="flex h-8 w-8 items-center justify-center rounded-full bg-emerald-500 text-white shadow-sm"><Check className="h-[18px] w-[18px]" strokeWidth={3} /></span> : undefined} />
                  <StatCard icon={<Mail className="h-6 w-6" strokeWidth={1.8} />} label="Recibidos hoy" value={String(today?.received ?? 0)}
                    badge={recvDelta != null ? (
                      <div className="flex flex-col items-end gap-1">
                        <Pill tone={recvDelta >= 0 ? "green" : "amber"}>{recvDelta >= 0 ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}{recvDelta >= 0 ? "+" : ""}{recvDelta}%</Pill>
                        <span className="text-[12px] text-[#64748B] dark:text-[#ABB5C3]">vs. ayer</span>
                      </div>
                    ) : undefined} />
                  <StatCard icon={<Inbox className="h-6 w-6" strokeWidth={1.8} />} label="A bandeja (total)" value={String(total?.inbox ?? 0)}
                    sub={`de ${total?.sent ?? 0} enviados`} badge={inboxPct != null ? <Pill>{inboxPct}%</Pill> : undefined} />
                  <StatCard icon={<ShieldCheck className="h-6 w-6" strokeWidth={1.8} />} label="A spam (total)" value={String(total?.spam ?? 0)}
                    sub={`de ${total?.sent ?? 0} enviados`} badge={spamPct != null ? <Pill tone={spamPct > 5 ? "amber" : "green"}>{spamPct}%</Pill> : undefined} />
                </div>

                {/* Gráfico */}
                <div>
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#F1EDFF] text-[#7C3AED] dark:bg-primary/15 dark:text-primary"><BarChart3 className="h-4 w-4" /></span>
                      <span className="text-[16px] font-bold text-[#0F172B] dark:text-foreground sm:text-[17px]">Envíos de calentamiento (últimos 7 días)</span>
                    </div>
                    <span className="inline-flex items-center gap-2 rounded-xl border border-[#E5E1F3] bg-white px-3.5 py-2 text-[13.5px] text-[#334155] dark:border-border dark:bg-card dark:text-foreground">
                      Últimos 7 días <ChevronDown className="h-4 w-4" />
                    </span>
                  </div>
                  <WarmupChart days={days7} />
                </div>

                {/* Pie */}
                <div className="flex flex-col items-center gap-2.5">
                  <div className="inline-flex flex-wrap items-center justify-center gap-x-2 gap-y-1 rounded-full bg-[#F6F4FD] px-4 py-2 text-[13.5px] text-[#45556C] dark:bg-white/5 dark:text-muted-foreground">
                    <Info className="h-4 w-4" />
                    {data.startedAt ? (
                      <>
                        <span>Calentando desde el {new Date(data.startedAt).toLocaleDateString("es-ES", { day: "numeric", month: "long" })}</span>
                        <span className="text-[#94A3B8] dark:text-[#AEB9C9]">•</span>
                        <span>Progreso:</span>
                        <span className="rounded-md bg-[#EDE9FE] px-2 py-0.5 font-semibold text-[#6D28D9] dark:bg-primary/20 dark:text-primary">{progressDays} {progressDays === 1 ? "día" : "días"}</span>
                      </>
                    ) : <span>El calentamiento empieza en cuanto se confirme el encendido.</span>}
                  </div>
                  <DisconnectLink />
                </div>
              </>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
