import { describe, expect, it } from "vitest";
import { calcularPlazas, cuentasIncluidas, extrasNecesarias, hayHueco, mensajeLimite, necesitaPlazaExtra, precioCuentaExtra, PRECIOS_CUENTA_EXTRA, textoUso } from "@/lib/channel-seats";
import { leerSuscripcion } from "../../supabase/functions/_shared/stripe-plan";

describe("cuentas de WhatsApp y LinkedIn por plan", () => {
  it("Growth trae 1, Scale (el más alto) 2, Starter ninguna; sin plan activo, ninguna", () => {
    expect(cuentasIncluidas("growth", "active")).toBe(1);
    expect(cuentasIncluidas("scale", "trialing")).toBe(2);
    expect(cuentasIncluidas("starter", "active")).toBe(0);
    expect(cuentasIncluidas("scale", "past_due")).toBe(0);
  });

  it("la primera entra con el plan; la segunda pide una extra", () => {
    const g0 = calcularPlazas("whatsapp", { unlimited: false, tier: "growth", status: "active", extra: 0, used: 0, hasSubscription: true });
    expect(hayHueco(g0)).toBe(true);
    const g1 = { ...g0, used: 1 };
    expect(hayHueco(g1)).toBe(false);
    expect(g1.can_buy).toBe(true);
    expect(mensajeLimite(g1)).toMatch(/15 \$\/mes/);
    const conExtra = calcularPlazas("whatsapp", { unlimited: false, tier: "growth", status: "active", extra: 1, used: 1, hasSubscription: true });
    expect(conExtra.limit).toBe(2);
    expect(hayHueco(conExtra)).toBe(true);
  });

  it("Scale: 2 cuentas de LinkedIn y 2 números sin pagar nada más", () => {
    for (const canal of ["whatsapp", "linkedin"] as const) {
      const p = calcularPlazas(canal, { unlimited: false, tier: "scale", status: "active", extra: 0, used: 1, hasSubscription: true });
      expect(hayHueco(p)).toBe(true);
      expect(hayHueco({ ...p, used: 2 })).toBe(false);
    }
  });

  it("el equipo no tiene límite; sin suscripción de Stripe no se puede comprar", () => {
    expect(hayHueco(calcularPlazas("linkedin", { unlimited: true, used: 9, hasSubscription: false }))).toBe(true);
    const manual = calcularPlazas("linkedin", { unlimited: false, tier: "growth", status: "active", used: 1, hasSubscription: false });
    expect(manual.can_buy).toBe(false);
    expect(mensajeLimite(manual)).toMatch(/suscripción activa/);
  });

  it("al desconectar, solo se pagan las extra que hacen falta", () => {
    const p = calcularPlazas("whatsapp", { unlimited: false, tier: "growth", status: "active", extra: 2, used: 2, hasSubscription: true });
    expect(extrasNecesarias(p)).toBe(1);
    expect(extrasNecesarias({ ...p, used: 1 })).toBe(0);
  });

  it("reconectar o tener una caída no pide pagar", () => {
    const full = calcularPlazas("whatsapp", { unlimited: false, tier: "growth", status: "active", used: 1, hasSubscription: true });
    expect(necesitaPlazaExtra(full, [{ status: "ok" }])).toBe(true);
    expect(necesitaPlazaExtra(full, [{ status: "ok" }], "acc-id")).toBe(false);
    expect(necesitaPlazaExtra(full, [{ status: "credentials" }])).toBe(false);
    expect(textoUso(full)).toContain("1 de 1");
  });

  it("precios: mensual y anual por canal; la suscripción cuenta las extra sin cambiar el plan", () => {
    expect(PRECIOS_CUENTA_EXTRA[precioCuentaExtra("whatsapp", "year")]).toEqual({ canal: "whatsapp", interval: "year" });
    expect(PRECIOS_CUENTA_EXTRA[precioCuentaExtra("linkedin", null)]).toEqual({ canal: "linkedin", interval: "month" });
    expect(precioCuentaExtra("whatsapp", "month")).toBe("price_1UiWOS2ObXNkJIex7LDDKnZ6"); // 15 €, no el antiguo de 13 €
    const r = leerSuscripcion([
      { productId: "prod_VbP8T2qoDDeJOO", priceId: "price_1UaCK42ObXNkJIexveYDJQRh", quantity: 1 },
      { productId: "prod_x", priceId: precioCuentaExtra("whatsapp", "month"), quantity: 2 },
      { productId: "prod_y", priceId: precioCuentaExtra("linkedin", "month"), quantity: 1 },
    ], null);
    expect(r).toMatchObject({ tier: "growth", extraWhatsapp: 2, extraLinkedin: 1, esNuestra: true });
  });
});
