/* Crear o cambiar un enlace, en 6 pasos y con la vista previa al lado (diseño «Reuniones · 3 a 8»). */
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { BookingError, type AdminApi, type Face, type Home, type LinkInfo, type Preview } from "@/lib/booking-api";
import { dayIn, differs, hourIn, inZone, tzCity } from "../../../supabase/functions/_shared/booking";
import { fillStep, isShared, LINK_TYPES, MODES, simulate, slugify, STEP_TEXT, STEP_VARS, stepText, type BookingLink, type Mode, type QKind, type Question, type StepId } from "../../../supabase/functions/_shared/booking-links";
import { FILM, FILM_FILTER, FILM_FOLLOW } from "./films";
import type { Icon } from "./icons";
import { calText } from "./Equipo";
import { Horario, PRESETS } from "./Horario";
import { SlotPreview } from "./SlotPreview";
import { TzSelect } from "./SlotPicker";
import { errText, FaceImg, Faces, Film, FUNNY, GCAL, GMAIL, Ic, MEET, names, Pill, Spin, Stp, Sw } from "./ui";

const STEPS = ["Reunión", "Quién atiende", "Horario", "Preguntas", "Seguimiento", "Revisar"];
const PLACE = { meet: "Google Meet", tel: "Por teléfono", sitio: "En persona" } as const;
const MODE_IC: Record<Mode, Icon> = { prioridad: "user", igual: "turn", libre: "clock", peso: "star" };
const QK: Record<QKind, { t: string; ic: Icon; bg: string; q: string; ph: string }> = {
  opt: { t: "Elegir una", ic: "list", bg: "linear-gradient(135deg,#1D33FD,#6A1BFD)", q: "", ph: "" },
  txt: { t: "Texto", ic: "text", bg: "linear-gradient(135deg,#6A1BFD,#C026D3)", q: "¿Qué te gustaría tratar?", ph: "Escribe aquí" },
  tel: { t: "Teléfono", ic: "phone", bg: "linear-gradient(135deg,#6A1BFD,#C026D3)", q: "¿Cuál es tu teléfono?", ph: "+34 600 000 000" },
  web: { t: "Web", ic: "globe", bg: "linear-gradient(135deg,#0E7FC2,#1D33FD)", q: "¿Cuál es la web de tu empresa?", ph: "tuempresa.com" },
  num: { t: "Número", ic: "users", bg: "linear-gradient(135deg,#0E7FC2,#1D33FD)", q: "¿Cuántas personas sois?", ph: "12" },
};
const FU: { id: StepId | "inv" | "crm"; g: number; t: string; w: string }[] = [
  { id: "inv", g: 0, t: "Invitación de Google Calendar", w: "Al momento, a los dos" }, { id: "conf", g: 0, t: "Email de confirmación", w: "Al momento" }, { id: "crm", g: 0, t: "Ficha en el CRM", w: "Pasa a «Reunión agendada»" },
  { id: "r24", g: 1, t: "Recordatorio", w: "1 día antes" }, { id: "r1", g: 1, t: "Último aviso con el enlace", w: "1 hora antes" },
  { id: "gr", g: 2, t: "Gracias", w: "1 hora después, si marcas que vino" }, { id: "toc", g: 2, t: "Toque si no contesta", w: "3 días después de las gracias" },
  { id: "nov", g: 3, t: "Proponer otra hora", w: "15 minutos después de marcar que no vino" },
];
const GR: [string, Icon, string][] = [["Al reservar", "cal", "#1D33FD"], ["Antes", "bell", "#4A27FD"], ["Después", "star", "#6A1BFD"], ["Si no aparece", "turn", "#A21CC4"]];
const uid = () => `q${Math.random().toString(36).slice(2, 8)}`;
export const withIds = (l: Omit<Question, "id">[]): Question[] => l.map((q) => ({ id: uid(), kind: q.kind in QK ? q.kind : "txt", text: String(q.text || ""), options: Array.isArray(q.options) ? q.options.map((o) => ({ text: String(o.text), rule: o.rule === "no" ? "no" : "si" })) : [] }));
const hours = (n: number) => (n === 0 ? "Ninguna" : n < 24 ? `${n} ${n === 1 ? "hora" : "horas"}` : n % 24 ? `${n} horas` : `${n / 24} ${n === 24 ? "día" : "días"}`);

export interface AsistenteProps { api: AdminApi; home: Home; draft: BookingLink; step: number; onStep: (n: number) => void; onDraft: (l: BookingLink) => void; onBack: () => void; onSaved: (l: LinkInfo, isNew: boolean) => void; onPerson: (id: string | null) => void }

