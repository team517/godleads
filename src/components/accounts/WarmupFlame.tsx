// Fueguito de calentamiento al lado de cada cuenta de correo (01-12-2026).
// Encendido con el degradado de Funnyleads (azul → morado → rosa) cuando el buzón está calentándose;
// apagado (gris) cuando no. Al pulsarlo se abre un panel con cómo va: salud, envíos de hoy y del total,
// cuántos caen en bandeja o en spam y la evolución por días. Nada dice de dónde salen los datos.
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Loader2, Mail, Inbox, ShieldAlert, Flame } from "lucide-react";
import { toast } from "sonner";

export interface WarmupDay { date: string; sent: number; received: number; inbox: number; spam: number }
export interface WarmupDetail {
  ok: boolean; enrolled: boolean; warming?: boolean; statusLabel?: string; tone?: "warm" | "paused" | "bad";
  score?: number | null; healthLabel?: string | null; startedAt?: string | null; perDayTarget?: number | null;
  total?: { sent: number; received: number; inbox: number; spam: number };
  today?: { sent: number; received: number; inbox: number; spam: number };
  days?: WarmupDay[];
}

const GRAD_ID = "fl-flame-grad";

/** El icono del fueguito. Encendido = relleno con el degradado de Funnyleads; apagado = contorno gris. */
function FlameIcon({ lit, muted, size = 18 }: { lit: boolean; muted?: boolean; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id={GRAD_ID} x1="0" y1="24" x2="24" y2="0" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#2FC6EE" />
          <stop offset="52%" stopColor="#8B6BFF" />
          <stop offset="100%" stopColor="#FF6FC5" />
        </linearGradient>
      </defs>
      {/* Llama (mismo trazo que lucide Flame) */}
      <path
        d="M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.072-2.143-.224-4.054 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.153.433-2.294 1-3a2.5 2.5 0 0 0 2.5 2.5z"
        fill={lit ? `url(#${GRAD_ID})` : "none"}
        stroke={lit ? "none" : (muted ? "#F59E0B" : "#94A3B8")}
        strokeWidth={lit ? 0 : 1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function Stat({ icon, label, value, sub }: { icon: React.ReactNode; label: string; value: string; sub?: string }) {
  return (
    <div className="rounded-xl border border-border/60 bg-muted/20 px-3 py-2.5">
      <div className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">{icon}{label}</div>
      <div className="mt-0.5 text-lg font-semibold tracking-tight text-foreground">{value}</div>
      {sub && <div className="text-[11px] text-muted-foreground">{sub}</div>}
    </div>
  );
}

export function WarmupFlame({ accountId, enrolled: enrolledProp, requested, status, onChanged }: { accountId: string; enrolled: boolean; requested?: boolean; status?: number | null; onChanged?: () => void }) {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<WarmupDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // El estado se lleva dentro para que el fueguito se encienda al momento al activar, sin recargar la lista.
  const [enrolled, setEnrolled] = useState(enrolledProp);
  const [pending, setPending] = useState(!!requested && !enrolledProp);
  const [activating, setActivating] = useState(false);
  useEffect(() => { setEnrolled(enrolledProp); setPending(!!requested && !enrolledProp); }, [enrolledProp, requested]);

  // Encendido si está calentando; ámbar si Instantly lo pausó/bloqueó, o si está activándose (en camino).
  const lit = enrolled && (status == null || status === 1);
  const muted = (enrolled && status != null && status <= 0) || (pending && !enrolled);

  const load = useCallback(async () => {
    setLoading(true); setError(null);
    try {
      const { data: d, error: e } = await supabase.functions.invoke("instantly-warmup-detail", { body: { account_id: accountId } });
      if (e) throw e;
      setData(d as WarmupDetail);
    } catch (err: any) {
      setError(err?.message || "No se pudo cargar el calentamiento");
    } finally {
      setLoading(false);
    }
  }, [accountId]);

  const activate = useCallback(async () => {
    setActivating(true);
    try {
      const { data: d, error: e } = await supabase.functions.invoke("instantly-warmup-activate", { body: { account_id: accountId } });
      if (e) throw e;
      const r = d as { ok?: boolean; active?: boolean; pending?: boolean; noSlots?: boolean; error?: string };
      if (r.active) { setEnrolled(true); setPending(false); toast.success("Calentamiento activado"); void load(); }
      else if (r.noSlots) { toast.error("No quedan plazas de calentamiento disponibles."); }
      else { setPending(true); toast.message("Activando el calentamiento…", { description: "Puede tardar un momento en encenderse." }); }
      onChanged?.();
    } catch (err: any) {
      toast.error(err?.message || "No se pudo activar el calentamiento");
    } finally {
      setActivating(false);
    }
  }, [accountId, load, onChanged]);

  const openPanel = () => { setOpen(true); if (enrolled && !data) void load(); };

  const title = enrolled ? "Calentamiento" : "Activar calentamiento";
  const maxDay = Math.max(1, ...((data?.days || []).map((x) => x.sent)));

  return (
    <>
      <button
        type="button"
        onClick={openPanel}
        title={enrolled ? "Ver el calentamiento" : "Aún sin calentamiento"}
        className="inline-flex items-center justify-center rounded-md p-0.5 transition-transform hover:scale-110 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
        aria-label={title}
      >
        <FlameIcon lit={lit} muted={muted} />
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <FlameIcon lit={lit} muted={muted} size={20} /> {enrolled ? "Calentamiento" : "Activar calentamiento"}
            </DialogTitle>
          </DialogHeader>

          {/* Apagado: botón para activarlo. El buzón entra en el calentamiento con sus propias credenciales. */}
          {!enrolled && (
            <div className="space-y-4 py-2 text-center">
              {pending ? (
                <div className="flex flex-col items-center gap-2 py-4 text-sm text-muted-foreground">
                  <Loader2 className="h-5 w-5 animate-spin text-primary" />
                  Activando el calentamiento… puede tardar un momento en encenderse.
                </div>
              ) : (
                <>
                  <p className="text-sm text-muted-foreground">
                    Enciende el calentamiento de este buzón para mejorar la entrega. Se hace solo, por detrás, con la conexión que ya tiene.
                  </p>
                  <button
                    type="button"
                    onClick={activate}
                    disabled={activating}
                    className="inline-flex items-center gap-2 rounded-xl px-5 py-2.5 text-[14px] font-semibold text-white shadow-sm transition-transform hover:scale-[1.02] disabled:opacity-60"
                    style={{ background: "linear-gradient(90deg,#2FC6EE,#8B6BFF,#FF6FC5)" }}
                  >
                    {activating ? <><Loader2 className="h-4 w-4 animate-spin" /> Activando…</> : <><Flame className="h-4 w-4" /> Activar calentamiento</>}
                  </button>
                </>
              )}
            </div>
          )}

          {enrolled && loading && <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Cargando…</div>}
          {enrolled && !loading && error && <div className="py-8 text-center text-sm text-destructive">{error}</div>}
          {enrolled && !loading && !error && data && !data.enrolled && (
            <div className="py-8 text-center text-sm text-muted-foreground">Esta cuenta todavía no está en calentamiento.</div>
          )}

          {!loading && !error && data?.enrolled && (
            <div className="space-y-4">
              {/* Estado + salud */}
              <div className="flex items-center justify-between rounded-xl border border-border/60 bg-muted/20 px-4 py-3">
                <div>
                  <div className="text-[11px] font-medium text-muted-foreground">Estado</div>
                  <div className="flex items-center gap-1.5 text-[15px] font-semibold">
                    <FlameIcon lit={lit} muted={muted} size={16} /> {data.statusLabel}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-[11px] font-medium text-muted-foreground">Salud</div>
                  <div className="text-xl font-bold" style={{ background: "linear-gradient(90deg,#2FC6EE,#8B6BFF,#FF6FC5)", WebkitBackgroundClip: "text", backgroundClip: "text", color: "transparent" }}>
                    {data.healthLabel || (data.score != null ? `${data.score}%` : "—")}
                  </div>
                </div>
              </div>

              {/* Hoy */}
              <div className="grid grid-cols-2 gap-2">
                <Stat icon={<Flame className="h-3 w-3" />} label="Enviados hoy" value={String(data.today?.sent ?? 0)} sub={data.perDayTarget ? `objetivo ${data.perDayTarget}/día` : undefined} />
                <Stat icon={<Mail className="h-3 w-3" />} label="Recibidos hoy" value={String(data.today?.received ?? 0)} />
                <Stat icon={<Inbox className="h-3 w-3" />} label="A bandeja (total)" value={String(data.total?.inbox ?? 0)} sub={`de ${data.total?.sent ?? 0} enviados`} />
                <Stat icon={<ShieldAlert className="h-3 w-3" />} label="A spam (total)" value={String(data.total?.spam ?? 0)} />
              </div>

              {/* Últimos días */}
              {!!(data.days && data.days.length) && (
                <div>
                  <div className="mb-1.5 text-[11px] font-medium text-muted-foreground">Envíos de calentamiento (últimos días)</div>
                  <div className="flex items-end gap-1 h-20">
                    {data.days!.map((d) => (
                      <div
                        key={d.date}
                        className="flex-1 rounded-t"
                        title={`${d.date}: ${d.sent} enviados · ${d.inbox} a bandeja · ${d.spam} a spam`}
                        style={{ height: `${Math.max(d.sent ? 6 : 0, Math.round((d.sent / maxDay) * 100))}%`, background: "linear-gradient(180deg,#FF6FC5,#8B6BFF,#2FC6EE)" }}
                      />
                    ))}
                  </div>
                </div>
              )}

              {data.startedAt && (
                <div className="text-center text-[11px] text-muted-foreground">
                  Calentando desde el {new Date(data.startedAt).toLocaleDateString("es-ES", { day: "numeric", month: "long" })}
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
