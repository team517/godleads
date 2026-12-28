import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { BookingError, inviteApi, publicApi, type InviteApi, type NoFit, type PublicApi, type PublicBooking, type PublicInfo, type PublicQuestion } from "@/lib/booking-api";
import { SlotPicker, browserTz } from "@/components/reuniones/SlotPicker";
import { addGuests, Invitados, type GuestIssue, type GuestList } from "@/components/reuniones/Invitados";
import { Escena } from "@/components/reuniones/Escena";
import { headline, isFunny, look, Marca } from "@/components/reuniones/marca";
import { FaceImg, Faces, FUNNY_ICON, GCAL, Ic, MEET, names, Spin } from "@/components/reuniones/ui";
import { dayIn, differs, hourIn, isEmail, realName, tzCity, type Lang } from "../../supabase/functions/_shared/booking";
import { answers as check, inLang, type Place } from "../../supabase/functions/_shared/booking-links";

const Invitado = lazy(() => import("@/components/reuniones/Invitado"));

/* /reunion (22-12-2026): nuestra página de reservas, con el diseño «Quien reserva» del canvas: mini vídeo a un
   lado y una sola cosa cada vez en la tarjeta (día y hora, sus datos y las preguntas de una en una). Ve las horas
   en SU zona, reserva y le llega la invitación de Google con el enlace de la videollamada. Otras entradas: ?cita=<código> para cambiar o cancelar (&ok=1, para confirmar que viene; &cal=1, para aceptarla en su calendario),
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
    doc: "Reserva una reunión · Funnyleads", loading: "Cargando la agenda…", h1: "Reserva una reunión", sub: "Elige día y hora. La invitación te llega al correo.", made: "Hecho con", of: (n: number, t: number) => `${n} de ${t}`, prev: "Atrás", next: "Continuar", skip: "Saltar", more: "Leer más", byMeet: "Por Google Meet",
    min: (n: number) => `${n} min`, place: { meet: "Google Meet", tel: "Por teléfono", sitio: "En persona" } as Record<Place, string>, see: "Ver horas libres", pick: "Elige día y hora", back: "Cambiar hora", backQ: "Cambiar mis respuestas",
    who: "¿Quién viene?", first: "Nombre", last: "Apellidos", also: "También va la invitación para", email: "Email", company: "Empresa", phone: "Teléfono", notes: "¿Algo que debamos saber?", optional: "opcional", book: "Reservar", ask: "Pedir la reunión", booking: "Reservando…", ph: { txt: "Escribe aquí", tel: "+34 600 000 000", web: "tuempresa.com", num: "12", opt: "" },
    done: (n: string) => `Nos vemos, ${n}`, doneSub: "Tienes la invitación en tu correo.", doneMeet: "Tienes la invitación y el enlace en tu correo.", review: (n: string) => `Petición enviada, ${n}`, reviewSub: "La miramos y te escribimos para confirmarla. Aún no está reservada.", moved: "Hora cambiada", movedSub: "Te hemos mandado la invitación con la hora nueva.",
    zone: (c: string) => `Hora de ${c}`, talk: "Hablarás con", meetIn: "El enlace de la videollamada va en la invitación", join: "Entrar en la videollamada", call: "Te llamamos por teléfono", change: "Cambiar hora", cancel: "Cancelar reunión",
    yours: "Tu reunión", sure: "¿Seguro que quieres cancelarla?", yes: "Sí, cancelar", no: "No, la mantengo", cancelled: "Reunión cancelada", cancelledSub: "Si quieres, puedes reservar otro momento.", past: "Esta reunión ya ha pasado.", again: "Reservar otra reunión", coming: "¿Nos confirmas que vienes?", comingSub: "Tu hora ya está reservada. Así sabemos que cuentas con ella.", come: "Confirmar que voy", came: "Confirmado. ¡Nos vemos!",
    cal: { h: "Te falta un clic: di «Sí» en tu calendario", sub: "Así te queda guardada y te avisa antes de empezar.", go: "Abrir Google Calendar", open: "Pulsa el botón: se abre tu reunión en Google Calendar.", mail: "Abre el correo de la invitación que te ha llegado de Google.", yes: "Donde te pregunta si vas, elige «Sí».", opts: ["Sí", "No", "Quizá"], who: (e: string) => `Entra con ${e}.`, other: "¿No usas Google Calendar? Abre la invitación que tienes en el correo y pulsa «Sí».", wait: "En cuanto lo hagas, sale aquí solo.", check: "Ya lo he hecho", notYet: "Google aún no nos lo ha dicho. Mira que hayas pulsado «Sí» en la reunión; si ya está, espera unos segundos.", done: "Aceptada también en tu calendario" },
    newTime: "Elige la nueva hora", confirmMove: "Confirmar la nueva hora", keep: "Volver sin cambiar nada", retry: "Volver a intentarlo", closed: "Este enlace está cerrado", closedSub: "Ahora mismo no se puede reservar por aquí. Pide otro enlace a quien te lo mandó.",
    thanks: "Gracias por contárnoslo", thanksSub: "Ahora mismo no somos lo que necesitas. Guardamos tus respuestas por si cambia.", web: "Esto te puede servir", webGo: "Verlo ahora",
    err: { slot_taken: "Alguien acaba de coger esa hora. Elige otra, por favor.", already: "Ya tienes esta reunión reservada con ese correo.", calendar: "Ahora mismo no podemos leer la agenda. Inténtalo en un par de minutos.", bad_answer: "Contesta a esta pregunta.", bad_name: "Escribe tu nombre y apellidos.", bad_first: "Escribe tu nombre.", bad_last: "Escribe tus apellidos.", bad_guests: "Revisa los emails de tus invitados.", missing: "Falta algo por rellenar. Lo tienes marcado.", bad_email: "Revisa el correo: ahí te llega la invitación.", bad_phone: "Escribe un teléfono de contacto.", too_many: "Se han hecho demasiadas reservas seguidas desde aquí. Inténtalo más tarde.", not_found: "No encontramos esa reunión. Comprueba que el enlace esté completo.", cancelled: "Esta reunión ya estaba cancelada.", past: "Esta reunión ya ha empezado y no se puede cambiar.", closed: "La agenda está cerrada ahora mismo.", network: "No hay conexión. Comprueba tu internet y vuelve a intentarlo.", other: "Algo ha fallado. Inténtalo otra vez." } as Record<string, string>,
  },
  en: {
    doc: "Book a meeting · Funnyleads", loading: "Loading the calendar…", h1: "Book a meeting", sub: "Pick a day and time. The invitation arrives by email.", made: "Made with", of: (n: number, t: number) => `${n} of ${t}`, prev: "Back", next: "Continue", skip: "Skip", more: "Read more", byMeet: "On Google Meet",
    min: (n: number) => `${n} min`, place: { meet: "Google Meet", tel: "By phone", sitio: "In person" } as Record<Place, string>, see: "See free times", pick: "Pick a day and time", back: "Change time", backQ: "Change my answers",
    who: "Who's coming?", first: "First name", last: "Last name", also: "The invitation also goes to", email: "Email", company: "Company", phone: "Phone", notes: "Anything we should know?", optional: "optional", book: "Book", ask: "Request the meeting", booking: "Booking…", ph: { txt: "Write here", tel: "+44 20 0000 0000", web: "yourcompany.com", num: "12", opt: "" },
    done: (n: string) => `See you soon, ${n}`, doneSub: "The invitation is in your inbox.", doneMeet: "The invitation and the link are in your inbox.", review: (n: string) => `Request sent, ${n}`, reviewSub: "We'll take a look and email you to confirm. It isn't booked yet.", moved: "Time changed", movedSub: "We have sent you the invitation with the new time.",
    zone: (c: string) => `${c} time`, talk: "You'll be talking to", meetIn: "The video call link is in the invitation", join: "Join the video call", call: "We'll call you on the phone", change: "Change time", cancel: "Cancel meeting",
    yours: "Your meeting", sure: "Are you sure you want to cancel it?", yes: "Yes, cancel", no: "No, keep it", cancelled: "Meeting cancelled", cancelledSub: "You can book another time if you like.", past: "This meeting has already taken place.", again: "Book another meeting", coming: "Can you confirm you're coming?", comingSub: "Your time is already booked. This just lets us know to expect you.", come: "Confirm I'm coming", came: "Confirmed. See you there!",
    cal: { h: "One click left: say \"Yes\" in your calendar", sub: "That saves it and reminds you before we start.", go: "Open Google Calendar", open: "Press the button: your meeting opens in Google Calendar.", mail: "Open the invitation email you got from Google.", yes: "Where it asks if you're going, choose \"Yes\".", opts: ["Yes", "No", "Maybe"], who: (e: string) => `Sign in with ${e}.`, other: "Don't use Google Calendar? Open the invitation in your inbox and press \"Yes\".", wait: "As soon as you do, it shows here by itself.", check: "I've done it", notYet: "Google hasn't told us yet. Check that you pressed \"Yes\" on the meeting; if you did, give it a few seconds.", done: "Accepted in your calendar too" },
    newTime: "Pick the new time", confirmMove: "Confirm the new time", keep: "Go back without changes", retry: "Try again", closed: "This link is closed", closedSub: "It isn't taking bookings right now. Ask the person who sent it for another one.",
    thanks: "Thanks for telling us", thanksSub: "We aren't what you need right now. We'll keep your answers in case that changes.", web: "This might help you", webGo: "See it now",
    err: { slot_taken: "Someone has just taken that time. Please pick another one.", already: "You already have this meeting booked with that email.", calendar: "We can't read the calendar right now. Please try again in a couple of minutes.", bad_answer: "Please answer this question.", bad_name: "Enter your full name.", bad_first: "Enter your first name.", bad_last: "Enter your last name.", bad_guests: "Check your guests' emails.", missing: "Something is missing. We've marked it for you.", bad_email: "Check your email address: the invitation goes there.", bad_phone: "Enter a contact phone number.", too_many: "Too many bookings have been made from here. Please try again later.", not_found: "We can't find that meeting. Check that the link is complete.", cancelled: "This meeting was already cancelled.", past: "This meeting has already started and can't be changed.", closed: "The calendar is closed right now.", network: "There is no connection. Check your internet and try again.", other: "Something went wrong. Please try again." } as Record<string, string>,
  },
} as const;
const errText = (e: unknown, lang: Lang) => T[lang].err[e instanceof BookingError ? e.code : "other"] || T[lang].err.other;
/** Español para quien navega en español (o en catalán, gallego o euskera); para el resto, inglés. Pura. */
export const pageLang = (nav: string | undefined): Lang => (/^(es|ca|gl|eu)\b/i.test(nav || "") ? "es" : "en");

