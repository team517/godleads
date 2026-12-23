import { afterEach, describe, expect, it, vi } from "vitest";
import { dropIfMovedWa, dropIfUnlinked, healDown, isUnlinkedStatus, MOVED_REASON, sweepUnlinked } from "../../supabase/functions/_shared/channel-cleanup";
import { shouldRestartWarmup } from "../../supabase/functions/_shared/whatsapp";

/* 05-12-2026: un WhatsApp desvinculado desde el móvil (o un LinkedIn con la sesión cerrada) se quita de
   Unipile solo y queda borrado en Funnyleads, con sus campañas en pausa. */

/** `rows`: lo que devuelve cada consulta con .limit(), por orden (si se acaba, lista vacía).
 *  Un array plano de cuentas vale para todas las consultas (como antes). */
function fakeAdmin(rows: any[] | { queue: any[][] } = []) {
  const queue = Array.isArray(rows) ? null : [...rows.queue];
  const next = () => (queue ? queue.shift() || [] : rows);
  const updates: { table: string; patch: Record<string, unknown>; filters: [string, unknown][] }[] = [];
  const admin = {
    from(table: string) {
      return {
        update(patch: Record<string, unknown>) {
          const filters: [string, unknown][] = [];
          const q: any = { eq: (c: string, v: unknown) => { filters.push([c, v]); return q; }, in: () => q, then: (res: (v: unknown) => void) => res({ error: null }) };
          updates.push({ table, patch, filters });
          return q;
        },
        select() {
          const q: any = { eq: () => q, neq: () => q, not: () => q, in: () => q, gt: () => q, lte: () => q, order: () => q, limit: async () => ({ data: next() }), maybeSingle: async () => ({ data: next()[0] || null }) };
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
    const { admin } = fakeAdmin({ queue: [[], [{ id: "w1", unipile_account_id: "acc_1" }, { id: "w2", unipile_account_id: "acc_2" }]] });
    expect(await sweepUnlinked(admin, cfg, "whatsapp")).toBe(2);
    expect(await sweepUnlinked(admin, null, "whatsapp")).toBe(0);
  });

  it("WhatsApp caído cuyo número ya funciona en otra cuenta: se retira al momento con su aviso", async () => {
    const calls = mockUnipile({ status: 200, body: { status: "disconnected" } });
    const { admin, updates } = fakeAdmin({ queue: [[{ id: "otra" }]] });
    expect(await dropIfMovedWa(admin, cfg, { id: "w1", unipile_account_id: "acc_1", phone: "34600000000", connected_at: "2026-12-05T10:00:00Z" })).toBe("dropped");
    expect(calls).toEqual(["GET /accounts/acc_1", "DELETE /accounts/acc_1"]);
    const acc = updates.find((u) => u.table === "whatsapp_accounts")!;
    expect(acc.patch).toMatchObject({ status: "deleted", pause_reason: MOVED_REASON });
  });

  it("si el número no está en ninguna otra cuenta, no se toca (espera sus 3 días)", async () => {
    const calls = mockUnipile({ status: 200, body: { status: "disconnected" } });
    const { admin, updates } = fakeAdmin({ queue: [[]] });
    expect(await dropIfMovedWa(admin, cfg, { id: "w1", unipile_account_id: "acc_1", phone: "34600000000", connected_at: null })).toBe("no");
    expect(await dropIfMovedWa(admin, cfg, { id: "w1", unipile_account_id: "acc_1", phone: null })).toBe("no");
    expect(calls).toEqual([]);
    expect(updates).toEqual([]);
  });

  it("si las dos conexiones del número siguen vivas, no se quita ninguna", async () => {
    mockUnipile({ status: 200, body: { status: "running" } });
    const { admin, updates } = fakeAdmin({ queue: [[{ id: "otra" }]] });
    expect(await dropIfMovedWa(admin, cfg, { id: "w1", unipile_account_id: "acc_1", phone: "34600000000", connected_at: null })).toBe("alive");
    expect(updates).toEqual([]);
  });

  it("si en el repaso Unipile la da por viva, no la quita y el reloj de 3 días vuelve a empezar", async () => {
    const calls = mockUnipile({ status: 200, body: { status: "running" } });
    const { admin, updates } = fakeAdmin({ queue: [[], [{ id: "w1", unipile_account_id: "acc_1" }]] });
    expect(await sweepUnlinked(admin, cfg, "whatsapp", 5, Date.parse("2026-12-05T12:00:00Z"))).toBe(0);
    expect(calls).toEqual(["GET /accounts/acc_1"]);
    expect(updates).toHaveLength(1);
    expect(updates[0].patch).toEqual({ disconnected_at: "2026-12-05T12:00:00.000Z" });
    expect(updates[0].patch.status).toBeUndefined();
  });

  it("una cuenta marcada caída que en Unipile funciona vuelve sola a conectada", async () => {
    mockUnipile({ status: 200, body: { status: "running" } });
    const now = Date.parse("2026-12-05T12:00:00Z");
    const { admin, updates } = fakeAdmin({ queue: [[{ id: "w1", unipile_account_id: "acc_1", status: "credentials", connected_at: "2026-12-01T00:00:00Z", disconnected_at: "2026-12-05T11:50:00Z", updated_at: "2026-12-05T11:50:00Z" }]] });
    expect(await healDown(admin, cfg, "whatsapp", 3, now)).toBe(1);
    expect(updates[0].patch).toMatchObject({ status: "ok", pause_reason: null });
    // Caída solo 10 minutos: la espera de 24 h no vuelve a empezar.
    expect(updates[0].patch.connected_at).toBeUndefined();
  });

  it("LinkedIn también vuelve solo, y no se pide connected_at (esa columna solo la tiene WhatsApp)", async () => {
    mockUnipile({ status: 200, body: { status: "running" } });
    const pedidas: string[] = [];
    const con = (admin: any) => ({ from: (t: string) => { const q = admin.from(t); return { ...q, select: (c: string) => { pedidas.push(`${t}: ${c}`); return q.select(c); } }; } });
    const fila = { id: "l1", unipile_account_id: "acc_1", status: "credentials", disconnected_at: null, updated_at: null };
    const li = fakeAdmin({ queue: [[fila]] });
    expect(await healDown(con(li.admin), cfg, "linkedin")).toBe(1);
    expect(li.updates[0]).toMatchObject({ table: "linkedin_accounts", patch: { status: "ok", pause_reason: null } });
    expect(li.updates[0].patch).not.toHaveProperty("connected_at");
    await healDown(con(fakeAdmin().admin), cfg, "whatsapp");
    expect(pedidas[0]).toMatch(/^linkedin_accounts: /);
    expect(pedidas[0].split(/[:,]\s*/)).not.toContain("connected_at");
    expect(pedidas[1].split(/[:,]\s*/)).toContain("connected_at");
  });

  it("si de verdad sigue caída, no la toca (solo la manda al final de la cola)", async () => {
    mockUnipile({ status: 200, body: { status: "disconnected" } });
    const { admin, updates } = fakeAdmin({ queue: [[{ id: "w1", unipile_account_id: "acc_1", status: "credentials", connected_at: null, disconnected_at: null, updated_at: null }]] });
    expect(await healDown(admin, cfg, "whatsapp")).toBe(0);
    expect(Object.keys(updates[0].patch)).toEqual(["updated_at"]);
  });
});

describe("espera de 24 h tras conectar", () => {
  const now = Date.parse("2026-12-05T12:00:00Z");
  it("conexión nueva: empieza", () => {
    expect(shouldRestartWarmup(null, now)).toBe(true);
    expect(shouldRestartWarmup({ status: "error", connected_at: null }, now)).toBe(true);
  });
  it("un corte de minutos no la reinicia; más de una hora caída, sí", () => {
    expect(shouldRestartWarmup({ status: "ok", connected_at: "2026-12-01T00:00:00Z" }, now)).toBe(false);
    expect(shouldRestartWarmup({ status: "credentials", connected_at: "2026-12-01T00:00:00Z", disconnected_at: "2026-12-05T11:40:00Z" }, now)).toBe(false);
    expect(shouldRestartWarmup({ status: "credentials", connected_at: "2026-12-01T00:00:00Z", disconnected_at: "2026-12-05T09:00:00Z" }, now)).toBe(true);
  });
});
