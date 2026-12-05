// WhatsApp (30-11-2026): lo que comparten whatsapp-api, whatsapp-engine, linkedin-engine (paso
// "WhatsApp" de LinkedIn) y el webhook: cuentas, Unibox, envíos con topes y respuestas.
import { unipile, UnipileError, type UnipileConfig } from "./unipile.ts";
import { hayHueco, leerPlazas, mensajeLimite } from "./channel-seats.ts";
import { dropIfMovedWa, isUnlinkedStatus, runLater } from "./channel-cleanup.ts";
import { inWindow, jitterMs, startOfLocalDay } from "./linkedin.ts";
import { classifyWaError, newChatsLeftToday, normalizePhone, phoneFromWaId, shouldRestartWarmup, waUserId, waWarmupUntil, WA_GAP_MAX, WA_GAP_MIN, WA_LOW_REPLY } from "./whatsapp.ts";

// deno-lint-ignore no-explicit-any
type Admin = any;
// deno-lint-ignore no-explicit-any
type Obj = any;

export const WA_ACCOUNT_STATUS: Record<string, string> = {
  running: "ok", degraded: "ok", partial: "ok", errored: "error", disconnected: "credentials",
};

export interface WaAccountRow {
  id: string; user_id: string; unipile_account_id: string; own_provider_id: string | null; status: string;
  daily_new_chats: number; daily_messages: number; send_start_hour: number; send_end_hour: number; timezone: string; send_days: number[];
  paused_until: string | null; next_action_at: string; connected_at?: string | null;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Perfil propio (con 3 intentos: justo tras escanear Unipile a veces aún no lo tiene). */
async function waMe(cfg: UnipileConfig, accId: string): Promise<Obj | null> {
  for (let i = 0; i < 3; i++) {
    try { return await unipile<Obj>(cfg, "GET", `/${encodeURIComponent(accId)}/users/me`, { timeoutMs: 8_000 }); }
    catch { if (i < 2) await sleep(2_000); }
  }
  return null;
}
const phoneOf = (me: Obj) => normalizePhone(me?.phone_numbers?.[0]) || normalizePhone(me?.public_identifier) || phoneFromWaId(me?.id);

export async function saveWaAccount(admin: Admin, cfg: UnipileConfig, userId: string, a: Obj, knownMe?: Obj | null): Promise<string | null> {
  if (String(a?.provider || "").toLowerCase() !== "whatsapp" || !a?.id) return null;
  const { data: prev } = await admin.from("whatsapp_accounts").select("status, connected_at, disconnected_at, updated_at")
    .eq("user_id", userId).eq("unipile_account_id", a.id).maybeSingle();
  // Estado de Unipile (05-12-2026): «disconnected» sale unos segundos justo al conectar y en cortes que
  // se arreglan solos. Se pregunta otra vez antes de creérselo; un estado que no conocemos
  // («connecting»…) no tumba la cuenta: se queda como estaba (nueva → conectada).
  let raw = String(a.status || "").toLowerCase();
  if (isUnlinkedStatus(raw)) {
    await sleep(6_000);
    try { raw = String((await unipile<Obj>(cfg, "GET", `/accounts/${encodeURIComponent(a.id)}`, { timeoutMs: 8_000 }))?.status || raw).toLowerCase(); } catch { /* se queda el primero */ }
  }
  const mapped = WA_ACCOUNT_STATUS[raw];
  const status = a.is_locked ? "error" : mapped || (prev as { status?: string } | null)?.status || "ok";
  const row: Record<string, unknown> = {
    user_id: userId, unipile_account_id: a.id, name: a.name || null, own_provider_id: a.user_id || null,
    status, updated_at: new Date().toISOString(),
  };
  const me = knownMe || await waMe(cfg, a.id);
  if (me) {
    if (me.display_name) row.name = me.display_name;
    if (me.id) row.own_provider_id = me.id;
    const ph = phoneOf(me);
    if (ph) row.phone = ph;
    if (me.public_picture_url) row.picture_url = me.public_picture_url;
  }
  if (row.status === "ok") { row.pause_reason = null; }
  else if (row.status === "credentials") { row.pause_reason = "El WhatsApp se ha desconectado. Vuelve a escanear el QR."; }
  // Recién conectado (o vuelve tras más de una hora caído): empieza la espera de 24 h antes de escribir.
  if (row.status === "ok" && shouldRestartWarmup(prev as Parameters<typeof shouldRestartWarmup>[0])) row.connected_at = new Date().toISOString();
  const { data, error } = await admin.from("whatsapp_accounts").upsert(row, { onConflict: "user_id,unipile_account_id" }).select("id").single();
  if (error) console.error("saveWaAccount:", error.message);
  return (data as { id: string } | null)?.id || null;
}

/** Liga una cuenta de Unipile a un usuario, salvo que ya sea de otro. */
export async function claimWaAccount(admin: Admin, cfg: UnipileConfig, userId: string, a: Obj): Promise<{ id: string | null; error?: string; code?: string }> {
  if (String(a?.provider || "").toLowerCase() !== "whatsapp") return { id: null, error: "Esa cuenta no es de WhatsApp." };
  const { data: other } = await admin.from("whatsapp_accounts").select("id")
    .eq("unipile_account_id", a.id).neq("user_id", userId).neq("status", "deleted").limit(1);
  if (other?.length) return { id: null, error: "Ese WhatsApp ya está conectado en otro usuario." };
  const { data: mine } = await admin.from("whatsapp_accounts").select("id")
    .eq("unipile_account_id", a.id).eq("user_id", userId).neq("status", "deleted").limit(1);
  const nueva = !mine?.length;
  // ¿El mismo número que ya tenía (otra sesión, o uno que se desvinculó y se quitó)? Se aprovecha la
  // ficha de siempre, con sus conversaciones y campañas, y se quita la conexión vieja de Unipile: dos
  // dispositivos vinculados del mismo número no hacen falta.
  let old: { id: string; unipile_account_id: string; status: string } | null = null;
  const me = await waMe(cfg, a.id);
  {
    const phone = me ? phoneOf(me) : null;
    if (phone && nueva) {
      const { data: olds } = await admin.from("whatsapp_accounts").select("id, unipile_account_id, status")
        .eq("user_id", userId).eq("phone", phone).neq("unipile_account_id", a.id).order("updated_at", { ascending: false }).limit(10);
      const list = (olds || []) as { id: string; unipile_account_id: string; status: string }[];
      old = list.find((o) => o.status !== "deleted") || list[0] || null;
    }
  }
  const revive = !!old && old.status === "deleted";
  // Número nuevo (03-12-2026), o uno quitado que vuelve: solo si cabe en su plan + cuentas extra.
  if (nueva && (!old || revive)) {
    const p = await leerPlazas(admin, userId, null, "whatsapp");
    if (!hayHueco(p)) {
      try { await unipile(cfg, "DELETE", `/accounts/${encodeURIComponent(a.id)}`); } catch { /* ya no estaba */ }
      return { id: null, code: "limite_cuentas", error: mensajeLimite(p) };
    }
  }
  if (old) {
    await admin.from("whatsapp_accounts").update({ unipile_account_id: a.id, status: "error", pause_reason: null, updated_at: new Date().toISOString() }).eq("id", old.id);
    if (!revive) { try { await unipile(cfg, "DELETE", `/accounts/${encodeURIComponent(old.unipile_account_id)}`); } catch { /* ya no estaba */ } }
  }
  const id = await saveWaAccount(admin, cfg, userId, a, me);
  // El mismo número en otra cuenta de Funnyleads: WhatsApp echa esa conexión. Se retira (si Unipile
  // confirma que está caída) para que no se quede colgada; en segundo plano, sin hacer esperar al QR.
  if (id) runLater(async () => {
    await sleep(10_000);
    const { data: mineRow } = await admin.from("whatsapp_accounts").select("phone").eq("id", id).maybeSingle();
    const phone = (mineRow as { phone: string | null } | null)?.phone;
    if (!phone) return;
    const { data: others } = await admin.from("whatsapp_accounts").select("id, unipile_account_id, phone, connected_at")
      .eq("phone", phone).neq("user_id", userId).neq("status", "deleted").limit(5);
    for (const o of (others || []) as { id: string; unipile_account_id: string; phone: string; connected_at: string | null }[]) {
      await dropIfMovedWa(admin, cfg, o).catch(() => "error");
    }
  });
  return { id };
}

/** Vale de "Conectar WhatsApp" (state) de las últimas 2 h → quién lo pidió. */
export async function findWaLinkRequest(admin: Admin, state: string): Promise<{ user_id: string; reconnect_account_id: string | null } | null> {
  if (!/^[0-9a-f-]{36}$/.test(state || "")) return null;
  const { data } = await admin.from("whatsapp_link_requests").select("user_id, reconnect_account_id")
    .eq("state", state).gte("created_at", new Date(Date.now() - 2 * 3_600_000).toISOString()).maybeSingle();
  if (data) await admin.from("whatsapp_link_requests").update({ used_at: new Date().toISOString() }).eq("state", state).is("used_at", null);
  return data || null;
}

// ── Unibox ─────────────────────────────────────────────────────────────────────────────────────
const attachmentsOf = (m: Obj) => Array.isArray(m?.attachments)
  ? m.attachments.map((a: Obj) => ({ id: a?.id || null, name: a?.filename || a?.file_name || null, type: a?.mimetype || a?.type || null }))
  : [];

/** Guarda un mensaje (objeto Message V2). Devuelve el id de la conversación. */
export async function storeWaMessage(admin: Admin, userId: string, accountId: string, chatId: string, m: Obj, attendee: Obj = {}): Promise<string | null> {
  if (!chatId || !m?.id) return null;
  const { data, error } = await admin.rpc("whatsapp_store_message", {
    p_user: userId, p_account: accountId, p_chat_id: chatId, p_attendee: attendee || {},
    p_message_id: String(m.id), p_is_sender: !!m.is_sender, p_sender: m.sender_id || m?.sender?.id || null,
    p_sender_name: m?.sender?.display_name || null,
    p_text: typeof m.text === "string" && m.text ? m.text : null, p_attachments: attachmentsOf(m),
    p_sent_at: m.timestamp && !Number.isNaN(Date.parse(m.timestamp)) ? m.timestamp : new Date().toISOString(),
  });
  if (error) console.error("whatsapp_store_message:", error.message);
  return (data as string) || null;
}

/** Persona (o grupo) de una conversación de la lista de Unipile. */
export function waAttendee(c: Obj): Obj {
  const group = !!c?.is_group || c?.type === "group";
  if (group) return { is_group: true, name: c?.name || null };
  const u = c?.user || {};
  return {
    is_group: false,
    provider_id: u.id || c?.user_id || null,
    name: u.display_name || c?.name || null,
    phone: normalizePhone(u.public_identifier) || phoneFromWaId(u.id || c?.user_id || c?.id),
  };
}

/** Guarda una conversación de la lista (objeto Chat V2, con `user` y `last_message`). */
export async function storeWaChat(admin: Admin, userId: string, accountId: string, c: Obj): Promise<string | null> {
  if (!c?.id) return null;
  const lm = c.last_message || {};
  const at = c.last_message_timestamp || lm.timestamp || c.updated_at || null;
  const unread = Number(c.unread_count) === -1 ? 1 : Math.max(0, Number(c.unread_count) || 0);
  const text = typeof lm.text === "string" && lm.text ? lm.text : (Array.isArray(lm.attachments) && lm.attachments.length ? "[adjunto]" : null);
  const { data, error } = await admin.rpc("whatsapp_store_message", {
    p_user: userId, p_account: accountId, p_chat_id: String(c.id), p_attendee: waAttendee(c),
    p_last: at ? { text, at, is_sender: typeof lm.is_sender === "boolean" ? lm.is_sender : null, unread } : null,
  });
  if (error) console.error("whatsapp_store_message (chat):", error.message);
  return (data as string) || null;
}

// ── Respuestas ─────────────────────────────────────────────────────────────────────────────────
interface WaLeadRow { id: string; user_id: string; campaign_id: string; status: string }

/** Ha contestado: su secuencia de WhatsApp se para. */
export async function markWaReplied(admin: Admin, lead: WaLeadRow, text: string | null, messageId: string | null, at = new Date(), via = "whatsapp"): Promise<void> {
  const { data: c } = await admin.from("whatsapp_campaigns").select("account_id").eq("id", lead.campaign_id).maybeSingle();
  await admin.from("whatsapp_leads").update({ status: "replied", replied_at: at.toISOString(), last_error: null })
    .eq("id", lead.id).neq("status", "replied");
  const row = {
    user_id: lead.user_id, account_id: c?.account_id || null, campaign_id: lead.campaign_id, lead_id: lead.id, kind: "reply",
    text: ((via === "email" ? "[correo] " : "") + (text || "")).slice(0, 4000) || null, unipile_message_id: messageId,
  };
  if (messageId) await admin.from("whatsapp_activity").upsert(row, { onConflict: "unipile_message_id", ignoreDuplicates: true });
  else await admin.from("whatsapp_activity").insert(row);
}

/** Su último mensaje en la conversación desde `sinceMs` (o null). Lee de Unipile. */
export async function lastReplyInChat(cfg: UnipileConfig, unipileAccountId: string, chatId: string, sinceMs: number): Promise<Obj | null> {
  const r = await unipile<{ data?: Obj[] }>(cfg, "GET", `/${encodeURIComponent(unipileAccountId)}/chats/${encodeURIComponent(chatId)}/messages`, { query: { limit: 20 } });
  const theirs = (r?.data || []).filter((m: Obj) => !m.is_sender && !m.is_event && Date.parse(m.timestamp) >= sinceMs - 60_000);
  if (!theirs.length) return null;
  return theirs.sort((a: Obj, b: Obj) => Date.parse(b.timestamp) - Date.parse(a.timestamp))[0];
}

/** ¿Ha contestado al correo? Algún correo suyo recibido en la Unibox desde `sinceIso`. */
export async function emailReplySince(admin: Admin, userId: string, email: string | null | undefined, sinceIso: string): Promise<{ text: string | null; at: string } | null> {
  const e = String(email || "").trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(e)) return null;
  const { data } = await admin.from("inbox_messages").select("subject, body_text, received_at, is_sent, is_warmup")
    .eq("user_id", userId).ilike("from_email", e.replace(/[%_\\]/g, "\\$&")).gte("received_at", sinceIso)
    .order("received_at", { ascending: false }).limit(5);
  const hit = ((data || []) as Obj[]).find((m) => !m.is_sent && !m.is_warmup);
  return hit ? { text: String(hit.body_text || hit.subject || "").slice(0, 2000) || null, at: hit.received_at } : null;
}

