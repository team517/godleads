// Alta en Instantly de los buzones conectados que falten (01-12-2026). La ejecuta el cron cada 10 min
// (para recoger las importaciones en lote y reintentar los que fallaron por red) y también se puede
// disparar a mano desde verify-email-connection para un buzón recién conectado.
//
// Autorización: sólo el cron (secreto compartido) o el service_role. No hay interfaz ni acción de usuario.
import { createClient, syncAccountToInstantly, INSTANTLY_ACCOUNT_COLS, type InstantlyAccountRow } from "../_shared/instantly.ts";
import { cronOrServiceAuthorised, unauthorized } from "../_shared/cron-auth.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const body = await req.json().catch(() => ({}));
  if (!cronOrServiceAuthorised(req, body)) return unauthorized(corsHeaders);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  // Cuántos por pasada: Instantly limita el ritmo, así que se van de 25 en 25 (el cron vuelve en 10 min).
  const limit = Math.max(1, Math.min(100, Number(body?.limit) || 25));
  // Un buzón suelto (lo llama verify-email-connection al conectar) o la cola de pendientes.
  let q = admin.from("email_accounts").select(INSTANTLY_ACCOUNT_COLS).eq("status", "connected").is("instantly_synced_at", null);
  if (body?.account_id) q = admin.from("email_accounts").select(INSTANTLY_ACCOUNT_COLS).eq("id", body.account_id);
  const { data: accounts, error } = await q.limit(body?.account_id ? 1 : limit);
  if (error) return new Response(JSON.stringify({ error: error.message }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });

  let created = 0, existed = 0, failed = 0, noSlots = 0;
  const errors: string[] = [];
  for (const acc of (accounts || []) as InstantlyAccountRow[]) {
    const r = await syncAccountToInstantly(admin, acc);
    if (r.ok && r.created) created++;
    else if (r.ok && r.exists) existed++;
    else { failed++; if (r.noSlots) noSlots++; if (r.error && errors.length < 10) errors.push(`${r.email}: ${r.error}`); }
    // Respiro entre altas para no pasarse del límite de Instantly.
    await new Promise((res) => setTimeout(res, 400));
    // En cuanto Instantly dice que no hay plazas, no se sigue intentando (todas darían lo mismo).
    if (r.noSlots) break;
  }

  return new Response(JSON.stringify({ ok: true, processed: (accounts || []).length, created, existed, failed, noSlots, errors }), {
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});
