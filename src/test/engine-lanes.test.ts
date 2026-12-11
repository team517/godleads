import { describe, expect, it } from "vitest";
import {
  DEFAULT_GLOBAL_PER_MIN, globalPerMin, isValidLaneName, laneFromBody, laneRateNow, laneTickLimits, lockNameFor,
  MAIN_LANE, MAIN_LANE_RATE, msToNextMinute, notInList, resolveLaneScope, shouldRecordIncident, type LaneRow,
} from "../../supabase/functions/_shared/engine-lanes";
import { perTickCampaignCap, MAX_SENDS_PER_CAMPAIGN_PER_TICK } from "../../supabase/functions/_shared/engine-scale";

const row = (p: Partial<LaneRow> = {}): LaneRow => ({
  lane: "grande", user_ids: ["11111111-1111-1111-1111-111111111111"], enabled: true,
  rate_start: 10, rate_target: 40, rate_step_per_day: 5, ramp_since: "2026-12-11T08:00:00Z", last_incident_at: null, concurrency: null, ...p,
});

describe("carril que pide el cron", () => {
  it("sin 'lane' (el cron de siempre) → principal", () => {
    expect(laneFromBody({ secret: "x" })).toBe(MAIN_LANE);
    expect(laneFromBody(null)).toBe(MAIN_LANE);
    expect(laneFromBody("texto")).toBe(MAIN_LANE);
  });
  it("nombre válido se respeta; raro o peligroso → principal", () => {
    expect(laneFromBody({ lane: "Grande-01" })).toBe("grande-01");
    expect(laneFromBody({ lane: "../x" })).toBe(MAIN_LANE);
    expect(laneFromBody({ lane: "a".repeat(40) })).toBe(MAIN_LANE);
    expect(isValidLaneName("main")).toBe(true); // el nombre es válido, pero la base no deja crear una fila 'main'
    expect(isValidLaneName("")).toBe(false);
  });
  it("el candado del principal es el de siempre", () => {
    expect(lockNameFor(MAIN_LANE)).toBe("process-campaign-queue");
    expect(lockNameFor("grande")).toBe("process-campaign-queue:grande");
  });
});

describe("a quién atiende cada pasada", () => {
  const u1 = "11111111-1111-1111-1111-111111111111", u2 = "22222222-2222-2222-2222-222222222222";
  it("sin carriles, el principal atiende a todos (como siempre)", () => {
    expect(resolveLaneScope(MAIN_LANE, [])).toEqual({ kind: "main", excludeUsers: [] });
    expect(resolveLaneScope(MAIN_LANE, null)).toEqual({ kind: "main", excludeUsers: [] });
  });
  it("el principal deja fuera a los usuarios de carriles habilitados, no a los de carriles apagados", () => {
    const rows = [row({ lane: "a", user_ids: [u1] }), row({ lane: "b", user_ids: [u2], enabled: false })];
    expect(resolveLaneScope(MAIN_LANE, rows)).toEqual({ kind: "main", excludeUsers: [u1] });
  });
  it("un carril sólo coge a los suyos; desconocido o apagado no coge a nadie", () => {
    const rows = [row({ lane: "a", user_ids: [u1, u1] }), row({ lane: "b", user_ids: [u2], enabled: false })];
    const a = resolveLaneScope("a", rows);
    expect(a.kind).toBe("lane");
    if (a.kind === "lane") expect(a.includeUsers).toEqual([u1]);
    expect(resolveLaneScope("b", rows).kind).toBe("unknown");
    expect(resolveLaneScope("zzz", rows).kind).toBe("unknown");
  });
  it("una fila que se llamara 'main' no cuenta como carril", () => {
    expect(resolveLaneScope(MAIN_LANE, [row({ lane: "main", user_ids: [u1] })])).toEqual({ kind: "main", excludeUsers: [] });
  });
  it("la lista para el filtro not-in sólo lleva uuids", () => {
    expect(notInList([u1, "x'); drop table--", u2])).toBe(`(${u1},${u2})`);
    expect(notInList([u1])).toBe(`(${u1})`);
  });
});

