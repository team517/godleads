import { describe, expect, it } from "vitest";
import { FLOW_TEMPLATES, parseLeadsText } from "@/lib/linkedin";
import { parseWaLeadsText, WA_FLOW_TEMPLATES } from "@/lib/whatsapp";
import { sequenceProblem } from "../../supabase/functions/_shared/linkedin";
import {
  classifyWaError, formatPhone, looksMobile, newChatsLeftToday, normalizePhone, phoneFromWaId, waSequenceProblem, waUserId,
} from "../../supabase/functions/_shared/whatsapp";

describe("normalizePhone", () => {
  it("España sin prefijo, con +34, 0034 y con espacios o guiones", () => {
    expect(normalizePhone("600 11 22 33")).toBe("34600112233");
    expect(normalizePhone("+34 600-11-22-33")).toBe("34600112233");
    expect(normalizePhone("0034600112233")).toBe("34600112233");
    expect(normalizePhone("(+34) 711 22 33 44")).toBe("34711223344");
    expect(normalizePhone(34600112233)).toBe("34600112233");
  });
  it("otros países con prefijo", () => {
    expect(normalizePhone("+33 6 12 34 56 78")).toBe("33612345678");
    expect(normalizePhone("+1 (415) 555-2671")).toBe("14155552671");
  });
  it("varios números en la celda: el primero", () => {
    expect(normalizePhone("600112233 / 911223344")).toBe("34600112233");
  });
  it("descarta lo que no es un número", () => {
    for (const v of ["", null, undefined, "sin teléfono", "123", "+34 060 11 22 33", "34012345678"]) expect(normalizePhone(v as string)).toBeNull();
  });
});

describe("móviles y formato", () => {
  it("en España solo 6xx y 7xx son móviles", () => {
    expect(looksMobile("34600112233")).toBe(true);
    expect(looksMobile("34711223344")).toBe(true);
    expect(looksMobile("34911223344")).toBe(false);
    expect(looksMobile("33612345678")).toBe(true);
  });
  it("ids de WhatsApp", () => {
    expect(waUserId("34600112233")).toBe("34600112233@s.whatsapp.net");
    expect(phoneFromWaId("34600112233@s.whatsapp.net")).toBe("34600112233");
    expect(phoneFromWaId("123456789012345@lid")).toBeNull();
  });
  it("formato para enseñar", () => {
    expect(formatPhone("34600112233")).toBe("+34 600 11 22 33");
    expect(formatPhone("33612345678")).toBe("+33612345678");
  });
});

describe("anti-bloqueo", () => {
  it("rampa: 10 la primera semana, 15 la segunda, luego lo de la cuenta", () => {
    expect(newChatsLeftToday({ daily: 20, sentToday: 0, daysSinceFirst: null })).toBe(10);
    expect(newChatsLeftToday({ daily: 20, sentToday: 4, daysSinceFirst: 3 })).toBe(6);
    expect(newChatsLeftToday({ daily: 20, sentToday: 0, daysSinceFirst: 9 })).toBe(15);
    expect(newChatsLeftToday({ daily: 20, sentToday: 5, daysSinceFirst: 30 })).toBe(15);
    expect(newChatsLeftToday({ daily: 100, sentToday: 0, daysSinceFirst: 30 })).toBe(40);
    expect(newChatsLeftToday({ daily: 8, sentToday: 9, daysSinceFirst: 30 })).toBe(0);
  });
  it("errores de Unipile al escribir", () => {
    expect(classifyWaError(404, "provider/resource_not_found", "")).toBe("no_whatsapp");
    expect(classifyWaError(429, null, "Too many requests")).toBe("rate");
    expect(classifyWaError(401, null, "")).toBe("auth");
    expect(classifyWaError(400, "provider/account_restricted", "account banned for spam")).toBe("banned");
    expect(classifyWaError(500, null, "boom")).toBe("retry");
  });
});

