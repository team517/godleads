// Cómo se ve la página de reservas de cada enlace (22-12-2026): logo, nombre de la empresa y color. Puro y sin
// red: lo usan la función `booking` (revisa lo que llega y pinta el botón de los correos), el asistente y /reunion.

/** El azul de Funnyleads. Con él la página lleva el degradado de siempre; con otro, ese color liso. */
export const BRAND_COLOR = "#1D33FD";
export const COLORS: [string, string][] = [
  [BRAND_COLOR, "Azul Funnyleads"], ["#6A1BFD", "Morado"], ["#C026D3", "Fucsia"], ["#DC2626", "Rojo"], ["#EA580C", "Naranja"], ["#0B7A55", "Verde"], ["#0E7FC2", "Celeste"], ["#18181B", "Negro"],
];
/** Cabe de sobra un logo de 480 px; más grande solo haría lenta la página de quien reserva. */
export const LOGO_MAX = 90_000;
const LOGO = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/;
export const validLogo = (v: unknown): v is string => typeof v === "string" && v.length <= LOGO_MAX && LOGO.test(v);
export const cleanColor = (v: unknown): string => (/^#[0-9a-f]{6}$/i.test(String(v)) ? String(v).toUpperCase() : BRAND_COLOR);

type Rgb = [number, number, number];
const rgb = (h: string): Rgb => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as Rgb;
const hex = (c: Rgb) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("").toUpperCase()}`;
const mix = (a: Rgb, b: Rgb, t: number): Rgb => a.map((v, i) => v + (b[i] - v) * t) as Rgb;
const lum = (c: Rgb) => { const [r, g, b] = c.map((v) => { const x = v / 255; return x <= .03928 ? x / 12.92 : ((x + .055) / 1.055) ** 2.4; }); return .2126 * r + .7152 * g + .0722 * b; };
/** Contraste entre dos colores, de 1 a 21. Para leer bien hacen falta 4,5. */
export function contrast(a: string, b: string): number { const [x, y] = [lum(rgb(a)), lum(rgb(b))]; return (Math.max(x, y) + .05) / (Math.min(x, y) + .05); }
const WHITE: Rgb = [255, 255, 255], BLACK: Rgb = [24, 24, 27], NIGHT = "#161B2A";
/** El mismo tono, acercado a `to` hasta que se lea sobre `on`. */
function readable(c: string, on: string, to: Rgb): string { for (let t = 0; t <= 1; t += .05) { const x = hex(mix(rgb(c), to, t)); if (contrast(x, on) >= 4.5) return x; } return hex(to); }

export interface Accent { bg: string; on: string; ink: string; soft: string; line: string; inkDark: string; softDark: string }
/** Todo lo que sale de un color, legible sea cual sea: el texto de los botones, el de los enlaces y los fondos suaves. */
export function accent(color: string): Accent {
  const c = cleanColor(color), white = contrast(c, "#FFFFFF");
  const soft = hex(mix(rgb(c), WHITE, .92));
  return {
    bg: c, on: white >= 4.5 || white >= contrast(c, hex(BLACK)) ? "#FFFFFF" : hex(BLACK), ink: readable(c, soft, BLACK), soft, line: hex(mix(rgb(c), WHITE, .7)),
    inkDark: readable(c, NIGHT, WHITE), softDark: hex(mix(rgb(c), rgb(NIGHT), .8)),
  };
}
