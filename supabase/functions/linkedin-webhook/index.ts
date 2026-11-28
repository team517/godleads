// LinkedIn (28-11-2026): avisos de Unipile.
//
// - Conexión de cuenta (notify_url del enlace de conexión, ?auth=<secreto>): la guarda.
// - users / new_relation: alguien aceptó la invitación → "conectado" y sigue su secuencia.
// - messaging / message_received: alguien contestó → "respondió" y su secuencia se para.
// - account_status: la cuenta se desconecta o vuelve → se refleja en la pantalla.
//
// Quién es el usuario lo dice el secreto (cabecera Unipile-Auth o ?auth=), que se genera por
// usuario al guardar la clave. Siempre contesta 200 rápido: Unipile reintenta cinco veces.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { ACCOUNT_STATUS, markAccepted, markReplied, upsertAccount } from "../_shared/linkedin-db.ts";

// Lo que se mete en un filtro .or(): sólo letras, números, guiones y guiones bajos.
const safeId = (v: unknown) => { const s = String(v || "").trim(); return /^[\p{L}\p{N}_-]{1,200}$/u.test(s) ? s : ""; };

const ok = (o: unknown = { ok: true }) => new Response(JSON.stringify(o), { headers: { "Content-Type": "application/json" } });

serve(async (req) => {
  if (req.method !== "POST") return ok({ ok: false });
  const url = new URL(req.url);
  const secret = (req.headers.get("Unipile-Auth") || url.searchParams.get("auth") || "").trim();
  if (secret.length < 20) return new Response("Unauthorized", { status: 401 });

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: settings } = await admin.from("linkedin_settings").select("user_id, dsn, api_key").eq("webhook_secret", secret).maybeSingle();
  if (!settings) return new Response("Unauthorized", { status: 401 });
  const userId = (settings as { user_id: string }).user_id;
  const cfg = { dsn: (settings as { dsn: string }).dsn, apiKey: (settings as { api_key: string }).api_key };
  const body = await req.json().catch(() => ({} as Record<string, any>));

  try {
    // 1) Conexión desde el enlace (notify_url).
    if (url.searchParams.get("auth") && body?.account_id && /CREATION_SUCCESS|RECONNECTED/i.test(String(body?.status || ""))) {
      await upsertAccount(admin, cfg, userId, String(body.account_id));
      return ok();
    }

    const unipileAccountId = String(body?.account_id || body?.AccountStatus?.account_id || "");
    const { data: account } = unipileAccountId
      ? await admin.from("linkedin_accounts").select("id, own_provider_id").eq("user_id", userId).eq("unipile_account_id", unipileAccountId).maybeSingle()
      : { data: null };

    // 2) Estado de la cuenta.
    const statusMsg = String(body?.AccountStatus?.message || body?.message_status || (body?.event && !body?.message ? body.event : "") || "").toUpperCase();
    if (account && ACCOUNT_STATUS[statusMsg] && !body?.chat_id) {
      await admin.from("linkedin_accounts").update({ status: ACCOUNT_STATUS[statusMsg], updated_at: new Date().toISOString() }).eq("id", (account as { id: string }).id);
      return ok();
    }

    const campaignsOf = async () => {
      if (!account) return [] as string[];
      const { data } = await admin.from("linkedin_campaigns").select("id").eq("user_id", userId).eq("account_id", (account as { id: string }).id);
      return ((data || []) as { id: string }[]).map((c) => c.id);
    };

    // 3) Invitación aceptada.
    if (body?.event === "new_relation") {
      const pid = safeId(body?.user_provider_id);
      const pub = safeId(String(body?.user_public_identifier || "").toLowerCase());
      const ids = await campaignsOf();
      if (!ids.length || (!pid && !pub)) return ok();
      let q = admin.from("linkedin_leads").select("id, user_id, campaign_id, current_step, status").in("campaign_id", ids).in("status", ["invited", "pending", "active"]);
      q = pid && pub ? q.or(`provider_id.eq.${pid},public_identifier.eq.${pub}`) : pid ? q.eq("provider_id", pid) : q.eq("public_identifier", pub);
      const { data: leads } = await q;
      for (const l of (leads || []) as any[]) {
        if (pid) await admin.from("linkedin_leads").update({ provider_id: pid }).eq("id", l.id).is("provider_id", null);
        await markAccepted(admin, l);
      }
      return ok();
    }

    // 4) Mensaje recibido.
    if (body?.event === "message_received" || (body?.chat_id && body?.sender)) {
      const sender = safeId(body?.sender?.attendee_provider_id);
      const own = String(body?.account_info?.user_id || (account as { own_provider_id?: string } | null)?.own_provider_id || "");
      if (!sender || sender === own) return ok();   // es un mensaje nuestro
      const ids = await campaignsOf();
      if (!ids.length) return ok();
      const chatId = safeId(body?.chat_id);
      const { data: leads } = await admin.from("linkedin_leads").select("id, user_id, campaign_id, current_step, status")
        .in("campaign_id", ids).or(chatId ? `provider_id.eq.${sender},chat_id.eq.${chatId}` : `provider_id.eq.${sender}`);
      const at = body?.timestamp && !Number.isNaN(Date.parse(body.timestamp)) ? new Date(body.timestamp) : new Date();
      for (const l of (leads || []) as any[]) {
        if (["invited", "pending", "active"].includes(l.status)) await markAccepted(admin, l, at);
        await markReplied(admin, l, typeof body?.message === "string" ? body.message : null, body?.message_id ? String(body.message_id) : null, at);
        if (chatId) await admin.from("linkedin_leads").update({ chat_id: chatId }).eq("id", l.id).is("chat_id", null);
      }
      return ok();
    }
  } catch (e) {
    console.error("linkedin-webhook:", (e as Error).message);
  }
  return ok();
});
