// Activar el calentamiento (01-12-2026). Lo llaman el fueguito (un buzón) y "Activar calentamiento" en lote.
// Da de alta el buzón en Instantly con EXACTAMENTE las credenciales con que se conectó aquí (las del Bulk
// Connect / CSV) y le enciende el warm-up, esperando a que Instantly lo confirme: "activado" = calentando de
// verdad. Dueño o cliente, cada uno solo sobre SUS buzones. Nada de esto se ve como "Instantly".
import {
  createClient, createInInstantly, enableWarmupAndWait, isConnBroken, isWarmupBanned, markAltaFailed, reconcileFromInstantly,
  recoverAccountInstantly, resumeAccount, syncAccountToInstantly, INSTANTLY_ACCOUNT_COLS, type InstantlyAccountRow,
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
    .select(`${INSTANTLY_ACCOUNT_COLS}, instantly_synced_at, warmup_status_instantly, instantly_account_status, status`);
  const rows = (mine || []) as (InstantlyAccountRow & { instantly_synced_at: string | null; warmup_status_instantly: number | null; instantly_account_status: number | null; status: string })[];
  if (!rows.length) return json({ error: "Cuenta no encontrada" }, 404);

  // Importación por CSV: solo se apunta el "quiero calentamiento". Cada buzón se da de alta en cuanto su
  // login se verifica (verify-email-connection) y, si se corta, lo remata el vigilante.
  if (body?.mark_only) return json({ ok: true, marked: rows.length });

  // ── Uno solo (el fueguito): se hace entero al momento y se devuelve el estado REAL. ──
  if (rows.length === 1) {
    const acc = rows[0];
    // Si ya estaba en Instantly con error de conexión y aquí conecta → se desconecta y se vuelve a conectar.
    const r = body?.recover ? await recoverAccountInstantly(admin, acc) : await syncAccountToInstantly(admin, acc, { reconnect: acc.status === "connected" });
    return json({ ok: r.ok, active: r.warming, inInstantly: r.ok, pending: r.ok && !r.warming && !r.banned, banned: !!r.banned, noSlots: r.noSlots, error: r.warming ? null : r.error });
  }

  // ── Varios: se reparte cada buzón según su estado real y se actúa en segundo plano. ──
  //   · fuera de Instantly            → alta + encender
  //   · dentro, conexión bien, parado → encender (un solo trabajo para todos)
  //   · dentro, error de conexión     → reconectar con las credenciales actuales (que sí funcionan aquí)
  //   · dentro, warm-up VETADO (-1/-3) → no se toca: Instantly no deja reactivarlo (ni se recrea para saltárselo)
  const calienta = (a: typeof rows[number]) => !!a.instantly_synced_at && a.warmup_status_instantly === 1 && (a.instantly_account_status == null || a.instantly_account_status === 1);
  const vetado = (a: typeof rows[number]) => !!a.instantly_synced_at && (a.warmup_status_instantly === -1 || a.warmup_status_instantly === -3);
  const conectadas = rows.filter((a) => a.status === "connected");
  const crear = conectadas.filter((a) => !a.instantly_synced_at);
  const vetados = conectadas.filter((a) => vetado(a));
  const reconectar: typeof rows = conectadas.filter((a) => a.instantly_synced_at && !vetado(a) && (a.instantly_account_status ?? 1) < 0);
  const encender = conectadas.filter((a) => a.instantly_synced_at && !vetado(a) && !calienta(a) && (a.instantly_account_status ?? 1) >= 0);
  const yaCalientan = conectadas.filter((a) => calienta(a)).length;

  const work = (async () => {
    const deadline = Date.now() + 120_000;
    const created: string[] = [];
    const resumir: string[] = encender.filter((a) => a.instantly_account_status === 2).map((a) => a.email);
    for (const acc of crear.slice(0, 12)) {
      if (Date.now() > deadline) break;
      const r: { ok: boolean; exists: boolean; noSlots: boolean; error: string | null; ws?: number | null; st?: number | null } =
        await createInInstantly(acc).catch((e) => ({ ok: false, created: false, exists: false, noSlots: false, error: String(e) }));
      if (!r.ok) { await markAltaFailed(admin, acc, r.error || "error", r.noSlots); if (r.noSlots) break; }
      else if (r.exists && isWarmupBanned(r.ws)) { /* vetado por Instantly: no se toca */ }
      else if (r.exists && isConnBroken(r.st)) reconectar.push(acc); // ya estaba, pero Instantly no entra → reconectar
      else { if (r.exists && r.st === 2) resumir.push(acc.email); created.push(acc.email); }
      await sleep(1500);
    }
    for (const e of resumir) { await resumeAccount(e).catch(() => false); await sleep(300); } // cuentas en pausa
    const toEnable = [...created, ...encender.map((a) => a.email)];
    if (toEnable.length) {
      if (created.length) await sleep(3000);
      await enableWarmupAndWait(toEnable, 40000).catch(() => null);
    }
    for (const acc of reconectar.slice(0, 6)) { // el resto lo remata el vigilante (quedan pedidos)
      if (Date.now() > deadline) break;
      await recoverAccountInstantly(admin, acc).catch(() => null);
      await sleep(1500);
    }
    await reconcileFromInstantly(admin).catch(() => null);
  })();
  const bg = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  if (bg?.waitUntil) bg.waitUntil(work); else await work;

  return json({ ok: true, queued: crear.length + encender.length + reconectar.length, crear: crear.length, encender: encender.length, reconectar: reconectar.length, vetados: vetados.length, yaCalientan });
});
