// Qué respuestas le tocan a un agente de respuestas, según su alcance.
//
// Por qué se decide aquí y no en la consulta: la lista de buzones viajaba en la dirección de la
// petición (account_id=in.(…)) y con cientos de buzones no cabe: el servidor contesta 400 y el agente
// no respondía nunca (comprobado el 24-12-2026 con 824 buzones). Ahora la consulta pide sólo las
// respuestas candidatas de la cuenta, que son pocas, y el alcance se aplica después.

export type ScopeRow = { id: string; account_id: string | null; campaign_id: string | null };

/** Las primeras `max` candidatas (en el orden en que llegan) que caen dentro del alcance. */
export function repliesInScope<T extends ScopeRow>(
  rows: T[],
  scope: { accountIds: string[]; campaignIds?: string[] },
  max: number,
): T[] {
  const accounts = new Set(scope.accountIds);
  // Una respuesta ENLAZADA a una campaña elegida cuenta aunque su buzón ya no lleve la etiqueta.
  const campaigns = new Set(scope.campaignIds || []);
  return rows
    .filter((r) => (!!r.account_id && accounts.has(r.account_id)) || (!!r.campaign_id && campaigns.has(r.campaign_id)))
    .slice(0, max);
}
