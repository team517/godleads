// Calendly desde el Unibox (04-12-2026): lógica pura, sin red, para poder probarla.
//   · elegir el hueco: la hora que pidió el lead si está libre (o la más cercana ese día), el día que
//     pidió, o el primer hueco libre a partir de mañana;
//   · los invitados: las demás personas del correo (Para y CC), nunca nosotros ni el propio lead;
//   · las respuestas a las preguntas del tipo de evento (las propone la IA; aquí se validan);
//   · el correo que se deja como borrador para que acepte la invitación.

export interface CalendlyQuestion {
  name: string;
  type: string; // string | text | phone_number | single_select | multi_select
  position: number;
  enabled?: boolean;
  required?: boolean;
  answer_choices?: string[] | null;
}
export interface QA { question: string; answer: string; position: number }

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;

/** Correos que aparecen en un texto (cabeceras «Nombre <a@b.com>, c@d.com», etc.), en minúsculas y sin repetir. */
export function extractEmails(text: string | null | undefined): string[] {
  const out: string[] = [];
  for (const m of String(text || "").match(EMAIL_RE) || []) {
    const e = m.toLowerCase().replace(/^[.]+|[.]+$/g, "");
    if (!out.includes(e)) out.push(e);
  }
  return out;
}

/** Invitados: Para + CC (+ los que la IA vio en el cuerpo), sin el lead, sin nuestros buzones ni robots. Máx. 10 (límite de Calendly). */
export function guestsFrom(sources: (string | null | undefined)[], exclude: string[]): string[] {
  const ex = new Set(exclude.map((e) => String(e || "").toLowerCase().trim()).filter(Boolean));
  const robot = /^(no-?reply|noreply|donotreply|do-not-reply|mailer-daemon|postmaster|notifications?)@|@(calendly\.com|google\.com|zoom\.us)$/i;
  const out: string[] = [];
  for (const s of sources) for (const e of extractEmails(s)) {
    if (ex.has(e) || robot.test(e) || out.includes(e)) continue;
    out.push(e);
  }
  return out.slice(0, 10);
}

/* ── Fechas en la zona horaria del calendario ─────────────────────────────────────────────────────────── */
function parts(ms: number, tz: string) {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" });
  const p: Record<string, string> = {};
  for (const x of f.formatToParts(new Date(ms))) p[x.type] = x.value;
  return { y: +p.year, mo: +p.month, d: +p.day, h: +p.hour % 24, mi: +p.minute, s: +p.second };
}
/** «YYYY-MM-DD» del instante en esa zona. */
export function localDay(iso: string | number, tz: string): string {
  const p = parts(typeof iso === "number" ? iso : Date.parse(iso), tz);
  return `${p.y}-${String(p.mo).padStart(2, "0")}-${String(p.d).padStart(2, "0")}`;
}
export function localHour(iso: string, tz: string): number {
  const p = parts(Date.parse(iso), tz);
  return p.h + p.mi / 60;
}
/** «YYYY-MM-DDTHH:mm» en hora local de `tz` → ISO UTC. */
export function localToUtc(local: string, tz: string): string | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{1,2}):(\d{2})/.exec(String(local || "").trim());
  if (!m) return null;
  const want = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  let guess = want;
  for (let i = 0; i < 3; i++) {
    const p = parts(guess, tz);
    const seen = Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi);
    guess += want - seen;
  }
  return new Date(guess).toISOString();
}

export interface SlotPref { start?: string | null; day?: string | null }
export interface SlotPick { start: string; how: "exact" | "near" | "day" | "next" }

/**
 * Elige el hueco. `slots` son los start_time de /event_type_available_times (UTC).
 *  · con hora pedida: esa hora exacta si está libre; si no, la más cercana de ese mismo día; si ese día
 *    no hay nada, el primer hueco después;
 *  · con día pedido: el primero de ese día desde las 9:00 (o el primero de ese día, o el siguiente);
 *  · sin nada: el primer hueco a partir de `minLeadHours` (por defecto, desde mañana a primera hora).
 */
