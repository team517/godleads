import { describe, expect, it, vi } from "vitest";
import {
  canonicalAlias, interpretVerifier, PROBE_FROM, PROBE_HELO, verifierConfigFrom, verifyOneWithService, type ReacherOutput,
} from "../../supabase/functions/_shared/email-verifier";

const env = (o: Record<string, string>) => ({ get: (k: string) => o[k] });

describe("verifierConfigFrom", () => {
  it("sin URL → null (verify-leads sigue en local)", () => {
    expect(verifierConfigFrom(env({}))).toBeNull();
    expect(verifierConfigFrom(env({ EMAIL_VERIFIER_URL: "nada" }))).toBeNull();
  });
  it("quita la barra final; secreto y basic auth opcionales", () => {
    expect(verifierConfigFrom(env({ EMAIL_VERIFIER_URL: "https://v.example.test/" }))).toEqual({ url: "https://v.example.test", secret: null, auth: null });
    expect(verifierConfigFrom(env({ EMAIL_VERIFIER_URL: "http://v.example.test", EMAIL_VERIFIER_SECRET: "s3", EMAIL_VERIFIER_AUTH: "u:p" })))
      .toEqual({ url: "http://v.example.test", secret: "s3", auth: "u:p" });
    expect(verifierConfigFrom(env({ EMAIL_VERIFIER_URL: "http://v.example.test", EMAIL_VERIFIER_AUTH: "sinformato" }))!.auth).toBeNull();
  });
});

describe("canonicalAlias", () => {
  it("gmail: puntos y +etiqueta; googlemail → gmail", () => {
    expect(canonicalAlias("J.Ohn+tag@Gmail.com")).toBe("john@gmail.com");
    expect(canonicalAlias("john@gmail.com")).toBeNull();
    expect(canonicalAlias("jo.hn@googlemail.com")).toBe("john@gmail.com");
  });
  it("outlook/hotmail/live con +, yahoo con -, otros dominios no", () => {
    expect(canonicalAlias("ana+x@outlook.es")).toBe("ana@outlook.es");
    expect(canonicalAlias("ana+x@hotmail.com")).toBe("ana@hotmail.com");
    expect(canonicalAlias("ana-promo@yahoo.es")).toBe("ana@yahoo.es");
    expect(canonicalAlias("a.b+c@empresa.es")).toBeNull();
    expect(canonicalAlias("sinarroba")).toBeNull();
  });
});

