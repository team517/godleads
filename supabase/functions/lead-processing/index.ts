// Pedidos de leads (02-12-2026). El cliente pega una búsqueda de Apollo y pulsa "Procesar": se cobra en
// CRÉDITOS (1 crédito = 1 lead, no monedas) y queda un pedido. El equipo (is_staff_caller) lo ve en
// Mensajes › Pedidos de leads, lo saca con Boomleads y sube el CSV: los leads entran en una carpeta del
// cliente y se devuelven los créditos de los leads que no salieron. Si no se puede, se devuelve todo.
//
//   start         (cliente) { apollo_url, requested, file_name, campaign_id?, chat_id? }  ← con campaña, los leads entran solos al llegar
//   admin_list    (equipo)  { status? }
//   admin_status  (equipo)  { id, status: "processing" | "queued" }
//   admin_import  (equipo)  { id, rows: [{ email, ...columnas }] }   ← en tandas de hasta 1.000
//   admin_finish  (equipo)  { id }
//   admin_fail    (equipo)  { id, reason }
//
// Bomleads (07-12-2026): con la clave guardada, cada pedido se manda solo a su API y el repaso (cron
// «bomleads-sync», cada 2 min) lo sigue: al acabar mete los leads y cierra el pedido él solo.
//   admin_provider          (equipo)  → { configured, enabled, key_hint }
//   admin_provider_save     (equipo)  { api_key }  → la comprueba con Bomleads y la guarda (no vuelve)
//   admin_provider_toggle   (equipo)  { enabled }
//   admin_provider_remove   (equipo)
//   admin_provider_retry    (equipo)  { id }       → volver a mandarlo / volver a leer el resultado
//   admin_provider_check    (equipo)  { id }       → mirar ya cómo va
//   (cron)                            → repaso de todos
import { createClient } from "npm:@supabase/supabase-js@2.57.2";
import { COSTE_LEAD, LEADS_MAX, LEADS_MIN, esEnlaceApollo } from "../_shared/credits.ts";
import { rowToLead } from "../_shared/lead-orders.ts";
import { cerrarPedidos } from "../_shared/cerrar-pedidos.ts";
import { cronOrServiceAuthorised } from "../_shared/cron-auth.ts";
import {
  bmlErrorText, bmlGet, bmlRetryable, bmlSubmit, looksLikeBmlKey, parseBmlJob, parseCsv, sheetCsvUrl, tableToRows,
} from "../_shared/bomleads.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};
// deno-lint-ignore no-explicit-any
type Any = any;
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });
// Pedidos abiertos (en cola o procesándose) a la vez por cuenta. Cada uno se cobra al crearlo; esto solo
// frena avalanchas. Antes 5 (el dueño pidió poder poner más, 17-12-2026).
const MAX_OPEN_PER_USER = 50;
type Admin = Any;
const BY = "bomleads";
const RUN_BUDGET_MS = 50_000;
const IMPORT_ROWS_PER_RUN = 10_000;      // un resultado de 50.000 entra en varias vueltas (no se corta a medias)
const POLL_EVERY_MS = 45_000;            // Bomleads pide consultar cada 30–60 s
const MAX_SUBMIT_TRIES = 8;
const BOMLEADS_SINCE = Date.parse("2026-12-07T00:00:00Z");

