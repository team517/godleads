import { describe, expect, it } from "vitest";
import { addGuests } from "@/components/reuniones/Invitados";
import { destino, mover } from "@/components/reuniones/useOrden";
import { accent, cleanColor, contrast, validLogo } from "../../supabase/functions/_shared/booking-look";
import { withoutGuests } from "../../supabase/functions/_shared/gcal";
import { cleanGuest, splitEmails, freeSlots, type Busy } from "../../supabase/functions/_shared/booking";
import {
  answers, cleanLink, commonSlots, defaultFollow, dueStep, fillStep, linkEventTexts, newLink, pageFor, pickHost, simulate, stepAt, unionSlots,
  type BookingLink, type FollowBooking,
} from "../../supabase/functions/_shared/booking-links";

const at = (s: string) => Date.parse(s), YO = "00000000-0000-4000-8000-000000000001", MARC = "00000000-0000-4000-8000-000000000002", CLARA = "00000000-0000-4000-8000-000000000003";
const ALL = [YO, MARC, CLARA];
const link = (x: Partial<BookingLink> = {}): BookingLink => ({ ...newLink("turnos", { members: ALL }), buffer_min: 0, notice_hours: 0, max_days: 1, week: { "1": [], "2": [["10:00", "11:30"]], "3": [], "4": [], "5": [], "6": [], "7": [] }, ...x });

describe("reparto: primero tú, después tu equipo", () => {
  const now = at("2027-01-11T12:00:00Z");
  const b = (h: string, to: string): Busy => ({ start: at(`2027-01-12T${h}:00Z`), end: at(`2027-01-12T${to}:00Z`) });
  // En Madrid: 10:00, 10:30 y 11:00. En UTC, una hora menos.
  const busy: Record<string, Busy[]> = { [YO]: [b("09:30", "10:30")], [MARC]: [b("10:00", "10:30")], [CLARA]: [b("10:00", "10:30")] };
  const slots = (l: BookingLink, bz = busy) => Object.fromEntries(l.members.map((m) => [m, freeSlots(pageFor(l), l.minutes, bz[m] || [], now)]));
  const who = (l: BookingLink, s: string, by: Record<string, string[]>) => pickHost({ mode: l.mode, order: l.members, free: l.members.filter((m) => by[m].includes(s)) });

  it("una hora solo desaparece cuando estáis ocupados todos", () => {
    const l = link(), by = slots(l), u = unionSlots(by);
    expect(u).toEqual(["2027-01-12T09:00:00.000Z", "2027-01-12T09:30:00.000Z"]);   // las 11:00 están llenas para los tres
    expect(by[YO]).toEqual(["2027-01-12T09:00:00.000Z"]);
  });
  it("si estás libre va para ti; si no, para el siguiente de la lista", () => {
    const l = link(), by = slots(l);
    expect([who(l, "2027-01-12T09:00:00.000Z", by), who(l, "2027-01-12T09:30:00.000Z", by), who(l, "2027-01-12T10:00:00.000Z", by)]).toEqual([YO, MARC, null]);
  });
  it("con varios calendarios, basta con que uno esté ocupado para no molestarte", () => {
    const l = link(), by = slots(l, { ...busy, [YO]: [...busy[YO], b("09:00", "09:15")] });
    expect(by[YO]).toEqual([]);
    expect(who(l, "2027-01-12T09:00:00.000Z", by)).toBe(MARC);
  });
  it("«tú primero» es lo que viene puesto en los enlaces nuevos", () => {
    expect(newLink("turnos", { members: ALL })).toMatchObject({ mode: "prioridad", members: ALL });
    expect(simulate(link(), 4, (i, id) => id === YO && i % 2 === 1)).toEqual([YO, MARC, YO, MARC]);
  });
  it("los otros repartos", () => {
    const p = { order: ALL, free: ALL };
    expect(pickHost({ ...p, mode: "igual", stats: { [YO]: { count: 2, last: 1 }, [MARC]: { count: 1, last: 5 }, [CLARA]: { count: 1, last: 3 } } })).toBe(CLARA);
    expect(pickHost({ ...p, mode: "libre", load: { [YO]: 90, [MARC]: 30, [CLARA]: 60 } })).toBe(MARC);
    const n: Record<string, number> = {};
    for (const id of simulate(link({ mode: "peso", weights: { [YO]: 3 } }), 10, () => false)) n[id!] = (n[id!] || 0) + 1;
    expect(n).toEqual({ [YO]: 6, [MARC]: 2, [CLARA]: 2 });
    expect(pickHost({ ...p, mode: "prioridad", same: true, previous: CLARA })).toBe(CLARA);
    expect(pickHost({ ...p, free: [MARC], mode: "prioridad", same: true, previous: CLARA })).toBe(MARC);
  });
  it("todo el equipo: solo cuando podéis todos, y si falta un calendario, ninguna", () => {
    expect(commonSlots({ a: ["1", "2"], b: ["2", "3"] }, ["a", "b"])).toEqual(["2"]);
    expect(commonSlots({ a: ["1", "2"] }, ["a", "b"])).toEqual([]);
  });
});

