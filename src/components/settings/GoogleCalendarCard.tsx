import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, ExternalLink, Link2, Loader2, RefreshCw, Unplug } from "lucide-react";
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

/* Google Calendar en Configuración › Conexiones (07-12-2026). Se pega la «Dirección secreta en formato
   iCal» (solo lectura): va directa a la función `google-calendar` y nunca vuelve al navegador. Con ella,
   a quien agenda una reunión contigo y no ha aceptado la invitación le llega un correo pidiéndoselo, y a
   quien ya la aceptó, uno de gracias recordándole el día. */

export interface GcalTemplates { ask_subject: string; ask_body: string; thanks_subject: string; thanks_body: string }
export interface GcalStatus {
  connected: boolean;
  calendar?: string | null;
  timezone?: string | null;
  mailbox_id?: string | null;
  auto_send?: boolean;
  templates?: GcalTemplates;
  last_sync_at?: string | null;
  last_error?: string | null;
  mailboxes?: { id: string; email: string }[];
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

/** Icono de calendario con los colores de Google (dibujado aquí, nítido a cualquier tamaño). */
export function GoogleCalendarMark({ size = 28, className }: { size?: number; className?: string }) {
  return (
    <svg viewBox="0 0 40 40" width={size} height={size} className={cn("shrink-0", className)} role="img" aria-label="Google Calendar">
      <rect x="4" y="6" width="32" height="30" rx="6" fill="#fff" stroke="#DADCE0" strokeWidth="1.5" />
      <path d="M4 12a6 6 0 0 1 6-6h20a6 6 0 0 1 6 6v3H4z" fill="#4285F4" />
      <rect x="11" y="2.5" width="3.2" height="7" rx="1.6" fill="#1967D2" />
      <rect x="25.8" y="2.5" width="3.2" height="7" rx="1.6" fill="#1967D2" />
      <text x="20" y="31" textAnchor="middle" fontFamily="Arial, Helvetica, sans-serif" fontWeight="700" fontSize="13" fill="#1A73E8">31</text>
      <path d="M30 36h0a6 6 0 0 0 6-6v0l-6 6z" fill="#EA4335" />
      <path d="M4 30v0a6 6 0 0 0 6 6h0" fill="none" stroke="#34A853" strokeWidth="1.5" />
    </svg>
  );
}

const fmtSync = (iso?: string | null) => iso ? new Date(iso).toLocaleString("es-ES", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "todavía no";

export function GoogleCalendarCard() {
  const { user } = useAuth();
  // Seguimiento › Reuniones solo existe para el dueño (como el resto de Seguimiento).
  const hasPanel = (user?.email || "").toLowerCase() === "hello@onepulso.blog";
  const [st, setSt] = useState<GcalStatus | null>(null);
  const [url, setUrl] = useState("");
  const [busy, setBusy] = useState<null | "connect" | "save" | "off" | "sync">(null);
  const [showTpl, setShowTpl] = useState(false);
  const [tpl, setTpl] = useState<GcalTemplates | null>(null);

  const load = useCallback(async () => {
    try { const s = await gcalCall({ action: "status" }); setSt(s); setTpl(s.templates || null); }
    catch (e: any) { setSt({ connected: false, error: e.message }); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  const connect = async () => {
    if (!url.trim()) return;
    setBusy("connect");
    try { const s = await gcalCall({ action: "connect", url: url.trim() }); setSt(s); setTpl(s.templates || null); setUrl(""); toast.success("Google Calendar conectado"); }
    catch (e: any) { toast.error(e.message); }
    finally { setBusy(null); }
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
    if (!window.confirm("¿Desconectar Google Calendar? Se borra la dirección guardada y deja de enviar los correos de confirmación.")) return;
    setBusy("off");
    try { setSt(await gcalCall({ action: "disconnect" })); toast.success("Google Calendar desconectado"); }
    catch (e: any) { toast.error(e.message); }
    finally { setBusy(null); }
  };

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle className="flex items-center gap-2.5 font-display text-[19px] font-semibold tracking-[-0.02em]">
            <GoogleCalendarMark size={32} /> Google Calendar
          </CardTitle>
          {st?.connected ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500/10 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-400"><CheckCircle2 className="h-3.5 w-3.5" /> Conectado</span>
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
          <div className="space-y-3">
            <div className="space-y-2">
              <Label htmlFor="gcal-url">Dirección secreta en formato iCal</Label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input id="gcal-url" type="password" autoComplete="off" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://calendar.google.com/calendar/ical/…/basic.ics" className="flex-1" />
                <Button onClick={connect} disabled={!url.trim() || busy === "connect"} className="gap-2">
                  {busy === "connect" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Link2 className="h-4 w-4" />} Conectar
                </Button>
              </div>
            </div>
            <ol className="list-decimal space-y-1 pl-5 text-xs leading-relaxed text-muted-foreground">
              <li>Abre Google Calendar en el ordenador y entra en <b>Configuración</b> (la rueda de arriba a la derecha).</li>
              <li>A la izquierda, en <b>Configuración de mis calendarios</b>, pulsa tu calendario.</li>
              <li>Baja hasta <b>Integrar el calendario</b> y copia la <b>Dirección secreta en formato iCal</b>.</li>
            </ol>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Es solo de lectura: no puede cambiar nada de tu calendario. Se guarda solo en el servidor y no se vuelve a mostrar.
              Los correos salen desde tu buzón conectado en Funnyleads (el mismo correo con el que organizas la reunión).{" "}
              <a href="https://calendar.google.com/calendar/r/settings" target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 font-medium text-primary hover:underline">
                Abrir Google Calendar <ExternalLink className="h-3 w-3" />
              </a>
            </p>
          </div>
        ) : (
          <div className="space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/30 px-4 py-3">
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold text-foreground">{st.calendar || "Tu calendario"}</p>
                <p className="truncate text-xs text-muted-foreground">Última lectura: {fmtSync(st.last_sync_at)}{st.timezone ? ` · ${st.timezone}` : ""} · se mira cada 10 minutos</p>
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
              <p className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-200"><AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0" /> {st.last_error}</p>
            )}

            <div className="flex items-start justify-between gap-4 rounded-xl border border-border px-4 py-3">
              <div className="space-y-1">
                <Label htmlFor="gcal-auto" className="text-sm font-semibold">Enviar los correos solo</Label>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Solo en las reuniones que organizas tú con gente de fuera (no a tus compañeros). Si no ha aceptado, un correo pidiéndole que acepte
                  la invitación (pasados unos minutos desde que se agendó, por si la acepta sola). Cuando la acepta, uno de gracias con el día y la hora.
                  Cada correo sale una sola vez; si la reunión cambia de hora, se vuelve a empezar.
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

            <div className="rounded-xl border border-border">
              <button type="button" onClick={() => setShowTpl((v) => !v)} className="flex w-full items-center justify-between px-4 py-3 text-left text-sm font-semibold">
                Textos de los correos
                <ChevronDown className={cn("h-4 w-4 transition-transform", showTpl && "rotate-180")} />
              </button>
              {showTpl && tpl && (
                <div className="space-y-4 border-t border-border px-4 py-4">
                  <p className="text-xs text-muted-foreground">Puedes usar <code>{"{{nombre}}"}</code>, <code>{"{{dia}}"}</code>, <code>{"{{hora}}"}</code> y <code>{"{{titulo}}"}</code>. La firma del buzón se añade sola.</p>
                  <div className="space-y-2">
                    <Label htmlFor="gcal-ask-s">Si no ha aceptado · asunto</Label>
                    <Input id="gcal-ask-s" value={tpl.ask_subject} onChange={(e) => setTpl({ ...tpl, ask_subject: e.target.value })} />
                    <Textarea aria-label="Si no ha aceptado · texto" rows={8} value={tpl.ask_body} onChange={(e) => setTpl({ ...tpl, ask_body: e.target.value })} />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="gcal-thx-s">Si ya ha aceptado · asunto</Label>
                    <Input id="gcal-thx-s" value={tpl.thanks_subject} onChange={(e) => setTpl({ ...tpl, thanks_subject: e.target.value })} />
                    <Textarea aria-label="Si ya ha aceptado · texto" rows={8} value={tpl.thanks_body} onChange={(e) => setTpl({ ...tpl, thanks_body: e.target.value })} />
                  </div>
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