export function Asistente({ api, home, draft: l, step, onStep, onDraft, onBack, onSaved, onPerson }: AsistenteProps) {
  const [pv, setPv] = useState<Preview | null>(null), [pvErr, setPvErr] = useState(""), [saving, setSaving] = useState(false), [err, setErr] = useState<{ step: number; text: string } | null>(null);
  const [fs, setFs] = useState<(typeof FU)[number]["id"]>("r24"), [qo, setQo] = useState<string | null>(l.questions[0]?.id || null), [aiQ, setAiQ] = useState(false), [day, setDay] = useState("");
  const slugMine = useRef(!!l.id || l.slug !== LINK_TYPES[l.type].slug);
  const area = useRef<HTMLTextAreaElement>(null);
  const set = (p: Partial<BookingLink>) => { setErr(null); onDraft({ ...l, ...p }); };
  const by = useMemo(() => new Map(home.members.map((m) => [m.id, m])), [home.members]);
  const team = l.members.map((id) => by.get(id)).filter((m): m is NonNullable<typeof m> => !!m), ready = team.filter((m) => m.ready);
  const solo = l.type === "uno" || l.type === "grupo", shared = isShared(l.type);
  const faces: Face[] = team.length ? team : [{ name: "Tú", photo: null }];

  // Las horas de verdad, según se cambia el horario o quién atiende.
  const key = JSON.stringify([l.type, l.members, l.minutes, l.week, l.timezone, l.buffer_min, l.notice_hours, l.max_days, l.max_per_day, l.step_min, l.blocked, l.seats, home.members.map((m) => [m.ready, m.week, m.calendars.map((c) => c.check_busy)])]);
  useEffect(() => {
    if (!ready.length) { setPv(null); setPvErr(""); return; }
    let off = false;
    const t = setTimeout(() => { api.preview(l).then((r) => { if (!off) { setPv(r); setPvErr(""); } }, (e) => { if (!off) { setPv(null); setPvErr(errText(e)); } }); }, 500);
    return () => { off = true; clearTimeout(t); };
  }, [key, api]); // eslint-disable-line react-hooks/exhaustive-deps

  // Cómo caerían las próximas 8: con las horas libres de verdad; si aún no hay calendarios, con un ejemplo.
  const sim = useMemo(() => {
    const s = pv?.slots || [], every = Math.max(1, Math.floor(Math.min(s.length, 48) / 8)), at = s.filter((_, i) => i % every === 0).slice(0, 8);
    const real = at.length >= 4;
    const list = simulate(l, real ? at.length : 8, (i, id) => {
      if (!real) return i % 3 === 1 && l.members.indexOf(id) === 0 && l.members.length > 1;
      if (pv!.failed.includes(id) || !by.get(id)?.ready) return true;
      const a = Date.parse(at[i]), z = a + l.minutes * 60_000;
      return (pv!.busy[id] || []).some((b) => b.start < z && b.end > a);
    });
    const D = ["Do", "Lu", "Ma", "Mi", "Ju", "Vi", "Sá"], ex = ["Lu 10:00", "Lu 12:00", "Lu 16:30", "Ma 9:30", "Ma 11:30", "Mi 10:00", "Mi 16:00", "Ju 9:30"];
    return { real, rows: list.map((id, i) => ({ m: id ? by.get(id) : undefined, h: real ? `${D[new Date(`${inZone(Date.parse(at[i]), l.timezone).day}T12:00Z`).getUTCDay()]} ${hourIn(at[i], l.timezone).replace(/^0/, "")}` : ex[i] })) };
  }, [pv, l, by]);
  const simN = team.map((m) => ({ m, n: sim.rows.filter((r) => r.m?.id === m.id).length }));
  const busyAll = useMemo(() => (pv ? Object.values(pv.busy)[0] && team.length === 1 ? pv.busy[team[0].id] || [] : pv.busy[team[0]?.id] || [] : []), [pv, team]);

  const flip = (id: string) => {
    if (solo) return set({ members: [id] });
    const on = l.members.includes(id), members = on ? l.members.filter((x) => x !== id) : home.members.filter((m) => l.members.includes(m.id) || m.id === id).map((m) => m.id);
    if (!members.length) return;
    // Al quitar a alguien, sus respuestas «Va con…» vuelven a «Puede reservar». El orden que ya había se respeta.
    const order = on ? members : [...l.members, id];
    set({ members: order, questions: l.questions.map((q) => ({ ...q, options: q.options.map((o) => (o.rule.startsWith("m:") && !order.includes(o.rule.slice(2)) ? { ...o, rule: "si" } : o)) })) });
  };
  const up = (i: number, d: number) => { const m = [...l.members]; [m[i], m[i + d]] = [m[i + d], m[i]]; set({ members: m }); };
  const updQ = (id: string, f: (q: Question) => Partial<Question>) => set({ questions: l.questions.map((q) => (q.id === id ? { ...q, ...f(q) } : q)) });
  const rules = ["si", "no", ...(shared ? l.members.map((m) => `m:${m}`) : [])];
  const RULE = (r: string) => (r === "no" ? { t: "No encaja", c: "rz-c-no", ic: "x" as Icon } : r.startsWith("m:") ? { t: `Va con ${by.get(r.slice(2))?.name.split(" ")[0] || "…"}`, c: "rz-c-blue", ic: "next" as Icon } : { t: "Puede reservar", c: "rz-c-ok", ic: "check" as Icon });
  const hasNo = l.questions.some((q) => q.options.some((o) => o.rule === "no"));
  const writeQ = async () => {
    setAiQ(true);
    try { const q = withIds(await api.aiQuestions(l.title, l.description)); set({ questions: [...l.questions, ...q].slice(0, 10) }); setQo(q[0]?.id || null); } catch (e) { toast.error(errText(e)); } finally { setAiQ(false); }
  };

  const save = async (active: boolean) => {
    setSaving(true); setErr(null);
    try { onSaved(await api.saveLink({ ...l, active }), !l.id); }
    catch (e) { const s = e instanceof BookingError ? e.extra.step || step : step; setErr({ step: s, text: errText(e) }); if (s !== step) onStep(s); }
    finally { setSaving(false); }
  };

  /* ---- Seguimiento ---- */
  const mailStep = fs !== "inv" && fs !== "crm" ? fs : null, sel = FU.find((f) => f.id === fs)!;
  const T = mailStep ? stepText(l.follow, mailStep, "es") : null;
  const demo = { name: "Álvaro Méndez", company: "Kubbo", start_at: pv?.slots[0] || new Date(Date.now() + 3 * 86_400_000).toISOString(), timezone: l.timezone, lang: "es" as const, host: team[0]?.name || "Tú", host_tz: l.timezone };
  const isOn = (id: (typeof FU)[number]["id"]) => id === "inv" || l.follow[id].on;
  const setF = (id: StepId | "crm", p: object) => set({ follow: { ...l.follow, [id]: { ...l.follow[id], ...p } } });
  const own = (k: "subject" | "body", v: string) => setF(mailStep!, { [k]: v === STEP_TEXT.es[mailStep!][k] ? null : v });
  const ins = (v: string) => { const a = area.current, s = a?.selectionStart ?? T!.body.length, e = a?.selectionEnd ?? s; own("body", T!.body.slice(0, s) + v + T!.body.slice(e)); requestAnimationFrame(() => { a?.focus(); a?.setSelectionRange(s + v.length, s + v.length); }); };
  const box = home.mailboxes.find((b) => b.id === l.mailbox_id) || home.mailboxes.find((b) => team.some((m) => m.calendars.some((c) => c.is_target && c.email === b.email.toLowerCase())));

  const example = demo.start_at, zones = ["Europe/Madrid", "Europe/London", "America/New_York", "America/Mexico_City"].filter((z) => z === l.timezone || differs(example, z, l.timezone)).slice(0, 3);
  const card = (children: ReactNode) => <div className="rz-card rz-pv">{children}</div>;
  const invite = <div style={{ padding: 18 }}>
    <div style={{ display: "flex", gap: 14, alignItems: "flex-start" }}>
      <span style={{ width: 54, flex: "none", borderRadius: 14, overflow: "hidden", textAlign: "center", boxShadow: "0 0 0 1px #E4E4EF" }}><span style={{ display: "block", background: "#1D33FD", color: "#FFFFFF", fontSize: 12, fontWeight: 700, padding: "3px 0" }}>{dayIn(example, l.timezone).split(" ").pop()!.slice(0, 3).toUpperCase()}</span><b style={{ display: "block", fontSize: 23, padding: "5px 0 7px" }}>{Number(inZone(Date.parse(example), l.timezone).day.slice(8))}</b></span>
      <span style={{ minWidth: 0 }}><b style={{ display: "block", fontSize: 17, lineHeight: 1.25, overflowWrap: "anywhere" }}>{l.title || "Tu reunión"}</b><span className="rz-t2" style={{ fontSize: 14 }}>{dayIn(example, l.timezone).split(" ")[0]}, de {hourIn(example, l.timezone)} a {hourIn(new Date(Date.parse(example) + l.minutes * 60_000).toISOString(), l.timezone)}</span></span>
    </div>
    {l.place === "meet" && <div className="rz-soft" style={{ display: "flex", alignItems: "center", gap: 10, borderRadius: 13, padding: "12px 14px", marginTop: 14 }}><img src={MEET} alt="" width={24} height={20} /><b style={{ fontSize: 14.5 }}>Entrar con Google Meet</b></div>}
    <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 14, fontSize: 14.5 }}>
      <span style={{ display: "flex", alignItems: "center", gap: 10 }}><FaceImg f={faces[0]} size={32} /><span><b>{faces[0].name}</b><span className="rz-mu"> · organiza</span></span></span>
      <span style={{ display: "flex", alignItems: "center", gap: 10 }}><FaceImg f={{ name: "Álvaro", photo: "/brand/personas/alvaro.webp" }} size={32} /><span><b>Álvaro Méndez</b><span className="rz-mu"> · invitado de ejemplo</span></span></span>
    </div>
  </div>;

  return (
    <div className="ag-view rz-pad">
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <button type="button" className="ag-ghost" onClick={onBack} style={{ padding: "8px 12px", minHeight: 44 }}><Ic n="back" />{l.id ? "Reuniones" : "Tipos"}</button>
        <h1 style={{ fontSize: 24, fontWeight: 700, letterSpacing: "-.02em", overflowWrap: "anywhere" }}>{l.title || "Reunión nueva"}</h1><span className="ag-chip rz-c-vio" style={{ fontSize: 13.5 }}>{LINK_TYPES[l.type].name}</span>
        {l.id && step < 6 && <button type="button" className="ag-ghost" style={{ marginLeft: "auto", minHeight: 44 }} disabled={saving} onClick={() => void save(l.active)}>{saving ? <Spin /> : <Ic n="check" w={2.6} />}Guardar cambios</button>}
      </div>
      <nav className="rz-steps" aria-label="Pasos">
        {STEPS.map((t, i) => <span key={t} style={{ display: "contents" }}><button type="button" aria-current={step === i + 1 ? "step" : undefined} className={`ag-step${i + 1 === step ? " on" : i + 1 < step ? " done" : ""}`} style={{ minHeight: 44 }} onClick={() => onStep(i + 1)}><b>{i + 1 < step ? "✓" : i + 1}</b><span>{t}</span></button>{i < 5 && <span className="sep rz-mu" style={{ margin: "0 4px" }} aria-hidden="true">›</span>}</span>)}
      </nav>
      {err && err.step === step && <p className="rz-note warn" role="alert" style={{ marginTop: 16 }}>{err.text}</p>}

      <div style={{ display: "flex", gap: 28, marginTop: 24, flexWrap: "wrap", alignItems: "flex-start" }}>
        <div style={{ flex: "1.45 1 min(540px,100%)", minWidth: 0 }}>

          {step === 1 && <>
            <label style={{ display: "block" }}><span className="rz-lb">Nombre</span><input className="rz-in1" value={l.title} maxLength={90} onChange={(e) => set({ title: e.target.value, ...(slugMine.current ? {} : { slug: slugify(e.target.value) }) })} /></label>
            <div className="rz-lb" style={{ marginTop: 22 }}>Duración</div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>{[...new Set([15, 20, 30, 45, 60, 90, l.minutes])].sort((a, b) => a - b).map((d) => <Pill key={d} on={d === l.minutes} onClick={() => set({ minutes: d })}>{d} min</Pill>)}</div>
            <div className="rz-lb" style={{ marginTop: 22 }}>¿Dónde es?</div>
            <div className="rz-grid" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(min(170px,100%),1fr))" }}>
              <Pill on={l.place === "meet"} className="rz-col2" onClick={() => set({ place: "meet" })}><img src={MEET} alt="" width={32} height={26} /><span><b style={{ display: "block", fontSize: 15.5 }}>Google Meet</b><span className="rz-mu" style={{ fontSize: 13.5 }}>El enlace se crea solo</span></span></Pill>
              <Pill on={l.place === "tel"} className="rz-col2" onClick={() => set({ place: "tel" })}><span className="rz-vio"><Ic n="phone" s={26} /></span><span><b style={{ display: "block", fontSize: 15.5 }}>Teléfono</b><span className="rz-mu" style={{ fontSize: 13.5 }}>Le pedimos su número</span></span></Pill>
              <Pill on={l.place === "sitio"} className="rz-col2" onClick={() => set({ place: "sitio" })}><span className="rz-vio"><Ic n="pin" s={26} /></span><span><b style={{ display: "block", fontSize: 15.5 }}>En persona</b><span className="rz-mu" style={{ fontSize: 13.5 }}>Pones tu dirección</span></span></Pill>
            </div>
            {l.place === "sitio" && <label style={{ display: "block", marginTop: 12 }}><span className="rz-lb">Dirección</span><input className="rz-in1" value={l.address || ""} maxLength={200} placeholder="Calle, número y ciudad" onChange={(e) => set({ address: e.target.value })} /></label>}
            <label style={{ display: "block", marginTop: 22 }}><span className="rz-lb">Qué van a leer antes de reservar</span><textarea className="rz-in1" rows={3} maxLength={600} value={l.description || ""} placeholder="Media hora para ver cómo consigues clientes hoy y resolver tus dudas." onChange={(e) => set({ description: e.target.value })} style={{ lineHeight: 1.5, resize: "vertical" }} /></label>
            <label style={{ display: "block", marginTop: 22 }}><span className="rz-lb">Tu enlace</span><span className="rz-pre"><span className="rz-mu" style={{ padding: "12px 0 12px 14px", fontSize: 15.5, whiteSpace: "nowrap" }}>funnyleads.com/reunion/</span><input className="rz-bare" value={l.slug} maxLength={40} aria-label="Final del enlace" onChange={(e) => { slugMine.current = true; set({ slug: e.target.value.toLowerCase().replace(/\s+/g, "-").replace(/[^a-z0-9-]/g, "") }); }} style={{ flex: 1, padding: "12px 14px 12px 1px", fontSize: 15.5, fontWeight: 700 }} /></span></label>
          </>}

          {step === 2 && <>
            <h2 className="rz-h2">{solo ? "¿Quién atiende?" : "¿Quiénes atienden?"}</h2>
            <div className="rz-grid" style={{ gridTemplateColumns: "repeat(auto-fill,minmax(min(140px,46%),1fr))", marginTop: 14 }}>
              {home.members.map((m) => { const on = l.members.includes(m.id); return (
                <div key={m.id} style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                  <Pill on={on} className="rz-pcard" onClick={() => flip(m.id)} style={{ flex: 1 }}>
                    <span style={{ position: "relative" }}><FaceImg f={m} size={66} />{m.ready && <img className="rz-keep" src={GCAL} alt="" style={{ position: "absolute", right: -4, bottom: -2, width: 22, height: 22, borderRadius: 7, padding: 2, boxShadow: "0 2px 6px rgba(20,20,60,.2)" }} />}</span>
                    <b style={{ fontSize: 15.5, maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis" }}>{m.name}{m.is_owner && " (tú)"}</b>
                    <span className={m.ready && !m.calendars.some((c) => c.last_error) ? "rz-ok" : "rz-warn"} style={{ fontSize: 13, fontWeight: 600 }}>{calText(m)}</span>
                    {on && <span style={{ position: "absolute", right: 10, top: 10, width: 22, height: 22, borderRadius: "50%", background: "#1D33FD", color: "#FFFFFF", display: "flex", alignItems: "center", justifyContent: "center" }}><Ic n="check" s={13} w={3.2} /></span>}
                  </Pill>
                  <button type="button" className="rz-bare rz-blue" style={{ textAlign: "center", fontSize: 13.5, fontWeight: 700, minHeight: 40 }} onClick={() => onPerson(m.id)} aria-label={`Calendarios de ${m.name}`}>{!m.ready ? "Conectar" : m.is_owner ? "Tus calendarios" : "Sus calendarios"}</button>
                </div>
              ); })}
              <button type="button" className="rz-pill rz-pcard rz-dash" style={{ justifyContent: "center", marginBottom: 44 }} onClick={() => onPerson(null)}><span className="rz-c-vio" style={{ width: 50, height: 50, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center" }}><Ic n="plus" s={22} w={2.4} /></span><b style={{ fontSize: 15 }}>Añadir a alguien</b></button>
            </div>

            {shared && <>
              <h2 className="rz-h2" style={{ marginTop: 6 }}>¿Cómo se reparten?</h2>
              <div className="rz-grid" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(min(230px,100%),1fr))", marginTop: 14 }}>
                {(Object.keys(MODES) as Mode[]).map((k) => <Pill key={k} on={l.mode === k} className="rz-col2" onClick={() => set({ mode: k, ...(k === "prioridad" ? {} : { same: l.mode === "prioridad" ? true : l.same }) })}><span className="rz-blue"><Ic n={MODE_IC[k]} s={24} /></span><span><b style={{ display: "block", fontSize: 15.5 }}>{MODES[k].name}</b><span className="rz-mu" style={{ fontSize: 13.5, lineHeight: 1.35, display: "block", marginTop: 2 }}>{MODES[k].text}</span></span></Pill>)}
              </div>
              {(l.mode === "prioridad" || l.mode === "peso") && team.length > 1 && <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 12 }}>
                {team.map((m, i) => <div key={m.id} className="ag-row" style={{ padding: "8px 8px 8px 12px" }}>
                  {l.mode === "prioridad" && <b className="rz-mu" style={{ width: 18, textAlign: "center" }}>{i + 1}</b>}<FaceImg f={m} size={34} />
                  <span style={{ flex: 1, minWidth: 0 }}><b style={{ display: "block", fontSize: 15 }}>{m.name}{m.is_owner && " (tú)"}</b>{l.mode === "prioridad" && <span className="rz-mu" style={{ fontSize: 13.5 }}>{i === 0 ? (m.is_owner ? "Todas las que puedas" : "Todas las que pueda") : `Cuando ${names(team.slice(0, i).map((x) => (x.is_owner ? "tú" : x.name.split(" ")[0])))} no ${i > 1 ? "podáis" : team[0].is_owner ? "puedas" : "pueda"}`}</span>}</span>
                  {l.mode === "prioridad" ? <span style={{ display: "flex" }}><button type="button" className="rz-icb s" aria-label={`Subir a ${m.name}`} disabled={i === 0} onClick={() => up(i, -1)}><span style={{ transform: "rotate(180deg)", display: "flex" }}><Ic n="down" s={18} /></span></button><button type="button" className="rz-icb s" aria-label={`Bajar a ${m.name}`} disabled={i === team.length - 1} onClick={() => up(i, 1)}><Ic n="down" s={18} /></button></span>
                    : <Stp label={`reuniones para ${m.name}`} w={62} value={l.weights[m.id] || 1} min={1} max={5} show={(v) => `x${v}`} set={(v) => set({ weights: { ...l.weights, [m.id]: v } })} />}
                </div>)}
              </div>}
              {team.length > 1 && <div className="rz-stage" style={{ marginTop: 16, padding: "18px 20px 20px", color: "#FFFFFF" }}>
                <div style={{ fontSize: 15, fontWeight: 700 }}>{sim.real ? "Así caerían tus próximas horas libres" : "Así caerían las próximas 8 reuniones"}</div>
                <div style={{ display: "flex", gap: 6, marginTop: 16, justifyContent: "space-between", position: "relative" }}>
                  <span style={{ position: "absolute", left: 20, right: 20, top: 21, borderTop: "2px dashed rgba(255,255,255,.45)" }} aria-hidden="true" />
                  {sim.rows.map((r, i) => <span key={`${i}${r.m?.id}`} className={`rz-in${i > 5 ? " rz-hide-m" : ""}`} style={{ position: "relative", display: "flex", flexDirection: "column", alignItems: "center", gap: 7, fontSize: 12.5, fontWeight: 600, flex: 1, minWidth: 0, animationDelay: `${i * 60}ms` }}><span style={{ borderRadius: "50%", border: "2.5px solid #FFFFFF", display: "flex" }}><FaceImg f={r.m || { name: "?", photo: null }} size={38} title={r.m?.name} /></span>{r.h}</span>)}
                </div>
                <div style={{ display: "flex", gap: 8, marginTop: 16, flexWrap: "wrap" }}>{simN.map(({ m, n }) => <span key={m.id} style={{ background: "rgba(255,255,255,.16)", borderRadius: 999, padding: "6px 12px", fontSize: 13.5, fontWeight: 600 }}>{m.name}: {n}</span>)}</div>
              </div>}
              <p className="rz-note" style={{ marginTop: 12 }}><Ic n="users" s={20} /><span>{team.length > 1 ? <>Una hora solo sale completa cuando <b>estáis ocupados todos</b>. Mientras quede alguien libre, se puede reservar.</> : <>Añade a alguien más y, cuando tú no puedas, le tocará a esa persona.</>}</span></p>
              <div className="ag-row" style={{ minHeight: 44, marginTop: 12 }}><span style={{ flex: 1 }}><b style={{ display: "block", fontSize: 15.5, fontWeight: 600 }}>Si ya habló con alguien, que le toque la misma persona</b><span className="rz-mu" style={{ fontSize: 13.5 }}>Si esa persona no puede, pasa a la siguiente</span></span><Sw on={l.same} label="Repetir con la misma persona" onChange={(same) => set({ same })} /></div>
            </>}
            {l.type === "equipo" && <p className="rz-note" style={{ marginTop: 8 }}><Ic n="users" s={20} /><span>Solo se ofrecen las horas en las que {team.length === 1 ? <b>puede esa persona</b> : <>podéis <b>los {team.length} a la vez</b></>}. La invitación os llega a todos.</span></p>}
            {l.type === "grupo" && <div className="ag-row" style={{ marginTop: 8, flexWrap: "wrap" }}><span style={{ flex: 1, fontWeight: 600 }}>Plazas por reunión</span><Stp label="plazas" value={l.seats} min={2} max={100} set={(seats) => set({ seats })} /></div>}
          </>}

          {step === 3 && <>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}><h2 className="rz-h2">¿Cuándo pueden reservar?</h2><span style={{ marginLeft: "auto", display: "flex", gap: 6, flexWrap: "wrap" }}>{PRESETS.map(([t, w]) => { const on = JSON.stringify(w) === JSON.stringify(l.week); return <button key={t} type="button" aria-pressed={on} className={`tp-cat${on ? " on" : ""}`} style={{ minHeight: 40, padding: "8px 13px" }} onClick={() => set({ week: structuredClone(w) })}>{t}</button>; })}</span></div>
            <div style={{ marginTop: 14 }}><Horario week={l.week} onChange={(week) => set({ week })} busy={busyAll} tz={l.timezone} /></div>
            {team.some((m) => m.week) && <p className="rz-note" style={{ marginTop: 12 }}><Ic n="clock" s={20} /><span>{names(team.filter((m) => m.week).map((m) => m.name))} {team.filter((m) => m.week).length > 1 ? "tienen su" : "tiene su"} propio horario. Este vale para el resto.</span></p>}
            <div className="rz-grid" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(min(230px,100%),1fr))", gap: 12, marginTop: 12 }}>
              {([["Descanso entre reuniones", <Stp key="b" label="descanso" value={l.buffer_min} min={0} max={120} step={5} show={(v) => (v ? `${v} min` : "Nada")} set={(buffer_min) => set({ buffer_min })} />],
                ["Antelación mínima", <Stp key="n" label="antelación" w={88} value={[0, 1, 2, 4, 8, 12, 24, 48, 72, 168].indexOf(l.notice_hours) < 0 ? 3 : [0, 1, 2, 4, 8, 12, 24, 48, 72, 168].indexOf(l.notice_hours)} min={0} max={9} show={() => hours(l.notice_hours)} set={(i) => set({ notice_hours: [0, 1, 2, 4, 8, 12, 24, 48, 72, 168][i] })} />],
                [team.length > 1 ? "Máximo al día por persona" : "Máximo al día", <Stp key="m" label="máximo al día" w={88} value={l.max_per_day} min={0} max={20} show={(v) => (v ? String(v) : "Sin tope")} set={(max_per_day) => set({ max_per_day })} />],
                ["Hasta cuándo", <Stp key="d" label="días vista" w={88} value={l.max_days} min={5} max={90} step={5} show={(v) => `${v} días`} set={(max_days) => set({ max_days })} />]] as [string, ReactNode][]).map(([t, c]) => <div key={t} className="ag-row" style={{ flexDirection: "column", alignItems: "flex-start", justifyContent: "space-between", gap: 10 }}><span style={{ fontWeight: 600 }}>{t}</span>{c}</div>)}
            </div>
            <div className="ag-row" style={{ marginTop: 12, flexWrap: "wrap" }}>
              <span style={{ fontWeight: 600, flex: "1 1 160px" }}>Días cerrados</span>
              <span style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                {l.blocked.filter((d) => d >= inZone(Date.now(), l.timezone).day).map((d) => <span key={d} className="rz-tag">{dayIn(`${d}T12:00:00Z`, "UTC").replace(/^\S+ /, "")}<button type="button" aria-label={`Abrir el ${d}`} onClick={() => set({ blocked: l.blocked.filter((x) => x !== d) })}><Ic n="x" s={13} w={2.6} /></button></span>)}
                <input type="date" className="rz-date" aria-label="Cerrar un día" value={day} min={inZone(Date.now(), l.timezone).day} onChange={(e) => { const v = e.target.value; setDay(v); if (/^20[2-9]\d-/.test(v) && !l.blocked.includes(v)) { set({ blocked: [...l.blocked, v].sort() }); setDay(""); } }} />
              </span>
            </div>
            <div style={{ marginTop: 14 }}><div className="rz-lb">Zona horaria de este horario</div><TzSelect tz={l.timezone} onTz={(timezone) => set({ timezone })} lang="es" label="Zona horaria de este horario" /></div>
            <div className="rz-stage" style={{ marginTop: 14, padding: "16px 20px", color: "#FFFFFF", display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}><Ic n="globe" s={26} /><b style={{ fontSize: 15.5, flex: "1 1 150px" }}>Cada persona ve su hora</b>{zones.map((z) => <span key={z} style={{ background: "rgba(255,255,255,.15)", borderRadius: 14, padding: "8px 14px", fontSize: 13 }}><b style={{ display: "block", fontSize: 18 }}>{hourIn(example, z)}</b>{tzCity(z)}</span>)}</div>
          </>}

          {step === 4 && <>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}><h2 className="rz-h2">Preguntas para filtrar</h2><button type="button" className="li-add" disabled={aiQ || l.questions.length > 7} onClick={() => void writeQ()} style={{ marginLeft: "auto", minHeight: 42 }}>{aiQ ? <Spin /> : <img src={FUNNY} alt="" style={{ width: 22, height: 22, borderRadius: 6 }} />}{aiQ ? "Funny está escribiendo…" : "Que las escriba Funny"}</button></div>
            {l.questions.length > 0 && <div className="ag-seg" style={{ marginTop: 14 }}>
              {([["antes", "Antes de ver las horas"], ["despues", "Después de elegir hora"]] as const).map(([k, t]) => { const force = l.questions.some((q) => q.options.some((o) => o.rule.startsWith("m:"))); const on = (force ? "antes" : l.when) === k; return <button key={k} type="button" aria-pressed={on} disabled={force && k === "despues"} className={on ? "on" : ""} style={{ minHeight: 44 }} onClick={() => set({ when: k })}>{t}</button>; })}
            </div>}
            {!l.questions.length && <p className="rz-mu" style={{ fontSize: 15, marginTop: 12, lineHeight: 1.5 }}>Sin preguntas, reserva cualquiera que tenga el enlace. El nombre, el email y la empresa se piden siempre.</p>}
            <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 14 }}>
              {l.questions.map((q) => (
                <div key={q.id} className={`rz-q${q.id === qo ? " on" : ""}`}>
                  <div style={{ display: "flex", alignItems: "center", gap: 11 }}>
                    <span style={{ width: 38, height: 38, borderRadius: 12, background: QK[q.kind].bg, color: "#FFFFFF", display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}><Ic n={QK[q.kind].ic} s={18} w={2.1} /></span>
                    <textarea className="rz-bare rz-q" rows={1} aria-label="Pregunta" placeholder="Escribe tu pregunta" value={q.text} maxLength={160} onFocus={() => setQo(q.id)} onChange={(e) => updQ(q.id, () => ({ text: e.target.value.replace(/\n/g, " ") }))} style={{ flex: 1, minWidth: 0, fontSize: 16, fontWeight: 700 }} />
                    <span className="rz-hide-m rz-mu" style={{ fontSize: 13, whiteSpace: "nowrap" }}>{QK[q.kind].t}</span>
                    <button type="button" className="rz-icb s" aria-label="Quitar pregunta" onClick={() => set({ questions: l.questions.filter((x) => x.id !== q.id) })}><Ic n="trash" s={17} /></button>
                  </div>
                  {q.kind === "opt" && <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 12 }}>
                    {q.options.map((o, i) => { const r = RULE(o.rule); return (
                      <div key={i} className="rz-sub rz-ans" style={{ display: "flex", alignItems: "center", gap: 8, padding: "5px 4px 5px 14px", flexWrap: "wrap" }}>
                        <input className="rz-bare" aria-label={`Respuesta ${i + 1}`} placeholder="Escribe la respuesta" value={o.text} maxLength={90} onFocus={() => setQo(q.id)} onChange={(e) => updQ(q.id, (x) => ({ options: x.options.map((y, j) => (j === i ? { ...y, text: e.target.value } : y)) }))} style={{ flex: "1 1 130px", fontSize: 15, minHeight: 38 }} />
                        <span style={{ position: "relative", display: "inline-flex", marginLeft: "auto" }}><span className={`rz-rule ${r.c}`}><Ic n={r.ic} s={13} w={3} />{r.t}<Ic n="down" s={12} w={2.6} /></span>
                          <select aria-label={`Qué pasa con «${o.text}»`} value={o.rule} onChange={(e) => updQ(q.id, (x) => ({ options: x.options.map((y, j) => (j === i ? { ...y, rule: e.target.value } : y)) }))} style={{ position: "absolute", inset: 0, opacity: 0, width: "100%", cursor: "pointer" }}>{rules.map((x) => <option key={x} value={x}>{RULE(x).t}</option>)}</select></span>
                        <button type="button" className="rz-icb s" aria-label={`Quitar la respuesta ${i + 1}`} disabled={q.options.length < 3} onClick={() => updQ(q.id, (x) => ({ options: x.options.filter((_, j) => j !== i) }))}><Ic n="x" s={14} /></button>
                      </div>
                    ); })}
                    {q.options.length < 10 && <button type="button" className="li-add" style={{ alignSelf: "flex-start", minHeight: 40 }} onClick={() => updQ(q.id, (x) => ({ options: [...x.options, { text: "", rule: "si" }] }))}><Ic n="plus" s={14} w={2.4} />Respuesta</button>}
                  </div>}
                </div>
              ))}
            </div>
            {l.questions.length < 10 && <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>{(Object.keys(QK) as QKind[]).map((k) => <button key={k} type="button" className="li-add" style={{ minHeight: 44 }} onClick={() => { const id = uid(); set({ questions: [...l.questions, { id, kind: k, text: QK[k].q, options: k === "opt" ? [{ text: "Sí", rule: "si" }, { text: "No", rule: "no" }] : [] }] }); setQo(id); }}><span className="rz-blue" style={{ display: "flex" }}><Ic n="plus" s={14} w={2.6} /></span>{QK[k].t}</button>)}</div>}
            {hasNo && <>
              <h2 className="rz-h2" style={{ marginTop: 26 }}>Si alguien no encaja</h2>
              <div className="rz-grid" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(min(190px,100%),1fr))", marginTop: 12 }}>
                {([["gracias", "Darle las gracias", "No ve las horas, con un mensaje amable"], ["web", "Llevarle a otra web", "A un vídeo, una guía o tu tienda"], ["yo", "Lo decides tú", "Te avisamos y lo aceptas o no"]] as const).map(([k, t, s]) => <Pill key={k} on={l.nofit === k} className="rz-col2" style={{ gap: 3 }} onClick={() => set({ nofit: k })}><b style={{ fontSize: 15.5 }}>{t}</b><span className="rz-mu" style={{ fontSize: 13.5, lineHeight: 1.35 }}>{s}</span></Pill>)}
              </div>
              {l.nofit === "gracias" && <label style={{ display: "block", marginTop: 12 }}><span className="rz-lb">Lo que lee</span><textarea className="rz-in1" rows={2} maxLength={400} value={l.nofit_text || ""} placeholder="Gracias por contarnos. Ahora mismo no somos lo que necesitas, pero guardamos tus respuestas por si cambia." onChange={(e) => set({ nofit_text: e.target.value })} style={{ lineHeight: 1.5, resize: "vertical" }} /></label>}
              {l.nofit === "web" && <label style={{ display: "block", marginTop: 12 }}><span className="rz-lb">Web a la que va</span><input className="rz-in1" inputMode="url" value={l.nofit_url || ""} placeholder="https://tuempresa.com/guia" onChange={(e) => set({ nofit_url: e.target.value })} /></label>}
            </>}
          </>}

          {step === 5 && <>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}><h2 className="rz-h2">Seguimiento de la reunión</h2><span className="rz-mu" style={{ marginLeft: "auto", fontSize: 14 }}>{FU.filter((f) => isOn(f.id)).length} pasos activos</span></div>
            <div className="ag-row" style={{ marginTop: 14, flexWrap: "wrap", padding: "12px 16px" }}>
              <img src={GMAIL} alt="" width={24} style={{ objectFit: "contain" }} /><label htmlFor="rz-box" style={{ fontWeight: 600, flex: "1 1 120px" }}>Los correos salen desde</label>
              {home.mailboxes.length ? <select id="rz-box" className="rz-sel" value={l.mailbox_id || ""} onChange={(e) => set({ mailbox_id: e.target.value || null })}><option value="">{box && !l.mailbox_id ? box.email : "El correo de quien atiende"}</option>{home.mailboxes.filter((b) => l.mailbox_id || b.id !== box?.id).map((b) => <option key={b.id} value={b.id}>{b.email}</option>)}</select> : <span className="rz-warn" style={{ fontWeight: 600 }}>No tienes ningún correo conectado</span>}
            </div>
            {home.mailboxes.length > 0 && !box && <p className="rz-note warn" style={{ marginTop: 10 }}>Elige desde qué correo se escribe: ninguno coincide con el calendario de quien atiende. Sin eso no sale ningún recordatorio.</p>}
            {GR.map(([t, ic, bg], g) => (
              <div key={t} style={{ display: "flex", gap: 16, marginTop: 16 }}>
                <div style={{ width: 34, flex: "none", display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}><span style={{ width: 34, height: 34, borderRadius: "50%", background: bg, color: "#FFFFFF", display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}><Ic n={ic} w={2.3} /></span><span style={{ flex: 1, borderLeft: "2px dashed #B9B2EE" }} /></div>
                <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 15.5, fontWeight: 700, lineHeight: "34px" }}>{t}</div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 6 }}>{FU.filter((f) => f.g === g).map((f) => (
                    <div key={f.id} className={`rz-fu${f.id === fs ? " on" : ""}`} style={{ padding: "0 14px 0 0" }}>
                      <button type="button" className="rz-bare" aria-pressed={f.id === fs} onClick={() => setFs(f.id)} style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 13, padding: "12px 0 12px 14px", opacity: isOn(f.id) ? 1 : .6 }}>
                        <span className="rz-c-blue" style={{ width: 36, height: 36, borderRadius: 11, display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}>{f.id === "crm" ? <Ic n="users" s={18} /> : <img src={f.id === "inv" ? GCAL : GMAIL} alt="" style={{ width: 20, height: 20, objectFit: "contain" }} />}</span>
                        <span style={{ flex: 1, minWidth: 0 }}><b style={{ display: "block", fontSize: 15 }}>{f.t}</b><span className="rz-mu" style={{ fontSize: 13.5 }}>{f.w}</span></span>
                      </button>
                      {f.id === "inv" ? <span className="ag-chip rz-c-ok">Siempre</span> : <Sw on={isOn(f.id)} label={`Activar: ${f.t}`} onChange={(on) => { setF(f.id as StepId | "crm", { on }); setFs(f.id); }} />}
                    </div>
                  ))}</div></div>
              </div>
            ))}
          </>}

          {step === 6 && <>
            <h2 className="rz-h2">Revisa y activa</h2>
            <div className="rz-grid" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(min(230px,100%),1fr))", gap: 12, marginTop: 14 }}>
              {([["Reunión", `${l.minutes} min · ${PLACE[l.place]}`, "video", 1], ["Quién atiende", `${names(team.map((m) => m.name)) || "Nadie todavía"}${shared && team.length > 1 ? `, ${{ prioridad: `primero ${team[0]?.is_owner ? "tú" : team[0]?.name}`, igual: "a partes iguales", libre: "quien esté más libre", peso: "unos más que otros" }[l.mode]}` : ""}`, "users", 2], ["Horario", (() => { const n = Object.values(l.week).filter((r) => r.length).length; return `${n} ${n === 1 ? "día" : "días"} a la semana`; })(), "clock", 3],
                ["Filtro", l.questions.length ? `${l.questions.length} ${l.questions.length === 1 ? "pregunta" : "preguntas"} ${l.when === "antes" ? "antes de ver las horas" : "después de elegir hora"}` : "Sin preguntas", "filter", 4], ["Seguimiento", `${FU.filter((f) => isOn(f.id)).length} pasos automáticos`, "bell", 5], ["Enlace", `/reunion/${l.slug}`, "link", 1]] as [string, string, Icon, number][]).map(([k, v, ic, n]) => <button key={k} type="button" className="ag-card" onClick={() => onStep(n)} style={{ padding: "16px 18px", borderRadius: 18 }}><span className="rz-mu" style={{ display: "flex", alignItems: "center", gap: 9, fontSize: 14, fontWeight: 600 }}><span className="rz-blue" style={{ display: "flex" }}><Ic n={ic} s={17} /></span>{k}</span><b style={{ fontSize: 16.5, marginTop: 8, lineHeight: 1.3, overflowWrap: "anywhere" }}>{v}</b></button>)}
            </div>
            {!ready.length ? <div className="rz-card" style={{ display: "flex", alignItems: "center", gap: 16, marginTop: 16, padding: "18px 20px", flexWrap: "wrap" }}><img src={GCAL} alt="" width={44} height={44} /><span style={{ flex: "1 1 220px" }}><b style={{ display: "block", fontSize: 17 }}>Conecta Google Calendar para activarlo</b><span className="rz-t2" style={{ fontSize: 14.5 }}>Es lo último. Un clic y tu enlace empieza a funcionar.</span></span><button type="button" className="ag-btn" style={{ minHeight: 48 }} onClick={() => onPerson(team[0]?.id || null)}>Conectar</button></div>
              : <p className="rz-note ok" style={{ marginTop: 16, alignItems: "center" }}><img src={GCAL} alt="" width={32} height={32} /><span><b>Google Calendar conectado.</b> Cada reserva crea el evento{l.place === "meet" && " con su Meet"} y os llega a los dos.{ready.length < team.length && ` Falta el calendario de ${names(team.filter((m) => !m.ready).map((m) => m.name))}: mientras tanto no le toca ninguna.`}</span></p>}
          </>}

          <div style={{ display: "flex", gap: 10, marginTop: 26, justifyContent: "flex-end", flexWrap: "wrap" }}>
            <button type="button" className="ag-ghost" onClick={() => (step === 1 ? onBack() : onStep(step - 1))} style={{ minHeight: 48 }}>Atrás</button>
            {step < 6 ? <button type="button" className="ag-btn" onClick={() => onStep(step + 1)} style={{ minHeight: 48 }}>Siguiente<Ic n="next" w={2.4} /></button>
              : <>
                {!l.active && <button type="button" className="ag-ghost" disabled={saving} onClick={() => void save(false)} style={{ minHeight: 48 }}>Guardar sin activar</button>}
                <button type="button" className="ag-btn" disabled={saving || !ready.length} onClick={() => void save(true)} style={{ minHeight: 48 }}>{saving ? <Spin /> : <Ic n="rocket" s={17} w={2.2} />}{l.active && l.id ? "Guardar cambios" : "Activar enlace"}</button>
              </>}
          </div>
        </div>

        <aside aria-label="Vista previa" className={step < 4 ? "rz-stick" : undefined} style={{ flex: "1 1 min(340px,100%)", minWidth: 0 }}>
          {step <= 4 && card(<>
            <div className="rz-url"><span className="rz-ok" style={{ display: "flex" }}><Ic n="shield" s={14} w={2.2} /></span><span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>funnyleads.com/reunion/<b>{l.slug}</b></span></div>
            <div style={{ padding: "20px 20px 22px" }}>
              <Faces list={faces} />
              <div style={{ fontSize: 22, fontWeight: 700, letterSpacing: "-.02em", marginTop: 12, lineHeight: 1.2, overflowWrap: "anywhere" }}>{l.title || "Tu reunión"}</div>
              <div className="rz-t2" style={{ display: "flex", gap: 14, marginTop: 9, fontSize: 14, flexWrap: "wrap" }}><span style={{ display: "flex", alignItems: "center", gap: 6 }}><Ic n="clock" s={15} />{l.minutes} min</span><span style={{ display: "flex", alignItems: "center", gap: 6 }}>{l.place === "meet" ? <img src={MEET} alt="" width={18} height={15} /> : <Ic n={l.place === "tel" ? "phone" : "pin"} s={15} />}{l.place === "sitio" && l.address ? l.address : PLACE[l.place]}</span></div>
              {step < 4 ? <>
                {l.description && <p className="rz-t3" style={{ marginTop: 12, fontSize: 14.5, lineHeight: 1.5, overflowWrap: "anywhere", whiteSpace: "pre-line" }}>{l.description}</p>}
                <div className="rz-line" style={{ marginTop: 16, paddingTop: 14 }}><SlotPreview slots={pv?.slots || null} tz={l.timezone} empty={!ready.length ? "Tus horas libres salen aquí al conectar un calendario." : pvErr} /></div>
              </> : <div style={{ display: "flex", flexDirection: "column", gap: 16, marginTop: 16 }} className="rz-line">
                <span style={{ height: 0 }} />
                {!l.questions.length && <p className="rz-mu" style={{ fontSize: 14.5 }}>Sin preguntas: pasa directo a elegir hora.</p>}
                {l.questions.map((q) => <div key={q.id}><b style={{ fontSize: 15 }}>{q.text || "…"}</b>{q.kind === "opt" ? <div style={{ display: "flex", flexDirection: "column", gap: 7, marginTop: 9 }}>{q.options.map((o, i) => <span key={i} className="rz-pill" style={{ cursor: "default", minHeight: 40, padding: "8px 14px", fontSize: 14.5 }}>{o.text || "…"}</span>)}</div> : <div className="rz-in1 rz-mu" style={{ marginTop: 9, fontSize: 14.5 }}>{QK[q.kind].ph}</div>}</div>)}
              </div>}
            </div>
          </>)}
          {step === 5 && card(<>
            <div className="rz-lineb" style={{ display: "flex", alignItems: "center", gap: 11, padding: "15px 18px" }}>{fs === "crm" ? <span className="rz-blue"><Ic n="users" s={24} /></span> : <img src={fs === "inv" ? GCAL : GMAIL} alt="" style={{ width: 26, height: 26, objectFit: "contain" }} />}<span style={{ minWidth: 0 }}><b style={{ display: "block", fontSize: 15 }}>{sel.t}</b><span className="rz-mu" style={{ fontSize: 13 }}>{sel.w}</span></span></div>
            {fs === "inv" && invite}
            {fs === "crm" && <div style={{ padding: "20px 18px" }}><div style={{ display: "flex", gap: 10 }}><div className="rz-gray" style={{ flex: 1, borderRadius: 14, padding: 12 }}><span className="rz-t2" style={{ fontSize: 13, fontWeight: 700 }}>Interesado</span><div className="rz-dash" style={{ height: 58, borderRadius: 12, marginTop: 10 }} /></div><div className="rz-c-blue" style={{ flex: 1.25, borderRadius: 14, padding: 12 }}><span style={{ fontSize: 13, fontWeight: 700 }}>Reunión agendada</span><div className="rz-card" style={{ borderRadius: 12, padding: 10, marginTop: 10, display: "flex", alignItems: "center", gap: 9 }}><FaceImg f={{ name: "Álvaro", photo: "/brand/personas/alvaro.webp" }} size={34} /><b style={{ fontSize: 14 }}>Álvaro Méndez</b></div></div></div><p className="rz-t2" style={{ marginTop: 14, fontSize: 14.5, lineHeight: 1.5 }}>Su ficha se mueve sola en el CRM y guarda lo que contestó.</p></div>}
            {T && mailStep && <>
              <div style={{ padding: 18 }}><div style={{ display: "flex", alignItems: "center", gap: 11 }}><FaceImg f={faces[0]} size={42} /><span style={{ minWidth: 0 }}><b style={{ display: "block", fontSize: 14.5 }}>{faces[0].name}</b><span className="rz-mu" style={{ fontSize: 13 }}>para Álvaro (ejemplo)</span></span></div><div style={{ fontSize: 17, fontWeight: 700, marginTop: 14 }}>{fillStep(T.subject, demo)}</div><div className="rz-t3" style={{ fontSize: 15, lineHeight: 1.6, whiteSpace: "pre-line", marginTop: 8, overflowWrap: "anywhere" }}>{fillStep(T.body, demo)}</div>{T.cta && (mailStep !== "r1" || l.place === "meet") && <span style={{ display: "inline-flex", background: "#1D33FD", color: "#FFFFFF", borderRadius: 11, padding: "11px 16px", fontSize: 14.5, fontWeight: 700, marginTop: 14 }}>{T.cta}</span>}</div>
              <div className="rz-line rz-sub" style={{ padding: "16px 18px 18px", borderRadius: 0 }}>
                <label style={{ display: "block" }}><span className="rz-lb">Asunto</span><input className="rz-in1" value={T.subject} maxLength={160} onChange={(e) => own("subject", e.target.value)} /></label>
                <label style={{ display: "block", marginTop: 14 }}><span className="rz-lb">Texto</span><textarea ref={area} className="rz-in1" rows={6} maxLength={3000} value={T.body} onChange={(e) => own("body", e.target.value)} style={{ fontSize: 15, lineHeight: 1.5, resize: "vertical" }} /></label>
                <span style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 10, alignItems: "center" }}>{STEP_VARS.map((v) => <button key={v} type="button" className="li-var" style={{ minHeight: 34 }} onClick={() => ins(v)}>{v}</button>)}{(l.follow[mailStep].body || l.follow[mailStep].subject) && <button type="button" className="rz-bare rz-mu" style={{ fontSize: 13.5, fontWeight: 600, minHeight: 34, marginLeft: "auto" }} onClick={() => setF(mailStep, { subject: null, body: null })}>Volver al texto original</button>}</span>
                <p className="rz-mu" style={{ fontSize: 13.5, marginTop: 10, lineHeight: 1.45 }}>{l.follow[mailStep].body ? "Con tu texto, sale igual para todos. " : "A quien reserva en inglés le llega en inglés. "}La hora va siempre en la suya.</p>
              </div>
            </>}
          </>)}
          {step === 6 && card(<><div className="rz-lineb" style={{ padding: "15px 18px", fontSize: 15, fontWeight: 700 }}>La invitación que os llega</div>{invite}</>)}
          {step === 4 && <Film svg={FILM_FILTER} className="rz-stage" style={{ marginTop: 16, padding: "8px 14px" }} />}
          {step === 5 && <Film svg={FILM_FOLLOW} className="rz-stage" style={{ marginTop: 16, padding: "8px 14px" }} />}
          {step === 6 && <Film svg={FILM} className="rz-stage" style={{ marginTop: 16, padding: "10px 12px" }} />}
        </aside>
      </div>
    </div>
  );
}
