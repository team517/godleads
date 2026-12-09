// Embudo de ventas sobre Google Calendar (09-12-2026).
import { describe, expect, it } from "vitest";
import {
  bookingLink, bookingSource, defaultNoShowFlow, DEFAULT_FUNNEL_STAGES, cleanStages, fillTemplate, funnelPlace, nextNoShowStep, parseIcs, reachedIndex, type FunnelMeeting,
} from "../../supabase/functions/_shared/gcal";

const NOW = Date.parse("2026-12-09T10:00:00Z");   // 11:00 en Madrid
const H = 3_600_000;
const iso = (t: number) => new Date(t).toISOString();
const mt = (over: Partial<FunnelMeeting> = {}): FunnelMeeting => ({
  id: "m", start_at: iso(NOW + 24 * H), end_at: iso(NOW + 25 * H), partstat: "NEEDS-ACTION", event_status: "confirmed", created_on_calendar: iso(NOW - 48 * H), outcome: null, outcome_at: null, ...over,
});
const ST = DEFAULT_FUNNEL_STAGES;

describe("de qué calendario viene: enlace para volver a agendar", () => {
  it("prefiere el «Reschedule» de Calendly; si no, la página de reservas", () => {
    const desc = "Event Name: Demo\nNeed to make changes to this event?\nCancel: https://calendly.com/cancellations/abc-123\nReschedule: https://calendly.com/reschedulings/abc-123";
    expect(bookingLink(desc)).toBe("https://calendly.com/reschedulings/abc-123");
    expect(bookingLink("Reserva en https://calendly.com/ana-ventas/30min.")).toBe("https://calendly.com/ana-ventas/30min");
    expect(bookingLink("https://cal.com/pepe/demo")).toBe("https://cal.com/pepe/demo");
    expect(bookingLink("Reservado con https://calendar.app.google/AbC123xyz")).toBe("https://calendar.app.google/AbC123xyz");
    expect(bookingLink("Únete a https://meet.google.com/abc-defg-hij")).toBeNull();
    expect(bookingSource("https://calendly.com/reschedulings/abc")).toBe("Calendly");
    expect(bookingSource("https://calendar.app.google/x")).toBe("Google Calendar");
    const cal = parseIcs(["BEGIN:VCALENDAR", "BEGIN:VEVENT", "UID:z", "DTSTART:20261210T090000Z", "DESCRIPTION:Reschedule: https://calendly.com/reschedulings/zz-9", "END:VEVENT", "END:VCALENDAR"].join("\r\n"));
    expect(cal.events[0].booking).toBe("https://calendly.com/reschedulings/zz-9");
  });
});

describe("dónde está cada lead", () => {
  it("invitado, aceptó, reunión por marcar, show, no-show y rechazó", () => {
    expect(funnelPlace([mt()], null, ST, NOW).place).toBe("invited");
    expect(funnelPlace([mt({ partstat: "ACCEPTED" })], null, ST, NOW).place).toBe("accepted");
    const past = { start_at: iso(NOW - 3 * H), end_at: iso(NOW - 2 * H), partstat: "ACCEPTED" };
    expect(funnelPlace([mt(past)], null, ST, NOW).place).toBe("meeting");
    expect(funnelPlace([mt({ ...past, outcome: "show" })], null, ST, NOW).place).toBe("show");
    expect(funnelPlace([mt({ ...past, outcome: "no_show" })], null, ST, NOW).place).toBe("no_show");
    expect(funnelPlace([mt({ partstat: "DECLINED" })], null, ST, NOW).place).toBe("declined");
    expect(funnelPlace([mt({ event_status: "cancelled" })], null, ST, NOW).place).toBe("declined");
  });

  it("si tras un no-show vuelve a agendar, vuelve al embudo marcado como «reagendó»", () => {
    const r = funnelPlace([mt({ id: "a", start_at: iso(NOW - 50 * H), end_at: iso(NOW - 49 * H), outcome: "no_show" }), mt({ id: "b", partstat: "ACCEPTED" })], null, ST, NOW);
    expect(r.place).toBe("accepted");
    expect(r.rebooked).toBe(true);
    expect(r.current?.id).toBe("b");
  });

  it("etapas propias y perdido, a mano", () => {
    const past = mt({ start_at: iso(NOW - 3 * H), end_at: iso(NOW - 2 * H), outcome: "show" });
    expect(funnelPlace([past], "propuesta", ST, NOW).place).toBe("propuesta");
    expect(funnelPlace([past], "lost", ST, NOW).place).toBe("lost");
    expect(funnelPlace([past], "no-existe", ST, NOW).place).toBe("show");
    expect(reachedIndex("cliente", ST, true)).toBe(5);
    expect(reachedIndex("no_show", ST, false)).toBe(2);
    expect(reachedIndex("lost", ST, true)).toBe(3);
  });

  it("valida las etapas propias", () => {
    expect(cleanStages([{ name: "Propuesta" }, { name: "Cliente" }]).stages).toHaveLength(2);
    expect(cleanStages([{ id: "show", name: "Show 2" }]).stages![0].id).not.toBe("show");
    expect(cleanStages([{ name: "" }]).error).toMatch(/nombre/);
    expect(cleanStages(Array.from({ length: 9 }, () => ({ name: "x" }))).error).toMatch(/8/);
  });
});

describe("flujo de no-show", () => {
  const flow = defaultNoShowFlow();
  const ns = (over = {}) => ({ outcome: "no_show", outcome_at: iso(NOW - 20 * 60_000), noshow_state: {}, ...over });

  it("15 min después, el enlace; 2 días después, el último; y se para si vuelve a agendar", () => {
    expect(nextNoShowStep(ns({ outcome_at: iso(NOW - 5 * 60_000) }), flow, false, NOW)).toBeNull();
    expect(nextNoShowStep(ns(), flow, false, NOW)?.step.id).toBe("n1");
    const sent = { n1: { at: iso(NOW - 49 * H) } };
    expect(nextNoShowStep(ns({ outcome_at: iso(NOW - 50 * H), noshow_state: sent }), flow, false, NOW)?.step.id).toBe("n2");
    expect(nextNoShowStep(ns(), flow, true, NOW)).toBeNull();
    expect(nextNoShowStep(ns({ outcome: "show" }), flow, false, NOW)).toBeNull();
    expect(nextNoShowStep(ns({ skip: true }), flow, false, NOW)).toBeNull();
    expect(nextNoShowStep(ns(), flow, false, Date.parse("2026-12-09T22:30:00Z"))).toBeNull();   // de noche, no
  });

  it("el texto lleva el enlace para volver a agendar", () => {
    const t = fillTemplate(flow[0].body, { nombre: "Laura Martín", dia: "", hora: "", titulo: null, agenda: "https://calendly.com/reschedulings/abc" });
    expect(t).toContain("Hola Laura,");
    expect(t).toContain("https://calendly.com/reschedulings/abc");
  });
});
