import { describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import {
  classifyUnipileError, fitInviteNote, inWindow, localClock, nextWindowStart, publicIdFromUrl,
  renderText, sequenceProblem, startOfLocalDay,
} from "../../supabase/functions/_shared/linkedin";
import { verifyUnipileSignature } from "../../supabase/functions/_shared/unipile";

const W = { send_start_hour: 9, send_end_hour: 18, send_days: [1, 2, 3, 4, 5], timezone: "Europe/Madrid" };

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
    expect(fitInviteNote(long, 200).length).toBeLessThanOrEqual(200);   // cuentas gratuitas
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

describe("classifyUnipileError (API V2)", () => {
  it("decide qué hacer con cada error", () => {
    expect(classifyUnipileError(422, "provider/unprocessable_entity", "cannot_resend_yet: LinkedIn's invitation limit is reached")).toBe("limit");
    expect(classifyUnipileError(429, "api/too_many_requests", "Too many requests")).toBe("rate");
    expect(classifyUnipileError(429, "provider/too_many_requests", null)).toBe("rate");
    expect(classifyUnipileError(409, "provider/conflict", "An invitation is already pending")).toBe("already_invited");
    expect(classifyUnipileError(422, "provider/unprocessable_entity", "User is already connected")).toBe("already_connected");
    expect(classifyUnipileError(422, "provider/unprocessable_entity", "The recipient appears not to be first degree connection")).toBe("not_first_degree");
    expect(classifyUnipileError(400, "provider/invalid_parameters", "Message is too long (max 200 characters)")).toBe("note_too_long");
    expect(classifyUnipileError(401, "provider/invalid_credentials", "")).toBe("auth");
    expect(classifyUnipileError(403, "api/account_restricted", "")).toBe("auth");
    expect(classifyUnipileError(404, "provider/resource_not_found", "User not found")).toBe("lead");
    expect(classifyUnipileError(502, "provider/server_error", "")).toBe("retry");
  });
});

describe("verifyUnipileSignature", () => {
  const secret = "whsec_test_123";
  const body = JSON.stringify({ type: "message.new", payload: { text: "Hola" } });
  const sign = (t: number, b = body) => `t=${t},v0=${createHmac("sha256", secret).update(`${t}.${b}`).digest("hex")}`;
  const now = 1_790_000_000_000;
  it("acepta solo avisos firmados con el secreto y recientes", async () => {
    const t = Math.floor(now / 1000);
    expect(await verifyUnipileSignature(secret, sign(t), body, now)).toBe(true);
    expect(await verifyUnipileSignature(secret, sign(t), body + " ", now)).toBe(false);          // cuerpo cambiado
    expect(await verifyUnipileSignature("otro", sign(t), body, now)).toBe(false);                 // otro secreto
    expect(await verifyUnipileSignature(secret, sign(t - 600), body, now)).toBe(false);           // de hace 10 min
    expect(await verifyUnipileSignature(secret, null, body, now)).toBe(false);
  });
});

describe("sequenceProblem", () => {
  it("valida la secuencia antes de lanzarla", () => {
    expect(sequenceProblem([])).toMatch(/al menos un paso/);
    expect(sequenceProblem([{ kind: "message", body: "Hola", delay_days: 0 }, { kind: "invite", body: "", delay_days: 1 }])).toMatch(/después de la invitación/);
    expect(sequenceProblem([{ kind: "invite", body: "x".repeat(301), delay_days: 0 }])).toMatch(/300/);
    expect(sequenceProblem([{ kind: "visit", body: "", delay_days: 0 }, { kind: "invite", body: "", delay_days: 1 }, { kind: "message", body: "Gracias", delay_days: 2 }])).toBeNull();
    // Seguir (13-12-2026): sin texto, en cualquier posición, y como mucho uno.
    expect(sequenceProblem([{ kind: "follow", body: "", delay_days: 0 }])).toBeNull();
    expect(sequenceProblem([{ kind: "follow", body: "", delay_days: 0 }, { kind: "invite", body: "", delay_days: 2 }, { kind: "message", body: "Hola", delay_days: 1 }])).toBeNull();
    expect(sequenceProblem([{ kind: "follow", body: "", delay_days: 0 }, { kind: "follow", body: "", delay_days: 1 }])).toMatch(/un «Seguir»/);
  });
});
