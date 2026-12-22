import { describe, expect, it } from "vitest";
import {
  apiEventToIcs, bodyHtml, extraVars, isQuiet, manualKinds, meetingLink, whenWord, calendarFromApi, calendarFromUnipile, unipileAccountEmail, upDateIso, emailFromIdToken, fillTemplate, isExternalAttendee, meetingsFrom, nextMail, normalizeIcsUrl, parseIcs, parseLine, whenParts, DEFAULT_TEMPLATES,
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

  it("lo que organiza un trabajador con sus clientes no es tuyo; y a él, si le invitas, no se le escribe", () => {
    const cal = parseIcs(ICS), base = meetingsFrom(cal, own, NOW).length;
    const other = { ...cal, events: cal.events.map((e) => ({ ...e, organizer: { ...e.organizer!, email: "marc@equipo.test" } })) };
    expect(meetingsFrom(other, own, NOW, 60, ["marc@equipo.test"])).toEqual([]);
    expect(meetingsFrom(cal, own, NOW, 60, ["pepe.gil@gmail.com"])).toHaveLength(base - 1);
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

describe("eventos de la API de Google (Conectar con Google)", () => {
  const NOW = Date.parse("2026-12-07T10:00:00Z");
  const page = {
    summary: "yo@miempresa.test", timeZone: "Europe/Madrid",
    items: [
      { id: "abc", iCalUID: "abc@google.com", status: "confirmed", summary: "Demo con Laura", created: "2026-12-01T10:00:00.000Z",
        start: { dateTime: "2026-12-10T10:00:00+01:00", timeZone: "Europe/Madrid" }, end: { dateTime: "2026-12-10T10:30:00+01:00" },
        organizer: { email: "yo@miempresa.test", self: true },
        attendees: [
          { email: "yo@miempresa.test", self: true, responseStatus: "accepted" },
          { email: "laura@cliente.test", displayName: "Laura Martín", responseStatus: "needsAction" },
          { email: "pepe@cliente.test", responseStatus: "accepted" },
          { email: "c_1@resource.calendar.google.com", resource: true, responseStatus: "accepted" },
          { email: "ana@otra.test", responseStatus: "declined" },
        ] },
      { id: "rec_1", iCalUID: "rec@google.com", recurringEventId: "rec", status: "confirmed", start: { dateTime: "2026-12-11T10:00:00Z" },
        organizer: { email: "yo@miempresa.test" }, attendees: [{ email: "x@cliente.test", responseStatus: "needsAction" }] },
      { id: "allday", status: "confirmed", start: { date: "2026-12-12" }, end: { date: "2026-12-13" }, organizer: { email: "yo@miempresa.test" }, attendees: [{ email: "y@cliente.test" }] },
      { status: "confirmed" },
    ],
  };

  it("pasa los eventos a la misma forma que el .ics (UID de iCal, estados, hora en UTC)", () => {
    const cal = calendarFromApi([page]);
    expect(cal.timezone).toBe("Europe/Madrid");
    expect(cal.events).toHaveLength(3);                       // el que no tiene id se descarta
    const e = cal.events[0];
    expect(e.uid).toBe("abc@google.com");
    expect(e.start).toBe("2026-12-10T09:00:00.000Z");
    expect(e.attendees.find((a) => a.email === "laura@cliente.test")).toMatchObject({ partstat: "NEEDS-ACTION", name: "Laura Martín" });
    expect(e.attendees.find((a) => a.email.includes("resource"))?.cutype).toBe("RESOURCE");
    expect(cal.events[1].recurring).toBe(true);
    expect(cal.events[2].allDay).toBe(true);
  });

  it("y de ahí salen las mismas reuniones que con el .ics", () => {
    const rows = meetingsFrom(calendarFromApi([page]), new Set(["yo@miempresa.test"]), NOW);
    expect(rows.map((r) => [r.attendee_email, r.partstat])).toEqual([
      ["laura@cliente.test", "NEEDS-ACTION"], ["pepe@cliente.test", "ACCEPTED"], ["ana@otra.test", "DECLINED"],
    ]);
    expect(nextMail({ ...rows[0], ask_sent_at: null, thanks_sent_at: null }, NOW)).toBe("ask");
    expect(nextMail({ ...rows[1], ask_sent_at: null, thanks_sent_at: null }, NOW)).toBe("thanks");
    expect(nextMail({ ...rows[2], ask_sent_at: null, thanks_sent_at: null }, NOW)).toBeNull();
  });

  it("un evento cancelado queda como cancelado", () => {
    expect(apiEventToIcs({ id: "z", status: "cancelled", start: { dateTime: "2026-12-10T10:00:00Z" } })?.status).toBe("CANCELLED");
  });

  it("saca el correo de la cuenta del id_token", () => {
    const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
    expect(emailFromIdToken(`h.${b64({ email: "Yo@MiEmpresa.test" })}.s`)).toBe("yo@miempresa.test");
    expect(emailFromIdToken("roto")).toBeNull();
    expect(emailFromIdToken(null)).toBeNull();
  });
});

describe("eventos de Unipile («Iniciar sesión con Google» sin claves propias)", () => {
  const NOW = Date.parse("2026-12-07T10:00:00Z");
  const events = [
    { object: "CalendarEvent", id: "ev1", ical_uid: "abc@google.com", title: "Demo", created_at: "2026-12-01T10:00:00Z", is_cancelled: false,
      start: { type: "datetime", date_time: "2026-12-10T10:00:00", timezone: "Europe/Madrid" }, end: { type: "datetime", date_time: "2026-12-10T10:30:00", timezone: "Europe/Madrid" },
      organizer: { email: "yo@miempresa.test" },
      attendees: [
        { email: "yo@miempresa.test", is_self: true, is_organizer: true, response_status: "yes" },
        { email: "laura@cliente.test", display_name: "Laura", response_status: "noreply" },
        { email: "pepe@cliente.test", response_status: "yes" },
        { email: "eva@cliente.test", response_status: "maybe" },
        { email: "ana@cliente.test", response_status: "no" },
        { email: "sala@empresa.test", is_resource: true, type: "resource", response_status: "yes" },
      ] },
    { id: "ev2", ical_uid: "rec@google.com", master_event_id: "m1", start: { type: "datetime", date_time: "2026-12-11T10:00:00Z" }, organizer: { email: "yo@miempresa.test" }, attendees: [{ email: "x@cliente.test", response_status: "noreply" }] },
    { id: "ev3", is_cancelled: true, start: { type: "datetime", date_time: "2026-12-12T10:00:00+01:00" }, organizer: { email: "yo@miempresa.test" }, attendees: [{ email: "z@cliente.test" }] },
    { id: "ev4", start: { type: "date", date: "2026-12-13" }, organizer: { email: "yo@miempresa.test" }, attendees: [{ email: "w@cliente.test" }] },
  ];

  it("pasa los eventos a la forma del .ics y saca los correos propios", () => {
    const cal = calendarFromUnipile(events, "Europe/Madrid");
    expect(cal.self).toEqual(["yo@miempresa.test"]);
    expect(cal.events[0]).toMatchObject({ uid: "abc@google.com", start: "2026-12-10T09:00:00.000Z", status: "CONFIRMED", recurring: false });
    expect(cal.events[1].recurring).toBe(true);
    expect(cal.events[2]).toMatchObject({ status: "CANCELLED", start: "2026-12-12T09:00:00.000Z" });
    expect(cal.events[3].allDay).toBe(true);
  });

  it("de ahí salen las reuniones con el estado de cada invitado", () => {
    const rows = meetingsFrom(calendarFromUnipile(events, "Europe/Madrid"), new Set(["yo@miempresa.test"]), NOW);
    expect(rows.filter((r) => r.event_uid === "abc@google.com").map((r) => [r.attendee_email, r.partstat])).toEqual([
      ["laura@cliente.test", "NEEDS-ACTION"], ["pepe@cliente.test", "ACCEPTED"], ["eva@cliente.test", "TENTATIVE"], ["ana@cliente.test", "DECLINED"],
    ]);
    expect(rows.find((r) => r.attendee_email === "z@cliente.test")?.event_status).toBe("cancelled");
  });

  it("fechas: con zona, con desfase y de día entero", () => {
    expect(upDateIso({ type: "datetime", date_time: "2026-07-01T10:00:00", timezone: "Europe/Madrid" }, null).iso).toBe("2026-07-01T08:00:00.000Z");
    expect(upDateIso({ type: "datetime", date_time: "2026-07-01T10:00:00" }, "UTC").iso).toBe("2026-07-01T10:00:00.000Z");
    expect(upDateIso({ type: "date", date: "2026-07-01" }, null)).toEqual({ iso: "2026-07-01T00:00:00.000Z", allDay: true });
  });

  it("saca el correo de la cuenta sin mirar tokens", () => {
    expect(unipileAccountEmail({ name: "Yo@MiEmpresa.test" })).toBe("yo@miempresa.test");
    expect(unipileAccountEmail({ name: "Mi cuenta", connection_params: { access_token: "a@b.test", mail: { username: "yo@miempresa.test" } } })).toBe("yo@miempresa.test");
    expect(unipileAccountEmail({ name: "Mi cuenta" }, [{ name: "yo@miempresa.test", is_default: true }])).toBe("yo@miempresa.test");
    expect(unipileAccountEmail({})).toBeNull();
  });
});

describe("seguimiento: que se acuerde sin ser pesado", () => {
  // 09-12-2026 a las 11:00 en Madrid (10:00 UTC); reunión el jueves 10 a las 18:00 (17:00 UTC).
  const NOW = Date.parse("2026-12-09T10:00:00Z");
  const H = 3_600_000;
  const m = (over = {}) => ({ partstat: "NEEDS-ACTION", start_at: "2026-12-12T17:00:00Z", event_status: "confirmed", created_on_calendar: "2026-12-05T10:00:00Z",
    ask_sent_at: "2026-12-05T10:30:00Z", thanks_sent_at: null, nudge_sent_at: null, r1d_sent_at: null, r30_sent_at: null, ...over });

  it("si sigue sin aceptar 2 días después, se le insiste una vez (solo si la reunión queda lejos)", () => {
    expect(nextMail(m(), NOW)).toBe("nudge");
    expect(nextMail(m({ nudge_sent_at: "2026-12-08T10:00:00Z" }), NOW)).toBeNull();
    expect(nextMail(m({ ask_sent_at: "2026-12-08T10:00:00Z" }), NOW)).toBeNull();            // aún no han pasado 2 días
    expect(nextMail(m({ start_at: new Date(NOW + 20 * H).toISOString(), nudge_sent_at: null }), NOW)).toBe("r1d");  // ya toca el del día antes
    expect(nextMail(m(), NOW, { nudge: false, r1d: true, r30: true })).toBeNull();
  });

  it("recordatorio del día antes, a todos, sin juntar correos", () => {
    const soon = new Date(NOW + 20 * H).toISOString();
    expect(nextMail(m({ start_at: soon, partstat: "ACCEPTED", thanks_sent_at: "2026-12-06T09:00:00Z" }), NOW)).toBe("r1d");
    expect(nextMail(m({ start_at: soon, partstat: "ACCEPTED", thanks_sent_at: new Date(NOW - 2 * H).toISOString() }), NOW)).toBeNull();   // < 12 h del último
    expect(nextMail(m({ start_at: soon, r1d_sent_at: new Date(NOW - 20 * H).toISOString() }), NOW)).toBeNull();
    // Agendada con poca antelación: basta con el de 30 minutos.
    expect(nextMail(m({ start_at: soon, created_on_calendar: new Date(NOW - 5 * H).toISOString(), ask_sent_at: new Date(NOW - 13 * H).toISOString() }), NOW)).toBeNull();
    expect(nextMail(m({ start_at: soon, partstat: "DECLINED" }), NOW)).toBeNull();
  });

  it("30 minutos antes, aunque sea de noche; lo demás, de noche no", () => {
    const night = Date.parse("2026-12-09T22:00:00Z");   // 23:00 en Madrid
    expect(isQuiet(night, "Europe/Madrid")).toBe(true);
    expect(isQuiet(NOW, "Europe/Madrid")).toBe(false);
    expect(nextMail(m({ start_at: new Date(night + 30 * 60_000).toISOString(), r1d_sent_at: new Date(night - 5 * H).toISOString() }), night)).toBe("r30");
    expect(nextMail(m({ start_at: new Date(night + 20 * H).toISOString(), partstat: "ACCEPTED", thanks_sent_at: "2026-12-06T09:00:00Z" }), night)).toBeNull();
    expect(nextMail(m({ start_at: new Date(NOW + 30 * 60_000).toISOString(), r30_sent_at: new Date(NOW - 60_000).toISOString() }), NOW)).toBeNull();
    expect(nextMail(m({ start_at: new Date(NOW + 30 * 60_000).toISOString(), r1d_sent_at: new Date(NOW - 20 * 60_000).toISOString() }), NOW)).toBeNull();  // < 45 min del anterior
  });

  it("a mano: lo que tiene sentido según su estado", () => {
    expect(manualKinds({ partstat: "ACCEPTED", event_status: "confirmed" })).toEqual(["thanks", "r1d", "r30"]);
    expect(manualKinds({ partstat: "NEEDS-ACTION", event_status: "confirmed" })).toEqual(["ask", "nudge", "r1d", "r30"]);
    expect(manualKinds({ partstat: "DECLINED", event_status: "confirmed" })).toEqual([]);
  });

  it("textos: hoy/mañana/el jueves, «acepta» solo a quien no ha aceptado y el enlace de la videollamada", () => {
    expect(whenWord("2026-12-09T17:00:00Z", "Europe/Madrid", NOW)).toBe("hoy");
    expect(whenWord("2026-12-10T08:00:00Z", "Europe/Madrid", NOW)).toBe("mañana");
    expect(whenWord("2026-12-11T08:00:00Z", "Europe/Madrid", NOW)).toBe("el viernes");
    const v = { nombre: "Laura Martín", dia: "jueves 10 de diciembre", hora: "18:00", titulo: "Demo", cuando: "mañana" };
    const pend = fillTemplate(DEFAULT_TEMPLATES.r1d_body, { ...v, ...extraVars("NEEDS-ACTION", "https://meet.google.com/abc-defg-hij") });
    expect(pend).toContain("nos vemos mañana, jueves 10 de diciembre, a las 18:00.");
    expect(pend).toContain("pulsa «Sí»");
    expect(pend).toContain("Enlace de la reunión: https://meet.google.com/abc-defg-hij");
    const ok = fillTemplate(DEFAULT_TEMPLATES.r1d_body, { ...v, ...extraVars("ACCEPTED", null) });
    expect(ok).not.toContain("pulsa «Sí»");
    expect(ok).not.toMatch(/\n{3,}/);
    expect(fillTemplate(DEFAULT_TEMPLATES.r1d_subject, v)).toBe("Recordatorio: nos vemos mañana a las 18:00");
  });

  it("encuentra el enlace de Meet, Zoom o Teams", () => {
    expect(meetingLink(null, "Únete: https://meet.google.com/abc-defg-hij.")).toBe("https://meet.google.com/abc-defg-hij");
    expect(meetingLink("Oficina Madrid", "https://us02web.zoom.us/j/123?pwd=x")).toBe("https://us02web.zoom.us/j/123?pwd=x");
    expect(meetingLink("https://ejemplo.test/sala")).toBe("https://ejemplo.test/sala");
    expect(meetingLink("Calle Mayor 1")).toBeNull();
    const cal = parseIcs(["BEGIN:VCALENDAR", "BEGIN:VEVENT", "UID:z", "DTSTART:20261210T090000Z", "X-GOOGLE-CONFERENCE:https://meet.google.com/xyz-abcd-efg", "END:VEVENT", "END:VCALENDAR"].join("\r\n"));
    expect(cal.events[0].url).toBe("https://meet.google.com/xyz-abcd-efg");
  });
});
