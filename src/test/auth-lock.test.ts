import { describe, expect, it, vi } from "vitest";
import { makeResilientLock, withAuthTimeout } from "@/lib/auth-lock";

const timeoutErr = () => Object.assign(new Error('Acquiring an exclusive Navigator LockManager lock "lock:x" timed out waiting 10000ms'), { isAcquireTimeout: true });

describe("Candado de sesión que no se queda bloqueado", () => {
  it("si el candado está libre, funciona como siempre", async () => {
    const request = vi.fn();
    const lock = makeResilientLock({ locks: { request } as unknown as LockManager, primary: async (_n, _t, fn) => fn() });
    await expect(lock("lock:x", 10000, async () => "ok")).resolves.toBe("ok");
    expect(request).not.toHaveBeenCalled();
  });

  it("si otra pestaña lo retiene más de la cuenta, se lo quita y sigue (antes: error en todo el panel)", async () => {
    const request = vi.fn(async (_name: string, opts: LockOptions, cb: () => Promise<unknown>) => { expect(opts.steal).toBe(true); return cb(); });
    const onSteal = vi.fn();
    const lock = makeResilientLock({ locks: { request } as unknown as LockManager, primary: async () => { throw timeoutErr(); }, onSteal });
    await expect(lock("lock:x", 10000, async () => "datos")).resolves.toBe("datos");
    expect(onSteal).toHaveBeenCalledWith("lock:x");
  });

  it("un error de dentro (no del candado) no se disfraza ni se reintenta", async () => {
    const request = vi.fn();
    const lock = makeResilientLock({ locks: { request } as unknown as LockManager, primary: async () => { throw new Error("red caída"); } });
    await expect(lock("lock:x", 10000, async () => "x")).rejects.toThrow("red caída");
    expect(request).not.toHaveBeenCalled();
  });

  it("sin navigator.locks usa el candado de la pestaña", async () => {
    const fallback = vi.fn(async (_n: string, _t: number, fn: () => Promise<unknown>) => fn());
    const lock = makeResilientLock({ locks: null, fallback: fallback as never });
    await expect(lock("lock:x", 10000, async () => 1)).resolves.toBe(1);
    expect(fallback).toHaveBeenCalled();
  });
});

describe("Tiempo máximo para las llamadas de sesión", () => {
  it("una renovación que no responde se corta", async () => {
    vi.useFakeTimers();
    const hang = vi.fn((_i: unknown, init?: RequestInit) => new Promise<Response>((_res, rej) => {
      init?.signal?.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError")));
    }));
    const f = withAuthTimeout(hang as unknown as typeof fetch, 15000);
    const p = f("https://x.supabase.co/auth/v1/token?grant_type=refresh_token", { method: "POST" });
    vi.advanceTimersByTime(15001);
    await expect(p).rejects.toThrow();
    vi.useRealTimers();
  });

  it("las consultas de datos no se tocan", async () => {
    const ok = vi.fn(async (_i: unknown, init?: RequestInit) => { expect(init?.signal).toBeUndefined(); return new Response("[]"); });
    const f = withAuthTimeout(ok as unknown as typeof fetch);
    await f("https://x.supabase.co/rest/v1/campaigns?select=id", {});
    expect(ok).toHaveBeenCalled();
  });
});

describe("Aviso de error en el panel", () => {
  it("explica en claro el candado ocupado y no enseña el texto técnico", async () => {
    const { transientError } = await import("@/components/RetryNotice");
    expect(transientError('Error: Acquiring an exclusive Navigator LockManager lock "lock:sb-abc-auth-token" timed out waiting 10000ms')).toBe("la sesión estaba ocupada en otra pestaña");
    expect(transientError("TypeError: Failed to fetch")).toBe("sin conexión por un momento");
    expect(transientError("permission denied for table leads")).toBeNull();
  });

  it("un error pasajero se reintenta solo una vez", async () => {
    vi.useFakeTimers();
    const { render } = await import("@testing-library/react");
    const { createElement } = await import("react");
    const { default: RetryNotice } = await import("@/components/RetryNotice");
    const onRetry = vi.fn();
    const err = 'Acquiring an exclusive Navigator LockManager lock "lock:sb-x" timed out waiting 10000ms';
    const { rerender, container } = render(createElement(RetryNotice, { what: "los datos", error: err, onRetry }));
    expect(container.textContent).not.toContain("LockManager");
    vi.advanceTimersByTime(3100);
    expect(onRetry).toHaveBeenCalledTimes(1);
    rerender(createElement(RetryNotice, { what: "los datos", error: err, onRetry }));
    vi.advanceTimersByTime(5000);
    expect(onRetry).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });
});
