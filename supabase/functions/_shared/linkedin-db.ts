// LinkedIn (28-11-2026): cambios en la base de datos que hacen igual el webhook y el motor
// (cuenta conectada, invitación aceptada, respuesta), para que dé igual quién se entere primero.
import { unipile, type UnipileConfig } from "./unipile.ts";
import { jitterMs } from "./linkedin.ts";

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
export async function loadPlatform(admin: Admin): Promise<{ api_key: string; webhook_id: string | null; webhook_secret: string | null; validated_at: string | null } | null> {
  const { data } = await admin.from("linkedin_platform").select("api_key, webhook_id, webhook_secret, validated_at").eq("id", true).maybeSingle();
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
export async function claimAccount(admin: Admin, cfg: UnipileConfig, userId: string, a: any): Promise<{ id: string | null; error?: string }> {
  if (String(a?.provider || "").toLowerCase() !== "linkedin") return { id: null, error: "Esa cuenta no es de LinkedIn." };
  const { data: other } = await admin.from("linkedin_accounts").select("id")
    .eq("unipile_account_id", a.id).neq("user_id", userId).neq("status", "deleted").limit(1);
  if (other?.length) return { id: null, error: "Esa cuenta de LinkedIn ya está conectada en otro usuario." };
  return { id: await saveAccount(admin, cfg, userId, a) };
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
