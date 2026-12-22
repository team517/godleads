import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { BookingError, inviteApi, publicApi, type Face, type InviteApi, type NoFit, type PublicApi, type PublicBooking, type PublicInfo, type PublicQuestion } from "@/lib/booking-api";
import { SlotPicker, browserTz } from "@/components/reuniones/SlotPicker";
import { FaceImg, Faces, GCAL, Ic, MEET, names, Spin } from "@/components/reuniones/ui";
import { dayIn, differs, hourIn, tzCity, type Lang } from "../../supabase/functions/_shared/booking";
import { answers as check, type Place } from "../../supabase/functions/_shared/booking-links";

const Invitado = lazy(() => import("@/components/reuniones/Invitado"));

/* /reunion (22-12-2026): nuestra página de reservas, con el diseño «Reuniones» del canvas. Quien entra contesta
   las preguntas de filtro, ve las horas en SU zona, reserva y le llega la invitación de Google con el enlace de
   la videollamada. Otras entradas: ?cita=<código> para cambiar o cancelar (&ok=1, para confirmar que viene),
   ?equipo=<código> para que un trabajador conecte su calendario y ?web=1 dentro de otra web. Los enlaces se
   hacen en Portal › Reuniones.
   Mientras la principal no esté abierta allí, sale la agenda de Calendly de siempre: el enlace nunca se queda
   vacío. En el correo va siempre este dominio y no el de Calendly, que IONOS saca por un servidor en lista
   negra (ver supabase/functions/_shared/link-guard.ts). */

export const REUNION_CALENDLY_URL = "https://calendly.com/onepulso/funnyleads";
const CALENDLY_ORIGIN = "https://calendly.com";

/** URL del evento incrustado. `host` es el dominio de esta página (lo pide Calendly). Pura. */
export function reunionEmbedUrl(host: string): string {
  const u = new URL(REUNION_CALENDLY_URL);
  u.searchParams.set("embed_domain", host);
  u.searchParams.set("embed_type", "Inline");
  return u.toString();
}

/** Alto que pide la agenda (Calendly avisa con "calendly.page_height"), o null si no es un aviso suyo. Pura. */
export function calendlyHeight(origin: string, data: unknown): number | null {
  if (origin !== CALENDLY_ORIGIN) return null;
  const d = data as { event?: string; payload?: { height?: string | number } } | null;
  if (!d || d.event !== "calendly.page_height") return null;
  const h = parseInt(String(d.payload?.height ?? ""), 10);
  return Number.isFinite(h) && h > 0 ? Math.min(Math.max(h, 560), 2400) : null;
}

