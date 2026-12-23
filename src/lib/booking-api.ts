/* Reuniones propias: llamadas a la función `booking` (página pública /reunion y Portal › Reuniones). */
import { supabase } from "@/integrations/supabase/client";
import type { BookingRow, Busy, CalMeeting, EventRow, Lang, Week } from "../../supabase/functions/_shared/booking";
import { readFollow, type Follow } from "../../supabase/functions/_shared/booking-follow";
import type { BookingLink, LinkType, Place, QKind, Question } from "../../supabase/functions/_shared/booking-links";

export class BookingError extends Error {
  constructor(public code: string, message: string, public extra: { step?: number; question?: string } = {}) { super(message); }
}

export async function bookingCall<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("booking", { body });
  if (error) {
    let code = "network", msg = "No hay conexión con el servidor. Inténtalo otra vez.", extra = {};
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    try { const j = await (error as any).context?.json?.(); if (j?.code) { code = j.code; msg = j.error || j.code; extra = j; } } catch { /* sin cuerpo */ }
    throw new BookingError(code, msg, extra);
  }
  return data as T;
}

/* ---------- Página pública ---------- */

export interface Face { name: string; photo: string | null }
export interface PublicQuestion { id: string; kind: QKind; text: string; options: string[]; optional?: boolean }
export interface PublicInfo {
  active: true; type: LinkType; title: string; description: string | null; timezone: string; minutes: number; place: Place; address: string | null; max_days: number;
  when: "antes" | "despues"; ask_phone: boolean; hosts: Face[]; questions: PublicQuestion[];
  logo?: string | null; brand?: string | null; color?: string; ask_guests?: boolean; ask_company?: boolean; ask_notes?: boolean;
  /** Los textos del dueño en inglés. */
  en?: Record<string, string>;
}
export interface NoFit { kind: "gracias" | "web" | "yo"; text: string | null; text_en?: string | null; url: string | null }
export interface PublicBooking {
  token: string; name: string; first?: string; email: string; guests?: string[]; timezone: string; start_at: string; end_at: string; status: "confirmed" | "review" | "cancelled"; meeting_url: string | null; minutes: number; past: boolean; confirmed: boolean;
  /** Ha pulsado «Sí» en su calendario, y el enlace para hacerlo en Google Calendar (si su correo puede ser de Google). */
  in_cal?: boolean; cal_url?: string | null;
  title: string; en?: Record<string, string>; type: LinkType; place: Place; address: string | null; host_timezone: string; hosts: Face[]; logo?: string | null; brand?: string | null; color?: string;
}
export interface BookInput { start: string; name: string; first: string; last: string; email: string; guests: string[]; company: string; phone: string; notes: string; timezone: string; lang: Lang; answers: Record<string, string> }
export interface PublicApi {
  info(slug: string): Promise<PublicInfo | { active: false }>;
  slots(q: { slug: string; answers: Record<string, string> } | { token: string }): Promise<{ slots: string[]; nofit?: NoFit }>;
  book(slug: string, d: BookInput): Promise<{ booking?: PublicBooking; nofit?: NoFit }>;
  manage(token: string): Promise<{ booking: PublicBooking; can_move: boolean; slug: string }>;
  confirm(token: string): Promise<PublicBooking>;
  /** Pregunta a Google si ya ha aceptado. */
  rsvp(token: string): Promise<PublicBooking>;
  move(token: string, start: string, timezone: string): Promise<PublicBooking>;
  cancel(token: string): Promise<PublicBooking>;
}
const one = async (body: Record<string, unknown>) => (await bookingCall<{ booking: PublicBooking }>(body)).booking;
export const publicApi: PublicApi = {
  info: (slug) => bookingCall({ action: "info", slug }),
  slots: (q) => bookingCall({ action: "slots", ...q }),
  book: (slug, d) => bookingCall({ action: "book", slug, ...d }),
  manage: (token) => bookingCall({ action: "manage", token }),
  confirm: (token) => one({ action: "confirm", token }),
  rsvp: (token) => one({ action: "rsvp", token }),
  move: (token, start, timezone) => one({ action: "reschedule", token, start, timezone }),
  cancel: (token) => one({ action: "cancel", token }),
};

