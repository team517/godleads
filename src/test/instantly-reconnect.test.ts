import { beforeEach, describe, expect, it, vi } from "vitest";

/* Calentamiento (04-12-2026): al activar un buzón que YA está en la red de calentamiento pero con error de
   conexión, se desconecta y se vuelve a conectar con las credenciales que funcionan aquí; si está en pausa,
   se reanuda; si su calentamiento está vetado, no se toca nunca. Todo con un Instantly simulado. */

(globalThis as any).Deno = { env: { get: (k: string) => (k === "INSTANTLY_API_KEY" ? "test" : "") } };

const EMAIL = "buzon@ejemplo.test";
type Acc = { email: string; status: number; warmup_status: number };
let remote: Acc | null;
let calls: { method: string; path: string; body?: any }[];

function respond(status: number, body: unknown) {
  return { status, text: async () => (body == null ? "" : JSON.stringify(body)) } as any;
}

beforeEach(() => {
  calls = [];
  vi.useRealTimers();
  (globalThis as any).fetch = vi.fn(async (url: string, init: any) => {
    const path = String(url).replace("https://api.instantly.ai/api/v2", "");
    const method = init?.method || "GET";
    const body = init?.body ? JSON.parse(init.body) : undefined;
    calls.push({ method, path, body });
    const one = `/accounts/${encodeURIComponent(EMAIL)}`;
    if (path === one && method === "GET") return remote ? respond(200, { email: EMAIL, status: remote.status, warmup_status: remote.warmup_status }) : respond(404, { message: "not found" });
    if (path === one && method === "DELETE") { remote = null; return respond(200, {}); }
    if (path === "/accounts" && method === "POST") { remote = { email: EMAIL, status: 1, warmup_status: 0 }; return respond(200, { email: EMAIL }); }
    if (path === `${one}/resume` && method === "POST") { if (remote) remote.status = 1; return respond(200, {}); }
    if (path === "/accounts/warmup/enable") { if (remote && remote.status === 1) remote.warmup_status = 1; return respond(200, { id: "job1" }); }
    if (path.startsWith("/background-jobs/")) return respond(200, { status: "success", data: { processed_emails: [{ email: EMAIL, status: "success" }] } });
    return respond(404, null);
  });
});

const admin = () => {
  const updates: any[] = [];
  return { updates, from: () => ({ update: (u: any) => { updates.push(u); return { eq: async () => ({ error: null }) }; } }) };
};
const acc = {
  id: "a1", email: EMAIL, first_name: "Ana", last_name: "Ruiz",
  imap_host: "imap.ejemplo.test", imap_port: 993, imap_username: EMAIL, imap_password: "x",
  smtp_host: "smtp.ejemplo.test", smtp_port: 587, smtp_username: EMAIL, smtp_password: "x",
  daily_limit: 40, warmup_limit: 40, warmup_increment: 1, instantly_attempts: 0,
};

describe("activar calentamiento de un buzón que ya estaba", () => {
  it("con error de conexión y el buzón conectado aquí → se desconecta y se vuelve a conectar, y queda calentando", async () => {
    remote = { email: EMAIL, status: -1, warmup_status: 0 };
    const { syncAccountToInstantly } = await import("../../supabase/functions/_shared/instantly");
    const r = await syncAccountToInstantly(admin(), acc, { reconnect: true });
    expect(calls.some((c) => c.method === "DELETE")).toBe(true);
    const alta = calls.find((c) => c.method === "POST" && c.path === "/accounts");
    expect(alta?.body).toMatchObject({ email: EMAIL, imap_host: "imap.ejemplo.test", smtp_host: "smtp.ejemplo.test" });
    expect(r).toMatchObject({ ok: true, warming: true, created: true });
  }, 30000);

  it("con el calentamiento vetado → no se borra ni se recrea nada", async () => {
    remote = { email: EMAIL, status: -1, warmup_status: -1 };
    const { syncAccountToInstantly } = await import("../../supabase/functions/_shared/instantly");
    const r = await syncAccountToInstantly(admin(), acc, { reconnect: true });
    expect(calls.some((c) => c.method === "DELETE" || (c.method === "POST" && c.path === "/accounts"))).toBe(false);
    expect(r).toMatchObject({ banned: true, warming: false });
  });

  it("sin permiso de reconectar (no conecta aquí) → no se borra", async () => {
    remote = { email: EMAIL, status: -1, warmup_status: 0 };
    const { syncAccountToInstantly } = await import("../../supabase/functions/_shared/instantly");
    await syncAccountToInstantly(admin(), acc, { reconnect: false });
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
  }, 30000);

  it("cuenta en pausa → se reanuda y se enciende el calentamiento", async () => {
    remote = { email: EMAIL, status: 2, warmup_status: 0 };
    const { syncAccountToInstantly } = await import("../../supabase/functions/_shared/instantly");
    const r = await syncAccountToInstantly(admin(), acc, { reconnect: true });
    expect(calls.some((c) => c.path.endsWith("/resume"))).toBe(true);
    expect(calls.some((c) => c.method === "DELETE")).toBe(false);
    expect(r).toMatchObject({ ok: true, warming: true });
  }, 30000);

  it("no estaba → se da de alta con sus credenciales y queda calentando", async () => {
    remote = null;
    const { syncAccountToInstantly } = await import("../../supabase/functions/_shared/instantly");
    const r = await syncAccountToInstantly(admin(), acc, { reconnect: true });
    expect(calls.filter((c) => c.method === "POST" && c.path === "/accounts")).toHaveLength(1);
    expect(r).toMatchObject({ ok: true, warming: true, created: true });
  }, 30000);
});
