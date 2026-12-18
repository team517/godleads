// Webhook de Stripe: mantiene `user_entitlements` al día cuando el cambio ocurre en Stripe (alta
// con 14 días de prueba desde la landing, cobro, impago, baja, plazas de cliente).
//
// Configurar en Stripe → Developers → Webhooks:
//   URL     https://<proyecto>.supabase.co/functions/v1/stripe-webhook
//   Eventos checkout.session.completed
//           customer.subscription.created / .updated / .deleted
//           invoice.paid / invoice.payment_failed
//   Y guardar el secreto de firma en STRIPE_WEBHOOK_SECRET (y la clave en STRIPE_SECRET_KEY).
//
// Sin STRIPE_WEBHOOK_SECRET la función responde 501 y NO procesa nada: aceptar eventos sin
// verificar la firma dejaría que cualquiera regalase plan.
//
// 10-11-2026: estados completos (trialing/active/past_due/unpaid/canceled/incomplete*/paused),
// trial_end, cancel_at_period_end, billing_interval, last_payment_error, y registro idempotente en
// billing_events (un evento repetido por Stripe responde 200 sin reprocesar).
import { createClient } from "npm:@supabase/supabase-js@2.57.2";
import Stripe from "https://esm.sh/stripe@18.5.0?target=deno";
import { ESTADOS_BAJA, ESTADOS_IMPAGO, camposAMedida, filaDesdeSesionDeEnlace, leerSuscripcion, tierDeMetadata } from "../_shared/stripe-plan.ts";
import { esPagoFunnyPro } from "../_shared/funny-pro.ts";
import { monedasDeSesion } from "../_shared/coins.ts";
import { creditosDeSesion } from "../_shared/credits.ts";