const T = {
  es: {
    doc: "Reserva una reunión · Funnyleads", loading: "Cargando la agenda…", h1: "Reserva una reunión", sub: "Elige día y hora. La invitación te llega al correo.", made: "Hecho con", step: (n: number, t: number) => `Paso ${n} de ${t}`,
    min: (n: number) => `${n} min`, place: { meet: "Google Meet", tel: "Por teléfono", sitio: "En persona" } as Record<Place, string>, q: "Cuéntanos un poco", see: "Ver horas libres", next: "Siguiente", pick: "Elige día y hora", back: "Cambiar hora", backQ: "Cambiar mis respuestas",
    who: "¿A quién le mandamos la invitación?", name: "Nombre y apellidos", email: "Email", company: "Empresa", phone: "Teléfono", notes: "¿Algo que debamos saber?", optional: "opcional", book: "Reservar", ask: "Pedir la reunión", booking: "Reservando…", ph: { txt: "Escribe aquí", tel: "+34 600 000 000", web: "tuempresa.com", num: "12", opt: "" },
    done: (n: string) => `¡Reservado, ${n}!`, doneSub: "Te hemos mandado la invitación a tu correo.", review: (n: string) => `Petición enviada, ${n}`, reviewSub: "La miramos y te escribimos para confirmarla. Aún no está reservada.", moved: "Hora cambiada", movedSub: "Te hemos mandado la invitación con la hora nueva.",
    zone: (c: string) => `Hora de ${c}`, talk: "Hablarás con", meetIn: "El enlace de la videollamada va en la invitación", join: "Entrar en la videollamada", call: "Te llamamos por teléfono", change: "Cambiar hora", cancel: "Cancelar",
    yours: "Tu reunión", sure: "¿Seguro que quieres cancelarla?", yes: "Sí, cancelar", no: "No, la mantengo", cancelled: "Reunión cancelada", cancelledSub: "Si quieres, puedes reservar otro momento.", past: "Esta reunión ya ha pasado.", again: "Reservar otra reunión", coming: "¿Vas a venir?", come: "Sí, voy", came: "Confirmado. ¡Nos vemos!",
    newTime: "Elige la nueva hora", confirmMove: "Confirmar la nueva hora", keep: "Volver sin cambiar nada", retry: "Volver a intentarlo", closed: "Este enlace está cerrado", closedSub: "Ahora mismo no se puede reservar por aquí. Pide otro enlace a quien te lo mandó.",
    thanks: "Gracias por contárnoslo", thanksSub: "Ahora mismo no somos lo que necesitas. Guardamos tus respuestas por si cambia.", web: "Esto te puede servir", webGo: "Verlo ahora",
    err: { slot_taken: "Alguien acaba de coger esa hora. Elige otra, por favor.", already: "Ya tienes esta reunión reservada con ese correo.", calendar: "Ahora mismo no podemos leer la agenda. Inténtalo en un par de minutos.", bad_answer: "Revisa esta respuesta.", bad_name: "Escribe tu nombre y apellidos.", bad_email: "Revisa el correo: ahí te llega la invitación.", bad_phone: "Escribe un teléfono de contacto.", too_many_email: "Ya tienes varias reuniones reservadas con este correo. Cancela una para reservar otra.", too_many: "Has hecho muchas reservas seguidas. Inténtalo mañana.", not_found: "No encontramos esa reunión. Comprueba que el enlace esté completo.", cancelled: "Esta reunión ya estaba cancelada.", past: "Esta reunión ya ha empezado y no se puede cambiar.", closed: "La agenda está cerrada ahora mismo.", other: "Algo ha fallado. Inténtalo otra vez." } as Record<string, string>,
  },
  en: {
    doc: "Book a meeting · Funnyleads", loading: "Loading the calendar…", h1: "Book a meeting", sub: "Pick a day and time. The invitation arrives by email.", made: "Made with", step: (n: number, t: number) => `Step ${n} of ${t}`,
    min: (n: number) => `${n} min`, place: { meet: "Google Meet", tel: "By phone", sitio: "In person" } as Record<Place, string>, q: "Tell us a bit", see: "See free times", next: "Next", pick: "Pick a day and time", back: "Change time", backQ: "Change my answers",
    who: "Who should we send the invitation to?", name: "Full name", email: "Email", company: "Company", phone: "Phone", notes: "Anything we should know?", optional: "optional", book: "Book", ask: "Request the meeting", booking: "Booking…", ph: { txt: "Write here", tel: "+44 20 0000 0000", web: "yourcompany.com", num: "12", opt: "" },
    done: (n: string) => `You're booked, ${n}!`, doneSub: "We have sent the invitation to your email.", review: (n: string) => `Request sent, ${n}`, reviewSub: "We'll take a look and email you to confirm. It isn't booked yet.", moved: "Time changed", movedSub: "We have sent you the invitation with the new time.",
    zone: (c: string) => `${c} time`, talk: "You'll be talking to", meetIn: "The video call link is in the invitation", join: "Join the video call", call: "We'll call you on the phone", change: "Change time", cancel: "Cancel",
    yours: "Your meeting", sure: "Are you sure you want to cancel it?", yes: "Yes, cancel", no: "No, keep it", cancelled: "Meeting cancelled", cancelledSub: "You can book another time if you like.", past: "This meeting has already taken place.", again: "Book another meeting", coming: "Are you coming?", come: "Yes, I'll be there", came: "Confirmed. See you there!",
    newTime: "Pick the new time", confirmMove: "Confirm the new time", keep: "Go back without changes", retry: "Try again", closed: "This link is closed", closedSub: "It isn't taking bookings right now. Ask the person who sent it for another one.",
    thanks: "Thanks for telling us", thanksSub: "We aren't what you need right now. We'll keep your answers in case that changes.", web: "This might help you", webGo: "See it now",
    err: { slot_taken: "Someone has just taken that time. Please pick another one.", already: "You already have this meeting booked with that email.", calendar: "We can't read the calendar right now. Please try again in a couple of minutes.", bad_answer: "Please check this answer.", bad_name: "Enter your full name.", bad_email: "Check your email address: the invitation goes there.", bad_phone: "Enter a contact phone number.", too_many_email: "You already have several meetings booked with this email. Cancel one to book another.", too_many: "You have made many bookings in a row. Please try tomorrow.", not_found: "We can't find that meeting. Check that the link is complete.", cancelled: "This meeting was already cancelled.", past: "This meeting has already started and can't be changed.", closed: "The calendar is closed right now.", other: "Something went wrong. Please try again." } as Record<string, string>,
  },
} as const;
const errText = (e: unknown, lang: Lang) => T[lang].err[e instanceof BookingError ? e.code : "other"] || T[lang].err.other;
/** Español para quien navega en español (o en catalán, gallego o euskera); para el resto, inglés. Pura. */
export const pageLang = (nav: string | undefined): Lang => (/^(es|ca|gl|eu)\b/i.test(nav || "") ? "es" : "en");

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const Err = ({ children }: { children: ReactNode }) => <p role="alert" className="rz-note warn" style={{ margin: 0 }}>{children}</p>;
const Loading = ({ text }: { text: string }) => <div className="rz-t2" role="status" style={{ display: "flex", flexDirection: "column", gap: 12, alignItems: "center", justifyContent: "center", minHeight: 300, fontSize: 15 }}><span className="rz-blue"><Spin s={26} /></span>{text}</div>;
const PlaceIc = ({ p, s = 20 }: { p: Place; s?: number }) => (p === "meet" ? <img src={MEET} alt="" style={{ width: s + 2, height: s - 2 }} /> : <Ic n={p === "tel" ? "phone" : "pin"} s={s} />);
const Hidden = { position: "absolute", left: -9999, width: 1, height: 1 } as const;

