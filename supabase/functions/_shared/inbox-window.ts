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

// DOS TANDAS POR MINUTO (25-12-2026). Las cuatro pasadas arrancaban a la vez con 220 buzones cada una:
// en horas de envío el 13 % se cortaba por CPU (HTTP 546) y sus buzones esperaban otra vuelta, y un
// buzón parado se leía cada ~7 min. Ahora hay una tanda en el segundo 0 (los activos y unos pocos
// parados) y otra más corta en el 30, cuando la primera ya ha acabado: conversaciones vivas y parados.
// Si la segunda no llega a arrancar, los activos no lo notan: la primera los cubre a todos.

/** Buzones por pasada de la primera tanda y de la segunda. */
export const HUECOS_PRIMERA = 180;
export const HUECOS_SEGUNDA = 150;
/** Buzones con conversación reciente que lee como mucho cada pasada de la segunda tanda. */
export const VIVOS_MAXIMO = 40;

/** Cómo reparte sus huecos una pasada de la segunda tanda. Sólo lee activos si la primera no da abasto. */
export function repartoSegunda(activos: number, vivos: number, huecos = HUECOS_SEGUNDA): { activos: number; parados: number } {
  const resto = Math.max(1, huecos - vivos);
  const caben = PASADAS_POR_MINUTO * (HUECOS_PRIMERA - PARADOS_MINIMO);
  if (activos <= caben) return { activos: 0, parados: resto };
  return { activos: Math.max(1, resto - PARADOS_MINIMO), parados: PARADOS_MINIMO };
}

/** La cuarta parte de los buzones vivos que le toca a esta pasada (`ratio` 0, 0.25, 0.5 o 0.75). */
export function vivosDePasada(ids: (string | null | undefined)[], ratio: number): string[] {
  const k = Number.isFinite(ratio) ? Math.floor(Math.min(0.99, Math.max(0, ratio)) * PASADAS_POR_MINUTO) : 0;
  const unicos = [...new Set(ids.filter((x): x is string => !!x))].sort();
  return unicos.filter((_, i) => i % PASADAS_POR_MINUTO === k).slice(0, VIVOS_MAXIMO);
}

// El servidor mete varias pasadas en el mismo proceso, con 2 s de CPU para todas (medido el 25-12-2026:
// unos 2 ms por buzón; a partir de ~880 lo mata y se pierde lo que estaba leyendo). Por eso la segunda
// tanda es otra función (otro proceso) y cada proceso cuenta los buzones que lleva y para antes.
export const TOPE_PROCESO_PARADOS = 680;
export const TOPE_PROCESO = 820;

/** ¿Puede este proceso leer otro grupo de buzones? Los parados dejan de leerse antes que los activos. */
export function cabeEnProceso(leidos: number, esParado: boolean): boolean {
  return leidos < (esParado ? TOPE_PROCESO_PARADOS : TOPE_PROCESO);
}

/** Cuánto espera la segunda tanda para empezar en el segundo 30 (nada si ya ha pasado). */
export function esperaSegunda(ahora: number): number {
  return Math.max(0, 30_000 - (ahora % 60_000));
}

/** Baraja cada grupo por separado: si la pasada se corta, se quedan sin leer los del final. */
export function ordenDeLectura<T>(grupos: T[][], azar: () => number = Math.random): T[] {
  return grupos.flatMap((g) => {
    const a = [...g];
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(azar() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  });
}
