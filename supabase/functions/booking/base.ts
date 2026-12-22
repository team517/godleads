// Piezas comunes de la función `booking`: respuestas, tipos y lectura de equipo, enlaces y calendarios.
import { unipile, UnipileError, type UnipileConfig } from "../_shared/unipile.ts";
import { type UpEvent } from "../_shared/gcal.ts";
import { busyFrom, cleanPage, DEFAULT_PAGE, mergeBusy, unfold, type Busy, type Lang, type Week } from "../_shared/booking.ts";
import { readFollow, newLink, type Answer, type BookingLink, type FollowState, type LinkType, type Place } from "../_shared/booking-links.ts";

export const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};
export const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });
/** Error con código: la página pública pone el texto en el idioma de quien mira. */
export const fail = (code: string, status = 400, error = code, extra: Record<string, unknown> = {}) => json({ code, error, ...extra }, status);
/** Corta la petición con esa respuesta desde cualquier sitio. */
export class Fail extends Error { constructor(public code: string, public status = 400, message = code, public extra: Record<string, unknown> = {}) { super(message); } }
/** No se puede leer o escribir en Google: nunca se ofrecen horas a ciegas. */
export class CalendarDown extends Error {}
// deno-lint-ignore no-explicit-any
export type Admin = any; // eslint-disable-line @typescript-eslint/no-explicit-any

export const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
export const SERVICE_ROLE = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
export const DAY = 86_400_000;
const CACHE_MS = 60_000;
export const NO_CALENDAR = "Conecta un Google Calendar para que se creen las reuniones.";
export const RECONNECT = "La conexión con Google Calendar se ha caído. Vuelve a conectarlo en Reuniones › Equipo.";
export const enc = encodeURIComponent;
export const iso = (t = Date.now()) => new Date(t).toISOString();

export type Member = { id: string; user_id: string; name: string; photo: string | null; is_owner: boolean; removed: boolean; position: number; week: Week | null; timezone: string | null; invite_token: string | null; invite_expires_at: string | null };
export type CalRow = { id: string; user_id: string; member_id: string; account_id: string; account_email: string | null; calendar_id: string; name: string; timezone: string | null; writable: boolean; check_busy: boolean; is_target: boolean; last_error: string | null };
export type Host = { m: Member; cals: CalRow[]; target: CalRow | null };
export type Team = Map<string, Host>;
export type LinkRow = { id: string; user_id: string; slug: string; type: LinkType; is_main: boolean; active: boolean; config: Record<string, unknown> };
export type Booking = {
  id: string; user_id: string; link_id: string | null; member_id: string | null;
  /** Todos a los que ocupa: quien la atiende o, con «todo el equipo», todos. */
  member_ids: string[]; link_type: LinkType; title: string; place: Place; manage_token: string;
  name: string; first_name: string | null; email: string; guests: string[]; company: string | null; phone: string | null; notes: string | null; answers: Answer[]; timezone: string; lang: Lang;
  start_at: string; end_at: string; status: string; cancelled_by: string | null; moves: number; account_id: string | null; calendar_id: string | null; event_id: string | null; event_uid: string | null; meeting_url: string | null;
  partstat: string; confirmed_at: string | null; outcome: string | null; outcome_at: string | null; follow_state: FollowState; follow_error: string | null; follow_error_at: string | null; created_at: string;
};
export type CalEvent = UpEvent & { id: string; transparency?: string };

/* ---------- Base de datos ---------- */

export async function cfgOf(admin: Admin): Promise<UnipileConfig | null> {
  const { data } = await admin.from("linkedin_platform").select("api_key").eq("id", true).maybeSingle();
  return data?.api_key ? { apiKey: data.api_key } : null;
}
export const LINK_COLS = "id, user_id, slug, type, is_main, active, config";
export function linkOf(r: LinkRow): BookingLink {
  const base = newLink(r.type, { members: [] }), c = r.config || {};
  const sched = cleanPage({ ...DEFAULT_PAGE, ...c, slug: r.slug, durations: [Number((c as { minutes?: number }).minutes) || base.minutes] }).page;
  return { ...base, ...(c as Partial<BookingLink>), ...(sched ? { week: sched.week, timezone: sched.timezone } : {}), follow: readFollow((c as Partial<BookingLink>).follow), id: r.id, slug: r.slug, type: r.type, active: r.active && !!sched, is_main: r.is_main };
}
/** El enlace de una dirección: /reunion/<slug>, o el principal si no lleva nada. */
export async function findLink(admin: Admin, slug: string): Promise<LinkRow | null> {
  const q = admin.from("booking_links").select(LINK_COLS);
  const { data, error } = await (slug ? q.eq("slug", slug) : q.eq("is_main", true)).maybeSingle();
  if (error) throw error;
  return data || null;
}
export async function linkById(admin: Admin, id: string | null): Promise<LinkRow | null> {
  if (!id) return null;
  const { data } = await admin.from("booking_links").select(LINK_COLS).eq("id", id).maybeSingle();
  return data || null;
}
export async function loadTeam(admin: Admin, userId: string): Promise<Team> {
  const [{ data: ms, error }, { data: cs, error: e2 }] = await Promise.all([
    admin.from("booking_members").select("*").eq("user_id", userId).eq("removed", false).order("position"),
    admin.from("booking_calendars").select("*").eq("user_id", userId).order("created_at"),
  ]);
  if (error || e2) throw error || e2;
  return new Map(((ms || []) as Member[]).map((m) => {
    const cals = ((cs || []) as CalRow[]).filter((c) => c.member_id === m.id);
    return [m.id, { m, cals, target: cals.find((c) => c.is_target && c.writable) || null }];
  }));
}
/** Las personas del enlace que pueden atender: existen y tienen un calendario donde crear la reunión. */
export const hostsOf = (l: BookingLink, team: Team): Host[] => l.members.map((id) => team.get(id)).filter((h): h is Host => !!h?.target);

