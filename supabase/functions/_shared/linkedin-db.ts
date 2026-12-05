// LinkedIn (28-11-2026): cambios en la base de datos que hacen igual el webhook y el motor
// (cuenta conectada, invitación aceptada, respuesta), para que dé igual quién se entere primero.
import { unipile, type UnipileConfig } from "./unipile.ts";
import { hayHueco, leerPlazas, mensajeLimite } from "./channel-seats.ts";
import { jitterMs, publicIdFromUrl } from "./linkedin.ts";

// deno-lint-ignore no-explicit-any
type Admin = any;

/** Estado de una cuenta en Unipile V2 → el nuestro. degraded/partial: algún producto falla, pero envía. */
export const ACCOUNT_STATUS: Record<string, string> = {
  running: "ok", degraded: "ok", partial: "ok", errored: "error", disconnected: "credentials",
};

// deno-lint-ignore no-explicit-any
export async function saveAccount(admin: Admin, cfg: UnipileConfig, userId: string, a: any): Promise<string | null> {
  if (String(a?.provider || "").toLowerCase() !== "linkedin" || !a?.id) return null;
  const row: Record<string, unknown> = {
    user_id: userId,
    unipile_account_id: a.id,
    name: a.name || null,
    own_provider_id: a.user_id || null,
    status: ACCOUNT_STATUS[String(a.status || "").toLowerCase()] || "error",
    updated_at: new Date().toISOString(),
  };
  if (a.is_locked) row.status = "error";
  // Foto, nombre y perfil público de la propia cuenta: sólo para la pantalla.
  try {
    const me = await unipile<any>(cfg, "GET", `/${encodeURIComponent(a.id)}/users/me`);
    if (me?.public_picture_url) row.picture_url = me.public_picture_url;
    const full = me?.display_name || [me?.first_name, me?.last_name].filter(Boolean).join(" ");
    if (full) row.name = full;
    if (me?.public_identifier) row.username = me.public_identifier;
    if (me?.id && !row.own_provider_id) row.own_provider_id = me.id;
    const prem = me?.specifics?.is_premium ?? me?.is_premium;
    if (typeof prem === "boolean") row.is_premium = prem;
  } catch { /* sin foto */ }
  const { data } = await admin.from("linkedin_accounts").upsert(row, { onConflict: "user_id,unipile_account_id" }).select("id").single();
  return (data as { id: string } | null)?.id || null;
}

/** Trae una cuenta de Unipile por su id (acc_…) y la guarda. null si no es de LinkedIn. */
export async function upsertAccount(admin: Admin, cfg: UnipileConfig, userId: string, unipileId: string): Promise<string | null> {
  const a = await unipile<any>(cfg, "GET", `/accounts/${encodeURIComponent(unipileId)}`);
  return saveAccount(admin, cfg, userId, a);
}

/** La clave de Unipile de la plataforma (una sola fila; sólo la ve el servidor). */
export async function loadPlatform(admin: Admin): Promise<{ api_key: string; webhook_id: string | null; webhook_secret: string | null; validated_at: string | null; service_key: string | null } | null> {
  const { data } = await admin.from("linkedin_platform").select("api_key, webhook_id, webhook_secret, validated_at, service_key").eq("id", true).maybeSingle();
  return data || null;
}

/** Vale de "Conectar LinkedIn" (state) de las últimas 2 h → quién lo pidió. */
export async function findLinkRequest(admin: Admin, state: string): Promise<{ user_id: string; reconnect_account_id: string | null } | null> {
  if (!/^[0-9a-f-]{36}$/.test(state || "")) return null;
  const { data } = await admin.from("linkedin_link_requests").select("user_id, reconnect_account_id")
    .eq("state", state).gte("created_at", new Date(Date.now() - 2 * 3_600_000).toISOString()).maybeSingle();
  if (data) await admin.from("linkedin_link_requests").update({ used_at: new Date().toISOString() }).eq("state", state).is("used_at", null);
  return data || null;
}

