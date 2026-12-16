// Buscador de contactos (16-12-2026) sobre Instantly SuperSearch: buscar y ver, nada más.
//   search  (usuario con el buscador activado, o admin) { filters } → { total, leads, cached, remaining }
//   probe   (cron/servicio) → comprueba que la clave de Instantly tiene permiso (sin datos)
// Sin correos, sin exportar, sin paginar; límite de búsquedas por hora y día; caché de 24 h por filtros.
import { createClient } from "npm:@supabase/supabase-js@2.57.2";
import { cronOrServiceAuthorised, userFromRequest } from "../_shared/cron-auth.ts";
import { call } from "../_shared/instantly.ts";
import { canonicalFilters, cleanFilters, hasAnyFilter, searchLimits, toFinderLeads, toSearchFilters } from "../_shared/lead-finder.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });
const PREVIEW = "/supersearch-enrichment/preview-leads-from-supersearch";
const CACHE_MS = 24 * 60 * 60_000;

async function sha256(s: string): Promise<string> {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function instantlyError(status: number): string {
  if (status === 401 || status === 403) return "La clave de Instantly no tiene permiso para el buscador (SuperSearch).";
  if (status === 402) return "La cuenta de Instantly no tiene créditos o plan para el buscador.";
  if (status === 429) return "Instantly está limitando las búsquedas. Prueba en un minuto.";
  if (status === 400 || status === 422) return "Instantly no acepta esos filtros. Prueba con otros.";
  return "No se pudo buscar en este momento. Prueba en un rato.";
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);
  const body = await req.json().catch(() => ({}));
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  if (body?.action === "probe") {
    if (!cronOrServiceAuthorised(req, body)) return json({ error: "No autorizado" }, 401);
    const pf = cleanFilters(body.filters);
    const r = await call(PREVIEW, "POST", { search_filters: toSearchFilters(hasAnyFilter(pf) ? pf : { titles: ["CEO"], locations: [{ country: "Spain" }] }) }, 20000);
    const leads = Array.isArray(r.json?.leads) ? r.json.leads : [];
    return json({
      status: r.status,
      total: r.json?.number_of_leads ?? null,
      redacted: r.json?.number_of_redacted_results ?? null,
      leads: leads.length,
      lead_keys: leads[0] ? Object.keys(leads[0]) : [],
      error: r.status >= 400 ? String(r.json?.message || r.json?.error || r.text || "").slice(0, 300) : null,
    });
  }

  if (body?.action !== "search") return json({ error: "Acción no válida" }, 400);
  const user = await userFromRequest(req);
  if (!user) return json({ error: "Inicia sesión" }, 401);

  const [{ data: role }, { data: prof }] = await Promise.all([
    admin.from("user_roles").select("role").eq("user_id", user.id).maybeSingle(),
    admin.from("profiles").select("lead_finder_enabled, paused_by_admin_at").eq("user_id", user.id).maybeSingle(),
  ]);
  const isAdmin = role?.role === "admin";
  if (prof?.paused_by_admin_at) return json({ error: "Tu cuenta está en pausa." }, 403);
  if (!isAdmin && !prof?.lead_finder_enabled) return json({ error: "El buscador no está activado en tu cuenta." }, 403);

  const filters = cleanFilters(body.filters);
  if (!hasAnyFilter(filters)) return json({ error: "Pon al menos un filtro." }, 400);

  // Límite de búsquedas (cuentan también las que salen de caché: es lo que frena la copia masiva).
  const lim = searchLimits(isAdmin);
  const now = Date.now();
  const [{ count: lastHour }, { count: lastDay }] = await Promise.all([
    admin.from("lead_finder_searches").select("id", { count: "exact", head: true }).eq("user_id", user.id).gte("created_at", new Date(now - 3600_000).toISOString()),
    admin.from("lead_finder_searches").select("id", { count: "exact", head: true }).eq("user_id", user.id).gte("created_at", new Date(now - 86400_000).toISOString()),
  ]);
  if ((lastHour || 0) >= lim.perHour) return json({ error: `Has llegado al límite de ${lim.perHour} búsquedas por hora. Prueba más tarde.`, limit: true }, 429);
  if ((lastDay || 0) >= lim.perDay) return json({ error: `Has llegado al límite de ${lim.perDay} búsquedas al día. Prueba mañana.`, limit: true }, 429);

  const hash = await sha256(canonicalFilters(filters));
  let payload: { total: number; redacted: number; raw: unknown } | null = null;
  let cached = false;
  const { data: hit } = await admin.from("lead_finder_cache").select("payload, created_at").eq("filters_hash", hash).maybeSingle();
  if (hit && now - Date.parse(hit.created_at) < CACHE_MS) { payload = hit.payload; cached = true; }
  if (!payload) {
    const r = await call(PREVIEW, "POST", { search_filters: toSearchFilters(filters) }, 25000).catch(() => null);
    if (!r || r.status >= 400) {
      console.error("lead-finder instantly", r?.status, String(r?.text || "").slice(0, 300));
      return json({ error: instantlyError(r?.status || 0) }, 502);
    }
    payload = { total: Number(r.json?.number_of_leads) || 0, redacted: Number(r.json?.number_of_redacted_results) || 0, raw: { leads: Array.isArray(r.json?.leads) ? r.json.leads.slice(0, 50) : [] } };
    await admin.from("lead_finder_cache").upsert({ filters_hash: hash, payload, created_at: new Date().toISOString() });
  }

  const leads = toFinderLeads(payload.raw, isAdmin);
  await admin.from("lead_finder_searches").insert({ user_id: user.id, filters_hash: hash, filters, results: leads.length, total: payload.total, cached });
  return json({
    total: payload.total,
    redacted: payload.redacted,
    leads,
    cached,
    remaining: { hour: Math.max(0, lim.perHour - (lastHour || 0) - 1), day: Math.max(0, lim.perDay - (lastDay || 0) - 1) },
  });
});