describe("preguntas de filtro", () => {
  const questions: BookingLink["questions"] = [
    { id: "q1", kind: "opt", text: "¿Cuántos sois?", options: [{ text: "Más de 10", rule: `m:${MARC}` }, { text: "Entre 2 y 10", rule: "si" }, { text: "Solo yo", rule: "no" }] },
    { id: "q2", kind: "web", text: "¿Tu web?", options: [] },
  ];
  const a = (r: object) => answers({ questions, members: ALL }, r);
  it("deja pasar, manda con la persona elegida o dice que no encaja", () => {
    expect(a({ q1: "Más de 10", q2: "acme.es" })).toMatchObject({ missing: null, fits: true, member: MARC });
    expect(a({ q1: "Solo yo", q2: "https://acme.es/x" })).toMatchObject({ missing: null, fits: false });
    expect([a({ q2: "acme.es" }).missing, a({ q1: "Inventada", q2: "acme.es" }).missing, a({ q1: "Entre 2 y 10", q2: "no tengo" }).missing]).toEqual(["q1", "q1", "q2"]);
  });
  it("si una respuesta decide quién atiende, se pregunta antes de las horas", () => {
    expect(cleanLink({ ...link(), questions, when: "despues" }, ALL).link!.when).toBe("antes");
  });
});

describe("preguntas opcionales y orden", () => {
  it("una opcional se puede dejar en blanco, pero si se contesta, bien", () => {
    const q: BookingLink["questions"] = [{ id: "w", kind: "web", text: "¿Web?", options: [], optional: true }];
    const a = (r: object) => answers({ questions: q, members: ALL }, r);
    expect([a({}).missing, a({ w: "no tengo" }).missing, a({ w: "acme.es" }).list.length, a({}).list.length]).toEqual([null, "w", 1, 0]);
  });
  it("se guarda el orden, y nunca es opcional la que decide quién reserva", () => {
    const o = (rule: string) => [{ text: "a", rule }, { text: "b", rule: "si" }];
    const l = cleanLink({ ...link(), questions: [{ id: "z", kind: "opt", text: "Z", options: o("no"), optional: true }, { id: "a", kind: "opt", text: "A", options: o("si"), optional: true }] }, ALL).link!;
    expect(l.questions.map((q) => [q.id, !!q.optional])).toEqual([["z", false], ["a", true]]);
  });
});

