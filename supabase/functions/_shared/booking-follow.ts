// Seguimiento de una reunión (22-12-2026): la confirmación y los pasos que quiera el dueño, cada uno con su
// momento, su mensaje y su botón. Puro y sin red: lo usan la función `booking`, el panel y la ficha.
import { DEFAULT_PAGE, dayIn, differs, hourIn, inZone, tzCity, type Lang } from "./booking.ts";

/** null = el texto de fábrica, en el idioma de quien reserva. "" = lo ha borrado el dueño: no se rellena solo. */
export interface FollowText { on: boolean; subject: string | null; body: string | null; btn?: Btn }
export type When = "antes" | "despues" | "novino";
/** Adónde lleva el botón del correo. Sin elegir, el que pega con el momento. */
export type Btn = "no" | "confirmar" | "entrar" | "cita" | "reservar";
export interface FollowStep extends FollowText { id: string; when: When; /** Minutos antes de empezar o después de acabar. */ mins: number; /** Solo si no ha contestado a ningún correo. */ quiet?: boolean }
export interface Follow { conf: FollowText; crm: { on: boolean }; steps: FollowStep[] }

const M = 60_000, HOUR = 60 * M, DAY = 24 * HOUR;
export const DAY_MIN = 1440, MIN_MINS = 10, MAX_MINS = 30 * DAY_MIN, MAX_STEPS = 10;

export function timeText(mins: number): string {
  const [n, one, many] = mins % DAY_MIN === 0 ? [mins / DAY_MIN, "día", "días"] as const : mins % 60 === 0 ? [mins / 60, "hora", "horas"] as const : [mins, "minuto", "minutos"] as const;
  return `${n} ${n === 1 ? one : many}`;
}
export const whenText = (s: Pick<FollowStep, "when" | "mins">) => `${timeText(s.mins)} ${s.when === "antes" ? "antes" : "después"}`;
export const stepName = (s: Pick<FollowStep, "when" | "mins">) => (s.when === "antes" ? `Recordatorio de ${whenText(s)}` : s.when === "despues" ? `Correo de ${whenText(s)}` : `Si no vino, ${whenText(s)}`);

/* ---------- Textos ---------- */

