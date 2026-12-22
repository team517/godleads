/* Paso «Preguntas»: lo que se pide siempre, tus preguntas (se ordenan arrastrando) y qué pasa con quien no encaja. */
import { useState } from "react";
import { toast } from "sonner";
import type { AdminApi, MemberInfo } from "@/lib/booking-api";
import { isShared, type BookingLink, type QKind, type Question } from "../../../supabase/functions/_shared/booking-links";
import type { Icon } from "./icons";
import { errText, FUNNY, Ic, Pill, Spin, Sw } from "./ui";
import { mover, useOrden } from "./useOrden";

export const QK: Record<QKind, { t: string; ic: Icon; bg: string; q: string; ph: string }> = {
  opt: { t: "Elegir una", ic: "list", bg: "linear-gradient(135deg,#1D33FD,#6A1BFD)", q: "", ph: "" },
  txt: { t: "Texto", ic: "text", bg: "linear-gradient(135deg,#6A1BFD,#C026D3)", q: "¿Qué te gustaría tratar?", ph: "Escribe aquí" },
  tel: { t: "Teléfono", ic: "phone", bg: "linear-gradient(135deg,#6A1BFD,#C026D3)", q: "¿Cuál es tu teléfono?", ph: "+34 600 000 000" },
  web: { t: "Web", ic: "globe", bg: "linear-gradient(135deg,#0E7FC2,#1D33FD)", q: "¿Cuál es la web de tu empresa?", ph: "tuempresa.com" },
  num: { t: "Número", ic: "users", bg: "linear-gradient(135deg,#0E7FC2,#1D33FD)", q: "¿Cuántas personas sois?", ph: "12" },
};
const uid = () => `q${Math.random().toString(36).slice(2, 8)}`;
export const withIds = (l: Omit<Question, "id">[]): Question[] => l.map((q) => ({ id: uid(), kind: q.kind in QK ? q.kind : "txt", text: String(q.text || ""), options: Array.isArray(q.options) ? q.options.map((o) => ({ text: String(o.text), rule: o.rule === "no" ? "no" : "si" })) : [] }));

type Set = (p: Partial<BookingLink>) => void;
type Rule = { t: string; c: string; ic: Icon };
const grip = { touchAction: "none", cursor: "grab", width: 32, height: 44, display: "flex", alignItems: "center", justifyContent: "center", flex: "none" } as const;

function Respuestas({ q, rules, rule, onFocus, onOptions }: { q: Question; rules: string[]; rule: (r: string) => Rule; onFocus: () => void; onOptions: (o: Question["options"]) => void }) {
  const o = q.options, sort = useOrden(o.length, (a, b) => onOptions(mover(o, a, b)));
  const up = (i: number, p: Partial<Question["options"][number]>) => onOptions(o.map((y, j) => (j === i ? { ...y, ...p } : y)));
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 12 }}>
      {o.map((x, i) => { const r = rule(x.rule); return (
        <div key={i} ref={sort.ref(i)} className="rz-sub rz-ans" style={{ display: "flex", alignItems: "center", gap: 8, padding: "5px 4px", flexWrap: "wrap", ...sort.style(i) }}>
          <button type="button" className="rz-bare rz-mu rz-grip" style={grip} aria-label={`Mover la respuesta ${i + 1}: arrastra o usa las flechas`} {...sort.handle(i)}><Ic n="grip" s={17} w={2.8} /></button>
          <input className="rz-bare" aria-label={`Respuesta ${i + 1}`} placeholder="Escribe la respuesta" value={x.text} maxLength={90} onFocus={onFocus} onChange={(e) => up(i, { text: e.target.value })} style={{ flex: "1 1 130px", fontSize: 15, minHeight: 38 }} />
          <span className="rz-rulebox" style={{ position: "relative", display: "inline-flex", marginLeft: "auto" }}><span className={`rz-rule ${r.c}`}><Ic n={r.ic} s={13} w={3} />{r.t}<Ic n="down" s={12} w={2.6} /></span>
            <select aria-label={`Qué pasa con «${x.text}»`} value={x.rule} onChange={(e) => up(i, { rule: e.target.value })} style={{ position: "absolute", inset: 0, opacity: 0, width: "100%", cursor: "pointer" }}>{rules.map((v) => <option key={v} value={v}>{rule(v).t}</option>)}</select></span>
          <button type="button" className="rz-icb s" aria-label={`Quitar la respuesta ${i + 1}`} disabled={o.length < 3} onClick={() => onOptions(o.filter((_, j) => j !== i))}><Ic n="x" s={14} /></button>
        </div>
      ); })}
      <span className="sr-only" aria-live="polite">{sort.said}</span>
      {o.length < 10 && <button type="button" className="li-add" style={{ alignSelf: "flex-start", minHeight: 40 }} onClick={() => onOptions([...o, { text: "", rule: "si" }])}><Ic n="plus" s={14} w={2.4} />Respuesta</button>}
    </div>
  );
}

