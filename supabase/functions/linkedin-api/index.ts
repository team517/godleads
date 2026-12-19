// LinkedIn (28-11-2026): la pestaña /linkedin de Funnyleads. Unipile (API V2) va por debajo con UNA
// clave de la plataforma; cada usuario sólo conecta su LinkedIn con el inicio de sesión seguro.
//
//   status                       → ¿está lista la plataforma?, ¿eres admin?, tus cuentas
//   save_key {api_key}     ADMIN → comprueba la clave, la guarda y crea el endpoint de avisos firmado
//   remove_key             ADMIN → quita la clave y el endpoint (pausa las campañas activas)
//   import_accounts        ADMIN → trae las cuentas de LinkedIn ya conectadas en Unipile que no son de nadie
//   connect_link {reconnect?}    → vale de un solo uso + enlace para iniciar sesión en LinkedIn
//   claim_account {account_id, state} → al volver: liga la cuenta a quien pidió el enlace
//   sync_accounts                → estado al día de TUS cuentas
//   remove_account {id}          → desconecta TU cuenta
//   inbox_sync / inbox_messages / inbox_send → la Unibox de LinkedIn
//   lead_lists / add_leads       → contactos para las campañas
//
// La clave nunca vuelve al navegador.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.2";
import { userFromRequest } from "../_shared/cron-auth.ts";
import { channelsAllowedForUser, CHANNELS_PLAN_ERROR } from "../_shared/channel-plans.ts";
import { comprarPlaza, hayHueco, leerPlazas, mensajeLimite, soltarPlazasSobrantes } from "../_shared/channel-seats.ts";
import { cleanCompanyName, cleanEmail, cleanFirstName, publicIdFromUrl, profileUrl, sequenceProblem } from "../_shared/linkedin.ts";
import { runEngineFor, sendNowMessage } from "../_shared/send-now.ts";
import { unipile, UnipileError, unipileErrorText, type UnipileConfig } from "../_shared/unipile.ts";
import { looksMobile, normalizePhone } from "../_shared/whatsapp.ts";
import { attendeeFromSender, claimAccount, findLinkRequest, loadPlatform, saveAccount, storeChat, storeMessage } from "../_shared/linkedin-db.ts";
import { publicStep, requestCheckpoint, resendCheckpoint, solveCheckpoint, startIntent, type AuthStep } from "../_shared/unipile-auth.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

