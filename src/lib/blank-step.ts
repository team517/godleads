// Correos en blanco (30-12-2026). Un paso de la secuencia sin texto no se envía NUNCA: el lead espera en su
// sitio hasta que alguien lo escriba (o lo borre). Antes el motor lo mandaba vacío.
//
// Módulo puro. Hay copia idéntica en src/lib (shared-copies.test.ts vigila que no difieran): la web lo usa
// para no dejar lanzar una campaña con un correo vacío.

/** ¿Este texto (HTML o plano) no enseña nada? Una imagen o un vídeo sí cuentan como contenido. */
export function isBlankText(body: string | null | undefined): boolean {
  const s = String(body ?? "");
  if (/<(img|video|table|hr|iframe)\b/i.test(s)) return false;
  return s
    .replace(/<(style|script)\b[\s\S]*?<\/\1>/gi, "")
    .replace(/<[^>]*>/g, "")
    .replace(/&(nbsp|zwnj|zwj|ensp|emsp|thinsp|#160|#8203|#xa0);/gi, "")
    .replace(/[\s\u00a0\u200b-\u200d\u2060\ufeff]/g, "") === "";
}

export interface BlankCheckStep {
  body?: string | null;
  variants?: unknown;
  attachments?: unknown;
}

/** ¿El paso entero está vacío? (ni su texto, ni ninguna versión, ni un archivo adjunto). */
export function isBlankStep(step: BlankCheckStep | null | undefined): boolean {
  if (!step) return true;
  if (!isBlankText(step.body)) return false;
  if (Array.isArray(step.attachments) && step.attachments.length > 0) return false;
  const vs = Array.isArray(step.variants) ? step.variants as { body?: string | null }[] : [];
  return !vs.some((v) => !isBlankText(v?.body));
}

/** Posiciones (desde 0) de los pasos vacíos de una secuencia ya ordenada. */
export function blankStepIndexes(steps: BlankCheckStep[] | null | undefined): number[] {
  return (steps || []).map((s, i) => (isBlankStep(s) ? i : -1)).filter((i) => i >= 0);
}

/** Aviso para quien intenta lanzar, o null si todos los correos tienen texto. */
export function blankStepsProblem(steps: BlankCheckStep[] | null | undefined): string | null {
  const idx = blankStepIndexes(steps);
  if (!idx.length) return null;
  const n = idx.map((i) => i + 1);
  return n.length === 1
    ? `El correo ${n[0]} de la secuencia está vacío: escríbelo o bórralo antes de lanzar`
    : `Los correos ${n.slice(0, -1).join(", ")} y ${n[n.length - 1]} de la secuencia están vacíos: escríbelos o bórralos antes de lanzar`;
}