/* ---------- Google Calendar ---------- */

export const eventsPath = (c: { account_id: string; calendar_id: string }) => `/${enc(c.account_id)}/calendars/${enc(c.calendar_id)}/events`;

/** Google rechaza la lista si un filtro no le gusta: se prueba de más a menos. Las reuniones que se repiten y
 *  no vengan desplegadas se despliegan aquí: si no, sus horas parecerían libres. */
const LISTS = [{ expand_recurring: true, limit: 50 }, { expand_recurring: true }, { limit: 50 }];
export async function listEvents(cfg: UnipileConfig, c: { account_id: string; calendar_id: string }, from: number, to: number, tz: string | null = null): Promise<CalEvent[]> {
  const get = (query: Record<string, string | number | boolean>) => unipile<{ data?: CalEvent[]; next_cursor?: string | null }>(cfg, "GET", eventsPath(c), { query });
  const refused = (e: unknown, what: string) => {
    if (!(e instanceof UnipileError && (e.status === 400 || e.status === 422))) throw e;
    console.error("booking: lista rechazada", what, e.status, e.type, e.message);
    return e;
  };
  let last: unknown;
  for (const o of LISTS) {
    const q = { start: iso(from), end: iso(to), ...o }, out: CalEvent[] = [];
    try {
      let cursor = "";
      for (let i = 0; i < 40; i++) {
        const r = cursor ? await get({ ...q, cursor }).catch((e) => { refused(e, "página"); return get({ cursor }); }) : await get(q);
        const page = r?.data || [];
        out.push(...page);
        cursor = r?.next_cursor || "";
        if (cursor && page.length) continue;
        return out.filter((e) => !e.is_cancelled).flatMap((e) => unfold(e, tz, from, to));
      }
      throw new CalendarDown("demasiados eventos");
    } catch (e) { last = refused(e, JSON.stringify(o)); }
  }
  throw last;
}

/** Lo ocupado de una persona en TODOS sus calendarios marcados. Si uno no se puede leer, no se sabe si está
 *  libre: esa persona no ofrece horas (las demás del enlace, sí). `skip`: la cita que se está cambiando, que no
 *  se cuenta a sí misma (por eso ni usa ni guarda la copia de hace un momento). */
export async function memberBusy(admin: Admin, cfg: UnipileConfig, h: Host, days: number, fresh: boolean, skip?: Pick<Booking, "event_id" | "event_uid">): Promise<Busy[]> {
  if (!fresh && !skip) {
    const { data } = await admin.from("booking_busy_cache").select("busy, days, at").eq("member_id", h.m.id).maybeSingle();
    if (data && data.days >= days && Date.now() - Date.parse(data.at) < CACHE_MS) return data.busy as Busy[];
  }
  const now = Date.now();
  const lists = await Promise.all(h.cals.filter((c) => c.check_busy || c.is_target).map(async (c) => {
    try {
      // Margen a los lados: así entran también unas vacaciones que empezaron la semana pasada.
      const all = await listEvents(cfg, c, now - 14 * DAY, now + (days + 14) * DAY, c.timezone);
      const l = busyFrom(skip?.event_id ? all.filter((e) => e.id !== skip.event_id && (!e.ical_uid || e.ical_uid !== skip.event_uid)) : all, c.timezone);
      if (c.last_error) await admin.from("booking_calendars").update({ last_error: null }).eq("id", c.id);
      return c.check_busy ? l : [];
    } catch (e) {
      const gone = e instanceof UnipileError && (e.status === 401 || e.status === 404);
      const msg = gone ? RECONNECT : "Google Calendar no responde ahora mismo.";
      console.error("booking: no se puede leer un calendario", e instanceof UnipileError ? `${e.status} ${e.type || ""} ${e.message}` : (e as Error).message);
      await admin.from("booking_calendars").update({ last_error: msg }).eq("id", c.id);
      throw new CalendarDown(msg);
    }
  }));
  const busy = mergeBusy(lists.flat());
  if (!skip) await admin.from("booking_busy_cache").upsert({ member_id: h.m.id, busy, days, at: iso() }, { onConflict: "member_id" });
  return busy;
}
export const forgetBusy = async (admin: Admin, ids: (string | null)[]) => { for (const id of new Set(ids)) if (id) await admin.from("booking_busy_cache").delete().eq("member_id", id); };
