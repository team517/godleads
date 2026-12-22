import { describe, expect, it } from "vitest";
import { afterMove, aiText, badVars, calMail, cleanFollow, defaultFollow, dueStep, fillStep, mergeAi, needEnglish, newStep, readFollow, stepAt, stepIssue, stepText, whenText, withEnglish, withOld, type Follow, type FollowBooking, type FollowStep, type When } from "../../supabase/functions/_shared/booking-follow";

const s = (id: string, when: When, mins: number, o: Partial<FollowStep> = {}): FollowStep => ({ id, when, mins, on: true, subject: null, body: null, ...o });
const F = (...steps: FollowStep[]): Follow => ({ ...defaultFollow(), conf: { on: false, subject: null, body: null }, cal: { on: false }, steps });
const b = (x: Partial<FollowBooking> = {}): FollowBooking => ({ status: "confirmed", start_at: "2027-01-12T16:00:00Z", end_at: "2027-01-12T16:30:00Z", created_at: "2027-01-05T10:00:00Z", outcome: null, outcome_at: null, follow_state: null, timezone: "Europe/Madrid", ...x });
const at = (d: string) => Date.parse(d);
/** Pasa el repaso cada 5 minutos y apunta lo que sale. */
const run = (f: Follow, bk: FollowBooking, from: string, to: string) => { const st = { ...(bk.follow_state || {}) }, out: string[] = []; for (let t = at(from); t <= at(to); t += 300_000) { const id = dueStep(f, { ...bk, follow_state: st }, t); if (id) { st[id] = { at: new Date(t).toISOString() }; out.push(`${id} ${new Date(t).toISOString().slice(5, 16)}`); } } return out; };

describe("pasos a medida", () => {
  it("salen todos, cada uno a su hora y una sola vez", () => {
    expect(run(F(s("a", "antes", 4320), s("b", "antes", 2880), s("c", "antes", 1440), s("d", "antes", 60), s("e", "antes", 30), s("g", "antes", 10)), b(), "2027-01-05T10:00:00Z", "2027-01-13T00:00:00Z"))
      .toEqual(["a 01-09T16:00", "b 01-10T16:00", "c 01-11T16:00", "d 01-12T15:00", "e 01-12T15:30", "g 01-12T15:50"]);
  });
  it("quien reserva con poco tiempo recibe solo los que aún tienen sentido", () => {
    expect(run(F(s("a", "antes", 2880), s("c", "antes", 1440), s("d", "antes", 60), s("e", "antes", 30)), b({ created_at: "2027-01-12T14:00:00Z" }), "2027-01-12T14:00:00Z", "2027-01-12T17:00:00Z")).toEqual(["d 01-12T15:00", "e 01-12T15:30"]);
  });
  it("si se atrasa alguno, no se juntan dos: sale el más cercano a la reunión", () => {
    expect(run(F(s("d", "antes", 60), s("e", "antes", 30)), b(), "2027-01-12T15:30:00Z", "2027-01-12T17:00:00Z")).toEqual(["e 01-12T15:30"]);
  });
  it("un recordatorio añadido tarde no se manda fuera de su hora", () => {
    expect(run(F(s("a", "antes", 4320)), b(), "2027-01-11T00:00:00Z", "2027-01-12T17:00:00Z")).toEqual([]);
    expect(dueStep(F(s("z", "despues", 60)), b({ outcome: "show", outcome_at: "2027-01-12T16:40:00Z" }), at("2027-01-20T10:00:00Z"))).toBeNull();
  });
  it("después: mantienen su distancia aunque se marque tarde que vino", () => {
    const f = F(s("x", "despues", 60), s("y", "despues", 1440));
    expect(run(f, b({ outcome: "show", outcome_at: "2027-01-12T16:20:00Z" }), "2027-01-12T16:20:00Z", "2027-01-15T00:00:00Z")).toEqual(["x 01-12T17:30", "y 01-13T16:30"]);
    expect(run(f, b({ outcome: "show", outcome_at: "2027-01-16T10:00:00Z" }), "2027-01-16T10:00:00Z", "2027-01-19T00:00:00Z")).toEqual(["x 01-16T10:00", "y 01-17T09:00"]);
    expect(run(F(s("n", "novino", 15), s("m", "novino", 1440)), b({ outcome: "no_show", outcome_at: "2027-01-12T16:30:00Z" }), "2027-01-12T16:30:00Z", "2027-01-15T00:00:00Z")).toEqual(["n 01-12T16:45", "m 01-13T16:30"]);
  });
  it("si dice que no viene o se cancela, nada", () => {
    const f = F(s("d", "antes", 60));
    expect([stepAt(f, b({ partstat: "DECLINED" }), "d"), stepAt(f, b({ status: "cancelled" }), "d")]).toEqual([null, null]);
  });
  it("al cambiar la hora, los recordatorios vuelven a empezar", () => { expect(afterMove({ conf: { at: "x" }, r24: { at: "x" }, s1: { at: "x" } })).toEqual({ conf: { at: "x" } }); });
});