/** Quién tiene la pestaña (la web aplica la misma lista) y quién administra la clave de la plataforma. */
export const ALLOWED = ["hello@onepulso.blog"];
export const ADMINS = ["hello@onepulso.blog"];
const MAX_ROWS = 10000;
// Avisos al instante (docs V2: webhooks-realtime-event-types).
const EVENTS = [
  "message.new", "relation.new",
  "account.add", "account.reconnect", "account.remove",
  "account.status.running", "account.status.errored", "account.status.disconnected", "account.status.degraded", "account.status.partial",
];

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const user = await userFromRequest(req);
  if (!user) return json({ error: "Unauthorized" }, 401);
  const email = user.email.toLowerCase();
  // Abierto a clientes (02-12-2026): ya no hay lista cerrada; decide el plan (Growth/Scale) y el equipo, abajo.
  const isAdmin = ADMINS.includes(email);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  // Plan (01-12-2026): Starter no incluye LinkedIn ni WhatsApp; Growth, Scale y el equipo, sí.
  if (!(await channelsAllowedForUser(admin, user.id, email))) return json({ error: CHANNELS_PLAN_ERROR, code: "plan_sin_canales" }, 403);
  const body = await req.json().catch(() => ({}));
  const action = String(body?.action || "");
  const webhookUrl = `${Deno.env.get("SUPABASE_URL")}/functions/v1/linkedin-webhook`;
  const myAccounts = async () => {
    const { data } = await admin.from("linkedin_accounts").select("*").eq("user_id", user.id).neq("status", "deleted").order("created_at");
    return data || [];
  };
  // Los endpoints de avisos sólo se gestionan con una clave de SERVICIO de Unipile (no con la de cuentas).
  const dropWebhook = async (serviceKey: string | null, id: string | null) => {
    if (id && serviceKey) { try { await unipile({ apiKey: serviceKey }, "DELETE", `/webhooks/endpoints/${encodeURIComponent(id)}`); } catch { /* ya no estaba */ } }
  };
  const createWebhook = async (serviceKey: string): Promise<{ id: string; secret: string }> => {
    const w = await unipile<{ id: string; secret: string }>({ apiKey: serviceKey }, "POST", "/webhooks/endpoints/", {
      json: { url: webhookUrl, trigger_events: EVENTS, description: "Funnyleads · LinkedIn" },
    });
    if (!w?.id || !w?.secret) throw new Error("Unipile no ha devuelto el endpoint de avisos.");
    return w;
  };
  const listUnipileLinkedIn = async (cfg: UnipileConfig) => {
    const items: any[] = [];
    for (let offset = 0; offset < 2000; offset += 100) {
      const page = await unipile<{ data?: any[]; has_more?: boolean }>(cfg, "GET", "/accounts/", { query: { provider: "linkedin", limit: "100", offset: String(offset) } });
      items.push(...(page?.data || []));
      if (!page?.has_more) break;
    }
    return items.filter((a) => String(a?.provider || "").toLowerCase() === "linkedin");
  };

  try {
    const platform = await loadPlatform(admin);

    if (action === "status") {
      let unclaimed = 0;
      if (platform && isAdmin && body?.with_unclaimed) {
        try {
          const all = await listUnipileLinkedIn({ apiKey: platform.api_key });
          const { data: owned } = await admin.from("linkedin_accounts").select("unipile_account_id").neq("status", "deleted");
          const ownedSet = new Set(((owned || []) as { unipile_account_id: string }[]).map((o) => o.unipile_account_id));
          unclaimed = all.filter((a) => !ownedSet.has(a.id)).length;
        } catch { /* sólo es el aviso */ }
      }
      return json({ ready: !!platform, is_admin: isAdmin, webhooks: platform?.webhook_id ? 1 : 0, has_service_key: !!platform?.service_key, unclaimed, accounts: await myAccounts(), seats: await leerPlazas(admin, user.id, email, "linkedin") });
    }

    // ── Cuentas extra (03-12-2026): +1 en su suscripción (15 $/mes), cobrando ya la parte del periodo ──
    if (action === "buy_seat") {
      const r = await comprarPlaza(admin, user.id, email, "linkedin");
      if (!r.ok) return json({ error: r.error }, r.status);
      return json({ ok: true, seats: r.plazas });
    }

    if (action === "save_key") {
      if (!isAdmin) return json({ error: "Solo el administrador configura la conexión." }, 403);
      const apiKey = String(body?.api_key || "").trim();
      if (apiKey.length < 20 || apiKey.length > 400 || /\s/.test(apiKey)) return json({ error: "La clave no parece una clave de Unipile." }, 400);
      const cfg = { apiKey };
      try {
        await unipile(cfg, "GET", "/accounts/", { query: { limit: "1" } });
      } catch (e) {
        return json({ error: e instanceof UnipileError && (e.status === 401 || e.status === 403)
          ? "Unipile no acepta esa clave. Crea una clave global en dashboardv2.unipile.com › API Keys."
          : `No se pudo comprobar con Unipile: ${unipileErrorText(e)}` }, 400);
      }
      // Avisos: si ya hay clave de servicio, se rehace el endpoint; si no, se activan luego con ella.
      let hookId: string | null = platform?.webhook_id || null, hookSecret: string | null = platform?.webhook_secret || null, hookError: string | null = null;
      if (platform?.service_key && !hookId) {
        try { const w = await createWebhook(platform.service_key); hookId = w.id; hookSecret = w.secret; } catch (e) { hookError = unipileErrorText(e); }
      }
      const { error } = await admin.from("linkedin_platform").upsert({
        id: true, api_key: apiKey, webhook_id: hookId, webhook_secret: hookSecret,
        validated_at: new Date().toISOString(), updated_by: user.id, updated_at: new Date().toISOString(),
      }, { onConflict: "id" });
      if (error) return json({ error: error.message }, 500);
      let unclaimed = 0;
      try {
        const all = await listUnipileLinkedIn(cfg);
        const { data: owned } = await admin.from("linkedin_accounts").select("unipile_account_id").neq("status", "deleted");
        const ownedSet = new Set(((owned || []) as { unipile_account_id: string }[]).map((o) => o.unipile_account_id));
        unclaimed = all.filter((a) => !ownedSet.has(a.id)).length;
      } catch { /* sólo es el aviso */ }
      return json({ ok: true, webhooks: hookId ? 1 : 0, webhook_errors: hookError ? [hookError] : [], unclaimed });
    }

    if (!platform) return json({ error: "La conexión con LinkedIn aún no está configurada." }, 400);
    const cfg: UnipileConfig = { apiKey: platform.api_key };

    if (action === "save_service_key") {
      if (!isAdmin) return json({ error: "Solo el administrador configura la conexión." }, 403);
      const serviceKey = String(body?.service_key || "").trim();
      if (serviceKey.length < 20 || serviceKey.length > 400 || /\s/.test(serviceKey)) return json({ error: "La clave de servicio no parece válida." }, 400);
      try { await unipile({ apiKey: serviceKey }, "GET", "/webhooks/endpoints"); } catch (e) {
        return json({ error: e instanceof UnipileError && (e.status === 401 || e.status === 403)
          ? "Unipile no acepta esa clave como clave de servicio. Créala en el panel de Unipile › API Keys › Service Keys."
          : `No se pudo comprobar con Unipile: ${unipileErrorText(e)}` }, 400);
      }
      await dropWebhook(serviceKey, platform.webhook_id);
      let w: { id: string; secret: string };
      try { w = await createWebhook(serviceKey); } catch (e) { return json({ error: `No se pudieron activar los avisos: ${unipileErrorText(e)}` }, 502); }
      const { error } = await admin.from("linkedin_platform").update({
        service_key: serviceKey, webhook_id: w.id, webhook_secret: w.secret, updated_by: user.id, updated_at: new Date().toISOString(),
      }).eq("id", true);
      if (error) return json({ error: error.message }, 500);
      return json({ ok: true, webhooks: 1 });
    }

    if (action === "remove_key") {
      if (!isAdmin) return json({ error: "Solo el administrador configura la conexión." }, 403);
      await dropWebhook(platform.service_key, platform.webhook_id);
      await admin.from("linkedin_campaigns").update({ status: "paused", updated_at: new Date().toISOString() }).eq("status", "active");
      await admin.from("linkedin_platform").delete().eq("id", true);
      return json({ ok: true });
    }

    if (action === "import_accounts") {
      if (!isAdmin) return json({ error: "Solo el administrador puede importar cuentas." }, 403);
      const all = await listUnipileLinkedIn(cfg);
      let imported = 0;
      const skipped: string[] = [];
      for (const a of all) {
        const r = await claimAccount(admin, cfg, user.id, a);
        if (r.id) imported++; else if (r.error) skipped.push(a.name || a.id);
      }
      return json({ imported, skipped, accounts: await myAccounts() });
    }

    // ── Conexión propia (02-12-2026): email + contraseña de LinkedIn en pantallas de Funnyleads ──────
    // La contraseña solo pasa de camino a la conexión segura; no se guarda ni se registra en ningún sitio.
    const ownIntent = async (intentId: string) => {
      const { data } = await admin.from("linkedin_link_requests").select("state")
        .eq("intent_id", intentId).eq("user_id", user.id).gte("created_at", new Date(Date.now() - 30 * 60_000).toISOString()).maybeSingle();
      return data as { state: string } | null;
    };
    const finishLi = async (st: AuthStep, state?: string) => {
      let acc: any = st.kind === "account" ? st.account : null;
      // Ya estaba conectada en la conexión segura (p. ej. se conectó antes): se reaprovecha.
      if (!acc && st.kind === "error" && st.code === "already_exists") {
        const id = (st.message.match(/acc_[\w-]+/) || [])[0];
        if (id) { try { acc = await unipile<any>(cfg, "GET", `/accounts/${encodeURIComponent(id)}`); } catch { acc = null; } }
        if (!acc) return json({ step: "error", code: "already_exists", message: "Esa cuenta de LinkedIn ya está conectada.", retryable: false });
      }
      if (acc) {
        const r = await claimAccount(admin, cfg, user.id, acc);
        if (state) await admin.from("linkedin_link_requests").update({ used_at: new Date().toISOString() }).eq("state", state);
        if (!r.id) return json({ step: "error", code: r.code || "claim", message: r.error || "No se ha podido conectar la cuenta.", retryable: false });
        return json({ step: "connected", accounts: await myAccounts() });
      }
      return json(publicStep(st));
    };

    if (action === "auth_start") {
      // Límite de cuentas del plan (03-12-2026). Si tiene alguna caída puede ser una reconexión: se deja
      // pasar y lo decide el reclamo (que sabe si es la misma cuenta).
      if (!body?.reconnect) {
        const p = await leerPlazas(admin, user.id, email, "linkedin");
        if (!hayHueco(p)) {
          const { count: caidas } = await admin.from("linkedin_accounts").select("id", { count: "exact", head: true }).eq("user_id", user.id).in("status", ["credentials", "error"]);
          if (!caidas) return json({ step: "error", code: "limite_cuentas", message: mensajeLimite(p), seats: p, retryable: false }, 200);
        }
      }
      const username = String(body?.username || "").trim();
      const password = String(body?.password || "");
      if (!username || !password) return json({ step: "error", code: "missing", message: "Escribe el email (o teléfono) y la contraseña de LinkedIn.", retryable: true });
      const { count } = await admin.from("linkedin_link_requests").select("state", { count: "exact", head: true })
        .eq("user_id", user.id).not("intent_id", "is", null).gte("created_at", new Date(Date.now() - 15 * 60_000).toISOString());
      if ((count || 0) >= 8) return json({ step: "error", code: "rate", message: "Demasiados intentos seguidos. Espera unos minutos.", retryable: true });
      const ua = String(body?.user_agent || "").slice(0, 400);
      const st = await startIntent(cfg, "linkedin", { username, password, ...(ua ? { user_agent: ua } : {}) });
      let state: string | undefined;
      if (st.kind === "checkpoint" || st.kind === "qr") {
        state = crypto.randomUUID();
        await admin.from("linkedin_link_requests").insert({ state, user_id: user.id, intent_id: st.intentId });
      }
      return await finishLi(st, state);
    }

    if (action === "auth_solve" || action === "auth_request" || action === "auth_resend") {
      const intentId = String(body?.intent_id || "");
      const own = await ownIntent(intentId);
      if (!own) return json({ step: "error", code: "expired", message: "Este intento ya no es válido. Empieza de nuevo.", retryable: true });
      if (action === "auth_resend") {
        const r = await resendCheckpoint(cfg, intentId);
        return json(r.ok ? { step: "resent" } : { step: "error", code: "resend", message: r.message || "No se ha podido reenviar el código.", retryable: true });
      }
      const st = action === "auth_request"
        ? await requestCheckpoint(cfg, intentId, body?.challenge ? String(body.challenge) : undefined)
        : await solveCheckpoint(cfg, intentId, String(body?.code ?? ""));
      return await finishLi(st, own.state);
    }

    if (action === "connect_link") {
      let reconnectId: string | null = null, reconnectUnipile: string | null = null;
      // Límite de cuentas del plan (03-12-2026). Si tiene alguna caída puede ser una reconexión: se deja
      // pasar y lo decide el reclamo (que sabe si es la misma cuenta).
      if (!body?.reconnect) {
        const p = await leerPlazas(admin, user.id, email, "linkedin");
        if (!hayHueco(p)) {
          const { count: caidas } = await admin.from("linkedin_accounts").select("id", { count: "exact", head: true }).eq("user_id", user.id).in("status", ["credentials", "error"]);
          if (!caidas) return json({ step: "error", code: "limite_cuentas", message: mensajeLimite(p), seats: p, retryable: false }, 200);
        }
      }
      // Una sola cuenta caída y se pulsa "Conectar": se reconecta ésa (Unipile: misma account_id) en vez de
      // crear otra conexión del mismo LinkedIn.
      if (!body?.reconnect && !body?.another) {
        const { data: down } = await admin.from("linkedin_accounts").select("id").eq("user_id", user.id).in("status", ["credentials", "error"]);
        if ((down || []).length === 1) body.reconnect = (down as { id: string }[])[0].id;
      }
      if (body?.reconnect) {
        const { data: acc } = await admin.from("linkedin_accounts").select("id, unipile_account_id").eq("id", String(body.reconnect)).eq("user_id", user.id).maybeSingle();
        if (!acc) return json({ error: "Cuenta no encontrada." }, 404);
        reconnectId = (acc as { id: string }).id;
        reconnectUnipile = (acc as { unipile_account_id: string }).unipile_account_id;
      }
      const state = crypto.randomUUID();
      const { error: reqErr } = await admin.from("linkedin_link_requests").insert({ state, user_id: user.id, reconnect_account_id: reconnectId });
      if (reqErr) return json({ error: reqErr.message }, 500);
      await admin.from("linkedin_link_requests").delete().lt("created_at", new Date(Date.now() - 7 * 86_400_000).toISOString());
      const origin = /^https?:\/\/[^/]+$/.test(String(body?.origin || "")) ? String(body.origin) : "https://www.funnyleads.com";
      const base = { expires_on: new Date(Date.now() + 60 * 60_000).toISOString(), redirect_uri: `${origin}/linkedin?unipile=1`, state };
      const r = await unipile<{ link?: string; url?: string }>(cfg, "POST", "/auth/link", {
        json: reconnectUnipile ? { ...base, account_id: reconnectUnipile } : { ...base, providers: ["linkedin"] },
      });
      const link = r?.link || r?.url;
      if (!link) return json({ error: "No se ha podido preparar el inicio de sesión. Vuelve a intentarlo." }, 502);
      return json({ url: link });
    }

    if (action === "claim_account") {
      const accountId = String(body?.account_id || "");
      const reqRow = await findLinkRequest(admin, String(body?.state || ""));
      if (!reqRow || reqRow.user_id !== user.id || !/^acc_[\w-]+$/.test(accountId)) return json({ error: "El enlace de conexión ha caducado. Vuelve a pulsar Conectar." }, 400);
      const a = await unipile<any>(cfg, "GET", `/accounts/${encodeURIComponent(accountId)}`);
      const r = await claimAccount(admin, cfg, user.id, a);
      if (!r.id) return json({ error: r.error || "No se ha podido conectar la cuenta.", code: r.code }, 409);
      return json({ ok: true, accounts: await myAccounts() });
    }

    if (action === "sync_accounts") {
      for (const m of (await myAccounts()) as { id: string; unipile_account_id: string }[]) {
        try {
          const a = await unipile<any>(cfg, "GET", `/accounts/${encodeURIComponent(m.unipile_account_id)}`);
          await saveAccount(admin, cfg, user.id, a);
        }
        catch (e) {
          if (e instanceof UnipileError && e.status === 404) await admin.from("linkedin_accounts").update({ status: "deleted", updated_at: new Date().toISOString() }).eq("id", m.id);
        }
      }
      return json({ accounts: await myAccounts() });
    }

    if (action === "remove_account") {
      const { data: acc } = await admin.from("linkedin_accounts").select("id, unipile_account_id").eq("id", String(body?.id || "")).eq("user_id", user.id).maybeSingle();
      if (!acc) return json({ error: "Cuenta no encontrada." }, 404);
      try { await unipile(cfg, "DELETE", `/accounts/${encodeURIComponent((acc as any).unipile_account_id)}`); } catch (e) {
        if (!(e instanceof UnipileError && e.status === 404)) return json({ error: `No se pudo desconectar: ${unipileErrorText(e)}` }, 502);
      }
      await admin.from("linkedin_campaigns").update({ status: "paused", updated_at: new Date().toISOString() }).eq("account_id", (acc as any).id).eq("status", "active");
      await admin.from("linkedin_accounts").update({ status: "deleted", updated_at: new Date().toISOString() }).eq("id", (acc as any).id);
      await soltarPlazasSobrantes(admin, user.id, email, "linkedin");
      return json({ ok: true, seats: await leerPlazas(admin, user.id, email, "linkedin") });
    }

    // ── Unibox de LinkedIn ────────────────────────────────────────────────────────────────────
    if (action === "inbox_sync") {
      // Trae la lista de conversaciones de cada cuenta tuya. Como mucho cada 10 min por cuenta
      // (Unipile deja ~100 lecturas al día por ruta y cuenta en LinkedIn); `force` = botón a mano (2 min).
      const minGap = body?.force ? 2 * 60_000 : 30 * 60_000;
      const accs = ((await myAccounts()) as { id: string; unipile_account_id: string; status: string; inbox_synced_at: string | null }[]).filter((a) => a.status === "ok");
      let synced = 0, chats = 0;
      const errors: string[] = [];
      for (const a of accs) {
        if (a.inbox_synced_at && Date.now() - Date.parse(a.inbox_synced_at) < minGap) continue;
        try {
          // LinkedIn usa bandejas: la principal es CLASSIC_PRIMARY (GET /chats da "not implemented").
          // En LinkedIn Unipile da como mucho 25 por página (comprobado en vivo): dos páginas = 50.
          let cursor: string | undefined;
          for (let page = 0; page < (body?.force ? 2 : 1); page++) {
            const r = await unipile<{ data?: any[]; next_cursor?: string }>(cfg, "GET", `/${encodeURIComponent(a.unipile_account_id)}/inboxes/CLASSIC_PRIMARY/chats`, { query: { limit: "25", cursor } });
            for (const c of r?.data || []) { if (await storeChat(admin, user.id, a.id, c)) chats++; }
            cursor = r?.next_cursor || undefined;
            if (!cursor) break;
          }
          await admin.from("linkedin_accounts").update({ inbox_synced_at: new Date().toISOString() }).eq("id", a.id);
          synced++;
        } catch (e) { errors.push(unipileErrorText(e)); }
      }
      return json({ synced, chats, errors });
    }

    if (action === "inbox_messages") {
      const { data: chat } = await admin.from("linkedin_chats").select("*").eq("id", String(body?.chat_ref || "")).eq("user_id", user.id).maybeSingle();
      if (!chat) return json({ error: "Conversación no encontrada." }, 404);
      const c = chat as any;
      const { data: acc } = await admin.from("linkedin_accounts").select("unipile_account_id").eq("id", c.account_id).maybeSingle();
      const A = `/${encodeURIComponent((acc as any)?.unipile_account_id || "")}`;
      let warning: string | null = null;
      // Se le pide a Unipile sólo si no hay nada guardado o hace más de 15 min (lo nuevo llega por aviso).
      const stale = !c.messages_synced_at || Date.now() - Date.parse(c.messages_synced_at) > 15 * 60_000;
      if (acc && (stale || body?.force)) {
        try {
          const r = await unipile<{ data?: any[] }>(cfg, "GET", `${A}/chats/${encodeURIComponent(c.chat_id)}/messages`, { query: { limit: "25" } });
          for (const m of r?.data || []) {
            if (m?.is_event) continue;
            const own = !!m.is_sender;
            await storeMessage(admin, user.id, c.account_id, c.chat_id, m, own ? {} : attendeeFromSender(m.sender));
          }
          await admin.from("linkedin_chats").update({ messages_synced_at: new Date().toISOString() }).eq("id", c.id);
        } catch (e) { warning = `No se han podido traer los mensajes más recientes: ${unipileErrorText(e)}`; }
        // Sin nombre aún (conversación empezada por nosotros): su perfil.
        if (!c.attendee_name && c.attendee_provider_id) {
          try {
            const p = await unipile<any>(cfg, "GET", `${A}/users/${encodeURIComponent(c.attendee_provider_id)}`, { query: { variant: "linkedin_classic" } });
            await admin.rpc("linkedin_store_message", { p_user: user.id, p_account: c.account_id, p_chat_id: c.chat_id, p_attendee: { provider_id: p?.id, name: p?.display_name || [p?.first_name, p?.last_name].filter(Boolean).join(" "), public_identifier: p?.public_identifier, picture_url: p?.public_picture_url, headline: p?.description } });
          } catch { /* se queda sin nombre */ }
        }
      }
      await admin.from("linkedin_chats").update({ unread_count: 0 }).eq("id", c.id);
      const [{ data: fresh }, { data: msgs }] = await Promise.all([
        admin.from("linkedin_chats").select("*").eq("id", c.id).maybeSingle(),
        admin.from("linkedin_messages").select("id, message_id, is_sender, text, attachments, sent_at").eq("chat_ref", c.id).order("sent_at").limit(500),
      ]);
      return json({ chat: fresh, messages: msgs || [], warning });
    }

    if (action === "inbox_send") {
      const text = String(body?.text || "").replace(/\r\n/g, "\n").trim();
      if (!text) return json({ error: "Escribe un mensaje." }, 400);
      if (text.length > 8000) return json({ error: "El mensaje es demasiado largo." }, 400);
      const { data: chat } = await admin.from("linkedin_chats").select("id, account_id, chat_id").eq("id", String(body?.chat_ref || "")).eq("user_id", user.id).maybeSingle();
      if (!chat) return json({ error: "Conversación no encontrada." }, 404);
      const c = chat as { id: string; account_id: string; chat_id: string };
      const { data: acc } = await admin.from("linkedin_accounts").select("unipile_account_id, status").eq("id", c.account_id).maybeSingle();
      if (!acc || (acc as any).status !== "ok") return json({ error: "La cuenta de LinkedIn de esta conversación no está conectada." }, 400);
      try {
        const r = await unipile<{ message_id?: string }>(cfg, "POST", `/${encodeURIComponent((acc as any).unipile_account_id)}/chats/${encodeURIComponent(c.chat_id)}/messages/send`, { json: { text } });
        const mid = r?.message_id || `local-${crypto.randomUUID()}`;
        await storeMessage(admin, user.id, c.account_id, c.chat_id, { id: mid, is_sender: true, text, timestamp: new Date().toISOString() });
        await admin.from("linkedin_chats").update({ unread_count: 0 }).eq("id", c.id);
        return json({ ok: true });
      } catch (e) {
        return json({ error: `LinkedIn no ha aceptado el mensaje: ${unipileErrorText(e)}` }, 502);
      }
    }

    // "Enviar ahora": el siguiente paso de un contacto, ya (fuera de horario; los topes del día cuentan).
    if (action === "send_now") {
      const { data: lead } = await admin.from("linkedin_leads").select("id, campaign_id, status").eq("id", String(body?.lead_id || "")).eq("user_id", user.id).maybeSingle();
      if (!lead) return json({ error: "Contacto no encontrado." }, 404);
      if ((lead as any).status === "invited") return json({ ok: false, message: "Está esperando a que acepte la invitación: el siguiente paso sale cuando acepte." });
      if (!["pending", "active", "connected"].includes((lead as any).status)) return json({ ok: false, message: "Este contacto ya no tiene nada pendiente." });
      const { data: steps } = await admin.from("linkedin_steps").select("kind, body, subject, delay_days").eq("campaign_id", (lead as any).campaign_id).order("step_order");
      const problem = sequenceProblem((steps || []) as never);
      if (problem) return json({ ok: false, message: `Revisa la secuencia: ${problem}` });
      return json(sendNowMessage(await runEngineFor("linkedin-engine", (lead as any).id)));
    }

    if (action === "lead_lists") {
      const { data, error } = await admin.rpc("linkedin_lead_lists", { p_user: user.id });
      if (error) return json({ error: error.message }, 500);
      // Carpetas de leads guardados del buscador (19-12-2026): todos traen su LinkedIn.
      const { data: fl } = await admin.from("finder_lists").select("id, name, created_at").eq("user_id", user.id).order("created_at", { ascending: false });
      const finder = [];
      for (const l of (fl || []) as { id: string; name: string }[]) {
        const { count } = await admin.from("finder_saved_leads").select("id", { count: "exact", head: true }).eq("list_id", l.id);
        if (count) finder.push({ id: l.id, name: l.name, total: count, with_url: count, kind: "finder" });
      }
      return json({ lists: [...finder, ...((data || []) as Record<string, unknown>[]).map((l) => ({ ...l, kind: "list" }))] });
    }

    if (action === "add_leads") {
      const campaignId = String(body?.campaign_id || "");
      const { data: camp } = await admin.from("linkedin_campaigns").select("id, status").eq("id", campaignId).eq("user_id", user.id).maybeSingle();
      if (!camp) return json({ error: "Campaña no encontrada." }, 404);

      type Row = { url: string; first_name?: string; last_name?: string; full_name?: string; company_name?: string; title?: string; email?: string; phone?: string; lead_id?: string };
      let rows: Row[] = [];
      if (body?.list_id) {
        const { data: leads } = await admin.from("leads").select("id, email, custom_fields")
          .eq("user_id", user.id).eq("list_id", String(body.list_id)).not("custom_fields->>linkedin_url", "is", null).limit(MAX_ROWS);
        rows = ((leads || []) as { id: string; email: string | null; custom_fields: Record<string, string> }[]).map((l) => ({
          email: l.email || l.custom_fields?.email || undefined,
          phone: l.custom_fields?.mobile_number || l.custom_fields?.valid_mobile_number || l.custom_fields?.mobile_phone || l.custom_fields?.phone || l.custom_fields?.telefono || l.custom_fields?.movil || undefined,
          url: l.custom_fields?.linkedin_url || "",
          first_name: l.custom_fields?.first_name, last_name: l.custom_fields?.last_name, full_name: l.custom_fields?.full_name,
          company_name: l.custom_fields?.company_name || l.custom_fields?.organization_name, title: l.custom_fields?.title, lead_id: l.id,
        }));
      } else if (body?.finder_list_id) {
        const { data: saved } = await admin.from("finder_saved_leads").select("linkedin_url, first_name, last_name, full_name, company_name, title")
          .eq("user_id", user.id).eq("list_id", String(body.finder_list_id)).limit(MAX_ROWS);
        rows = ((saved || []) as Record<string, string | null>[]).map((l) => ({
          url: l.linkedin_url || "", first_name: l.first_name || undefined, last_name: l.last_name || undefined, full_name: l.full_name || undefined,
          company_name: l.company_name || undefined, title: l.title || undefined,
        }));
      } else if (Array.isArray(body?.rows)) {
        rows = (body.rows as Row[]).slice(0, MAX_ROWS);
      }
      const clip = (v: unknown, n: number) => { const s = String(v ?? "").replace(/\s+/g, " ").trim(); return s ? s.slice(0, n) : null; };
      let invalid = 0;
      const byId = new Map<string, Record<string, unknown>>();
      for (const r of rows) {
        const pid = publicIdFromUrl(r?.url);
        if (!pid) { invalid++; continue; }
        if (byId.has(pid)) continue;
        // Nombre de pila limpio (o la primera palabra del nombre completo) y empresa sin S.L./eslóganes.
        const full = clip(r.full_name, 160) || "";
        const first = cleanFirstName(r.first_name) || cleanFirstName(full.split(" ")[0]);
        const last = clip(r.last_name, 80) || (full && !r.first_name ? clip(full.split(" ").slice(1).join(" "), 80) : null);
        byId.set(pid, {
          user_id: user.id, campaign_id: campaignId, public_identifier: pid, linkedin_url: profileUrl(pid),
          first_name: first || null, last_name: last, company_name: clip(cleanCompanyName(r.company_name), 160), title: clip(r.title, 200),
          email: cleanEmail(r.email),
          phone: (() => { const ph = normalizePhone(r.phone); return ph && looksMobile(ph) ? ph : null; })(),
          lead_id: typeof r.lead_id === "string" && /^[0-9a-f-]{36}$/.test(r.lead_id) ? r.lead_id : null,
        });
      }
      // Nadie recibe dos invitaciones: quien ya está en otra campaña tuya (sin acabar mal) no se repite.
      const ids = [...byId.keys()];
      const elsewhere = new Set<string>();
      for (let i = 0; i < ids.length; i += 500) {
        const { data: other } = await admin.from("linkedin_leads").select("public_identifier, campaign_id")
          .eq("user_id", user.id).in("public_identifier", ids.slice(i, i + 500)).neq("campaign_id", campaignId);
        for (const o of (other || []) as { public_identifier: string }[]) elsewhere.add(o.public_identifier);
      }
      const toInsert = [...byId.values()].filter((r) => !elsewhere.has(r.public_identifier as string));
      let added = 0;
      for (let i = 0; i < toInsert.length; i += 500) {
        const { data: ins, error } = await admin.from("linkedin_leads")
          .upsert(toInsert.slice(i, i + 500), { onConflict: "campaign_id,public_identifier", ignoreDuplicates: true }).select("id");
        if (error) return json({ error: error.message }, 500);
        added += (ins || []).length;
      }
      return json({ received: rows.length, added, invalid, duplicates: toInsert.length - added, in_other_campaigns: elsewhere.size });
    }

    return json({ error: "Acción no válida" }, 400);
  } catch (e) {
    return json({ error: unipileErrorText(e) }, e instanceof UnipileError && e.status >= 400 && e.status < 500 ? 400 : 500);
  }
});
