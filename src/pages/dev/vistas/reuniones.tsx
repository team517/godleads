import { Route, Routes, useSearchParams } from "react-router-dom";
import { AppLayout } from "@/components/layout/AppLayout";
import Reunion from "@/pages/Reunion";
import Reuniones from "@/pages/Reuniones";
import { BookingError, type AdminApi, type PublicApi, type PublicBooking } from "@/lib/booking-api";
import { DEFAULT_PAGE, cleanPage, freeSlots, type BookingPage, type BookingRow, type CalMeeting } from "../../../../supabase/functions/_shared/booking";

/* Sólo en desarrollo: Reuniones con datos inventados y sin servidor.
   /_diseno/vista/reuniones · el portal (?tab=pasadas|horario)
   /_diseno/vista/reuniones?publica=1 · la página de reservas (con &cita=x, cambiar o cancelar) */
const H = 3_600_000, now = Date.now(), wait = (ms = 250) => new Promise((r) => setTimeout(r, ms));
const slotAt = (d: number, h: number) => new Date(Math.floor(now / 86_400_000) * 86_400_000 + d * 86_400_000 + h * H).toISOString();
const plus = (iso: string, m: number) => new Date(Date.parse(iso) + m * 60_000).toISOString();
let page: BookingPage = { ...DEFAULT_PAGE, active: true, host_name: "Funnyleads", description: "Media hora para ver cómo captas clientes hoy y qué montaríamos contigo.", durations: [30, 45], blocked: ["2026-12-25", "2027-01-01"], notice_hours: 4 };

const P: [string, string, string, string | null, string, number, number, CalMeeting["partstat"], CalMeeting["outcome"], string | null][] = [
  ["Emma Clarke", "emma@northgate.test", "Northgate Studio", null, "Europe/London", 1, 9, "ACCEPTED", null, "Queremos llegar a clínicas dentales en Mánchester."],
  ["Marta Ruiz", "marta@quadrant.test", "Quadrant", "+34 600 000 111", "Europe/Madrid", 1, 11, "NEEDS-ACTION", null, null],
  ["Diego Paredes", "diego@andina.test", "Andina SaaS", null, "America/Bogota", 3, 16, "NEEDS-ACTION", null, null],
  ["Hana Mori", "hana@kitsune.test", "Kitsune", null, "Asia/Tokyo", 6, 16, "ACCEPTED", null, null],
  ["Pablo Navarro", "pablo@ritmo.test", "Ritmo", null, "Europe/Madrid", -1, 10, "ACCEPTED", null, "Venimos de otra herramienta."],
  ["Sara Prieto", "sara@lumbra.test", "Lumbra", null, "Europe/Madrid", -3, 15, "ACCEPTED", "show", null],
  ["Tom Bell", "tom@fairway.test", "Fairway", null, "Europe/London", -4, 12, "NEEDS-ACTION", "no_show", null],
];
let books: BookingRow[] = P.map(([name, email, company, phone, timezone, d, h, , , notes], i) => ({ id: `b${i}`, event_uid: `u${i}`, name, email, company, phone, notes, timezone, start_at: slotAt(d, h), end_at: plus(slotAt(d, h), 30), status: "confirmed", meeting_url: "https://meet.google.com/abc-defg-hij", manage_token: `t${i}`, cancelled_by: null, created_at: slotAt(-6, 9) }));
let meets: CalMeeting[] = [
  ...P.map(([, email, , , , d, h, partstat, outcome], i) => ({ id: `m${i}`, event_uid: `u${i}`, attendee_email: email, attendee_name: null, start_at: slotAt(d, h), end_at: plus(slotAt(d, h), 30), summary: null, partstat, event_status: "confirmed", outcome, meeting_url: "https://meet.google.com/abc-defg-hij", booking_url: null })),
  { id: "mx", event_uid: "ux", attendee_email: "javier@tallio.test", attendee_name: "Javier Gil", start_at: slotAt(3, 9), end_at: slotAt(3, 9.5), summary: "Precios", partstat: "ACCEPTED", event_status: "confirmed", outcome: null, meeting_url: null, booking_url: null },
];
const busy = () => books.filter((b) => b.status === "confirmed").map((b) => ({ start: Date.parse(b.start_at), end: Date.parse(b.end_at) }));

const admin: AdminApi = {
  settings: async () => { await wait(); return { page, saved: true, is_main: true, url: "https://www.funnyleads.com/reunion", calendar: { connected: true, can_create: true, name: "yo@ejemplo.test", last_error: null } }; },
  save: async (p) => { await wait(); const r = cleanPage(p); if (!r.page) throw new BookingError("invalid", r.error!); page = r.page; return { page, is_main: true, url: "https://www.funnyleads.com/reunion" }; },
  preview: async () => { await wait(); return { slots: freeSlots(page, page.durations[0], busy(), Date.now()), minutes: page.durations[0], timezone: page.timezone }; },
  hostCancel: async (id) => { await wait(); books = books.map((b) => (b.id === id ? { ...b, status: "cancelled" } : b)); },
  meetings: async () => { await wait(); return { meets, books }; },
  outcome: async (id, outcome) => { await wait(); meets = meets.map((m) => (m.id === id ? { ...m, outcome } : m)); },
  connect: async () => { throw new Error("Solo en la vista de ejemplo"); },
};
let mine: PublicBooking = { token: "x", name: "Emma Clarke", email: "emma@northgate.test", timezone: "Europe/London", start_at: slotAt(1, 9), end_at: plus(slotAt(1, 9), 30), status: "confirmed", meeting_url: "https://meet.google.com/abc-defg-hij", minutes: 30, past: false, host_name: "Funnyleads", host_timezone: "Europe/Madrid", title: page.title, title_en: "Meeting with Funnyleads" };
const pub: PublicApi = {
  info: async () => { await wait(); return { active: true, title: page.title, title_en: page.title_en || "Meeting with Funnyleads", host_name: page.host_name, description: page.description, description_en: page.description_en, timezone: page.timezone, durations: page.durations, ask_phone: page.ask_phone, max_days: page.max_days }; },
  slots: async (q) => { await wait(); return freeSlots(page, "minutes" in q ? q.minutes : 30, busy(), Date.now()); },
  book: async (_s, d) => {
    await wait(700);
    if (d.name.trim().length < 2) throw new BookingError("bad_name", "");
    if (!/@.+\./.test(d.email)) throw new BookingError("bad_email", "");
    mine = { ...mine, name: d.name, email: d.email, timezone: d.timezone, start_at: d.start, end_at: plus(d.start, d.minutes), minutes: d.minutes }; return mine;
  },
  manage: async () => { await wait(); return { booking: mine, can_move: true }; },
  move: async (_t, s, tz) => { await wait(); mine = { ...mine, start_at: s, end_at: plus(s, mine.minutes), timezone: tz }; return mine; },
  cancel: async () => { await wait(); mine = { ...mine, status: "cancelled" }; return mine; },
};

export default function VistaReuniones() {
  const [q] = useSearchParams();
  if (q.get("publica")) return <Reunion api={pub} />;
  return <Routes><Route element={<AppLayout />}><Route path="*" element={<Reuniones api={admin} />} /></Route></Routes>;
}
