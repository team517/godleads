import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, Loader2, RefreshCw, ShieldCheck, Unplug } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { useAuth } from "@/contexts/AuthContext";
import { Link } from "react-router-dom";
import { FlujoSinAceptar } from "@/components/seguimiento/FlujoSinAceptar";
import type { FlowStep } from "../../../supabase/functions/_shared/gcal";

/* Google Calendar en Configuración › Conexiones (07-12-2026). Se conecta con «Iniciar sesión con
   Google» (por Unipile, sin claves propias de Google Cloud; se abre Google, eliges la cuenta, aceptas el permiso de solo lectura y vuelves conectado). Los tokens
   se quedan en el servidor. Con ello, a quien agenda una reunión contigo y no ha aceptado la invitación le
   llega un correo pidiéndoselo, y a quien ya la aceptó, uno de gracias recordándole el día. */

export type GcalKind = "ask" | "thanks" | "nudge" | "r1d" | "r30";
export type GcalTemplates = Record<`${GcalKind}_subject` | `${GcalKind}_body`, string>;
export interface GcalSteps { nudge: boolean; r1d: boolean; r30: boolean }
/** Los correos a quien ya ha aceptado (los que no aceptan van por su flujo de seguimiento). */
export const GCAL_STEPS: { kind: GcalKind; title: string; when: string; step?: keyof GcalSteps }[] = [
  { kind: "thanks", title: "Gracias", when: "En cuanto acepta: gracias y el día y la hora." },
  { kind: "r1d", title: "Recordatorio del día antes", when: "Unas 24 h antes, si no le ha llegado ya uno parecido.", step: "r1d" },
  { kind: "r30", title: "Empezamos en 30 minutos", when: "30 minutos antes, con el enlace de la videollamada si lo hay.", step: "r30" },
];
export interface GcalStatus {
  /** Al desconectar: la cuenta sigue conectada en Reuniones. */
  kept?: boolean;
  connected: boolean;
  calendar?: string | null;
  timezone?: string | null;
  mailbox_id?: string | null;
  auto_send?: boolean;
  templates?: GcalTemplates;
  steps?: GcalSteps;
  flow?: FlowStep[];
  flow_custom?: boolean;
  funnel_stages?: { id: string; name: string }[];
  noshow_flow?: FlowStep[];
  noshow_custom?: boolean;
  noshow_auto?: boolean;
  rebook_url?: string | null;
  last_sync_at?: string | null;
  last_error?: string | null;
  mailboxes?: { id: string; email: string }[];
  auth_type?: string;
  oauth_ready?: boolean;
  error?: string;
}

export async function gcalCall<T = GcalStatus>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("google-calendar", { body });
  if (error) {
    let msg = error.message;
    try { const j = await (error as any).context?.json?.(); if (j?.error) msg = j.error; } catch { /* nada */ }
    throw new Error(msg);
  }
  if ((data as any)?.error) throw new Error((data as any).error);
  return data as T;
}

