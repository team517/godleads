import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from "react";
import { BarChart3, CalendarDays, ChevronLeft, ChevronRight, Flag, Layers, Mail, Pause, Play, Send, Sparkles, Users } from "lucide-react";
import { cn } from "@/lib/utils";
import { fmtDay, reachDate, type Forecast } from "@/lib/campaign-schedule";

/* Previsión con rueda (04-12-2026, diseño del dueño): anillo con el % contactado; con el deslizador (o ▶) se
   avanza día a día y la rueda va subiendo. Al lado, lo de ese día y los dos días clave. */

const THRESHOLDS = [50, 70, 80, 90, 100];
/** Miles siempre con punto (es-ES no agrupa los de 4 cifras: 7140 → 7.140). */
export const fmtN = (n: number) => String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");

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
      const x = a + (target - a) * (1 - Math.pow(1 - k, 3));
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

/** Cuadrado de icono con el tinte de la marca (cabeceras de tarjeta y diálogos). */
export function IconTile({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cn("grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-[#f1edff] text-[#6a4cff] dark:text-[#9480F7] shadow-[0_6px_16px_rgba(106,76,255,.12)] dark:bg-primary/15", className)}>
      {children}
    </span>
  );
}

export default function CampaignForecastRing({ forecast, total, pending, connected, threshold, onThreshold, withScheduled, onWithScheduled, events }: Props) {
  // Días que se pueden recorrer: hasta 7 después de llegar al 100 % (mín. 21, máx. 90), alargando si el
  // objetivo elegido cae más tarde, para poder saltar siempre a ese día.
  const days = useMemo(() => {
    const full = forecast.days.findIndex((d) => d.pct >= 100);
    const goal = forecast.days.findIndex((d) => d.pct >= threshold);
    const end = Math.max(Math.min(90, full >= 0 ? full + 8 : 90), goal >= 0 ? goal + 8 : 0);
    return forecast.days.slice(0, Math.max(21, end));
  }, [forecast, threshold]);
  const max = Math.max(0, days.length - 1);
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

  // Anillo: empieza arriba y gira a la derecha; bola blanca al final del arco.
  const size = 264, stroke = 22, r = (size - stroke) / 2, circ = 2 * Math.PI * r;
  const frac = Math.min(100, Math.max(0, shown)) / 100;
  const endA = frac * 2 * Math.PI - Math.PI / 2;
  const knob = { x: size / 2 + r * Math.cos(endA), y: size / 2 + r * Math.sin(endA) };
  const gid = useId().replace(/:/g, "");

  const go = (i: number) => { setPlaying(false); setIdx(Math.max(0, Math.min(max, i))); };
  const play = () => { if (idx >= max) setIdx(0); setPlaying((p) => !p); };
  const at = (i: number) => (max > 0 ? (i / max) * 100 : 0);

  const evs = [...day.batches, ...day.stepAdds].map((id) => events[id]).filter(Boolean) as ForecastEventLabel[];
  const markers = days.flatMap((d, i) => [...d.batches, ...d.stepAdds].map((id) => ({ i, kind: events[id]?.kind ?? "leads" })));

  return (
    <section className="rounded-[24px] border border-[#ecebfa] bg-card p-4 shadow-[0_10px_30px_rgba(82,94,170,.07)] dark:border-border sm:p-6" aria-labelledby="prev-title">
      {/* Cabecera */}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3.5">
          <IconTile><BarChart3 className="h-5 w-5" /></IconTile>
          <div className="min-w-0">
            <h2 id="prev-title" className="font-display text-xl font-bold text-foreground">Previsión de envío</h2>
            <p className="text-sm text-muted-foreground">Con {fmtN(total)} leads y {connected} buzón(es) conectado(s). Avanza los días y mira cómo sube.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Porcentaje objetivo">
          {THRESHOLDS.map((t) => (
            <button key={t} type="button" onClick={() => onThreshold(t)} aria-pressed={threshold === t}
              className={cn("rounded-full px-3.5 py-1.5 text-[13.5px] font-semibold transition-colors",
                threshold === t ? "bg-[#6a4cff] text-white shadow-[0_6px_14px_rgba(106,76,255,.35)]" : "bg-[#f3f3f8] text-[#4b5275] hover:text-foreground dark:bg-muted dark:text-muted-foreground")}>
              {t} %
            </button>
          ))}
        </div>
      </div>

      <div className="mt-6 grid items-center gap-6 lg:grid-cols-[auto_1fr] lg:gap-8">
        {/* ── Rueda ── */}
        <div className="order-1 flex justify-center lg:pl-2">
          <div className="relative" style={{ width: size, height: size }}>
            <svg width={size} height={size} className="-rotate-90 overflow-visible" role="img" aria-label={`${Math.round(pct)} % contactado el ${fmtDay(day.date)}`}>
              <defs>
                <linearGradient id={`g${gid}`} x1="1" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#3b82f6" />
                  <stop offset="45%" stopColor="#5b5cf6" />
                  <stop offset="100%" stopColor="#9b4dff" />
                </linearGradient>
                <filter id={`s${gid}`} x="-20%" y="-20%" width="140%" height="140%">
                  <feDropShadow dx="0" dy="6" stdDeviation="8" floodColor="#6a4cff" floodOpacity=".22" />
                </filter>
              </defs>
              <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="hsl(var(--muted))" strokeOpacity=".7" strokeWidth={stroke} />
              <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={`url(#g${gid})`} strokeWidth={stroke} filter={`url(#s${gid})`}
                strokeDasharray={circ} strokeDashoffset={circ * (1 - frac)} strokeLinecap="round" />
            </svg>
            {/* bola al final del arco (las coordenadas ya giradas -90°) */}
            {frac > 0.01 && (
              <span aria-hidden className="absolute h-[18px] w-[18px] -translate-x-1/2 -translate-y-1/2 rounded-full border-[4px] border-[#9b4dff] bg-white dark:bg-[#161B2A] shadow-[0_2px_8px_rgba(106,76,255,.4)]"
                style={{ left: knob.x, top: knob.y }} />
            )}
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
              <CalendarDays className="h-6 w-6 text-[#6a4cff] dark:text-[#9480F7]" aria-hidden />
              <span className="mt-1.5 text-[13px] font-semibold uppercase tracking-wide text-[#4b5275] dark:text-muted-foreground">{idx === 0 ? "Ahora" : fmtDay(day.date)}</span>
              <span className={cn("font-display text-[64px] font-extrabold leading-[1.05] tabular-nums tracking-tight", done ? "text-emerald-600 dark:text-emerald-400" : "text-[#111633] dark:text-foreground")}>
                {Math.round(shown)}<span className="text-[34px] font-bold">%</span>
              </span>
              <span className="text-[15px] text-[#4b5275] dark:text-muted-foreground">Contactado</span>
              {done && <span className="mt-1 rounded-full bg-emerald-500/10 dark:bg-[rgba(16,185,129,0.15)] px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">Objetivo {threshold} % ✓</span>}
            </div>
          </div>
        </div>

        {/* ── Ese día ── (en móvil va debajo de los días, para mover el deslizador viendo la rueda) */}
        <div className="order-3 min-w-0 space-y-3.5 lg:order-2">
          <div className="grid grid-cols-1 gap-3 min-[420px]:grid-cols-2 xl:grid-cols-4">
            <Kpi icon={<Users className="h-5 w-5" />} label="Contactados" value={fmtN(contactedShown)} sub={`de ${fmtN(totalShown)}`} />
            <Kpi icon={<Send className="h-5 w-5" />} label={idx === 0 ? "Envíos previstos hoy" : "Envíos del día"} value={day.sendDay ? fmtN(day.newSent + day.fuSent) : "—"}
              sub={day.sendDay ? `${fmtN(day.newSent)} nuevos · ${fmtN(day.fuSent)} follow-ups` : "no se envía ese día"} small />
            <Kpi icon={<Layers className="h-5 w-5" />} label="Leads nuevos" value={fmtN(pendingShown)} sub="por contactar" />
            <Kpi icon={<Mail className="h-5 w-5" />} label="Capacidad al día" value={fmtN(forecast.capToday)} sub="correos" />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <JumpCard icon={<Flag className="h-5 w-5" />} label={`Llega al ${threshold} %`} value={reach ? fmtDay(reach) : "—"}
              sub={reach ? "aprox." : "no en los próximos 3 meses"} accent onClick={reachIdx >= 0 ? () => go(reachIdx) : undefined} />
            <JumpCard icon={<CalendarDays className="h-5 w-5" />} label="Sin leads nuevos" value={forecast.outOfLeads ? fmtDay(forecast.outOfLeads) : "—"}
              sub={forecast.outOfLeads ? "renueva leads antes" : pending ? "no en los próximos 3 meses" : "ya no quedan"} onClick={outIdx >= 0 ? () => go(outIdx) : undefined} />
          </div>
          {evs.length > 0 && (
            <ul className="space-y-1.5">
              {evs.map((e) => (
                <li key={e.id} className={cn("flex items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium",
                  e.kind === "leads" ? "bg-amber-400/15 dark:bg-[rgba(251,191,36,0.225)] text-amber-800 dark:text-amber-300" : "bg-sky-500/10 dark:bg-[rgba(14,165,233,0.15)] text-sky-800 dark:text-sky-300")}>
                  {e.kind === "leads" ? <Users className="h-4 w-4 shrink-0" /> : <Send className="h-4 w-4 shrink-0" />} {e.text}
                </li>
              ))}
            </ul>
          )}
        </div>

        {/* ── Días ── */}
        <div className="order-2 lg:order-3 lg:col-span-2">
          <div className="flex items-start gap-2.5 sm:gap-3">
            <button type="button" onClick={play} aria-label={playing ? "Pausar" : "Reproducir días"}
              className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-gradient-to-br from-[#7b5cff] to-[#5b3df5] text-white shadow-[0_8px_20px_rgba(106,76,255,.4)] transition hover:brightness-110">
              {playing ? <Pause className="h-5 w-5" fill="currentColor" /> : <Play className="ml-0.5 h-5 w-5" fill="currentColor" />}
            </button>
            <RoundBtn onClick={() => go(idx - 1)} disabled={idx <= 0} label="Día anterior"><ChevronLeft className="h-4 w-4" /></RoundBtn>
            <div className="min-w-0 flex-1 pt-[17px]">
              {/* Deslizador: pista y bola dibujadas; encima, el control nativo invisible (teclado y lector de pantalla). */}
              <div className="relative h-3.5">
                <div className="absolute inset-x-0 top-1/2 h-[7px] -translate-y-1/2 rounded-full bg-[#e6e6ef] dark:bg-muted" />
                <div className="absolute left-0 top-1/2 h-[7px] -translate-y-1/2 rounded-full bg-gradient-to-r from-[#5b3df5] to-[#7b5cff]" style={{ width: `${at(idx)}%` }} />
                <span aria-hidden className="absolute top-1/2 h-[22px] w-[22px] -translate-x-1/2 -translate-y-1/2 rounded-full border-[3px] border-[#6a4cff] bg-white dark:bg-[#161B2A] shadow-[0_2px_8px_rgba(106,76,255,.35)]" style={{ left: `${at(idx)}%` }} />
                <input type="range" min={0} max={max} step={1} value={idx} onChange={(e) => go(Number(e.target.value))}
                  aria-label="Día de la previsión" aria-valuetext={`${fmtDay(day.date)}, ${Math.round(pct)} %`}
                  className="absolute inset-x-0 -top-2 h-8 w-full cursor-pointer opacity-0" />
              </div>
              {/* marcas: objetivo, sin leads y lo programado */}
              <div aria-hidden className="pointer-events-none relative mt-2 h-4">
                {reachIdx >= 0 && <span className="absolute top-0 h-4 w-[3px] -translate-x-1/2 rounded-full bg-[#111633] dark:bg-foreground" style={{ left: `${at(reachIdx)}%` }} />}
                {outIdx >= 0 && <span className="absolute top-0 h-4 w-[3px] -translate-x-1/2 rounded-full bg-rose-500" style={{ left: `${at(outIdx)}%` }} />}
                {markers.map((m, k) => (
                  <span key={k} className={cn("absolute top-1 h-2 w-2 -translate-x-1/2 rounded-full", m.kind === "leads" ? "bg-amber-400" : "bg-sky-500")} style={{ left: `${at(m.i)}%` }} />
                ))}
              </div>
              <div className="flex justify-between text-[13px] text-[#4b5275] dark:text-muted-foreground"><span>Hoy</span><span>{fmtDay(days[max]?.date)}</span></div>
            </div>
            <RoundBtn onClick={() => go(idx + 1)} disabled={idx >= max} label="Día siguiente"><ChevronRight className="h-4 w-4" /></RoundBtn>
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 text-[13px] text-[#4b5275] dark:text-muted-foreground">
            <span className="inline-flex flex-wrap items-center gap-x-5 gap-y-1.5">
              <Legend dot="bg-[#6a4cff]">Llega al {threshold} %</Legend>
              <Legend dot="bg-[#a3a7bd]">Sin leads nuevos</Legend>
              <Legend dot="bg-amber-400">Entran leads</Legend>
              <Legend dot="bg-sky-500">Entran follow-ups</Legend>
            </span>
            <label className="inline-flex cursor-pointer items-center gap-2 text-[14px] text-foreground">
              <input type="checkbox" checked={withScheduled} onChange={(e) => onWithScheduled(e.target.checked)} className="h-[18px] w-[18px] rounded accent-[#6a4cff]" />
              Contar lo programado
            </label>
          </div>
          <p className="mt-2 flex items-start gap-1.5 text-[12.5px] text-[#4b5275] dark:text-muted-foreground">
            <Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0" /> Estimación con los topes de los buzones, sus días de envío y el reparto entre nuevos y follow-ups. No cuenta respuestas, rebotes ni bajas, que la adelantan.
          </p>
        </div>
      </div>
    </section>
  );
}

function Legend({ dot, children }: { dot: string; children: ReactNode }) {
  return <span className="inline-flex items-center gap-2"><span className={cn("h-2.5 w-2.5 rounded-full", dot)} />{children}</span>;
}

function RoundBtn({ onClick, disabled, label, children }: { onClick: () => void; disabled?: boolean; label: string; children: ReactNode }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} aria-label={label}
      className="mt-1 grid h-10 w-10 shrink-0 place-items-center rounded-full border border-[#ecebfa] bg-card text-[#1f2547] shadow-[0_4px_12px_rgba(82,94,170,.08)] transition hover:bg-muted disabled:opacity-40 dark:border-border dark:text-foreground">
      {children}
    </button>
  );
}