export function Preguntas({ l, set, by, api }: { l: BookingLink; set: Set; by: Map<string, MemberInfo>; api: AdminApi }) {
  const [open, setOpen] = useState<string | null>(l.questions[0]?.id || null), [ai, setAi] = useState(false);
  const qs = l.questions, sort = useOrden(qs.length, (a, b) => { setOpen(qs[a].id); set({ questions: mover(qs, a, b) }); });
  const upd = (id: string, p: Partial<Question>) => set({ questions: qs.map((q) => (q.id === id ? { ...q, ...p } : q)) });
  const rules = ["si", "no", ...(isShared(l.type) ? l.members.map((m) => `m:${m}`) : [])];
  const rule = (r: string): Rule => (r === "no" ? { t: "No encaja", c: "rz-c-no", ic: "x" } : r.startsWith("m:") ? { t: `Va con ${by.get(r.slice(2))?.name.split(" ")[0] || "…"}`, c: "rz-c-blue", ic: "next" } : { t: "Puede reservar", c: "rz-c-ok", ic: "check" });
  const decides = (q: Question) => q.options.some((o) => o.rule !== "si"), hasNo = qs.some((q) => q.options.some((o) => o.rule === "no")), force = qs.some((q) => q.options.some((o) => o.rule.startsWith("m:")));
  const write = async () => {
    setAi(true);
    try { const q = withIds(await api.aiQuestions(l.title, l.description)); set({ questions: [...qs, ...q].slice(0, 10) }); setOpen(q[0]?.id || null); } catch (e) { toast.error(errText(e)); } finally { setAi(false); }
  };
  const extra: [string, string, boolean, (v: boolean) => void][] = [
    ...(l.type === "grupo" ? [] : [["Añadir invitados", "Pone más emails y a todos les llega la invitación", l.ask_guests, (ask_guests) => set({ ask_guests })] as [string, string, boolean, (v: boolean) => void]]),
    ["Empresa", "Opcional para quien reserva", l.ask_company, (ask_company) => set({ ask_company })],
    ["¿Algo que debamos saber?", "Un hueco para escribirte, opcional", l.ask_notes, (ask_notes) => set({ ask_notes })],
  ];
  return (
    <>
      <h2 className="rz-h2">Sus datos</h2>
      <div className="rz-card" style={{ marginTop: 12, borderRadius: 18, padding: "14px 16px 6px" }}>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", paddingBottom: 12 }}>
          {["Nombre", "Apellidos", "Email", ...(l.place === "tel" ? ["Teléfono"] : [])].map((t) => <span key={t} className="ag-chip rz-c-ok" style={{ fontSize: 14, padding: "6px 12px" }}><Ic n="check" s={13} w={3} />{t}</span>)}
          <span className="rz-mu" style={{ fontSize: 13.5 }}>Se piden siempre</span>
        </div>
        {extra.map(([t, s, on, f]) => <div key={t} className="rz-line" style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 56, padding: "8px 0" }}><span style={{ flex: 1, minWidth: 0 }}><b style={{ display: "block", fontSize: 15, fontWeight: 600 }}>{t}</b><span className="rz-mu" style={{ fontSize: 13.5 }}>{s}</span></span><Sw on={on} label={t} onChange={f} /></div>)}
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginTop: 28 }}><h2 className="rz-h2">Tus preguntas</h2><button type="button" className="li-add" disabled={ai || qs.length > 7} onClick={() => void write()} style={{ marginLeft: "auto", minHeight: 42 }}>{ai ? <Spin /> : <img src={FUNNY} alt="" style={{ width: 22, height: 22, borderRadius: 6 }} />}{ai ? "Funny está escribiendo…" : "Que las escriba Funny"}</button></div>
      {qs.length > 0 && <div className="ag-seg" style={{ marginTop: 14 }}>
        {([["antes", "Antes de ver las horas"], ["despues", "Junto a sus datos"]] as const).map(([k, t]) => { const on = (force ? "antes" : l.when) === k; return <button key={k} type="button" aria-pressed={on} disabled={force && k === "despues"} className={on ? "on" : ""} style={{ minHeight: 44 }} onClick={() => set({ when: k })}>{t}</button>; })}
      </div>}
      {!qs.length && <p className="rz-mu" style={{ fontSize: 15, marginTop: 12, lineHeight: 1.5 }}>Sin preguntas, reserva cualquiera que tenga el enlace.</p>}
      <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 14 }}>
        {qs.map((q, i) => (
          <div key={q.id} ref={sort.ref(i)} data-pregunta={q.id} className={`rz-q${q.id === open ? " on" : ""}`} style={sort.style(i)}>
            <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
              <button type="button" className="rz-bare rz-mu rz-grip" style={{ ...grip, marginLeft: -8 }} aria-label={`Mover la pregunta ${i + 1}: arrastra o usa las flechas`} disabled={qs.length < 2} {...sort.handle(i)}><Ic n="grip" s={20} w={2.8} /></button>
              <span className="rz-hide-m" style={{ width: 38, height: 38, borderRadius: 12, background: QK[q.kind].bg, color: "#FFFFFF", display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}><Ic n={QK[q.kind].ic} s={18} w={2.1} /></span>
              <textarea className="rz-bare rz-qt" rows={1} aria-label={`Pregunta ${i + 1}`} placeholder="Escribe tu pregunta" value={q.text} maxLength={160} onFocus={() => setOpen(q.id)} onChange={(e) => upd(q.id, { text: e.target.value.replace(/\n/g, " ") })} style={{ flex: 1, minWidth: 0, fontSize: 16, fontWeight: 700 }} />
              <span className="rz-hide-m rz-mu" style={{ fontSize: 13, whiteSpace: "nowrap" }}>{QK[q.kind].t}</span>
              <button type="button" className="rz-icb s" aria-label={`Quitar la pregunta ${i + 1}`} onClick={() => set({ questions: qs.filter((x) => x.id !== q.id) })}><Ic n="trash" s={17} /></button>
            </div>
            {q.kind === "opt" && <Respuestas q={q} rules={rules} rule={rule} onFocus={() => setOpen(q.id)} onOptions={(options) => upd(q.id, { options, ...(options.some((o) => o.rule !== "si") ? { optional: undefined } : {}) })} />}
            <div className="rz-line" style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 12, paddingTop: 8, flexWrap: "wrap" }}>
              <button type="button" className="rz-icb s" aria-label={`Subir la pregunta ${i + 1}`} disabled={i === 0} onClick={() => sort.move(i, i - 1)}><span style={{ transform: "rotate(180deg)", display: "flex" }}><Ic n="down" s={18} /></span></button>
              <button type="button" className="rz-icb s" aria-label={`Bajar la pregunta ${i + 1}`} disabled={i === qs.length - 1} onClick={() => sort.move(i, i + 1)}><Ic n="down" s={18} /></button>
              <span style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 10, fontSize: 14, fontWeight: 600 }}>{decides(q) ? <span className="rz-mu" style={{ fontWeight: 500 }}>Obligatoria, porque decide quién reserva</span> : <>Obligatoria<Sw on={!q.optional} label={`Pregunta ${i + 1} obligatoria`} onChange={(v) => upd(q.id, { optional: v ? undefined : true })} /></>}</span>
            </div>
          </div>
        ))}
      </div>
      <span className="sr-only" aria-live="polite">{sort.said}</span>
      {qs.length < 10 && <div style={{ display: "flex", gap: 8, marginTop: 12, flexWrap: "wrap" }}>{(Object.keys(QK) as QKind[]).map((k) => <button key={k} type="button" className="li-add" style={{ minHeight: 44 }} onClick={() => { const id = uid(); set({ questions: [...qs, { id, kind: k, text: QK[k].q, options: k === "opt" ? [{ text: "", rule: "si" }, { text: "", rule: "si" }] : [] }] }); setOpen(id); }}><span className="rz-blue" style={{ display: "flex" }}><Ic n="plus" s={14} w={2.6} /></span>{QK[k].t}</button>)}</div>}
      {hasNo && <>
        <h2 className="rz-h2" style={{ marginTop: 26 }}>Si alguien no encaja</h2>
        <div className="rz-grid" style={{ gridTemplateColumns: "repeat(auto-fit,minmax(min(190px,100%),1fr))", marginTop: 12 }}>
          {([["gracias", "Darle las gracias", "No ve las horas, con un mensaje amable"], ["web", "Llevarle a otra web", "A un vídeo, una guía o tu tienda"], ["yo", "Lo decides tú", "Te avisamos y lo aceptas o no"]] as const).map(([k, t, s]) => <Pill key={k} on={l.nofit === k} className="rz-col2" style={{ gap: 3 }} onClick={() => set({ nofit: k })}><b style={{ fontSize: 15.5 }}>{t}</b><span className="rz-mu" style={{ fontSize: 13.5, lineHeight: 1.35 }}>{s}</span></Pill>)}
        </div>
        {l.nofit === "gracias" && <label style={{ display: "block", marginTop: 12 }}><span className="rz-lb">Lo que lee</span><textarea className="rz-in1" rows={2} maxLength={400} value={l.nofit_text || ""} placeholder="Gracias por contarnos. Ahora mismo no somos lo que necesitas, pero guardamos tus respuestas por si cambia." onChange={(e) => set({ nofit_text: e.target.value })} style={{ lineHeight: 1.5, resize: "vertical" }} /></label>}
        {l.nofit === "web" && <label style={{ display: "block", marginTop: 12 }}><span className="rz-lb">Web a la que va</span><input className="rz-in1" inputMode="url" value={l.nofit_url || ""} placeholder="https://tuempresa.com/guia" onChange={(e) => set({ nofit_url: e.target.value })} /></label>}
      </>}
    </>
  );
}

