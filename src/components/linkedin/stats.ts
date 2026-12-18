// Números de una campaña de LinkedIn (los que devuelve linkedin_campaign_stats).
export interface LiStats {
  campaign_id: string; total: number; queued: number; invited: number; accepted: number; replied: number;
  finished: number; not_accepted: number; failed: number; invites_sent: number; messages_sent: number; emails_sent: number; whatsapp_sent?: number; follows_sent?: number;
  with_email?: number;
}
export const emptyStats = (id: string): LiStats => ({ campaign_id: id, total: 0, queued: 0, invited: 0, accepted: 0, replied: 0, finished: 0, not_accepted: 0, failed: 0, invites_sent: 0, messages_sent: 0, emails_sent: 0 });
export const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)} %` : "—");