// ── Envíos con topes ───────────────────────────────────────────────────────────────────────────
/** Lo que le queda hoy a un WhatsApp (sumando campañas de WhatsApp y pasos WhatsApp de LinkedIn). */
export async function waBudget(admin: Admin, acc: WaAccountRow, now = new Date()): Promise<{ newChats: number; messages: number; warmingUntil?: string; lowReplies?: boolean }> {
  const warm = waWarmupUntil(acc.connected_at, now.getTime());
  if (warm) return { newChats: 0, messages: 0, warmingUntil: warm.toISOString() };
  const since = startOfLocalDay(now, acc.timezone).toISOString();
  const [{ data: today }, { data: first }] = await Promise.all([
    admin.from("whatsapp_activity").select("new_chat").eq("account_id", acc.id).eq("kind", "message").eq("ok", true).gte("created_at", since).limit(1000),
    admin.from("whatsapp_activity").select("created_at").eq("account_id", acc.id).eq("kind", "message").eq("ok", true).eq("new_chat", true).order("created_at").limit(1),
  ]);
  const rows = (today || []) as { new_chat: boolean }[];
  const f = (first as { created_at: string }[] | null)?.[0];
  let newChats = newChatsLeftToday({ daily: acc.daily_new_chats, sentToday: rows.filter((r) => r.new_chat).length, daysSinceFirst: f ? Math.floor((now.getTime() - Date.parse(f.created_at)) / 86_400_000) : null });
  // Freno si casi nadie responde (señal de spam para WhatsApp).
  const week = new Date(now.getTime() - 7 * 86_400_000).toISOString();
  const [{ count: new7 }, { count: rep7 }] = await Promise.all([
    admin.from("whatsapp_activity").select("id", { count: "exact", head: true }).eq("account_id", acc.id).eq("kind", "message").eq("ok", true).eq("new_chat", true).gte("created_at", week),
    admin.from("whatsapp_activity").select("id", { count: "exact", head: true }).eq("account_id", acc.id).eq("kind", "reply").gte("created_at", week),
  ]);
  const lowReplies = (new7 || 0) >= WA_LOW_REPLY.minNew && (rep7 || 0) / (new7 || 1) < WA_LOW_REPLY.rate;
  if (lowReplies) newChats = Math.min(newChats, Math.max(0, WA_LOW_REPLY.cap - rows.filter((r) => r.new_chat).length));
  return { newChats, messages: Math.max(0, acc.daily_messages - rows.length), lowReplies };
}