function useSlots(load: () => Promise<{ slots: string[]; nofit?: NoFit }>, lang: Lang, on = true) {
  const [data, setData] = useState<{ slots: string[]; nofit?: NoFit } | null>(null), [error, setError] = useState<unknown>(null);
  const seq = useRef(0);
  const reload = useCallback(async () => {
    const n = ++seq.current;
    setError(null);
    try { const s = await load(); if (n === seq.current) setData(s); } catch (e) { if (n === seq.current) { setData(null); setError(e); } }
  }, [load]);
  useEffect(() => { if (!on) return; setData(null); void reload(); }, [reload, on]);
  return { slots: data?.slots || null, nofit: data?.nofit || null, error: error ? errText(error, lang) : null, reload };
}
function Pick({ s, ...p }: { s: ReturnType<typeof useSlots>; tz: string; onTz: (t: string) => void; hostTz: string; lang: Lang; value: string | null; onPick: (iso: string) => void }) {
  if (s.error) return <div style={{ display: "grid", gap: 14, justifyItems: "start" }}><Err>{s.error}</Err><button type="button" className="ag-ghost" style={{ minHeight: 48 }} onClick={() => void s.reload()}>{T[p.lang].retry}</button></div>;
  return s.slots ? <SlotPicker slots={s.slots} {...p} /> : <Loading text={T[p.lang].loading} />;
}