/** Liga una cuenta de Unipile a un usuario, salvo que ya sea de otro (nadie se queda la de otro). */
// deno-lint-ignore no-explicit-any
export async function claimAccount(admin: Admin, cfg: UnipileConfig, userId: string, a: any): Promise<{ id: string | null; error?: string; code?: string }> {
  if (String(a?.provider || "").toLowerCase() !== "linkedin") return { id: null, error: "Esa cuenta no es de LinkedIn." };
  const { data: other } = await admin.from("linkedin_accounts").select("id")
    .eq("unipile_account_id", a.id).neq("user_id", userId).neq("status", "deleted").limit(1);
  if (other?.length) return { id: null, error: "Esa cuenta de LinkedIn ya está conectada en otro usuario." };
  const { data: mine } = await admin.from("linkedin_accounts").select("id")
    .eq("unipile_account_id", a.id).eq("user_id", userId).neq("status", "deleted").limit(1);
  const old = mine?.length ? null : await findSameLinkedIn(admin, cfg, userId, a);
  const revive = !!old && old.status === "deleted";
  // Cuenta nueva (03-12-2026), o una quitada que vuelve: solo si cabe en su plan + cuentas extra.
  if (!mine?.length && (!old || revive)) {
    const p = await leerPlazas(admin, userId, null, "linkedin");
    if (!hayHueco(p)) {
      try { await unipile(cfg, "DELETE", `/accounts/${encodeURIComponent(a.id)}`); } catch { /* ya no estaba */ }
      return { id: null, code: "limite_cuentas", error: mensajeLimite(p) };
    }
  }
  if (old) {
    await admin.from("linkedin_accounts").update({ unipile_account_id: a.id, pause_reason: null, updated_at: new Date().toISOString() }).eq("id", old.id);
    if (!revive) { try { await unipile(cfg, "DELETE", `/accounts/${encodeURIComponent(old.unipile_account_id)}`); } catch { /* ya no estaba */ } }
  }
  return { id: await saveAccount(admin, cfg, userId, a) };
}

/** ¿Esta conexión nueva es la MISMA cuenta de LinkedIn que ya tenía el usuario? Otra sesión (dos
 *  sesiones del mismo LinkedIn compiten y LinkedIn acaba cerrando una) o una que se desvinculó y se
 *  quitó (05-12-2026). Entonces se aprovecha la ficha de siempre, con sus campañas y conversaciones. */
// deno-lint-ignore no-explicit-any
async function findSameLinkedIn(admin: Admin, cfg: UnipileConfig, userId: string, a: any): Promise<{ id: string; unipile_account_id: string; status: string } | null> {
  let pid: string | null = a?.user_id || null;
  if (!pid) {
    try { pid = (await unipile<any>(cfg, "GET", `/${encodeURIComponent(a.id)}/users/me`))?.id || null; } catch { /* sin datos: no se fusiona */ }
  }
  if (!pid) return null;
  const { data: olds } = await admin.from("linkedin_accounts").select("id, unipile_account_id, status")
    .eq("user_id", userId).eq("own_provider_id", pid).neq("unipile_account_id", a.id).order("updated_at", { ascending: false }).limit(10);
  const list = (olds || []) as { id: string; unipile_account_id: string; status: string }[];
  return list.find((o) => o.status !== "deleted") || list[0] || null;
}

interface LeadRow { id: string; user_id: string; campaign_id: string; current_step: number; status: string }

/** Invitación aceptada: pasa a "conectado" y el siguiente paso cuenta su espera desde ahora. */
export async function markAccepted(admin: Admin, lead: LeadRow, now = new Date()): Promise<void> {
  if (!["invited", "pending", "active"].includes(lead.status)) return;
  const { data: steps } = await admin.from("linkedin_steps").select("delay_days, step_order").eq("campaign_id", lead.campaign_id).order("step_order");
  const next = ((steps || []) as { delay_days: number }[])[lead.current_step];
  const wait = next ? next.delay_days * 86_400_000 + jitterMs(15, 120) : 0;
  const { data: upd } = await admin.from("linkedin_leads")
    .update({ status: "connected", connected_at: now.toISOString(), next_action_at: new Date(now.getTime() + wait).toISOString(), last_error: null })
    .eq("id", lead.id).in("status", ["invited", "pending", "active"]).select("id");
  if (upd?.length) {
    const { data: c } = await admin.from("linkedin_campaigns").select("account_id").eq("id", lead.campaign_id).maybeSingle();
    await admin.from("linkedin_activity").insert({ user_id: lead.user_id, account_id: c?.account_id || null, campaign_id: lead.campaign_id, lead_id: lead.id, kind: "accepted" });
  }
}