const firstName = (b: PublicBooking) => b.first || b.name.split(" ")[0];
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const Err = ({ children }: { children: ReactNode }) => <p role="alert" className="rz-note warn" style={{ margin: 0 }}>{children}</p>;
const Loading = ({ text }: { text: string }) => <div className="rz-t2" role="status" style={{ display: "flex", flexDirection: "column", gap: 12, alignItems: "center", justifyContent: "center", minHeight: 340, width: "100%", fontSize: 15 }}><span className="rz-blue"><Spin s={26} /></span>{text}</div>;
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
  return s.slots ? <SlotPicker slots={s.slots} {...p} plain /> : <Loading text={T[p.lang].loading} />;
}

/* ---------- Reservar ---------- */
type View = "q" | "cal" | "form";
/** La primera pregunta obligatoria sin contestar (o mal contestada). Las reglas no llegan al navegador. */
const pending = (qs: PublicQuestion[], a: Record<string, string>) => check({ members: [], questions: qs.map((q) => ({ ...q, options: q.options.map((text) => ({ text, rule: "si" })) })) }, a).missing;
function Book({ info, slug, api, lang }: { info: PublicInfo; slug: string; api: PublicApi; lang: Lang }) {
  const t = T[lang], qs = info.questions, askG = info.ask_guests === true, before = info.when === "antes";
  const steps = useMemo<View[]>(() => (!qs.length ? ["cal", "form"] : before ? ["q", "cal", "form"] : ["cal", "form", "q"]), [qs.length, before]);
  const [view, setView] = useState<View>(steps[0]), [qi, setQi] = useState(0), [tz, setTz] = useState(browserTz), [slot, setSlot] = useState<string | null>(null);
  const [ans, setAns] = useState<Record<string, string>>({}), [sent, setSent] = useState<Record<string, string>>({}), [badQ, setBadQ] = useState<string | null>(null);
  const [form, setForm] = useState({ first: "", last: "", email: "", company: "", phone: "", notes: "" }), [guests, setGuests] = useState<GuestList>({ list: [], text: "" }), [issue, setIssue] = useState<GuestIssue>(null), [bad, setBad] = useState<string[]>([]);
  const [err, setErr] = useState<{ code: string; text: string } | null>(null), [sending, setSending] = useState(false), [done, setDone] = useState<PublicBooking | null>(null), [no, setNo] = useState<NoFit | null>(null), [redo, setRedo] = useState(false);
  const load = useCallback(() => api.slots({ slug, answers: sent }), [api, slug, sent]);
  const s = useSlots(load, lang, view === "cal" || !!slot);
  const card = useRef<HTMLElement>(null);
  /** Al cambiar de pantalla: el foco va al título nuevo y, en el móvil, la tarjeta queda a la vista. */
  const land = () => requestAnimationFrame(() => {
    card.current?.querySelector<HTMLElement>("[data-h]")?.focus?.({ preventScroll: true });
    const r = card.current?.getBoundingClientRect?.();
    if (r && (r.top < 0 || r.top > window.innerHeight * .5)) card.current?.scrollIntoView?.({ block: "start" });
  });
  const to = (v: View, i = 0) => { setView(v); setQi(i); setErr(null); setBadQ(null); land(); };
  const nofit = no || (view === "cal" ? s.nofit : null), q = qs[qi], last = qi === qs.length - 1;
  const show = (id: string) => requestAnimationFrame(() => { const el = document.getElementById(id), f = el?.matches("input") ? el : el?.querySelector<HTMLElement>("input"); el?.scrollIntoView?.({ block: "center", behavior: "smooth" }); f?.focus?.({ preventScroll: true }); });

  const send = async (a: Record<string, string>, g: string[]) => {
    if (sending) return;
    if (!slot) return to("cal");
    setSending(true); setErr(null);
    const ask = () => api.book(slug, { start: slot, timezone: tz, lang, answers: a, ...form, name: `${form.first.trim()} ${form.last.trim()}`, guests: g });
    try {
      // Si se corta la conexión se repite sola: el servidor reconoce que es la misma y no la duplica.
      const r = await ask().catch(async (x) => { if (!(x instanceof BookingError) || x.code !== "network") throw x; await new Promise((ok) => setTimeout(ok, 1500)); return ask(); });
      // Un clic nunca se queda sin respuesta: o reservada, o por qué no.
      if (r.nofit) setNo(r.nofit); else if (r.booking) setDone(r.booking); else throw new BookingError("other", "sin reserva");
      land();
    } catch (x) {
      const code = x instanceof BookingError ? x.code : "other", text = errText(x, lang);
      if (code === "slot_taken") { setRedo(true); setSlot(null); to("cal"); void s.reload(); }
      if (code === "bad_answer") { const id = (x as BookingError).extra.question || "", i = qs.findIndex((y) => y.id === id); to("q", Math.max(0, i)); setBadQ(id || null); }
      if (/^bad_(first|last|email|phone|name|guests)$/.test(code)) { to("form"); setBad([code.slice(4)]); show(`pb-${code.slice(4)}`); }
      setErr({ code, text });
    } finally { setSending(false); }
  };
  /** Sigue desde la pregunta que se ve. Con la última, enseña las horas o reserva. */
  const okQ = (a: Record<string, string>) => {
    if (pending([q], a)) { setBadQ(q.id); if (q.kind !== "opt") show(`q-${q.id}`); return; }
    if (!last) return to("q", qi + 1);
    const m = pending(qs, a);
    if (m) { to("q", qs.findIndex((x) => x.id === m)); setBadQ(m); return; }
    if (before) { setSent({ ...a }); setSlot(null); to("cal"); } else void send(a, guests.list);
  };
  /** Tocar una respuesta ya pasa a la siguiente. La que reserva no: esa siempre se confirma con el botón. */
  const pick = (v: string) => {
    const off = q.optional && ans[q.id] === v, a = { ...ans, [q.id]: off ? "" : v };
    setAns(a); setBadQ(null); setErr(null);
    if (!off && (!last || before)) okQ(a);
  };
  const okForm = (e: FormEvent) => {
    e.preventDefault();
    if (!slot || sending) return;
    // Lo que falta se marca aquí mismo, todo a la vez, antes de molestar al servidor.
    const g = askG ? addGuests(guests, form.email) : { next: guests, issue: null };
    if (askG) { setGuests(g.next); setIssue(g.issue); }
    const miss = [!form.first.trim() && "first", !form.last.trim() && "last", !isEmail(form.email.trim()) && "email", info.ask_phone && form.phone.replace(/\D/g, "").length < 6 && "phone"].filter((x): x is string => !!x), gBad = !!g.issue && g.issue.kind !== "own";
    setBad(miss);
    if (miss.length || gBad) { setErr({ code: "missing", text: t.err.missing }); show(miss.length ? `pb-${miss[0]}` : "pb-guests"); return; }
    if (qs.length && !before) to("q", redo && !pending(qs, ans) ? qs.length - 1 : 0); else void send(ans, g.next.list);
  };

  const input = (k: "first" | "last" | "email" | "company" | "phone", o: { type?: string; auto: string; must?: boolean }) => { const no = bad.includes(k); return (
    <div style={{ minWidth: 0 }}><label htmlFor={`pb-${k}`} className="rz-lb" style={{ fontSize: 15 }}>{t[k]}{!o.must && <span className="rz-mu" style={{ fontWeight: 500 }}> ({t.optional})</span>}</label>
      <input id={`pb-${k}`} className={`rz-in1${no ? " rz-inv" : ""}`} type={o.type || "text"} autoComplete={o.auto} required={o.must} maxLength={({ first: 40, last: 60, email: 160, company: 80, phone: 30 } as const)[k]} value={form[k]} aria-invalid={no} aria-describedby={no ? `pb-${k}-e` : undefined} onChange={(e) => { setForm({ ...form, [k]: e.target.value }); if (no) setBad(bad.filter((x) => x !== k)); if (err?.code === "missing" || err?.code === `bad_${k}`) setErr(null); }} />
      {no && <p id={`pb-${k}-e`} className="rz-err" style={{ marginTop: 6, fontSize: 14 }}>{t.err[`bad_${k}`]}</p>}</div>
  ); };
  const cta = (label: string) => <button type="submit" className="ag-btn pb-cta" disabled={sending}>{sending && <Spin s={18} />}{sending ? t.booking : label}</button>;
  const when = slot ? `${cap(dayIn(slot, tz, lang))}, ${hourIn(slot, tz)}` : "";
  let body: ReactNode;
  if (done) body = <Hecha first={done} api={api} lang={lang} />;
  else if (nofit) body = <No n={nofit} lang={lang} onRedo={() => { setNo(null); if (before) { setSent({}); setSlot(null); } to("q"); }} />;
  else if (view === "q" && q) body = (
    <form key={q.id} noValidate className="rz-in" onSubmit={(e) => { e.preventDefault(); okQ(ans); }}>
      {(qi > 0 || !before || qs.length > 1) && <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", minHeight: 44, marginTop: -8 }}>{qi > 0 || !before ? <Back onClick={() => (qi > 0 ? to("q", qi - 1) : to("form"))}>{t.prev}</Back> : <span />}{qs.length > 1 && <span className="rz-mu" style={{ fontSize: 14.5, fontWeight: 600 }}>{t.of(qi + 1, qs.length)}</span>}</div>}
      <Pregunta q={q} tr={(x) => inLang(info, x, lang)} lang={lang} value={ans[q.id] || ""} bad={badQ === q.id} busy={sending} onPick={pick} onText={(v) => { setAns((a) => ({ ...a, [q.id]: v })); if (badQ === q.id) setBadQ(null); setErr(null); }} />
      {err && <div style={{ marginTop: 16 }}><Err>{err.text}</Err></div>}
      {(q.kind !== "opt" || !!ans[q.id] || q.optional || (last && !before)) && <div style={{ marginTop: 20 }}>{cta(last ? (before ? t.see : t.book) : q.optional && !ans[q.id] ? t.skip : t.next)}</div>}
    </form>
  );
  else if (view === "form" && slot) body = (
    <div className="rz-in">
      <Back onClick={() => to("cal")} label={`${t.back}: ${when}`}>{when}</Back>
      <h2 className="pb-h" data-h tabIndex={-1} style={{ marginTop: 6 }}>{t.who}</h2>
      <form onSubmit={okForm} noValidate style={{ display: "grid", gap: 16, marginTop: 20 }}>
        <div className="pb-two">{input("first", { auto: "given-name", must: true })}{input("last", { auto: "family-name", must: true })}</div>
        {input("email", { auto: "email", type: "email", must: true })}
        {askG && <Invitados value={guests} own={form.email} lang={lang} issue={issue} onChange={(g, i) => { setGuests(g); setIssue(i); if (err?.code === "missing" || err?.code === "bad_guests") setErr(null); }} />}
        {info.ask_company !== false && input("company", { auto: "organization" })}
        {info.ask_phone && input("phone", { auto: "tel", type: "tel", must: true })}
        {info.ask_notes !== false && <label style={{ display: "block" }}><span className="rz-lb" style={{ fontSize: 15 }}>{t.notes}<span className="rz-mu" style={{ fontWeight: 500 }}> ({t.optional})</span></span><textarea className="rz-in1" rows={2} maxLength={800} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} style={{ resize: "vertical", lineHeight: 1.5 }} /></label>}
        {err && <Err>{err.text}</Err>}
        {cta(qs.length && !before ? t.next : t.book)}
      </form>
    </div>
  );
  else body = (
    <div className="rz-in">
      {before && qs.length > 0 && <Back onClick={() => to("q", qs.length - 1)}>{t.backQ}</Back>}
      <h2 data-h tabIndex={-1} style={Hidden}>{t.pick}</h2>
      {err && <div style={{ marginBottom: 16 }}><Err>{err.text}</Err></div>}
      <Pick s={s} tz={tz} onTz={setTz} hostTz={info.timezone} lang={lang} value={slot} onPick={(x) => { setSlot(x); to("form"); }} />
    </div>
  );
  return <><Hero info={info} lang={lang} later={!!done || !!nofit || view !== steps[0]} /><section ref={card} className="pb-card">{body}</section></>;
}

