// Estado de las cuentas de LinkedIn y WhatsApp (30-11-2026). El cron la ejecuta cada 30 min: pregunta
// a Unipile cómo está cada cuenta y lo refleja aquí, por si un aviso (account.status.*) no llegó. Así
// la pantalla dice "hay que reconectarla" en cuanto se cae, y los motores no intentan enviar con ella.
// Sólo lee GET /accounts/{id} (no toca LinkedIn ni WhatsApp).
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.2";
import { cronOrServiceAuthorised, unauthorized } from "../_shared/cron-auth.ts";
import { ACCOUNT_STATUS, loadPlatform } from "../_shared/linkedin-db.ts";
import { unipile, UnipileError } from "../_shared/unipile.ts";
import { WHATSAPP_ENABLED } from "../_shared/whatsapp.ts";

const corsHeaders = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
// deno-lint-ignore no-explicit-any
type Any = any;

const REASON: Record<string, Record<string, string>> = {
  linkedin: { credentials: "La cuenta de LinkedIn se ha desconectado. Reconéctala.", error: "LinkedIn no responde ahora mismo: Unipile lo reintenta solo." },
  whatsapp: { credentials: "El WhatsApp se ha desconectado. Vuelve a escanear el QR.", error: "WhatsApp no responde ahora mismo: Unipile lo reintenta solo." },
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const body = await req.json().catch(() => ({}));
  if (!cronOrServiceAuthorised(req, body)) return unauthorized(corsHeaders);
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const platform = await loadPlatform(admin);
  if (!platform) return json({ checked: 0, reason: "sin clave" });
  const cfg = { apiKey: platform.api_key };

  const changes: string[] = [];
  // WhatsApp quitado (05-12-2026): solo LinkedIn.
  const canales = [["linkedin", "linkedin_accounts", "linkedin_campaigns"], ["whatsapp", "whatsapp_accounts", "whatsapp_campaigns"]] as const;
  for (const [channel, table, campaigns] of canales.filter(([c]) => c !== "whatsapp" || WHATSAPP_ENABLED)) {
    const { data: rows } = await admin.from(table).select("id, unipile_account_id, status").neq("status", "deleted");
    for (const row of (rows || []) as Any[]) {
      let next: string;
      try {
        const a = await unipile<Any>(cfg, "GET", `/accounts/${encodeURIComponent(row.unipile_account_id)}`);
        next = a?.is_locked ? "error" : (ACCOUNT_STATUS[String(a?.status || "").toLowerCase()] || "error");
      } catch (e) {
        if (e instanceof UnipileError && e.status === 404) next = "deleted";
        else continue;   // Unipile no contesta: no se cambia nada
      }
      if (next === row.status) continue;
      const patch: Record<string, unknown> = { status: next, updated_at: new Date().toISOString() };
      if (next === "ok") {
        patch.pause_reason = null;
        if (channel === "whatsapp") patch.connected_at = new Date().toISOString();   // vuelve: 24 h de espera
      } else if (REASON[channel][next]) patch.pause_reason = REASON[channel][next];
      await admin.from(table).update(patch).eq("id", row.id);
      // Quitada en Unipile: sus campañas activas se pausan (no hay con qué enviar).
      if (next === "deleted") await admin.from(campaigns).update({ status: "paused", updated_at: new Date().toISOString() }).eq("account_id", row.id).eq("status", "active");
      changes.push(`${channel}:${row.status}→${next}`);
    }
  }
  return json({ changes });
});
