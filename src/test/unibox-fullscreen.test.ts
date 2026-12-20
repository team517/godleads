import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

// Unibox a pantalla completa (21-12-2026): la lista no puede desplazarse de lado (cortaba el
// logo y el nombre) y la página ocupa el alto exacto de la ventana.
const unibox = readFileSync("src/pages/Unibox.tsx", "utf8");
const layout = readFileSync("src/components/layout/AppLayout.tsx", "utf8");

describe("Unibox a pantalla completa", () => {
  it("la lista de respuestas no es más ancha que su columna", () => {
    const i = unibox.indexOf("{visibleRows.map((msg) => {");
    const scroll = unibox.slice(unibox.lastIndexOf("<ScrollArea", i), i);
    expect(scroll).toContain("[&_[data-radix-scroll-area-viewport]>div]:!block");
    expect(scroll).toContain("!overflow-x-hidden");
  });
  it("en escritorio el Unibox tiene márgenes mínimos y llena el alto de la ventana", () => {
    expect(layout).toContain('section === "unibox" ? "p-3"');
    expect(unibox).toContain("md:h-[calc(100dvh-var(--topbar-h)-24px)]");
  });
});
