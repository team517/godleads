import { describe, expect, it } from "vitest";
import { companyOf, EMPTY_ACTIVITY, initialsOf, isCompanyKey, prettyDomain, scoreLead } from "@/lib/lead-score";

describe("empresa del contacto", () => {
  it("saca la empresa del CSV o del dominio", () => {
    expect(companyOf({ email: "ana@acme-corp.com" })).toEqual({ name: "Acme Corp", domain: "acme-corp.com", personal: false });
    expect(companyOf({ email: "ana@acme.com", custom_fields: { Company: "Acme S.L." } }).name).toBe("Acme S.L.");
    expect(companyOf({ email: "ana@gmail.com" })).toEqual({ name: "Correo personal", domain: "gmail.com", personal: true });
    expect(companyOf({ email: "ana@gmail.com", custom_fields: { empresa: "Mi Tienda" } }).name).toBe("Mi Tienda");
  });
  it("limpia dominios", () => {
    expect(prettyDomain("mail.empresa.es")).toBe("Empresa");
    expect(prettyDomain("tienda.com.mx")).toBe("Tienda");
    expect(prettyDomain("www.big-data.co.uk")).toBe("Big Data");
  });
  it("iniciales y claves de empresa", () => {
    expect(initialsOf("Acme Corp")).toBe("AC");
    expect(initialsOf("ñu")).toBe("Ñ");
    expect(isCompanyKey("Company Name")).toBe(true);
    expect(isCompanyKey("title")).toBe(false);
  });
});

describe("puntuación", () => {
  const base = { email: "ana@acme.com" };
  it("un lead del que no sabemos nada es medio-bajo", () => {
    const s = scoreLead(base);
    expect(s.score).toBe(40);
    expect(s.level).toBe("medium");
  });
  it("verificado con datos completos sube; responder lo hace alto", () => {
    const lead = { ...base, verification_status: "valid", custom_fields: { first_name: "Ana", company: "Acme", title: "CEO" } };
    expect(scoreLead(lead).score).toBe(70);
    const r = scoreLead(lead, { ...EMPTY_ACTIVITY, sent: 2, opened: 1, replied: 1, campaigns: 1, last_replied_at: "2026-12-10T10:00:00Z" });
    expect(r.score).toBe(100);
    expect(r.level).toBe("high");
    expect(r.reasons.find((x) => x.label.startsWith("Respondió"))?.when).toBe("2026-12-10T10:00:00Z");
  });
  it("rebotar o darse de baja hunde; inválido también", () => {
    expect(scoreLead({ ...base, verification_status: "valid" }, { ...EMPTY_ACTIVITY, sent: 1, bounced: 1 }).level).toBe("low");
    expect(scoreLead({ ...base, verification_status: "valid" }, { ...EMPTY_ACTIVITY, sent: 1, unsubscribed: true }).score).toBe(0);
    expect(scoreLead({ ...base, verification_status: "invalid" }).score).toBe(0);
  });
  it("varios correos sin reacción restan; aperturas suman con tope", () => {
    expect(scoreLead(base, { ...EMPTY_ACTIVITY, sent: 3 }).score).toBe(30);
    expect(scoreLead(base, { ...EMPTY_ACTIVITY, sent: 5, opened: 5 }).score).toBe(65);
  });
  it("usa el estado del lead si no hay historial de envíos", () => {
    expect(scoreLead({ ...base, status: "replied" }).score).toBe(75);
    expect(scoreLead({ ...base, status: "bounced" }).score).toBe(0);
  });
  it("nunca sale del 0–100", () => {
    const s = scoreLead({ ...base, verification_status: "valid", custom_fields: { name: "A", company: "B", title: "C" } }, { ...EMPTY_ACTIVITY, sent: 9, opened: 9, replied: 3 });
    expect(s.score).toBe(100);
  });
});
