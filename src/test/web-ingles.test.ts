import { afterEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { cleanup, render } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import Landing from "@/pages/Landing";
import { cabeceraWeb } from "../../scripts/paginas-web";
import { textosDe, traduce } from "../../scripts/web-i18n.mjs";
import { HELP_FAQ, HELP_FAQ_EN } from "@/components/chatbot/ChatHelpCenter";
import { eligeLang, langElegido, webLang } from "@/lib/web-lang";
import { webAlternates, webPageFor, webPageSrc, WEB_PAGES, WEB_PAGES_EN } from "@/lib/web-site";
import { VISITOR_SYSTEM_PROMPT } from "../../supabase/functions/_shared/chat-hub-rules";
import { resetEmailHtml } from "../../supabase/functions/signup-flow/rules";

/* Web pública en inglés (28-12-2026): mismas páginas en /en/…, con banderas para cambiar. */
const json = (f: string) => JSON.parse(readFileSync(`landing-src/web-en/${f}.json`, "utf-8"));
const web = (f: string) => readFileSync(`landing-src/web/${f}`, "utf-8");
const textos = json("textos"), propios = json("por-archivo"), rutas = json("rutas");
const enIngles = (f: string) => traduce(web(f), f.endsWith(".js") ? "js" : "html", { textos, propios: propios[f], rutas, conRutas: f === "web.js" });

describe("la web en inglés", () => {
  it("no queda ningún texto sin traducir en ninguna página ni en sus menús", () => {
    for (const f of [...WEB_PAGES.map((w) => w.file), "web.js"]) expect(enIngles(f).faltan, f).toEqual([]);
  });

  it("las páginas traducidas enlazan entre sí en inglés y conservan las del portal", () => {
    const { out } = enIngles("index.html");
    expect(out).toContain('href="/en/pricing#propuesta"');
    expect(out).toContain('href="/auth"');
    for (const w of WEB_PAGES) expect(enIngles(w.file).out, w.file).not.toMatch(/href="\/(precios|formacion|campanas|buscar-leads|agentes-ia|crm-ventas|programa-partners|cuentas-de-correo|funny-ia)/);
  });

  it("se queda igual por dentro: mismas etiquetas, sólo cambian los textos", () => {
    const etiquetas = (h: string) => h.replace(/<(script|style)[\s\S]*?<\/\1>/g, "").match(/<\/?[a-z][a-z0-9-]*/g);
    for (const w of WEB_PAGES) expect(etiquetas(enIngles(w.file).out), w.file).toEqual(etiquetas(web(w.file)));
  });

  it("cada página tiene la suya en inglés, con dirección, título y descripción propios", () => {
    expect(WEB_PAGES_EN).toHaveLength(WEB_PAGES.length);
    for (const w of WEB_PAGES) {
      const { es, en } = webAlternates(w);
      expect(es).toBe(w.path);
      expect(en).toMatch(/^\/en(\/|$)/);
      const p = webPageFor(en)!;
      expect(p.file).toBe(`en-${w.file}`);
      expect(p.title && p.description && p.description !== w.description).toBe(true);
      expect(webPageSrc(p)).toMatch(new RegExp(`^/landing/web/en-${w.file.replace(".", "\\.")}\\?v=[0-9a-f]{18,24}$`));
    }
    expect(new Set(WEB_PAGES_EN.map((w) => w.path)).size).toBe(WEB_PAGES.length);
    expect(webPageFor("/en/pricing/")?.file).toBe("en-precios.html");
    expect(webPageFor("/en/no-existe")).toBeNull();
  });

  it("las banderas están en el menú de ordenador y en el de móvil", () => {
    const js = web("web.js");
    expect(js).toContain("langSwitch();");
    expect(js).toContain("['es', 'Español'], ['en', 'English']");
    expect(js.match(/langLinks\((true|false)\)/g)).toEqual(["langLinks(false)", "langLinks(true)"]);
  });
});

describe("Google", () => {
  it("el mapa del sitio lleva todas las páginas en los dos idiomas", () => {
    const xml = readFileSync("public/sitemap.xml", "utf-8");
    for (const w of [...WEB_PAGES, ...WEB_PAGES_EN]) expect(xml, w.path).toContain(`<loc>https://www.funnyleads.com${w.path}</loc>`);
    expect(xml.match(/hreflang="en"/g)).toHaveLength(WEB_PAGES.length * 2);
    expect(xml).not.toContain("/install");
  });

  it("cada página se sirve ya con su título, su idioma y sus dos direcciones", () => {
    const base = readFileSync("index.html", "utf-8");
    const h = cabeceraWeb(base, webPageFor("/en/pricing")!);
    expect(h).toContain('<html lang="en"');
    expect(h).toContain("<title>Pricing · Funnyleads</title>");
    expect(h).toContain('<link rel="canonical" href="https://www.funnyleads.com/en/pricing" />');
    expect(h.match(/rel="alternate" hreflang/g)).toHaveLength(3);
    expect(h).toContain('hreflang="es" href="https://www.funnyleads.com/precios"');
    expect(cabeceraWeb(base, webPageFor("/precios")!)).toContain("<title>Precios · Funnyleads</title>");
    expect(readFileSync("nginx.conf", "utf-8")).toContain("try_files $uri /_web$uri.html $uri/ /index.html;");
  });
});

describe("idioma de las pantallas sin dirección propia", () => {
  afterEach(() => { localStorage.clear(); sessionStorage.clear(); window.history.pushState({}, "", "/"); });
  it("español por defecto; manda la dirección, luego lo elegido con la bandera", () => {
    window.history.pushState({}, "", "/auth");
    expect(webLang()).toBe("es");
    eligeLang("en");
    expect(langElegido()).toBe("en");
    expect(webLang()).toBe("en");
    window.history.pushState({}, "", "/auth?lang=es");
    expect(webLang()).toBe("es");
    window.history.pushState({}, "", "/en/pricing");
    expect(webLang()).toBe("en");
  });

  it("al pasar de una página en inglés a una en español, el idioma es el de la dirección", () => {
    eligeLang("en");
    const abre = (p: string) => render(createElement(MemoryRouter, { initialEntries: [p] }, createElement(Landing)));
    abre("/precios");
    expect(document.documentElement.lang).toBe("es");
    expect(document.title).toBe("Precios · Funnyleads");
    expect(sessionStorage.getItem("fl:lang")).toBe("es");
    cleanup();
    abre("/en/pricing");
    expect(document.documentElement.lang).toBe("en");
    expect(document.title).toBe("Pricing · Funnyleads");
    cleanup();
    expect(document.documentElement.lang).toBe("es");
  });

  it("el centro de ayuda tiene las mismas preguntas en inglés", () => {
    expect(HELP_FAQ_EN).toHaveLength(HELP_FAQ.length);
  });

  it("el correo de contraseña olvidada sale en el idioma de la pantalla", () => {
    const en = resetEmailHtml({ name: "Ana Pérez", link: "https://x.test/r", lang: "en" });
    expect(en).toContain("Hi Ana, reset your password");
    expect(en).not.toMatch(/contraseña|enlace|botón/);
    expect(resetEmailHtml({ name: "Ana", link: "https://x.test/r" })).toContain("Hola Ana, restablece tu contraseña");
  });
});

describe("contratos semestrales o anuales (28-12-2026)", () => {
  it("lo dicen Precios, la ayuda y Funny; ya no se promete «sin permanencia» en la web", () => {
    expect(web("precios.html")).toContain("Trabajamos con contratos semestrales o anuales.");
    for (const f of ["precios.html", "index.html", "agentes-ia.html"]) expect(web(f), f).not.toMatch(/permanencia|cancelar cuando quieras/i);
    expect(JSON.stringify(HELP_FAQ)).not.toMatch(/permanencia/i);
    expect(VISITOR_SYSTEM_PROMPT).toContain("contratos semestrales o anuales");
    expect(textosDe(web("precios.html")).has("¿Cuánto cuesta Funnyleads?")).toBe(true);
  });
});
