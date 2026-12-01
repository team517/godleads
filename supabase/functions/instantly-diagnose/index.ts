// Diagnóstico interno de la integración con Instantly (01-12-2026). Solo cron/service role. Para cada
// buzón activado o pedido mira qué dice Instantly (estado de conexión, estado del warm-up, motivo del error)
// y prueba a encender el warm-up de uno en pausa siguiendo el trabajo en segundo plano. Guarda el resultado
// en public._diag SIN correos ni datos personales (los motivos se limpian de direcciones).
import { createClient, call, getInstantlyAccount } from "../_shared/instantly.ts";
import { cronOrServiceAuthorised, unauthorized } from "../_shared/cron-auth.ts";

const corsHeaders = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret" };
// deno-lint-ignore no-explicit-any
type Any = any;
const redact = (s: string) => s.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "<email>");

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const body = await req.json().catch(() => ({}));
  if (!cronOrServiceAuthorised(req, body)) return unauthorized(corsHeaders);
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  const work = (async () => {
    const { data: accs } = await admin.from("email_accounts")
      .select("id, email, status, imap_host, imap_port, smtp_host, smtp_port, imap_username, smtp_username, warmup_status_instantly, instantly_synced_at, instantly_requested_at, instantly_error, instantly_attempts")
      .not("instantly_synced_at", "is", null).eq("instantly_account_status", -1).eq("warmup_status_instantly", -1).limit(20);
    const rows = (accs || []) as Any[];

    const results = await Promise.all(rows.map(async (a, i) => {
      const g = await getInstantlyAccount(a.email).catch(() => ({ status: 0, json: null }));
      const j: Any = g.json || {};
      const sameUserImap = String(a.imap_username || "").toLowerCase() === String(a.email || "").toLowerCase();
      const sameUserSmtp = String(a.smtp_username || "").toLowerCase() === String(a.email || "").toLowerCase();
      return {
        i, http: g.status,
        inst_status: j.status ?? null, inst_warmup_status: j.warmup_status ?? null,
        inst_status_message: j.status_message ? redact(JSON.stringify(j.status_message)).slice(0, 400) : null,
        inst_warmup_start: !!j.timestamp_warmup_start, inst_warmup: j.warmup ?? null,
        inst_provider: j.provider_code ?? null, inst_daily: j.daily_limit ?? null,
        inst_hosts: j.email ? { imap: j.imap_host ?? null, imap_port: j.imap_port ?? null, smtp: j.smtp_host ?? null, smtp_port: j.smtp_port ?? null } : null,
        our: { status: a.status, imap: a.imap_host, imap_port: a.imap_port, smtp: a.smtp_host, smtp_port: a.smtp_port, user_is_email_imap: sameUserImap, user_is_email_smtp: sameUserSmtp,
          synced: !!a.instantly_synced_at, requested: !!a.instantly_requested_at, attempts: a.instantly_attempts, err: a.instantly_error ? redact(a.instantly_error).slice(0, 200) : null },
      };
    }));

    // Resumen del espacio de Instantly (primera página).
    const list = await call("/accounts?limit=100", "GET").catch(() => ({ status: 0, json: null, text: "" }));
    const items: Any[] = (list.json as Any)?.items || [];
    const byState: Record<string, number> = {};
    for (const it of items) { const k = `status=${it.status}|warmup=${it.warmup_status}`; byState[k] = (byState[k] || 0) + 1; }

    // Prueba: encender el warm-up de un buzón en pausa y seguir el trabajo en segundo plano.
    let enableTest: Any = null;
    const paused = rows.find((_, idx) => results[idx].http === 200 && results[idx].inst_status === -1 && results[idx].inst_warmup_status === -1);
    if (paused) {
      const en = await call("/accounts/warmup/enable", "POST", { emails: [paused.email] });
      const jobId = (en.json as Any)?.id;
      const polls: Any[] = [];
      if (jobId) {
        for (let k = 0; k < 6; k++) {
          await new Promise((r) => setTimeout(r, 2000));
          const jb = await call(`/background-jobs/${jobId}`, "GET");
          const jj: Any = jb.json || {};
          polls.push({ http: jb.status, status: jj.status ?? null, progress: jj.progress ?? null, data: jj.data ? redact(JSON.stringify(jj.data)).slice(0, 400) : null });
          if (jj.status && !["pending", "in-progress", "in_progress", "processing"].includes(String(jj.status))) break;
        }
      }
      const after = await getInstantlyAccount(paused.email);
      enableTest = { enable_http: en.status, enable_resp: redact(JSON.stringify(en.json ?? en.text)).slice(0, 400), polls, after_warmup_status: (after.json as Any)?.warmup_status ?? null, after_status: (after.json as Any)?.status ?? null };
    }

    await admin.from("_diag").insert({ kind: "instantly", payload: { at: new Date().toISOString(), n: rows.length, results, workspace: { http: list.status, count: items.length, byState }, enableTest } });
  })();
  const bg = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  if (bg?.waitUntil) bg.waitUntil(work); else await work;
  return new Response(JSON.stringify({ ok: true, started: true }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
});