type Txt = { subject: string; body: string };
const TEXT: Record<Lang, Record<"conf" | "dia" | "hora" | "lejos" | "cerca" | "gracias" | "toque" | "otra", Txt>> = {
  es: {
    conf: { subject: "Nos vemos el {día}", body: "Hola {nombre},\n\nTu reunión está reservada para el {día} a las {hora}.\n\nSi te surge algo, puedes cambiarla desde aquí." },
    dia: { subject: "Mañana hablamos, {nombre}", body: "Hola {nombre},\n\nMañana a las {hora} tenemos la reunión.\n\n¿Te sigue viniendo bien?" },
    hora: { subject: "Empezamos en una hora", body: "Hola {nombre},\n\nEn una hora nos vemos." },
    lejos: { subject: "Nos vemos el {día}", body: "Hola {nombre},\n\nTe recuerdo que tenemos la reunión el {día} a las {hora}.\n\n¿Te sigue viniendo bien?" },
    cerca: { subject: "Nos vemos a las {hora}", body: "Hola {nombre},\n\nNuestra reunión empieza a las {hora}." },
    gracias: { subject: "Gracias por tu tiempo, {nombre}", body: "Hola {nombre},\n\nGracias por la reunión. Si te queda cualquier duda, responde a este correo y la vemos." },
    toque: { subject: "¿Lo vemos, {nombre}?", body: "Hola {nombre},\n\n¿Has podido pensarlo? Si tienes dudas, te llamo cinco minutos." },
    otra: { subject: "¿Buscamos otro momento?", body: "Hola {nombre},\n\nNo hemos podido coincidir. No pasa nada, elige otra hora que te venga mejor." },
  },
  en: {
    conf: { subject: "See you on {día}", body: "Hi {nombre},\n\nYour meeting is booked for {día} at {hora}.\n\nIf something comes up, you can change it here." },
    dia: { subject: "We talk tomorrow, {nombre}", body: "Hi {nombre},\n\nOur meeting is tomorrow at {hora}.\n\nDoes it still work for you?" },
    hora: { subject: "We start in one hour", body: "Hi {nombre},\n\nWe meet in one hour." },
    lejos: { subject: "See you on {día}", body: "Hi {nombre},\n\nA quick reminder of our meeting on {día} at {hora}.\n\nDoes it still work for you?" },
    cerca: { subject: "See you at {hora}", body: "Hi {nombre},\n\nOur meeting starts at {hora}." },
    gracias: { subject: "Thank you for your time, {nombre}", body: "Hi {nombre},\n\nThank you for the meeting. If you have any questions, just reply to this email." },
    toque: { subject: "Any thoughts, {nombre}?", body: "Hi {nombre},\n\nHave you had a chance to think about it? If you have questions, I can call you for five minutes." },
    otra: { subject: "Shall we find another time?", body: "Hi {nombre},\n\nWe missed each other. No problem, pick another time that suits you better." },
  },
};
/** El texto de fábrica depende del momento: «Mañana…» solo si de verdad es un día antes. */
export function defaultText(s: Pick<FollowStep, "when" | "mins"> | null, lang: Lang): Txt {
  const t = TEXT[lang];
  if (!s) return t.conf;
  if (s.when === "novino") return t.otra;
  if (s.when === "despues") return s.mins < DAY_MIN ? t.gracias : t.toque;
  return s.mins === DAY_MIN ? t.dia : s.mins === 60 ? t.hora : s.mins > DAY_MIN ? t.lejos : t.cerca;
}
export const BTNS: Record<When | "conf", Btn[]> = { conf: ["cita", "entrar", "no"], antes: ["confirmar", "entrar", "cita", "no"], despues: ["no", "reservar"], novino: ["reservar", "no"] };
const CTA: Record<Lang, Record<Exclude<Btn, "no">, string>> = {
  es: { confirmar: "Sí, allí estaré", entrar: "Entrar en la reunión", cita: "Ver mi reunión", reservar: "Elegir otra hora" },
  en: { confirmar: "Yes, I'll be there", entrar: "Join the meeting", cita: "View my meeting", reservar: "Pick another time" },
};
export function btnOf(f: Follow, id: string): Btn {
  const s = f.steps.find((x) => x.id === id), own = id === "conf" ? f.conf.btn : s?.btn;
  if (own) return own;
  if (!s) return "cita";
  return s.when === "novino" ? "reservar" : s.when === "despues" ? "no" : s.mins <= 180 ? "entrar" : "confirmar";
}
/** Lo que se manda: lo que haya escrito el dueño o, si no lo ha tocado, el de fábrica. */
export function stepText(f: Follow, id: string, lang: Lang): Txt & { btn: Btn; cta: string | null } {
  const s = f.steps.find((x) => x.id === id) || null, own = id === "conf" ? f.conf : s, d = defaultText(s, lang), btn = btnOf(f, id);
  return { subject: own?.subject ?? d.subject, body: own?.body ?? d.body, btn, cta: btn === "no" ? null : btn === "reservar" && s?.when === "despues" ? (lang === "en" ? "Book another meeting" : "Reservar otra reunión") : CTA[lang][btn] };
}

/* ---------- Variables ---------- */

