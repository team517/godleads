// LinkedIn y WhatsApp según el plan (01-12-2026, petición del dueño): el plan Starter (26 €) no los
// incluye; Growth, Scale y el plan a medida (que se guarda como "scale") sí. Las cuentas del equipo
// (CHANNEL_ADMINS) los usan siempre, tengan o no plan. La misma regla está en src/lib/linkedin.ts.

// 05-12-2026: las tres cuentas de la agencia (como ADMIN_EMAILS en src/lib/access.ts), no solo hello@.
export const CHANNEL_ADMINS = ["hello@onepulso.blog", "support@onepulso.online", "equipo@onepulso.online"];
export const CHANNEL_PLANS = ["growth", "scale"];
const ACTIVE = ["active", "trialing"];

export const CHANNELS_PLAN_ERROR = "LinkedIn y WhatsApp están incluidos en los planes Growth y Business. Puedes subir de plan en Ajustes → Plan.";

/** ¿Este plan (tier + estado de user_entitlements) incluye LinkedIn y WhatsApp? */
export function planIncludesChannels(tier: string | null | undefined, status: string | null | undefined): boolean {
  return CHANNEL_PLANS.includes(String(tier || "").toLowerCase()) && ACTIVE.includes(String(status || "").toLowerCase());
}

export function isChannelAdmin(email: string | null | undefined): boolean {
  return CHANNEL_ADMINS.includes(String(email || "").trim().toLowerCase());
}

// deno-lint-ignore no-explicit-any
type Db = any;

/** ¿Puede este usuario usar LinkedIn y WhatsApp ahora mismo? (equipo, o plan Growth/Scale en vigor) */
export async function channelsAllowedForUser(db: Db, userId: string, email?: string | null): Promise<boolean> {
  let mail = email ?? null;
  if (mail === null) {
    try { const { data } = await db.auth.admin.getUserById(userId); mail = data?.user?.email ?? ""; } catch { mail = ""; }
  }
  if (isChannelAdmin(mail)) return true;
  const { data: ent } = await db.from("user_entitlements").select("tier, status").eq("user_id", userId).maybeSingle();
  if (planIncludesChannels(ent?.tier, ent?.status)) return true;
  // Administradores por rol (user_roles = admin): acceso a todo, como en el resto del panel.
  const { data: r } = await db.from("user_roles").select("role").eq("user_id", userId).maybeSingle();
  return r?.role === "admin";
}