/** Mete filas (con `email`) en la carpeta del cliente, sin repetidos. Devuelve cuántas entraron y el pedido. */
async function importRows(admin: Admin, j: Any, rows: Record<string, unknown>[], who: string): Promise<{ added: number; job: Any }> {
  const leads = rows.map(rowToLead).filter(Boolean) as { email: string; custom_fields: Record<string, string> }[];
  // La carpeta del cliente, con el nombre del archivo (se crea con la primera tanda).
  let listId = j.result_list_id as string | null;
  if (!listId) {
    const { data: list, error } = await admin.from("lead_lists").insert({ user_id: j.user_id, name: j.file_name }).select("id").single();
    if (error) throw new Error(error.message);
    listId = (list as Any).id;
    await admin.from("lead_processing_jobs").update({ result_list_id: listId, status: "processing" }).eq("id", j.id);
    j.result_list_id = listId;
  }
  // Sin repetidos: ni dentro de la tanda ni con lo que ya está en la carpeta (volver a subir el
  // mismo archivo tras un fallo no duplica nada).
  const unique = new Map<string, { email: string; custom_fields: Record<string, string> }>();
  for (const l of leads) if (!unique.has(l.email)) unique.set(l.email, l);
  const emails = [...unique.keys()];
  const existing = new Set<string>();
  for (let i = 0; i < emails.length; i += 200) {
    const { data } = await admin.from("leads").select("email").eq("list_id", listId).in("email", emails.slice(i, i + 200));
    for (const r of (data || []) as Any[]) existing.add(String(r.email).toLowerCase());
  }
  const fresh = [...unique.values()].filter((l) => !existing.has(l.email));
  let added = 0;
  for (let i = 0; i < fresh.length; i += 1000) {
    const { data, error } = await admin.from("leads").insert(fresh.slice(i, i + 1000).map((l) => ({ user_id: j.user_id, list_id: listId, email: l.email, custom_fields: l.custom_fields }))).select("id");
    if (error) throw new Error(error.message);
    added += (data || []).length;   // los bloqueados los salta el trigger y no cuentan
  }
  // Entregados = correos distintos que hay de verdad en la carpeta (no un contador que se pueda descuadrar).
  const { count } = await admin.from("leads").select("id", { count: "exact", head: true }).eq("list_id", listId);
  const { data, error } = await admin.from("lead_processing_jobs").update({ enriched: count || 0, status: "processing", handled_by: who, updated_at: new Date().toISOString() }).eq("id", j.id).select("*").single();
  if (error) throw new Error(error.message);
  return { added, job: data };
}

// ── Bomleads ─────────────────────────────────────────────────────────────────────────────────────
// La clave: la pegada en el panel o, si no, el secreto BOMLEADS_API_KEY de Supabase (Edge Functions ›
// Secrets). El interruptor «Automático» del panel manda sobre las dos.
const ENV_KEY = (Deno.env.get("BOMLEADS_API_KEY") || "").trim();
async function providerKey(admin: Admin): Promise<string | null> {
  const { data } = await admin.from("lead_provider").select("api_key, enabled").eq("id", true).maybeSingle();
  const row = data as { api_key: string | null; enabled: boolean } | null;
  if (row && row.enabled === false) return null;
  return row?.api_key || ENV_KEY || null;
}
const nowIso = () => new Date().toISOString();
const setProv = (admin: Admin, jobId: string, patch: Record<string, unknown>) =>
  admin.from("lead_job_provider").upsert({ job_id: jobId, ...patch, updated_at: nowIso() }, { onConflict: "job_id" });

/** Manda un pedido a Bomleads. */
async function submitJob(admin: Admin, key: string, j: Any, tries: number): Promise<void> {
  const r = await bmlSubmit(key, j);
  const parsed = parseBmlJob(r.data);
  if (r.ok && parsed.id) {
    await setProv(admin, j.id, { external_id: parsed.id, status: parsed.status || "queued", error: null, tries: tries + 1, sent_at: nowIso(), checked_at: nowIso(), next_try_at: null });
    await admin.from("lead_processing_jobs").update({ status: "processing", handled_by: BY, updated_at: nowIso() }).eq("id", j.id).eq("status", "queued");
    return;
  }
  const error = r.ok ? "Bomleads no ha devuelto el número de pedido." : bmlErrorText(r);
  const again = !r.ok && bmlRetryable(r.status) && tries + 1 < MAX_SUBMIT_TRIES;
  // Reintento con espera creciente: 2, 4, 8, 16… minutos.
  const wait = Math.min(120, 2 ** (tries + 1)) * 60_000;
  await setProv(admin, j.id, { status: again ? "pending" : "rejected", error, tries: tries + 1, checked_at: nowIso(), next_try_at: again ? new Date(Date.now() + wait).toISOString() : null });
}

