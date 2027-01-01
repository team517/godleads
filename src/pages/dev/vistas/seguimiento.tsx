import { useState } from "react";
import { Route, Routes } from "react-router-dom";
import { AppLayout } from "@/components/layout/AppLayout";
import { FollowupsView, type SegFollowup, type SegThread } from "@/components/seguimiento/FollowupsView";
import { ReunionesView, type GcalMeeting, type MeetingsResp } from "@/components/seguimiento/ReunionesPanel";
import { EmbudoView, type FunnelLead } from "@/components/seguimiento/EmbudoPanel";
import { SegHeader, type SegTab } from "@/components/seguimiento/SegUi";
import { ultimosEnvios } from "@/lib/seguimiento-log";
/** ?buscar=1: resultados de búsqueda con «Importar a un esquema». */
const buscado = typeof window !== "undefined" && new URLSearchParams(window.location.search).has("buscar");
const ENCONTRADAS = [
  { contact_email: "pablo@ritmia.test", contact_name: "Pablo Navarro", subject: "Re: Propuesta", count: 3, last_date: "2026-12-21T10:00:00Z" },
  { contact_email: "pablo@ritmia.test", contact_name: "Pablo Navarro", subject: "Enlace de la reunión", count: 1, last_date: "2026-12-30T10:00:00Z" },
];

/* Sólo en desarrollo: Seguimiento con datos de ejemplo (los del diseño, inventados) para compararlo con
   capturas/Seguimiento*.jpg. /_diseno/vista/seguimiento?tab=reuniones|embudo&sel=e1 */

const P: Record<string, [string, string, string]> = {
  alvaro: ["Álvaro Méndez", "alvaro@kubbo.test", "Propuesta Funnyleads · Kubbo"], sara: ["Sara Prieto", "sara@lumbra.test", "Contrato Growth · Lumbra"],
  marta: ["Marta Ruiz", "marta@quadrant.test", "Demo Funnyleads"], javier: ["Javier Gil", "javier@tallio.test", "Precios plan Scale"],
  david: ["David Sanz", "david@bitlane.test", "Reunión de seguimiento"], clara: ["Clara Pons", "clara@ovelo.test", "Propuesta Ovelo"],
  pablo: ["Pablo Navarro", "pablo@ritmo.test", "Integración con HubSpot"], laura: ["Laura Gómez", "laura@seoestudio.test", "Programa de partners"],
};
const at = (d: string, t: string) => new Date(`${d}T${t}:00`).toISOString();
const FU: SegFollowup[] = ([
  ["e1", "alvaro", "2026-12-22", "10:00", "scheduled"], ["e2", "sara", "2026-12-22", "14:30", "scheduled"], ["e3", "marta", "2026-12-28", "10:15", "scheduled"],
  ["e4", "javier", "2027-01-05", "10:30", "scheduled"], ["e5", "david", "2026-12-16", "09:40", "sent"], ["e6", "clara", "2026-12-11", "11:00", "sent"],
  ["e7", "pablo", "2026-12-30", "12:00", "scheduled"], ["e8", "laura", "2026-12-21", "16:00", "scheduled"],
] as const).map(([id, k, d, t, status]) => ({
  id, contact_email: P[k][1], contact_name: P[k][0], subject: `Re: ${P[k][2]}`, status, scheduled_at: at(d, t), sent_at: status === "sent" ? at(d, t) : null,
  body: `¡Hola ${P[k][0].split(" ")[0]}! Espero que vaya genial la semana. Te escribo porque me dijiste que lo retomábamos después de fiestas. ¿Te va bien que lo veamos el jueves a las 11?\n\nUn abrazo,\nLucía`,
}));
const THREADS: SegThread[] = Object.entries(P).map(([k, p]) => ({ id: k, contact_email: p[1], contact_name: p[0], subject: p[2] }));
const RESP = { "david@bitlane.test": at("2026-12-16", "12:10") };

