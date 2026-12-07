import { describe, expect, it } from "vitest";
import {
  bodyHtml, fillTemplate, isExternalAttendee, meetingsFrom, nextMail, normalizeIcsUrl, parseIcs, parseLine, whenParts, DEFAULT_TEMPLATES,
} from "../../supabase/functions/_shared/gcal";

/* Google Calendar → confirmación de reuniones (07-12-2026). Calendario inventado, al estilo de la
   «Dirección secreta en formato iCal» de Google. */

const ICS = [
  "BEGIN:VCALENDAR",
  "PRODID:-//Google Inc//Google Calendar 70.9054//EN",
  "X-WR-CALNAME:yo@miempresa.test",
  "X-WR-TIMEZONE:Europe/Madrid",
  // 1) Reunión que organizo con una persona de fuera que NO ha aceptado + un compañero + una sala.
  "BEGIN:VEVENT",
  "DTSTART:20261210T090000Z",
  "DTEND:20261210T093000Z",
  "UID:evt-1@google.com",
  "ORGANIZER;CN=Yo Mismo:mailto:yo@miempresa.test",
  "ATTENDEE;CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;CN=\"Martín, Laura\";X-NUM-GUESTS=0:mailto:laura@cliente.test",
  "ATTENDEE;CUTYPE=INDIVIDUAL;ROLE=REQ-PARTICIPANT;PARTSTAT=ACCEPTED;CN=Yo Mismo:mailto:yo@miempresa.test",
  "ATTENDEE;CUTYPE=INDIVIDUAL;PARTSTAT=NEEDS-ACTION;CN=Compi:mailto:compi@miempresa.test",
  "ATTENDEE;CUTYPE=RESOURCE;PARTSTAT=ACCEPTED;CN=Sala 1:mailto:c_123@resource.calendar.google.com",
  "CREATED:20261201T100000Z",
  "SUMMARY:Llamada con Laura\\, Cliente",
  "STATUS:CONFIRMED",
  "BEGIN:VALARM",
  "ACTION:DISPLAY",
  "DESCRIPTION:This is an event reminder",
  "END:VALARM",
  "END:VEVENT",
  // 2) Con hora local (TZID) y un invitado que ya aceptó (gmail: dominio público).
  "BEGIN:VEVENT",
  "DTSTART;TZID=Europe/Madrid:20261211T170000",
  "DTEND;TZID=Europe/Madrid:20261211T173000",
  "UID:evt-2@google.com",
  "ORGANIZER;CN=Yo:mailto:yo@miempresa.test",
  "ATTENDEE;PARTSTAT=ACCEPTED;CN=Pepe Gil:mailto:pepe.gil@gmail.com",
  "CREATED:20261202T100000Z",
  "SUMMARY:Demo",
  "END:VEVENT",
  // 3) Me invitan a mí (organiza otro): no se toca.
  "BEGIN:VEVENT",
  "DTSTART:20261212T090000Z",
  "UID:evt-3@google.com",
  "ORGANIZER:mailto:otro@fuera.test",
  "ATTENDEE;PARTSTAT=NEEDS-ACTION:mailto:yo@miempresa.test",
  "ATTENDEE;PARTSTAT=NEEDS-ACTION:mailto:alguien@fuera.test",
  "END:VEVENT",
  // 4) Recurrente y 5) de todo el día: no se tocan.
  "BEGIN:VEVENT",
  "DTSTART;TZID=Europe/Madrid:20261210T100000",
  "RRULE:FREQ=WEEKLY",
  "UID:evt-4@google.com",
  "ORGANIZER:mailto:yo@miempresa.test",
  "ATTENDEE;PARTSTAT=NEEDS-ACTION:mailto:semanal@cliente.test",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "DTSTART;VALUE=DATE:20261215",
  "UID:evt-5@google.com",
  "ORGANIZER:mailto:yo@miempresa.test",
  "ATTENDEE;PARTSTAT=NEEDS-ACTION:mailto:dia@cliente.test",
  "END:VEVENT",
  // 6) Cancelada y 7) ya pasada.
  "BEGIN:VEVENT",
  "DTSTART:20261213T090000Z",
  "UID:evt-6@google.com",
  "STATUS:CANCELLED",
  "ORGANIZER:mailto:yo@miempresa.test",
  "ATTENDEE;PARTSTAT=NEEDS-ACTION:mailto:cancelada@cliente.test",
  "END:VEVENT",
  "BEGIN:VEVENT",
  "DTSTART:20261201T090000Z",
  "UID:evt-7@google.com",
  "ORGANIZER:mailto:yo@miempresa.test",
  "ATTENDEE;PARTSTAT=NEEDS-ACTION:mailto:pasada@cliente.test",
  "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");

