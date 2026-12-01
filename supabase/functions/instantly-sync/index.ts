// Alta en Instantly de los buzones conectados que falten (01-12-2026). La ejecuta el cron cada 10 min
// (para recoger las importaciones en lote y reintentar los que fallaron por red) y también se puede
// disparar a mano desde verify-email-connection para un buzón recién conectado.
//
// Autorización: sólo el cron (secreto compartido) o el service_role. No hay interfaz ni acción de usuario.
import { createClient, syncAccountToInstantly, INSTANTLY_ACCOUNT_COLS, INSTANTLY_TAG, type InstantlyAccountRow } from "../_shared/instantly.ts";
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
  // Un buzón suelto (lo llama verify-email-connection al conectar) o la cola de pendientes. De momento
  // SÓLO los que llevan la etiqueta de prueba (arranque controlado); un buzón suelto por id ya viene filtrado.
  let q = admin.from("email_accounts").select(INSTANTLY_ACCOUNT_COLS).eq("status", "connected").is("instantly_synced_at", null).contains("tags", [INSTANTLY_TAG]);
  if (body?.account_id) q = admin.from("email_accounts").select(INSTANTLY_ACCOUNT_COLS).eq("id", body.account_id);
  const { data: accounts, error } = await q.limit(body?.account_id ? 1 : limit);
  if (error) return new Response(JSON.stringify({ error: error.message }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });

  const rows = (accounts || []) as InstantlyAccountRow[];

  // El alta en Instantly va una a una y tarda, más de lo que el cron espera por la respuesta. Así que
  // se responde al instante y el lote se procesa EN SEGUNDO PLANO (EdgeRuntime.waitUntil): el isolate
  // sigue vivo tras la respuesta hasta terminar. Cada buzón queda anotado en email_accounts, que es de
  // donde se lee el resultado; el cron vuelve en 10 min a por el siguiente lote.
  const work = (async () => {
    for (const acc of rows) {
      const r = await syncAccountToInstantly(admin, acc);
      await new Promise((res) => setTimeout(res, 800)); // respiro para no pasarse del límite de Instantly
      if (r.noSlots) break; // sin plazas: el resto daría lo mismo
    }
  })();

  const bg = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  if (bg?.waitUntil) bg.waitUntil(work); else await work;

  return new Response(JSON.stringify({ ok: true, queued: rows.length }), {
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});