describe("invitados", () => {
  it("entiende listas pegadas de cualquier forma", () => {
    expect(splitEmails("Ana Ruiz <Ana@acme.es>; leo@acme.es,\n mailto:eva@acme.es")).toEqual(["ana@acme.es", "leo@acme.es", "eva@acme.es"]);
    expect(addGuests({ list: ["a@x.es"], text: "A@x.es yo@x.es b@x.es mal" }, "yo@x.es")).toEqual({ next: { list: ["a@x.es", "b@x.es"], text: "mal" }, issue: { kind: "bad", text: "mal" } });
    const r = addGuests({ list: Array.from({ length: 9 }, (_, i) => `p${i}@x.es`), text: "a@x.es b@x.es" }, "");
    expect([r.next.list.length, r.next.text, r.issue?.kind]).toEqual([10, "b@x.es", "max"]);
  });
  it("Seguimiento no los toma por otra reunión", () => {
    const rows = [{ event_uid: "u", attendee_email: "emma@x.es" }, { event_uid: "u", attendee_email: "ana@x.es" }, { event_uid: "v", attendee_email: "ana@x.es" }];
    expect(withoutGuests(rows, [{ event_uid: "u", guests: ["ana@x.es"] }]).map((r) => r.event_uid + r.attendee_email)).toEqual(["uemma@x.es", "vana@x.es"]);
    expect(withoutGuests(rows, [])).toHaveLength(3);
  });
});

describe("colores de la página", () => {
  it("con cualquier color se lee todo", () => {
    for (const c of ["#1D33FD", "#EA580C", "#FFE600", "#FFFFFF", "#000000", "#22C55E", "#808080", "#C026D3", "#7FFFD4"]) {
      const a = accent(c);
      expect(contrast(a.ink, "#FFFFFF"), c).toBeGreaterThanOrEqual(4.5); expect(contrast(a.ink, a.soft), c).toBeGreaterThanOrEqual(4.5);
      expect(contrast(a.inkDark, "#161B2A"), c).toBeGreaterThanOrEqual(4.5); expect(contrast(a.on, a.bg), c).toBeGreaterThanOrEqual(4.2);
    }
    expect([cleanColor("rojo"), cleanColor("#abcdef")]).toEqual(["#1D33FD", "#ABCDEF"]);
  });
  it("solo entran imágenes de verdad y pequeñas", () => {
    expect([validLogo("data:image/png;base64,AAAA"), validLogo("data:image/svg+xml;base64,AAAA"), validLogo("https://x.es/a.png"), validLogo(`data:image/png;base64,${"A".repeat(90_001)}`), validLogo('data:image/png;base64,A" onerror="x')]).toEqual([true, false, false, false, false]);
  });
});

