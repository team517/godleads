// Enlaces de reunión (22-12-2026): qué tipo es, quién atiende, cómo se reparten, qué se pregunta antes de
// reservar y qué se manda después. Puro y sin red: lo usan la función `booking`, el panel y /reunion.
//
// Regla del reparto: una hora se ofrece mientras quede ALGUIEN libre. A quién le toca lo decide `pickHost`;
// con «prioridad» (la de fábrica) va siempre al primero de la lista que esté libre, y solo desaparece la
// hora cuando están ocupados todos.
import { DEFAULT_PAGE, bothHours, cleanPage, dayIn, differs, hourIn, inZone, manageUrl, tzCity, type BookingPage, type Busy, type Guest, type Lang, type Week } from "./booking.ts";
import { BRAND_COLOR, cleanColor, validLogo } from "./booking-look.ts";

export type LinkType = "turnos" | "uno" | "resp" | "equipo" | "grupo";
export type Mode = "prioridad" | "igual" | "libre" | "peso";
export type Place = "meet" | "tel" | "sitio";
export type QKind = "opt" | "txt" | "tel" | "web" | "num";
/** «si» puede reservar · «no» no encaja · «m:<persona>» puede y le atiende esa persona. */
export type Rule = string;
export interface QOption { text: string; rule: Rule }
export interface Question { id: string; kind: QKind; text: string; options: QOption[]; /** Se puede dejar en blanco. Nunca si alguna respuesta decide algo. */ optional?: boolean }
export type StepId = "conf" | "r24" | "r1" | "gr" | "toc" | "nov";
export interface FollowText { on: boolean; subject: string | null; body: string | null }
export type Follow = Record<StepId, FollowText> & { crm: { on: boolean } };

export interface LinkConfig {
  title: string; description: string | null; minutes: number; place: Place; address: string | null;
  /** Quién atiende, en orden: el primero es el que va primero con «prioridad». */
  members: string[];
  mode: Mode; weights: Record<string, number>;
  /** Quien ya habló con alguien vuelve con esa persona si está libre. */
  same: boolean;
  seats: number;
  timezone: string; week: Week; step_min: number; buffer_min: number; notice_hours: number; max_days: number;
  /** Tope de reuniones al día POR PERSONA (0 = sin tope). */
  max_per_day: number;
  blocked: string[];
  questions: Question[]; when: "antes" | "despues"; nofit: "gracias" | "web" | "yo"; nofit_text: string | null; nofit_url: string | null;
  follow: Follow; mailbox_id: string | null;
  /** Cómo se ve la página: logo, nombre de la empresa, color y si salen las caras de quien atiende. */
  logo: string | null; brand: string | null; color: string; faces: boolean;
  /** Además del nombre, los apellidos y el email, que se piden siempre. */
  ask_guests: boolean; ask_company: boolean; ask_notes: boolean;
}
export interface BookingLink extends LinkConfig { id: string | null; slug: string; type: LinkType; active: boolean; is_main: boolean }

export const LINK_TYPES: Record<LinkType, { name: string; title: string; slug: string }> = {
  turnos: { name: "Por turnos", title: "Reunión con Funnyleads", slug: "demo" },
  uno: { name: "Uno a uno", title: "Llamada conmigo", slug: "llamada" },
  resp: { name: "Según lo que contesten", title: "Habla con nosotros", slug: "hablamos" },
  equipo: { name: "Todo el equipo", title: "Reunión de propuesta", slug: "propuesta" },
  grupo: { name: "En grupo", title: "Clase en directo", slug: "clase" },
};
export const isShared = (t: LinkType) => t === "turnos" || t === "resp";
export const MODES: Record<Mode, { name: string; text: string }> = {
  prioridad: { name: "Tú primero", text: "Si estás ocupado, pasa al siguiente que esté libre" },
  igual: { name: "A partes iguales", text: "Cada uno recibe las mismas" },
  libre: { name: "Quien esté más libre", text: "Le toca a quien tenga menos cosas ese día" },
  peso: { name: "Unos más que otros", text: "Tú decides cuántas le tocan" },
};

/* ---------- Seguimiento ---------- */

