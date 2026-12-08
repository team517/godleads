// Flujo de seguimiento para los que no aceptan (09-12-2026): como una campaña con follow-ups.
import { describe, expect, it } from "vitest";
import { cleanFlow, defaultFlow, flowStateOf, nextFlowStep, planFlow, type FlowStep } from "../../supabase/functions/_shared/gcal";

// Lunes 14-12-2026 10:00 en Madrid (09:00 UTC) se agenda para el viernes 18 a las 12:00 (11:00 UTC).
const MON = Date.parse("2026-12-14T09:00:00Z");
const FRI = Date.parse("2026-12-18T11:00:00Z");
const H = 3_600_000, MIN = 60_000;
const iso = (t: number) => new Date(t).toISOString();
const flow = defaultFlow();
const m = (over = {}) => ({ partstat: "NEEDS-ACTION", start_at: iso(FRI), event_status: "confirmed", created_on_calendar: iso(MON), flow_state: {}, ...over });

describe("flujo «sin aceptar»", () => {
  it("plan normal: 20 min después, 2 días después, el día antes y 30 min antes", () => {
    expect(planFlow(flow, MON, FRI)).toEqual([MON + 20 * MIN, MON + 20 * MIN + 48 * H, FRI - 24 * H, FRI - 30 * MIN]);
  });

  it("agendada con poca antelación: se saltan los pasos que ya no tienen sentido", () => {
    const thu = FRI - 21 * H;   // jueves 15:00
    expect(planFlow(flow, thu, FRI)).toEqual([thu + 20 * MIN, null, null, FRI - 30 * MIN]);
  });

  it("sale cada paso a su hora, en orden, y una sola vez", () => {
    expect(nextFlowStep(m(), flow, MON + 10 * MIN)).toBeNull();
    expect(nextFlowStep(m(), flow, MON + 25 * MIN)?.step.id).toBe("s1");
    const after1 = m({ flow_state: { s1: { at: iso(MON + 25 * MIN) } } });
    expect(nextFlowStep(after1, flow, MON + 24 * H)).toBeNull();
    expect(nextFlowStep(after1, flow, MON + 49 * H)?.step.id).toBe("s2");
  });

  it("si se juntan varios, sale el último y los otros se saltan", () => {
    const r = nextFlowStep(m(), flow, FRI - 23 * H);   // jueves 13:00 sin haber enviado nada
    expect(r?.step.id).toBe("s3");
    expect(r?.skip).toEqual(["s1", "s2"]);
  });

  it("se para en cuanto acepta o rechaza, y nada a quien no se le escribe", () => {
    expect(nextFlowStep(m({ partstat: "ACCEPTED" }), flow, MON + 25 * MIN)).toBeNull();
    expect(nextFlowStep(m({ partstat: "DECLINED" }), flow, MON + 25 * MIN)).toBeNull();
    expect(nextFlowStep(m({ skip: true }), flow, MON + 25 * MIN)).toBeNull();
    expect(nextFlowStep(m({ event_status: "cancelled" }), flow, MON + 25 * MIN)).toBeNull();
  });

  it("de noche no (salvo el de 30 min antes) y nunca dos seguidos en menos de 2 h", () => {
    const late = m({ created_on_calendar: iso(Date.parse("2026-12-14T21:30:00Z")) });   // agendada a las 22:30
    expect(nextFlowStep(late, flow, Date.parse("2026-12-14T22:00:00Z"))).toBeNull();     // 23:00 en Madrid
    expect(nextFlowStep(late, flow, Date.parse("2026-12-15T07:05:00Z"))?.step.id).toBe("s1");   // 8:05
    const sent = { s1: { at: iso(FRI - 26 * H) }, s2: { at: iso(FRI - 25 * H) } };
    expect(nextFlowStep(m({ flow_state: sent }), flow, FRI - 24 * H)).toBeNull();          // hace 1 h del anterior
    expect(nextFlowStep(m({ flow_state: { ...sent, s3: { at: iso(FRI - 24 * H) } } }), flow, FRI - 30 * MIN)?.step.id).toBe("s4");
  });

  it("lo enviado antes del flujo cuenta como sus primeros pasos (no se repite)", () => {
    const st = flowStateOf({ ask_sent_at: iso(MON + 20 * MIN) }, flow);
    expect(st).toEqual({ s1: { at: iso(MON + 20 * MIN) } });
    expect(nextFlowStep(m({ flow_state: null, ask_sent_at: iso(MON + 20 * MIN) }), flow, MON + 30 * MIN)).toBeNull();
  });

  it("pasos a medida y desactivados", () => {
    const mine: FlowStep[] = [
      { id: "a", name: "Uno", anchor: "booking", wait: 1, unit: "hours", subject: "x", body: "y" },
      { id: "b", name: "Dos", anchor: "previous", wait: 1, unit: "days", subject: "x", body: "y", enabled: false },
      { id: "c", name: "Tres", anchor: "previous", wait: 3, unit: "hours", subject: "x", body: "y" },
    ];
    expect(planFlow(mine, MON, FRI)).toEqual([MON + H, null, MON + 4 * H]);
  });

  it("no junta correos: si el del día antes llega en menos de 12 h, el de insistir no sale", () => {
    const wed = FRI - 50 * H;   // agendada el miércoles 9:00 para el viernes 11:00 UTC
    expect(planFlow(flow, wed, FRI)).toEqual([wed + 20 * MIN, null, FRI - 24 * H, FRI - 30 * MIN]);
    const st = { s1: { at: iso(wed + 20 * MIN) } };
    expect(nextFlowStep(m({ created_on_calendar: iso(wed), flow_state: st }), flow, FRI - 25 * H)).toBeNull();   // esperando al del día antes
    expect(nextFlowStep(m({ created_on_calendar: iso(wed), flow_state: st }), flow, FRI - 24 * H)?.step.id).toBe("s3");
    // Lunes 9:00 → jueves 15:00 UTC: «Insistir» tocaría el miércoles 9:20 y el del día antes el miércoles 15:00.
    const thu = MON + 78 * H;
    expect(planFlow(flow, MON, thu)).toEqual([MON + 20 * MIN, null, thu - 24 * H, thu - 30 * MIN]);
    const st1 = { s1: { at: iso(MON + 20 * MIN) } };
    expect(nextFlowStep(m({ start_at: iso(thu), flow_state: st1 }), flow, MON + 49 * H)).toBeNull();
    const r = nextFlowStep(m({ start_at: iso(thu), flow_state: st1 }), flow, thu - 24 * H);
    expect(r?.step.id).toBe("s3");
    expect(r?.skip).toEqual(["s2"]);
  });

  it("valida lo que llega del navegador", () => {
    expect(cleanFlow(flow).steps).toHaveLength(4);
    expect(cleanFlow([{ name: "x", anchor: "before", wait: 5, unit: "min", subject: "a", body: "b" }]).error).toMatch(/10 minutos/);
    expect(cleanFlow([{ name: "x", anchor: "booking", wait: 1, unit: "days", subject: "", body: "b" }]).error).toMatch(/asunto/);
    expect(cleanFlow(Array.from({ length: 11 }, () => flow[0])).error).toMatch(/10 pasos/);
    const ids = cleanFlow([flow[0], flow[0]]).steps!.map((s) => s.id);
    expect(new Set(ids).size).toBe(2);
  });
});

describe("próximo paso en pantalla", () => {
  it("si toca de noche, enseña las 8:00", async () => {
    const { flowProgress } = await import("../../supabase/functions/_shared/gcal");
    const night = Date.parse("2026-12-14T23:10:00Z");   // 00:10 en Madrid
    const p = flowProgress(m({ start_at: iso(night + 5 * 86_400_000), created_on_calendar: iso(night - 3 * H), flow_state: {} }), flow, night);
    expect(p.next?.name).toBe("Pedir que acepte");
    expect(p.next?.at).toBe("2026-12-15T07:00:00.000Z");
  });
});