/** Lo que verá quien reserva: sus datos y las preguntas, en el mismo orden. */
export function PreguntasVista({ l }: { l: BookingLink }) {
  const box = { marginTop: 7, fontSize: 14.5, padding: "10px 12px" } as const, must = <span className="rz-bad"> *</span>;
  const f = (t: string, m = false) => <div style={{ minWidth: 0 }}><b style={{ fontSize: 14 }}>{t}{m && must}</b><div className="rz-in1" style={{ ...box, height: 40 }} /></div>;
  const own = l.questions.map((q) => <div key={q.id}><b style={{ fontSize: 15 }}>{q.text || "…"}{!q.optional && must}</b>{q.kind === "opt" ? <div style={{ display: "flex", flexDirection: "column", gap: 7, marginTop: 9 }}>{q.options.map((o, i) => <span key={i} className="pb-radio" style={{ cursor: "default", minHeight: 42, padding: "8px 13px", fontSize: 14.5 }}><i />{o.text || "…"}</span>)}</div> : <div className="rz-in1 rz-mu" style={box}>{QK[q.kind].ph}</div>}</div>);
  const data = <div key="datos" style={{ display: "grid", gap: 14 }}>
    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>{f("Nombre", true)}{f("Apellidos", true)}</div>{f("Email", true)}
    {l.ask_guests && l.type !== "grupo" && <span><span className="pb-add" style={{ minHeight: 38, fontSize: 14, cursor: "default" }}><Ic n="plus" s={15} w={2.4} />Añadir invitados</span></span>}
    {l.ask_company && f("Empresa")}{l.place === "tel" && f("Teléfono", true)}{l.ask_notes && f("¿Algo que debamos saber?")}
  </div>;
  const cut = <div key="corte" className="rz-mu" style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 13, fontWeight: 600 }}><span className="rz-line" style={{ flex: 1 }} />Elige la hora y sigue<span className="rz-line" style={{ flex: 1 }} /></div>;
  return <div className="rz-line" style={{ display: "flex", flexDirection: "column", gap: 18, marginTop: 16, paddingTop: 16 }}>{l.when === "antes" ? [...own, ...(own.length ? [cut] : []), data] : [data, ...own]}</div>;
}
