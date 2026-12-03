// Cuentas extra de WhatsApp y LinkedIn (03-12-2026): leer cuántas tiene el usuario, comprar una más
// (se añade a su suscripción de Stripe y se cobra ya la parte del periodo) y soltar las que no usa.
import Stripe from "https://esm.sh/stripe@18.5.0";
import { isChannelAdmin } from "./channel-plans.ts";
import { calcularPlazas, extrasNecesarias, type Canal, type Plazas, PRECIOS_CUENTA_EXTRA, precioCuentaExtra } from "./channel-seats-core.ts";

export * from "./channel-seats-core.ts";

// deno-lint-ignore no-explicit-any
type Db = any;
// deno-lint-ignore no-explicit-any
type Any = any;

const TABLA: Record<Canal, string> = { whatsapp: "whatsapp_accounts", linkedin: "linkedin_accounts" };
const COLUMNA: Record<Canal, string> = { whatsapp: "extra_whatsapp_seats", linkedin: "extra_linkedin_seats" };

async function leerDerechos(db: Db, userId: string) {
  const { data } = await db.from("user_entitlements")
    .select("tier, status, stripe_subscription_id, extra_whatsapp_seats, extra_linkedin_seats").eq("user_id", userId).maybeSingle();
  return (data || {}) as Any;
}

export async function leerPlazas(db: Db, userId: string, email: string | null | undefined, canal: Canal): Promise<Plazas> {
  if (email == null) {
    try { const { data } = await db.auth.admin.getUserById(userId); email = data?.user?.email ?? ""; } catch { email = ""; }
  }
  const { count } = await db.from(TABLA[canal]).select("id", { count: "exact", head: true }).eq("user_id", userId).neq("status", "deleted");
  const ent = await leerDerechos(db, userId);
  return calcularPlazas(canal, {
    unlimited: isChannelAdmin(email), tier: ent.tier, status: ent.status, extra: ent[COLUMNA[canal]],
    used: count || 0, hasSubscription: !!ent.stripe_subscription_id,
  });
}

const stripeCli = () => new Stripe(Deno.env.get("STRIPE_SECRET_KEY") || "", { apiVersion: "2025-08-27.basil" });

const esLineaDeCanal = (canal: Canal) => (it: Any) => PRECIOS_CUENTA_EXTRA[it?.price?.id]?.canal === canal;

/** Compra una cuenta extra: +1 en la línea del canal de su suscripción, cobrando ya la parte del periodo.
 *  Si el cobro no pasa, Stripe no cambia nada (error_if_incomplete). */
export async function comprarPlaza(db: Db, userId: string, email: string | null | undefined, canal: Canal): Promise<{ ok: true; plazas: Plazas } | { ok: false; error: string; status: number }> {
  const antes = await leerPlazas(db, userId, email, canal);
  if (antes.unlimited) return { ok: true, plazas: antes };
  if (!antes.can_buy) return { ok: false, status: 409, error: "Para añadir cuentas necesitas una suscripción activa de Funnyleads (Growth o Business)." };
  const ent = await leerDerechos(db, userId);
  const stripe = stripeCli();
  try {
    const sub = await stripe.subscriptions.retrieve(String(ent.stripe_subscription_id));
    if (!["active", "trialing"].includes(sub.status)) return { ok: false, status: 409, error: "Tu suscripción no está activa. Revisa el pago en Ajustes → Plan." };
    const plan = sub.items.data.find((it: Any) => !PRECIOS_CUENTA_EXTRA[it?.price?.id]);
    const interval = plan?.price?.recurring?.interval || "month";
    const linea = sub.items.data.find(esLineaDeCanal(canal));
    let qty: number;
    if (linea) {
      qty = (linea.quantity || 0) + 1;
      await stripe.subscriptionItems.update(linea.id, { quantity: qty, proration_behavior: "always_invoice", payment_behavior: "error_if_incomplete" });
    } else {
      qty = 1;
      await stripe.subscriptionItems.create({
        subscription: sub.id, price: precioCuentaExtra(canal, interval), quantity: 1,
        proration_behavior: "always_invoice", payment_behavior: "error_if_incomplete",
      });
    }
    await db.from("user_entitlements").update({ [COLUMNA[canal]]: qty }).eq("user_id", userId);
    return { ok: true, plazas: await leerPlazas(db, userId, email, canal) };
  } catch (e) {
    const x = e as Any;
    console.error("comprarPlaza:", x?.type || "error", x?.code || "");
    if (x?.type === "StripeCardError" || x?.code === "card_declined") {
      return { ok: false, status: 402, error: `No se pudo cobrar la cuenta extra${x?.message ? `: ${String(x.message).slice(0, 140)}` : ""}. Revisa tu tarjeta en Ajustes → Plan → Método de pago.` };
    }
    return { ok: false, status: 502, error: "No se pudo añadir la cuenta extra ahora mismo. Inténtalo de nuevo en unos minutos." };
  }
}

/** Suelta las cuentas extra que ya no se usan (al desconectar una): se deja de pagar desde ya y Stripe
 *  abona la parte que queda del periodo en la próxima factura. Nunca rompe la acción que la llama. */
export async function soltarPlazasSobrantes(db: Db, userId: string, email: string | null | undefined, canal: Canal): Promise<void> {
  try {
    const p = await leerPlazas(db, userId, email, canal);
    if (p.unlimited || p.extra <= extrasNecesarias(p)) return;
    const objetivo = extrasNecesarias(p);
    const ent = await leerDerechos(db, userId);
    if (ent.stripe_subscription_id) {
      const stripe = stripeCli();
      const sub = await stripe.subscriptions.retrieve(String(ent.stripe_subscription_id));
      const linea = sub.items.data.find(esLineaDeCanal(canal));
      if (linea) {
        if (objetivo === 0) await stripe.subscriptionItems.del(linea.id, { proration_behavior: "create_prorations" });
        else await stripe.subscriptionItems.update(linea.id, { quantity: objetivo, proration_behavior: "create_prorations" });
      }
    }
    await db.from("user_entitlements").update({ [COLUMNA[canal]]: objetivo }).eq("user_id", userId);
    console.log(`cuentas extra ${canal}: ${p.extra} → ${objetivo} (${userId})`);
  } catch (e) { console.error("soltarPlazasSobrantes:", (e as Any)?.type || (e as Error)?.message); }
}
