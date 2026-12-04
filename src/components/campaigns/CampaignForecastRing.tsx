import { useEffect, useId, useMemo, useRef, useState } from "react";
import { CalendarCheck2, ChevronLeft, ChevronRight, Flag, Pause, Play, Send, Sparkles, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import { fmtDay, reachDate, type Forecast } from "@/lib/campaign-schedule";

/* Previsión con rueda (04-12-2026): un anillo con el % de la campaña contactado. Con el deslizador (o el
   botón de reproducir) se avanza día a día y la rueda va subiendo; al lado, lo que pasa ese día. */

const THRESHOLDS = [50, 70, 80, 90, 100];
const fmtN = (n: number) => Math.round(n).toLocaleString("es-ES");

/** El número de la rueda sube/baja suave (sin animación si se prefiere menos movimiento). */
function useTween(target: number, ms = 380): number {
  const [v, setV] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    const reduce = typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduce || typeof requestAnimationFrame === "undefined") { setV(target); from.current = target; return; }
    const start = performance.now(); const a = from.current;
    let raf = 0;
    const step = (t: number) => {
      const k = Math.min(1, (t - start) / ms);
      const e = 1 - Math.pow(1 - k, 3);
      const x = a + (target - a) * e;
      setV(x); from.current = x;
      if (k < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target, ms]);
  return v;
}

export interface ForecastEventLabel { id: string; text: string; kind: "leads" | "followups" }

interface Props {
  forecast: Forecast;
  total: number;
  pending: number;
  connected: number;
  threshold: number;
  onThreshold: (t: number) => void;
  withScheduled: boolean;
  onWithScheduled: (v: boolean) => void;
  /** id de lote / follow-up programado → texto para el día en que entra. */
  events: Record<string, ForecastEventLabel>;
}

