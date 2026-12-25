import { describe, expect, it, vi } from "vitest";
import { insertGradually, RECHAZOS_SEGUIDOS_MAX, verifyGradually, type VerifyReply } from "@/lib/gradual-connect";
import { aProbar, esNueva, type Seguimiento } from "../../supabase/functions/_shared/reconnect";

const sleep = vi.fn(async () => {});
const correos = (n: number) => Array.from({ length: n }, (_, i) => `c${i}`);

describe("insertGradually", () => {
  it("1.193 cuentas entran en tandas de 5 y ninguna dos veces", async () => {
    const db: string[] = []; let max = 0, vivas = 0, tope = 0;
    const r = await insertGradually(correos(1193), async (b) => {
      vivas++; tope = Math.max(tope, vivas); await Promise.resolve(); max = Math.max(max, b.length); db.push(...b); vivas--; return { error: null };
    }, async (b) => b.filter((x) => !db.includes(x)), { sleep });
    expect(r).toEqual({ inserted: 1193, failed: [], error: null });
    expect(max).toBe(5); expect(tope).toBeLessThanOrEqual(2);
    expect(new Set(db).size).toBe(1193); expect(db.length).toBe(1193);
  });
  it("la tanda que da timeout se reintenta de una en una", async () => {
    const db: string[] = [];
    const r = await insertGradually(correos(20), async (b) => {
      if (b.length > 1 && b.includes("c7")) return { error: { message: "canceling statement due to statement timeout" } };
      db.push(...b); return { error: null };
    }, async (b) => b.filter((x) => !db.includes(x)), { sleep });
    expect(r.failed).toEqual([]); expect(db.sort()).toEqual(correos(20).sort());
  });
  it("si se cortó la red pero SÍ entró, no se duplica", async () => {
    const db: string[] = []; let primera = true;
    const r = await insertGradually(correos(5), async (b) => { db.push(...b); if (primera) { primera = false; throw new Error("Failed to fetch"); } return {}; },
      async (b) => b.filter((x) => !db.includes(x)), { sleep });
    expect(r.inserted).toBe(5); expect(db.length).toBe(5);
  });
  it("si no se puede saber qué falta, no mete nada a ciegas y lo dice", async () => {
    const insert = vi.fn(async () => ({ error: { message: "x" } }));
    const r = await insertGradually(correos(5), insert, async () => { throw new Error("sin red"); }, { sleep });
    expect(insert).toHaveBeenCalledTimes(1); expect(r.failed.length).toBe(5); expect(r.error).toBe("x");
  });
});

describe("verifyGradually", () => {
  it("nunca más de 3 a la vez y las conecta todas", async () => {
    let vivas = 0, tope = 0;
    const r = await verifyGradually(correos(200), async () => { vivas++; tope = Math.max(tope, vivas); await Promise.resolve(); vivas--; return { status: "connected" }; }, { sleep });
    expect(r).toEqual({ connected: 200, rejected: 0, left: 0 }); expect(tope).toBeLessThanOrEqual(3);
  });
  it("un tiempo agotado se repite y acaba conectada", async () => {
    const vistas = new Set<string>();
    const r = await verifyGradually(correos(30), async (id) => { if (!vistas.has(id)) { vistas.add(id); return { status: "pending", transient: true }; } return { status: "connected" }; }, { sleep });
    expect(r).toEqual({ connected: 30, rejected: 0, left: 0 });
  });
  it("si el proveedor frena, descansa y al final deja el resto al servidor", async () => {
    sleep.mockClear(); let n = 0;
    const r = await verifyGradually(correos(500), async (): Promise<VerifyReply> => { n++; return { status: "pending", transient: true, paused: true }; }, { sleep });
    expect(r.left).toBe(500); expect(n).toBeLessThan(40); expect(sleep).toHaveBeenCalledWith(60_000);
  });
  it("muchas contraseñas malas seguidas: deja de insistir", async () => {
    let n = 0;
    const r = await verifyGradually(correos(232), async () => { n++; return { status: "error" }; }, { sleep });
    expect(n).toBeLessThanOrEqual(RECHAZOS_SEGUIDOS_MAX + 2); expect(r.rejected + r.left).toBe(232);
  });
  it("una ya conectada cuya comprobación no terminó no cuenta como conectada", async () => {
    const r = await verifyGradually(["a"], async () => ({ status: "connected", transient: true }), { sleep });
    expect(r).toEqual({ connected: 0, rejected: 0, left: 1 });
  });
});

describe("el servidor sigue solo con las recién subidas", () => {
  const seg = (id: string, intentos: number): Seguimiento => ({ account_id: id, intentos, next_at: null });
  it("nueva = pendiente sin ningún rechazo", () => {
    const m = new Map([["b", seg("b", 0)], ["c", seg("c", 1)]]);
    expect(["a", "b", "c"].map((id) => esNueva({ id, status: "pending" }, m))).toEqual([true, true, false]);
    expect(esNueva({ id: "a", status: "error" }, m)).toBe(false);
  });
  it("coge 40 por pasada", () => { expect(aProbar(correos(1193), [], Date.now(), 40).length).toBe(40); });
});
