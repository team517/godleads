import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useParams, useSearchParams } from "react-router-dom";
import { ArrowLeft, CalendarCheck2, CalendarDays, CalendarX2, Clock3, ExternalLink, Loader2, Video } from "lucide-react";
import { BookingError, publicApi, type PublicApi, type PublicBooking, type PublicInfo } from "@/lib/booking-api";
import { SlotPicker, browserTz } from "@/components/reuniones/SlotPicker";
import { dayIn, differs, hourIn, tzCity, type Lang } from "../../supabase/functions/_shared/booking";

/* /reunion (22-12-2026): nuestra página de reservas. Quien entra ve los huecos en SU hora, reserva y le
   llega la invitación de Google con el enlace de la videollamada. Con ?cita=<código> (va en la invitación)
   puede cambiar la hora o cancelar. El horario se pone en Portal › Reuniones.
   Mientras la página no esté abierta allí, sale la agenda de Calendly de siempre: el enlace nunca se queda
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
    doc: "Reserva una reunión · Funnyleads", home: "Funnyleads, ir a la web", loading: "Cargando la agenda…", h1: "Reserva una reunión", sub: "Elige día y hora. La invitación te llega al correo.",
    min: (n: number) => `${n} minutos`, video: "Videollamada por Google Meet", length: "Duración", back: "Cambiar día u hora", details: "Tus datos",
    name: "Nombre y apellidos", email: "Correo", company: "Empresa", phone: "Teléfono", notes: "¿Qué quieres que veamos?", optional: "opcional", book: "Reservar", booking: "Reservando…",
    done: "Reunión reservada", doneSub: (e: string) => `Te hemos enviado la invitación a ${e}. Acéptala para guardarla en tu calendario.`, moved: "Hora cambiada", movedSub: (e: string) => `Hemos enviado la invitación actualizada a ${e}.`,
    your: (c: string) => `tu hora, ${c}`, his: (c: string) => `en ${c}`, join: "Enlace de la videollamada", noMeet: "El enlace de la videollamada va en la invitación.", change: "Cambiar la hora", cancel: "Cancelar la reunión",
    yours: "Tu reunión", sure: "¿Seguro que quieres cancelarla?", yes: "Sí, cancelar", no: "No, la mantengo", cancelled: "Reunión cancelada", cancelledSub: "Si quieres, puedes reservar otro momento.", past: "Esta reunión ya ha pasado.", again: "Reservar otra reunión",
    newTime: "Elige la nueva hora", confirmMove: "Confirmar la nueva hora", keep: "Volver sin cambiar nada", retry: "Volver a intentarlo", withHost: (h: string) => `con ${h}`,
    err: { slot_taken: "Alguien acaba de coger esa hora. Elige otra, por favor.", calendar: "Ahora mismo no podemos leer la agenda. Inténtalo en un par de minutos.", bad_name: "Escribe tu nombre y apellidos.", bad_email: "Revisa el correo: ahí te llega la invitación.", bad_phone: "Escribe un teléfono de contacto.", too_many_email: "Ya tienes varias reuniones reservadas con este correo. Cancela una para reservar otra.", too_many: "Has hecho muchas reservas seguidas. Inténtalo mañana.", not_found: "No encontramos esa reunión. Comprueba que el enlace esté completo.", cancelled: "Esta reunión ya estaba cancelada.", past: "Esta reunión ya ha empezado y no se puede cambiar.", closed: "La agenda está cerrada ahora mismo.", other: "Algo ha fallado. Inténtalo otra vez." } as Record<string, string>,
  },
  en: {
    doc: "Book a meeting · Funnyleads", home: "Funnyleads, go to the website", loading: "Loading the calendar…", h1: "Book a meeting", sub: "Pick a day and time. The invitation arrives by email.",
    min: (n: number) => `${n} minutes`, video: "Video call on Google Meet", length: "Length", back: "Change day or time", details: "Your details",
    name: "Full name", email: "Email", company: "Company", phone: "Phone", notes: "What would you like to cover?", optional: "optional", book: "Book", booking: "Booking…",
    done: "Meeting booked", doneSub: (e: string) => `We have sent the invitation to ${e}. Accept it to save it in your calendar.`, moved: "Time changed", movedSub: (e: string) => `We have sent the updated invitation to ${e}.`,
    your: (c: string) => `your time, ${c}`, his: (c: string) => `in ${c}`, join: "Video call link", noMeet: "The video call link is in the invitation.", change: "Change the time", cancel: "Cancel the meeting",
    yours: "Your meeting", sure: "Are you sure you want to cancel it?", yes: "Yes, cancel", no: "No, keep it", cancelled: "Meeting cancelled", cancelledSub: "You can book another time if you like.", past: "This meeting has already taken place.", again: "Book another meeting",
    newTime: "Pick the new time", confirmMove: "Confirm the new time", keep: "Go back without changes", retry: "Try again", withHost: (h: string) => `with ${h}`,
    err: { slot_taken: "Someone has just taken that time. Please pick another one.", calendar: "We can't read the calendar right now. Please try again in a couple of minutes.", bad_name: "Enter your full name.", bad_email: "Check your email address: the invitation goes there.", bad_phone: "Enter a contact phone number.", too_many_email: "You already have several meetings booked with this email. Cancel one to book another.", too_many: "You have made many bookings in a row. Please try tomorrow.", not_found: "We can't find that meeting. Check that the link is complete.", cancelled: "This meeting was already cancelled.", past: "This meeting has already started and can't be changed.", closed: "The calendar is closed right now.", other: "Something went wrong. Please try again." } as Record<string, string>,
  },
} as const;
const errText = (e: unknown, lang: Lang) => T[lang].err[e instanceof BookingError ? e.code : "other"] || T[lang].err.other;
/** Español para quien navega en español (o en catalán, gallego o euskera); para el resto, inglés. Pura. */
export const pageLang = (nav: string | undefined): Lang => (/^(es|ca|gl|eu)\b/i.test(nav || "") ? "es" : "en");

