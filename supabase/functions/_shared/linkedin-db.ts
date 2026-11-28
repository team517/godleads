// LinkedIn (28-11-2026): cambios en la base de datos que hacen igual el webhook y el motor
// (cuenta conectada, invitación aceptada, respuesta), para que dé igual quién se entere primero.
import { unipile, type UnipileConfig } from "./unipile.ts";
import { jitterMs } from "./linkedin.ts";

// deno-lint-ignore no-explicit-any
type Admin = any;

export const ACCOUNT_STATUS: Record<string, string> = {
  OK: "ok", SYNC_SUCCESS: "ok", RECONNECTED: "ok", CREATION_SUCCESS: "ok",
  CONNECTING: "connecting", CREDENTIALS: "credentials", PERMISSIONS: "error", ERROR: "error", STOPPED: "stopped", DELETED: "deleted",
};

/** Trae una cuenta de Unipile y la guarda para el usuario. Devuelve el id interno o null si no es de LinkedIn. */
export async function upsertAccount(admin: Admin, cfg: UnipileConfig, userId: string, unipileId: string): Promise<string | null> {
  const a = await unipile<any>(cfg, "GET", `/accounts/${encodeURIComponent(unipileId)}`);
  if (String(a?.type || "").toUpperCase() !== "LINKEDIN") return null;
  const src = (a.sources || [])[0];
  const row: Record<string, unknown> = {
    user_id: userId,
    unipile_account_id: a.id,
    name: a.name || null,
    username: a?.connection_params?.im?.username || null,
    own_provider_id: a?.connection_params?.im?.id || null,
    status: ACCOUNT_STATUS[String(src?.status || "OK").toUpperCase()] || "error",
    updated_at: new Date().toISOString(),
  };
  try {
    const me = await unipile<any>(cfg, "GET", "/users/me", { query: { account_id: a.id } });
    if (me?.profile_picture_url) row.picture_url = me.profile_picture_url;
    const full = [me?.first_name, me?.last_name].filter(Boolean).join(" ");
    if (full) row.name = full;
    if (me?.public_identifier) row.username = me.public_identifier;
    if (me?.provider_id) row.own_provider_id = me.provider_id;
  } catch { /* sólo era la foto */ }
  const { data } = await admin.from("linkedin_accounts").upsert(row, { onConflict: "user_id,unipile_account_id" }).select("id").single();
  return (data as { id: string } | null)?.id || null;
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
