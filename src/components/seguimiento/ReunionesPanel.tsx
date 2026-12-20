import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { gcalCall, GoogleCalendarMark, type GcalKind, type GcalStatus } from "@/components/settings/GoogleCalendarCard";
import { FlujoSinAceptar } from "@/components/seguimiento/FlujoSinAceptar";
import { HistorialInvitado } from "@/components/seguimiento/HistorialInvitado";
import { Av, D, Ic, SegHero } from "./SegUi";

/* Seguimiento › Reuniones (07-12-2026): las próximas reuniones de Google Calendar con gente de fuera,
   si cada invitado ha aceptado la invitación y qué correos se le han enviado. Seguimiento (09-12-2026):
   además de «acepta» y «gracias», se insiste a quien no acepta y se recuerda el día antes y 30 minutos
   antes; cualquiera de ellos se puede mandar a mano con «Enviar correo». Rediseño 1:1 (18-12-2026) con
   «SeguimientoReuniones»: cifras, flujo en tarjetas, reuniones por día y el estado de las invitaciones. */

export interface GcalMeeting {
  id: string; event_uid: string; summary: string | null; start_at: string; end_at: string | null;
  attendee_email: string; attendee_name: string | null; partstat: string; event_status: string; skip: boolean;
  ask_sent_at: string | null; thanks_sent_at: string | null; last_error: string | null; sent_from: string | null;
  nudge_sent_at?: string | null; r1d_sent_at?: string | null; r30_sent_at?: string | null; meeting_url?: string | null;
  next: GcalKind | null;
  manual?: GcalKind[];
  /** Solo a quien no ha aceptado: su flujo de seguimiento. */
  flow?: { done: { id: string; name: string; at: string; skipped?: boolean }[]; next: { id: string; name: string; at: string } | null };
  next_step?: { id: string; name: string } | null;
  manual_steps?: { id: string; name: string }[];
}

export const KIND_LABEL: Record<GcalKind, string> = { ask: "Pedir que acepte", thanks: "Gracias", nudge: "Insistir en que acepte", r1d: "Recordatorio del día antes", r30: "Empezamos en 30 minutos" };
const SENT_LABEL: Record<GcalKind, string> = { ask: "Pedida la confirmación", thanks: "Gracias enviadas", nudge: "Insistido", r1d: "Recordatorio enviado", r30: "Aviso de 30 min" };
const SENT_KEY: Record<GcalKind, keyof GcalMeeting> = { ask: "ask_sent_at", thanks: "thanks_sent_at", nudge: "nudge_sent_at", r1d: "r1d_sent_at", r30: "r30_sent_at" };
/** Correos ya enviados a este invitado, en orden. Puro. */
export function sentList(m: GcalMeeting): { kind: GcalKind; at: string }[] {
  return (Object.keys(SENT_KEY) as GcalKind[]).flatMap((k) => (m[SENT_KEY[k]] ? [{ kind: k, at: String(m[SENT_KEY[k]]) }] : [])).sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
}
export interface MeetingsResp { auto_send: boolean; last_sync_at: string | null; last_error: string | null; timezone: string | null; meetings: GcalMeeting[] }

/** Reuniones próximas (una por evento): lo que cuenta la pestaña «Reuniones». Puro. */
export function upcomingMeetings(list: GcalMeeting[], now = Date.now()) {
  return new Set(list.filter((m) => m.event_status !== "cancelled" && Date.parse(m.start_at) > now - 60 * 60_000).map((m) => `${m.event_uid}|${m.start_at}`)).size;
}

