import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { DEMO_URL } from "@/lib/landing-links";
import { cuerpoSolicitudWeb, isWebPath, mensajeWeb, webPageFor, webPageSrc, WEB_PAGES } from "@/lib/web-site";

const sha256 = (buf: Buffer) => createHash("sha256").update(buf).digest("hex");
const PAGES = ["index", "buscar-leads", "agentes-ia", "campanas", "precios", "formacion", "partners", "cuentas-de-correo", "funny-ia", "funny-verified", "crm", "guia-propuestas", "guia-maquina", "guia-vida"];
const read = (p: string) => readFileSync(`landing-src/web/${p}`, "utf-8");

describe("web pública (diseño «Funnyleads rebranding», landing-src/web)", () => {
  const manifest = JSON.parse(read("manifest.json")) as { files: { path: string; size: number; sha256: string; parts?: number }[] };

  it("todos los archivos del manifiesto existen y coinciden en tamaño y huella", () => {
    for (const f of manifest.files) {
      const buf = f.parts
        ? Buffer.concat(Array.from({ length: f.parts }, (_, i) => readFileSync(`landing-src/web/${f.path}.part-${String(i).padStart(2, "0")}`)))
        : readFileSync(`landing-src/web/${f.path}`);
      expect(buf.length, f.path).toBe(f.size);
      expect(sha256(buf), f.path).toBe(f.sha256);
    }
  });

  it("lo que pasa de 1,4 MB (el vídeo) va en trozos", () => {
    for (const f of manifest.files) if (f.size > 1_400_000) expect(f.parts, f.path).toBeGreaterThan(1);
  });

  it("cada página carga web.js antes del motor y todos sus recursos están en el manifiesto", () => {
    const paths = new Set(manifest.files.map((f) => f.path));
    for (const p of PAGES) {
      const html = read(`${p}.html`);
      expect(html.indexOf('<script src="web.js"></script>'), p).toBeGreaterThan(0);
      expect(html.indexOf('<script src="web.js"></script>'), p).toBeLessThan(html.indexOf('<script src="funny-runtime.js"></script>'));
      for (const m of html.matchAll(/(?:src|href|poster)="(assets\/[^"]+)"|'(assets\/[^']+)'/g)) expect(paths.has(m[1] ?? m[2]), `${p}: ${m[1] ?? m[2]}`).toBe(true);
    }
  });

  it("no quedan enlaces a las páginas de maqueta: llevan a las rutas reales", () => {
    for (const p of PAGES) {
      const html = read(`${p}.html`);
      expect(html, p).not.toMatch(/href="(Landing\w*|Login|Menu\w+)\.html"/);
      expect(html, p).toMatch(/href="\/auth"/);
      // 18-12-2026: sin prueba de 14 días; el alta por cuenta propia no se anuncia: todo va a la propuesta.
      expect(html, p).not.toContain('href="/empezar"');
      expect(html, p).not.toMatch(/14 días gratis|Empieza gratis|Prueba Funnyleads 14/);
      expect(html, p).toMatch(/href="\/precios#propuesta"[^>]*>Pide tu propuesta</);
      expect(html, p).toContain('data-fl-menu="soluciones"');
      expect(html, p).toContain('data-fl-menu="agentes"');
    }
    expect(read("index.html")).toContain(`href="${DEMO_URL}"`);
  });

  it("los menús desplegables del diseño van dentro de web.js con sus enlaces reales", () => {
    const js = read("web.js");
    expect(js).toContain("Desarrollo de negocio");
    expect(js).toContain("Ver todos los agentes");
    expect(js).not.toMatch(/MenuSoluciones|LandingAgentes\.html/);
    // 18-12-2026: Soluciones → Cuentas de correo y Agentes IA → Funny tienen su página.
    expect(js).toContain('href=\\"/cuentas-de-correo\\"');
    expect(js).toContain('href=\\"/funny-ia\\"');
    expect(js).toContain("['/cuentas-de-correo', 'Cuentas de correo']");
    // 29-12-2026: Soluciones → Funny Verified, también en el menú del móvil.
    expect(js).toContain('href=\\"/funny-verified\\"');
    expect(js).toContain("['/funny-verified', 'Funny Verified']");
  });

  it("Cuentas de correo: «Pedir presupuesto» lleva el pedido al formulario de propuesta y la pregunta va al chat", () => {
    const js = read("web.js");
    expect(js).toContain("pedirPresupuesto()");
    expect(js).toContain("a.go('/precios#propuesta')");
    expect(js).toContain("rellenarPedido();");
    expect(js).toContain("a.openChat(q ||");
    const html = read("cuentas-de-correo.html");
    expect(html).toContain('id="calc"');
    expect(html).toContain("Pedir presupuesto");
    expect(html).toContain('class="cu-ask"');
    expect(html).toMatch(/href="#calc"[^>]*>Pide presupuesto</);
    expect(read("funny-ia.html")).not.toContain("Crear cuenta");
    expect(read("agentes-ia.html")).toMatch(/href="\/funny-ia"/);
  });
});

