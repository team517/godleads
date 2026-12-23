import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { acquireEngineLock, BEAT_MS, LOCK_TTL_S, STALE_MS } from "../../supabase/functions/_shared/engine-lock";

/* 23-12-2026: la plataforma mata alguna pasada a mitad y el candado de 240 s dejaba el motor parado 4-6 min. */

const NAME = "process-campaign-queue";

/** La tabla processing_locks y sus dos funciones, como en la base. `corte`: las renovaciones fallan. */
function base() {
  const db = { until: 0, corte: false, renovaciones: 0 };
  const admin = {
    rpc: async (fn: string, p: { p_ttl_seconds?: number }) => {
      if (fn === "release_job_lock") { db.until = Date.now(); return { data: null, error: null }; }
      if (db.until >= Date.now()) return { data: false, error: null };
      db.until = Date.now() + p.p_ttl_seconds! * 1000;
      return { data: true, error: null };
    },
    from: () => ({
      update: ({ locked_until }: { locked_until: string }) => {
        const cond: (() => boolean)[] = [];
        const q = {
          eq: (c: string, v: string) => { if (c === "locked_until") cond.push(() => db.until === Date.parse(v)); return q; },
          gt: (_c: string, v: string) => { cond.push(() => db.until > Date.parse(v)); return q; },
          select: async () => {
            if (db.corte) return { data: null, error: { message: "sin conexión" } };
            if (!cond.every((f) => f())) return { data: [], error: null };
            db.until = Date.parse(locked_until); db.renovaciones++;
            return { data: [{ name: NAME }], error: null };
          },
        };
        return q;
      },
    }),
  };
  return { db, admin };
}

beforeEach(() => { vi.useFakeTimers({ now: Date.parse("2026-12-23T10:00:00Z") }); vi.spyOn(console, "warn").mockImplementation(() => {}); vi.spyOn(console, "error").mockImplementation(() => {}); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe("candado del motor con latido", () => {
  it("mientras la pasada vive nadie más entra, dure lo que dure", async () => {
    const { admin } = base();
    const { lock } = await acquireEngineLock(admin, NAME);
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    expect(lock!.lost()).toBe(false);
    expect((await acquireEngineLock(admin, NAME)).lock).toBeNull();
    await lock!.release();
  });

  it("al acabar bien se suelta en el acto y deja de renovar", async () => {
    const { db, admin } = base();
    const { lock } = await acquireEngineLock(admin, NAME);
    await vi.advanceTimersByTimeAsync(30_000);
    await lock!.release();
    const n = db.renovaciones;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(db.renovaciones).toBe(n);
    const otra = await acquireEngineLock(admin, NAME);
    expect(otra.lock).not.toBeNull();
    await otra.lock!.release();
  });

  it("si matan la pasada, la siguiente entra como mucho 75 s después (antes, 240)", async () => {
    const { admin } = base();
    const latidos = vi.spyOn(globalThis, "setInterval");
    await acquireEngineLock(admin, NAME);
    await vi.advanceTimersByTimeAsync(30_000);
    clearInterval(latidos.mock.results[0].value);          // muerta: se acabaron los latidos
    await vi.advanceTimersByTimeAsync(20_000);
    expect((await acquireEngineLock(admin, NAME)).lock).toBeNull();
    await vi.advanceTimersByTimeAsync(LOCK_TTL_S * 1000 - 20_000 + 1);
    const otra = await acquireEngineLock(admin, NAME);
    expect(otra.lock).not.toBeNull();
    await otra.lock!.release();
  });

  it("si no puede renovar, deja de enviar ANTES de que otra pueda entrar", async () => {
    const { db, admin } = base();
    const { lock } = await acquireEngineLock(admin, NAME);
    await vi.advanceTimersByTimeAsync(BEAT_MS);
    db.corte = true;
    await vi.advanceTimersByTimeAsync(STALE_MS + 1);
    expect(lock!.lost()).toBe(true);
    expect((await acquireEngineLock(admin, NAME)).lock).toBeNull();
    expect(db.until - Date.now()).toBeGreaterThan(30_000);  // margen para el envío que ya iba en marcha
    await lock!.release();
  });

  it("un fallo suelto al renovar no para la pasada", async () => {
    const { db, admin } = base();
    const { lock } = await acquireEngineLock(admin, NAME);
    db.corte = true; await vi.advanceTimersByTimeAsync(BEAT_MS);
    db.corte = false; await vi.advanceTimersByTimeAsync(BEAT_MS * 4);
    expect(lock!.lost()).toBe(false);
    await lock!.release();
  });

  it("si otra pasada se lo ha quedado, para y no se lo suelta", async () => {
    const { db, admin } = base();
    const { lock } = await acquireEngineLock(admin, NAME);
    await vi.advanceTimersByTimeAsync(1000);
    db.until = Date.now() + 70_123;
    await vi.advanceTimersByTimeAsync(BEAT_MS);
    expect(lock!.lost()).toBe(true);
    const suyo = db.until;
    await lock!.release();
    expect(db.until).toBe(suyo);
  });

  it("sin poder comprobar el candado no se envía", async () => {
    const r = await acquireEngineLock({ rpc: async () => ({ data: null, error: { message: "x" } }) }, NAME);
    expect(r).toEqual({ lock: null, error: true });
  });

  it("el motor mira el candado antes de cada envío y lo suelta siempre al salir", () => {
    const src = readFileSync(resolve(__dirname, "../../supabase/functions/process-campaign-queue/index.ts"), "utf8");
    expect(src).toMatch(/tickExpired = \(\) => lock\.lost\(\) \|\|/);
    expect(src).toMatch(/finally \{\s+await lock\.release\(\);/);
    expect(src).not.toMatch(/releaseLock|p_ttl_seconds: 240/);
  });
});
