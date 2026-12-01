// Activar el calentamiento (01-12-2026). Lo llaman el fueguito (un buzón) y "Activar calentamiento" en lote.
// Da de alta el buzón en Instantly con EXACTAMENTE las credenciales con que se conectó aquí (las del Bulk
// Connect / CSV) y le enciende el warm-up, esperando a que Instantly lo confirme: "activado" = calentando de
// verdad. Dueño o cliente, cada uno solo sobre SUS buzones. Nada de esto se ve como "Instantly".
import {
  createClient, createInInstantly, enableWarmupAndWait, markAltaFailed, reconcileFromInstantly, recoverAccountInstantly,
  syncAccountToInstantly, INSTANTLY_ACCOUNT_COLS, type InstantlyAccountRow,
} from "../_shared/instantly.ts";
import { userFromRequest } from "../_shared/cron-auth.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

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

  // Solo buzones de quien lo pide. Se deja constancia del "quiero activar" y se reinicia el contador.
  const now = new Date().toISOString();
  const { data: mine } = await admin.from("email_accounts")
    .update({ instantly_requested_at: now, instantly_attempts: 0, instantly_retry_at: now })
    .in("id", ids.slice(0, 2000)).eq("user_id", user.id)
    .select(`${INSTANTLY_ACCOUNT_COLS}, instantly_synced_at, warmup_status_instantly, status`);
  const rows = (mine || []) as (InstantlyAccountRow & { instantly_synced_at: string | null; warmup_status_instantly: number | null; status: string })[];
  if (!rows.length) return json({ error: "Cuenta no encontrada" }, 404);

  // ── Uno solo (el fueguito): se hace entero al momento y se devuelve el estado REAL. ──
  if (rows.length === 1) {
    const acc = rows[0];
    const r = body?.recover ? await recoverAccountInstantly(admin, acc) : await syncAccountToInstantly(admin, acc);
    return json({ ok: r.ok, active: r.warming, inInstantly: r.ok, pending: r.ok && !r.warming && !r.banned, banned: !!r.banned, noSlots: r.noSlots, error: r.warming ? null : r.error });
  }

  // ── Varios: altas con goteo suave + UN trabajo de encendido para todos; el vigilante remata lo que falte. ──
  const work = (async () => {
    const deadline = Date.now() + 120_000;
    const created: string[] = [];
    const fuera = rows.filter((a) => !a.instantly_synced_at && a.status === "connected");
    for (const acc of fuera.slice(0, 12)) {
      if (Date.now() > deadline) break;
      const r = await createInInstantly(acc).catch((e) => ({ ok: false, created: false, exists: false, noSlots: false, error: String(e) }));
      if (r.ok) created.push(acc.email);
      else { await markAltaFailed(admin, acc, r.error || "error", r.noSlots); if (r.noSlots) break; }
      await sleep(1500);
    }
    const dentroSinCalentar = rows.filter((a) => a.instantly_synced_at && a.warmup_status_instantly !== 1).map((a) => a.email);
    const toEnable = [...created, ...dentroSinCalentar];
    if (toEnable.length) {
      if (created.length) await sleep(3000);
      await enableWarmupAndWait(toEnable, 40000).catch(() => null);
    }
    await reconcileFromInstantly(admin).catch(() => null);
  })();
  const bg = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  if (bg?.waitUntil) bg.waitUntil(work); else await work;

  return json({ ok: true, queued: rows.length });
});
