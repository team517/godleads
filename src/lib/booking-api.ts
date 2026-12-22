/* Reservas propias: llamadas a la función `booking` (página pública /reunion y Portal › Reuniones). */
import { supabase } from "@/integrations/supabase/client";
import type { BookingPage, BookingRow, CalMeeting, Lang } from "../../supabase/functions/_shared/booking";

export class BookingError extends Error {
  constructor(public code: string, message: string) { super(message); }
}

export async function bookingCall<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("booking", { body });
  if (error) {
    let code = "network", msg = error.message;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    try { const j = await (error as any).context?.json?.(); if (j?.code) { code = j.code; msg = j.error || j.code; } } catch { /* sin cuerpo */ }
    throw new BookingError(code, msg);
  }
  return data as T;
}

export interface PublicInfo { active: boolean; title: string; title_en: string; host_name: string; description: string | null; description_en: string | null; timezone: string; durations: number[]; ask_phone: boolean; max_days: number }
export interface PublicBooking {
  token: string; name: string; email: string; timezone: string; start_at: string; end_at: string; status: "confirmed" | "cancelled"; meeting_url: string | null;
  minutes: number; past: boolean; host_name: string; host_timezone: string; title: string; title_en: string;
}
export interface BookInput { minutes: number; start: string; name: string; email: string; company: string; phone: string; notes: string; timezone: string; lang: Lang; website: string }

export interface PublicApi {
  info(slug: string): Promise<PublicInfo | { active: false }>;
  slots(q: { slug: string; minutes: number } | { token: string }): Promise<string[]>;
  book(slug: string, d: BookInput): Promise<PublicBooking>;
  manage(token: string): Promise<{ booking: PublicBooking; can_move: boolean }>;
  move(token: string, start: string, timezone: string): Promise<PublicBooking>;
  cancel(token: string): Promise<PublicBooking>;
}
export const publicApi: PublicApi = {
  info: (slug) => bookingCall({ action: "info", slug }),
  slots: async (q) => (await bookingCall<{ slots: string[] }>({ action: "slots", ...q })).slots,
  book: async (slug, d) => (await bookingCall<{ booking: PublicBooking }>({ action: "book", slug, ...d })).booking,
  manage: (token) => bookingCall({ action: "manage", token }),
  move: async (token, start, timezone) => (await bookingCall<{ booking: PublicBooking }>({ action: "reschedule", token, start, timezone })).booking,
  cancel: async (token) => (await bookingCall<{ booking: PublicBooking }>({ action: "cancel", token })).booking,
};

/* ---------- Portal ---------- */

export interface AdminSettings {
  page: BookingPage; saved: boolean; is_main: boolean; url: string;
  calendar: { connected: boolean; can_create: boolean; name: string | null; last_error: string | null };
}
export interface AdminApi {
  settings(): Promise<AdminSettings>;
  save(page: BookingPage): Promise<{ page: BookingPage; is_main: boolean; url: string }>;
  preview(): Promise<{ slots: string[]; minutes: number; timezone: string }>;
  hostCancel(id: string): Promise<void>;
  meetings(): Promise<{ meets: CalMeeting[]; books: BookingRow[] }>;
  outcome(meetingId: string, outcome: "show" | "no_show" | null): Promise<void>;
  connect(): Promise<string>;
}
export const adminApi: AdminApi = {
  settings: () => bookingCall({ action: "settings" }),
  save: (page) => bookingCall({ action: "save", page }),
  preview: () => bookingCall({ action: "preview" }),
  hostCancel: async (id) => { await bookingCall({ action: "host_cancel", id }); },
  meetings: async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return { meets: [], books: [] };
    const from = new Date(Date.now() - 90 * 86_400_000).toISOString();
    // Las tablas nuevas no están en types.ts.
    const db = supabase as any; // eslint-disable-line @typescript-eslint/no-explicit-any
    const [m, b] = await Promise.all([
      db.from("gcal_meetings").select("id, event_uid, attendee_email, attendee_name, start_at, end_at, summary, partstat, event_status, outcome, meeting_url, booking_url").eq("user_id", user.id).gte("start_at", from).order("start_at").limit(1000),
      db.from("bookings").select("id, event_uid, name, email, company, phone, notes, timezone, start_at, end_at, status, meeting_url, manage_token, cancelled_by, created_at").eq("user_id", user.id).gte("start_at", from).order("start_at").limit(1000),
    ]);
    if (m.error) throw m.error;
    // Sin la tabla de reservas todavía, se ven igualmente las reuniones de Google.
    return { meets: m.data || [], books: b.error ? [] : b.data || [] };
  },
  outcome: async (id, outcome) => {
    const { gcalCall } = await import("@/components/settings/GoogleCalendarCard");
    await gcalCall({ action: "outcome", id, outcome });
  },
  connect: async () => {
    const { gcalCall } = await import("@/components/settings/GoogleCalendarCard");
    return (await gcalCall<{ url: string }>({ action: "connect_url" })).url;
  },
};
