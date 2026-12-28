// Bomleads (07-12-2026): los pedidos de leads se mandan solos a su API y el resultado entra solo.
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  bmlErrorText, bmlFileName, bmlGet, bmlLeadCount, bmlRetryable, bmlSubmit, looksLikeBmlKey, parseBmlJob, parseCsv, sheetCsvUrl, tableToRows, BOMLEADS_BASE,
} from "../../supabase/functions/_shared/bomleads";
import { providerLabel } from "@/components/leads/LeadOrdersAdmin";

afterEach(() => { vi.unstubAllGlobals(); });

describe("Bomleads: lo que se manda", () => {
  it("leads en saltos de 1.000 (hacia abajo) y entre 1.000 y 50.000", () => {
    expect(bmlLeadCount(1000)).toBe(1000);
    expect(bmlLeadCount(2500)).toBe(2000);
    expect(bmlLeadCount(999)).toBe(1000);
    expect(bmlLeadCount(80_000)).toBe(50_000);
  });

  it("solo claves con forma de clave de Bomleads", () => {
    expect(looksLikeBmlKey("bml_" + "a".repeat(40))).toBe(true);
    expect(looksLikeBmlKey("sk_live_123")).toBe(false);
    expect(looksLikeBmlKey("bml_corta")).toBe(false);
  });

  it("crea el pedido con Bearer, Idempotency-Key del pedido y los campos de su API", async () => {
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ job: { job_id: "j_1", status: "queued" } }), { status: 202 }));
    vi.stubGlobal("fetch", fetchMock);
    const r = await bmlSubmit("bml_prueba", { id: "pedido-1", apollo_url: "https://app.apollo.io/#/people?x=1", requested: 3500, file_name: "Prospects" });
    expect(r.ok).toBe(true);
    expect(parseBmlJob(r.data)).toMatchObject({ id: "j_1", status: "queued" });
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${BOMLEADS_BASE}/api/v1/jobs`);
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer bml_prueba");
    expect((init.headers as Record<string, string>)["Idempotency-Key"]).toBe("funnyleads-pedido-1");
    expect(JSON.parse(String(init.body))).toEqual({ apollo_url: "https://app.apollo.io/#/people?x=1", lead_count: 3000, file_name: "Prospects" });
  });

  it("el nombre va corto y sin símbolos: los de más de 50 letras volvían con error 400", () => {
    expect(bmlFileName("Prospects")).toBe("Prospects");
    expect(bmlFileName("Consultoría 11-50 (ES)")).toBe("Consultoría 11-50 (ES)");
    expect(bmlFileName("a/b: «c» & d")).toBe("a b c d");
    expect(bmlFileName("x".repeat(80)).length).toBeLessThanOrEqual(46);
    expect(bmlFileName("///")).toBe("leads");
  });

  it("consulta el estado y saca el enlace del resultado", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ job: { job_id: "j_1", status: "completed", result: { sheet_url: "https://docs.google.com/spreadsheets/d/AbC_1/edit#gid=7" } } }), { status: 200 })));
    const r = await bmlGet("bml_prueba", "j_1");
    expect(parseBmlJob(r.data)).toEqual({ id: "j_1", status: "completed", sheetUrl: "https://docs.google.com/spreadsheets/d/AbC_1/edit#gid=7", error: null });
  });

  it("si Bomleads no contesta, no rompe: status 0 y se reintenta", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("caído"); }));
    const r = await bmlGet("bml_prueba", "j_1");
    expect(r).toMatchObject({ ok: false, status: 0 });
    expect(bmlRetryable(0)).toBe(true);
    expect(bmlRetryable(402)).toBe(true);
    expect(bmlRetryable(400)).toBe(false);
  });

  it("errores en palabras (sin enseñar la clave)", () => {
    expect(bmlErrorText({ status: 401, data: null })).toMatch(/clave/);
    expect(bmlErrorText({ status: 402, data: null })).toMatch(/créditos/);
    expect(bmlErrorText({ status: 422, data: { error: { message: "lead_count must be a multiple of 1000" } } })).toBe("Bomleads 422: lead_count must be a multiple of 1000");
  });
});

describe("Bomleads: el resultado", () => {
  it("Google Sheets → descarga en CSV de esa pestaña", () => {
    expect(sheetCsvUrl("https://docs.google.com/spreadsheets/d/AbC_1/edit#gid=7")).toBe("https://docs.google.com/spreadsheets/d/AbC_1/export?format=csv&gid=7");
    expect(sheetCsvUrl("https://docs.google.com/spreadsheets/d/AbC_1/edit")).toBe("https://docs.google.com/spreadsheets/d/AbC_1/export?format=csv");
    expect(sheetCsvUrl("https://files.example.test/r.csv")).toBe("https://files.example.test/r.csv");
    expect(sheetCsvUrl("http://inseguro.test/r.csv")).toBeNull();
    expect(sheetCsvUrl("no es un enlace")).toBeNull();
  });

  it("lee el CSV con comillas, comas y saltos de línea dentro", () => {
    const t = parseCsv('﻿First Name,Email,Company\r\n"Martín, Laura",laura@example.test,"Ibérica ""SL"""\r\nPepe,pepe@example.test,"Dos\nlíneas"\r\n\r\n');
    expect(t).toEqual([["First Name", "Email", "Company"], ["Martín, Laura", "laura@example.test", 'Ibérica "SL"'], ["Pepe", "pepe@example.test", "Dos\nlíneas"]]);
  });

  it("filas con email y el resto como variables; descarta las que no tienen correo", () => {
    const r = tableToRows([["First Name", "Work Email", "Title"], ["Laura", "laura@example.test", "CEO"], ["Sin", "", "CTO"]]);
    expect(r.rows).toEqual([{ first_name: "Laura", email: "laura@example.test", title: "CEO" }]);
    expect(tableToRows([["Name"], ["Ana"]]).error).toMatch(/correo/);
    expect(tableToRows([["Email"]]).error).toMatch(/vacío/);
  });
});

describe("Bomleads en el panel del equipo", () => {
  const p = (status: string, over = {}) => ({ status, sheet_url: null, error: null, external_id: "j", sent_at: null, checked_at: null, import_offset: 0, next_try_at: null, ...over });
  it("estado en palabras y color", () => {
    expect(providerLabel(p("queued"))).toEqual({ text: "En cola en Bomleads", tone: "work" });
    expect(providerLabel(p("imported")).tone).toBe("ok");
    expect(providerLabel(p("import_error")).tone).toBe("bad");
    expect(providerLabel(p("pending", { next_try_at: "2026-12-07T10:30:00Z" })).text).toMatch(/se reintenta/);
  });
});
