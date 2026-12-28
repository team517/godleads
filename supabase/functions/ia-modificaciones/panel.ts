// Lo demás del panel que la IA puede tocar (28-12-2026, petición del dueño: «que te pueda organizar cuentas, crear
// agentes, todo de tu panel, y que se asegure de que lo ha implementado bien»):
//   · quién envía cada versión A/B/C de un correo          · encender o apagar una versión
//   · nombre, carpetas y copias de campañas                · agentes de respuestas
//   · etapa de un contacto en el CRM
// Mismas reglas que agente.ts: se escribe, se vuelve a leer, y sólo si coincide se da por hecho; todo queda en
// ia_mod_changes con su antes y su después para poder deshacerlo.
import { diferencias, entero, igualesValor, slotDeLetra } from "../_shared/ia-mod.ts";
import { disableSlot, enableSlot, readState, versionsOf, writeSlot } from "../_shared/step-variants.ts";
import { leerRemitentes, normalNombre, repartoDe, textoRemitentes, type CuentaEnvio, type Remitentes } from "../_shared/version-senders.ts";
import {
  campanaDelCliente, escribirPasoVerificado, guardarOAplicar, pasoDelCliente, pasosOrdenados, ponerDirectas, registrar, tarjetaCambio,
  type Ctx, type Db,
} from "./agente.ts";

const letra = (slot: number) => String.fromCharCode(65 + slot);
const frase = (v: unknown, max = 200) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);
const parrafo = (v: unknown, max = 6000) => String(v ?? "").replace(/\r\n/g, "\n").trim().slice(0, max);
const textos = (v: unknown) => (Array.isArray(v) ? v : v ? [v] : []).map((x) => String(x ?? "").trim()).filter(Boolean);
const nCuentas = (n: number) => `${n} cuenta${n === 1 ? "" : "s"}`;

/** Tipos de cambio que se guardan aquí (agente.ts los reconoce y delega). */
export const CAMBIOS_PANEL = new Set(["version_senders", "carpetas", "agente", "crm"]);

/* ── Quién envía cada versión ──────────────────────────────────────────────────────────── */

/** Las cuentas con las que envía una campaña (a mano + por etiqueta), con el nombre de quien firma. */
async function cuentasDeCampana(ctx: Ctx, campaignId: string): Promise<(CuentaEnvio & { id: string; email: string })[]> {
  const { data: c } = await ctx.db.from("campaigns").select("account_tags").eq("id", campaignId).maybeSingle();
  const tags: string[] = (c as any)?.account_tags || [];
  const directas = new Set<string>();
  for (let off = 0; ; off += 1000) {
    const { data } = await ctx.db.from("campaign_accounts").select("account_id").eq("campaign_id", campaignId).order("account_id").range(off, off + 999);
    for (const d of (data || []) as any[]) directas.add(d.account_id);
    if (!data || data.length < 1000) break;
  }
  const out: any[] = [];
  for (let off = 0; ; off += 1000) {
    const { data } = await ctx.db.from("email_accounts").select("id, email, first_name, last_name, tags, status").eq("user_id", ctx.cliente.id).order("email").range(off, off + 999);
    for (const a of (data || []) as any[]) if (directas.has(a.id) || (a.status === "connected" && (a.tags || []).some((t: string) => tags.includes(t)))) out.push(a);
    if (!data || data.length < 1000) break;
  }
  return out;
}

const clavesDe = (r: Remitentes | null) => (["names", "tags", "emails"] as const).flatMap((k) => (r?.[k] || []).map((v) => `${k}:${normalNombre(v)}`));
const sin = (r: Remitentes | null, fuera: Set<string>): Remitentes | null =>
  r && leerRemitentes(Object.fromEntries((["names", "tags", "emails"] as const).map((k) => [k, (r[k] || []).filter((v) => !fuera.has(`${k}:${normalNombre(v)}`))])));

/** Los remitentes de cada versión encendida: slot → remitentes. */
function repartoActual(st: any): Map<number, Remitentes | null> {
  const m = new Map<number, Remitentes | null>([[0, leerRemitentes(st.senders)]]);
  for (const v of versionsOf(readState(st))) if (v.slot > 0 && v.enabled) m.set(v.slot, leerRemitentes(v.variant?.senders, v.variant?.tag_filter));
  return m;
}
/** El paso con este reparto puesto: lo que hay que guardar. */
function pasoConReparto(st: any, slots: Record<string, Remitentes | null>) {
  let state = readState(st);
  for (const [s, r] of Object.entries(slots)) if (Number(s) > 0) state = writeSlot(state, Number(s), { senders: r, tag_filter: null } as any);
  return { senders: "0" in slots ? slots["0"] : leerRemitentes(st.senders), variants: state.variants, variants_off: state.off };
}

