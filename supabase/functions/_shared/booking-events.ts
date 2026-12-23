// Las reuniones que hay en los Google Calendar del equipo sin haber salido de un enlace: las que crea cada uno a
// mano y las que otros les agendan. Puro: aquí solo se decide qué es una reunión, con quién y quién la atiende.
import { isExternalAttendee, unipileEventToIcs, type UpEvent } from "./gcal.ts";

const DAY = 86_400_000;
/** Hasta cuándo se miran, y las que se repiten: solo las próximas, para que una de cada semana no llene la lista. */
export const EVENTS_DAYS = 60, REPEAT_DAYS = 14;

export interface TeamEvent {
  event_key: string; event_uid: string; member_ids: string[]; guest_email: string | null; guest_name: string | null; guests: string[];
  summary: string | null; start_at: string; end_at: string | null; partstat: string; event_status: string; meeting_url: string | null;
}
export interface CalRead { member_id: string; email: string | null; timezone: string | null; events: UpEvent[] }

/** `reads` va en el orden del equipo; `own`: correos nuestros. Una reunión que está en varios calendarios sale una vez. */
export function teamEvents(reads: CalRead[], own: Iterable<string>, now: number): TeamEvent[] {
  const mine = new Set([...own].map((e) => e.toLowerCase())), who = new Map<string, string>();
  for (const r of reads) {
    const add = (e?: string | null) => { if (e) { const m = e.toLowerCase(); mine.add(m); if (!who.has(m)) who.set(m, r.member_id); } };
    add(r.email);
    for (const e of r.events) for (const a of e.attendees || []) if (a.is_self) add(a.email);
  }
  const out = new Map<string, TeamEvent>();
  for (const r of reads) for (const e of r.events) {
    if ((e.attendees || []).some((a) => a.is_self && a.response_status === "no")) continue;
    const ev = unipileEventToIcs(e, r.timezone);
    if (!ev?.start || ev.allDay || ev.status === "CANCELLED") continue;
    const at = Date.parse(ev.start), repeats = ev.recurring;
    if (at < now - DAY || at > now + (repeats ? REPEAT_DAYS : EVENTS_DAYS) * DAY) continue;
    // Cada fecha de una que se repite es una reunión. Si Google no las separa, comparten id: se distinguen por la hora.
    const key = !repeats ? ev.uid : e.master_event_id && e.id ? e.id : `${ev.uid}|${ev.start}`;
    const had = out.get(key);
    if (had) { if (!had.member_ids.includes(r.member_id)) had.member_ids.push(r.member_id); continue; }
    const host = ev.organizer?.email || "", out1 = ev.attendees.filter((a) => isExternalAttendee(a, mine));
    const theirs = !!host && isExternalAttendee({ email: host, name: null, partstat: "ACCEPTED", cutype: "INDIVIDUAL", role: null }, mine);
    // Si la organiza alguien de fuera, la reunión es con esa persona, y ya ha dicho que viene.
    const guests = theirs ? [{ email: host, name: ev.organizer!.name, partstat: "ACCEPTED" }, ...out1.filter((a) => a.email !== host)] : out1;
    const people = ev.attendees.filter((a) => a.cutype !== "RESOURCE").length;
    // Sin nadie más ni videollamada es un hueco reservado o algo personal, no una reunión.
    if (!guests.length && people < 2 && !ev.url) continue;
    const g = guests[0], says = guests.map((a) => a.partstat);
    const boss = who.get(host);
    out.set(key, {
      event_key: key, event_uid: ev.uid, member_ids: boss && boss !== r.member_id ? [boss, r.member_id] : [r.member_id],
      guest_email: g?.email || null, guest_name: g?.name && !g.name.includes("@") ? g.name : null, guests: guests.slice(1, 50).map((a) => a.email),
      summary: ev.summary, start_at: ev.start, end_at: ev.end, meeting_url: ev.url || null, event_status: "confirmed",
      partstat: !g || says.includes("ACCEPTED") ? "ACCEPTED" : says.every((p) => p === "DECLINED") ? "DECLINED" : "NEEDS-ACTION",
    });
  }
  return [...out.values()];
}

export type SavedEvent = TeamEvent & { id: string; outcome: string | null; outcome_at: string | null };
const same = (a: TeamEvent, b: TeamEvent) => {
  const t = (s: string | null) => (s ? Date.parse(s) : 0), flat = (e: TeamEvent) => JSON.stringify([e.event_uid, e.member_ids, e.guest_email, e.guest_name, e.guests, e.summary, t(e.start_at), t(e.end_at), e.partstat, e.event_status, e.meeting_url]);
  return flat(a) === flat(b);
};
/** Qué cambia respecto a lo guardado. `read`: de quién se han podido leer TODOS sus calendarios; `watched`: de quién
 *  hay alguno conectado. Lo que ya no está solo se da por cancelado si se ha podido mirar en todos los suyos. */
export function diffEvents(found: TeamEvent[], saved: SavedEvent[], read: Set<string>, watched: Set<string>, now: number): { save: (TeamEvent & { outcome: string | null; outcome_at: string | null })[]; cancel: string[]; forget: string[] } {
  const prev = new Map(saved.map((s) => [s.event_key, s])), seen = new Set(found.map((f) => f.event_key));
  const save = found.flatMap((f) => {
    const p = prev.get(f.event_key);
    // El calendario de un compañero no se ha podido leer ahora: sigue yendo.
    if (p) f = { ...f, member_ids: [...f.member_ids, ...p.member_ids.filter((m) => !f.member_ids.includes(m) && watched.has(m) && !read.has(m))] };
    if (p && same(f, p)) return [];
    const moved = !p || Date.parse(p.start_at) !== Date.parse(f.start_at);
    return [{ ...f, outcome: moved ? null : p!.outcome, outcome_at: moved ? null : p!.outcome_at }];
  });
  const gone = saved.filter((s) => !seen.has(s.event_key) && Date.parse(s.start_at) > now);
  const left = (s: SavedEvent) => s.member_ids.filter((m) => watched.has(m));
  return {
    save,
    cancel: gone.filter((s) => s.event_status !== "cancelled" && left(s).length > 0 && left(s).every((m) => read.has(m))).map((s) => s.id),
    // Quien las atendía ya no está en el equipo o ha quitado su calendario: dejan de ser cosa nuestra.
    forget: gone.filter((s) => !left(s).length).map((s) => s.id),
  };
}
