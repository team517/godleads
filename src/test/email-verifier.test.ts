import { describe, expect, it, vi } from "vitest";
import {
  interpretVerifier, VERIFIER_BATCH, verifierConfigFrom, verifyWithService, type VerifierResult,
} from "../../supabase/functions/_shared/email-verifier";

const env = (o: Record<string, string>) => ({ get: (k: string) => o[k] });

describe("verifierConfigFrom", () => {
  it("sin URL → null (verify-leads sigue en local)", () => {
    expect(verifierConfigFrom(env({}))).toBeNull();
    expect(verifierConfigFrom(env({ EMAIL_VERIFIER_URL: "nada" }))).toBeNull();
  });
  it("quita la barra final y solo acepta auth usuario:contraseña", () => {
    expect(verifierConfigFrom(env({ EMAIL_VERIFIER_URL: "https://v.example.test/" }))).toEqual({ url: "https://v.example.test", auth: null });
    expect(verifierConfigFrom(env({ EMAIL_VERIFIER_URL: "http://v.example.test", EMAIL_VERIFIER_AUTH: "u:p" }))).toEqual({ url: "http://v.example.test", auth: "u:p" });
    expect(verifierConfigFrom(env({ EMAIL_VERIFIER_URL: "http://v.example.test", EMAIL_VERIFIER_AUTH: "sinformato" }))!.auth).toBeNull();
  });
});

describe("interpretVerifier", () => {
  const base = (over: Partial<VerifierResult>): VerifierResult => ({ email: "a@b.test", ...over });
  it("estados inválidos → invalid con motivo en castellano", () => {
    expect(interpretVerifier(base({ status: "INVALID_FORMAT" }))).toMatchObject({ verdict: "invalid", reason: "formato inválido" });
    expect(interpretVerifier(base({ status: "MISSING_EMAIL" })).verdict).toBe("invalid");
    expect(interpretVerifier(base({ status: "INVALID_DOMAIN" }))).toMatchObject({ verdict: "invalid", reason: "dominio no existe" });
    expect(interpretVerifier(base({ status: "NO_MX_RECORDS" }))).toMatchObject({ verdict: "invalid", reason: "el dominio no recibe correo (sin MX)" });
    expect(interpretVerifier(base({ status: "DISPOSABLE" }))).toMatchObject({ verdict: "invalid", reason: "email temporal / desechable" });
    expect(interpretVerifier(base({ status: "INVALID" })).verdict).toBe("invalid");
  });
  it("añade la errata sugerida al motivo", () => {
    const r = interpretVerifier(base({ email: "foo@gmial.com", status: "NO_MX_RECORDS", typoSuggestion: "foo@gmail.com" }));
    expect(r.reason).toBe("el dominio no recibe correo (sin MX) (¿quisiste decir foo@gmail.com?)");
  });
  it("VALID / PROBABLY_VALID → ok, con rol y alias", () => {
    expect(interpretVerifier(base({ status: "VALID" }))).toEqual({ verdict: "ok", reason: "dominio y MX correctos", role: false, alias: null });
    expect(interpretVerifier(base({ status: "PROBABLY_VALID", validations: { is_role_based: true } })).role).toBe(true);
    expect(interpretVerifier(base({ email: "j.ohn+x@gmail.com", status: "VALID", aliasOf: "john@gmail.com" })).alias).toBe("john@gmail.com");
    expect(interpretVerifier(base({ email: "john@gmail.com", status: "VALID", aliasOf: "John@gmail.com" })).alias).toBeNull();
  });
  it("estado desconocido: se guía por las comprobaciones sueltas y ante la duda ok", () => {
    expect(interpretVerifier(base({ status: "RARO", validations: { syntax: false } })).verdict).toBe("invalid");
    expect(interpretVerifier(base({ status: "RARO", validations: { is_disposable: true } })).reason).toBe("email temporal / desechable");
    expect(interpretVerifier(base({ status: "RARO", validations: { mx_records: false } })).verdict).toBe("invalid");
    expect(interpretVerifier(base({ status: "RARO" })).verdict).toBe("ok");
    expect(interpretVerifier(base({})).verdict).toBe("ok");
  });
});

describe("verifyWithService", () => {
  const cfg = { url: "https://v.example.test", auth: "u:p" };
  const ok = (emails: string[]) => new Response(JSON.stringify({ results: emails.map((e) => ({ email: e, status: "VALID" })) }), { status: 200 });

  it("manda lotes de 100, con Basic Auth, y casa por correo normalizado", async () => {
    const calls: { url: string; body: string[]; auth?: string }[] = [];
    const fetchFn = vi.fn(async (url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as { emails: string[] };
      calls.push({ url, body: body.emails, auth: (init.headers as Record<string, string>).Authorization });
      return ok(body.emails);
    });
    const emails = Array.from({ length: 230 }, (_, i) => `U${i}@Ex.test`);
    emails.push(" u0@ex.test ", "");
    const map = await verifyWithService(cfg, emails, fetchFn, () => {});
    expect(calls.length).toBe(3);
    expect(calls.map((c) => c.body.length)).toEqual([VERIFIER_BATCH, VERIFIER_BATCH, 30]);
    expect(calls[0].url).toBe("https://v.example.test/api/validate/batch");
    expect(calls[0].auth).toBe("Basic " + btoa("u:p"));
    expect(map.size).toBe(230);
    expect(map.get("u0@ex.test")?.status).toBe("VALID");
  });

  it("un lote caído no tumba los demás ni inventa resultados", async () => {
    let n = 0;
    const fetchFn = vi.fn(async (_url: string, init: RequestInit) => {
      const body = JSON.parse(String(init.body)) as { emails: string[] };
      n++;
      if (n === 1) throw new Error("red caída");
      if (n === 2) return new Response("nope", { status: 503 });
      return ok(body.emails);
    });
    const emails = Array.from({ length: 250 }, (_, i) => `u${i}@ex.test`);
    const logs: string[] = [];
    const map = await verifyWithService(cfg, emails, fetchFn, (m) => logs.push(m));
    expect(map.size).toBe(50);
    expect(map.has("u0@ex.test")).toBe(false);
    expect(map.has("u249@ex.test")).toBe(true);
    expect(logs.length).toBe(2);
  });

  it("ignora resultados que no pertenecen al lote y respuestas sin results", async () => {
    const fetchFn = vi.fn(async () => new Response(JSON.stringify({ results: [{ email: "otro@ex.test", status: "VALID" }, "basura"] }), { status: 200 }));
    const map = await verifyWithService({ url: "https://v.example.test", auth: null }, ["a@ex.test"], fetchFn as never, () => {});
    expect(map.size).toBe(0);
    const fetch2 = vi.fn(async () => new Response("{}", { status: 200 }));
    expect((await verifyWithService(cfg, ["a@ex.test"], fetch2 as never, () => {})).size).toBe(0);
  });
});