describe("interpretVerifier", () => {
  const ok = (over: Partial<ReacherOutput> = {}): ReacherOutput => ({
    input: "a@b.test", is_reachable: "safe",
    misc: { is_disposable: false, is_role_account: false, is_b2c: false },
    mx: { accepts_mail: true, records: ["mx.b.test"] },
    smtp: { can_connect_smtp: true, has_full_inbox: false, is_catch_all: false, is_deliverable: true, is_disabled: false },
    syntax: { is_valid_syntax: true, domain: "b.test", username: "a" },
    ...over,
  });

  it("buzón confirmado → valid; rol → risky", () => {
    expect(interpretVerifier(ok())).toEqual({ status: "valid", reason: "buzón confirmado por SMTP", mailboxChecked: true });
    expect(interpretVerifier(ok(), true)).toMatchObject({ status: "risky", reason: "buzón confirmado pero es genérico/rol" });
    expect(interpretVerifier(ok({ is_reachable: "risky", misc: { is_disposable: false, is_role_account: true, is_b2c: false } })).status).toBe("risky");
  });
  it("buzón inexistente / desactivado → invalid", () => {
    expect(interpretVerifier(ok({ is_reachable: "invalid", smtp: { can_connect_smtp: true, is_deliverable: false, has_full_inbox: false, is_catch_all: false, is_disabled: false } })))
      .toMatchObject({ status: "invalid", reason: "el buzón no existe (confirmado por SMTP)", mailboxChecked: true });
    expect(interpretVerifier(ok({ is_reachable: "invalid", smtp: { can_connect_smtp: true, is_deliverable: false, has_full_inbox: false, is_catch_all: false, is_disabled: true } })).reason)
      .toBe("buzón desactivado (confirmado por SMTP)");
  });
  it("catch-all y buzón lleno → risky", () => {
    expect(interpretVerifier(ok({ is_reachable: "risky", smtp: { can_connect_smtp: true, is_deliverable: true, has_full_inbox: false, is_catch_all: true, is_disabled: false } })).reason)
      .toBe("dominio catch-all: acepta todo, buzón no confirmable");
    expect(interpretVerifier(ok({ is_reachable: "risky", smtp: { can_connect_smtp: true, is_deliverable: true, has_full_inbox: true, is_catch_all: false, is_disabled: false } })).reason)
      .toBe("buzón lleno (confirmado por SMTP)");
  });
  it("sintaxis, desechable y sin MX → invalid, con errata sugerida", () => {
    expect(interpretVerifier(ok({ is_reachable: "invalid", syntax: { is_valid_syntax: false, domain: "", username: "", suggestion: "a@b.test" } })).reason)
      .toBe("formato inválido (¿quisiste decir a@b.test?)");
    expect(interpretVerifier(ok({ is_reachable: "invalid", misc: { is_disposable: true, is_role_account: false, is_b2c: false } })).reason).toBe("email temporal / desechable");
    expect(interpretVerifier(ok({ is_reachable: "invalid", mx: { accepts_mail: false, records: [] } })).reason).toBe("el dominio no recibe correo (sin MX)");
  });
  it("sin conversación SMTP (puerto 25 cortado o error) nunca invalida", () => {
    const sinSmtp = ok({ is_reachable: "unknown", smtp: { can_connect_smtp: false, is_deliverable: false, has_full_inbox: false, is_catch_all: false, is_disabled: false } });
    expect(interpretVerifier(sinSmtp)).toEqual({ status: "valid", reason: "dominio y MX correctos (buzón no confirmado por SMTP)", mailboxChecked: false });
    expect(interpretVerifier(sinSmtp, true).status).toBe("risky");
    const errSmtp = ok({ is_reachable: "unknown", smtp: { type: "SmtpError", message: "connection refused" } });
    expect(interpretVerifier(errSmtp).mailboxChecked).toBe(false);
    expect(interpretVerifier(errSmtp).status).toBe("valid");
    // is_reachable unknown aunque conectara (greylist, anti-sonda): tampoco se borra
    expect(interpretVerifier(ok({ is_reachable: "unknown" })).status).toBe("valid");
  });
  it("invalid sin detalle SMTP → sigue siendo invalid solo si conectó", () => {
    expect(interpretVerifier(ok({ is_reachable: "invalid" })).status).toBe("invalid");
    expect(interpretVerifier(ok({ is_reachable: "invalid", smtp: { type: "x", message: "y" } })).status).toBe("valid");
  });
});

describe("verifyOneWithService", () => {
  const cfg = { url: "https://v.example.test", secret: "s3", auth: "u:p" };
  const body = (over: Partial<ReacherOutput> = {}) => JSON.stringify({ input: "a@b.test", is_reachable: "safe", ...over });

  it("POST /v0/check_email con secreto, basic auth e identidad SMTP", async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const fetchFn = vi.fn(async (url: string, init: RequestInit) => { calls.push({ url, init }); return new Response(body(), { status: 200 }); });
    const r = await verifyOneWithService(cfg, " A@B.test ", fetchFn, () => {});
    expect(r?.input).toBe("a@b.test");
    expect(calls[0].url).toBe("https://v.example.test/v0/check_email");
    const h = calls[0].init.headers as Record<string, string>;
    expect(h["x-reacher-secret"]).toBe("s3");
    expect(h.Authorization).toBe("Basic " + btoa("u:p"));
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ to_email: "a@b.test", from_email: PROBE_FROM, hello_name: PROBE_HELO });
  });

  it("si /v0 ya no existe prueba /v1", async () => {
    const urls: string[] = [];
    const fetchFn = vi.fn(async (url: string) => { urls.push(url); return url.includes("/v0/") ? new Response("", { status: 404 }) : new Response(body(), { status: 200 }); });
    const r = await verifyOneWithService(cfg, "a@b.test", fetchFn, () => {});
    expect(r?.is_reachable).toBe("safe");
    expect(urls).toEqual(["https://v.example.test/v0/check_email", "https://v.example.test/v1/check_email"]);
  });

  it("error de red, HTTP 5xx o respuesta rara → null (se verifica en local)", async () => {
    const logs: string[] = [];
    expect(await verifyOneWithService(cfg, "a@b.test", vi.fn(async () => { throw new Error("caído"); }), (m) => logs.push(m))).toBeNull();
    expect(await verifyOneWithService(cfg, "a@b.test", vi.fn(async () => new Response("x", { status: 503 })), (m) => logs.push(m))).toBeNull();
    expect(await verifyOneWithService(cfg, "a@b.test", vi.fn(async () => new Response("{}", { status: 200 })), (m) => logs.push(m))).toBeNull();
    expect(await verifyOneWithService(cfg, "   ", vi.fn(), (m) => logs.push(m))).toBeNull();
    expect(logs.length).toBe(3);
  });
});
