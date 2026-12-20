import { cn } from "@/lib/utils";
import { FunnyMark } from "@/components/brand/FunnyMark";

/* La marca de Funnyleads. Desde el 17-12-2026 es la «F» con degradado que pasó el dueño (antes una
 * estrella), en vector: se ve igual de nítida en 16 px que en 200 px.
 * Por defecto va SIN fondo. Con `boxed` va dentro del cuadrado blanco de la app (el icono de la app,
 * con su aura cian/rosa y el filo lila), que es como sale arriba junto a «Funnyleads»: barra superior,
 * menú lateral, acceso y cabecera de la landing.
 * `variant` se mantiene por compatibilidad: "tile" y "star" pintan ya la misma marca.
 * Las cuentas de CLIENTE con su propio logo siguen viendo el suyo. */

interface Props {
  /** Lado en píxeles, o un valor CSS (p. ej. "clamp(52px, 10dvh, 100px)") para que se adapte. */
  size?: number | string;
  variant?: "tile" | "star";
  /** Dentro del cuadrado blanco de la app. */
  boxed?: boolean;
  className?: string;
}

const BOX_BG =
  "radial-gradient(70% 70% at 82% 14%, rgba(236,120,255,.16) 0%, rgba(236,120,255,0) 70%), " +
  "radial-gradient(70% 70% at 14% 88%, rgba(56,214,255,.18) 0%, rgba(56,214,255,0) 70%), " +
  "linear-gradient(150deg, #ffffff 0%, #f7f5ff 100%)";

export function SparkMark({ size = 32, boxed = false, className }: Props) {
  if (boxed) {
    const radius = typeof size === "number" ? Math.round(size * 0.28) : "28%";
    // En grande (vacíos, pantallas de bienvenida) el cuadrado flota: sombra lila más amplia.
    const big = typeof size === "number" && size >= 56;
    return (
      <span
        className={cn("flex shrink-0 select-none items-center justify-center", className)}
        style={{ width: size, height: size, borderRadius: radius, background: BOX_BG, boxShadow: big
          ? "0 0 0 1px var(--dk-s-eae7f4), inset 0 1px 0 var(--dk-s-ffffff), 0 2px 4px var(--dk-s-0000000a), 0 22px 40px -16px var(--dk-s-6256ff61)"
          : "0 0 0 1px var(--dk-s-eae7f4), 0 2px 4px var(--dk-s-0000000f)" }}
        role="img"
        aria-label="Funnyleads"
      >
        <FunnyMark size="62%" style={{ width: "62%", height: "62%" }} />
      </span>
    );
  }
  return (
    <FunnyMark
      size={size}
      title="Funnyleads"
      className={cn("block shrink-0 select-none", className)}
      style={{ width: size, height: size }}
    />
  );
}

export default SparkMark;
