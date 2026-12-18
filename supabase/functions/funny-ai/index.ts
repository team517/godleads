// Funny IA (18-12-2026): el agente de la sección /ia.
//   send   → guarda el mensaje del usuario, deja que la IA use sus herramientas (leer métricas,
//            campañas, buzones y el archivo de leads; proponer cambios) y guarda la respuesta.
//   apply  → aplica una acción pendiente (crear campaña, secuencia, opciones, leads, pausar, lanzar).
//   reject → la descarta.
//   feedback / regenerate → votar una respuesta / volver a contestar el último mensaje.
//   add_source → Personalizar Funny › Fuentes: leer una web o guardar un documento de texto.
// Todo lo que toca campañas y leads se hace con la SESIÓN DEL USUARIO (sus permisos, auth.uid()):
// la IA no puede hacer nada que el usuario no pueda hacer a mano. Lanzar/reanudar se confirma salvo
// con piloto automático Y las condiciones de envío aceptadas.
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.2";
import { resolveAiKeyOrPlatform } from "../_shared/ai-key.ts";
import { CAMPAIGN_COPY_SYSTEM } from "../_shared/campaign-copy.ts";
import { FORMATO_TEXTO_PLANO } from "../_shared/sequence-copy.ts";
import {
  MAX_MENSAJES_DIA, MAX_VUELTAS, TOOLS, TOOLS_ESCRITURA, construirAccion, contextoNegocio, detalleAccion, esModo, esUuid,
  grupoRespuesta, necesitaConfirmacion, pasoRazonamiento, sistemaFunnyIA, textoDeHtml, tituloAccion, tituloChat, urlPublica,
  type ActionPayload, type Autonomy, type Modo, type Opciones,
} from "../_shared/funny-ai-rules.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

// deno-lint-ignore no-explicit-any
type Db = any;
type ChatMsg = { role: "system" | "user" | "assistant" | "tool"; content: string | null; tool_calls?: unknown; tool_call_id?: string };

const IMPORT_CHUNK = 1000;
const pct = (a: number, b: number) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0);

function settingsToColumns(s: Opciones): Record<string, unknown> {
  const c: Record<string, unknown> = {};
  if (s.daily_limit !== undefined) c.daily_limit = s.daily_limit;
  if (s.send_start_hour !== undefined) c.send_start_hour = s.send_start_hour;
  if (s.send_end_hour !== undefined) c.send_end_hour = s.send_end_hour;
  if (s.send_days !== undefined) c.send_days = s.send_days;
  if (s.timezone !== undefined) c.timezone = s.timezone;
  if (s.stop_on_reply !== undefined) c.stop_on_reply = s.stop_on_reply;
  if (s.account_tags !== undefined) c.account_tags = s.account_tags;
  return c;
}

/** «juan.perez@acme.com» → «j***@acme.com»: la IA ve el dominio, no el correo de la persona. */
const enmascarar = (e: string) => { const [u, d] = String(e || "").split("@"); return d ? `${(u || "").slice(0, 1)}***@${d}` : "***"; };

// ── Herramientas de lectura ──────────────────────────────────────────────────────────────────

async function metricas(user: Db, uid: string, campanaId: string | null, dias: number) {
  const [{ data: camps }, { data: m, error }] = await Promise.all([
    user.from("campaigns").select("id, name, status, created_at").order("created_at", { ascending: false }).limit(200),
    user.rpc("campaign_metrics_v2", { p_user_id: uid }),
  ]);
  if (error) return { error: "No se pudieron leer las métricas." };
  const byId = new Map(((m || []) as Db[]).map((r: Db) => [r.campaign_id, r]));
  const filas = ((camps || []) as Db[])
    .filter((c: Db) => !campanaId || c.id === campanaId)
    .map((c: Db) => {
      const r = byId.get(c.id) || {};
      const sent = Number(r.sent) || 0, contacted = Number(r.contacted) || 0, replied = Number(r.replied) || 0;
      const bounced = Number(r.bounced) || 0, positive = Number(r.positive) || 0;
      return {
        id: c.id, nombre: c.name, estado: c.status, enviados: sent, contactados: contacted, respuestas: replied,
        positivas: positive, rebotes: bounced, tasa_respuesta: pct(Math.min(replied, contacted), contacted),
        tasa_rebote: pct(bounced, sent + bounced),
      };
    });
  const tot = filas.reduce((a, f) => ({ enviados: a.enviados + f.enviados, contactados: a.contactados + f.contactados, respuestas: a.respuestas + f.respuestas, positivas: a.positivas + f.positivas, rebotes: a.rebotes + f.rebotes }), { enviados: 0, contactados: 0, respuestas: 0, positivas: 0, rebotes: 0 });
  const totales = { ...tot, tasa_respuesta: pct(Math.min(tot.respuestas, tot.contactados), tot.contactados), tasa_rebote: pct(tot.rebotes, tot.enviados + tot.rebotes) };
  let serie: { dia: string; envios: number; respuestas: number }[] | null = null;
  if (campanaId) {
    const { data: d } = await user.rpc("campaign_daily_sends", { p_campaign_id: campanaId, p_days: dias });
    serie = ((d || []) as Db[]).map((x: Db) => ({ dia: String(x.day), envios: Number(x.sends) || 0, respuestas: Number(x.replies) || 0 }));
  }
  return { totales, campanas: filas.slice(0, 25), serie, nota: "Tasa de respuesta = respuestas / contactados. Tasa de rebote = rebotes / (enviados + rebotes)." };
}

