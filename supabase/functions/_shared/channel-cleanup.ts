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
import { shouldRestartWarmup } from "./whatsapp.ts";

/** Trabajo que sigue después de contestar (la función no espera por él). */
export function runLater(work: () => Promise<unknown>) {
  const p = work().catch((e) => console.error("en segundo plano:", (e as Error)?.message));
  try { (globalThis as { EdgeRuntime?: { waitUntil?: (p: Promise<unknown>) => void } }).EdgeRuntime?.waitUntil?.(p); } catch { /* fuera del runtime */ }
}

/** Estados de Unipile que son «funciona». */
const ALIVE = new Set(["running", "degraded", "partial"]);

// deno-lint-ignore no-explicit-any
type Admin = any;
export type Canal = "linkedin" | "whatsapp";

const TABLE: Record<Canal, string> = { linkedin: "linkedin_accounts", whatsapp: "whatsapp_accounts" };
const CAMPAIGNS: Record<Canal, string> = { linkedin: "linkedin_campaigns", whatsapp: "whatsapp_campaigns" };
export const UNLINKED_REASON: Record<Canal, string> = {
  whatsapp: "Se desvinculó el WhatsApp y se ha quitado. Conéctalo de nuevo cuando quieras: vuelven sus conversaciones y campañas.",
  linkedin: "Se cerró la sesión de LinkedIn y se ha quitado. Conéctala de nuevo cuando quieras: vuelven sus conversaciones y campañas.",
};

/** Un número de WhatsApp solo funciona en UNA conexión de Unipile: al escanearlo en otra cuenta de
 *  Funnyleads, WhatsApp echa la anterior (05-12-2026: hello@ y support@ con el mismo número se tumbaban
 *  la una a la otra). La vieja se retira enseguida con este aviso, en vez de quedarse «desconectada». */
export const MOVED_REASON = "Este número de WhatsApp se ha conectado en otra cuenta de Funnyleads y aquí se ha quitado: un número solo puede estar conectado en una cuenta a la vez.";

/** ¿Este estado de Unipile es «desvinculada» (hay que volver a escanear / iniciar sesión)? */
export const isUnlinkedStatus = (status: unknown) => String(status || "").toLowerCase() === "disconnected";

/** Horas seguidas desconectada antes de quitarla de Unipile. */
export const DROP_AFTER_HOURS = 72;

/** Comprueba en Unipile si la cuenta sigue desvinculada y, si es así (o ya no existe), la quita de
 *  Unipile y la marca como borrada. Devuelve "dropped", "alive" (sigue conectada) o "error". */
export async function dropIfUnlinked(admin: Admin, cfg: UnipileConfig, canal: Canal, row: { id: string; unipile_account_id: string }, reason = UNLINKED_REASON[canal]): Promise<"dropped" | "alive" | "error"> {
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
  await admin.from(TABLE[canal]).update({ status: "deleted", pause_reason: reason, updated_at: now }).eq("id", row.id);
  return "dropped";
}

/** WhatsApp caído cuyo número se conectó DESPUÉS en otra ficha (otra cuenta de Funnyleads) y allí
 *  funciona: se retira ya. Nunca la más nueva (la que ganó), y solo si Unipile confirma que está caída. */
export async function dropIfMovedWa(admin: Admin, cfg: UnipileConfig, row: { id: string; unipile_account_id: string; phone?: string | null; connected_at?: string | null }): Promise<"dropped" | "alive" | "error" | "no"> {
  if (!row.phone) return "no";
  let mine = row.connected_at;
  if (mine === undefined) {
    const { data } = await admin.from("whatsapp_accounts").select("connected_at").eq("id", row.id).maybeSingle();
    mine = (data as { connected_at: string | null } | null)?.connected_at ?? null;
  }
  let q = admin.from("whatsapp_accounts").select("id")
    .eq("phone", row.phone).eq("status", "ok").neq("id", row.id);
  if (mine) q = q.gt("connected_at", mine);
  const { data: other } = await q.limit(1);
  if (!other?.length) return "no";
  return await dropIfUnlinked(admin, cfg, "whatsapp", row, MOVED_REASON);
}

