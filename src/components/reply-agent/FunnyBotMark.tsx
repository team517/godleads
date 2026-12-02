// Mascota de Funnyleads para los agentes de respuesta (02-12-2026): la estrella con cascos.
export function FunnyBotMark({ size = 40, className = "" }: { size?: number; className?: string }) {
  return (
    <img src="/brand/funny-bot.webp" alt="" aria-hidden width={size} height={size} draggable={false}
      className={`pointer-events-none select-none object-contain ${className}`} style={{ width: size, height: size }} />
  );
}

/** La mascota en su cuadro: aurora de color de fondo, un brillo que pasa, destellos y la estrella flotando. */
export function FunnyBotTile({ size = 72, radius = 18, className = "" }: { size?: number; radius?: number; className?: string }) {
  const star = Math.round(size * 1.12);
  const big = size >= 56;
  return (
    <span className={`fbot-tile shrink-0 ${className}`} style={{ width: size, height: size, borderRadius: radius }}>
      <FunnyBotMark size={star} className="fbot-star" />
      {big && <>
        <span className="fbot-spark" style={{ top: "16%", left: "18%", animationDelay: "0s" }} />
        <span className="fbot-spark" style={{ top: "22%", right: "14%", animationDelay: ".9s", width: 3, height: 3 }} />
        <span className="fbot-spark" style={{ bottom: "16%", right: "22%", animationDelay: "1.7s", width: 3, height: 3 }} />
      </>}
    </span>
  );
}