async function campanas(user: Db) {
  const { data: camps, error } = await user.from("campaigns").select("id, name, status, created_at, account_tags").order("created_at", { ascending: false }).limit(100);
  if (error) return { error: "No se pudieron leer las campañas." };
  const ids = ((camps || []) as Db[]).map((c: Db) => c.id);
  const [{ data: counts }, { data: steps }] = await Promise.all([
    ids.length ? user.rpc("campaign_lead_counts", { p_campaign_ids: ids }) : { data: [] },
    ids.length ? user.from("campaign_steps").select("campaign_id").in("campaign_id", ids) : { data: [] },
  ]);
  const leads = new Map(((counts || []) as Db[]).map((r: Db) => [r.campaign_id, Number(r.leads_total) || 0]));
  const pasos = new Map<string, number>();
  for (const s of (steps || []) as Db[]) pasos.set(s.campaign_id, (pasos.get(s.campaign_id) || 0) + 1);
  return { campanas: ((camps || []) as Db[]).map((c: Db) => ({ id: c.id, nombre: c.name, estado: c.status, creada: String(c.created_at).slice(0, 10), leads: leads.get(c.id) || 0, correos: pasos.get(c.id) || 0, etiquetas_buzones: c.account_tags || [] })) };
}

async function campana(user: Db, id: string) {
  const { data: c } = await user.from("campaigns").select("id, name, status, daily_limit, send_start_hour, send_end_hour, send_days, timezone, stop_on_reply, account_tags").eq("id", id).maybeSingle();
  if (!c) return { error: "Esa campaña no existe o no es tuya." };
  const [{ data: steps }, { count: cuentas }, { data: counts }] = await Promise.all([
    user.from("campaign_steps").select("step_order, subject, body, delay_days").eq("campaign_id", id).order("step_order"),
    user.from("campaign_accounts").select("id", { count: "exact", head: true }).eq("campaign_id", id),
    user.rpc("campaign_lead_counts", { p_campaign_ids: [id] }),
  ]);
  return {
    id: c.id, nombre: c.name, estado: c.status,
    opciones: { limite_diario: c.daily_limit, hora_inicio: c.send_start_hour, hora_fin: c.send_end_hour, dias_envio: c.send_days, zona_horaria: c.timezone, parar_al_responder: c.stop_on_reply, etiquetas_buzones: c.account_tags || [] },
    buzones_asignados_directos: cuentas || 0,
    leads: Number(((counts || []) as Db[])[0]?.leads_total) || 0,
    secuencia: ((steps || []) as Db[]).map((s: Db) => ({ paso: s.step_order, asunto: s.subject, espera_dias: s.delay_days, cuerpo: String(s.body || "").slice(0, 1500) })),
  };
}

async function buzones(user: Db) {
  const { data, error } = await user.from("email_accounts").select("status, tags");
  if (error) return { error: "No se pudieron leer los buzones." };
  const rows = (data || []) as Db[];
  const tags = new Map<string, { total: number; conectados: number }>();
  for (const r of rows) for (const t of r.tags || []) {
    const x = tags.get(t) || { total: 0, conectados: 0 };
    x.total++; if (r.status === "connected") x.conectados++;
    tags.set(t, x);
  }
  return {
    total: rows.length, conectados: rows.filter((r) => r.status === "connected").length,
    etiquetas: [...tags.entries()].map(([etiqueta, v]) => ({ etiqueta, ...v })).sort((a, b) => b.total - a.total).slice(0, 40),
  };
}

async function archivo(user: Db, id: string) {
  const { data: f } = await user.from("ai_files").select("id, name, columns, row_count, rows").eq("id", id).maybeSingle();
  if (!f) return { error: "No encuentro ese archivo." };
  const ejemplo = ((f.rows || []) as Db[]).slice(0, 3).map((r: Db) => ({ email: enmascarar(r.email), ...(r.custom_fields || {}) }));
  return { id: f.id, nombre: f.name, filas: f.row_count, columnas: f.columns, ejemplo, nota: "Usa como variables {{columna}} solo columnas que existan aquí." };
}

// ── Aplicar acciones (con la sesión del usuario) ─────────────────────────────────────────────

async function importarArchivo(user: Db, campaignId: string, fileId: string): Promise<{ added: number; updated: number }> {
  const { data: f } = await user.from("ai_files").select("rows").eq("id", fileId).maybeSingle();
  if (!f) throw new Error("No encuentro el archivo de leads.");
  const rows = (f.rows || []) as Db[];
  let added = 0, updated = 0;
  for (let i = 0; i < rows.length; i += IMPORT_CHUNK) {
    const { data, error } = await user.rpc("import_campaign_leads", { p_campaign: campaignId, p_rows: rows.slice(i, i + IMPORT_CHUNK) });
    if (error) throw new Error(`No se pudieron subir los leads (${added} añadidos): ${error.message}`);
    added += Number(data?.added) || 0; updated += Number(data?.updated) || 0;
  }
  return { added, updated };
}

