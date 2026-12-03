// Qué mensaje se abre en el Unibox (03-12-2026). La ficha abierta (`selected`) y la carga de su
// conversación (loadThread) buscaban el mensaje en listas DISTINTAS: la ficha también miraba las
// filas de la pestaña Campañas (campaignItems y la campaña elegida, campaign_inbox_feed), pero la
// carga del hilo sólo la ventana de 500+500 mensajes, las búsquedas, Importantes y Enviados. Una
// respuesta de campaña más vieja que esa ventana (o archivada) se abría sin cargar el hilo: ni el
// correo en HTML, ni lo que le enviamos, ni los adjuntos (6.604 de 11.380 filas de la pestaña, en
// 57 de 72 campañas). Ahora las dos usan esta misma búsqueda, en el mismo orden.

type WithId = { id: string };

/** El mensaje con ese id en la primera lista que lo tenga (null si no está en ninguna). */
export function findOpenMessage<T extends WithId>(
  id: string | null | undefined,
  lists: ReadonlyArray<ReadonlyArray<T> | null | undefined>,
): T | null {
  if (!id) return null;
  for (const list of lists) {
    const hit = list?.find((m) => m && m.id === id);
    if (hit) return hit;
  }
  return null;
}