/* ---------- Reservar ---------- */
type View = "q" | "cal" | "form";
function Book({ info, slug, api, lang }: { info: PublicInfo; slug: string; api: PublicApi; lang: Lang }) {
  const t = T[lang], hasQ = info.questions.length > 0;
  const steps = useMemo<View[]>(() => (!hasQ ? ["cal", "form"] : info.when === "antes" ? ["q", "cal", "form"] : ["cal", "q", "form"]), [hasQ, info.when]);
  const [view, setView] = useState<View>(steps[0]), [tz, setTz] = useState(browserTz), [slot, setSlot] = useState<string | null>(null);
  const [ans, setAns] = useState<Record<string, string>>({}), [sent, setSent] = useState<Record<string, string>>({}), [badQ, setBadQ] = useState<string | null>(null);
  const [form, setForm] = useState({ name: "", email: "", company: "", phone: "", notes: "", website: "" });
  const [err, setErr] = useState<{ code: string; text: string } | null>(null), [sending, setSending] = useState(false), [done, setDone] = useState<PublicBooking | null>(null), [no, setNo] = useState<NoFit | null>(null);
  const load = useCallback(() => api.slots({ slug, answers: sent }), [api, slug, sent]);
  const s = useSlots(load, lang, view === "cal" || !!slot);
  const top = useRef<HTMLElement>(null);
  const to = (v: View) => { setView(v); setErr(null); requestAnimationFrame(() => { if ((top.current?.getBoundingClientRect?.().top ?? 0) < 0) top.current?.scrollIntoView?.({ block: "start" }); }); };
  const nofit = no || (view === "cal" ? s.nofit : null);
  const after = (v: View) => steps[steps.indexOf(v) + 1];

  const okQ = () => {
    // Las reglas no llegan al navegador: aquí solo se mira que esté todo contestado.
    const r = check({ members: [], questions: info.questions.map((q) => ({ ...q, options: q.options.map((text) => ({ text, rule: "si" })) })) }, ans);
    if (r.missing) { setBadQ(r.missing); requestAnimationFrame(() => document.getElementById(`q-${r.missing}`)?.scrollIntoView?.({ block: "center", behavior: "smooth" })); return; }
    setBadQ(null); if (info.when === "antes") { setSent({ ...ans }); setSlot(null); } to(after("q"));
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!slot || sending) return;
    setSending(true); setErr(null);
    try {
      const r = await api.book(slug, { start: slot, timezone: tz, lang, answers: ans, ...form });
      if (r.nofit) setNo(r.nofit); else if (r.booking) setDone(r.booking);
      window.scrollTo?.(0, 0);
    } catch (x) {
      const code = x instanceof BookingError ? x.code : "other", text = errText(x, lang);
      if (code === "slot_taken") { setSlot(null); setView("cal"); void s.reload(); }
      if (code === "bad_answer") { setBadQ((x as BookingError).extra.question || null); setView("q"); }
      setErr({ code, text });
    } finally { setSending(false); }
  };

  if (done) return <section className="pb-one"><Ticket b={done} lang={lang} title={done.status === "review" ? t.review(done.name.split(" ")[0]) : t.done(done.name.split(" ")[0])} sub={done.status === "review" ? t.reviewSub : t.doneSub} actions={done.status === "review" ? null : <><a className="ag-ghost" style={ACT} href={`/reunion?cita=${done.token}`}>{t.change}</a><a className="ag-ghost rz-danger" style={ACT} href={`/reunion?cita=${done.token}`}>{t.cancel}</a></>} /></section>;
  if (nofit) return <section className="pb-one"><No n={nofit} lang={lang} onRedo={() => { setNo(null); setSent({}); setSlot(null); to("q"); }} /></section>;

  const i = steps.indexOf(view);
  const input = (k: "name" | "email" | "company" | "phone", o: { type?: string; auto: string; must?: boolean }) => (
    <label style={{ display: "block" }}><span className="rz-lb" style={{ fontSize: 15 }}>{t[k]}{!o.must && <span className="rz-mu" style={{ fontWeight: 500 }}> ({t.optional})</span>}</span>
      <input className={`rz-in1${err?.code === `bad_${k}` ? " rz-inv" : ""}`} type={o.type || "text"} autoComplete={o.auto} required={o.must} value={form[k]} aria-invalid={err?.code === `bad_${k}`} onChange={(e) => setForm({ ...form, [k]: e.target.value })} /></label>
  );
  return (
    <section ref={top} className="pb-box">
      <div className="pb-side">
        {info.hosts.length > 0 && <Faces list={info.hosts} size={60} max={4} />}
        <h1 style={{ marginTop: 18, fontSize: "clamp(25px,3vw,31px)", fontWeight: 700, letterSpacing: "-.03em", lineHeight: 1.12, overflowWrap: "anywhere" }}>{info.title}</h1>
        <div className="rz-t3" style={{ display: "flex", flexWrap: "wrap", gap: "10px 18px", marginTop: 14, fontSize: 15.5 }}><span style={{ display: "flex", alignItems: "center", gap: 8 }}><Ic n="clock" s={18} />{t.min(info.minutes)}</span><span style={{ display: "flex", alignItems: "center", gap: 8 }}><PlaceIc p={info.place} />{(info.place === "sitio" && info.address) || t.place[info.place]}</span></div>
        {info.description && <p className="rz-t3" style={{ marginTop: 16, fontSize: 16, lineHeight: 1.55, whiteSpace: "pre-line", overflowWrap: "anywhere" }}>{info.description}</p>}
        {slot && view !== "cal" && <div className="rz-note" style={{ display: "block", marginTop: 20 }}><b className="rz-blue" style={{ display: "block", fontSize: 17 }}>{cap(dayIn(slot, tz, lang))}, {hourIn(slot, tz)}</b>{t.zone(tzCity(tz, lang))}</div>}
      </div>
      <div className="pb-main">
        {steps.length > 1 && <div style={{ display: "flex", gap: 6, marginBottom: 24 }} role="img" aria-label={t.step(i + 1, steps.length)}>{steps.map((k, j) => <span key={k} style={{ flex: 1, height: 5, borderRadius: 9 }} className={j <= i ? "pb-bar on" : "pb-bar"} />)}</div>}
        {err && view !== "form" && <div style={{ marginBottom: 16 }}><Err>{err.text}</Err></div>}

        {view === "q" && <div className="rz-in">
          {info.when === "despues" && <Back onClick={() => to("cal")}>{t.back}</Back>}
          <h2 className="pb-h">{t.q}</h2>
          <form noValidate onSubmit={(e) => { e.preventDefault(); okQ(); }} style={{ display: "grid", gap: 26, marginTop: 22 }}>
            {info.questions.map((q) => <Pregunta key={q.id} q={q} lang={lang} value={ans[q.id] || ""} bad={badQ === q.id} onChange={(v) => { setAns((a) => ({ ...a, [q.id]: v })); if (badQ === q.id) setBadQ(null); }} />)}
            <button type="submit" className="ag-btn pb-cta">{info.when === "antes" ? t.see : t.next}<Ic n="next" s={18} w={2.6} /></button>
          </form>
        </div>}

        {view === "cal" && <div className="rz-in">
          {info.when === "antes" && hasQ && <Back onClick={() => to("q")}>{t.backQ}</Back>}
          <h2 className="pb-h" style={{ marginBottom: 18 }}>{t.pick}</h2>
          <Pick s={s} tz={tz} onTz={setTz} hostTz={info.timezone} lang={lang} value={slot} onPick={(x) => { setSlot(x); to(after("cal")); }} />
        </div>}

        {view === "form" && slot && <div className="rz-in">
          <Back onClick={() => to("cal")}>{t.back}</Back>
          <h2 className="pb-h">{t.who}</h2>
          <form onSubmit={submit} noValidate style={{ display: "grid", gap: 16, marginTop: 20 }}>
            {input("name", { auto: "name", must: true })}
            {input("email", { auto: "email", type: "email", must: true })}
            {input("company", { auto: "organization" })}
            {info.ask_phone && input("phone", { auto: "tel", type: "tel", must: true })}
            <label style={{ display: "block" }}><span className="rz-lb" style={{ fontSize: 15 }}>{t.notes}<span className="rz-mu" style={{ fontWeight: 500 }}> ({t.optional})</span></span><textarea className="rz-in1" rows={2} maxLength={800} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} style={{ resize: "vertical", lineHeight: 1.5 }} /></label>
            {/* Trampa para robots: una persona no la ve ni llega con el teclado. */}
            <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" style={Hidden} value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} />
            {err && <Err>{err.text}</Err>}
            <button type="submit" className="ag-btn pb-cta" disabled={sending} style={{ marginTop: 8 }}>{sending && <Spin s={18} />}{sending ? t.booking : t.book}</button>
          </form>
        </div>}
      </div>
    </section>
  );
}
const ACT = { flex: "1 1 150px", justifyContent: "center", minHeight: 50, boxSizing: "border-box", textDecoration: "none", color: "inherit" } as const;
const Back = ({ onClick, children }: { onClick: () => void; children: ReactNode }) => <button type="button" className="rz-bare rz-blue" onClick={onClick} style={{ display: "inline-flex", alignItems: "center", gap: 6, minHeight: 44, fontSize: 15, fontWeight: 700 }}><Ic n="back" w={2.4} />{children}</button>;