/** A la izquierda: el mini vídeo, de qué va y dónde es. En el móvil se quita al pasar del primer paso. */
function Hero({ info, lang, later }: { info: PublicInfo; lang: Lang; later: boolean }) {
  const t = T[lang], h = headline(inLang(info, info.title, lang), info.brand, info.minutes, lang), faces = info.hosts.filter((f) => f.photo), text = inLang(info, info.description || "", lang), long = text.length > 150, [all, setAll] = useState(false);
  return (
    <section className={`pb-hero${later ? " later" : ""}`}>
      <Escena hosts={faces} place={info.place} lang={lang} logo={info.logo} brand={info.brand} />
      <div style={{ minWidth: 0 }}>
        <h1>{h.text}</h1>
        {text && <p className={`pb-desc${long && !all ? " cut" : ""}`}>{text}</p>}
        {long && !all && <button type="button" className="pb-more" onClick={() => setAll(true)}>{t.more}</button>}
        <div className="pb-meta">
          {faces.length > 1 && <Faces list={faces} size={34} max={4} />}
          {!h.auto && <span><Ic n="clock" s={19} />{t.min(info.minutes)}</span>}
          <span><PlaceIc p={info.place} />{info.place === "sitio" ? info.address || t.place.sitio : info.place === "meet" ? t.byMeet : t.place.tel}</span>
        </div>
      </div>
    </section>
  );
}
const ACT = { flex: "1 1 150px", justifyContent: "center", minHeight: 50, boxSizing: "border-box", textDecoration: "none", color: "inherit" } as const;
const Back = ({ onClick, children, label }: { onClick: () => void; children: ReactNode; label?: string }) => <button type="button" className="pb-back" aria-label={label} onClick={onClick}><Ic n="back" s={17} w={2.2} />{children}</button>;