describe("Funny Verified (29-12-2026)", () => {
  it("la película se dibuja en directo, en cada idioma la suya, y sus botones existen", () => {
    expect(read("funny-verified.html")).toMatch(/\(en \? 'en-' : ''\) \+ 'verified-video\.html\?v=[0-9a-f]{10}'/);
    const film = read("verified-video.html"), demo = read("verified-demo.html");
    expect(film).toMatch(/'verified-demo\.html\?v=[0-9a-f]{10}'/);
    for (const b of ["ver", "baja"]) { expect(film).toContain(`[data-film="${b}"]`); expect(demo).toContain(`<button data-film="${b}"`); }
    for (const f of [film, demo]) expect(f).toContain('content="noindex"');
  });
  it("no nombra al proveedor en ningún sitio que vea la gente", () => {
    for (const f of ["funny-verified.html", "verified-video.html", "verified-demo.html", "web.js"]) expect(read(f), f).not.toMatch(/million/i);
  });
});

describe("Formación (21-12-2026): menú desplegable y las tres guías", () => {
  it("«Formación ⌄» abre su menú en todas las páginas, con las portadas y los enlaces reales", () => {
    for (const p of PAGES) {
      const header = read(`${p}.html`).match(/<header[\s\S]*?<\/header>/)?.[0] ?? "";
      expect(header, p).toMatch(/<a href="\/formacion"[^>]*data-fl-menu="formacion"[^>]*>Formación ⌄<\/a>/);
      expect(header.match(/href="\/formacion"/g)?.length, p).toBe(1);
    }
    const js = read("web.js");
    expect(js).toContain('"formacion": ');
    for (const path of ["/formacion/propuestas-5m", "/formacion/maquina-de-ventas", "/formacion/mejora-tu-vida"]) expect(js).toContain(`href=\\"${path}\\"`);
    expect(js).toContain(".fl-menu .bk-cv{");
    expect(js).not.toMatch(/Libro\w+\.dc|MenuFormacion/);
  });
  it("la página de Formación lleva a cada guía; la de 5M€ es gratis y las otras, solo para clientes", () => {
    const html = read("formacion.html");
    expect(html).toMatch(/href="\/formacion\/propuestas-5m"[^>]*>Descargar gratis/);
    expect(html).toMatch(/href="\/formacion\/maquina-de-ventas"[^>]*>Ver la guía/);
    expect(html).toMatch(/href="\/formacion\/mejora-tu-vida"[^>]*>Ver la guía/);
    expect(html.match(/Solo clientes/g)?.length).toBe(2);
  });
  it("la guía de 5M€ se descarga en PDF (y el PDF y sus páginas de muestra están en public/guias)", () => {
    const html = read("guia-propuestas.html");
    expect(html).toMatch(/<a href="\/guias\/Propuestas-de-5M-Xavi\.pdf" download="Propuestas-de-5M-Xavi\.pdf"[^>]*>[\s\S]*?Descargar PDF<\/a>/);
    expect(read("web.js")).toContain("if (a.hasAttribute('download')) { closeMenu(); return; }");
    for (const m of html.matchAll(/(?:src|href)="\/(guias\/[^"]+)"/g)) expect(existsSync(`public/${m[1]}`), m[1]).toBe(true);
    expect(readFileSync("public/guias/Propuestas-de-5M-Xavi.pdf").subarray(0, 5).toString()).toBe("%PDF-");
    for (const p of ["guia-maquina", "guia-vida"]) {
      const g = read(`${p}.html`);
      expect(g, p).toContain("Solo clientes");
      expect(g, p).toMatch(/<a href="\/auth"[^>]*class="bp-cta[^"]*"[^>]*>[\s\S]*?Entrar para leerla<\/a>/);
      expect(g, p).not.toContain("/guias/");
    }
  });
  it("cada guía tiene su dirección", () => {
    expect(webPageFor("/formacion/propuestas-5m")?.file).toBe("guia-propuestas.html");
    expect(webPageFor("/formacion/maquina-de-ventas/")?.file).toBe("guia-maquina.html");
    expect(webPageFor("/formacion/mejora-tu-vida")?.file).toBe("guia-vida.html");
  });
});

describe("rutas de la web", () => {
  it("cada dirección enseña su página; las del portal no son de la web", () => {
    expect(webPageFor("/")?.file).toBe("index.html");
    expect(webPageFor("/precios/")?.file).toBe("precios.html");
    expect(webPageFor("/programa-partners?x=1")?.file).toBe("partners.html");
    expect(isWebPath("/campaigns")).toBe(false);
    expect(isWebPath("/partners")).toBe(false);
    expect(WEB_PAGES.map((w) => w.file).sort()).toEqual(PAGES.map((p) => `${p}.html`).sort());
  });
  it("la dirección del marco lleva la versión (cambia al cambiar la página o web.js)", () => {
    expect(webPageSrc(WEB_PAGES[0])).toMatch(/^\/landing\/web\/index\.html\?v=[0-9a-f]{12}$/);
  });
});

