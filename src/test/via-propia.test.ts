import { describe, expect, it } from "vitest";
import { LANE_STORM_MIN_ACCOUNTS, isAuthStorm, isLaneStorm, laneStormKey, STORM_FLAG_KEY } from "../../supabase/functions/_shared/auth-storm";
import { laneLockRetries, laneRateNow, laneToday, MAIN_LANE, pendingFetchCap } from "../../supabase/functions/_shared/engine-lanes";
import { blankStepIndexes, blankStepsProblem, isBlankStep, isBlankText } from "@/lib/blank-step";

const base = { rate_start: 10, rate_target: 40, rate_step_per_day: 5, ramp_since: "2026-12-01T08:00:00Z", last_incident_at: null };
const LUNES = Date.parse("2027-01-11T09:00:00Z");

describe("rampa de la vía propia por días ENVIADOS", () => {
  it("encendida semanas antes de lanzar, empieza igualmente en 10/min", () => {
    expect(laneRateNow({ ...base, ramp_days: 0, ramp_day: null }, LUNES)).toBe(10);
  });
  it("el mismo día no sube; al día siguiente de enviar, sí; un fin de semana cuenta como uno", () => {
    expect(laneRateNow({ ...base, ramp_days: 0, ramp_day: "2027-01-11" }, LUNES)).toBe(10);
    expect(laneRateNow({ ...base, ramp_days: 0, ramp_day: "2027-01-10" }, LUNES)).toBe(15);
    expect(laneRateNow({ ...base, ramp_days: 0, ramp_day: "2027-01-08" }, LUNES)).toBe(15);
  });
  it("llega al objetivo y no lo pasa", () => {
    expect(laneRateNow({ ...base, ramp_days: 5, ramp_day: "2027-01-08" }, LUNES)).toBe(40);
    expect(laneRateNow({ ...base, ramp_days: 90, ramp_day: "2027-01-08" }, LUNES)).toBe(40);
  });
  it("el día se cuenta en hora de España", () => {
    expect(laneToday(Date.parse("2027-01-10T23:30:00Z"))).toBe("2027-01-11");
  });
  it("el motor general no cambia: ni espera al candado ni lee menos leads", () => {
    expect(laneLockRetries(MAIN_LANE)).toBe(0);
    expect(pendingFetchCap(MAIN_LANE)).toBe(500);
    expect(laneLockRetries("support")).toBeGreaterThan(0);
    expect(pendingFetchCap("support")).toBeGreaterThanOrEqual(200);
  });
});

describe("bloqueo de IONOS que sólo se ve en la vía propia", () => {
  const f = (n: number, user = "yo") => Array.from({ length: n }, (_, i) => ({ account_id: `${user}-${i}`, user_id: user }));
  it("muchos buzones de un solo cliente: la regla general no salta, la de la vía sí", () => {
    expect(isAuthStorm(f(LANE_STORM_MIN_ACCOUNTS))).toBe(false);
    expect(isLaneStorm(f(LANE_STORM_MIN_ACCOUNTS), ["yo"])).toBe(true);
  });
  it("pocos buzones, el mismo repetido o los de otro cliente no la activan", () => {
    expect(isLaneStorm(f(LANE_STORM_MIN_ACCOUNTS - 1), ["yo"])).toBe(false);
    expect(isLaneStorm(Array(50).fill({ account_id: "a", user_id: "yo" }), ["yo"])).toBe(false);
    expect(isLaneStorm(f(40, "otro"), ["yo"])).toBe(false);
  });
  it("su pausa tiene llave propia: no para a los demás", () => {
    expect(laneStormKey("support")).not.toBe(STORM_FLAG_KEY);
  });
});

describe("correos vacíos", () => {
  it("vacío de verdad", () => {
    for (const b of ["", null, undefined, "<p></p>", "<p>&nbsp;</p><br>", " \n\u200b", "<style>p{color:red}</style><p></p>"]) expect(isBlankText(b)).toBe(true);
  });
  it("con texto, variable o imagen no está vacío", () => {
    for (const b of ["Hola", "<p>{{personalized_message}}</p>", '<img src="x.png">', "{{first_name}}"]) expect(isBlankText(b)).toBe(false);
  });
  it("un paso con una versión escrita o un adjunto no está vacío", () => {
    expect(isBlankStep({ body: "", variants: [{ body: "" }, { body: "Hola" }] })).toBe(false);
    expect(isBlankStep({ body: "", attachments: [{ name: "a.pdf" }] })).toBe(false);
    expect(isBlankStep({ body: "", variants: [{ body: "<p></p>" }], attachments: [] })).toBe(true);
  });
  it("dice cuál falta", () => {
    expect(blankStepIndexes([{ body: "a" }, { body: "" }, { body: " " }])).toEqual([1, 2]);
    expect(blankStepsProblem([{ body: "a" }, { body: "" }])).toContain("correo 2");
    expect(blankStepsProblem([{ body: "a" }, { body: "" }, { body: "" }])).toContain("2 y 3");
    expect(blankStepsProblem([{ body: "a" }])).toBeNull();
  });
});
