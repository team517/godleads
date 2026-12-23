// Trae a Portal › Reuniones lo que el equipo tiene en Google Calendar sin haber pasado por un enlace.
import { UnipileError } from "../_shared/unipile.ts";
import { diffEvents, EVENTS_DAYS, teamEvents, type CalRead, type SavedEvent } from "../_shared/booking-events.ts";
import { cfgOf, DAY, iso, listEvents, loadTeam, RECONNECT, type Admin } from "./base.ts";

const COLS = "id, event_key, event_uid, member_ids, guest_email, guest_name, guests, summary, start_at, end_at, partstat, event_status, meeting_url, outcome, outcome_at";

async function importFor(admin: Admin, userId: string, cfg: NonNullable<Awaited<ReturnType<typeof cfgOf>>>): Promise<number> {
  const now = Date.now(), team = [...(await loadTeam(admin, userId)).values()];
  const cals = team.flatMap((h) => h.cals.filter((c) => c.check_busy || c.is_target));
  const failed = new Set<string>();
  const [reads, { data: boxes }, { data: user }, { data: saved, error }] = await Promise.all([
    Promise.all(cals.map(async (c): Promise<CalRead | null> => {
      try { return { member_id: c.member_id, email: c.account_email, timezone: c.timezone, events: await listEvents(cfg, c, now - DAY, now + EVENTS_DAYS * DAY, c.timezone) }; }
      catch (e) {
        failed.add(c.member_id);
        if (e instanceof UnipileError && (e.status === 401 || e.status === 404)) await admin.from("booking_calendars").update({ last_error: RECONNECT }).eq("id", c.id);
        console.error("booking: reuniones del equipo", e instanceof UnipileError ? e.status : (e as Error).message);
        return null;
      }
    })),
    admin.from("email_accounts").select("email").eq("user_id", userId).limit(1000),
    admin.auth.admin.getUserById(userId),
    admin.from("booking_events").select(COLS).eq("user_id", userId).gt("start_at", iso(now - 2 * DAY)).limit(1000),
  ]);
  if (error) throw error;
  const own = [...((boxes || []) as { email: string }[]).map((b) => b.email), ...(user?.user?.email ? [user.user.email] : [])];
  const watched = new Set(cals.map((c) => c.member_id)), read = new Set([...watched].filter((m) => !failed.has(m)));
  const { save, cancel, forget } = diffEvents(teamEvents(reads.filter((r): r is CalRead => !!r), own, now), (saved || []) as SavedEvent[], read, watched, now);
  if (save.length) { const { error: e } = await admin.from("booking_events").upsert(save.map((s) => ({ ...s, user_id: userId, updated_at: iso() })), { onConflict: "user_id,event_key" }); if (e) throw e; }
  if (cancel.length) await admin.from("booking_events").update({ event_status: "cancelled", updated_at: iso() }).in("id", cancel);
  if (forget.length) await admin.from("booking_events").delete().in("id", forget);
  return save.length + cancel.length + forget.length;
}

/** Todos los equipos, uno detrás de otro. Si uno falla, los demás siguen. */
export async function importEvents(admin: Admin, deadline: number): Promise<number> {
  const cfg = await cfgOf(admin);
  if (!cfg) return 0;
  const { data } = await admin.from("booking_calendars").select("user_id");
  let n = 0;
  for (const id of new Set(((data || []) as { user_id: string }[]).map((c) => c.user_id))) {
    if (Date.now() > deadline) break;
    try { n += await importFor(admin, id, cfg); } catch (e) { console.error("booking: reuniones del equipo", (e as Error)?.message || e); }
  }
  return n;
}
