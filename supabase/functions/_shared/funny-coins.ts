// Funny Coins (19-12-2026): la ÚNICA moneda de Funnyleads. Sustituye a las «monedas» (moradas) y a los
// «créditos» (dorados): el saldo vive en profiles.coins y los créditos que hubiera se pasaron 1:1.
// Qué cuesta cada cosa (lo que no sirve, no se cobra):
//   · guardar un lead del buscador (nombre, cargo, empresa y LinkedIn) → 1 coin (los que ya tienes, gratis)
//   · verificar un email → 1 coin
//   · sacar un lead de Apollo (procesamiento) → 1 coin por lead entregado (lo que sobra se devuelve)
//   · Funny IA personaliza un lead → 0,75 coins
// Packs: pago único en euros con enlaces de pago de Stripe; el webhook firmado suma las coins (base + regalo).

export const COSTE_LEAD_LINKEDIN = 1;

export interface PackFunny {
  id: "p2500" | "p10k" | "p25k" | "p100k";
  coins: number;      // coins del pack
  bonus: number;      // de regalo
  cents: number;      // precio en céntimos de euro (sin IVA)
  linkId: string;     // plink_… de Stripe
  url: string;        // https://buy.stripe.com/…
  tag?: string;       // «10K» en la faja del fajo
  recommended?: boolean;
}

export const PACKS_FUNNY: PackFunny[] = [
  { id: "p2500", coins: 2_500, bonus: 0, cents: 1_500, linkId: "plink_1UoBSZ2ObXNkJIex6cb9MSDh", url: "https://buy.stripe.com/eVq8wI5vUclCbWN17O2ZO10" },
  { id: "p10k", coins: 10_000, bonus: 1_000, cents: 4_900, linkId: "plink_1UoBSa2ObXNkJIexIbUcsTbU", url: "https://buy.stripe.com/bJe00c7E25XeaSJ9Ek2ZO11", tag: "10K" },
  { id: "p25k", coins: 25_000, bonus: 5_000, cents: 9_900, linkId: "plink_1UoBSb2ObXNkJIexHYpCetpb", url: "https://buy.stripe.com/6oU14g3nMdpG6Ct2bS2ZO12", tag: "25K", recommended: true },
  { id: "p100k", coins: 100_000, bonus: 30_000, cents: 29_900, linkId: "plink_1UoBSb2ObXNkJIexWcfoiVAE", url: "https://buy.stripe.com/5kQcMYcYm2L2e4V5o42ZO13", tag: "100K" },
];

/** Coins que entrega un pack (las del pack + las de regalo). */
export const coinsDelPack = (p: Pick<PackFunny, "coins" | "bonus">) => p.coins + p.bonus;

/** € por coin, como en el diseño: precio / (coins + regalo), con 4 decimales como mucho y sin ceros de sobra. */
export function eurPorCoin(p: Pick<PackFunny, "coins" | "bonus" | "cents">): string {
  const v = p.cents / 100 / coinsDelPack(p);
  return v.toLocaleString("es-ES", { minimumFractionDigits: 3, maximumFractionDigits: 4 }).replace(/(,\d{3}\d*?)0+$/, "$1") + " €";
}

/** Lo que cuesta cada cosa (pantalla «Qué cuesta cada cosa»). Solo lo que existe hoy. */
export const COSTES_FUNNY: { key: string; label: string; coins: number }[] = [
  { key: "linkedin", label: "Lead de LinkedIn del buscador", coins: COSTE_LEAD_LINKEDIN },
  { key: "verify", label: "Verificar un email", coins: 1 },
  { key: "apollo", label: "Lead de Apollo procesado", coins: 1 },
  { key: "ai", label: "Funny IA personaliza un lead", coins: 0.75 },
];
export const GRATIS_FUNNY: { key: string; label: string }[] = [
  { key: "dups", label: "Duplicados y leads que ya tienes" },
  { key: "unused", label: "Leads de Apollo que no te entregamos" },
  { key: "campaigns", label: "Campañas de email y LinkedIn" },
  { key: "unibox", label: "Unibox y respuestas de Funny" },
];
