// Mascota de Funnyleads para los agentes de respuesta (02-12-2026): la estrella con cascos, tal cual.
export function FunnyBotMark({ size = 40, className = "" }: { size?: number; className?: string }) {
  return (
    <img src="/brand/funny-bot.webp" alt="" aria-hidden width={size} height={size} draggable={false}
      className={`pointer-events-none select-none object-contain ${className}`} style={{ width: size, height: size }} />
  );
}
