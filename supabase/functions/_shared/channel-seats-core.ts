// Cuentas de WhatsApp y LinkedIn por plan (03-12-2026, petición del dueño). Sin imports: lo usan las
// funciones (Deno) y las pruebas (Vitest). La misma regla está en src/lib/channel-seats.ts.
//   Growth → 1 número de WhatsApp y 1 cuenta de LinkedIn incluidos.
//   Scale (el plan más alto; el plan a medida se guarda como "scale") → 2 y 2.
//   Cada cuenta más: 15 $/mes (13 € en las suscripciones en euros), una línea de la suscripción.

export type Canal = "whatsapp" | "linkedin";

export const CUENTA_EXTRA_USD = 15;
export const CUENTA_EXTRA_EUR = 13;

/** Precios de Stripe de la cuenta extra (en euros, con opción en dólares). */
export const PRECIOS_CUENTA_EXTRA: Record<string, { canal: Canal; interval: "month" | "year" }> = {
  price_1UiW5l2ObXNkJIexu6cIhG63: { canal: "whatsapp", interval: "month" },
  price_1UiW5m2ObXNkJIexTK4Wf65r: { canal: "whatsapp", interval: "year" },
  price_1UiW5n2ObXNkJIexzYj3VA5B: { canal: "linkedin", interval: "month" },
  price_1UiW5q2ObXNkJIexkmD8zgp6: { canal: "linkedin", interval: "year" },
};

export function precioCuentaExtra(canal: Canal, interval: string | null | undefined): string {
  const iv = interval === "year" ? "year" : "month";
  return Object.entries(PRECIOS_CUENTA_EXTRA).find(([, v]) => v.canal === canal && v.interval === iv)![0];
}

const ACTIVOS = ["active", "trialing"];

/** Cuentas de un canal que trae el plan (sin contar las extra pagadas). */
export function cuentasIncluidas(tier: string | null | undefined, status: string | null | undefined): number {
  if (!ACTIVOS.includes(String(status || "").toLowerCase())) return 0;
  const t = String(tier || "").toLowerCase();
  return t === "scale" ? 2 : t === "growth" ? 1 : 0;
}

export interface Plazas {
  canal: Canal;
  /** Cuentas del equipo: sin límite. */
  unlimited: boolean;
  included: number;
  extra: number;
  used: number;
  /** included + extra (null si no hay límite). */
  limit: number | null;
  /** Tiene suscripción de Stripe en vigor a la que añadir la línea. */
  can_buy: boolean;
  price_usd: number;
  price_eur: number;
}

export function calcularPlazas(canal: Canal, o: { unlimited: boolean; tier?: string | null; status?: string | null; extra?: number | null; used: number; hasSubscription: boolean }): Plazas {
  const included = cuentasIncluidas(o.tier, o.status);
  const extra = included > 0 ? Math.max(0, Number(o.extra) || 0) : 0;
  return {
    canal, unlimited: o.unlimited, included, extra, used: o.used,
    limit: o.unlimited ? null : included + extra,
    can_buy: !o.unlimited && included > 0 && o.hasSubscription,
    price_usd: CUENTA_EXTRA_USD, price_eur: CUENTA_EXTRA_EUR,
  };
}

/** ¿Cabe una cuenta nueva más? */
export const hayHueco = (p: Plazas): boolean => p.unlimited || p.used < (p.limit ?? 0);

const NOMBRE: Record<Canal, [string, string]> = { whatsapp: ["número de WhatsApp", "números de WhatsApp"], linkedin: ["cuenta de LinkedIn", "cuentas de LinkedIn"] };

export function mensajeLimite(p: Plazas): string {
  const [uno, varios] = NOMBRE[p.canal];
  const total = p.limit ?? 0;
  const base = `Tu plan incluye ${p.included} ${p.included === 1 ? uno : varios}${p.extra ? ` y tienes ${p.extra} extra` : ""}, y ${total === 1 ? "ya está conectado" : "ya están todos conectados"}.`;
  return p.can_buy
    ? `${base} Añade ${p.canal === "whatsapp" ? "otro" : "otra"} por ${CUENTA_EXTRA_USD} $/mes.`
    : `${base} Para conectar más necesitas una suscripción activa de Funnyleads.`;
}

/** Cuántas extra hacen falta de verdad para lo conectado (para soltar las que sobran). */
export const extrasNecesarias = (p: Plazas): number => Math.max(0, p.used - p.included);