function Pregunta({ q, lang, value, bad, onChange }: { q: PublicQuestion; lang: Lang; value: string; bad: boolean; onChange: (v: string) => void }) {
  const t = T[lang], warn = bad && <p className="rz-err" role="alert" style={{ marginTop: 8 }}>{t.err.bad_answer}</p>;
  if (q.kind === "opt") return <div id={`q-${q.id}`} role="group" aria-label={q.text}><span className="pb-l">{q.text}</span><div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>{q.options.map((o) => <button key={o} type="button" aria-pressed={value === o} className={`pb-opt${value === o ? " on" : ""}`} onClick={() => onChange(o)}>{o}</button>)}</div>{warn}</div>;
  return <label id={`q-${q.id}`} style={{ display: "block" }}><span className="pb-l">{q.text}</span><input className={`rz-in1${bad ? " rz-inv" : ""}`} maxLength={300} aria-invalid={bad} inputMode={({ tel: "tel", web: "url", num: "numeric", txt: "text" } as const)[q.kind]} autoComplete={q.kind === "tel" ? "tel" : q.kind === "web" ? "url" : "off"} placeholder={t.ph[q.kind]} value={value} onChange={(e) => onChange(q.kind === "num" ? e.target.value.replace(/\D/g, "") : e.target.value)} />{warn}</label>;
}

