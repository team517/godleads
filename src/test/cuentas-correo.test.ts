import { describe, expect, it, vi } from "vitest";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import {
  SHOP, accountState, accountStats, candidateDomains, distribute, domainsNeeded, fillDomains, isBuyableName, isValidUsername,
  keywordFrom, mailboxesFor, namesForDomain, providerForDomain, providerOf, quote, readyText, stepsDone, type AccountRow,
} from "@/lib/cuentas-correo";

const dom = (name: string, count: number, extra: Record<string, unknown> = {}) => ({ name, count, ...extra });

describe("precio de la tienda de buzones", () => {
  it("sueltas: buzones por unidad + dominios nuevos", () => {
    const q = quote({ provider: "google", pack: "single", quantity: 9, prewarmed: false, domains: [dom("a.com", 3), dom("b.com", 3), dom("c.com", 3)] });
    expect(q.ok).toBe(true);
    expect(q.mailboxes).toBe(9);
    expect(q.monthlyCents).toBe(9 * SHOP.singleMailboxCents + 3 * SHOP.domainCents);
    expect(q.oneTimeCents).toBe(0);
  });

  it("sueltas: no más de 10", () => {
    const q = quote({ provider: "google", pack: "single", quantity: 11, prewarmed: false, domains: [dom("a.com", 5), dom("b.com", 5), dom("c.com", 1)] });
    expect(q.ok).toBe(false);
    expect(q.errors.join(" ")).toMatch(/de 1 a 10/);
  });

  it("pack: precio fijo con los dominios incluidos (3 por dominio) y los de más se cobran", () => {
    const five = Array.from({ length: 5 }, (_, i) => dom(`d${i}.com`, 3));
    const q = quote({ provider: "google", pack: "pack15", quantity: 0, prewarmed: false, domains: five });
    expect(q.ok).toBe(true);
    expect(q.monthlyCents).toBe(6400);
    const eight = [...Array.from({ length: 7 }, (_, i) => dom(`e${i}.com`, 2)), dom("e7.com", 1)];
    const q2 = quote({ provider: "google", pack: "pack15", quantity: 0, prewarmed: false, domains: eight });
    expect(q2.ok).toBe(true);
    expect(q2.monthlyCents).toBe(6400 + 3 * SHOP.domainCents);
  });

  it("nunca más de 5 buzones por dominio: con menos dominios no deja", () => {
    const q = quote({ provider: "google", pack: "pack15", quantity: 0, prewarmed: false, domains: [dom("a.com", 6), dom("b.com", 5), dom("c.com", 4)] });
    expect(q.ok).toBe(false);
    const q2 = quote({ provider: "google", pack: "pack15", quantity: 0, prewarmed: false, domains: [dom("a.com", 5), dom("b.com", 5)] });
    expect(q2.ok).toBe(false);
    expect(q2.errors.join(" ")).toMatch(/al menos 3 dominios/);
  });

  it("dominios que ya son suyos: no se cobran y respetan sus huecos", () => {
    const q = quote({ provider: "google", pack: "single", quantity: 4, prewarmed: false, domains: [dom("mio.com", 2, { owned: true, freeSlots: 2 }), dom("nuevo.com", 2)] });
    expect(q.ok).toBe(true);
    expect(q.newDomains).toBe(1);
    expect(q.monthlyCents).toBe(4 * SHOP.singleMailboxCents + SHOP.domainCents);
    const q2 = quote({ provider: "google", pack: "single", quantity: 3, prewarmed: false, domains: [dom("mio.com", 3, { owned: true, freeSlots: 2 })] });
    expect(q2.ok).toBe(false);
  });

  it("buzones repartidos tienen que sumar exactamente lo pedido", () => {
    expect(quote({ provider: "google", pack: "single", quantity: 5, prewarmed: false, domains: [dom("a.com", 3)] }).ok).toBe(false);
    expect(quote({ provider: "google", pack: "single", quantity: 2, prewarmed: false, domains: [dom("a.com", 3)] }).ok).toBe(false);
    expect(quote({ provider: "google", pack: "single", quantity: 3, prewarmed: false, domains: [dom("a.com", 3), dom("a.com", 0)] }).ok).toBe(false);
  });

  it("pre-calentadas: sin cuota de dominio y con alta única", () => {
    const q = quote({ provider: "google", pack: "single", quantity: 6, prewarmed: true, domains: [dom("p1.com", 3, { prewarmedCount: 3 }), dom("p2.com", 3, { prewarmedCount: 3 })] });
    expect(q.ok).toBe(true);
    expect(q.monthlyCents).toBe(6 * SHOP.prewarmedMailboxCents);
    expect(q.oneTimeCents).toBe(6 * SHOP.prewarmedSetupCents);
    expect(quote({ provider: "mix", pack: "single", quantity: 3, prewarmed: true, domains: [dom("p1.com", 3, { prewarmedCount: 3 })] }).ok).toBe(false);
  });

  it("todos los packs dejan margen sobre lo que cuesta en Zapmail", () => {
    for (const p of SHOP.packs) {
      const d = Math.ceil(p.mailboxes / 3);
      const q = quote({ provider: "google", pack: p.id, quantity: 0, prewarmed: false, domains: Array.from({ length: d }, (_, i) => dom(`x${i}.com`, distribute(p.mailboxes, d)[i])) });
      expect(q.ok).toBe(true);
      expect(q.monthlyCents / 100).toBeGreaterThan(q.costMonthlyUsd * SHOP.cost.usdToEur * 1.1);
    }
    const single = quote({ provider: "google", pack: "single", quantity: 1, prewarmed: false, domains: [dom("a.com", 1)] });
    expect(single.monthlyCents / 100).toBeGreaterThan(single.costMonthlyUsd * SHOP.cost.usdToEur * 1.1);
    // Y el pack sale más barato por buzón que las sueltas.
    for (const p of SHOP.packs) expect(p.cents / p.mailboxes).toBeLessThan(SHOP.singleMailboxCents + SHOP.domainCents / 3);
  });
});

