import { describe, expect, it } from "vitest";
import { contactFields, fillReplyVars, hasReplyVars, varPreview } from "@/lib/reply-variables";

describe("Variables en las plantillas de la Unibox", () => {
  const lead = { first_name: "Marta", last_name: "Gil", company_name: "Nexora", title: "CEO", city: "Valencia" };

  it("rellena nombre, empresa y cargo con los datos del lead", () => {
    const f = contactFields(lead, "marta@nexora.test", "Marta Gil");
    expect(fillReplyVars("Hola {{first_name}}, ¿hablamos de {{company_name}}? Como {{title}} te interesará.", f))
      .toBe("Hola Marta, ¿hablamos de Nexora? Como CEO te interesará.");
  });

  it("acepta los sinónimos de las listas (organization_name, nombre…)", () => {
    const f = contactFields({ nombre: "Pau", organization_name: "Kubbo" }, "pau@kubbo.test");
    expect(fillReplyVars("Hola {{first_name}} de {{company_name}}", f)).toBe("Hola Pau de Kubbo");
  });

  it("sin lead en ninguna lista usa el nombre del remitente", () => {
    const f = contactFields(null, "laura@ejemplo.test", "Laura Sanz");
    expect(fillReplyVars("Hola {{first_name}} {{last_name}}", f)).toBe("Hola Laura Sanz");
    expect(contactFields(null, "x@y.test", "Sanz, Laura").first_name).toBe("Laura");
  });

  it("un dato que falta no deja la variable ni huecos raros", () => {
    const f = contactFields(null, "info@ejemplo.test", null);
    const out = fillReplyVars("Hola {{first_name}}, gracias por responder.", f);
    expect(out).toBe("Hola, gracias por responder.");
    expect(out).not.toContain("{{");
  });

  it("sin variables el texto no cambia", () => {
    expect(hasReplyVars("Gracias, te escribo mañana.")).toBe(false);
    expect(fillReplyVars("Gracias, te escribo mañana.", {})).toBe("Gracias, te escribo mañana.");
  });

  it("la vista previa de un dato vacío no enseña el respaldo como si fuera suyo", () => {
    const f = contactFields(lead, "marta@nexora.test");
    expect(varPreview("company_name", f)).toBe("Nexora");
    expect(varPreview("website", f)).toBe("");
  });
});
