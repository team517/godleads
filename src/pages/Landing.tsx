import { useCallback, useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { toast } from "sonner";
import { callChatHub, visitorId } from "@/lib/chat-hub-client";
import { CHAT_STATE_EVENT, openChatbot } from "@/lib/chatbot-events";
import { cuerpoSolicitudWeb, webAlternates, webPageFor, webPages, webPageSrc, type WebRequest } from "@/lib/web-site";
import { anotaLang, langElegido, type WebLang } from "@/lib/web-lang";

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
   Idiomas (28-12-2026): cada página tiene su versión en inglés en /en/… (banderas del menú).
   Para cambiar una página: landing-src/web/ y `node scripts/build-landing.mjs --web-manifest`.
   ========================================================================== */

type FlWeb = { go: (to: string) => void; openChat: (text?: string) => void; request: (r: WebRequest) => void; ready: (doc: Document) => void };

const SITE = "https://www.funnyleads.com";
/** El título de index.html: cada página de la web llega ya con el suyo (scripts/paginas-web.ts) y al salir se vuelve a este. */
const TITULO_APP = "Funnyleads — Cold email que llega a la bandeja principal";
/** Sólo al abrir la web por la portada: quien eligió inglés la otra vez la vuelve a ver en inglés. */
let primeraVista = true;

/** Pone (o crea) una etiqueta <link> en la cabecera y devuelve cómo dejarla como estaba. */
function ponLink(rel: string, href: string, hreflang?: string): () => void {
  const sel = `link[rel="${rel}"]${hreflang ? `[hreflang="${hreflang}"]` : ""}`;
  const previo = document.head.querySelector<HTMLLinkElement>(sel);
  if (previo) { const antes = previo.getAttribute("href") ?? ""; previo.setAttribute("href", href); return () => previo.setAttribute("href", antes); }
  const el = document.createElement("link");
  el.rel = rel; el.href = href; if (hreflang) el.hreflang = hreflang;
  document.head.appendChild(el);
  return () => el.remove();
}

export default function Landing() {
  const frameRef = useRef<HTMLIFrameElement>(null);
  const navigate = useNavigate();
  const location = useLocation();
  // La dirección manda (no lo último visto): /precios es español aunque se venga de /en/pricing.
  const lang: WebLang = /^\/en(\/|$)/.test(location.pathname) ? "en" : "es";
  const page = webPageFor(location.pathname) ?? webPages(lang)[0];
  const src = webPageSrc(page);
  const [ready, setReady] = useState(false);
  const chatOpen = useRef(false);

  useEffect(() => {
    document.title = page.title;
    const meta = document.querySelector('meta[name="description"]');
    const prevDesc = meta?.getAttribute("content") ?? null;
    meta?.setAttribute("content", page.description);
    return () => { document.title = TITULO_APP; if (meta && prevDesc !== null) meta.setAttribute("content", prevDesc); };
  }, [page]);

  // Idioma de la página y, para Google, su dirección buena y la de la misma página en el otro idioma.
  useEffect(() => {
    const alt = webAlternates(page);
    const url = (p: string) => SITE + p;
    anotaLang(lang);
    document.documentElement.lang = lang;
    const quita = [ponLink("canonical", url(page.path)), ponLink("alternate", url(alt.es), "es"), ponLink("alternate", url(alt.en), "en"), ponLink("alternate", url(alt.es), "x-default")];
    return () => { document.documentElement.lang = "es"; quita.forEach((q) => q()); };
  }, [page, lang]);

  useEffect(() => {
    const irAIngles = primeraVista && location.pathname === "/" && langElegido() === "en";
    primeraVista = false;
    if (irAIngles) navigate({ pathname: "/en", search: location.search, hash: location.hash }, { replace: true });
    // Una dirección de /en/ que no existe: a la portada en inglés.
    else if (!webPageFor(location.pathname)) navigate(webPages(lang)[0].path, { replace: true });
  }, [location, lang, navigate]);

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
          toast.error(lang === "en"
            ? "It couldn't be sent. Message us in the Funny chat and we'll reply right away."
            : "No se ha podido enviar. Escríbenos por el chat de Funny y te respondemos enseguida.");
        });
      },
      ready: () => { setReady(true); syncChatClass(); },
    };
    (window as unknown as { __flWeb?: FlWeb }).__flWeb = api;
    return () => { delete (window as unknown as { __flWeb?: FlWeb }).__flWeb; };
  }, [navigate, syncChatClass, lang]);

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
          {webPages(lang).map((w) => <a key={w.path} href={w.path}>{w.title}</a>)}
          <a href="/auth">{lang === "en" ? "Log in" : "Entrar"}</a> · <a href={lang === "en" ? "/en/pricing#propuesta" : "/precios#propuesta"}>{lang === "en" ? "Get your proposal" : "Pide tu propuesta"}</a>
          <a href={webAlternates(page)[lang === "en" ? "es" : "en"]} hrefLang={lang === "en" ? "es" : "en"}>{lang === "en" ? "Español" : "English"}</a>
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
