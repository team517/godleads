// «Antes de lanzar» (diseño de Opciones, 18-12-2026): las 3 condiciones que se aceptan antes de lanzar
// una campaña por primera vez. De momento se guardan en este navegador, por campaña (no hay columna
// en la base todavía); el texto lo fija el diseño y está pendiente de revisión legal.

export const LAUNCH_TERMS = [
  "Mis contactos son empresas o profesionales (B2B) y tengo un interés legítimo para escribirles.",
  "Incluiré una forma clara de darse de baja y respetaré las bajas al momento.",
  "Acepto la política de envío de Funnyleads y entiendo que podemos pausar campañas con muchas quejas o rebotes.",
] as const;

const key = (campaignId: string) => `fl:launch-terms:${campaignId}`;

export function readLaunchTerms(campaignId: string): boolean[] {
  try {
    const raw = localStorage.getItem(key(campaignId));
    const arr = raw ? JSON.parse(raw) : null;
    if (Array.isArray(arr)) return LAUNCH_TERMS.map((_, i) => arr[i] === true);
  } catch { /* sin almacenamiento */ }
  return LAUNCH_TERMS.map(() => false);
}

export function writeLaunchTerms(campaignId: string, terms: boolean[]): void {
  try { localStorage.setItem(key(campaignId), JSON.stringify(LAUNCH_TERMS.map((_, i) => terms[i] === true))); } catch { /* sin almacenamiento */ }
}

export const allTermsAccepted = (terms: boolean[]) => LAUNCH_TERMS.every((_, i) => terms[i] === true);
