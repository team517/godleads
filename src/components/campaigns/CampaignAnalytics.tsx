import { useState, useEffect, useRef, useMemo, lazy, Suspense } from "react";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useProfile } from "@/contexts/ProfileContext";
import { Send, Download, Loader2, X, RotateCcw, History, Check } from "lucide-react";
import { useConfirm } from "@/hooks/useConfirm";
import { fetchCampaignMetrics, fetchBounceBreakdown, formatResetAt, bounceRatePct, type BounceBreakdown } from "@/lib/campaign-metrics";
import { errorText, isMissingRpc } from "@/lib/widget-state";
import { toDayPoints, type DailyRpcRow, type DayPoint } from "@/lib/daily-rows";
import { buildStepRows, totalsFromRpcRow, type StepRow, type StepStatRow, type Totals } from "@/lib/campaign-analytics-rows";
import { openChatbot } from "@/lib/chatbot-events";
import RetryNotice from "@/components/RetryNotice";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import html2canvas from "html2canvas";
import "./campaigns-design.css";
// jsPDF (~350KB) is loaded on demand inside handleDownloadPDF — not at page load.

const CampaignSentLog = lazy(() => import("./CampaignSentLog"));

/** Periodos de la analítica (días). La ficha pide el doble para comparar con el periodo anterior. */
export const ANALYTICS_PERIODS = [
  { days: 7, label: "Últimos 7 días" },
  { days: 14, label: "Últimas 2 semanas" },
  { days: 28, label: "Últimas 4 semanas" },
  { days: 90, label: "Últimos 3 meses" },
];

/* Analítica de la campaña con el diseño de Funnyleads (18-12-2026): periodo, % de la lista
   contactada, Compartir / Diagnosticar / ajustes; tarjetas; «Rendimiento» con dos gráficas (y
   «Comparar» con el periodo anterior); y Por paso · Actividad · Rebotes. Todo con datos reales:
   lo que el diseño enseña y aquí no existe (oportunidades, ganadas, importes) no se pinta. */

interface Props {
  campaignId: string;
  /** La fila de la campaña (nombre, estado) para el informe y el diagnóstico. */
  campaign?: any;
  /** Fila CRUDA de campaign_metrics_v2 de ESTA campaña desde la página (una sola RPC para todas;
   *  respeta "Reiniciar analíticas"). `undefined` = aún no cargada. */
  metrics?: { sent?: unknown; contacted?: unknown; replied?: unknown } | null;
  /** Métricas de la lista (positivas, rebotes, aperturas…). */
  listMetrics?: { positive?: number; bounced?: number; opened?: number; sent?: number } | null;
  /** Leads ya escritos / total de la campaña. */
  progress?: { sent: number; total: number } | null;
  /** Fallo de esa RPC en la página, para decirlo aquí con su Reintentar. */
  metricsError?: string | null;
  onRetryMetrics?: () => void;
  /** Filas de campaign_daily_sends (periodo × 2, para comparar) que pide la ficha. */
  daily?: DailyRpcRow[];
  dailyLoading?: boolean;
  dailyError?: string | null;
  onDailyReload?: () => void;
  /** Tras "Reiniciar analíticas" la página tiene que volver a pedir las métricas. */
  onMetricsStale?: () => void;
  periodDays?: number;
  onPeriodChange?: (days: number) => void;
}

/** Recuentos por paso de ANTES (dos consultas por paso): sólo si el RPC campaign_step_stats aún no existe. */
async function legacyStepCounts(campaignId: string, steps: { id: string }[], since: string | null): Promise<Record<string, { sent: number; replied: number }>> {
  const out: Record<string, { sent: number; replied: number }> = {};
  await Promise.all(steps.map(async (s) => {
    const base = () => supabase.from("sent_emails").select("id", { count: "exact", head: true }).eq("campaign_id", campaignId).eq("campaign_step_id", s.id);
    const sentQ = base().or("sent_at.not.is.null,status.eq.sent");
    const repliedQ = base().not("replied_at", "is", null);
    const [a, b] = await Promise.all([since ? sentQ.gte("sent_at", since) : sentQ, since ? repliedQ.gte("replied_at", since) : repliedQ]);
    out[s.id] = { sent: a.count || 0, replied: b.count || 0 };
  }));
  return out;
}

// Loads any image (data: URL or remote https URL) and re-encodes it as a PNG
// data URL via canvas, so jsPDF can embed it reliably regardless of source
// format (png/jpeg/webp) or origin. Returns null if it can't be loaded.
async function imgToPngDataUrl(src: string): Promise<{ data: string; w: number; h: number } | null> {
  if (!src) return null;
  try {
    const img = new Image();
    img.crossOrigin = "anonymous";
    img.src = src;
    await new Promise<void>((res, rej) => { img.onload = () => res(); img.onerror = () => rej(new Error("load")); });
    const canvas = document.createElement("canvas");
    canvas.width = img.naturalWidth || img.width;
    canvas.height = img.naturalHeight || img.height;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(img, 0, 0);
    return { data: canvas.toDataURL("image/png"), w: canvas.width, h: canvas.height };
  } catch {
    return null;
  }
}

// Miles con punto también en 4 cifras (1.248), como en el diseño (es-ES no agrupa por debajo de 10.000).
const fmt = (n: number) => String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
const pct1 = (n: number) => `${n.toLocaleString("es-ES", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

/** Variación entre periodos: «+18,2%» / «−4,0%»; null si no hay base para comparar. */
function delta(cur: number, prev: number): { txt: string; up: boolean } | null {
  if (prev <= 0) return null;
  const d = ((cur - prev) / prev) * 100;
  return { txt: `${d >= 0 ? "+" : "−"}${Math.abs(d).toLocaleString("es-ES", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`, up: d >= 0 };
}

/** Curva suave (Catmull-Rom → Bézier) por los puntos. */
function smooth(pts: [number, number][]): string {
  if (!pts.length) return "";
  if (pts.length === 1) return `M${pts[0][0]} ${pts[0][1]}`;
  let d = `M${pts[0][0]} ${pts[0][1]}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
    const c1x = p1[0] + (p2[0] - p0[0]) / 6, c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6, c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += ` C${c1x.toFixed(1)} ${c1y.toFixed(1)} ${c2x.toFixed(1)} ${c2y.toFixed(1)} ${p2[0].toFixed(1)} ${p2[1].toFixed(1)}`;
  }
  return d;
}