function No({ n, lang, onRedo }: { n: NoFit; lang: Lang; onRedo: () => void }) {
  const t = T[lang], web = n.kind === "web" && n.url && /^https?:/.test(n.url) ? n.url : null;
  return (
    <div className="rz-in" style={{ textAlign: "center", padding: "20px 0" }}>
      <img src="/brand/funny-icono-app.webp" alt="" className="rz-float" style={{ width: 84, height: 84, borderRadius: 24, margin: "0 auto" }} />
      <h1 className="pb-h" style={{ marginTop: 20, fontSize: 28 }}>{web ? t.web : t.thanks}</h1>
      <p className="rz-t2" style={{ margin: "10px auto 0", maxWidth: 400, fontSize: 16.5, lineHeight: 1.55, whiteSpace: "pre-line" }}>{n.text || t.thanksSub}</p>
      {web && <a className="ag-btn pb-cta" href={web} target="_top" rel="noreferrer" style={{ marginTop: 22 }}>{t.webGo}<Ic n="next" s={18} w={2.6} /></a>}
      <button type="button" className="ag-ghost" onClick={onRedo} style={{ marginTop: web ? 12 : 22, minHeight: 50 }}>{t.backQ}</button>
    </div>
  );
}

/** La cita: cuándo (en su hora), con quién y dónde. */
function Ticket({ b, lang, title, sub, tone = "ok", actions }: { b: PublicBooking; lang: Lang; title: string; sub?: string; tone?: "ok" | "off" | "info"; actions?: ReactNode }) {
  const t = T[lang], live = tone !== "off" && !b.past && b.status === "confirmed", two = differs(b.start_at, b.timezone, b.host_timezone);
  return (
    <div className="rz-in" style={{ textAlign: "center" }}>
      <span className={tone === "off" ? "rz-c-no" : tone === "ok" && b.status !== "review" ? "rz-c-ok" : "rz-c-blue"} style={{ display: "inline-flex", width: 74, height: 74, borderRadius: "50%", alignItems: "center", justifyContent: "center" }}><Ic n={tone === "off" ? "x" : b.status === "review" ? "clock" : tone === "ok" ? "check" : "cal"} s={34} w={tone === "info" || b.status === "review" ? 2 : 3} /></span>
      <h1 style={{ marginTop: 16, fontSize: "clamp(26px,4vw,30px)", fontWeight: 700, letterSpacing: "-.03em", lineHeight: 1.15 }}>{title}</h1>
      {sub && <p className="rz-t2" style={{ marginTop: 8, fontSize: 16.5, lineHeight: 1.5 }}>{sub}</p>}
      <div className="pb-rows" style={{ opacity: tone === "off" ? .7 : 1 }}>
        <span><img src={GCAL} alt="" width={32} height={32} /><span><b style={{ display: "block" }}>{cap(dayIn(b.start_at, b.timezone, lang))}, {hourIn(b.start_at, b.timezone)}</b><span className="rz-mu" style={{ fontSize: 14.5 }}>{t.zone(tzCity(b.timezone, lang))}{two && ` (${hourIn(b.start_at, b.host_timezone)} ${lang === "es" ? "en" : "in"} ${tzCity(b.host_timezone, lang)})`}</span></span></span>
        {b.hosts.length > 0 && <span>{b.hosts.length > 1 ? <Faces list={b.hosts} size={32} max={3} /> : <FaceImg f={b.hosts[0]} size={32} />}<span>{t.talk} <b>{names(b.hosts.map((h: Face) => h.name))}</b></span></span>}
        <span><span style={{ width: 32, display: "flex", justifyContent: "center", flex: "none" }}><PlaceIc p={b.place} s={24} /></span><span style={{ overflowWrap: "anywhere" }}>{b.place === "tel" ? t.call : b.place === "sitio" ? b.address || t.place.sitio : live && b.meeting_url ? <a className="rz-blue" style={{ fontWeight: 700 }} href={b.meeting_url} target="_blank" rel="noreferrer">{t.join}</a> : t.meetIn}</span></span>
      </div>
      {actions && <div style={{ display: "flex", gap: 10, marginTop: 16, flexWrap: "wrap" }}>{actions}</div>}
    </div>
  );
}

