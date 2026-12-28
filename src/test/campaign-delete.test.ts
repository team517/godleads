import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  deleteCampaignOnServer,
  isCampaignRemoved,
  markCampaignRemoved,
  restoreCampaignAt,
  unmarkCampaignRemoved,
  withoutRemovedCampaigns,
} from "@/lib/campaign-delete";

type Result = { data?: unknown; error: { message: string } | null };

/** Supabase falso: apunta cada llamada y contesta por orden (la última respuesta se repite). */
function fakeSupabase(...respuestas: (Result | Error)[]) {
  const calls: unknown[][] = [];
  const sb = {
    from(table: string) { throw new Error(`no se borra tabla a tabla desde la web: ${table}`); },
    rpc(fn: string, args: unknown) {
      calls.push([fn, args]);
      const r = respuestas[Math.min(calls.length, respuestas.length) - 1] ?? { data: true, error: null };
      return r instanceof Error ? Promise.reject(r) : Promise.resolve(r);
    },
  };
  return { sb, calls };
}

describe("deleteCampaignOnServer", () => {
  // Las esperas entre intentos, al momento.
  beforeEach(() => { vi.stubGlobal("setTimeout", (f: () => void) => { queueMicrotask(f); return 0; }); });
  afterEach(() => { vi.unstubAllGlobals(); });

  it("la elimina la base de datos en una sola llamada", async () => {
    const { sb, calls } = fakeSupabase();
    expect(await deleteCampaignOnServer(sb, "c1")).toBeNull();
    expect(calls).toEqual([["delete_campaign", { p_id: "c1" }]]);
  });

  it("si ya no existía, también cuenta como eliminada", async () => {
    const { sb } = fakeSupabase({ data: false, error: null });
    expect(await deleteCampaignOnServer(sb, "c1")).toBeNull();
  });

  it("sin permiso devuelve el motivo y no insiste", async () => {
    const { sb, calls } = fakeSupabase({ error: { message: "No tienes permiso para eliminar esta campaña" } });
    expect(await deleteCampaignOnServer(sb, "c1")).toMatch(/permiso/);
    expect(calls).toHaveLength(1);
  });

  it("un momento de carga o un corte de red se reintentan solos", async () => {
    const { sb, calls } = fakeSupabase({ error: { message: "canceling statement due to statement timeout" } }, new Error("Failed to fetch"), { data: true, error: null });
    expect(await deleteCampaignOnServer(sb, "c1")).toBeNull();
    expect(calls).toHaveLength(3);
  });

  it("si la red no vuelve, dice por qué", async () => {
    const { sb, calls } = fakeSupabase(new Error("Failed to fetch"));
    expect(await deleteCampaignOnServer(sb, "c1")).toBe("Failed to fetch");
    expect(calls).toHaveLength(3);
  });
});

describe("lista de campañas quitadas", () => {
  const list = [{ id: "a" }, { id: "b" }, { id: "c" }];

  it("una recarga no hace reaparecer la campaña quitada; al desmarcarla vuelve", () => {
    markCampaignRemoved("b");
    expect(isCampaignRemoved("b")).toBe(true);
    expect(withoutRemovedCampaigns(list).map((c) => c.id)).toEqual(["a", "c"]);
    unmarkCampaignRemoved("b");
    expect(withoutRemovedCampaigns(list)).toBe(list);
  });

  it("restoreCampaignAt la devuelve a su sitio y no la duplica", () => {
    const without = [{ id: "a" }, { id: "c" }];
    expect(restoreCampaignAt(without, { id: "b" }, 1).map((c) => c.id)).toEqual(["a", "b", "c"]);
    expect(restoreCampaignAt(list, { id: "b" }, 1)).toBe(list);
    expect(restoreCampaignAt(without, { id: "z" }, 99).map((c) => c.id)).toEqual(["a", "c", "z"]);
  });
});
