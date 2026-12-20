import type { ReactNode } from "react";
import { TEAM_PHOTOS } from "@/components/chatbot/TeamAvatars";
import { FUNNY_ICON_SRC } from "@/components/chatbot/FunnyFab";
import { cn } from "@/lib/utils";

/* Piezas comunes del chat de Funny (rediseño 18-12-2026, «ChatWidget» del diseño Funnyleads
   rebranding): la baldosa de Funny, la pila de fotos del equipo con el punto verde y los iconos de
   trazo del diseño. */

/** Pantallas del chat: Inicio, la lista de conversaciones, el centro de ayuda y la conversación. */
export type ChatScreen = "home" | "messages" | "help" | "chat";

/** La baldosa de Funny (degradado con ojos): avatar del asistente en cabecera, burbujas y listas. */
export function AiTile({ size = 36, className }: { size?: number; className?: string }) {
  return (
    <img src={FUNNY_ICON_SRC} alt="" aria-hidden="true" width={size} height={size} draggable={false}
      className={cn("block shrink-0", className)} style={{ width: size, height: size, borderRadius: Math.round(size * 0.28) }} />
  );
}

/** Las tres fotos del equipo con borde blanco y el punto verde de "conectado" en la primera. */
export function TeamStack({ size = 36, online = true, border = "border-white dark:border-[#293042]" }: { size?: number; online?: boolean; border?: string }) {
  const overlap = Math.round(size * 0.12);
  const width = size * TEAM_PHOTOS.length - overlap * (TEAM_PHOTOS.length - 1);
  const dot = Math.max(8, Math.round(size * 0.3));
  return (
    <div className="relative flex shrink-0 items-center" style={{ width, minWidth: width }} role="img" aria-label="Equipo de Funnyleads">
      {TEAM_PHOTOS.map((src, i) => (
        <img key={src} src={src} alt="" width={size} height={size} draggable={false}
          className={cn("rounded-full border-2 object-cover", border)}
          style={{ width: size, height: size, marginLeft: i === 0 ? 0 : -overlap, zIndex: 3 - i }} />
      ))}
      {online && (
        <span className="absolute rounded-full border-2 border-white dark:border-[#293042] bg-emerald-500"
          style={{ width: dot, height: dot, left: size - dot + 1, top: size - dot + 1, zIndex: 4 }} aria-hidden="true" />
      )}
    </div>
  );
}

/** Icono de trazo como los del diseño (viewBox 24, trazo redondeado). */
export function Ico({ d, size = 19, width = 1.9, className }: { d: string; size?: number; width?: number; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={width}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d={d} />
    </svg>
  );
}

/** Trazos del diseño (ChatWidget / Landing). */
export const ICO = {
  more: "M12 5h.01M12 12h.01M12 19h.01",
  close: "M6 6l12 12M18 6L6 18",
  back: "M15 18l-6-6 6-6",
  chevron: "M9 6l6 6-6 6",
  chat: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z",
  calendar: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  coins: "M9 7a5 3 0 1 0 0 .01M4 7v4c0 1.7 2.2 3 5 3s5-1.3 5-3V7M10 14c.6 1.8 2.6 3 5 3 2.8 0 5-1.3 5-3v-4c0-1.6-2-2.9-4.6-3",
  attach: "M21 11l-9 9a5 5 0 0 1-7-7l9-9a3.5 3.5 0 0 1 5 5l-9 9a2 2 0 0 1-3-3l8-8",
  mic: "M12 3a3 3 0 0 0-3 3v6a3 3 0 0 0 6 0V6a3 3 0 0 0-3-3zM5 11a7 7 0 0 0 14 0M12 18v3",
  send: "M12 19V5M6 11l6-6 6 6",
  help: "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3M12 17h.01",
  inbox: "M3 13l3-8h12l3 8v6H3zM3 13h5l1 2h6l1-2h5",
  spark: "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z",
  users: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8",
  pencil: "M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z",
  chart: "M4 20V10M10 20V4M16 20v-7",
  expand: "M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7",
  shrink: "M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7",
  plus: "M12 5v14M5 12h14",
  play: "M8 5v14l11-7z",
} as const;

/** Fila de opción del Inicio (icono lila, título, subtítulo y flecha), como «Habla con nuestro equipo». */
export function OptionRow({ icon, title, sub, onClick, badge = 0 }: { icon: ReactNode; title: string; sub: string; onClick: () => void; badge?: number }) {
  return (
    <button type="button" className="flc-opt" onClick={onClick}>
      <span className="flc-oi">
        {icon}
        {badge > 0 && <span className="flc-badge" aria-label={`${badge} sin leer`}>{badge > 9 ? "9+" : badge}</span>}
      </span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span className="flc-ot">{title}</span>
        <span className="flc-os">{sub}</span>
      </span>
      <span style={{ color: "var(--dk-f-6a1bfd)", display: "flex" }}><Ico d={ICO.chevron} size={17} width={2.2} /></span>
    </button>
  );
}
