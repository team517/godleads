// Mensajes programados en los chats de WhatsApp y LinkedIn (30-11-2026). El cron la ejecuta cada minuto:
// coge los que ya tocan (chat_scheduled_messages), los envía desde la cuenta de esa conversación y los
// deja guardados en su chat de la Unibox, como si se hubieran enviado a mano.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.2";
import { cronOrServiceAuthorised, unauthorized } from "../_shared/cron-auth.ts";
import { loadPlatform, storeMessage } from "../_shared/linkedin-db.ts";
import { unipile, unipileErrorText } from "../_shared/unipile.ts";
import { sendWa, storeWaMessage } from "../_shared/whatsapp-db.ts";
import { WHATSAPP_ENABLED, WHATSAPP_OFF_MESSAGE } from "../_shared/whatsapp.ts";

const corsHeaders = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

// deno-lint-ignore no-explicit-any
type Any = any;

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const body = await req.json().catch(() => ({}));
  if (!cronOrServiceAuthorised(req, body)) return unauthorized(corsHeaders);
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  // Los que se quedaron "enviando" más de 10 min (la función se cortó): otra vez a la cola.
  await admin.from("chat_scheduled_messages").update({ status: "pending" }).eq("status", "sending").lt("send_at", new Date(Date.now() - 10 * 60_000).toISOString());

  const { data: due } = await admin.from("chat_scheduled_messages").select("id").eq("status", "pending").lte("send_at", new Date().toISOString()).order("send_at").limit(20);
  const ids = ((due || []) as { id: string }[]).map((d) => d.id);
  if (!ids.length) return json({ sent: 0 });
  // Se reservan (sólo los que siguen pendientes: nadie los envía dos veces).
  const { data: claimed } = await admin.from("chat_scheduled_messages").update({ status: "sending" }).in("id", ids).eq("status", "pending").select("*");
  const platform = await loadPlatform(admin);
  const cfg = platform ? { apiKey: platform.api_key } : null;

  let sent = 0, failed = 0;
  for (const m of (claimed || []) as Any[]) {
    const fail = async (error: string) => { failed++; await admin.from("chat_scheduled_messages").update({ status: "failed", error: error.slice(0, 300) }).eq("id", m.id); };
    try {
      if (!cfg) { await fail("La conexión con Unipile no está configurada."); continue; }
      if (m.channel === "whatsapp") {
        if (!WHATSAPP_ENABLED) { await fail(WHATSAPP_OFF_MESSAGE); continue; }
        const { data: chat } = await admin.from("whatsapp_chats").select("id, user_id, account_id, chat_id").eq("id", m.chat_ref).maybeSingle();
        if (!chat || (chat as Any).user_id !== m.user_id) { await fail("Conversación no encontrada."); continue; }
        const { data: acc } = await admin.from("whatsapp_accounts").select("unipile_account_id, status").eq("id", (chat as Any).account_id).maybeSingle();
        if (!acc || (acc as Any).status !== "ok") { await fail("El WhatsApp de esta conversación no está conectado."); continue; }
        const r = await sendWa(cfg, (acc as Any).unipile_account_id, { chatId: (chat as Any).chat_id, text: m.text });
        await storeWaMessage(admin, m.user_id, (chat as Any).account_id, (chat as Any).chat_id, { id: r.messageId || `sched-${m.id}`, is_sender: true, text: m.text, timestamp: new Date().toISOString() });
      } else {
        const { data: chat } = await admin.from("linkedin_chats").select("id, user_id, account_id, chat_id").eq("id", m.chat_ref).maybeSingle();
        if (!chat || (chat as Any).user_id !== m.user_id) { await fail("Conversación no encontrada."); continue; }
        const { data: acc } = await admin.from("linkedin_accounts").select("unipile_account_id, status").eq("id", (chat as Any).account_id).maybeSingle();
        if (!acc || (acc as Any).status !== "ok") { await fail("La cuenta de LinkedIn de esta conversación no está conectada."); continue; }
        const r = await unipile<{ message_id?: string }>(cfg, "POST", `/${encodeURIComponent((acc as Any).unipile_account_id)}/chats/${encodeURIComponent((chat as Any).chat_id)}/messages/send`, { json: { text: m.text } });
        await storeMessage(admin, m.user_id, (chat as Any).account_id, (chat as Any).chat_id, { id: r?.message_id || `sched-${m.id}`, is_sender: true, text: m.text, timestamp: new Date().toISOString() });
      }
      await admin.from("chat_scheduled_messages").update({ status: "sent", sent_at: new Date().toISOString(), error: null }).eq("id", m.id);
      sent++;
    } catch (e) {
      await fail(unipileErrorText(e));
    }
  }
  return json({ sent, failed });
});