describe("formularios de la web → equipo", () => {
  it("Pide tu propuesta llega con empresa, web, equipo, lo que necesita y el objetivo", () => {
    const body = cuerpoSolicitudWeb({ page: "precios", name: " Ana Pérez ", email: "ana@example.com", company: "Demo SL", web: "demo.com", select: "2–5", chips: ["Buscar leads", "Agentes IA"], message: "10 reuniones al mes" }, "v-1");
    expect(body).toMatchObject({ action: "create_request", visitor_id: "v-1", name: "Ana Pérez", email: "ana@example.com", company: "Demo SL", topic: "Web · Pide tu propuesta" });
    expect(body.message).toBe("Empresa: Demo SL\nWeb: demo.com\nTamaño del equipo comercial: 2–5\nQué necesita: Buscar leads, Agentes IA\n\n10 reuniones al mes");
  });
  it("partners lleva el programa y a cuántas empresas llega", () => {
    expect(mensajeWeb({ page: "partners", name: "Ana", email: "a@example.com", chips: ["Agencias partner"], select: "Menos de 10" }))
      .toBe("Programa: Agencias partner\nEmpresas a las que llega: Menos de 10");
  });
});

describe("la landing anterior de OnePulso (landing-src/*.part-NN) sigue montándose igual", () => {
  const parts = readdirSync("landing-src").filter((f) => /\.part-\d+$/.test(f)).sort();
  const whole = Buffer.concat(parts.map((f) => readFileSync(`landing-src/${f}`)));
  const manifest = JSON.parse(readFileSync("landing-src/manifest.json", "utf-8"));
  it("los trozos unidos son el archivo original: mismo tamaño y misma huella", () => {
    expect(whole.length).toBe(manifest.size);
    expect(sha256(whole)).toBe(manifest.sha256);
    expect(manifest.sha256).toBe("160f25feb35b64fa7df5afee2e6e3071fe8b65fa18d5881ba0bb6324e74a8b2d");
  });

  it("página del CRM (20-12-2026): en el menú de todas, con su vídeo empaquetado y sin {{…}} que el motor se coma", () => {
    for (const p of PAGES) expect(read(`${p}.html`), p).toMatch(/<a href="\/crm-ventas"[^>]*>CRM<\/a>/);
    expect(read("web.js")).toContain("['/crm-ventas', 'CRM']");
    // «Entrar» y «Pide tu propuesta» en la misma fila que el menú en ordenador.
    expect(read("web.js")).toMatch(/@media \(min-width:820px\)\{'\s*\+\s*'header\{flex-wrap:nowrap!important\}'/);
    const html = read("crm.html");
    expect(html).toMatch(/<a href="\/crm-ventas" style="background: #EEF0FF[^"]*" target="_top">CRM<\/a>/);
    expect(html.indexOf('<script src="funny-runtime.js"></script>')).toBeLessThan(html.indexOf('<script src="crm-video.js"></script>'));
    expect(html).toContain('<link rel="stylesheet" href="crm-video.css">');
    // CRM una sola vez en el menú, y marcado (antes salía dos veces).
    expect(html.match(/<header[\s\S]*?<\/header>/)?.[0].match(/href="\/crm-ventas"/g)?.length).toBe(1);
    // 3 vídeos (como el de la portada, en el marco de cristal) y 3 fotos fijas del CRM, alternados.
    expect(html).toMatch(/data-crm-video="hero" data-clip="full"/);
    const slots = [...html.matchAll(/data-crm-video="([a-z]+)" data-clip="([a-z]+)"( data-photo="\d+")?/g)].map((m) => `${m[2]}${m[3] ? ":foto" : ""}`);
    expect(slots).toEqual(["full", "subelos", "organizalos:foto", "seguimiento", "campana:foto", "cierra:foto"]);
    expect(html.match(/class="fdemo-frame"/g)?.length).toBe(3);
    expect(html.match(/class="fphoto"/g)?.length).toBe(3);
    // El vídeo de «Súbelos» es otro: de Unibox al CRM, no un trozo del grande.
    expect(html).toMatch(/data-crm-video="subelos"[^>]*data-film="unibox"/);
    expect(html).not.toMatch(/data-crm-video="foto-/);
    // Lo único entre {{ }} son los valores del motor (chatOpen / chatClosed / toggleChat).
    for (const m of html.matchAll(/\{\{\s*([^}]*?)\s*\}\}/g)) expect(["chatOpen", "chatClosed", "toggleChat", "false", "true"], m[0]).toContain(m[1]);
    expect(webPageFor("/crm-ventas")?.file).toBe("crm.html");
    expect(webPageFor("/crm")).toBeNull();
  });
});