export const STEP_IDS: StepId[] = ["conf", "r24", "r1", "gr", "toc", "nov"];
export const STEP_VARS = ["{nombre}", "{empresa}", "{día}", "{hora}", "{tu nombre}"];
type Txt = { subject: string; body: string; cta: string | null };
export const STEP_TEXT: Record<Lang, Record<StepId, Txt>> = {
  es: {
    conf: { subject: "Nos vemos el {día}", body: "Hola {nombre},\n\nTu reunión está reservada para el {día} a las {hora}.\n\nSi te surge algo, puedes cambiarla desde aquí.", cta: "Ver mi reunión" },
    r24: { subject: "Mañana hablamos, {nombre}", body: "Hola {nombre},\n\nMañana a las {hora} tenemos la reunión.\n\n¿Te sigue viniendo bien?", cta: "Sí, allí estaré" },
    r1: { subject: "Empezamos en una hora", body: "Hola {nombre},\n\nEn una hora nos vemos.", cta: "Entrar en la reunión" },
    gr: { subject: "Gracias por tu tiempo, {nombre}", body: "Hola {nombre},\n\nGracias por la reunión de hoy. Si te queda cualquier duda, responde a este correo y la vemos.", cta: null },
    toc: { subject: "¿Lo vemos, {nombre}?", body: "Hola {nombre},\n\n¿Has podido pensarlo? Si tienes dudas, te llamo cinco minutos.", cta: null },
    nov: { subject: "¿Buscamos otro momento?", body: "Hola {nombre},\n\nHoy no hemos podido coincidir. No pasa nada, elige otra hora que te venga mejor.", cta: "Elegir otra hora" },
  },
  en: {
    conf: { subject: "See you on {día}", body: "Hi {nombre},\n\nYour meeting is booked for {día} at {hora}.\n\nIf something comes up, you can change it here.", cta: "View my meeting" },
    r24: { subject: "We talk tomorrow, {nombre}", body: "Hi {nombre},\n\nOur meeting is tomorrow at {hora}.\n\nDoes it still work for you?", cta: "Yes, I'll be there" },
    r1: { subject: "We start in one hour", body: "Hi {nombre},\n\nWe meet in one hour.", cta: "Join the meeting" },
    gr: { subject: "Thank you for your time, {nombre}", body: "Hi {nombre},\n\nThank you for today's meeting. If you have any questions, just reply to this email.", cta: null },
    toc: { subject: "Any thoughts, {nombre}?", body: "Hi {nombre},\n\nHave you had a chance to think about it? If you have questions, I can call you for five minutes.", cta: null },
    nov: { subject: "Shall we find another time?", body: "Hi {nombre},\n\nWe missed each other today. No problem, pick another time that suits you better.", cta: "Pick another time" },
  },
};
export const defaultFollow = (): Follow => ({
  conf: { on: true, subject: null, body: null }, crm: { on: true }, r24: { on: true, subject: null, body: null }, r1: { on: true, subject: null, body: null },
  gr: { on: true, subject: null, body: null }, toc: { on: false, subject: null, body: null }, nov: { on: true, subject: null, body: null },
});
/** Lo que se manda: el texto que haya escrito el dueño o el de fábrica en el idioma de quien reservó. */
export function stepText(f: Follow, id: StepId, lang: Lang): Txt {
  const d = STEP_TEXT[lang][id], own = f[id];
  return { subject: own?.subject || d.subject, body: own?.body || d.body, cta: d.cta };
}
export interface Vars { name: string; first?: string | null; company: string | null; start_at: string; timezone: string; lang: Lang; host: string; host_tz: string }
export const firstOf = (name: string) => name.trim().split(/\s+/)[0] || "";
export function fillStep(t: string, v: Vars): string {
  const first = v.first || firstOf(v.name);
  const hour = differs(v.start_at, v.timezone, v.host_tz) ? `${hourIn(v.start_at, v.timezone)} (${v.lang === "en" ? `${tzCity(v.timezone, "en")} time` : `hora de ${tzCity(v.timezone)}`})` : hourIn(v.start_at, v.timezone);
  return t.replace(/\{nombre\}/gi, first).replace(/\{empresa\}/gi, v.company || "").replace(/\{d[ií]a\}/gi, dayIn(v.start_at, v.timezone, v.lang)).replace(/\{hora\}/gi, hour).replace(/\{tu nombre\}/gi, v.host)
    .replace(/[ \t]+([,.!?])/g, "$1").replace(/[ \t]{2,}/g, " ");
}

