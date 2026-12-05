// WhatsApp (30-11-2026): la pestaña /whatsapp de Funnyleads. Unipile (API V2) va por debajo con la
// MISMA clave de la plataforma que LinkedIn (linkedin_platform); cada usuario conecta su WhatsApp
// escaneando un QR en la página segura de Unipile.
//
//   status                       → ¿está lista la plataforma?, ¿eres admin?, tus cuentas
//   import_accounts        ADMIN → trae los WhatsApp ya conectados en Unipile que no son de nadie
//   connect_link {reconnect?}    → vale de un solo uso + enlace con el QR
//   claim_account {account_id, state} → al volver: liga la cuenta a quien pidió el enlace
//   sync_accounts / remove_account {id}
//   inbox_sync / inbox_messages / inbox_send / inbox_start → la Unibox de WhatsApp
//   lead_lists / add_leads       → contactos para las campañas
//
// La clave nunca vuelve al navegador.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.2";
import { userFromRequest } from "../_shared/cron-auth.ts";
import { channelsAllowedForUser, CHANNELS_PLAN_ERROR } from "../_shared/channel-plans.ts";
import { comprarPlaza, hayHueco, leerPlazas, mensajeLimite, soltarPlazasSobrantes } from "../_shared/channel-seats.ts";
import { cleanCompanyName, cleanEmail, cleanFirstName } from "../_shared/linkedin.ts";
import { loadPlatform } from "../_shared/linkedin-db.ts";
import { unipile, UnipileError, unipileErrorText, type UnipileConfig } from "../_shared/unipile.ts";
import { looksMobile, normalizePhone, waSequenceProblem, WHATSAPP_ENABLED, WHATSAPP_OFF_MESSAGE } from "../_shared/whatsapp.ts";
import { runEngineFor, sendNowMessage } from "../_shared/send-now.ts";
import { claimWaAccount, findWaLinkRequest, saveWaAccount, sendWa, storeWaChat, storeWaMessage, WaSendError } from "../_shared/whatsapp-db.ts";
import { publicStep, solveCheckpoint, startIntent } from "../_shared/unipile-auth.ts";
import { MOVED_REASON, UNLINKED_REASON } from "../_shared/channel-cleanup.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