/** Ha contestado: su secuencia se para. El texto queda en la actividad (una vez por mensaje). */
export async function markReplied(admin: Admin, lead: LeadRow, text: string | null, messageId: string | null, at = new Date()): Promise<void> {
  const { data: c } = await admin.from("linkedin_campaigns").select("account_id").eq("id", lead.campaign_id).maybeSingle();
  await admin.from("linkedin_leads")
    .update({ status: "replied", replied_at: at.toISOString(), last_error: null })
    .eq("id", lead.id).neq("status", "replied");
  const row = { user_id: lead.user_id, account_id: c?.account_id || null, campaign_id: lead.campaign_id, lead_id: lead.id, kind: "reply", text: (text || "").slice(0, 4000) || null, unipile_message_id: messageId };
  if (messageId) await admin.from("linkedin_activity").upsert(row, { onConflict: "unipile_message_id", ignoreDuplicates: true });
  else await admin.from("linkedin_activity").insert(row);
}

// ── Unibox de LinkedIn (28-11-2026) ──────────────────────────────────────────────────────────────
// deno-lint-ignore no-explicit-any
type Obj = any;

/** Persona de la conversación a partir del remitente de un mensaje (sólo si no somos nosotros). */
export const attendeeFromSender = (s: Obj) => ({
  provider_id: s?.id || null,
  name: s?.display_name || [s?.first_name, s?.last_name].filter(Boolean).join(" ") || null,
  // En la V2 el remitente trae profile_url (no public_identifier): se saca de ahí.
  public_identifier: s?.public_identifier || publicIdFromUrl(s?.profile_url) || null,
  picture_url: s?.public_picture_url || null,
  headline: s?.description || null,
});

/** Guarda un mensaje de Unipile (objeto Message V2) en su conversación. Devuelve el id de la conversación. */
export async function storeMessage(admin: Admin, userId: string, accountId: string, chatId: string, m: Obj, attendee: Obj = {}): Promise<string | null> {
  if (!chatId || !m?.id) return null;
  const atts = Array.isArray(m.attachments) ? m.attachments.map((a: Obj) => ({ name: a?.filename || a?.name || null, type: a?.type || a?.mime_type || null, size: a?.size ?? null })) : [];
  const { data, error } = await admin.rpc("linkedin_store_message", {
    p_user: userId, p_account: accountId, p_chat_id: chatId, p_attendee: attendee || {},
    p_message_id: String(m.id), p_is_sender: !!m.is_sender, p_sender: m.sender_id || m?.sender?.id || null,
    p_text: typeof m.text === "string" ? m.text : null, p_attachments: atts,
    p_sent_at: m.timestamp && !Number.isNaN(Date.parse(m.timestamp)) ? m.timestamp : new Date().toISOString(),
  });
  if (error) console.error("linkedin_store_message:", error.message);
  return (data as string) || null;
}

/** Guarda una conversación de la lista de Unipile (objeto Chat V2, con `user` y `last_message`
 *  completos en LinkedIn; comprobado en vivo) sin sus mensajes. Grupos: sólo el nombre. */
export async function storeChat(admin: Admin, userId: string, accountId: string, c: Obj): Promise<string | null> {
  if (!c?.id) return null;
  const lm = c.last_message || {};
  const at = lm.timestamp || c.last_message_timestamp || c.updated_at || null;
  const person = c.is_group ? { name: c.name || null, picture_url: c.public_picture_url || null } : { ...attendeeFromSender(c.user || {}), provider_id: c.user?.id || c.user_id || null };
  if (!person.name) person.name = c.name || null;
  // unread_count -1 = marcada como no leída a mano en LinkedIn.
  const unread = Number(c.unread_count) === -1 ? 1 : Math.max(0, Number(c.unread_count) || 0);
  const { data, error } = await admin.rpc("linkedin_store_message", {
    p_user: userId, p_account: accountId, p_chat_id: String(c.id), p_attendee: person,
    p_last: at ? { text: typeof lm.text === "string" ? lm.text : (Array.isArray(lm.attachments) && lm.attachments.length ? "[adjunto]" : null), at, is_sender: typeof lm.is_sender === "boolean" ? lm.is_sender : null, unread } : null,
  });
  if (error) console.error("linkedin_store_message (chat):", error.message);
  return (data as string) || null;
}