async function puedeLanzarse(user: Db, id: string): Promise<string | null> {
  const { data: c } = await user.from("campaigns").select("status, account_tags, admin_paused").eq("id", id).maybeSingle();
  if (!c) return "Esa campaña no existe o no es tuya.";
  if (c.admin_paused) return "Esta campaña está pausada por el administrador: sólo él la reanuda.";
  if (c.status === "active") return "La campaña ya está activa.";
  const [ca, cl, st] = await Promise.all([
    user.from("campaign_accounts").select("id", { count: "exact", head: true }).eq("campaign_id", id),
    user.from("campaign_leads").select("id", { count: "exact", head: true }).eq("campaign_id", id),
    user.from("campaign_steps").select("id", { count: "exact", head: true }).eq("campaign_id", id),
  ]);
  let cuentas = (ca.count || 0) > 0;
  const tags = (c.account_tags || []) as string[];
  if (!cuentas && tags.length) {
    const { count } = await user.from("email_accounts").select("id", { count: "exact", head: true }).overlaps("tags", tags);
    cuentas = (count || 0) > 0;
  }
  if (!cuentas) return "Asigna al menos un buzón (o una etiqueta con buzones) antes de lanzar.";
  if (!(cl.count || 0)) return "La campaña no tiene leads.";
  if (!(st.count || 0)) return "La campaña no tiene correos.";
  return null;
}

async function aplicar(user: Db, userId: string, p: ActionPayload): Promise<Record<string, unknown>> {
  switch (p.kind) {
    case "create_campaign": {
      const { data: c, error } = await user.from("campaigns").insert({ user_id: userId, name: p.name, status: "draft", ...settingsToColumns(p.settings) }).select("id").single();
      if (error || !c) throw new Error(error?.message || "No se pudo crear la campaña.");
      const { error: sErr } = await user.from("campaign_steps").insert(p.steps.map((s, i) => ({ campaign_id: c.id, step_order: i + 1, subject: s.subject, body: s.body, delay_days: s.delay_days, variants: [] })));
      if (sErr) { await user.from("campaigns").delete().eq("id", c.id); throw new Error(`No se pudieron guardar los correos: ${sErr.message}`); }
      let leads = { added: 0, updated: 0 };
      if (p.file_id) leads = await importarArchivo(user, c.id, p.file_id);
      return { campaign_id: c.id, leads_added: leads.added };
    }
    case "update_sequence": {
      const { data: c } = await user.from("campaigns").select("status").eq("id", p.campaign_id).maybeSingle();
      if (!c) throw new Error("Esa campaña no existe o no es tuya.");
      if (c.status === "active") throw new Error("La campaña está activa: páusala antes de cambiar los correos.");
      const { count: enviados } = await user.from("sent_emails").select("id", { count: "exact", head: true }).eq("campaign_id", p.campaign_id);
      if ((enviados || 0) > 0) throw new Error("Esta campaña ya ha enviado correos: cámbialos desde su Secuencia para no romper los hilos.");
      const { data: prev } = await user.from("campaign_steps").select("id").eq("campaign_id", p.campaign_id);
      const { error } = await user.from("campaign_steps").insert(p.steps.map((s, i) => ({ campaign_id: p.campaign_id, step_order: i + 1, subject: s.subject, body: s.body, delay_days: s.delay_days, variants: [] })));
      if (error) throw new Error(error.message);
      const old = ((prev || []) as Db[]).map((x: Db) => x.id);
      if (old.length) { const { error: dErr } = await user.from("campaign_steps").delete().in("id", old); if (dErr) throw new Error(dErr.message); }
      return { campaign_id: p.campaign_id, steps: p.steps.length };
    }
    case "update_settings": {
      const { data, error } = await user.from("campaigns").update(settingsToColumns(p.settings)).eq("id", p.campaign_id).select("id");
      if (error) throw new Error(error.message);
      if (!data?.length) throw new Error("Esa campaña no existe o no es tuya.");
      return { campaign_id: p.campaign_id };
    }
    case "add_leads": {
      const { data: c } = await user.from("campaigns").select("id").eq("id", p.campaign_id).maybeSingle();
      if (!c) throw new Error("Esa campaña no existe o no es tuya.");
      const r = await importarArchivo(user, p.campaign_id, p.file_id);
      return { campaign_id: p.campaign_id, leads_added: r.added, leads_updated: r.updated };
    }
    case "pause_campaign": {
      const { data, error } = await user.from("campaigns").update({ status: "paused" }).eq("id", p.campaign_id).eq("status", "active").select("id");
      if (error) throw new Error(error.message);
      if (!data?.length) throw new Error("La campaña no estaba activa.");
      return { campaign_id: p.campaign_id };
    }
    case "launch_campaign": {
      const motivo = await puedeLanzarse(user, p.campaign_id);
      if (motivo) throw new Error(motivo);
      const { data, error } = await user.from("campaigns").update({ status: "active" }).eq("id", p.campaign_id).select("id");
      if (error) throw new Error(error.message);
      if (!data?.length) throw new Error("No se pudo lanzar la campaña.");
      return { campaign_id: p.campaign_id };
    }
  }
}

function hecho(p: ActionPayload, r: Record<string, unknown>, nombre?: string | null): string {
  const c = nombre ? `«${nombre}»` : "la campaña";
  switch (p.kind) {
    case "create_campaign": return `Hecho: he creado la campaña «${p.name}» en borrador con ${p.steps.length} ${p.steps.length === 1 ? "correo" : "correos"}${Number(r.leads_added) ? ` y ${Number(r.leads_added).toLocaleString("es-ES")} leads` : ""}.`;
    case "update_sequence": return `Hecho: he cambiado la secuencia de ${c} (${p.steps.length} correos).`;
    case "update_settings": return `Hecho: opciones de ${c} actualizadas.`;
    case "add_leads": return `Hecho: ${Number(r.leads_added || 0).toLocaleString("es-ES")} leads nuevos en ${c}${Number(r.leads_updated) ? ` (${r.leads_updated} actualizados)` : ""}.`;
    case "pause_campaign": return `Hecho: ${c} está pausada.`;
    case "launch_campaign": return `Hecho: ${c} está lanzada y empezará a enviar en su horario.`;
  }
}

