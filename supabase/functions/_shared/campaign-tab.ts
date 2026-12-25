// ¿Sale este correo en el apartado «Campañas» del Unibox?
//
// Petición del dueño (25-12-2026): el agente de IA contesta SÓLO a lo que está en ese apartado; a los
// demás, nunca. Es la misma regla que ya usan la pestaña y los avisos del móvil: inbox_campaign_match
// (lead de una campaña, su empresa, o contesta a un envío nuestro) + campaignMatchCounts.
import { campaignMatchCounts } from "./inbox-filters.ts";

export interface MatchHit { id: string; in_campaign: boolean; why: string | null }
type Rpc = { rpc: (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { message: string } | null }> };

const CHUNK = 300;

/** Las filas que están en «Campañas». Si la consulta falla, ese trozo se queda fuera: ante la duda no
 *  se contesta (se vuelve a mirar en la siguiente pasada). */
export async function onlyCampaignTab<T extends { id: string; subject?: string | null }>(admin: Rpc, userId: string, rows: T[]): Promise<T[]> {
  const ok = new Set<string>();
  const subjectOf = new Map(rows.map((r) => [r.id, r.subject ?? null]));
  for (let i = 0; i < rows.length; i += CHUNK) {
    const { data, error } = await admin.rpc("inbox_campaign_match", { p_user: userId, p_ids: rows.slice(i, i + CHUNK).map((r) => r.id) });
    if (error) { console.warn("inbox_campaign_match:", error.message); continue; }
    for (const h of (data || []) as MatchHit[]) {
      if (campaignMatchCounts({ in_campaign: h.in_campaign, match_why: h.why, subject: subjectOf.get(h.id) })) ok.add(h.id);
    }
  }
  return rows.filter((r) => ok.has(r.id));
}
