// Respuestas programadas del Unibox (27-11-2026). Lo ejecuta el cron cada minuto.
//
// Coge las que ya tocan y le pide a send-email que las envíe (con la clave de servicio y el id):
// así salen por el MISMO camino que una respuesta normal (firma, cita, adjuntos, copias, hilo,
// copia en Enviados, reenvío si rebota). send-email las reclama una sola vez, de modo que dos
// pasadas a la vez nunca mandan la misma dos veces.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { cronOrServiceAuthorised, unauthorized } from "../_shared/cron-auth.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const POR_PASADA = 20;
const A_LA_VEZ = 5;
// Una que se quedó "enviando" (la función se cortó a medias) no se repite: podría haber salido.
const ATASCADA_MIN = 15;

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const reqBody = await req.json().catch(() => ({}));
  if (!cronOrServiceAuthorised(req, reqBody)) return unauthorized(corsHeaders);

  const url = Deno.env.get("SUPABASE_URL")!;
  const svc = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin = createClient(url, svc);
  const now = new Date();

  await admin.from("scheduled_replies")
    .update({ status: "failed", error: "Se cortó mientras se enviaba. Mira en Enviados si salió antes de volver a programarla.", updated_at: now.toISOString() })
    .eq("status", "sending").lt("updated_at", new Date(now.getTime() - ATASCADA_MIN * 60_000).toISOString());

  const { data: due, error } = await admin.from("scheduled_replies")
    .select("id")
    .eq("status", "pending").lte("send_at", now.toISOString())
    .order("send_at", { ascending: true }).limit(POR_PASADA);
  if (error) return json({ error: error.message }, 500);

  let sent = 0, failed = 0, skipped = 0;
  const one = async (id: string) => {
    let ok = false, motivo = "";
    try {
      const r = await fetch(`${url}/functions/v1/send-email`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${svc}` },
        body: JSON.stringify({ scheduled_id: id }),
      });
      const out = await r.json().catch(() => ({} as Record<string, unknown>));
      if (out?.skipped) { skipped++; return; }
      ok = r.ok && !out?.error;
      motivo = ok ? "" : String(out?.error || `HTTP ${r.status}`);
    } catch (e) {
      motivo = (e as Error).message || "Error de red";
    }
    const at = new Date().toISOString();
    await admin.from("scheduled_replies")
      .update(ok ? { status: "sent", sent_at: at, error: null, updated_at: at } : { status: "failed", error: motivo.slice(0, 500), updated_at: at })
      .eq("id", id).eq("status", "sending");
    if (ok) sent++; else failed++;
  };

  const ids = (due || []).map((d: { id: string }) => d.id);
  for (let i = 0; i < ids.length; i += A_LA_VEZ) await Promise.all(ids.slice(i, i + A_LA_VEZ).map(one));
  return json({ due: ids.length, sent, failed, skipped });
});