function Pregunta({ q, tr, lang, value, bad, busy, onPick, onText }: { q: PublicQuestion; /** Lo que escribió el dueño, en el idioma de quien lo lee. La respuesta viaja siempre como él la escribió. */ tr: (s: string) => string; lang: Lang; value: string; bad: boolean; busy: boolean; onPick: (v: string) => void; onText: (v: string) => void }) {
  const t = T[lang], warn = bad && <p id={`q-${q.id}-e`} className="rz-err" role="alert" style={{ marginTop: 10 }}>{t.err.bad_answer}</p>, by = bad ? `q-${q.id}-e` : undefined;
  return (
    <div id={`q-${q.id}`}>
      <h2 className="pb-h pb-q" id={`qh-${q.id}`} data-h tabIndex={-1}>{tr(q.text)}{q.optional && <span className="rz-mu" style={{ fontWeight: 500, fontSize: 16, letterSpacing: 0 }}> ({t.optional})</span>}</h2>
      {q.kind === "opt"
        ? <div role="group" aria-labelledby={`qh-${q.id}`} aria-describedby={by} style={{ display: "grid", gap: 10 }}>{q.options.map((o) => <button key={o} type="button" disabled={busy} aria-pressed={value === o} className={`pb-opt${value === o ? " on" : ""}`} onClick={() => onPick(o)}>{tr(o)}</button>)}</div>
        : <input className={`rz-in1${bad ? " rz-inv" : ""}`} maxLength={300} aria-labelledby={`qh-${q.id}`} aria-invalid={bad} aria-describedby={by} inputMode={({ tel: "tel", web: "url", num: "numeric", txt: "text" } as const)[q.kind]} autoComplete={q.kind === "tel" ? "tel" : q.kind === "web" ? "url" : "off"} placeholder={t.ph[q.kind]} value={value} onChange={(e) => onText(q.kind === "num" ? e.target.value.replace(/\D/g, "").slice(0, 9) : e.target.value)} />}
      {warn}
    </div>
  );
}

