import { afterEach, describe, expect, it, vi } from "vitest";
import { dropIfUnlinked, isUnlinkedStatus, sweepUnlinked } from "../../supabase/functions/_shared/channel-cleanup";

/* 05-12-2026: un WhatsApp desvinculado desde el móvil (o un LinkedIn con la sesión cerrada) se quita de
   Unipile solo y queda borrado en Funnyleads, con sus campañas en pausa. */

function fakeAdmin(rows: { id: string; unipile_account_id: string }[] = []) {
  const updates: { table: string; patch: Record<string, unknown>; filters: [string, unknown][] }[] = [];
  const admin = {
    from(table: string) {
      return {
        update(patch: Record<string, unknown>) {
          const filters: [string, unknown][] = [];
          const q: any = { eq: (c: string, v: unknown) => { filters.push([c, v]); return q; }, then: (res: (v: unknown) => void) => res({ error: null }) };
          updates.push({ table, patch, filters });
          return q;
        },
        select() {
          const q: any = { eq: () => q, lte: () => q, order: () => q, limit: async () => ({ data: rows }) };
          return q;
        },
      };
    },
  };
  return { admin, updates };
}

function mockUnipile(get: { status: number; body?: unknown }) {
  const calls: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: URL, init: RequestInit) => {
    calls.push(`${init.method} ${String(url).replace("https://api.unipile.com/v2", "")}`);
    if (init.method === "GET") return new Response(get.body ? JSON.stringify(get.body) : "{}", { status: get.status });
    return new Response("{}", { status: 200 });
  }));
  return calls;
}
const cfg = { apiKey: "k" };
afterEach(() => vi.unstubAllGlobals());

describe("cuenta desvinculada → fuera de Unipile", () => {
  it("solo «disconnected» cuenta como desvinculada", () => {
    expect(isUnlinkedStatus("DISCONNECTED")).toBe(true);
    expect(isUnlinkedStatus("running")).toBe(false);
    expect(isUnlinkedStatus("errored")).toBe(false);
  });

  it("si Unipile la da por desvinculada: la borra allí, la marca borrada y pausa sus campañas", async () => {
    const calls = mockUnipile({ status: 200, body: { status: "disconnected" } });
    const { admin, updates } = fakeAdmin();
    expect(await dropIfUnlinked(admin, cfg, "whatsapp", { id: "w1", unipile_account_id: "acc_1" })).toBe("dropped");
    expect(calls).toEqual(["GET /accounts/acc_1", "DELETE /accounts/acc_1"]);
    expect(updates.find((u) => u.table === "whatsapp_campaigns")?.patch.status).toBe("paused");
    const acc = updates.find((u) => u.table === "whatsapp_accounts")!;
    expect(acc.patch.status).toBe("deleted");
    expect(String(acc.patch.pause_reason)).toMatch(/Conéctalo de nuevo/);
  });

  it("si sigue conectada (se reconectó a tiempo) no toca nada", async () => {
    const calls = mockUnipile({ status: 200, body: { status: "running" } });
    const { admin, updates } = fakeAdmin();
    expect(await dropIfUnlinked(admin, cfg, "linkedin", { id: "l1", unipile_account_id: "acc_2" })).toBe("alive");
    expect(calls).toEqual(["GET /accounts/acc_2"]);
    expect(updates).toEqual([]);
  });

  it("si ya no existe en Unipile, solo la marca borrada", async () => {
    const calls = mockUnipile({ status: 404, body: { title: "Not found" } });
    const { admin, updates } = fakeAdmin();
    expect(await dropIfUnlinked(admin, cfg, "linkedin", { id: "l1", unipile_account_id: "acc_3" })).toBe("dropped");
    expect(calls).toEqual(["GET /accounts/acc_3"]);
    expect(updates.find((u) => u.table === "linkedin_accounts")?.patch.status).toBe("deleted");
  });

  it("si Unipile no contesta, no borra nada (se reintenta luego)", async () => {
    mockUnipile({ status: 500, body: { title: "boom" } });
    const { admin, updates } = fakeAdmin();
    expect(await dropIfUnlinked(admin, cfg, "whatsapp", { id: "w1", unipile_account_id: "acc_4" })).toBe("error");
    expect(updates).toEqual([]);
  });

  it("el repaso de los motores quita las que se quedaron desconectadas", async () => {
    mockUnipile({ status: 200, body: { status: "disconnected" } });
    const { admin } = fakeAdmin([{ id: "w1", unipile_account_id: "acc_1" }, { id: "w2", unipile_account_id: "acc_2" }]);
    expect(await sweepUnlinked(admin, cfg, "whatsapp")).toBe(2);
    expect(await sweepUnlinked(admin, null, "whatsapp")).toBe(0);
  });

  it("si en el repaso Unipile la da por viva, no la quita y el reloj de 3 días vuelve a empezar", async () => {
    const calls = mockUnipile({ status: 200, body: { status: "running" } });
    const { admin, updates } = fakeAdmin([{ id: "w1", unipile_account_id: "acc_1" }]);
    expect(await sweepUnlinked(admin, cfg, "whatsapp", 5, Date.parse("2026-12-05T12:00:00Z"))).toBe(0);
    expect(calls).toEqual(["GET /accounts/acc_1"]);
    expect(updates).toHaveLength(1);
    expect(updates[0].patch).toEqual({ disconnected_at: "2026-12-05T12:00:00.000Z" });
    expect(updates[0].patch.status).toBeUndefined();
  });
});