export default function CampaignForecastRing({ forecast, total, pending, connected, threshold, onThreshold, withScheduled, onWithScheduled, events }: Props) {
  // Días que se pueden recorrer: hasta 7 después de llegar al 100 % (mín. 21, máx. 90).
  const days = useMemo(() => {
    const full = forecast.days.findIndex((d) => d.pct >= 100);
    return forecast.days.slice(0, Math.max(21, Math.min(90, full >= 0 ? full + 8 : 90)));
  }, [forecast]);
  const max = days.length - 1;
  const [idx, setIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  useEffect(() => { setIdx((i) => Math.min(i, max)); }, [max]);

  useEffect(() => {
    if (!playing) return;
    const t = window.setInterval(() => {
      setIdx((i) => { if (i >= max) { setPlaying(false); return i; } return i + 1; });
    }, 260);
    return () => window.clearInterval(t);
  }, [playing, max]);

  const day = days[idx] ?? days[0];
  const reach = reachDate(forecast, threshold);
  const reachIdx = reach ? days.findIndex((d) => d.date === reach) : -1;
  const outIdx = forecast.outOfLeads ? days.findIndex((d) => d.date === forecast.outOfLeads) : -1;
  // «Hoy» = cómo está AHORA; el resto de días = cómo queda al acabar ese día.
  const pct = idx === 0 ? forecast.pctNow : day.pct;
  const contactedShown = idx === 0 ? Math.max(0, total - pending) : day.contacted;
  const totalShown = idx === 0 ? total : day.total;
  const pendingShown = idx === 0 ? pending : day.pending;
  const shown = useTween(pct);
  const done = pct >= threshold;

  // Anillo
  const size = 232, stroke = 18, r = (size - stroke) / 2, circ = 2 * Math.PI * r;
  const offset = circ * (1 - Math.min(100, Math.max(0, shown)) / 100);
  const tickA = (threshold / 100) * 2 * Math.PI - Math.PI / 2;
  const tick = { x: size / 2 + r * Math.cos(tickA), y: size / 2 + r * Math.sin(tickA) };
  const gid = useId().replace(/:/g, "");

  const go = (i: number) => { setPlaying(false); setIdx(Math.max(0, Math.min(max, i))); };
  const play = () => { if (idx >= max) setIdx(0); setPlaying((p) => !p); };
  const at = (i: number) => (max > 0 ? (i / max) * 100 : 0);

  const evs = [...day.batches, ...day.stepAdds].map((id) => events[id]).filter(Boolean) as ForecastEventLabel[];
  const markers = days.flatMap((d, i) => [...d.batches, ...d.stepAdds].map((id) => ({ i, kind: events[id]?.kind ?? "leads" })));

  return (
    <section className="rounded-[20px] border border-[#e8eaf5] bg-card p-4 shadow-[0_8px_24px_rgba(82,94,170,.05)] dark:border-border sm:p-6" aria-labelledby="prev-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="prev-title" className="font-display text-lg font-semibold text-foreground">Previsión de envío</h2>
          <p className="text-sm text-muted-foreground">Con {fmtN(total)} leads y {connected} buzón(es) conectado(s). Avanza los días y mira cómo sube.</p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Porcentaje objetivo">
          {THRESHOLDS.map((t) => (
            <button key={t} type="button" onClick={() => onThreshold(t)} aria-pressed={threshold === t}
              className={cn("rounded-full px-3 py-1 text-[13px] font-semibold transition-colors",
                threshold === t ? "bg-[#111633] text-white dark:bg-foreground dark:text-background" : "bg-muted/60 text-muted-foreground hover:text-foreground")}>
              {t} %
            </button>
          ))}
        </div>
      </div>

      <div className="mt-5 grid items-center gap-6 lg:grid-cols-[auto_1fr]">
        {/* ── Rueda ── */}
        <div className="order-1 flex flex-col items-center">
          <div className="relative" style={{ width: size, height: size }}>
            <div aria-hidden className={cn("absolute inset-6 rounded-full blur-2xl transition-colors duration-500", done ? "bg-emerald-400/20" : "bg-[#6a4cff]/15")} />
            <svg width={size} height={size} className="relative -rotate-90" role="img" aria-label={`${Math.round(pct)} % contactado el ${fmtDay(day.date)}`}>
              <defs>
                <linearGradient id={`g${gid}`} x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0%" stopColor="#6a4cff" />
                  <stop offset="60%" stopColor="#8f7bff" />
                  <stop offset="100%" stopColor="#2fc6ee" />
                </linearGradient>
              </defs>
              <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="hsl(var(--muted))" strokeWidth={stroke} />
              <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={`url(#g${gid})`} strokeWidth={stroke}
                strokeDasharray={circ} strokeDashoffset={offset} strokeLinecap="round" />
            </svg>
            {/* marca del objetivo */}
            {threshold < 100 && (
              <span aria-hidden title={`Objetivo ${threshold} %`}
                className={cn("absolute h-4 w-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-card shadow", done ? "bg-emerald-500" : "bg-[#111633] dark:bg-foreground")}
                style={{ left: tick.x, top: tick.y }} />
            )}
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
              <span className="text-[11.5px] font-semibold uppercase tracking-wide text-muted-foreground">{idx === 0 ? "Ahora" : fmtDay(day.date)}</span>
              <span className={cn("font-display text-[52px] font-bold leading-none tabular-nums", done ? "text-emerald-600 dark:text-emerald-400" : "text-foreground")}>
                {Math.round(shown)}<span className="text-2xl">%</span>
              </span>
              <span className="mt-1 text-xs text-muted-foreground">contactado</span>
              {done && <span className="mt-1.5 rounded-full bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">Objetivo {threshold} % ✓</span>}
            </div>
          </div>
        </div>

        {/* ── Ese día ── (en móvil, debajo de los días para mover el deslizador viendo la rueda) */}
        <div className="order-3 min-w-0 space-y-3 lg:order-2">
          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            <Kpi label="Contactados" value={`${fmtN(contactedShown)}`} sub={`de ${fmtN(totalShown)}`} />
            <Kpi label={idx === 0 ? "Envíos previstos hoy" : "Envíos del día"} value={day.sendDay ? fmtN(day.newSent + day.fuSent) : "—"} sub={day.sendDay ? `${fmtN(day.newSent)} nuevos · ${fmtN(day.fuSent)} follow-ups` : "no se envía"} />
            <Kpi label="Leads nuevos" value={fmtN(pendingShown)} sub="por contactar" />
            <Kpi label="Capacidad al día" value={fmtN(forecast.capToday)} sub="correos" />
          </div>
          {evs.length > 0 && (
            <ul className="space-y-1.5">
              {evs.map((e) => (
                <li key={e.id} className={cn("flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium",
                  e.kind === "leads" ? "bg-amber-500/10 text-amber-800 dark:text-amber-300" : "bg-sky-500/10 text-sky-800 dark:text-sky-300")}>
                  {e.kind === "leads" ? <Users className="h-4 w-4 shrink-0" /> : <Send className="h-4 w-4 shrink-0" />} {e.text}
                </li>
              ))}
            </ul>
          )}
          <div className="grid gap-2 sm:grid-cols-2">
            <JumpCard icon={<Flag className="h-4 w-4" />} label={`Llega al ${threshold} %`} value={reach ? fmtDay(reach) : "—"}
              sub={reach ? "aprox." : "no en los próximos 3 meses"} accent onClick={reachIdx >= 0 ? () => go(reachIdx) : undefined} />
            <JumpCard icon={<CalendarCheck2 className="h-4 w-4" />} label="Sin leads nuevos" value={forecast.outOfLeads ? fmtDay(forecast.outOfLeads) : "—"}
              sub={forecast.outOfLeads ? "renueva leads antes" : pending ? "no en los próximos 3 meses" : "ya no quedan"} onClick={outIdx >= 0 ? () => go(outIdx) : undefined} />
          </div>
        </div>

      {/* ── Días ── */}
      <div className="order-2 lg:order-3 lg:col-span-2">
        <div className="flex items-center gap-2">
          <button type="button" onClick={play} aria-label={playing ? "Pausar" : "Reproducir días"}
            className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#6a4cff] to-[#2fc6ee] text-white shadow-[0_6px_16px_rgba(106,76,255,.35)] transition hover:brightness-110">
            {playing ? <Pause className="h-4 w-4" /> : <Play className="ml-0.5 h-4 w-4" />}
          </button>
          <button type="button" onClick={() => go(idx - 1)} disabled={idx <= 0} aria-label="Día anterior"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-border text-foreground transition hover:bg-muted disabled:opacity-40">
            <ChevronLeft className="h-4 w-4" />
          </button>
          <div className="relative min-w-0 flex-1 px-1">
            <input type="range" min={0} max={max} step={1} value={idx} onChange={(e) => go(Number(e.target.value))}
              aria-label="Día de la previsión" aria-valuetext={`${fmtDay(day.date)}, ${Math.round(pct)} %`}
              className="h-2 w-full cursor-pointer accent-[#6a4cff]" />
            {/* marcas: objetivo, sin leads y lo programado */}
            <div aria-hidden className="pointer-events-none relative mt-1 h-3">
              {reachIdx >= 0 && <span className="absolute top-0 h-3 w-[3px] -translate-x-1/2 rounded-full bg-[#111633] dark:bg-foreground" style={{ left: `${at(reachIdx)}%` }} />}
              {outIdx >= 0 && <span className="absolute top-0 h-3 w-[3px] -translate-x-1/2 rounded-full bg-rose-500" style={{ left: `${at(outIdx)}%` }} />}
              {markers.map((m, k) => (
                <span key={k} className={cn("absolute top-0.5 h-2 w-2 -translate-x-1/2 rounded-full", m.kind === "leads" ? "bg-amber-500" : "bg-sky-500")} style={{ left: `${at(m.i)}%` }} />
              ))}
            </div>
            <div className="flex justify-between text-[11px] text-muted-foreground"><span>Hoy</span><span>{fmtDay(days[max]?.date)}</span></div>
          </div>
          <button type="button" onClick={() => go(idx + 1)} disabled={idx >= max} aria-label="Día siguiente"
            className="grid h-9 w-9 shrink-0 place-items-center rounded-full border border-border text-foreground transition hover:bg-muted disabled:opacity-40">
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-muted-foreground">
          <span className="inline-flex flex-wrap items-center gap-3">
            <span className="inline-flex items-center gap-1"><span className="h-3 w-[3px] rounded-full bg-[#111633] dark:bg-foreground" /> llega al {threshold} %</span>
            <span className="inline-flex items-center gap-1"><span className="h-3 w-[3px] rounded-full bg-rose-500" /> sin leads nuevos</span>
            <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-amber-500" /> entran leads</span>
            <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-sky-500" /> entran follow-ups</span>
          </span>
          <label className="inline-flex cursor-pointer items-center gap-1.5">
            <input type="checkbox" checked={withScheduled} onChange={(e) => onWithScheduled(e.target.checked)} className="accent-[#6a4cff]" />
            Contar lo programado
          </label>
        </div>
        <p className="mt-1.5 inline-flex items-start gap-1 text-[11.5px] text-muted-foreground">
          <Sparkles className="mt-0.5 h-3 w-3 shrink-0" /> Estimación con los topes de los buzones, sus días de envío y el reparto entre nuevos y follow-ups. No cuenta respuestas, rebotes ni bajas, que la adelantan.
        </p>
      </div>
      </div>
    </section>
  );
}

function Kpi({ label, value, sub }: { label: string; value: string; sub: string }) {
  return (
    <div className="rounded-2xl border border-border bg-muted/20 p-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="mt-0.5 text-xl font-bold tabular-nums text-foreground">{value}</p>
      <p className="text-[11.5px] leading-snug text-muted-foreground">{sub}</p>
    </div>
  );
}

function JumpCard({ icon, label, value, sub, accent, onClick }: { icon: React.ReactNode; label: string; value: string; sub: string; accent?: boolean; onClick?: () => void }) {
  return (
    <button type="button" onClick={onClick} disabled={!onClick}
      className={cn("flex items-center gap-3 rounded-2xl border p-3 text-left transition-colors enabled:hover:border-primary/50 disabled:cursor-default",
        accent ? "border-primary/30 bg-primary/5" : "border-border bg-muted/20")}>
      <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-xl", accent ? "bg-primary/10 text-primary" : "bg-muted text-foreground")}>{icon}</span>
      <span className="min-w-0">
        <span className="block text-xs text-muted-foreground">{label}</span>
        <span className={cn("block text-lg font-bold tabular-nums", accent ? "text-primary" : "text-foreground")}>{value}</span>
        <span className="block truncate text-[11.5px] text-muted-foreground">{sub}{onClick ? " · ver ese día" : ""}</span>
      </span>
    </button>
  );
}
