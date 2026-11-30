const IN_PATH = "M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433c-1.144 0-2.063-.926-2.063-2.065 0-1.138.92-2.063 2.063-2.063 1.14 0 2.064.925 2.064 2.063 0 1.139-.925 2.065-2.064 2.065zm1.782 13.019H3.555V9h3.564v11.452z";

/** Logo de LinkedIn ("in" blanco sobre cuadrado azul redondeado), en vectorial para que se vea nítido
 *  a cualquier tamaño. `size` en px. */
export function LinkedInLogo({ size = 64, className = "" }: { size?: number; className?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" role="img" aria-label="LinkedIn" className={className}>
      <rect width="24" height="24" rx="4.4" fill="#0274B3" />
      <path fill="#fff" transform="translate(1.2 1.2) scale(0.9)" d={IN_PATH} />
    </svg>
  );
}

/** Sólo el "in", en el color del texto (para ilustraciones). */
export function LinkedInGlyph({ className = "h-6 w-6" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className} fill="currentColor"><path d={IN_PATH} /></svg>
  );
}
