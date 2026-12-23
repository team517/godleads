import { describe, expect, it } from "vitest";
import { guestEventUrl } from "../../supabase/functions/_shared/booking";
import {
  DEFAULT_PAGE, bothHours, busyFrom, cleanGuest, cleanPage, differs, freeSlots, gmtLabel, hourIn, mergeMeetings, slotsByDay, tzCity, unfold,
  type BookingPage, type BookingRow, type CalMeeting, type EventRow,
} from "../../supabase/functions/_shared/booking";

const at = (s: string) => Date.parse(s);
const page = (p: Partial<BookingPage> = {}): BookingPage => ({ ...DEFAULT_PAGE, buffer_min: 0, notice_hours: 0, max_days: 6, ...p });
const only = (d: number, r: [string, string][]) => ({ "1": [], "2": [], "3": [], "4": [], "5": [], "6": [], "7": [], [String(d)]: r });

describe("huecos: horario del anfitrión, hora de cada uno", () => {
  it("17:00 en Madrid son las 16:00 en Londres y las 11:00 en Nueva York", () => {
    const s = freeSlots(page({ week: only(2, [["17:00", "17:30"]]) }), 30, [], at("2027-01-11T08:00:00Z"));
    expect(s).toEqual(["2027-01-12T16:00:00.000Z"]);
    expect([hourIn(s[0], "Europe/Madrid"), hourIn(s[0], "Europe/London"), hourIn(s[0], "America/New_York")]).toEqual(["17:00", "16:00", "11:00"]);
  });
  it("las 10:00 de Madrid siguen siendo las 10:00 antes y después del cambio de hora", () => {
    const p = page({ week: { ...only(5, [["10:00", "10:30"]]), "1": [["10:00", "10:30"]] } });
    const s = freeSlots(p, 30, [], at("2027-03-25T08:00:00Z"));   // el 28-03-2027 cambia la hora
    expect(s).toEqual(["2027-03-26T09:00:00.000Z", "2027-03-29T08:00:00.000Z"]);
    expect(s.map((x) => hourIn(x, "Europe/Madrid"))).toEqual(["10:00", "10:00"]);
    expect(s.map((x) => hourIn(x, "Europe/London"))).toEqual(["09:00", "09:00"]);
  });
  it("Nueva York cambia antes que Madrid: esas semanas la diferencia es de 5 horas", () => {
    expect(hourIn("2027-03-16T16:00:00Z", "America/New_York")).toBe("12:00");
    expect(hourIn("2027-03-16T16:00:00Z", "Europe/Madrid")).toBe("17:00");
  });
  it("la hora que no existe la noche del cambio no se ofrece", () => {
    const s = freeSlots(page({ week: only(7, [["01:30", "04:00"]]) }), 30, [], at("2027-03-27T12:00:00Z"));
    expect(s.map((x) => hourIn(x, "Europe/Madrid"))).toEqual(["01:30", "03:00", "03:30"]);
  });
  it("el hueco cae en el día de quien mira, aunque sea otro", () => {
    const s = freeSlots(page({ week: only(2, [["00:00", "00:30"], ["09:00", "09:30"]]) }), 30, [], at("2027-01-11T08:00:00Z"));
    expect([...slotsByDay(s, "Europe/Madrid").keys()]).toEqual(["2027-01-12"]);
    expect([...slotsByDay(s, "Europe/London").keys()]).toEqual(["2027-01-11", "2027-01-12"]);
  });
  it("respeta citas, descanso, antelación, días cerrados y tope diario", () => {
    const p = page({ week: only(2, [["09:00", "12:00"]]) }), now = at("2027-01-11T08:00:00Z");
    const busy = [{ start: at("2027-01-12T09:00:00Z"), end: at("2027-01-12T09:30:00Z") }];   // 10:00–10:30 en Madrid
    const h = (s: string[]) => s.map((x) => hourIn(x, "Europe/Madrid"));
    expect(h(freeSlots(p, 30, busy, now))).toEqual(["09:00", "09:30", "10:30", "11:00", "11:30"]);
    expect(h(freeSlots({ ...p, buffer_min: 10 }, 30, busy, now))).toEqual(["09:00", "11:00", "11:30"]);
    expect(h(freeSlots({ ...p, durations: [60] }, 60, busy, now))).toEqual(["09:00", "10:30", "11:00"]);
    expect(h(freeSlots({ ...p, notice_hours: 25 }, 30, [], now))).toEqual(["10:00", "10:30", "11:00", "11:30"]);
    expect(freeSlots({ ...p, blocked: ["2027-01-12"] }, 30, [], now)).toEqual([]);
    expect(freeSlots({ ...p, max_per_day: 1 }, 30, [], now, [at("2027-01-12T09:00:00Z")])).toEqual([]);
    expect(freeSlots(p, 45, [], now)).toEqual([]);   // duración que no se ofrece
  });
});

