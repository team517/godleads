// Funny IA (18-12-2026): el agente de la sección /ia.
//   send   → guarda el mensaje del usuario, deja que la IA use sus herramientas (leer métricas,
//            campañas, buzones y el archivo de leads; proponer cambios) y guarda la respuesta.
//            Con `stream: true` lo va contando en directo (una línea JSON por paso: la mini pantalla).
//            Puede llevar capturas de pantalla (images): la IA las ve.
//   permit → el usuario pulsa «Permitir» (siempre o sólo esta vez) y Funny hace lo que había enseñado; deny → «Ahora no».
//   changes / confirm_change / cancel_change / undo_change → estado de los cambios, confirmar los delicados y deshacer.
//   apply  → aplica una acción pendiente (crear campaña, secuencia, opciones, leads, pausar, lanzar).
//   reject → la descarta.   undo_leads → devuelve a su sitio los leads que metió o movió.
//   feedback / regenerate → votar una respuesta / volver a contestar el último mensaje.
//   add_source → Personalizar Funny › Fuentes: leer una web o guardar un documento de texto.
// Las campañas y los leads se tocan con la SESIÓN DEL USUARIO; los cambios del motor, comprobando en cada uno que la
// campaña, la cuenta o el agente son suyos. Lanzar, reanudar o programar se confirma salvo con piloto automático Y las
// condiciones de envío aceptadas; borrar y encender agentes se confirma siempre.
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.2";
import { resolveAiKeyOrPlatform } from "../_shared/ai-key.ts";
import { MAX_MENSAJES_DIA, esModo, esUuid, tituloChat } from "../_shared/funny-ai-rules.ts";
import type { EventoFunny } from "../_shared/funny-hace.ts";
import { MAX_CAPTURAS, leerCapturas } from "../_shared/funny-capturas.ts";
import { confirmarCambio, deshacer } from "../ia-modificaciones/agente.ts";
import { ACT_COLS, MSG_COLS, decidirPermiso, deshacerLeads, ejecutarAccion, leerWeb, llamarModelo, responder, type Ctx, type Opts } from "./agente.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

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

    // ── Cambios hechos por Funny: cómo están, confirmar, cancelar y deshacer ──
    if (action === "changes") {
      const ids = (Array.isArray(body.ids) ? body.ids : []).filter(esUuid).slice(0, 200);
      const { data } = ids.length ? await admin.from("ia_mod_changes").select("id, status").eq("client_user_id", uid).in("id", ids) : { data: [] };
      return json({ changes: Object.fromEntries((data || []).map((c: { id: string; status: string }) => [c.id, c.status])) });
    }
    if (action === "confirm_change" || action === "cancel_change" || action === "undo_change") {
      if (!esUuid(body.change_id)) return json({ error: "Cambio no válido" }, 400);
      const { data: ch } = await admin.from("ia_mod_changes").select("*").eq("id", body.change_id).eq("client_user_id", uid).maybeSingle();
      if (!ch) return json({ error: "Cambio no encontrado" }, 404);
      if (action === "undo_change") {
        if (ch.status !== "applied") return json({ error: "Ese cambio ya no se puede deshacer", status: ch.status }, 409);
        // Se marca antes de tocar nada: dos clics no lo deshacen dos veces. Si falla, vuelve a quedar aplicado.
        const { data: lock } = await admin.from("ia_mod_changes").update({ status: "undone", resolved_at: new Date().toISOString() }).eq("id", ch.id).eq("status", "applied").select("id");
        if (!lock?.length) return json({ error: "Ese cambio ya no se puede deshacer" }, 409);
        try { const nota = await deshacer(admin, ch, uid); return json({ status: "undone", nota: nota || null }); }
        catch (e) { await admin.from("ia_mod_changes").update({ status: "applied" }).eq("id", ch.id); throw e; }
      }
      if (ch.status !== "pending") return json({ error: "Ese cambio ya está decidido", status: ch.status }, 409);
      if (action === "cancel_change") {
        await admin.from("ia_mod_changes").update({ status: "cancelled", resolved_at: new Date().toISOString() }).eq("id", ch.id).eq("status", "pending");
        return json({ status: "cancelled" });
      }
      const r = await confirmarCambio(admin, ch);
      return json(r.status === "applied" ? { status: "applied", nota: r.texto ?? null } : { status: "failed", error: r.error });
    }

    // ── Deshacer los leads que metió o movió una acción ──
    if (action === "undo_leads") {
      if (!esUuid(body.action_id)) return json({ error: "Acción no válida" }, 400);
      return json(await deshacerLeads(admin, user, uid, body.action_id));
    }

    // ── «Ahora no» en la tarjeta de permiso ──
    if (action === "deny") {
      if (!esUuid(body.message_id)) return json({ error: "Mensaje no válido" }, 400);
      const d = await decidirPermiso(admin, uid, body.message_id, false);
      return d ? json({ ok: true }) : json({ error: "Ya lo habías decidido" }, 409);
    }

    if (action !== "send" && action !== "regenerate" && action !== "permit") return json({ error: "Acción no válida" }, 400);

    const ai = await resolveAiKeyOrPlatform(auth);
    if (ai === "unauthorized") return json({ error: "No autorizado" }, 401);
    if (!ai.apiKey) return json({ error: "La IA no está configurada." }, 500);
    const ctx: Ctx = { admin, user, uid, email: String(ud?.user?.email || "").toLowerCase(), modelo: (m) => llamarModelo(ai, m) };
    const vivo = body.stream === true;
    /** Contesta de una vez o contándolo en directo, según lo pida la pantalla. */
    const contestar = async (chatId: string, o: Opts, antes: unknown[]) => {
      const cierra = (r: { message: unknown; actions: unknown[] }) => ({ chat_id: chatId, messages: [...antes, r.message].filter(Boolean), actions: r.actions });
      if (!vivo) return json(cierra(await responder(ctx, chatId, o)));
      const enc = new TextEncoder();
      const cuerpo = new ReadableStream({
        start(ctrl) {
          const emitir = (ev: EventoFunny) => { try { ctrl.enqueue(enc.encode(`${JSON.stringify(ev)}\n`)); } catch { /* cerró la pantalla: el trabajo sigue */ } };
          emitir({ e: "inicio", chat_id: chatId });
          const latido = setInterval(() => emitir({ e: "sigue" }), 8000);
          const trabajo = responder({ ...ctx, emitir }, chatId, o)
            .then((r) => emitir({ e: "fin", datos: cierra(r) }))
            .catch((e) => { console.error("[funny-ai]", action, (e as Error)?.message); emitir({ e: "error", error: (e as Error)?.message || "Error inesperado" }); })
            .finally(() => { clearInterval(latido); try { ctrl.close(); } catch { /* ya cerrado */ } });
          // deno-lint-ignore no-explicit-any
          (globalThis as any).EdgeRuntime?.waitUntil?.(trabajo);
        },
      });
      return new Response(cuerpo, { headers: { ...corsHeaders, "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no" } });
    };
    const campanaId = esUuid(body.campaign_id) ? body.campaign_id : null;

    // ── «Permitir»: siempre (se guarda) o sólo esta vez ──
    if (action === "permit") {
      if (!esUuid(body.message_id)) return json({ error: "Mensaje no válido" }, 400);
      const d = await decidirPermiso(admin, uid, body.message_id, true);
      if (!d) return json({ error: "Ya lo habías decidido" }, 409);
      if (body.always === true) {
        // Este permiso no incluye lanzar: si un día aceptó las condiciones del piloto automático y luego lo apagó, no cuentan.
        const { error } = await admin.from("ai_settings").upsert({ user_id: uid, autonomy: "full", autopilot_terms_at: null, updated_at: new Date().toISOString() }, { onConflict: "user_id" });
        if (error) throw new Error("No se pudo guardar el permiso");
      }
      return await contestar(d.chat_id, { permiso: true, sigue: true, campanaId: d.campana_id ?? campanaId }, []);
    }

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
      return await contestar(String(body.chat_id), { modo, campanaId }, []);
    }

    // ── Mensaje nuevo ──
    const text = String(body.text || "").trim().slice(0, 4000);
    const fileId = esUuid(body.file_id) ? body.file_id : null;
    const imagenes = leerCapturas(body.images, uid);
    if (!imagenes) return json({ error: `No se han podido leer las capturas. Como mucho ${MAX_CAPTURAS} por mensaje.` }, 400);
    if (!text && !fileId && !imagenes.length) return json({ error: "Escribe algo" }, 400);

    let chatId = esUuid(body.chat_id) ? String(body.chat_id) : null;
    if (chatId) {
      const { data: ch } = await admin.from("ai_chats").select("id").eq("id", chatId).eq("user_id", uid).maybeSingle();
      if (!ch) return json({ error: "Chat no encontrado" }, 404);
    } else {
      const { data: ch, error } = await admin.from("ai_chats").insert({ user_id: uid, title: tituloChat(text || (fileId ? "Leads adjuntos" : "Captura de pantalla")) }).select("id").single();
      if (error || !ch) throw new Error("No se pudo crear el chat");
      chatId = ch.id;
    }

    let attachment: Record<string, unknown> | null = null;
    if (fileId) {
      const { data: f } = await admin.from("ai_files").select("id, name, row_count").eq("id", fileId).eq("user_id", uid).maybeSingle();
      if (!f) return json({ error: "Archivo no encontrado" }, 404);
      attachment = { file_id: f.id, name: f.name, rows: f.row_count };
    }
    if (imagenes.length) attachment = { ...attachment, imagenes };
    const { data: userMsg } = await admin.from("ai_messages").insert({ chat_id: chatId, user_id: uid, role: "user", content: text, attachment }).select(MSG_COLS).single();
    return await contestar(chatId!, { modo, campanaId }, [userMsg]);
  } catch (e) {
    console.error("[funny-ai]", action, (e as Error)?.message);
    return json({ error: (e as Error)?.message || "Error inesperado" }, 500);
  }
});
