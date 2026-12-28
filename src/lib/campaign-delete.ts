// Borrado de campañas desde la lista: al confirmar, la campaña desaparece AL MOMENTO y el borrado
// real sigue en segundo plano. Si el servidor falla, la campaña vuelve a su sitio.

/** Campañas quitadas de la lista (borrado en curso o ya hecho). Vive a nivel de módulo, no en el
 *  componente: si se sale de Campañas y se vuelve antes de que el servidor termine, la recarga de
 *  la lista no la hace reaparecer. Si el borrado falla, se saca de aquí. Son UUID: no se reutilizan. */
const removed = new Set<string>();

export const markCampaignRemoved = (id: string): void => { removed.add(id); };
export const unmarkCampaignRemoved = (id: string): void => { removed.delete(id); };
export const isCampaignRemoved = (id: string): boolean => removed.has(id);

/** La lista sin las campañas quitadas (para lo que llega de una recarga). */
export function withoutRemovedCampaigns<T extends { id: string }>(list: T[]): T[] {
  return removed.size ? list.filter((c) => !removed.has(c.id)) : list;
}

/** Devuelve `item` a su posición original si no está ya en la lista. */
export function restoreCampaignAt<T extends { id: string }>(list: T[], item: T, index: number): T[] {
  if (list.some((c) => c.id === item.id)) return list;
  const next = list.slice();
  next.splice(Math.max(0, Math.min(index, next.length)), 0, item);
  return next;
}

/**
 * Elimina la campaña en el servidor, esté como esté (también en marcha y con miles de envíos): la base de datos la para y
 * la esconde al momento, y termina de borrarla por partes aunque se cierre la página. Antes se borraba desde aquí tabla a
 * tabla y, en las grandes, se pasaba de tiempo y quedaba a medias (28-12-2026). Devuelve el motivo del fallo, o null.
 */
export async function deleteCampaignOnServer(sb: any, id: string): Promise<string | null> {
  let reason: string | null = null;
  for (let intento = 0; intento < 3; intento++) {
    reason = await deleteOnce(sb, id);
    // Pedirlo dos veces no hace daño: un corte de red o un momento de carga se reintenta solo.
    if (!reason || !/time(d)? ?out|canceling statement|deadlock|failed to fetch|load failed|network/i.test(reason)) return reason;
    if (intento < 2) await new Promise((r) => setTimeout(r, 600 * (intento + 1)));
  }
  return reason;
}

async function deleteOnce(sb: any, id: string): Promise<string | null> {
  try {
    // `false` = ya no existía (se borró en otra pestaña): para quien la elimina, es lo mismo.
    const { error } = await sb.rpc("delete_campaign", { p_id: id });
    return error ? error.message || String(error) : null;
  } catch (e: any) {
    return e?.message || String(e);
  }
}
