import { describe, expect, it } from "vitest";
import { addDays, campaignCapacity, canUseSchedule, forecastCampaign, reachDate } from "@/lib/campaign-schedule";

/* Programación de campañas (04-12-2026): solo hello@ y support@, y la previsión de envío día a día. */

const acc = (id: string, daily_limit: number, extra: object = {}) => ({ id, status: "connected", daily_limit, share: 1, ...extra });
const MON = "2026-12-07"; // lunes

describe("quién lo ve", () => {
  it("solo hello@onepulso.blog y support@onepulso.online", () => {
    expect(canUseSchedule("hello@onepulso.blog")).toBe(true);
    expect(canUseSchedule(" Support@OnePulso.online ")).toBe(true);
    expect(canUseSchedule("equipo@onepulso.online")).toBe(false);
    expect(canUseSchedule("cliente@empresa.com")).toBe(false);
    expect(canUseSchedule(null)).toBe(false);
  });
});

describe("capacidad", () => {
  it("suma los buzones conectados, reparte los compartidos y respeta el límite de la campaña", () => {
    const accs = [acc("a", 30), acc("b", 30, { share: 2 }), acc("c", 30, { status: "error" })];
    expect(campaignCapacity(accs, {}, 0, 0)).toBe(45);
    expect(campaignCapacity(accs, {}, 0, 40)).toBe(40);
  });
  it("la rampa del warm-up sube con los días de envío", () => {
    const w = acc("w", 50, { warmup_enabled: true, warmup_started_at: "2026-12-01", warmup_increment: 2, warmup_limit: 20, warmup_day: 2 });
    expect(campaignCapacity([w], { w: 0 }, 0, 0)).toBe(2);
    expect(campaignCapacity([w], { w: 0 }, 3, 0)).toBe(8);
    expect(campaignCapacity([w], { w: 0 }, 50, 0)).toBe(20);
  });
});

describe("previsión", () => {
  it("una secuencia de un paso: 100 leads a 20/día de lunes a viernes → 80 % el jueves y sin leads el viernes", () => {
    const f = forecastCampaign({ today: MON, total: 100, pending: 100, steps: [0], accounts: [acc("a", 20)] });
    expect(f.capToday).toBe(20);
    expect(reachDate(f, 80)).toBe(addDays(MON, 3));
    expect(f.outOfLeads).toBe(addDays(MON, 4));
    // el fin de semana no se envía
    expect(f.days[5]).toMatchObject({ sendDay: false, newSent: 0 });
  });

  it("los seguimientos ocupan sitio: con 3 pasos los leads nuevos van más despacio", () => {
    const one = forecastCampaign({ today: MON, total: 200, pending: 200, steps: [0], accounts: [acc("a", 20)], horizonDays: 40 });
    const three = forecastCampaign({ today: MON, total: 200, pending: 200, steps: [0, 2, 3], accounts: [acc("a", 20)], horizonDays: 40 });
    expect(reachDate(three, 80)! > reachDate(one, 80)!).toBe(true);
    // nunca se envía más que la capacidad
    for (const d of three.days) expect(d.newSent + d.fuSent).toBeLessThanOrEqual(d.cap);
  });

  it("un lote programado por fecha entra ese día y baja el %", () => {
    const f = forecastCampaign({
      today: MON, total: 100, pending: 0, steps: [0], accounts: [acc("a", 20)],
      batches: [{ id: "b1", count: 100, date: addDays(MON, 2) }],
    });
    expect(f.pctNow).toBe(100);
    const d2 = f.days[2];
    expect(d2.batches).toEqual(["b1"]);
    expect(d2.total).toBe(200);
    expect(d2.pct).toBeLessThan(100);
  });

  it("un lote por % entra al día siguiente de llegar a ese %", () => {
    const f = forecastCampaign({
      today: MON, total: 100, pending: 100, steps: [0], accounts: [acc("a", 20)],
      batches: [{ id: "auto", count: 50, atPct: 80 }],
    });
    const hit = f.days.findIndex((d) => d.pct >= 80);
    expect(f.days[hit + 1].batches).toEqual(["auto"]);
    expect(f.days[hit + 1].total).toBe(150);
  });

  it("los leads que ya están en secuencia vencen según su último envío", () => {
    const f = forecastCampaign({
      today: MON, total: 10, pending: 0, steps: [0, 3], accounts: [acc("a", 20)],
      followups: [{ step: 1, last_sent: addDays(MON, -1), n: 10 }],
    });
    expect(f.days[0].fuSent).toBe(0);
    expect(f.days[2].fuSent).toBe(10); // último envío ayer + 3 días = miércoles
  });

  it("sin buzones conectados no avanza", () => {
    const f = forecastCampaign({ today: MON, total: 50, pending: 50, steps: [0], accounts: [acc("a", 20, { status: "error" })] });
    expect(reachDate(f, 1)).toBeNull();
    expect(f.outOfLeads).toBeNull();
  });

  it("follow-ups programados: la secuencia crece ese día y los nuevos leads van más despacio", () => {
    const base = { today: MON, total: 300, pending: 300, steps: [0], accounts: [acc("a", 20)], horizonDays: 60 };
    const sin = forecastCampaign(base);
    const con = forecastCampaign({ ...base, stepAdds: [{ id: "fu", delays: [3, 4], date: addDays(MON, 1) }] });
    expect(con.days[0].steps).toBe(1);
    expect(con.days[1]).toMatchObject({ steps: 3, stepAdds: ["fu"] });
    expect(reachDate(con, 80)! > reachDate(sin, 80)!).toBe(true);
    // los que ya terminaron el lunes (1 paso) no reciben los follow-ups nuevos; los del martes sí
    expect(con.days[4].fuSent).toBe(20);
  });
});