describe("lo ocupado en Google Calendar", () => {
  const ev = (e: object) => ({ start: { type: "datetime", date_time: "2027-01-12T10:00:00", timezone: "Europe/Madrid" }, end: { type: "datetime", date_time: "2027-01-12T11:00:00", timezone: "Europe/Madrid" }, transparency: "opaque", ...e });
  it("cuenta las citas personales; no las canceladas, las «disponible» ni las rechazadas", () => {
    expect(busyFrom([ev({})], "Europe/Madrid")).toEqual([{ start: at("2027-01-12T09:00:00Z"), end: at("2027-01-12T10:00:00Z") }]);
    expect(busyFrom([ev({ is_cancelled: true }), ev({ transparency: "transparent" }), ev({ attendees: [{ is_self: true, response_status: "no" }] })], "Europe/Madrid")).toEqual([]);
  });
  it("una reunión que se repite ocupa todos sus días, también con el cambio de hora", () => {
    const r = (rule: string, from: string, to: string, o: object = {}) => busyFrom(unfold(ev({ recurrence: [rule], ...o }), "Europe/Madrid", at(from), at(to)), "Europe/Madrid").map((b) => new Date(b.start).toISOString().slice(0, 16));
    expect(r("RRULE:FREQ=WEEKLY;BYDAY=TU,TH", "2027-01-18T00:00:00Z", "2027-01-24T00:00:00Z")).toEqual(expect.arrayContaining(["2027-01-19T09:00", "2027-01-21T09:00"]));
    expect(r("RRULE:FREQ=WEEKLY", "2027-03-22T00:00:00Z", "2027-03-31T00:00:00Z")).toEqual(["2027-03-23T09:00", "2027-03-30T08:00"]);
    expect(r("RRULE:FREQ=DAILY;UNTIL=20270113T090000Z", "2027-01-11T00:00:00Z", "2027-01-20T00:00:00Z")).toEqual(expect.arrayContaining(["2027-01-12T09:00", "2027-01-13T09:00"]));
    expect(r("RRULE:FREQ=DAILY;UNTIL=20270113T090000Z", "2027-01-16T00:00:00Z", "2027-01-20T00:00:00Z")).toEqual([]);
    expect(r("RRULE:FREQ=MONTHLY", "2027-02-01T00:00:00Z", "2027-02-28T00:00:00Z")).toEqual(["2027-02-12T09:00"]);
    expect(r("RRULE:FREQ=YEARLY", "2028-01-01T00:00:00Z", "2028-03-01T00:00:00Z", { start: { type: "date", date: "2027-01-12" }, end: { type: "date", date: "2027-01-12" }, is_all_day: true })).toEqual(["2028-01-11T23:00"]);
    expect(unfold(ev({}), "Europe/Madrid", 0, 1)).toHaveLength(1);
  });
  it("un día entero ocupa de medianoche a medianoche en la zona del calendario", () => {
    const d = (a: string, b: string) => busyFrom([ev({ is_all_day: true, start: { type: "date", date: a }, end: { type: "date", date: b } })], "Europe/Madrid");
    expect(d("2027-01-12", "2027-01-12")).toEqual([{ start: at("2027-01-11T23:00:00Z"), end: at("2027-01-12T23:00:00Z") }]);
    expect(d("2027-01-12", "2027-01-13")).toEqual([{ start: at("2027-01-11T23:00:00Z"), end: at("2027-01-13T23:00:00Z") }]);
  });
});