/** ¿Puede enviar ahora este WhatsApp? (estado, pausa, horario y su turno entre envíos). */
export function waCanSendNow(acc: WaAccountRow, now = new Date()): boolean {
  return acc.status === "ok" && (!acc.paused_until || Date.parse(acc.paused_until) <= now.getTime())
    && inWindow(acc, now) && Date.parse(acc.next_action_at) <= now.getTime();
}

/** Coge el turno de envío de la cuenta (atómico: si otro motor lo cogió antes, false). */
export async function claimWaSlot(admin: Admin, acc: WaAccountRow, now = new Date()): Promise<boolean> {
  const next = new Date(now.getTime() + jitterMs(WA_GAP_MIN, WA_GAP_MAX)).toISOString();
  const { data } = await admin.from("whatsapp_accounts").update({ next_action_at: next, last_action_at: now.toISOString() })
    .eq("id", acc.id).lte("next_action_at", now.toISOString()).select("id");
  return !!data?.length;
}

export class WaSendError extends Error {
  constructor(public kind: "no_whatsapp" | "rate" | "auth" | "banned" | "retry", message: string) { super(message); }
}

/** Envía un WhatsApp: en la conversación que ya hay o empezando una con el número.
 *  `checkNumber`: antes de empezar una nueva, comprueba que el número tiene WhatsApp. */
