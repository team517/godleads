import { describe, expect, it } from "vitest";
import { canonicalFilters, cleanFilters, hasAnyFilter, searchLimits, toFinderLeads, toSearchFilters } from "../../supabase/functions/_shared/lead-finder";

describe("cleanFilters", () => {
  it("quita campos raros, valores fuera de lista y duplicados", () => {
    const f = cleanFilters({
      titles: ["  CEO ", "CEO", "", 3, "Director comercial"],
      industries: ["Manufacturing", "Hackeo"],
      levels: ["Owner", "Dios"],
      sizes: ["0 - 25", "1 - 2"],
      locations: [{ city: "Madrid", country: "Spain" }, { city: "" }, { country: "Spain" }, "x"],
      keywords: "  logística   y maquinaria ",
      evil: { $where: 1 },
    });
    expect(f).toEqual({
      titles: ["CEO", "Director comercial"],
      locations: [{ city: "Madrid", country: "Spain" }, { country: "Spain" }],
      industries: ["Manufacturing"],
      levels: ["Owner"],
      sizes: ["0 - 25"],
      keywords: "logística y maquinaria",
    });
  });
  it("limita a 10 elementos y 80 caracteres", () => {
    const f = cleanFilters({ titles: Array.from({ length: 30 }, (_, i) => `t${i}`), companies: ["x".repeat(200)] });
    expect(f.titles).toHaveLength(10);
    expect(f.companies![0]).toHaveLength(80);
  });
  it("sin filtros no hay búsqueda", () => {
    expect(hasAnyFilter(cleanFilters({}))).toBe(false);
    expect(hasAnyFilter(cleanFilters(null))).toBe(false);
  });
});

describe("toSearchFilters", () => {
  it("traduce al formato de Instantly", () => {
    expect(toSearchFilters({ titles: ["CEO"], locations: [{ country: "Spain" }], industries: ["Retail"], levels: ["Owner"], departments: ["Sales"], sizes: ["25 - 100"], companies: ["Acme"], keywords: "saas" })).toEqual({
      title: { include: ["CEO"] },
      locations: { include: [{ country: "Spain" }] },
      industry: { include: ["Retail"] },
      level: ["Owner"],
      department: ["Sales"],
      employeeCount: ["25 - 100"],
      company_name: { include: ["Acme"] },
      keyword_filter: { include: "saas" },
    });
  });
});

describe("canonicalFilters", () => {
  it("el orden y las mayúsculas no cambian la clave de caché", () => {
    expect(canonicalFilters({ titles: ["CEO", "cto"], industries: ["Retail"] })).toBe(canonicalFilters({ industries: ["Retail"], titles: ["CTO", "ceo"] }));
    expect(canonicalFilters({ titles: ["CEO"] })).not.toBe(canonicalFilters({ titles: ["CFO"] }));
  });
});

describe("toFinderLeads", () => {
  const raw = { leads: [{ firstName: "Ana", lastName: "Pérez", jobTitle: "CEO", location: "Madrid, Spain", linkedIn: "linkedin.com/in/ana", companyName: "Acme", companyLogo: "https://x/logo.png", companyDomain: "https://www.Acme.es/" }, { identityHidden: true, companyLogo: "javascript:alert(1)" }] };
  it("a un cliente no le llega la URL de LinkedIn, solo que la tiene", () => {
    const [a, b] = toFinderLeads(raw, false);
    expect(a).toMatchObject({ name: "Ana Pérez", title: "CEO", company: "Acme", company_domain: "acme.es", linkedin: null, has_linkedin: true, hidden: false });
    expect(b).toMatchObject({ name: "Nombre oculto", company_logo: null, has_linkedin: false, hidden: true });
  });
  it("al admin sí, con https", () => {
    expect(toFinderLeads(raw, true)[0].linkedin).toBe("https://linkedin.com/in/ana");
  });
  it("nunca más de 50 y nunca correos", () => {
    const many = { leads: Array.from({ length: 80 }, () => ({ firstName: "x", email: "x@y.com" })) };
    const out = toFinderLeads(many, true);
    expect(out).toHaveLength(50);
    expect(JSON.stringify(out)).not.toContain("@y.com");
  });
});

describe("searchLimits", () => {
  it("clientes con menos margen que admins", () => {
    expect(searchLimits(false).perHour).toBeLessThan(searchLimits(true).perHour);
  });
});
