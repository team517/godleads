import { describe, expect, it } from "vitest";
import {
  confirmationEmail, fillAnswers, guestsFrom, localToUtc, parseAiPlan, pickLocation, pickSlot, replySubject,
} from "../../supabase/functions/_shared/calendly";

/* Agendar con Calendly desde el Unibox (04-12-2026): hueco, invitados, preguntas y correo de confirmación. */

const TZ = "Europe/Madrid";
const NOW = Date.parse("2026-12-07T08:00:00Z"); // lunes 9:00 en Madrid
// huecos de 30 min: lunes 9:30-12:00 y martes 10:00-12:00 (hora de Madrid)
const slots = [
  ...["08:30", "09:00", "09:30", "10:00", "10:30"].map((h) => `2026-12-07T${h}:00Z`),
  ...["09:00", "09:30", "10:00", "10:30"].map((h) => `2026-12-08T${h}:00Z`),
];

describe("hora local ↔ UTC", () => {
  it("convierte la hora de Madrid (invierno, +1) a UTC", () => {
    expect(localToUtc("2026-12-08T10:00", TZ)).toBe("2026-12-08T09:00:00.000Z");
    expect(localToUtc("2026-07-08T10:00", TZ)).toBe("2026-07-08T08:00:00.000Z"); // verano, +2
    expect(localToUtc("mañana", TZ)).toBeNull();
  });
});

describe("elegir hueco", () => {
  it("la hora que pidió, si está libre", () => {
    expect(pickSlot(slots, { start: localToUtc("2026-12-08T10:30", TZ) }, TZ, NOW)).toEqual({ start: "2026-12-08T09:30:00Z", how: "exact" });
  });
  it("si está ocupada, la más cercana de ese día", () => {
    const p = pickSlot(slots, { start: localToUtc("2026-12-08T13:00", TZ) }, TZ, NOW)!;
    expect(p).toEqual({ start: "2026-12-08T10:30:00Z", how: "near" });
  });
  it("si ese día no hay nada, el siguiente hueco", () => {
    const p = pickSlot(slots.slice(5), { start: localToUtc("2026-12-07T18:00", TZ) }, TZ, NOW)!; // el lunes ya no queda nada
    expect(p.how).toBe("next");
    expect(p.start).toBe("2026-12-08T09:00:00Z");
  });
  it("con solo un día: el primero de ese día", () => {
    expect(pickSlot(slots, { day: "2026-12-08" }, TZ, NOW)).toEqual({ start: "2026-12-08T09:00:00Z", how: "day" });
  });
  it("sin preferencia: nada de dentro de media hora, desde mañana", () => {
    expect(pickSlot(slots, {}, TZ, NOW)).toEqual({ start: "2026-12-08T09:00:00Z", how: "next" });
  });
  it("sin huecos → null; los pasados no cuentan", () => {
    expect(pickSlot([], {}, TZ, NOW)).toBeNull();
    expect(pickSlot(["2026-12-07T07:00:00Z"], {}, TZ, NOW)).toBeNull();
  });
});

describe("invitados", () => {
  it("Para y CC sin el lead, sin nuestros buzones ni robots, sin repetir", () => {
    const g = guestsFrom(
      ['"Ana, Ruiz" <ana@cliente.com>, ventas@nosotros.com', "Pepe <pepe@cliente.com>, ana@cliente.com, no-reply@cliente.com", "jefe@cliente.com"],
      ["ana@cliente.com", "ventas@nosotros.com"],
    );
    expect(g).toEqual(["pepe@cliente.com", "jefe@cliente.com"]);
  });
  it("como mucho 10 (límite de Calendly)", () => {
    expect(guestsFrom([Array.from({ length: 14 }, (_, i) => `p${i}@x.com`).join(", ")], [])).toHaveLength(10);
  });
});

describe("preguntas del formulario", () => {
  const qs = [
    { name: "¿Qué quieres conseguir?", type: "text", position: 0, enabled: true, required: true },
    { name: "Tamaño de equipo", type: "single_select", position: 1, enabled: true, required: true, answer_choices: ["1-10", "11-50", "50+"] },
    { name: "Teléfono", type: "phone_number", position: 2, enabled: true, required: false },
    { name: "Oculta", type: "text", position: 3, enabled: false, required: true },
  ];
  it("usa las de la IA, corrige las de opciones y no inventa teléfonos", () => {
    const { answers, missing } = fillAnswers(qs, { "¿qué quieres conseguir?": "Más reuniones", "Tamaño de equipo": "unos 20" }, {}, () => 0.5);
    expect(missing).toEqual([]);
    expect(answers).toEqual([
      { question: "¿Qué quieres conseguir?", answer: "Más reuniones", position: 0 },
      { question: "Tamaño de equipo", answer: "11-50", position: 1 }, // opción al azar válida
    ]);
  });
  it("las obligatorias vacías se rellenan; teléfono solo si lo hay", () => {
    const { answers } = fillAnswers(qs, {}, { company: "Acme", phone: "600 11 22 33" }, () => 0);
    expect(answers[0].answer).toContain("Acme");
    expect(answers[1].answer).toBe("1-10");
    expect(answers[2]).toEqual({ question: "Teléfono", answer: "+34600112233", position: 2 });
  });
  it("teléfono obligatorio sin dato → falta", () => {
    expect(fillAnswers([{ name: "Móvil", type: "phone_number", position: 0, required: true }], {}).missing).toEqual(["Móvil"]);
  });
});

describe("ubicación y correo", () => {
  it("videollamada si la hay; nada en round robin", () => {
    expect(pickLocation([{ kind: "physical", location: "Oficina" }, { kind: "google_conference" }])).toEqual({ kind: "google_conference" });
    expect(pickLocation([{ kind: "physical", location: "Oficina" }])).toEqual({ kind: "physical", location: "Oficina" });
    expect(pickLocation([{ kind: "zoom_conference" }], "round_robin")).toBeNull();
    expect(pickLocation([])).toBeNull();
  });
  it("correo para que acepte la invitación, con la hora de Madrid y los invitados", () => {
    const t = confirmationEmail({ firstName: "Laura Gómez", iso: "2026-12-08T09:30:00Z", tz: TZ, guests: ["a@x.com"], senderName: "Xavi" });
    expect(t).toMatch(/^Hola Laura,/);
    expect(t).toContain("el martes, 8 de diciembre a las 10:30. Te acaba");
    expect(t).not.toMatch(/hora de|Madrid|Berlin/);
    expect(t).toContain("acéptala");
    expect(t).toContain("persona que has puesto en copia");
    expect(t.trim().endsWith("Xavi")).toBe(true);
    expect(confirmationEmail({ iso: "2026-12-08T09:30:00Z", tz: TZ, lang: "en", moved: true })).toContain("That exact time was taken");
    expect(replySubject("Propuesta")).toBe("Re: Propuesta");
    expect(replySubject("RE: Propuesta")).toBe("RE: Propuesta");
  });
});

describe("respuesta de la IA", () => {
  it("se sanea: JSON con texto alrededor, nulls como texto y correos", () => {
    const p = parseAiPlan('Claro:\n```json\n{"wants_meeting": true, "start_local": "2026-12-09T16:00", "first_name": "null", "language": "ES", "guests": ["Pepe <pepe@x.com>"], "answers": {"Q": 3}}\n```');
    expect(p).toMatchObject({ wants_meeting: true, start_local: "2026-12-09T16:00", day: "2026-12-09", first_name: null, language: "es", guests: ["pepe@x.com"], answers: { Q: "3" } });
    expect(parseAiPlan("basura").wants_meeting).toBe(false);
  });
});