describe("destino al arrastrar", () => {
  const b = [100, 40, 40, 200].reduce<{ top: number; h: number }[]>((l, h) => [...l, { top: l.length ? l.at(-1)!.top + l.at(-1)!.h + 10 : 0, h }], []);
  it("cuenta la altura de cada una", () => {
    expect([destino(b, 0, 0), destino(b, 0, 35), destino(b, 0, 90), destino(b, 0, 999), destino(b, 3, -60), destino(b, 3, -999)]).toEqual([0, 1, 2, 3, 2, 0]);
    expect(mover(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
  });
});

describe("revisión de un enlace", () => {
  const c = (x: object, known = ALL) => cleanLink({ ...link(), ...x }, known);
  it("dice en qué paso está el fallo", () => {
    expect([c({ title: "" }).step, c({ slug: "Hola mundo" }).step, c({ place: "sitio" }).step, c({ members: ["x"] }).step, c({ week: { "1": [["14:00", "09:00"]] } }).step, c({ questions: [{ kind: "opt", text: "¿?", options: [{ text: "a" }] }] }).step]).toEqual([1, 1, 1, 2, 3, 4]);
    expect(c({ questions: [{ kind: "opt", text: "¿?", options: [{ text: "a", rule: "no" }, { text: "b", rule: "no" }] }] }).error).toContain("no encaja nadie");
  });
  it("quita a quien ya no existe y respeta el orden", () => {
    expect(c({ members: [CLARA, "otro", YO] }).link!.members).toEqual([CLARA, YO]);
    expect(c({ type: "uno" }).link!.members).toEqual([YO]);
  });
});

describe("seguimiento", () => {
  const b = (x: Partial<FollowBooking> = {}): FollowBooking => ({ status: "confirmed", start_at: "2027-01-12T16:00:00Z", end_at: "2027-01-12T16:30:00Z", created_at: "2027-01-05T10:00:00Z", outcome: null, outcome_at: null, follow_state: null, ...x });
  const f = { ...defaultFollow(), cal: { on: false } }, sent = { conf: { at: "2027-01-05T10:01:00Z" }, r24: { at: "2027-01-11T16:00:00Z" }, r1: { at: "2027-01-12T15:00:00Z" } };
  it("cada paso sale a su hora y una sola vez", () => {
    expect([dueStep(f, b(), at("2027-01-05T10:01:00Z")), dueStep(f, b({ follow_state: { conf: sent.conf } }), at("2027-01-06T10:00:00Z")), dueStep(f, b({ follow_state: { conf: sent.conf } }), at("2027-01-11T16:01:00Z"))]).toEqual(["conf", null, "r24"]);
    expect(dueStep(f, b({ follow_state: { conf: sent.conf, r24: sent.r24 } }), at("2027-01-12T15:01:00Z"))).toBe("r1");
  });
  it("las gracias, a quien vino; otra hora, a quien no; nada a quien canceló", () => {
    expect(dueStep(f, b({ follow_state: sent }), at("2027-01-13T10:00:00Z"))).toBeNull();
    expect(dueStep(f, b({ follow_state: sent, outcome: "show", outcome_at: "2027-01-12T16:40:00Z" }), at("2027-01-12T17:31:00Z"))).toBe("gr");
    expect(dueStep(f, b({ follow_state: sent, outcome: "no_show", outcome_at: "2027-01-12T16:40:00Z" }), at("2027-01-12T17:00:00Z"))).toBe("nov");
    expect(dueStep(f, b({ status: "cancelled" }), at("2027-01-05T10:01:00Z"))).toBeNull();
  });
  it("si reserva para dentro de un rato, no hay recordatorio del día antes", () => {
    expect(stepAt(f, b({ created_at: "2027-01-12T09:00:00Z" }), "r24")).toBeNull();
  });
  it("si se cambia a hoy mismo, no se manda el «Mañana hablamos»", () => {
    expect(dueStep(f, b({ follow_state: { conf: sent.conf } }), at("2027-01-12T10:00:00Z"))).toBeNull();
    expect(dueStep(f, b({ follow_state: { conf: sent.conf } }), at("2027-01-11T22:00:00Z"))).toBe("r24");
    expect(dueStep(f, b({ follow_state: { conf: sent.conf, r24: sent.r24 } }), at("2027-01-12T15:40:00Z"))).toBeNull();   // «en una hora», a 20 minutos
  });
  it("los textos llevan la hora de quien reservó", () => {
    expect(fillStep("Hola {nombre}, {día} a las {hora}. {tu nombre}", { name: "Emma Clarke", company: null, start_at: "2027-01-12T16:00:00Z", timezone: "Europe/London", lang: "es", host: "Marc", host_tz: "Europe/Madrid" }))
      .toBe("Hola Emma, martes 12 de enero a las 16:00 (hora de Londres). Marc");
  });
});

describe("el evento de Google", () => {
  const { guest } = cleanGuest({ name: "Emma Clarke", email: "Emma@Example.com", company: "Acme", timezone: "Europe/London", lang: "en" }, { ask_phone: false });
  it("va en el idioma de quien reserva, con las dos horas y el enlace para cambiarlo", () => {
    const t = linkEventTexts(link({ title: "Demo" }), guest!, [{ q: "¿Tu web?", a: "acme.com", kind: "web" }, { q: "Equipo", a: "10", kind: "num" }], "2027-01-12T16:00:00Z", "tok", "Europe/Madrid");
    expect(guest!.email).toBe("emma@example.com");
    expect(t.title).toBe("Demo · Emma Clarke");
    expect(t.body).toContain("Tuesday 12 January, 16:00 (London) · 17:00 (Madrid)");
    expect(t.body).toContain("https://www.funnyleads.com/reunion?cita=tok");
    expect(t.body).not.toContain("acme.com");
  });
  it("en grupo no lleva datos de nadie", () => {
    expect(linkEventTexts(link({ type: "grupo", title: "Clase", description: "Hola" }), guest!, [], "2027-01-12T16:00:00Z", "tok", "Europe/Madrid")).toEqual({ title: "Clase", body: "Hola" });
  });
});
