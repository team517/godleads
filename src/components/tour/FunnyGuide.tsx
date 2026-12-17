import { motion } from "framer-motion";
import { FunnyMascot } from "@/components/brand/FunnyMark";

/* Funny, el guía del tutorial: el icono de la app hecho muñeco (ojos que parpadean y se mueven al
 * hablar), flotando un poco. Con "reducir movimiento" se queda quieto. */

export function FunnyGuide({ size = 72, talking = false, reduced = false }: { size?: number; talking?: boolean; reduced?: boolean }) {
  return (
    <motion.div
      className="relative shrink-0"
      style={{ width: size, height: size }}
      animate={reduced ? undefined : { y: [0, -5, 0], rotate: [0, -2, 0, 2, 0] }}
      transition={reduced ? undefined : { y: { repeat: Infinity, duration: 3.2, ease: "easeInOut" }, rotate: { repeat: Infinity, duration: 6, ease: "easeInOut" } }}
      aria-hidden="true"
      data-testid="funny-guide"
    >
      {/* Halo */}
      <span className="absolute inset-[8%] rounded-[30%] bg-[radial-gradient(circle,rgba(91,64,251,.45),rgba(34,211,238,.18)_55%,transparent_75%)] blur-lg" />
      <FunnyMascot size={size} talking={talking} still={reduced} className="relative" />
    </motion.div>
  );
}

export default FunnyGuide;