export function pickSlot(slots: string[], pref: SlotPref, tz: string, nowMs = Date.now(), minLeadHours = 12): SlotPick | null {
  const avail = [...new Set(slots)].filter((s) => Date.parse(s) >= nowMs + 15 * 60_000).sort((a, b) => Date.parse(a) - Date.parse(b));
  if (!avail.length) return null;
  if (pref.start && Number.isFinite(Date.parse(pref.start))) {
    const want = Date.parse(pref.start);
    const exact = avail.find((s) => Math.abs(Date.parse(s) - want) < 60_000);
    if (exact) return { start: exact, how: "exact" };
    const day = localDay(want, tz);
    const same = avail.filter((s) => localDay(s, tz) === day);
    if (same.length) return { start: same.reduce((a, b) => (Math.abs(Date.parse(b) - want) < Math.abs(Date.parse(a) - want) ? b : a)), how: "near" };
    const after = avail.find((s) => Date.parse(s) > want);
    return { start: after || avail[0], how: "next" };
  }
  if (pref.day && /^\d{4}-\d{2}-\d{2}$/.test(pref.day)) {
    const same = avail.filter((s) => localDay(s, tz) === pref.day);
    if (same.length) return { start: same.find((s) => localHour(s, tz) >= 9) || same[0], how: "day" };
    const after = avail.find((s) => localDay(s, tz) > pref.day!);
    return { start: after || avail[0], how: "next" };
  }
  // Sin preferencia: nada de «dentro de 20 minutos»; desde mañana, a partir de las 9:00 si se puede.
  const from = avail.filter((s) => Date.parse(s) >= nowMs + minLeadHours * 3600_000);
  const pool = from.length ? from : avail;
  return { start: pool.find((s) => localHour(s, tz) >= 9 && localHour(s, tz) < 19) || pool[0], how: "next" };
}

/* ── Preguntas del tipo de evento ─────────────────────────────────────────────────────────────────────── */
const pickRandom = <T,>(xs: T[], rnd: () => number) => xs[Math.floor(rnd() * xs.length) % xs.length];

/**
 * Respuestas para POST /invitees. La IA propone `ai` (pregunta → respuesta); aquí se valida:
 * las de opciones tienen que ser una opción real (si no, una al azar), las obligatorias nunca van
 * vacías y el teléfono solo se pone si lo tenemos. Las preguntas desactivadas no se envían.
 */
export function fillAnswers(
  questions: CalendlyQuestion[] | null | undefined,
  ai: Record<string, unknown> | null | undefined,
  ctx: { company?: string | null; phone?: string | null; lang?: string | null } = {},
  rnd: () => number = Math.random,
): { answers: QA[]; missing: string[] } {
  const answers: QA[] = [];
  const missing: string[] = [];
  const en = String(ctx.lang || "es").startsWith("en");
  const byKey = new Map<string, string>();
  for (const [k, v] of Object.entries(ai || {})) byKey.set(k.trim().toLowerCase(), String(v ?? "").trim());
  for (const q of [...(questions || [])].filter((x) => x && x.enabled !== false).sort((a, b) => a.position - b.position)) {
    let a = byKey.get(String(q.name).trim().toLowerCase()) || "";
    const choices = (q.answer_choices || []).filter(Boolean);
    if (q.type === "single_select" && choices.length) {
      const hit = choices.find((c) => c.toLowerCase() === a.toLowerCase());
      a = hit || (q.required || a ? pickRandom(choices, rnd) : "");
    } else if (q.type === "multi_select" && choices.length) {
      const hits = a.split(/\n|;|,/).map((x) => x.trim().toLowerCase()).map((x) => choices.find((c) => c.toLowerCase() === x)).filter(Boolean) as string[];
      a = hits.length ? [...new Set(hits)].join("\n") : (q.required || a ? pickRandom(choices, rnd) : "");
    } else if (q.type === "phone_number") {
      const ph = String(a || ctx.phone || "").replace(/[^\d+]/g, "");
      a = ph.length >= 7 ? (ph.startsWith("+") ? ph : `+34${ph.replace(/^0+/, "")}`) : "";
    } else if (!a && q.required) {
      a = ctx.company
        ? (en ? `${ctx.company}: we'd like to see how you can help us.` : `${ctx.company}: queremos ver cómo nos podéis ayudar.`)
        : (en ? "We'd like to see how you can help us." : "Queremos ver cómo nos podéis ayudar.");
    }
    if (a) answers.push({ question: q.name, answer: a.slice(0, 1000), position: q.position });
    else if (q.required) missing.push(q.name);
  }
  return { answers, missing };
}

/* ── Ubicación ────────────────────────────────────────────────────────────────────────────────────────── */
const CONFERENCE = ["google_conference", "zoom_conference", "microsoft_teams_conference", "webex_conference", "gotomeeting_conference"];
/** La ubicación que se manda (tiene que ser una de las del tipo de evento); null = no mandar ninguna. */
export function pickLocation(locations: { kind: string; location?: string | null }[] | null | undefined, poolingType?: string | null): { kind: string; location?: string } | null {
  if (poolingType === "round_robin" || !locations?.length) return null;
  const conf = locations.find((l) => CONFERENCE.includes(l.kind));
  if (conf) return { kind: conf.kind };
  const fixed = locations.find((l) => (l.kind === "physical" || l.kind === "custom") && l.location);
  if (fixed) return { kind: fixed.kind, location: String(fixed.location) };
  const inbound = locations.find((l) => l.kind === "inbound_call");
  if (inbound) return { kind: "inbound_call" };
  return { kind: locations[0].kind, ...(locations[0].location ? { location: String(locations[0].location) } : {}) };
}