/* ---------- El enlace de un trabajador ---------- */

export interface CalInfo { id: string; account_id: string; email: string | null; name: string; writable: boolean; check_busy: boolean; is_target: boolean; last_error: string | null }
export interface InviteInfo { name: string; photo: string | null; calendars: CalInfo[] }
export type CalPatch = { check_busy?: boolean; is_target?: true };
export interface InviteApi {
  info(token: string): Promise<InviteInfo>;
  connect(token: string): Promise<string>;
  calendar(token: string, id: string, p: CalPatch): Promise<InviteInfo>;
  remove(token: string, account: string): Promise<InviteInfo>;
}
export const inviteApi: InviteApi = {
  info: (token) => bookingCall({ action: "invite_info", token }),
  connect: async (token) => (await bookingCall<{ url: string }>({ action: "invite_connect", token })).url,
  calendar: (token, id, p) => bookingCall({ action: "invite_calendar", token, id, ...p }),
  remove: (token, account_id) => bookingCall({ action: "invite_remove", token, account_id }),
};

/* ---------- Portal ---------- */

export interface MemberInfo { id: string; name: string; photo: string | null; is_owner: boolean; week: Week | null; timezone: string | null; ready: boolean; bookings: number; invite: { url: string; expires_at: string } | null; calendars: CalInfo[] }
export type LinkInfo = BookingLink & { id: string; url: string; bookings: number };
const tidyLink = (l: LinkInfo): LinkInfo => ({ ...l, follow: readFollow(l.follow) });
export interface Home { members: MemberInfo[]; links: LinkInfo[]; mailboxes: { id: string; email: string }[] }
export interface Preview { slots: string[]; failed: string[]; busy: Record<string, Busy[]> }
export type AiLink = { type?: string; title: string; slug: string; description: string; minutes: number; place: Place; questions: Omit<Question, "id">[] };
export interface MemberInput { id?: string; name: string; photo?: string | null; week?: Week | null; timezone?: string | null }
export interface AdminApi {
  home(): Promise<Home>;
  meetings(): Promise<{ meets: CalMeeting[]; books: BookingRow[]; events?: EventRow[] }>;
  saveLink(l: BookingLink): Promise<LinkInfo>;
  toggleLink(id: string, active: boolean): Promise<void>;
  mainLink(id: string): Promise<void>;
  deleteLink(id: string): Promise<void>;
  preview(l: BookingLink): Promise<Preview>;
  aiLink(text: string): Promise<AiLink>;
  aiQuestions(title: string, description: string | null): Promise<Omit<Question, "id">[]>;
  /** La secuencia entera, en los dos idiomas. */
  aiFollow(l: BookingLink, text: string): Promise<Follow>;
  aiEnglish(f: Follow): Promise<Follow>;
  saveMember(m: MemberInput): Promise<string>;
  removeMember(id: string): Promise<void>;
  invite(id: string): Promise<{ url: string; expires_at: string }>;
  inviteOff(id: string): Promise<void>;
  connect(member: string): Promise<string>;
  setCalendar(member: string, id: string, p: CalPatch): Promise<void>;
  removeAccount(member: string, account: string): Promise<void>;
  outcome(m: { booking: string | null; meeting: string | null; event?: string | null }, o: "show" | "no_show" | null): Promise<void>;
  approve(id: string): Promise<void>;
  decline(id: string): Promise<{ mailed: boolean }>;
  hostCancel(id: string): Promise<void>;
  moveSlots(id: string): Promise<{ slots: string[]; timezone: string }>;
  hostMove(id: string, start: string): Promise<void>;
  freeHosts(id: string): Promise<string[]>;
  transfer(id: string, member: string): Promise<void>;
}
const run = async (action: string, body: Record<string, unknown> = {}) => { await bookingCall({ action, ...body }); };
export const adminApi: AdminApi = {
  home: async () => { const h = await bookingCall<Home>({ action: "home" }); return { ...h, links: h.links.map(tidyLink) }; },
  meetings: async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return { meets: [], books: [] };
    const day = 86_400_000, cut = new Date(Date.now() - day).toISOString(), from = new Date(Date.now() - 365 * day).toISOString();
    // Las tablas nuevas no están en types.ts.
    const db = supabase as any; // eslint-disable-line @typescript-eslint/no-explicit-any
    // Lo que viene y lo que ya pasó, por separado: con muchas pasadas, las próximas no se quedan fuera del tope.
    const read = async (table: string, cols: string) => {
      const q = () => db.from(table).select(cols).eq("user_id", user.id);
      const [next, past] = await Promise.all([q().gte("start_at", cut).order("start_at").limit(1000), q().lt("start_at", cut).gte("start_at", from).order("start_at", { ascending: false }).limit(1000)]);
      return { error: next.error || past.error, data: [...(past.data || []).reverse(), ...(next.data || [])] };
    };
    const [m, b, e] = await Promise.all([
      read("gcal_meetings", "id, event_uid, attendee_email, attendee_name, start_at, end_at, summary, partstat, event_status, outcome, meeting_url, booking_url"),
      read("bookings", "id, event_uid, link_id, member_id, member_ids, link_type, title, place, name, first_name, email, guests, company, phone, notes, answers, timezone, start_at, end_at, status, meeting_url, manage_token, cancelled_by, created_at, partstat, confirmed_at, outcome, outcome_at, follow_state, follow_error"),
      read("booking_events", "id, event_key, event_uid, member_ids, guest_email, guest_name, guests, summary, start_at, end_at, partstat, event_status, meeting_url, outcome"),
    ]);
    if (m.error) throw m.error;
    // Sin la tabla de reservas todavía, se ven igualmente las reuniones de Google.
    return { meets: m.data as CalMeeting[], books: b.error ? [] : b.data as BookingRow[], events: e.error ? [] : e.data as EventRow[] };
  },
  saveLink: async (link) => tidyLink((await bookingCall<{ link: LinkInfo }>({ action: "save_link", link })).link),
  toggleLink: (id, active) => run("toggle_link", { id, active }),
  mainLink: (id) => run("main_link", { id }),
  deleteLink: (id) => run("delete_link", { id }),
  // El logo no cambia las horas: no hace falta mandarlo cada vez.
  preview: (link) => bookingCall({ action: "preview", link: { ...link, logo: null } }),
  aiLink: async (text) => (await bookingCall<{ link: AiLink }>({ action: "ai_link", text })).link,
  aiQuestions: async (title, description) => (await bookingCall<{ questions: Omit<Question, "id">[] }>({ action: "ai_questions", title, description })).questions,
  aiFollow: async (l, text) => readFollow((await bookingCall<{ follow: unknown }>({ action: "ai_follow", text, link: { title: l.title, minutes: l.minutes, place: l.place, follow: l.follow } })).follow),
  aiEnglish: async (follow) => readFollow((await bookingCall<{ follow: unknown }>({ action: "ai_english", follow })).follow),
  saveMember: async (m) => (await bookingCall<{ id: string }>({ action: "save_member", ...m })).id,
  removeMember: (member_id) => run("remove_member", { member_id }),
  invite: (member_id) => bookingCall({ action: "invite", member_id }),
  inviteOff: (member_id) => run("invite_off", { member_id }),
  connect: async (member_id) => (await bookingCall<{ url: string }>({ action: "connect", member_id })).url,
  setCalendar: (member_id, id, p) => run("set_calendar", { member_id, id, ...p }),
  removeAccount: (member_id, account_id) => run("remove_account", { member_id, account_id }),
  outcome: async (m, outcome) => {
    if (m.booking) return run("outcome", { id: m.booking, outcome });
    if (m.event) return run("event_outcome", { id: m.event, outcome });
    const { gcalCall } = await import("@/components/settings/GoogleCalendarCard");
    await gcalCall({ action: "outcome", id: m.meeting, outcome });
  },
  approve: (id) => run("approve", { id }),
  decline: (id) => bookingCall({ action: "decline", id }),
  hostCancel: (id) => run("host_cancel", { id }),
  moveSlots: (id) => bookingCall({ action: "move_slots", id }),
  hostMove: (id, start) => run("host_move", { id, start }),
  freeHosts: async (id) => (await bookingCall<{ free: string[] }>({ action: "free_hosts", id })).free,
  transfer: (id, member_id) => run("transfer", { id, member_id }),
};
