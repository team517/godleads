// Detalle del calentamiento de un buzón (01-12-2026) para el panel del fueguito: estado REAL en Instantly
// (calentando / en pausa y por qué), salud y envíos de warm-up por día y en total. Si está en pausa con la
// conexión bien, al abrir el panel se vuelve a encender solo (en segundo plano) y el panel se refresca.
// Nada de esto menciona de dónde salen los datos.
import { createClient, enableWarmupAndWait, isWarmupBanned, readInstantlyState, warmupAnalytics } from "../_shared/instantly.ts";
import { userFromRequest } from "../_shared/cron-auth.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
// deno-lint-ignore no-explicit-any
type Any = any;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

  const user = await userFromRequest(req);
  if (!user) return json({ error: "Unauthorized" }, 401);
  const body = await req.json().catch(() => ({}));
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  const { data: acc } = await admin.from("email_accounts")
    .select("id, email, instantly_synced_at, instantly_requested_at, instantly_error")
    .eq("id", body?.account_id).eq("user_id", user.id).maybeSingle();
  if (!acc) return json({ error: "Cuenta no encontrada" }, 404);

  try {
    const s = await readInstantlyState(acc.email);
    if (!s.exists) {
      // No está en Instantly: si estaba marcado, se desmarca para que el fueguito diga la verdad.
      if (acc.instantly_synced_at) await admin.from("email_accounts").update({ instantly_synced_at: null, warmup_status_instantly: null, instantly_account_status: null }).eq("id", acc.id);
      return json({ ok: true, enrolled: false, requested: !!acc.instantly_requested_at });
    }

    const connOk = s.st == null || s.st === 1;
    const warming = s.ws === 1 && connOk;
    // En pausa con la conexión bien → se vuelve a encender solo, en segundo plano.
    let autoEnabling = false;
    if (!warming && connOk && (s.ws === 0 || s.ws == null)) {
      autoEnabling = true;
      const job = (async () => {
        await enableWarmupAndWait([acc.email], 20000);
        const after = await readInstantlyState(acc.email);
        if (after.exists) await admin.from("email_accounts").update({ warmup_status_instantly: after.ws, instantly_account_status: after.st, warmup_synced_at: new Date().toISOString() }).eq("id", acc.id);
      })();
      const bg = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
      if (bg?.waitUntil) bg.waitUntil(job); else await job;
    }

    const banned = !warming && isWarmupBanned(s.ws);
    const reason = warming ? null
      : banned ? "El calentamiento de este buzón está desactivado por baja reputación (afectaba a la red de calentamiento). No se puede reactivar; conviene dejarlo descansar o usar otro buzón."
      : !connOk ? "No se puede conectar con el buzón ahora mismo. Se reconecta solo."
      : autoEnabling ? "Activando el calentamiento…"
      : "El calentamiento está parado. Se reactiva solo.";

    const an = await warmupAnalytics([acc.email]).catch(() => ({ status: 0, json: null }));
    const aj: Any = an.json || {};
    const key = Object.keys(aj.aggregate_data || {}).find((k) => k.toLowerCase() === acc.email.toLowerCase()) || acc.email;
    const agg: Any = aj.aggregate_data?.[key] || {};
    const perDate: Any = aj.email_date_data?.[key] || {};
    const days = Object.keys(perDate).sort().map((d) => ({
      date: d, sent: Number(perDate[d]?.sent || 0), received: Number(perDate[d]?.received || 0),
      inbox: Number(perDate[d]?.landed_inbox || 0), spam: Number(perDate[d]?.landed_spam || 0),
    }));
    const hoy = new Date().toISOString().slice(0, 10);
    const today = days.find((x) => x.date === hoy) || { sent: 0, received: 0, inbox: 0, spam: 0 };
    const score = s.score ?? (typeof agg.health_score === "number" ? Math.round(agg.health_score) : null);

    await admin.from("email_accounts").update({
      instantly_synced_at: acc.instantly_synced_at || new Date().toISOString(),
      warmup_status_instantly: s.ws, instantly_account_status: s.st,
      ...(score != null ? { warmup_score: score } : {}),
      warmup_synced_at: new Date().toISOString(),
    }).eq("id", acc.id);

    return json({
      ok: true, enrolled: true, warming, autoEnabling, reason, connOk, banned,
      statusLabel: warming ? "Calentando" : "En pausa",
      tone: warming ? "warm" : "paused",
      score, healthLabel: score != null ? `${score}%` : null,
      startedAt: s.start, perDayTarget: typeof s.json?.warmup?.limit === "number" ? s.json.warmup.limit : null,
      total: { sent: Number(agg.sent || 0), received: Number(agg.received || 0), inbox: Number(agg.landed_inbox || 0), spam: Number(agg.landed_spam || 0) },
      today, days: days.slice(-7),
    });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