const STATE: Record<string, { label: string; bg: string; fg: string; d: string }> = {
  ACCEPTED: { label: "Aceptada", bg: "var(--dk-b-e7f6ee)", fg: "var(--dk-f-0c7a4b)", d: D.checkCircle },
  "NEEDS-ACTION": { label: "Sin aceptar", bg: "var(--dk-b-fff4e5)", fg: "var(--dk-f-b45309)", d: D.clock },
  TENTATIVE: { label: "Quizás", bg: "var(--dk-b-eef0ff)", fg: "var(--dk-f-1d33fd)", d: D.help },
  DECLINED: { label: "Rechazada", bg: "var(--dk-b-fdecec)", fg: "var(--dk-f-b42318)", d: D.calX },
};
const dayKey = (iso: string, tz: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));
const dayLabel = (iso: string, tz: string) => {
  const s = new Intl.DateTimeFormat("es-ES", { timeZone: tz, weekday: "long", day: "numeric", month: "long" }).format(new Date(iso));
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const dayShort = (iso: string, tz: string) => {
  const s = new Intl.DateTimeFormat("es-ES", { timeZone: tz, weekday: "long", day: "numeric" }).format(new Date(iso)).replace(",", "");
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

const isPending = (m: GcalMeeting) => m.partstat === "NEEDS-ACTION" || m.partstat === "TENTATIVE";
const accSum = (ms: GcalMeeting[]) => `${ms.filter((m) => m.partstat === "ACCEPTED").length} de ${ms.length} aceptadas`;

export interface ReunionesPanelProps {
  /** Nº de reuniones próximas, para la cifra de la pestaña. */
  onCount?: (n: number) => void;
  /** «Follow-up» de una reunión: lleva a Follow-ups con esa persona. */
  onFollowup?: (email: string) => void;
}

export function ReunionesPanel({ onCount, onFollowup }: ReunionesPanelProps = {}) {
  const [conn, setConn] = useState<GcalStatus | null>(null);
  const [data, setData] = useState<MeetingsResp | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const s = await gcalCall({ action: "status" });
      setConn(s);
      if (s.connected) setData(await gcalCall<MeetingsResp>({ action: "meetings" }));
    } catch (e: any) { toast.error(e.message); setConn((c) => c || { connected: false }); }
  }, []);
  useEffect(() => { void load(); const t = setInterval(() => { if (!document.hidden) void load(); }, 60_000); return () => clearInterval(t); }, [load]);
  useEffect(() => { if (data) onCount?.(upcomingMeetings(data.meetings || [])); }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

  const sync = async () => {
    setBusy("sync");
    try { const r = await gcalCall<{ sent: number; failed: number }>({ action: "sync" }); if (r.sent) toast.success(`${r.sent} correo${r.sent === 1 ? "" : "s"} enviado${r.sent === 1 ? "" : "s"}`); else toast.success("Calendario al día"); if (r.failed) toast.error(`${r.failed} no se ha${r.failed === 1 ? "" : "n"} podido enviar`); await load(); }
    catch (e: any) { toast.error(e.message); }
    finally { setBusy(null); }
  };
  const send = async (m: GcalMeeting, kind?: GcalKind, step?: string) => {
    setBusy(m.id);
    try { const r = await gcalCall<{ kind?: GcalKind; step?: string }>({ action: "send", id: m.id, kind, step }); toast.success(`«${r.step || KIND_LABEL[r.kind as GcalKind] || "Correo"}» enviado a ${m.attendee_email}`); await load(); }
    catch (e: any) { toast.error(e.message); }
    finally { setBusy(null); }
  };
  const skip = async (m: GcalMeeting) => {
    setBusy(m.id);
    try { await gcalCall({ action: "skip", id: m.id, skip: !m.skip }); await load(); }
    catch (e: any) { toast.error(e.message); }
    finally { setBusy(null); }
  };

  return <ReunionesView conn={conn} data={data} busy={busy} onSync={sync} onSend={send} onSkip={skip} onSaved={(s) => { setConn(s); void load(); }} onFollowup={onFollowup} />;
}

export interface ReunionesViewProps {
  conn: GcalStatus | null; data: MeetingsResp | null; busy: string | null; now?: number;
  onSync: () => void; onSend: (m: GcalMeeting, kind?: GcalKind, step?: string) => void; onSkip: (m: GcalMeeting) => void;
  onSaved: (s: GcalStatus) => void; onFollowup?: (email: string) => void;
}

