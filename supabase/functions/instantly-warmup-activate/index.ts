// Activar el calentamiento de uno o varios buzones (01-12-2026). Lo llama el fueguito al pulsarlo (y el
// botón "Activar calentamiento" en lote). Da de alta el buzón en la cuenta de Instantly con las MISMAS
// credenciales con las que se conectó y le enciende el warm-up. Lo puede usar el dueño o un cliente: cada
// uno solo sobre SUS buzones (se comprueba user_id). Nada de esto se ve como "Instantly" en la interfaz.
import { createClient, syncAccountToInstantly, recoverAccountInstantly, INSTANTLY_ACCOUNT_COLS, type InstantlyAccountRow } from "../_shared/instantly.ts";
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

  // Reactivar un buzón "Bloqueado"/"En pausa": se quita de Instantly y se vuelve a dar de alta limpio.
  if (body?.recover) {
    const { data: accs } = await admin.from("email_accounts").select(INSTANTLY_ACCOUNT_COLS).in("id", ids.slice(0, 500)).eq("user_id", user.id);
    const rows = (accs || []) as InstantlyAccountRow[];
    if (!rows.length) return json({ error: "Cuenta no encontrada" }, 404);
    if (rows.length === 1) { const r = await recoverAccountInstantly(admin, rows[0]); return json({ ok: true, active: r.ok, pending: !r.ok, error: r.ok ? null : r.error }); }
    const workR = (async () => { for (const acc of rows.slice(0, 8)) { await recoverAccountInstantly(admin, acc); await new Promise((res) => setTimeout(res, 2500)); } })();
    const bgR = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
    if (bgR?.waitUntil) bgR.waitUntil(workR); else await workR;
    return json({ ok: true, queued: rows.length });
  }

  // Deja constancia del "quiero activar" SOLO en los buzones de quien lo pide y que aún no estén dentro.
  // Reinicia el contador de intentos y los pone "para ya": aunque el alta falle por un corte pasajero, el
  // cron instantly-sync los reintenta con espera creciente (sin machacar a IONOS).
  const now = new Date().toISOString();
  const { data: marcados } = await admin.from("email_accounts")
    .update({ instantly_requested_at: now, instantly_attempts: 0, instantly_retry_at: now })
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

  // Varias (botón "Activar en los seleccionados"): quedan todas en cola. Para que se note algo enseguida se
  // activan AQUÍ unas pocas, con goteo suave (un login cada 2,5 s), y el cron remata el resto con calma y con
  // la espera creciente. Así ni IONOS recibe una ráfaga ni el usuario se queda sin ver nada.
  const ahora = pendientes.slice(0, 8);
  const work = (async () => {
    for (const acc of ahora) {
      const r = await syncAccountToInstantly(admin, acc);
      await new Promise((res) => setTimeout(res, 2500));
      if (r.noSlots) break;
    }
  })();
  const bg = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  if (bg?.waitUntil) bg.waitUntil(work); else await work;

  return json({ ok: true, queued: pendientes.length });
});
