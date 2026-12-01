// Alta en Instantly de los buzones conectados que falten (01-12-2026). La ejecuta el cron cada 10 min
// (para recoger las importaciones en lote y reintentar los que fallaron por red) y también se puede
// disparar a mano desde verify-email-connection para un buzón recién conectado.
//
// Autorización: sólo el cron (secreto compartido) o el service_role. No hay interfaz ni acción de usuario.
import { createClient, syncAccountToInstantly, recoverAccountInstantly, INSTANTLY_ACCOUNT_COLS, type InstantlyAccountRow } from "../_shared/instantly.ts";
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

  // Goteo suave: pocos por pasada para no darle a IONOS una ráfaga de logins (el cron vuelve en 10 min).
  const limit = Math.max(1, Math.min(100, Number(body?.limit) || 12));
  const nowIso = new Date().toISOString();
  // Buzones que el usuario PIDIÓ activar, aún no dentro, y a los que YA TOCA (re)intentar (espera creciente).
  // Primero los que nunca se han intentado o llevan más tiempo esperando. La activación inmediata la hace
  // instantly-warmup-activate; esto remata en el tiempo los que faltan y reintenta los fallos con calma.
  let q = admin.from("email_accounts").select(INSTANTLY_ACCOUNT_COLS)
    .eq("status", "connected").is("instantly_synced_at", null).not("instantly_requested_at", "is", null)
    .or(`instantly_retry_at.is.null,instantly_retry_at.lte.${nowIso}`)
    .order("instantly_retry_at", { ascending: true, nullsFirst: true });
  if (body?.account_id) q = admin.from("email_accounts").select(INSTANTLY_ACCOUNT_COLS).eq("id", body.account_id);
  const { data: accounts, error } = await q.limit(body?.account_id ? 1 : limit);
  if (error) return new Response(JSON.stringify({ error: error.message }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });

  const rows = (accounts || []) as InstantlyAccountRow[];

  // El alta en Instantly va una a una y tarda, más de lo que el cron espera por la respuesta. Así que
  // se responde al instante y el lote se procesa EN SEGUNDO PLANO (EdgeRuntime.waitUntil): el isolate
  // sigue vivo tras la respuesta hasta terminar. Cada buzón queda anotado en email_accounts, que es de
  // donde se lee el resultado; el cron vuelve en 10 min a por el siguiente lote.
  // Auto-recuperación: buzones ya dentro pero que Instantly dejó "Bloqueados"/"En pausa" (status < 0),
  // normalmente porque IONOS le cortó el login. Se quitan y se vuelven a dar de alta limpios, poquitos por
  // pasada. Al recrearse su estado queda "sin saber" (null), así que no se vuelven a coger hasta que se
  // compruebe de nuevo y siga mal — sin bucles.
  const { data: bloqueados } = await admin.from("email_accounts").select(INSTANTLY_ACCOUNT_COLS)
    .eq("status", "connected").not("instantly_synced_at", "is", null).lt("warmup_status_instantly", 0).limit(5);
  const recuperar = (bloqueados || []) as InstantlyAccountRow[];

  const work = (async () => {
    for (const acc of rows) {
      const r = await syncAccountToInstantly(admin, acc);
      await new Promise((res) => setTimeout(res, 2500)); // goteo suave: un login cada 2,5 s, no en ráfaga
      if (r.noSlots) break; // sin plazas: el resto daría lo mismo
    }
    for (const acc of recuperar) {
      await recoverAccountInstantly(admin, acc);
      await new Promise((res) => setTimeout(res, 2500));
    }
  })();

  const bg = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  if (bg?.waitUntil) bg.waitUntil(work); else await work;

  return new Response(JSON.stringify({ ok: true, queued: rows.length }), {
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});