/** Una gráfica de «Rendimiento» como la del diseño (línea, punto final y, si se pide, el periodo anterior). */
function LineChart({ points, prev, color, area, label, compare }: { points: DayPoint[]; prev: DayPoint[]; color: string; area?: boolean; label: string; compare: boolean; }) {
  const key = color === "#1D33FD" ? "envios" : "respuestas";
  const W = 420, H = 150, top = 20, bottom = 125;
  const vals = points.map((p) => p[key]);
  const prevVals = prev.map((p) => p[key]);
  const max = Math.max(1, ...vals, ...(compare ? prevVals : []));
  const n = Math.max(1, points.length - 1);
  const xy = (v: number, i: number): [number, number] => [(i / n) * W, bottom - (v / max) * (bottom - top)];
  const pts = vals.map((v, i) => xy(v, i));
  const prevPts = prevVals.map((v, i) => xy(v, i));
  const line = smooth(pts);
  const [hover, setHover] = useState<number | null>(null);
  const ticks = points.length ? [0, 1, 2, 3, 4].map((k) => points[Math.round((k / 4) * (points.length - 1))]?.label ?? "") : [];
  const onMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const i = Math.round(((e.clientX - r.left) / r.width) * n);
    setHover(Math.max(0, Math.min(points.length - 1, i)));
  };
  const last = pts[pts.length - 1];
  const h = hover != null ? pts[hover] : null;
  return (
    <div style={{ position: "relative" }}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ width: "100%", height: 150, display: "block", marginTop: 10, overflow: "visible" }} role="img" aria-label={label}
        onMouseMove={onMove} onMouseLeave={() => setHover(null)}>
        <path d="M0 20H420M0 55H420M0 90H420M0 125H420" stroke="#ECECEE" className="dk-grid" strokeDasharray="3 5" vectorEffect="non-scaling-stroke" />
        {compare && prevPts.length > 1 && <path d={smooth(prevPts)} fill="none" stroke={color} strokeOpacity=".35" strokeWidth="2" strokeDasharray="5 5" vectorEffect="non-scaling-stroke" />}
        {area && pts.length > 1 && <path d={`${line} V${H} H0 Z`} fill={color} fillOpacity=".08" />}
        {pts.length > 1 && <path className="fc-draw" d={line} fill="none" stroke={color} strokeWidth="2.5" vectorEffect="non-scaling-stroke" />}
        {h && <path d={`M${h[0]} ${top - 8}V${bottom}`} stroke="#D4D4D8" className="dk-grid" strokeDasharray="3 4" vectorEffect="non-scaling-stroke" />}
      </svg>
      {/* Puntos fuera del SVG estirado para que sean redondos. */}
      {last && pts.length > 0 && hover == null && <span className="fc-dot" style={{ left: `${(last[0] / W) * 100}%`, top: 10 + (last[1] / H) * 150, borderColor: color }} />}
      {h && hover != null && (
        <>
          <span className="fc-dot" style={{ left: `${(h[0] / W) * 100}%`, top: 10 + (h[1] / H) * 150, borderColor: color }} />
          <span className="fc-tip" style={{ left: `${Math.min(86, Math.max(14, (h[0] / W) * 100))}%` }}>
            <b>{fmt(vals[hover])}</b> · {points[hover].full}
            {compare && prevVals[hover] != null && <span style={{ display: "block", color: "var(--dk-f-71717a)" }}>Periodo anterior: {fmt(prevVals[hover])}</span>}
          </span>
        </>
      )}
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "var(--dk-f-52525b)", marginTop: 6 }}>
        {ticks.map((t, i) => <span key={i}>{t}</span>)}
      </div>
    </div>
  );
}

const Info = ({ text }: { text: string }) => <i className="fc-kpi-i" title={text} aria-label={text}>i</i>;