async function nombreCampana(user: Db, p: ActionPayload): Promise<string | null> {
  if (!("campaign_id" in p)) return null;
  const { data } = await user.from("campaigns").select("name").eq("id", p.campaign_id).maybeSingle();
  return data?.name ?? null;
}

async function filasArchivo(user: Db, p: ActionPayload): Promise<{ leads: number | null; archivo: string | null }> {
  const fid = p.kind === "create_campaign" ? p.file_id : p.kind === "add_leads" ? p.file_id : null;
  if (!fid) return { leads: null, archivo: null };
  const { data } = await user.from("ai_files").select("name, row_count").eq("id", fid).maybeSingle();
  return { leads: data ? Number(data.row_count) || 0 : null, archivo: data?.name ?? null };
}

/** Ejecuta una acción guardada y deja su estado (applied/failed). */
async function ejecutarAccion(admin: Db, user: Db, userId: string, row: Db): Promise<{ ok: boolean; texto: string; result?: Record<string, unknown>; error?: string }> {
  const p = row.payload as ActionPayload;
  const nombre = await nombreCampana(user, p);
  try {
    const result = await aplicar(user, userId, p);
    await admin.from("ai_actions").update({ status: "applied", result, decided_at: new Date().toISOString() }).eq("id", row.id);
    return { ok: true, texto: hecho(p, result, nombre), result };
  } catch (e) {
    const error = (e as Error).message || "No se pudo aplicar.";
    await admin.from("ai_actions").update({ status: "failed", error, decided_at: new Date().toISOString() }).eq("id", row.id);
    return { ok: false, texto: `No he podido aplicarlo: ${error}`, error };
  }
}

// ── Conversación ─────────────────────────────────────────────────────────────────────────────

/** Historial para el modelo: desde un mensaje del usuario, con los pares llamada/respuesta completos. */
function historial(rows: Db[]): ChatMsg[] {
  const msgs: ChatMsg[] = [];
  let start = rows.findIndex((r) => r.role === "user");
  if (start < 0) start = rows.length;
  for (const r of rows.slice(start)) {
    if (r.role === "user") {
      const a = r.attachment;
      const nota = a?.file_id ? `\n\n[Adjunto: archivo de leads «${a.name}», ${a.rows} filas, archivo_id=${a.file_id}]` : "";
      msgs.push({ role: "user", content: `${r.content || ""}${nota}` });
    } else if (r.role === "assistant") {
      msgs.push(r.tool_calls ? { role: "assistant", content: r.content || null, tool_calls: r.tool_calls } : { role: "assistant", content: r.content || "" });
    } else if (r.role === "tool" && r.tool_call_id) {
      msgs.push({ role: "tool", tool_call_id: r.tool_call_id, content: r.content || "" });
    }
  }
  // Una llamada sin todas sus respuestas (se cortó a medias) rompería la petición: se quita.
  const out: ChatMsg[] = [];
  for (let i = 0; i < msgs.length; i++) {
    const m = msgs[i];
    if (m.role === "assistant" && Array.isArray(m.tool_calls)) {
      const ids = (m.tool_calls as Db[]).map((t: Db) => t.id);
      const resp = msgs.slice(i + 1, i + 1 + ids.length);
      if (resp.length !== ids.length || resp.some((x, k) => x.role !== "tool" || x.tool_call_id !== ids[k])) { while (msgs[i + 1]?.role === "tool") i++; continue; }
    }
    if (m.role === "tool" && !out.length) continue;
    out.push(m);
  }
  return out;
}

// ── Herramientas nuevas: respuestas, búsqueda de leads, leer webs, memoria ──────────────────

async function respuestas(user: Db, dias: number, soloInteresados: boolean, buscar: string) {
  const desde = new Date(Date.now() - dias * 86_400_000).toISOString();
  let q = user.from("inbox_messages")
    .select("from_email, from_name, subject, body_text, received_at, labels, campaign_id")
    .eq("is_archived", false).or("lead_id.not.is.null,campaign_id.not.is.null")
    .gte("received_at", desde).order("received_at", { ascending: false }).limit(300);
  const b = buscar.replace(/[%,()]/g, " ").trim().slice(0, 60);
  if (b) q = q.or(`from_email.ilike.%${b}%,from_name.ilike.%${b}%,subject.ilike.%${b}%`);
  const { data, error } = await q;
  if (error) return { error: "No se pudieron leer las respuestas." };
  // Sin rebotes ni avisos automáticos de servidor.
  const rows = ((data || []) as Db[]).filter((m: Db) => !/mailer-daemon|postmaster|no-?reply/i.test(String(m.from_email || "")));
  const ids = [...new Set(rows.map((m: Db) => m.campaign_id).filter(Boolean))];
  const { data: camps } = ids.length ? await user.from("campaigns").select("id, name").in("id", ids) : { data: [] };
  const nombre = new Map(((camps || []) as Db[]).map((c: Db) => [c.id, c.name]));
  const cuenta = { interesados: 0, preguntas: 0, otras: 0, no_interesados: 0 };
  const lista = rows.map((m: Db) => {
    const g = grupoRespuesta(m.labels);
    cuenta[g]++;
    return {
      de: m.from_name || String(m.from_email || "").split("@")[0], email: m.from_email, empresa: String(m.from_email || "").split("@")[1] || "",
      campana: nombre.get(m.campaign_id) || null, etiqueta: (m.labels || []).join(", ") || "Sin clasificar", grupo: g,
      fecha: String(m.received_at).slice(0, 16).replace("T", " "), asunto: String(m.subject || "").slice(0, 120),
      extracto: String(m.body_text || "").replace(/\s+/g, " ").trim().slice(0, 400),
    };
  });
  const elegidas = (soloInteresados ? lista.filter((x) => x.grupo === "interesados") : lista).slice(0, 25);
  return { dias, total: lista.length, recuento: cuenta, respuestas: elegidas, nota: "Para contestar, escribe el borrador: el usuario lo envía desde la Unibox." };
}

