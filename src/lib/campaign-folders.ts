// Carpetas de campañas (24-12-2026): agrupar campañas en la lista y ver sus cifras sumadas.
// `campaign_folders` son las carpetas; `campaign_folder_items`, qué campaña va en cuál (una como mucho).

export type CampaignFolder = { id: string; name: string; color: string };
/** campaign_id → folder_id */
export type FolderMap = Record<string, string>;

export const FOLDER_COLORS = ["#1D33FD", "#0E96FE", "#6A1BFD", "#BE04FA", "#16A34A", "#D97706"] as const;
export const MAX_FOLDER_NAME = 80;

/** La tabla aún no existe en la base (migración sin aplicar): la lista sigue como siempre, sin carpetas. */
export function isMissingTable(error: { message?: string; code?: string } | null | undefined): boolean {
  if (!error) return false;
  if (error.code === "PGRST205" || error.code === "42P01") return true;
  return (error.message || "").toLowerCase().includes("could not find the table");
}

export const sortFolders = (list: CampaignFolder[]): CampaignFolder[] =>
  list.slice().sort((a, b) => a.name.localeCompare(b.name, "es", { sensitivity: "base", numeric: true }));

/** Reparte las campañas entre sus carpetas. La que apunta a una carpeta que ya no está queda suelta. */
export function groupByFolder<T extends { id: string }>(campaigns: T[], folders: CampaignFolder[], folderOf: FolderMap): { byFolder: Record<string, T[]>; loose: T[] } {
  const byFolder: Record<string, T[]> = Object.fromEntries(folders.map((f) => [f.id, [] as T[]]));
  const loose: T[] = [];
  for (const c of campaigns) (byFolder[folderOf[c.id]] ?? loose).push(c);
  return { byFolder, loose };
}

type M = {
  sent: number; contacted: number; opened: number; replied: number; positive: number; bounced: number;
  senderBounced?: number; sentUnconfirmed?: number;
};
export type FolderTotals = {
  leads: number; leadsSent: number;
  /** null: todavía no ha llegado ninguna cifra (se pinta «—», nunca ceros inventados). */
  metrics: M | null;
};

/** Las cifras de la carpeta: la SUMA de las filas que hay dentro, con las mismas reglas que cada fila
 *  (contactados cae a enviados si aún no se sabe), para que el total cuadre con lo que se ve. */
export function folderTotals(
  campaigns: { id: string }[],
  metricsFor: (id: string) => M | null | undefined,
  progressMap: Record<string, { sent: number; total: number }>,
): FolderTotals {
  const t: FolderTotals = { leads: 0, leadsSent: 0, metrics: campaigns.length ? null : { sent: 0, contacted: 0, opened: 0, replied: 0, positive: 0, bounced: 0, senderBounced: 0, sentUnconfirmed: 0 } };
  for (const c of campaigns) {
    const p = progressMap[c.id];
    if (p) { t.leads += p.total; t.leadsSent += Math.min(p.sent, p.total); }
    const m = metricsFor(c.id);
    if (!m) continue;
    const a = (t.metrics ??= { sent: 0, contacted: 0, opened: 0, replied: 0, positive: 0, bounced: 0, senderBounced: 0, sentUnconfirmed: 0 });
    a.sent += m.sent || 0;
    a.contacted += m.contacted || m.sent || 0;
    a.opened += m.opened || 0;
    a.replied += Math.max(0, m.replied || 0);
    a.positive += m.positive || 0;
    a.bounced += m.bounced || 0;
    a.senderBounced! += m.senderBounced || 0;
    a.sentUnconfirmed! += m.sentUnconfirmed || 0;
  }
  return t;
}

/** El mapa tras mover campañas (`folderId` null = fuera de toda carpeta). */
export function moveInMap(map: FolderMap, campaignIds: string[], folderId: string | null): FolderMap {
  const next = { ...map };
  for (const id of campaignIds) { if (folderId) next[id] = folderId; else delete next[id]; }
  return next;
}