const NOW = Date.parse("2026-12-07T10:00:00Z");
const own = new Set(["yo@miempresa.test"]);

describe("leer el .ics de Google Calendar", () => {
  it("separa nombre, parámetros (con comillas) y valor", () => {
    const p = parseLine('ATTENDEE;CN="Martín, Laura";PARTSTAT=ACCEPTED:mailto:laura@cliente.test')!;
    expect(p.name).toBe("ATTENDEE");
    expect(p.params).toMatchObject({ CN: "Martín, Laura", PARTSTAT: "ACCEPTED" });
    expect(p.value).toBe("mailto:laura@cliente.test");
  });

  it("calendario, zona y eventos (los avisos VALARM no se mezclan)", () => {
    const cal = parseIcs(ICS);
    expect(cal.name).toBe("yo@miempresa.test");
    expect(cal.timezone).toBe("Europe/Madrid");
    expect(cal.events).toHaveLength(7);
    const e1 = cal.events[0];
    expect(e1.summary).toBe("Llamada con Laura, Cliente");
    expect(e1.start).toBe("2026-12-10T09:00:00.000Z");
    expect(e1.attendees.map((a) => [a.email, a.partstat])).toContainEqual(["laura@cliente.test", "NEEDS-ACTION"]);
    // Hora local de Madrid (invierno, UTC+1) → UTC.
    expect(cal.events[1].start).toBe("2026-12-11T16:00:00.000Z");
    expect(cal.events[3].recurring).toBe(true);
    expect(cal.events[4].allDay).toBe(true);
  });

  it("líneas partidas en varias (RFC 5545)", () => {
    const cal = parseIcs("BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:x\r\nSUMMARY:Reunión muy lar\r\n ga\r\nEND:VEVENT\r\nEND:VCALENDAR");
    expect(cal.events[0].summary).toBe("Reunión muy larga");
  });
});

describe("a quién se escribe", () => {
  it("solo invitados de fuera de las reuniones que organizo, futuras, no recurrentes ni de todo el día", () => {
    const rows = meetingsFrom(parseIcs(ICS), own, NOW);
    expect(rows.map((r) => [r.event_uid, r.attendee_email, r.partstat, r.event_status])).toEqual([
      ["evt-1@google.com", "laura@cliente.test", "NEEDS-ACTION", "confirmed"],
      ["evt-2@google.com", "pepe.gil@gmail.com", "ACCEPTED", "confirmed"],
      ["evt-6@google.com", "cancelada@cliente.test", "NEEDS-ACTION", "cancelled"],
    ]);
    expect(rows[0].attendee_name).toBe("Martín, Laura");
  });

  it("compañeros del mismo dominio, salas y no-reply no son «de fuera»; gmail sí", () => {
    const a = (email: string, cutype: string | null = "INDIVIDUAL") => ({ email, name: null, partstat: "NEEDS-ACTION", cutype, role: null });
    expect(isExternalAttendee(a("compi@miempresa.test"), own)).toBe(false);
    expect(isExternalAttendee(a("sala@miempresa.test", "ROOM"), own)).toBe(false);
    expect(isExternalAttendee(a("noreply@calendly.test"), own)).toBe(false);
    expect(isExternalAttendee(a("ana@gmail.com"), new Set(["yo@gmail.com"]))).toBe(true);
  });
});

