import { describe, expect, it } from "vitest";
import { diffEvents, teamEvents, type CalRead, type SavedEvent, type TeamEvent } from "../../supabase/functions/_shared/booking-events";
import type { UpEvent } from "../../supabase/functions/_shared/gcal";

const NOW = Date.parse("2027-01-11T08:00:00Z");
const ev = (id: string, start: string, o: Partial<UpEvent> = {}): UpEvent => ({ id, ical_uid: `${id}@g`, title: "Charla", start: { type: "datetime", date_time: start }, end: { type: "datetime", date_time: start.replace(":00:00Z", ":30:00Z") }, organizer: { email: "yo@gmail.com" }, attendees: [], ...o });
const read = (member_id: string, email: string, events: UpEvent[]): CalRead => ({ member_id, email, timezone: "Europe/Madrid", events });
const D = "2027-01-12T10:00:00Z", bruno = { email: "bruno@salas.es", response_status: "noreply" };
const team = (yo: UpEvent[], marc: UpEvent[] = []) => teamEvents([read("yo", "yo@gmail.com", yo), read("marc", "marc@gmail.com", marc)], ["otro@miempresa.es"], NOW);

describe("qué es una reunión", () => {
  it("con alguien de fuera: la que creas tú, la de un compañero y la que le agendan", () => {
    const r = team([ev("a", D, { attendees: [bruno] })], [ev("b", D, { organizer: { email: "marc@gmail.com" }, attendees: [bruno] }), ev("c", D, { organizer: { email: "ines@mora.es", display_name: "Inés Mora" }, attendees: [{ email: "marc@gmail.com", is_self: true, response_status: "noreply" }, bruno] })]);
    expect(r.map((x) => [x.event_uid, x.member_ids, x.guest_email, x.guest_name, x.guests, x.partstat])).toEqual([
      ["a@g", ["yo"], "bruno@salas.es", null, [], "NEEDS-ACTION"], ["b@g", ["marc"], "bruno@salas.es", null, [], "NEEDS-ACTION"], ["c@g", ["marc"], "ines@mora.es", "Inés Mora", ["bruno@salas.es"], "ACCEPTED"]]);
  });
  it("en dos calendarios sale una vez, y primero quien la organiza", () => {
    const x = ev("a", D, { organizer: { email: "marc@gmail.com" }, attendees: [bruno, { email: "yo@gmail.com", response_status: "yes" }] });
    expect(team([x], [x]).map((e) => [e.member_ids, e.guest_email])).toEqual([[["marc", "yo"], "bruno@salas.es"]]);
  });
  it("con videollamada o solo entre compañeros también, sin invitado de fuera", () => {
    const r = team([ev("v", D, { conference: { url: "https://meet.google.com/abc-defg-hij" } }), ev("w", D, { attendees: [{ email: "yo@gmail.com", response_status: "yes" }, { email: "marc@gmail.com", response_status: "yes" }] }), ev("x", D, { attendees: [{ email: "yo@gmail.com" }, { email: "ana@miempresa.es" }] })]);
    expect(r.map((e) => [e.event_uid, e.guest_email])).toEqual([["v@g", null], ["w@g", null], ["x@g", null]]);
  });
  it("lo personal, los días enteros, lo rechazado y lo lejano, no", () => {
    expect(team([ev("dentista", D), ev("dia", D, { start: { type: "date", date: "2027-01-12" }, attendees: [bruno] }), ev("no", D, { attendees: [bruno, { email: "yo@gmail.com", is_self: true, response_status: "no" }] }), ev("lejos", "2027-06-12T10:00:00Z", { attendees: [bruno] }), ev("sala", D, { attendees: [{ email: "yo@gmail.com" }, { email: "sala1@resource.calendar.google.com", is_resource: true }] })])).toEqual([]);
  });
  it("de las que se repiten, cada fecha una, y solo las de las dos próximas semanas", () => {
    const r = team(["12", "19", "26"].map((d) => ev(`s_${d}`, `2027-01-${d}T10:00:00Z`, { ical_uid: "s@g", master_event_id: "s", attendees: [bruno] })));
    expect(r.map((e) => e.event_key)).toEqual(["s_12", "s_19"]);
    const same = team(["12", "19"].map((d) => ev("s", `2027-01-${d}T10:00:00Z`, { recurrence: ["RRULE:FREQ=WEEKLY"], attendees: [bruno] })));
    expect(new Set(same.map((e) => e.event_key)).size).toBe(2);
  });
});

describe("qué se guarda", () => {
  const t = (o: Partial<TeamEvent> = {}): TeamEvent => ({ event_key: "a", event_uid: "a", member_ids: ["marc"], guest_email: "b@b.es", guest_name: null, guests: [], summary: "X", start_at: D, end_at: null, partstat: "NEEDS-ACTION", event_status: "confirmed", meeting_url: null, ...o });
  const s = (o: Partial<SavedEvent> = {}): SavedEvent => ({ ...t(), id: "1", start_at: "2027-01-12T10:00:00+00:00", outcome: "show", outcome_at: D, ...o });
  const both = new Set(["yo", "marc"]);
  it("sin cambios no escribe; si cambia de hora, se borra lo apuntado; si solo cambia el resto, se queda", () => {
    expect(diffEvents([t()], [s()], both, both, NOW)).toEqual({ save: [], cancel: [], forget: [] });
    expect(diffEvents([t({ start_at: "2027-01-13T10:00:00Z" })], [s()], both, both, NOW).save[0].outcome).toBeNull();
    expect(diffEvents([t({ partstat: "ACCEPTED" })], [s()], both, both, NOW).save[0].outcome).toBe("show");
  });
  it("la que desaparece se da por cancelada solo si se ha podido mirar", () => {
    expect(diffEvents([], [s()], both, both, NOW).cancel).toEqual(["1"]);
    expect(diffEvents([], [s()], new Set(["yo"]), both, NOW)).toEqual({ save: [], cancel: [], forget: [] });
    expect(diffEvents([], [s({ start_at: "2027-01-10T10:00:00Z" })], both, both, NOW).cancel).toEqual([]);
    expect(diffEvents([], [s({ event_status: "cancelled" })], both, both, NOW).cancel).toEqual([]);
  });
  it("si quien la atendía ya no está, deja de salir", () => { expect(diffEvents([], [s()], new Set(["yo"]), new Set(["yo"]), NOW)).toEqual({ save: [], cancel: [], forget: ["1"] }); });
  it("si falla el calendario de uno, no se le quita de la que comparte", () => {
    expect(diffEvents([t({ member_ids: ["yo"] })], [s({ member_ids: ["yo", "marc"] })], new Set(["yo"]), both, NOW).save).toEqual([]);
    expect(diffEvents([t({ member_ids: ["yo"] })], [s({ member_ids: ["yo", "marc"] })], both, both, NOW).save[0].member_ids).toEqual(["yo"]);
  });
});