const MIN = 60_000, HOUR = 60 * MIN, DAY = 24 * HOUR;
export type FollowState = Partial<Record<StepId, { at: string; skipped?: boolean }>>;
export interface FollowBooking { status: string; start_at: string; end_at: string; created_at: string; outcome: string | null; outcome_at: string | null; follow_state: FollowState | null; partstat?: string | null; timezone?: string }
/** Cuándo sale cada paso, o null si no va a salir (apagado, ya salió, o no tiene sentido en esta cita). */
export function stepAt(f: Follow, b: FollowBooking, id: StepId): number | null {
  const st = b.follow_state || {};
  if (!f[id]?.on || st[id] || b.status !== "confirmed" || b.partstat === "DECLINED") return null;
  const start = Date.parse(b.start_at), end = Date.parse(b.end_at), made = Date.parse(b.created_at);
  switch (id) {
    case "conf": return made;
    // Quien reserva para dentro de un rato no necesita el recordatorio del día antes.
    case "r24": return start - DAY > made + 6 * HOUR ? start - DAY : null;
    case "r1": return start - HOUR > made + 30 * MIN ? start - HOUR : null;
    // Las gracias, solo a quien vino: por eso esperan a que se marque.
    case "gr": return b.outcome === "show" ? Math.max(end + HOUR, Date.parse(b.outcome_at || b.end_at)) : null;
    case "toc": return b.outcome === "show" && st.gr && !st.gr.skipped ? Date.parse(st.gr.at) + 3 * DAY : null;
    case "nov": return b.outcome === "no_show" ? Date.parse(b.outcome_at || b.end_at) + 15 * MIN : null;
  }
}
/** El último momento en que aún tiene sentido mandarlo: pasado ese margen, se salta. */
function stepUntil(b: FollowBooking, id: StepId): number {
  const start = Date.parse(b.start_at), end = Date.parse(b.end_at);
  if (id === "conf") return Math.min(Date.parse(b.created_at) + 3 * HOUR, start);
  if (id === "r24") return start - 3 * HOUR;
  // Dice «en una hora»: a falta de veinte minutos ya no es verdad.
  if (id === "r1") return start - 30 * MIN;
  return Math.max(end, Date.parse(b.outcome_at || b.end_at)) + 14 * DAY;
}
export function dueStep(f: Follow, b: FollowBooking, now: number): StepId | null {
  // «Mañana a las…» solo si de verdad es mañana para quien lo recibe (la cita pudo cambiarse a hoy mismo).
  const tz = b.timezone || DEFAULT_PAGE.timezone, today = inZone(now, tz).day === inZone(Date.parse(b.start_at), tz).day;
  for (const id of STEP_IDS) { if (id === "r24" && today) continue; const at = stepAt(f, b, id); if (at !== null && at <= now && now <= stepUntil(b, id)) return id; }
  return null;
}

/* ---------- Reparto ---------- */

