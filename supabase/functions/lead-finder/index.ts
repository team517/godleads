// Buscador de contactos (16/17-12-2026) sobre Instantly SuperSearch: buscar y ver, nada más.
//   home     (usuario con acceso) → { suggestions: [{ label, subtitle, filters, total, names }], history }
//   search   (usuario con acceso) { filters, batch? } → { total, leads, batch, has_more, cached, remaining }
//            batch 0..9: tandas de 50; cada tanda quita las empresas de las anteriores (Instantly no pagina).
//   ai       (usuario con acceso) { query } → { filters, label }   (DeepSeek convierte la frase en filtros)
//   save     (usuario con acceso) { filters, batch, picks:[{i,name,company}], list_id? | list_name? }
//            → guarda esos leads (con su LinkedIn) en una carpeta: 1 Funny Coin cada uno; los que ya
//              tenía no se cobran. Las carpetas se usan en las campañas de LinkedIn (linkedin-api).
//   probe    (cron/servicio) { filters? } → comprueba la clave de Instantly (sin datos)
// Sin correos ni exportar; el LinkedIn solo se ve en la búsqueda si eres admin, o al guardar (pagando).
import { createClient } from "npm:@supabase/supabase-js@2.57.2";
import { cronOrServiceAuthorised, userFromRequest } from "../_shared/cron-auth.ts";
import { call } from "../_shared/instantly.ts";
import {
  BATCH_SIZE, DISCOVER_PRESETS, MAX_BATCHES, aiSystemPrompt, batchCompanies, aiToFilters, canonicalFilters, relaxSteps, cleanFilters, describeFilters, hasAnyFilter,
  rowsToSave, searchLimits, shuffled, toFinderLeads, toSearchFilters, type FinderFilters, type SavePick,
} from "../_shared/lead-finder.ts";
import { cobrarMonedas, devolverMonedas } from "../_shared/coins.ts";
import { COSTE_LEAD_LINKEDIN } from "../_shared/funny-coins.ts";
import { publicIdFromUrl } from "../_shared/linkedin.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });
const PREVIEW = "/supersearch-enrichment/preview-leads-from-supersearch";
const CACHE_MS = 24 * 60 * 60_000;
const AI_LIMITS = (isAdmin: boolean) => (isAdmin ? { perHour: 100, perDay: 500 } : { perHour: 20, perDay: 60 });
// deno-lint-ignore no-explicit-any
type Any = any;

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

type Payload = { total: number; redacted: number; raw: unknown };

/** Instantly con caché de 24 h por filtros. */
async function previewCached(admin: Any, filters: FinderFilters, exclude: string[] = []): Promise<{ payload?: Payload; cached: boolean; hash: string; error?: number }> {
  const hash = await sha256(canonicalFilters(filters) + (exclude.length ? `|ex:${exclude.map((x) => x.toLowerCase()).sort().join("\u0001")}` : ""));
  const { data: hit } = await admin.from("lead_finder_cache").select("payload, created_at").eq("filters_hash", hash).maybeSingle();
  if (hit && Date.now() - Date.parse(hit.created_at) < CACHE_MS) return { payload: hit.payload, cached: true, hash };
  const r = await call(PREVIEW, "POST", { search_filters: toSearchFilters(filters, exclude) }, 25000).catch(() => null);
  if (!r || r.status >= 400) {
    console.error("lead-finder instantly", r?.status, String(r?.text || "").slice(0, 300));
    return { cached: false, hash, error: r?.status || 0 };
  }
  const payload: Payload = { total: Number(r.json?.number_of_leads) || 0, redacted: Number(r.json?.number_of_redacted_results) || 0, raw: { leads: Array.isArray(r.json?.leads) ? r.json.leads.slice(0, BATCH_SIZE) : [] } };
  await admin.from("lead_finder_cache").upsert({ filters_hash: hash, payload, created_at: new Date().toISOString() });
  return { payload, cached: false, hash };
}

async function countSince(admin: Any, userId: string, kind: string, ms: number): Promise<number> {
  const { count } = await admin.from("lead_finder_searches").select("id", { count: "exact", head: true })
    .eq("user_id", userId).eq("kind", kind).gte("created_at", new Date(Date.now() - ms).toISOString());
  return count || 0;
}

