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

import { DISCOVER_PRESETS, aiToFilters, describeFilters, shuffled, toSearchFilters as toSF } from "../../supabase/functions/_shared/lead-finder";

describe("sugerencias", () => {
  it("todas las sugerencias son filtros válidos", () => {
    for (const p of DISCOVER_PRESETS) expect(cleanFilters(p.filters)).toEqual(p.filters);
  });
  it("mezclar no pierde ni repite elementos", () => {
    const a = Array.from({ length: 20 }, (_, i) => i);
    const b = shuffled(a);
    expect([...b].sort((x, y) => x - y)).toEqual(a);
    expect(a).toEqual(Array.from({ length: 20 }, (_, i) => i));
  });
});

describe("tipo de empresa y modo Empresas", () => {
  it("acepta tipos válidos y descarta los inventados", () => {
    expect(cleanFilters({ businessTypes: ["agency", "banco", "manufacturer"] }).businessTypes).toEqual(["agency", "manufacturer"]);
  });
  it("modo Empresas: un contacto por empresa, pero no cuenta como filtro", () => {
    const f = cleanFilters({ onePerCompany: true });
    expect(f.onePerCompany).toBe(true);
    expect(hasAnyFilter(f)).toBe(false);
    expect(toSF({ titles: ["CEO"], onePerCompany: true, businessTypes: ["consulting"] })).toMatchObject({
      show_one_lead_per_company: true, businessType: { include: ["consulting"] },
    });
  });
});

describe("búsqueda con IA", () => {
  it("convierte la respuesta de la IA en filtros válidos", () => {
    const f = aiToFilters({
      titles: ["Director de Compras", "Procurement Manager"], countries: ["Spain"], cities: ["Madrid", "Barcelona"],
      industries: ["Manufacturing", "Inventada"], levels: ["Director-Level"], sizes: ["250 - 1000"], businessTypes: ["manufacturer"], keywords: "maquinaria",
    });
    expect(f.titles).toEqual(["Director de Compras", "Procurement Manager"]);
    expect(f.locations).toEqual([{ city: "Madrid", country: "Spain" }, { city: "Barcelona", country: "Spain" }]);
    expect(f.industries).toEqual(["Manufacturing"]);
    expect(f.businessTypes).toEqual(["manufacturer"]);
    expect(f.keywords).toBe("maquinaria");
  });
  it("solo países si no hay ciudades; nada si la IA devuelve basura", () => {
    expect(aiToFilters({ countries: ["Spain", "Portugal"] }).locations).toEqual([{ country: "Spain" }, { country: "Portugal" }]);
    expect(aiToFilters("hola")).toEqual({});
    expect(aiToFilters(null)).toEqual({});
  });
  it("título legible de una búsqueda", () => {
    expect(describeFilters({ titles: ["CEO"], locations: [{ country: "Spain" }] })).toBe("CEO · España");
    expect(describeFilters({ levels: ["Owner"], sizes: ["0 - 25"], industries: ["Software & Internet"] })).toBe("Propietario · Software e internet · 1 a 25 empleados");
    expect(describeFilters({})).toBe("Búsqueda");
  });
});

import { batchCompanies, pageCount, pageToBatch, relaxSteps } from "../../supabase/functions/_shared/lead-finder";

describe("páginas", () => {
  it("página → tanda de 50 y posición", () => {
    expect(pageToBatch(1)).toEqual({ batch: 0, offset: 0 });
    expect(pageToBatch(2)).toEqual({ batch: 0, offset: 25 });
    expect(pageToBatch(3)).toEqual({ batch: 1, offset: 0 });
    expect(pageToBatch(20)).toEqual({ batch: 9, offset: 25 });
  });
  it("cuántas páginas se ofrecen", () => {
    expect(pageCount(119329, [50], true)).toBe(20);   // tope: 10 tandas de 50
    expect(pageCount(60, [50], true)).toBe(3);
    expect(pageCount(30, [30], false)).toBe(2);
    expect(pageCount(0, [0], false)).toBe(1);
    expect(pageCount(5000, [50, 50, 12], false)).toBe(5);
  });
  it("empresas de una tanda, sin repetir", () => {
    expect(batchCompanies({ leads: [{ companyName: "Acme" }, { companyName: "acme" }, { companyName: "" }, { companyName: "Beta" }] })).toEqual(["Acme", "Beta"]);
    expect(batchCompanies(null)).toEqual([]);
  });
  it("la exclusión de empresas va en company_name", () => {
    expect(toSF({ titles: ["CEO"] }, ["Acme"])).toMatchObject({ company_name: { exclude: ["Acme"] } });
    expect(toSF({ companies: ["Beta"] }, ["Acme"])).toMatchObject({ company_name: { include: ["Beta"], exclude: ["Acme"] } });
  });
});

describe("IA: menos filtros y ampliar si no hay nadie", () => {
  it("con cargos quita nivel y departamento", () => {
    const f = aiToFilters({ titles: ["CMO"], levels: ["C-Level"], departments: ["Marketing"], countries: ["Spain"] });
    expect(f).toEqual({ titles: ["CMO"], locations: [{ country: "Spain" }] });
  });
  it("amplía quitando primero lo más restrictivo", () => {
    const steps = relaxSteps({ titles: ["CEO"], keywords: "dental", sizes: ["0 - 25"], industries: ["Retail"] });
    expect(steps.map((s) => Object.keys(s).sort().join(","))).toEqual([
      "industries,keywords,sizes,titles", "industries,sizes,titles", "industries,titles", "titles",
    ]);
  });
});
