// Diagnóstico interno de la autenticación propia de Unipile v2 (02-12-2026). Solo cron/service role.
// Pide un QR de WhatsApp con POST /auth/intent, mira cómo se ve la cuenta mientras nadie lo escanea y lo
// cancela. Guarda en public._diag SOLO la forma de las respuestas (claves, estados, longitudes): ni el QR,
// ni la clave, ni datos personales.
import { createClient } from "npm:@supabase/supabase-js@2.57.2";
import { cronOrServiceAuthorised, unauthorized } from "../_shared/cron-auth.ts";
import { loadPlatform } from "../_shared/linkedin-db.ts";
import { unipile, UnipileError } from "../_shared/unipile.ts";

const corsHeaders = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-cron-secret" };
// deno-lint-ignore no-explicit-any
type Any = any;
const shape = (o: Any, depth = 0): Any => {
  if (o === null || typeof o !== "object") return typeof o === "string" ? `str(${o.length})${/^acc_|^[a-z_]+$/.test(o) && o.length < 40 ? ":" + o : ""}` : o;
  if (Array.isArray(o)) return [`array(${o.length})`, o.length && depth < 3 ? shape(o[0], depth + 1) : null];
  const out: Any = {};
  for (const [k, v] of Object.entries(o)) out[k] = depth < 3 ? shape(v, depth + 1) : typeof v;
  return out;
};
const errInfo = (e: unknown) => e instanceof UnipileError ? { status: e.status, type: e.type, msg: e.message.slice(0, 200) } : { msg: String(e).slice(0, 200) };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const body = await req.json().catch(() => ({}));
  if (!cronOrServiceAuthorised(req, body)) return unauthorized(corsHeaders);
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  const work = (async () => {
    const out: Any = { at: new Date().toISOString() };
    const platform = await loadPlatform(admin);
    if (!platform) { out.error = "sin plataforma"; await admin.from("_diag").insert({ kind: "unipile", payload: out }); return; }
    const cfg = { apiKey: platform.api_key };
    let intentId: string | null = null;
    try {
      const r = await unipile<Any>(cfg, "POST", "/auth/intent", { json: { provider: "whatsapp", credentials: { qrcode: true } } });
      out.intent = shape(r);
      intentId = r?.intent_id || r?.id || null;
    } catch (e) { out.intent_error = errInfo(e); }
    if (intentId) {
      for (const [k, wait] of [["acc_t0", 0], ["acc_t20", 20000]] as const) {
        if (wait) await new Promise((r) => setTimeout(r, wait));
        try { out[k] = shape(await unipile<Any>(cfg, "GET", `/accounts/${encodeURIComponent(intentId)}`)); }
        catch (e) { out[k] = { error: errInfo(e) }; }
      }
      // ¿Llamar al checkpoint con el intent del QR devuelve algo útil (p. ej. un QR nuevo o "pendiente")?
      const t0 = Date.now();
      try { out.checkpoint_probe = shape(await unipile<Any>(cfg, "POST", "/auth/checkpoint", { json: { intent_id: intentId, code: "" }, timeoutMs: 90_000 })); }
      catch (e) { out.checkpoint_probe = { error: errInfo(e) }; }
      out.checkpoint_probe_ms = Date.now() - t0;
      try { await unipile(cfg, "DELETE", `/accounts/${encodeURIComponent(intentId)}`); out.cleanup = "deleted"; }
      catch (e) { out.cleanup = { error: errInfo(e) }; }
    }
    await admin.from("_diag").insert({ kind: "unipile", payload: out });
  })();
  const bg = (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime;
  if (bg?.waitUntil) bg.waitUntil(work); else await work;
  return new Response(JSON.stringify({ ok: true }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
});