/** Tanda `batch` de una búsqueda: repite quitando las empresas ya vistas (las tandas previas salen de caché). */
async function loadBatch(admin: Any, filters: FinderFilters, batch: number) {
  const exclude: string[] = [];
  let got = await previewCached(admin, filters);
  const first = got;
  for (let b = 1; b <= batch && got.payload; b++) {
    const prev = got.payload.raw as Any;
    const more = batchCompanies(prev).filter((c) => !exclude.some((x) => x.toLowerCase() === c.toLowerCase()));
    if (!more.length || (prev?.leads?.length || 0) < BATCH_SIZE) return { got: { ...got, payload: { ...got.payload, raw: { leads: [] } } }, first, end: true };
    exclude.push(...more);
    got = await previewCached(admin, filters, exclude);
  }
  return { got, first, end: false };
}

/** Frase → filtros con DeepSeek (respuesta JSON validada con las listas cerradas). */
async function aiParse(query: string): Promise<FinderFilters> {
  const key = Deno.env.get("DEEPSEEK_API_KEY") || "";
  if (!key) throw new Error("no-key");
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 25000);
  try {
    const res = await fetch("https://api.deepseek.com/v1/chat/completions", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model: "deepseek-chat", temperature: 0, max_tokens: 500, response_format: { type: "json_object" },
        messages: [{ role: "system", content: aiSystemPrompt() }, { role: "user", content: query }],
      }),
      signal: ctl.signal,
    });
    if (!res.ok) throw new Error(`deepseek ${res.status}`);
    const out = await res.json();
    return aiToFilters(JSON.parse(out?.choices?.[0]?.message?.content || "{}"));
  } finally { clearTimeout(t); }
}

/** Tres nombres visibles de la vista previa, para los avatares de las tarjetas. */
function namesOf(p: Payload | undefined): string[] {
  const leads = toFinderLeads(p?.raw, false).filter((l) => !l.hidden && l.name);
  return shuffled(leads).slice(0, 3).map((l) => l.name);
}

