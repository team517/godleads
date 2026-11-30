// Logo oficial de LinkedIn (el que pasó el usuario el 30-11-2026): cuadrado azul con esquinas suaves y
// el "in" blanco grande. Vectorial, nítido a cualquier tamaño.
const BLUE = "#0280BA";
const IN_SHAPES = (
  <>
    <circle cx="438" cy="440" r="170" />
    <rect x="296" y="733" width="288" height="930" />
    <path d="M768 733H1044V858C1104 760 1210 705 1328 705C1544 705 1663 858 1663 1080V1663H1377V1176C1377 1058 1332 966 1220 966C1104 966 1044 1048 1044 1176V1663H768Z" />
  </>
);

/** Logo de LinkedIn (cuadrado azul con el "in" blanco). `size` en px. */
export function LinkedInLogo({ size = 64, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 1932 1932" role="img" aria-label="LinkedIn" className={className}>
      <rect width="1932" height="1932" rx="215" fill={BLUE} />
      <g fill="#fff">{IN_SHAPES}</g>
    </svg>
  );
}

/** Sólo el "in", en el color del texto (para ilustraciones). */
export function LinkedInGlyph({ className = "h-6 w-6" }: { className?: string }) {
  return (
    <svg viewBox="268 268 1395 1395" aria-hidden className={className} fill="currentColor">{IN_SHAPES}</svg>
  );
}
