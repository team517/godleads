import { describe, expect, it } from "vitest";
import { perTickCampaignCap } from "../../supabase/functions/_shared/engine-scale";
import { laneRateNow, laneTickLimits, MAIN_LANE, MAIN_LANE_RATE } from "../../supabase/functions/_shared/engine-lanes";

/* Simulación, minuto a minuto, de DOS carriles bajo el mismo techo global por minuto, con las
 * compuertas del motor por campaña (ritmo por horas, tope por pasada) y por buzón (1 por pasada,
 * espera 6–9 min —aquí 9, el peor caso—, límite diario). Contesta:
 *   · ¿una cuenta de 1.350 buzones a 15/día (20.250) gasta su capacidad en 9–18 desde su carril?
 *   · ¿un cliente pequeño del carril principal envía EXACTAMENTE igual con o sin el carril grande?
 *   · ¿la suma de los dos carriles nunca pasa del techo global? */

const WINDOW = 9 * 60;

type Campaign = { accounts: number; perAccount: number; capMax: number };
type LaneSim = { name: string; rate: number; campaigns: Campaign[] };

function simulateDay(lanes: LaneSim[], ceiling: number) {
  const state = lanes.map((l) => ({
    lane: l,
    camps: l.campaigns.map((c) => ({
      c, dailyLimit: c.accounts * c.perAccount, cap: perTickCampaignCap(c.accounts * c.perAccount, WINDOW, c.capMax),
      sentByAcc: new Array(c.accounts).fill(0), lastSend: new Array(c.accounts).fill(-Infinity), sent: 0,
    })),
    perMinute: [] as number[],
  }));
  const totalPerMinute: number[] = [];
  for (let m = 0; m < WINDOW; m++) {
    let usedThisMinute = 0;
    for (const st of state) {
      let laneSent = 0;
      for (const cs of st.camps) {
        const expected = Math.max(4, Math.ceil(cs.dailyLimit * ((m + 1) / WINDOW)));
        let budget = Math.min(cs.cap, expected - cs.sent, cs.dailyLimit - cs.sent);
        if (budget <= 0) continue;
        const order = cs.sentByAcc.map((n, i) => [n, i] as const).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
        for (const [, i] of order) {
          if (budget <= 0) break;
          if (laneSent >= st.lane.rate) break;              // ritmo del carril (esperarRitmo)
          if (usedThisMinute >= ceiling) break;             // techo global (engine_rate_claim)
          if (cs.sentByAcc[i] >= cs.c.perAccount) continue; // límite diario del buzón
          if (m - cs.lastSend[i] < 9) continue;             // espera entre correos del buzón
          cs.sentByAcc[i]++; cs.lastSend[i] = m; cs.sent++; budget--; laneSent++; usedThisMinute++;
        }
      }
      st.perMinute.push(laneSent);
    }
    totalPerMinute.push(usedThisMinute);
  }
  return { state, totalPerMinute };
}

const small: Campaign = { accounts: 20, perAccount: 15, capMax: 24 };     // cliente típico: 300/día
const mid: Campaign = { accounts: 143, perAccount: 15, capMax: 24 };      // 2.145/día
const bigLaneRate = 40;
const bigCaps = laneTickLimits("grande", bigLaneRate, 1).campaignCapMax;
const bigFive: Campaign[] = Array.from({ length: 5 }, () => ({ accounts: 270, perAccount: 15, capMax: bigCaps })); // 5 × 4.050 = 20.250
const bigOne: Campaign[] = [{ accounts: 1350, perAccount: 15, capMax: bigCaps }];

