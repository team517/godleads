import { Route, Routes, useSearchParams } from "react-router-dom";
import { AppLayout } from "@/components/layout/AppLayout";
import Reunion from "@/pages/Reunion";
import Reuniones from "@/pages/Reuniones";
import { BookingError, type AdminApi, type CalInfo, type Home, type InviteApi, type LinkInfo, type MemberInfo, type PublicApi, type PublicBooking } from "@/lib/booking-api";
import { freeSlots, type BookingRow, type Busy, type CalMeeting, type EventRow } from "../../../../supabase/functions/_shared/booking";
import { answers, cleanLink, mergeAi, needEnglish, stepText, withEnglish, commonSlots, newLink, pageFor, pickHost, unionSlots, type BookingLink } from "../../../../supabase/functions/_shared/booking-links";

/* Sólo en desarrollo: Reuniones con datos inventados y sin servidor.
   /_diseno/vista/reuniones · el portal (?vacia=1, sin calendario ni enlaces)
   Con &marca=1, la página lleva logo y color propios, y las preguntas después de los datos
   Con &funny=1, la página con nuestra marca y las preguntas al final
   /_diseno/vista/reuniones?publica=1 · la página de reservas (con &cita=x, cambiar o cancelar; con &equipo=x, la del trabajador) */
const H = 3_600_000, now = Date.now(), wait = (ms = 250) => new Promise((r) => setTimeout(r, ms)), P = "/brand/personas";
const slotAt = (d: number, h: number) => new Date(Math.floor(now / 86_400_000) * 86_400_000 + d * 86_400_000 + h * H).toISOString();
const plus = (iso: string, m: number) => new Date(Date.parse(iso) + m * 60_000).toISOString();
const U = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const cal = (id: string, email: string, name: string, o: Partial<CalInfo> = {}): CalInfo => ({ id, account_id: `a-${email}`, email, name, writable: true, check_busy: true, is_target: false, last_error: null, ...o });
const empty = new URLSearchParams(window.location.search).has("vacia");
let members: MemberInfo[] = [
  { id: U(1), name: "Lucía Romero", photo: `${P}/lucia.webp`, is_owner: true, week: null, timezone: null, ready: true, bookings: 14, invite: null, calendars: [cal("c1", "lucia@ejemplo.test", "lucia@ejemplo.test", { is_target: true }), cal("c2", "lucia@ejemplo.test", "Familia"), cal("c3", "lucia@ejemplo.test", "Festivos en España", { writable: false, check_busy: false }), cal("c4", "lucia.personal@ejemplo.test", "lucia.personal@ejemplo.test")] },
  { id: U(2), name: "Marc", photo: `${P}/marc.webp`, is_owner: false, week: null, timezone: null, ready: true, bookings: 7, invite: null, calendars: [cal("c5", "marc@ejemplo.test", "marc@ejemplo.test", { is_target: true })] },
  { id: U(3), name: "Clara", photo: `${P}/clara.webp`, is_owner: false, week: null, timezone: null, ready: true, bookings: 3, invite: null, calendars: [cal("c6", "clara@ejemplo.test", "Trabajo", { is_target: true }), cal("c7", "clara@ejemplo.test", "Clases")] },
  { id: U(4), name: "Pablo", photo: `${P}/pablo.webp`, is_owner: false, week: null, timezone: null, ready: false, bookings: 0, invite: null, calendars: [] },
];
const link = (n: number, l: BookingLink, o: Partial<LinkInfo>): LinkInfo => ({ ...l, active: true, ...o, id: U(100 + n), url: `https://www.funnyleads.com/reunion${o.is_main ? "" : `/${l.slug}`}`, bookings: o.bookings || 0 });
const Q: BookingLink["questions"] = [
  { id: "q1", kind: "opt", text: "¿Cuántas personas sois en ventas?", options: [{ text: "Más de 10", rule: "si" }, { text: "Entre 2 y 10", rule: "si" }, { text: "Estoy solo", rule: "no" }] },
  { id: "q2", kind: "opt", text: "¿Cuándo quieres empezar?", options: [{ text: "Este mes", rule: "si" }, { text: "En 2 o 3 meses", rule: "si" }, { text: "Solo estoy mirando", rule: "no" }] },
  { id: "q3", kind: "web", text: "¿Cuál es la web de tu empresa?", options: [] },
];
const EN: Record<string, string> = {
  "¿Cuántas personas sois en ventas?": "How many people are in your sales team?", "Más de 10": "More than 10", "Entre 2 y 10": "Between 2 and 10", "Estoy solo": "It's just me", "¿Cuándo quieres empezar?": "When would you like to start?", "Este mes": "This month", "En 2 o 3 meses": "In 2 or 3 months", "Solo estoy mirando": "I'm just looking", "¿Cuál es la web de tu empresa?": "What is your company's website?",
  "Demo de Funnyleads": "Funnyleads demo", "Te enseñamos cómo conseguir reuniones con tu cliente ideal y resolvemos tus dudas.": "We'll show you how to book meetings with your ideal customer and answer your questions.",
  "Ayudamos a las empresas a escalar su área comercial con sistemas de captación B2B que combinan estrategia, tecnología e inteligencia artificial para generar oportunidades de negocio de forma constante.": "We help companies scale their sales with B2B lead generation systems that combine strategy, technology and artificial intelligence to create a steady flow of opportunities.",
};
const ids = [U(1), U(2), U(3)];
let links: LinkInfo[] = [
  link(1, newLink("turnos", { members: ids, title: "Demo de Funnyleads" }), { is_main: true, bookings: 14, questions: Q, description: "Te enseñamos cómo conseguir reuniones con tu cliente ideal y resolvemos tus dudas." }),
  link(2, newLink("uno", { members: ids, title: "Llamada con Lucía" }), { minutes: 15, bookings: 6 }),
  link(3, newLink("equipo", { members: ids.slice(0, 2) }), { minutes: 45, bookings: 3 }),
  link(4, newLink("grupo", { members: [U(3)] }), { active: false, bookings: 1 }),
];
const LOGO = (() => { const c = document.createElement("canvas"); c.width = 200; c.height = 200; const g = c.getContext("2d")!; g.fillStyle = "#EA580C"; g.beginPath(); g.arc(100, 100, 98, 0, 7); g.fill(); g.strokeStyle = "#FFFFFF"; g.lineWidth = 16; g.lineCap = "round"; for (const y of [70, 100, 130]) { g.beginPath(); g.moveTo(45, y); g.bezierCurveTo(80, y - 30, 120, y + 30, 155, y); g.stroke(); } return c.toDataURL("image/png"); })();
if (new URLSearchParams(window.location.search).has("marca")) links[0] = { ...links[0], logo: LOGO, brand: "Clínica Brisa", color: "#EA580C", when: "despues", faces: false, questions: Q.map((q) => ({ ...q, options: q.options.map((o) => ({ ...o, rule: "si" })), ...(q.kind === "web" ? { optional: true } : {}) })) };
// Con &funny=1: nuestra marca, quien atiende sin nombre ni foto y las preguntas al final, de una en una.
if (new URLSearchParams(window.location.search).has("funny")) { members[0] = { ...members[0], name: "Tú", photo: null }; links[0] = { ...links[0], type: "uno", members: [U(1)], title: "Funnyleads", brand: "FunnyLeads", when: "despues", ask_company: false, ask_notes: false, description: "Ayudamos a las empresas a escalar su área comercial con sistemas de captación B2B que combinan estrategia, tecnología e inteligencia artificial para generar oportunidades de negocio de forma constante." }; }
if (empty) { links = []; members = [{ ...members[0], ready: false, calendars: [], bookings: 0 }]; }
// La primera semana Lucía tiene las mañanas ocupadas: a esas horas le toca a Marc, y luego a Clara.
const busyOf = (id: string): Busy[] => Array.from({ length: 14 }, (_, d) => (id === U(1) ? [[8, 10.5], [15, 16]] : id === U(2) ? [[9, 10]] : [[11, 12]]).map(([a, b]) => ({ start: Date.parse(slotAt(d, a)), end: Date.parse(slotAt(d, b)) }))).flat();
const slotsFor = (l: BookingLink) => { const by = Object.fromEntries(l.members.filter((m) => members.find((x) => x.id === m)?.ready).map((m) => [m, freeSlots(pageFor(l, members.find((x) => x.id === m)), l.minutes, busyOf(m), Date.now())])); return l.type === "equipo" ? commonSlots(by, l.members) : unionSlots(by); };