const PRIMARY = "inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#1D33FD] px-6 text-[15.5px] font-bold text-white transition hover:bg-[#1527D6] disabled:opacity-60";
const GHOST = "inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border border-[#E4E4E7] bg-white px-5 text-[15px] font-semibold text-[#18181B] transition hover:border-[#C9CBF5]";
const INPUT = "mt-1.5 w-full rounded-xl border border-[#D9D9E0] bg-white px-3.5 py-3 text-[16px] text-[#18181B] outline-none transition focus:border-[#1D33FD] focus:ring-2 focus:ring-[#1D33FD]/20 aria-[invalid=true]:border-[#C8321F]";

function Shell({ lang, onLang, children }: { lang: Lang; onLang?: (l: Lang) => void; children: ReactNode }) {
  return (
    <main className="min-h-dvh bg-[#FAFAFC] px-3 pb-10 pt-5 text-[#18181B] sm:px-6 sm:pt-8" style={{ colorScheme: "light" }}>
      <div className="mx-auto w-full max-w-5xl">
        <header className="flex items-center justify-between gap-3 px-1">
          <a href="/" className="flex items-center gap-2.5" aria-label={T[lang].home}>
            <img src="/brand/funnyleads-mark.svg" alt="" width={34} height={30} className="h-[30px] w-auto" />
            <span className="font-display text-[20px] font-bold tracking-[-0.02em]">Funnyleads</span>
          </a>
          {onLang && (
            <div className="flex rounded-full bg-[#EFEFF4] p-1 text-[13px] font-bold" role="group" aria-label="Idioma / Language">
              {(["es", "en"] as const).map((l) => <button key={l} type="button" onClick={() => onLang(l)} aria-pressed={lang === l} className={`min-h-[34px] rounded-full px-3 ${lang === l ? "bg-white text-[#18181B] shadow-sm" : "text-[#52525B]"}`}>{l === "es" ? "Español" : "English"}</button>)}
            </div>
          )}
        </header>
        {children}
      </div>
    </main>
  );
}

