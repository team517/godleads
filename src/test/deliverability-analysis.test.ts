import { describe, expect, it } from "vitest";
import { addGreeting, analyzeCopy, findSpamWords, keepFirstLink, swapWord } from "@/components/entregabilidad/analysis";

const LONG = "Hola {{first_name}}, he visto que {{company_name}} está contratando comerciales y ayudamos a equipos como el vuestro a conseguir reuniones con decisores sin ampliar plantilla. ¿Te encaja una llamada corta el jueves?";

describe("Análisis en vivo (reglas del diseño)", () => {
  it("un copy limpio y personalizado saca 100", () => {
    const a = analyzeCopy("Una idea para {{company_name}}", LONG);
    expect(a.score).toBe(100);
    expect(a.level).toBe("good");
  });

  it("resta 8 por palabra de spam, 4 sin nombre, 5 por asunto con «!» y 10 sin asunto", () => {
    expect(analyzeCopy("Hola", LONG.replace("conseguir reuniones", "conseguir reuniones gratis")).score).toBe(92);
    expect(analyzeCopy("Hola", LONG.replace("{{first_name}}", "Laura")).score).toBe(96);
    expect(analyzeCopy("¡Hola!", LONG).score).toBe(95);
    expect(analyzeCopy("", LONG).score).toBe(90);
  });

  it("enlaces: −6 por cada uno a partir del segundo; corto: −6; vacío: 0", () => {
    const links = `${LONG} https://a.es https://b.es www.c.es`;
    expect(analyzeCopy("Hola", links).score).toBe(88);
    expect(analyzeCopy("Hola", "Hola {{first_name}}, ¿hablamos?").score).toBe(94);
    expect(analyzeCopy("Hola", "  ").level).toBe("empty");
  });

  it("tramos: 85+ excelente, 65+ mejorable, menos riesgo", () => {
    const bad = `${LONG} gratis oferta urgente dinero garantizado`;
    expect(analyzeCopy("Hola", bad).level).toBe("bad");
    expect(analyzeCopy("Hola", `${LONG} gratis oferta`).level).toBe("fair");
  });

  it("detecta palabras con límite de palabra y las cambia respetando mayúsculas", () => {
    expect(findSpamWords("Ofertas para ti, 100 % gratis").map(([w]) => w)).toEqual(["gratis", "oferta", "100%"]);
    expect(findSpamWords("La desoferta y el engratisado")).toEqual([]);
    expect(swapWord("Gratis y gratis", "gratis", "sin coste")).toBe("Sin coste y sin coste");
    expect(swapWord("Tenemos ofertas", "oferta", "propuesta")).toBe("Tenemos propuestas");
  });

  it("arreglos: saludo con nombre y un solo enlace", () => {
    expect(addGreeting("Hola Laura,\n\nTexto")).toBe("Hola {{first_name}},\n\nTexto");
    expect(addGreeting("Texto")).toBe("Hola {{first_name}},\n\nTexto");
    expect(keepFirstLink("Mira https://a.es y https://b.es ya")).toBe("Mira https://a.es y ya");
  });
});
