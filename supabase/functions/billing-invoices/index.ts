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
// deno-lint-ignore no-explicit-any
type Any = any;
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

    // 1) Las facturas que Stripe nos ha ido mandando (invoice.paid), enlazadas con su cuenta.
    const { data: own } = await db.from("user_stripe_customers").select("customer_id").eq("user_id", user.id);
    const { data: ent } = await db.from("user_entitlements").select("stripe_customer_id").eq("user_id", user.id).maybeSingle();
    const ids = new Set<string>((own || []).map((r: { customer_id: string }) => String(r.customer_id)));
    if (ent?.stripe_customer_id) ids.add(String(ent.stripe_customer_id));
    const { data: mine } = await db.from("user_invoices").select("*").eq("user_id", user.id);
    const { data: byCustomer } = ids.size ? await db.from("user_invoices").select("*").in("customer_id", [...ids]) : { data: [] };
    const map = new Map<string, Any>();
    for (const r of [...(mine || []), ...(byCustomer || [])] as Any[]) {
      map.set(r.invoice_id, { id: r.invoice_id, number: r.number, created: Math.floor(Date.parse(r.created) / 1000), total: r.total, currency: r.currency, status: r.status, description: r.description, pdf: r.pdf, url: r.url });
    }

    // 2) Además, si la clave de Stripe funciona, lo que tenga Stripe (p. ej. facturas antiguas). Si falla, no pasa nada.
    try {
      const stripe = new Stripe(Deno.env.get("STRIPE_SECRET_KEY") || "", { apiVersion: "2025-08-27.basil" });
      if (user.email_confirmed_at) {
        const email = user.email.toLowerCase();
        const byEmail = await stripe.customers.list({ email: user.email, limit: 10 });
        for (const c of byEmail.data) ids.add(c.id);
        try {
          const found = await stripe.customers.search({ query: `email~"${email.replace(/["\\]/g, "")}"`, limit: 20 });
          for (const c of found.data) if (String(c.email || "").toLowerCase() === email) ids.add(c.id);
        } catch { /* búsqueda no disponible */ }
      }
      for (const id of ids) {
        const r = await stripe.invoices.list({ customer: id, limit: 50 });
        for (const i of r.data) {
          if (i.status === "draft") continue;
          map.set(i.id, { id: i.id, number: i.number, created: i.created, total: i.total, currency: i.currency, status: i.status, description: i.lines?.data?.[0]?.description || i.description || null, pdf: i.invoice_pdf || null, url: i.hosted_invoice_url || null });
        }
      }
    } catch (e) { console.warn("billing-invoices: Stripe no disponible, solo las guardadas:", (e as Any)?.type || "error"); }

    const invoices = [...map.values()].sort((a, b) => b.created - a.created).slice(0, 60);
    return json({ invoices });
  } catch (e) {
    const pub = publicStripeError(e);
    return json({ error: pub.message, stripe_unavailable: pub.stripeUnavailable }, pub.status);
  }
});