function No({ n, lang, onRedo }: { n: NoFit; lang: Lang; onRedo: () => void }) {
  const t = T[lang], web = n.kind === "web" && n.url && /^https?:/.test(n.url) ? n.url : null;
  return (
    <div className="rz-in" style={{ padding: "clamp(6px,2vw,22px) 0" }}>
      <img src={FUNNY_ICON} alt="" className="rz-float" style={{ width: 72, height: 72, borderRadius: 21 }} />
      <h2 className="pb-big" data-h tabIndex={-1}>{web ? t.web : t.thanks}</h2>
      <p className="rz-t2" style={{ marginTop: 12, maxWidth: 440, fontSize: 17, lineHeight: 1.55, whiteSpace: "pre-line" }}>{(lang === "en" && n.text_en) || n.text || t.thanksSub}</p>
      {web && <a className="ag-btn pb-cta" href={web} target="_top" rel="noreferrer" style={{ marginTop: 22 }}>{t.webGo}<Ic n="next" s={18} w={2.6} /></a>}
      <div style={{ marginTop: 14 }}><Back onClick={onRedo}>{t.backQ}</Back></div>
    </div>
  );
}

/** La cita: cuándo (en su hora), con quién y dónde. */
function Ticket({ b, lang, title, sub, tone = "ok", actions }: { b: PublicBooking; lang: Lang; title: string; sub?: string; tone?: "ok" | "off" | "info"; actions?: ReactNode }) {
  const t = T[lang], live = tone !== "off" && !b.past && b.status === "confirmed", two = differs(b.start_at, b.timezone, b.host_timezone);
  const hosts = b.hosts.filter((h) => realName(h.name)), blank = isFunny(b.brand, b.logo) ? FUNNY_ICON : undefined;
  return (
    <div className="rz-in">
      <span className={tone === "off" ? "rz-c-no" : tone === "ok" && b.status !== "review" ? "rz-c-ok" : "rz-c-blue"} style={{ display: "inline-flex", width: 60, height: 60, borderRadius: "50%", alignItems: "center", justifyContent: "center" }}><Ic n={tone === "off" ? "x" : b.status === "review" ? "clock" : tone === "ok" ? "check" : "cal"} s={28} w={tone === "info" || b.status === "review" ? 2 : 2.8} /></span>
      <h1 className="pb-big" data-h tabIndex={-1}>{title}</h1>
      {sub && <p className="rz-t2" style={{ marginTop: 10, fontSize: 17, lineHeight: 1.5 }}>{sub}</p>}
      <div className="pb-rows" style={{ opacity: tone === "off" ? .7 : 1 }}>
        <span><img src={GCAL} alt="" width={30} height={30} /><span><b style={{ display: "block" }}>{cap(dayIn(b.start_at, b.timezone, lang))}, {hourIn(b.start_at, b.timezone)}</b><span className="rz-mu" style={{ fontSize: 14.5 }}>{t.zone(tzCity(b.timezone, lang))}{two && ` (${hourIn(b.start_at, b.host_timezone)} ${lang === "es" ? "en" : "in"} ${tzCity(b.host_timezone, lang)})`}</span></span></span>
        {hosts.length > 0 && <span>{hosts.length > 1 && hosts.every((h) => h.photo) ? <Faces list={hosts} size={30} max={3} /> : <FaceImg f={hosts[0]} size={30} blank={blank} />}<span>{t.talk} <b>{names(hosts.map((h) => h.name), lang === "es" ? "y" : "and")}</b></span></span>}
        <span><span style={{ width: 30, display: "flex", justifyContent: "center", flex: "none" }}><PlaceIc p={b.place} s={24} /></span><span style={{ overflowWrap: "anywhere" }}>{b.place === "tel" ? t.call : b.place === "sitio" ? b.address || t.place.sitio : live && b.meeting_url ? <a className="rz-blue" style={{ fontWeight: 700 }} href={b.meeting_url} target="_blank" rel="noreferrer">{t.join}</a> : t.meetIn}</span></span>
        {!!b.guests?.length && <span><span className="rz-blue" style={{ width: 30, display: "flex", justifyContent: "center", flex: "none" }}><Ic n="users" s={24} /></span><span style={{ overflowWrap: "anywhere", minWidth: 0 }}>{t.also} <b>{b.guests.join(", ")}</b></span></span>}
      </div>
      {actions && <div style={{ display: "flex", gap: 10, marginTop: 20, flexWrap: "wrap" }}>{actions}</div>}
    </div>
  );
}