async function asignarVersion(ctx: Ctx, a: Record<string, any>) {
  const elegido = a.step_id ? await pasoDelCliente(ctx, a.step_id) : null;
  const camp = elegido?.camp ?? await campanaDelCliente(ctx, a.campaign_id);
  const pasos = await pasosOrdenados(ctx.db, camp.id);
  const cuentas = await cuentasDeCampana(ctx, camp.id);
  const nombres = [...new Set(cuentas.map((c) => String(c.first_name || "").trim()).filter(Boolean))];
  if (!cuentas.length) return { error: "Esta campaña no tiene cuentas todavía: conéctalas antes con conectar_cuentas_campana" };

  const pedidos: { slot: number; senders: Remitentes | null }[] = [];
  if (!a.quitar) {
    for (const r of Array.isArray(a.repartos) ? a.repartos : []) {
      const l = String(r?.version || "").trim().toUpperCase().slice(0, 1);
      const slot = l === "A" ? 0 : slotDeLetra(l);
      if (slot === null || slot === undefined || (l !== "A" && !slot)) return { error: `No entiendo la versión «${String(r?.version || "")}»: usa A, B, C…` };
      pedidos.push({ slot, senders: leerRemitentes({ names: textos(r.personas), tags: textos(r.etiquetas), emails: textos(r.cuentas) }) });
    }
    if (!pedidos.length) return { error: "Di qué versión envía cada persona (repartos)" };
    // Alguien que no está en la campaña dejaría la versión sin enviar: mejor decirlo que guardarlo.
    for (const p of pedidos) {
      const faltan = [...clavesDe(p.senders)].filter((k) => {
        const [tipo, ...resto] = k.split(":"), v = resto.join(":");
        const una = { [tipo]: [v] } as Remitentes;
        return !repartoDe({ senders: una, variants: [] }, cuentas).porVersion[0].length;
      }).map((k) => k.split(":").slice(1).join(":"));
      if (faltan.length) return { error: `En las cuentas de esta campaña no hay nadie que sea: ${faltan.join(", ")}`, personas_de_la_campana: nombres.slice(0, 60), etiquetas: [...new Set(cuentas.flatMap((c) => c.tags || []))].slice(0, 40) };
    }
    const vistas = new Map<string, number>();
    for (const p of pedidos) for (const k of clavesDe(p.senders)) {
      if (vistas.has(k) && vistas.get(k) !== p.slot) return { error: `${k.split(":").slice(1).join(":")} está en dos versiones a la vez: cada persona envía una sola` };
      vistas.set(k, p.slot);
    }
  }

  const objetivo = elegido ? pasos.filter((p) => p.id === elegido.st.id) : pasos;
  const cambios: { id: string; posicion: number; slots: Record<string, Remitentes | null> }[] = [], sinVersiones: number[] = [];
  for (const st of objetivo) {
    const ahora = repartoActual(st), posicion = pasos.indexOf(st) + 1;
    if (!a.quitar && pedidos.some((p) => !ahora.has(p.slot))) { sinVersiones.push(posicion); continue; }
    const nuevas = new Set(pedidos.flatMap((p) => clavesDe(p.senders)));
    const slots: Record<string, Remitentes | null> = {};
    for (const [slot, r] of ahora) slots[slot] = a.quitar ? null : pedidos.find((p) => p.slot === slot)?.senders ?? sin(r, nuevas);
    // La versión que el usuario deja explícitamente libre queda libre.
    for (const p of pedidos) if (!p.senders) slots[p.slot] = null;
    cambios.push({ id: st.id, posicion, slots });
  }
  if (!cambios.length) {
    return { error: `Ningún mensaje tiene encendidas las versiones ${pedidos.map((p) => letra(p.slot)).join(" y ")}: créalas primero con crear_variante`, mensajes: pasos.map((p, i) => ({ posicion: i + 1, versiones: [...repartoActual(p).keys()].map(letra) })) };
  }

  const primero = pasos.find((p) => p.id === cambios[0].id)!;
  const { porVersion, sinVersion } = repartoDe(pasoConReparto(primero, cambios[0].slots) as any, cuentas);
  const slotsVivos = Object.keys(cambios[0].slots).map(Number).sort((x, y) => x - y);
  const lineas = a.quitar ? ["Cualquier cuenta vuelve a enviar cualquier versión"] : slotsVivos.map((s, i) => `Versión ${letra(s)}: ${cambios[0].slots[s] ? textoRemitentes(cambios[0].slots[s]) : "las demás cuentas"} · ${nCuentas(porVersion[i]?.length || 0)}`);
  if (sinVersion.length) lineas.push(`Sin versión, no enviarán: ${nCuentas(sinVersion.length)} (${[...new Set(sinVersion.map((c) => c.first_name || c.email))].slice(0, 4).join(", ")})`);
  if (sinVersiones.length) lineas.push(`Los mensajes ${sinVersiones.join(", ")} no tienen esas versiones: los sigue la misma cuenta que escribió primero`);
  const donde = cambios.length === 1 ? `el mensaje ${cambios[0].posicion}` : `${cambios.length} mensajes`;
  const r = await guardarOAplicar(ctx, {
    kind: "version_senders", payload: { campaign_id: camp.id, pasos: cambios }, pendiente: camp.status === "active", campaign_id: camp.id, lineas,
    summary: a.quitar ? `Quitar el reparto por cuentas en ${donde} de "${camp.name}"` : `Cada cuenta envía su versión en ${donde} de "${camp.name}"`,
  });
  return { ...(r as object), cuentas_sin_version: sinVersion.length, mensajes_sin_esas_versiones: sinVersiones };
}