// Pedidos de buzones (Cuentas de correo, 18-12-2026): suscripción aparte, sin plan ni tier en la metadata,
// así que leerSuscripcion la ignora; aquí solo se marca el pedido como pagado y se sigue su estado.
const MAILBOX_APP = "funnyleads-mailboxes";
const esPedidoBuzones = (md: any) => md?.app === MAILBOX_APP && typeof md?.mailbox_order_id === "string";

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  const secret = Deno.env.get("STRIPE_WEBHOOK_SECRET") || "";
  // 11-11-2026: la firma sólo necesita el secreto del webhook. Sin una clave válida se procesa igual
  // con lo que trae el aviso (las consultas a Stripe fallan y se usan los datos del evento).
  const stripeKey = Deno.env.get("STRIPE_SECRET_KEY") || "sk_sin_configurar";
  if (!secret) return json({ error: "webhook no configurado" }, 501);

  const sig = req.headers.get("stripe-signature");
  if (!sig) return new Response("sin firma", { status: 400 });

  const stripe = new Stripe(stripeKey, { apiVersion: "2025-08-27.basil" });
  const raw = await req.text();

  let event: Stripe.Event;
  try {
    event = await stripe.webhooks.constructEventAsync(raw, sig, secret); // en Deno la síncrona no va
  } catch (e) {
    console.error("firma inválida:", (e as Error).message);
    return new Response("firma inválida", { status: 400 });
  }

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const slotPriceId = Deno.env.get("STRIPE_CLIENT_SLOT_PRICE_ID") || "";

  // Idempotencia: Stripe reintenta y a veces duplica. Un evento ya registrado no se reprocesa.
  const { data: visto } = await db.from("billing_events").select("id").eq("stripe_event_id", event.id).maybeSingle();
  if (visto) return json({ received: true, duplicate: true });

  const registrar = async (fields: Record<string, unknown>) => {
    const { error } = await db.from("billing_events").insert({
      stripe_event_id: event.id, type: event.type, payload: { id: event.id, created: event.created, object: (event.data.object as any)?.id ?? null },
      ...fields,
    });
    // Un evento repetido que llegó en paralelo choca con el único: no es un error.
    if (error && !/duplicate|unique/i.test(error.message)) console.error("billing_events:", error.message);
  };

  /** Del customer de Stripe al usuario nuestro: por el id guardado, por el correo de ACCESO y, al
   *  final, por el correo de contacto del perfil. */
  const customerEmail = async (customerId: string): Promise<string | null> => {
    try {
      const cust = await stripe.customers.retrieve(customerId);
      return ((cust as Stripe.Customer).email || "").trim().toLowerCase() || null;
    } catch { return null; }
  };
  const guardarFactura = async (inv: Stripe.Invoice) => {
    const customer = typeof inv.customer === "string" ? inv.customer : (inv.customer as any)?.id || null;
    let userId: string | null = null;
    if (customer) {
      const { data } = await db.from("user_stripe_customers").select("user_id").eq("customer_id", customer).limit(1).maybeSingle();
      userId = (data as any)?.user_id ?? null;
      if (!userId) {
        const { data: ent } = await db.from("user_entitlements").select("user_id").eq("stripe_customer_id", customer).maybeSingle();
        userId = (ent as any)?.user_id ?? null;
      }
    }
    const { error } = await db.from("user_invoices").upsert({
      invoice_id: inv.id, customer_id: customer, user_id: userId, number: inv.number ?? null,
      created: new Date((inv.created || Math.floor(Date.now() / 1000)) * 1000).toISOString(),
      total: inv.total ?? 0, currency: inv.currency ?? null, status: inv.status ?? "paid",
      description: (inv.lines?.data?.[0]?.description as string | undefined) || inv.description || null,
      pdf: inv.invoice_pdf ?? null, url: inv.hosted_invoice_url ?? null, updated_at: new Date().toISOString(),
    }, { onConflict: "invoice_id" });
    if (error) console.error("user_invoices:", error.message); else console.log(`factura guardada ${inv.number || inv.id} → ${userId || "sin cuenta aún"}`);
  };

  const findUserId = async (customerId: string, email: string | null, clientRef?: string | null): Promise<string | null> => {
    if (clientRef && /^[0-9a-f-]{36}$/i.test(clientRef)) {
      // Sólo si el usuario existe (un id inventado en el enlace no crea filas huérfanas).
      const { data: u } = await db.auth.admin.getUserById(clientRef);
      if (u?.user) return clientRef;
    }
    const { data: known } = await db.from("user_entitlements").select("user_id").eq("stripe_customer_id", customerId).maybeSingle();
    if (known?.user_id) return known.user_id;
    if (!email) return null;
    const { data: byLogin } = await db.rpc("user_id_by_email", { p_email: email });
    if (byLogin) return byLogin as string;
    const { data: prof } = await db.from("profiles").select("user_id").ilike("contact_email", email).limit(1).maybeSingle();
    return prof?.user_id ?? null;
  };

  const applySubscription = async (sub: Stripe.Subscription, opts: { deleted?: boolean; paymentError?: string | null; clientRef?: string | null } = {}) => {
    const lectura = leerSuscripcion(
      sub.items.data.map((it) => ({
        productId: String(typeof it.price.product === "string" ? it.price.product : (it.price.product as any)?.id || ""),
        priceId: it.price.id,
        quantity: it.quantity || 0,
        priceTier: tierDeMetadata(it.price.metadata as any),
        productTier: typeof it.price.product === "object" ? tierDeMetadata((it.price.product as any)?.metadata) : null,
        priceLevel: (it.price.metadata as any)?.level ?? null,
      })),
      tierDeMetadata(sub.metadata as any),
      slotPriceId,
      (sub.metadata as any)?.level ?? null,
    );
    // Suscripción de otro negocio de la misma cuenta de Stripe: no es asunto nuestro.
    if (!lectura.esNuestra) { console.log("suscripción ajena, se ignora:", sub.id); return null; }

    const customerId = String(sub.customer);
    const email = await customerEmail(customerId);
    const userId = await findUserId(customerId, email, opts.clientRef ?? ((sub.metadata as any)?.user_id || null));

    const status = opts.deleted ? "canceled" : sub.status;
    const sinPlan = opts.deleted || (ESTADOS_BAJA as readonly string[]).includes(status) || status === "incomplete_expired";
    // En la API 2025 el fin de periodo vive en cada línea; en las anteriores, en la suscripción.
    const finPeriodo: number | null = (sub as any).current_period_end ?? (sub.items.data[0] as any)?.current_period_end ?? null;
    const interval = sub.items.data[0]?.price?.recurring?.interval || null;
    const row: Record<string, unknown> = {
      // Con impago el plan se conserva (la pantalla de bloqueo dice qué plan es); con baja → free.
      tier: sinPlan ? "free" : (lectura.tier || "free"),
      status,
      stripe_customer_id: customerId,
      stripe_subscription_id: sub.id,
      current_period_end: finPeriodo ? new Date(finPeriodo * 1000).toISOString() : null,
      trial_end: sub.trial_end ? new Date(sub.trial_end * 1000).toISOString() : null,
      cancel_at_period_end: !!sub.cancel_at_period_end,
      billing_interval: interval,
      last_event_at: new Date().toISOString(),
      // Plan a medida: sus topes (envíos, contactos, clientes). Con baja se vacían.
      ...camposAMedida(lectura.custom, opts.deleted || (ESTADOS_BAJA as readonly string[]).includes(status) || status === "incomplete_expired"),
    };
    if (opts.paymentError !== undefined) row.last_payment_error = opts.paymentError;
    else if ((["active", "trialing"] as string[]).includes(status)) row.last_payment_error = null;
    // Baja o impago: el plan deja de dar plazas, pero NO se borran los clientes creados.
    if (slotPriceId) row.extra_client_slots = (sinPlan || (ESTADOS_IMPAGO as readonly string[]).includes(status)) ? 0 : lectura.extraSlots;
    // Cuentas extra de WhatsApp / LinkedIn: lo que diga la suscripción (con baja, ninguna).
    row.extra_whatsapp_seats = sinPlan ? 0 : lectura.extraWhatsapp;
    row.extra_linkedin_seats = sinPlan ? 0 : lectura.extraLinkedin;

    if (!userId) {
      // Pagó desde la landing y aún no tiene cuenta: se guarda por correo y se le asigna al
      // registrarse con ese correo (trigger on_auth_user_claim_plan).
      if (!email) { console.warn("suscripción sin correo ni usuario:", customerId); return { email: null, userId: null, row }; }
      const { last_payment_error: _e, last_event_at: _t, ...pend } = row;
      const { error } = await db.from("pending_entitlements").upsert({ email, ...pend, updated_at: new Date().toISOString() }, { onConflict: "email" });
      if (error) throw new Error(`pending_entitlements: ${error.message}`);
      console.log(`plan pendiente de registro: ${email} → ${row.tier}/${row.status}`);
      return { email, userId: null, row };
    }

    const { error } = await db.from("user_entitlements").upsert({ user_id: userId, ...row }, { onConflict: "user_id" });
    if (error) throw new Error(`user_entitlements: ${error.message}`);
    console.log(`derechos actualizados: ${userId} → ${row.tier}/${row.status}`);
    return { email, userId, row };
  };

  const nowIso = () => new Date().toISOString();
  const eventoPedido = async (orderId: string, kind: string, message: string) => {
    await db.from("mailbox_order_events").insert({ order_id: orderId, kind, message, actor: "stripe" });
  };

  // Pago del pedido confirmado: pasa a revisión del equipo, o directo a montarse si la compra automática está activa.
  const pedidoBuzonesPagado = async (ses: Stripe.Checkout.Session) => {
    const id = String((ses.metadata as any).mailbox_order_id);
    if (ses.payment_status !== "paid" && ses.payment_status !== "no_payment_required") {
      console.log(`pedido de buzones ${id}: pago aún no confirmado (${ses.payment_status})`);
      return;
    }
    const { data: ajustes } = await db.from("mailbox_shop_settings").select("auto_fulfil").eq("id", 1).maybeSingle();
    const siguiente = ajustes?.auto_fulfil ? "queued" : "review";
    const subId = ses.subscription ? String(typeof ses.subscription === "string" ? ses.subscription : (ses.subscription as any).id) : null;
    const cust = ses.customer ? String(typeof ses.customer === "string" ? ses.customer : (ses.customer as any).id) : null;
    // Si ya llegó antes un aviso de la suscripción (baja, impago), manda ese estado, no «active».
    const { data: antes } = await db.from("mailbox_orders").select("subscription_status").eq("id", id).maybeSingle();
    const estadoSub = ["canceled", "past_due", "unpaid"].includes(antes?.subscription_status || "") ? antes!.subscription_status : "active";
    // También si ya se había dado por caducado o cancelado: ha pagado, así que el pedido sigue.
    const { data: upd, error } = await db.from("mailbox_orders").update({
      status: siguiente, paid_at: nowIso(), stripe_subscription_id: subId, stripe_customer_id: cust, subscription_status: estadoSub,
      next_run_at: nowIso(), last_error: null, updated_at: nowIso(),
    }).eq("id", id).eq("stripe_session_id", ses.id).in("status", ["awaiting_payment", "expired", "cancelled"]).select("id, user_id");
    if (error) throw new Error(`mailbox_orders: ${error.message}`);
    if (upd?.length) {
      await eventoPedido(id, "paid", `Pagado (${((ses.amount_total ?? 0) / 100).toFixed(2)} ${String(ses.currency || "").toUpperCase()}) → ${siguiente === "queued" ? "se monta solo" : "espera aprobación del equipo"}`);
      if (cust) await db.from("user_stripe_customers").upsert({ user_id: upd[0].user_id, customer_id: cust }, { onConflict: "user_id,customer_id", ignoreDuplicates: true });
    }
  };

  const suscripcionPedido = async (sub: Stripe.Subscription, deleted: boolean) => {
    const id = String((sub.metadata as any).mailbox_order_id);
    const estado = deleted ? "canceled" : sub.status;
    // Un «incomplete» que llega tarde (después del pago) no pisa el estado bueno.
    if (estado === "incomplete" || estado === "incomplete_expired") {
      const { data: o } = await db.from("mailbox_orders").select("paid_at").eq("id", id).maybeSingle();
      if (o?.paid_at) return;
    }
    await db.from("mailbox_orders").update({ subscription_status: estado, stripe_subscription_id: sub.id, updated_at: nowIso() }).eq("id", id);
    if (deleted) await eventoPedido(id, "attention", "El cliente se ha dado de baja en Stripe: da de baja sus buzones en Zapmail («Dar de baja»)");
    else if (estado === "past_due" || estado === "unpaid") await eventoPedido(id, "attention", `Cuota de buzones sin cobrar (${estado})`);
  };

  try {
    switch (event.type) {
      case "customer.subscription.created":
      case "customer.subscription.updated": {
        if (esPedidoBuzones((event.data.object as any).metadata)) {
          await suscripcionPedido(event.data.object as Stripe.Subscription, false);
          await registrar({ status: (event.data.object as any).status ?? null });
          break;
        }
        const r = await applySubscription(event.data.object as Stripe.Subscription);
        await registrar({ user_id: r?.userId ?? null, email: r?.email ?? null, tier: r?.row.tier ?? null, status: r?.row.status ?? null });
        break;
      }
      case "customer.subscription.deleted": {
        if (esPedidoBuzones((event.data.object as any).metadata)) {
          await suscripcionPedido(event.data.object as Stripe.Subscription, true);
          await registrar({ status: "canceled" });
          break;
        }
        const r = await applySubscription(event.data.object as Stripe.Subscription, { deleted: true });
        await registrar({ user_id: r?.userId ?? null, email: r?.email ?? null, tier: r?.row.tier ?? null, status: "canceled" });
        break;
      }
      // Pagos que se confirman después (transferencia, débito): cuando llegan, se tratan igual.
      case "checkout.session.async_payment_succeeded":
      case "checkout.session.completed": {
        const ses = event.data.object as Stripe.Checkout.Session;
        const email = (ses.customer_details?.email || ses.customer_email || "").toLowerCase() || null;
        if (esPedidoBuzones(ses.metadata)) {
          await pedidoBuzonesPagado(ses);
          await registrar({ email, status: ses.payment_status ?? null, amount_cents: ses.amount_total ?? null, currency: ses.currency ?? null });
          break;
        }
        if (ses.mode === "subscription" && ses.subscription) {
          // Enlace de pago de la landing o checkout de la app: la suscripción ya existe al completar.
          let sub: Stripe.Subscription | null = null;
          try { sub = await stripe.subscriptions.retrieve(String(ses.subscription)); }
          catch (e) { console.warn("no se pudo leer la suscripción en Stripe, se usa el aviso:", (e as any)?.type || "error"); }
          if (sub) {
            const r = await applySubscription(sub, { clientRef: ses.client_reference_id });
            // Su cliente de Stripe (aunque pagara con otro correo): para que Facturación encuentre sus facturas.
            if (r?.userId && sub.customer) {
              await db.from("user_stripe_customers").upsert({ user_id: r.userId, customer_id: String(typeof sub.customer === "string" ? sub.customer : (sub.customer as any).id) }, { onConflict: "user_id,customer_id", ignoreDuplicates: true });
            }
            await registrar({ user_id: r?.userId ?? null, email: r?.email ?? email, tier: r?.row.tier ?? null, status: r?.row.status ?? null, amount_cents: ses.amount_total ?? null, currency: ses.currency ?? null });
          } else {
            // Plan B (clave de Stripe mal o caída): el enlace de pago trae el plan en la metadata y el
            // usuario en client_reference_id. Con eso se da la prueba; customer.subscription.* lo afina.
            const fila = filaDesdeSesionDeEnlace({
              mode: ses.mode, payment_link: typeof ses.payment_link === "string" ? ses.payment_link : (ses.payment_link as any)?.id ?? null,
              metadata: ses.metadata as any, customer: ses.customer ? String(typeof ses.customer === "string" ? ses.customer : (ses.customer as any).id) : null,
              subscription: String(ses.subscription), created: ses.created, amount_total: ses.amount_total,
            });
            const userId = fila ? await findUserId(String(fila.stripe_customer_id), email, ses.client_reference_id) : null;
            if (fila && userId) {
              const { error } = await db.from("user_entitlements").upsert({ user_id: userId, ...fila }, { onConflict: "user_id" });
              if (error) throw new Error(`user_entitlements: ${error.message}`);
              console.log(`derechos (desde el aviso) actualizados: ${userId} → ${fila.tier}/${fila.status}`);
            } else if (fila && email) {
              const { last_payment_error: _e, last_event_at: _t, ...pend } = fila;
              const { error } = await db.from("pending_entitlements").upsert({ email, ...pend, updated_at: new Date().toISOString() }, { onConflict: "email" });
              if (error) throw new Error(`pending_entitlements: ${error.message}`);
            }
            await registrar({ user_id: userId, email, tier: (fila?.tier as string) ?? null, status: (fila?.status as string) ?? null, amount_cents: ses.amount_total ?? null, currency: ses.currency ?? null });
          }
        } else {
          // Pago único (formación 1:1 de 350 €, Funny Pro). Queda registrado y, si es Funny Pro ya
          // cobrado, se guarda la compra: eso abre la agenda en /funny-pro (12-11-2026).
          const userId = await findUserId(ses.customer ? String(ses.customer) : "", email, ses.client_reference_id);
          // Su cliente de Stripe (puede llevar otro correo): para que Facturación encuentre la factura.
          if (userId && ses.customer) {
            await db.from("user_stripe_customers").upsert({ user_id: userId, customer_id: String(typeof ses.customer === "string" ? ses.customer : (ses.customer as any).id) }, { onConflict: "user_id,customer_id", ignoreDuplicates: true });
          }
          const sesPago = {
            mode: ses.mode, payment_status: ses.payment_status, metadata: ses.metadata as any,
            payment_link: typeof ses.payment_link === "string" ? ses.payment_link : (ses.payment_link as any)?.id ?? null,
          };
          if (esPagoFunnyPro(sesPago)) {
            const { error } = await db.from("funny_pro_purchases").upsert({
              stripe_session_id: ses.id, user_id: userId, email, amount_cents: ses.amount_total ?? null, currency: ses.currency ?? null,
              paid_at: new Date((ses.created || Math.floor(Date.now() / 1000)) * 1000).toISOString(),
            }, { onConflict: "stripe_session_id" });
            if (error) throw new Error(`funny_pro_purchases: ${error.message}`);
            console.log(`Funny Pro pagado: ${userId || email || "sin usuario"}`);
          }
          // Pack de monedas (13-11-2026): se suman una sola vez por sesión. Sin cuenta enlazada se
          // guardan con el correo y se suman cuando esa persona entre (claim_my_coin_purchases).
          const monedas = monedasDeSesion({ ...sesPago, amount_total: ses.amount_total ?? null });
          if (monedas > 0) {
            const { data: sumadas, error } = await db.rpc("credit_coin_purchase", {
              p_session: ses.id, p_user: userId, p_email: email, p_coins: monedas,
              p_amount: ses.amount_total ?? null, p_currency: ses.currency ?? null,
            });
            if (error) throw new Error(`credit_coin_purchase: ${error.message}`);
            console.log(`monedas: +${monedas} → ${userId || email || "sin usuario"}${sumadas ? "" : " (ya estaban)"}`);
          }
          // Pack de créditos (02-12-2026, otra moneda: procesar leads). Igual que las monedas: una vez por sesión.
          const creditos = creditosDeSesion({ ...sesPago, amount_total: ses.amount_total ?? null, currency: ses.currency ?? null });
          if (creditos > 0) {
            const { data: sumados, error } = await db.rpc("credit_lead_credit_purchase", {
              p_session: ses.id, p_user: userId, p_email: email, p_credits: creditos,
              p_amount: ses.amount_total ?? null, p_currency: ses.currency ?? null,
            });
            if (error) throw new Error(`credit_lead_credit_purchase: ${error.message}`);
            console.log(`créditos: +${creditos} → ${userId || email || "sin usuario"}${sumados ? "" : " (ya estaban)"}`);
          }
          // El pago de la compra (para encontrarla si luego se reembolsa, sin preguntar a Stripe).
          const pi = typeof ses.payment_intent === "string" ? ses.payment_intent : (ses.payment_intent as any)?.id;
          if (pi && (creditos > 0 || monedas > 0)) {
            await db.from(creditos > 0 ? "credit_purchases" : "coin_purchases").update({ payment_intent: pi }).eq("stripe_session_id", ses.id);
          }
          await registrar({ user_id: userId, email, tier: null, status: ses.payment_status ?? null, amount_cents: ses.amount_total ?? null, currency: ses.currency ?? null });
        }
        break;
      }
      // Reembolso de un pack (02-12-2026): se quitan los créditos o las monedas de esa compra, en
      // proporción a lo devuelto y sin bajar de 0 (revert_purchase_refund no quita dos veces lo mismo).
      case "charge.refunded": {
        const ch = event.data.object as Stripe.Charge;
        const pi = typeof ch.payment_intent === "string" ? ch.payment_intent : (ch.payment_intent as any)?.id;
        if (!pi) break;
        let sessionId: string | null = null;
        const { data: c1 } = await db.from("credit_purchases").select("stripe_session_id").eq("payment_intent", pi).maybeSingle();
        const { data: c2 } = c1 ? { data: null } : await db.from("coin_purchases").select("stripe_session_id").eq("payment_intent", pi).maybeSingle();
        sessionId = (c1 as any)?.stripe_session_id || (c2 as any)?.stripe_session_id || null;
        if (!sessionId) {
          try { const sesiones = await stripe.checkout.sessions.list({ payment_intent: pi, limit: 1 }); sessionId = sesiones.data[0]?.id || null; }
          catch (e) { console.warn("reembolso: no se pudo preguntar a Stripe:", (e as any)?.type || "error"); }
        }
        if (!sessionId) break;
        const { data: quitado, error } = await db.rpc("revert_purchase_refund", {
          p_session: sessionId, p_refunded: ch.amount_refunded ?? 0, p_total: ch.amount ?? 0,
        });
        if (error) throw new Error(`revert_purchase_refund: ${error.message}`);
        console.log(`reembolso ${sessionId}: ${JSON.stringify(quitado)}`);
        break;
      }
      case "invoice.payment_failed":
      case "invoice.paid": {
        // Se relee la suscripción: el estado que importa es el suyo, no el de la factura.
        const inv = event.data.object as Stripe.Invoice;
        // Factura pagada (02-12-2026): se guarda con su PDF para Ajustes › Plan › Facturación, enlazada con
        // la cuenta por su cliente de Stripe (sin tener que preguntar a Stripe después).
        if (event.type === "invoice.paid") await guardarFactura(inv);
        const subId = (inv as any).subscription || (inv as any).parent?.subscription_details?.subscription || null;
        const fallo = event.type === "invoice.payment_failed";
        let paymentError: string | null | undefined = undefined;
        if (fallo) {
          paymentError = "No se pudo cobrar la cuota";
          try {
            const piId = (inv as any).payment_intent || (inv as any).payments?.data?.[0]?.payment?.payment_intent || null;
            if (piId) {
              const pi = await stripe.paymentIntents.retrieve(String(piId));
              paymentError = pi.last_payment_error?.message || paymentError;
            }
          } catch { /* sin detalle del intento */ }
        }
        let r = null;
        if (subId) {
          // Sin clave válida no se puede releer: el estado llega igual por customer.subscription.updated.
          let sub: Stripe.Subscription | null = null;
          try { sub = await stripe.subscriptions.retrieve(String(subId)); }
          catch (e) { console.warn("factura sin releer la suscripción:", (e as any)?.type || "error"); }
          if (sub) r = await applySubscription(sub, { paymentError });
        }
        await registrar({
          user_id: r?.userId ?? null, email: r?.email ?? ((inv.customer_email || "").toLowerCase() || null),
          tier: r?.row.tier ?? null, status: fallo ? "payment_failed" : "paid",
          amount_cents: fallo ? (inv.amount_due ?? null) : (inv.amount_paid ?? null), currency: inv.currency ?? null,
        });
        break;
      }
      default:
        await registrar({});
        break;
    }
  } catch (e) {
    console.error("fallo procesando el evento:", (e as Error).message);
    return new Response("error", { status: 500 }); // 500 para que Stripe reintente
  }

  return json({ received: true });
});
