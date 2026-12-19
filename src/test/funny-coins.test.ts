import { describe, expect, it } from "vitest";
import { PACKS_FUNNY, coinsDelPack, eurPorCoin, COSTES_FUNNY, GRATIS_FUNNY } from "../../supabase/functions/_shared/funny-coins";
import { monedasDeSesion, PACKS_MONEDAS } from "../../supabase/functions/_shared/coins";
import { rowsToSave, type FinderLead } from "../../supabase/functions/_shared/lead-finder";
import { publicIdFromUrl } from "../../supabase/functions/_shared/linkedin";

describe("packs de Funny Coins", () => {
  it("cuatro packs con enlace de Stripe real, en euros y de más barato a más caro", () => {
    expect(PACKS_FUNNY.map((p) => [p.coins, p.bonus, p.cents])).toEqual([[2500, 0, 1500], [10000, 1000, 4900], [25000, 5000, 9900], [100000, 30000, 29900]]);
    for (const p of PACKS_FUNNY) {
      expect(p.linkId).toMatch(/^plink_/);
      expect(p.url).toMatch(/^https:\/\/buy\.stripe\.com\//);
    }
    expect(PACKS_FUNNY.filter((p) => p.recommended).map((p) => p.id)).toEqual(["p25k"]);
  });
  it("€ por coin como en el diseño (precio / (coins + regalo))", () => {
    expect(PACKS_FUNNY.map(eurPorCoin)).toEqual(["0,006 €", "0,0045 €", "0,0033 €", "0,0023 €"]);
    expect(coinsDelPack(PACKS_FUNNY[2])).toBe(30000);
  });
  it("la lista de costes solo tiene lo que existe", () => {
    expect(COSTES_FUNNY.map((c) => c.coins)).toEqual([1, 1, 1, 0.75]);
    expect(GRATIS_FUNNY).toHaveLength(4);
  });
});

describe("webhook: coins de una compra", () => {
  const paid = { mode: "payment", payment_status: "paid" };
  it("los packs nuevos dan coins + regalo por su enlace", () => {
    for (const p of PACKS_FUNNY) expect(monedasDeSesion({ ...paid, payment_link: p.linkId, amount_total: p.cents })).toBe(p.coins + p.bonus);
  });
  it("por metadata solo si cuadra el importe", () => {
    expect(monedasDeSesion({ ...paid, metadata: { kind: "coins", coins: "30000" }, amount_total: 9900 })).toBe(30000);
    expect(monedasDeSesion({ ...paid, metadata: { kind: "coins", coins: "30000" }, amount_total: 100 })).toBe(0);
  });
  it("los packs viejos se siguen reconociendo y sin pagar no da nada", () => {
    expect(monedasDeSesion({ ...paid, payment_link: PACKS_MONEDAS[0].linkId, amount_total: PACKS_MONEDAS[0].cents })).toBe(PACKS_MONEDAS[0].coins);
    expect(monedasDeSesion({ mode: "payment", payment_status: "unpaid", payment_link: PACKS_FUNNY[0].linkId })).toBe(0);
    expect(monedasDeSesion({ ...paid, payment_link: null, amount_total: 1500 })).toBe(0);
  });
});

describe("guardar leads del buscador", () => {
  const lead = (name: string, company: string, linkedin: string | null, hidden = false): FinderLead => ({
    name, company, title: "CEO", location: "Madrid, Spain", company_logo: null, company_domain: "ejemplo.es", linkedin, has_linkedin: !!linkedin, hidden,
  });
  const leads = [
    lead("Ana Prueba Uno", "Empresa A", "https://www.linkedin.com/in/ana-prueba-uno"),
    lead("Nombre oculto", "Empresa B", "https://www.linkedin.com/in/oculto", true),
    lead("Luis Prueba", "Empresa C", null),
    lead("Marta Prueba", "Empresa D", "linkedin.com/in/marta-prueba/"),
  ];
  it("solo acepta los que siguen en su sitio, visibles y con LinkedIn", () => {
    const { rows, skipped } = rowsToSave(leads, [
      { i: 0, name: "Ana Prueba Uno", company: "Empresa A" },
      { i: 1, name: "Nombre oculto", company: "Empresa B" },
      { i: 2, name: "Luis Prueba", company: "Empresa C" },
      { i: 3, name: "Marta Prueba", company: "Otra" },
      { i: 9, name: "x", company: "y" },
    ], publicIdFromUrl);
    expect(rows.map((r) => r.public_identifier)).toEqual(["ana-prueba-uno"]);
    expect(skipped).toBe(4);
    expect(rows[0]).toMatchObject({ i: 0, first_name: "Ana", last_name: "Prueba Uno", linkedin_url: "https://www.linkedin.com/in/ana-prueba-uno/", company_name: "Empresa A" });
  });
  it("no repite el mismo perfil y tolera acentos y espacios", () => {
    const { rows } = rowsToSave([...leads, leads[3]], [
      { i: 3, name: " marta  prueba ", company: "EMPRESA D" },
      { i: 4, name: "Marta Prueba", company: "Empresa D" },
    ], publicIdFromUrl);
    expect(rows).toHaveLength(1);
  });
  it("como mucho 50 de una vez", () => {
    const many = Array.from({ length: 60 }, (_, i) => lead(`P${i}`, `E${i}`, `https://www.linkedin.com/in/p-${i}`));
    expect(rowsToSave(many, many.map((l, i) => ({ i, name: l.name, company: l.company })), publicIdFromUrl).rows).toHaveLength(50);
  });
});