describe("qué correo toca", () => {
  const base = { partstat: "NEEDS-ACTION", start_at: "2026-12-10T09:00:00Z", event_status: "confirmed", created_on_calendar: "2026-12-01T10:00:00Z", ask_sent_at: null, thanks_sent_at: null };
  it("sin aceptar → pedir que acepte (una sola vez)", () => {
    expect(nextMail(base, NOW)).toBe("ask");
    expect(nextMail({ ...base, partstat: "TENTATIVE" }, NOW)).toBe("ask");
    expect(nextMail({ ...base, ask_sent_at: "2026-12-07T09:00:00Z" }, NOW)).toBeNull();
  });
  it("recién agendada: espera un poco por si la acepta sola", () => {
    expect(nextMail({ ...base, created_on_calendar: "2026-12-07T09:50:00Z" }, NOW)).toBeNull();
    expect(nextMail({ ...base, created_on_calendar: "2026-12-07T09:30:00Z" }, NOW)).toBe("ask");
  });
  it("aceptada → gracias y recordatorio (aunque antes se le pidiera)", () => {
    expect(nextMail({ ...base, partstat: "ACCEPTED", ask_sent_at: "2026-12-06T09:00:00Z" }, NOW)).toBe("thanks");
    expect(nextMail({ ...base, partstat: "ACCEPTED", thanks_sent_at: "2026-12-07T09:00:00Z" }, NOW)).toBeNull();
  });
  it("rechazada, cancelada, omitida o demasiado cerca de la hora → nada", () => {
    expect(nextMail({ ...base, partstat: "DECLINED" }, NOW)).toBeNull();
    expect(nextMail({ ...base, event_status: "cancelled" }, NOW)).toBeNull();
    expect(nextMail({ ...base, skip: true }, NOW)).toBeNull();
    expect(nextMail({ ...base, start_at: "2026-12-07T11:00:00Z" }, NOW)).toBeNull();
  });
});

describe("el correo", () => {
  it("día y hora en la zona del calendario", () => {
    expect(whenParts("2026-12-10T09:00:00Z", "Europe/Madrid")).toEqual({ dia: "jueves 10 de diciembre", hora: "10:00" });
  });
  it("rellena la plantilla con el nombre de pila; sin nombre queda «Hola,»", () => {
    const v = { dia: "jueves 10 de diciembre", hora: "10:00", titulo: "Demo" };
    expect(fillTemplate(DEFAULT_TEMPLATES.ask_body, { ...v, nombre: "Laura Martín" })).toMatch(/^Hola Laura,\n\nTe escribo por la reunión que tenemos el jueves 10 de diciembre a las 10:00\./);
    expect(fillTemplate(DEFAULT_TEMPLATES.thanks_body, { ...v, nombre: null })).toMatch(/^Hola,\n\nMuchas gracias por confirmar/);
    expect(fillTemplate(DEFAULT_TEMPLATES.thanks_subject, { ...v, nombre: null })).toBe("¡Gracias! Nos vemos el jueves 10 de diciembre");
  });
  it("HTML con párrafos, escapado y con la firma del buzón", () => {
    const h = bodyHtml("Hola <b>Ana</b>,\n\nGracias.", "<p>Firma</p>");
    expect(h).toContain("<p>Hola &lt;b&gt;Ana&lt;/b&gt;,</p><p>Gracias.</p>");
    expect(h).toContain("<div><p>Firma</p></div>");
  });
});

describe("la dirección secreta", () => {
  it("solo de calendar.google.com y con forma de dirección secreta", () => {
    const ok = "https://calendar.google.com/calendar/ical/yo%40miempresa.test/private-0123abcd/basic.ics";
    expect(normalizeIcsUrl(ok)).toBe(ok);
    expect(normalizeIcsUrl(ok.replace("https://", "webcal://"))).toBe(ok);
    expect(normalizeIcsUrl("https://calendar.google.com/calendar/ical/yo%40miempresa.test/public/basic.ics")).toBeNull();
    expect(normalizeIcsUrl("https://evil.test/calendar/ical/x/private-1/basic.ics")).toBeNull();
    expect(normalizeIcsUrl("http://calendar.google.com/calendar/ical/x/private-1/basic.ics")).toBeNull();
  });
});
