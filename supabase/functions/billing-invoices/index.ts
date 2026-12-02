// Facturas del usuario (02-12-2026) para Ajustes › Plan › Facturación: suscripción, monedas y créditos.
// Busca sus clientes de Stripe (el guardado en user_entitlements y los de su correo) y devuelve sus
// facturas con el PDF para descargar. Solo lectura; nunca devuelve datos de tarjeta.
import Stripe from "https://esm.sh/stripe@18.5.0";
import { createClient } from "npm:@supabase/supabase-js@2.57.2";
import { publicStripeError } from "../_shared/stripe-plan.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  try {
    const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
    if (!token || token.split(".").length !== 3) return json({ error: "Inicia sesión para ver tus facturas." }, 401);
    const { data: u } = await db.auth.getUser(token);
    const user = u?.user;
    if (!user?.email) return json({ error: "Inicia sesión para ver tus facturas." }, 401);

    const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY") || "", { apiVersion: "2025-08-27.basil" });
    const ids = new Set<string>();
    const { data: ent } = await db.from("user_entitlements").select("stripe_customer_id").eq("user_id", user.id).maybeSingle();
    if (ent?.stripe_customer_id) ids.add(String(ent.stripe_customer_id));
    // Clientes de Stripe de sus compras (aunque pagara con otro correo), apuntados por el webhook.
    const { data: own } = await db.from("user_stripe_customers").select("customer_id").eq("user_id", user.id);
    for (const r of own || []) ids.add(String((r as { customer_id: string }).customer_id));
    // Solo con el correo confirmado (si no, alguien podría registrarse con el correo de otro comprador).
    if (user.email_confirmed_at) {
      const email = user.email.toLowerCase();
      const byEmail = await stripe.customers.list({ email: user.email, limit: 10 });
      for (const c of byEmail.data) ids.add(c.id);
      // El filtro de Stripe distingue mayúsculas: se busca también sin distinguirlas y se compara aquí.
      try {
        const found = await stripe.customers.search({ query: `email~"${email.replace(/["\\]/g, "")}"`, limit: 20 });
        for (const c of found.data) if (String(c.email || "").toLowerCase() === email) ids.add(c.id);
      } catch { /* la búsqueda de Stripe puede no estar disponible: vale con lo anterior */ }
    }

    const all: Stripe.Invoice[] = [];
    for (const id of ids) {
      const r = await stripe.invoices.list({ customer: id, limit: 50 });
      all.push(...r.data);
    }
    const invoices = all
      .filter((i) => i.status !== "draft")
      .sort((a, b) => b.created - a.created)
      .slice(0, 60)
      .map((i) => ({
        id: i.id,
        number: i.number,
        created: i.created,
        total: i.total,
        currency: i.currency,
        status: i.status,                       // paid | open | void | uncollectible
        description: i.lines?.data?.[0]?.description || i.description || null,
        pdf: i.invoice_pdf || null,
        url: i.hosted_invoice_url || null,
      }));
    return json({ invoices });
  } catch (e) {
    const pub = publicStripeError(e);
    return json({ error: pub.message, stripe_unavailable: pub.stripeUnavailable }, pub.status);
  }
});
