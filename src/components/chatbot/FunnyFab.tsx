import { useEffect, useState } from "react";
import { isWebPath } from "@/lib/web-site";
import "./funny-chat.css";

/** Dónde el chat existe pero SIN botón flotante: la web pública (pinta su propio botón de Funny) y
 *  la pantalla de entrar (el diseño no lo lleva; su «¿Necesitas ayuda?» abre el chat). */
export function chatbotWithoutFab(pathname: string): boolean {
  return isWebPath(pathname) || pathname.replace(/\/+$/, "") === "/auth";
}

/* Botón flotante de Funny (rediseño 18-12-2026, «ChatWidget» cerrado del diseño): la baldosa con
   ojos de 64 px, el anillo que late, el número magenta (sólo si el equipo ha respondido de verdad)
   y, una vez por sesión, la burbuja «Hola, soy Funny…». Ligero a propósito: lo pinta el lanzador en
   todas las páginas sin bajar el chat. */

/** Baldosa de Funny (degradado con ojos): avatar del chat y botón flotante. */
export const FUNNY_ICON_SRC = "/brand/funny-icono-app.webp";

const TEASE_KEY = "fl-funny-tease";
/** Cuánto se queda la burbuja de saludo antes de irse sola. */
export const TEASE_MS = 10_000;

function teaseYaVisto(): boolean {
  try { return sessionStorage.getItem(TEASE_KEY) === "1"; } catch { return true; }
}

export function FunnyFab({ unread = 0, onOpen, onWarm, en = false }: { unread?: number; onOpen: () => void; onWarm?: () => void; en?: boolean }) {
  // La burbuja sale una vez por pestaña: al cerrar el chat no vuelve a aparecer.
  const [tease, setTease] = useState(() => !teaseYaVisto());
  useEffect(() => {
    if (!tease) return;
    try { sessionStorage.setItem(TEASE_KEY, "1"); } catch { /* modo privado */ }
    const t = window.setTimeout(() => setTease(false), TEASE_MS);
    return () => window.clearTimeout(t);
  }, [tease]);

  const abrir = () => { setTease(false); onOpen(); };
  const n = unread > 9 ? "9+" : String(unread);
  const textoTease = unread > 0
    ? en ? `The team has replied${unread > 1 ? ` (${unread} messages)` : ""}. Take a look?` : `El equipo te ha respondido${unread > 1 ? ` (${unread} mensajes)` : ""}. ¿Lo vemos?`
    : en ? "Hi, I'm Funny. Want help getting more meetings?" : "Hola, soy Funny. ¿Te ayudo a conseguir más reuniones?";

  return (
    <div className="flc-dock">
      {tease && (
        <button type="button" className="flc-tease" onClick={abrir} onMouseEnter={onWarm}>
          {textoTease}
        </button>
      )}
      <button
        type="button"
        className="flc-btn"
        onClick={abrir}
        onMouseEnter={onWarm}
        onFocus={onWarm}
        aria-label={unread > 0 ? (en ? `Open the chat: ${unread} new replies from the team` : `Abrir el chat: ${unread} respuesta(s) nueva(s) del equipo`) : en ? "Open chat with Funny" : "Abrir chat con Funny"}
      >
        <img src={FUNNY_ICON_SRC} alt="" width={64} height={64} draggable={false} />
        {unread > 0 && <span className="flc-badge" aria-hidden="true">{n}</span>}
      </button>
    </div>
  );
}
