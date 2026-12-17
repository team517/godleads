import { FunnyMark } from "@/components/brand/FunnyMark";
import { SparkMark } from "@/components/SparkMark";

// Marca de los agentes de respuesta: la «F» de Funnyleads, sin ojos (el muñeco azul con ojos es solo
// del tutorial, decidido por el dueño el 17-12-2026). En tamaños de icono va suelta; en grande, dentro
// del cuadrado blanco de la app.
export function FunnyBotMark({ size = 40, className = "" }: { size?: number; className?: string }) {
  return size < 28
    ? <FunnyMark size={size} className={`pointer-events-none select-none ${className}`} />
    : <SparkMark size={size} boxed className={`pointer-events-none ${className}`} />;
}

/** La marca en grande (cabeceras y vacíos de los agentes): el cuadrado blanco de la app con la «F». */
export function FunnyBotTile({ size = 72, className = "" }: { size?: number; radius?: number; className?: string }) {
  return <SparkMark size={size} boxed className={`pointer-events-none ${className}`} />;
}
