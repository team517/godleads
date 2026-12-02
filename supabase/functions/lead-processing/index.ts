// Pedidos de leads (02-12-2026). El cliente pega una búsqueda de Apollo y pulsa "Procesar": se cobra en
// CRÉDITOS (1 crédito = 1 lead, no monedas) y queda un pedido. El equipo (is_staff_caller) lo ve en
// Mensajes › Pedidos de leads, lo saca con Boomleads y sube el CSV: los leads entran en una carpeta del
// cliente y se devuelven los créditos de los leads que no salieron. Si no se puede, se devuelve todo.
//
//   start         (cliente) { apollo_url, requested, file_name }
//   admin_list    (equipo)  { status? }
//   admin_status  (equipo)  { id, status: "processing" | "queued" }
//   admin_import  (equipo)  { id, rows: [{ email, ...columnas }] }   ← en tandas de hasta 1.000
//   admin_finish  (equipo)  { id }
//   admin_fail    (equipo)  { id, reason }
import { createClient } from "npm:@supabase/supabase-js@2.57.2";
import { COSTE_LEAD, LEADS_MAX, LEADS_MIN, esEnlaceApollo } from "../_shared/credits.ts";
import { rowToLead } from "../_shared/lead-orders.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};
// deno-lint-ignore no-explicit-any
type Any = any;
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });
const MAX_OPEN_PER_USER = 5;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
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

  let body: Any = {};
  try { body = await req.json(); } catch { /* sin cuerpo */ }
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
        if (left === null || left === undefined) return json({ error: `Te faltan créditos: necesitas ${cost.toLocaleString("es-ES")} y tienes ${(status?.credits || 0).toLocaleString("es-ES")}.`, code: "no_credits" }, 402);
      }
      const { data: job, error: e2 } = await admin.from("lead_processing_jobs").insert({
        user_id: user.id, payer_user_id: payer, apollo_url: apolloUrl, file_name: fileName, requested,
        credits_charged: free ? 0 : cost, status: "queued",
      }).select("*").single();
      if (e2) {
        if (!free) await admin.rpc("refund_lead_credits", { p_user: payer, p_amount: cost });
        throw new Error(e2.message);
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
      return json({ jobs: (jobs || []).map((j: Any) => ({ ...j, customer: people[j.user_id] || null })) });
    }

    const id = String(body?.id || "");
    const { data: job } = await admin.from("lead_processing_jobs").select("*").eq("id", id).maybeSingle();
    if (!job) return json({ error: "Pedido no encontrado." }, 404);
    const j = job as Any;
    const closed = j.status === "completed" || j.status === "failed";
    const touch = (patch: Record<string, unknown>) => admin.from("lead_processing_jobs").update({ ...patch, handled_by: who, updated_at: new Date().toISOString() }).eq("id", id).select("*").single();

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
      const leads = rows.map(rowToLead).filter(Boolean) as { email: string; custom_fields: Record<string, string> }[];
      // La carpeta del cliente, con el nombre del archivo (se crea con la primera tanda).
      let listId = j.result_list_id as string | null;
      if (!listId) {
        const { data: list, error } = await admin.from("lead_lists").insert({ user_id: j.user_id, name: j.file_name }).select("id").single();
        if (error) throw new Error(error.message);
        listId = (list as Any).id;
        await admin.from("lead_processing_jobs").update({ result_list_id: listId, status: "processing" }).eq("id", id);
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
      if (fresh.length) {
        const { data, error } = await admin.from("leads").insert(fresh.map((l) => ({ user_id: j.user_id, list_id: listId, email: l.email, custom_fields: l.custom_fields }))).select("id");
        if (error) throw new Error(error.message);
        added = (data || []).length;   // los bloqueados los salta el trigger y no cuentan
      }
      // Entregados = correos distintos que hay de verdad en la carpeta (no un contador que se pueda descuadrar).
      const { count } = await admin.from("leads").select("id", { count: "exact", head: true }).eq("list_id", listId);
      const { data, error } = await touch({ enriched: count || 0, status: "processing" });
      if (error) throw new Error(error.message);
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
