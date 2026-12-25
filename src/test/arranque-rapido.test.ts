import { beforeEach, describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { filesFor, preloadScript, readRoutes } from "../../scripts/vite-route-preload";
import { BOOT_SNAPSHOT_TTL_MS, readBootSnapshot, rememberableAccess, saveBootSnapshot } from "@/lib/boot-snapshot";
import { bindCacheUser } from "@/lib/instant-cache";

const chunk = (fileName: string, imports: string[] = [], css: string[] = []) => ({ type: "chunk", fileName, imports, viteMetadata: { importedCss: new Set(css) } });

/** Ejecuta el guion del HTML como si se abriera `path` y devuelve lo que pide. */
function run(path: string, table: Record<string, string[]>, pages: Record<string, string> = {}) {
  const links: { rel: string; href: string }[] = []; const fetched: string[] = [];
  const doc = { createElement: () => ({}), head: { appendChild: (l: any) => links.push({ rel: l.rel, href: l.href }) } };
  const fetch = (u: string) => { fetched.push(u); return Promise.resolve(); };
  new Function("location", "document", "window", "fetch", preloadScript(table, pages))({ pathname: path }, doc, { fetch }, fetch);
  return { links, fetched };
}

describe("precarga de la página que se abre", () => {
  it("saca las direcciones de route-prefetch.ts", () => {
    const r = readRoutes(readFileSync("src/lib/route-prefetch.ts", "utf8"));
    expect(r["/unibox"]).toBe("pages/Unibox");
    expect(r["/"]).toBe("pages/Landing");
  });
  it("sigue las dependencias y no repite lo que ya pide el HTML", () => {
    const b = { "a.js": chunk("a.js", ["b.js", "react.js"], ["a.css"]), "b.js": chunk("b.js", ["a.js"]), "react.js": chunk("react.js") };
    expect(filesFor(b["a.js"], b, new Set(["react.js"])).sort()).toEqual(["a.css", "a.js", "b.js"]);
  });
  it("dirección exacta, con barra final y dentro de una sección; nada en una desconocida", () => {
    const t = { "/": ["l.js"], "/campaigns": ["c.js", "c.css"], "/leads": ["p.js"], "/leads/contactos": ["k.js"] };
    expect(run("/campaigns/123/leads", t).links).toEqual([{ rel: "modulepreload", href: "/c.js" }, { rel: "preload", href: "/c.css" }]);
    expect(run("/leads/contactos/", t).links[0].href).toBe("/k.js");
    expect(run("/", t).links[0].href).toBe("/l.js");
    expect(run("/otra", t).links).toEqual([]);
  });
  it("en la web pública pide también el HTML de la página", () => {
    expect(run("/precios", {}, { "/precios": "/landing/web/precios.html?v=1" }).fetched).toEqual(["/landing/web/precios.html?v=1"]);
    expect(run("/unibox", {}, { "/precios": "x" }).fetched).toEqual([]);
  });
});

describe("lo último que se supo de la cuenta", () => {
  beforeEach(() => { localStorage.clear(); sessionStorage.clear(); bindCacheUser(null); bindCacheUser("u1"); });
  it("guarda perfil y acceso por separado y caduca", () => {
    saveBootSnapshot("u1", { profile: { full_name: "Ana" } }, 1000);
    saveBootSnapshot("u1", { access: { role: "admin", decision: { kind: "staff" } as any, ent: null, entRow: null } }, 2000);
    expect(readBootSnapshot<any>(3000)?.profile.full_name).toBe("Ana");
    expect(readBootSnapshot(3000)?.access?.role).toBe("admin");
    saveBootSnapshot("u1", { access: null }, 3000);
    expect(readBootSnapshot(3000)?.access).toBeUndefined();
    expect(readBootSnapshot(3000 + BOOT_SNAPSHOT_TTL_MS)).toBeNull();
  });
  it("otra persona en el mismo navegador no lo ve", () => {
    saveBootSnapshot("u1", { profile: { full_name: "Ana" } });
    bindCacheUser("u2");
    expect(readBootSnapshot()).toBeNull();
    // Una respuesta de la cuenta anterior que llega tarde tampoco se guarda en la nueva.
    saveBootSnapshot("u1", { profile: { full_name: "Ana" } });
    expect(readBootSnapshot()).toBeNull();
  });
  it("sólo se recuerda una entrada normal, nunca una bloqueada", () => {
    expect(["staff", "free", "subscribed", "trialing"].every((kind) => rememberableAccess({ kind } as any))).toBe(true);
    expect(["expired", "needs_card", "payment_failed", "canceled", "trial_unknown"].some((kind) => rememberableAccess({ kind } as any))).toBe(false);
  });
});