/** La «G» de Google, para el botón de iniciar sesión. */
export function GoogleG({ size = 18 }: { size?: number }) {
  return (
    <svg viewBox="0 0 48 48" width={size} height={size} aria-hidden="true" className="shrink-0">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

const RETURN_REASONS: Record<string, string> = {
  cancelado: "Has cancelado el permiso en Google. Vuelve a intentarlo cuando quieras.",
  permiso: "Falta el permiso para ver tus eventos: al iniciar sesión, deja marcada la casilla del calendario.",
  caducado: "El enlace de conexión ha caducado. Pulsa «Iniciar sesión con Google» otra vez.",
  enlace: "Esa conexión no es válida. Pulsa «Iniciar sesión con Google» otra vez.",
  config: "La conexión con Google aún no está configurada.",
};

/** Icono oficial de Google Calendar (public/brand/google-calendar-icon.png, 210 px: nítido hasta ~100 px). */
export function GoogleCalendarMark({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <img src="/brand/google-calendar-icon.png" width={size} height={size} alt="Google Calendar" draggable={false}
      className={cn("shrink-0 select-none object-contain", className)} />
  );
}

/** Logo completo (icono + «Calendar»), con su versión clara para el modo oscuro. */
export function GoogleCalendarLogo({ height = 30, className }: { height?: number; className?: string }) {
  const width = Math.round((height * 932) / 210);
  return (
    <span className={cn("inline-flex shrink-0", className)} role="img" aria-label="Google Calendar">
      <img src="/brand/google-calendar-logo.png" width={width} height={height} alt="" draggable={false} className="select-none object-contain dark:hidden" />
      <img src="/brand/google-calendar-logo-dark.png" width={width} height={height} alt="" draggable={false} className="hidden select-none object-contain dark:block" />
    </span>
  );
}

const fmtSync = (iso?: string | null) => iso ? new Date(iso).toLocaleString("es-ES", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "todavía no";

export function GoogleCalendarCard() {
  const { user } = useAuth();
  // Seguimiento › Reuniones es para todos desde el 19-12-2026.
  const hasPanel = !!user;
  const [st, setSt] = useState<GcalStatus | null>(null);
  const [busy, setBusy] = useState<null | "connect" | "save" | "off" | "sync">(null);
  const [showTpl, setShowTpl] = useState(false);
  const [tpl, setTpl] = useState<GcalTemplates | null>(null);

  const load = useCallback(async () => {
    try { const s = await gcalCall({ action: "status" }); setSt(s); setTpl(s.templates || null); }
    catch (e: any) { setSt({ connected: false, error: e.message }); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  // Vuelta de Google (?gcal=ok|error): aviso y se limpia la dirección para que no salga otra vez.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const res = q.get("gcal");
    if (!res) return;
    if (res === "ok") toast.success("Google Calendar conectado");
    else toast.error(RETURN_REASONS[q.get("gcal_reason") || ""] || "No se ha podido conectar con Google. Inténtalo otra vez.");
    // Si se conectó desde Seguimiento, de vuelta allí.
    let back: string | null = null;
    try { back = localStorage.getItem("gcal-back"); localStorage.removeItem("gcal-back"); } catch { /* nada */ }
    if (res === "ok" && (back === "/seguimiento" || back === "/reuniones")) { window.location.assign(back); return; }
    q.delete("gcal"); q.delete("gcal_reason");
    const rest = q.toString();
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${rest ? `?${rest}` : ""}${window.location.hash}`);
  }, []);

  const connect = async () => {
    setBusy("connect");
    try {
      const { url } = await gcalCall<{ url: string }>({ action: "connect_url" });
      window.location.assign(url);
    } catch (e: any) { toast.error(e.message); setBusy(null); }
  };
  const save = async (patch: Record<string, unknown>, ok?: string) => {
    setBusy("save");
    try { const s = await gcalCall({ action: "settings", ...patch }); setSt(s); setTpl(s.templates || null); if (ok) toast.success(ok); }
    catch (e: any) { toast.error(e.message); }
    finally { setBusy(null); }
  };
  const sync = async () => {
    setBusy("sync");
    try {
      const r = await gcalCall<{ meetings: number; sent: number; failed: number }>({ action: "sync" });
      toast.success(`Calendario al día: ${r.meetings} invitado${r.meetings === 1 ? "" : "s"} en tus próximas reuniones${r.sent ? ` · ${r.sent} correo${r.sent === 1 ? "" : "s"} enviado${r.sent === 1 ? "" : "s"}` : ""}.`);
      if (r.failed) toast.error(`${r.failed} correo${r.failed === 1 ? "" : "s"} no se ha${r.failed === 1 ? "" : "n"} podido enviar. ${hasPanel ? "Míralo en Seguimiento › Reuniones." : "Revisa que el buzón esté conectado."}`);
      await load();
    } catch (e: any) { toast.error(e.message); }
    finally { setBusy(null); }
  };
  const disconnect = async () => {
    if (!window.confirm("¿Desconectar Google Calendar? Se le quita el permiso a Funnyleads y dejan de enviarse los correos de confirmación.")) return;
    setBusy("off");
    try { const r = await gcalCall({ action: "disconnect" }); setSt(r); toast.success("Google Calendar desconectado", r.kept ? { description: "Tu calendario sigue conectado en Reuniones. Para quitarlo del todo, hazlo desde allí." } : undefined); }
    catch (e: any) { toast.error(e.message); }
    finally { setBusy(null); }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle className="flex items-center">
            <GoogleCalendarLogo height={30} />
          </CardTitle>
          {st?.connected ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 dark:bg-[rgba(16,185,129,0.15)] px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400"><CheckCircle2 className="h-3.5 w-3.5" /> Conectado</span>
          ) : st ? (
            <span className="rounded-full bg-muted px-2.5 py-1 text-xs font-semibold text-muted-foreground">Sin conectar</span>
          ) : null}
        </div>
        <CardDescription className="pt-1">
          Para que lleguen todos a la reunión: a quien agenda contigo y aún no ha aceptado la invitación le escribimos para que la acepte,
          y a quien ya la aceptó le damos las gracias y le recordamos el día y la hora.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-5">
        {!st ? (
          <p className="flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Cargando…</p>
        ) : !st.connected ? (
          <div className="space-y-4">
            {st.oauth_ready === false ? (
              <p className="rounded-xl bg-muted/50 px-4 py-3 text-sm text-muted-foreground">
                {hasPanel
                  ? "Falta un paso: guardar la clave de Unipile en LinkedIn › Configuración (la misma que usa LinkedIn). En cuanto esté, aquí aparece el botón «Iniciar sesión con Google»."
                  : "Muy pronto podrás conectar tu Google Calendar desde aquí."}
              </p>
            ) : (
              <button
                type="button" onClick={connect} disabled={busy === "connect"}
                className="inline-flex h-11 items-center gap-3 rounded-full border border-[#DADCE0] bg-white px-5 text-sm font-medium text-[#1F1F1F] shadow-sm transition hover:bg-[#F8FAFF] hover:shadow disabled:opacity-60 dark:border-[#8E918F] dark:bg-[#131314] dark:text-[#E3E3E3] dark:hover:bg-[#1f1f20]"
              >
                {busy === "connect" ? <Loader2 className="h-[18px] w-[18px] animate-spin" /> : <GoogleG />}
                Iniciar sesión con Google
              </button>
            )}
            <p className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground">
              <ShieldCheck className="mt-0.5 h-4 w-4 flex-shrink-0 text-emerald-600 dark:text-[#6FF6CC]" />
              <span>
                Se abre Google, inicias sesión con tu cuenta y aceptas. No hace falta copiar nada. Solo pedimos <b>ver</b> tus eventos: no podemos crear, cambiar ni borrar nada de tu calendario.
                Los correos salen desde tu buzón conectado en Funnyleads (el mismo correo con el que organizas la reunión).
              </span>
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/30 px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-foreground">{st.calendar || "Tu calendario"}</p>
                <p className="truncate text-xs text-muted-foreground">Última lectura: {fmtSync(st.last_sync_at)}{st.timezone ? ` · ${st.timezone}` : ""} · se mira cada 5 minutos</p>
              </div>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" onClick={sync} disabled={busy === "sync"} className="gap-1.5">
                  {busy === "sync" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />} Revisar ahora
                </Button>
                <Button variant="outline" size="sm" onClick={disconnect} disabled={busy === "off"} className="gap-1.5">
                  {busy === "off" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Unplug className="h-3.5 w-3.5" />} Desconectar
                </Button>
              </div>
            </div>
            {st.last_error && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-200">
                <p className="flex items-start gap-2"><AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0" /> {st.last_error}</p>
                {/Iniciar sesión con Google|Conectar con Google|vuelve a conectar/i.test(st.last_error) && st.oauth_ready !== false && (
                  <Button size="sm" variant="outline" onClick={connect} disabled={busy === "connect"} className="gap-2 bg-white dark:bg-transparent"><GoogleG size={14} /> Volver a conectar</Button>
                )}
              </div>
            )}
            {st.auth_type === "ical" && !st.last_error && st.oauth_ready !== false && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border px-3 py-2 text-sm text-muted-foreground">
                <span>Está conectado con la dirección iCal. Cámbialo a la conexión de Google, que es más segura.</span>
                <Button size="sm" variant="outline" onClick={connect} disabled={busy === "connect"} className="gap-2"><GoogleG size={14} /> Iniciar sesión con Google</Button>
              </div>
            )}

            <div className="flex items-start justify-between gap-4 rounded-xl border border-border px-4 py-3">
              <div className="space-y-1">
                <Label htmlFor="gcal-auto" className="text-sm font-semibold">Enviar los correos solo</Label>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Solo en las reuniones que organizas tú con gente de fuera (no a tus compañeros). Si no ha aceptado, se le pide que acepte (y, si sigue
                  sin hacerlo, se le insiste una vez); cuando acepta, se le dan las gracias; y a todos se les recuerda el día antes y 30 minutos antes.
                  Nunca dos correos en menos de 12 horas (salvo el de 30 minutos), nada de noche y nada a quien rechaza. Si la reunión cambia de hora, se vuelve a empezar.
                  {hasPanel ? <> Apagado, lo ves todo en <b>Seguimiento › Reuniones</b> y envías tú.</> : " Apagado, no se envía nada."}
                </p>
              </div>
              <Switch id="gcal-auto" checked={!!st.auto_send} onCheckedChange={(v) => save({ auto_send: v }, v ? "Los correos saldrán solos" : "Los correos ya no saldrán solos")} disabled={busy === "save"} />
            </div>

            <div className="space-y-2">
              <Label>Buzón de reserva</Label>
              <Select value={st.mailbox_id || "none"} onValueChange={(v) => save({ mailbox_id: v === "none" ? null : v }, "Buzón guardado")} disabled={busy === "save"}>
                <SelectTrigger aria-label="Buzón de reserva"><SelectValue placeholder="Elige un buzón" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Solo el del organizador</SelectItem>
                  {(st.mailboxes || []).map((b) => <SelectItem key={b.id} value={b.id}>{b.email}</SelectItem>)}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">Se envía desde el buzón con el que organizas la reunión. Si ese no está conectado en Funnyleads, desde este.</p>
            </div>

            <div className="space-y-2 rounded-xl border border-border px-4 py-3">
              <p className="text-sm font-semibold">Cuando acepta</p>
              {GCAL_STEPS.map((g) => (
                <div key={g.kind} className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-sm">{g.title}</p>
                    <p className="text-xs text-muted-foreground">{g.when}</p>
                  </div>
                  {g.step ? (
                    <Switch aria-label={g.title} checked={st.steps ? st.steps[g.step] !== false : true} disabled={busy === "save"}
                      onCheckedChange={(v) => save({ steps: { [g.step as string]: v } }, v ? `«${g.title}» activado` : `«${g.title}» desactivado`)} />
                  ) : <span className="pt-0.5 text-xs text-muted-foreground">Siempre</span>}
                </div>
              ))}
            </div>

            {hasPanel
              ? <p className="rounded-xl border border-dashed border-border px-4 py-3 text-xs text-muted-foreground">Los que <b>no aceptan</b> van por su propio flujo de seguimiento, que creas y editas como una campaña en <Link to="/seguimiento?tab=reuniones" className="font-medium text-primary hover:underline">Seguimiento › Reuniones</Link>.</p>
              : <FlujoSinAceptar status={st} onSaved={setSt} />}

            <div className="rounded-xl border border-border">
              <button type="button" onClick={() => setShowTpl((v) => !v)} className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-semibold">
                Textos de los correos
                <ChevronDown className={cn("h-4 w-4 transition-transform", showTpl && "rotate-180")} />
              </button>
              {showTpl && tpl && (
                <div className="space-y-4 border-t border-border px-4 py-4">
                  <p className="text-xs text-muted-foreground">
                    Puedes usar <code>{"{{nombre}}"}</code>, <code>{"{{dia}}"}</code>, <code>{"{{hora}}"}</code>, <code>{"{{titulo}}"}</code> y <code>{"{{cuando}}"}</code> («hoy», «mañana», «el jueves»).
                    En los recordatorios, <code>{"{{acepta}}"}</code> añade «acepta la invitación» solo a quien no la ha aceptado y <code>{"{{enlace}}"}</code> el enlace de la videollamada. La firma del buzón se añade sola.
                  </p>
                  {GCAL_STEPS.map((g) => (
                    <div key={g.kind} className="space-y-2">
                      <Label htmlFor={`gcal-${g.kind}-s`}>{g.title} · asunto</Label>
                      <Input id={`gcal-${g.kind}-s`} value={tpl[`${g.kind}_subject`] || ""} onChange={(e) => setTpl({ ...tpl, [`${g.kind}_subject`]: e.target.value })} />
                      <Textarea aria-label={`${g.title} · texto`} rows={7} value={tpl[`${g.kind}_body`] || ""} onChange={(e) => setTpl({ ...tpl, [`${g.kind}_body`]: e.target.value })} />
                    </div>
                  ))}
                  <div className="flex justify-end">
                    <Button size="sm" onClick={() => save({ ...tpl }, "Textos guardados")} disabled={busy === "save"} className="gap-1.5">
                      {busy === "save" && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Guardar textos
                    </Button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