/** Lee el resultado (CSV) y lo mete en la carpeta, por tandas; al acabar, cierra el pedido. */
async function importResult(admin: Admin, j: Any, prov: Any): Promise<void> {
  const csvUrl = sheetCsvUrl(prov.sheet_url || "");
  const fail = (error: string) => setProv(admin, j.id, { status: "import_error", error, checked_at: nowIso() });
  if (!csvUrl) return void await fail("El enlace del resultado no se puede leer. Ábrelo y súbelo a mano.");
  let text = "";
  try {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 30_000);
    const r = await fetch(csvUrl, { redirect: "follow", signal: ctrl.signal }).finally(() => clearTimeout(t));
    const type = r.headers.get("content-type") || "";
    if (!r.ok) return void await fail(`No se puede descargar el resultado (${r.status}). Ábrelo y súbelo a mano.`);
    text = await r.text();
    if (/text\/html/i.test(type) || /^\s*<(!doctype|html)/i.test(text)) return void await fail("El resultado no es público (pide iniciar sesión). Ábrelo, descárgalo y súbelo a mano.");
  } catch {
    return void await fail("No se ha podido descargar el resultado. Se reintentará; si sigue, súbelo a mano.");
  }
  const { rows, error } = tableToRows(parseCsv(text));
  if (error) return void await fail(`${error} Ábrelo y súbelo a mano.`);
  const from = Number(prov.import_offset) || 0;
  const slice = rows.slice(from, from + IMPORT_ROWS_PER_RUN);
  if (slice.length) await importRows(admin, j, slice, BY);
  const next = from + slice.length;
  if (next < rows.length) { await setProv(admin, j.id, { status: "importing", import_offset: next, checked_at: nowIso(), error: null }); return; }
  if (!j.result_list_id) {
    // Bomleads acabó sin ningún lead con correo: se cierra devolviendo todo.
    await admin.rpc("close_lead_job", { p_id: j.id, p_fail: true, p_reason: "Esta búsqueda no ha dado ningún lead con correo. Te hemos devuelto los coins.", p_by: BY });
  } else {
    await admin.rpc("close_lead_job", { p_id: j.id, p_fail: false, p_reason: "", p_by: BY });
  }
  await setProv(admin, j.id, { status: "imported", import_offset: next, checked_at: nowIso(), error: null });
}

/** Mira en Bomleads cómo va un pedido y actúa. */
async function checkJob(admin: Admin, key: string, j: Any, prov: Any): Promise<void> {
  if (prov.status === "completed" || prov.status === "importing") return void await importResult(admin, j, prov);
  const r = await bmlGet(key, prov.external_id);
  if (!r.ok) { await setProv(admin, j.id, { error: bmlErrorText(r), checked_at: nowIso() }); return; }
  const b = parseBmlJob(r.data);
  const status = b.status || prov.status;
  await setProv(admin, j.id, { status, sheet_url: b.sheetUrl || prov.sheet_url, error: status === "failed" || status === "needs_review" ? (b.error || (status === "failed" ? "Bomleads no ha podido sacar esta búsqueda." : "Bomleads pide revisar este pedido.")) : null, checked_at: nowIso() });
  if (status === "completed") {
    if (!b.sheetUrl) { await setProv(admin, j.id, { status: "import_error", error: "Bomleads lo da por terminado pero sin enlace al resultado." }); return; }
    await importResult(admin, j, { ...prov, status, sheet_url: b.sheetUrl });
  }
}

