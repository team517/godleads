/* Paso «Seguimiento»: la lista de lo que sale solo y el editor de cada correo (cuándo, qué dice y su botón). */
import { TintaFunny } from "@/components/funny-escribe/FunnyEscribe";
import { Fragment, useId, useRef, useState } from "react";
import { toast } from "sonner";
import type { AdminApi, Face } from "@/lib/booking-api";
import type { Lang } from "../../../supabase/functions/_shared/booking";
import type { BookingLink } from "../../../supabase/functions/_shared/booking-links";
import { accent } from "../../../supabase/functions/_shared/booking-look";
import { askConfirm, BTNS, calMail, DAY_MIN, defaultText, fillStep, LINK_TEXT, LINK_VARS, MAX_MINS, MAX_STEPS, MIN_MINS, needEnglish, newStep, sortSteps, stepIssue, stepText, timeText, VARS, whenText, type Btn, type Follow, type FollowStep, type Vars, type When } from "../../../supabase/functions/_shared/booking-follow";
import type { Icon } from "./icons";
import { errText, FaceImg, FUNNY, GCAL, GMAIL, Ic, Spin, Sw } from "./ui";

const GR: { k: "conf" | When; t: string; ic: Icon; bg: string; add?: string }[] = [
  { k: "conf", t: "Al reservar", ic: "cal", bg: "#1D33FD" }, { k: "antes", t: "Antes", ic: "bell", bg: "#4A27FD", add: "Añadir recordatorio" },
  { k: "despues", t: "Después, si vino", ic: "star", bg: "#6A1BFD", add: "Añadir correo" }, { k: "novino", t: "Si no aparece", ic: "turn", bg: "#A21CC4", add: "Añadir correo" },
];
const QUICK: Record<When, number[]> = { antes: [15, 30, 60, DAY_MIN, 2 * DAY_MIN, 3 * DAY_MIN], despues: [60, DAY_MIN, 3 * DAY_MIN, 7 * DAY_MIN], novino: [15, 60, DAY_MIN, 3 * DAY_MIN] };
const BTN: Record<Btn, string> = { no: "Sin botón", confirmar: "Confirmar que viene", entrar: "Entrar en la videollamada", cita: "Ver o cambiar la reunión", reservar: "Reservar otra hora" };
export const activeSteps = (f: Follow) => 1 + [f.conf, f.crm, f.cal, ...f.steps].filter((s) => s.on).length;
/** El título y el momento de lo que está elegido, para la cabecera de la vista previa. */
export function stepHead(f: Follow, id: string): [string, string] {
  if (id === "inv") return ["Invitación de Google Calendar", "Al momento, a los dos"];
  if (id === "cal") return ["Que acepte en su calendario", "Solo si no ha pulsado «Sí»"];
  if (id === "crm") return ["Ficha en el CRM", "Pasa a «Reunión agendada»"];
  const s = f.steps.find((x) => x.id === id);
  if (!s) return ["Email de confirmación", "Al momento"];
  return [s.when === "antes" ? "Recordatorio" : s.when === "despues" ? "Correo de después" : "Correo si no vino", s.when === "novino" ? `${timeText(s.mins)} después de marcar que no vino` : whenText(s)];
}
/** Cambia el seguimiento: con una función, sobre lo que haya en ese momento. */
export type SetFollow = (f: Follow | ((now: Follow) => Follow)) => void;
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function Pasos({ l, sel, onSel, set, demo }: { l: BookingLink; sel: string; onSel: (id: string) => void; set: SetFollow; demo: Vars }) {
  const f = l.follow;
  // En el móvil el editor queda debajo de la lista: se baja hasta él.
  const show = (id: string) => { onSel(id); setTimeout(() => { const el = document.getElementById("rz-paso"); if (el && el.getBoundingClientRect().top > window.innerHeight * .7) el.scrollIntoView({ behavior: "smooth", block: "start" }); }, 60); };
  const flip = (id: string, on: boolean) => { onSel(id); set(id === "conf" ? { ...f, conf: { ...f.conf, on } } : id === "crm" ? { ...f, crm: { on } } : id === "cal" ? { ...f, cal: { on } } : { ...f, steps: f.steps.map((s) => (s.id === id ? { ...s, on } : s)) }); };
  const add = (w: When) => { const s = newStep(f, w); set({ ...f, steps: sortSteps([...f.steps, s]) }); show(s.id); };
  const drop = (s: FollowStep) => {
    if (sel === s.id) onSel("conf");
    set({ ...f, steps: f.steps.filter((x) => x.id !== s.id) });
    toast(`Quitado: ${whenText(s)}`, { action: { label: "Deshacer", onClick: () => { set((c) => (c.steps.some((x) => x.id === s.id) ? c : { ...c, steps: sortSteps([...c.steps, s]) })); onSel(s.id); } } });
  };
  const row = (id: string, t: string, w: string, on: boolean, s?: FollowStep) => {
    const bad = on && id !== "inv" && id !== "crm" && id !== "cal" && stepIssue(f, id);
    return (
      <div key={id} className={`rz-fu${id === sel ? " on" : ""}`} style={{ padding: "0 14px 0 0", gap: 6 }}>
        <button type="button" className="rz-bare" aria-pressed={id === sel} onClick={() => show(id)} style={{ flex: 1, minWidth: 0, display: "flex", alignItems: "center", gap: 13, padding: "12px 0 12px 14px", opacity: on ? 1 : .6 }}>
          <span className="rz-c-blue" style={{ width: 36, height: 36, borderRadius: 11, display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}>{id === "crm" ? <Ic n="users" s={18} /> : <img src={id === "inv" ? GCAL : GMAIL} alt="" style={{ width: 20, height: 20, objectFit: "contain" }} />}</span>
          <span style={{ flex: 1, minWidth: 0 }}><b style={{ display: "block", fontSize: 15 }}>{t}</b><span className={bad ? "rz-bad" : "rz-mu"} style={{ display: "block", fontSize: 13.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{bad ? bad.text : w}</span></span>
        </button>
        {s && <button type="button" className="rz-icb s" aria-label={`Quitar: ${t}`} onClick={() => drop(s)}><Ic n="trash" s={16} /></button>}
        {id === "inv" ? <span className="ag-chip rz-c-ok">Siempre</span> : <Sw on={on} label={`Activar: ${t}`} onChange={(v) => flip(id, v)} />}
      </div>
    );
  };
  return (
    <>{GR.map(({ k, t, ic, bg, add: more }) => { const mine = k === "conf" ? [] : f.steps.filter((s) => s.when === k); return (
      <section key={k} aria-label={t} style={{ display: "flex", gap: 16, marginTop: 16 }}>
        <div style={{ width: 34, flex: "none", display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}><span style={{ width: 34, height: 34, borderRadius: "50%", background: bg, color: "#FFFFFF", display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}><Ic n={ic} w={2.3} /></span><span style={{ flex: 1, borderLeft: "2px dashed #B9B2EE" }} /></div>
        <div style={{ flex: 1, minWidth: 0 }}><div style={{ fontSize: 15.5, fontWeight: 700, lineHeight: "34px" }}>{t}</div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 6 }}>
            {k === "conf" ? <>{row("inv", ...stepHead(f, "inv"), true)}{row("conf", ...stepHead(f, "conf"), f.conf.on)}{row("cal", ...stepHead(f, "cal"), f.cal.on)}{row("crm", ...stepHead(f, "crm"), f.crm.on)}</>
              : mine.map((s) => row(s.id, cap(whenText(s)), `${s.quiet ? "Si no contesta · " : ""}${fillStep(stepText(f, s.id, "es").subject, demo)}`, s.on, s))}
            {k !== "conf" && more && mine.length < MAX_STEPS && <button type="button" className="li-add" style={{ alignSelf: "flex-start", minHeight: 44 }} onClick={() => add(k)}><span className="rz-blue" style={{ display: "flex" }}><Ic n="plus" s={14} w={2.6} /></span>{more}</button>}
          </div></div>
      </section>
    ); })}</>
  );
}

/** Funny escribe la secuencia entera, en los dos idiomas. Se puede pedir a medida o dejarlo en blanco. */
export function FunnySecuencia({ l, api, set, onSel }: { l: BookingLink; api: Pick<AdminApi, "aiFollow">; set: SetFollow; onSel: (id: string) => void }) {
  const [text, setText] = useState(""), [busy, setBusy] = useState(false);
  const go = async () => {
    if (busy) return;
    const was = l.follow; setBusy(true);
    try {
      const f = await api.aiFollow(l, text.trim());
      // Solo los apartados que ha escrito; lo demás se queda como esté ahora.
      const old = new Set(was.steps.map((s) => s.id)), fresh = f.steps.filter((s) => !old.has(s.id)), conf = JSON.stringify(f.conf) !== JSON.stringify(was.conf);
      const put = (steps: FollowStep[], c: Follow["conf"]) => (x: Follow): Follow => ({ ...x, conf: conf ? c : x.conf, steps: sortSteps([...x.steps.filter((s) => !fresh.some((n) => n.when === s.when)), ...steps]) });
      set(put(fresh, f.conf)); onSel(fresh[0]?.id || "conf"); setText("");
      toast.success(needEnglish(f).length ? "Secuencia lista" : "Secuencia lista, en español y en inglés", { description: "Revísala y cambia lo que quieras.", action: { label: "Deshacer", onClick: () => { set(put(was.steps.filter((s) => fresh.some((n) => n.when === s.when)), was.conf)); onSel("conf"); } } });
    } catch (e) { toast.error(errText(e)); } finally { setBusy(false); }
  };
  return (
    <form className="rz-grad rz-funny" style={{ marginTop: 14 }} onSubmit={(e) => { e.preventDefault(); void go(); }}>
      <div className="rz-in2">
        <img src={FUNNY} alt="" style={{ width: 34, height: 34, borderRadius: 10 }} />
        <input className="rz-bare" aria-label="Cómo quieres la secuencia" maxLength={500} disabled={busy} value={text} onChange={(e) => setText(e.target.value)} placeholder="Opcional: «3 días y 1 hora antes»" style={{ flex: "1 1 200px", fontSize: 15, minHeight: 40 }} />
        <button type="submit" className="ag-btn" disabled={busy} style={{ minHeight: 44 }}>{busy ? <Spin /> : <Ic n="spark" />}{busy ? "Funny está escribiendo…" : "Que la escriba Funny"}</button>
        {busy && <div style={{ flex: "1 1 100%", paddingLeft: 4 }}><TintaFunny /></div>}
      </div>
    </form>
  );
}

const UNITS = [["minutos", 1], ["horas", 60], ["días", DAY_MIN]] as const;
const unitOf = (m: number) => (m % DAY_MIN === 0 ? DAY_MIN : m % 60 === 0 ? 60 : 1);
function Cuando({ s, bad, onMins }: { s: FollowStep; bad: string; onMins: (m: number) => void }) {
  const [unit, setUnit] = useState<number>(unitOf(s.mins)), [txt, setTxt] = useState<string | null>(null), id = useId();
  const fits = (m: number) => Number.isFinite(m) && m >= MIN_MINS && m <= MAX_MINS, u = s.mins % unit ? unitOf(s.mins) : unit;
  const wrong = txt !== null && !fits(Number(txt) * u) ? "Entre 10 minutos y 30 días." : bad;
  return (
    <div role="group" aria-labelledby={id}>
      <span className="rz-lb" id={id}>Cuándo sale</span>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>{QUICK[s.when].map((m) => <button key={m} type="button" className={`rz-when${s.mins === m ? " on" : ""}`} aria-pressed={s.mins === m} onClick={() => { setTxt(null); setUnit(unitOf(m)); onMins(m); }}>{timeText(m)}</button>)}</div>
      <div style={{ display: "flex", gap: 8, alignItems: "center", marginTop: 10, flexWrap: "wrap" }}>
        <input className={`rz-in1${wrong ? " rz-inv" : ""}`} inputMode="numeric" aria-label="Cantidad" aria-invalid={!!wrong} value={txt ?? String(s.mins / u)} onFocus={(e) => e.target.select()} onBlur={() => setTxt(null)} style={{ width: 76, textAlign: "center", fontWeight: 600 }}
          onChange={(e) => { const v = e.target.value.replace(/\D/g, "").slice(0, 5); setTxt(v); if (v && fits(Number(v) * u)) { setUnit(u); onMins(Number(v) * u); } }} />
        <select className="rz-sel" aria-label="Unidad" value={u} onChange={(e) => { const n = Number(e.target.value); setTxt(null); setUnit(n); onMins(Math.min(MAX_MINS, Math.max(n === 1 ? MIN_MINS : n, (s.mins / u) * n))); }}>{UNITS.map(([t, n]) => <option key={n} value={n}>{t}</option>)}</select>
        <span className="rz-t2" style={{ fontSize: 14.5 }}>{s.when === "antes" ? "antes de empezar" : s.when === "despues" ? "después de acabar" : "después de marcar que no vino"}</span>
      </div>
      {wrong && <p className="rz-err" role="alert" style={{ marginTop: 8, fontSize: 14 }}>{wrong}</p>}
    </div>
  );
}

/** Un campo de texto con su botón de variables. Se escribe normal; la variable entra donde esté el cursor. */
const MARK = "\u0001";
/** El mensaje como se verá: los enlaces, con sus palabras. */
const Rico = ({ t }: { t: string }) => <>{t.split(MARK).map((x, i) => (i % 2 ? <span key={i} className="rz-blue" style={{ fontWeight: 600, textDecoration: "underline" }}>{x}</span> : <Fragment key={i}>{x}</Fragment>))}</>;
function Campo({ label, value, max, area, bad, vars, demo, onChange }: { label: string; value: string; max: number; area?: boolean; bad: string; vars: typeof VARS; demo: Vars; onChange: (v: string) => void }) {
  const [open, setOpen] = useState(false), box = useRef<HTMLInputElement & HTMLTextAreaElement>(null), touched = useRef(false), btn = useRef<HTMLButtonElement>(null), id = useId();
  const put = (v: string) => {
    const el = box.current!, a = touched.current ? el.selectionStart ?? value.length : value.length, z = touched.current ? el.selectionEnd ?? a : a;
    const t = `${a > 0 && /[\p{L}\p{N},.;:!?}]/u.test(value[a - 1]) ? " " : ""}${v}${/[\p{L}\p{N}{]/u.test(value[z] || "") ? " " : ""}`;
    setOpen(false); touched.current = true;
    if (value.length - (z - a) + t.length > max) return;
    el.focus(); el.setSelectionRange(a, z);
    // Así Ctrl+Z deshace también la variable. Donde no se puede, se pone a mano.
    if (document.execCommand?.("insertText", false, t)) return;
    onChange(value.slice(0, a) + t + value.slice(z)); requestAnimationFrame(() => el.setSelectionRange(a + t.length, a + t.length));
  };
  const p = { id, ref: box, className: `rz-in1${bad ? " rz-inv" : ""}`, value, maxLength: max, "aria-invalid": !!bad, "aria-describedby": bad ? `${id}-e` : undefined, onFocus: () => { touched.current = true; }, onChange: (e: { target: { value: string } }) => onChange(e.target.value) };
  return (
    <div style={{ marginTop: 16 }} onKeyDown={(e) => { if (e.key === "Escape" && open) { e.stopPropagation(); setOpen(false); btn.current?.focus(); } }}>
      <div style={{ display: "flex", alignItems: "center", marginBottom: 6 }}><label htmlFor={id} className="rz-lb" style={{ margin: 0 }}>{label}</label>
        <button ref={btn} type="button" className="li-var" aria-expanded={open} aria-label={`Variables para ${label.toLowerCase()}`} onMouseDown={(e) => e.preventDefault()} onClick={() => setOpen(!open)} style={{ marginLeft: "auto", minHeight: 34, display: "inline-flex", alignItems: "center", gap: 5, borderStyle: "solid", padding: "4px 11px" }}><Ic n={open ? "x" : "plus"} s={13} w={2.8} />Variable</button></div>
      {open && <div className="rz-vars rz-in" role="group" aria-label="Elige una variable">{vars.map((x) => <button key={x.v} type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => put(x.v)}><b>{x.t}</b><span>{fillStep(x.v, demo)}</span></button>)}</div>}
      {area ? <textarea {...p} rows={7} style={{ fontSize: 15, lineHeight: 1.5, resize: "vertical" }} /> : <input {...p} />}
      {bad && <p id={`${id}-e`} className="rz-err" style={{ marginTop: 6, fontSize: 14 }}>{bad}</p>}
    </div>
  );
}

/** El correo que pide aceptar en el calendario: lo escribimos nosotros, porque las indicaciones tienen que ser exactas. */
export function AvisoCalendario({ l, demo, host }: { l: BookingLink; demo: Vars; host: Face }) {
  const [lang, setLang] = useState<Lang>("es"), t = calMail("aqui", lang), v = { ...demo, lang };
  return (
    <>
      <div className="rz-lineb" style={{ padding: "10px 18px" }}><span className="ag-seg" role="group" aria-label="Idioma del correo" style={{ display: "inline-flex", flexWrap: "nowrap" }}>{(["es", "en"] as const).map((x) => <button key={x} type="button" aria-pressed={lang === x} className={lang === x ? "on" : ""} style={{ minHeight: 38 }} onClick={() => setLang(x)}>{x === "es" ? "Español" : "Inglés"}</button>)}</span></div>
      <div id="rz-paso" style={{ padding: 18, scrollMarginTop: 190 }}><div style={{ display: "flex", alignItems: "center", gap: 11 }}><FaceImg f={host} size={42} /><span><b style={{ display: "block", fontSize: 14.5 }}>{host.name}</b><span className="rz-mu" style={{ fontSize: 13 }}>para Álvaro (ejemplo)</span></span></div>
        <div style={{ fontSize: 17, fontWeight: 700, marginTop: 14 }}>{fillStep(t.subject, v)}</div>
        <div className="rz-t3" style={{ fontSize: 15, lineHeight: 1.6, whiteSpace: "pre-line", marginTop: 8 }}>{fillStep(t.body, v)}</div>
        <span style={{ display: "inline-flex", background: "#0B7A45", color: "#FFFFFF", borderRadius: 11, padding: "11px 16px", fontSize: 14.5, fontWeight: 700, marginTop: 14 }}>{t.cta}</span></div>
      <div className="rz-line rz-sub" style={{ padding: "16px 18px 18px", borderRadius: 0 }}><p className="rz-t2" style={{ fontSize: 14.5, lineHeight: 1.5 }}>Google no deja que nadie conteste por el invitado, así que se lo pedimos con las indicaciones. Sale una sola vez: una hora después de confirmar o, si no ha hecho nada, cuatro horas después de reservar. De noche no, y tampoco si un recordatorio se lo acaba de pedir{l.follow.cal.on ? "" : ". Ahora está apagado"}.</p></div>
    </>
  );
}

export function PasoCorreo({ l, id, set, demo: base, host, api }: { l: BookingLink; id: string; set: SetFollow; demo: Vars; host: Face; api: Pick<AdminApi, "aiEnglish"> }) {
  const f = l.follow, s = f.steps.find((x) => x.id === id), own = id === "conf" ? f.conf : s!, issue = stepIssue(f, id), c = accent(l.color), g = s?.when || "conf";
  const [lang, setLang] = useState<Lang>(issue?.lang || "es"), [busy, setBusy] = useState(false), en = lang === "en";
  const T = stepText(f, id, lang), asks = T.btn === "confirmar", first = f.steps.find((x) => x.on && x.when === "antes")?.id === id, A = askConfirm(T, "no", first), link = (t: string) => `${MARK}${t}${MARK}`;
  const demo: Vars = { ...base, lang: T.lang, change: LINK_TEXT[T.lang].change, book: LINK_TEXT[T.lang].book }, seen: Vars = { ...demo, change: link(demo.change!), book: link(demo.book!), link: base.link ? link(base.link.replace(/^https?:\/\//, "")) : null };
  const up = (p: Partial<FollowStep>) => set(id === "conf" ? { ...f, conf: { ...f.conf, ...p } } : { ...f, steps: sortSteps(f.steps.map((x) => (x.id === id ? { ...x, ...p } : x))) });
  const bad = (k: string) => (issue?.field === k && (k === "mins" || issue.lang === lang) ? issue.text.replace(/^En inglés: (.)/, (_, x: string) => x.toUpperCase()) : ""), d = defaultText(s || null, lang);
  // Igual que el de fábrica = sin tocar. Vacío = vacío: no vuelve a salir solo.
  // Si cambia el español, la traducción que hizo Funny ya no vale: se vuelve a hacer. La escrita a mano se respeta.
  const write = (k: "subject" | "body", v: string) => {
    if (en) return up({ en: { subject: own.en?.subject ?? (own.subject === null ? null : T.subject), body: own.en?.body ?? (own.body === null ? null : T.body), [k]: v === d[k] && own[k] === null ? null : v } });
    up({ [k]: v === d[k] ? null : v, ...(own.en?.auto ? { en: undefined } : {}) });
  };
  const waiting = en && !own.en && (own.subject !== null || own.body !== null);
  const translate = async () => {
    setBusy(true);
    try {
      const pick = (x: Follow) => (id === "conf" ? x.conf : x.steps.find((y) => y.id === id)), r = pick(await api.aiEnglish({ ...f, conf: { ...f.conf, on: id === "conf" }, steps: f.steps.map((x) => ({ ...x, on: x.id === id })) }));
      // Si ha cambiado el español mientras tanto, esa traducción ya no sirve.
      set((x) => { const t = pick(x); return !t || t.subject !== own.subject || t.body !== own.body ? x : id === "conf" ? { ...x, conf: { ...x.conf, en: r?.en } } : { ...x, steps: x.steps.map((y) => (y.id === id ? { ...y, en: r?.en } : y)) }; });
    } catch (e) { toast.error(errText(e)); } finally { setBusy(false); }
  };
  const mine = own.subject !== null || own.body !== null || !!own.en, meet = l.place === "meet", vars = VARS.filter((v) => (meet || v.v !== "{enlace}") && v.v !== (g === "conf" || g === "antes" ? "{reservar}" : "{cambiar}"));
  return (
    <>
      <div className="rz-lineb" style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", padding: "10px 18px" }}>
        <span className="ag-seg" role="group" aria-label="Idioma del correo" style={{ flexWrap: "nowrap" }}>{(["es", "en"] as const).map((x) => <button key={x} type="button" aria-pressed={lang === x} className={lang === x ? "on" : ""} style={{ minHeight: 38 }} onClick={() => setLang(x)}>{x === "es" ? "Español" : "Inglés"}</button>)}</span>
        <span className="rz-mu" style={{ fontSize: 13, flex: "1 1 130px", lineHeight: 1.35 }}>Cada uno lo recibe en su idioma</span>
      </div>
      <div id="rz-paso" style={{ padding: 18, scrollMarginTop: 190 }}><div style={{ display: "flex", alignItems: "center", gap: 11 }}><FaceImg f={host} size={42} /><span style={{ minWidth: 0 }}><b style={{ display: "block", fontSize: 14.5 }}>{host.name}</b><span className="rz-mu" style={{ fontSize: 13 }}>para Álvaro (ejemplo)</span></span></div>
        <div style={{ fontSize: 17, fontWeight: 700, marginTop: 14, overflowWrap: "anywhere" }}>{fillStep(T.subject.trim() && A.subject, demo) || <span className="rz-mu">Sin asunto</span>}</div>
        <div className="rz-t3" style={{ fontSize: 15, lineHeight: 1.6, whiteSpace: "pre-line", marginTop: 8, overflowWrap: "anywhere" }}>{fillStep(T.body, seen) ? <Rico t={fillStep(A.body, seen)} /> : <span className="rz-mu">Aquí verás tu mensaje</span>}</div>
        {T.cta && (T.btn !== "entrar" || meet) && <span style={{ display: "inline-flex", background: asks ? "#0B7A45" : c.bg, color: asks ? "#FFFFFF" : c.on, borderRadius: 11, padding: "11px 16px", fontSize: 14.5, fontWeight: 700, marginTop: 14 }}>{T.cta}</span>}</div>
      <div className="rz-line rz-sub" style={{ padding: "16px 18px 18px", borderRadius: 0 }}>
        {s && <Cuando s={s} bad={bad("mins")} onMins={(mins) => up({ mins })} />}
        {waiting ? <div className="rz-note" style={{ display: "block", marginTop: s ? 16 : 0 }}>
          <p style={{ fontSize: 14.5, lineHeight: 1.45 }}>Al guardar, Funny traduce tu texto al inglés.</p>
          <button type="button" className="li-add" disabled={busy} style={{ marginTop: 10, minHeight: 42 }} onClick={() => void translate()}>{busy ? <Spin /> : <img src={FUNNY} alt="" style={{ width: 22, height: 22, borderRadius: 6 }} />}{busy ? "Traduciendo…" : "Traducir ahora"}</button>
        </div> : <>
        <Campo key={`a-${lang}`} label="Asunto" value={T.subject} max={160} bad={bad("subject")} vars={vars.filter((v) => !LINK_VARS.includes(v.v))} demo={demo} onChange={(v) => write("subject", v)} />
        <Campo key={`m-${lang}`} label="Mensaje" area value={T.body} max={3000} bad={bad("body")} vars={vars} demo={demo} onChange={(v) => write("body", v)} /></>}
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 14, flexWrap: "wrap" }}><label htmlFor="rz-btn" style={{ fontSize: 14, fontWeight: 600 }}>Botón</label>
          <select id="rz-btn" className="rz-sel" value={T.btn} onChange={(e) => up({ btn: e.target.value as Btn })} style={{ flex: "1 1 180px" }}>{BTNS[g].filter((b) => meet || b !== "entrar" || T.btn === b).map((b) => <option key={b} value={b}>{b === "entrar" && !meet ? "Sin botón (no hay videollamada)" : BTN[b]}</option>)}</select></div>
        {asks && <p className="rz-mu" style={{ marginTop: 10, fontSize: 13.5, lineHeight: 1.45 }}>Arriba ves lo que le llega a quien aún no ha confirmado. {first && "El asunto se lo pregunta. "}A quien ya pulsó el botón solo se le recuerda que acepte en su calendario. Y a quien ya aceptó le llega tu texto tal cual.</p>}
        {s && s.when !== "antes" && <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 14, minHeight: 44 }}><span style={{ flex: 1, fontSize: 14, fontWeight: 600 }}>Solo si no ha contestado</span><Sw on={!!s.quiet} label="Solo si no ha contestado" onChange={(v) => up({ quiet: v || undefined })} /></div>}
        <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 10, flexWrap: "wrap" }}><span style={{ flex: 1 }} />
          {mine && <button type="button" className="rz-bare rz-mu" style={{ fontSize: 13.5, fontWeight: 600, minHeight: 34 }} onClick={() => up({ subject: null, body: null, en: undefined })}>Volver al texto original</button>}</div>
      </div>
    </>
  );
}
