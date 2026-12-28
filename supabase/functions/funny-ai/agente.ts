// El trabajo de Funny IA (18-12-2026; desde el 28-12-2026 también cambia cosas): sus herramientas, la conversación y
// el permiso. Vive aparte de index.ts para probarlo entero contra una base simulada. Lo que escribe pasa por el motor de
// ia-modificaciones: se guarda, se vuelve a leer para comprobar que quedó como se pidió, y se puede deshacer.
import { CAMPAIGN_COPY_SYSTEM } from "../_shared/campaign-copy.ts";
import { FORMATO_TEXTO_PLANO } from "../_shared/sequence-copy.ts";
import {
  MAX_VUELTAS, TOOLS_ESCRITURA, construirAccion, contextoNegocio, detalleAccion, miles, esUuid, grupoRespuesta, necesitaConfirmacion,
  pasoRazonamiento, sistemaFunnyIA, textoDeHtml, tituloAccion, urlPublica, type ActionPayload, type Autonomy, type Modo, type Opciones,
} from "../_shared/funny-ai-rules.ts";
import { DEL_MOTOR, TOOLS_FUNNY, cambiaAlgo, seApruebaSola, siempreConfirma } from "../_shared/funny-ai-tools.ts";
import { enInfinitivo, escenaDe, textoPaso, type Escena, type EventoFunny, type Nombres } from "../_shared/funny-hace.ts";
import { dichoAplicado, estadoCambiosTexto, variantesDePaso } from "../_shared/ia-mod.ts";
import { readState, versionsOf } from "../_shared/step-variants.ts";
import { leerRemitentes, textoRemitentes } from "../_shared/version-senders.ts";
import { CUBO_CAPTURAS, PAUTA_CAPTURAS, aDataUrl, capturasALaVista, conCapturas, type ParteMsg } from "../_shared/funny-capturas.ts";
import { confirmarCambio, contarEscritura, ejecutar, textoFinal, type Tarjeta, type Turno } from "../ia-modificaciones/agente.ts";

// deno-lint-ignore no-explicit-any
export type Db = any;
type ChatMsg = { role: "system" | "user" | "assistant" | "tool"; content: string | null | ParteMsg[]; tool_calls?: unknown; tool_call_id?: string };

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
    user.from("campaign_steps").select("*").eq("campaign_id", id).order("step_order"),
    user.from("campaign_accounts").select("id", { count: "exact", head: true }).eq("campaign_id", id),
    user.rpc("campaign_lead_counts", { p_campaign_ids: [id] }),
  ]);
  return {
    id: c.id, nombre: c.name, estado: c.status,
    opciones: { limite_diario: c.daily_limit, hora_inicio: c.send_start_hour, hora_fin: c.send_end_hour, dias_envio: c.send_days, zona_horaria: c.timezone, parar_al_responder: c.stop_on_reply, etiquetas_buzones: c.account_tags || [] },
    buzones_asignados_directos: cuentas || 0,
    leads: Number(((counts || []) as Db[])[0]?.leads_total) || 0,
    secuencia: ((steps || []) as Db[]).map((s: Db, i: number) => ({
      step_id: s.id, posicion: i + 1, asunto: s.subject, espera_dias: s.delay_days, cuerpo: String(s.body || "").slice(0, 1500),
      ...(leerRemitentes(s.senders) ? { la_A_solo_la_envian: textoRemitentes(leerRemitentes(s.senders)) } : {}),
      ...(variantesDePaso(s).length ? { versiones: versionsOf(readState(s)).filter((v) => v.slot > 0).map((v) => ({ letra: v.label, encendida: v.enabled, asunto: v.variant?.subject || "", cuerpo: String(v.variant?.body || "").slice(0, 1200), la_envian: textoRemitentes(leerRemitentes(v.variant?.senders, v.variant?.tag_filter)) })) } : {}),
    })),
  };
}

