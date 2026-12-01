// Vigilante del calentamiento (cron cada 10 min, 01-12-2026):
//  1. Lee TODAS las cuentas de Instantly y las cruza con email_accounts: estado REAL del warm-up y de la
//     conexión, y fueguito para los buzones que ya están en Instantly (aunque se subieran a mano / por CSV).
//  2. Da de alta los buzones que alguien pidió activar y aún no están (goteo suave, espera creciente).
//  3. Vuelve a encender, en un solo trabajo, los que están dentro pero en pausa con la conexión bien.
//  4. Recupera (quita y vuelve a dar de alta) los que tienen problema de conexión, poquitos y espaciados.
//  5. Vuelve a leer Instantly para dejar guardado el estado final.
// Solo cron / service role. Responde al momento y trabaja en segundo plano con un tope de tiempo.
import {
  createClient, createInInstantly, enableWarmupAndWait, markAltaFailed, reconcileFromInstantly, recoverAccountInstantly,
  INSTANTLY_ACCOUNT_COLS, type InstantlyAccountRow,
} from "../_shared/instantly.ts";
import { cronOrServiceAuthorised, unauthorized } from "../_shared/cron-auth.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret",
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const body = await req.json().catch(() => ({}));
  if (!cronOrServiceAuthorised(req, body)) return unauthorized(corsHeaders);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const deadline = Date.now() + 110_000;
  const left = () => Date.now() < deadline;

  const work = (async () => {
    // 1. Estado real desde Instantly.
    await reconcileFromInstantly(admin).catch(() => null);

    // 2. Altas pendientes (pedidas y aún fuera), las que ya toca intentar.
    const nowIso = new Date().toISOString();
    const { data: queue } = await admin.from("email_accounts").select(INSTANTLY_ACCOUNT_COLS)
      .eq("status", "connected").is("instantly_synced_at", null).not("instantly_requested_at", "is", null)
      .or(`instantly_retry_at.is.null,instantly_retry_at.lte.${nowIso}`)
      .order("instantly_retry_at", { ascending: true, nullsFirst: true }).limit(10);
    const created: string[] = [];
    for (const acc of (queue || []) as InstantlyAccountRow[]) {
      if (!left()) break;
      const r = await createInInstantly(acc).catch((e) => ({ ok: false, created: false, exists: false, noSlots: false, error: String(e) }));
      if (r.ok) created.push(acc.email);
      else { await markAltaFailed(admin, acc, r.error || "error", r.noSlots); if (r.noSlots) break; }
      await sleep(1500); // goteo suave, sin ráfagas de logins
    }

    // 3. Encender en un solo trabajo: las recién creadas + las que están dentro pero en pausa (conexión bien).
    // SOLO buzones activados desde aquí (instantly_requested_at): las cuentas que el dueño subió a mano a
    // Instantly se respetan tal cual están; aquí solo se muestran con su estado real.
    const { data: paused } = await admin.from("email_accounts").select("email")
      .eq("status", "connected").not("instantly_synced_at", "is", null).not("instantly_requested_at", "is", null)
      .eq("warmup_status_instantly", 0)
      .or("instantly_account_status.is.null,instantly_account_status.eq.1").limit(300);
    const toEnable = [...created, ...((paused || []) as { email: string }[]).map((p) => p.email)];
    if (toEnable.length && left()) {
      if (created.length) await sleep(3000); // Instantly necesita un momento tras crear
      await enableWarmupAndWait(toEnable, Math.max(5000, Math.min(40000, deadline - Date.now() - 20000))).catch(() => null);
    }

    // 4. Problemas de conexión: quitar y volver a dar de alta limpio (pocos y espaciados).
    if (left()) {
      // SOLO buzones activados desde aquí y SOLO con problema de CONEXIÓN (nunca se borra una cuenta que el
      // dueño subió a mano a Instantly; un warm-up parado se reenciende en el paso 3, no se recrea).
      const { data: brokenAll } = await admin.from("email_accounts").select(`${INSTANTLY_ACCOUNT_COLS}, instantly_retry_at, warmup_status_instantly`)
        .eq("status", "connected").not("instantly_synced_at", "is", null).not("instantly_requested_at", "is", null)
        .lt("instantly_account_status", 0).limit(30);
      const ahora = Date.now();
      const broken = ((brokenAll || []) as (InstantlyAccountRow & { instantly_retry_at: string | null; warmup_status_instantly: number | null })[])
        .filter((a) => a.warmup_status_instantly !== -1 && a.warmup_status_instantly !== -3) // vetados por Instantly: no se tocan
        .filter((a) => !a.instantly_retry_at || Date.parse(a.instantly_retry_at) <= ahora).slice(0, 3);
      for (const acc of broken) {
        if (!left()) break;
        const r = await recoverAccountInstantly(admin, acc).catch(() => null);
        if (r && !r.warming) await markAltaFailed(admin, acc, r.error || "sin recuperar todavía");
        await sleep(1500);
      }
    }

    // 5. Estado final.
    if (left()) await reconcileFromInstantly(admin).catch(() => null);
  })();

  const bg = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  if (bg?.waitUntil) bg.waitUntil(work); else await work;
  return new Response(JSON.stringify({ ok: true, started: true }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
});