describe("textos con las dos horas", () => {
  it("solo enseña dos horas cuando son distintas", () => {
    expect(bothHours("2027-01-12T16:00:00Z", "Europe/London", "Europe/Madrid")).toBe("16:00 (Londres) · 17:00 (Madrid)");
    expect(bothHours("2027-01-12T16:00:00Z", "Europe/Paris", "Europe/Madrid")).toBe("17:00 (París)");
    expect(differs("2027-01-12T16:00:00Z", "Europe/Paris", "Europe/Madrid")).toBe(false);
    expect(bothHours("2027-01-12T07:00:00Z", "America/Los_Angeles", "Europe/Madrid", "en")).toBe("23:00 (Los Angeles) · Tuesday 12 January, 08:00 (Madrid)");
  });
  it("zona legible", () => {
    expect([tzCity("Europe/London"), tzCity("Europe/London", "en"), tzCity("America/Argentina/Buenos_Aires")]).toEqual(["Londres", "London", "Buenos Aires"]);
    expect([gmtLabel(at("2027-01-12T12:00:00Z"), "Europe/London"), gmtLabel(at("2027-07-12T12:00:00Z"), "Europe/London"), gmtLabel(at("2027-01-12T12:00:00Z"), "Asia/Kolkata")]).toEqual(["GMT+0", "GMT+1", "GMT+5:30"]);
  });
});

describe("validación", () => {
  it("rechaza datos malos de quien reserva", () => {
    const g = (x: object) => cleanGuest({ name: "Ana Ruiz", email: "ana@acme.es", timezone: "Europe/Madrid", ...x }, { ask_phone: true }).error;
    expect([g({ phone: "600 123 123" }), g({ phone: "" }), g({ email: "ana@acme" }), g({ name: "Gana en www.x.com" }), g({ phone: "600123123", timezone: "Marte/Base" })]).toEqual([null, "phone", "email", "name", "timezone"]);
  });
  it("rechaza horarios imposibles y recorta los números", () => {
    const c = (x: object) => cleanPage({ ...DEFAULT_PAGE, ...x });
    expect(c({ week: { "1": [["14:00", "09:00"]] } }).error).toContain("lunes");
    expect(c({ week: { "2": [["09:00", "14:00"], ["13:00", "15:00"]] } }).error).toContain("se pisan");
    expect(c({ durations: [] }).error).toContain("duración");
    expect(c({ slug: "Hola mundo" }).error).toContain("enlace");
    expect(c({ max_days: 9999, notice_hours: -3 }).page).toMatchObject({ max_days: 90, notice_hours: 0 });
    expect(c({}).page).toEqual(DEFAULT_PAGE);
  });
});

describe("lista del portal", () => {
  const m = (x: Partial<CalMeeting>): CalMeeting => ({ id: "m1", event_uid: "u1", attendee_email: "emma@example.com", attendee_name: null, start_at: "2027-01-12T16:00:00Z", end_at: "2027-01-12T16:30:00Z", summary: null, partstat: "NEEDS-ACTION", event_status: "confirmed", outcome: null, meeting_url: null, booking_url: null, ...x });
  const b = (x: Partial<BookingRow>): BookingRow => ({ id: "b1", event_uid: "u1", link_id: "l1", member_id: "p1", link_type: "turnos", title: "Demo", place: "meet", name: "Emma", email: "Emma@example.com", company: "Acme", phone: null, notes: null, answers: [], timezone: "Europe/London", start_at: "2027-01-12T16:00:00Z", end_at: "2027-01-12T16:30:00Z", status: "confirmed", meeting_url: "https://meet.google.com/x", manage_token: "t", cancelled_by: null, created_at: "2027-01-01T00:00:00Z", partstat: "NEEDS-ACTION", confirmed_at: null, outcome: null, outcome_at: null, follow_state: null, follow_error: null, ...x });
  const before = at("2027-01-12T10:00:00Z"), after = at("2027-01-13T10:00:00Z");
  it("una reserva y su evento son una sola fila", () => {
    const r = mergeMeetings([m({})], [b({})], before);
    expect(r).toHaveLength(1);
    expect(r[0]).toMatchObject({ key: "b:b1", guest_tz: "Europe/London", title: "Demo", state: "pending" });
  });
  it("estados de una reserva", () => {
    const st = (x: Partial<BookingRow>, now: number) => mergeMeetings([], [b(x)], now)[0].state;
    expect([st({}, before), st({ partstat: "ACCEPTED" }, before), st({ confirmed_at: "2027-01-11T10:00:00Z" }, before), st({ partstat: "DECLINED" }, before), st({}, after), st({ outcome: "no_show" }, after), st({ status: "cancelled" }, before), st({ status: "review" }, before), st({ status: "review" }, after)])
      .toEqual(["pending", "accepted", "accepted", "declined", "to_mark", "no_show", "cancelled", "review", "cancelled"]);
    expect(mergeMeetings([], [b({ status: "failed" }), b({ status: "pending" })], before)).toEqual([]);
  });
  it("las que vienen de otro sitio también salen", () => {
    expect(mergeMeetings([m({ event_uid: "otro", partstat: "ACCEPTED" })], [b({})], before).map((x) => [x.key, x.name, x.state, !!x.booking])).toEqual([["b:b1", "Emma", "pending", true], ["m:m1", "emma", "accepted", false]]);
  });
});