/* ── Correo para que acepte la invitación ─────────────────────────────────────────────────────────────── */
export function fmtWhen(iso: string, tz: string, lang = "es"): string {
  const en = lang.startsWith("en");
  const d = new Date(iso);
  const day = new Intl.DateTimeFormat(en ? "en-GB" : "es-ES", { timeZone: tz, weekday: "long", day: "numeric", month: "long" }).format(d);
  const time = new Intl.DateTimeFormat("es-ES", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
  // Sin «(hora de Berlin)»: la hora es la del calendario y el lead la ve en su zona en la invitación.
  return en ? `on ${day} at ${time}` : `el ${day} a las ${time}`;
}

export function confirmationEmail(o: { firstName?: string | null; iso: string; tz: string; lang?: string | null; guests?: string[]; senderName?: string | null; moved?: boolean }): string {
  const en = String(o.lang || "es").startsWith("en");
  const name = String(o.firstName || "").trim().split(/\s+/)[0];
  const when = fmtWhen(o.iso, o.tz, en ? "en" : "es");
  const guests = (o.guests || []).length;
  const sign = String(o.senderName || "").trim();
  if (en) {
    return [
      `Hi${name ? ` ${name}` : ""},`,
      "",
      `${o.moved ? "That exact time was taken, so I've booked the closest one I had" : "Done! I've booked our call"} ${when}. You should have the calendar invitation in your inbox${guests ? ` (I've also added ${guests === 1 ? "the person you copied" : "the people you copied"})` : ""}: just accept it and it'll be in your calendar.`,
      "",
      "If that time doesn't work for you, tell me and we'll move it.",
      "",
      `Talk soon${sign ? `,\n${sign}` : "!"}`,
    ].join("\n");
  }
  return [
    `Hola${name ? ` ${name}` : ""},`,
    "",
    `${o.moved ? "Esa hora ya estaba ocupada, así que te he reservado la más cercana que tenía" : "¡Hecho! Te he reservado la reunión"} ${when}. Te acaba de llegar la invitación al correo${guests ? ` (también ${guests === 1 ? "a la persona que has puesto en copia" : "a las personas que has puesto en copia"})` : ""}: acéptala y te quedará en el calendario.`,
    "",
    "Si al final no te va bien esa hora, dímelo y la movemos.",
    "",
    `Un saludo${sign ? `,\n${sign}` : "."}`,
  ].join("\n");
}

export const replySubject = (s: string | null | undefined) => {
  const t = String(s || "").trim();
  return /^(re|aw|rv|res)\s*:/i.test(t) ? t : `Re: ${t}`.trim();
};

/** Lo que devuelve la IA, saneado (nunca se fía de su JSON). */
export interface AiPlan {
  wants_meeting: boolean;
  start_local: string | null;
  day: string | null;
  first_name: string | null;
  last_name: string | null;
  company: string | null;
  phone: string | null;
  language: string;
  guests: string[];
  answers: Record<string, string>;
}
export function parseAiPlan(raw: string): AiPlan {
  let j: any = {};
  try {
    const txt = String(raw || "").replace(/^```(?:json)?\s*|\s*```$/g, "");
    const s = txt.indexOf("{"), e = txt.lastIndexOf("}");
    j = JSON.parse(s >= 0 && e > s ? txt.slice(s, e + 1) : txt);
  } catch { j = {}; }
  const str = (v: unknown) => (typeof v === "string" && v.trim() && !/^(null|none|n\/a)$/i.test(v.trim()) ? v.trim() : null);
  const answers: Record<string, string> = {};
  if (j.answers && typeof j.answers === "object") for (const [k, v] of Object.entries(j.answers)) if (v != null) answers[k] = String(v);
  const startLocal = str(j.start_local);
  const day = str(j.day);
  return {
    wants_meeting: j.wants_meeting === true || j.wants_meeting === "true",
    start_local: startLocal && /^\d{4}-\d{2}-\d{2}[T ]\d{1,2}:\d{2}/.test(startLocal) ? startLocal : null,
    day: day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : (startLocal ? startLocal.slice(0, 10) : null),
    first_name: str(j.first_name), last_name: str(j.last_name), company: str(j.company), phone: str(j.phone),
    language: (str(j.language) || "es").slice(0, 2).toLowerCase(),
    guests: Array.isArray(j.guests) ? extractEmails(j.guests.join(" ")) : [],
    answers,
  };
}