export async function sendWa(cfg: UnipileConfig, unipileAccountId: string, o: { chatId?: string | null; phone?: string | null; text: string }):
  Promise<{ chatId: string; messageId: string | null; newChat: boolean; providerId: string | null }> {
  const A = `/${encodeURIComponent(unipileAccountId)}`;
  try {
    if (o.chatId) {
      const r = await unipile<{ message_id?: string }>(cfg, "POST", `${A}/chats/${encodeURIComponent(o.chatId)}/messages/send`, { json: { text: o.text } });
      return { chatId: o.chatId, messageId: r?.message_id || null, newChat: false, providerId: null };
    }
    if (!o.phone) throw new WaSendError("no_whatsapp", "Sin número de teléfono");
    const uid = waUserId(o.phone);
    // ¿Tiene WhatsApp? (404 = no). Y si ya hay conversación con él, se sigue en ésa.
    const prof = await unipile<Obj>(cfg, "GET", `${A}/users/${encodeURIComponent(uid)}`);
    let existing: string | null = null;
    try {
      const look = await unipile<{ data?: { chat_id: string }[] }>(cfg, "GET", `${A}/users/${encodeURIComponent(prof?.id || uid)}/chat`);
      existing = look?.data?.[0]?.chat_id || null;
    } catch { /* sin conversación previa */ }
    if (existing) {
      const r = await unipile<{ message_id?: string }>(cfg, "POST", `${A}/chats/${encodeURIComponent(existing)}/messages/send`, { json: { text: o.text } });
      return { chatId: existing, messageId: r?.message_id || null, newChat: false, providerId: prof?.id || null };
    }
    const r = await unipile<{ chat_id?: string; message_id?: string | string[] | null }>(cfg, "POST", `${A}/chats/send`, { json: { users_ids: uid, text: o.text } });
    return { chatId: r?.chat_id || uid, messageId: (Array.isArray(r?.message_id) ? r.message_id[0] : r?.message_id) || null, newChat: true, providerId: prof?.id || null };
  } catch (e) {
    if (e instanceof WaSendError) throw e;
    if (e instanceof UnipileError) {
      const k = classifyWaError(e.status, e.type, e.message);
      throw new WaSendError(k, k === "no_whatsapp" ? "Ese número no tiene WhatsApp" : e.message);
    }
    throw new WaSendError("retry", (e as Error).message);
  }
}