describe("que acepte en su calendario", () => {
  const C = (...steps: FollowStep[]): Follow => ({ ...F(...steps), cal: { on: true } });
  const end = "2027-01-12T17:00:00Z", two = [s("a", "antes", 2880), s("d", "antes", 60)];
  it("sale una sola vez: cuatro horas después de reservar o una hora después de confirmar", () => {
    expect(run(C(...two), b(), "2027-01-05T10:00:00Z", end)).toEqual(["cal 01-05T14:00", "a 01-10T16:00", "d 01-12T15:00"]);
    expect(run(C(...two), b({ confirmed_at: "2027-01-05T10:02:00Z" }), "2027-01-05T10:00:00Z", end)[0]).toBe("cal 01-05T11:05");
  });
  it("a quien ya ha aceptado, ha dicho que no o quizá, no", () => {
    for (const partstat of ["ACCEPTED", "DECLINED", "TENTATIVE"]) expect(stepAt(C(...two), b({ partstat }), "cal")).toBeNull();
    expect(stepAt(C(...two), b({ partstat: "NEEDS-ACTION" }), "cal")).not.toBeNull();
  });
  it("de noche espera a las nueve de su zona", () => {
    expect(run(C(), b({ created_at: "2027-01-05T20:00:00Z" }), "2027-01-05T20:00:00Z", end)).toEqual(["cal 01-06T08:00"]);
    expect(run(C(), b({ created_at: "2027-01-05T20:00:00Z", timezone: "America/New_York" }), "2027-01-05T20:00:00Z", end)).toEqual(["cal 01-06T00:00"]);
  });
  it("si la reunión está cerca, si un recordatorio se lo pide a esa hora o si ya es tarde, no sale", () => {
    expect(run(C(), b({ created_at: "2027-01-12T09:00:00Z" }), "2027-01-12T09:00:00Z", end)).toEqual([]);
    expect(run(C(two[0]), b({ created_at: "2027-01-10T10:30:00Z" }), "2027-01-10T10:30:00Z", end)).not.toContain("cal 01-10T14:30");
    expect(dueStep(C(), b(), at("2027-01-08T12:00:00Z"))).toBeNull();
    expect(run(C(), b({ follow_state: { cal: { at: "2027-01-05T14:00:00Z" } } }), "2027-01-05T10:00:00Z", end)).toEqual([]);
  });
  it("va con las indicaciones y distinto si ya nos ha confirmado", () => {
    expect(calMail("aqui", "es").subject).toBe("Te falta un clic para el {día}"); expect(calMail("no", "en").subject).toBe("Accept the invitation for {día}");
    for (const l of ["es", "en"] as const) for (const w of ["aqui", "no"] as const) { const m = calMail(w, l); expect(badVars(m.subject + m.body)).toEqual([]); expect(m.btn).toBe("aceptar"); expect(m.body).toContain("2. "); }
  });
  it("los enlaces de antes lo traen encendido, y se puede apagar", () => { expect([readFollow({}).cal.on, readFollow({ cal: { on: false } }).cal.on]).toEqual([true, false]); });
});