describe("carril grande: 1.350 buzones a 15/día en 9–18", () => {
  it("en 5 campañas de 270 buzones gasta los 20.250 del día sin pasar de su ritmo", () => {
    const { state, totalPerMinute } = simulateDay([{ name: "grande", rate: bigLaneRate, campaigns: bigFive }], 90);
    const sent = state[0].camps.reduce((s, c) => s + c.sent, 0);
    expect(sent).toBe(20250);
    expect(Math.max(...state[0].perMinute)).toBeLessThanOrEqual(bigLaneRate);
    expect(Math.max(...totalPerMinute)).toBeLessThanOrEqual(90);
    for (const c of state[0].camps) expect(Math.max(...c.sentByAcc)).toBeLessThanOrEqual(15);
  });
  it("en UNA sola campaña de 1.350 buzones también (tope por campaña = ritmo × 1,25)", () => {
    const { state } = simulateDay([{ name: "grande", rate: bigLaneRate, campaigns: bigOne }], 90);
    expect(state[0].camps[0].cap).toBe(47);
    expect(state[0].camps[0].sent).toBe(20250);
  });
  it("con el tope de 24 del carril principal, la misma campaña única NO llegaría (por eso el carril tiene su tope)", () => {
    const { state } = simulateDay([{ name: "grande", rate: bigLaneRate, campaigns: [{ accounts: 1350, perAccount: 15, capMax: 24 }] }], 90);
    expect(state[0].camps[0].sent).toBeLessThan(20250);
    expect(state[0].camps[0].sent).toBe(24 * WINDOW);
  });
  it("rampa: el primer día el carril va a 10/min y la cuenta envía menos; al 6.º día, a 40", () => {
    const t0 = Date.parse("2026-12-11T08:00:00Z");
    const row = { rate_start: 10, rate_target: 40, rate_step_per_day: 5, ramp_since: new Date(t0).toISOString(), last_incident_at: null };
    const day1 = simulateDay([{ name: "g", rate: laneRateNow(row, t0), campaigns: bigFive }], 90).state[0];
    expect(Math.max(...day1.perMinute)).toBeLessThanOrEqual(10);
    expect(day1.camps.reduce((s, c) => s + c.sent, 0)).toBe(10 * WINDOW);
    expect(laneRateNow(row, t0 + 6 * 86_400_000)).toBe(40);
  });
});

describe("los clientes del carril principal no notan el carril grande", () => {
  it("un cliente de 20 buzones envía en los MISMOS minutos con y sin carril grande (techo 90)", () => {
    const solo = simulateDay([{ name: MAIN_LANE, rate: MAIN_LANE_RATE, campaigns: [small, mid] }], 90);
    const conGrande = simulateDay([
      { name: MAIN_LANE, rate: MAIN_LANE_RATE, campaigns: [small, mid] },
      { name: "grande", rate: bigLaneRate, campaigns: bigFive },
    ], 90);
    expect(conGrande.state[0].perMinute).toEqual(solo.state[0].perMinute);
    expect(conGrande.state[0].camps[0].sentByAcc).toEqual(solo.state[0].camps[0].sentByAcc);
    expect(conGrande.state[0].camps[0].sent).toBe(300);
    expect(conGrande.state[0].camps[1].sent).toBe(2145);
    expect(Math.max(...conGrande.totalPerMinute)).toBeLessThanOrEqual(90);
  });
  it("con el techo por defecto (55) la suma de carriles nunca lo pasa; como el principal usa ~5/min, el grande cabe", () => {
    const r = simulateDay([
      { name: MAIN_LANE, rate: MAIN_LANE_RATE, campaigns: [small, mid] },
      { name: "grande", rate: bigLaneRate, campaigns: bigFive },
    ], 55);
    expect(Math.max(...r.totalPerMinute)).toBeLessThanOrEqual(55);
    expect(r.state[0].camps[0].sent).toBe(300);
    expect(r.state[0].camps[1].sent).toBe(2145);
    expect(r.state[1].camps.reduce((s, c) => s + c.sent, 0)).toBe(20250);
  });
  it("con un techo estrecho (30) el que cede es el carril grande: los clientes del principal completan igual", () => {
    const r = simulateDay([
      { name: MAIN_LANE, rate: MAIN_LANE_RATE, campaigns: [small, mid] },
      { name: "grande", rate: bigLaneRate, campaigns: bigFive },
    ], 30);
    expect(Math.max(...r.totalPerMinute)).toBeLessThanOrEqual(30);
    expect(r.state[0].camps[0].sent).toBe(300);
    expect(r.state[0].camps[1].sent).toBe(2145);
    const grande = r.state[1].camps.reduce((s, c) => s + c.sent, 0);
    expect(grande).toBeLessThan(20250);
    expect(grande).toBeGreaterThan(30 * WINDOW - 2445 - 1); // se queda con lo que el principal no usa
  });
});
