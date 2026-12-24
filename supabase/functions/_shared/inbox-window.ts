// Cómo reparte cada pasada de fetch-inbox sus huecos entre buzones activos (han enviado hace poco) y
// parados. Parte pura (se prueba con vitest).
//
// 24-12-2026: con las campañas en pausa había 588 activos y 1.821 parados. Los activos se leían varias
// veces por minuto y los parados cada 23 min o más, aunque a ellos también les siguen contestando.
// Ahora los activos se llevan lo justo para leerse una vez por minuto entre todas las pasadas y el
// resto de huecos es para los parados. El total de buzones por pasada no cambia.

/** Pasadas generales que arrancan cada minuto (cron principal + phase 0.25, 0.5 y 0.75). */
export const PASADAS_POR_MINUTO = 4;
/** Huecos que los parados tienen siempre, por muchos activos que haya. */
export const PARADOS_MINIMO = 20;

export function repartoVentana(activos: number, huecos: number): { activos: number; parados: number } {
  const tope = Math.max(1, huecos - PARADOS_MINIMO);
  const a = Math.min(tope, Math.max(1, Math.ceil(Math.max(0, activos) / PASADAS_POR_MINUTO)));
  return { activos: a, parados: Math.max(1, huecos - a) };
}