function Kpi({ icon, label, value, sub, small }: { icon: ReactNode; label: string; value: string; sub: string; small?: boolean }) {
  return (
    <div className="flex items-start gap-3 rounded-2xl border border-[#ecebfa] bg-card p-3.5 shadow-[0_4px_14px_rgba(82,94,170,.06)] dark:border-border">
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-[#f1edff] text-[#6a4cff] dark:text-[#9480F7] dark:bg-primary/15">{icon}</span>
      <div className="min-w-0">
        <p className="text-[13px] text-[#4b5275] dark:text-muted-foreground">{label}</p>
        <p className="text-[24px] font-bold leading-tight tabular-nums text-[#111633] dark:text-foreground">{value}</p>
        <p className={cn("leading-snug text-[#4b5275] dark:text-muted-foreground", small ? "text-[11.5px]" : "text-[13px]")}>{sub}</p>
      </div>
    </div>
  );
}

function JumpCard({ icon, label, value, sub, accent, onClick }: { icon: ReactNode; label: string; value: string; sub: string; accent?: boolean; onClick?: () => void }) {
  return (
    <button type="button" onClick={onClick} disabled={!onClick}
      className="flex items-center gap-4 rounded-2xl border border-[#ecebfa] bg-card p-4 text-left shadow-[0_4px_14px_rgba(82,94,170,.06)] transition-colors enabled:hover:border-[#6a4cff]/50 disabled:cursor-default dark:border-border">
      <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-[#f1edff] text-[#6a4cff] dark:text-[#9480F7] dark:bg-primary/15">{icon}</span>
      <span className="min-w-0">
        <span className="block text-[13.5px] text-[#4b5275] dark:text-muted-foreground">{label}</span>
        <span className={cn("block text-[22px] font-bold leading-tight tabular-nums", accent ? "text-[#6a4cff] dark:text-[#9480F7]" : "text-[#111633] dark:text-foreground")}>{value}</span>
        <span className="block text-[13px] text-[#4b5275] dark:text-muted-foreground">{sub}{onClick ? " · ver ese día" : ""}</span>
      </span>
    </button>
  );
}