/** Cuentas marcadas como caídas que en Unipile funcionan (un aviso suelto, un error de envío): vuelven
 *  a «conectada» solas. Pocas por vuelta, las que más tiempo llevan sin mirarse. */
export async function healDown(admin: Admin, cfg: UnipileConfig | null, canal: Canal, max = 3, now = Date.now()): Promise<number> {
  if (!cfg) return 0;
  // connected_at (espera de 24 h al volver) sólo existe en WhatsApp: pedirla en LinkedIn hacía fallar la
  // consulta entera, sin aviso, y ningún LinkedIn volvía solo.
  const cols = `id, unipile_account_id, status, disconnected_at, updated_at${canal === "whatsapp" ? ", connected_at" : ""}`;
  const { data, error } = await admin.from(TABLE[canal]).select(cols)
    .in("status", ["credentials", "error"]).lte("updated_at", new Date(now - 10 * 60_000).toISOString())
    .order("updated_at").limit(max);
  if (error) console.error(`healDown ${canal}: ${error.message}`);
  let n = 0;
  for (const row of (data || []) as { id: string; unipile_account_id: string; status: string; connected_at?: string | null; disconnected_at: string | null; updated_at: string | null }[]) {
    let st = "";
    try { st = String((await unipile<{ status?: string; is_locked?: boolean }>(cfg, "GET", `/accounts/${encodeURIComponent(row.unipile_account_id)}`, { timeoutMs: 8_000 }))?.status || "").toLowerCase(); }
    catch { /* no contesta: se mira en otra vuelta */ }
    const iso = new Date(now).toISOString();
    if (ALIVE.has(st)) {
      const patch: Record<string, unknown> = { status: "ok", pause_reason: null, updated_at: iso };
      if (canal === "whatsapp" && shouldRestartWarmup(row, now)) patch.connected_at = iso;
      await admin.from(TABLE[canal]).update(patch).eq("id", row.id).eq("unipile_account_id", row.unipile_account_id).in("status", ["credentials", "error"]);
      n++;
    } else {
      // Sigue caída (o no contesta): al final de la cola. (updated_at no toca el reloj de los 3 días.)
      await admin.from(TABLE[canal]).update({ updated_at: iso }).eq("id", row.id).eq("status", row.status);
    }
  }
  return n;
}

/** Repaso (desde los motores): cuentas que llevan DROP_AFTER_HOURS seguidas desconectadas. Pocas por vuelta. */
export async function sweepUnlinked(admin: Admin, cfg: UnipileConfig | null, canal: Canal, max = 5, now = Date.now()): Promise<number> {
  if (!cfg) return 0;
  let n = 0;
  if (canal === "whatsapp") {
    const { data: down } = await admin.from(TABLE.whatsapp).select("id, unipile_account_id, phone, connected_at")
      .eq("status", "credentials").not("phone", "is", null).order("disconnected_at").limit(20);
    for (const row of (down || []) as { id: string; unipile_account_id: string; phone: string; connected_at: string | null }[]) {
      if ((await dropIfMovedWa(admin, cfg, row)) === "dropped") n++;
    }
  }
  const { data } = await admin.from(TABLE[canal]).select("id, unipile_account_id")
    .eq("status", "credentials").lte("disconnected_at", new Date(now - DROP_AFTER_HOURS * 3_600_000).toISOString())
    .order("disconnected_at").limit(max);
  for (const row of (data || []) as { id: string; unipile_account_id: string }[]) {
    const r = await dropIfUnlinked(admin, cfg, canal, row);
    if (r === "dropped") n++;
    // Unipile dice que sigue viva (o no contesta): el reloj vuelve a empezar; se mira otra vez en 3 días.
    else await admin.from(TABLE[canal]).update({ disconnected_at: new Date(now).toISOString() }).eq("id", row.id).eq("status", "credentials");
  }
  return n;
}
