import { describe, expect, it } from "vitest";
import {
  classifyUnipileError, fitInviteNote, inWindow, localClock, nextWindowStart, normalizeDsn, publicIdFromUrl,
  renderText, sequenceProblem, startOfLocalDay,
} from "../../supabase/functions/_shared/linkedin";

const W = { send_start_hour: 9, send_end_hour: 18, send_days: [1, 2, 3, 4, 5], timezone: "Europe/Madrid" };

describe("normalizeDsn", () => {
  it("acepta el DSN de Unipile como venga y rechaza otros hosts", () => {
    expect(normalizeDsn("api8.unipile.com:13851")).toBe("api8.unipile.com:13851");
    expect(normalizeDsn("https://API8.unipile.com:13851/api/v1/")).toBe("api8.unipile.com:13851");
    expect(normalizeDsn("api1.unipile.com")).toBe("api1.unipile.com");
    expect(normalizeDsn("evil.com")).toBeNull();
    expect(normalizeDsn("unipile.com.evil.com:443")).toBeNull();
    expect(normalizeDsn("")).toBeNull();
  });
});

describe("publicIdFromUrl", () => {
  it("saca el perfil de cualquier enlace de LinkedIn", () => {
    expect(publicIdFromUrl("https://www.linkedin.com/in/Ana-Lopez-12/?originalSubdomain=es")).toBe("ana-lopez-12");
    expect(publicIdFromUrl("linkedin.com/in/alejandro-bertol%c3%a1-soriano-a38a7741")).toBe("alejandro-bertolá-soriano-a38a7741");
    expect(publicIdFromUrl("http://es.linkedin.com/in/mikel-ogara-67800866")).toBe("mikel-ogara-67800866");
    expect(publicIdFromUrl("mikel-ogara-67800866")).toBe("mikel-ogara-67800866");
  });
  it("no acepta empresas, Sales Navigator ni texto suelto", () => {
    expect(publicIdFromUrl("https://www.linkedin.com/company/erhardt")).toBeNull();
    expect(publicIdFromUrl("https://www.linkedin.com/sales/lead/ACwAAA,NAME")).toBeNull();
    expect(publicIdFromUrl("Ana Lopez")).toBeNull();
    expect(publicIdFromUrl("")).toBeNull();
  });
});

describe("renderText / fitInviteNote", () => {
  it("rellena las variables y nunca deja {{…}}", () => {
    expect(renderText("Hola {{first_name}}, ¿qué tal en {{company_name}}?", { first_name: "Ana", company_name: "Acme" })).toBe("Hola Ana, ¿qué tal en Acme?");
    expect(renderText("Hola {{first_name}}, buenas", {})).not.toMatch(/\{\{/);
  });
  it("la nota de invitación no pasa de 300 caracteres", () => {
    const long = "Hola Ana, " + "me gustaría conectar contigo para hablar de captación ".repeat(8);
    const n = fitInviteNote(long);
    expect(n.length).toBeLessThanOrEqual(300);
    expect(n.endsWith("…")).toBe(true);
    expect(fitInviteNote("Corta")).toBe("Corta");
  });
});

describe("horario", () => {
  it("sabe la hora de Madrid y si toca enviar", () => {
    const jue10 = new Date("2026-11-26T09:30:00Z");       // jueves 10:30 en Madrid
    expect(localClock(jue10, "Europe/Madrid")).toMatchObject({ hour: 10, minute: 30, weekday: 4, date: "2026-11-26" });
    expect(inWindow(W, jue10)).toBe(true);
    expect(inWindow(W, new Date("2026-11-26T18:00:00Z"))).toBe(false);   // 19:00
    expect(inWindow(W, new Date("2026-11-28T10:00:00Z"))).toBe(false);   // sábado
    expect(startOfLocalDay(jue10, "Europe/Madrid").toISOString()).toBe("2026-11-25T23:00:00.000Z");
  });
  it("la próxima apertura salta el fin de semana", () => {
    expect(nextWindowStart(W, new Date("2026-11-27T18:00:00Z")).toISOString()).toBe("2026-11-30T08:00:00.000Z"); // vie 19:00 → lun 9:00
  });
});

describe("classifyUnipileError", () => {
  it("decide qué hacer con cada error", () => {
    expect(classifyUnipileError(422, "errors/cannot_resend_yet")).toBe("limit");
    expect(classifyUnipileError(422, "errors/already_invited_recently")).toBe("already_invited");
    expect(classifyUnipileError(422, "errors/already_connected")).toBe("already_connected");
    expect(classifyUnipileError(429, "errors/too_many_requests")).toBe("rate");
    expect(classifyUnipileError(401, "errors/disconnected_account")).toBe("auth");
    expect(classifyUnipileError(422, "errors/invalid_recipient")).toBe("lead");
    expect(classifyUnipileError(503, null)).toBe("retry");
  });
});

describe("sequenceProblem", () => {
  it("valida la secuencia antes de lanzarla", () => {
    expect(sequenceProblem([])).toMatch(/al menos un paso/);
    expect(sequenceProblem([{ kind: "message", body: "Hola", delay_days: 0 }, { kind: "invite", body: "", delay_days: 1 }])).toMatch(/después de la invitación/);
    expect(sequenceProblem([{ kind: "invite", body: "x".repeat(301), delay_days: 0 }])).toMatch(/300/);
    expect(sequenceProblem([{ kind: "visit", body: "", delay_days: 0 }, { kind: "invite", body: "", delay_days: 1 }, { kind: "message", body: "Gracias", delay_days: 2 }])).toBeNull();
  });
});