/** La cita con las dos horas: la de quien reserva, en grande; la nuestra, solo si es distinta. */
function When({ start, minutes, tz, hostTz, lang }: { start: string; minutes: number; tz: string; hostTz: string; lang: Lang }) {
  const t = T[lang], end = new Date(Date.parse(start) + minutes * 60_000).toISOString(), two = differs(start, tz, hostTz);
  const otherDay = dayIn(start, tz, lang) !== dayIn(start, hostTz, lang);
  return (
    <div>
      <p className="text-[17px] font-bold first-letter:uppercase">{dayIn(start, tz, lang)}</p>
      <p className="mt-0.5 text-[17px] tabular-nums"><b>{hourIn(start, tz)} – {hourIn(end, tz)}</b> <span className="text-[15px] text-[#52525B]">({two ? t.your(tzCity(tz, lang)) : tzCity(tz, lang)})</span></p>
      {two && <p className="mt-0.5 text-[14px] tabular-nums text-[#71717A]">{hourIn(start, hostTz)} {t.his(tzCity(hostTz, lang))}{otherDay ? `, ${dayIn(start, hostTz, lang)}` : ""}</p>}
    </div>
  );
}
const Err = ({ children }: { children: ReactNode }) => <p role="alert" className="rounded-xl bg-[#FDECEC] px-4 py-3 text-[14.5px] font-medium text-[#9F1D1D]">{children}</p>;
const Busy = ({ text }: { text: string }) => <div className="flex min-h-[320px] flex-col items-center justify-center gap-3 text-[14px] text-[#52525B]" role="status"><Loader2 className="h-6 w-6 animate-spin text-[#1D33FD]" aria-hidden="true" />{text}</div>;

function useSlots(load: () => Promise<string[]>, lang: Lang) {
  const [slots, setSlots] = useState<string[] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const seq = useRef(0);
  const reload = useCallback(async () => {
    const n = ++seq.current;
    setError(null);
    try { const s = await load(); if (n === seq.current) setSlots(s); }
    catch (e) { if (n === seq.current) { setSlots(null); setError(e); } }
  }, [load]);
  useEffect(() => { setSlots(null); void reload(); }, [reload]);
  return { slots, error: error ? errText(error, lang) : null, reload };
}