/* ---------- Cambiar, cancelar o confirmar ---------- */
function Manage({ token, api, lang, ask }: { token: string; api: PublicApi; lang: Lang; ask: boolean }) {
  const t = T[lang];
  const [data, setData] = useState<{ booking: PublicBooking; can_move: boolean; slug: string } | null>(null), [error, setError] = useState<unknown>(null);
  const [mode, setMode] = useState<"view" | "move" | "sure" | "moved">("view"), [busy, setBusy] = useState(false);
  useEffect(() => { api.manage(token).then(setData, setError); }, [api, token]);
  if (!data) return error ? <section className="pb-one" style={{ display: "grid", gap: 16 }}><Err>{errText(error, lang)}</Err><a className="ag-ghost" style={ACT} href="/reunion">{t.again}</a></section> : <Loading text={t.loading} />;
  const b = data.booking, again = <a className="ag-btn pb-cta" href={`/reunion${data.slug ? `/${data.slug}` : ""}`}>{t.again}</a>;
  const run = async (f: () => Promise<PublicBooking>) => { setBusy(true); setError(null); try { const booking = await f(); setData({ ...data, booking }); setMode("view"); } catch (e) { setError(e); } finally { setBusy(false); } };
  if (b.status === "cancelled") return <section className="pb-one"><Ticket b={b} lang={lang} tone="off" title={t.cancelled} sub={t.cancelledSub} actions={again} /></section>;
  if (b.past) return <section className="pb-one"><Ticket b={b} lang={lang} tone="off" title={t.yours} sub={t.past} actions={again} /></section>;
  if (mode === "move") return <Move b={b} api={api} lang={lang} onBack={() => setMode("view")} onDone={(n) => { setData({ ...data, booking: n }); setMode("moved"); }} />;
  const review = b.status === "review";
  return (
    <section className="pb-one"><Ticket b={b} lang={lang} tone={mode === "moved" || (ask && b.confirmed) ? "ok" : "info"} title={review ? t.review(b.name.split(" ")[0]) : mode === "moved" ? t.moved : ask && b.confirmed ? t.came : t.yours} sub={review ? t.reviewSub : mode === "moved" ? t.movedSub : undefined}
      actions={<>
        {error !== null && <div style={{ width: "100%" }}><Err>{errText(error, lang)}</Err></div>}
        {mode === "sure" ? <>
          <p style={{ width: "100%", fontSize: 16, fontWeight: 700 }}>{t.sure}</p>
          <button type="button" disabled={busy} className="ag-ghost rz-danger" style={{ ...ACT, color: undefined }} onClick={() => void run(() => api.cancel(token))}>{busy && <Spin />}{t.yes}</button>
          <button type="button" className="ag-ghost" style={ACT} onClick={() => setMode("view")}>{t.no}</button>
        </> : <>
          {!review && !b.confirmed && <button type="button" className="ag-btn pb-cta" disabled={busy} onClick={() => void run(() => api.confirm(token))}>{busy ? <Spin /> : <Ic n="check" s={18} w={2.8} />}{t.come}</button>}
          {data.can_move && <button type="button" className="ag-ghost" style={ACT} onClick={() => setMode("move")}>{t.change}</button>}
          <button type="button" className="ag-ghost rz-danger" style={{ ...ACT, color: undefined }} onClick={() => setMode("sure")}>{t.cancel}</button>
        </>}
      </>} /></section>
  );
}

function Move({ b, api, lang, onBack, onDone }: { b: PublicBooking; api: PublicApi; lang: Lang; onBack: () => void; onDone: (b: PublicBooking) => void }) {
  const t = T[lang];
  const [tz, setTz] = useState(b.timezone), [slot, setSlot] = useState<string | null>(null), [err, setErr] = useState<string | null>(null), [busy, setBusy] = useState(false);
  const load = useCallback(() => api.slots({ token: b.token }), [api, b.token]);
  const s = useSlots(load, lang);
  const save = async () => {
    if (!slot) return;
    setBusy(true); setErr(null);
    try { onDone(await api.move(b.token, slot, tz)); }
    catch (e) { setErr(errText(e, lang)); if (e instanceof BookingError && e.code === "slot_taken") { setSlot(null); void s.reload(); } }
    finally { setBusy(false); }
  };
  return (
    <section className="pb-one" style={{ maxWidth: 740 }}>
      <Back onClick={onBack}>{t.keep}</Back>
      <h1 className="pb-h" style={{ margin: "4px 0 18px" }}>{t.newTime}</h1>
      {err && <div style={{ marginBottom: 16 }}><Err>{err}</Err></div>}
      <Pick s={s} tz={tz} onTz={setTz} hostTz={b.host_timezone} lang={lang} value={slot} onPick={setSlot} />
      {slot && <div className="rz-line" style={{ marginTop: 22, paddingTop: 18, display: "flex", flexWrap: "wrap", gap: 14, alignItems: "center" }}><span style={{ flex: "1 1 200px" }}><b style={{ display: "block", fontSize: 17 }}>{cap(dayIn(slot, tz, lang))}, {hourIn(slot, tz)}</b><span className="rz-mu" style={{ fontSize: 14.5 }}>{t.zone(tzCity(tz, lang))}</span></span><button type="button" className="ag-btn" style={{ minHeight: 50 }} disabled={busy} onClick={() => void save()}>{busy && <Spin />}{t.confirmMove}</button></div>}
    </section>
  );
}