/** Guardar leads en una carpeta (1 coin cada uno nuevo). La usan «save» y la prueba del servidor. */
async function doSave(admin: Any, user: { id: string; email: string }, body: Any): Promise<Response> {
  const filters = cleanFilters(body.filters);
  if (!hasAnyFilter(filters)) return json({ error: "Pon al menos un filtro." }, 400);
  const picks = (Array.isArray(body.picks) ? body.picks : []) as SavePick[];
  if (!picks.length) return json({ error: "Elige algún lead." }, 400);
  if (picks.length > 50) return json({ error: "Como mucho 50 leads de una vez." }, 400);
  const batch = Math.min(MAX_BATCHES - 1, Math.max(0, Math.floor(Number(body.batch) || 0)));

  // Carpeta: una suya existente o una nueva con ese nombre.
  let list: { id: string; name: string } | null = null;
  if (body.list_id) {
    const { data } = await admin.from("finder_lists").select("id, name").eq("id", String(body.list_id)).eq("user_id", user.id).maybeSingle();
    list = data;
    if (!list) return json({ error: "No encuentro esa carpeta." }, 404);
  } else {
    const name = String(body.list_name || "").replace(/\s+/g, " ").trim().slice(0, 120);
    if (!name) return json({ error: "Ponle nombre a la carpeta." }, 400);
    const { data: got } = await admin.from("finder_lists").select("id, name").eq("user_id", user.id).eq("name", name).maybeSingle();
    if (got) list = got;
    else {
      const { data: made, error } = await admin.from("finder_lists").insert({ user_id: user.id, name }).select("id, name").single();
      if (error) return json({ error: "No se pudo crear la carpeta." }, 500);
      list = made;
    }
  }

  const { got } = await loadBatch(admin, filters, batch);
  if (!got.payload) return json({ error: instantlyError(got.error || 0) }, 502);
  const { rows, skipped } = rowsToSave(toFinderLeads(got.payload.raw, true), picks, publicIdFromUrl);
  if (!rows.length) return json({ error: "Esos leads ya no están en la búsqueda o no tienen LinkedIn. Vuelve a buscar.", skipped }, 409);

  // Los que ya tiene guardados (en cualquier carpeta) no se cobran otra vez.
  const { data: have } = await admin.from("finder_saved_leads").select("public_identifier").eq("user_id", user.id)
    .in("public_identifier", rows.map((r) => r.public_identifier));
  const owned = new Set(((have || []) as { public_identifier: string }[]).map((h) => h.public_identifier));
  const fresh = rows.filter((r) => !owned.has(r.public_identifier));

  let charged = 0;
  let free = false;
  if (fresh.length) {
    const cost = fresh.length * COSTE_LEAD_LINKEDIN;
    const cobro = await cobrarMonedas(admin, user.id, user.email || null, cost);
    if (!cobro.ok) return json({ error: `Te faltan coins: necesitas ${cost.toLocaleString("es-ES")} y tienes ${cobro.available.toLocaleString("es-ES")}.`, code: "no_coins", required: cobro.required, available: cobro.available }, 402);
    free = cobro.gratis;
    charged = free ? 0 : cost;
  }
  const freshIds = new Set(fresh.map((r) => r.public_identifier));
  const { data: ins, error } = await admin.from("finder_saved_leads")
    .upsert(rows.map(({ i: _i, ...r }) => ({ ...r, user_id: user.id, list_id: list!.id, coins_charged: !free && freshIds.has(r.public_identifier) ? COSTE_LEAD_LINKEDIN : 0 })),
      { onConflict: "list_id,public_identifier", ignoreDuplicates: true })
    .select("id");
  if (error) {
    if (charged > 0) await devolverMonedas(admin, user.id, user.email || null, charged);
    return json({ error: "No se pudieron guardar. No se te ha cobrado." }, 500);
  }
  const saved = (ins || []).length;
  // Ya es suyo: se le enseña el LinkedIn de cada uno en la tabla.
  const items = rows.map((r) => ({ i: r.i, linkedin: r.linkedin_url }));
  return json({ ok: true, list, saved, already: rows.length - fresh.length, skipped, charged, free, paid_leads: free ? 0 : fresh.length, items });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);
  const body = await req.json().catch(() => ({}));
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  if (body?.action === "probe") {
    if (!cronOrServiceAuthorised(req, body)) return json({ error: "No autorizado" }, 401);
    // Prueba de «guardar» con una cuenta concreta (el equipo no paga): { save_as, filters, batch, picks, list_name }
    if (typeof body.save_as === "string") {
      const { data: u } = await admin.auth.admin.getUserById(body.save_as);
      if (!u?.user) return json({ error: "sin usuario" }, 404);
      // auto_picks: N → los N primeros visibles con LinkedIn de la tanda (así la prueba no maneja nombres).
      if (Number(body.auto_picks) > 0) {
        const { got } = await loadBatch(admin, cleanFilters(body.filters), Number(body.batch) || 0);
        body.picks = toFinderLeads(got.payload?.raw, false).map((l, i) => ({ i, name: l.name, company: l.company, ok: !l.hidden && l.has_linkedin }))
          .filter((p) => p.ok).slice(0, Number(body.auto_picks)).map(({ ok: _ok, ...p }) => p);
      }
      const res = await doSave(admin, { id: u.user.id, email: u.user.email || "" }, body);
      const out = await res.json();
      return json({ status: res.status, ok: out.ok ?? false, error: out.error ?? null, saved: out.saved, already: out.already, skipped: out.skipped, charged: out.charged, free: out.free, items: out.items?.length ?? 0, list: out.list?.id ?? null });
    }
    if (typeof body.query === "string") {
      const f = await aiParse(body.query.slice(0, 300)).catch((e) => ({ error: String((e as Error).message) }));
      if ("error" in f) return json({ ai: f });
      const steps = [];
      for (const step of relaxSteps(f as FinderFilters)) {
        const got = await previewCached(admin, step);
        steps.push({ label: describeFilters(step), total: got.payload?.total ?? null });
        if (!got.payload || got.payload.total > 0) break;
      }
      return json({ ai: f, steps });
    }
    const pf = cleanFilters(body.filters);
    if (Number(body.pages) > 1 && hasAnyFilter(pf)) {
      const seen = new Set<string>();
      const out: Any[] = [];
      for (let b = 0; b < Math.min(Number(body.pages), 4); b++) {
        const { got } = await loadBatch(admin, pf, b);
        const cos = batchCompanies(got.payload?.raw);
        out.push({ batch: b, error: got.error ?? null, total: got.payload?.total ?? null, leads: (got.payload?.raw as Any)?.leads?.length ?? 0, companies: cos.length, repeated: cos.filter((c) => seen.has(c.toLowerCase())).length });
        cos.forEach((c) => seen.add(c.toLowerCase()));
      }
      return json({ pages: out });
    }
    const r = await call(PREVIEW, "POST", { search_filters: toSearchFilters(hasAnyFilter(pf) ? pf : { titles: ["CEO"], locations: [{ country: "Spain" }] }) }, 20000);
    const leads = Array.isArray(r.json?.leads) ? r.json.leads : [];
    return json({
      status: r.status, total: r.json?.number_of_leads ?? null, redacted: r.json?.number_of_redacted_results ?? null,
      leads: leads.length, companies: new Set(leads.map((l: Any) => String(l?.companyName || "").toLowerCase())).size, lead_keys: leads[0] ? Object.keys(leads[0]) : [],
      error: r.status >= 400 ? String(r.json?.message || r.json?.error || r.text || "").slice(0, 300) : null,
    });
  }

  const action = String(body?.action || "");
  if (!["home", "search", "ai", "save"].includes(action)) return json({ error: "Acción no válida" }, 400);
  const user = await userFromRequest(req);
  if (!user) return json({ error: "Inicia sesión" }, 401);

  const [{ data: role }, { data: prof }] = await Promise.all([
    admin.from("user_roles").select("role").eq("user_id", user.id).maybeSingle(),
    admin.from("profiles").select("lead_finder_enabled, paused_by_admin_at").eq("user_id", user.id).maybeSingle(),
  ]);
  const isAdmin = role?.role === "admin";
  if (prof?.paused_by_admin_at) return json({ error: "Tu cuenta está en pausa." }, 403);
  if (!isAdmin && !prof?.lead_finder_enabled) return json({ error: "El buscador no está activado en tu cuenta." }, 403);

  // ── Portada: tres búsquedas para empezar (la última del usuario + populares) y su historial ──
  if (action === "home") {
    const companies = body.mode === "companies";
    const { data: rows } = await admin.from("lead_finder_searches").select("filters, total, created_at")
      .eq("user_id", user.id).eq("kind", "search").order("created_at", { ascending: false }).limit(40);
    const seen = new Set<string>();
    const history: { label: string; filters: FinderFilters; total: number; created_at: string }[] = [];
    for (const r of rows || []) {
      const f = cleanFilters(r.filters);
      if (!hasAnyFilter(f)) continue;
      const key = canonicalFilters(f);
      if (seen.has(key)) continue;
      seen.add(key);
      history.push({ label: describeFilters(f), filters: f, total: Number(r.total) || 0, created_at: r.created_at });
      if (history.length >= 10) break;
    }
    const picks: { label: string; subtitle: string; filters: FinderFilters }[] = [];
    if (history[0]) picks.push({ label: history[0].label, subtitle: "Basado en tus búsquedas recientes", filters: history[0].filters });
    for (const p of shuffled(DISCOVER_PRESETS)) {
      if (picks.length >= 3) break;
      if (picks.some((x) => canonicalFilters(x.filters) === canonicalFilters(p.filters))) continue;
      picks.push({ label: p.label, subtitle: "Desde tu ICP", filters: p.filters });
    }
    const suggestions = await Promise.all(picks.map(async (p) => {
      const filters: FinderFilters = companies ? { ...p.filters, onePerCompany: true } : p.filters;
      const got = await previewCached(admin, filters);
      return { label: p.label, subtitle: p.subtitle, filters: p.filters, total: got.payload?.total ?? null, names: namesOf(got.payload) };
    }));
    return json({ suggestions, history });
  }

  // ── Búsqueda con IA: frase → filtros (no gasta búsquedas; tiene su propio límite) ──
  if (action === "ai") {
    const query = String(body.query || "").replace(/\s+/g, " ").trim().slice(0, 300);
    if (query.length < 3) return json({ error: "Escribe a quién quieres contactar." }, 400);
    const lim = AI_LIMITS(isAdmin);
    const [h, d] = await Promise.all([countSince(admin, user.id, "ai", 3600_000), countSince(admin, user.id, "ai", 86400_000)]);
    if (h >= lim.perHour || d >= lim.perDay) return json({ error: "Has usado muchas búsquedas con IA seguidas. Prueba más tarde o usa los filtros.", limit: true }, 429);
    let filters: FinderFilters;
    try { filters = await aiParse(query); } catch (e) {
      console.error("lead-finder ai", (e as Error).message);
      return json({ error: (e as Error).message === "no-key" ? "La búsqueda con IA no está configurada." : "La IA no ha podido entender la búsqueda. Prueba a escribirla de otra forma." }, 502);
    }
    await admin.from("lead_finder_searches").insert({ user_id: user.id, kind: "ai", filters_hash: "ai", filters: { query }, results: 0, total: 0 });
    if (!hasAnyFilter(filters)) return json({ error: "No he sacado filtros de esa frase. Prueba con un cargo, un sector o un país." }, 422);
    // Si con todo no sale nadie, se va quitando lo más restrictivo (las consultas quedan en caché para la búsqueda).
    let relaxed = false;
    for (const [i, step] of relaxSteps(filters).entries()) {
      const got = await previewCached(admin, step);
      if (got.payload && got.payload.total > 0) { relaxed = i > 0; filters = step; break; }
      if (!got.payload) break;
    }
    return json({ filters, label: describeFilters(filters), relaxed });
  }

  if (action === "save") return await doSave(admin, user, body);

  // ── Búsqueda (tanda 0) y paso de página (tandas 1..9) ──
  const filters = cleanFilters(body.filters);
  if (!hasAnyFilter(filters)) return json({ error: "Pon al menos un filtro." }, 400);
  const batch = Math.min(MAX_BATCHES - 1, Math.max(0, Math.floor(Number(body.batch) || 0)));
  const kind = batch === 0 ? "search" : "page";
  const lim = batch === 0 ? searchLimits(isAdmin) : (isAdmin ? { perHour: 1000, perDay: 5000 } : { perHour: 120, perDay: 600 });
  const [lastHour, lastDay] = await Promise.all([countSince(admin, user.id, kind, 3600_000), countSince(admin, user.id, kind, 86400_000)]);
  const what = batch === 0 ? "búsquedas" : "páginas";
  if (lastHour >= lim.perHour) return json({ error: `Has llegado al límite de ${lim.perHour} ${what} por hora. Prueba más tarde.`, limit: true }, 429);
  if (lastDay >= lim.perDay) return json({ error: `Has llegado al límite de ${lim.perDay} ${what} al día. Prueba mañana.`, limit: true }, 429);

  const { got, first, end } = await loadBatch(admin, filters, batch);
  if (!got.payload) return json({ error: instantlyError(got.error || 0) }, 502);
  const leads = toFinderLeads(got.payload.raw, isAdmin);
  await admin.from("lead_finder_searches").insert({ user_id: user.id, kind, filters_hash: got.hash, filters, results: leads.length, total: first.payload?.total ?? got.payload.total, cached: got.cached });
  const searchesLeft = batch === 0
    ? { hour: Math.max(0, lim.perHour - lastHour - 1), day: Math.max(0, lim.perDay - lastDay - 1) }
    : null;
  return json({
    total: first.payload?.total ?? got.payload.total, redacted: got.payload.redacted, leads, cached: got.cached, label: describeFilters(filters),
    batch, has_more: !end && leads.length >= BATCH_SIZE && batch < MAX_BATCHES - 1,
    remaining: searchesLeft,
  });
});