/* ---------- Cambiar, cancelar o confirmar ---------- */
/** El botón verde. Si no lo pulsa, la reunión sigue en pie igual. */
function Confirmar({ lang, busy, onYes }: { lang: Lang; busy: boolean; onYes: () => void }) {
  const t = T[lang];
  return (
    <div style={{ width: "100%" }}>
      <p style={{ fontSize: 18, fontWeight: 700, letterSpacing: "-.01em" }}>{t.coming}</p>
      <p className="rz-t2" style={{ marginTop: 4, fontSize: 15.5, lineHeight: 1.45 }}>{t.comingSub}</p>
      <button type="button" className="ag-btn pb-cta pb-yes" style={{ marginTop: 14 }} disabled={busy} onClick={onYes}>{busy ? <Spin /> : <Ic n="check" s={19} w={2.8} />}{t.come}</button>
    </div>
  );
}
/** Nos lo ha confirmado, pero su calendario no se entera: Google solo deja contestar al propio invitado. Se le lleva a
 *  su reunión con las indicaciones y, al volver, miramos si ya ha pulsado «Sí». `false`: el servidor de antes no lo dice. */
const missing = (b: PublicBooking) => b.in_cal === false && b.status === "confirmed" && !b.past;
const MAX_CHECKS = 40;
function Aceptar({ b, api, lang, onNews }: { b: PublicBooking; api: PublicApi; lang: Lang; onNews: (b: PublicBooking) => void }) {
  const t = T[lang].cal, [went, setWent] = useState(false), [busy, setBusy] = useState(false), [late, setLate] = useState(false);
  const news = useRef(onNews), flying = useRef(false), n = useRef(0); news.current = onNews;
  const look = useCallback(async () => {
    if (flying.current) return false;
    flying.current = true;
    try { const r = await api.rsvp(b.token); if (r.in_cal || r.status !== "confirmed") { news.current(r); return true; } } catch { /* se vuelve a mirar */ } finally { flying.current = false; }
    return false;
  }, [api, b.token]);
  // Al volver a la pestaña, y cada pocos segundos mientras la mira después de ir a su calendario.
  useEffect(() => {
    const go = () => { if (document.visibilityState === "visible" && n.current++ < MAX_CHECKS) void look(); };
    go();
    const id = went ? setInterval(go, 5000) : undefined;
    document.addEventListener("visibilitychange", go); window.addEventListener("focus", go);
    return () => { clearInterval(id); document.removeEventListener("visibilitychange", go); window.removeEventListener("focus", go); };
  }, [look, went]);
  return (
    <section className="pb-cal" aria-label={t.h}>
      <h2 style={{ display: "flex", gap: 11, alignItems: "center", fontSize: 18, fontWeight: 700, letterSpacing: "-.01em", lineHeight: 1.25 }}><img src={GCAL} alt="" width={28} height={28} />{t.h}</h2>
      <p className="rz-t2" style={{ marginTop: 6, fontSize: 15.5, lineHeight: 1.45 }}>{t.sub}</p>
      <ol>
        <li><i>1</i><span>{b.cal_url ? <>{t.open} <span className="rz-t2" style={{ overflowWrap: "anywhere" }}>{t.who(b.email)}</span></> : t.mail}</span></li>
        <li><i>2</i><span>{t.yes}<span className="pb-rsvp" aria-hidden="true" style={{ display: "flex" }}>{t.opts.map((o) => <b key={o}>{o}</b>)}</span></span></li>
      </ol>
      {b.cal_url && <a className="ag-btn pb-cta pb-yes" style={{ marginTop: 16 }} href={b.cal_url} target="_blank" rel="noreferrer" onClick={() => setWent(true)}>{t.go}<Ic n="ext" s={17} /></a>}
      {(went || !b.cal_url) && <div style={{ marginTop: 12 }}><button type="button" className="ag-ghost" style={{ width: "100%", justifyContent: "center", minHeight: 46 }} disabled={busy} onClick={() => { setBusy(true); setLate(false); void look().then((ok) => { if (!ok) setLate(true); setBusy(false); }); }}>{busy && <Spin />}{t.check}</button></div>}
      <p className="rz-t2" role="status" style={{ marginTop: 12, fontSize: 14.5, lineHeight: 1.45 }}>{late ? t.notYet : went ? t.wait : b.cal_url ? t.other : t.wait}</p>
    </section>
  );
}
const EnCalendario = ({ lang }: { lang: Lang }) => <p className="rz-ok" role="status" style={{ width: "100%", display: "flex", alignItems: "center", gap: 10, fontSize: 16, fontWeight: 700 }}><img src={GCAL} alt="" width={24} height={24} />{T[lang].cal.done}</p>;

