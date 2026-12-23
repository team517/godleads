/* La pantalla de todas tus reuniones: próximas y pasadas, por días, con buscador y filtros. Pensada para muchas:
   cada una es una fila, y lo que toca hacer (entrar, decidir, apuntar si vino) está en la propia fila. */
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import type { AdminApi, Home } from "@/lib/booking-api";
import { dayIn, hourIn, inZone, type MeetItem, type MeetState } from "../../../supabase/functions/_shared/booking";
import { splitMeetings, STATE } from "./Panel";
import { errText, FaceImg, GCAL, hostsOf, Ic, MEET, Spin, Who } from "./ui";

export type Tab = "proximas" | "pasadas";
type Kind = "todas" | "decidir" | "si" | "falta" | "no" | "marcar" | "vino" | "novino" | "hechas" | "cancel";
const KINDS: Record<Tab, [Kind, string, MeetState[]][]> = {
  proximas: [["decidir", "Por decidir", ["review"]], ["si", "Confirmadas", ["accepted"]], ["falta", "Sin confirmar", ["pending"]], ["no", "Rechazadas", ["declined"]]],
  pasadas: [["marcar", "Por apuntar", ["to_mark"]], ["vino", "Vinieron", ["show"]], ["novino", "No vinieron", ["no_show"]], ["hechas", "Del equipo", ["done"]], ["cancel", "Canceladas", ["cancelled"]]],
};
const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const STEP = 60;
/** ¿Sale con esta búsqueda? Cada palabra tiene que estar en el nombre, el correo, la empresa, el teléfono o el título. Pura. */
export const matches = (m: MeetItem, q: string) => { const all = plain([m.name, m.email, m.company, m.phone, m.title].filter(Boolean).join(" ")); return plain(q).split(/\s+/).every((w) => all.includes(w)); };
/** Las filas de cada día, en el orden en el que vienen. Pura. */
export function byDay(list: MeetItem[], tz: string): { day: string; items: MeetItem[] }[] {
  const out: { day: string; items: MeetItem[] }[] = [];
  for (const m of list) { const day = inZone(Date.parse(m.start_at), tz).day, last = out[out.length - 1]; if (last?.day === day) last.items.push(m); else out.push({ day, items: [m] }); }
  return out;
}

