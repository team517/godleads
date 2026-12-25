/**
 * Lo que hace falta para pintar el panel, guardado de la última vez que se entró.
 *
 * Antes, cada carga enseñaba un círculo hasta leer el perfil, el rol y el plan. Ahora se pinta con lo
 * último que se supo y esas mismas lecturas se hacen detrás: si algo ha cambiado (secciones, plan,
 * cuenta pausada…), la pantalla se corrige en cuanto llegan.
 *
 * Sólo se guarda cuando la cuenta ENTRA con normalidad: quien está en una pantalla de pago, pausado o
 * con la prueba terminada se sigue mirando cada vez. No decide permisos: los datos los protege el
 * servidor (RLS), no esta copia. Vive en instant-cache: atada al usuario y borrada al cerrar sesión.
 */
import { cacheGet, cacheSet, cacheUser } from "@/lib/instant-cache";
import type { AccessDecision, EntitlementInput } from "@/lib/access";

const KEY = "boot:account";
export const BOOT_SNAPSHOT_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface BootSnapshot<P = unknown> {
  at: number;
  profile?: P;
  access?: { role: string | null; decision: AccessDecision; ent: EntitlementInput | null; entRow: unknown };
}

export function readBootSnapshot<P>(now = Date.now()): BootSnapshot<P> | null {
  const s = cacheGet<BootSnapshot<P>>(KEY);
  return s && typeof s === "object" && now - s.at < BOOT_SNAPSHOT_TTL_MS ? s : null;
}

/** Guarda una parte (el perfil o el acceso) sin pisar la otra. `null` la olvida. `uid`: de quién es la
 *  respuesta; si mientras llegaba se cambió de cuenta, no se guarda a nombre de la nueva. */
export function saveBootSnapshot(uid: string, part: { profile?: unknown | null; access?: BootSnapshot["access"] | null }, now = Date.now()): void {
  if (cacheUser() !== uid) return;
  const next: BootSnapshot = { ...(readBootSnapshot(now) ?? {}), at: now };
  if ("profile" in part) next.profile = part.profile ?? undefined;
  if ("access" in part) next.access = part.access ?? undefined;
  cacheSet(KEY, next);
}

/** ¿Es una entrada normal, de las que se pueden recordar? */
export function rememberableAccess(d: AccessDecision): boolean {
  return d.kind === "staff" || d.kind === "free" || d.kind === "subscribed" || d.kind === "trialing";
}