/* ---------- Agenda de Calendly, mientras la nuestra no esté abierta ---------- */
function CalendlyEmbed({ lang }: { lang: Lang }) {
  const t = T[lang];
  const [loaded, setLoaded] = useState(false);
  const [height, setHeight] = useState(760);
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    const onMessage = (e: MessageEvent) => {
      if (e.source !== frame.current?.contentWindow) return;
      const h = calendlyHeight(e.origin, e.data);
      if (h) setHeight(h);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);
  return (
    <div style={{ width: "100%", maxWidth: 1020 }}>
      <div style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-end", justifyContent: "space-between", gap: "4px 24px" }}>
        <div><h1 style={{ fontSize: "clamp(26px,4vw,32px)", fontWeight: 700, letterSpacing: "-.03em", lineHeight: 1.15 }}>{t.h1}</h1><p className="rz-t2" style={{ marginTop: 6, fontSize: 15.5 }}>{t.sub}</p></div>
        <a className="rz-t2" href={REUNION_CALENDLY_URL} target="_blank" rel="noreferrer" style={{ display: "inline-flex", alignItems: "center", gap: 6, minHeight: 44, fontSize: 14 }}>Calendly<Ic n="ext" s={14} /></a>
      </div>
      <div style={{ position: "relative", marginTop: 16, overflow: "hidden", borderRadius: 22, background: "#FFFFFF" }}>
        {!loaded && <div style={{ position: "absolute", inset: 0 }}><Loading text={t.loading} /></div>}
        <iframe ref={frame} src={reunionEmbedUrl(window.location.hostname)} title={t.h1} onLoad={() => setLoaded(true)} style={{ position: "relative", display: "block", width: "100%", border: 0, height }} />
      </div>
    </div>
  );
}

export default function Reunion({ api = publicApi, invite = inviteApi }: { api?: PublicApi; invite?: InviteApi }) {
  const { slug = "" } = useParams();
  const [q] = useSearchParams();
  const token = q.get("cita"), worker = q.get("equipo"), web = q.get("web") === "1";
  const [lang, setLang] = useState<Lang>(() => pageLang(typeof navigator === "undefined" ? undefined : navigator.language));
  const [info, setInfo] = useState<PublicInfo | { active: false; down?: boolean } | null>(null);
  useEffect(() => { const prev = document.title; document.title = T[lang].doc; return () => { document.title = prev; }; }, [lang]);
  // Quien reserva la ve siempre en claro (la agenda de Calendly solo existe así).
  useEffect(() => {
    const root = document.documentElement, dark = root.classList.contains("dark");
    root.classList.remove("dark");
    return () => { if (dark) root.classList.add("dark"); };
  }, []);
  useEffect(() => {
    if (token || worker) return;
    let off = false;
    // Si nuestra agenda no contesta, sale la de Calendly: el enlace siempre sirve para reservar.
    api.info(slug).catch(() => ({ active: false as const, down: true })).then((i) => { if (!off) setInfo(i); });
    return () => { off = true; };
  }, [api, slug, token, worker]);
  const t = T[lang], calendly = !token && !worker && !!info && !info.active && (!slug || (info as { down?: boolean }).down);
  return (
    <main className={`rz pb${web ? " web" : ""}`} style={{ colorScheme: "light" }} lang={worker ? "es" : lang}>
      {worker ? <Suspense fallback={<Loading text={t.loading} />}><Invitado token={worker} api={invite} /></Suspense>
        : token ? <Manage token={token} api={api} lang={lang} ask={q.get("ok") === "1"} />
        : !info ? <Loading text={t.loading} />
        : info.active ? <Book info={info} slug={slug} api={api} lang={lang} />
        : calendly ? <CalendlyEmbed lang={lang} />
        : <section className="pb-one" style={{ textAlign: "center" }}><h1 className="pb-h">{t.closed}</h1><p className="rz-t2" style={{ marginTop: 10, fontSize: 16.5, lineHeight: 1.5 }}>{t.closedSub}</p></section>}
      <footer className="pb-foot">
        <a href="/" target={web ? "_blank" : undefined} rel="noreferrer"><img src="/brand/funnyleads-mark.svg" alt="" style={{ width: 20, height: "auto" }} />{t.made} <b className="rz-t3">Funnyleads</b></a>
        {!worker && !calendly && <span className="ag-seg" role="group" aria-label="Idioma / Language" style={{ flexWrap: "nowrap", background: "transparent" }}>{(["es", "en"] as const).map((l) => <button key={l} type="button" aria-pressed={lang === l} className={lang === l ? "on" : ""} style={{ minHeight: 40, flex: "none" }} onClick={() => setLang(l)}>{l === "es" ? "Español" : "English"}</button>)}</span>}
      </footer>
    </main>
  );
}
