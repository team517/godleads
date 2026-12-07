import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, CalendarCheck2, CalendarX2, CheckCircle2, Clock, EyeOff, Eye, HelpCircle, Loader2, Mail, RefreshCw, Send } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { gcalCall, GoogleCalendarMark, type GcalStatus } from "@/components/settings/GoogleCalendarCard";

/* Seguimiento › Reuniones (07-12-2026): las próximas reuniones de Google Calendar con gente de fuera,
   si cada invitado ha aceptado la invitación y qué correos se le han enviado («acepta la invitación» y
   «gracias, nos vemos el…»). */

export interface GcalMeeting {
  id: string; event_uid: string; summary: string | null; start_at: string; end_at: string | null;
  attendee_email: string; attendee_name: string | null; partstat: string; event_status: string; skip: boolean;
  ask_sent_at: string | null; thanks_sent_at: string | null; last_error: string | null; sent_from: string | null;
  next: "ask" | "thanks" | null;
}
interface MeetingsResp { auto_send: boolean; last_sync_at: string | null; last_error: string | null; timezone: string | null; meetings: GcalMeeting[] }

const STATE: Record<string, { label: string; cls: string; icon: typeof CheckCircle2 }> = {
  ACCEPTED: { label: "Aceptada", cls: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400", icon: CheckCircle2 },
  "NEEDS-ACTION": { label: "Sin aceptar", cls: "bg-amber-500/10 text-amber-700 dark:text-amber-400", icon: Clock },
  TENTATIVE: { label: "Quizás", cls: "bg-amber-500/10 text-amber-700 dark:text-amber-400", icon: HelpCircle },
  DECLINED: { label: "Rechazada", cls: "bg-red-500/10 text-red-700 dark:text-red-400", icon: CalendarX2 },
};
const dayKey = (iso: string, tz: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
const dayLabel = (iso: string, tz: string) => {
  const s = new Intl.DateTimeFormat("es-ES", { timeZone: tz, weekday: "long", day: "numeric", month: "long" }).format(new Date(iso));
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const hourOf = (iso: string, tz: string) => new Intl.DateTimeFormat("es-ES", { timeZone: tz, hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date(iso));
const short = (iso: string) => new Date(iso).toLocaleString("es-ES", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** Agrupa por reunión (un evento puede tener varios invitados de fuera) y por día. */
export function groupMeetings(list: GcalMeeting[], tz: string) {
  const days = new Map<string, { label: string; events: Map<string, GcalMeeting[]> }>();
  for (const m of list) {
    const k = dayKey(m.start_at, tz);
    if (!days.has(k)) days.set(k, { label: dayLabel(m.start_at, tz), events: new Map() });
    const ev = days.get(k)!.events;
    const ek = m.event_uid;   // dentro del mismo día, una reunión = un evento del calendario
    if (!ev.has(ek)) ev.set(ek, []);
    ev.get(ek)!.push(m);
  }
  return [...days.entries()].map(([key, d]) => ({ key, label: d.label, events: [...d.events.values()] }));
}

export function ReunionesPanel() {
  const [conn, setConn] = useState<GcalStatus | null>(null);
  const [data, setData] = useState<MeetingsResp | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [showPast, setShowPast] = useState(false);

  const load = useCallback(async () => {
    try {
      const s = await gcalCall({ action: "status" });
      setConn(s);
      if (s.connected) setData(await gcalCall<MeetingsResp>({ action: "meetings" }));
    } catch (e: any) { toast.error(e.message); setConn((c) => c || { connected: false }); }
  }, []);
  useEffect(() => { void load(); const t = setInterval(() => { if (!document.hidden) void load(); }, 60_000); return () => clearInterval(t); }, [load]);

  const tz = data?.timezone || "Europe/Madrid";
  const visible = useMemo(() => (data?.meetings || []).filter((m) => showPast || (m.event_status !== "cancelled" && Date.parse(m.start_at) > Date.now() - 60 * 60_000)), [data, showPast]);
  const groups = useMemo(() => groupMeetings(visible, tz), [visible, tz]);
  const counts = useMemo(() => {
    const up = (data?.meetings || []).filter((m) => m.event_status !== "cancelled" && Date.parse(m.start_at) > Date.now());
    return { total: up.length, accepted: up.filter((m) => m.partstat === "ACCEPTED").length, pending: up.filter((m) => m.partstat === "NEEDS-ACTION" || m.partstat === "TENTATIVE").length, declined: up.filter((m) => m.partstat === "DECLINED").length };
  }, [data]);

  const sync = async () => {
    setBusy("sync");
    try { const r = await gcalCall<{ sent: number; failed: number }>({ action: "sync" }); if (r.sent) toast.success(`${r.sent} correo${r.sent === 1 ? "" : "s"} enviado${r.sent === 1 ? "" : "s"}`); else toast.success("Calendario al día"); if (r.failed) toast.error(`${r.failed} no se ha${r.failed === 1 ? "" : "n"} podido enviar`); await load(); }
    catch (e: any) { toast.error(e.message); }
    finally { setBusy(null); }
  };
  const send = async (m: GcalMeeting) => {
    setBusy(m.id);
    try { const r = await gcalCall<{ kind: string }>({ action: "send", id: m.id }); toast.success(r.kind === "ask" ? `Pedida la confirmación a ${m.attendee_email}` : `Gracias enviadas a ${m.attendee_email}`); await load(); }
    catch (e: any) { toast.error(e.message); }
    finally { setBusy(null); }
  };
  const skip = async (m: GcalMeeting) => {
    setBusy(m.id);
    try { await gcalCall({ action: "skip", id: m.id, skip: !m.skip }); await load(); }
    catch (e: any) { toast.error(e.message); }
    finally { setBusy(null); }
  };

  if (!conn) return <p className="flex items-center gap-2 p-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Cargando reuniones…</p>;
  if (!conn.connected) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-3 p-10 text-center">
          <GoogleCalendarMark size={52} />
          <h2 className="text-lg font-semibold">Conecta tu Google Calendar</h2>
          <p className="max-w-md text-sm text-muted-foreground">Verás aquí tus próximas reuniones, quién ha aceptado la invitación y quién no, y les escribiremos para que acepten (o para darles las gracias y recordarles el día).</p>
          <Button asChild><Link to="/settings?tab=conexiones">Ir a Configuración › Conexiones</Link></Button>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: "Invitados en próximas reuniones", v: counts.total, cls: "text-foreground" },
          { label: "Han aceptado", v: counts.accepted, cls: "text-emerald-600" },
          { label: "Sin aceptar", v: counts.pending, cls: "text-amber-600" },
          { label: "Han rechazado", v: counts.declined, cls: "text-red-600" },
        ].map((k) => (
          <Card key={k.label}><CardContent className="p-4"><p className={cn("text-2xl font-semibold", k.cls)}>{k.v}</p><p className="text-xs text-muted-foreground">{k.label}</p></CardContent></Card>
        ))}
      </div>

      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 space-y-0">
          <CardTitle className="flex items-center gap-2 text-sm"><GoogleCalendarMark size={20} /> Reuniones de {conn.calendar || "tu calendario"}</CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <span className={cn("rounded-full px-2.5 py-1 text-xs font-semibold", data?.auto_send ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" : "bg-muted text-muted-foreground")}>
              {data?.auto_send ? "Los correos salen solos" : "Envío manual"}
            </span>
            <Button variant="ghost" size="sm" onClick={() => setShowPast((v) => !v)} className="h-8 text-xs">{showPast ? "Ocultar pasadas y canceladas" : "Ver pasadas y canceladas"}</Button>
            <Button variant="outline" size="sm" onClick={sync} disabled={busy === "sync"} className="h-8 gap-1.5">
              {busy === "sync" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />} Revisar ahora
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-5">
          <p className="text-xs text-muted-foreground">
            Última lectura: {data?.last_sync_at ? short(data.last_sync_at) : "todavía no"} · se revisa cada 10 minutos. Solo las reuniones que organizas tú con gente de fuera.{" "}
            <Link to="/settings?tab=conexiones" className="font-medium text-primary hover:underline">Ajustes y textos</Link>
          </p>
          {data?.last_error && <p className="flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:bg-amber-950/40 dark:text-amber-200"><AlertTriangle className="mt-0.5 h-4 w-4 flex-shrink-0" /> {data.last_error}</p>}

          {!groups.length ? (
            <div className="flex flex-col items-center gap-2 py-10 text-center text-sm text-muted-foreground">
              <CalendarCheck2 className="h-8 w-8 text-muted-foreground/60" />
              No hay reuniones próximas con invitados de fuera.
            </div>
          ) : groups.map((g) => (
            <div key={g.key} className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{g.label}</p>
              {g.events.map((ms) => (
                <div key={ms[0].event_uid + ms[0].start_at} className={cn("rounded-xl border border-border", ms[0].event_status === "cancelled" && "opacity-60")}>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border/70 px-4 py-2.5">
                    <span className="text-sm font-semibold tabular-nums">{hourOf(ms[0].start_at, tz)}</span>
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">{ms[0].summary || "Reunión"}</span>
                    {ms[0].event_status === "cancelled" && <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">Cancelada</span>}
                  </div>
                  <ul className="divide-y divide-border/60">
                    {ms.map((m) => {
                      const st = STATE[m.partstat] || STATE["NEEDS-ACTION"];
                      const Icon = st.icon;
                      return (
                        <li key={m.id} className={cn("flex flex-wrap items-center gap-3 px-4 py-2.5", m.skip && "opacity-60")}>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm">{m.attendee_name || m.attendee_email}{m.attendee_name && <span className="text-muted-foreground"> · {m.attendee_email}</span>}</p>
                            <p className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
                              {m.ask_sent_at && <span className="inline-flex items-center gap-1"><Mail className="h-3 w-3" /> Pedida la confirmación {short(m.ask_sent_at)}</span>}
                              {m.thanks_sent_at && <span className="inline-flex items-center gap-1"><Mail className="h-3 w-3" /> Gracias enviadas {short(m.thanks_sent_at)}</span>}
                              {m.skip && <span>Sin correos para esta persona</span>}
                              {!m.skip && m.next && data?.auto_send && !m.last_error && <span>{m.next === "ask" ? "Se le pedirá que acepte en la próxima revisión" : "Se le darán las gracias en la próxima revisión"}</span>}
                            </p>
                            {m.last_error && <p className="mt-0.5 text-xs text-red-600">{m.last_error}</p>}
                          </div>
                          <span className={cn("inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold", st.cls)}><Icon className="h-3.5 w-3.5" /> {st.label}</span>
                          {m.next && !m.skip && (
                            <Button size="sm" variant={data?.auto_send ? "outline" : "default"} className="h-8 gap-1.5" disabled={busy === m.id} onClick={() => void send(m)}>
                              {busy === m.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                              {m.next === "ask" ? "Pedir que acepte" : "Enviar gracias"}
                            </Button>
                          )}
                          {m.event_status !== "cancelled" && (
                            <Button size="icon" variant="ghost" className="h-8 w-8" title={m.skip ? "Volver a enviarle correos" : "No enviarle correos"} aria-label={m.skip ? "Volver a enviarle correos" : "No enviarle correos"} disabled={busy === m.id} onClick={() => void skip(m)}>
                              {m.skip ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
                            </Button>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