describe("reglas de dominios y nombres", () => {
  it("dominios necesarios y reparto", () => {
    expect(domainsNeeded(15, 3)).toBe(5);
    expect(domainsNeeded(15, 9)).toBe(3); // nunca más de 5 por dominio
    expect(distribute(10, 4)).toEqual([3, 3, 2, 2]);
    expect(mailboxesFor("pack60", 3)).toBe(60);
    expect(mailboxesFor("single", 7)).toBe(7);
  });

  it("llenado de dominios: lo que falta y lo que sobra", () => {
    expect(fillDomains(9, 3, [{ name: "a", cap: 5 }, { name: "b", cap: 5 }])).toEqual({ counts: [3, 3], missing: 3, spare: 0 });
    expect(fillDomains(4, 3, [{ name: "a", cap: 5 }, { name: "b", cap: 5 }, { name: "c", cap: 5 }])).toEqual({ counts: [3, 1, 0], missing: 0, spare: 1 });
    expect(fillDomains(4, 3, [{ name: "mio", cap: 1 }, { name: "b", cap: 5 }])).toEqual({ counts: [1, 3], missing: 0, spare: 0 });
  });

  it("«Mitad y mitad» alterna proveedor por dominio", () => {
    expect([0, 1, 2, 3].map((i) => providerForDomain("mix", i))).toEqual(["google", "microsoft", "google", "microsoft"]);
    expect(providerForDomain("microsoft", 0)).toBe("microsoft");
  });

  it("palabra y dominios parecidos", () => {
    expect(keywordFrom("Nexora Labs S.L.")).toBe("nexoralabs");
    expect(keywordFrom("nexora.es")).toBe("nexora");
    expect(keywordFrom("Café Ñandú")).toBe("cafenandu");
    const c = candidateDomains("nexora");
    expect(c.length).toBe(20);
    expect(c).toContain("nexorahq.com");
    expect(c).toContain("getnexora.com");
    expect(new Set(c).size).toBe(c.length);
    expect(c.every(isBuyableName)).toBe(true);
    expect(candidateDomains("a")).toEqual([]);
    expect(isBuyableName("mail.nexora.com")).toBe(false);
    expect(isBuyableName("nexora.es")).toBe(false);
  });

  it("nombres de buzón con el equipo, válidos y sin repetir", () => {
    const n = namesForDomain([{ first: "Lucía", last: "Romero" }, { first: "Marc", last: "Ferrer" }], 5);
    expect(n.map((x) => x.username)).toEqual(["lucia", "l.romero", "lucia.romero", "marc", "m.ferrer"]);
    expect(n[0]).toMatchObject({ firstName: "Lucía", lastName: "Romero" });
    const solo = namesForDomain([], 5);
    expect(solo).toHaveLength(5);
    expect(solo.every((x) => isValidUsername(x.username))).toBe(true);
    expect(isValidUsername("lucia..romero")).toBe(false);
    expect(isValidUsername(".lucia")).toBe(false);
    expect(isValidUsername("Lucia")).toBe(false);
  });
});