const M = (o: Partial<GcalMeeting> & { id: string; event_uid: string; start_at: string; attendee_email: string }): GcalMeeting => ({
  summary: null, end_at: null, attendee_name: null, partstat: "ACCEPTED", event_status: "confirmed", skip: false, ask_sent_at: null, thanks_sent_at: null,
  last_error: null, sent_from: null, next: null, manual: ["thanks", "r1d", "r30"], meeting_url: "https://meet.google.com/abc-defg-hij", ...o,
});
const pend = (done: [string, string][], next: [string, string] | null) => ({
  manual: [], manual_steps: [{ id: "s1", name: "Pedir que acepte" }, { id: "s2", name: "Insistir" }, { id: "s3", name: "Reenviar enlace" }, { id: "s4", name: "Proponer otro hueco" }],
  flow: { done: done.map(([n, a], i) => ({ id: `s${i + 1}`, name: n, at: a })), next: next ? { id: "sx", name: next[0], at: next[1] } : null },
});
const MEETINGS: MeetingsResp = {
  auto_send: true, last_sync_at: at("2026-12-18", "12:50"), last_error: null, timezone: "Europe/Madrid",
  meetings: [
    M({ id: "a1", event_uid: "g1", summary: "Álvaro Méndez y Lucía Romero", start_at: at("2026-12-21", "10:00"), attendee_email: "alvaro@kubbo.test", thanks_sent_at: at("2026-12-16", "16:00") }),
    M({ id: "a2", event_uid: "g1", summary: "Álvaro Méndez y Lucía Romero", start_at: at("2026-12-21", "10:00"), attendee_email: "operaciones@kubbo.test", thanks_sent_at: at("2026-12-16", "16:00") }),
    M({ id: "a3", event_uid: "g2", summary: "Iker Ortega y Lucía Romero", start_at: at("2026-12-21", "11:00"), attendee_email: "iker@norteindustrial.test", partstat: "DECLINED", manual: [] }),
    M({ id: "a4", event_uid: "g3", summary: "Alberto Gil y Lucía Romero", start_at: at("2026-12-21", "12:00"), attendee_email: "agil@milenio-soft.test", partstat: "NEEDS-ACTION", ...pend([["Pedir que acepte", at("2026-12-11", "14:41")], ["Insistir", at("2026-12-13", "14:45")]], ["Recordatorio del día antes", at("2026-12-20", "12:00")]) }),
    M({ id: "a5", event_uid: "g4", summary: "Gonzalo Quintana y Lucía Romero", start_at: at("2026-12-21", "17:00"), attendee_email: "gonzalo@quintana.test", partstat: "TENTATIVE", ...pend([["Pedir que acepte", at("2026-12-15", "10:02")]], ["Recordatorio del día antes", at("2026-12-20", "17:00")]) }),
    M({ id: "a6", event_uid: "g5", summary: "Marta Ruiz y Lucía Romero", start_at: at("2026-12-22", "10:30"), attendee_email: "marta@quadrant.test", thanks_sent_at: at("2026-12-17", "09:12") }),
    M({ id: "a7", event_uid: "g6", summary: "Sara Prieto y Lucía Romero", start_at: at("2026-12-22", "12:30"), attendee_email: "sara@lumbra.test", partstat: "NEEDS-ACTION", ...pend([["Pedir que acepte", at("2026-12-18", "09:00")]], ["Insistir", at("2026-12-20", "09:00")]) }),
    M({ id: "a8", event_uid: "g6", summary: "Sara Prieto y Lucía Romero", start_at: at("2026-12-22", "12:30"), attendee_email: "socios@lumbra.test" }),
    M({ id: "a9", event_uid: "g7", summary: "Pablo Navarro y Lucía Romero", start_at: at("2026-12-23", "16:00"), attendee_email: "pablo@ritmo.test", thanks_sent_at: at("2026-12-18", "11:20") }),
    M({ id: "a10", event_uid: "g7", summary: "Pablo Navarro y Lucía Romero", start_at: at("2026-12-23", "16:00"), attendee_email: "it@ritmo.test", partstat: "NEEDS-ACTION", ...pend([], ["Pedir que acepte", at("2026-12-18", "13:00")]) }),
  ],
};
const FLOW = [["Pedir que acepte", "booking", 2, "hours", "Hola {{nombre}}, te he enviado la invitación para el {{dia}}. ¿Me la aceptas para tenerla confirmada?"], ["Insistir", "previous", 2, "days", "{{nombre}}, por si se te pasó: aquí tienes de nuevo la invitación."], ["Recordatorio del día antes", "before", 24, "hours", "¡Mañana nos vemos a las {{hora}}! Te dejo el enlace por si acaso."], ["Último aviso", "before", 2, "hours", "En un rato hablamos. Enlace: {{enlace}}"]]
  .map(([name, anchor, wait, unit, body], i) => ({ id: `s${i + 1}`, name, anchor, wait, unit, subject: String(name), body, enabled: true })) as any;
