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
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { ACCOUNT_STATUS, attendeeFromSender, claimAccount, findLinkRequest, loadPlatform, markAccepted, markReplied, saveAccount, storeChat, storeMessage } from "../_shared/linkedin-db.ts";
import { unipile, verifyUnipileSignature } from "../_shared/unipile.ts";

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
      const reqRow = await findLinkRequest(admin, String(p?.state || ""));
      if (reqRow) {
        const a = p?.account?.provider ? p.account : await unipile<any>(cfg, "GET", `/accounts/${encodeURIComponent(accId)}`);
        await claimAccount(admin, cfg, reqRow.user_id, a);
      }
      return ok();
    }

    const { data: account } = accId
      ? await admin.from("linkedin_accounts").select("id, user_id, own_provider_id").eq("unipile_account_id", accId).neq("status", "deleted").maybeSingle()
      : { data: null };
    if (!account) return ok();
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
      if (st) await admin.from("linkedin_accounts").update({
        status: st, updated_at: new Date().toISOString(),
        ...(st === "credentials" ? { pause_reason: "La cuenta de LinkedIn se ha desconectado. Reconéctala." } : st === "ok" ? { pause_reason: null } : {}),
      }).eq("id", acc.id);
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