const G: [string, string, string | null, string | null, string, number, number, string, string | null, number, string | null, string][] = [
  ["Emma Clarke", "emma@northgate.test", "Northgate Studio", null, "Europe/London", 0, 21, "ACCEPTED", null, 1, "Queremos llegar a clínicas dentales en Mánchester.", "confirmed"],
  ["Marta Ruiz", "marta@quadrant.test", "Quadrant", "+34 600 000 111", "Europe/Madrid", 1, 11, "NEEDS-ACTION", null, 2, null, "confirmed"],
  ["Nora Vidal", "nora@brisa.test", "Brisa", null, "Europe/Madrid", 2, 10, "NEEDS-ACTION", null, 1, null, "review"],
  ["Diego Paredes", "diego@andina.test", "Andina SaaS", null, "America/Bogota", 3, 16, "NEEDS-ACTION", null, 3, null, "confirmed"],
  ["Pablo Navarro", "pablo@ritmo.test", "Ritmo", null, "Europe/Madrid", -1, 10, "ACCEPTED", null, 1, "Venimos de otra herramienta.", "confirmed"],
  ["Sara Prieto", "sara@lumbra.test", "Lumbra", null, "Europe/Madrid", -3, 15, "ACCEPTED", "show", 2, null, "confirmed"],
  ["Tom Bell", "tom@fairway.test", "Fairway", null, "Europe/London", -4, 12, "NEEDS-ACTION", "no_show", 1, null, "confirmed"],
];
// Y unas cuantas más, para ver la pantalla de reuniones llena.
const MORE = "Hugo Serra·Taller Norte,Alba Quintana·Óptica Mira,Leo Hartley·Greenline,Irene Costa·Costa Legal,Raúl Montes·Montes Obra,Julia Reyes·Clínica Alba,Owen Price·Pricewell,Carmen Vega·Vega Foods,Iván Soto·Soto Logística,Lara Pons·Pons Estudio,Max Weber·Nordhaus,Elena Gil·Gil Asesores,Noa Bravo·Bravo Fit,Sergio Luna·Luna Energía".split(",");
MORE.forEach((x, i) => { const [n, c] = x.split("·"), up = i % 2 === 0, past = i % 7 === 1 ? null : i % 5 === 3 ? "no_show" : "show"; G.push([n, `${n.split(" ")[0].normalize("NFD").replace(/[^a-z]/gi, "").toLowerCase()}@${c.normalize("NFD").replace(/[^a-z]/gi, "").toLowerCase()}.test`, c, null, "Europe/Madrid", up ? 1 + Math.floor(i / 3) : -2 - i, 9 + (i * 3) % 9, i % 3 ? "ACCEPTED" : "NEEDS-ACTION", up ? null : past, 1 + (i % 3), null, i === 11 ? "cancelled" : "confirmed"]); });
let books: BookingRow[] = empty ? [] : G.map(([name, email, company, phone, timezone, d, h, partstat, outcome, m, notes, status], i) => ({
  id: `b${i}`, event_uid: `u${i}`, link_id: U(101), member_id: U(m), link_type: "turnos", title: "Demo de Funnyleads", place: "meet", name, first_name: name.split(" ")[0], email, guests: i === 0 ? ["leo@northgate.test", "ana@northgate.test"] : [], company, phone, notes, timezone, start_at: slotAt(d, h), end_at: plus(slotAt(d, h), 30), status, meeting_url: "https://meet.google.com/abc-defg-hij", manage_token: `t${i}`, cancelled_by: null, created_at: slotAt(-6, 9),
  answers: [{ q: Q[0].text, a: i === 2 ? "Estoy solo" : "Más de 10", kind: "opt" }, { q: Q[1].text, a: "Este mes", kind: "opt" }, { q: Q[2].text, a: `${(company || "x").toLowerCase().split(" ")[0]}.test`, kind: "web" }],
  partstat, confirmed_at: i === 0 || i === 3 || i === 7 ? slotAt(-1, 12) : null, outcome, outcome_at: outcome ? plus(slotAt(d, h), 40) : null, follow_state: { conf: { at: plus(slotAt(-6, 9), 3) }, ...(d < 1 ? { r24: { at: slotAt(d - 1, h) } } : {}) }, follow_error: null,
}));
const meets: CalMeeting[] = empty ? [] : [{ id: "mx", event_uid: "ux", attendee_email: "javier@tallio.test", attendee_name: "Javier Gil", start_at: slotAt(3, 9), end_at: slotAt(3, 9.5), summary: "Precios", partstat: "ACCEPTED", event_status: "confirmed", outcome: null, meeting_url: null, booking_url: null }];
// Hechas a mano en el calendario de cada uno, o que les han agendado.
const E = (n: number, who: number[], d: number, h: number, guest: [string, string] | null, summary: string, o: Partial<EventRow> = {}): EventRow => ({ id: `e${n}`, event_key: `k${n}`, event_uid: `k${n}`, member_ids: who.map(U), guest_email: guest?.[1] || null, guest_name: guest?.[0] || null, guests: [], summary, start_at: slotAt(d, h), end_at: plus(slotAt(d, h), 45), partstat: "ACCEPTED", event_status: "confirmed", meeting_url: "https://meet.google.com/abc-defg-hij", outcome: null, ...o });
let events: EventRow[] = empty ? [] : [
  E(1, [2], 0, 20, ["Bruno Salas", "bruno@salas.test"], "Propuesta Salas", { partstat: "NEEDS-ACTION" }), E(2, [1], 1, 9, ["Paula Ferrer", "paula@ferrer.test"], "Revisar contrato", { guests: ["jon@ferrer.test"] }), E(3, [1, 2, 3], 1, 8, null, "Equipo: repaso de la semana"),
  E(4, [3], 2, 12, ["Aitor Lasa", "aitor@lasa.test"], "Llamada con Aitor"), E(5, [2], -1, 12, ["Inés Mora", "ines@mora.test"], "Seguimiento Mora"), E(6, [1, 3], -2, 9, null, "Planificar enero"),
];
const upB = (id: string, o: Partial<BookingRow>) => { books = books.map((b) => (b.id === id ? { ...b, ...o } : b)); };
const upM = (id: string, f: (m: MemberInfo) => Partial<MemberInfo>) => { members = members.map((m) => (m.id === id ? { ...m, ...f(m) } : m)); };
const setCal = (l: CalInfo[], id: string, p: { check_busy?: boolean; is_target?: true }) => l.map((c) => ({ ...c, ...(c.id === id ? p : p.is_target ? { is_target: false } : {}) }));
const sample = async (): Promise<never> => { await wait(); throw new Error("Solo en la vista de ejemplo"); };

