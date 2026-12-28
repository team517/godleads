import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import type { Plugin, ResolvedConfig } from "vite";
import { WEB_PAGES, WEB_PAGES_EN, webAlternates, type WebPage } from "../src/lib/web-site";

/* Páginas de la web pública con su propia cabecera (28-12-2026). La aplicación es una sola página y Google,
   WhatsApp o LinkedIn recibían en todas las direcciones el título de la portada en español. Al construir se deja
   en dist/_web/<dirección>.html una copia de index.html con el título, la descripción, el idioma y las
   direcciones en español e inglés de cada una; nginx sirve esa copia (ver nginx.conf). */
const SITE = "https://www.funnyleads.com";
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");

export function cabeceraWeb(html: string, page: WebPage): string {
  const alt = webAlternates(page);
  const lang = page.path === alt.en ? "en" : "es";
  const pon = (re: RegExp, nuevo: string) => {
    if (!re.test(html)) throw new Error(`paginas-web: no encuentro ${re} en index.html`);
    html = html.replace(re, () => nuevo);
  };
  const titulo = esc(page.title), texto = esc(page.description), url = SITE + page.path;
  pon(/<html lang="[^"]*"/, `<html lang="${lang}"`);
  pon(/<title>[^<]*<\/title>/, `<title>${titulo}</title>`);
  pon(/<meta name="description" content="[^"]*"\s*\/?>/, `<meta name="description" content="${texto}" />`);
  pon(/<link rel="canonical" href="[^"]*"\s*\/?>/, `<link rel="canonical" href="${url}" />`);
  html = html.replace(/\s*<link rel="alternate" hreflang="[^"]*" href="[^"]*"\s*\/?>/g, "");
  pon(/<meta property="og:type"/, `${[["es", alt.es], ["en", alt.en], ["x-default", alt.es]]
    .map(([l, p]) => `<link rel="alternate" hreflang="${l}" href="${SITE}${p}" />`).join("\n    ")}\n    <meta property="og:type"`);
  pon(/<meta property="og:url" content="[^"]*"\s*\/?>/, `<meta property="og:url" content="${url}" />\n    <meta property="og:locale" content="${lang === "en" ? "en_GB" : "es_ES"}" />`);
  for (const red of ['property="og', 'name="twitter']) {
    pon(new RegExp(`<meta ${red}:title" content="[^"]*"\\s*/?>`), `<meta ${red}:title" content="${titulo}" />`);
    pon(new RegExp(`<meta ${red}:description" content="[^"]*"\\s*/?>`), `<meta ${red}:description" content="${texto}" />`);
  }
  return html;
}

export function paginasWeb(): Plugin {
  let cfg: ResolvedConfig;
  return {
    name: "paginas-web",
    apply: "build",
    configResolved(c) { cfg = c; },
    closeBundle() {
      const base = resolve(cfg.root, cfg.build.outDir);
      const html = readFileSync(join(base, "index.html"), "utf8");
      // La portada en español es el propio index.html.
      const pages = [...WEB_PAGES, ...WEB_PAGES_EN].filter((p) => p.path !== "/");
      for (const p of pages) {
        const f = join(base, "_web", `${p.path.slice(1)}.html`);
        mkdirSync(dirname(f), { recursive: true });
        writeFileSync(f, cabeceraWeb(html, p));
      }
      console.log(`paginas-web: ${pages.length} páginas con su cabecera`);
    },
  };
}
