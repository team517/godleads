// LinkedIn (28-11-2026): avisos de Unipile V2 (https://developer.unipile.com/v2.0, webhooks).
//
// Un solo endpoint para toda la plataforma. Unipile firma cada aviso con su secreto:
// cabecera `unipile-signature: t=…,v0=HMAC-SHA256(secreto, "t.cuerpo")`. Sin firma válida no se hace
// nada. Cada aviso va al dueño de la cuenta; en account.add, el vale (state) dice quién la conectó.
//
//   account.add                              → liga la cuenta a quien pulsó "Conectar" (vale/state)
//   account.reconnect                        → la vuelve a dejar conectada
//   account.status.* / account.remove        → refleja su estado en la pantalla
//   relation.new                             → alguien aceptó la invitación: sigue su secuencia
//   message.new                              → se guarda en la Unibox de LinkedIn; si es suyo y es
//                                              de una campaña, su secuencia se para
//
// Contesta 200 rápido (Unipile reintenta a los 2 y a los 12 s).
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.2";
import { ACCOUNT_STATUS, attendeeFromSender, claimAccount, findLinkRequest, loadPlatform, markAccepted, markReplied, saveAccount, storeChat, storeMessage } from "../_shared/linkedin-db.ts";
import { unipile, verifyUnipileSignature, type UnipileConfig } from "../_shared/unipile.ts";
import { dropIfMovedWa, isUnlinkedStatus, runLater } from "../_shared/channel-cleanup.ts";
import { shouldRestartWarmup } from "../_shared/whatsapp.ts";

/** Unipile da «disconnected» unos segundos al conectar y en cortes que se arreglan solos (05-12-2026):
 *  antes de dar la cuenta por desconectada se espera un poco y se pregunta otra vez. */
async function stillDisconnected(cfg: UnipileConfig, accId: string): Promise<boolean> {
  await new Promise((r) => setTimeout(r, 8_000));
  // Solo cuenta un «disconnected» confirmado: un 404 es que ya se cambió por otra conexión (lo
  // atiende account.remove / el reclamo) y un fallo de red no dice nada.
  try { return isUnlinkedStatus((await unipile<AnyObj>(cfg, "GET", `/accounts/${encodeURIComponent(accId)}`, { timeoutMs: 8_000 }))?.status); }
  catch { return false; }
}
/** Trabajo que sigue después de contestar 200 (Unipile reintenta si tardamos). */
const later = runLater;
import { normalizePhone, phoneFromWaId, WHATSAPP_ENABLED } from "../_shared/whatsapp.ts";
import { claimWaAccount, findWaLinkRequest, markWaReplied, saveWaAccount, storeWaChat, storeWaMessage, WA_ACCOUNT_STATUS } from "../_shared/whatsapp-db.ts";

// deno-lint-ignore no-explicit-any
type AnyObj = any;

/** Avisos de una cuenta de WhatsApp (30-11-2026): Unibox de WhatsApp y respuestas que paran secuencias
 *  (de campañas de WhatsApp y del paso WhatsApp de las de LinkedIn). */
