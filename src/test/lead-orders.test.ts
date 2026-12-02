// Pedidos de leads (02-12-2026): el CSV/Excel de resultados que sube el equipo → leads del cliente.
import { describe, expect, it } from "vitest";
import { rowToLead } from "../../supabase/functions/_shared/lead-orders";
import { resultRows } from "@/components/leads/LeadOrdersAdmin";

describe("resultados de un pedido", () => {
  it("CSV con comas o punto y coma, y la columna del correo con otro nombre", () => {
    const a = resultRows("First Name,Last Name,Email Address,Company\nLaura,Martín,laura@example.test,Ibérica\nPedro,Gil,no-es-correo,Gil\n", false);
    expect(a.error).toBeUndefined();
    expect(a.rows).toEqual([{ first_name: "Laura", last_name: "Martín", email: "laura@example.test", company: "Ibérica" }]);
    const b = resultRows("nombre;correo;empresa\nAna;ana@example.test;Acme\n", false);
    expect(b.rows[0]).toMatchObject({ email: "ana@example.test", empresa: "Acme" });
  });

  it("Excel (llega con tabuladores) y avisos claros", () => {
    expect(resultRows("Email\tName\nana@example.test\tAna\n", true).rows).toEqual([{ email: "ana@example.test", name: "Ana" }]);
    expect(resultRows("Name,Company\nAna,Acme\n", false).error).toMatch(/columna del correo/);
    expect(resultRows("Email\n", false).error).toMatch(/vacío/);
  });

  it("cada fila: correo en minúsculas y el resto como variables", () => {
    expect(rowToLead({ email: " Ana@Example.test ", first_name: "Ana", vacio: " ", linkedin_url: "https://linkedin.com/in/ana" }))
      .toEqual({ email: "ana@example.test", custom_fields: { first_name: "Ana", linkedin_url: "https://linkedin.com/in/ana" } });
    expect(rowToLead({ email: "sin-arroba" })).toBeNull();
  });
});

import { leadsToCsv } from "@/components/leads/LeadProcessing";
import { fmtMoney } from "@/components/settings/BillingInvoices";

describe("descarga y facturas", () => {
  it("CSV de resultados: correo + todas las columnas, con comillas cuando hace falta y BOM para Excel", () => {
    const csv = leadsToCsv([{ email: "ana@example.test", custom_fields: { first_name: "Ana", company: "Acme, S.L." } }, { email: "bo@example.test", custom_fields: { title: "CEO" } }]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv.slice(1).split("\r\n")).toEqual(["email,first_name,company,title", 'ana@example.test,Ana,"Acme, S.L.",', "bo@example.test,,,CEO"]);
  });
  it("importes en su moneda", () => {
    expect(fmtMoney(3000, "usd")).toMatch(/30/);
    expect(fmtMoney(3000, "usd")).toMatch(/US\$|\$/);
    expect(fmtMoney(2650, "eur")).toMatch(/26,50/);
  });
});