describe("mensajes", () => {
  it("lo borrado se queda borrado, y no se puede activar vacío", () => {
    const f = F(s("d", "antes", 60, { subject: "", body: "" }));
    expect(stepText(f, "d", "es")).toMatchObject({ subject: "", body: "" });
    expect(readFollow(JSON.parse(JSON.stringify(f))).steps[0]).toMatchObject({ subject: "", body: "" });
    expect(cleanFollow(f).error).toBe("Recordatorio de 1 hora antes: escribe el asunto.");
    expect(cleanFollow(F(s("d", "antes", 60, { on: false, body: "" })))).toMatchObject({ error: null, follow: { steps: [{ body: null }] } });
  });
  it("el texto de fábrica va con el momento elegido", () => {
    const t = (m: number) => stepText(F(s("d", "antes", m)), "d", "es");
    expect([t(1440).subject, t(60).subject, t(4320).subject, t(30).subject]).toEqual(["Recuerda: mañana tenemos reunión", "Recuerda: empezamos en una hora", "Recuerda: tenemos reunión el {día}", "Recuerda: nos vemos a las {hora}"]);
    expect([t(30).btn, t(2880).btn]).toEqual(["entrar", "confirmar"]);
  });
  it("todas las variables se rellenan, y una mal escrita se avisa", () => {
    const v = { name: "Emma Clarke", company: "Acme", start_at: "2027-01-12T16:00:00Z", timezone: "Europe/Madrid", lang: "es" as const, host: "Marc", host_tz: "Europe/Madrid", title: "Demo", minutes: 30, link: "https://meet.google.com/x" };
    expect(fillStep("{Nombre}|{nombre completo}|{empresa}|{dia}|{hora}|{duración}|{reunion}|{enlace}|{tu nombre}|{otra}", v)).toBe("Emma|Emma Clarke|Acme|martes 12 de enero|17:00|30 minutos|Demo|https://meet.google.com/x|Marc|{otra}");
    expect(fillStep("Hola {nombre}", { ...v, first: "{hora}" })).toBe("Hola {hora}");
    expect(badVars("{nombre} {nombr} {Día} {nombr}")).toEqual(["{nombr}"]);
    expect(stepIssue(F(s("d", "antes", 60, { body: "Hola {nombr}" })), "d")).toMatchObject({ field: "body" });
  });
  it("dos a la misma hora no; uno nuevo busca un hueco libre", () => {
    expect(cleanFollow(F(s("a", "antes", 60), s("b", "antes", 60))).error).toContain("Ya tienes otro".toLowerCase().slice(0, 5));
    let f = F(); for (let i = 0; i < 10; i++) f = { ...f, steps: [...f.steps, newStep(f, "antes")] };
    expect(new Set(f.steps.map((x) => x.mins)).size).toBe(10); expect(cleanFollow(f).error).toBeNull();
    expect(whenText(f.steps[2])).toBe("30 minutos antes");
  });
});

describe("español e inglés", () => {
  const T = (x: string) => ({ subject: `S ${x}`, body: `B ${x}` });
  it("cada uno recibe su idioma; sin traducción, el texto del dueño", () => {
    const f = F(s("a", "antes", 60, { ...T("es") }), s("b", "antes", 30, { ...T("es"), en: T("en") }), s("c", "antes", 1440));
    expect(["a", "b", "c"].map((id) => stepText(f, id, "en").subject)).toEqual(["S es", "S en", "Reminder: we meet tomorrow"]);
    expect(stepText(f, "b", "es").subject).toBe("S es");
    expect([stepText(f, "a", "en"), stepText(f, "b", "en")].map((t) => [t.lang, t.cta])).toEqual([["es", "Entrar en la reunión"], ["en", "Join the meeting"]]);
    expect(needEnglish(f)).toEqual(["a"]);
    expect(needEnglish(withEnglish(f, { a: T("x") }))).toEqual([]);
    expect(readFollow(JSON.parse(JSON.stringify(withEnglish(f, { a: T("x") })))).steps.find((x) => x.id === "a")!.en).toEqual({ ...T("x"), auto: true });
  });
  it("el inglés también se revisa", () => {
    expect(cleanFollow(F(s("a", "antes", 60, { ...T("es"), en: { subject: "Hi", body: "" } }))).error).toBe("Recordatorio de 1 hora antes: en inglés: escribe el mensaje.");
    expect(cleanFollow(F(s("a", "antes", 60, { subject: "Mira {cambiar}", body: "x" }))).error).toContain("los enlaces van en el mensaje");
  });
});

