import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import Stripe from "https://esm.sh/stripe@18.5.0";
import { createClient } from "npm:@supabase/supabase-js@2.57.2";
import { publicStripeError } from "../_shared/stripe-plan.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");
    if (!stripeKey) throw new Error("STRIPE_SECRET_KEY not set");

    const supabaseClient = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
      { auth: { persistSession: false } }
    );

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) throw new Error("No authorization header");

    const token = authHeader.replace("Bearer ", "");
    const { data: userData, error: userError } = await supabaseClient.auth.getUser(token);
    if (userError) throw new Error(`Auth error: ${userError.message}`);
    const user = userData.user;
    if (!user?.email) throw new Error("User not authenticated");

    const stripe = new Stripe(stripeKey, { apiVersion: "2025-08-27.basil" });
    // 02-12-2026: el cliente de Stripe se busca por la cuenta (igual que créditos y facturas), no solo por
    // el correo: quien pagó poniendo otro correo también llega a su portal. Primero el de la suscripción,
    // luego el último con el que pagó, y por último su correo (solo si está confirmado).
    let customerId: string | null = null;
    const { data: ent } = await supabaseClient.from("user_entitlements").select("stripe_customer_id").eq("user_id", user.id).maybeSingle();
    customerId = (ent as { stripe_customer_id?: string } | null)?.stripe_customer_id || null;
    if (!customerId) {
      const { data: own } = await supabaseClient.from("user_stripe_customers").select("customer_id")
        .eq("user_id", user.id).order("created_at", { ascending: false }).limit(1).maybeSingle();
      customerId = (own as { customer_id?: string } | null)?.customer_id || null;
    }
    if (!customerId && user.email_confirmed_at) {
      const customers = await stripe.customers.list({ email: user.email, limit: 1 });
      customerId = customers.data[0]?.id || null;
    }
    if (!customerId) {
      return new Response(JSON.stringify({ error: "Aún no tienes pagos en Stripe." }), {
        status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const origin = req.headers.get("origin") || "http://localhost:3000";
    const portalSession = await stripe.billingPortal.sessions.create({
      customer: customerId,
      return_url: `${origin}/settings`,
    });

    return new Response(JSON.stringify({ url: portalSession.url }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (error) {
    const pub = publicStripeError(error);
    return new Response(JSON.stringify({ error: pub.message, stripe_unavailable: pub.stripeUnavailable }), {
      status: pub.status,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