export interface HostStat { count: number; last: number }
export interface PickInput {
  mode: Mode;
  /** Personas del enlace, en su orden. */
  order: string[];
  /** Las que están libres a esa hora. */
  free: string[];
  weights?: Record<string, number>;
  stats?: Record<string, HostStat>;
  /** Minutos ocupados ese día, por persona. */
  load?: Record<string, number>;
  /** Con quién habló la última vez. */
  previous?: string | null;
  same?: boolean;
}
/** A quién le toca. null = no hay nadie libre. */
export function pickHost(p: PickInput): string | null {
  const free = p.order.filter((id) => p.free.includes(id));
  if (!free.length) return null;
  if (p.same && p.previous && free.includes(p.previous)) return p.previous;
  if (p.mode === "prioridad") return free[0];
  const n = (id: string) => p.stats?.[id]?.count || 0, last = (id: string) => p.stats?.[id]?.last || 0;
  const w = (id: string) => Math.max(1, p.weights?.[id] || 1);
  const score = (id: string) => (p.mode === "libre" ? p.load?.[id] || 0 : p.mode === "peso" ? (n(id) + 1) / w(id) : n(id));
  // Empate: quien lleva más tiempo sin recibir una y, si no, el orden de la lista.
  return [...free].sort((a, b) => score(a) - score(b) || last(a) - last(b) || p.order.indexOf(a) - p.order.indexOf(b))[0];
}
/** Todas las horas en las que queda alguien. */
export function unionSlots(by: Record<string, string[]>): string[] { return [...new Set(Object.values(by).flat())].sort(); }
/** Las horas en las que pueden todos a la vez. */
export function commonSlots(by: Record<string, string[]>, members: string[]): string[] {
  if (!members.length || members.some((m) => !by[m])) return [];
  return by[members[0]].filter((s) => members.every((m) => by[m].includes(s)));
}
export function busyMinutes(busy: Busy[], from: number, to: number): number {
  return Math.round(busy.reduce((a, b) => a + Math.max(0, Math.min(b.end, to) - Math.max(b.start, from)), 0) / MIN);
}
/** Cómo caerían las próximas: para la simulación del asistente. `busyAt(i, id)` dice si está ocupado. */
export function simulate(link: Pick<LinkConfig, "mode" | "members" | "weights">, n: number, busyAt: (i: number, id: string) => boolean): (string | null)[] {
  const stats: Record<string, HostStat> = {}, load: Record<string, number> = {};
  return Array.from({ length: n }, (_, i) => {
    const id = pickHost({ mode: link.mode, order: link.members, free: link.members.filter((m) => !busyAt(i, m)), weights: link.weights, stats, load });
    if (id) { stats[id] = { count: (stats[id]?.count || 0) + 1, last: i + 1 }; load[id] = (load[id] || 0) + 30; }
    return id;
  });
}

/* ---------- Horario de cada persona ---------- */

export interface MemberHours { week: Week | null; timezone: string | null }
/** El horario del enlace, o el propio de esa persona si lo tiene. */
export function pageFor(l: BookingLink, m?: MemberHours | null): BookingPage {
  return {
    ...DEFAULT_PAGE, slug: l.slug, active: l.active, title: l.title, host_name: l.title, description: l.description, durations: [l.minutes], ask_phone: l.place === "tel",
    timezone: (m?.week && m.timezone) || l.timezone, week: m?.week || l.week, step_min: l.step_min, buffer_min: l.buffer_min, notice_hours: l.notice_hours,
    max_days: l.max_days, max_per_day: l.max_per_day, blocked: l.blocked,
  };
}

/* ---------- Preguntas ---------- */

