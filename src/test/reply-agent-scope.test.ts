import { describe, expect, it } from "vitest";
import { repliesInScope } from "../../supabase/functions/_shared/reply-agent-scope";

const row = (id: string, account_id: string | null, campaign_id: string | null = null) => ({ id, account_id, campaign_id });

describe("alcance del agente de respuestas", () => {
  it("se queda con las de sus buzones y respeta el orden", () => {
    const rows = [row("1", "a"), row("2", "x"), row("3", "b"), row("4", null)];
    expect(repliesInScope(rows, { accountIds: ["a", "b"] }, 30).map((r) => r.id)).toEqual(["1", "3"]);
  });
  it("cuenta la enlazada a una campaña elegida aunque el buzón no esté en el alcance", () => {
    const rows = [row("1", "x", "c1"), row("2", "x", "c2"), row("3", "a", null)];
    expect(repliesInScope(rows, { accountIds: ["a"], campaignIds: ["c1"] }, 30).map((r) => r.id)).toEqual(["1", "3"]);
    expect(repliesInScope(rows, { accountIds: [], campaignIds: ["c2"] }, 30).map((r) => r.id)).toEqual(["2"]);
  });
  it("con cientos de buzones funciona igual, y el tope se aplica después del alcance", () => {
    const ids = Array.from({ length: 900 }, (_, i) => `b${i}`);
    const rows = [...Array.from({ length: 50 }, (_, i) => row(`ajena${i}`, "otro")), ...ids.slice(0, 40).map((b, i) => row(`m${i}`, b))];
    const out = repliesInScope(rows, { accountIds: ids }, 30);
    expect(out).toHaveLength(30);
    expect(out[0].id).toBe("m0");
  });
});