describe("rampa del carril (como el warm-up de un buzón, pero para la plataforma)", () => {
  const t0 = Date.parse("2026-12-11T08:00:00Z");
  it("día 0 empieza en rate_start y sube rate_step cada día completo hasta rate_target", () => {
    const r = row();
    expect(laneRateNow(r, t0)).toBe(10);
    expect(laneRateNow(r, t0 + 23 * 3600_000)).toBe(10);
    expect(laneRateNow(r, t0 + 1 * 86_400_000)).toBe(15);
    expect(laneRateNow(r, t0 + 3 * 86_400_000)).toBe(25);
    expect(laneRateNow(r, t0 + 6 * 86_400_000)).toBe(40);
    expect(laneRateNow(r, t0 + 60 * 86_400_000)).toBe(40);
  });
  it("un incidente devuelve la rampa al inicio y cuenta desde él", () => {
    const r = row({ last_incident_at: "2026-12-15T10:00:00Z" });
    const inc = Date.parse(r.last_incident_at!);
    expect(laneRateNow(r, inc + 3600_000)).toBe(10);
    expect(laneRateNow(r, inc + 2 * 86_400_000)).toBe(20);
  });
  it("sin paso no sube; target por debajo del inicio se respeta como inicio; datos rotos → seguro", () => {
    expect(laneRateNow(row({ rate_step_per_day: 0 }), t0 + 30 * 86_400_000)).toBe(10);
    expect(laneRateNow(row({ rate_start: 30, rate_target: 20 }), t0 + 30 * 86_400_000)).toBe(30);
    expect(laneRateNow({ rate_start: null, rate_target: null, rate_step_per_day: null, ramp_since: null, last_incident_at: null }, t0)).toBe(10);
  });
  it("sólo se anota un incidente cada 10 min", () => {
    const now = t0;
    expect(shouldRecordIncident(null, now)).toBe(true);
    expect(shouldRecordIncident(new Date(now - 5 * 60_000).toISOString(), now)).toBe(false);
    expect(shouldRecordIncident(new Date(now - 11 * 60_000).toISOString(), now)).toBe(true);
  });
});

describe("techo global y topes por pasada", () => {
  it("techo por defecto 55 (por encima del máximo visto, 52/min)", () => {
    expect(globalPerMin(null)).toBe(DEFAULT_GLOBAL_PER_MIN);
    expect(globalPerMin({ per_min: 0 })).toBe(55);
    expect(globalPerMin({ per_min: 90 })).toBe(90);
    expect(globalPerMin({ per_min: 12.7 })).toBe(12);
  });
  it("el principal conserva EXACTAMENTE sus topes: 24 × concurrencia por pasada y 24 por campaña", () => {
    expect(laneTickLimits(MAIN_LANE, MAIN_LANE_RATE, 4)).toEqual({ maxSendsPerInvocation: 96, campaignCapMax: 24 });
    expect(laneTickLimits(MAIN_LANE, MAIN_LANE_RATE, 1)).toEqual({ maxSendsPerInvocation: 24, campaignCapMax: 24 });
    expect(MAIN_LANE_RATE).toBe(45);
  });
  it("un carril admite al menos su ritmo con margen 1,25 (una sola cuenta: no hay con quién intercalar)", () => {
    expect(laneTickLimits("grande", 40, 1)).toEqual({ maxSendsPerInvocation: 50, campaignCapMax: 50 });
    expect(laneTickLimits("grande", 10, 4)).toEqual({ maxSendsPerInvocation: 96, campaignCapMax: 24 });
  });
  it("perTickCampaignCap sin tercer argumento es el de siempre; con él, sube el techo pero no el suelo", () => {
    expect(perTickCampaignCap(1551, 540)).toBe(4);
    expect(perTickCampaignCap(12000, 540)).toBe(MAX_SENDS_PER_CAMPAIGN_PER_TICK);
    expect(perTickCampaignCap(20250, 540, 50)).toBe(47); // 37,5/min × 1,25
    expect(perTickCampaignCap(20250, 540, 30)).toBe(30);
    expect(perTickCampaignCap(100, 540, 50)).toBe(4);
    expect(perTickCampaignCap(20250, 540, 0)).toBe(24); // maxCap inválido → el de siempre
  });
  it("esperar al minuto siguiente", () => {
    expect(msToNextMinute(Date.parse("2026-12-11T10:00:30Z"), 0)).toBe(30_000);
    expect(msToNextMinute(Date.parse("2026-12-11T10:00:59.900Z"), 150)).toBe(250);
  });
});
