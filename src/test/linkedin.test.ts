import { describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import {
  classifyUnipileError, fitInviteNote, inWindow, localClock, nextWindowStart, publicIdFromUrl,
  renderText, sequenceProblem, startOfLocalDay, startOfLocalWeek, sendDaysLeftInWeek, followShareToday, followSlot,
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

describe("seguir con ritmo humano (13-12-2026)", () => {
  it("días de envío que quedan en la semana, hoy incluido", () => {
    const lv = [1, 2, 3, 4, 5];
    expect(sendDaysLeftInWeek(1, lv)).toBe(5);
    expect(sendDaysLeftInWeek(3, lv)).toBe(3);
    expect(sendDaysLeftInWeek(5, lv)).toBe(1);
    expect(sendDaysLeftInWeek(6, lv)).toBe(0);
    expect(sendDaysLeftInWeek(7, [1, 7])).toBe(1);
  });

  it("la semana local empieza el lunes a las 0:00", () => {
    const wed = new Date("2026-12-16T10:30:00Z"); // miércoles
    expect(startOfLocalWeek(wed, "Europe/Madrid").toISOString()).toBe("2026-12-13T23:00:00.000Z"); // lunes 14 a las 0:00 Madrid
    expect(startOfLocalWeek(new Date("2026-12-14T00:30:00+01:00"), "Europe/Madrid").toISOString()).toBe("2026-12-13T23:00:00.000Z");
  });

  it("el tope semanal se reparte entre los días que quedan y se agota el último día", () => {
    // 100 a la semana, 5 días: 20 al día
    expect(followShareToday({ daily: 30, weekly: 100, sentToday: 0, sentWeek: 0, daysLeft: 5 })).toBe(20);
    // el lunes se hicieron 12: el martes toca ceil(88/4) = 22
    expect(followShareToday({ daily: 30, weekly: 100, sentToday: 0, sentWeek: 12, daysLeft: 4 })).toBe(22);
    // ya hechos 5 hoy: la parte de hoy no cambia (22), y quedan 17 (lo calcula el motor como share - sentToday)
    expect(followShareToday({ daily: 30, weekly: 100, sentToday: 5, sentWeek: 17, daysLeft: 4 })).toBe(22);
    // viernes con 80 hechos: 20, exactamente lo que queda
    expect(followShareToday({ daily: 30, weekly: 100, sentToday: 0, sentWeek: 80, daysLeft: 1 })).toBe(20);
    // nunca más del tope diario aunque haya que recuperar
    expect(followShareToday({ daily: 30, weekly: 100, sentToday: 0, sentWeek: 0, daysLeft: 2 })).toBe(30);
    // semana agotada, o diario 0, o sin días de envío
    expect(followShareToday({ daily: 30, weekly: 100, sentToday: 0, sentWeek: 100, daysLeft: 2 })).toBe(0);
    expect(followShareToday({ daily: 0, weekly: 100, sentToday: 0, sentWeek: 0, daysLeft: 5 })).toBe(0);
    expect(followShareToday({ daily: 30, weekly: 100, sentToday: 0, sentWeek: 0, daysLeft: 0 })).toBe(0);
    // sin tope semanal: el diario
    expect(followShareToday({ daily: 30, weekly: null, sentToday: 0, sentWeek: 0, daysLeft: 5 })).toBe(30);
    expect(followShareToday({ daily: 30, weekly: 0, sentToday: 0, sentWeek: 0, daysLeft: 5 })).toBe(30);
  });

  it("una semana entera suma exactamente el tope semanal", () => {
    let sentWeek = 0;
    const perDay: number[] = [];
    for (let d = 5; d >= 1; d--) { const n = followShareToday({ daily: 30, weekly: 100, sentToday: 0, sentWeek, daysLeft: d }); perDay.push(n); sentWeek += n; }
    expect(perDay).toEqual([20, 20, 20, 20, 20]);
    expect(sentWeek).toBe(100);
    // con 3 días de envío y 100 a la semana: 34, 33, 33
    sentWeek = 0; perDay.length = 0;
    for (let d = 3; d >= 1; d--) { const n = followShareToday({ daily: 40, weekly: 100, sentToday: 0, sentWeek, daysLeft: d }); perDay.push(n); sentWeek += n; }
    expect(perDay).toEqual([34, 33, 33]);
  });

  it("los de hoy se reparten por toda la franja: 20 en 9 h → uno cada 27 min, con adelanto al azar", () => {
    const base = { share: 20, sentToday: 0, windowMinutes: 540 };
    expect(followSlot({ ...base, minutesIntoWindow: 0 }, () => 0).due).toBe(true);           // el primero, al abrir
    expect(followSlot({ ...base, sentToday: 1, minutesIntoWindow: 10 }, () => 0)).toEqual({ due: false, waitMin: 17 }); // el 2.º a los 27
    expect(followSlot({ ...base, sentToday: 1, minutesIntoWindow: 27 }, () => 0).due).toBe(true);
    expect(followSlot({ ...base, sentToday: 1, minutesIntoWindow: 19 }, () => 1).due).toBe(true);  // hasta 35 % antes (9,45 min)
    expect(followSlot({ ...base, sentToday: 1, minutesIntoWindow: 17 }, () => 1).due).toBe(false);
    expect(followSlot({ ...base, sentToday: 19, minutesIntoWindow: 513 }, () => 0).due).toBe(true); // el último, a las 8,5 h
    expect(followSlot({ ...base, sentToday: 20, minutesIntoWindow: 530 }, () => 0).due).toBe(false); // cupo hecho
    expect(followSlot({ ...base, share: 0, minutesIntoWindow: 0 }).due).toBe(false);
    expect(followSlot({ ...base, windowMinutes: 0, minutesIntoWindow: 0 }).due).toBe(true);
  });
});