/* ---------- Reservar ---------- */
function Book({ info, slug, api, lang }: { info: PublicInfo; slug: string; api: PublicApi; lang: Lang }) {
  const t = T[lang];
  const [minutes, setMinutes] = useState(info.durations[0]);
  const [tz, setTz] = useState(browserTz);
  const [slot, setSlot] = useState<string | null>(null);
  const [form, setForm] = useState({ name: "", email: "", company: "", phone: "", notes: "", website: "" });
  const [err, setErr] = useState<{ code: string; text: string } | null>(null);
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState<PublicBooking | null>(null);
  const load = useCallback(() => api.slots({ slug, minutes }), [api, slug, minutes]);
  const { slots, error, reload } = useSlots(load, lang);
  const top = useRef<HTMLDivElement>(null);
  const go = (s: string | null) => { setSlot(s); setErr(null); requestAnimationFrame(() => top.current?.scrollIntoView?.({ block: "nearest" })); };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!slot || sending) return;
    setSending(true); setErr(null);
    try { setDone(await api.book(slug, { minutes, start: slot, timezone: tz, lang, ...form })); window.scrollTo?.(0, 0); }
    catch (x) {
      const code = x instanceof BookingError ? x.code : "other";
      setErr({ code, text: errText(x, lang) });
      if (code === "slot_taken") { setSlot(null); void reload(); }
    } finally { setSending(false); }
  };
  if (done) return <Ticket b={done} lang={lang} title={t.done} sub={t.doneSub(done.email)} actions={<a className={GHOST} href={`/reunion?cita=${done.token}`}>{t.change}</a>} />;

  const text = lang === "en" ? info.description_en : info.description;
  const field = (k: "name" | "email" | "company" | "phone", o: { type?: string; auto: string; required?: boolean }) => (
    <label className="block text-[14px] font-bold">{t[k]}{!o.required && <span className="font-medium text-[#71717A]"> ({t.optional})</span>}
      <input className={INPUT} type={o.type || "text"} autoComplete={o.auto} required={o.required} value={form[k]} aria-invalid={err?.code === `bad_${k}`} onChange={(e) => setForm({ ...form, [k]: e.target.value })} />
    </label>
  );
  return (
    <div ref={top} className="mt-5 grid scroll-mt-4 overflow-hidden rounded-2xl border border-[#E8E8EE] bg-white shadow-sm lg:grid-cols-[288px_minmax(0,1fr)]">
      <div className="border-b border-[#EEEEF3] p-5 sm:p-7 lg:border-b-0 lg:border-r">
        <h1 className="font-display text-[25px] font-semibold leading-[1.15] tracking-[-0.03em] [text-wrap:balance]">{lang === "en" ? info.title_en : info.title}</h1>
        {text && <p className="mt-3 whitespace-pre-line text-[15px] leading-relaxed text-[#52525B]">{text}</p>}
        <ul className="mt-4 space-y-2 text-[14.5px] font-medium text-[#3F3F46]">
          <li className="flex items-center gap-2.5"><Clock3 className="h-[18px] w-[18px] text-[#1D33FD]" aria-hidden="true" />{t.min(minutes)}</li>
          <li className="flex items-center gap-2.5"><Video className="h-[18px] w-[18px] text-[#1D33FD]" aria-hidden="true" />{t.video}</li>
        </ul>
        {slot && <div className="mt-5 border-t border-[#EEEEF3] pt-5"><When start={slot} minutes={minutes} tz={tz} hostTz={info.timezone} lang={lang} /></div>}
      </div>
      <div className="p-5 sm:p-7">
        {!slot ? <>
          {info.durations.length > 1 && (
            <div className="mb-5" role="group" aria-label={t.length}>
              <div className="inline-flex flex-wrap gap-2">{info.durations.map((n) => <button key={n} type="button" onClick={() => setMinutes(n)} aria-pressed={minutes === n} className={`min-h-[42px] rounded-full border px-4 text-[14.5px] font-bold transition ${minutes === n ? "border-[#1D33FD] bg-[#1D33FD] text-white" : "border-[#E4E4E7] hover:border-[#C9CBF5]"}`}>{n} min</button>)}</div>
            </div>
          )}
          {err && <div className="mb-4"><Err>{err.text}</Err></div>}
          {error ? <div className="space-y-4"><Err>{error}</Err><button type="button" className={GHOST} onClick={() => void reload()}>{t.retry}</button></div>
            : !slots ? <Busy text={t.loading} />
            : <SlotPicker slots={slots} tz={tz} onTz={setTz} hostTz={info.timezone} lang={lang} value={slot} onPick={go} />}
        </> : (
          <form onSubmit={submit} noValidate className="max-w-[520px]">
            <button type="button" onClick={() => go(null)} className="-ml-1 mb-3 inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-1 text-[14.5px] font-semibold text-[#1D33FD]"><ArrowLeft className="h-4 w-4" aria-hidden="true" />{t.back}</button>
            <h2 className="text-[19px] font-bold tracking-[-0.01em]">{t.details}</h2>
            <div className="mt-4 space-y-4">
              {field("name", { auto: "name", required: true })}
              {field("email", { auto: "email", type: "email", required: true })}
              {field("company", { auto: "organization" })}
              {info.ask_phone && field("phone", { auto: "tel", type: "tel", required: true })}
              <label className="block text-[14px] font-bold">{t.notes}<span className="font-medium text-[#71717A]"> ({t.optional})</span>
                <textarea className={`${INPUT} min-h-[92px] resize-y`} maxLength={800} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
              </label>
              {/* Trampa para robots: una persona no la ve ni llega con el teclado. */}
              <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute -left-[9999px] h-px w-px" value={form.website} onChange={(e) => setForm({ ...form, website: e.target.value })} />
              {err && <Err>{err.text}</Err>}
              <button type="submit" disabled={sending} className={`${PRIMARY} w-full sm:w-auto`}>{sending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}{sending ? t.booking : t.book}</button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

function Ticket({ b, lang, title, sub, tone = "ok", actions }: { b: PublicBooking; lang: Lang; title: string; sub?: string; tone?: "ok" | "off" | "info"; actions?: ReactNode }) {
  const t = T[lang], live = tone !== "off" && !b.past;
  const Icon = tone === "off" ? CalendarX2 : tone === "ok" ? CalendarCheck2 : CalendarDays;
  return (
    <section className="mx-auto mt-8 max-w-[560px] rounded-2xl border border-[#E8E8EE] bg-white p-6 shadow-sm sm:p-8">
      <Icon className={`h-9 w-9 ${tone === "off" ? "text-[#71717A]" : tone === "ok" ? "text-[#0C7A4B]" : "text-[#1D33FD]"}`} aria-hidden="true" />
      <h1 className="mt-3 font-display text-[27px] font-semibold leading-tight tracking-[-0.03em]" tabIndex={-1}>{title}</h1>
      {sub && <p className="mt-2 text-[15px] leading-relaxed text-[#52525B]">{sub}</p>}
      <div className={`mt-5 rounded-xl bg-[#F6F7FF] p-4 sm:p-5 ${tone === "off" ? "opacity-70" : ""}`}>
        <p className="mb-2 text-[14.5px] font-medium text-[#52525B]">{lang === "en" ? b.title_en : b.title}, {t.min(b.minutes)}</p>
        <When start={b.start_at} minutes={b.minutes} tz={b.timezone} hostTz={b.host_timezone} lang={lang} />
        {live && (b.meeting_url
          ? <a href={b.meeting_url} target="_blank" rel="noreferrer" className="mt-3 inline-flex min-h-[44px] items-center gap-2 text-[15px] font-bold text-[#1D33FD] underline-offset-4 hover:underline"><Video className="h-[18px] w-[18px]" aria-hidden="true" />{t.join}</a>
          : <p className="mt-3 text-[14px] text-[#52525B]">{t.noMeet}</p>)}
      </div>
      {actions && <div className="mt-5 flex flex-wrap gap-3">{actions}</div>}
    </section>
  );
}

/* ---------- Cambiar o cancelar ---------- */
function Manage({ token, api, lang }: { token: string; api: PublicApi; lang: Lang }) {
  const t = T[lang];
  const [data, setData] = useState<{ booking: PublicBooking; can_move: boolean } | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [mode, setMode] = useState<"view" | "move" | "sure" | "moved">("view");
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.manage(token).then(setData, setError); }, [api, token]);
  if (!data) return error ? <div className="mx-auto mt-8 max-w-[560px] space-y-4"><Err>{errText(error, lang)}</Err><a className={GHOST} href="/reunion">{t.again}</a></div> : <Busy text={t.loading} />;
  const b = data.booking;
  const again = <a className={PRIMARY} href="/reunion">{t.again}</a>;
  if (b.status === "cancelled") return <Ticket b={b} lang={lang} tone="off" title={t.cancelled} sub={t.cancelledSub} actions={again} />;
  if (b.past) return <Ticket b={b} lang={lang} tone="off" title={t.yours} sub={t.past} actions={again} />;
  if (mode === "move") return <Move b={b} api={api} lang={lang} onBack={() => setMode("view")} onDone={(n) => { setData({ ...data, booking: n }); setMode("moved"); }} />;
  const cancel = async () => {
    setBusy(true); setError(null);
    try { setData({ ...data, booking: await api.cancel(token) }); } catch (e) { setError(e); } finally { setBusy(false); }
  };
  return (
    <Ticket b={b} lang={lang} tone={mode === "moved" ? "ok" : "info"} title={mode === "moved" ? t.moved : t.yours} sub={mode === "moved" ? t.movedSub(b.email) : undefined}
      actions={<>
        {error !== null && <div className="w-full"><Err>{errText(error, lang)}</Err></div>}
        {mode === "sure" ? <>
          <p className="w-full text-[15px] font-bold">{t.sure}</p>
          <button type="button" disabled={busy} onClick={() => void cancel()} className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-[#C8321F] px-5 text-[15px] font-bold text-white disabled:opacity-60">{busy && <Loader2 className="h-4 w-4 animate-spin" />}{t.yes}</button>
          <button type="button" className={GHOST} onClick={() => setMode("view")}>{t.no}</button>
        </> : <>
          {data.can_move && <button type="button" className={PRIMARY} onClick={() => setMode("move")}>{t.change}</button>}
          <button type="button" className={GHOST} onClick={() => setMode("sure")}>{t.cancel}</button>
        </>}
      </>} />
  );
}

function Move({ b, api, lang, onBack, onDone }: { b: PublicBooking; api: PublicApi; lang: Lang; onBack: () => void; onDone: (b: PublicBooking) => void }) {
  const t = T[lang];
  const [tz, setTz] = useState(b.timezone);
  const [slot, setSlot] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => api.slots({ token: b.token }), [api, b.token]);
  const { slots, error, reload } = useSlots(load, lang);
  const save = async () => {
    if (!slot) return;
    setBusy(true); setErr(null);
    try { onDone(await api.move(b.token, slot, tz)); }
    catch (e) { setErr(errText(e, lang)); if (e instanceof BookingError && e.code === "slot_taken") { setSlot(null); void reload(); } }
    finally { setBusy(false); }
  };
  return (
    <section className="mx-auto mt-5 max-w-[760px] rounded-2xl border border-[#E8E8EE] bg-white p-5 shadow-sm sm:p-7">
      <button type="button" onClick={onBack} className="-ml-1 mb-2 inline-flex min-h-[44px] items-center gap-1.5 px-1 text-[14.5px] font-semibold text-[#1D33FD]"><ArrowLeft className="h-4 w-4" aria-hidden="true" />{t.keep}</button>
      <h1 className="mb-5 font-display text-[24px] font-semibold tracking-[-0.03em]">{t.newTime}</h1>
      {err && <div className="mb-4"><Err>{err}</Err></div>}
      {error ? <div className="space-y-4"><Err>{error}</Err><button type="button" className={GHOST} onClick={() => void reload()}>{t.retry}</button></div>
        : !slots ? <Busy text={t.loading} />
        : <SlotPicker slots={slots} tz={tz} onTz={setTz} hostTz={b.host_timezone} lang={lang} value={slot} onPick={setSlot} />}
      {slot && (
        <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-[#EEEEF3] pt-5">
          <When start={slot} minutes={b.minutes} tz={tz} hostTz={b.host_timezone} lang={lang} />
          <button type="button" className={PRIMARY} disabled={busy} onClick={() => void save()}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}{t.confirmMove}</button>
        </div>
      )}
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
    <>
      <div className="mt-4 flex flex-wrap items-end justify-between gap-x-6 gap-y-1 px-1">
        <div>
          <h1 className="font-display text-[26px] font-semibold leading-tight tracking-[-0.03em] sm:text-[32px]">{t.h1}</h1>
          <p className="mt-1.5 text-[15px] leading-relaxed text-[#52525B]">{t.sub}</p>
        </div>
        <a href={REUNION_CALENDLY_URL} target="_blank" rel="noreferrer" className="inline-flex min-h-[44px] items-center gap-1.5 text-[13px] font-medium text-[#52525B] hover:text-[#18181B]">Calendly <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /></a>
      </div>
      <section aria-label={t.h1} className="relative mt-5 overflow-hidden rounded-2xl border border-[#E8E8EE] bg-white shadow-sm">
        {!loaded && <div className="absolute inset-0"><Busy text={t.loading} /></div>}
        {/* Colores fijos en claro: la agenda de Calendly siempre es blanca. */}
        <iframe ref={frame} src={reunionEmbedUrl(window.location.hostname)} title={t.h1} onLoad={() => setLoaded(true)} className="relative block w-full border-0" style={{ height }} />
      </section>
    </>
  );
}

export default function Reunion({ api = publicApi }: { api?: PublicApi }) {
  const { slug = "" } = useParams();
  const [q] = useSearchParams();
  const token = q.get("cita");
  const [lang, setLang] = useState<Lang>(() => pageLang(typeof navigator === "undefined" ? undefined : navigator.language));
  const [info, setInfo] = useState<PublicInfo | { active: false } | null>(null);
  useEffect(() => { const prev = document.title; document.title = T[lang].doc; return () => { document.title = prev; }; }, [lang]);
  useEffect(() => {
    if (token) return;
    let off = false;
    // Si nuestra agenda no contesta, sale la de Calendly: el enlace siempre sirve para reservar.
    api.info(slug).catch(() => ({ active: false as const })).then((i) => { if (!off) setInfo(i); });
    return () => { off = true; };
  }, [api, slug, token]);
  const own = !!token || !!info?.active;
  return (
    <Shell lang={lang} onLang={own ? setLang : undefined}>
      {token ? <Manage token={token} api={api} lang={lang} />
        : !info ? <Busy text={T[lang].loading} />
        : info.active ? <Book info={info as PublicInfo} slug={slug} api={api} lang={lang} />
        : <CalendlyEmbed lang={lang} />}
    </Shell>
  );
}
