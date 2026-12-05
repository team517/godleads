// Cuentas desvinculadas (05-12-2026, petición del dueño): si alguien desvincula el WhatsApp desde el
// móvil (Dispositivos vinculados → Cerrar sesión) o LinkedIn cierra la sesión, Unipile la deja como
// «disconnected» y seguía ocupando una cuenta allí. Se quita de Unipile sola y en Funnyleads queda como
// borrada (sus campañas en pausa). Al conectarla otra vez, el reclamo (claimWaAccount / claimAccount)
// recupera la misma ficha, con sus conversaciones y campañas.
//
// OJO (05-12-2026, mismo día): Unipile da «disconnected» unos segundos justo al conectar un WhatsApp y en
// cortes que se arreglan solos; borrar al primer aviso quitó un WhatsApp bueno. Por eso NUNCA se borra al
// momento: solo el repaso de los motores, y solo si lleva DROP_AFTER_HOURS seguidas desconectada
// (columna disconnected_at, la pone un trigger) y Unipile lo sigue confirmando.
import { unipile, UnipileError, type UnipileConfig } from "./unipile.ts";

// deno-lint-ignore no-explicit-any
type Admin = any;
export type Canal = "linkedin" | "whatsapp";

const TABLE: Record<Canal, string> = { linkedin: "linkedin_accounts", whatsapp: "whatsapp_accounts" };
const CAMPAIGNS: Record<Canal, string> = { linkedin: "linkedin_campaigns", whatsapp: "whatsapp_campaigns" };
export const UNLINKED_REASON: Record<Canal, string> = {
  whatsapp: "Se desvinculó el WhatsApp y se ha quitado. Conéctalo de nuevo cuando quieras: vuelven sus conversaciones y campañas.",
  linkedin: "Se cerró la sesión de LinkedIn y se ha quitado. Conéctala de nuevo cuando quieras: vuelven sus conversaciones y campañas.",
};

/** ¿Este estado de Unipile es «desvinculada» (hay que volver a escanear / iniciar sesión)? */
export const isUnlinkedStatus = (status: unknown) => String(status || "").toLowerCase() === "disconnected";

/** Horas seguidas desconectada antes de quitarla de Unipile. */
export const DROP_AFTER_HOURS = 72;

/** Comprueba en Unipile si la cuenta sigue desvinculada y, si es así (o ya no existe), la quita de
 *  Unipile y la marca como borrada. Devuelve "dropped", "alive" (sigue conectada) o "error". */
export async function dropIfUnlinked(admin: Admin, cfg: UnipileConfig, canal: Canal, row: { id: string; unipile_account_id: string }): Promise<"dropped" | "alive" | "error"> {
  let gone = false;
  try {
    const a = await unipile<{ status?: string }>(cfg, "GET", `/accounts/${encodeURIComponent(row.unipile_account_id)}`);
    if (!isUnlinkedStatus(a?.status)) return "alive";
  } catch (e) {
    if (e instanceof UnipileError && e.status === 404) gone = true;
    else return "error";
  }
  if (!gone) {
    try { await unipile(cfg, "DELETE", `/accounts/${encodeURIComponent(row.unipile_account_id)}`); }
    catch (e) { if (!(e instanceof UnipileError && e.status === 404)) return "error"; }
  }
  const now = new Date().toISOString();
  await admin.from(CAMPAIGNS[canal]).update({ status: "paused", updated_at: now }).eq("account_id", row.id).eq("status", "active");
  await admin.from(TABLE[canal]).update({ status: "deleted", pause_reason: UNLINKED_REASON[canal], updated_at: now }).eq("id", row.id);
  return "dropped";
}

/** Repaso (desde los motores): cuentas que llevan DROP_AFTER_HOURS seguidas desconectadas. Pocas por vuelta. */
export async function sweepUnlinked(admin: Admin, cfg: UnipileConfig | null, canal: Canal, max = 5, now = Date.now()): Promise<number> {
  if (!cfg) return 0;
  const { data } = await admin.from(TABLE[canal]).select("id, unipile_account_id")
    .eq("status", "credentials").lte("disconnected_at", new Date(now - DROP_AFTER_HOURS * 3_600_000).toISOString())
    .order("disconnected_at").limit(max);
  let n = 0;
  for (const row of (data || []) as { id: string; unipile_account_id: string }[]) {
    const r = await dropIfUnlinked(admin, cfg, canal, row);
    if (r === "dropped") n++;
    // Unipile dice que sigue viva (o no contesta): el reloj vuelve a empezar; se mira otra vez en 3 días.
    else await admin.from(TABLE[canal]).update({ disconnected_at: new Date(now).toISOString() }).eq("id", row.id).eq("status", "credentials");
  }
  return n;
}