/** Quién tiene la pestaña (la web aplica la misma lista). */
export const ALLOWED = ["hello@onepulso.blog"];
export const ADMINS = ["hello@onepulso.blog"];
const MAX_ROWS = 10000;

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const user = await userFromRequest(req);
  if (!user) return json({ error: "Unauthorized" }, 401);
  if (!WHATSAPP_ENABLED) return json({ error: WHATSAPP_OFF_MESSAGE, code: "whatsapp_off" }, 410);
  const email = user.email.toLowerCase();
  // Abierto a clientes (02-12-2026): ya no hay lista cerrada; decide el plan (Growth/Scale) y el equipo, abajo.
  const isAdmin = ADMINS.includes(email);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  // Plan (01-12-2026): Starter no incluye LinkedIn ni WhatsApp; Growth, Scale y el equipo, sí.
  if (!(await channelsAllowedForUser(admin, user.id, email))) return json({ error: CHANNELS_PLAN_ERROR, code: "plan_sin_canales" }, 403);
  const body = await req.json().catch(() => ({}));
  const action = String(body?.action || "");
  const myAccounts = async () => {
    const { data } = await admin.from("whatsapp_accounts").select("*").eq("user_id", user.id).neq("status", "deleted").order("created_at");
    return data || [];
  };
  const listUnipileWa = async (cfg: UnipileConfig) => {
    const items: any[] = [];
    for (let offset = 0; offset < 2000; offset += 100) {
      const page = await unipile<{ data?: any[]; has_more?: boolean }>(cfg, "GET", "/accounts/", { query: { provider: "whatsapp", limit: "100", offset: String(offset) } });
      items.push(...(page?.data || []));
      if (!page?.has_more) break;
    }
    return items.filter((a) => String(a?.provider || "").toLowerCase() === "whatsapp");
  };

  try {
    const platform = await loadPlatform(admin);

    if (action === "status") {
      let unclaimed = 0;
      if (platform && isAdmin && body?.with_unclaimed) {
        try {
          const all = await listUnipileWa({ apiKey: platform.api_key });
          const { data: owned } = await admin.from("whatsapp_accounts").select("unipile_account_id").neq("status", "deleted");
          const ownedSet = new Set(((owned || []) as { unipile_account_id: string }[]).map((o) => o.unipile_account_id));
          unclaimed = all.filter((a) => !ownedSet.has(a.id)).length;
        } catch { /* sólo es el aviso */ }
      }
      const [accounts, seats, gone] = await Promise.all([
        myAccounts(),
        leerPlazas(admin, user.id, email, "whatsapp"),
        // Por qué se quitó su último WhatsApp (desvinculado o conectado en otra cuenta), para decírselo.
        admin.from("whatsapp_accounts").select("pause_reason, updated_at").eq("user_id", user.id).eq("status", "deleted")
          .in("pause_reason", [MOVED_REASON, UNLINKED_REASON.whatsapp]).gte("updated_at", new Date(Date.now() - 14 * 86_400_000).toISOString())
          .order("updated_at", { ascending: false }).limit(1).maybeSingle(),
      ]);
      const removed = (gone as { data: { pause_reason: string; updated_at: string } | null }).data;
      return json({ ready: !!platform, is_admin: isAdmin, webhooks: platform?.webhook_id ? 1 : 0, unclaimed, accounts, seats, removed: removed ? { reason: removed.pause_reason, at: removed.updated_at } : null });
    }

    // ── Cuentas extra (03-12-2026): +1 en su suscripción (15 $/mes), cobrando ya la parte del periodo ──
    if (action === "buy_seat") {
      const r = await comprarPlaza(admin, user.id, email, "whatsapp");
      if (!r.ok) return json({ error: r.error }, r.status);
      return json({ ok: true, seats: r.plazas });
    }

    if (!platform) return json({ error: "Los canales aún no están activados en la plataforma. Avisa a soporte." }, 400);
    const cfg: UnipileConfig = { apiKey: platform.api_key };

    if (action === "import_accounts") {
      if (!isAdmin) return json({ error: "Solo el administrador puede importar cuentas." }, 403);
      const all = await listUnipileWa(cfg);
      let imported = 0;
      const skipped: string[] = [];
      for (const a of all) {
        const r = await claimWaAccount(admin, cfg, user.id, a);
        if (r.id) imported++; else if (r.error) skipped.push(a.name || a.id);
      }
      return json({ imported, skipped, accounts: await myAccounts() });
    }

    // ── Conexión propia (02-12-2026): QR o código por número en pantallas de Funnyleads ──────────
    if (action === "auth_start") {
      // Límite de cuentas del plan (03-12-2026). Si tiene alguna caída puede ser una reconexión: se deja
      // pasar y lo decide el reclamo (que sabe si es la misma cuenta).
      if (!body?.reconnect) {
        const p = await leerPlazas(admin, user.id, email, "whatsapp");
        if (!hayHueco(p)) {
          const { count: caidas } = await admin.from("whatsapp_accounts").select("id", { count: "exact", head: true }).eq("user_id", user.id).in("status", ["credentials", "error"]);
          if (!caidas) return json({ step: "error", code: "limite_cuentas", message: mensajeLimite(p), seats: p, retryable: false }, 200);
        }
      }
      // Freno: como mucho 40 intentos en 10 min por usuario. Cada QR renovado (cada ~42 s) cuenta como uno:
      // con 15 se bloqueaba a quien dejaba la ventana abierta unos minutos y la volvía a abrir.
      const { count } = await admin.from("whatsapp_link_requests").select("state", { count: "exact", head: true })
        .eq("user_id", user.id).not("intent_id", "is", null).gte("created_at", new Date(Date.now() - 10 * 60_000).toISOString());
      if ((count || 0) >= 40) return json({ step: "error", code: "rate", message: "Demasiados intentos seguidos. Espera unos minutos.", retryable: true });
      const phone = String(body?.phone || "").replace(/\D/g, "");
      if (body?.mode === "phone" && (phone.length < 8 || phone.length > 15)) return json({ step: "error", code: "bad_phone", message: "Escribe el número completo con el prefijo del país (por ejemplo 34612345678).", retryable: true });
      const st = await startIntent(cfg, "whatsapp", body?.mode === "phone" ? { phone_number: phone } : { qrcode: true });
      if (st.kind === "qr" || st.kind === "checkpoint") {
        await admin.from("whatsapp_link_requests").insert({ state: crypto.randomUUID(), user_id: user.id, intent_id: st.intentId });
      }
      return json(publicStep(st));
    }

    if (action === "auth_wait") {
      // Espera (hasta ~60 s) a que el usuario escanee el QR o meta el código en WhatsApp. Solo el que lo empezó.
      const intentId = String(body?.intent_id || "");
      const { data: reqRow } = await admin.from("whatsapp_link_requests").select("state, used_at")
        .eq("intent_id", intentId).eq("user_id", user.id).gte("created_at", new Date(Date.now() - 20 * 60_000).toISOString()).maybeSingle();
      if (!reqRow) return json({ step: "error", code: "expired", message: "Este intento ya no es válido. Empieza de nuevo.", retryable: true });
      const st = await solveCheckpoint(cfg, intentId, "");
      if (st.kind === "account") {
        const r = await claimWaAccount(admin, cfg, user.id, st.account);
        await admin.from("whatsapp_link_requests").update({ used_at: new Date().toISOString() }).eq("state", (reqRow as { state: string }).state);
        if (!r.id) return json({ step: "error", code: r.code || "claim", message: r.error || "No se ha podido conectar el WhatsApp.", retryable: false });
        return json({ step: "connected", accounts: await myAccounts() });
      }
      if (st.kind === "qr") {
        // QR nuevo dentro del mismo intento: se apunta para poder seguir esperándolo.
        if (st.intentId && st.intentId !== intentId) await admin.from("whatsapp_link_requests").insert({ state: crypto.randomUUID(), user_id: user.id, intent_id: st.intentId });
      }
      return json(publicStep(st));
    }

    if (action === "connect_link") {
      let reconnectId: string | null = null, reconnectUnipile: string | null = null;
      // Límite de cuentas del plan (03-12-2026). Si tiene alguna caída puede ser una reconexión: se deja
      // pasar y lo decide el reclamo (que sabe si es la misma cuenta).
      if (!body?.reconnect) {
        const p = await leerPlazas(admin, user.id, email, "whatsapp");
        if (!hayHueco(p)) {
          const { count: caidas } = await admin.from("whatsapp_accounts").select("id", { count: "exact", head: true }).eq("user_id", user.id).in("status", ["credentials", "error"]);
          if (!caidas) return json({ step: "error", code: "limite_cuentas", message: mensajeLimite(p), seats: p, retryable: false }, 200);
        }
      }
      // Un solo WhatsApp caído y se pulsa "Conectar": se reconecta ése en vez de crear otra conexión.
      if (!body?.reconnect && !body?.another) {
        const { data: down } = await admin.from("whatsapp_accounts").select("id").eq("user_id", user.id).in("status", ["credentials", "error"]);
        if ((down || []).length === 1) body.reconnect = (down as { id: string }[])[0].id;
      }
      if (body?.reconnect) {
        const { data: acc } = await admin.from("whatsapp_accounts").select("id, unipile_account_id").eq("id", String(body.reconnect)).eq("user_id", user.id).maybeSingle();
        if (!acc) return json({ error: "Cuenta no encontrada." }, 404);
        reconnectId = (acc as { id: string }).id;
        reconnectUnipile = (acc as { unipile_account_id: string }).unipile_account_id;
      }
      const state = crypto.randomUUID();
      const { error: reqErr } = await admin.from("whatsapp_link_requests").insert({ state, user_id: user.id, reconnect_account_id: reconnectId });
      if (reqErr) return json({ error: reqErr.message }, 500);
      await admin.from("whatsapp_link_requests").delete().lt("created_at", new Date(Date.now() - 7 * 86_400_000).toISOString());
      const origin = /^https?:\/\/[^/]+$/.test(String(body?.origin || "")) ? String(body.origin) : "https://www.funnyleads.com";
      const base = { expires_on: new Date(Date.now() + 60 * 60_000).toISOString(), redirect_uri: `${origin}/whatsapp?unipile=1`, state };
      const r = await unipile<{ link?: string; url?: string }>(cfg, "POST", "/auth/link", {
        json: reconnectUnipile ? { ...base, account_id: reconnectUnipile } : { ...base, providers: ["whatsapp"] },
      });
      const link = r?.link || r?.url;
      if (!link) return json({ error: "No se ha podido preparar el QR. Vuelve a intentarlo." }, 502);
      return json({ url: link });
    }

    if (action === "claim_account") {
      const accountId = String(body?.account_id || "");
      const reqRow = await findWaLinkRequest(admin, String(body?.state || ""));
      if (!reqRow || reqRow.user_id !== user.id || !/^acc_[\w-]+$/.test(accountId)) return json({ error: "El enlace de conexión ha caducado. Vuelve a pulsar Conectar." }, 400);
      const a = await unipile<any>(cfg, "GET", `/accounts/${encodeURIComponent(accountId)}`);
      const r = await claimWaAccount(admin, cfg, user.id, a);
      if (!r.id) return json({ error: r.error || "No se ha podido conectar el WhatsApp.", code: r.code }, 409);
      return json({ ok: true, accounts: await myAccounts() });
    }

    if (action === "sync_accounts") {
      for (const m of (await myAccounts()) as { id: string; unipile_account_id: string }[]) {
        try {
          const a = await unipile<any>(cfg, "GET", `/accounts/${encodeURIComponent(m.unipile_account_id)}`);
          await saveWaAccount(admin, cfg, user.id, a);
        }
        catch (e) {
          // Ya no existe en Unipile: fuera, con sus campañas en pausa. Solo si la ficha sigue en esa
          // conexión (si se acaba de reconectar, apunta a otra y no se toca).
          if (e instanceof UnipileError && e.status === 404) {
            const { data: gone } = await admin.from("whatsapp_accounts").update({ status: "deleted", updated_at: new Date().toISOString() })
              .eq("id", m.id).eq("unipile_account_id", m.unipile_account_id).select("id");
            if (gone?.length) await admin.from("whatsapp_campaigns").update({ status: "paused", updated_at: new Date().toISOString() }).eq("account_id", m.id).eq("status", "active");
          }
        }
      }
      return json({ accounts: await myAccounts() });
    }

    if (action === "remove_account") {
      const { data: acc } = await admin.from("whatsapp_accounts").select("id, unipile_account_id").eq("id", String(body?.id || "")).eq("user_id", user.id).maybeSingle();
      if (!acc) return json({ error: "Cuenta no encontrada." }, 404);
      try { await unipile(cfg, "DELETE", `/accounts/${encodeURIComponent((acc as any).unipile_account_id)}`); } catch (e) {
        if (!(e instanceof UnipileError && e.status === 404)) return json({ error: `No se pudo desconectar: ${unipileErrorText(e)}` }, 502);
      }
      await admin.from("whatsapp_campaigns").update({ status: "paused", updated_at: new Date().toISOString() }).eq("account_id", (acc as any).id).eq("status", "active");
      await admin.from("whatsapp_accounts").update({ status: "deleted", updated_at: new Date().toISOString() }).eq("id", (acc as any).id);
      await soltarPlazasSobrantes(admin, user.id, email, "whatsapp");
      return json({ ok: true, seats: await leerPlazas(admin, user.id, email, "whatsapp") });
    }

    // ── Unibox de WhatsApp ──────────────────────────────────────────────────────────────────
    if (action === "inbox_sync") {
      // Lista de conversaciones de cada WhatsApp tuyo: como mucho cada 2 min (30 s si es a mano).
      const minGap = body?.force ? 30_000 : 2 * 60_000;
      const accs = ((await myAccounts()) as { id: string; unipile_account_id: string; status: string; inbox_synced_at: string | null }[]).filter((a) => a.status === "ok");
      let synced = 0, chats = 0;
      const errors: string[] = [];
      // Cuentas a la vez y conversaciones por tandas de 15 (05-12-2026: antes de una en una).
      await Promise.all(accs.map(async (a) => {
        if (a.inbox_synced_at && Date.now() - Date.parse(a.inbox_synced_at) < minGap) return;
        try {
          // WhatsApp: una sola bandeja; Unipile da hasta 100 por página (comprobado en vivo).
          for (let page = 0; page < 2; page++) {
            const r = await unipile<{ data?: any[] }>(cfg, "GET", `/${encodeURIComponent(a.unipile_account_id)}/chats`, { query: { limit: "100", offset: String(page * 100) } });
            const list = (r?.data || []).filter((c: any) => !c?.is_channel);
            for (let i = 0; i < list.length; i += 15) {
              const ok = await Promise.all(list.slice(i, i + 15).map((c: any) => storeWaChat(admin, user.id, a.id, c).catch(() => null)));
              chats += ok.filter(Boolean).length;
            }
            if ((r?.data || []).length < 100) break;
          }
          await admin.from("whatsapp_accounts").update({ inbox_synced_at: new Date().toISOString() }).eq("id", a.id);
          synced++;
        } catch (e) { errors.push(unipileErrorText(e)); }
      }));
      return json({ synced, chats, errors });
    }

    if (action === "inbox_messages") {
      const { data: chat } = await admin.from("whatsapp_chats").select("*").eq("id", String(body?.chat_ref || "")).eq("user_id", user.id).maybeSingle();
      if (!chat) return json({ error: "Conversación no encontrada." }, 404);
      const c = chat as any;
      const { data: acc } = await admin.from("whatsapp_accounts").select("unipile_account_id").eq("id", c.account_id).maybeSingle();
      let warning: string | null = null;
      const stale = !c.messages_synced_at || Date.now() - Date.parse(c.messages_synced_at) > 2 * 60_000;
      if (acc && (stale || body?.force)) {
        try {
          const r = await unipile<{ data?: any[] }>(cfg, "GET", `/${encodeURIComponent((acc as any).unipile_account_id)}/chats/${encodeURIComponent(c.chat_id)}/messages`, { query: { limit: "50" } });
          for (const m of r?.data || []) {
            if (m?.is_event || m?.is_hidden) continue;
            await storeWaMessage(admin, user.id, c.account_id, c.chat_id, m);
          }
          await admin.from("whatsapp_chats").update({ messages_synced_at: new Date().toISOString() }).eq("id", c.id);
        } catch (e) { warning = `No se han podido traer los mensajes más recientes: ${unipileErrorText(e)}`; }
      }
      await admin.from("whatsapp_chats").update({ unread_count: 0 }).eq("id", c.id);
      const [{ data: fresh }, { data: msgs }] = await Promise.all([
        admin.from("whatsapp_chats").select("*").eq("id", c.id).maybeSingle(),
        admin.from("whatsapp_messages").select("id, message_id, is_sender, sender_name, text, attachments, sent_at").eq("chat_ref", c.id).order("sent_at").limit(500),
      ]);
      return json({ chat: fresh, messages: msgs || [], warning });
    }

    if (action === "inbox_send") {
      const text = String(body?.text || "").replace(/\r\n/g, "\n").trim();
      if (!text) return json({ error: "Escribe un mensaje." }, 400);
      if (text.length > 4000) return json({ error: "El mensaje es demasiado largo." }, 400);
      const { data: chat } = await admin.from("whatsapp_chats").select("id, account_id, chat_id").eq("id", String(body?.chat_ref || "")).eq("user_id", user.id).maybeSingle();
      if (!chat) return json({ error: "Conversación no encontrada." }, 404);
      const c = chat as { id: string; account_id: string; chat_id: string };
      const { data: acc } = await admin.from("whatsapp_accounts").select("id, user_id, unipile_account_id, status").eq("id", c.account_id).maybeSingle();
      if (!acc || (acc as any).status !== "ok") return json({ error: "El WhatsApp de esta conversación no está conectado." }, 400);
      try {
        const r = await sendWa(cfg, (acc as any).unipile_account_id, { chatId: c.chat_id, text });
        const mid = r.messageId || `local-${crypto.randomUUID()}`;
        await storeWaMessage(admin, user.id, c.account_id, c.chat_id, { id: mid, is_sender: true, text, timestamp: new Date().toISOString() });
        await admin.from("whatsapp_chats").update({ unread_count: 0 }).eq("id", c.id);
        return json({ ok: true });
      } catch (e) {
        return json({ error: `WhatsApp no ha aceptado el mensaje: ${(e as Error).message}` }, 502);
      }
    }

    // Escribir a un número nuevo desde la Unibox (manual, de uno en uno).
    if (action === "inbox_start") {
      const phone = normalizePhone(body?.phone);
      const text = String(body?.text || "").replace(/\r\n/g, "\n").trim();
      if (!phone) return json({ error: "El número no es válido. Ponlo con prefijo (+34…)." }, 400);
      if (!text) return json({ error: "Escribe un mensaje." }, 400);
      const { data: acc } = body?.account_id
        ? await admin.from("whatsapp_accounts").select("id, unipile_account_id, status").eq("id", String(body.account_id)).eq("user_id", user.id).maybeSingle()
        : await admin.from("whatsapp_accounts").select("id, unipile_account_id, status").eq("user_id", user.id).eq("status", "ok").order("created_at").limit(1).maybeSingle();
      if (!acc || (acc as any).status !== "ok") return json({ error: "No tienes un WhatsApp conectado." }, 400);
      try {
        const r = await sendWa(cfg, (acc as any).unipile_account_id, { phone, text });
        const ref = await storeWaMessage(admin, user.id, (acc as any).id, r.chatId,
          { id: r.messageId || `local-${crypto.randomUUID()}`, is_sender: true, text, timestamp: new Date().toISOString() },
          { is_group: false, provider_id: r.providerId, phone });
        return json({ ok: true, chat_ref: ref });
      } catch (e) {
        const k = e instanceof WaSendError ? e.kind : "retry";
        return json({ error: k === "no_whatsapp" ? "Ese número no tiene WhatsApp." : `WhatsApp no ha aceptado el mensaje: ${(e as Error).message}` }, k === "no_whatsapp" ? 400 : 502);
      }
    }

    // "Enviar ahora": el siguiente paso de un contacto, ya (fuera de horario; los topes del día cuentan).
    if (action === "send_now") {
      const { data: lead } = await admin.from("whatsapp_leads").select("id, campaign_id, status").eq("id", String(body?.lead_id || "")).eq("user_id", user.id).maybeSingle();
      if (!lead) return json({ error: "Contacto no encontrado." }, 404);
      if (!["pending", "active"].includes((lead as any).status)) return json({ ok: false, message: "Este contacto ya no tiene nada pendiente." });
      const { data: steps } = await admin.from("whatsapp_steps").select("kind, body, subject, delay_days").eq("campaign_id", (lead as any).campaign_id).order("step_order");
      const problem = waSequenceProblem((steps || []) as never);
      if (problem) return json({ ok: false, message: `Revisa la secuencia: ${problem}` });
      return json(sendNowMessage(await runEngineFor("whatsapp-engine", (lead as any).id)));
    }

    if (action === "lead_lists") {
      const { data, error } = await admin.rpc("whatsapp_lead_lists", { p_user: user.id });
      if (error) return json({ error: error.message }, 500);
      return json({ lists: data || [] });
    }

    if (action === "add_leads") {
      const campaignId = String(body?.campaign_id || "");
      const { data: camp } = await admin.from("whatsapp_campaigns").select("id").eq("id", campaignId).eq("user_id", user.id).maybeSingle();
      if (!camp) return json({ error: "Campaña no encontrada." }, 404);

      type Row = { phone: string; first_name?: string; last_name?: string; full_name?: string; company_name?: string; title?: string; email?: string; lead_id?: string };
      let rows: Row[] = [];
      if (body?.list_id) {
        const { data: leads } = await admin.from("leads").select("id, email, custom_fields").eq("user_id", user.id).eq("list_id", String(body.list_id)).limit(MAX_ROWS);
        rows = ((leads || []) as { id: string; email: string | null; custom_fields: Record<string, string> }[]).map((l) => {
          const f = l.custom_fields || {};
          return {
            phone: f.mobile_number || f.valid_mobile_number || f.mobile_phone || f.phone || f.telefono || f.movil || f.whatsapp || "",
            email: l.email || f.email || undefined, first_name: f.first_name, last_name: f.last_name, full_name: f.full_name,
            company_name: f.company_name || f.organization_name, title: f.title, lead_id: l.id,
          };
        });
      } else if (Array.isArray(body?.rows)) {
        rows = (body.rows as Row[]).slice(0, MAX_ROWS);
      }
      const clip = (v: unknown, n: number) => { const s = String(v ?? "").replace(/\s+/g, " ").trim(); return s ? s.slice(0, n) : null; };
      let invalid = 0, landline = 0;
      const byPhone = new Map<string, Record<string, unknown>>();
      for (const r of rows) {
        const phone = normalizePhone(r?.phone);
        if (!phone) { invalid++; continue; }
        if (!looksMobile(phone)) { landline++; continue; }
        if (byPhone.has(phone)) continue;
        const full = clip(r.full_name, 160) || "";
        const first = cleanFirstName(r.first_name) || cleanFirstName(full.split(" ")[0]);
        const last = clip(r.last_name, 80) || (full && !r.first_name ? clip(full.split(" ").slice(1).join(" "), 80) : null);
        byPhone.set(phone, {
          user_id: user.id, campaign_id: campaignId, phone,
          first_name: first || null, last_name: last, company_name: clip(cleanCompanyName(r.company_name), 160), title: clip(r.title, 200),
          email: cleanEmail(r.email),
          lead_id: typeof r.lead_id === "string" && /^[0-9a-f-]{36}$/.test(r.lead_id) ? r.lead_id : null,
        });
      }
      // Nadie recibe la misma campaña dos veces: quien ya está en otra campaña de WhatsApp tuya no se repite.
      const phones = [...byPhone.keys()];
      const elsewhere = new Set<string>();
      for (let i = 0; i < phones.length; i += 500) {
        const { data: other } = await admin.from("whatsapp_leads").select("phone").eq("user_id", user.id).in("phone", phones.slice(i, i + 500)).neq("campaign_id", campaignId);
        for (const o of (other || []) as { phone: string }[]) elsewhere.add(o.phone);
      }
      const toInsert = [...byPhone.values()].filter((r) => !elsewhere.has(r.phone as string));
      let added = 0;
      for (let i = 0; i < toInsert.length; i += 500) {
        const { data: ins, error } = await admin.from("whatsapp_leads")
          .upsert(toInsert.slice(i, i + 500), { onConflict: "campaign_id,phone", ignoreDuplicates: true }).select("id");
        if (error) return json({ error: error.message }, 500);
        added += (ins || []).length;
      }
      return json({ received: rows.length, added, invalid, landline, duplicates: toInsert.length - added, in_other_campaigns: elsewhere.size });
    }

    return json({ error: "Acción no válida" }, 400);
  } catch (e) {
    return json({ error: unipileErrorText(e) }, e instanceof UnipileError && e.status >= 400 && e.status < 500 ? 400 : 500);
  }
});