const admin: AdminApi = {
  home: async (): Promise<Home> => { await wait(); return structuredClone({ members, links, mailboxes: [{ id: "e1", email: "lucia@ejemplo.test" }, { id: "e2", email: "hola@ejemplo.test" }] }); },
  meetings: async () => { await wait(); return { meets, books, events }; },
  saveLink: async (raw) => {
    await wait(500);
    const c = cleanLink(raw, members.map((m) => m.id));
    if (!c.link) throw new BookingError("invalid", c.error!, { step: c.step });
    if (links.some((x) => x.slug === c.link!.slug && x.id !== raw.id)) throw new BookingError("slug", "Ya tienes otro enlace con ese final. Prueba otro.", { step: 1 });
    const old = links.find((x) => x.id === raw.id), id = old?.id || U(100 + links.length + 1), r: LinkInfo = { ...c.link, id, is_main: old?.is_main || !links.length, url: `https://www.funnyleads.com/reunion/${c.link.slug}`, bookings: old?.bookings || 0 };
    links = old ? links.map((x) => (x.id === id ? r : x)) : [...links, r]; return r;
  },
  toggleLink: async (id, active) => { await wait(); links = links.map((l) => (l.id === id ? { ...l, active } : l)); },
  mainLink: async (id) => { await wait(); links = links.map((l) => ({ ...l, is_main: l.id === id })); },
  deleteLink: async (id) => { await wait(); links = links.filter((l) => l.id !== id); },
  preview: async (l) => { await wait(); return { slots: slotsFor(l), failed: [], busy: Object.fromEntries(l.members.map((m) => [m, busyOf(m)])) }; },
  aiLink: async () => { await wait(900); return { title: "Demo de 30 minutos", slug: "demo-30", description: "Media hora para enseñarte el producto con tus propios datos.", minutes: 30, place: "meet", questions: Q.map(({ id: _i, ...q }) => q) }; },
  aiFollow: async (l) => { await wait(1200); return mergeAi(l.follow, { conf: { es: { subject: "Reunión reservada para el {día}", body: "Hola {nombre},\n\nYa tienes tu reunión el {día} a las {hora}. ¡Nos vemos!\n\nSi no te va bien, elige otra hora aquí: {cambiar}" }, en: { subject: "You're booked for {day}", body: "Hi {name},\n\nYour meeting is on {day} at {time}. See you then!\n\nIf it doesn't suit you, pick another time here: {cambiar}" } }, steps: [
    { when: "antes", mins: 4320, es: { subject: "Recuerda que nos vemos el {día}", body: "Hola {nombre},\n\nRecuerda que tenemos reunión el {día} a las {hora}. ¡No te olvides!\n\nSi no te va bien, elige otra hora aquí: {cambiar}" }, en: { subject: "Remember, we meet on {day}", body: "Hi {name},\n\nRemember we have a meeting on {day} at {time}. Don't forget!\n\nIf it doesn't suit you, pick another time here: {cambiar}" } },
    { when: "antes", mins: 60, es: { subject: "Hoy a las {hora} nos vemos", body: "Hola {nombre},\n\nOye, que hoy a las {hora} tenemos la reunión. Entra por aquí: {enlace}\n\nSi te ha surgido algo, elige otra hora: {cambiar}" }, en: { subject: "See you today at {time}", body: "Hi {name},\n\nJust a nudge: we meet today at {time}. Join here: {link}\n\nIf something came up, pick another time: {cambiar}" } },
    { when: "despues", mins: 60, es: { subject: "Gracias, {nombre}", body: "Hola {nombre},\n\nMuchas gracias por la reunión de hoy. Si te queda alguna duda, responde a este correo." }, en: { subject: "Thank you, {name}", body: "Hi {name},\n\nThank you for today's meeting. If you have any questions, just reply to this email." } },
  ] })!; },
  aiEnglish: async (f) => { await wait(900); return withEnglish(f, Object.fromEntries(needEnglish(f).map((id) => { const t = stepText(f, id, "es"); return [id, { subject: `[EN] ${t.subject}`, body: `[EN] ${t.body}` }]; }))); },
  aiQuestions: async () => { await wait(900); return Q.map(({ id: _i, ...q }) => q); },
  saveMember: async (m) => { await wait(); if (m.id) { upM(m.id, (x) => ({ name: m.name, week: m.week || null, timezone: m.timezone || null, photo: m.photo === undefined ? x.photo : m.photo })); return m.id; } const id = U(10 + members.length); members = [...members, { id, name: m.name, photo: m.photo || null, is_owner: false, week: null, timezone: null, ready: false, bookings: 0, invite: null, calendars: [] }]; return id; },
  removeMember: async (id) => { await wait(); members = members.filter((m) => m.id !== id); },
  invite: async (id) => { await wait(); const invite = { url: "https://www.funnyleads.com/reunion?equipo=ejemplo", expires_at: slotAt(7, 9) }; upM(id, () => ({ invite })); return invite; },
  inviteOff: async (id) => { await wait(); upM(id, () => ({ invite: null })); },
  connect: sample,
  setCalendar: async (m, id, p) => { await wait(); upM(m, (x) => ({ calendars: setCal(x.calendars, id, p) })); },
  removeAccount: async (m, a) => { await wait(); upM(m, (x) => { const calendars = x.calendars.filter((c) => c.account_id !== a); return { calendars, ready: calendars.some((c) => c.is_target) }; }); },
  outcome: async (m, outcome) => { await wait(); if (m.booking) upB(m.booking, { outcome, outcome_at: outcome ? new Date().toISOString() : null }); events = events.map((e) => (e.id === m.event ? { ...e, outcome } : e)); },
  approve: async (id) => { await wait(); upB(id, { status: "confirmed" }); },
  decline: async (id) => { await wait(); upB(id, { status: "cancelled" }); return { mailed: true }; },
  hostCancel: async (id) => { await wait(); upB(id, { status: "cancelled" }); },
  moveSlots: async () => { await wait(); return { slots: slotsFor(links[0]), timezone: "Europe/Madrid" }; },
  hostMove: async (id, s) => { await wait(); upB(id, { start_at: s, end_at: plus(s, 30) }); },
  freeHosts: async () => { await wait(); return [U(1), U(3)]; },
  transfer: async (id, member_id) => { await wait(); upB(id, { member_id }); },
};
const face = (id: string) => { const m = members.find((x) => x.id === id)!; return { name: m.name, photo: m.photo }; };
let mine: PublicBooking = { token: "x", name: "Emma Clarke", email: "emma@northgate.test", timezone: "Europe/London", start_at: slotAt(1, 9), end_at: plus(slotAt(1, 9), 30), status: "confirmed", meeting_url: "https://meet.google.com/abc-defg-hij", minutes: 30, past: false, confirmed: false, in_cal: false, cal_url: "https://calendar.google.com/calendar/", title: "Demo de Funnyleads", type: "turnos", place: "meet", address: null, host_timezone: "Europe/Madrid", hosts: [face(U(1))] };
let looks = 0;
const pub: PublicApi = {
  info: async () => { await wait(); const l = links[0]; return { active: true, type: l.type, title: l.title, description: l.description, timezone: l.timezone, minutes: l.minutes, place: l.place, address: null, max_days: l.max_days, when: l.when, ask_phone: false, hosts: l.faces ? l.members.map(face) : [], questions: l.questions.map((q) => ({ ...q, options: q.options.map((o) => o.text) })), logo: l.logo, brand: l.brand, color: l.color, ask_guests: l.ask_guests, ask_company: l.ask_company, ask_notes: l.ask_notes, en: EN }; },
  slots: async (q) => { await wait(); if ("answers" in q && !answers(links[0], q.answers).fits) return { slots: [], nofit: { kind: "gracias", text: null, url: null } }; return { slots: slotsFor(links[0]) }; },
  book: async (_s, d) => {
    await wait(700);
    if (d.name.trim().length < 2) throw new BookingError("bad_name", "");
    if (!/@.+\./.test(d.email)) throw new BookingError("bad_email", "");
    const t = Date.parse(d.start), free = links[0].members.filter((m) => !busyOf(m).some((b) => b.start < t + 1_800_000 && b.end > t));
    mine = { ...mine, name: d.name, first: d.first, email: d.email, guests: d.guests, logo: links[0].logo, brand: links[0].brand, color: links[0].color, timezone: d.timezone, start_at: d.start, end_at: plus(d.start, 30), hosts: [face(pickHost({ mode: "prioridad", order: links[0].members, free, weights: {}, stats: {}, load: {} })!)] };
    return { booking: mine };
  },
  manage: async () => { await wait(); return { booking: mine, can_move: true, slug: "" }; },
  confirm: async () => { await wait(); mine = { ...mine, confirmed: true }; return mine; },
  // De ejemplo: a la tercera vez que se mira, ya ha aceptado.
  rsvp: async () => { await wait(); if (++looks > 2) mine = { ...mine, in_cal: true, confirmed: true }; return mine; },
  move: async (_t, s, tz) => { await wait(); mine = { ...mine, start_at: s, end_at: plus(s, 30), timezone: tz }; return mine; },
  cancel: async () => { await wait(); mine = { ...mine, status: "cancelled" }; return mine; },
};
let guest = { name: "Marc", photo: `${P}/marc.webp`, calendars: [] as CalInfo[] };
const inv: InviteApi = {
  info: async () => { await wait(); return guest; },
  connect: async () => { await wait(); guest = { ...guest, calendars: structuredClone(members[1]?.calendars || []) }; return `${window.location.pathname}?publica=1&equipo=x&gcal=ok#ejemplo`; },
  calendar: async (_t, id, p) => { await wait(); guest = { ...guest, calendars: setCal(guest.calendars, id, p) }; return guest; },
  remove: async (_t, a) => { await wait(); guest = { ...guest, calendars: guest.calendars.filter((c) => c.account_id !== a) }; return guest; },
};

export default function VistaReuniones() {
  const [q] = useSearchParams();
  if (q.get("publica")) return <Reunion api={pub} invite={inv} />;
  return <Routes><Route element={<AppLayout />}><Route path="*" element={<Reuniones api={admin} />} /></Route></Routes>;
}