describe("lo que escribe Funny", () => {
  const ok = (x = "") => ({ subject: `Recuerda ${x}`, body: "El {día} a las {hora}. {cambiar}" });
  it("cambia solo los apartados que ha escrito y arregla los nombres de las variables", () => {
    const f = mergeAi(defaultFollow(), { steps: [{ when: "antes", mins: 2880, es: ok(), en: { subject: "Reminder", body: "On {day} at {time}. {reschedule}" } }, { when: "antes", mins: 2880, es: ok(), en: ok() }, { when: "luego", mins: 60 }, { when: "antes", mins: 5 }] })!;
    expect(f.steps.map((x) => [x.when, x.mins])).toEqual([["antes", 2880], ["despues", 60], ["despues", 4320], ["novino", 15]]);
    expect(f.steps[0].en).toEqual({ subject: "Reminder", body: "On {día} at {hora}. {cambiar}", auto: true });
    expect(cleanFollow(f).error).toBeNull();
    expect(mergeAi(defaultFollow(), { steps: [] })).toBeNull(); expect(mergeAi(defaultFollow(), null)).toBeNull();
  });
  it("lo que no se puede mandar tal cual no se usa: sale el texto de fábrica", () => {
    for (const bad of [{ subject: "", body: "x" }, { subject: "x", body: "Hola {cliente}" }, { subject: "Nos vemos mañana", body: "x" }, { subject: "x", body: "See you tomorrow" }, { subject: "{enlace}", body: "x" }, { subject: "x", body: "https://otro.com" }]) expect(aiText(bad)).toBeNull();
    expect(aiText({ subject: "x", body: "A las 10 de la mañana" })).not.toBeNull();
    expect(aiText({ subject: "x", body: "See you tomorrow, https://mio.com" }, true)).not.toBeNull();
    const f = mergeAi(defaultFollow(), { steps: [{ when: "antes", mins: 2880, es: { subject: "Mañana", body: "x" }, en: ok() }] })!;
    expect(f.steps[0]).toMatchObject({ subject: null, body: null }); expect(f.steps[0].en).toBeUndefined();
  });
});

describe("lo guardado de antes", () => {
  it("un enlace con los cinco pasos fijos conserva lo que tenía", () => {
    const f = readFollow({ r24: { on: false, subject: "Hola", body: null }, crm: { on: false } });
    expect(f.steps.map((x) => [x.id, x.on])).toEqual([["r24", false], ["r1", true], ["gr", true], ["toc", false], ["nov", true]]);
    expect([f.steps[0].subject, f.crm.on]).toEqual(["Hola", false]);
  });
  it("un panel sin recargar ni se rompe ni borra los pasos nuevos", () => {
    const f = { ...defaultFollow(), steps: [...defaultFollow().steps, s("nuevo", "antes", 30)] }, old = withOld(f) as Follow & Record<string, { on: boolean }>;
    expect(old.r24.on).toBe(true);
    const back = readFollow({ ...old, r24: { on: false, subject: null, body: null } });
    expect(back.steps.find((x) => x.id === "r24")!.on).toBe(false); expect(back.steps.some((x) => x.id === "nuevo")).toBe(true); expect("r24" in back).toBe(false);
  });
  it("con basura no revienta", () => {
    expect(readFollow({ steps: [null, { id: "__proto__", mins: 5 }, { mins: "x" }, { id: "conf", mins: 1e9, when: "?" }] }).steps.map((x) => x.mins)).toEqual([43200, 10]);
    expect(readFollow({ steps: [] }).steps).toEqual([]);
  });
});