export default function CampaignAnalytics({ campaignId, campaign, metrics, listMetrics, progress, metricsError, onRetryMetrics, daily, dailyLoading, dailyError, onDailyReload, onMetricsStale, periodDays = 28, onPeriodChange }: Props) {
  const { user } = useAuth();
  const { profile } = useProfile();
  // Totales: la fila cruda de campaign_metrics_v2 que da la página (UNA RPC para todas las
  // campañas). Sólo si la página aún no la tiene se pide aquí una vez (misma RPC) — nunca contando
  // filas en el navegador, que PostgREST capa a 1000. Un fallo deja los totales en null ("—" +
  // Reintentar), jamás en ceros.
  const [fallbackTotals, setFallbackTotals] = useState<Totals | null>(null);
  const [fallbackError, setFallbackError] = useState<string | null>(null);
  const totals: Totals | null = totalsFromRpcRow(metrics) ?? fallbackTotals;
  const stats: Totals = totals ?? { contacted: 0, sent: 0, replied: 0 };
  const totalsPending = !totals;
  const totalsError = totals ? null : (metricsError || fallbackError);
  // Periodo actual y anterior: la ficha pide el doble de días.
  const allPoints: DayPoint[] = toDayPoints(daily);
  const curPoints = allPoints.slice(-periodDays);
  const prevPoints = allPoints.length > periodDays ? allPoints.slice(0, allPoints.length - periodDays).slice(-periodDays) : [];
  const dailyPending = daily === undefined && !!dailyLoading;
  const dailyFailed = daily === undefined && !!dailyError;
  const [stepStats, setStepStats] = useState<StepRow[]>([]);
  const [stepsError, setStepsError] = useState<string | null>(null);
  const [campaignName, setCampaignName] = useState(campaign?.name || "");
  const [downloading, setDownloading] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [shareEmail, setShareEmail] = useState("");
  const [shareOpen, setShareOpen] = useState(false);
  const [gearOpen, setGearOpen] = useState(false);
  const [periodOpen, setPeriodOpen] = useState(false);
  const [compare, setCompare] = useState(false);
  const [view, setView] = useState<"steps" | "activity" | "bounces">("steps");
  const analyticsRef = useRef<HTMLDivElement>(null);
  const periodRef = useRef<HTMLDivElement>(null);

  // ── Report branding (logo + color + company) — saved in the browser ──
  const BRAND_KEY = "onepulso_report_branding";
  type Branding = { logo: string | null; color: string; company: string };
  const [branding, setBranding] = useState<Branding>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(BRAND_KEY) || "null");
      if (saved && typeof saved === "object") return { logo: saved.logo ?? null, color: saved.color || "#1D33FD", company: saved.company || "" };
    } catch { /* ignore */ }
    return { logo: null, color: "#1D33FD", company: "" };
  });
  // "Reiniciar analíticas": desde cuándo cuentan los contadores (null = histórico completo).
  const [resetAt, setResetAt] = useState<string | null>(null);
  const [resetting, setResetting] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const confirm = useConfirm();
  // Once the user edits branding by hand, stop auto-overwriting it from the profile.
  const brandManualRef = useRef(false);
  const saveBranding = (b: Branding) => { brandManualRef.current = true; setBranding(b); try { localStorage.setItem(BRAND_KEY, JSON.stringify(b)); } catch { /* quota */ } };

  // Auto-apply the logged-in account's branding (logo / color / company) — set by
  // the admin in the Client Portal — so each client's report is pre-branded with
  // their own identity, without touching anything manually.
  useEffect(() => {
    if (brandManualRef.current) return;
    const pLogo = profile.logo_url;
    const pColor = profile.brand_color;
    const pCompany = profile.company_name;
    if (pLogo || pColor || pCompany) {
      setBranding(prev => ({
        logo: pLogo || prev.logo,
        color: pColor || prev.color,
        company: pCompany || prev.company,
      }));
    }
  }, [profile.logo_url, profile.brand_color, profile.company_name]);
  const onLogoFile = (file: File) => {
    if (file.size > 2_000_000) { toast.error("El logo es muy grande (máx 2 MB)"); return; }
    const reader = new FileReader();
    reader.onload = () => saveBranding({ ...branding, logo: String(reader.result) });
    reader.readAsDataURL(file);
  };
  const hexToRgb = (hex: string): [number, number, number] => {
    const m = /^#?([0-9a-fA-F]{6})$/.exec(hex.trim());
    if (!m) return [29, 51, 253];
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  };

  // Cerrar el desplegable de periodo al pulsar fuera.
  useEffect(() => {
    if (!periodOpen) return;
    const onDown = (e: MouseEvent) => { if (periodRef.current && !periodRef.current.contains(e.target as Node)) setPeriodOpen(false); };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [periodOpen]);

  useEffect(() => {
    let alive = true;
    const load = async () => {
      // Pasos + nombre son tablas diminutas; los recuentos por paso los hace el servidor en UNA
      // llamada (campaign_step_stats) en vez de dos consultas por paso.
      const [stepsRes, campaignRes, stepStatsRes] = await Promise.all([
        supabase.from("campaign_steps").select("id, step_order, subject").eq("campaign_id", campaignId).order("step_order"),
        (supabase as any).from("campaigns").select("name, analytics_reset_at").eq("id", campaignId).single(),
        (supabase as any).rpc("campaign_step_stats", { p_campaign_id: campaignId }),
      ]);
      if (!alive) return;
      const steps = (stepsRes.data || []) as { id: string; step_order: number; subject: string }[];
      setCampaignName(campaignRes.data?.name || "Campaña");
      const since: string | null = campaignRes.data?.analytics_reset_at || null;
      setResetAt(since);

      if (!stepStatsRes?.error && Array.isArray(stepStatsRes?.data)) {
        // Filas por paso + "Other (no step)" salen del propio RPC (envíos sin paso o de pasos
        // borrados), nunca de "total − suma": sin filas fantasma tras un reinicio.
        setStepsError(null);
        setStepStats(buildStepRows(steps, stepStatsRes.data as StepStatRow[]));
      } else if (isMissingRpc(stepStatsRes?.error)) {
        // Migración aún sin aplicar: los recuentos de siempre, para no dejar la sección vacía.
        const counts = await legacyStepCounts(campaignId, steps, since);
        if (!alive) return;
        setStepsError(null);
        setStepStats(steps.map((s) => ({ ...s, sent: counts[s.id]?.sent ?? 0, replied: counts[s.id]?.replied ?? 0 })));
      } else {
        setStepsError(errorText(stepStatsRes?.error));
      }
    };
    load();
    return () => { alive = false; };
  }, [campaignId, reloadKey]);

  // Totales de reserva (sólo si la página no los pasó): misma RPC, una vez. Un error NO se
  // convierte en ceros: se guarda y se enseña con Reintentar.
  const hasParentMetrics = !!metrics;
  useEffect(() => {
    if (hasParentMetrics || !user) return;
    let alive = true;
    fetchCampaignMetrics(supabase as any, user.id).then(({ data, error }) => {
      if (!alive) return;
      if (error || !Array.isArray(data)) { setFallbackError(errorText(error)); return; }
      const m = data.find((r: any) => r.campaign_id === campaignId);
      if (!m) { setFallbackError("La campaña no aparece en las métricas"); return; }
      setFallbackError(null);
      setFallbackTotals(totalsFromRpcRow(m));
    });
    return () => { alive = false; };
  }, [campaignId, user, hasParentMetrics, reloadKey]);
  const retryTotals = () => { if (onRetryMetrics) onRetryMetrics(); if (!hasParentMetrics) setReloadKey((k) => k + 1); };

  // ── Rebotes: desglose (RPC de la lista) y los últimos correos rebotados de ESTA campaña ──
  const [bounceInfo, setBounceInfo] = useState<{ breakdown: BounceBreakdown | null; rows: { id: string; to_email: string; bounced_at: string | null; error_message: string | null }[]; error: string | null } | null>(null);
  useEffect(() => {
    if (view !== "bounces" || !user) return;
    let alive = true;
    (async () => {
      const [bd, list] = await Promise.all([
        fetchBounceBreakdown(supabase as any, user.id).catch(() => ({} as Record<string, BounceBreakdown>)),
        supabase.from("sent_emails").select("id, to_email, bounced_at, error_message").eq("campaign_id", campaignId).not("bounced_at", "is", null).order("bounced_at", { ascending: false }).limit(50),
      ]);
      if (!alive) return;
      setBounceInfo({ breakdown: bd[campaignId] ?? null, rows: (list.data || []) as any[], error: list.error ? errorText(list.error) : null });
    })();
    return () => { alive = false; };
  }, [view, campaignId, user, reloadKey]);

  // Reiniciar = poner una marca de tiempo; NO se borra ningún correo ni respuesta (el motor los
  // necesita para no repetir pasos y el Unibox para sus hilos). Se puede deshacer cuando se quiera.
  const setAnalyticsReset = async (value: string | null) => {
    setResetting(true);
    const { error } = await (supabase as any).from("campaigns").update({ analytics_reset_at: value }).eq("id", campaignId);
    setResetting(false);
    if (error) { toast.error(`No se pudo ${value ? "reiniciar" : "restaurar"}: ${error.message}`); return; }
    setResetAt(value);
    setReloadKey((k) => k + 1);
    // La gráfica y las métricas las tiene la página: que las vuelva a pedir con el nuevo corte.
    onDailyReload?.();
    onMetricsStale?.();
    toast.success(value ? "Analíticas reiniciadas: los contadores empiezan de cero" : "Histórico completo restaurado");
  };
  const handleResetAnalytics = async () => {
    setGearOpen(false);
    const ok = await confirm({
      title: "Reiniciar analíticas",
      description: "Los contadores de esta campaña (enviados, contactados, respuestas, gráfica y pasos) empezarán de cero desde ahora. No se borra ningún correo ni respuesta y el envío sigue exactamente igual. Podrás volver a ver el histórico completo cuando quieras.",
      confirmText: "Reiniciar",
    });
    if (ok) await setAnalyticsReset(new Date().toISOString());
  };

  const captureAnalytics = async (): Promise<string> => {
    if (!analyticsRef.current) throw new Error("No hay analítica que capturar");
    const canvas = await html2canvas(analyticsRef.current, {
      // Match the surface the cards are actually painted on. Hardcoding white made
      // the capture unreadable in dark mode (light text on a white canvas).
      backgroundColor:
        getComputedStyle(document.documentElement).getPropertyValue("--background").trim()
          ? `hsl(${getComputedStyle(document.documentElement).getPropertyValue("--background").trim()})`
          : "#ffffff",
      scale: 2,
      useCORS: true,
    });
    return canvas.toDataURL("image/png");
  };

  const handleDownloadPDF = async () => {
    setDownloading(true);
    try {
      const imgData = await captureAnalytics();
      const { default: jsPDF } = await import("jspdf");
      const pdf = new jsPDF("landscape", "mm", "a4");
      const pageWidth = pdf.internal.pageSize.getWidth();
      const pageHeight = pdf.internal.pageSize.getHeight();
      const [br, bg, bb] = hexToRgb(branding.color);

      // Branded top accent bar
      pdf.setFillColor(br, bg, bb);
      pdf.rect(0, 0, pageWidth, 5, "F");

      // Logo (keeps aspect ratio, max 14mm tall). Works for both uploaded data
      // URLs and the client's profile logo URL (re-encoded to PNG for jsPDF).
      let headerY = 18;
      if (branding.logo) {
        const logo = await imgToPngDataUrl(branding.logo);
        if (logo) {
          const ratio = logo.w && logo.h ? logo.w / logo.h : 3;
          const h = 14;
          const w = Math.min(h * ratio, 60);
          pdf.addImage(logo.data, "PNG", 14, 9, w, h);
          headerY = 9 + h + 7;
        }
      }

      // Title in brand color + company / date
      pdf.setFontSize(18);
      pdf.setTextColor(br, bg, bb);
      pdf.text(`Analítica — ${campaignName}`, 14, headerY);
      pdf.setFontSize(10);
      pdf.setTextColor(120);
      const meta = `${branding.company ? branding.company + " · " : ""}Generado el ${new Date().toLocaleDateString("es", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" })}`;
      pdf.text(meta, 14, headerY + 7);

      // Image
      const topOffset = headerY + 13;
      const imgWidth = pageWidth - 28;
      const imgHeight = (imgWidth * analyticsRef.current!.offsetHeight) / analyticsRef.current!.offsetWidth;
      const finalHeight = Math.min(imgHeight, pageHeight - topOffset - 8);
      pdf.addImage(imgData, "PNG", 14, topOffset, imgWidth, finalHeight);

      pdf.save(`analytics-${campaignName.replace(/\s+/g, "-").toLowerCase()}.pdf`);
      toast.success("PDF descargado");
    } catch (e: any) {
      toast.error(`Error al generar PDF: ${e.message}`);
    }
    setDownloading(false);
  };

  const handleShareEmail = async () => {
    if (!shareEmail.trim() || !user) return;
    setSharing(true);
    try {
      const { data: { session } } = await supabase.auth.getSession();

      // Get first available email account to send from
      const { data: accounts } = await supabase
        .from("email_accounts")
        .select("id")
        .eq("user_id", user.id)
        .eq("status", "connected")
        .limit(1);

      if (!accounts || accounts.length === 0) {
        toast.error("No tienes cuentas de email conectadas para enviar");
        setSharing(false);
        return;
      }

      const replyRate = stats.contacted > 0 ? ((Math.min(stats.replied, stats.contacted) / stats.contacted) * 100).toFixed(1) : "0";

      const htmlBody = `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <h2 style="color: #1a1a1a;">Analítica — ${campaignName}</h2>
          <p style="color: #666; font-size: 14px;">Informe generado el ${new Date().toLocaleDateString("es", { day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit" })}</p>

          <table style="width: 100%; border-collapse: collapse; margin: 20px 0;">
            <tr>
              <td style="padding: 12px; text-align: center; border: 1px solid #eee;">
                <div style="font-size: 24px; font-weight: bold; color: #1D33FD;">${stats.contacted}</div>
                <div style="font-size: 12px; color: #888;">Contactados</div>
              </td>
              <td style="padding: 12px; text-align: center; border: 1px solid #eee;">
                <div style="font-size: 24px; font-weight: bold; color: #2563EB;">${stats.sent}</div>
                <div style="font-size: 12px; color: #888;">Emails enviados</div>
              </td>
              <td style="padding: 12px; text-align: center; border: 1px solid #eee;">
                <div style="font-size: 24px; font-weight: bold; color: #16A34A;">${stats.replied}</div>
                <div style="font-size: 12px; color: #888;">Respuestas (${replyRate}%)</div>
              </td>
            </tr>
          </table>

          ${stepStats.length > 0 ? `
            <h3 style="color: #1a1a1a; font-size: 14px;">Analítica por paso</h3>
            <table style="width: 100%; border-collapse: collapse;">
              <tr style="background: #f5f5f5;">
                <th style="padding: 8px; text-align: left; font-size: 12px;">Paso</th>
                <th style="padding: 8px; text-align: left; font-size: 12px;">Asunto</th>
                <th style="padding: 8px; text-align: center; font-size: 12px;">Enviados</th>
                <th style="padding: 8px; text-align: center; font-size: 12px;">Respuestas</th>
              </tr>
              ${stepStats.map(s => `
                <tr>
                  <td style="padding: 8px; font-size: 13px; border-bottom: 1px solid #eee;">${s._other ? "Otros" : `Paso ${s.step_order}`}</td>
                  <td style="padding: 8px; font-size: 13px; border-bottom: 1px solid #eee; color: #666;">${s.subject}</td>
                  <td style="padding: 8px; text-align: center; font-size: 13px; border-bottom: 1px solid #eee;">${s.sent}</td>
                  <td style="padding: 8px; text-align: center; font-size: 13px; border-bottom: 1px solid #eee;">${s.replied}</td>
                </tr>
              `).join("")}
            </table>
          ` : ""}

          <p style="margin-top: 24px; font-size: 12px; color: #aaa;">Enviado desde tu plataforma de cold email</p>
        </div>
      `;

      const resp = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/send-email`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session?.access_token}` },
        body: JSON.stringify({
          account_id: accounts[0].id,
          to_email: shareEmail.trim(),
          subject: `Analítica — ${campaignName}`,
          body: htmlBody,
        }),
      });
      const result = await resp.json();
      if (result.error) toast.error(result.error);
      else {
        toast.success(`Analítica enviada a ${shareEmail}`);
        setShareEmail("");
        setShareOpen(false);
      }
    } catch (e: any) {
      toast.error(`Error: ${e.message}`);
    }
    setSharing(false);
  };

  // ── Números de las tarjetas ──
  const sum = (pts: DayPoint[], k: "envios" | "respuestas") => pts.reduce((s, p) => s + p[k], 0);
  const curSent = sum(curPoints, "envios"), prevSent = sum(prevPoints, "envios");
  const curRep = sum(curPoints, "respuestas"), prevRep = sum(prevPoints, "respuestas");
  const dSent = prevPoints.length ? delta(curSent, prevSent) : null;
  const dRep = prevPoints.length ? delta(curRep, prevRep) : null;
  const positive = Number(listMetrics?.positive) || 0;
  const bounced = Number(listMetrics?.bounced) || 0;
  const opened = Number(listMetrics?.opened) || 0;
  const hasList = !!listMetrics;
  const listPct = progress && progress.total > 0 ? Math.min(100, Math.round((progress.sent / progress.total) * 100)) : null;
  const replyRate = stats.contacted > 0 ? (Math.min(stats.replied, stats.contacted) / stats.contacted) * 100 : 0;

  type Kpi = { label: string; info: string; value: string; dot: string; size?: number; color?: string; delta?: string; deltaColor?: string; note?: string };
  const dash = "—";
  const kpis: Kpi[] = [
    { label: "Secuencias iniciadas", info: "Personas a las que esta campaña ya ha escrito.", value: totalsPending ? dash : fmt(stats.contacted), dot: "#1D33FD", note: progress && progress.total > 0 ? `de ${fmt(progress.total)} leads en la campaña` : "leads en la campaña" },
    { label: "Enviados", info: "Emails enviados por la campaña (todos los pasos).", value: totalsPending ? dash : fmt(stats.sent), dot: "#2563EB", delta: dSent?.txt, deltaColor: dSent?.up ? "var(--dk-f-0c7a4b)" : "var(--dk-f-b91c1c)", note: dSent ? `total · ${fmt(curSent)} en ${periodDays} días vs. los ${periodDays} anteriores` : "total de la campaña" },
    opened > 0
      ? { label: "Tasa de apertura", info: "Personas que abrieron el email.", value: pct1(stats.sent > 0 ? (opened / stats.sent) * 100 : 0), dot: "#EAB308", note: `${fmt(opened)} aperturas` }
      : { label: "Tasa de apertura", info: "Sin píxel de seguimiento: los emails llegan mejor a la bandeja principal.", value: "Desactivada", dot: "#EAB308", size: 24, color: "var(--dk-f-71717a)", note: "mejor entregabilidad" },
    { label: "Respuestas únicas", info: "Personas que han respondido (una por persona).", value: totalsPending ? dash : fmt(stats.replied), dot: "#16A34A", delta: dRep?.txt ?? (stats.contacted > 0 ? `${pct1(replyRate)} de los contactados` : undefined), deltaColor: dRep ? (dRep.up ? "var(--dk-f-0c7a4b)" : "var(--dk-f-b91c1c)") : "var(--dk-f-52525b)", note: dRep ? `total · ${fmt(curRep)} en ${periodDays} días vs. los ${periodDays} anteriores` : undefined },
    { label: "Positivas", info: "Respuestas marcadas como interesadas.", value: hasList ? fmt(positive) : dash, dot: "#22C55E", delta: hasList && stats.replied > 0 ? `${pct1((positive / stats.replied) * 100)} de las respuestas` : undefined, deltaColor: "var(--dk-f-52525b)" },
    { label: "Rebotados", info: "Emails que no se pudieron entregar por la dirección del lead.", value: hasList ? fmt(bounced) : dash, dot: "#EF4444", delta: hasList && stats.sent + bounced > 0 ? `${pct1(bounceRatePct(bounced, stats.sent))} de los intentos` : undefined, deltaColor: hasList && bounceRatePct(bounced, stats.sent) > 3 ? "var(--dk-f-b91c1c)" : "var(--dk-f-52525b)" },
  ];

  const periodLabel = ANALYTICS_PERIODS.find((p) => p.days === periodDays)?.label || `Últimos ${periodDays} días`;

  const diagnose = () => {
    const parts = [
      `Diagnostica mi campaña «${campaignName || "sin nombre"}».`,
      totalsPending ? "" : `Lleva ${fmt(stats.sent)} emails enviados a ${fmt(stats.contacted)} personas, con ${fmt(stats.replied)} respuestas (${pct1(replyRate)}).`,
      hasList ? `Positivas: ${fmt(positive)}. Rebotes: ${fmt(bounced)}.` : "",
      stepStats.filter((s) => !s._other).length ? `Por paso: ${stepStats.filter((s) => !s._other).map((s) => `paso ${s.step_order} ${fmt(s.sent)} enviados / ${fmt(s.replied)} respuestas`).join("; ")}.` : "",
      "¿Qué está fallando y qué cambiarías para conseguir más respuestas?",
    ];
    openChatbot(parts.filter(Boolean).join(" "));
  };

  const stepRows = useMemo(() => stepStats, [stepStats]);

  return (
    <div style={{ display: "flex", flexDirection: "column" }}>
      {resetAt && (
        <div className="fc-banner fc-banner-ok" style={{ marginBottom: 14, justifyContent: "space-between", flexWrap: "wrap", fontWeight: 500, fontSize: 14 }} role="status">
          <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <History className="h-4 w-4" />
            Analíticas reiniciadas: contando desde el <b>{formatResetAt(resetAt)}</b>. No se ha borrado nada.
          </span>
          <button type="button" className="fc-crumb-link" style={{ fontWeight: 700 }} disabled={resetting} onClick={() => setAnalyticsReset(null)}>
            Ver histórico completo
          </button>
        </div>
      )}

      {/* Barra superior */}
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <div style={{ position: "relative" }} ref={periodRef}>
          <button type="button" className="fc-ghost" style={{ borderRadius: 12, padding: "10px 14px", gap: 10 }} aria-expanded={periodOpen} onClick={() => setPeriodOpen((v) => !v)}>
            {periodLabel} <span style={{ color: "var(--dk-f-71717a)" }}>▾</span>
          </button>
          {periodOpen && (
            <div className="fc-dd" role="listbox" aria-label="Periodo" style={{ right: "auto", minWidth: 220 }}>
              {ANALYTICS_PERIODS.map((p) => (
                <button key={p.days} type="button" role="option" aria-selected={p.days === periodDays} className="fc-opt" onClick={() => { onPeriodChange?.(p.days); setPeriodOpen(false); }}>
                  <span style={{ flex: 1 }}>{p.label}</span>
                  {p.days === periodDays && <Check className="h-4 w-4" style={{ color: "var(--dk-f-1d33fd)" }} />}
                </button>
              ))}
            </div>
          )}
        </div>
        {listPct != null && (
          <>
            <span style={{ fontSize: 14, fontWeight: 600 }}>{listPct}%</span>
            <span className="fc-bar" style={{ width: 120 }}><i style={{ width: `${listPct}%`, background: "var(--dk-b-1d33fd)" }} /></span>
            <span style={{ fontSize: 13.5, color: "var(--dk-f-71717a)" }}>de la lista contactada</span>
          </>
        )}
        <span style={{ marginLeft: "auto", display: "flex", gap: 12, flexWrap: "wrap" }}>
          <Popover open={shareOpen} onOpenChange={setShareOpen}>
            <PopoverTrigger asChild>
              <button type="button" className="fc-ghost" style={{ borderRadius: 12, padding: "9px 14px" }}>
                <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 12v7a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-7M16 6l-4-4-4 4M12 2v13" /></svg>
                Compartir analítica
              </button>
            </PopoverTrigger>
            <PopoverContent className="w-80 p-3" align="end">
              <p className="mb-2 text-xs font-medium">Enviar analítica por email</p>
              <div className="flex gap-2">
                <Input placeholder="email@ejemplo.com" className="h-8 text-sm" value={shareEmail} onChange={(e) => setShareEmail(e.target.value)} onKeyDown={(e) => e.key === "Enter" && handleShareEmail()} aria-label="Email al que enviar la analítica" />
                <button type="button" className="fc-btn-solid" style={{ padding: "0 10px", height: 32 }} onClick={handleShareEmail} disabled={sharing || totalsPending || !shareEmail.trim()} aria-label="Enviar">
                  {sharing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                </button>
              </div>
              <p className="mt-2 text-[11px] text-muted-foreground">Se enviará un informe con las métricas de la campaña desde tu primera cuenta conectada.</p>
            </PopoverContent>
          </Popover>
          <button type="button" className="fc-ghost" style={{ borderRadius: 12, padding: "9px 14px" }} onClick={diagnose}>
            <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 12h4l3-8 4 16 3-8h4" /></svg>
            Diagnosticar
          </button>
          <Popover open={gearOpen} onOpenChange={setGearOpen}>
            <PopoverTrigger asChild>
              <button type="button" aria-label="Ajustes" title="Ajustes" className="fc-ghost" style={{ width: 42, height: 42, padding: 0, justifyContent: "center", borderRadius: 12 }}>
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z" /><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" /></svg>
              </button>
            </PopoverTrigger>
            <PopoverContent className="w-80 space-y-3 p-3" align="end">
              <button type="button" className="fc-opt" onClick={handleDownloadPDF} disabled={downloading || totalsPending}>
                {downloading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />} Descargar PDF
              </button>
              <button type="button" className="fc-opt" onClick={() => void handleResetAnalytics()} disabled={resetting} title="Poner los contadores de esta campaña a cero (no borra nada)">
                {resetting ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />} Reiniciar analíticas
              </button>
              <div className="space-y-2 border-t border-border pt-3">
                <p className="text-xs font-semibold">Marca del informe</p>
                <div className="flex items-center gap-2">
                  {branding.logo && (
                    <div className="flex items-center gap-1">
                      <img src={branding.logo} alt="logo" className="h-9 max-w-[90px] rounded border border-border/60 object-contain" />
                      <button type="button" onClick={() => saveBranding({ ...branding, logo: null })} className="text-muted-foreground hover:text-destructive" title="Quitar logo" aria-label="Quitar logo">
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  )}
                  <input type="file" accept="image/png,image/jpeg,image/jpg,image/webp" aria-label="Logo del informe" onChange={(e) => { const f = e.target.files?.[0]; if (f) onLogoFile(f); }}
                    className="text-[11px] file:mr-2 file:rounded file:border-0 file:bg-muted file:px-2 file:py-1 file:text-[11px]" />
                </div>
                <div className="flex items-center justify-between">
                  <label className="text-[12px] text-muted-foreground" htmlFor="fc-brand-color">Color de marca</label>
                  <div className="flex items-center gap-2">
                    <input id="fc-brand-color" type="color" value={branding.color} onChange={(e) => saveBranding({ ...branding, color: e.target.value })} className="h-7 w-9 cursor-pointer rounded border border-border/60 bg-transparent p-0" />
                    <span className="text-[11px] text-muted-foreground">{branding.color}</span>
                  </div>
                </div>
                <Input value={branding.company} onChange={(e) => saveBranding({ ...branding, company: e.target.value })} placeholder="Nombre de tu empresa" aria-label="Nombre de empresa" className="h-8 text-sm" />
                <p className="text-[11px] text-muted-foreground">Se guarda solo y se aplica al PDF.</p>
              </div>
            </PopoverContent>
          </Popover>
        </span>
      </div>
      {totalsError && <RetryNotice what="las métricas" error={totalsError} onRetry={retryTotals} className="mt-3 text-[13px]" />}

      {/* Contenido que se captura para el PDF */}
      <div ref={analyticsRef} style={{ display: "flex", flexDirection: "column" }}>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(150px, 1fr))", gap: 14, marginTop: 18 }}>
          {kpis.map((k, i) => (
            <div key={k.label} className="fc-kpi" style={{ animationDelay: `${i * 40}ms` }}>
              <div style={{ display: "flex", alignItems: "flex-start", gap: 8, fontSize: 15, color: "var(--dk-f-27272a)", lineHeight: 1.3 }}>
                <span style={{ width: 9, height: 9, borderRadius: 2, background: k.dot, display: "block", marginTop: 5, flex: "none" }} />
                <span style={{ flex: 1 }}>{k.label}</span>
                <Info text={k.info} />
              </div>
              <div style={{ marginTop: "auto", fontSize: k.size ?? 40, fontWeight: 600, color: k.color ?? "var(--dk-f-18181b)", letterSpacing: "-.01em" }}>{k.value}</div>
              {k.delta && <div style={{ fontSize: 14, color: k.deltaColor ?? "var(--dk-f-52525b)", marginTop: 4 }}>{k.delta}</div>}
              {k.note && <div style={{ fontSize: 14, color: "var(--dk-f-52525b)" }}>{k.note}</div>}
            </div>
          ))}
        </div>

        {/* Rendimiento */}
        <div className="fc-panel" style={{ padding: "22px 26px", marginTop: 16 }}>
          <div style={{ display: "flex", alignItems: "flex-start", gap: 12 }}>
            <div>
              <div style={{ fontSize: 18, fontWeight: 600 }}>Rendimiento</div>
              <div style={{ fontSize: 15, color: "var(--dk-f-52525b)", marginTop: 2 }}>Métricas de la campaña en el tiempo · {periodLabel.toLowerCase()}</div>
            </div>
            <button type="button" className={cn("fc-ghost", compare && "on")} aria-pressed={compare} disabled={!prevPoints.length}
              style={{ marginLeft: "auto", borderRadius: 12, padding: "8px 14px", ...(compare ? { borderColor: "var(--dk-l-1d33fd)", color: "var(--dk-f-1d33fd)", background: "var(--dk-b-f1f3ff)" } : {}) }}
              title={prevPoints.length ? "Ver el periodo anterior con línea discontinua" : undefined} onClick={() => setCompare((v) => !v)}>
              ⇄ Comparar
            </button>
          </div>
          {dailyError && onDailyReload && <RetryNotice what="la gráfica diaria" error={dailyError} onRetry={onDailyReload} stale={daily !== undefined} className="mt-3" />}
          {dailyPending ? (
            <div style={{ height: 200, marginTop: 18 }} className="animate-pulse rounded-xl bg-muted/50" />
          ) : dailyFailed ? (
            <div style={{ height: 200, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 14, color: "var(--dk-f-71717a)" }}>Gráfica no disponible ahora mismo.</div>
          ) : (
            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(320px, 100%), 1fr))", gap: 40, marginTop: 18 }}>
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 15, flexWrap: "wrap" }}>
                  <span style={{ width: 9, height: 9, borderRadius: "50%", background: "var(--dk-b-1d33fd)", display: "block" }} />Enviados
                  <b style={{ fontSize: 18, fontWeight: 600, marginLeft: 4 }}>{fmt(curSent)}</b>
                  {dSent && <span style={{ fontSize: 13, color: dSent.up ? "var(--dk-f-0c7a4b)" : "var(--dk-f-b91c1c)", fontWeight: 600 }}>{dSent.up ? "↗" : "↘"} {dSent.txt.replace(/^[+−]/, "")}</span>}
                </div>
                {curSent === 0 && curRep === 0 && !compare
                  ? <div style={{ height: 150, marginTop: 10, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 14, color: "var(--dk-f-71717a)", border: "1px dashed var(--dk-l-e4e4e7)", borderRadius: 14 }}>Aún no hay envíos en este periodo.</div>
                  : <LineChart points={curPoints} prev={prevPoints} color="#1D33FD" label="Enviados por día" compare={compare} />}
              </div>
              <div>
                <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 15, flexWrap: "wrap" }}>
                  <span style={{ width: 9, height: 9, borderRadius: "50%", background: "var(--dk-b-16a34a)", display: "block" }} />Respuestas
                  <b style={{ fontSize: 18, fontWeight: 600, marginLeft: 4 }}>{fmt(curRep)}</b>
                  {dRep && <span style={{ fontSize: 13, color: dRep.up ? "var(--dk-f-0c7a4b)" : "var(--dk-f-b91c1c)", fontWeight: 600 }}>{dRep.up ? "↗" : "↘"} {dRep.txt.replace(/^[+−]/, "")}</span>}
                </div>
                {curSent === 0 && curRep === 0 && !compare
                  ? <div style={{ height: 150, marginTop: 10, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 14, color: "var(--dk-f-71717a)", border: "1px dashed var(--dk-l-e4e4e7)", borderRadius: 14 }}>Aún no hay respuestas en este periodo.</div>
                  : <LineChart points={curPoints} prev={prevPoints} color="#16A34A" area label="Respuestas por día" compare={compare} />}
              </div>
            </div>
          )}
        </div>

        <div className="fc-seg2" role="tablist" aria-label="Detalle" style={{ marginTop: 22, alignSelf: "flex-start" }} data-html2canvas-ignore>
          <button type="button" role="tab" aria-selected={view === "steps"} className={view === "steps" ? "on" : ""} onClick={() => setView("steps")}>Por paso</button>
          <button type="button" role="tab" aria-selected={view === "activity"} className={view === "activity" ? "on" : ""} onClick={() => setView("activity")}>Actividad</button>
          <button type="button" role="tab" aria-selected={view === "bounces"} className={view === "bounces" ? "on" : ""} onClick={() => setView("bounces")}>Rebotes</button>
        </div>

        {view === "steps" && (
          <>
            {stepsError && <RetryNotice what="la analítica por paso" error={stepsError} onRetry={() => setReloadKey((k) => k + 1)} className="mt-3" />}
            <div className="fc-panel" style={{ borderRadius: 14, marginTop: 12, overflowX: "auto" }}>
              <table className="fc-table" style={{ minWidth: 720 }}>
                <thead><tr><th>Paso</th><th>Asunto</th><th>Enviados</th><th>Respuestas</th><th>Tasa de respuesta</th></tr></thead>
                <tbody>
                  {stepRows.length === 0 ? (
                    <tr><td colSpan={5} style={{ color: "var(--dk-f-71717a)", textAlign: "center", padding: "28px 16px" }}>Aún no hay pasos en la secuencia.</td></tr>
                  ) : stepRows.map((s) => (
                    <tr key={s.id} style={s._other ? { background: "var(--dk-b-fafafb)" } : undefined}>
                      <td style={{ fontWeight: 600 }}>{s._other ? "Otros" : `Paso ${s.step_order}`}</td>
                      <td style={{ color: "var(--dk-f-52525b)", maxWidth: 360, overflow: "hidden", textOverflow: "ellipsis" }} title={s.subject}>{s.subject || <span style={{ color: "var(--dk-f-a1a1aa)" }}>Mismo hilo (sin asunto)</span>}</td>
                      <td>{fmt(s.sent)}</td>
                      <td>{fmt(s.replied)}</td>
                      <td>{s.sent > 0 ? pct1((s.replied / s.sent) * 100) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      {view === "activity" && (
        <div style={{ marginTop: 12 }}>
          <Suspense fallback={<div className="py-10 text-center text-sm text-muted-foreground">Cargando…</div>}>
            <CampaignSentLog campaignId={campaignId} />
          </Suspense>
        </div>
      )}

      {view === "bounces" && (
        <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 12 }}>
          {!bounceInfo ? (
            <div className="py-10 text-center text-sm text-muted-foreground">Cargando…</div>
          ) : (
            <>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 12 }}>
                {[
                  { t: "Buzón inexistente", v: bounceInfo.breakdown?.recipient_gone ?? null, c: "#EF4444", i: "La dirección no existe: quítala de tus listas." },
                  { t: "Temporales", v: bounceInfo.breakdown?.temporary ?? null, c: "#F59E0B", i: "Buzón lleno o servidor ocupado: se puede volver a intentar." },
                  { t: "Bloqueo del servidor", v: bounceInfo.breakdown?.policy ?? null, c: "#6A1BFD", i: "Lista negra o reputación del emisor: no cuenta como rebote del lead." },
                  { t: "Otros", v: bounceInfo.breakdown?.other ?? null, c: "#71717A", i: "Otros motivos." },
                ].map((b) => (
                  <div key={b.t} className="fc-panel" style={{ padding: "14px 16px" }} title={b.i}>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14, color: "var(--dk-f-3f3f46)" }}><span style={{ width: 8, height: 8, borderRadius: 2, background: b.c }} />{b.t}</div>
                    <div style={{ fontSize: 28, fontWeight: 600, marginTop: 6 }}>{b.v == null ? "—" : fmt(b.v)}</div>
                  </div>
                ))}
              </div>
              {bounceInfo.error && <RetryNotice what="los rebotes" error={bounceInfo.error} onRetry={() => setReloadKey((k) => k + 1)} />}
              <div className="fc-panel" style={{ borderRadius: 14, overflowX: "auto" }}>
                <table className="fc-table" style={{ minWidth: 640 }}>
                  <thead><tr><th>Email</th><th>Fecha</th><th>Motivo</th></tr></thead>
                  <tbody>
                    {bounceInfo.rows.length === 0 ? (
                      <tr><td colSpan={3} style={{ color: "var(--dk-f-71717a)", textAlign: "center", padding: "28px 16px" }}>Sin rebotes en esta campaña.</td></tr>
                    ) : bounceInfo.rows.map((r) => (
                      <tr key={r.id}>
                        <td style={{ fontWeight: 500 }}>{r.to_email}</td>
                        <td style={{ color: "var(--dk-f-52525b)" }}>{r.bounced_at ? new Date(r.bounced_at).toLocaleString("es-ES", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "—"}</td>
                        <td style={{ color: "var(--dk-f-52525b)", maxWidth: 420, overflow: "hidden", textOverflow: "ellipsis" }} title={r.error_message || undefined}>{r.error_message || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {bounceInfo.rows.length >= 50 && <span className="fc-note">Se muestran los 50 rebotes más recientes.</span>}
            </>
          )}
        </div>
      )}
    </div>
  );
}
