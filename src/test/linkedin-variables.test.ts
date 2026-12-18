import { describe, expect, it } from "vitest";
import { toStore } from "@/components/linkedin/variables";

describe("toStore (variables de LinkedIn: {Nombre} → {{first_name}})", () => {
  it("convierte las etiquetas conocidas y deja el resto", () => {
    expect(toStore("Hola {Nombre}, ¿qué tal en {Empresa}?")).toBe("Hola {{first_name}}, ¿qué tal en {{company_name}}?");
    expect(toStore("Hola { nombre }")).toBe("Hola {{first_name}}");
    expect(toStore("Precio {desconocida}")).toBe("Precio {desconocida}");
  });
  it("no toca lo que ya está guardado con llaves dobles", () => {
    expect(toStore("Hola {{first_name}} y {Apellido}")).toBe("Hola {{first_name}} y {{last_name}}");
    expect(toStore("{{Nombre}}")).toBe("{{Nombre}}");
    expect(toStore("")).toBe("");
  });
});
