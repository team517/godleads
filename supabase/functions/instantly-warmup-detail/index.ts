// Detalle de calentamiento de un buzón (01-12-2026): estado, salud y envíos de warm-up (hechos, en
// bandeja, en spam, recibidos), por día y en total. Lo pinta el panel que se abre al pulsar el fueguito
// en Cuentas de correo. Nada de esto menciona de dónde sale: para el usuario es "el calentamiento".
import { createClient, getInstantlyAccount, warmupAnalytics } from "../_shared/instantly.ts";
import { userFromRequest } from "../_shared/cron-auth.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

// deno-lint-ignore no-explicit-any
type Any = any;

// Estado del buzón en warm-up, en palabras y sin tecnicismos.
function estado(n: number | null | undefined): { warming: boolean; label: string; tone: "warm" | "paused" | "bad" } {
  switch (n) {
    case 1: return { warming: true, label: "Calentando", tone: "warm" };
    case 0: return { warming: false, label: "En pausa", tone: "paused" };
    case -1: return { warming: false, label: "Bloqueada", tone: "bad" };
    case -2: return { warming: false, label: "Mirando spam", tone: "paused" };
    case -3: return { warming: false, label: "Suspendida", tone: "bad" };
    default: return { warming: false, label: "Sin datos", tone: "paused" };
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

  const user = await userFromRequest(req);
  if (!user) return json({ error: "Unauthorized" }, 401);

  const body = await req.json().catch(() => ({}));
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  // El buzón, comprobando que es de quien lo pide.
  const { data: acc } = await admin.from("email_accounts").select("id, email, instantly_synced_at").eq("id", body?.account_id).eq("user_id", user.id).maybeSingle();
  if (!acc) return json({ error: "Cuenta no encontrada" }, 404);
  // Aún no está en calentamiento (no se ha dado de alta): el panel lo dirá sin llamar a la API.
  if (!acc.instantly_synced_at) return json({ ok: true, enrolled: false });

  try {
    const [accRes, anRes] = await Promise.all([getInstantlyAccount(acc.email), warmupAnalytics([acc.email])]);
    const a: Any = accRes.json || {};
    const st = estado(a.warmup_status);
    const score: number | null = typeof a.stat_warmup_score === "number" ? Math.round(a.stat_warmup_score) : null;

    const an: Any = anRes.json || {};
    const agg: Any = an.aggregate_data?.[acc.email] || an.aggregate_data?.[acc.email.toLowerCase()] || {};
    const perDate: Any = an.email_date_data?.[acc.email] || an.email_date_data?.[acc.email.toLowerCase()] || {};
    const days = Object.keys(perDate).sort().map((d) => ({
      date: d,
      sent: Number(perDate[d]?.sent || 0),
      received: Number(perDate[d]?.received || 0),
      inbox: Number(perDate[d]?.landed_inbox || 0),
      spam: Number(perDate[d]?.landed_spam || 0),
    }));
    const hoy = new Date().toISOString().slice(0, 10);
    const today = days.find((x) => x.date === hoy) || { sent: 0, received: 0, inbox: 0, spam: 0 };

    // Guarda estado y puntuación para que el fueguito de la lista los tenga al momento (sin reabrir).
    await admin.from("email_accounts").update({
      warmup_status_instantly: typeof a.warmup_status === "number" ? a.warmup_status : null,
      warmup_score: score ?? (typeof agg.health_score === "number" ? Math.round(agg.health_score) : null),
      warmup_synced_at: new Date().toISOString(),
    }).eq("id", acc.id);

    return json({
      ok: true,
      enrolled: true,
      warming: st.warming,
      statusLabel: st.label,
      tone: st.tone,
      score: score ?? (typeof agg.health_score === "number" ? Math.round(agg.health_score) : null),
      healthLabel: typeof agg.health_score_label === "string" ? agg.health_score_label : null,
      startedAt: a.timestamp_warmup_start || null,
      perDayTarget: typeof a.warmup?.limit === "number" ? a.warmup.limit : null,
      total: {
        sent: Number(agg.sent || 0), received: Number(agg.received || 0),
        inbox: Number(agg.landed_inbox || 0), spam: Number(agg.landed_spam || 0),
      },
      today,
      days: days.slice(-14),
    });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : String(e) }, 500);
  }
});
