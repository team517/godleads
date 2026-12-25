import { readFileSync } from "node:fs";
import type { Plugin } from "vite";
import { WEB_PAGES, webPageSrc } from "../src/lib/web-site";

/* Precarga de la página que se abre, desde el propio index.html (25-12-2026).
 *
 * Sin esto, el navegador bajaba index.html → el JavaScript de arranque → y sólo al ejecutarlo se
 * enteraba de qué página era y pedía su código: una ida y vuelta de más en cada carga. Aquí se mete en
 * el HTML una tabla «dirección → archivos» y un guion mínimo que los pide a la vez que el arranque.
 *
 * Las direcciones salen de src/lib/route-prefetch.ts (la misma lista que la precarga al pasar el
 * ratón): no hay otra lista que mantener. */

type Chunk = { type: string; fileName: string; isEntry?: boolean; imports?: string[]; moduleIds?: string[]; viteMetadata?: { importedCss?: Set<string> } };

/** Las parejas dirección → página escritas en route-prefetch.ts. */
export function readRoutes(source: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of source.matchAll(/"(\/[^"]*)":\s*\(\) => import\("@\/(pages\/[^"]+)"\)/g)) out[m[1]] = m[2];
  return out;
}

/** Todo lo que necesita un trozo para ejecutarse, menos lo que ya pide el HTML por su cuenta. */
export function filesFor(chunk: Chunk, bundle: Record<string, Chunk>, already: Set<string>): string[] {
  const seen = new Set<string>(); const files = new Set<string>();
  const visit = (c?: Chunk) => {
    if (!c || c.type !== "chunk" || seen.has(c.fileName) || already.has(c.fileName)) return;
    seen.add(c.fileName); files.add(c.fileName);
    for (const css of c.viteMetadata?.importedCss ?? []) if (!already.has(css)) files.add(css);
    for (const i of c.imports ?? []) visit(bundle[i]);
  };
  visit(chunk);
  return [...files];
}

/** El guion del HTML. Mismo criterio que routeKeyForPathname: dirección exacta y, si no, el prefijo más largo. */
export function preloadScript(table: Record<string, string[]>, pages: Record<string, string> = {}): string {
  const files = [...new Set(Object.values(table).flat())];
  const routes = Object.fromEntries(Object.entries(table).map(([r, f]) => [r, f.map((x) => files.indexOf(x))]));
  return `(function(){var F=${JSON.stringify(files)},R=${JSON.stringify(routes)},p=location.pathname.replace(/\\/+$/,"")||"/",k=R[p]?p:"",r;`
    + `if(!k)for(r in R)if(r!=="/"&&p.indexOf(r+"/")===0&&r.length>k.length)k=r;`
    + `(R[k]||[]).forEach(function(i){var l=document.createElement("link"),c=/\\.css$/.test(F[i]);l.rel=c?"preload":"modulepreload";if(c)l.as="style";l.crossOrigin="";l.href="/"+F[i];document.head.appendChild(l)});`
    // El HTML de la web pública se pide ya (queda en la caché del navegador y el marco lo encuentra ahí).
    + `var P=${JSON.stringify(pages)};if(P[p]&&window.fetch)fetch(P[p],{credentials:"same-origin"}).catch(function(){})})();`;
}

export function routePreload(routesFile: string): Plugin {
  return {
    name: "funnyleads-route-preload",
    apply: "build",
    transformIndexHtml: {
      order: "post",
      handler(html, ctx) {
        const bundle = ctx.bundle as unknown as Record<string, Chunk> | undefined;
        if (!bundle) return html;
        const chunks = Object.values(bundle).filter((c) => c.type === "chunk");
        const entry = chunks.find((c) => c.isEntry);
        const already = new Set<string>();
        if (entry) for (const f of filesFor(entry, bundle, new Set())) already.add(f);
        const table: Record<string, string[]> = {};
        for (const [route, page] of Object.entries(readRoutes(readFileSync(routesFile, "utf8")))) {
          const chunk = chunks.find((c) => c.moduleIds?.some((id) => id.replace(/\\/g, "/").endsWith(`/src/${page}.tsx`)));
          if (chunk) table[route] = filesFor(chunk, bundle, already);
        }
        const pages = Object.fromEntries(WEB_PAGES.map((w) => [w.path, webPageSrc(w)]));
        return { html, tags: [{ tag: "script", children: preloadScript(table, pages), injectTo: "head" }] };
      },
    },
  };
}
