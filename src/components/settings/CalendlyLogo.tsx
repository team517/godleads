import { cn } from "@/lib/utils";
import calendlyLogo from "@/assets/calendly-logo.png";

/* Logo de Calendly para la tarjeta de Conexiones (04-12-2026): el símbolo (dos «C» azules con los
   remates celestes) dibujado en SVG, nítido a cualquier tamaño, y la palabra en su azul. */

const BLUE = "#006BFF";
const CYAN = "#0AE8F0";

export function CalendlyMark({ className, size = 28 }: { className?: string; size?: number }) {
  return (
    <svg viewBox="0 0 40 40" width={size} height={size} className={cn("shrink-0", className)} role="img" aria-label="Calendly" fill="none" strokeLinecap="round">
      {/* C exterior */}
      <path d="M31.31 8.69 A16 16 0 1 0 31.31 31.31" stroke={BLUE} strokeWidth="4.6" />
      {/* remates celestes del exterior */}
      <path d="M31.31 8.69 A16 16 0 0 1 34.13 12.49" stroke={CYAN} strokeWidth="4.6" />
      <path d="M34.13 27.51 A16 16 0 0 1 31.31 31.31" stroke={CYAN} strokeWidth="4.6" />
      {/* C interior */}
      <path d="M26.51 14.54 A8.5 8.5 0 1 0 26.51 25.46" stroke={BLUE} strokeWidth="3.6" />
      {/* barra celeste */}
      <path d="M28.6 20 H33.4" stroke={CYAN} strokeWidth="3.4" />
    </svg>
  );
}

/** El logo de Calendly tal cual (la imagen que nos pasaron, recortada y con fondo transparente). */
export function CalendlyLogo({ className, size = 28 }: { className?: string; size?: number }) {
  return <img src={calendlyLogo} alt="Calendly" draggable={false} className={cn("block w-auto select-none", className)} style={{ height: size }} />;
}
