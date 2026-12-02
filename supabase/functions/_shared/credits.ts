// Créditos de Funnyleads (02-12-2026). Son OTRA moneda, distinta de las monedas:
//   · créditos → sacar y procesar leads (enlace de búsqueda de Apollo): 1 crédito = 1 lead
//   · monedas  → verificar correos y personalizar con IA (ver coins.ts)
// Los packs se pagan en dólares con enlaces de pago de Stripe; el webhook firmado suma los créditos
// (credit_purchases, idempotente por sesión). Nadie suma créditos desde el navegador.

export const COSTE_LEAD = 1;
export const LEADS_MIN = 1_000;
export const LEADS_MAX = 50_000;

export interface PackCreditos {
  id: "starter" | "growth" | "scale" | "pro" | "business";
  name: string; blurb: string; credits: number; cents: number; linkId: string; url: string; recommended?: boolean;
}

export const PACKS_CREDITOS: PackCreditos[] = [
  { id: "starter", name: "Starter", blurb: "Ideal para empezar a procesar leads.", credits: 10_000, cents: 3_000, linkId: "plink_1UiF5x2ObXNkJIexbASLwlkm", url: "https://buy.stripe.com/14A5kwf6u0CU1i95o42ZO0R" },
  { id: "growth", name: "Growth", blurb: "Aumenta tu volumen de leads.", credits: 25_000, cents: 6_900, linkId: "plink_1UiF6H2ObXNkJIexAvSWZeck", url: "https://buy.stripe.com/14AdR2e2qdpGf8ZeYE2ZO0S" },
  { id: "scale", name: "Scale", blurb: "El más popular para equipos en crecimiento.", credits: 45_000, cents: 11_900, linkId: "plink_1UiF6I2ObXNkJIexU6cEkCOq", url: "https://buy.stripe.com/bJe7sE7E2clC1i9eYE2ZO0T", recommended: true },
  { id: "pro", name: "Pro", blurb: "Para un uso intensivo y equipos más activos.", credits: 85_000, cents: 21_900, linkId: "plink_1UiF6J2ObXNkJIexCWCDUUyQ", url: "https://buy.stripe.com/bJecMYcYmclC4ul7wc2ZO0U" },
  { id: "business", name: "Business", blurb: "Máximo rendimiento para equipos grandes.", credits: 150_000, cents: 37_900, linkId: "plink_1UiF6K2ObXNkJIexqt6BZc7L", url: "https://buy.stripe.com/eVq00cf6u71i4ul4k02ZO0V" },
];

/** "$2,64" por cada 1.000 créditos (dos decimales, redondeo normal). */
export function precioPorMil(p: Pick<PackCreditos, "credits" | "cents">): number {
  return Math.round((p.cents / (p.credits / 1000))) / 100;
}

export interface SesionCompraCreditos {
  mode?: string | null; payment_status?: string | null; payment_link?: string | null;
  metadata?: Record<string, string> | null; amount_total?: number | null; currency?: string | null;
}

/** Créditos que da un checkout completado y cobrado (0 si no es una compra de créditos). Puro.
 *  Manda el enlace de pago; la metadata sólo vale si además cuadran importe y moneda con un pack. */
export function creditosDeSesion(s: SesionCompraCreditos | null | undefined): number {
  if (!s || s.mode !== "payment" || s.payment_status !== "paid") return 0;
  const porEnlace = PACKS_CREDITOS.find((p) => p.linkId === s.payment_link);
  if (porEnlace) return porEnlace.credits;
  if (s.metadata?.kind === "credits" && String(s.currency || "").toLowerCase() === "usd") {
    const n = Number(s.metadata.credits);
    const pack = PACKS_CREDITOS.find((p) => p.credits === n && p.cents === s.amount_total);
    if (pack) return pack.credits;
  }
  return 0;
}

/** ¿Es un enlace de búsqueda de personas de Apollo? (https://app.apollo.io/#/people…) */
export function esEnlaceApollo(url: string): boolean {
  const u = String(url || "").trim();
  return /^https:\/\/app\.apollo\.io\/#\/people(\?|$|\/)/i.test(u) || /^https:\/\/app\.apollo\.io\/#\/people$/i.test(u);
}
