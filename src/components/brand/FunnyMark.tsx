import { useId, type CSSProperties } from "react";
import { MARK_GRADIENT, MARK_PATH, MARK_STOPS } from "./mark-path";

/* Marca de Funnyleads (17-12-2026): la «F» del dueño en vector, sin fondo, nítida a cualquier tamaño.
 * `mono` la pinta de un color (p. ej. "currentColor" o blanco sobre un botón morado). */

interface MarkProps {
  size?: number | string;
  className?: string;
  style?: CSSProperties;
  /** Un solo color en vez del degradado. */
  mono?: string;
  title?: string;
}

export function FunnyMark({ size = 32, className, style, mono, title }: MarkProps) {
  const id = `flm${useId().replace(/:/g, "")}`;
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} className={className} style={{ display: "block", flexShrink: 0, ...style }}
      role={title ? "img" : undefined} aria-label={title} aria-hidden={title ? undefined : true} focusable="false">
      {!mono && (
        <defs>
          <linearGradient id={id} gradientUnits="userSpaceOnUse" x1={MARK_GRADIENT.x1} y1={MARK_GRADIENT.y1} x2={MARK_GRADIENT.x2} y2={MARK_GRADIENT.y2}>
            {MARK_STOPS.map(([o, c]) => <stop key={o} offset={o} stopColor={c} />)}
          </linearGradient>
        </defs>
      )}
      <path d={MARK_PATH} fill={mono || `url(#${id})`} />
    </svg>
  );
}

/* ── Funny, la mascota ───────────────────────────────────────────────────────
 * Diseño del dueño (17-12-2026): el icono de la app hecho muñeco. Cuadrado redondeado con degradado
 * (cian abajo-izquierda → azul → violeta arriba-derecha), la «F» en blanco con su sombra suave y dos ojos
 * negros con brillo, entre la barra de arriba y la del medio. Medidas sacadas de su imagen (1024 px).
 * Es SOLO el guía del tutorial (el resto de la app usa la «F» sin ojos). Parpadea; cuando «habla» los
 * ojos dan saltitos. `headset`: cascos (opcional, hoy sin uso).
 * Solo SVG + CSS (clases fm-*), respeta «reducir movimiento». */

interface MascotProps {
  size?: number;
  className?: string;
  /** Está hablando: los ojos se mueven. */
  talking?: boolean;
  /** Sin animaciones. */
  still?: boolean;
  headset?: boolean;
}

const MASCOT_CSS = `
@keyframes fm-blink{0%,92%,100%{transform:scaleY(1)}95%{transform:scaleY(.1)}}
@keyframes fm-talk{0%,100%{transform:translateY(0)}25%{transform:translateY(-1.1px)}50%{transform:translateY(.3px)}75%{transform:translateY(-.7px)}}
.fm-eye{transform-box:fill-box;transform-origin:center;animation:fm-blink 4.2s infinite .6s}
.fm-talk{animation:fm-talk .5s infinite}
@media (prefers-reduced-motion:reduce){.fm-eye,.fm-talk{animation:none}}
`;

// Degradado del fondo a lo largo de la diagonal (abajo-izquierda → arriba-derecha), medido en su imagen.
const BG_STOPS: [number, string][] = [
  [0, "#00CFFF"], [0.11, "#09B9FE"], [0.19, "#0E96FE"], [0.28, "#1377FD"], [0.42, "#1A3FFD"],
  [0.58, "#3E28FD"], [0.7, "#5A1FFD"], [0.8, "#8115FC"], [0.89, "#A30CFB"], [1, "#BE04FA"],
];
// La «F» (MARK_PATH, caja 0.16–99.84 × 6.36–93.80) colocada como en la imagen: x 18.2–81.6, y 22.1–77.7.
const F_TRANSFORM = "translate(18.06 18.02) scale(0.6367)";
const EYES = [{ cx: 49.56, hx: 50.35 }, { cx: 62.06, hx: 62.85 }];

export function FunnyMascot({ size = 72, className, talking = false, still = false, headset = false }: MascotProps) {
  const id = `fmm${useId().replace(/:/g, "")}`;
  return (
    <svg viewBox="-3 -3 106 108" width={size} height={size} className={className} style={{ display: "block", flexShrink: 0, overflow: "visible" }} aria-hidden="true" focusable="false">
      <style>{MASCOT_CSS}</style>
      <defs>
        <linearGradient id={`${id}b`} gradientUnits="userSpaceOnUse" x1="0" y1="100" x2="100" y2="0">
          {BG_STOPS.map(([o, c]) => <stop key={o} offset={o} stopColor={c} />)}
        </linearGradient>
        <filter id={`${id}t`} x="-20%" y="-20%" width="140%" height="150%">
          <feDropShadow dx="0" dy="2.4" stdDeviation="2.6" floodColor="#3b1fd6" floodOpacity=".28" />
        </filter>
        <filter id={`${id}f`} x="-10%" y="-10%" width="120%" height="130%">
          <feDropShadow dx="0" dy="1.3" stdDeviation="1.5" floodColor="#0a0a6e" floodOpacity=".38" />
        </filter>
      </defs>
      <rect x="0" y="0" width="100" height="100" rx="22" fill={`url(#${id}b)`} filter={`url(#${id}t)`} />
      <g filter={`url(#${id}f)`}>
        <path d={MARK_PATH} transform={F_TRANSFORM} fill="#fff" />
      </g>
      <g className={talking && !still ? "fm-talk" : undefined}>
        {EYES.map((e) => (
          <g key={e.cx} className={still ? undefined : "fm-eye"}>
            <ellipse cx={e.cx} cy="45.46" rx="3.27" ry="4.64" fill="#0b0b1e" />
            <circle cx={e.hx} cy="43.52" r="1.07" fill="#fff" />
          </g>
        ))}
      </g>
      {headset && (
        <g fill="none" stroke="#0b0b1e" strokeLinecap="round">
          <path d="M44.6 44 Q55.8 31.5 67 44" strokeWidth="2" />
          <rect x="42.4" y="41.2" width="4.2" height="8.6" rx="2.1" fill="#0b0b1e" stroke="none" />
          <rect x="65" y="41.2" width="4.2" height="8.6" rx="2.1" fill="#0b0b1e" stroke="none" />
          <path d="M44.4 49.6 Q45 54.6 50.6 54.8" strokeWidth="1.3" />
          <circle cx="51.4" cy="54.8" r="1.3" fill="#0b0b1e" stroke="none" />
        </g>
      )}
    </svg>
  );
}

export default FunnyMark;