export interface Vars { name: string; first?: string | null; company: string | null; start_at: string; timezone: string; lang: Lang; host: string; host_tz: string; title?: string; minutes?: number; link?: string | null }
export const VARS: { v: string; t: string }[] = [
  { v: "{nombre}", t: "Su nombre" }, { v: "{nombre completo}", t: "Su nombre completo" }, { v: "{empresa}", t: "Su empresa" }, { v: "{día}", t: "Día de la reunión" }, { v: "{hora}", t: "Hora, en la suya" },
  { v: "{duración}", t: "Cuánto dura" }, { v: "{reunión}", t: "Nombre de la reunión" }, { v: "{enlace}", t: "Enlace de la llamada" }, { v: "{tu nombre}", t: "Quien atiende" },
];
export const firstOf = (name: string) => name.trim().split(/\s+/)[0] || "";
const plain = (s: string) => s.replace(/[{}]/g, "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
const VAR = /\{[^{}\n]{1,40}\}/g, KNOWN = new Set(VARS.map((x) => plain(x.v)));
/** Las que no existen, tal y como están escritas: se avisa antes de guardar para que nadie reciba un «{nombr}». */
export const badVars = (t: string): string[] => [...new Set(t.match(VAR) || [])].filter((x) => !KNOWN.has(plain(x)));
export function fillStep(t: string, v: Vars): string {
  const hour = hourIn(v.start_at, v.timezone), n = v.minutes || 0;
  const val: Record<string, string> = {
    nombre: v.first || firstOf(v.name), "nombre completo": v.name, empresa: v.company || "", dia: dayIn(v.start_at, v.timezone, v.lang),
    hora: differs(v.start_at, v.timezone, v.host_tz) ? `${hour} (${v.lang === "en" ? `${tzCity(v.timezone, "en")} time` : `hora de ${tzCity(v.timezone)}`})` : hour,
    duracion: n ? (n % 60 ? `${n} ${v.lang === "en" ? "minutes" : "minutos"}` : `${n / 60} ${v.lang === "en" ? (n === 60 ? "hour" : "hours") : n === 60 ? "hora" : "horas"}`) : "",
    reunion: v.title || "", enlace: v.link || "", "tu nombre": v.host,
  };
  return t.replace(VAR, (x) => val[plain(x)] ?? x).replace(/[ \t]+([,.!?])/g, "$1").replace(/[ \t]{2,}/g, " ");
}

/* ---------- Leer y revisar ---------- */

const step = (id: string, when: When, mins: number, o: Partial<FollowStep> = {}): FollowStep => ({ id, when, mins, on: true, subject: null, body: null, ...o });
export const defaultFollow = (): Follow => ({
  conf: { on: true, subject: null, body: null }, crm: { on: true },
  steps: [step("r24", "antes", DAY_MIN), step("r1", "antes", 60), step("gr", "despues", 60), step("toc", "despues", 3 * DAY_MIN, { on: false, quiet: true }), step("nov", "novino", 15)],
});
export const sortSteps = (l: FollowStep[]): FollowStep[] => { const g = { antes: 0, despues: 1, novino: 2 }; return [...l].sort((a, b) => g[a.when] - g[b.when] || (a.when === "antes" ? b.mins - a.mins : a.mins - b.mins)); };
/** Uno nuevo, en el primer momento habitual que quede libre. */
export function newStep(f: Follow, when: When): FollowStep {
  const used = new Set(f.steps.filter((s) => s.when === when).map((s) => s.mins)), D = DAY_MIN;
  const opts = when === "antes" ? [D, 60, 30, 2 * D, 3 * D, 180, 7 * D, 15] : when === "despues" ? [60, D, 3 * D, 7 * D, 2 * D, 14 * D] : [15, D, 3 * D, 7 * D, 60];
  let mins = opts.find((m) => !used.has(m)) || D; while (used.has(mins)) mins += D;
  let id = ""; do id = `s${Math.random().toString(36).slice(2, 8)}`; while (f.steps.some((s) => s.id === id));
  return step(id, when, mins);
}

type Raw = Record<string, unknown>;
const obj = (v: unknown): Raw => (v && typeof v === "object" ? (v as Raw) : {});
const text = (v: unknown) => (typeof v === "string" ? v : null);
const btn = (v: unknown, g: When | "conf") => (BTNS[g].includes(v as Btn) ? { btn: v as Btn } : {});
const OLD = ["r24", "r1", "gr", "toc", "nov"];
/** Lo guardado, venga como venga. Los enlaces de antes llevaban cinco pasos fijos, con nombre. */
export function readFollow(raw: unknown): Follow {
  const r = obj(raw), d = defaultFollow(), c = obj(r.conf);
  const merge = <T extends FollowText>(s: T, o: Raw): T => ({ ...s, on: typeof o.on === "boolean" ? o.on : s.on, subject: text(o.subject), body: text(o.body) });
  let steps = d.steps;
  if (Array.isArray(r.steps)) {
    const ids = new Set<string>(); steps = [];
    for (const x of r.steps.slice(0, 3 * MAX_STEPS).map(obj)) {
      const when: When = x.when === "despues" || x.when === "novino" ? x.when : "antes", mins = Math.round(Number(x.mins));
      if (!Number.isFinite(mins) || steps.filter((s) => s.when === when).length >= MAX_STEPS) continue;
      const id = /^[a-z0-9]{1,24}$/.test(String(x.id)) && !["conf", "crm", "inv"].includes(String(x.id)) && !ids.has(String(x.id)) ? String(x.id) : `p${steps.length + 1}${when[0]}`;
      ids.add(id); steps.push(step(id, when, Math.min(MAX_MINS, Math.max(MIN_MINS, mins)), { on: x.on !== false, subject: text(x.subject), body: text(x.body), ...btn(x.btn, when), ...(x.quiet === true && when !== "antes" ? { quiet: true } : {}) }));
    }
  }
  // Un panel sin recargar guarda aún con los nombres de antes: su cambio cuenta.
  steps = steps.map((s) => (OLD.includes(s.id) && r[s.id] ? merge(s, obj(r[s.id])) : s));
  return { conf: { ...merge(d.conf, c), ...btn(c.btn, "conf") }, crm: { on: obj(r.crm).on !== false }, steps: sortSteps(steps) };
}
/** Lo mismo, con los nombres de antes además: para un panel que aún no se ha recargado. */
export function withOld(f: Follow): Follow {
  return { ...f, ...Object.fromEntries(OLD.map((id) => { const s = f.steps.find((x) => x.id === id); return [id, { on: !!s?.on, subject: s?.subject ?? null, body: s?.body ?? null }]; })) };
}
/** Qué le falta a un paso para poder salir, o null. */
export function stepIssue(f: Follow, id: string): { field: "subject" | "body" | "mins"; text: string } | null {
  const s = f.steps.find((x) => x.id === id), t = stepText(f, id, "es");
  if (s?.on && f.steps.some((x) => x.id !== id && x.on && x.when === s.when && x.mins === s.mins)) return { field: "mins", text: "Ya tienes otro a esa hora. Cambia uno de los dos." };
  if (!t.subject.trim()) return { field: "subject", text: "Escribe el asunto." };
  if (!t.body.trim()) return { field: "body", text: "Escribe el mensaje." };
  for (const field of ["subject", "body"] as const) { const x = badVars(t[field])[0]; if (x) return { field, text: `La variable ${x} no existe. Bórrala o elige una de la lista.` }; }
  return null;
}
/** Revisa lo que llega del panel. */
export function cleanFollow(raw: unknown): { follow: Follow; error: string | null } {
  const f = readFollow(raw), line = (v: string | null) => (v === null ? null : v.replace(/\s+/g, " ").trim().slice(0, 160)), para = (v: string | null) => (v === null ? null : v.replace(/\r/g, "").trim().slice(0, 3000));
  // Lo que está apagado y vacío vuelve al texto de fábrica: no estorba para guardar.
  const tidy = <T extends FollowText>(s: T): T => { const subject = line(s.subject), body = para(s.body); return { ...s, subject: s.on ? subject : subject || null, body: s.on ? body : body || null }; };
  const follow: Follow = { conf: tidy(f.conf), crm: f.crm, steps: f.steps.map(tidy) };
  for (const [id, on, name] of [["conf", follow.conf.on, "Email de confirmación"] as const, ...follow.steps.map((s) => [s.id, s.on, stepName(s)] as const)]) {
    const e = on && stepIssue(follow, id);
    if (e) return { follow, error: `${name}: ${e.text.charAt(0).toLowerCase()}${e.text.slice(1)}` };
  }
  return { follow, error: null };
}

/* ---------- Cuándo sale cada uno ---------- */

export type FollowState = Record<string, { at: string; skipped?: boolean } | undefined>;
export interface FollowBooking { status: string; start_at: string; end_at: string; created_at: string; outcome: string | null; outcome_at: string | null; follow_state: FollowState | null; partstat?: string | null; timezone?: string }
/** Al cambiar la hora, los recordatorios vuelven a empezar. La confirmación ya se mandó. */
export const afterMove = (st: FollowState | null): FollowState => (st?.conf ? { conf: st.conf } : {});

/** Cuándo sale un paso, o null si no va a salir (apagado, ya salió, o no tiene sentido en esta cita). */
export function stepAt(f: Follow, b: FollowBooking, id: string): number | null {
  if (b.follow_state?.[id] || b.status !== "confirmed" || b.partstat === "DECLINED") return null;
  const start = Date.parse(b.start_at), end = Date.parse(b.end_at), made = Date.parse(b.created_at);
  if (id === "conf") return f.conf.on ? made : null;
  const s = f.steps.find((x) => x.id === id);
  if (!s?.on) return null;
  const ms = s.mins * M, told = Date.parse(b.outcome_at || b.end_at);
  // Quien reserva para dentro de un rato no necesita un recordatorio nada más reservar.
  if (s.when === "antes") return start - ms > made + Math.min(6 * HOUR, ms / 2) ? start - ms : null;
  if (s.when === "novino") return b.outcome === "no_show" ? told + ms : null;
  if (b.outcome !== "show") return null;
  // Esperan a que se marque que vino. Si se marca tarde, se corren todos por igual: no salen dos seguidos.
  const first = Math.min(...f.steps.filter((x) => x.on && x.when === "despues").map((x) => x.mins)) * M;
  return end + ms + Math.max(0, told - end - first);
}
/** El último momento en que aún tiene sentido mandarlo: pasado ese margen, se salta. */
export function stepUntil(f: Follow, b: FollowBooking, id: string): number {
  const start = Date.parse(b.start_at), s = f.steps.find((x) => x.id === id);
  if (!s) return Math.min(Date.parse(b.created_at) + 3 * HOUR, start);
  // «En una hora» ya no es verdad a falta de veinte minutos. Los muy cortos valen casi hasta que empieza.
  if (s.when === "antes") return start - s.mins * M + (s.mins <= 30 ? (s.mins - 2) * M : Math.min(6 * HOUR, (s.mins * M) / 2));
  // Un paso recién añadido no se manda a quien vino hace semanas.
  return (stepAt(f, b, id) ?? 0) + DAY;
}
export function dueStep(f: Follow, b: FollowBooking, now: number): string | null {
  const ok = (id: string) => { const at = stepAt(f, b, id); return at !== null && at <= now && now <= stepUntil(f, b, id); };
  if (ok("conf")) return "conf";
  const start = Date.parse(b.start_at), on = f.steps.filter((s) => s.on);
  // De los de antes, solo el más cercano a la reunión: si se junta alguno atrasado, ya no hace falta.
  const near = on.filter((s) => s.when === "antes" && (start - s.mins * M <= now || b.follow_state?.[s.id])).sort((a, c) => a.mins - c.mins)[0];
  if (near && ok(near.id)) {
    // «Mañana a las…» solo si de verdad es otro día para quien lo recibe.
    const tz = b.timezone || DEFAULT_PAGE.timezone;
    if (near.mins < DAY_MIN || inZone(now, tz).day !== inZone(start, tz).day) return near.id;
  }
  return sortSteps(on).find((s) => s.when !== "antes" && ok(s.id))?.id || null;
}