describe("estado de cada buzón", () => {
  const base: AccountRow = {
    id: "1", email: "lucia@nexora-mail.com", first_name: "Lucía", last_name: "Romero", smtp_host: "smtp.gmail.com", status: "connected",
    daily_limit: 50, sent_today: 10, warmup_score: 98, warmup_status_instantly: 1, instantly_account_status: 1,
    warmup_started_at: null, instantly_synced_at: null, sending_paused_at: null, created_at: "2026-12-01T00:00:00Z",
  };
  const now = Date.parse("2026-12-18T12:00:00Z");

  it("activa, calentando, pausada y sin conexión", () => {
    expect(accountState(base, now).state).toBe("active");
    const warm = accountState({ ...base, warmup_started_at: "2026-12-11T12:00:00Z" }, now);
    expect(warm.state).toBe("warm");
    expect(warm.warmPct).toBe(50);
    expect(accountState({ ...base, sending_paused_at: "2026-12-18T00:00:00Z" }, now).state).toBe("pause");
    expect(accountState({ ...base, status: "auth_failed" }, now).state).toBe("off");
    // Vetado en Instantly: no cuenta como calentando.
    expect(accountState({ ...base, warmup_started_at: "2026-12-15T00:00:00Z", warmup_status_instantly: -1 }, now).state).toBe("active");
  });

  it("estadísticas: activos, capacidad a 30/día, salud media y calentando", () => {
    const rows = [
      base,
      { ...base, id: "2", smtp_host: "smtp.office365.com", warmup_score: 90 },
      { ...base, id: "3", warmup_started_at: "2026-12-16T12:00:00Z", warmup_score: null },
      { ...base, id: "4", sending_paused_at: "2026-12-18T00:00:00Z" },
      { ...base, id: "5", status: "error", smtp_host: "smtp.ionos.es" },
    ];
    const s = accountStats(rows, now);
    expect(s).toMatchObject({ active: 3, google: 2, microsoft: 1, other: 0, capacity: 90, health: 94, warming: 1 });
    expect(readyText(s.readyAt, now)).toMatch(/lista en 12 días/);
    expect(readyText(null, now)).toBe("ninguna ahora mismo");
    expect(providerOf("smtp.ionos.es")).toBe("other");
  });

  it("pasos del pedido en marcha", () => {
    expect(stepsDone("buying_domains")).toBe(0);
    expect(stepsDone("creating")).toBe(1);
    expect(stepsDone("creating", { dns: true })).toBe(2);
    expect(stepsDone("warming")).toBe(3);
    expect(stepsDone("done")).toBe(5);
    expect(stepsDone("review")).toBe(0);
  });
});

describe("nombres en un dominio que ya es suyo", () => {
  it("se salta los que ya existen", () => {
    const n = namesForDomain([{ first: "Lucía", last: "Romero" }], 2, ["lucia", "l.romero"]);
    expect(n.map((x) => x.username)).toEqual(["lucia.romero", "luciaromero"]);
  });
});
