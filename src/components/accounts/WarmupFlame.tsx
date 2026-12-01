// Fueguito de calentamiento al lado de cada cuenta de correo (01-12-2026).
// Encendido con el degradado de Funnyleads (azul → morado → rosa) cuando el buzón se está calentando o
// activándose; gris si no; ámbar solo si Instantly lo pausó o bloqueó. Al pulsarlo:
//  · apagado → "Activar calentamiento" (da de alta el buzón y enciende el warm-up, por detrás);
//  · encendido → panel con cómo va (salud, envíos de hoy, bandeja/spam, gráfico por días) y "Desconectar".
// Nada dice de dónde salen los datos.
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Loader2, Mail, Inbox, Shield, Flame, Send, Check, Info, X, Power, TrendingUp, TrendingDown, RefreshCw } from "lucide-react";
import { toast } from "sonner";

export interface WarmupDay { date: string; sent: number; received: number; inbox: number; spam: number }
export interface WarmupDetail {
  ok: boolean; enrolled: boolean; warming?: boolean; statusLabel?: string; tone?: "warm" | "paused" | "bad";
  score?: number | null; healthLabel?: string | null; startedAt?: string | null; perDayTarget?: number | null;
  total?: { sent: number; received: number; inbox: number; spam: number };
  today?: { sent: number; received: number; inbox: number; spam: number };
  days?: WarmupDay[];
}

const GRAD = "linear-gradient(90deg,#2FC6EE,#8B6BFF,#FF6FC5)";
let flameSeq = 0;

/** El icono del fueguito: una llama rellena con el degradado de Funnyleads (cian → azul → morado) y un
 *  remolino interior más claro. Apagado = el mismo contorno en gris. */
function FlameIcon({ lit, muted, size = 18 }: { lit: boolean; muted?: boolean; size?: number }) {
  // Un id único por instancia para que los degradados no choquen cuando hay varios fueguitos.
  const [uid] = useState(() => `flg${++flameSeq}`);
  const outer = "M15.9 2.2c-.6 2.9-.1 4.6 1.3 6.6 1.3 1.8 2.3 3.1 2.6 4.9.9 4.8-2.3 9.3-7.2 10.1C7.3 24.7 2.6 21.6 1.8 16.6c-.5-3 .5-5.3 2.2-7.3-.2 1.6.2 3 1.3 4.1.5.5 1.3.2 1.3-.5-.1-2.4.6-4.3 2.3-6-.1 1.9.3 3.2 1.4 4.2.5.4 1.2.1 1.2-.6-.2-3 .9-5.6 3.1-7.6.4-.4 1-.6 1-.6z";
  const inner = "M12.4 12.1c1 .6 1.7 1.3 2.1 2.3.8 1.9-.2 4-2.1 4.7-1.8.7-3.8-.2-4.5-2-.6-1.6 0-3.3 1.4-4.4-.2 1 .2 1.8 1 2.1.9.3 1.8-.3 2-1.3.1-.6 0-1.1-.2-1.6l.3.2z";
  return (
    <svg width={size} height={size} viewBox="0 0 24 26" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={`${uid}o`} x1="3" y1="24" x2="18" y2="3" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#22D3F0" /><stop offset="38%" stopColor="#4D7CF0" />
          <stop offset="70%" stopColor="#7D5BFF" /><stop offset="100%" stopColor="#A84BEE" />
        </linearGradient>
        <linearGradient id={`${uid}i`} x1="8" y1="21" x2="15" y2="12" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#5EE6FF" /><stop offset="100%" stopColor="#7FA8FF" />
        </linearGradient>
      </defs>
      {lit ? (
        <>
          <path d={outer} fill={`url(#${uid}o)`} />
          <path d={inner} fill={`url(#${uid}i)`} opacity="0.85" />
        </>
      ) : (
        <path d={outer} fill="none" stroke={muted ? "#F59E0B" : "#94A3B8"} strokeWidth="1.6" strokeLinejoin="round" />
      )}
    </svg>
  );
}

function Badge({ children, tone = "green" }: { children: React.ReactNode; tone?: "green" | "amber" }) {
  const cls = tone === "amber" ? "bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300"
    : "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300";
  return <span className={`inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[11px] font-semibold ${cls}`}>{children}</span>;
}