const MAX_WEB_BYTES = 1_500_000;
/** Lee una web pública siguiendo como mucho 3 redirecciones, cada una comprobada. */
async function leerWeb(raw: unknown): Promise<{ url: string; title: string; text: string } | { error: string }> {
  let u = urlPublica(raw);
  if (!u) return { error: "Esa dirección no es una web pública válida." };
  for (let salto = 0; salto < 4; salto++) {
    let r: Response;
    try {
      r = await fetch(u.toString(), { redirect: "manual", signal: AbortSignal.timeout(9000), headers: { "User-Agent": "Mozilla/5.0 (compatible; FunnyleadsBot/1.0)", "Accept": "text/html,text/plain;q=0.9,*/*;q=0.5", "Accept-Language": "es,en;q=0.8" } });
    } catch { return { error: `No he podido abrir ${u.hostname}.` }; }
    if (r.status >= 300 && r.status < 400) {
      const loc = r.headers.get("location");
      let next: URL | null = null;
      try { next = loc ? urlPublica(new URL(loc, u).toString()) : null; } catch { next = null; }
      if (!next) return { error: "La web redirige a una dirección que no puedo abrir." };
      u = next; continue;
    }
    if (!r.ok) return { error: `La web respondió con un error (${r.status}).` };
    const tipo = r.headers.get("content-type") || "";
    if (!/text\/html|text\/plain|application\/xhtml/i.test(tipo)) return { error: "Esa dirección no es una página de texto." };
    const reader = r.body?.getReader();
    if (!reader) return { error: "La web no devolvió contenido." };
    const chunks: Uint8Array[] = []; let n = 0;
    while (n < MAX_WEB_BYTES) { const { done, value } = await reader.read(); if (done || !value) break; chunks.push(value); n += value.length; }
    try { await reader.cancel(); } catch { /* ya cerrado */ }
    const buf = new Uint8Array(n); let o = 0; for (const c of chunks) { buf.set(c.subarray(0, Math.min(c.length, n - o)), o); o += c.length; if (o >= n) break; }
    const html = new TextDecoder("utf-8", { fatal: false }).decode(buf);
    const t = /text\/plain/i.test(tipo) ? { title: "", text: html.slice(0, 20000) } : textoDeHtml(html);
    if (!t.text.trim()) return { error: "No he encontrado texto en esa página." };
    return { url: u.toString(), title: t.title, text: t.text };
  }
  return { error: "Demasiadas redirecciones." };
}

const MAX_MEMORIAS = 100;
async function recordar(admin: Db, uid: string, texto: string, porUsuario: boolean) {
  const t = texto.replace(/\s+/g, " ").trim().slice(0, 160);
  if (t.length < 3) return { error: "No hay nada que recordar." };
  const { count } = await admin.from("ai_memories").select("id", { count: "exact", head: true }).eq("user_id", uid);
  if ((count || 0) >= MAX_MEMORIAS) return { error: "La memoria está llena: el usuario puede borrar recuerdos en Personalizar Funny › Memoria." };
  const { data: dup } = await admin.from("ai_memories").select("id").eq("user_id", uid).ilike("text", t).limit(1);
  if (dup?.length) return { estado: "ya_lo_sabía" };
  await admin.from("ai_memories").insert({ user_id: uid, text: t, origin: porUsuario ? "user" : "funny" });
  return { estado: "guardado" };
}