export function Citas({ list, home, tz, tab, onTab, onOpen, api, onChanged, error, onRetry }: { list: MeetItem[] | null; home: Home | null; tz: string; tab: Tab; onTab: (t: Tab) => void; onOpen: (m: MeetItem) => void; api: Pick<AdminApi, "outcome">; onChanged: () => Promise<void>; error: boolean; onRetry: () => void }) {
  const [q, setQ] = useState(""), [kind, setKind] = useState<Kind>("todas"), [who, setWho] = useState(""), [from, setFrom] = useState(""), [max, setMax] = useState(STEP), [busy, setBusy] = useState<string | null>(null);
  const now = Date.now(), { next, past } = useMemo(() => splitMeetings(list || [], Date.now()), [list]);
  useEffect(() => { setMax(STEP); }, [q, kind, who, from, tab]);
  const team = home?.members || [], links = home?.links || [];
  const base = (tab === "proximas" ? next : past).filter((m) => (!q.trim() || matches(m, q)) && (!who || hostsOf(m, home).some((x) => x.id === who)) && (!from || (from === "google" ? !m.booking : m.booking?.link_id === from)));
  const kinds = KINDS[tab].map(([k, t, s]) => ({ k, t, s, n: base.filter((m) => s.includes(m.state)).length }));
  const on = kinds.find((x) => x.k === kind), items = on ? base.filter((m) => on.s.includes(m.state)) : base;
  const toMark = past.filter((m) => m.state === "to_mark").length, came = base.filter((m) => m.state === "show").length, done = came + base.filter((m) => m.state === "no_show").length;
  const today = inZone(now, tz).day, tomorrow = inZone(now + 86_400_000, tz).day, yesterday = inZone(now - 86_400_000, tz).day;
  const label = (d: string, iso: string) => { const x = dayIn(iso, tz), near = d === today ? "Hoy" : d === tomorrow ? "Mañana" : d === yesterday ? "Ayer" : ""; return near ? <><b>{near}</b><span className="rz-mu">{x}</span></> : <b>{x.charAt(0).toUpperCase() + x.slice(1)}{d.slice(0, 4) !== today.slice(0, 4) && ` de ${d.slice(0, 4)}`}</b>; };
  const filtered = !!(q.trim() || who || from || on), clear = () => { setQ(""); setWho(""); setFrom(""); setKind("todas"); };
  const mark = async (m: MeetItem, o: "show" | "no_show") => {
    setBusy(m.key);
    try { await api.outcome({ booking: m.booking?.id || null, meeting: m.meeting_id, event: m.event_id }, o); await onChanged(); toast.success(`${m.name}: ${o === "show" ? "vino" : "no vino"}`); } catch (e) { toast.error(errText(e)); } finally { setBusy(null); }
  };

  const row = (m: MeetItem) => {
    const st = STATE[m.state], end = m.end_at || m.start_at, day = inZone(Date.parse(m.start_at), tz).day;
    const join = (m.state === "accepted" || m.state === "pending") && m.meeting_url && day === today, half = m.state === "accepted" && !m.in_cal;
    return (
      <li key={m.key} className="ci-row" style={{ opacity: m.state === "cancelled" ? .62 : 1 }}>
        <button type="button" className="ci-main" onClick={() => onOpen(m)}>
          <span className="ci-h"><b>{hourIn(m.start_at, tz)}</b><span className="rz-mu">{m.end_at ? hourIn(end, tz) : ""}</span></span>
          <span className="rz-hide-m" style={{ display: "flex" }}><FaceImg f={{ name: m.name, photo: null }} size={42} /></span>
          <span className="ci-who"><b>{m.name}</b><span className="rz-mu">{m.inner ? "Solo el equipo" : <>{m.company ? `${m.company} · ` : ""}{m.email}</>}</span><span className="ci-mini"><Who m={m} home={home} /></span></span>
          <span className="ci-what"><span>{m.title || "Tu Google Calendar"}</span><Who m={m} home={home} /></span>
          <span className="ci-st"><span className={`ag-chip ${st.cls}`}>{m.state === "accepted" && <Ic n="check" s={13} w={3} />}{st.label}</span>{half && <span className="rz-mu ci-half"><img src={GCAL} alt="" width={14} height={14} /><span>Falta su «Sí»<span className="rz-hide-m"> en Google</span></span></span>}</span>
        </button>
        <span className="ci-act">
          {join ? <a className="ag-btn" href={m.meeting_url!} target="_blank" rel="noreferrer" aria-label={`Entrar en la reunión con ${m.name}`}><span className="rz-gbox"><img src={MEET} alt="" width={16} height={13} /></span>Entrar</a>
            : m.state === "review" ? <button type="button" className="ag-btn" onClick={() => onOpen(m)}>Decidir</button>
            : m.state === "to_mark" ? (busy === m.key ? <Spin /> : <><button type="button" className="ag-ghost" disabled={!!busy} aria-label={`${m.name} vino`} onClick={() => void mark(m, "show")}>Vino</button><button type="button" className="ag-ghost" disabled={!!busy} aria-label={`${m.name} no vino`} onClick={() => void mark(m, "no_show")}>No vino</button></>)
            : <span className="rz-hide-m rz-mu" aria-hidden="true" style={{ display: "flex" }}><Ic n="next" s={18} /></span>}
        </span>
      </li>
    );
  };

  return (
    <section aria-label="Todas las reuniones" style={{ marginTop: 20 }}>
      <div className="ci-bar">
        <div className="ag-seg" role="tablist" aria-label="Cuándo" style={{ flexWrap: "nowrap" }}>
          {([["proximas", "Próximas", next.length, "rz-c-blue"], ["pasadas", "Pasadas", toMark, "rz-c-warn"]] as const).map(([k, t, n, c]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} style={{ minHeight: 42 }} onClick={() => { setKind("todas"); onTab(k); }}>{t}{n > 0 && <span className={`ag-chip ${c}`} style={{ padding: "2px 8px" }} title={k === "pasadas" ? "Falta apuntar si vinieron" : undefined}>{n}</span>}</button>)}
        </div>
        <input type="search" className="rz-in1 ci-q" aria-label="Buscar una reunión" placeholder="Busca por nombre, correo o empresa" value={q} onChange={(e) => setQ(e.target.value)} />
        {team.length > 1 && <select className="rz-sel" aria-label="Quién atiende" value={who} onChange={(e) => setWho(e.target.value)}><option value="">Equipo</option>{team.map((m) => <option key={m.id} value={m.id}>{m.is_owner ? "Atiendo yo" : m.name}</option>)}</select>}
        {links.length > 0 && <select className="rz-sel" aria-label="De qué enlace" value={from} onChange={(e) => setFrom(e.target.value)}><option value="">Enlaces</option>{links.map((l) => <option key={l.id} value={l.id}>{l.title}</option>)}<option value="google">Solo de Google Calendar</option></select>}
      </div>
      <div className="ci-kinds" role="group" aria-label="Estado">
        <button type="button" className={`tp-cat${on ? "" : " on"}`} aria-pressed={!on} onClick={() => setKind("todas")}>Todas · {base.length}</button>
        {kinds.filter((x) => x.n || x.k === kind).map((x) => <button key={x.k} type="button" className={`tp-cat${kind === x.k ? " on" : ""}`} aria-pressed={kind === x.k} onClick={() => setKind(kind === x.k ? "todas" : x.k)}>{x.t} · {x.n}</button>)}
        {tab === "pasadas" && done > 0 && <span className="rz-t2 ci-rate">Vinieron <b>{came} de {done}</b> ({Math.round((came / done) * 100)}%)</span>}
      </div>

      {list === null ? <p className="rz-mu" style={{ display: "flex", gap: 8, alignItems: "center", justifyContent: "center", padding: "60px 0" }}><Spin />Cargando…</p>
        : error && !list.length ? <div className="rz-card" style={{ textAlign: "center", padding: "44px 16px", marginTop: 16 }}><p style={{ fontSize: 16 }}>No se han podido cargar tus reuniones.</p><button type="button" className="ag-ghost" style={{ marginTop: 14, minHeight: 44 }} onClick={onRetry}>Volver a intentarlo</button></div>
        : !items.length ? <div className="rz-card" style={{ textAlign: "center", padding: "48px 16px", marginTop: 16 }}><b style={{ fontSize: 17 }}>{filtered ? "No hay ninguna así" : tab === "proximas" ? "No tienes reuniones próximas" : "Aún no hay reuniones pasadas"}</b><p className="rz-mu" style={{ fontSize: 15, marginTop: 5 }}>{filtered ? "Prueba con otro nombre o quita los filtros." : tab === "proximas" ? "Comparte tu enlace: en cuanto alguien reserve, sale aquí." : "Cuando pase una reunión, aquí apuntas si vino."}</p>{filtered && <button type="button" className="ag-ghost" style={{ marginTop: 14, minHeight: 44 }} onClick={clear}>Quitar filtros</button>}</div>
        : byDay(items.slice(0, max), tz).map(({ day, items: l }) => <div key={day} className="ci-day"><h2>{label(day, l[0].start_at)}</h2><ul className="rz-card">{l.map(row)}</ul></div>)}
      {items.length > max && <button type="button" className="ag-ghost" style={{ width: "100%", justifyContent: "center", minHeight: 48, marginTop: 16 }} onClick={() => setMax(max + STEP)}>Ver más ({items.length - max})</button>}
    </section>
  );
}
