import { describe, expect, it } from "vitest";
import { onlyCampaignTab } from "../../supabase/functions/_shared/campaign-tab";

const admin = (hits: Record<string, [boolean, string | null]>, calls: string[][] = [], fail = false) => ({
  rpc: async (_fn: string, a: Record<string, unknown>) => {
    const ids = a.p_ids as string[]; calls.push(ids);
    if (fail) return { data: null, error: { message: "caída" } };
    return { data: ids.filter((i) => hits[i]).map((id) => ({ id, in_campaign: hits[id][0], why: hits[id][1] })), error: null };
  },
});

describe("el agente sólo contesta lo del apartado Campañas", () => {
  it("deja a los de campaña y quita a los demás", async () => {
    const rows = [{ id: "lead", subject: "Re: hola" }, { id: "companero", subject: "Info" }, { id: "fuera", subject: "tengo algunas preguntas" }, { id: "sin-dato", subject: "x" }];
    const r = await onlyCampaignTab(admin({ lead: [true, "lead"], companero: [true, "dominio"], fuera: [false, null] }), "u", rows);
    expect(r.map((x) => x.id)).toEqual(["lead", "companero"]);
  });
  it("el calentamiento no cuenta", async () => {
    expect(await onlyCampaignTab(admin({ w: [false, "warmup"] }), "u", [{ id: "w", subject: "Lucy | M3K6ABC" }])).toEqual([]);
  });
  it("si la comprobación falla, no contesta a nadie", async () => {
    expect(await onlyCampaignTab(admin({ a: [true, "lead"] }, [], true), "u", [{ id: "a" }])).toEqual([]);
  });
  it("pregunta por trozos sin perder ninguno", async () => {
    const rows = Array.from({ length: 650 }, (_, i) => ({ id: `m${i}`, subject: null }));
    const calls: string[][] = [];
    const r = await onlyCampaignTab(admin(Object.fromEntries(rows.map((x) => [x.id, [true, "lead"]])), calls), "u", rows);
    expect(r.length).toBe(650); expect(calls.map((c) => c.length)).toEqual([300, 300, 50]);
  });
});