const CONN = { connected: true, calendar: "lucia@nexora.test", auto_send: true, flow: FLOW, noshow_flow: [], noshow_auto: true };

const NAMES: [string, string, number][] = [["Fernando Zamora", "invited", 0], ["Ana Beltrán", "invited", 0], ["Carla Ibáñez", "accepted", 1], ["Iván Rojas", "accepted", 1],
  ...["Laura Gómez", "Álvaro Méndez", "Gema Torres", "Iñaki Larrea", "Rocío López", "Marta Ruiz", "Carlos Vidal", "Irene Sáez", "Sara Prieto", "Andrés Pardo", "Isabel Nieto", "Alba Soler", "Pau Bosch", "Pablo Navarro", "Rubén Moll"].map((n) => [n, "meeting", 2] as [string, string, number]),
  ["Javier Gil", "show", 3], ["Núria Vidal", "show", 3], ["David Sanz", "propuesta", 4], ["Clara Pons", "ganado", 5], ["Gerard Castell", "no_show", 2],
  ...["Miguel Ortiz", "Gloria Fuster", "Celia Bravo", "Inés Mora", "Gabriel Quesada", "Pedro Llorente"].map((n) => [n, "declined", 0] as [string, string, number])];
const LEADS: FunnelLead[] = NAMES.map(([name, place, reached]) => {
  const email = `${name.split(" ")[0].normalize("NFD").replace(/[^a-zA-Z]/g, "").toLowerCase()}@ejemplo.test`;
  return { email, name, place, rebooked: false, reached, manual_stage: ["propuesta", "ganado"].includes(place) ? place : null, note: null, mails: 2, last_mail_at: null,
    agenda: "https://calendly.com/ejemplo/30min", agenda_source: "Calendly", agenda_from_event: true, noshow_sent: place === "no_show" ? 2 : 0, noshow_next: null,
    current: { id: `m-${email}`, summary: "Demo Funnyleads", start_at: at("2026-12-17", "10:00"), end_at: null, partstat: "ACCEPTED", outcome: place === "show" ? "show" : place === "no_show" ? "no_show" : null, meeting_url: null, last_error: null },
    meetings: [{ id: `m-${email}`, summary: "Demo Funnyleads", start_at: at("2026-12-17", "10:00"), partstat: place === "declined" ? "DECLINED" : "ACCEPTED", event_status: "confirmed", outcome: place === "show" ? "show" : place === "no_show" ? "no_show" : null }] };
});
const FUNNEL = {
  stages: [{ id: "propuesta", name: "Propuesta" }, { id: "ganado", name: "Ganado" }], leads: LEADS, noshow_auto: true, auto_send: true, rebook_url: null, calendly_url: null, timezone: "Europe/Madrid",
  noshow_mails: [{ id: 1, meeting_id: null, to_email: "gerard@ejemplo.test", name: null, step_name: "Último recordatorio", subject: "Te dejo el enlace para reagendar", body: "Hola Gerard…", ok: true, error: null, manual: false, created_at: at("2026-12-12", "10:00") },
    { id: 2, meeting_id: null, to_email: "gerard@ejemplo.test", name: null, step_name: "Te reenvío el enlace", subject: "¿Buscamos otro hueco?", body: "Hola Gerard…", ok: true, error: null, manual: false, created_at: at("2026-12-10", "10:00") }],
  mail_kinds: { ask: 12, flow: 6, thanks: 9, r1d: 7, noshow: 2 },
};