async function llamarModelo(ai: { apiKey: string; baseUrl: string; model: string }, messages: ChatMsg[]) {
  const r = await fetch(`${ai.baseUrl}/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${ai.apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: ai.model, messages, tools: TOOLS, tool_choice: "auto", temperature: 0.5, max_tokens: 3500 }),
  });
  if (r.status === 429) throw new Error("La IA está saturada ahora mismo. Prueba en un minuto.");
  if (r.status === 401) throw new Error("La clave de IA no es válida. Revísala en Ajustes › IA.");
  if (r.status === 402) throw new Error("La cuenta de IA no tiene saldo.");
  if (!r.ok) throw new Error("La IA no ha respondido. Inténtalo de nuevo.");
  const d = await r.json();
  return d?.choices?.[0]?.message as { content?: string | null; tool_calls?: Db[] } | undefined;
}

type Ctx = { admin: Db; user: Db; uid: string; auth: string };

/** Contesta en un chat: la IA usa sus herramientas y deja su respuesta (con el tiempo y los pasos). */
async function responder(c: Ctx, chatId: string, modo: Modo | null) {
  const { admin, user, uid, auth } = c;
  const inicio = Date.now();
  const [{ data: settings }, { data: rows }, { data: fuentes }, { data: memorias }] = await Promise.all([
    admin.from("ai_settings").select("*").eq("user_id", uid).maybeSingle(),
    admin.from("ai_messages").select("role, content, tool_calls, tool_call_id, attachment").eq("chat_id", chatId).eq("hidden", false).order("created_at", { ascending: false }).limit(40),
    admin.from("ai_sources").select("name, kind, content").eq("user_id", uid).order("created_at").limit(20),
    admin.from("ai_memories").select("text").eq("user_id", uid).order("created_at", { ascending: false }).limit(40),
  ]);
  const autonomy: Autonomy = settings?.autonomy === "full" ? "full" : "confirm";
  const terms = !!settings?.autopilot_terms_at;
  const ai = await resolveAiKeyOrPlatform(auth);
  if (ai === "unauthorized") throw new Error("No autorizado");
  if (!ai.apiKey) throw new Error("La IA no está configurada.");

  const hoyTxt = new Date().toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Madrid" });
  const negocio = contextoNegocio(settings, (fuentes || []) as Db[], ((memorias || []) as Db[]).map((m: Db) => m.text));
  const messages: ChatMsg[] = [
    { role: "system", content: sistemaFunnyIA({ autonomy, autopilotTerms: terms, hoy: hoyTxt, negocio, copy: CAMPAIGN_COPY_SYSTEM, formato: FORMATO_TEXTO_PLANO, modo }) },
    ...historial(((rows || []) as Db[]).reverse()),
  ];

  const cards: Record<string, unknown>[] = [];
  const actionIds: string[] = [];
  const pasos: string[] = [];
  let final = "";
  for (let vuelta = 0; vuelta < MAX_VUELTAS; vuelta++) {
    const ultima = vuelta === MAX_VUELTAS - 1;
    const m = await llamarModelo(ai, ultima ? [...messages, { role: "system", content: "Contesta ya al usuario con lo que tienes, sin más herramientas." }] : messages);
    if (!m) throw new Error("La IA no ha respondido.");
    const calls = Array.isArray(m.tool_calls) ? m.tool_calls.filter((t: Db) => t?.function?.name).slice(0, 6) : [];
    if (!calls.length || ultima) { final = (m.content || "").trim(); break; }

    const tool_calls = calls.map((t: Db) => ({ id: String(t.id), type: "function", function: { name: String(t.function.name), arguments: String(t.function.arguments || "{}") } }));
    messages.push({ role: "assistant", content: m.content || null, tool_calls });
    await admin.from("ai_messages").insert({ chat_id: chatId, user_id: uid, role: "assistant", content: m.content || "", tool_calls });

    for (const t of tool_calls) {
      let args: Record<string, unknown> = {};
      try { args = JSON.parse(t.function.arguments || "{}"); } catch { args = {}; }
      let out: unknown;
      const name = t.function.name;
      if (name === "ver_metricas") {
        const campId = esUuid(args.campana_id) ? String(args.campana_id) : null;
        const r = await metricas(user, uid, campId, Math.max(7, Math.min(90, Number(args.dias) || 30)));
        out = r;
        if (!("error" in r)) cards.push({ type: "metrics", campaign_id: campId, ...r });
      } else if (name === "ver_campanas") out = await campanas(user);
      else if (name === "ver_campana") out = esUuid(args.campana_id) ? await campana(user, String(args.campana_id)) : { error: "campana_id no válido" };
      else if (name === "ver_buzones") out = await buzones(user);
      else if (name === "ver_archivo") out = esUuid(args.archivo_id) ? await archivo(user, String(args.archivo_id)) : { error: "archivo_id no válido" };
      else if (name === "ver_respuestas") {
        const r = await respuestas(user, Math.max(1, Math.min(30, Number(args.dias) || 7)), args.solo_interesados === true, String(args.buscar || ""));
        out = r;
        if (!("error" in r)) cards.push({ type: "replies", dias: r.dias, total: r.total, recuento: r.recuento, top: r.respuestas.slice(0, 4).map((x) => ({ de: x.de, empresa: x.empresa, campana: x.campana, etiqueta: x.etiqueta, grupo: x.grupo })) });
      } else if (name === "buscar_leads") {
        const lista = (v: unknown) => (Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean).slice(0, 8) : []);
        const descripcion = String(args.descripcion || "").replace(/\s+/g, " ").trim().slice(0, 300);
        if (!descripcion) out = { error: "Falta la descripción del cliente ideal." };
        else {
          const cantidad = Math.max(10, Math.min(5000, Math.round(Number(args.cantidad) || 100)));
          cards.push({ type: "leads", descripcion, cargos: lista(args.cargos), sectores: lista(args.sectores), ubicaciones: lista(args.ubicaciones), cantidad });
          out = { estado: "búsqueda_preparada", nota: "El usuario la abre en el buscador con un clic («Buscar estos leads»). No digas que ya has encontrado leads." };
        }
      } else if (name === "leer_web") {
        const r = await leerWeb(args.url);
        out = "error" in r ? r : { url: r.url, titulo: r.title, texto: r.text.slice(0, 7000) };
        if (!("error" in r)) cards.push({ type: "web", url: r.url, title: r.title || new URL(r.url).hostname });
      } else if (name === "recordar") {
        out = await recordar(admin, uid, String(args.texto || ""), args.pedido_por_usuario === true);
        if ((out as Db).estado === "guardado") cards.push({ type: "memory", text: String(args.texto || "").replace(/\s+/g, " ").trim().slice(0, 160) });
      } else if (TOOLS_ESCRITURA.has(name)) {
        const p = construirAccion(name, args);
        if ("error" in p) out = { error: p.error };
        else {
          const nombre = await nombreCampana(user, p);
          if ("campaign_id" in p && !nombre) out = { error: "Esa campaña no existe o no es tuya. Usa ver_campanas." };
          else {
            const auto = !necesitaConfirmacion(p.kind, autonomy, terms);
            const { data: row } = await admin.from("ai_actions").insert({ chat_id: chatId, user_id: uid, kind: p.kind, title: tituloAccion(p, nombre), payload: p, auto }).select("*").single();
            if (!row) out = { error: "No se pudo guardar la acción." };
            else {
              actionIds.push(row.id);
              const extra = await filasArchivo(user, p);
              const previo = p.kind === "update_sequence" ? await palabrasActuales(user, p.campaign_id) : null;
              cards.push({ type: "action", action_id: row.id, detail: detalleAccion(p, extra), leads: extra.leads, archivo: extra.archivo, previo });
              if (auto) {
                const r = await ejecutarAccion(admin, user, uid, row);
                out = r.ok ? { estado: "aplicada", resultado: r.result, resumen: r.texto } : { estado: "fallida", error: r.error };
              } else {
                out = { estado: "pendiente_de_aprobar", accion_id: row.id, nota: "El usuario la verá en una tarjeta con «Aprobar»." };
              }
            }
          }
        }
      } else out = { error: `Herramienta desconocida: ${name}` };
      pasos.push(pasoRazonamiento(name, args, !(out && typeof out === "object" && "error" in (out as Db))));
      const content = JSON.stringify(out).slice(0, 12000);
      messages.push({ role: "tool", tool_call_id: t.id, content });
      await admin.from("ai_messages").insert({ chat_id: chatId, user_id: uid, role: "tool", tool_call_id: t.id, content });
    }
  }

  if (!final && !cards.length) final = "No he sabido qué contestar. ¿Me lo cuentas de otra forma?";
  const meta = { ms: Date.now() - inicio, steps: [...new Set(pasos)].slice(0, 8) };
  const { data: assistantMsg } = await admin.from("ai_messages").insert({ chat_id: chatId, user_id: uid, role: "assistant", content: final, cards: cards.length ? cards : null, meta }).select(MSG_COLS).single();
  await admin.from("ai_chats").update({ updated_at: new Date().toISOString() }).eq("id", chatId);
  const { data: acts } = actionIds.length ? await admin.from("ai_actions").select(ACT_COLS).in("id", actionIds) : { data: [] };
  return { message: assistantMsg, actions: acts || [] };
}

const MSG_COLS = "id, role, content, cards, attachment, meta, feedback, created_at";
const ACT_COLS = "id, chat_id, kind, title, status, auto, payload, result, error, created_at, decided_at";

/** Palabras de cada correo actual de la campaña (para «142 → 74 palabras»). */
async function palabrasActuales(user: Db, campaignId: string): Promise<number[] | null> {
  const { data } = await user.from("campaign_steps").select("body").eq("campaign_id", campaignId).order("step_order");
  const l = ((data || []) as Db[]).map((s: Db) => String(s.body || "").replace(/<[^>]+>/g, " ").split(/\s+/).filter(Boolean).length);
  return l.length ? l : null;
}

function inicioDelDia(): string { const d = new Date(); d.setHours(0, 0, 0, 0); return d.toISOString(); }

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);
  const auth = req.headers.get("Authorization") || "";
  const url = Deno.env.get("SUPABASE_URL")!;
  const user = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } });
  const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  const { data: ud } = await user.auth.getUser();
  const uid = ud?.user?.id;
  if (!uid) return json({ error: "No autorizado" }, 401);
  const ctx: Ctx = { admin, user, uid, auth };

  const body = await req.json().catch(() => ({} as Record<string, unknown>));
  const action = String(body.action || "");

  try {
    // ── Aprobar / rechazar una acción pendiente ──
    if (action === "apply" || action === "reject") {
      if (!esUuid(body.action_id)) return json({ error: "Acción no válida" }, 400);
      const { data: row } = await admin.from("ai_actions").select("*").eq("id", body.action_id).eq("user_id", uid).maybeSingle();
      if (!row) return json({ error: "Acción no encontrada" }, 404);
      if (row.status !== "pending") return json({ error: "Esta acción ya está decidida", status: row.status }, 409);
      if (action === "apply" && row.kind === "launch_campaign" && body.accept_terms !== true) return json({ error: "Acepta las condiciones de envío para lanzar." }, 400);
      // Se marca como decidida ANTES de ejecutarla: dos clics no la aplican dos veces.
      const { data: lock } = await admin.from("ai_actions").update({ status: action === "reject" ? "rejected" : "applied", decided_at: new Date().toISOString() }).eq("id", row.id).eq("status", "pending").select("id");
      if (!lock?.length) return json({ error: "Esta acción ya está decidida" }, 409);
      let texto: string;
      let ok = true;
      if (action === "reject") texto = `Rechazado: ${row.title}.`;
      else { const r = await ejecutarAccion(admin, user, uid, row); texto = r.texto; ok = r.ok; }
      const { data: msg } = await admin.from("ai_messages").insert({ chat_id: row.chat_id, user_id: uid, role: "assistant", content: texto }).select(MSG_COLS).single();
      await admin.from("ai_chats").update({ updated_at: new Date().toISOString() }).eq("id", row.chat_id);
      const { data: fresh } = await admin.from("ai_actions").select(ACT_COLS).eq("id", row.id).single();
      return json({ ok, action: fresh, message: msg });
    }

    // ── Votar una respuesta ──
    if (action === "feedback") {
      if (!esUuid(body.message_id)) return json({ error: "Mensaje no válido" }, 400);
      const v = body.value === 1 || body.value === -1 ? body.value : null;
      const { data } = await admin.from("ai_messages").update({ feedback: v }).eq("id", body.message_id).eq("user_id", uid).eq("role", "assistant").select("id");
      if (!data?.length) return json({ error: "Mensaje no encontrado" }, 404);
      return json({ ok: true });
    }

    // ── Fuentes: leer una web o guardar un documento de texto ──
    if (action === "add_source") {
      const { count } = await admin.from("ai_sources").select("id", { count: "exact", head: true }).eq("user_id", uid);
      if ((count || 0) >= 20) return json({ error: "Como mucho 20 fuentes. Borra alguna para añadir otra." }, 400);
      let row: Record<string, unknown>;
      if (typeof body.url === "string" && body.url.trim()) {
        const r = await leerWeb(body.url);
        if ("error" in r) return json({ error: r.error }, 400);
        const host = new URL(r.url).hostname.replace(/^www\./, "");
        const nombre = `${host}${new URL(r.url).pathname.replace(/\/$/, "")}`.slice(0, 120);
        const palabras = r.text.split(/\s+/).filter(Boolean).length;
        row = { user_id: uid, kind: "web", name: nombre, detail: `${palabras.toLocaleString("es-ES")} palabras leídas`, content: r.text.slice(0, 60000) };
      } else {
        const name = String(body.name || "").trim().slice(0, 120);
        const text = String(body.text || "").replace(/\u0000/g, "").trim().slice(0, 60000);
        if (!name || text.length < 20) return json({ error: "El documento está vacío o no se ha podido leer." }, 400);
        const pages = Number(body.pages) > 0 ? Math.round(Number(body.pages)) : 0;
        row = { user_id: uid, kind: "file", name, detail: pages ? `${pages} ${pages === 1 ? "página" : "páginas"}` : `${text.split(/\s+/).length.toLocaleString("es-ES")} palabras`, content: text };
      }
      const { data, error } = await admin.from("ai_sources").insert(row).select("id, kind, name, detail, created_at").single();
      if (error) throw new Error("No se pudo guardar la fuente.");
      return json({ source: data });
    }

    if (action !== "send" && action !== "regenerate") return json({ error: "Acción no válida" }, 400);

    const { count: hoy } = await admin.from("ai_messages").select("id", { count: "exact", head: true }).eq("user_id", uid).eq("role", "user").gte("created_at", inicioDelDia());
    if ((hoy || 0) >= MAX_MENSAJES_DIA) return json({ error: `Has llegado al máximo de ${MAX_MENSAJES_DIA} mensajes de hoy. Mañana sigues.` }, 429);
    const modo = esModo(body.mode) ? body.mode : null;

    // ── Volver a contestar el último mensaje ──
    if (action === "regenerate") {
      if (!esUuid(body.chat_id)) return json({ error: "Chat no válido" }, 400);
      const { count: rehechos } = await admin.from("ai_messages").select("id", { count: "exact", head: true }).eq("user_id", uid).eq("role", "assistant").eq("hidden", true).gte("created_at", inicioDelDia());
      if ((rehechos || 0) >= MAX_MENSAJES_DIA * 3) return json({ error: "Has regenerado demasiadas respuestas hoy." }, 429);
      const { data: last } = await admin.from("ai_messages").select("id, created_at").eq("chat_id", body.chat_id).eq("user_id", uid).eq("role", "user").eq("hidden", false).order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (!last) return json({ error: "No hay nada que regenerar" }, 400);
      await admin.from("ai_messages").update({ hidden: true }).eq("chat_id", body.chat_id).gt("created_at", last.created_at).neq("role", "user");
      await admin.from("ai_actions").update({ status: "rejected", decided_at: new Date().toISOString() }).eq("chat_id", body.chat_id).eq("status", "pending").gt("created_at", last.created_at);
      const r = await responder(ctx, String(body.chat_id), modo);
      return json({ chat_id: body.chat_id, messages: [r.message].filter(Boolean), actions: r.actions });
    }

    // ── Mensaje nuevo ──
    const text = String(body.text || "").trim().slice(0, 4000);
    const fileId = esUuid(body.file_id) ? body.file_id : null;
    if (!text && !fileId) return json({ error: "Escribe algo" }, 400);

    let chatId = esUuid(body.chat_id) ? String(body.chat_id) : null;
    if (chatId) {
      const { data: ch } = await admin.from("ai_chats").select("id").eq("id", chatId).eq("user_id", uid).maybeSingle();
      if (!ch) return json({ error: "Chat no encontrado" }, 404);
    } else {
      const { data: ch, error } = await admin.from("ai_chats").insert({ user_id: uid, title: tituloChat(text || "Leads adjuntos") }).select("id").single();
      if (error || !ch) throw new Error("No se pudo crear el chat");
      chatId = ch.id;
    }

    let attachment: Record<string, unknown> | null = null;
    if (fileId) {
      const { data: f } = await admin.from("ai_files").select("id, name, row_count").eq("id", fileId).eq("user_id", uid).maybeSingle();
      if (!f) return json({ error: "Archivo no encontrado" }, 404);
      attachment = { file_id: f.id, name: f.name, rows: f.row_count };
    }
    const { data: userMsg } = await admin.from("ai_messages").insert({ chat_id: chatId, user_id: uid, role: "user", content: text, attachment }).select(MSG_COLS).single();
    const r = await responder(ctx, chatId!, modo);
    return json({ chat_id: chatId, messages: [userMsg, r.message].filter(Boolean), actions: r.actions });
  } catch (e) {
    console.error("[funny-ai]", action, (e as Error)?.message);
    return json({ error: (e as Error)?.message || "Error inesperado" }, 500);
  }
});