/* ── Agentes de respuestas ─────────────────────────────────────────────────────────────── */

const OBJETIVO: Record<string, string> = { reunion: "book_meeting", informacion: "share_info", cualificar: "qualify", otro: "custom" };
const TONO: Record<string, string> = { profesional: "professional", informal: "casual", cercano: "friendly", directo: "direct" };
const LARGO: Record<string, string> = { corta: "short", media: "medium", larga: "long" };
const CATEGORIAS = ["Interesado", "Pregunta", "Derivado"];

async function camposAgente(ctx: Ctx, a: Record<string, any>): Promise<Record<string, unknown> | { error: string }> {
  const f: Record<string, unknown> = {};
  if (a.nombre !== undefined) f.name = frase(a.nombre, 120);
  if (a.objetivo !== undefined) {
    const o = OBJETIVO[normalNombre(a.objetivo)];
    if (!o) return { error: "Objetivo no válido: reunion, informacion, cualificar u otro" };
    f.primary_goal = o; f.custom_goal = o === "custom" ? frase(a.objetivo_texto, 500) : "";
    if (o === "custom" && !f.custom_goal) return { error: "Explica el objetivo en objetivo_texto" };
  }
  if (a.campanas !== undefined || a.etiquetas !== undefined || a.toda_la_cuenta) {
    const camps = textos(a.campanas), tags = textos(a.etiquetas);
    for (const id of camps) await campanaDelCliente(ctx, id);
    f.scope_type = camps.length ? "campaign" : tags.length ? "tags" : "account";
    f.campaign_ids = camps; f.account_tags = tags;
  }
  if (a.responde_a !== undefined) {
    const cs = CATEGORIAS.filter((c) => textos(a.responde_a).some((x) => normalNombre(x).startsWith(normalNombre(c).slice(0, 6))));
    if (!cs.length) return { error: "responde_a: Interesado, Pregunta o Derivado" };
    f.category_mode = "specific"; f.categories = cs;
  }
  if (a.tono !== undefined) { f.tone = TONO[normalNombre(a.tono)]; if (!f.tone) return { error: "Tono: profesional, informal, cercano o directo" }; }
  if (a.longitud !== undefined) { f.length = LARGO[normalNombre(a.longitud)]; if (!f.length) return { error: "Longitud: corta, media o larga" }; }
  if (a.instrucciones !== undefined) f.style_prompt = parrafo(a.instrucciones);
  if (a.sobre_el_negocio !== undefined) f.business_context = parrafo(a.sobre_el_negocio, 10000);
  if (a.objeciones !== undefined) f.objection_handling = parrafo(a.objeciones, 10000);
  if (a.firma !== undefined) f.signature_name = frase(a.firma, 80);
  if (a.espera_minutos !== undefined) f.delay_minutes = entero(a.espera_minutos, 5, 0, 1440);
  if (a.maximo_al_dia !== undefined) f.max_replies_per_day = entero(a.maximo_al_dia, 50, 1, 500);
  if (a.enlaces !== undefined) {
    const rs = (Array.isArray(a.enlaces) ? a.enlaces : []).map((r: any) => ({ name: frase(r?.nombre || r?.url, 120), url: String(r?.url || "").trim().slice(0, 500) })).filter((r: any) => /^https?:\/\//i.test(r.url));
    f.resources = rs;
  }
  return f;
}
const lineasAgente = (f: Record<string, any>, nombreCamp: Map<string, string>) => [
  f.primary_goal && `Objetivo: ${({ book_meeting: "conseguir reunión", share_info: "compartir información", qualify: "cualificar al lead", custom: f.custom_goal } as any)[f.primary_goal]}`,
  f.scope_type && `Responde en: ${f.scope_type === "campaign" ? (f.campaign_ids as string[]).map((id) => `"${nombreCamp.get(id) || "campaña"}"`).join(", ") : f.scope_type === "tags" ? `cuentas con ${(f.account_tags as string[]).map((t) => `"${t}"`).join(", ")}` : "toda la cuenta"}`,
  f.categories && `Contesta a: ${(f.categories as string[]).join(", ")}`,
  f.tone && `Tono ${Object.keys(TONO).find((k) => TONO[k] === f.tone)}`,
  f.reply_mode && (f.reply_mode === "auto" ? "Responde solo" : "Prepara borradores para que los revises"),
  typeof f.is_active === "boolean" && (f.is_active ? "Se enciende" : "Queda apagado hasta que lo enciendas"),
].filter(Boolean) as string[];

const nombresCampanas = async (ctx: Ctx, ids: unknown) => {
  const l = textos(ids);
  if (!l.length) return new Map<string, string>();
  const { data } = await ctx.db.from("campaigns").select("id, name").in("id", l);
  return new Map(((data || []) as any[]).map((c) => [c.id, c.name] as [string, string]));
};

/* ── Herramientas ──────────────────────────────────────────────────────────────────────── */

export async function ejecutarPanel(ctx: Ctx, nombre: string, a: Record<string, any>): Promise<unknown> {
  const { db, cliente } = ctx;
  switch (nombre) {
    case "asignar_version": return await asignarVersion(ctx, a);

    case "ver_reparto": {
      const camp = await campanaDelCliente(ctx, a.campaign_id);
      const [pasos, cuentas] = [await pasosOrdenados(db, camp.id), await cuentasDeCampana(ctx, camp.id)];
      const personas = new Map<string, number>();
      for (const c of cuentas) { const n = String(c.first_name || "").trim() || "(sin nombre)"; personas.set(n, (personas.get(n) || 0) + 1); }
      return {
        campana: camp.name, estado: camp.status, cuentas: cuentas.length,
        personas: [...personas.entries()].map(([nombre, n]) => ({ nombre, cuentas: n })).sort((x, y) => y.cuentas - x.cuentas).slice(0, 60),
        mensajes: pasos.map((p, i) => {
          const m = repartoActual(p), r = repartoDe(p, cuentas);
          return { step_id: p.id, posicion: i + 1, versiones: [...m.entries()].map(([s, q], j) => ({ version: letra(s), la_envian: textoRemitentes(q), cuentas: r.porVersion[j]?.length || 0 })), cuentas_que_no_envian: r.sinVersion.length };
        }),
      };
    }

    case "encender_variante": {
      const { st, camp, posicion } = await pasoDelCliente(ctx, a.step_id);
      const slot = slotDeLetra(a.letra), estado = readState(st), v = versionsOf(estado).find((x) => x.slot === slot);
      if (String(a.letra || "").trim().toUpperCase() === "A") return { error: "La A es el mensaje principal: no se apaga. Para dejar de enviarla, cambia su texto o bórrala desde la secuencia" };
      if (!slot || !v) return { error: `Ese mensaje no tiene versión ${String(a.letra || "").toUpperCase()}` };
      const on = a.encendida !== false;
      if (v.enabled === on) return { ok: true, verificado: true, ya_estaba: true, letra: v.label };
      const next = on ? enableSlot(estado, slot) : disableSlot(estado, slot);
      const antes = { variants: estado.variants, variants_off: estado.off }, despues = { variants: next.variants, variants_off: next.off };
      await escribirPasoVerificado(db, st.id, despues, antes);
      const summary = `Versión ${v.label} del mensaje ${posicion} de "${camp.name}" ${on ? "encendida" : "apagada"}`;
      const id = await registrar(ctx, { kind: "variant_state", campaign_id: camp.id, step_id: st.id, summary, before: antes, after: despues });
      tarjetaCambio(ctx, id, summary, false, { campaign_name: camp.name, posicion, lineas: [on ? "Se vuelve a enviar repartida con las demás" : "Deja de enviarse; su texto se guarda"] });
      return { ok: true, verificado: true, letra: v.label, encendida: on };
    }

    case "renombrar_campana": {
      const camp = await campanaDelCliente(ctx, a.campaign_id);
      const nuevo = frase(a.nombre, 200);
      if (!nuevo) return { error: "Falta el nombre nuevo" };
      return await guardarOAplicar(ctx, { kind: "campana_ajustes", payload: { campaign_id: camp.id, cambios: { name: nuevo } }, summary: `"${camp.name}" pasa a llamarse "${nuevo}"`, lineas: [], pendiente: false, campaign_id: camp.id });
    }

    case "duplicar_campana": {
      const camp = await campanaDelCliente(ctx, a.campaign_id);
      const { data: c } = await db.from("campaigns").select("*").eq("id", camp.id).single();
      const pasos = await pasosOrdenados(db, camp.id);
      if (!pasos.length) return { error: "Esa campaña no tiene mensajes que copiar" };
      const nombreNuevo = frase(a.nombre, 200) || `${camp.name} (copia)`;
      const copia = ["daily_limit", "send_start_hour", "send_end_hour", "timezone", "send_days", "stop_on_reply", "text_only_emails", "first_email_text_only", "domain_limit_enabled", "domain_daily_limit", "provider_matching", "break_thread_after", "slow_ramp_enabled", "slow_ramp_max", "slow_ramp_increment", "ab_test_enabled"];
      const conCuentas = a.con_cuentas !== false;
      const { data: nueva, error } = await db.from("campaigns").insert({
        user_id: cliente.id, name: nombreNuevo, status: "draft", account_tags: conCuentas ? (c as any).account_tags || [] : [],
        ...Object.fromEntries(copia.filter((k) => (c as any)[k] !== undefined && (c as any)[k] !== null).map((k) => [k, (c as any)[k]])),
      }).select("id").single();
      if (error || !nueva) throw new Error(`No se pudo copiar la campaña: ${error?.message}`);
      const id2 = (nueva as any).id as string;
      try {
        const { error: e2 } = await db.from("campaign_steps").insert(pasos.map((p, i) => ({ campaign_id: id2, step_order: i + 1, subject: p.subject, body: p.body, delay_days: p.delay_days, variants: p.variants || [], variants_off: p.variants_off || [], senders: p.senders ?? null })));
        if (e2) throw new Error(e2.message);
        let directas: string[] = [];
        if (conCuentas) {
          const { data: d } = await db.from("campaign_accounts").select("account_id").eq("campaign_id", camp.id);
          directas = ((d || []) as any[]).map((x) => x.account_id);
          if (directas.length) await ponerDirectas(db, id2, [], directas);
        }
        const leidos = await pasosOrdenados(db, id2);
        const mal = leidos.length !== pasos.length || leidos.some((p, i) => p.body !== pasos[i].body || !igualesValor(p.variants || [], pasos[i].variants || []));
        if (mal) throw new Error("los mensajes no quedaron iguales que en la original");
      } catch (e) {
        await db.from("campaign_steps").delete().eq("campaign_id", id2);
        await db.from("campaigns").delete().eq("id", id2);
        throw new Error(`No se pudo copiar la campaña: ${e instanceof Error ? e.message : String(e)}`);
      }
      const summary = `Copia de "${camp.name}" creada en borrador: "${nombreNuevo}"`;
      const id = await registrar(ctx, { kind: "campaign_create", campaign_id: id2, summary, after: { id: id2 } });
      tarjetaCambio(ctx, id, summary, false, { campaign_name: nombreNuevo, lineas: [`${pasos.length} mensajes con sus versiones`, conCuentas ? "Con las mismas cuentas" : "Sin cuentas", "Sin leads: los añades tú"] });
      return { ok: true, verificado: true, campaign_id: id2, nota: "En borrador y sin leads" };
    }

    case "ver_carpetas": {
      const [{ data: fs }, { data: its }, { data: cs }] = await Promise.all([
        db.from("campaign_folders").select("id, name, color").eq("user_id", cliente.id),
        db.from("campaign_folder_items").select("campaign_id, folder_id").eq("user_id", cliente.id),
        db.from("campaigns").select("id, name").eq("user_id", cliente.id),
      ]);
      const nombreDe = new Map(((cs || []) as any[]).map((c) => [c.id, c.name]));
      const dentro = new Set(((its || []) as any[]).map((i) => i.campaign_id));
      return {
        carpetas: ((fs || []) as any[]).map((f) => ({ carpeta: f.name, campanas: ((its || []) as any[]).filter((i) => i.folder_id === f.id).map((i) => nombreDe.get(i.campaign_id)).filter(Boolean) })),
        campanas_sueltas: ((cs || []) as any[]).filter((c) => !dentro.has(c.id)).map((c) => c.name).slice(0, 100),
      };
    }

    case "organizar_carpetas": {
      const ids = [...new Set(textos(a.campaign_ids))];
      if (!ids.length) return { error: "Di qué campañas mover" };
      const camps = [];
      for (const id of ids) camps.push(await campanaDelCliente(ctx, id));
      const carpeta = a.sacar ? "" : frase(a.carpeta, 80);
      if (!a.sacar && !carpeta) return { error: "Di el nombre de la carpeta" };
      const { data: fs } = await db.from("campaign_folders").select("id, name").eq("user_id", cliente.id);
      const existe = carpeta ? ((fs || []) as any[]).find((f) => normalNombre(f.name) === normalNombre(carpeta)) : null;
      const nombres = camps.map((c) => `"${c.name}"`);
      const quienes = nombres.length <= 3 ? nombres.join(", ") : `${nombres.length} campañas`;
      return await guardarOAplicar(ctx, {
        kind: "carpetas", payload: { ids, carpeta: existe?.name || carpeta, folder_id: existe?.id ?? null, color: /^#[0-9a-f]{6}$/i.test(String(a.color || "")) ? a.color : "#1D33FD" },
        summary: carpeta ? `${quienes} en la carpeta "${existe?.name || carpeta}"` : `${quienes} fuera de su carpeta`,
        lineas: [...(carpeta && !existe ? ["Carpeta nueva"] : []), ...(nombres.length > 3 ? [nombres.slice(0, 8).join(", ") + (nombres.length > 8 ? ` y ${nombres.length - 8} más` : "")] : [])], pendiente: false,
      });
    }

    case "ver_agentes": {
      const { data } = await db.from("auto_reply_rules").select("*").eq("user_id", cliente.id).order("created_at", { ascending: false });
      const filas = (data || []) as any[];
      const nombres = await nombresCampanas(ctx, filas.flatMap((f) => f.campaign_ids || []));
      return {
        agentes: filas.map((f) => ({
          agente_id: f.id, nombre: f.name, encendido: f.is_active, modo: f.reply_mode === "auto" ? "responde solo" : "borradores",
          responde_en: f.scope_type === "campaign" ? (f.campaign_ids || []).map((id: string) => nombres.get(id)) : f.scope_type === "tags" ? f.account_tags : "toda la cuenta",
          responde_a: f.categories, instrucciones: String(f.style_prompt || "").slice(0, 600), sobre_el_negocio: String(f.business_context || "").slice(0, 600), firma: f.signature_name,
        })),
      };
    }

    case "crear_agente": {
      const f = await camposAgente(ctx, { objetivo: "reunion", toda_la_cuenta: true, responde_a: ["Interesado", "Pregunta"], tono: "cercano", longitud: "corta", ...a });
      if ("error" in f) return f;
      if (!f.name) return { error: "Pon un nombre al agente" };
      // Nace siempre apagado y en borradores: encenderlo lo decide el usuario.
      const payload = { id: null, campos: { ...f, reply_mode: "draft", is_active: false } };
      const nombres = await nombresCampanas(ctx, f.campaign_ids);
      const r = await guardarOAplicar(ctx, { kind: "agente", payload, summary: `Agente "${f.name}" creado`, lineas: lineasAgente(payload.campos as any, nombres), pendiente: false });
      return { ...(r as object), nota: "Creado APAGADO y en modo borradores. Se enciende en Agentes IA, o con editar_agente si el usuario lo pide" };
    }

    case "editar_agente": {
      const { data: ag } = await db.from("auto_reply_rules").select("*").eq("id", String(a.agente_id || "")).eq("user_id", cliente.id).maybeSingle();
      if (!ag) return { error: "Ese agente no existe (míralo con ver_agentes)" };
      const f = await camposAgente(ctx, a);
      if ("error" in f) return f;
      if (typeof a.encendido === "boolean") f.is_active = a.encendido;
      if (a.modo !== undefined) f.reply_mode = /solo|auto/.test(normalNombre(a.modo)) ? "auto" : "draft";
      if (!Object.keys(f).length) return { error: "No hay nada que cambiar" };
      // Encenderlo o dejarle responder solo hace que salgan correos: siempre lo confirma el usuario.
      const enciende = (f.is_active === true && !(ag as any).is_active) || (f.reply_mode === "auto" && (ag as any).reply_mode !== "auto");
      return await guardarOAplicar(ctx, {
        kind: "agente", payload: { id: (ag as any).id, campos: f }, summary: `Agente "${f.name || (ag as any).name}" ${enciende ? "se enciende" : "actualizado"}`,
        lineas: lineasAgente(f as any, await nombresCampanas(ctx, f.campaign_ids)), pendiente: enciende, sensible: enciende,
        aviso: enciende ? "A partir de ahora contestará a tus leads. Confírmalo tú." : undefined,
      });
    }

    case "mover_contacto_crm": {
      const email = String(a.email || "").trim().toLowerCase();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return { error: "Falta el email del contacto" };
      const etapas: Record<string, string> = { interesado: "Interesado", reunion: "Reunión", propuesta: "Propuesta", negociacion: "Negociación", cliente: "Cliente", perdido: "Perdido" };
      const etapa = Object.keys(etapas).find((k) => k === normalNombre(a.etapa));
      if (a.etapa !== undefined && !etapa) return { error: `Etapa no válida: ${Object.keys(etapas).join(", ")}` };
      const { data: ya } = await db.from("crm_contacts").select("*").eq("user_id", cliente.id).eq("email", email).maybeSingle();
      const campos: Record<string, unknown> = { ...(etapa ? { stage: etapa } : {}) };
      for (const [k, v] of [["name", a.nombre], ["company", a.empresa], ["next_step", a.siguiente_paso]] as const) if (v !== undefined) campos[k] = frase(v, 300);
      if (a.valor !== undefined && Number(a.valor) >= 0) campos.value = Math.round(Number(a.valor) * 100) / 100;
      if (!Object.keys(campos).length) return { error: "Di qué cambiar del contacto" };
      return await guardarOAplicar(ctx, {
        kind: "crm", payload: { email, campos }, pendiente: false,
        summary: etapa ? `${(ya as any)?.name || email} en «${etapas[etapa]}» del CRM` : `Contacto ${(ya as any)?.name || email} actualizado en el CRM`,
        lineas: [...(ya ? [] : ["Contacto nuevo en el CRM"]), ...(campos.value !== undefined ? [`Valor: ${campos.value} €`] : []), ...(campos.next_step ? [`Siguiente paso: ${campos.next_step}`] : [])],
      });
    }
  }
  return { error: `No conozco la herramienta ${nombre}` };
}

/* ── Escribir, comprobar y deshacer ────────────────────────────────────────────────────── */

export async function aplicarPanel(db: Db, clientId: string, kind: string, p: any, guardar: (antes: unknown) => void): Promise<unknown> {
  if (kind === "version_senders") {
    const { data } = await db.from("campaign_steps").select("*").in("id", p.pasos.map((x: any) => x.id));
    const filas = new Map(((data || []) as any[]).map((x) => [x.id, x]));
    if (p.pasos.some((x: any) => !filas.has(x.id) || filas.get(x.id).campaign_id !== p.campaign_id)) throw new Error("Uno de los mensajes ya no existe");
    const antes = p.pasos.map((x: any) => { const s = filas.get(x.id); return { id: x.id, senders: s.senders ?? null, variants: s.variants ?? [], variants_off: s.variants_off ?? [] }; });
    guardar(antes);
    for (const x of p.pasos) {
      const { error } = await db.from("campaign_steps").update(pasoConReparto(filas.get(x.id), x.slots)).eq("id", x.id);
      if (error) throw new Error(`No se pudo guardar quién envía cada versión: ${error.message}`);
    }
    return antes;
  }
  if (kind === "carpetas") {
    const { data: its } = await db.from("campaign_folder_items").select("campaign_id, folder_id").eq("user_id", clientId).in("campaign_id", p.ids);
    const antes: Record<string, unknown> = { items: its || [], ids: p.ids, creada: null };
    guardar(antes);
    if (!p.carpeta) {
      const { error } = await db.from("campaign_folder_items").delete().eq("user_id", clientId).in("campaign_id", p.ids);
      if (error) throw new Error(`No se pudieron sacar de la carpeta: ${error.message}`);
      return antes;
    }
    let folder = p.folder_id;
    if (!folder) {
      const { data, error } = await db.from("campaign_folders").insert({ user_id: clientId, name: p.carpeta, color: p.color }).select("id").single();
      if (error || !data) throw new Error(`No se pudo crear la carpeta: ${error?.message}`);
      folder = (data as any).id; antes.creada = folder; p.folder_id = folder;
    }
    const { error } = await db.from("campaign_folder_items").upsert(p.ids.map((campaign_id: string) => ({ campaign_id, folder_id: folder, user_id: clientId })), { onConflict: "campaign_id" });
    if (error) throw new Error(`No se pudieron mover a la carpeta: ${error.message}`);
    return antes;
  }
  if (kind === "agente") {
    if (!p.id) {
      const { data, error } = await db.from("auto_reply_rules").insert({ user_id: clientId, ...p.campos }).select("id").single();
      if (error || !data) throw new Error(`No se pudo crear el agente: ${error?.message}`);
      p.nuevo = (data as any).id;
      const antes = { creado: p.nuevo };
      guardar(antes);
      return antes;
    }
    const { data } = await db.from("auto_reply_rules").select("*").eq("id", p.id).eq("user_id", clientId).maybeSingle();
    if (!data) throw new Error("Ese agente ya no existe");
    const antes = { id: p.id, campos: Object.fromEntries(Object.keys(p.campos).map((k) => [k, (data as any)[k] ?? null])) };
    guardar(antes);
    const { error } = await db.from("auto_reply_rules").update({ ...p.campos, updated_at: new Date().toISOString() }).eq("id", p.id).eq("user_id", clientId);
    if (error) throw new Error(`No se pudo cambiar el agente: ${error.message}`);
    return antes;
  }
  if (kind === "crm") {
    const { data } = await db.from("crm_contacts").select("*").eq("user_id", clientId).eq("email", p.email).maybeSingle();
    if (data) {
      const antes = { id: (data as any).id, campos: Object.fromEntries(Object.keys(p.campos).map((k) => [k, (data as any)[k] ?? null])) };
      guardar(antes);
      const { error } = await db.from("crm_contacts").update({ ...p.campos, updated_at: new Date().toISOString() }).eq("id", (data as any).id);
      if (error) throw new Error(`No se pudo cambiar el contacto: ${error.message}`);
      return antes;
    }
    const { data: n, error } = await db.from("crm_contacts").insert({ user_id: clientId, email: p.email, source: "manual", ...p.campos }).select("id").single();
    if (error || !n) throw new Error(`No se pudo crear el contacto: ${error?.message}`);
    const antes = { creado: (n as any).id };
    guardar(antes);
    return antes;
  }
  throw new Error("Cambio desconocido");
}

/** Vuelve a leer lo guardado: [] = quedó exactamente como se pidió. */
export async function verificarPanel(db: Db, clientId: string, kind: string, p: any): Promise<string[]> {
  if (kind === "version_senders") {
    const { data } = await db.from("campaign_steps").select("*").in("id", p.pasos.map((x: any) => x.id));
    const filas = new Map(((data || []) as any[]).map((x) => [x.id, x]));
    return p.pasos.filter((x: any) => {
      const st = filas.get(x.id);
      if (!st) return true;
      const real = repartoActual(st);
      return Object.entries(x.slots).some(([s, r]) => !real.has(Number(s)) || !igualesValor(clavesDe(r as Remitentes | null), clavesDe(real.get(Number(s)) ?? null), true));
    }).map((x: any) => `el mensaje ${x.posicion} no tiene el reparto pedido`);
  }
  if (kind === "carpetas") {
    const { data } = await db.from("campaign_folder_items").select("campaign_id, folder_id").eq("user_id", clientId).in("campaign_id", p.ids);
    const de = new Map(((data || []) as any[]).map((i) => [i.campaign_id, i.folder_id]));
    const mal = p.ids.filter((id: string) => (p.carpeta ? de.get(id) !== p.folder_id : de.has(id)));
    return mal.length ? [`${mal.length} campañas no están donde se pidió`] : [];
  }
  if (kind === "agente" || kind === "crm") {
    const q = kind === "agente" ? db.from("auto_reply_rules").select("*").eq("id", p.id || p.nuevo) : db.from("crm_contacts").select("*").eq("email", p.email);
    const { data } = await q.eq("user_id", clientId).maybeSingle();
    return diferencias(p.campos, data as Record<string, unknown> | null);
  }
  return [];
}

export async function deshacerPanel(db: Db, ch: any, clientId: string): Promise<string | void> {
  const b = ch.before || {};
  const falla = (error: any) => { if (error) throw new Error(error.message); };
  if (ch.kind === "version_senders") {
    for (const x of Array.isArray(b) ? b : []) {
      const { id, ...antes } = x;
      falla((await db.from("campaign_steps").update(antes).eq("id", id)).error);
    }
    return;
  }
  if (ch.kind === "carpetas") {
    falla((await db.from("campaign_folder_items").delete().eq("user_id", clientId).in("campaign_id", b.ids || [])).error);
    if ((b.items || []).length) falla((await db.from("campaign_folder_items").upsert(b.items.map((i: any) => ({ ...i, user_id: clientId })), { onConflict: "campaign_id" })).error);
    if (b.creada) {
      // La carpeta nueva se quita sólo si se ha quedado vacía.
      const { data } = await db.from("campaign_folder_items").select("campaign_id").eq("folder_id", b.creada).limit(1);
      if (!data?.length) falla((await db.from("campaign_folders").delete().eq("id", b.creada).eq("user_id", clientId)).error);
    }
    return;
  }
  const tabla = ch.kind === "agente" ? "auto_reply_rules" : "crm_contacts";
  if (b.creado) {
    if (ch.kind === "agente") {
      const { data } = await db.from(tabla).select("is_active").eq("id", b.creado).maybeSingle();
      if ((data as any)?.is_active) throw new Error("Ese agente ya está encendido: apágalo antes en Agentes IA");
    }
    falla((await db.from(tabla).delete().eq("id", b.creado).eq("user_id", clientId)).error);
    return;
  }
  falla((await db.from(tabla).update(b.campos || {}).eq("id", b.id).eq("user_id", clientId)).error);
}
