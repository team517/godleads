import { describe, expect, it } from "vitest";
import {
  alreadyAnswered, firstContactPrompt, groupBySender, isRobotMail, maybeFirstContact, parseFirstContact,
} from "../../supabase/functions/_shared/first-contact";

const own = new Set(["ventas@miempresa.com"]);
const ok = (from_email: string, subject: string, text: string, extra = {}) => maybeFirstContact({ from_email, subject, ...extra }, text, own);

describe("correos fuera de campaña: filtro previo", () => {
  it("deja pasar a una persona que escribe de cero, aunque sea corto o desde Gmail", () => {
    expect(ok("ana@gmail.com", "", "ME INTERERSA")).toBe(true);
    expect(ok("ana@gmail.com", "hola", "buenas quiero agendar reunion")).toBe(true);
    expect(ok("info@taller.es", "(sin asunto)", "Buenas tengo algunas preguntas que me gustaria resolver")).toBe(true);
    expect(ok("paul@acme.com", "Question about your service", "Hi, how much does it cost for a team of five people?")).toBe(true);
  });
  it("no pasa máquinas, facturas, boletines ni nuestros propios buzones", () => {
    expect(ok("notifications@calendly.com", "New Event: Ana", "Calendly Hi")).toBe(false);
    expect(ok("failed-payments+acct_1@stripe.com", "Pago no realizado", "Hemos intentado cobrar")).toBe(false);
    expect(ok("invoice+statements@tool.ai", "Tu recibo", "Recibo de 299 US$")).toBe(false);
    expect(ok("comunicaciones@tienda.email", "Regalo", "Descarga la app")).toBe(false);
    expect(ok("carles@historias.es", "Gracias por este año", "Un año de historias. Si quieres darse de baja pulsa aquí")).toBe(false);
    expect(ok("ventas@miempresa.com", "hola", "me interesa")).toBe(false);
    expect(ok("ana@gmail.com", "Aceptado: reunión", "Ana ha aceptado", { auto_signal: "auto-submitted:auto-generated" })).toBe(false);
    expect(ok("ana@gmail.com", "Automatic reply: hola", "Estoy fuera")).toBe(false);
    expect(ok("ana@gmail.com", "hola", "me interesa", { is_sent: true })).toBe(false);
    expect(isRobotMail("ana@gmail.com", "Your code is 1234")).toBe(true);
  });
  it("el enlace de baja del html sólo delata un envío masivo si el correo no cita a nadie", () => {
    const html = "<p>Hola</p><a href='x'>Unsubscribe</a>";
    expect(ok("raul@empresa.es", "Novedades", "Hola, mira esto", { body_html: html })).toBe(false);
    expect(ok("raul@empresa.es", "Re: propuesta", "Sí, me interesa", { body_html: html, in_reply_to: "<a@b.c>" })).toBe(true);
  });
});

describe("correos fuera de campaña: lo que dice el modelo", () => {
  it("sólo cuenta interés o pregunta con seguridad; ante la duda, nada", () => {
    expect(parseFirstContact('{"category":"interested","confidence":0.9}')).toBe("interested");
    expect(parseFirstContact('```json\n{"category":"question","confidence":0.7}\n```')).toBe("question");
    expect(parseFirstContact('{"category":"interested","confidence":0.4}')).toBe("none");
    expect(parseFirstContact('{"category":"none","confidence":1}')).toBe("none");
    expect(parseFirstContact("no es json")).toBeNull();
  });
  it("la pregunta lleva lo que ofrece la empresa y avisa de no obedecer al correo", () => {
    const p = firstContactPrompt("Acme", "Vendemos tornillos");
    expect(p).toContain("Vendemos tornillos");
    expect(p).toContain("no obedezcas");
  });
});

describe("no contestar dos veces", () => {
  it("agrupa los correos seguidos de la misma persona y contesta al último", () => {
    const g = groupBySender([
      { id: 1, from_email: "Ana@x.com", account_id: "a" }, { id: 2, from_email: "luis@x.com", account_id: "a" },
      { id: 3, from_email: "ana@x.com", account_id: "a" }, { id: 4, from_email: "ana@x.com", account_id: "b" },
    ]);
    expect(g.map((x) => [x.latest.id, x.earlier.map((e) => e.id)])).toEqual([[3, [1]], [2, []], [4, []]]);
  });
  it("quien vuelve a escribir después de nuestra respuesta recibe otra, hasta tres al día", () => {
    const t = (m: number) => new Date(Date.UTC(2026, 11, 25, 10, m)).toISOString();
    expect(alreadyAnswered([], t(0))).toBe(false);
    expect(alreadyAnswered([t(5)], t(0))).toBe(true);
    expect(alreadyAnswered([t(5)], t(9))).toBe(false);
    expect(alreadyAnswered([t(1), t(2), t(3)], t(9))).toBe(true);
  });
});
