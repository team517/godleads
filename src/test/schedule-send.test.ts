import { describe, expect, it } from "vitest";
import { fromInputs, scheduleError, schedulePresets, shortWhen, whenLabel } from "@/lib/schedule-send";

// Jueves 27 nov 2026, 10:15 (hora local)
const NOW = new Date(2026, 10, 27, 10, 15);

describe("schedulePresets", () => {
  it("da las opciones con su fecha real", () => {
    const p = Object.fromEntries(schedulePresets(NOW).map((x) => [x.key, x.at]));
    expect(p["1h"]).toEqual(new Date(2026, 10, 27, 11, 15));
    expect(p.tarde).toEqual(new Date(2026, 10, 27, 16, 0));
    expect(p.manana).toEqual(new Date(2026, 10, 28, 9, 0));
    expect(p["manana-tarde"]).toEqual(new Date(2026, 10, 28, 16, 0));
    expect(p.lunes).toEqual(new Date(2026, 10, 30, 9, 0));
  });
  it("sin 'Esta tarde' si ya es tarde, y el lunes nunca es hoy", () => {
    const lunes1530 = new Date(2026, 10, 30, 15, 30);
    const keys = schedulePresets(lunes1530).map((x) => x.key);
    expect(keys).not.toContain("tarde");
    expect(schedulePresets(lunes1530).find((x) => x.key === "lunes")!.at).toEqual(new Date(2026, 11, 7, 9, 0));
  });
});

describe("whenLabel", () => {
  it("dice cuándo saldrá como lo diría una persona", () => {
    expect(whenLabel(new Date(2026, 10, 27, 16, 0), NOW)).toBe("hoy a las 16:00");
    expect(whenLabel(new Date(2026, 10, 28, 9, 0), NOW)).toBe("mañana a las 9:00");
    expect(whenLabel(new Date(2026, 10, 30, 9, 0), NOW)).toBe("el lunes 30 nov a las 9:00");
    expect(whenLabel(new Date(2026, 11, 15, 9, 5), NOW)).toBe("el 15 dic a las 9:05");
    expect(whenLabel(new Date(2027, 0, 8, 9, 0), NOW)).toBe("el 8 ene 2027 a las 9:00");
    expect(shortWhen(new Date(2026, 10, 30, 9, 0))).toBe("lun 30 nov, 9:00");
  });
});

describe("scheduleError / fromInputs", () => {
  it("valida la fecha elegida a mano", () => {
    expect(scheduleError(fromInputs("2026-11-30", "09:00"), NOW)).toBeNull();
    expect(scheduleError(fromInputs("2026-11-27", "10:00"), NOW)).toMatch(/dentro de un minuto/);
    expect(scheduleError(fromInputs("2028-01-01", "09:00"), NOW)).toMatch(/un año/);
    expect(scheduleError(fromInputs("", "09:00"), NOW)).toMatch(/Elige/);
    expect(fromInputs("2026-02-30", "09:00")).toBeNull();
  });
});
