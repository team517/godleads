// Créditos (02-12-2026): otra moneda, distinta de las monedas. Packs en dólares, 1 crédito = 1 lead.
import { describe, expect, it } from "vitest";
import { COSTE_LEAD, creditosDeSesion, esEnlaceApollo, PACKS_CREDITOS, precioPorMil } from "../../supabase/functions/_shared/credits";
import { monedasDeSesion, PACKS_MONEDAS } from "../../supabase/functions/_shared/coins";

describe("packs de créditos", () => {
  it("son los del diseño, en dólares, con su precio por cada 1.000", () => {
    expect(PACKS_CREDITOS.map((p) => [p.name, p.credits, p.cents / 100])).toEqual([
      ["Starter", 10_000, 30], ["Growth", 25_000, 69], ["Scale", 45_000, 119], ["Pro", 85_000, 219], ["Business", 150_000, 379],
    ]);
    expect(PACKS_CREDITOS.map(precioPorMil)).toEqual([3, 2.76, 2.64, 2.58, 2.53]);
    expect(PACKS_CREDITOS.find((p) => p.recommended)?.id).toBe("scale");
    expect(COSTE_LEAD).toBe(1);
  });

  it("el webhook suma créditos solo con un pago cobrado de un pack de créditos", () => {
    const base = { mode: "payment", payment_status: "paid" };
    expect(creditosDeSesion({ ...base, payment_link: PACKS_CREDITOS[2].linkId })).toBe(45_000);
    expect(creditosDeSesion({ ...base, payment_status: "unpaid", payment_link: PACKS_CREDITOS[2].linkId })).toBe(0);
    // Por metadata: solo si cuadran importe y moneda (usd) con un pack.
    expect(creditosDeSesion({ ...base, metadata: { kind: "credits", credits: "10000" }, amount_total: 3000, currency: "usd" })).toBe(10_000);
    expect(creditosDeSesion({ ...base, metadata: { kind: "credits", credits: "10000" }, amount_total: 100, currency: "usd" })).toBe(0);
    expect(creditosDeSesion({ ...base, metadata: { kind: "credits", credits: "10000" }, amount_total: 3000, currency: "eur" })).toBe(0);
  });

  it("créditos y monedas no se mezclan: un pack de uno no suma del otro", () => {
    const base = { mode: "payment", payment_status: "paid" };
    expect(monedasDeSesion({ ...base, payment_link: PACKS_CREDITOS[0].linkId })).toBe(0);
    expect(creditosDeSesion({ ...base, payment_link: PACKS_MONEDAS[0].linkId })).toBe(0);
  });

  it("solo acepta enlaces de búsqueda de personas de Apollo", () => {
    expect(esEnlaceApollo("https://app.apollo.io/#/people")).toBe(true);
    expect(esEnlaceApollo("https://app.apollo.io/#/people?page=1&personTitles[]=ceo")).toBe(true);
    expect(esEnlaceApollo(" https://app.apollo.io/#/people?page=2 ")).toBe(true);
    expect(esEnlaceApollo("https://app.apollo.io/#/companies")).toBe(false);
    expect(esEnlaceApollo("http://app.apollo.io/#/people")).toBe(false);
    expect(esEnlaceApollo("https://evil.example/#/people")).toBe(false);
  });
});

import { fmtK, processingProblem } from "@/components/leads/LeadProcessing";

describe("formulario de procesamiento", () => {
  it("pide enlace de Apollo de personas, 1.000-50.000 leads y nombre", () => {
    expect(processingProblem("", 1000, "x")).toMatch(/enlace/);
    expect(processingProblem("https://app.apollo.io/#/companies", 1000, "x")).toMatch(/personas de Apollo/);
    expect(processingProblem("https://app.apollo.io/#/people?page=1", 999, "x")).toMatch(/1\.000 a 50\.000/);
    expect(processingProblem("https://app.apollo.io/#/people?page=1", 50001, "x")).toMatch(/1\.000 a 50\.000/);
    expect(processingProblem("https://app.apollo.io/#/people?page=1", 5000, " ")).toMatch(/nombre/);
    expect(processingProblem("https://app.apollo.io/#/people?page=1", 5000, "Ferias")).toBeNull();
  });
  it("cifras cortas como en el diseño", () => {
    expect(fmtK(0)).toBe("0");
    expect(fmtK(12_000)).toBe("12k");
    expect(fmtK(1_500)).toBe("1,5k");
  });
});

import { PACK_PRUEBA_CREDITOS, esCuentaPruebas } from "../../supabase/functions/_shared/credits";
import { PACK_PRUEBA_MONEDAS } from "../../supabase/functions/_shared/coins";

describe("pack de prueba (solo xaviriera03@gmail.com)", () => {
  it("suman lo suyo, solo la cuenta de pruebas los ve y no salen más baratos que los normales", () => {
    const base = { mode: "payment", payment_status: "paid" };
    expect(creditosDeSesion({ ...base, payment_link: PACK_PRUEBA_CREDITOS.linkId })).toBe(100);
    expect(monedasDeSesion({ ...base, payment_link: PACK_PRUEBA_MONEDAS.linkId })).toBe(100);
    expect(esCuentaPruebas("XaviRiera03@gmail.com")).toBe(true);
    expect(esCuentaPruebas("info@onepulso.fun")).toBe(false);
    expect(esCuentaPruebas("otro@example.test")).toBe(false);
    expect(PACKS_CREDITOS.some((p) => p.id === "prueba")).toBe(false);
    expect(PACK_PRUEBA_CREDITOS.cents / PACK_PRUEBA_CREDITOS.credits).toBeGreaterThan(Math.max(...PACKS_CREDITOS.map((p) => p.cents / p.credits)));
    expect(PACK_PRUEBA_MONEDAS.cents / PACK_PRUEBA_MONEDAS.coins).toBeGreaterThan(Math.max(...PACKS_MONEDAS.map((p) => p.cents / p.coins)));
  });
});