async function handleWhatsApp(admin: AnyObj, cfg: UnipileConfig, type: string, p: AnyObj, accId: string, wa: { id: string; user_id: string; own_provider_id: string | null }) {
  const userId = wa.user_id;
  if (type === "account.reconnect") { await saveWaAccount(admin, cfg, userId, p?.account?.provider ? p.account : await unipile<AnyObj>(cfg, "GET", `/accounts/${encodeURIComponent(accId)}`)); return; }
  if (type === "account.remove") {
    await admin.from("whatsapp_accounts").update({ status: "deleted", updated_at: new Date().toISOString() }).eq("id", wa.id);
    await admin.from("whatsapp_campaigns").update({ status: "paused", updated_at: new Date().toISOString() }).eq("account_id", wa.id).eq("status", "active");
    return;
  }
  if (type.startsWith("account.status.")) {
    const st = WA_ACCOUNT_STATUS[type.slice("account.status.".length)];
    const apply = async () => {
      if (!st) return;
      const patch: Record<string, unknown> = {
        status: st, updated_at: new Date().toISOString(),
        ...(st === "credentials" ? { pause_reason: "El WhatsApp se ha desconectado. Vuelve a escanear el QR." } : st === "ok" ? { pause_reason: null } : {}),
      };
      if (st === "ok") {
        const { data: prev } = await admin.from("whatsapp_accounts").select("status, connected_at, disconnected_at, updated_at").eq("id", wa.id).maybeSingle();
        if (shouldRestartWarmup(prev)) patch.connected_at = new Date().toISOString();
      }
      // Solo si la ficha sigue en esta conexión (al reconectar se cambia a otra y el aviso viejo no cuenta).
      await admin.from("whatsapp_accounts").update(patch).eq("id", wa.id).eq("unipile_account_id", accId);
    };
    // «Desconectado»: se confirma unos segundos después (a menudo vuelve sola).
    // Si su número ya funciona en otra cuenta de Funnyleads (se escaneó allí), se retira en vez de
    // quedarse «desconectada» para siempre.
    if (st === "credentials") later(async () => {
      if (!(await stillDisconnected(cfg, accId))) return;
      await apply();
      const { data: row } = await admin.from("whatsapp_accounts").select("id, unipile_account_id, phone").eq("id", wa.id).maybeSingle();
      if (row) await dropIfMovedWa(admin, cfg, row);
    });
    else await apply();
    return;
  }
  if (type !== "message.new" || p?.is_event || !p?.chat_id) return;
  const chatId = String(p.chat_id);
  const own = !!p?.is_sender || (!!p?.sender_id && p.sender_id === wa.own_provider_id);
  const group = /@g\.us$/.test(chatId);
  const s = p?.sender || {};
  const phone = normalizePhone(s.public_identifier) || phoneFromWaId(s.id || p?.sender_id);
  const attendee = group ? { is_group: true } : own ? {} : { is_group: false, provider_id: s.id || p?.sender_id || null, name: s.display_name || null, phone };
  const ref = await storeWaMessage(admin, userId, wa.id, chatId, p, attendee);
  if (ref && own) {
    const { data: ch } = await admin.from("whatsapp_chats").select("attendee_name").eq("id", ref).maybeSingle();
    if (!(ch as { attendee_name?: string } | null)?.attendee_name) {
      try { await storeWaChat(admin, userId, wa.id, await unipile<AnyObj>(cfg, "GET", `/${encodeURIComponent(accId)}/chats/${encodeURIComponent(chatId)}`)); } catch { /* se completa al abrirla */ }
    }
  }
  if (own || group) return;
  const at = p?.timestamp && !Number.isNaN(Date.parse(p.timestamp)) ? new Date(p.timestamp) : new Date();
  const text = typeof p?.text === "string" ? p.text : null;
  const msgId = p?.id ? String(p.id) : null;
  // Campañas de WhatsApp: por conversación o por número.
  const ors = [`chat_id.eq."${chatId.replace(/[^\w@.-]/g, "")}"`];
  if (phone) ors.push(`phone.eq.${phone}`);
  const { data: leads } = await admin.from("whatsapp_leads").select("id, user_id, campaign_id, status").eq("user_id", userId)
    .in("status", ["pending", "active", "finished"]).or(ors.join(","));
  for (const l of (leads || []) as AnyObj[]) await markWaReplied(admin, l, text, msgId, at);
  // Paso WhatsApp de campañas de LinkedIn.
  const liOrs = [`wa_chat_id.eq."${chatId.replace(/[^\w@.-]/g, "")}"`];
  if (phone) liOrs.push(`phone.eq.${phone}`);
  const { data: liLeads } = await admin.from("linkedin_leads").select("id, user_id, campaign_id, current_step, status").eq("user_id", userId)
    .in("status", ["pending", "active", "invited", "connected", "finished"]).or(liOrs.join(","));
  for (const l of (liLeads || []) as AnyObj[]) {
    // Sólo si ya le escribimos por WhatsApp desde esa campaña (si no, es otra conversación suya).
    const { count } = await admin.from("linkedin_activity").select("id", { count: "exact", head: true }).eq("lead_id", l.id).eq("kind", "whatsapp").eq("ok", true);
    if (count) await markReplied(admin, l, `[WhatsApp] ${text || ""}`.trim(), msgId ? `wa:${msgId}` : null, at);
  }
}