/** Repaso del cron: mandar los nuevos y seguir los que están en marcha. */
async function runProvider(admin: Admin) {
  const out = { sent: 0, checked: 0, imported: 0, errors: 0, configured: false };
  const key = await providerKey(admin);
  if (!key) return out;
  out.configured = true;
  const deadline = Date.now() + RUN_BUDGET_MS;
  const { data: jobs } = await admin.from("lead_processing_jobs").select("*").in("status", ["queued", "processing"]).order("created_at").limit(100);
  const list = (jobs || []) as Any[];
  if (!list.length) return out;
  const { data: provs } = await admin.from("lead_job_provider").select("*").in("job_id", list.map((x) => x.id));
  const byJob = new Map(((provs || []) as Any[]).map((p) => [p.job_id, p]));
  for (const j of list) {
    if (Date.now() > deadline) break;
    const p = byJob.get(j.id);
    try {
      // Sin ficha: los pedidos desde que existe la conexión (07-12-2026) se mandan solos aunque se hicieran
      // antes de pegar la clave; los anteriores, o los que el equipo ya lleva a mano, no (botón «Mandar a
      // Bomleads» en el panel).
      if (!p) {
        if (Date.parse(j.created_at) < BOMLEADS_SINCE || j.result_list_id || j.status !== "queued") continue;
        await setProv(admin, j.id, { status: "pending" });
        await submitJob(admin, key, j, 0); out.sent++;
        continue;
      }
      if (!p.external_id && p.status === "pending") {
        if (p?.next_try_at && Date.parse(p.next_try_at) > Date.now()) continue;
        await submitJob(admin, key, j, p?.tries || 0); out.sent++;
        continue;
      }
      if (!p.external_id) continue;
      if (["failed", "needs_review", "rejected", "import_error", "imported"].includes(p.status)) continue;
      if (p.checked_at && Date.now() - Date.parse(p.checked_at) < POLL_EVERY_MS && p.status !== "completed" && p.status !== "importing") continue;
      await checkJob(admin, key, j, p); out.checked++;
      const { data: after } = await admin.from("lead_job_provider").select("status").eq("job_id", j.id).maybeSingle();
      if ((after as Any)?.status === "imported") out.imported++;
    } catch (e) {
      out.errors++;
      console.error("bomleads:", (e as Error).message);
      await setProv(admin, j.id, { error: String((e as Error).message || e).slice(0, 300), checked_at: nowIso() });
    }
  }
  return out;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  let body: Any = {};
  try { body = await req.json(); } catch { /* sin cuerpo */ }
  if (cronOrServiceAuthorised(req, body)) {
    try { const r = await runProvider(admin); return json({ ok: true, ...r, cerrados: await cerrarPedidos(admin) }); }
    catch (e) { console.error("bomleads run:", (e as Error).message); return json({ error: "repaso fallido" }, 500); }
  }
  const auth = req.headers.get("Authorization") || "";
  const token = auth.replace(/^Bearer\s+/i, "").trim();
  if (!token || token.split(".").length !== 3) return json({ error: "Inicia sesión para continuar." }, 401);
  const { data: u } = await admin.auth.getUser(token);
  const user = u?.user;
  if (!user) return json({ error: "Inicia sesión para continuar." }, 401);
  // Como ese usuario (para las funciones que miran auth.uid()).
  const asUser = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: auth } }, auth: { persistSession: false },
  });

  const action = String(body?.action || "");

  try {
    // ── Cliente: crear el pedido y cobrar ─────────────────────────────────────────────────────
    if (action === "start") {
      const apolloUrl = String(body?.apollo_url || "").trim();
      const requested = Math.round(Number(body?.requested));
      const fileName = String(body?.file_name || "").trim().slice(0, 120);
      if (!esEnlaceApollo(apolloUrl) || apolloUrl.length > 4000) return json({ error: "El enlace tiene que ser una búsqueda de personas de Apollo (https://app.apollo.io/#/people…)." }, 400);
      if (!Number.isInteger(requested) || requested < LEADS_MIN || requested > LEADS_MAX) return json({ error: "El número de leads va de 1.000 a 50.000." }, 400);
      if (!fileName) return json({ error: "Ponle un nombre al archivo." }, 400);

      // Funny IA dice a qué campaña van y desde qué chat se pidió: los dos tienen que ser suyos.
      const suyo = async (tabla: string, v: unknown) => {
        if (!v) return null;
        const { data } = await admin.from(tabla).select("id").eq("id", String(v)).eq("user_id", user.id).maybeSingle();
        return (data as Any)?.id ?? undefined;
      };
      const [campaignId, chatId] = await Promise.all([suyo("campaigns", body?.campaign_id), suyo("ai_chats", body?.chat_id)]);
      if (campaignId === undefined || chatId === undefined) return json({ error: "Esa campaña ya no existe." }, 404);

      const { count: open } = await admin.from("lead_processing_jobs").select("id", { count: "exact", head: true })
        .eq("user_id", user.id).in("status", ["queued", "processing"]);
      if ((open || 0) >= MAX_OPEN_PER_USER) return json({ error: `Ya tienes ${MAX_OPEN_PER_USER} pedidos en marcha. Espera a que acabe alguno.` }, 429);

      // Quién paga (el cliente o su agencia) y si no paga (equipo / cuentas especiales, del usuario o del pagador).
      const { data: st } = await asUser.rpc("my_credit_status");
      const status = (Array.isArray(st) ? st[0] : st) as { credits?: number; free?: boolean } | null;
      const free = status?.free === true;
      const { data: payerId } = await admin.rpc("lead_credit_payer", { p_user: user.id });
      const payer = String(payerId || user.id);
      const cost = requested * COSTE_LEAD;
      if (!free) {
        const { data: left, error } = await admin.rpc("spend_lead_credits", { p_user: payer, p_amount: cost });
        if (error) throw new Error(error.message);
        if (left === null || left === undefined) return json({ error: `Te faltan coins: necesitas ${cost.toLocaleString("es-ES")} y tienes ${(status?.credits || 0).toLocaleString("es-ES")}.`, code: "no_credits" }, 402);
      }
      const { data: job, error: e2 } = await admin.from("lead_processing_jobs").insert({
        user_id: user.id, payer_user_id: payer, apollo_url: apolloUrl, file_name: fileName, requested,
        credits_charged: free ? 0 : cost, status: "queued", campaign_id: campaignId, chat_id: chatId,
      }).select("*").single();
      if (e2) {
        if (!free) await admin.rpc("refund_lead_credits", { p_user: payer, p_amount: cost });
        throw new Error(e2.message);
      }
      // Bomleads: se manda ya (si falla, el repaso de cada 2 minutos lo vuelve a intentar).
      const key = await providerKey(admin);
      if (key) {
        try { await setProv(admin, (job as Any).id, { status: "pending" }); await submitJob(admin, key, job, 0); }
        catch (e) { console.error("bomleads submit:", (e as Error).message); }
        const { data: fresh } = await admin.from("lead_processing_jobs").select("*").eq("id", (job as Any).id).single();
        return json({ job: fresh || job });
      }
      return json({ job });
    }

    // ── Equipo ────────────────────────────────────────────────────────────────────────────────
    if (!action.startsWith("admin_")) return json({ error: "Acción desconocida." }, 400);
    const { data: staff } = await asUser.rpc("is_staff_caller");
    if (staff !== true) return json({ error: "Solo el equipo puede hacer esto." }, 403);
    const who = String(user.email || "").toLowerCase();

    if (action === "admin_list") {
      let q = admin.from("lead_processing_jobs").select("*").order("created_at", { ascending: false }).limit(300);
      if (body?.status === "open") q = q.in("status", ["queued", "processing"]);
      const { data: jobs, error } = await q;
      if (error) throw new Error(error.message);
      const ids = [...new Set((jobs || []).map((j: Any) => j.user_id))];
      const people: Record<string, { email: string; name: string | null; company: string | null }> = {};
      if (ids.length) {
        const { data: profs } = await admin.from("profiles").select("user_id, full_name, company_name").in("user_id", ids);
        await Promise.all(ids.map(async (id) => {
          const p = (profs || []).find((x: Any) => x.user_id === id) as Any;
          let email = "";
          try { const { data } = await admin.auth.admin.getUserById(id as string); email = data?.user?.email || ""; } catch { /* */ }
          people[id as string] = { email, name: p?.full_name || null, company: p?.company_name || null };
        }));
      }
      const { data: provs } = (jobs || []).length
        ? await admin.from("lead_job_provider").select("job_id, status, sheet_url, error, external_id, sent_at, checked_at, import_offset, next_try_at").in("job_id", (jobs || []).map((j: Any) => j.id))
        : { data: [] };
      const pmap = new Map(((provs || []) as Any[]).map((p) => [p.job_id, p]));
      return json({ jobs: (jobs || []).map((j: Any) => ({ ...j, customer: people[j.user_id] || null, provider: pmap.get(j.id) || null })) });
    }

    // ── Bomleads: la clave (se comprueba con Bomleads antes de guardarla y nunca vuelve al navegador) ──
    if (action === "admin_provider") {
      const { data } = await admin.from("lead_provider").select("api_key, enabled, updated_at, updated_by").eq("id", true).maybeSingle();
      const row = data as Any;
      const k = row?.api_key || ENV_KEY;
      return json({ configured: !!k, enabled: row?.enabled !== false, key_hint: k ? `${String(k).slice(0, 8)}…${row?.api_key ? "" : " (secreto de Supabase)"}` : null, updated_at: row?.updated_at || null, updated_by: row?.updated_by || null });
    }
    if (action === "admin_provider_save") {
      const key = String(body?.api_key || "").trim();
      if (!looksLikeBmlKey(key)) return json({ error: "Esa no parece una clave de Bomleads (empieza por bml_)." }, 400);
      // Un pedido que no existe: 404 = clave buena; 401/403 = clave mala.
      const probe = await bmlGet(key, "00000000-0000-0000-0000-000000000000");
      if (probe.status === 401 || probe.status === 403) return json({ error: "Bomleads dice que esa clave no es válida." }, 400);
      if (probe.status === 0 || probe.status >= 500) return json({ error: "Bomleads no contesta ahora mismo. Prueba en un momento." }, 502);
      const { error } = await admin.from("lead_provider").upsert({ id: true, api_key: key, enabled: true, updated_by: who, updated_at: nowIso() }, { onConflict: "id" });
      if (error) throw new Error(error.message);
      return json({ ok: true, configured: true, enabled: true, key_hint: `${key.slice(0, 8)}…` });
    }
    if (action === "admin_provider_toggle") {
      await admin.from("lead_provider").upsert({ id: true, enabled: !!body?.enabled, updated_by: who, updated_at: nowIso() }, { onConflict: "id" });
      return json({ ok: true, enabled: !!body?.enabled });
    }
    if (action === "admin_provider_remove") {
      await admin.from("lead_provider").delete().eq("id", true);
      return json({ ok: true, configured: !!ENV_KEY, enabled: true, key_hint: ENV_KEY ? `${ENV_KEY.slice(0, 8)}… (secreto de Supabase)` : null });
    }

    const id = String(body?.id || "");
    const { data: job } = await admin.from("lead_processing_jobs").select("*").eq("id", id).maybeSingle();
    if (!job) return json({ error: "Pedido no encontrado." }, 404);
    const j = job as Any;
    const closed = j.status === "completed" || j.status === "failed";
    const touch = (patch: Record<string, unknown>) => admin.from("lead_processing_jobs").update({ ...patch, handled_by: who, updated_at: new Date().toISOString() }).eq("id", id).select("*").single();

    if (action === "admin_provider_retry" || action === "admin_provider_check") {
      if (closed) return json({ error: "Este pedido ya está cerrado." }, 409);
      const key = await providerKey(admin);
      if (!key) return json({ error: "Conecta antes Bomleads (arriba, con la clave de la API)." }, 400);
      const { data: p } = await admin.from("lead_job_provider").select("*").eq("job_id", id).maybeSingle();
      const prov = p as Any;
      if (action === "admin_provider_retry") {
        if (prov?.external_id && (prov.status === "import_error" || prov.status === "completed" || prov.status === "importing")) {
          // Volver a leer el resultado (p. ej. tras hacer pública la hoja).
          await setProv(admin, id, { status: "completed", error: null });
          await importResult(admin, j, { ...prov, status: "completed" });
        } else {
          // Otro pedido en Bomleads (clave de idempotencia nueva si el anterior falló allí).
          const fresh = { ...j, id: prov?.external_id ? `${j.id}-r${(prov?.tries || 0) + 1}` : j.id };
          await setProv(admin, id, { external_id: null, status: "pending", error: null, sheet_url: null, import_offset: 0, next_try_at: null });
          const r = await bmlSubmit(key, fresh);
          const b = parseBmlJob(r.data);
          if (r.ok && b.id) {
            await setProv(admin, id, { external_id: b.id, status: b.status || "queued", tries: (prov?.tries || 0) + 1, sent_at: nowIso(), checked_at: nowIso() });
            await admin.from("lead_processing_jobs").update({ status: "processing", handled_by: BY, updated_at: nowIso() }).eq("id", id);
          } else {
            await setProv(admin, id, { status: "rejected", error: r.ok ? "Bomleads no ha devuelto el número de pedido." : bmlErrorText(r), tries: (prov?.tries || 0) + 1, checked_at: nowIso() });
          }
        }
      } else {
        if (!prov?.external_id) return json({ error: "Este pedido aún no está en Bomleads." }, 400);
        await checkJob(admin, key, j, { ...prov, checked_at: null });
      }
      const { data: pj } = await admin.from("lead_processing_jobs").select("*").eq("id", id).single();
      const { data: pp } = await admin.from("lead_job_provider").select("job_id, status, sheet_url, error, external_id, sent_at, checked_at, import_offset, next_try_at").eq("job_id", id).maybeSingle();
      return json({ job: { ...(pj as Any), provider: pp || null } });
    }

    if (action === "admin_status") {
      const to = String(body?.status || "");
      if (closed) return json({ error: "Este pedido ya está cerrado." }, 409);
      if (to !== "processing" && to !== "queued") return json({ error: "Estado no válido." }, 400);
      const { data, error } = await touch({ status: to });
      if (error) throw new Error(error.message);
      return json({ job: data });
    }

    if (action === "admin_import") {
      if (closed) return json({ error: "Este pedido ya está cerrado." }, 409);
      const rows = Array.isArray(body?.rows) ? body.rows.slice(0, 1000) : [];
      const { added, job: data } = await importRows(admin, j, rows, who);
      return json({ added, skipped: rows.length - added, job: data });
    }

    if (action === "admin_finish" || action === "admin_fail") {
      const fail = action === "admin_fail";
      const { data: r, error } = await admin.rpc("close_lead_job", {
        p_id: id, p_fail: fail, p_reason: String(body?.reason || "").slice(0, 300), p_by: who,
      });
      if (error) throw new Error(error.message);
      const res = r as { error?: string; refunded?: number; delivered?: number };
      if (res?.error === "closed") return json({ error: "Este pedido ya está cerrado." }, 409);
      if (res?.error === "no_results") return json({ error: "Sube antes el archivo de resultados." }, 400);
      if (res?.error) return json({ error: "Pedido no encontrado." }, 404);
      const { data: fresh } = await admin.from("lead_processing_jobs").select("*").eq("id", id).single();
      return json({ job: fresh, refunded: res?.refunded || 0, delivered: res?.delivered || 0 });
    }

    return json({ error: "Acción desconocida." }, 400);
  } catch (e) {
    console.error("lead-processing:", (e as Error).message);
    return json({ error: "No se ha podido completar. Vuelve a intentarlo." }, 500);
  }
});