/** Recién reservada: ya está hecha, y aquí mismo confirma, la cambia o la cancela. */
function Hecha({ first, api, lang }: { first: PublicBooking; api: PublicApi; lang: Lang }) {
  const t = T[lang], [b, setB] = useState(first), [busy, setBusy] = useState(false), [err, setErr] = useState<string | null>(null), wait = b.status === "review", go = `/reunion?cita=${b.token}&l=${lang}`;
  const yes = async () => { setBusy(true); setErr(null); try { setB(await api.confirm(b.token)); } catch (e) { setErr(errText(e, lang)); } finally { setBusy(false); } };
  return (
    <Ticket b={b} lang={lang} title={wait ? t.review(firstName(b)) : b.confirmed ? t.came : t.done(firstName(b))} sub={wait ? t.reviewSub : b.place === "meet" ? t.doneMeet : t.doneSub} actions={wait ? null : <>
      {err && <div style={{ width: "100%" }}><Err>{err}</Err></div>}
      {!b.confirmed ? <Confirmar lang={lang} busy={busy} onYes={() => void yes()} /> : b.in_cal ? <EnCalendario lang={lang} /> : missing(b) && <Aceptar b={b} api={api} lang={lang} onNews={setB} />}
      <a className="ag-ghost" style={ACT} href={`${go}&cambiar=1`}>{t.change}</a><a className="ag-ghost rz-danger" style={{ ...ACT, color: undefined }} href={`${go}&cancelar=1`}>{t.cancel}</a>
    </>} />
  );
}
function Manage({ token, api, lang, ask, cal, change, drop, onMark }: { token: string; api: PublicApi; lang: Lang; ask: boolean; /** Viene a aceptarla en su calendario. */ cal: boolean; /** Viene a cambiar la hora: se le enseñan ya las libres. */ change: boolean; /** Viene a cancelarla: se le pregunta ya. */ drop: boolean; onMark: (m: PublicBooking) => void }) {
  const t = T[lang];
  const [data, setData] = useState<{ booking: PublicBooking; can_move: boolean; slug: string } | null>(null), [error, setError] = useState<unknown>(null);
  const [mode, setMode] = useState<"view" | "move" | "sure" | "moved">("view"), [busy, setBusy] = useState(false), [said, setSaid] = useState(false);
  useEffect(() => { api.manage(token).then((d) => { setData(d); onMark(d.booking); if (d.booking.status === "cancelled" || d.booking.past) return; if (change && d.can_move) setMode("move"); else if (drop) setMode("sure"); }, setError); }, [api, token, change, drop, onMark]);
  // Desde el botón del correo se confirma solo. Los antivirus que abren los enlaces no cuentan: no están mirando la página.
  const yes = useRef<(() => void) | null>(null), ready = !!data;
  useEffect(() => {
    if (!ask || !ready || navigator.webdriver) return;
    const id = setTimeout(() => { if (document.visibilityState === "visible") yes.current?.(); }, 900);
    return () => clearTimeout(id);
  }, [ask, ready]);
  if (!data) return error ? <section className="pb-one" style={{ display: "grid", gap: 16 }}><Err>{errText(error, lang)}</Err><a className="ag-ghost" style={ACT} href={`/reunion?l=${lang}`}>{t.again}</a></section> : <Loading text={t.loading} />;
  const b = data.booking, again = <a className="ag-btn pb-cta" href={`/reunion${data.slug ? `/${data.slug}` : ""}?l=${lang}`}>{t.again}</a>;
  const run = async (f: () => Promise<PublicBooking>) => { setBusy(true); setError(null); try { const booking = await f(); setData({ ...data, booking }); setMode("view"); } catch (e) { setError(e); } finally { setBusy(false); } };
  const confirm = () => run(async () => { const r = await api.confirm(token); setSaid(true); return r; }), told = (ask || said) && b.confirmed;
  yes.current = !!ask && b.status === "confirmed" && !b.past && !b.confirmed ? () => void confirm() : null;
  if (b.status === "cancelled") return <section className="pb-one"><Ticket b={b} lang={lang} tone="off" title={t.cancelled} sub={t.cancelledSub} actions={again} /></section>;
  if (b.past) return <section className="pb-one"><Ticket b={b} lang={lang} tone="off" title={t.yours} sub={t.past} actions={again} /></section>;
  if (mode === "move") return <Move b={b} api={api} lang={lang} onBack={() => setMode("view")} onDone={(n) => { setData({ ...data, booking: n }); setMode("moved"); }} />;
  const review = b.status === "review";
  return (
    <section className="pb-one"><Ticket b={b} lang={lang} tone={mode === "moved" || told ? "ok" : "info"} title={review ? t.review(firstName(b)) : mode === "moved" ? t.moved : told ? t.came : t.yours} sub={review ? t.reviewSub : mode === "moved" ? t.movedSub : undefined}
      actions={<>
        {error !== null && <div style={{ width: "100%" }}><Err>{errText(error, lang)}</Err></div>}
        {mode === "sure" ? <>
          <p style={{ width: "100%", fontSize: 16, fontWeight: 700 }}>{t.sure}</p>
          <button type="button" disabled={busy} className="ag-ghost rz-danger" style={{ ...ACT, color: undefined }} onClick={() => void run(() => api.cancel(token))}>{busy && <Spin />}{t.yes}</button>
          <button type="button" className="ag-ghost" style={ACT} onClick={() => setMode("view")}>{t.no}</button>
        </> : <>
          {b.in_cal ? <EnCalendario lang={lang} /> : missing(b) && (b.confirmed || cal) ? <Aceptar b={b} api={api} lang={lang} onNews={(n) => setData((d) => d && { ...d, booking: n })} /> : !review && !b.confirmed && <Confirmar lang={lang} busy={busy} onYes={() => void confirm()} />}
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
      {slot && <div className="rz-line" style={{ marginTop: 18, paddingTop: 18, display: "flex", flexWrap: "wrap", gap: 14, alignItems: "center" }}><span style={{ flex: "1 1 200px" }}><b style={{ display: "block", fontSize: 17 }}>{cap(dayIn(slot, tz, lang))}, {hourIn(slot, tz)}</b><span className="rz-mu" style={{ fontSize: 14.5 }}>{t.zone(tzCity(tz, lang))}</span></span><button type="button" className="ag-btn" style={{ minHeight: 50 }} disabled={busy} onClick={() => void save()}>{busy && <Spin />}{t.confirmMove}</button></div>}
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
  // Desde un correo se abre en el idioma en el que reservó; si no, en el de su navegador.
  const [lang, setLang] = useState<Lang>(() => (q.get("l") === "es" || q.get("l") === "en" ? (q.get("l") as Lang) : pageLang(typeof navigator === "undefined" ? undefined : navigator.language)));
  const [info, setInfo] = useState<PublicInfo | { active: false; down?: boolean } | null>(null);
  // La marca del enlace: la trae la propia página o, al abrir una cita ya hecha, la cita.
  const [mark, setMark] = useState<{ color?: string; brand?: string | null; logo?: string | null; title?: string; en?: Record<string, string>; minutes?: number } | null>(null), skin = look(mark?.color);
  useEffect(() => { const prev = document.title; document.title = mark?.title ? `${headline(inLang(mark, mark.title, lang), mark.brand, mark.minutes || 30, lang).text} · ${isFunny(mark.brand) ? "Funnyleads" : mark.brand}` : T[lang].doc; return () => { document.title = prev; }; }, [lang, mark]);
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
    api.info(slug).catch(() => ({ active: false as const, down: true })).then((i) => { if (!off) { setInfo(i); if (i.active) setMark(i); } });
    return () => { off = true; };
  }, [api, slug, token, worker]);
  const t = T[lang], calendly = !token && !worker && !!info && !info.active && (!slug || (info as { down?: boolean }).down);
  // Hasta saber de quién es el enlace no se enseña ninguna marca: así no parpadea la nuestra en la de otro.
  const known = !!worker || !!mark || (!token && !!info), funny = isFunny(mark?.brand, mark?.logo);
  return (
    <div className={`rz pb${web ? " web" : ""}${skin.className}`} style={{ colorScheme: "light", ...skin.style }} lang={worker ? "es" : lang}>
      <header className="pb-top">
        {known ? <Marca logo={mark?.logo} brand={mark?.brand} big /> : <span />}
        {!worker && !calendly && <span className="pb-langs" role="group" aria-label="Idioma / Language">{(["es", "en"] as const).map((l) => <button key={l} type="button" aria-pressed={lang === l} onClick={() => setLang(l)}>{l === "es" ? "Español" : "English"}</button>)}</span>}
      </header>
      <main className="pb-mid">
        {worker ? <Suspense fallback={<Loading text={t.loading} />}><Invitado token={worker} api={invite} /></Suspense>
          : token ? <Manage token={token} api={api} lang={lang} ask={q.get("ok") === "1"} cal={q.get("cal") === "1"} change={q.get("cambiar") === "1"} drop={q.get("cancelar") === "1"} onMark={setMark} />
          : !info ? <Loading text={t.loading} />
          : info.active ? <Book info={info} slug={slug} api={api} lang={lang} />
          : calendly ? <CalendlyEmbed lang={lang} />
          : <section className="pb-one"><h1 className="pb-h">{t.closed}</h1><p className="rz-t2" style={{ marginTop: 10, fontSize: 16.5, lineHeight: 1.5 }}>{t.closedSub}</p></section>}
      </main>
      {known && !funny && <footer className="pb-foot"><a href="/" target={web ? "_blank" : undefined} rel="noreferrer">{t.made} <b className="rz-t3">Funnyleads</b></a></footer>}
    </div>
  );
}
