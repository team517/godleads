import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { callChatHub, visitorId } from "@/lib/chat-hub-client";
import { CHAT_STATE_EVENT, openChatbot } from "@/lib/chatbot-events";
import { cuerpoSolicitudWeb, webPageFor, webPageSrc, WEB_PAGES, type WebRequest } from "@/lib/web-site";

/* =============================================================================
   Web pública de Funnyleads (18-12-2026): diseño «Funnyleads rebranding».

   Cada página (inicio, buscar leads, agentes IA, campañas, precios, formación, partners) es el
   HTML del diseño servido TAL CUAL desde public/landing/web/ dentro de un marco a pantalla
   completa. Lo único que se añade es la conexión con la aplicación, que hace su web.js llamando a
   window.__flWeb (mismo origen):
   · go(ruta): pasar de una página a otra (o a /auth, /empezar) sin recargar la aplicación;
   · openChat(texto?): el botón de Funny abre el chat de verdad (y el de la página se esconde mientras);
     con texto, lo deja escrito (p. ej. «¿Qué plan de cuentas me conviene?» en Cuentas de correo);
   · request(datos): los formularios llegan al equipo (Mensajes + email), como «Hablar con el equipo».
   Para cambiar una página: landing-src/web/ y `node scripts/build-landing.mjs --web-manifest`.
   ========================================================================== */

type FlWeb = { go: (to: string) => void; openChat: (text?: string) => void; request: (r: WebRequest) => void; ready: (doc: Document) => void };

export default function Landing() {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const navigate = useNavigate();
  const location = useLocation();
  const page = webPageFor(location.pathname) ?? WEB_PAGES[0];
  const src = webPageSrc(page);
  const [ready, setReady] = useState(false);
  const chatOpen = useRef(false);

  useEffect(() => {
    const prev = document.title;
    document.title = page.title;
    const meta = document.querySelector('meta[name="description"]');
    const prevDesc = meta?.getAttribute("content") ?? null;
    meta?.setAttribute("content", page.description);
    return () => { document.title = prev; if (meta && prevDesc !== null) meta.setAttribute("content", prevDesc); };
  }, [page]);

  // El diseño es en claro: con el modo oscuro del navegador, el chat salía oscuro encima.
  useEffect(() => {
    const root = document.documentElement;
    const eraOscuro = root.classList.contains("dark");
    root.classList.remove("dark");
    return () => { if (eraOscuro) root.classList.add("dark"); };
  }, []);

  const syncChatClass = useCallback(() => {
    try { frameRef.current?.contentDocument?.documentElement.classList.toggle("fl-chat-open", chatOpen.current); } catch { /* */ }
  }, []);

  // Mientras el chat de la aplicación está abierto, el botón de Funny de la página se esconde.
  useEffect(() => {
    const on = (e: Event) => { chatOpen.current = !!(e as CustomEvent<{ open: boolean }>).detail?.open; syncChatClass(); };
    window.addEventListener(CHAT_STATE_EVENT, on);
    return () => window.removeEventListener(CHAT_STATE_EVENT, on);
  }, [syncChatClass]);

  useEffect(() => {
    const api: FlWeb = {
      go: (to) => {
        if (to.startsWith("/")) {
          if (webPageFor(to)) window.scrollTo(0, 0);
          navigate(to);
        } else window.location.href = to;
      },
      openChat: (text) => { chatOpen.current = true; syncChatClass(); openChatbot(typeof text === "string" ? text.slice(0, 500) : undefined); },
      request: (r) => {
        callChatHub(cuerpoSolicitudWeb(r, visitorId())).catch(() => {
          toast.error("No se ha podido enviar. Escríbenos por el chat de Funny y te respondemos enseguida.");
        });
      },
      ready: () => { setReady(true); syncChatClass(); },
    };
    (window as unknown as { __flWeb?: FlWeb }).__flWeb = api;
    return () => { delete (window as unknown as { __flWeb?: FlWeb }).__flWeb; };
  }, [navigate, syncChatClass]);

  // Si algo impide que la página avise, se enseña igualmente a los pocos segundos.
  useEffect(() => {
    setReady(false);
    const t = window.setTimeout(() => setReady(true), 4000);
    return () => window.clearTimeout(t);
  }, [src]);

  return (
    <div className="fixed inset-0 bg-[#FAFAFA]">
      {/* Lo esencial de cada página en texto: para lectores de pantalla y para Google. */}
      <section className="sr-only">
        <h1>{page.title}</h1>
        <p>{page.description}</p>
        <nav>
          {WEB_PAGES.map((w) => <a key={w.path} href={w.path}>{w.title}</a>)}
          <a href="/auth">Entrar</a> · <a href="/precios#propuesta">Pide tu propuesta</a>
        </nav>
      </section>
      <div
        aria-hidden={ready}
        className={`absolute inset-0 flex items-center justify-center bg-[#FAFAFA] transition-opacity duration-300 ${ready ? "pointer-events-none opacity-0" : "opacity-100"}`}
      >
        <div className="fl-ld">
          <div className="fl-ld-ring"><img src="/brand/funnyleads-logo.webp?v=4" alt="" width={92} height={92} /></div>
          <div className="fl-ld-name">Funnyleads</div>
        </div>
      </div>
      <iframe
        key={src}
        ref={frameRef}
        src={src}
        title={page.title}
        onLoad={() => { setReady(true); syncChatClass(); }}
        className={`absolute inset-0 block h-[100dvh] w-full border-0 bg-[#FAFAFA] transition-opacity duration-300 ${ready ? "opacity-100" : "opacity-0"}`}
      />
    </div>
  );
}
