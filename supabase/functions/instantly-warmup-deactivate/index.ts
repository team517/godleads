// Desconectar el calentamiento de uno o varios buzones (01-12-2026). Lo llama el botón "Desconectar" del
// panel del fueguito. Apaga el warm-up, saca el buzón de Instantly (libera la plaza) y deja el fueguito
// apagado. El dueño o un cliente, solo sobre SUS buzones.
import { createClient, deactivateAccountInstantly } from "../_shared/instantly.ts";
import { userFromRequest } from "../_shared/cron-auth.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

  const user = await userFromRequest(req);
  if (!user) return json({ error: "Unauthorized" }, 401);

  const body = await req.json().catch(() => ({}));
  const ids: string[] = Array.isArray(body?.account_ids) ? body.account_ids.filter(Boolean)
    : body?.account_id ? [body.account_id] : [];
  if (!ids.length) return json({ error: "Sin cuentas" }, 400);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: accs } = await admin.from("email_accounts").select("id, email").in("id", ids.slice(0, 2000)).eq("user_id", user.id);
  const rows = (accs || []) as { id: string; email: string }[];
  if (!rows.length) return json({ error: "Cuenta no encontrada" }, 404);

  // Uno solo (botón del panel): se hace al momento y se devuelve el resultado.
  if (rows.length === 1) {
    const r = await deactivateAccountInstantly(admin, rows[0]);
    return json({ ok: r.ok, error: r.error });
  }

  // Varios: en segundo plano con goteo suave; se responde al instante.
  const work = (async () => {
    for (const acc of rows) { await deactivateAccountInstantly(admin, acc); await new Promise((res) => setTimeout(res, 1500)); }
  })();
  const bg = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  if (bg?.waitUntil) bg.waitUntil(work); else await work;
  return json({ ok: true, queued: rows.length });
});