function StatCard({ icon, label, value, sub, badge }: { icon: React.ReactNode; label: string; value: string; sub?: string; badge?: React.ReactNode }) {
  return (
    <div className="rounded-2xl border border-border/60 bg-muted/20 p-3.5">
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">{icon}</span>
          <span className="text-[12.5px] font-medium text-muted-foreground">{label}</span>
        </div>
        {badge}
      </div>
      <div className="mt-2 text-[26px] font-bold leading-none tracking-tight text-foreground">{value}</div>
      {sub && <div className="mt-1 text-[11.5px] text-muted-foreground">{sub}</div>}
    </div>
  );
}

/** Gráfico de barras (degradado) con la línea de evolución y sus puntos, estilo del diseño. */
function WarmupChart({ days }: { days: WarmupDay[] }) {
  const W = 600, H = 210, padL = 30, padR = 10, padT = 10, padB = 24;
  const plotW = W - padL - padR, plotH = H - padT - padB;
  const maxV = Math.max(10, ...days.map((d) => d.sent));
  const niceMax = Math.ceil(maxV / 10) * 10;
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(niceMax * f));
  const n = days.length;
  const slot = plotW / Math.max(1, n);
  const barW = Math.min(34, slot * 0.5);
  const x = (i: number) => padL + slot * i + slot / 2;
  const y = (v: number) => padT + plotH - (v / niceMax) * plotH;
  const fmt = (d: string) => { const dt = new Date(d); return dt.toLocaleDateString("es-ES", { day: "numeric", month: "short" }).replace(".", ""); };
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full" style={{ height: "auto" }}>
      <defs>
        <linearGradient id="fl-bar" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#8B6BFF" /><stop offset="100%" stopColor="#2FC6EE" stopOpacity="0.35" />
        </linearGradient>
      </defs>
      {ticks.map((t) => (
        <g key={t}>
          <line x1={padL} x2={W - padR} y1={y(t)} y2={y(t)} stroke="currentColor" className="text-border/50" strokeWidth="1" />
          <text x={padL - 6} y={y(t) + 3} textAnchor="end" className="fill-muted-foreground" fontSize="10">{t}</text>
        </g>
      ))}
      {days.map((d, i) => (
        <rect key={`b${d.date}`} x={x(i) - barW / 2} y={y(d.sent)} width={barW} height={Math.max(0, y(0) - y(d.sent))} rx="5" fill="url(#fl-bar)" />
      ))}
      <polyline fill="none" stroke="#7C5CFF" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"
        points={days.map((d, i) => `${x(i)},${y(d.sent)}`).join(" ")} />
      {days.map((d, i) => (
        <circle key={`p${d.date}`} cx={x(i)} cy={y(d.sent)} r="3.5" fill="#fff" stroke="#7C5CFF" strokeWidth="2.5" />
      ))}
      {days.map((d, i) => (
        <text key={`x${d.date}`} x={x(i)} y={H - 7} textAnchor="middle" className="fill-muted-foreground" fontSize="10">{fmt(d.date)}</text>
      ))}
    </svg>
  );
}