async function buzones(user: Db) {
  const rows: Db[] = [];
  for (let off = 0; ; off += 1000) {
    const { data, error } = await user.from("email_accounts").select("id, status, tags, first_name").order("id").range(off, off + 999);
    if (error) return { error: "No se pudieron leer los buzones." };
    rows.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  const personas = new Map<string, number>();
  for (const r of rows) { const n = String(r.first_name || "").trim(); if (n) personas.set(n, (personas.get(n) || 0) + 1); }
  const tags = new Map<string, { total: number; conectados: number }>();
  for (const r of rows) for (const t of r.tags || []) {
    const x = tags.get(t) || { total: 0, conectados: 0 };
    x.total++; if (r.status === "connected") x.conectados++;
    tags.set(t, x);
  }
  return {
    total: rows.length, conectados: rows.filter((r) => r.status === "connected").length,
    etiquetas: [...tags.entries()].map(([etiqueta, v]) => ({ etiqueta, ...v })).sort((a, b) => b.total - a.total).slice(0, 40),
    personas: [...personas.entries()].map(([nombre, cuentas]) => ({ nombre, cuentas })).sort((a, b) => b.cuentas - a.cuentas).slice(0, 40),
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

// ── Leads: listas, descargas y mover entre campañas ─────────────────────────────────────────

const LEADS_TANDA = 2000;
/** Hasta aquí llega un turno; lo que falte se dice (y se sigue pidiéndolo otra vez: no repite a nadie). */
const LEADS_PLAZO_MS = 70_000;

/** Llama por tandas a una función de la base hasta que no quede nada (o se llegue al tope). */
async function porTandas(user: Db, fn: string, args: Record<string, unknown>, tope: number | null): Promise<{ n: number; completo: boolean }> {
  const fin = Date.now() + LEADS_PLAZO_MS;
  let n = 0;
  while (tope === null || n < tope) {
    if (Date.now() > fin) return { n, completo: false };
    const { data, error } = await user.rpc(fn, { ...args, p_max: Math.min(LEADS_TANDA, tope === null ? LEADS_TANDA : tope - n) });
    if (error) throw new Error(n ? `Se cortó a medias: ${miles(n)} leads sí están; pídemelo otra vez y sigo con el resto.` : /no encontrad/.test(error.message) ? "No encuentro esa lista o campaña entre las tuyas." : "No se han podido mover los leads. Vuelve a intentarlo.");
    const hechos = Number(data?.added) || 0;
    if (!hechos) break;
    n += hechos;
  }
  return { n, completo: true };
}
const enCampana = async (user: Db, id: string): Promise<number> => { const { count } = await user.from("campaign_leads").select("id", { count: "exact", head: true }).eq("campaign_id", id); return count || 0; };
const monedas = async (user: Db): Promise<{ gratis: boolean; tiene: number }> => { const { data } = await user.rpc("my_credit_status"); const s = Array.isArray(data) ? data[0] : data; return { gratis: s?.free === true, tiene: Number(s?.credits) || 0 }; };

async function listaEnCampana(user: Db, listId: string, campaignId: string) {
  const move_id = crypto.randomUUID();
  const antes = await enCampana(user, campaignId);
  const r = await porTandas(user, "list_to_campaign", { p_list: listId, p_campaign: campaignId, p_move: move_id }, null);
  const ahora = await enCampana(user, campaignId);
  if (ahora < antes + r.n) throw new Error("Los leads no han quedado todos dentro: vuelve a pedírmelo.");
  return { leads_added: r.n, total: ahora, completo: r.completo, move_id: r.n ? move_id : null };
}

async function verListas(user: Db) {
  const [{ data: listas, error }, { data: jobs }, coins] = await Promise.all([
    user.from("lead_lists").select("id, name, created_at, leads(count)").order("created_at", { ascending: false }).limit(80),
    user.from("lead_processing_jobs").select("file_name, requested, enriched, status, campaign_id, campaign_added, error, created_at").order("created_at", { ascending: false }).limit(12),
    monedas(user),
  ]);
  if (error) return { error: "No se pudieron leer las listas." };
  const EST: Record<string, string> = { queued: "en cola", processing: "buscando", completed: "terminada", failed: "sin resultado" };
  return {
    coins: coins.gratis ? "ilimitados" : coins.tiene,
    listas: ((listas || []) as Db[]).map((l: Db) => ({ id: l.id, nombre: l.name, leads: Number(l.leads?.[0]?.count) || 0 })),
    descargas: ((jobs || []) as Db[]).map((j: Db) => ({ nombre: j.file_name, pedidos: j.requested, encontrados: j.enriched, estado: EST[j.status] || j.status, pedida: String(j.created_at).slice(0, 16).replace("T", " "), ...(j.campaign_id ? { campana_id: j.campaign_id, dentro_de_la_campana: j.campaign_added } : {}), ...(j.error ? { motivo: j.error } : {}) })),
  };
}

async function verLeads(user: Db, a: Record<string, unknown>) {
  const camp = esUuid(a.campana_id) ? String(a.campana_id) : null, lista = esUuid(a.lista_id) ? String(a.lista_id) : null;
  if (!camp && !lista) return { error: "Di de qué campaña o de qué lista (campana_id o lista_id)." };
  const muestra = camp
    ? await user.from("campaign_leads").select("leads!inner(email, custom_fields)").eq("campaign_id", camp).limit(60)
    : await user.from("leads").select("email, custom_fields").eq("list_id", lista).limit(60);
  if (muestra.error) return { error: "No se pudieron leer los leads." };
  const filas = ((muestra.data || []) as Db[]).map((x: Db) => (camp ? x.leads : x)).filter(Boolean);
  const columnas = [...new Set(filas.flatMap((f: Db) => Object.keys(f.custom_fields || {})))].slice(0, 60);
  const campo = String(a.campo || "").trim(), contiene = String(a.contiene || "").trim();
  let estado: Db = null;
  if (camp) estado = (await user.rpc("campaign_leads_estado", { p_campaign: camp })).data;
  else { const { count } = await user.from("leads").select("id", { count: "exact", head: true }).eq("list_id", lista); estado = { total: count || 0 }; }
  let cumplen: number | undefined;
  if (campo && contiene) {
    if (campo !== "email" && !columnas.includes(campo)) return { error: `No hay ninguna columna «${campo}». Las que hay: ${columnas.join(", ")}.` };
    if (camp) cumplen = Number((await user.rpc("move_campaign_leads", { p_from: camp, p_to: null, p_max: 0, p_campo: campo, p_valor: contiene })).data?.disponibles) || 0;
    else { const { count } = await user.from("leads").select("id", { count: "exact", head: true }).eq("list_id", lista).ilike(campo === "email" ? "email" : `custom_fields->>${campo}`, `%${contiene}%`); cumplen = count || 0; }
  }
  return {
    ...estado, columnas,
    ejemplos: filas.slice(0, 3).map((f: Db) => ({ email: enmascarar(f.email), ...Object.fromEntries(Object.entries(f.custom_fields || {}).slice(0, 25).map(([k, v]) => [k, String(v).slice(0, 80)])) })),
    ...(cumplen !== undefined ? { [camp ? "cumplen_y_sin_escribirles" : "cumplen"]: cumplen } : {}),
  };
}

/** Deshacer lo que metió o movió una acción (los que siguen sin haber recibido nada). */
export async function deshacerLeads(admin: Db, user: Db, uid: string, actionId: string): Promise<{ action: Db; nota: string }> {
  const { data: row } = await admin.from("ai_actions").select("*").eq("id", actionId).eq("user_id", uid).maybeSingle();
  if (!row || row.status !== "applied" || !row.result?.move_id || row.result?.deshecho !== undefined) throw new Error("Eso ya no se puede deshacer.");
  let hechas = 0, total = 0;
  for (let i = 0; i < 100; i++) {
    const { data, error } = await user.rpc("undo_lead_move", { p_move: row.result.move_id });
    if (error) throw new Error("No se ha podido deshacer. Vuelve a intentarlo.");
    hechas += Number(data?.hechas) || 0; total += Number(data?.total) || 0;
    if (!data?.quedan) break;
  }
  await admin.from("ai_actions").update({ result: { ...row.result, deshecho: hechas } }).eq("id", row.id);
  const { data: action } = await admin.from("ai_actions").select(ACT_COLS).eq("id", row.id).single();
  const van = row.kind === "move_leads" ? "han vuelto a su campaña" : "han salido de la campaña (siguen en tu lista)";
  return { action, nota: `${miles(hechas)} leads ${van}${total > hechas ? `; ${miles(total - hechas)} ya habían empezado y se quedan` : ""}` };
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

async function aplicar(user: Db, userId: string, p: ActionPayload, chatId: string | null = null): Promise<Record<string, unknown>> {
  switch (p.kind) {
    case "create_campaign": {
      const { data: c, error } = await user.from("campaigns").insert({ user_id: userId, name: p.name, status: "draft", ...settingsToColumns(p.settings) }).select("id").single();
      if (error || !c) throw new Error(error?.message || "No se pudo crear la campaña.");
      const { error: sErr } = await user.from("campaign_steps").insert(p.steps.map((s, i) => ({ campaign_id: c.id, step_order: i + 1, subject: s.subject, body: s.body, delay_days: s.delay_days, variants: [] })));
      if (sErr) { await user.from("campaigns").delete().eq("id", c.id); throw new Error(`No se pudieron guardar los correos: ${sErr.message}`); }
      const { data: leidos } = await user.from("campaign_steps").select("body").eq("campaign_id", c.id);
      if ((leidos || []).length !== p.steps.length) { await user.from("campaign_steps").delete().eq("campaign_id", c.id); await user.from("campaigns").delete().eq("id", c.id); throw new Error("Los correos no se guardaron bien; no he dejado nada a medias."); }
      let leads = { added: 0, updated: 0 }, aviso: string | undefined;
      // La campaña ya está creada: si los leads fallan no se tira, se dice.
      try {
        if (p.file_id) leads = await importarArchivo(user, c.id, p.file_id);
        else if (p.list_id) leads.added = (await listaEnCampana(user, p.list_id, c.id)).leads_added;
      } catch (e) { aviso = `Los leads no han entrado: ${(e as Error).message}`; }
      return { campaign_id: c.id, leads_added: leads.added, ...(aviso ? { aviso } : {}) };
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
    case "list_to_campaign": {
      const r = await listaEnCampana(user, p.list_id, p.campaign_id);
      if (!r.leads_added) throw new Error("No hay nadie nuevo que meter: los de esa lista ya están en la campaña (o la lista está vacía).");
      return { campaign_id: p.campaign_id, ...r };
    }
    case "move_leads": {
      const move_id = crypto.randomUUID(), args = { p_from: p.from_id, p_to: p.campaign_id, p_campo: p.campo || null, p_valor: p.valor || null };
      const antes = await enCampana(user, p.campaign_id);
      const r = await porTandas(user, "move_campaign_leads", { ...args, p_move: move_id }, p.cantidad);
      if (!r.n) throw new Error(p.campo ? `No hay leads con «${p.valor}» en ${p.campo} que se puedan mover.` : "No hay leads que se puedan mover: a todos se les ha escrito ya, o ya están en la otra campaña.");
      const [ahora, quedan] = await Promise.all([enCampana(user, p.campaign_id), enCampana(user, p.from_id)]);
      if (ahora < antes + r.n) throw new Error("Los leads no han quedado todos en la otra campaña: vuelve a pedírmelo.");
      return { campaign_id: p.campaign_id, from_id: p.from_id, leads_moved: r.n, total: ahora, total_que_queda_en_la_de_origen: quedan, completo: r.completo, move_id };
    }
    case "download_leads": {
      const { data, error } = await user.functions.invoke("lead-processing", { body: { action: "start", apollo_url: p.busqueda.url, requested: p.busqueda.cantidad, file_name: p.busqueda.nombre, campaign_id: p.campaign_id, chat_id: chatId } });
      let msg = data?.error as string | undefined;
      if (error && !msg) { try { msg = (await error.context?.json?.())?.error; } catch { /* sin cuerpo */ } msg = msg || "No se ha podido pedir la descarga. No se ha cobrado nada."; }
      if (msg) throw new Error(msg);
      if (!data?.job?.id) throw new Error("La descarga no se ha creado. Vuelve a intentarlo.");
      return { ...(p.campaign_id ? { campaign_id: p.campaign_id } : {}), job_id: data.job.id, pedidos: p.busqueda.cantidad };
    }
    case "pause_campaign": {
      const { data, error } = await user.from("campaigns").update({ status: "paused" }).eq("id", p.campaign_id).eq("status", "active").select("id");
      if (error) throw new Error(error.message);
      if (!data?.length) throw new Error("La campaña no estaba activa.");
      return { campaign_id: p.campaign_id };
    }
    case "schedule_campaign": {
      const motivo = await puedeLanzarse(user, p.campaign_id);
      if (motivo) throw new Error(motivo);
      if (Date.parse(p.run_at) < Date.now()) throw new Error("Esa hora ya ha pasado: dime otra.");
      const { error } = await user.from("campaign_starts").upsert({ campaign_id: p.campaign_id, user_id: userId, run_at: p.run_at, status: "scheduled", error: null }, { onConflict: "campaign_id" });
      if (error) throw new Error(error.message);
      const { data } = await user.from("campaign_starts").select("run_at").eq("campaign_id", p.campaign_id).maybeSingle();
      if (!data || Date.parse(data.run_at) !== Date.parse(p.run_at)) throw new Error("No quedó programada: vuelve a intentarlo.");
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
    case "create_campaign": return `Hecho: he creado la campaña «${p.name}» en borrador con ${p.steps.length} ${p.steps.length === 1 ? "correo" : "correos"}${Number(r.leads_added) ? ` y ${Number(r.leads_added).toLocaleString("es-ES")} leads` : ""}.${r.aviso ? ` Ojo: ${r.aviso}` : ""}`;
    case "update_sequence": return `Hecho: he cambiado la secuencia de ${c} (${p.steps.length} correos).`;
    case "update_settings": return `Hecho: opciones de ${c} actualizadas.`;
    case "add_leads": return `Hecho: ${Number(r.leads_added || 0).toLocaleString("es-ES")} leads nuevos en ${c}${Number(r.leads_updated) ? ` (${r.leads_updated} actualizados)` : ""}.`;
    case "list_to_campaign": return `Hecho: ${miles(Number(r.leads_added))} leads nuevos en ${c}; ahora tiene ${miles(Number(r.total))}.${r.completo === false ? " Quedan más: dime «sigue» y meto el resto." : ""}`;
    case "move_leads": return `Hecho: ${miles(Number(r.leads_moved))} leads movidos a ${c}; ahora tiene ${miles(Number(r.total))} y en la otra quedan ${miles(Number(r.total_que_queda_en_la_de_origen))}.${r.completo === false ? " Quedan más por mover: dime «sigue»." : ""}`;
    case "download_leads": return `En marcha: he pedido ${miles(p.busqueda.cantidad)} leads. Tardan de unas horas a un par de días; ${p.campaign_id ? `cuando lleguen entran solos en ${c}` : "cuando lleguen los tienes en Listas"} y te aviso aquí.`;
    case "pause_campaign": return `Hecho: ${c} está pausada.`;
    case "schedule_campaign": return `Hecho: ${c} empezará sola el ${p.cuando}.`;
    case "launch_campaign": return `Hecho: ${c} está lanzada y empezará a enviar en su horario.`;
  }
}

async function nombreCampana(user: Db, p: ActionPayload): Promise<string | null> {
  if (!("campaign_id" in p) || !p.campaign_id) return null;
  const { data } = await user.from("campaigns").select("name").eq("id", p.campaign_id).maybeSingle();
  return data?.name ?? null;
}

async function filasArchivo(user: Db, p: ActionPayload): Promise<{ leads: number | null; archivo: string | null }> {
  const lista = p.kind === "create_campaign" ? p.list_id : p.kind === "list_to_campaign" ? p.list_id : null;
  if (lista) {
    const { data } = await user.from("lead_lists").select("name").eq("id", lista).maybeSingle();
    if (p.kind === "list_to_campaign") { const { data: r } = await user.rpc("list_to_campaign", { p_list: lista, p_campaign: p.campaign_id, p_max: 0 }); return { leads: r ? Number(r.disponibles) || 0 : null, archivo: data?.name ?? null }; }
    const { count } = await user.from("leads").select("id", { count: "exact", head: true }).eq("list_id", lista);
    return { leads: count || 0, archivo: data?.name ?? null };
  }
  if (p.kind === "move_leads") {
    const [{ data: r }, { data: de }] = await Promise.all([
      user.rpc("move_campaign_leads", { p_from: p.from_id, p_to: p.campaign_id, p_max: 0, p_campo: p.campo || null, p_valor: p.valor || null }),
      user.from("campaigns").select("name").eq("id", p.from_id).maybeSingle(),
    ]);
    const n = r ? Number(r.disponibles) || 0 : null;
    return { leads: n !== null && p.cantidad ? Math.min(n, p.cantidad) : n, archivo: de?.name ?? null };
  }
  const fid = p.kind === "create_campaign" ? p.file_id : p.kind === "add_leads" ? p.file_id : null;
  if (!fid) return { leads: null, archivo: null };
  const { data } = await user.from("ai_files").select("name, row_count").eq("id", fid).maybeSingle();
  return { leads: data ? Number(data.row_count) || 0 : null, archivo: data?.name ?? null };
}

/** Ejecuta una acción guardada y deja su estado (applied/failed). */
export async function ejecutarAccion(admin: Db, user: Db, userId: string, row: Db): Promise<{ ok: boolean; texto: string; result?: Record<string, unknown>; error?: string }> {
  const p = row.payload as ActionPayload;
  const nombre = await nombreCampana(user, p);
  try {
    const result = await aplicar(user, userId, p, row.chat_id ?? null);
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
function historial(rows: Db[], vistas: Map<string, string> = new Map()): ChatMsg[] {
  const msgs: ChatMsg[] = [];
  let start = rows.findIndex((r) => r.role === "user");
  if (start < 0) start = rows.length;
  for (const r of rows.slice(start)) {
    if (r.role === "user") {
      const a = r.attachment;
      const nota = a?.file_id ? `\n\n[Adjunto: archivo de leads «${a.name}», ${a.rows} filas, archivo_id=${a.file_id}]` : "";
      msgs.push({ role: "user", content: conCapturas(`${r.content || ""}${nota}`, a?.imagenes, vistas) });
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

/** Baja las capturas que la IA va a ver en este turno. Una que no se pueda abrir no para la conversación. */
async function abrirCapturas(admin: Db, filas: Db[], uid: string): Promise<Map<string, string>> {
  const vistas = new Map<string, string>();
  await Promise.all(capturasALaVista(filas, uid).map(async (path) => {
    try {
      const { data, error } = await admin.storage.from(CUBO_CAPTURAS).download(path);
      const url = !error && data ? aDataUrl(new Uint8Array(await data.arrayBuffer())) : null;
      if (url) vistas.set(path, url);
    } catch { /* se le dirá a la IA que no la ve */ }
  }));
  return vistas;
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
export async function leerWeb(raw: unknown): Promise<{ url: string; title: string; text: string } | { error: string }> {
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

export type Modelo = (messages: ChatMsg[]) => Promise<{ content?: string | null; tool_calls?: Db[] } | undefined>;
export async function llamarModelo(ai: { apiKey: string; baseUrl: string; model: string }, messages: ChatMsg[]) {
  // Con capturas, DeepSeek usa su modelo que ve (deepseek-flash, sin el modo de pensar); el de OpenAI ya ve.
  const ve = messages.some((m) => Array.isArray(m.content));
  const modelo = ve && ai.baseUrl.includes("deepseek") ? { model: "deepseek-flash", thinking: { type: "disabled" } } : { model: ai.model };
  const r = await fetch(`${ai.baseUrl}/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${ai.apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ ...modelo, messages, tools: TOOLS_FUNNY, tool_choice: "auto", temperature: 0.4, max_tokens: 7000 }),
  });
  if (r.status === 429) throw new Error("La IA está saturada ahora mismo. Prueba en un minuto.");
  if (r.status === 401) throw new Error("La clave de IA no es válida. Revísala en Ajustes › IA.");
  if (r.status === 402) throw new Error("La cuenta de IA no tiene saldo.");
  if (!r.ok) {
    console.error("[funny-ai] modelo", r.status, (await r.text().catch(() => "")).slice(0, 300));
    throw new Error(ve && r.status === 400 ? "No he podido abrir la captura. Prueba con otra imagen (PNG o JPG)." : "La IA no ha respondido. Inténtalo de nuevo.");
  }
  const d = await r.json();
  return d?.choices?.[0]?.message as { content?: string | null; tool_calls?: Db[] } | undefined;
}

/** Con qué trabaja un turno. `modelo` se inyecta: el código es el mismo en producción y en las pruebas. */
export type Ctx = { admin: Db; user: Db; uid: string; email: string; modelo: Modelo; emitir?: (ev: EventoFunny) => void };
export type Opts = {
  modo?: Modo | null;
  /** Permiso para este turno aunque la cuenta siga en copiloto («Solo esta vez»). */
  permiso?: boolean;
  /** Seguir donde se quedó al pedir permiso: se ejecutan esas llamadas tal cual y continúa. */
  sigue?: boolean;
  /** Campaña que el usuario tiene abierta (editor de la secuencia). */
  campanaId?: string | null;
};
/** Antes de este tiempo hay que ir cerrando: la función tiene un límite. */
const PLAZO_MS = 110_000;
const SIN_PERMISO = "falta_permiso";

/** Dónde está cada cosa, para decirlo con su nombre mientras se hace. */
async function nombrar(c: Ctx, args: Record<string, unknown>, campanas: Map<string, string>): Promise<Nombres & { id?: string | null }> {
  const paso = esUuid(args.step_id) ? args.step_id : null;
  let id = String(args.campaign_id || args.campana_id || args.a_campana_id || "") || null, posicion: number | undefined;
  if (paso) {
    const { data: st } = await c.user.from("campaign_steps").select("campaign_id").eq("id", paso).maybeSingle();
    if (st?.campaign_id) {
      id = st.campaign_id;
      const { data: ps } = await c.user.from("campaign_steps").select("id, step_order").eq("campaign_id", id).order("step_order");
      const k = ((ps || []) as Db[]).findIndex((x: Db) => x.id === paso);
      if (k >= 0) posicion = k + 1;
    }
  }
  if (id && !campanas.has(id) && esUuid(id)) {
    const { data } = await c.user.from("campaigns").select("name").eq("id", id).maybeSingle();
    if (data?.name) campanas.set(id, data.name);
  }
  const otra = esUuid(args.de_campana_id) ? String(args.de_campana_id) : null;
  if (otra && !campanas.has(otra)) { const { data } = await c.user.from("campaigns").select("name").eq("id", otra).maybeSingle(); if (data?.name) campanas.set(otra, data.name); }
  return { id, campana: id ? campanas.get(id) : undefined, posicion, ...(otra ? { desde: campanas.get(otra) } : {}) };
}

/** Contesta en un chat: la IA usa sus herramientas y deja su respuesta (con el tiempo y los pasos). */
export async function responder(c: Ctx, chatId: string, o: Opts = {}) {
  const { admin, user, uid } = c;
  const emitir = (ev: EventoFunny) => { try { c.emitir?.(ev); } catch { /* si cierra la pantalla, el trabajo sigue */ } };
  const inicio = Date.now();
  const [{ data: settings }, { data: rows }, { data: fuentes }, { data: memorias }, { data: camps }, { data: ultimos }] = await Promise.all([
    admin.from("ai_settings").select("*").eq("user_id", uid).maybeSingle(),
    admin.from("ai_messages").select("id, role, content, tool_calls, tool_call_id, attachment").eq("chat_id", chatId).eq("hidden", false).order("created_at", { ascending: false }).limit(70),
    admin.from("ai_sources").select("name, kind, content").eq("user_id", uid).order("created_at").limit(20),
    admin.from("ai_memories").select("text").eq("user_id", uid).order("created_at", { ascending: false }).limit(40),
    user.from("campaigns").select("id, name, status").order("created_at", { ascending: false }).limit(80),
    admin.from("ia_mod_changes").select("id, summary, status, created_at").eq("client_user_id", uid).order("created_at", { ascending: false }).limit(12),
  ]);
  const autonomy: Autonomy = settings?.autonomy === "full" || o.permiso ? "full" : "confirm";
  const terms = settings?.autonomy === "full" && !!settings?.autopilot_terms_at;
  const permitido = autonomy === "full";
  const nombres = new Map(((camps || []) as Db[]).map((x: Db) => [x.id, x.name] as [string, string]));
  const enPantalla = esUuid(o.campanaId) ? await campana(user, o.campanaId!) : null;

  const hoyTxt = new Date().toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Madrid" });
  const negocio = contextoNegocio(settings, (fuentes || []) as Db[], ((memorias || []) as Db[]).map((m: Db) => m.text));
  const filas = ((rows || []) as Db[]).reverse();
  const vistas = await abrirCapturas(admin, filas, uid);
  const messages: ChatMsg[] = [
    { role: "system", content: sistemaFunnyIA({
      autonomy, autopilotTerms: terms, hoy: `${hoyTxt} (${new Date().toISOString().slice(0, 10)})`, negocio, copy: CAMPAIGN_COPY_SYSTEM, formato: FORMATO_TEXTO_PLANO, modo: o.modo,
      campanas: ((camps || []) as Db[]).map((x: Db) => `- ${x.name} · ${x.status} · ${x.id}`).join("\n"),
      cambios: (ultimos || []).length ? estadoCambiosTexto(ultimos as Db[]) : "",
      pantalla: enPantalla && !("error" in enPantalla) ? `Está en la secuencia de «${enPantalla.nombre}» (campaign_id ${enPantalla.id}). «Esta campaña», «el segundo correo» o «la versión B» son de aquí, y así está ahora:\n${JSON.stringify(enPantalla).slice(0, 14000)}` : "",
      capturas: vistas.size ? PAUTA_CAPTURAS : "",
    }) },
    ...historial(filas, vistas),
  ];

  const cards: Record<string, unknown>[] = [];
  const actionIds: string[] = [];
  const nCapturas = ([...filas].reverse().find((x: Db) => x.role === "user")?.attachment?.imagenes || []).filter((c: Db) => vistas.has(c.path)).length;
  const pasos: string[] = nCapturas && !o.sigue ? [nCapturas === 1 ? "Miré tu captura" : `Miré tus ${nCapturas} capturas`] : [];
  const turno: Turno = { hechas: 0, pendientes: 0, fallos: [] };
  let intentadas = 0;
  let final = "";
  const motor = { db: admin, cliente: { id: uid, email: c.email, nombre: "", empresa: "", instrucciones: "", skills: "", enlace: "", propio: true }, autor: c.email, tarjetas: [] as Tarjeta[] };

  /** Una herramienta del motor de cambios: escribe, comprueba y, con permiso, no deja nada a medias. */
  const delMotor = async (name: string, args: Record<string, unknown>): Promise<unknown> => {
    motor.tarjetas = [];
    let out: Db;
    try { out = await ejecutar(motor as Db, name, args); } catch (e) { out = { error: (e as Error).message || "No se pudo hacer." }; }
    for (const t of motor.tarjetas) {
      if (t.type !== "cambio" && t.type !== "pendiente") continue;
      const { data: ch } = await admin.from("ia_mod_changes").select("*").eq("id", String(t.change_id)).eq("client_user_id", uid).maybeSingle();
      if (ch?.campaign_id) t.campaign_id = ch.campaign_id;
      if (t.type === "cambio" || !ch || siempreConfirma(ch.kind, !!t.sensible)) { cards.push(t); continue; }
      const r = await confirmarCambio(admin, ch);
      if (r.status === "applied") { cards.push({ ...t, type: "cambio", aviso: undefined }); out = { ok: true, verificado: true, change_id: ch.id, resumen: r.texto ?? r.summary, comprobado: r.detalle, ...(Array.isArray(t.lineas) ? { detalle: t.lineas } : {}) }; }
      else out = { error: r.error || "No se pudo aplicar" };
    }
    if (name === "eliminar_mensaje" || name === "eliminar_variante" || out?.pendiente) out = { ...out, mensaje: "Lo confirma el usuario en la tarjeta que sale debajo: todavía NO está aplicado" };
    contarEscritura(turno, name, out);
    return out;
  };

  const accion = async (name: string, args: Record<string, unknown>): Promise<unknown> => {
    const p = construirAccion(name, args);
    if ("error" in p) return { error: p.error };
    const nombre = await nombreCampana(user, p);
    if ("campaign_id" in p && p.campaign_id && !nombre) return { error: "Esa campaña no existe o no es tuya. Usa ver_campanas." };
    // Antes de enseñar nada: que sea suyo, que haya algo que mover y que le lleguen los coins.
    const extra = await filasArchivo(user, p);
    if ((p.kind === "list_to_campaign" || p.kind === "move_leads") && !extra.archivo) return { error: p.kind === "move_leads" ? "La campaña de origen no existe o no es tuya. Usa ver_campanas." : "Esa lista no existe o no es tuya. Usa ver_listas." };
    if (p.kind === "create_campaign" && p.list_id && !extra.archivo) return { error: "Esa lista no existe o no es tuya. Usa ver_listas." };
    if (p.kind === "move_leads" && extra.leads === 0) return { error: `No hay leads que se puedan mover${p.campo ? ` con «${p.valor}» en ${p.campo}` : ""}: solo se mueven aquellos a los que aún no se ha escrito y que no estén ya en la otra. Mira ver_leads.` };
    if (p.kind === "list_to_campaign" && extra.leads === 0) return { error: "No hay nadie nuevo que meter: los de esa lista ya están en la campaña (o la lista está vacía)." };
    const coins = p.kind === "download_leads" ? await monedas(user) : null;
    if (coins && p.kind === "download_leads" && !coins.gratis && coins.tiene < p.busqueda.cantidad) return { error: `Le faltan coins: esta descarga cuesta ${miles(p.busqueda.cantidad)} y tiene ${miles(coins.tiene)}. Puede comprar más con el botón de coins de arriba. No se ha pedido nada.` };
    const auto = !necesitaConfirmacion(p.kind, autonomy, terms);
    const { data: row } = await admin.from("ai_actions").insert({ chat_id: chatId, user_id: uid, kind: p.kind, title: tituloAccion(p, nombre), payload: p, auto }).select("*").single();
    if (!row) return { error: "No se pudo guardar la acción." };
    actionIds.push(row.id);
    const previo = p.kind === "update_sequence" ? await palabrasActuales(user, p.campaign_id) : null;
    cards.push({ type: "action", action_id: row.id, detail: detalleAccion(p, { ...extra, coins }), leads: extra.leads, archivo: extra.archivo, previo });
    if (!auto) { turno.pendientes++; return { estado: "pendiente_de_aprobar", accion_id: row.id, nota: "El usuario la verá en una tarjeta con «Aprobar». Todavía NO está hecho.", ...(p.kind === "download_leads" ? { leads: p.busqueda.cantidad, tarda: "de unas horas a un par de días desde que la apruebe" } : {}) }; }
    const r = await ejecutarAccion(admin, user, uid, row);
    if (r.ok) turno.hechas++; else turno.fallos.push(`${tituloAccion(p, nombre)}: ${r.error}`);
    return r.ok ? { ok: true, verificado: true, estado: "aplicada", resultado: r.result, resumen: r.texto } : { estado: "fallida", error: r.error };
  };

  const usar = async (name: string, args: Record<string, unknown>): Promise<unknown> => {
    if (name === "ver_metricas") {
      const campId = esUuid(args.campana_id) ? String(args.campana_id) : null;
      const r = await metricas(user, uid, campId, Math.max(7, Math.min(90, Number(args.dias) || 30)));
      if (!("error" in r)) cards.push({ type: "metrics", campaign_id: campId, ...r });
      return r;
    }
    if (name === "ver_campanas") return await campanas(user);
    if (name === "ver_campana") return esUuid(args.campana_id) ? await campana(user, String(args.campana_id)) : { error: "campana_id no válido" };
    if (name === "ver_buzones") return await buzones(user);
    if (name === "ver_archivo") return esUuid(args.archivo_id) ? await archivo(user, String(args.archivo_id)) : { error: "archivo_id no válido" };
    if (name === "ver_respuestas") {
      const r = await respuestas(user, Math.max(1, Math.min(30, Number(args.dias) || 7)), args.solo_interesados === true, String(args.buscar || ""));
      if (!("error" in r)) cards.push({ type: "replies", dias: r.dias, total: r.total, recuento: r.recuento, top: r.respuestas.slice(0, 4).map((x) => ({ de: x.de, empresa: x.empresa, campana: x.campana, etiqueta: x.etiqueta, grupo: x.grupo })) });
      return r;
    }
    if (name === "buscar_leads") {
      const lista = (v: unknown) => (Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean).slice(0, 8) : []);
      const descripcion = String(args.descripcion || "").replace(/\s+/g, " ").trim().slice(0, 300);
      if (!descripcion) return { error: "Falta la descripción del cliente ideal." };
      const cantidad = Math.max(10, Math.min(5000, Math.round(Number(args.cantidad) || 100)));
      cards.push({ type: "leads", descripcion, cargos: lista(args.cargos), sectores: lista(args.sectores), ubicaciones: lista(args.ubicaciones), cantidad });
      return { estado: "búsqueda_preparada", nota: "Es solo para mirar personas, sin email. El usuario la abre en el buscador con un clic («Buscar estos leads»). No digas que ya has encontrado leads." };
    }
    if (name === "ver_listas") return await verListas(user);
    if (name === "ver_leads") return await verLeads(user, args);
    if (name === "preparar_csv") {
      const lista = esUuid(args.lista_id) ? String(args.lista_id) : null, camp = !lista && esUuid(args.campana_id) ? String(args.campana_id) : null;
      if (!lista && !camp) return { error: "Di qué lista o qué campaña." };
      const { data: x } = await user.from(lista ? "lead_lists" : "campaigns").select("name").eq("id", lista || camp).maybeSingle();
      if (!x) return { error: lista ? "Esa lista no existe o no es tuya. Usa ver_listas." : "Esa campaña no existe o no es tuya." };
      const total = lista ? (await user.from("leads").select("id", { count: "exact", head: true }).eq("list_id", lista)).count || 0 : await enCampana(user, camp!);
      if (!total) return { error: `«${x.name}» no tiene leads.` };
      cards.push({ type: "csv", lista_id: lista, campana_id: camp, nombre: x.name, total });
      return { estado: "botón_listo", leads: total, nota: "El usuario pulsa «Descargar CSV» en la tarjeta." };
    }
    if (name === "leer_web") {
      const r = await leerWeb(args.url);
      if ("error" in r) return r;
      cards.push({ type: "web", url: r.url, title: r.title || new URL(r.url).hostname });
      return { url: r.url, titulo: r.title, texto: r.text.slice(0, 7000) };
    }
    if (name === "recordar") {
      const out = await recordar(admin, uid, String(args.texto || ""), args.pedido_por_usuario === true);
      if ((out as Db).estado === "guardado") cards.push({ type: "memory", text: String(args.texto || "").replace(/\s+/g, " ").trim().slice(0, 160) });
      return out;
    }
    if (DEL_MOTOR.has(name)) return await delMotor(name, args);
    if (TOOLS_ESCRITURA.has(name)) return await accion(name, args);
    return { error: `Herramienta desconocida: ${name}` };
  };

  /** Una llamada del modelo, contada en directo. Devuelve lo que leerá la IA. */
  const paso = async (t: { id: string; function: { name: string; arguments: string } }): Promise<string> => {
    const name = t.function.name;
    let args: Record<string, unknown> | null = null;
    try { const x = JSON.parse(t.function.arguments || "{}"); args = x && typeof x === "object" && !Array.isArray(x) ? x : {}; } catch { args = null; }
    if (!args) { intentadas++; return JSON.stringify({ error: "Los datos llegaron cortados. Repítelo en varias llamadas más cortas (un mensaje cada vez)." }); }
    const donde = await nombrar(c, args, nombres);
    const escribe = cambiaAlgo(name);
    emitir({ e: "paso", id: t.id, texto: textoPaso(name, args, donde), escena: escenaDe(name, args, donde), escribe });
    const antes = cards.length;
    const out = await usar(name, args);
    const ok = !(out && typeof out === "object" && "error" in (out as Db));
    if (escribe || name === "preparar_csv" || name === "buscar_leads") intentadas++;
    const nueva = cards.slice(antes).find((x) => x.type === "cambio") as Db;
    pasos.push(nueva?.summary ? String(nueva.summary) : escribe && ok ? textoPaso(name, args, donde) : pasoRazonamiento(name, args, ok));
    emitir({ e: "hecho", id: t.id, ok, texto: nueva?.summary, error: ok ? undefined : String((out as Db).error || "").slice(0, 200), campaign_id: donde.id ?? (out as Db)?.campaign_id ?? (out as Db)?.resultado?.campaign_id ?? null, cambia: escribe && ok && !(out as Db)?.pendiente });
    return JSON.stringify(out).slice(0, 14000);
  };

  // ── Venía de pedir permiso: se hace exactamente lo que se enseñó ──
  if (o.sigue) {
    const k = filas.map((x: Db) => x.role === "assistant" && Array.isArray(x.tool_calls)).lastIndexOf(true);
    const llamadas = k >= 0 ? (filas[k].tool_calls as { id: string; function: { name: string; arguments: string } }[]) : [];
    for (const t of llamadas) {
      const fila = filas.find((x: Db) => x.role === "tool" && x.tool_call_id === t.id);
      if (!fila || !String(fila.content).includes(SIN_PERMISO)) continue;
      const content = await paso(t);
      await admin.from("ai_messages").update({ content }).eq("id", fila.id);
      const m = messages.find((x) => x.role === "tool" && x.tool_call_id === t.id);
      if (m) m.content = content;
    }
    messages.push({ role: "system", content: "El usuario ha pulsado «Permitir» y lo que habías preparado ya se ha ejecutado: ahí arriba tienes los resultados. Sigue con lo que falte del encargo (sin repetir nada) y termina con el resumen." });
  }

  let pidePermiso = false;
  let revisado = false;
  for (let vuelta = 0; vuelta < MAX_VUELTAS; vuelta++) {
    const ultima = vuelta === MAX_VUELTAS - 1 || Date.now() - inicio > PLAZO_MS;
    emitir({ e: "pensando" });
    const m = await c.modelo(ultima ? [...messages, { role: "system", content: "Contesta ya al usuario con lo que tienes, sin más herramientas. Si algo ha quedado sin hacer, dilo." }] : messages);
    if (!m) throw new Error("La IA no ha respondido.");
    const calls = Array.isArray(m.tool_calls) ? m.tool_calls.filter((t: Db) => t?.function?.name).slice(0, 12) : [];
    if (!calls.length || ultima) {
      final = (m.content || "").trim();
      // Da algo por hecho sin haber tocado nada: se le dice una vez para que lo haga de verdad.
      if (!ultima && !revisado && permitido && final && turno.hechas === 0 && turno.pendientes === 0 && intentadas === 0 && dichoAplicado(final) && !o.sigue) {
        revisado = true;
        messages.push({ role: "assistant", content: final }, { role: "system", content: "Has dicho que está hecho, pero en este turno no has usado ninguna herramienta de cambio. Si hay que cambiarlo, hazlo ahora con la herramienta. Si ya estaba hecho de antes o no hacía falta, dilo así." });
        final = "";
        continue;
      }
      break;
    }

    const tool_calls = calls.map((t: Db) => ({ id: String(t.id), type: "function", function: { name: String(t.function.name), arguments: String(t.function.arguments || "{}") } }));
    messages.push({ role: "assistant", content: m.content || null, tool_calls });
    await admin.from("ai_messages").insert({ chat_id: chatId, user_id: uid, role: "assistant", content: m.content || "", tool_calls });

    const quiere: { texto: string; escena: Escena }[] = [];
    for (const t of tool_calls) {
      let content: string;
      if (!permitido && cambiaAlgo(t.function.name) && !seApruebaSola(t.function.name)) {
        // Sin permiso no se toca nada: se enseña qué haría, y al permitirlo se hace tal cual.
        let args: Record<string, unknown> = {};
        try { args = JSON.parse(t.function.arguments || "{}") || {}; } catch { args = {}; }
        const donde = await nombrar(c, args, nombres);
        quiere.push({ texto: enInfinitivo(textoPaso(t.function.name, args, donde)), escena: escenaDe(t.function.name, args, donde) });
        content = JSON.stringify({ estado: SIN_PERMISO, nota: "No se ha hecho nada todavía: el usuario tiene que pulsar «Permitir»." });
      } else content = await paso(t);
      messages.push({ role: "tool", tool_call_id: t.id, content });
      await admin.from("ai_messages").insert({ chat_id: chatId, user_id: uid, role: "tool", tool_call_id: t.id, content });
    }
    if (quiere.length) {
      pidePermiso = true;
      cards.push({ type: "permiso", estado: "pide", campana_id: o.campanaId ?? null, pasos: quiere });
      final = (m.content || "").trim() || "Lo tengo preparado. Dame permiso y lo hago.";
      break;
    }
  }

  if (!pidePermiso) final = final || turno.hechas || turno.pendientes || turno.fallos.length ? textoFinal(final, turno, cards.filter((x) => x.type === "cambio" || x.type === "pendiente") as Tarjeta[]) : final;
  if (!final && !cards.length) final = "No he sabido qué contestar. ¿Me lo cuentas de otra forma?";
  const meta = { ms: Date.now() - inicio, steps: [...new Set(pasos)].slice(0, 14) };
  const { data: assistantMsg } = await admin.from("ai_messages").insert({ chat_id: chatId, user_id: uid, role: "assistant", content: final, cards: cards.length ? cards : null, meta }).select(MSG_COLS).single();
  await admin.from("ai_chats").update({ updated_at: new Date().toISOString() }).eq("id", chatId);
  const { data: acts } = actionIds.length ? await admin.from("ai_actions").select(ACT_COLS).in("id", actionIds) : { data: [] };
  return { message: assistantMsg, actions: acts || [] };
}

/** Pulsar «Permitir» o «Ahora no» en la tarjeta: sólo la primera vez cuenta (dos clics no lo hacen dos veces). */
export async function decidirPermiso(admin: Db, uid: string, messageId: string, si: boolean): Promise<{ chat_id: string; campana_id: string | null } | null> {
  const { data: m } = await admin.from("ai_messages").select("id, chat_id, cards, created_at").eq("id", messageId).eq("user_id", uid).eq("role", "assistant").maybeSingle();
  const card = ((m?.cards || []) as Db[]).find((x: Db) => x.type === "permiso");
  if (!m || !card || card.estado !== "pide") return null;
  const cards = m.cards.map((x: Db) => (x.type === "permiso" ? { ...x, estado: si ? "dado" : "no" } : x));
  const { data: ok } = await admin.from("ai_messages").update({ cards }).eq("id", messageId).contains("cards", JSON.stringify([{ type: "permiso", estado: "pide" }])).select("id");
  if (!ok?.length) return null;
  if (!si) await admin.from("ai_messages").update({ content: JSON.stringify({ estado: "rechazado", nota: "El usuario ha dicho que no. No se ha cambiado nada." }) }).eq("chat_id", m.chat_id).eq("role", "tool").like("content", `%${SIN_PERMISO}%`);
  return { chat_id: m.chat_id, campana_id: card.campana_id ?? null };
}

export const MSG_COLS = "id, role, content, cards, attachment, meta, feedback, created_at";
export const ACT_COLS = "id, chat_id, kind, title, status, auto, payload, result, error, created_at, decided_at";

/** Palabras de cada correo actual de la campaña (para «142 → 74 palabras»). */
async function palabrasActuales(user: Db, campaignId: string): Promise<number[] | null> {
  const { data } = await user.from("campaign_steps").select("body").eq("campaign_id", campaignId).order("step_order");
  const l = ((data || []) as Db[]).map((s: Db) => String(s.body || "").replace(/<[^>]+>/g, " ").split(/\s+/).filter(Boolean).length);
  return l.length ? l : null;
}