describe("secuencias de WhatsApp", () => {
  it("todos los flujos predeterminados son válidos", () => {
    for (const t of WA_FLOW_TEMPLATES) {
      expect(waSequenceProblem(t.steps as never), t.id).toBeNull();
      t.steps.forEach((s, i) => expect(s.step_order).toBe(i));
      expect(t.steps.every((s) => s.kind === "whatsapp" || s.kind === "email")).toBe(true);
    }
    expect(new Set(WA_FLOW_TEMPLATES.map((t) => t.id)).size).toBe(WA_FLOW_TEMPLATES.length);
  });
  it("reglas", () => {
    expect(waSequenceProblem([])).toMatch(/al menos un paso/);
    expect(waSequenceProblem([{ kind: "whatsapp", body: " ", delay_days: 0 }])).toMatch(/vacío/);
    expect(waSequenceProblem([{ kind: "email", body: "Hola", delay_days: 0, subject: "A" }])).toMatch(/al menos un WhatsApp/);
    expect(waSequenceProblem([{ kind: "email", body: "Hola", delay_days: 0, subject: "" }, { kind: "whatsapp", body: "x", delay_days: 1 }])).toMatch(/primer correo/);
    expect(waSequenceProblem([{ kind: "whatsapp", body: "Hola", delay_days: 0 }, { kind: "email", body: "x", delay_days: 2, subject: "S" }, { kind: "email", body: "y", delay_days: 3, subject: "" }])).toBeNull();
  });
});

describe("LinkedIn + correo + WhatsApp", () => {
  it("el flujo omnicanal es válido y acaba en WhatsApp tras el correo", () => {
    const t = FLOW_TEMPLATES.find((f) => f.id === "omnicanal")!;
    expect(sequenceProblem(t.steps)).toBeNull();
    const kinds = t.steps.map((s) => s.kind);
    expect(kinds.indexOf("email")).toBeLessThan(kinds.indexOf("whatsapp"));
    expect(kinds[kinds.length - 1]).toBe("whatsapp");
  });
  it("un WhatsApp vacío no vale", () => {
    expect(sequenceProblem([{ kind: "whatsapp", body: "", delay_days: 0 }])).toMatch(/WhatsApp vacío/);
  });
  it("el CSV de LinkedIn también coge el móvil", () => {
    const csv = ["first_name,linkedin_url,mobile_phone,email", "Ana,https://www.linkedin.com/in/ana-x,+34 600 11 22 33,ana@x.test"].join("\n");
    const r = parseLeadsText(csv);
    expect(r.columns.phone).toBe("mobile_phone");
    expect(r.rows[0].phone).toBe("+34 600 11 22 33");
  });
});

describe("parseWaLeadsText", () => {
  it("CSV con cabecera: prefiere el móvil a la centralita de la empresa", () => {
    const csv = [
      "first_name,last_name,company,company_phone,mobile_phone,email",
      "Laura,Martín,Acme,+34 911 22 33 44,+34 600 11 22 33,laura@acme.test",
      "Pedro,Gil,Beta,+34 912 00 00 00,,pedro@beta.test",
    ].join("\n");
    const r = parseWaLeadsText(csv);
    expect(r.columns.phone).toBe("mobile_phone");
    expect(r.rows[0]).toMatchObject({ phone: "+34 600 11 22 33", first_name: "Laura", company_name: "Acme", email: "laura@acme.test" });
    // Sin móvil: se prueba con otra columna de teléfono (la de la empresa) y luego el servidor descarta fijos.
    expect(r.rows[1].phone).toBe("+34 912 00 00 00");
  });
  it("cabeceras en español", () => {
    const r = parseWaLeadsText("Nombre;Empresa;Teléfono\nAna;Gamma;611223344");
    expect(r.columns).toMatchObject({ first_name: "Nombre", company_name: "Empresa", phone: "Teléfono" });
    expect(r.rows[0].phone).toBe("611223344");
  });
  it("sin cabecera: número y nombre por línea", () => {
    const r = parseWaLeadsText("+34 600 11 22 33, Laura Martín\n611223344\nhola");
    expect(r.withHeader).toBe(false);
    expect(r.rows).toHaveLength(2);
    expect(r.rows[0]).toMatchObject({ phone: "+34 600 11 22 33", full_name: "Laura Martín" });
    expect(r.skipped).toBe(1);
  });
});

describe("espera tras conectar el WhatsApp", () => {
  it("24 h sin escribir después de conectar", async () => {
    const { waWarmupUntil } = await import("../../supabase/functions/_shared/whatsapp");
    const now = Date.parse("2026-11-30T12:00:00Z");
    expect(waWarmupUntil("2026-11-30T10:00:00Z", now)?.toISOString()).toBe("2026-12-01T10:00:00.000Z");
    expect(waWarmupUntil("2026-11-29T10:00:00Z", now)).toBeNull();
    expect(waWarmupUntil(null, now)).toBeNull();
  });
});
