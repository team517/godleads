import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { DEMO_URL, landingIsPainted, landingTarget } from "@/lib/landing-links";

const sha256 = (buf: Buffer) => createHash("sha256").update(buf).digest("hex");

describe("botones de la landing → aplicación real", () => {
  it("Log in lleva al acceso (y #signup, si existiera, al alta con prueba)", () => {
    expect(landingTarget("#login")).toEqual({ kind: "route", to: "/auth" });
    expect(landingTarget("#signup")).toEqual({ kind: "route", to: "/empezar" });
  });
  it("Start free trial / Start free / Start now llevan al alta; el menú Pricing sigue desplazando la página", () => {
    for (const t of ["Start free trial", "Start free", "Start now →", "  start free trial  "]) {
      expect(landingTarget("#pricing", t)).toEqual({ kind: "route", to: "/empezar" });
    }
    expect(landingTarget("#pricing", "Pricing")).toBeNull();
    expect(landingTarget("#pricing")).toBeNull();
    expect(landingTarget("#pricing", "Compare the plans")).toBeNull();
  });
  it("los Choose de precios (enlaces de pago del diseño) llevan al alta con su plan y periodo", () => {
    expect(landingTarget("https://buy.stripe.com/aFa28kcYmbhy0e55o42ZO0g", "Choose")).toEqual({ kind: "route", to: "/empezar?plan=starter&periodo=month" });
    // Starter nuevo (01-12-2026): 26 €/mes y 264 €/año.
    expect(landingTarget("https://buy.stripe.com/bJeeV68I699q4ul7wc2ZO0N", "Choose")).toEqual({ kind: "route", to: "/empezar?plan=starter&periodo=month" });
    expect(landingTarget("https://buy.stripe.com/8x228kaQegBS7GxdUA2ZO0O", "Choose")).toEqual({ kind: "route", to: "/empezar?plan=starter&periodo=year" });
    expect(landingTarget("https://buy.stripe.com/00w7sE7E299q6Ct17O2ZO0j", "Choose")).toEqual({ kind: "route", to: "/empezar?plan=growth&periodo=year" });
    expect(landingTarget("https://buy.stripe.com/6oU4gs0bAfxObWNg2I2ZO0Z")).toEqual({ kind: "route", to: "/empezar?plan=scale&periodo=year" });
    // La formación de 350 € (pago único) sigue yendo a Stripe.
    expect(landingTarget("https://buy.stripe.com/14AeV64rQgBSbWN03K2ZO0m", "Book your training")).toEqual({ kind: "external", to: "https://buy.stripe.com/14AeV64rQgBSbWN03K2ZO0m" });
  });
  it("Book a demo / See it in action / Talk to sales abren la agenda; Contact, un correo al equipo", () => {
    expect(landingTarget("#demo")).toEqual({ kind: "external", to: DEMO_URL });
    expect(DEMO_URL).toMatch(/^https:\/\/cal\.com\//);
    expect(landingTarget("#contact")).toEqual({ kind: "external", to: "mailto:team@onepulso.online" });
  });
  it("los enlaces del pie (About, Careers, Partners, Docs, API, Status, Privacy, Terms) escriben al equipo con asunto", () => {
    for (const h of ["#about", "#careers", "#partners", "#docs", "#api", "#status", "#privacy", "#terms"]) {
      const t = landingTarget(h);
      expect(t?.kind).toBe("external");
      expect(t?.to).toMatch(/^mailto:team@onepulso\.online\?subject=.+Funnyleads/);
    }
  });
  it("los enlaces absolutos (pago de Stripe, agenda) y los mailto salen del marco tal cual", () => {
    expect(landingTarget("https://buy.stripe.com/otro-enlace")).toEqual({ kind: "external", to: "https://buy.stripe.com/otro-enlace" });
    expect(landingTarget("  https://cal.com/x/15min ")).toEqual({ kind: "external", to: "https://cal.com/x/15min" });
    expect(landingTarget("mailto:hola@x.es")).toEqual({ kind: "external", to: "mailto:hola@x.es" });
  });
  it("las anclas de sección se quedan como en el diseño (desplazan la página)", () => {
    for (const h of ["#pricing", "#faq", "#scale", "#infra", "#deliverability", "#inbox", "#top", "", null, undefined]) {
      expect(landingTarget(h as string)).toBeNull();
    }
  });
});

describe("pantalla de carga de la landing", () => {
  const docFrom = (html: string) => new DOMParser().parseFromString(html, "text/html");
  it("mientras está la miniatura violeta del empaquetado antiguo, NO está lista", () => {
    expect(landingIsPainted(docFrom('<body><div id="__bundler_thumbnail"></div><h1>Turn cold email</h1></body>'))).toBe(false);
    expect(landingIsPainted(docFrom('<body><div id="__bundler_loading">Unpacking…</div></body>'))).toBe(false);
  });
  it("la página .dc.html con su plantilla sin montar (x-dc sin #dc-root) tampoco", () => {
    expect(landingIsPainted(docFrom("<body><x-dc><h1>Turn cold email into booked revenue</h1></x-dc></body>"))).toBe(false);
    expect(landingIsPainted(docFrom("<body><h1>  </h1></body>"))).toBe(false);
    expect(landingIsPainted(null)).toBe(false);
  });
  it("montada (#dc-root) y con el titular pintado, lista — aunque conserve la miniatura oculta del editor", () => {
    expect(landingIsPainted(docFrom('<body><div id="dc-root"><header></header><h1>Turn cold email into booked revenue</h1></div></body>'))).toBe(true);
    expect(landingIsPainted(docFrom('<body><div id="dc-root"><svg id="__bundler_thumbnail"></svg><h1>Turn cold email into booked revenue</h1></div></body>'))).toBe(true);
    expect(landingIsPainted(docFrom('<body><div id="dc-root"><h1> </h1></div></body>'))).toBe(false);
    expect(landingIsPainted(docFrom("<body><header></header><h1>Turn cold email into booked revenue</h1></body>"))).toBe(true);
  });
});

describe("la landing de Funnyleads (landing-src/funnyleads)", () => {
  // El diseño de Claude Design se sirve tal cual: página + imágenes + vídeo. Desde el 01-12-2026 llega
  // como un único .html autocontenido; al importarlo (build-landing.mjs --funnyleads) cada recurso
  // incrustado pasa a assets/media/<huella>. Cada archivo lleva su huella; los grandes van en trozos.
  const base = "landing-src/funnyleads";
  const manifest = JSON.parse(readFileSync(`${base}/manifest.json`, "utf-8"));
  const fileOf = (f: { path: string; parts?: number }) => f.parts
    ? Buffer.concat(Array.from({ length: f.parts }, (_, i) => readFileSync(`${base}/${f.path}.part-${String(i).padStart(2, "0")}`)))
    : readFileSync(`${base}/${f.path}`);

  it("todos los archivos del manifiesto existen y coinciden en tamaño y huella", () => {
    expect(manifest.files.length).toBe(63); // 01-12-2026: página + 56 imágenes + vídeo; 03-12-2026: +7 respuestas reales; 17-12-2026: −2 (logo OP y WhatsApp)
    for (const f of manifest.files) {
      const buf = fileOf(f);
      expect(buf.length, f.path).toBe(f.size);
      expect(sha256(buf), f.path).toBe(f.sha256);
    }
  });
  it("la página es el diseño de Funnyleads, sin recursos grandes incrustados y con sus rutas en relativo", () => {
    const html = fileOf(manifest.files.find((f: any) => f.path === "index.html")).toString("utf-8");
    expect(html).toContain("Turn cold email into booked revenue");
    expect(html).not.toMatch(/data:(image|video)\/[a-z0-9.+-]+;base64,[A-Za-z0-9+/=]{2000}/);
    expect(html).toMatch(/src="assets\/media\/[0-9a-f]{16}\.mp4"/);
    // 17-12-2026: sin planes de suscripción (ni sus enlaces de pago); en su sitio, el formulario.
    expect(html).not.toContain("https://buy.stripe.com/bJeeV68I699q4ul7wc2ZO0N");
    expect(html).toContain("data-fl-request");
    // Todo recurso que la página referencia está en el manifiesto.
    const refs = new Set([...html.matchAll(/["'(](?:\.\/)?(assets\/[^"')\s]+)/g)].map((m) => m[1]));
    const paths = new Set(manifest.files.map((f: any) => f.path));
    for (const r of refs) expect(paths.has(r), r).toBe(true);
    // Botones del diseño que la aplicación traduce.
    for (const h of ["#login", "#demo", "#contact", "#privacy", "#terms"]) expect(html).toContain(`href="${h}"`);
  });
  it("lo que pasa de 1,4 MB (el vídeo y la imagen grande) va en trozos de 1,4 MB como mucho", () => {
    const big = manifest.files.filter((f: any) => f.parts);
    expect(big.length).toBe(2);
    expect(big.some((f: any) => f.path.endsWith(".mp4"))).toBe(true);
    for (const f of readdirSync(`${base}/assets/media`)) {
      if (/\.part-\d+$/.test(f)) expect(readFileSync(`${base}/assets/media/${f}`).length).toBeLessThanOrEqual(1_400_000);
    }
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
});