/** Apunta un envío en la actividad de la cuenta (sirve para los topes del día). */
export async function logWaSend(admin: Admin, acc: { id: string; user_id: string }, o: {
  campaignId?: string | null; leadId?: string | null; source?: "whatsapp" | "linkedin"; ok: boolean; newChat?: boolean; text?: string | null; error?: string | null; messageId?: string | null;
}) {
  const row = {
    user_id: acc.user_id, account_id: acc.id, campaign_id: o.campaignId || null, lead_id: o.leadId || null, source: o.source || "whatsapp",
    kind: "message", ok: o.ok, new_chat: !!o.newChat && o.ok, text: o.text ? o.text.slice(0, 4000) : null, error: o.error ? o.error.slice(0, 300) : null,
    unipile_message_id: o.messageId || null,
  };
  const { error } = o.messageId
    ? await admin.from("whatsapp_activity").upsert(row, { onConflict: "unipile_message_id", ignoreDuplicates: true })
    : await admin.from("whatsapp_activity").insert(row);
  if (error) console.error("whatsapp_activity:", error.message);
}

/** Error grave de la cuenta al enviar: pausa (429), desconectada o restringida. */
export async function pauseWaAccount(admin: Admin, accId: string, kind: "rate" | "auth" | "banned", now = new Date(), check?: { cfg: UnipileConfig | null; unipileId: string }) {
  // Un envío que falla «por sesión» no basta (05-12-2026): se pregunta a Unipile. Si sigue conectada,
  // solo se espera 20 min; así un error suelto no deja un WhatsApp bueno como desconectado.
  if (kind === "auth" && check?.cfg) {
    let down = true;
    try { down = isUnlinkedStatus((await unipile<Obj>(check.cfg, "GET", `/accounts/${encodeURIComponent(check.unipileId)}`, { timeoutMs: 8_000 }))?.status); }
    catch (e) { down = e instanceof UnipileError && e.status === 404; }
    if (!down) {
      const until = new Date(now.getTime() + 20 * 60_000).toISOString();
      await admin.from("whatsapp_accounts").update({ next_action_at: until }).eq("id", accId);
      return;
    }
  }
  if (kind === "rate") {
    const until = new Date(now.getTime() + 60 * 60_000).toISOString();
    await admin.from("whatsapp_accounts").update({ paused_until: until, next_action_at: until, pause_reason: "WhatsApp pide ir más despacio. Se reanuda sola en una hora." }).eq("id", accId);
  } else if (kind === "auth") {
    await admin.from("whatsapp_accounts").update({ status: "credentials", pause_reason: "El WhatsApp se ha desconectado. Vuelve a escanear el QR." }).eq("id", accId);
  } else {
    const until = new Date(now.getTime() + 48 * 3_600_000).toISOString();
    await admin.from("whatsapp_accounts").update({ paused_until: until, next_action_at: until, pause_reason: "WhatsApp ha limitado este número. Pausado 48 h para protegerlo: revisa el móvil." }).eq("id", accId);
  }
}
