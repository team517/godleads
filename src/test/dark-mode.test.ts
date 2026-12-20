import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import postcss from "postcss";
import autoDark, { translateValue } from "../../postcss-auto-dark.js";
import { buildCss, convertSource } from "../../scripts/dark-colors.mjs";

const ROOT = path.resolve(__dirname, "../..");
const run = (css: string) => postcss([autoDark()]).process(css, { from: undefined }).css;

describe("modo noche automático de las hojas de diseño", () => {
  it("sólo actúa en hojas marcadas con @auto-dark", () => {
    const css = ".a { background: #FFFFFF; color: #18181B; }";
    expect(run(css)).toBe(css);
    expect(run(`/* @auto-dark */\n${css}`)).toContain(".dark .a { background: #161B2A; color: #EFF1F5; }");
  });

  it("el modo día no cambia: la regla original queda igual", () => {
    const out = run("/* @auto-dark */\n.a { background: #F4F4F8; border: 1px solid #E4E4E7; color: #71717A; }");
    expect(out).toContain(".a { background: #F4F4F8; border: 1px solid #E4E4E7; color: #71717A; }");
  });

  it("un botón negro con texto blanco pasa a botón claro con texto oscuro", () => {
    const out = run("/* @auto-dark */\n.b { color: #FFFFFF; background: #18181B; }");
    expect(out).toMatch(/\.dark \.b \{[^}]*background: #E9ECF1[^}]*color: #161B2A/);
  });

  it("respeta lo escrito a mano en .dark y lo que se manda ignorar", () => {
    const out = run("/* @auto-dark ignore=\\.ev- */\n.a { color: #18181B; }\n.dark .a { color: red; }\n.ev-x { color: #18181B; }");
    expect(out.match(/\.dark \.a/g)).toHaveLength(1);
    expect(out).not.toContain(".dark .ev-x");
  });

  it("traduce cada color según su uso", () => {
    expect(translateValue("color", "#1D33FD")).toBe("#7B87F7"); // azul de marca, legible de noche
    expect(translateValue("background", "#E7F6EE")).toBe("#284335"); // tinte verde → verde oscuro
    expect(translateValue("color", "#FFFFFF")).toBeNull(); // texto blanco sobre botón de color
    expect(translateValue("background", "#1D33FD")).toBeNull(); // relleno de marca: se queda
    expect(translateValue("background", "rgba(0,0,0,.5)")).toBeNull(); // fondo de un modal: sigue oscuro
    expect(translateValue("background", "linear-gradient(90deg,#03E4FF,#1D33FD,#6A1BFD,#D001FB)")).toBeNull();
  });
});

describe("colores escritos en los componentes", () => {
  it("convierte estilos y clases sin tocar el valor de día", () => {
    const src = `<div style={{ color: "#71717A", background: on ? "#F1EEFF" : "#FFFFFF" }} className="bg-[#F1EEFF] text-gray-900 dark:text-white" />`;
    const out = convertSource(src);
    expect(out).toContain(`color: "var(--dk-f-71717a)"`);
    expect(out).toContain(`"var(--dk-b-f1eeff)" : "var(--dk-b-ffffff)"`);
    expect(out).toMatch(/bg-\[#F1EEFF\] dark:bg-\[#[0-9A-F]{6}\]/);
    expect(out).not.toMatch(/text-gray-900 dark:text-\[/); // ya tenía su dark:
  });

  it("deja en paz los fondos de modal y las bolitas de los interruptores", () => {
    expect(convertSource(`<i className="fixed inset-0 bg-black/80" />`)).toBe(`<i className="fixed inset-0 bg-black/80" />`);
    expect(convertSource(`<i className="h-4 w-4 rounded-full bg-white" />`)).toBe(`<i className="h-4 w-4 rounded-full bg-white" />`);
  });

  it("src/styles/dark-inline.css está al día (si falla: node scripts/dark-colors.mjs)", () => {
    expect(fs.readFileSync(path.join(ROOT, "src/styles/dark-inline.css"), "utf8")).toBe(buildCss());
  });
});