/** Lo que pinta la pestaña (sin cargar nada): así se puede ver con datos de ejemplo. */
export function ReunionesView({ conn, data, busy, now: now0, onSync, onSend, onSkip, onSaved, onFollowup }: ReunionesViewProps) {
  const [showPast, setShowPast] = useState(false);
  const [hist, setHist] = useState<string | null>(null);
  const [selKey, setSelKey] = useState<string | null>(null);
  const now = now0 ?? Date.now();
  const tz = data?.timezone || "Europe/Madrid";
  const visible = useMemo(() => (data?.meetings || []).filter((m) => showPast || (m.event_status !== "cancelled" && Date.parse(m.start_at) > now - 60 * 60_000)), [data, showPast, now]);
  const groups = useMemo(() => groupMeetings(visible, tz), [visible, tz]);
  const up = useMemo(() => (data?.meetings || []).filter((m) => m.event_status !== "cancelled" && Date.parse(m.start_at) > now), [data, now]);
  const counts = {
    accepted: up.filter((m) => m.partstat === "ACCEPTED").length,
    pending: up.filter((m) => m.partstat === "NEEDS-ACTION").length,
    maybe: up.filter((m) => m.partstat === "TENTATIVE").length,
    declined: up.filter((m) => m.partstat === "DECLINED").length,
    mails: up.reduce((a, m) => a + sentList(m).length + (m.flow?.done.filter((x) => !x.skipped).length || 0), 0),
  };
  const total = up.length;
  const evKey = (ms: GcalMeeting[]) => ms[0].event_uid + ms[0].start_at;
  const allEvents = groups.flatMap((g) => g.events);
  const selected = allEvents.find((ms) => evKey(ms) === selKey) || allEvents.find((ms) => ms.some(isPending) && ms[0].event_status !== "cancelled") || allEvents[0] || null;

  const hero = <SegHero kind="mt" />;
  if (!conn) return <div className="seg-body seg-view">{hero}<p style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14, color: "var(--dk-f-71717a)" }}><Loader2 className="h-4 w-4 animate-spin" /> Cargando reuniones…</p></div>;
  if (!conn.connected) {
    return (
      <div className="seg-body seg-view">
        {hero}
        <div className="seg-card" style={{ padding: "40px 24px", display: "flex", flexDirection: "column", alignItems: "center", gap: 12, textAlign: "center" }}>
          <GoogleCalendarMark size={52} />
          <b style={{ fontSize: 19 }}>Conecta tu Google Calendar</b>
          <p style={{ maxWidth: 460, fontSize: 15, color: "var(--dk-f-52525b)", lineHeight: 1.5, margin: 0 }}>Verás aquí tus próximas reuniones, quién ha aceptado la invitación y quién no, y les escribiremos para que acepten (o para darles las gracias y recordarles el día).</p>
          <Link to="/settings?tab=conexiones" className="seg-btn" style={{ marginTop: 6, color: "var(--dk-f-ffffff)" }}>Ir a Configuración › Conexiones</Link>
        </div>
      </div>
    );
  }

  const pct = total ? Math.round((counts.accepted / total) * 100) : 0;
  const v = total ? [counts.accepted, counts.pending + counts.maybe, counts.declined].map((x) => (x / total) * 360) : [0, 0, 0];
  const donut = total ? `conic-gradient(#16A34A 0 ${v[0]}deg, #F59E0B ${v[0]}deg ${v[0] + v[1]}deg, #EF4444 ${v[0] + v[1]}deg 360deg)` : "var(--dk-b-f1f1f5)";

  return (
    <div className="seg-body seg-view" style={{ gap: 16 }}>
      {hero}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(190px, 100%), 1fr))", gap: 12 }}>
        {[
          { t: "Aceptadas", v: counts.accepted, c: "#16A34A", s: "invitados confirmados" },
          { t: "Sin aceptar", v: counts.pending + counts.maybe, c: "#D97706", s: data?.auto_send ? "Funny les insiste solo" : "les escribes tú con «Enviar correo»" },
          { t: "Rechazadas", v: counts.declined, c: "#DC2626", s: "en las próximas reuniones" },
          { t: "Correos enviados", v: counts.mails, c: "#6A1BFD", s: "a los invitados de las próximas" },
        ].map((k) => (
          <div key={k.t} className="seg-metric"><div className="k"><i style={{ background: k.c }} />{k.t}</div><div className="v">{k.v}</div><div style={{ fontSize: 13, color: "var(--dk-f-71717a)" }}>{k.s}</div></div>
        ))}
      </div>

      <HistorialInvitado meetingId={hist} onClose={() => setHist(null)} />

      <FlujoSinAceptar status={conn} onSaved={onSaved} defaultOpen />

      <div style={{ display: "flex", gap: 18, flexWrap: "wrap", alignItems: "flex-start" }}>
        <div className="seg-card" style={{ flex: "1 1 640px", minWidth: 0, padding: 18 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <GoogleCalendarMark size={24} />
            <b style={{ fontSize: 17 }}>Reuniones de {conn.calendar || "tu calendario"}</b>
            <span style={{ marginLeft: "auto", display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap" }}>
              <span className="seg-chip" style={data?.auto_send ? { background: "var(--dk-b-e7f6ee)", color: "var(--dk-f-0c7a4b)", padding: "6px 12px", fontSize: 13.5 } : { background: "var(--dk-b-f1f1f5)", color: "var(--dk-f-52525b)", padding: "6px 12px", fontSize: 13.5 }}>
                {data?.auto_send ? "Los correos salen solos" : "Envío manual"}
              </span>
              <button type="button" onClick={() => setShowPast((x) => !x)} style={{ border: 0, background: "transparent", font: "inherit", fontSize: 14, fontWeight: 600, color: "var(--dk-f-6a1bfd)", cursor: "pointer" }}>{showPast ? "Ocultar pasadas y canceladas" : "Ver pasadas y canceladas"}</button>
              <button type="button" className="seg-ghost" onClick={onSync} disabled={busy === "sync"} style={{ padding: "8px 14px", fontSize: 14 }}>
                {busy === "sync" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Ic d={D.sync} size={15} />}Revisar ahora
              </button>
            </span>
          </div>
          <div style={{ fontSize: 13.5, color: "var(--dk-f-71717a)", marginTop: 8 }}>
            Última lectura: {data?.last_sync_at ? short(data.last_sync_at) : "todavía no"} · se revisa cada 5 minutos. Solo las reuniones que organizas tú con gente de fuera.{" "}
            <Link to="/settings?tab=conexiones" style={{ color: "var(--dk-f-6a1bfd)", fontWeight: 600 }}>Ajustes y textos</Link>
          </div>
          {data?.last_error && <div style={{ display: "flex", alignItems: "flex-start", gap: 8, marginTop: 12, background: "var(--dk-b-fff8e6)", color: "var(--dk-f-92400e)", borderRadius: 12, padding: "9px 14px", fontSize: 14 }}><Ic d={D.alert} size={16} style={{ marginTop: 2 }} /> {data.last_error}</div>}

          {!groups.length ? (
            <div className="seg-empty" style={{ marginTop: 16, display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
              <Ic d={D.cal} size={28} style={{ color: "var(--dk-f-a1a1aa)" }} />
              No hay reuniones próximas con invitados de fuera.
            </div>
          ) : groups.map((g) => (
            <div key={g.key}>
              <div style={{ fontSize: 13, fontWeight: 800, letterSpacing: ".06em", color: "var(--dk-f-71717a)", margin: "18px 0 8px", textTransform: "uppercase" }}>{g.label}</div>
              {g.events.map((ms) => {
                const head = ms[0];
                const cancelled = head.event_status === "cancelled";
                const on = !!selected && evKey(selected) === evKey(ms);
                return (
                  <div key={evKey(ms)} className={`seg-mt-card${on ? " on" : ""}${cancelled ? " cancel" : ""}`} style={{ marginTop: 10 }}>
                    <button type="button" className="seg-mt-head" onClick={() => setSelKey(evKey(ms))} aria-pressed={on}>
                      <b style={{ fontSize: 15.5, width: 46, flex: "none" }}>{hourOf(head.start_at, tz)}</b>
                      <Av name={head.attendee_name} email={head.attendee_email} size={26} />
                      <span style={{ fontSize: 15.5, fontWeight: 600, flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{head.summary || "Reunión"}</span>
                      {cancelled && <span className="seg-chip" style={{ background: "var(--dk-b-f1f1f5)", color: "var(--dk-f-52525b)" }}>Cancelada</span>}
                      <span style={{ fontSize: 13, color: "var(--dk-f-71717a)", whiteSpace: "nowrap" }}>{accSum(ms)}</span>
                    </button>
                    {ms.map((m) => {
                      const st = STATE[m.partstat] || STATE["NEEDS-ACTION"];
                      const canSend = !!(m.manual?.length || m.manual_steps?.length) && Date.parse(m.start_at) > now;
                      return (
                        <div key={m.id} className={`seg-mt-row${m.skip ? " skip" : ""}`}>
                          <span style={{ flex: "1 1 300px", minWidth: 0 }}>
                            <button type="button" onClick={() => setHist(m.id)} title="Ver los correos que se le han enviado" style={{ display: "block", maxWidth: "100%", border: 0, background: "transparent", padding: 0, font: "inherit", fontSize: 15, color: "var(--dk-f-18181b)", cursor: "pointer", textAlign: "left", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                              {m.attendee_name || m.attendee_email}{m.attendee_name && <span style={{ color: "var(--dk-f-71717a)" }}> · {m.attendee_email}</span>}
                            </button>
                            <span style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 3 }}>
                              {sentList(m).map((x) => <span key={x.kind} className="seg-mt-log"><Ic d={D.mail} size={13} />{SENT_LABEL[x.kind]} {short(x.at)}</span>)}
                              {m.flow?.done.map((x) => (
                                <span key={x.id} className="seg-mt-log" style={x.skipped ? { textDecoration: "line-through", opacity: .7 } : undefined} title={x.skipped ? "Saltado: se juntó con un paso posterior" : undefined}><Ic d={D.mail} size={13} />{x.name} {short(x.at)}</span>
                              ))}
                              {m.meeting_url && <a href={m.meeting_url} target="_blank" rel="noreferrer" className="seg-mt-log" style={{ color: "var(--dk-f-6a1bfd)" }}><Ic d={D.video} size={13} />Enlace</a>}
                              {m.skip && <span className="seg-mt-log">Sin correos para esta persona</span>}
                            </span>
                            {!m.skip && m.next && data?.auto_send && !m.last_error && <span className="seg-mt-log" style={{ color: "var(--dk-f-6a1bfd)", marginTop: 3, display: "flex" }}><Ic d={D.send} size={13} />Ahora sale: {KIND_LABEL[m.next]}</span>}
                            {!m.skip && data?.auto_send && !m.last_error && (m.next_step
                              ? <span className="seg-mt-log" style={{ color: "var(--dk-f-6a1bfd)", marginTop: 3, display: "flex" }}><Ic d={D.send} size={13} />Ahora sale: {m.next_step.name}</span>
                              : m.flow?.next && <span className="seg-mt-log" style={{ color: "var(--dk-f-d97706)", marginTop: 3, display: "flex" }}><Ic d={D.clock} size={13} />Próximo: {m.flow.next.name} · {short(m.flow.next.at)}</span>)}
                            {m.last_error && <span style={{ display: "block", marginTop: 3, fontSize: 12.5, color: "var(--dk-f-dc2626)" }}>{m.last_error}</span>}
                          </span>
                          <span className="seg-mt-st" style={{ background: st.bg, color: st.fg }}><Ic d={st.d} size={14} sw={2.2} />{st.label}</span>
                          {canSend && (
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <button type="button" className={`seg-mt-send${(m.next || m.next_step) && !data?.auto_send ? " on" : ""}`} disabled={busy === m.id}>
                                  {busy === m.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Ic d={D.send} size={15} />}Enviar correo<Ic d={D.down} size={14} />
                                </button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end" className="seg-mt-dd font-sans">
                                <DropdownMenuLabel style={{ fontSize: 12.5, fontWeight: 500, color: "var(--dk-f-71717a)", padding: "6px 10px" }}>Mandar ahora a {m.attendee_name || m.attendee_email}</DropdownMenuLabel>
                                {m.manual_steps?.map((x) => {
                                  const d = m.flow?.done.find((y) => y.id === x.id);
                                  return (
                                    <DropdownMenuItem key={x.id} onSelect={() => void onSend(m, undefined, x.id)} className="seg-mt-di">
                                      <span style={{ color: "var(--dk-f-6a1bfd)", display: "flex" }}><Ic d={D.mail} size={15} /></span>
                                      <span style={{ flex: 1 }}>{x.name}</span>
                                      {d && !d.skipped ? <span style={{ fontSize: 11.5, color: "var(--dk-f-71717a)" }}>ya enviado</span> : m.next_step?.id === x.id ? <span style={{ fontSize: 11.5, color: "var(--dk-f-6a1bfd)" }}>toca ahora</span> : null}
                                    </DropdownMenuItem>
                                  );
                                })}
                                {(m.manual || []).map((k) => (
                                  <DropdownMenuItem key={k} onSelect={() => void onSend(m, k)} className="seg-mt-di">
                                    <span style={{ color: "var(--dk-f-6a1bfd)", display: "flex" }}><Ic d={D.mail} size={15} /></span>
                                    <span style={{ flex: 1 }}>{KIND_LABEL[k]}</span>
                                    {m[SENT_KEY[k]] ? <span style={{ fontSize: 11.5, color: "var(--dk-f-71717a)" }}>ya enviado</span> : m.next === k ? <span style={{ fontSize: 11.5, color: "var(--dk-f-6a1bfd)" }}>toca ahora</span> : null}
                                  </DropdownMenuItem>
                                ))}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          )}
                          {m.event_status !== "cancelled" && (
                            <button type="button" className="seg-x" title={m.skip ? "Volver a enviarle correos" : "No enviarle correos"} aria-label={m.skip ? "Volver a enviarle correos" : "No enviarle correos"} disabled={busy === m.id} onClick={() => void onSkip(m)}>
                              <Ic d={m.skip ? D.eye : D.eyeOff} size={18} />
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          ))}
        </div>

        <div style={{ flex: "0 1 340px", minWidth: 290, display: "flex", flexDirection: "column", gap: 14 }}>
          <div className="seg-card" style={{ padding: 18 }}>
            <b style={{ fontSize: 16 }}>Estado de las invitaciones</b>
            <div style={{ display: "flex", alignItems: "center", gap: 18, marginTop: 14 }}>
              <span style={{ width: 110, height: 110, borderRadius: "50%", background: donut, display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }} role="img" aria-label={`${pct} % aceptadas`}>
                <span style={{ width: 78, height: 78, borderRadius: "50%", background: "var(--dk-b-ffffff)", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
                  <b style={{ fontSize: 22 }}>{total ? `${pct}%` : "—"}</b><span style={{ fontSize: 11, color: "var(--dk-f-71717a)" }}>aceptadas</span>
                </span>
              </span>
              <div style={{ display: "flex", flexDirection: "column", gap: 8, fontSize: 14, flex: 1, minWidth: 0 }}>
                {[["Aceptadas", counts.accepted, "#16A34A"], ["Sin aceptar / Quizá", counts.pending + counts.maybe, "#F59E0B"], ["Rechazadas", counts.declined, "#EF4444"]].map(([t, n, c]) => (
                  <span key={t as string} style={{ display: "flex", alignItems: "center", gap: 8 }}><i style={{ width: 10, height: 10, borderRadius: 3, background: c as string, display: "block", flex: "none" }} />{t}<b style={{ marginLeft: "auto", paddingLeft: 10 }}>{n}</b></span>
                ))}
              </div>
            </div>
          </div>
          {selected && <SelectedMeeting ms={selected} tz={tz} auto={!!data?.auto_send} onFollowup={onFollowup} />}
        </div>
      </div>
    </div>
  );
}

function SelectedMeeting({ ms, tz, auto, onFollowup }: { ms: GcalMeeting[]; tz: string; auto: boolean; onFollowup?: (email: string) => void }) {
  const head = ms[0];
  const cancelled = head.event_status === "cancelled";
  const pend = ms.filter(isPending);
  const url = ms.find((m) => m.meeting_url)?.meeting_url;
  const local = (e: string) => e.split("@")[0];
  const tips = cancelled ? ["La reunión está cancelada en tu calendario."]
    : pend.length ? [
      auto ? "Hay invitados sin aceptar: el flujo les insiste solo." : "Hay invitados sin aceptar: el envío automático está apagado, escríbeles con «Enviar correo».",
      ...(auto ? pend.filter((m) => !m.skip && m.flow?.next).map((m) => `Próximo envío a ${local(m.attendee_email)}: ${m.flow!.next!.name} · ${short(m.flow!.next!.at)}`) : []),
    ]
    : ms.every((m) => m.partstat === "DECLINED") ? ["Rechazaron la invitación.", "Si quieres, escríbeles para proponer otro hueco."]
    : ["Todos los que quedan han aceptado.", auto ? "Funny les enviará los recordatorios antes de la reunión." : "El envío automático está apagado: los recordatorios los mandas tú."];
  return (
    <div className="seg-card seg-view" style={{ overflow: "hidden" }} key={head.event_uid + head.start_at}>
      <div style={{ padding: "16px 18px", color: "var(--dk-f-ffffff)", background: "radial-gradient(60% 80% at 100% 0%, var(--dk-b-d001fb80), var(--dk-b-d001fb00) 70%), linear-gradient(135deg, var(--dk-b-0e1460), var(--dk-b-1d33fd))" }}>
        <div style={{ fontSize: 12, fontWeight: 700, opacity: .8 }}>{dayShort(head.start_at, tz)} · {hourOf(head.start_at, tz)}</div>
        <b style={{ display: "block", fontSize: 18, marginTop: 2 }}>{head.summary || head.attendee_name || head.attendee_email}</b>
        <span style={{ fontSize: 13, opacity: .85 }}>{accSum(ms)}</span>
      </div>
      <div style={{ padding: "16px 18px", display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}><span style={{ color: "var(--dk-f-6a1bfd)", display: "flex" }}><Ic d={D.spark} /></span><b style={{ fontSize: 15 }}>Qué hace Funny ahora</b></div>
        {tips.map((t) => <div key={t} style={{ display: "flex", gap: 8, fontSize: 14, lineHeight: 1.45 }}><span style={{ color: "var(--dk-f-1d33fd)", fontWeight: 800 }}>•</span>{t}</div>)}
        {(url || onFollowup) && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 4 }}>
            {url && <a href={url} target="_blank" rel="noreferrer" className="seg-btn" style={{ padding: "9px 14px", fontSize: 14, color: "var(--dk-f-ffffff)" }}><Ic d={D.video} size={15} />{/meet\.google\./.test(url) ? "Unirse a Meet" : "Unirse a la reunión"}</a>}
            {onFollowup && <button type="button" className="seg-ghost" onClick={() => onFollowup(head.attendee_email)} style={{ padding: "9px 12px", fontSize: 14 }}><Ic d={D.cal} size={15} />Follow-up</button>}
          </div>
        )}
      </div>
    </div>
  );
}