export interface Answer { q: string; a: string; kind: QKind }
export type Answers = Record<string, string>;
export interface AnswerResult { missing: string | null; fits: boolean; member: string | null; list: Answer[] }
const DOMAIN = /^(?:https?:\/\/)?(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}(?:[/?#]\S*)?$/i;
export function answers(l: Pick<LinkConfig, "questions" | "members">, raw: unknown): AnswerResult {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const out: AnswerResult = { missing: null, fits: true, member: null, list: [] };
  for (const q of l.questions) {
    const a = String(r[q.id] ?? "").replace(/[<>]/g, "").replace(/\s+/g, " ").trim().slice(0, 300);
    if (!a && q.optional) continue;
    const o = q.kind === "opt" ? q.options.find((x) => x.text === a) : undefined;
    const ok = q.kind === "opt" ? !!o : q.kind === "tel" ? a.replace(/\D/g, "").length >= 6 : q.kind === "web" ? DOMAIN.test(a) : q.kind === "num" ? /^\d{1,9}$/.test(a) : a.length > 0;
    if (!ok) { out.missing ||= q.id; continue; }
    out.list.push({ q: q.text, a, kind: q.kind });
    if (o?.rule === "no") out.fits = false;
    else if (o?.rule.startsWith("m:") && !out.member && l.members.includes(o.rule.slice(2))) out.member = o.rule.slice(2);
  }
  return out;
}

/* ---------- Lo que llega del panel ---------- */

export function newLink(type: LinkType, o: { members: string[]; timezone?: string; title?: string; slug?: string }): BookingLink {
  const t = LINK_TYPES[type], one = type === "uno" || type === "grupo";
  return {
    id: null, slug: o.slug || t.slug, type, active: false, is_main: false, title: o.title || t.title, description: null, minutes: type === "grupo" ? 60 : 30, place: "meet", address: null,
    members: one ? o.members.slice(0, 1) : o.members, mode: "prioridad", weights: {}, same: false, seats: 8,
    timezone: o.timezone || DEFAULT_PAGE.timezone, week: structuredClone(DEFAULT_PAGE.week), step_min: 30, buffer_min: 10, notice_hours: 4, max_days: 30, max_per_day: 0, blocked: [...DEFAULT_PAGE.blocked],
    questions: [], when: "antes", nofit: "gracias", nofit_text: null, nofit_url: null, follow: defaultFollow(), mailbox_id: null,
    logo: null, brand: null, color: BRAND_COLOR, faces: true, ask_guests: true, ask_company: true, ask_notes: true,
  };
}
export function slugify(s: string): string {
  return s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");
}
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const line = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const para = (v: unknown, max: number) => String(v ?? "").replace(/\r/g, "").trim().slice(0, max);
const oneOf = <T extends string>(v: unknown, list: readonly T[], def: T): T => (list.includes(v as T) ? (v as T) : def);

/** Revisa un enlace. `known` = personas que existen: las demás se quitan. */
export function cleanLink(raw: unknown, known: string[]): { link: BookingLink | null; error: string | null; step: number } {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const bad = (step: number, error: string) => ({ link: null, error, step });
  const type = oneOf(r.type, ["turnos", "uno", "resp", "equipo", "grupo"] as const, "uno");
  const title = line(r.title, 90);
  if (title.length < 2) return bad(1, "Ponle un nombre a la reunión.");
  const slug = String(r.slug ?? "").trim().toLowerCase();
  if (!slug || slug.length > 40 || slugify(slug) !== slug) return bad(1, "El enlace solo puede llevar letras, números y guiones.");
  const place = oneOf(r.place, ["meet", "tel", "sitio"] as const, "meet"), address = line(r.address, 200) || null;
  if (place === "sitio" && !address) return bad(1, "Escribe la dirección de la reunión.");
  let members = [...new Set((Array.isArray(r.members) ? r.members : []).map(String))].filter((m) => known.includes(m)).slice(0, 30);
  if (type === "uno" || type === "grupo") members = members.slice(0, 1);
  if (!members.length) return bad(2, "Elige quién atiende.");
  // El horario pasa por las mismas reglas de siempre.
  const { page, error } = cleanPage({ ...r, slug, durations: [Number(r.minutes)], active: r.active === true, host_name: title });
  if (!page) return bad(3, error || "Revisa el horario.");
  const questions: Question[] = [];
  const ids = new Set<string>();
  for (const x of (Array.isArray(r.questions) ? r.questions : []).slice(0, 10) as Record<string, unknown>[]) {
    const text = line(x?.text, 160), kind = oneOf(x?.kind, ["opt", "txt", "tel", "web", "num"] as const, "txt"), id = /^[\w-]{1,24}$/.test(String(x?.id)) && !ids.has(String(x.id)) ? String(x.id) : `q${questions.length + 1}`;
    if (!text) return bad(4, "Hay una pregunta sin escribir.");
    const options: QOption[] = [];
    if (kind === "opt") {
      for (const o of (Array.isArray(x.options) ? x.options : []).slice(0, 10) as Record<string, unknown>[]) {
        const t = line(o?.text, 90), rule = String(o?.rule || "si");
        if (!t || options.some((y) => y.text === t)) continue;
        options.push({ text: t, rule: rule === "no" ? "no" : rule.startsWith("m:") && isShared(type) && members.includes(rule.slice(2)) ? rule : "si" });
      }
      if (options.length < 2) return bad(4, `Pon al menos dos respuestas distintas en «${text}».`);
      if (options.every((o) => o.rule === "no")) return bad(4, `En «${text}» no encaja nadie: deja alguna respuesta que pueda reservar.`);
    }
    ids.add(id); questions.push({ id, kind, text, options, ...(x.optional === true && !options.some((o) => o.rule !== "si") ? { optional: true } : {}) });
  }
  const nofit = oneOf(r.nofit, ["gracias", "web", "yo"] as const, "gracias");
  let nofit_url: string | null = null;
  if (nofit === "web") {
    const u = line(r.nofit_url, 300);
    try { const p = new URL(/^https?:\/\//i.test(u) ? u : `https://${u}`); if (!p.hostname.includes(".")) throw 0; nofit_url = p.toString(); } catch { if (questions.length) return bad(4, "Escribe la web a la que llevamos a quien no encaja."); }
  }
  if (r.logo && !validLogo(r.logo)) return bad(5, "Ese logo no sirve. Prueba con otra imagen.");
  const src = (r.follow && typeof r.follow === "object" ? r.follow : {}) as Record<string, Record<string, unknown>>;
  const follow = defaultFollow();
  for (const id of STEP_IDS) if (src[id]) follow[id] = { on: src[id].on === undefined ? follow[id].on : src[id].on === true, subject: line(src[id].subject, 160) || null, body: para(src[id].body, 3000) || null };
  if (src.crm) follow.crm = { on: src.crm.on !== false };
  const weights: Record<string, number> = {};
  const w = (r.weights && typeof r.weights === "object" ? r.weights : {}) as Record<string, unknown>;
  for (const m of members) { const n = Math.round(Number(w[m])); if (n > 1) weights[m] = Math.min(5, n); }
  const seats = Math.round(Number(r.seats));
  return {
    error: null, step: 0,
    link: {
      id: UUID_RE.test(String(r.id)) ? String(r.id) : null, slug, type, active: page.active, is_main: r.is_main === true, title, description: para(r.description, 600) || null, minutes: page.durations[0], place, address: place === "sitio" ? address : null,
      members, mode: oneOf(r.mode, ["prioridad", "igual", "libre", "peso"] as const, "prioridad"), weights, same: r.same === true, seats: Number.isFinite(seats) ? Math.min(100, Math.max(2, seats)) : 8,
      timezone: page.timezone, week: page.week, step_min: page.step_min, buffer_min: page.buffer_min, notice_hours: page.notice_hours, max_days: page.max_days, max_per_day: page.max_per_day, blocked: page.blocked,
      questions, // Si una respuesta decide quién atiende, hay que saberla antes de enseñar horas.
      when: questions.some((q) => q.options.some((o) => o.rule.startsWith("m:"))) ? "antes" : oneOf(r.when, ["antes", "despues"] as const, "antes"), nofit, nofit_text: para(r.nofit_text, 400) || null, nofit_url, follow,
      mailbox_id: UUID_RE.test(String(r.mailbox_id)) ? String(r.mailbox_id) : null,
      logo: r.logo ? String(r.logo) : null, brand: line(r.brand, 60) || null, color: cleanColor(r.color), faces: r.faces !== false,
      // En una reunión de grupo cada persona coge su plaza: nadie apunta a otros.
      ask_guests: r.ask_guests !== false && type !== "grupo", ask_company: r.ask_company !== false, ask_notes: r.ask_notes !== false,
    },
  };
}

/* ---------- Textos del evento ---------- */

export function linkEventTexts(l: Pick<BookingLink, "title" | "type" | "description" | "timezone">, g: Guest, list: Answer[], startIso: string, token: string, hostTz: string): { title: string; body: string } {
  const en = g.lang === "en";
  // En grupo la invitación la leen todos: ni nombres, ni respuestas, ni el enlace para cambiar la cita de uno.
  if (l.type === "grupo") return { title: l.title, body: l.description || "" };
  const day = dayIn(startIso, g.timezone, g.lang);
  // Lo que lleva un enlace no va en la invitación (la manda Google en nuestro nombre): se lee en el panel.
  const safe = (s: string) => !/https?:|www\.|\b[a-z0-9-]+\.[a-z]{2,}\b/i.test(s);
  return {
    title: `${l.title} · ${g.name}`,
    body: [
      `${day.charAt(0).toUpperCase()}${day.slice(1)}, ${bothHours(startIso, g.timezone, hostTz, g.lang)}`,
      g.company && safe(g.company) ? `${en ? "Company" : "Empresa"}: ${g.company}` : "", g.phone ? `${en ? "Phone" : "Teléfono"}: ${g.phone}` : "",
      list.filter((a) => a.kind !== "web" && safe(a.a)).map((a) => `${a.q}\n${a.a}`).join("\n\n"),
      g.notes && safe(g.notes) ? `${en ? "Notes" : "Comentario"}: ${g.notes}` : "",
      `${en ? "Reschedule or cancel" : "Cambiar la hora o cancelar"}: ${manageUrl(token)}`,
    ].filter(Boolean).join("\n\n"),
  };
}