const noop = () => undefined;
function Vista() {
  const q = new URLSearchParams(window.location.search);
  const [tab, setTab] = useState<SegTab>((q.get("tab") as SegTab) || "followups");
  const [month, setMonth] = useState({ y: 2026, m: 11 });
  const [sel, setSel] = useState<string | null>(q.get("sel"));
  const [fus, setFus] = useState(FU);
  const [query, setQuery] = useState("");
  return (
    <div className="seg-root">
      <SegHeader mailbox="lucia@nexora.test" host="imap.gmail.com" agoMin={2} tab={tab} onTab={setTab} counts={{ followups: fus.filter((f) => f.status === "scheduled").length, reuniones: 7, embudo: LEADS.length }} />
      {tab === "reuniones" ? <ReunionesView conn={CONN as any} data={MEETINGS} busy={null} onSync={noop} onSend={noop} onSkip={noop} onSaved={noop} onFollowup={() => setTab("followups")} />
        : tab === "embudo" ? <EmbudoView conn={CONN as any} data={FUNNEL as any} busy={null} onLoad={async () => undefined} onOutcome={noop} onMove={noop} onNoShowSend={async () => true} onSaved={noop} onFollowup={() => setTab("followups")} />
        : (
          <FollowupsView now={new Date()} followups={fus} segThreads={THREADS} respondio={RESP} registro={ultimosEnvios(fus as any)}
            query={query} onQuery={setQuery} onSearch={noop} searching={false} searched={buscado} threads={buscado ? ENCONTRADAS : []} onCloseResults={noop} onImport={noop} onEsquema={buscado ? noop : undefined}
            active={null} conv={[]} importing={false} onReimport={noop} onBack={noop}
            composer={{ subject: "", setSubject: noop, body: "", setBody: noop, scheduleAt: "", setScheduleAt: noop, aiLoading: false, onPropose: noop, sending: false, onSendNow: noop, onSchedule: noop }}
            onOpenThread={noop} onDeleteThread={noop} month={month} onMonth={setMonth} onRefresh={noop} selId={sel} onSelect={setSel}
            onMove={(f, d) => { const o = new Date(f.scheduled_at); const n = new Date(d); n.setHours(o.getHours(), o.getMinutes()); setFus((x) => x.map((y) => (y.id === f.id ? { ...y, scheduled_at: n.toISOString() } : y))); }}
            lastMsg={{ subject: "Propuesta Funnyleads · Kubbo", text: "Suena bien, pero lo vemos después de fiestas. ¿Me escribes la semana del 22?" }}
            onSaveBody={async () => true} onShiftTime={(f, m) => setFus((x) => x.map((y) => (y.id === f.id ? { ...y, scheduled_at: new Date(Date.parse(y.scheduled_at) + m * 60000).toISOString() } : y)))}
            onSendNow={noop} fuSending={false} onCancel={noop} onTest={noop} fuTesting={false} onRetry={noop} onConversation={noop}
            onRegenerate={async () => "¡Hola Álvaro! Otra versión del mensaje."} reprogramando={null} onReprogramar={noop} />
        )}
    </div>
  );
}

export default function SeguimientoVista() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route path="*" element={<Vista />} />
      </Route>
    </Routes>
  );
}