const ok = () => new Response(JSON.stringify({ ok: true }), { headers: { "Content-Type": "application/json" } });
const deny = () => new Response("Unauthorized", { status: 401 });
// Lo que se mete en un filtro .or(): sólo letras, números, guiones y guiones bajos.
const safeId = (v: unknown) => { const s = String(v || "").trim(); return /^[\p{L}\p{N}_-]{1,200}$/u.test(s) ? s : ""; };

serve(async (req) => {
  if (req.method !== "POST") return ok();
  const raw = await req.text();
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const platform = await loadPlatform(admin);
  if (!platform?.webhook_secret) return deny();
  if (!(await verifyUnipileSignature(platform.webhook_secret, req.headers.get("unipile-signature"), raw))) return deny();
  const cfg = { apiKey: platform.api_key };

  let ev: Record<string, any> = {};
  try { ev = JSON.parse(raw); } catch { return ok(); }
  const type = String(ev?.type || "");
  const p = ev?.payload || {};
  const accId = String(ev?.account_id || p?.account?.id || "");

  try {
    // Cuenta conectada desde "Conectar LinkedIn": el vale (state) dice de quién es.
    if (type === "account.add") {
      let reqRow = await findLinkRequest(admin, String(p?.state || ""));
      // WhatsApp quitado (05-12-2026): ya no se ligan cuentas de WhatsApp.
      let waReq = reqRow || !WHATSAPP_ENABLED ? null : await findWaLinkRequest(admin, String(p?.state || ""));
      // Conexión propia (02-12-2026): sin vale, pero el intento quedó apuntado con su id (intent_id).
      if (!reqRow && !waReq && accId) {
        const since = new Date(Date.now() - 30 * 60_000).toISOString();
        const { data: li } = await admin.from("linkedin_link_requests").select("user_id, reconnect_account_id").eq("intent_id", accId).gte("created_at", since).maybeSingle();
        if (li) reqRow = li as { user_id: string; reconnect_account_id: string | null };
        else if (WHATSAPP_ENABLED) {
          const { data: wr } = await admin.from("whatsapp_link_requests").select("user_id, reconnect_account_id").eq("intent_id", accId).gte("created_at", since).maybeSingle();
          if (wr) waReq = wr as { user_id: string; reconnect_account_id: string | null };
        }
      }
      if (reqRow || waReq) {
        const a = p?.account?.provider ? p.account : await unipile<any>(cfg, "GET", `/accounts/${encodeURIComponent(accId)}`);
        if (reqRow) await claimAccount(admin, cfg, reqRow.user_id, a);
        else await claimWaAccount(admin, cfg, waReq!.user_id, a);
      }
      return ok();
    }

    const { data: account } = accId
      ? await admin.from("linkedin_accounts").select("id, user_id, own_provider_id").eq("unipile_account_id", accId).neq("status", "deleted").maybeSingle()
      : { data: null };
    if (!account) {
      if (!WHATSAPP_ENABLED) return ok();   // WhatsApp quitado (05-12-2026): sus avisos no se guardan
      const { data: wa } = accId
        ? await admin.from("whatsapp_accounts").select("id, user_id, own_provider_id").eq("unipile_account_id", accId).neq("status", "deleted").maybeSingle()
        : { data: null };
      if (wa) await handleWhatsApp(admin, cfg, type, p, accId, wa as { id: string; user_id: string; own_provider_id: string | null });
      return ok();
    }
    const acc = account as { id: string; user_id: string; own_provider_id: string | null };
    const userId = acc.user_id;

    if (type === "account.reconnect") {
      const a = p?.account?.provider ? p.account : await unipile<any>(cfg, "GET", `/accounts/${encodeURIComponent(accId)}`);
      await saveAccount(admin, cfg, userId, a);
      return ok();
    }
    if (type === "account.remove") {
      await admin.from("linkedin_accounts").update({ status: "deleted", updated_at: new Date().toISOString() }).eq("id", acc.id);
      await admin.from("linkedin_campaigns").update({ status: "paused", updated_at: new Date().toISOString() }).eq("account_id", acc.id).eq("status", "active");
      return ok();
    }
    if (type.startsWith("account.status.")) {
      const st = ACCOUNT_STATUS[type.slice("account.status.".length)];
      const apply = async () => {
        if (st) await admin.from("linkedin_accounts").update({
          status: st, updated_at: new Date().toISOString(),
          ...(st === "credentials" ? { pause_reason: "La cuenta de LinkedIn se ha desconectado. Reconéctala." } : st === "ok" ? { pause_reason: null } : {}),
        }).eq("id", acc.id).eq("unipile_account_id", accId);
      };
      if (st === "credentials") later(async () => { if (await stillDisconnected(cfg, accId)) await apply(); });
      else await apply();
      return ok();
    }

    // Unibox de LinkedIn: se guarda TODO mensaje (nuestro o suyo) de las cuentas conectadas.
    if (type === "message.new" && !p?.is_event && p?.chat_id) {
      const own = !!p?.is_sender || (!!p?.sender_id && p.sender_id === acc.own_provider_id);
      const chatRef = await storeMessage(admin, userId, acc.id, String(p.chat_id), p, own ? {} : attendeeFromSender(p?.sender));
      // Conversación que hemos empezado nosotros: falta saber con quién es.
      if (chatRef && own) {
        const { data: ch } = await admin.from("linkedin_chats").select("attendee_name").eq("id", chatRef).maybeSingle();
        if (!(ch as { attendee_name?: string } | null)?.attendee_name) {
          try { await storeChat(admin, userId, acc.id, await unipile<any>(cfg, "GET", `/${encodeURIComponent(accId)}/chats/${encodeURIComponent(String(p.chat_id))}`)); } catch { /* se completa al abrirla */ }
        }
      }
    }

    const { data: camps } = await admin.from("linkedin_campaigns").select("id").eq("user_id", userId).eq("account_id", acc.id);
    const ids = ((camps || []) as { id: string }[]).map((c) => c.id);
    if (!ids.length) return ok();

    // Invitación aceptada (payload: UserRelation con `user`).
    if (type === "relation.new") {
      const pid = safeId(p?.user?.id);
      const pub = safeId(String(p?.user?.public_identifier || "").toLowerCase());
      if (!pid && !pub) return ok();
      let q = admin.from("linkedin_leads").select("id, user_id, campaign_id, current_step, status").in("campaign_id", ids).in("status", ["invited", "pending", "active"]);
      q = pid && pub ? q.or(`provider_id.eq.${pid},public_identifier.eq.${pub}`) : pid ? q.eq("provider_id", pid) : q.eq("public_identifier", pub);
      const { data: leads } = await q;
      for (const l of (leads || []) as any[]) {
        if (pid) await admin.from("linkedin_leads").update({ provider_id: pid }).eq("id", l.id).is("provider_id", null);
        await markAccepted(admin, l);
      }
      return ok();
    }

    // Mensaje nuevo (payload: Message). Los nuestros también llegan: se ignoran.
    if (type === "message.new") {
      if (p?.is_sender || p?.is_event) return ok();
      const sender = safeId(p?.sender_id || p?.sender?.id);
      if (!sender || sender === acc.own_provider_id) return ok();
      const pub = safeId(String(p?.sender?.public_identifier || "").toLowerCase());
      const chatId = String(p?.chat_id || "");
      const ors = [`provider_id.eq.${sender}`];
      if (pub) ors.push(`public_identifier.eq.${pub}`);
      const { data: byPerson } = await admin.from("linkedin_leads").select("id, user_id, campaign_id, current_step, status").in("campaign_id", ids).or(ors.join(","));
      const { data: byChat } = chatId
        ? await admin.from("linkedin_leads").select("id, user_id, campaign_id, current_step, status").in("campaign_id", ids).eq("chat_id", chatId)
        : { data: [] };
      const leads = new Map<string, any>();
      for (const l of [...(byPerson || []), ...(byChat || [])] as any[]) leads.set(l.id, l);
      const at = p?.timestamp && !Number.isNaN(Date.parse(p.timestamp)) ? new Date(p.timestamp) : new Date();
      for (const l of leads.values()) {
        if (["invited", "pending", "active"].includes(l.status)) await markAccepted(admin, l, at);
        await markReplied(admin, l, typeof p?.text === "string" ? p.text : null, p?.id ? String(p.id) : null, at);
        if (chatId) await admin.from("linkedin_leads").update({ chat_id: chatId }).eq("id", l.id).is("chat_id", null);
        await admin.from("linkedin_leads").update({ provider_id: sender }).eq("id", l.id).is("provider_id", null);
      }
      return ok();
    }
  } catch (e) {
    console.error("linkedin-webhook:", (e as Error).message);
  }
  return ok();
});
