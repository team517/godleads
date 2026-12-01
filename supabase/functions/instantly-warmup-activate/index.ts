// Activar el calentamiento de uno o varios buzones (01-12-2026). Lo llama el fueguito al pulsarlo (y el
// botón "Activar calentamiento" en lote). Da de alta el buzón en la cuenta de Instantly con las MISMAS
// credenciales con las que se conectó y le enciende el warm-up. Lo puede usar el dueño o un cliente: cada
// uno solo sobre SUS buzones (se comprueba user_id). Nada de esto se ve como "Instantly" en la interfaz.
import { createClient, syncAccountToInstantly, INSTANTLY_ACCOUNT_COLS, type InstantlyAccountRow } from "../_shared/instantly.ts";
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

  // Deja constancia del "quiero activar" SOLO en los buzones de quien lo pide y que aún no estén dentro.
  // Con eso, aunque el alta falle por un 500 pasajero, el cron instantly-sync los reintenta luego.
  const now = new Date().toISOString();
  const { data: marcados } = await admin.from("email_accounts")
    .update({ instantly_requested_at: now })
    .in("id", ids.slice(0, 2000)).eq("user_id", user.id).is("instantly_synced_at", null)
    .select(INSTANTLY_ACCOUNT_COLS);
  const pendientes = (marcados || []) as InstantlyAccountRow[];

  // Uno solo (el caso del fueguito): se intenta al momento y se devuelve si quedó activo o en camino.
  if (ids.length === 1) {
    if (!pendientes.length) {
      // O no es suyo, o ya estaba activo: se mira cuál de las dos.
      const { data: acc } = await admin.from("email_accounts").select("instantly_synced_at").eq("id", ids[0]).eq("user_id", user.id).maybeSingle();
      if (!acc) return json({ error: "Cuenta no encontrada" }, 404);
      return json({ ok: true, active: !!acc.instantly_synced_at, already: true });
    }
    const r = await syncAccountToInstantly(admin, pendientes[0]);
    return json({ ok: true, active: r.ok, pending: !r.ok, noSlots: r.noSlots, error: r.ok ? null : r.error });
  }

  // Varias (botón "Activar en los seleccionados"): se marcan todas y se van activando en segundo plano;
  // el cron remata las que falten. Se responde al momento con cuántas se han puesto en cola.
  const work = (async () => {
    for (const acc of pendientes) {
      const r = await syncAccountToInstantly(admin, acc);
      await new Promise((res) => setTimeout(res, 800));
      if (r.noSlots) break;
    }
  })();
  const bg = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  if (bg?.waitUntil) bg.waitUntil(work); else await work;

  return json({ ok: true, queued: pendientes.length });
});