describe("las del equipo en la lista", () => {
  const e = (x: Partial<EventRow>): EventRow => ({ id: "e1", event_key: "u9", event_uid: "u9", member_ids: ["p2"], guest_email: "bruno@salas.es", guest_name: "Bruno Salas", guests: [], summary: "Propuesta", start_at: "2027-01-12T16:00:00Z", end_at: "2027-01-12T16:30:00Z", partstat: "ACCEPTED", event_status: "confirmed", meeting_url: null, outcome: null, ...x });
  const m = (x: Partial<CalMeeting>): CalMeeting => ({ id: "m1", event_uid: "u9", attendee_email: "bruno@salas.es", attendee_name: null, start_at: "2027-01-12T16:00:00Z", end_at: "2027-01-12T16:30:00Z", summary: null, partstat: "NEEDS-ACTION", event_status: "confirmed", outcome: null, meeting_url: null, booking_url: null, ...x });
  const before = at("2027-01-12T10:00:00Z"), after = at("2027-01-13T10:00:00Z");
  it("la de un compañero sale con quien la atiende", () => { expect(mergeMeetings([], [], before, [e({})])[0]).toMatchObject({ key: "e:e1", event_id: "e1", name: "Bruno Salas", title: "Propuesta", hosts: ["p2"], state: "accepted", inner: false }); });
  it("la que ya estaba no se repite, y se queda con quien la atiende", () => { expect(mergeMeetings([m({})], [], before, [e({ member_ids: ["p1", "p2"] })]).map((x) => [x.key, x.hosts])).toEqual([["m:m1", ["p1", "p2"]]]); });
  it("si allí figura cancelada pero sigue en pie, sale una vez y en pie", () => { expect(mergeMeetings([m({ event_status: "cancelled" })], [], before, [e({})]).map((x) => [x.key, x.state])).toEqual([["e:e1", "accepted"]]); });
  it("una que se repite no se confunde con otra del mismo grupo", () => { expect(mergeMeetings([m({})], [], before, [e({ event_key: "u9_2" })])).toHaveLength(2); });
  it("la reserva cancelada no vuelve a salir por el calendario", () => {
    const b = { id: "b1", event_uid: "u9", member_id: "p2", link_type: "turnos", name: "Bruno", email: "bruno@salas.es", status: "cancelled", start_at: "2027-01-12T16:00:00Z", end_at: "2027-01-12T16:30:00Z", partstat: "NEEDS-ACTION" } as unknown as BookingRow;
    expect(mergeMeetings([], [b], before, [e({})]).map((x) => [x.key, x.state, x.hosts])).toEqual([["b:b1", "cancelled", ["p2"]]]);
  });
  it("las internas no piden apuntar si vinieron; las de fuera sí", () => { expect([mergeMeetings([], [], after, [e({ guest_email: null, guest_name: null })])[0], mergeMeetings([], [], after, [e({})])[0]].map((x) => [x.name, x.state, x.inner])).toEqual([["Propuesta", "done", true], ["Bruno Salas", "to_mark", false]]); });
});

describe("su reunión en su Google Calendar", () => {
  const eid = (u: string | null) => atob(new URL(u!).searchParams.get("eid")!);
  it("es el enlace que manda Google en la invitación", () => {
    expect(eid(guestEventUrl("abc123", "Ana@Acme.es"))).toBe("abc123 ana@acme.es");
    expect(eid(guestEventUrl("abc123", "ana@gmail.com"))).toBe("abc123 ana@m");
    expect(guestEventUrl("abc123", "ana@acme.es")).not.toMatch(/=$/);
  });
  it("a quien seguro que no usa Google, o sin evento, no se le ofrece", () => { expect(["a@outlook.com", "a@hotmail.es", "a@yahoo.co.uk", "a@icloud.com"].map((m) => guestEventUrl("abc", m))).toEqual([null, null, null, null]); expect(guestEventUrl(null, "a@b.es")).toBeNull(); });
});