export function WarmupFlame({ accountId, enrolled: enrolledProp, requested, status, onChanged }: { accountId: string; enrolled: boolean; requested?: boolean; status?: number | null; onChanged?: () => void }) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<WarmupDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [enrolled, setEnrolled] = useState(enrolledProp);
  const [pending, setPending] = useState(!!requested && !enrolledProp);
  const [activating, setActivating] = useState(false);
  const [deactivating, setDeactivating] = useState(false);
  useEffect(() => { setEnrolled(enrolledProp); setPending(!!requested && !enrolledProp); }, [enrolledProp, requested]);

  // Degradado cuando está calentando o activándose (color de Funnyleads, nunca amarillo); ámbar solo pausa/bloqueo.
  const lit = (enrolled && (status == null || status >= 1)) || (pending && !enrolled);
  const muted = enrolled && status != null && status <= 0;

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const { data: d, error: e } = await supabase.functions.invoke("instantly-warmup-detail", { body: { account_id: accountId } });
      if (e) throw e;
      setData(d as WarmupDetail);
    } catch (err: any) {
      setError(err?.message || "No se pudo cargar el calentamiento");
    } finally { setLoading(false); }
  }, [accountId]);

  const activate = useCallback(async () => {
    setActivating(true);
    try {
      const { data: d, error: e } = await supabase.functions.invoke("instantly-warmup-activate", { body: { account_id: accountId } });
      if (e) throw e;
      const r = d as { ok?: boolean; active?: boolean; pending?: boolean; noSlots?: boolean };
      if (r.active) { setEnrolled(true); setPending(false); toast.success("Calentamiento activado"); void load(); }
      else if (r.noSlots) { toast.error("No quedan plazas de calentamiento disponibles."); }
      else { setPending(true); toast.message("Activando el calentamiento…", { description: "Puede tardar un momento en encenderse." }); }
      onChanged?.();
    } catch (err: any) { toast.error(err?.message || "No se pudo activar el calentamiento"); }
    finally { setActivating(false); }
  }, [accountId, load, onChanged]);

  const deactivate = useCallback(async () => {
    if (!window.confirm("¿Desconectar el calentamiento de este buzón? Se apaga el warm-up y se quita.")) return;
    setDeactivating(true);
    try {
      const { error: e } = await supabase.functions.invoke("instantly-warmup-deactivate", { body: { account_id: accountId } });
      if (e) throw e;
      setEnrolled(false); setPending(false); setData(null); setOpen(false);
      toast.success("Calentamiento desconectado");
      onChanged?.();
    } catch (err: any) { toast.error(err?.message || "No se pudo desconectar"); }
    finally { setDeactivating(false); }
  }, [accountId, onChanged]);

  const openPanel = () => { setOpen(true); if (enrolled && !data) void load(); };

  // Métricas derivadas (reales) para los badges.
  const total = data?.total; const today = data?.today;
  const inboxPct = total && total.sent > 0 ? Math.round((total.inbox / total.sent) * 100) : null;
  const spamPct = total && total.sent > 0 ? Math.round((total.spam / total.sent) * 100) : null;
  const sentOk = !!today && (data?.perDayTarget ? today.sent >= data.perDayTarget * 0.8 : today.sent > 0);
  const daysArr = data?.days || [];
  const recvDelta = (() => {
    const a = daysArr[daysArr.length - 1], b = daysArr[daysArr.length - 2];
    if (!a || !b || b.received <= 0) return null;
    return Math.round(((a.received - b.received) / b.received) * 100);
  })();
  const dot = data?.tone === "paused" ? "#F59E0B" : data?.tone === "bad" ? "#EF4444" : "#05D17F";
  const progressDays = data?.startedAt ? Math.max(1, Math.round((Date.now() - Date.parse(data.startedAt)) / 86400000)) : null;
  // Progreso del warm-up: lo maduro que está (un buzón se considera calentado hacia los ~30 días).
  const maturity = progressDays != null ? Math.min(100, Math.round((progressDays / 30) * 100)) : (data?.score ?? 0);
  const score = data?.score ?? null;
  const healthBadge = data?.tone === "bad" ? { t: "Revisar", tone: "red" as const }
    : score != null && score >= 80 ? { t: "Óptima", tone: "green" as const }
    : score != null && score >= 50 ? { t: "Mejorando", tone: "amber" as const }
    : data?.tone === "paused" ? { t: "En pausa", tone: "amber" as const }
    : { t: "Calentando", tone: "green" as const };
  const blocked = data?.enrolled && (data?.tone === "bad" || data?.tone === "paused");

  const reactivate = useCallback(async () => {
    setActivating(true);
    try {
      const { data: d, error: e } = await supabase.functions.invoke("instantly-warmup-activate", { body: { account_id: accountId, recover: true } });
      if (e) throw e;
      const r = d as { active?: boolean };
      if (r.active) { toast.success("Reconectado"); } else { toast.message("Reconectando…", { description: "Puede tardar un momento." }); }
      void load(); onChanged?.();
    } catch (err: any) { toast.error(err?.message || "No se pudo reactivar"); }
    finally { setActivating(false); }
  }, [accountId, load, onChanged]);

  const DisconnectBtn = () => (
    <button type="button" onClick={deactivate} disabled={deactivating}
      className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-muted-foreground transition-colors hover:text-destructive disabled:opacity-60">
      {deactivating ? <><Loader2 className="h-3.5 w-3.5 animate-spin" /> Desconectando…</> : <><Power className="h-3.5 w-3.5" /> Desconectar calentamiento</>}
    </button>
  );

  return (
    <>
      <button type="button" onClick={openPanel} title={enrolled ? "Ver el calentamiento" : "Activar calentamiento"}
        className="inline-flex items-center justify-center rounded-md p-0.5 transition-transform hover:scale-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
        aria-label={enrolled ? "Calentamiento" : "Activar calentamiento"}>
        <FlameIcon lit={lit} muted={muted} />
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-xl gap-0 p-0 max-h-[92vh] overflow-y-auto [&>button.absolute]:hidden">
          {/* Cabecera */}
          <div className="flex items-start gap-3 px-5 pt-5 pb-4">
            <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary/10"><FlameIcon lit={lit || !enrolled} muted={muted} size={24} /></span>
            <div className="flex-1">
              <h2 className="text-[19px] font-bold tracking-tight text-foreground">Warmup <span className="font-semibold text-muted-foreground">(Calentamiento)</span></h2>
              <p className="text-[13px] text-muted-foreground">Mejora la reputación de tu cuenta con actividad real y gradual.</p>
            </div>
            <button onClick={() => setOpen(false)} className="rounded-lg border border-border/60 p-1.5 text-muted-foreground transition-colors hover:bg-muted"><X className="h-4 w-4" /></button>
          </div>

          <div className="px-5 pb-5">
            {/* Apagado: activar */}
            {!enrolled && (
              <div className="space-y-4 py-4 text-center">
                {pending ? (
                  <div className="flex flex-col items-center gap-2 py-4 text-sm text-muted-foreground">
                    <Loader2 className="h-5 w-5 animate-spin text-primary" /> Activando el calentamiento… puede tardar un momento en encenderse.
                    <div className="pt-2"><DisconnectBtn /></div>
                  </div>
                ) : (
                  <>
                    <p className="text-sm text-muted-foreground">Enciende el calentamiento de este buzón para mejorar la entrega. Se hace solo, por detrás, con la conexión que ya tiene.</p>
                    <button type="button" onClick={activate} disabled={activating}
                      className="inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-[14px] font-semibold text-white shadow-sm transition-transform hover:scale-[1.02] disabled:opacity-60"
                      style={{ background: GRAD }}>
                      {activating ? <><Loader2 className="h-4 w-4 animate-spin" /> Activando…</> : <><Flame className="h-4 w-4" /> Activar calentamiento</>}
                    </button>
                  </>
                )}
              </div>
            )}

            {enrolled && loading && <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Cargando…</div>}
            {enrolled && !loading && error && <div className="py-10 text-center text-sm text-destructive">{error}<div className="pt-4"><DisconnectBtn /></div></div>}
            {enrolled && !loading && !error && data && !data.enrolled && (
              <div className="py-10 text-center text-sm text-muted-foreground">Esta cuenta se está activando…<div className="pt-4"><DisconnectBtn /></div></div>
            )}

            {enrolled && !loading && !error && data?.enrolled && (
              <div className="space-y-3">
                {/* Estado + progreso + salud (tarjeta grande con la llama) */}
                <div className="relative overflow-hidden rounded-[22px] border border-border/50 px-5 py-4"
                  style={{ background: "linear-gradient(120deg, rgba(139,107,255,.10), rgba(47,198,238,.07) 60%, transparent)" }}>
                  <div className="relative z-10 flex items-center justify-between gap-4">
                    {/* Izquierda: estado + barra de progreso */}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-[13px] font-medium text-muted-foreground"><span className="h-2.5 w-2.5 rounded-full" style={{ background: dot }} /> Estado</div>
                      <div className="mt-0.5 text-[24px] font-extrabold tracking-tight text-foreground">{data.statusLabel}</div>
                      <div className="mt-2 flex items-center gap-1 text-[12px] font-medium text-muted-foreground">Progreso del warmup <Info className="h-3 w-3" /></div>
                      <div className="mt-1.5 h-2.5 w-full max-w-[230px] overflow-hidden rounded-full bg-black/5 dark:bg-white/10">
                        <div className="h-full rounded-full" style={{ width: `${Math.max(6, maturity)}%`, background: GRAD }} />
                      </div>
                    </div>
                    {/* Centro: llama grande */}
                    <div className="hidden shrink-0 sm:block" style={{ filter: "drop-shadow(0 8px 16px rgba(123,91,255,.35))" }}>
                      <FlameIcon lit={lit} muted={muted} size={72} />
                    </div>
                    {/* Derecha: salud */}
                    <div className="shrink-0 rounded-2xl border border-white/50 bg-white/55 px-4 py-3 text-center shadow-sm backdrop-blur dark:border-white/10 dark:bg-white/5">
                      <div className="flex items-center justify-center gap-1 text-[11.5px] font-medium text-muted-foreground">Salud de la cuenta <Info className="h-3 w-3" /></div>
                      <div className="text-[30px] font-extrabold leading-tight" style={{ background: GRAD, WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent" }}>
                        {data.healthLabel || (score != null ? `${score}%` : "—")}
                      </div>
                      <div className="mt-0.5 flex justify-center"><Badge tone={healthBadge.tone === "red" ? "amber" : healthBadge.tone}>{healthBadge.tone !== "red" && <Check className="h-3 w-3" />}{healthBadge.t}</Badge></div>
                    </div>
                  </div>
                </div>

                {/* Si está bloqueado o en pausa: reactivar (se reconecta solo, y botón para hacerlo ya) */}
                {blocked && (
                  <div className="flex items-center justify-between gap-3 rounded-2xl border border-amber-300/50 bg-amber-50/60 px-4 py-3 dark:border-amber-500/30 dark:bg-amber-500/10">
                    <p className="text-[12.5px] text-amber-700 dark:text-amber-300">Este buzón se reconecta solo. Si quieres, puedes reintentarlo ahora.</p>
                    <button type="button" onClick={reactivate} disabled={activating}
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-xl px-3.5 py-2 text-[12.5px] font-semibold text-white shadow-sm disabled:opacity-60" style={{ background: GRAD }}>
                      {activating ? <><Loader2 className="h-3.5 w-3.5 animate-spin" /> Reconectando…</> : <><RefreshCw className="h-3.5 w-3.5" /> Reactivar</>}
                    </button>
                  </div>
                )}

                {/* Tarjetas */}
                <div className="grid grid-cols-2 gap-2.5">
                  <StatCard icon={<Send className="h-4 w-4" />} label="Enviados hoy" value={String(today?.sent ?? 0)}
                    sub={data.perDayTarget ? `Objetivo: ${data.perDayTarget}/día` : undefined}
                    badge={sentOk ? <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500 text-white"><Check className="h-3.5 w-3.5" /></span> : undefined} />
                  <StatCard icon={<Mail className="h-4 w-4" />} label="Recibidos hoy" value={String(today?.received ?? 0)}
                    badge={recvDelta != null ? <div className="text-right"><Badge tone={recvDelta >= 0 ? "green" : "amber"}>{recvDelta >= 0 ? <TrendingUp className="h-3 w-3" /> : <TrendingDown className="h-3 w-3" />}{recvDelta >= 0 ? "+" : ""}{recvDelta}%</Badge><div className="mt-0.5 text-[10px] text-muted-foreground">vs. ayer</div></div> : undefined} />
                  <StatCard icon={<Inbox className="h-4 w-4" />} label="A bandeja (total)" value={String(total?.inbox ?? 0)}
                    sub={`de ${total?.sent ?? 0} enviados`} badge={inboxPct != null ? <Badge>{inboxPct}%</Badge> : undefined} />
                  <StatCard icon={<Shield className="h-4 w-4" />} label="A spam (total)" value={String(total?.spam ?? 0)}
                    sub={`de ${total?.sent ?? 0} enviados`} badge={spamPct != null ? <Badge tone={spamPct > 5 ? "amber" : "green"}>{spamPct}%</Badge> : undefined} />
                </div>

                {/* Gráfico */}
                {daysArr.length > 0 && (
                  <div className="rounded-2xl border border-border/60 bg-muted/10 p-3.5">
                    <div className="mb-2 flex items-center justify-between">
                      <div className="flex items-center gap-2 text-[13.5px] font-semibold text-foreground"><TrendingUp className="h-4 w-4 text-primary" /> Envíos de calentamiento <span className="font-normal text-muted-foreground">(últimos {daysArr.length} días)</span></div>
                      <span className="inline-flex items-center gap-1 rounded-lg border border-border/60 bg-background px-2.5 py-1 text-[11.5px] font-medium text-muted-foreground">Últimos {daysArr.length} días</span>
                    </div>
                    <WarmupChart days={daysArr} />
                  </div>
                )}

                {/* Pie centrado + desconectar */}
                <div className="flex flex-col items-center gap-2 pt-0.5">
                  <div className="inline-flex items-center gap-1.5 rounded-full bg-muted/40 px-3.5 py-1.5 text-[11.5px] text-muted-foreground">
                    <Info className="h-3.5 w-3.5" />
                    {data.startedAt ? <>Calentando desde el {new Date(data.startedAt).toLocaleDateString("es-ES", { day: "numeric", month: "long" })}{progressDays != null && <> · Progreso: <span className="font-semibold text-primary">{progressDays} {progressDays === 1 ? "día" : "días"}</span></>}</> : "Calentamiento activo"}
                  </div>
                  <DisconnectBtn />
                </div>
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
