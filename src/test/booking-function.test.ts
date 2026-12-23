/* eslint-disable @typescript-eslint/no-explicit-any */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";

/* La función `booking` de verdad, de principio a fin, con una base de datos en memoria y un Google
   Calendar simulado (las llamadas a Unipile). Lo que se comprueba es lo que no se puede equivocar: que no
   haya dos reuniones a la misma hora, que cada uno reciba la suya y que la cita llegue al seguimiento. */

type Row = Record<string, any>;
const db: Record<string, Row[]> = {};
let seq = 0;
const uuid = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`;
function table(name: string) {
  const rows = (db[name] ||= []);
  let op: "select" | "insert" | "update" | "upsert" | "delete" = "select", payload: any, conflict = "id", head = false;
  const f: ((r: Row) => boolean)[] = [];
  let lim = Infinity;
  const cmp = (a: any, b: any) => (typeof a === "string" && /^\d{4}-/.test(a) ? Date.parse(a) - Date.parse(b) : a > b ? 1 : a < b ? -1 : 0);
  const run = () => {
    const hit = () => rows.filter((r) => f.every((x) => x(r)));
    if (op === "insert") return (Array.isArray(payload) ? payload : [payload]).map((x: Row) => { const r = { id: uuid(), created_at: new Date().toISOString(), ...(name === "bookings" ? { manage_token: uuid(), status: "pending", moves: 0, follow_state: {}, partstat: "NEEDS-ACTION", outcome: null, confirmed_at: null } : name === "booking_members" ? { removed: false, week: null, timezone: null, photo: null, invite_token: null } : name === "booking_calendars" ? { last_error: null } : {}), ...x }; rows.push(r); return r; });
    if (op === "upsert" && Array.isArray(payload)) return payload.map((x: Row) => { const old = rows.find((r) => conflict.split(",").every((c) => r[c] === x[c])); if (old) return Object.assign(old, x); const r = { id: uuid(), ...x }; rows.push(r); return r; });
    if (op === "upsert") {
      const k = conflict.split(","), old = rows.find((r) => k.every((c) => r[c] === payload[c]));
      if (old) { Object.assign(old, payload); return [old]; }
      const r = { id: uuid(), created_at: new Date().toISOString(), ...payload }; rows.push(r); return [r];
    }
    const h = hit();
    if (op === "update") h.forEach((r) => Object.assign(r, payload));
    if (op === "delete") db[name] = rows.filter((r) => !h.includes(r));
    return h.slice(0, lim);
  };
  const copy = (r?: Row) => (r ? { ...r } : null);
  const res = () => (dbDown === name && op === "select" ? { data: null, count: null, error: { message: "timeout" } } : null);
  const q: any = {
    select: (_c?: string, o?: { head?: boolean }) => { head = !!o?.head; return q; },
    insert: (p: any) => { op = "insert"; payload = p; return q; }, update: (p: any) => { op = "update"; payload = p; return q; }, delete: () => { op = "delete"; return q; },
    upsert: (p: any, o?: { onConflict: string }) => { op = "upsert"; payload = p; conflict = o?.onConflict || "user_id"; return q; },
    eq: (c: string, v: any) => { f.push((r) => (/_at$/.test(c) ? cmp(r[c], v) === 0 : r[c] === v)); return q; },
    neq: (c: string, v: any) => { f.push((r) => r[c] !== v); return q; }, in: (c: string, v: any[]) => { f.push((r) => v.includes(r[c])); return q; },
    or: () => { f.push((r) => !r.sending_at || Date.parse(r.sending_at) < Date.now() - 600_000); return q; },
    overlaps: (c: string, v: any[]) => { f.push((r) => (r[c] || []).some((x: any) => v.includes(x))); return q; }, lt: (c: string, v: any) => { f.push((r) => cmp(r[c], v) < 0); return q; },
    gt: (c: string, v: any) => { f.push((r) => cmp(r[c], v) > 0); return q; },
    order: () => q, limit: (n: number) => { lim = n; return q; },
    maybeSingle: async () => ({ data: copy(run()[0]), error: null }), single: async () => ({ data: copy(run()[0]), error: null }),
    then: (ok: any, ko: any) => { const bad = res(); if (bad) return Promise.resolve(bad).then(ok, ko); const d = run(); return Promise.resolve({ data: head ? null : d.map((x) => ({ ...x })), count: d.length, error: null }).then(ok, ko); },
  };
  return q;
}
const HOST = "11111111-1111-4111-8111-111111111111";
const client = {
  from: table,
  rpc: async (_n: string, p: Row) => {   // misma regla que public.booking_hold
    const holds = (db.booking_holds ||= []), buf = p.p_buffer_min * 60_000;
    if (holds.some((h) => h.member_id === p.p_member && Date.parse(h.start_at) < Date.parse(p.p_end) + buf && Date.parse(h.end_at) > Date.parse(p.p_start) - buf)) return { data: null, error: null };
    const id = uuid(); holds.push({ id, member_id: p.p_member, start_at: p.p_start, end_at: p.p_end, expires_at: new Date(Date.now() + 180_000).toISOString() });
    return { data: id, error: null };
  },
  auth: { getUser: async () => ({ data: { user: session ? { id: session, email: "x@x.es" } : null } }), admin: { getUserById: async () => ({ data: { user: { email: "yo@mio.es" } } }) } },
};
let session: string | null = null;

/* ---- Google Calendar de mentira ---- */
let events: Row[] = [];
let calls: { method: string; path: string; json: any }[] = [];
let down = false, dropAfterCreate = false, downAcc = "", dbDown = "", noCancel = false;
let onSeat: (() => Promise<void>) | null = null;
let onRead: ((acc: string) => Promise<void> | void) | null = null;
let refuse: ((q: URLSearchParams) => boolean) | null = null;
let asked: Row[] = [], aiSays: any = null;
let mails: { from: string; to: string; subject: string; html: string }[] = [];
const fakeFetch = async (u: any, o: any = {}) => {
  const url = new URL(String(u)), method = o.method || "GET", body = o.body ? JSON.parse(o.body) : null;
  if (url.hostname === "x.supabase.co") return new Response("{}");
  if (url.hostname === "api.deepseek.com") { asked.push(body); return aiSays === null ? new Response("{}", { status: 500 }) : new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(typeof aiSays === "function" ? aiSays(JSON.parse(body.messages[1].content)) : aiSays) } }] })); }
  const [, acc, path] = /^\/v2\/(acc_\w+)(\/.*)$/.exec(url.pathname) || [null, "", url.pathname];
  calls.push({ method, path: `${acc}${path}`, json: body });
  const res = (b: any, s = 200) => new Response(s === 204 ? null : JSON.stringify(b), { status: s });
  if (down || acc === downAcc) return res({ title: "caído" }, 503);
  if (path === "/calendars") return res({ data: [{ id: "main", is_owned_by_user: true, is_default: true, timezone: "Europe/Madrid" }, { id: "personal", is_owned_by_user: true, timezone: "Europe/Madrid" }, { id: "festivos", is_owned_by_user: false }] });
  if (/accounts\/acc_/.test(path)) return method === "DELETE" ? res(null, 204) : res({ created_at: new Date().toISOString(), email: "nuevo@equipo.es" });
  const m = /^\/calendars\/([^/]+)\/events(?:\/([^/]+))?(\/cancel)?$/.exec(path)!;
  if (method === "GET" && !m[2] && refuse?.(url.searchParams)) return res({ type: "api/invalid_parameters", title: "Bad" }, 400);
  if (method === "GET" && !m[2]) { await onRead?.(acc); return res({ data: events.filter((e) => e.calendar === m[1] && (e.acc || "acc_1") === acc && !e.is_cancelled) }); }
  if (method === "GET") return m[2] ? (events.some((e) => e.id === m[2]) ? await (async () => { const r = res(events.find((e) => e.id === m[2])); await onSeat?.(); return r; })() : res({ title: "no" }, 404)) : res({ data: events.filter((e) => e.calendar === m[1] && (e.acc || "acc_1") === acc && !e.is_cancelled) });
  if (method === "POST" && !m[2]) {
    const e = { ...body, acc, calendar: m[1], id: `ev${events.length + 1}`, ical_uid: `uid${events.length + 1}@google.com`, conference: body.conference ? { provider: "google_meet", url: "https://meet.google.com/abc-defg-hij" } : null };
    events.push(e);
    if (dropAfterCreate) throw new TypeError("network");
    return res(e, 201);
  }
  const e = events.find((x) => x.id === m[2]);
  if (!e) return res({ title: "no existe" }, 404);
  if (m[3]) { if (noCancel && acc === "acc_1") return res({ title: "no" }, 403); e.is_cancelled = true; return res(null, 204); }
  Object.assign(e, body); return res(e);
};

let handler: (r: Request) => Promise<Response>;
function load() {
  // esbuild como programa aparte: dentro de jsdom no arranca.
  const out = execFileSync(resolve(__dirname, "../../node_modules/.bin/esbuild"), [
    resolve(__dirname, "../../supabase/functions/booking/index.ts"), "--bundle", "--format=esm", "--platform=neutral", "--external:https://*", "--external:npm:*",
  ], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })
    .replace(/import \{ serve \} from "https:[^"]+";/, "const serve = globalThis.__serve;")
    .replace(/import \{ createClient[^}]*\} from "npm:[^"]+";/g, (_s) => "")
    .replace(/createClient\d?\(/g, "globalThis.__client(")
    .replace(/async function sendSmtpReply\(/, "const sendSmtpReply = (...a) => globalThis.__mail(...a);\nasync function __smtp(");
  Object.assign(globalThis, {
    __serve: (h: any) => { handler = h; }, __client: () => client,
    __mail: async (_h: any, _p: any, _u: any, _w: any, from: string, to: string, subject: string, html: string) => { mails.push({ from, to, subject, html }); return { ok: true }; },
    Deno: { env: { get: (k: string) => ({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "svc", SUPABASE_ANON_KEY: "anon", REPORTS_CRON_SECRET: "cron" } as Row)[k] } },
  });
  new Function(out)();   // el paquete no exporta nada: solo llama a serve()
}
const call = async (body: Row, o: { ip?: string; auth?: string } = {}) => {
  const r = await handler(new Request("https://x/booking", { method: "POST", body: JSON.stringify(body), headers: { "x-forwarded-for": o.ip || "1.1.1.1", ...(o.auth ? { Authorization: `Bearer ${o.auth}` } : {}) } }));
  return { status: r.status, ...(await r.json()) } as any;
};
const emma = { name: "Emma Clarke", email: "emma@example.com", company: "Acme Ltd", timezone: "Europe/London", lang: "en" };
const ME = "aaaaaaaa-0000-4000-8000-000000000001", MARC = "aaaaaaaa-0000-4000-8000-000000000002", CLARA = "aaaaaaaa-0000-4000-8000-000000000003";
const LINK = "bbbbbbbb-0000-4000-8000-000000000001";
const cal = (member_id: string, account_id: string, calendar_id: string, o: Row = {}) => ({ id: uuid(), user_id: HOST, member_id, account_id, account_email: `${account_id}@equipo.es`, calendar_id, name: calendar_id, timezone: "Europe/Madrid", writable: true, check_busy: true, is_target: calendar_id === "main", last_error: null, ...o });
const busy = (acc: string, from: string, to: string, calendar = "main") => events.push({ id: `b${events.length}`, acc, calendar, transparency: "opaque", start: { type: "datetime", date_time: from, timezone: "UTC" }, end: { type: "datetime", date_time: to, timezone: "UTC" } });
const link = (o: Row = {}, row: Row = {}) => { db.booking_links = [{ id: LINK, user_id: HOST, slug: "demo", type: "turnos", is_main: true, active: true, ...row, config: { title: "Demo", minutes: 30, place: "meet", members: [ME, MARC], mode: "prioridad", buffer_min: 0, notice_hours: 1, max_days: 20, timezone: "Europe/Madrid", week: { "2": [["16:00", "19:00"]] }, questions: [], follow: { conf: { on: false } }, ...o } }]; };
const adm = (body: Row) => { session = HOST; return call(body, { auth: "jwt" }); };
const START = "2027-01-12T16:00:00.000Z";   // 17:00 en Madrid, 16:00 en Londres

beforeEach(() => {
  vi.useRealTimers();
  vi.useFakeTimers({ now: Date.parse("2027-01-11T08:00:00Z"), toFake: ["Date"] });
  for (const k of Object.keys(db)) delete db[k];
  seq = 0; events = []; calls = []; down = false; dropAfterCreate = false; downAcc = ""; dbDown = ""; noCancel = false; onRead = null; onSeat = null; refuse = null; mails = []; session = null;
  vi.stubGlobal("fetch", fakeFetch);
  db.user_roles = [{ user_id: HOST, role: "admin" }];
  db.linkedin_platform = [{ id: true, api_key: "k" }];
  db.gcal_connections = [{ user_id: HOST, auth_type: "unipile", unipile_account_id: "acc_1", unipile_calendar_id: "main", timezone: "Europe/Madrid", calendar_email: "Yo@Mio.es" }];
  db.booking_members = [
    { id: ME, user_id: HOST, name: "Yo", photo: null, is_owner: true, removed: false, position: 0, week: null, timezone: null, invite_token: null },
    { id: MARC, user_id: HOST, name: "Marc", photo: null, is_owner: false, removed: false, position: 1, week: null, timezone: null, invite_token: null },
  ];
  db.booking_calendars = [cal(ME, "acc_1", "main", { account_email: "yo@mio.es" }), cal(ME, "acc_1", "personal"), cal(MARC, "acc_2", "main")];
  db.email_accounts = [{ id: "cccccccc-0000-4000-8000-000000000001", user_id: HOST, email: "yo@mio.es", status: "connected", signature_html: "<b>Firma</b>" }];
  link();
  if (!handler) load();
});

describe("reparto: tú primero y, si estás ocupado, un trabajador", () => {
  it("si estás libre, la reunión es tuya: evento con Meet en tu calendario y aviso al invitado", async () => {
    expect((await call({ action: "slots" })).slots).toContain(START);
    const r = await call({ action: "book", ...emma, start: START });
    expect(r.booking).toMatchObject({ status: "confirmed", start_at: START, meeting_url: "https://meet.google.com/abc-defg-hij", timezone: "Europe/London", host_timezone: "Europe/Madrid", hosts: [{ name: "Yo" }] });
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.path).toBe("acc_1/calendars/main/events");
    expect(post.json).toMatchObject({ attendees: [{ email: "emma@example.com" }], conference: { provider: "google_meet" }, notify: "all", transparency: "opaque", start: { date_time: START, timezone: "UTC" } });
    expect(post.json.body).toContain("16:00 (London) · 17:00 (Madrid)");
    expect(db.gcal_meetings[0]).toMatchObject({ event_uid: "uid1@google.com", attendee_email: "emma@example.com", attendee_timezone: "Europe/London", organizer_email: "yo@mio.es", skip: true, booking_url: "https://www.funnyleads.com/reunion" });
    expect(db.crm_contacts[0]).toMatchObject({ email: "emma@example.com", stage: "reunion", company: "Acme Ltd" });
    expect(db.crm_activities[0].text).toContain("con Yo");
  });
  it("tú ocupado: la hora sigue saliendo y va a Marc", async () => {
    busy("acc_1", "2027-01-12T16:00:00Z", "2027-01-12T17:00:00Z");
    expect((await call({ action: "slots" })).slots).toContain(START);
    const r = await call({ action: "book", ...emma, start: START });
    expect(r.booking.hosts).toEqual([{ name: "Marc", photo: null }]);
    expect(calls.find((c) => c.method === "POST")!.path).toBe("acc_2/calendars/main/events");
  });
  it("cualquiera de tus calendarios te ocupa (también el personal), y uno apagado no", async () => {
    busy("acc_1", "2027-01-12T16:00:00Z", "2027-01-12T17:00:00Z", "personal");
    expect((await call({ action: "book", ...emma, start: START })).booking.hosts[0].name).toBe("Marc");
    db.booking_calendars[1].check_busy = false; db.booking_busy_cache = [];
    expect((await call({ action: "book", ...emma, email: "b@example.com", start: START })).booking.hosts[0].name).toBe("Yo");
  });
  it("solo desaparece la hora cuando estáis ocupados todos", async () => {
    busy("acc_1", "2027-01-12T16:00:00Z", "2027-01-12T17:00:00Z"); busy("acc_2", "2027-01-12T16:00:00Z", "2027-01-12T16:30:00Z");
    const { slots } = await call({ action: "slots" });
    expect(slots).not.toContain(START);
    expect(slots).toContain("2027-01-12T16:30:00.000Z");
    expect((await call({ action: "book", ...emma, start: START })).code).toBe("slot_taken");
  });
  it("tres a la vez a la misma hora: una para ti, otra para Marc y la tercera se queda sin sitio", async () => {
    const r = await Promise.all(["a", "b", "c"].map((x) => call({ action: "book", ...emma, email: `${x}@example.com`, start: START }, { ip: x })));
    expect(r.map((x) => x.status).sort()).toEqual([200, 200, 409]);
    expect(events.map((e) => e.acc).sort()).toEqual(["acc_1", "acc_2"]);
    expect((await call({ action: "slots" })).slots).not.toContain(START);
  });
  it("si el calendario de uno no responde, siguen saliendo las horas del otro; si fallan todos, ninguna", async () => {
    downAcc = "acc_1";
    expect((await call({ action: "slots" })).slots).toContain(START);
    expect((await call({ action: "book", ...emma, start: START })).booking.hosts[0].name).toBe("Marc");
    down = true; db.booking_busy_cache = [];
    expect(await call({ action: "slots" })).toMatchObject({ status: 503, code: "calendar" });
  });
  it("si Google rechaza un filtro de la lista se pide de otra manera, y lo que se repite sigue ocupando", async () => {
    const free = async () => { db.booking_busy_cache = []; return (await call({ action: "slots" })).slots as string[]; };
    refuse = (q) => q.has("limit") && Number(q.get("limit")) > 50; expect(await free()).toContain(START);
    refuse = (q) => q.has("is_cancelled"); expect(await free()).toContain(START);
    refuse = (q) => q.has("expand_recurring"); expect(await free()).toContain(START);
    for (const acc of ["acc_1", "acc_2"]) { busy(acc, "2026-12-29T16:00:00Z", "2026-12-29T16:30:00Z"); events[events.length - 1].recurrence = ["RRULE:FREQ=WEEKLY;BYDAY=TU"]; }
    expect(await free()).not.toContain(START);
    refuse = () => true; db.booking_busy_cache = [];
    expect(await call({ action: "slots" })).toMatchObject({ status: 503, code: "calendar" });
  });
  it("horario propio: Marc solo atiende a partir de las 18", async () => {
    db.booking_members[1].week = { "2": [["18:00", "19:00"]] }; db.booking_members[1].timezone = "Europe/Madrid";
    busy("acc_1", "2027-01-12T15:00:00Z", "2027-01-12T18:00:00Z");
    expect((await call({ action: "slots" })).slots.filter((x: string) => x.startsWith("2027-01-12"))).toEqual(["2027-01-12T17:00:00.000Z", "2027-01-12T17:30:00.000Z"]);
  });
  it("a partes iguales: se van alternando", async () => {
    link({ mode: "igual" });
    const who: string[] = [];
    for (const [i, h] of ["15:00", "15:30", "16:00", "16:30"].entries()) { vi.setSystemTime(Date.now() + 1000); who.push((await call({ action: "book", ...emma, email: `p${i}@example.com`, start: `2027-01-12T${h}:00.000Z` }, { ip: `9.${i}` })).booking.hosts[0].name); }
    expect(who).toEqual(["Yo", "Marc", "Yo", "Marc"]);
  });
});

describe("reservar", () => {
  it("si se corta la red justo al crearlo, encuentra el evento y no lo duplica", async () => {
    dropAfterCreate = true;
    const r = await call({ action: "book", ...emma, start: START });
    expect(r.booking?.status).toBe("confirmed");
    expect(events).toHaveLength(1);
    expect(db.bookings[0].event_id).toBe("ev1");
  });
  it("fuera del horario no se puede", async () => { expect((await call({ action: "book", ...emma, start: "2027-01-12T08:00:00.000Z" })).code).toBe("slot_taken"); });
  it("si el navegador rellena solo una casilla escondida, reserva igual", async () => {
    const r = await call({ action: "book", ...emma, start: START, website: "acme.com" });
    expect(r.booking?.status).toBe("confirmed"); expect(events).toHaveLength(1);
  });
  it("con el mismo correo se puede reservar todas las veces que haga falta", async () => {
    link({ week: { "2": [["10:00", "19:00"]] }, members: [ME] });
    for (let i = 0; i < 9; i++) expect((await call({ action: "book", ...emma, start: new Date(Date.parse(START) - i * 30 * 60_000).toISOString() })).booking?.status).toBe("confirmed");
    expect(events).toHaveLength(9);
  });
  it("si se repite la misma petición es la misma reunión, no otra; desde otro sitio, no se enseña", async () => {
    const a = await call({ action: "book", ...emma, start: START }), b = await call({ action: "book", ...emma, start: START });
    expect(b.booking.token).toBe(a.booking.token); expect(events).toHaveLength(1);
    link({ members: [ME] }); expect((await call({ action: "book", ...emma, start: START }, { ip: "9" })).code).toBe("slot_taken");
  });
  it("con una zona horaria rara, usa la del enlace; y un robot que llena la agenda se para", async () => {
    expect((await call({ action: "book", ...emma, timezone: "Marte/Norte", start: START })).booking.timezone).toBe("Europe/Madrid");
    db.bookings = Array.from({ length: 40 }, (_, i) => ({ ...db.bookings[0], id: `b${i}`, start_at: "2027-03-01T10:00:00Z", end_at: "2027-03-01T10:30:00Z" }));
    expect((await call({ action: "book", ...emma, start: START })).code).toBe("too_many");
  });
  it("si una respuesta no encaja, no reserva y lo explica", async () => {
    link({ nofit_text: "Hace falta más de 3000€", en: { "Hace falta más de 3000€": "You need more than €3000" }, questions: [{ id: "q", kind: "opt", text: "¿Seguimos?", options: [{ text: "Sí", rule: "si" }, { text: "No", rule: "no" }] }] });
    const r = await call({ action: "book", ...emma, start: START, answers: { q: "No" } });
    expect(r.nofit).toMatchObject({ text: "Hace falta más de 3000€", text_en: "You need more than €3000" }); expect(events).toHaveLength(0);
    expect((await call({ action: "book", ...emma, start: START, answers: { q: "Sí" } })).booking.status).toBe("confirmed");
  });
  it("no retrocede en el CRM a quien ya es cliente", async () => {
    db.crm_contacts = [{ id: "c1", user_id: HOST, email: emma.email, stage: "cliente", name: "Emma" }];
    await call({ action: "book", ...emma, start: START });
    expect(db.crm_contacts).toHaveLength(1);
    expect(db.crm_contacts[0].stage).toBe("cliente");
  });
});

describe("invitados y diseño", () => {
  const G = { ...emma, name: undefined, first: "María José", last: "Ruiz", lang: "es", guests: ["Ana@Acme.es", "ana@acme.es", "leo@acme.es", emma.email, "yo@mio.es"] };
  it("los invitados van en la invitación de Google, sin repetir y sin ti", async () => {
    link({ follow: {} });
    const r = await call({ action: "book", ...G, start: START });
    expect(r.booking).toMatchObject({ name: "María José Ruiz", first: "María José", guests: ["ana@acme.es", "leo@acme.es", "yo@mio.es"] });
    expect(events[0].attendees.map((a: Row) => a.email)).toEqual([emma.email, "ana@acme.es", "leo@acme.es"]);
    expect(mails[0].html).toContain("Hola María José,");
    expect(mails.map((m) => m.to)).toEqual([emma.email]);
    expect(db.crm_activities[0].text).toContain("Invita también a ana@acme.es, leo@acme.es");
  });
  it("siguen invitados si la reunión cambia de hora o pasa a otra persona", async () => {
    const { booking } = await call({ action: "book", ...G, start: START });
    await call({ action: "reschedule", token: booking.token, start: "2027-01-12T17:00:00.000Z" });
    expect(events[0].attendees).toHaveLength(3);
    await adm({ action: "transfer", id: db.bookings[0].id, member_id: MARC });
    expect(events.at(-1)).toMatchObject({ acc: "acc_2" });
    expect(events.at(-1)!.attendees.map((a: Row) => a.email)).toEqual([emma.email, "ana@acme.es", "leo@acme.es", "yo@mio.es"]);
  });
  it("si uno está mal escrito o son demasiados, no se reserva", async () => {
    expect((await call({ action: "book", ...G, guests: ["ana@"], start: START })).code).toBe("bad_guests");
    expect((await call({ action: "book", ...G, guests: Array.from({ length: 11 }, (_, i) => `p${i}@acme.es`), start: START })).code).toBe("bad_guests");
    expect((await call({ action: "book", ...G, last: " ", start: START })).code).toBe("bad_last");
    expect(events).toHaveLength(0);
  });
  it("con los invitados apagados, o en grupo, no se cuela ninguno", async () => {
    link({ ask_guests: false });
    await call({ action: "book", ...G, start: START });
    link({ seats: 5, members: [MARC] }, { type: "grupo" });
    expect((await call({ action: "info" })).ask_guests).toBe(false);
    await call({ action: "book", ...G, email: "z@example.com", start: "2027-01-12T17:00:00.000Z" }, { ip: "3" });
    expect(events.map((e) => e.attendees.length)).toEqual([1, 1]);
  });
  it("por decidir: los invitados no reciben nada hasta que aceptas", async () => {
    link({ nofit: "yo", members: [ME], questions: [{ id: "a", kind: "opt", text: "¿?", options: [{ text: "Sí", rule: "si" }, { text: "No", rule: "no" }] }] });
    await call({ action: "book", ...G, start: START, answers: { a: "No" } });
    expect(events).toHaveLength(0);
    await adm({ action: "approve", id: db.bookings[0].id });
    expect(events[0].attendees.map((a: Row) => a.email)).toContain("leo@acme.es");
  });
  it("guarda el logo, aunque pese, y lo enseña en la página y en la cita; los correos salen con su color", async () => {
    const logo = `data:image/png;base64,${"A".repeat(80_000)}`;
    db.booking_links = [];
    const l = { type: "turnos", title: "Demo", slug: "demo", minutes: 30, members: [ME], timezone: "Europe/Madrid", week: { "2": [["16:00", "19:00"]] }, active: true, logo, brand: " Brisa ", color: "#ea580c", faces: false, follow: { conf: { on: true, btn: "cita" } } };
    expect((await adm({ action: "save_link", link: l })).link).toMatchObject({ logo, brand: "Brisa", color: "#EA580C" });
    session = null;
    expect(await call({ action: "info" })).toMatchObject({ logo, brand: "Brisa", color: "#EA580C", hosts: [], ask_guests: true });
    const { booking } = await call({ action: "book", ...emma, start: START });
    expect((await call({ action: "manage", token: booking.token })).booking).toMatchObject({ logo, color: "#EA580C" });
    expect(mails[0].html).toContain("background:#EA580C");
    expect(await adm({ action: "save_link", link: { ...l, slug: "b", logo: "https://x.es/a.png" } })).toMatchObject({ code: "invalid", step: 5 });
  });
  it("un enlace de antes, sin nada de esto guardado, sigue funcionando", async () => {
    expect(await call({ action: "info" })).toMatchObject({ logo: null, brand: null, color: "#1D33FD", ask_guests: true, ask_company: true, ask_notes: true });
    expect((await call({ action: "book", ...emma, start: START })).booking).toMatchObject({ first: "Emma", guests: [] });
  });
});

describe("preguntas antes de reservar", () => {
  const Q = [{ id: "a", kind: "opt", text: "¿Cuántos sois?", options: [{ text: "Más de 10", rule: "si" }, { text: "Solo yo", rule: "no" }] }];
  it("la página no enseña qué respuesta descarta", async () => {
    link({ questions: Q });
    const i = await call({ action: "info" });
    expect(i.questions).toEqual([{ id: "a", kind: "opt", text: "¿Cuántos sois?", options: ["Más de 10", "Solo yo"], optional: false }]);
    expect(JSON.stringify(i)).not.toContain("rule");
  });
  it("quien no encaja no ve horas ni puede saltárselo", async () => {
    link({ questions: Q, nofit: "gracias", nofit_text: "Gracias" });
    expect((await call({ action: "slots" })).code).toBe("bad_answer");
    expect(await call({ action: "slots", answers: { a: "Solo yo" } })).toMatchObject({ slots: [], nofit: { kind: "gracias", text: "Gracias" } });
    expect((await call({ action: "book", ...emma, start: START, answers: { a: "Solo yo" } })).nofit).toBeTruthy();
    expect(events).toHaveLength(0);
    expect((await call({ action: "slots", answers: { a: "Más de 10" } })).slots).toContain(START);
  });
  it("«lo decides tú»: aparta la hora sin crear nada en Google hasta que aceptas", async () => {
    link({ questions: Q, nofit: "yo", members: [ME] });
    const r = await call({ action: "book", ...emma, start: START, answers: { a: "Solo yo" } });
    expect(r.booking.status).toBe("review");
    expect(events).toHaveLength(0);
    expect((await call({ action: "slots", answers: { a: "Más de 10" } })).slots).not.toContain(START);
    expect((await adm({ action: "approve", id: db.bookings[0].id })).ok).toBe(true);
    expect(events).toHaveLength(1);
    expect(db.bookings[0]).toMatchObject({ status: "confirmed", event_id: "ev1" });
  });
  it("si la rechazas, se le escribe con educación y la hora vuelve a salir", async () => {
    link({ questions: Q, nofit: "yo", members: [ME] });
    await call({ action: "book", ...emma, start: START, answers: { a: "Solo yo" } });
    expect(await adm({ action: "decline", id: db.bookings[0].id })).toMatchObject({ ok: true, mailed: true });
    expect(mails[0]).toMatchObject({ to: emma.email, subject: "About your meeting request" });
    expect((await call({ action: "slots", answers: { a: "Más de 10" } })).slots).toContain(START);
  });
  it("una respuesta puede decidir quién atiende", async () => {
    link({ questions: [{ id: "a", kind: "opt", text: "¿Qué buscas?", options: [{ text: "Ventas", rule: `m:${MARC}` }, { text: "Otra cosa", rule: "si" }] }] }, { type: "resp" });
    expect((await call({ action: "book", ...emma, start: START, answers: { a: "Ventas" } })).booking.hosts[0].name).toBe("Marc");
    expect((await call({ action: "slots", answers: { a: "Ventas" } })).slots).not.toContain(START);
    expect((await call({ action: "slots", answers: { a: "Otra cosa" } })).slots).toContain(START);
  });
});

describe("todo el equipo y en grupo", () => {
  it("todo el equipo: solo salen horas en las que podéis todos, y van todos invitados", async () => {
    link({}, { type: "equipo" });
    busy("acc_2", "2027-01-12T16:00:00Z", "2027-01-12T16:30:00Z");
    const { slots } = await call({ action: "slots" });
    expect(slots).not.toContain(START);
    const r = await call({ action: "book", ...emma, start: "2027-01-12T17:00:00.000Z" });
    expect(r.booking.hosts).toHaveLength(2);
    expect(events.at(-1)!.attendees.map((a: Row) => a.email)).toEqual([emma.email, "acc_2@equipo.es"]);
  });
  it("en grupo: una sola reunión, todos dentro, sin verse, y se cierra al llenarse", async () => {
    link({ seats: 2, members: [ME] }, { type: "grupo" });
    const a = await call({ action: "book", ...emma, start: START });
    expect((await call({ action: "slots" })).slots).toContain(START);
    expect((await call({ action: "book", ...emma, start: START }, { ip: "7" })).code).toBe("already");
    await call({ action: "book", ...emma, email: "leo@example.com", name: "Leo", start: START }, { ip: "2" });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ is_attendees_list_hidden: true, title: "Demo" });
    expect(events[0].body).not.toContain("cita=");
    expect(events[0].attendees.map((x: Row) => x.email)).toEqual([emma.email, "leo@example.com"]);
    expect((await call({ action: "slots" })).slots).not.toContain(START);
    // Uno se va: su plaza vuelve a salir y la reunión sigue. Se va el último: se cancela.
    await call({ action: "cancel", token: a.booking.token });
    expect(events[0].is_cancelled).toBeFalsy();
    expect(events[0].attendees.map((x: Row) => x.email)).toEqual(["leo@example.com"]);
    expect((await call({ action: "slots" })).slots).toContain(START);
    await call({ action: "cancel", token: db.bookings.find((b) => b.email === "leo@example.com")!.manage_token });
    expect(events[0].is_cancelled).toBe(true);
  });
});

describe("cambiar, pasar y cancelar", () => {
  const OTHER = "2027-01-12T17:00:00.000Z";
  it("quien reservó la mueve: cambia el mismo evento", async () => {
    const { booking } = await call({ action: "book", ...emma, start: START });
    const r = await call({ action: "reschedule", token: booking.token, start: OTHER, timezone: "Europe/London" });
    expect(r.booking.start_at).toBe(OTHER);
    expect(events).toHaveLength(1);
    expect(events[0].start.date_time).toBe(OTHER);
    expect(events[0].body).toContain("17:00 (London) · 18:00 (Madrid)");
    expect(db.gcal_meetings).toHaveLength(1);
    expect(db.gcal_meetings[0]).toMatchObject({ start_at: OTHER, flow_state: {} });
    expect((await call({ action: "slots" })).slots).toContain(START);
  });
  it("si a la hora nueva solo está libre otra persona, la reunión pasa a su calendario", async () => {
    const { booking } = await call({ action: "book", ...emma, start: START });
    busy("acc_1", "2027-01-12T17:00:00Z", "2027-01-12T18:00:00Z"); db.booking_busy_cache = [];
    const r = await call({ action: "reschedule", token: booking.token, start: OTHER });
    expect(r.booking.start_at).toBe(OTHER);
    expect(events[0].is_cancelled).toBe(true);
    expect(events.at(-1)).toMatchObject({ acc: "acc_2", start: { date_time: OTHER } });
    expect(db.bookings[0]).toMatchObject({ member_id: MARC, account_id: "acc_2", start_at: OTHER, status: "confirmed" });
    expect(db.gcal_meetings.map((m) => m.event_status)).toEqual(["cancelled", "confirmed"]);
  });
  it("el dueño la pasa a otra persona libre", async () => {
    await call({ action: "book", ...emma, start: START });
    const id = db.bookings[0].id;
    expect((await adm({ action: "free_hosts", id })).free).toEqual([MARC]);
    expect((await adm({ action: "transfer", id, member_id: MARC })).ok).toBe(true);
    expect(events.map((e) => [e.acc, !!e.is_cancelled])).toEqual([["acc_1", true], ["acc_2", false]]);
    expect(db.bookings[0].member_id).toBe(MARC);
  });
  it("cancela en Google y libera el hueco", async () => {
    const { booking } = await call({ action: "book", ...emma, start: START });
    expect((await call({ action: "cancel", token: booking.token })).booking.status).toBe("cancelled");
    expect(events[0].is_cancelled).toBe(true);
    expect(db.gcal_meetings[0].event_status).toBe("cancelled");
    expect((await call({ action: "slots" })).slots).toContain(START);
    expect((await call({ action: "cancel", token: booking.token })).code).toBe("cancelled");
    expect((await call({ action: "manage", token: "nada" })).status).toBe(404);
  });
});

describe("lo que no puede pasar", () => {
  const OTHER = "2027-01-12T17:00:00.000Z", Q = [{ id: "a", kind: "opt", text: "¿Cuántos sois?", options: [{ text: "Más de 10", rule: "si" }, { text: "Solo yo", rule: "no" }] }];
  it("una petición por decidir y una reserva a la vez no caen en la misma persona a la misma hora", async () => {
    link({ questions: Q, nofit: "yo", members: [ME] });
    // La segunda termina entera mientras la primera está leyendo Google.
    let once = true, second: any = null;
    onRead = async () => { if (!once) return; once = false; second = await call({ action: "book", ...emma, email: "b@example.com", start: START, answers: { a: "Solo yo" } }, { ip: "2" }); };
    const first = await call({ action: "book", ...emma, start: START, answers: { a: "Más de 10" } });
    expect(second.booking.status).toBe("review");
    expect(first.code).toBe("slot_taken");
    expect(events).toHaveLength(0);
  });
  it("todo el equipo por decidir: la hora queda apartada para todos", async () => {
    link({ questions: Q, nofit: "yo" }, { type: "equipo" });
    await call({ action: "book", ...emma, start: START, answers: { a: "Solo yo" } });
    link({ members: [MARC] }, { slug: "marc" });
    expect((await call({ action: "slots" })).slots).not.toContain(START);
  });
  it("si no se puede leer lo reservado, no se ofrece ni se reserva nada", async () => {
    dbDown = "bookings";
    expect((await call({ action: "slots" })).status).toBe(500);
    dbDown = "";
    const { booking } = await call({ action: "book", ...emma, start: START });
    expect(booking.status).toBe("confirmed");
  });
  it("retrasarla media hora no te la quita: tu propia reunión no te ocupa", async () => {
    link({ buffer_min: 10 });
    const { booking } = await call({ action: "book", ...emma, start: START });
    expect((await call({ action: "slots", token: booking.token })).slots).toContain("2027-01-12T16:30:00.000Z");
    const r = await call({ action: "reschedule", token: booking.token, start: "2027-01-12T16:30:00.000Z" });
    expect(r.booking.hosts[0].name).toBe("Yo");
    expect(events).toHaveLength(1);
  });
  it("sin el calendario de quien la atiende, no se mueve ni se duplica", async () => {
    const { booking } = await call({ action: "book", ...emma, start: START });
    downAcc = "acc_1"; db.booking_busy_cache = [];
    expect((await call({ action: "reschedule", token: booking.token, start: OTHER })).code).toBe("calendar");
    expect(events).toHaveLength(1);
  });
  it("si la reunión de antes no se deja quitar, se deshace la nueva y todo queda como estaba", async () => {
    await call({ action: "book", ...emma, start: START });
    noCancel = true;
    expect((await adm({ action: "transfer", id: db.bookings[0].id, member_id: MARC })).code).toBe("calendar");
    expect(events.map((e) => [e.acc, !!e.is_cancelled])).toEqual([["acc_1", false], ["acc_2", true]]);
    expect(db.bookings[0]).toMatchObject({ member_id: ME, member_ids: [ME], account_id: "acc_1", event_id: "ev1", status: "confirmed" });
    expect(db.gcal_meetings.filter((m) => m.event_status === "confirmed")).toHaveLength(1);
  });
  it("en grupo, irse y apuntarse a la vez no borra a nadie", async () => {
    link({ seats: 5, members: [ME] }, { type: "grupo" });
    const a = await call({ action: "book", ...emma, start: START });
    await call({ action: "book", ...emma, email: "leo@example.com", name: "Leo", start: START }, { ip: "2" });
    // Justo cuando Emma se va (ya se ha leído la lista de invitados) se apunta Nora.
    let join: Promise<any> | null = null;
    onSeat = async () => { if (join) return; join = call({ action: "book", ...emma, email: "nora@example.com", name: "Nora", start: START }, { ip: "3" }); await new Promise((r) => setTimeout(r, 60)); };
    await call({ action: "cancel", token: a.booking.token });
    expect((await join!).booking.status).toBe("confirmed");
    expect(events).toHaveLength(1);
    expect(events[0].attendees.map((x: Row) => x.email)).toEqual(["leo@example.com", "nora@example.com"]);
  });
  it("si pasa a otra persona mientras el repaso lee Google, el repaso no la da por cancelada", async () => {
    await call({ action: "book", ...emma, start: START });
    let once = true;
    onRead = async () => { if (!once) return; once = false; await adm({ action: "transfer", id: db.bookings[0].id, member_id: MARC }); session = null; };
    await call({ secret: "cron" });
    expect(events[0].is_cancelled).toBe(true);
    expect(db.bookings[0]).toMatchObject({ status: "confirmed", member_id: MARC });
  });
  it("los enlaces de un desconocido no salen en la invitación de Google", async () => {
    await call({ action: "book", ...emma, company: "https://spam.example/x", phone: "www.spam.com 600", start: START });
    expect(events[0].body).not.toContain("spam");
    expect((await call({ action: "book", ...emma, name: "Gana en spam.com", start: OTHER })).code).toBe("bad_name");
  });
  it("volver a conectar tu Google aquí no repite los calendarios", async () => {
    db.gcal_connections[0].unipile_account_id = "acc_9";
    expect((await adm({ action: "home" })).members[0].calendars).toHaveLength(2);
  });
});

describe("seguimiento del enlace", () => {
  const cron = () => call({ secret: "cron" });
  const day = (d: string) => vi.setSystemTime(Date.parse(d));
  it("quien aún se llama «Tú» no sale así: ni en la página ni firmando los correos", async () => {
    db.booking_members[0].name = "Tú"; link({ faces: true, brand: "Brisa", follow: { conf: { on: true, subject: "Nos vemos con {tu nombre}", body: "Hola {nombre},\n\n{tu nombre}" }, steps: [] } });
    expect((await call({ action: "info" })).hosts[0]).toEqual({ name: "", photo: null });
    const r = await call({ action: "book", ...emma, lang: "es", start: START });
    expect(r.booking.hosts[0].name).toBe("");
    expect(JSON.stringify(db.crm_activities)).not.toContain("con Tú");
    expect(mails[0].html).not.toContain("Tú"); expect(mails[0].html + mails[0].subject).toContain("Brisa");
  });
  it("confirmación al momento, un día antes, una hora antes, y gracias solo si vino", async () => {
    link({ follow: {} });
    await call({ action: "book", ...emma, start: START });
    expect(mails.map((m) => m.subject)).toEqual(["See you on Tuesday 12 January"]);
    expect(mails[0].html).toContain("?cita="); expect(mails[0].html).toContain("Firma");
    await cron(); expect(mails).toHaveLength(1);
    day("2027-01-11T16:01:00Z"); await cron(); await cron();
    expect(mails.map((m) => m.subject)).toEqual(["See you on Tuesday 12 January", "Can you confirm our meeting on Tuesday 12 January?"]);
    expect(mails[0].html).toContain("ok=1"); expect(mails[1].html).toContain("Can you confirm you're coming?");
    expect(mails[1].html).toContain("ok=1"); expect(mails[1].html).toContain("16:00 (London time)");
    expect((await call({ action: "confirm", token: db.bookings[0].manage_token })).booking.confirmed).toBe(true);
    day("2027-01-12T15:01:00Z"); await cron();
    expect(mails[2]).toMatchObject({ subject: "Reminder: we start in one hour" }); expect(mails[2].html).toContain("meet.google.com");
    day("2027-01-12T18:00:00Z"); await cron(); expect(mails).toHaveLength(3);
    await adm({ action: "outcome", id: db.bookings[0].id, outcome: "show" });
    await cron(); expect(mails[3].subject).toBe("Thank you for your time, Emma");
    await cron(); expect(mails).toHaveLength(4);
  });
  it("quien confirma ya no recibe la pregunta, y su reunión sale con ✓ en Google Calendar", async () => {
    day("2027-01-05T09:00:00Z");
    link({ follow: { conf: { on: false }, steps: [{ id: "a", when: "antes", mins: 2880, on: true, subject: "Uno", body: "x" }, { id: "b", when: "antes", mins: 1440, on: true, subject: "Dos", body: "x" }] } });
    const { booking } = await call({ action: "book", ...emma, lang: "es", start: START });
    expect(booking.confirmed).toBe(false);
    day("2027-01-10T16:01:00Z"); await cron();
    expect(mails[0].subject).toBe("¿Me confirmas la reunión del martes 12 de enero?"); expect(mails[0].html).toContain("Confirmar que voy"); expect(mails[0].html).toContain("#0B7A45");
    await call({ action: "confirm", token: booking.token }); await call({ action: "confirm", token: booking.token });
    const marks = calls.filter((c) => c.method === "PATCH");
    expect(marks).toHaveLength(1); expect(marks[0].json).toEqual({ title: expect.stringMatching(/^✓ .*Emma/), notify: "none" });
    day("2027-01-11T16:01:00Z"); await cron();
    expect(mails[1].subject).toBe("Dos"); expect(mails[1].html).not.toContain("confirmas"); expect(mails[1].html).toContain("Aceptar en mi calendario"); expect(mails[1].html).toContain("cal=1");
    // En cuanto acepta en su calendario, ya no se le pide nada.
    db.bookings[0].follow_state = { a: { at: "2027-01-10T16:01:00Z" } }; Object.assign(events[0], { attendees: [{ email: emma.email, response_status: "yes" }] });
    await cron(); expect(mails[2].html).toContain("Ver mi reunión"); expect(mails[2].html).not.toContain("cal=1");
  });
  it("si nos confirma pero no acepta en Google, se le manda una vez cómo hacerlo; y al aceptar, la página lo sabe al momento", async () => {
    day("2027-01-05T09:00:00Z"); link({ follow: { conf: { on: false }, steps: [] } });
    const { booking } = await call({ action: "book", ...emma, lang: "es", start: START });
    expect(booking.in_cal).toBe(false); expect(atob(new URL(booking.cal_url).searchParams.get("eid")!)).toBe("ev1 emma@example.com");
    expect((await call({ action: "confirm", token: booking.token })).booking).toMatchObject({ confirmed: true, in_cal: false });
    await cron(); expect(mails).toHaveLength(0);
    day("2027-01-05T10:06:00Z"); await cron(); await cron();
    expect(mails).toHaveLength(1); expect(mails[0].subject).toBe("Te falta un clic para el martes 12 de enero"); expect(mails[0].html).toContain("cal=1"); expect(mails[0].html).toContain("elige «Sí»");
    down = true; expect((await call({ action: "rsvp", token: booking.token })).booking.in_cal).toBe(false); down = false;
    expect((await call({ action: "rsvp", token: booking.token })).booking.in_cal).toBe(false);
    Object.assign(events[0], { attendees: [{ email: emma.email, response_status: "yes" }] });
    expect((await call({ action: "rsvp", token: booking.token })).booking.in_cal).toBe(true);
    expect(db.bookings[0].partstat).toBe("ACCEPTED"); expect(db.gcal_meetings[0].partstat).toBe("ACCEPTED");
  });
  it("si no confirma, la reunión sigue en pie y se lo pide otra vez sin cambiar tu asunto", async () => {
    day("2027-01-05T09:00:00Z");
    link({ follow: { conf: { on: false }, steps: [{ id: "a", when: "antes", mins: 2880, on: true, subject: "Uno", body: "x" }, { id: "b", when: "antes", mins: 1440, on: true, subject: "Dos", body: "x" }, { id: "c", when: "antes", mins: 60, on: true, subject: "Tres", body: "x" }] } });
    await call({ action: "book", ...emma, lang: "es", start: START });
    for (const d of ["2027-01-10T16:01:00Z", "2027-01-11T16:01:00Z", "2027-01-12T15:01:00Z"]) { day(d); await cron(); }
    expect(mails.map((m) => m.subject)).toEqual(["¿Me confirmas la reunión del martes 12 de enero?", "Dos", "Tres"]);
    expect(mails[1].html).toContain("¿Me confirmas que vienes?"); expect(mails[2].html).not.toContain("confirmas"); expect(mails[2].html).toContain("meet.google.com");
    expect(db.bookings[0].status).toBe("confirmed");
  });
  it("lo que escribes en español se guarda también en inglés, y cada uno recibe el suyo", async () => {
    db.booking_links = []; day("2027-01-05T09:00:00Z"); asked = []; aiSays = (q: Row) => (q.a1 ? { a1: { subject: "Remember, {nombre}", body: "We meet on {día}. Change it: {cambiar}" } } : Object.fromEntries(Object.keys(q).map((k) => [k, `EN ${q[k]}`])));
    const l = { type: "turnos", title: "Demo", slug: "demo", minutes: 30, members: [ME], timezone: "Europe/Madrid", week: { "2": [["16:00", "19:00"]] }, active: true, follow: { conf: { on: false }, crm: { on: true }, cal: { on: false }, steps: [{ id: "a1", when: "antes", mins: 2880, on: true, subject: "Recuerda, {nombre}", body: "Nos vemos el {día}. Cámbiala: {cambiar}" }] } };
    const saved = (await adm({ action: "save_link", link: l })).link;
    expect(asked).toHaveLength(2); expect(saved.en).toEqual({ Demo: "EN Demo" }); expect(saved.follow.steps[0].en).toMatchObject({ subject: "Remember, {nombre}", auto: true });
    await adm({ action: "save_link", link: saved }); expect(asked).toHaveLength(2);   // ya estaba traducido
    await call({ action: "book", ...emma, start: START });
    await call({ action: "book", ...emma, name: "Ana Gil", email: "ana@example.com", lang: "es", timezone: "Europe/Madrid", start: "2027-01-12T17:30:00.000Z" }, { ip: "2" });
    mails = []; day("2027-01-10T17:35:00Z"); await cron();
    const by = Object.fromEntries(mails.map((m) => [m.subject, m.html]));
    const en = by["Can you confirm our meeting on Tuesday 12 January?"], esp = by["¿Me confirmas la reunión del martes 12 de enero?"];
    expect(mails).toHaveLength(2);
    const token = db.bookings.find((b: Row) => b.email === emma.email)!.manage_token;
    expect(en).toContain(`<a href="https://www.funnyleads.com/reunion?cita=${token}&amp;l=en&amp;cambiar=1"`); expect(en).toContain(">Change the time</a>");
    expect(esp).toContain("Nos vemos el martes 12 de enero"); expect(esp).toContain(">Cambiar la hora</a>");
  });
  const QS = [{ id: "q", kind: "opt", text: "¿Qué buscas?", options: [{ text: "Solo información", rule: "si" }, { text: "Menos de 1.000 €", rule: "no" }] }];
  const EN: Row = { Demo: "Demo call", "¿Qué buscas?": "What are you looking for?", "Solo información": "Just information", "Menos de 1.000 €": "Less than €1,000" };
  it("quien reserva en inglés lo recibe todo en inglés; tú lo sigues viendo como lo escribiste", async () => {
    link({ questions: QS, en: EN, follow: { conf: { on: true, subject: "Reunión: {reunión}", body: "Hola", en: { subject: "Meeting: {reunión}", body: "Hi" } }, steps: [] } });
    const info = await call({ action: "info" });
    expect(info.en).toEqual(EN); expect(JSON.stringify(info)).not.toContain("rule");
    const r = await call({ action: "book", ...emma, start: START, answers: { q: "Solo información" } });
    expect(r.booking.en).toEqual({ Demo: "Demo call" });
    expect(events[0].title).toBe("Demo call · Emma Clarke"); expect(events[0].body).toContain("What are you looking for?\nJust information"); expect(events[0].body).not.toMatch(/buscas|información/);
    expect(mails[0].subject).toBe("Meeting: Demo call");
    expect(db.bookings[0].answers[0]).toMatchObject({ q: "¿Qué buscas?", a: "Solo información" }); expect(db.crm_activities[0].text).toContain("Solo información");
    await call({ action: "book", ...emma, lang: "es", email: "ana@x.es", start: "2027-01-12T17:00:00.000Z", answers: { q: "Solo información" } }, { ip: "2" });
    expect(events[1].title).toBe("Demo · Emma Clarke"); expect(events[1].body).toContain("¿Qué buscas?");
  });
  it("el repaso traduce lo que falte de un enlace que ya tenías, y no se fía de cifras cambiadas", async () => {
    link({ questions: QS, en: { Demo: "Demo call", Viejo: "Old" } }); asked = [];
    aiSays = (q: Row) => Object.fromEntries(Object.entries(q).map(([k, v]) => [k, v === "Menos de 1.000 €" ? "Less than €100" : EN[v as string]]));
    await cron(); expect(asked).toHaveLength(1);
    const { "Menos de 1.000 €": _p, ...ok } = EN; expect(db.booking_links[0].config.en).toEqual(ok);
    await cron(); expect(asked).toHaveLength(1);   // no insiste hasta dentro de unas horas
    vi.setSystemTime(Date.now() + 7 * 3_600_000); aiSays = (q: Row) => Object.fromEntries(Object.entries(q).map(([k, v]) => [k, EN[v as string]]));
    await cron(); expect(db.booking_links[0].config.en).toEqual(EN);
    vi.setSystemTime(Date.now() + 7 * 3_600_000); await cron(); expect(asked).toHaveLength(2);
  });
  it("si Funny no puede traducir, el enlace se guarda igual", async () => {
    db.booking_links = []; aiSays = null;
    const l = { type: "turnos", title: "Demo", slug: "demo", minutes: 30, members: [ME], timezone: "Europe/Madrid", week: { "2": [["16:00", "19:00"]] }, active: true, follow: { conf: { on: true, subject: "Hola", body: "Mío" }, steps: [] } };
    const r = await adm({ action: "save_link", link: l });
    expect(r.status).toBe(200); expect(r.link.follow.conf).toMatchObject({ body: "Mío" }); expect(r.link.follow.conf.en).toBeUndefined();
    expect((await adm({ action: "ai_english", follow: r.link.follow })).status).toBe(502);
  });
  it("Funny escribe la secuencia con lo que le pides", async () => {
    asked = []; aiSays = { conf: {}, steps: [{ when: "antes", mins: 4320, es: { subject: "Recuerda", body: "El {día}" }, en: { subject: "Remember", body: "On {day}" } }] };
    const r = await adm({ action: "ai_follow", text: "3 días antes", link: { title: "Demo", minutes: 30, place: "tel", follow: null } });
    expect(asked[0].messages[1].content).toContain("3 días antes"); expect(asked[0].messages[1].content).toContain("no uses {enlace}");
    expect(r.follow.steps[0]).toMatchObject({ mins: 4320, subject: "Recuerda", en: { body: "On {día}" } });
    session = "22222222-2222-4222-8222-222222222222"; expect((await call({ action: "ai_follow" }, { auth: "jwt" })).status).toBe(403);
  });
  it("tus recordatorios salen con tu mensaje, tus variables y tu botón", async () => {
    db.booking_links = []; day("2027-01-05T09:00:00Z");
    const st = (id: string, mins: number, o: Row = {}) => ({ id, when: "antes", mins, on: true, subject: null, body: null, ...o });
    const l = { type: "turnos", title: "Demo", slug: "demo", minutes: 30, members: [ME], timezone: "Europe/Madrid", week: { "2": [["16:00", "19:00"]] }, active: true, follow: { conf: { on: false }, crm: { on: true }, cal: { on: false }, steps: [
      st("a1", 2880, { subject: "En 2 días, {nombre}", body: "Hola {nombre completo}: {reunión}, {duración}.", btn: "no" }), st("a2", 30, { subject: "Ya casi", body: "Entra aquí: {enlace}" }),
      { ...st("d1", 1440, { subject: "¿Qué tal?", body: "Cuéntame", quiet: true }), when: "despues" }] } };
    const saved = (await adm({ action: "save_link", link: l })).link;
    expect(saved.follow.steps.map((s: Row) => [s.id, s.mins])).toEqual([["a1", 2880], ["a2", 30], ["d1", 1440]]);
    expect(saved.follow.r24.on).toBe(false);
    await call({ action: "book", ...emma, start: START }); expect(mails).toHaveLength(0);
    day("2027-01-10T16:01:00Z"); await cron(); await cron();
    expect(mails).toHaveLength(1); expect(mails[0].subject).toBe("En 2 días, Emma"); expect(mails[0].html).toContain("Demo, 30 min"); expect(mails[0].html).not.toContain("?cita=");
    day("2027-01-12T15:31:00Z"); await cron(); expect(mails[1].subject).toBe("Ya casi"); expect(mails[1].html).toMatch(/Entra aquí: <a href="https:\/\/meet\.google\.com[^>]*>meet\.google\.com/);
    day("2027-01-12T16:31:00Z"); await adm({ action: "outcome", id: db.bookings[0].id, outcome: "show" });
    (db.inbox_messages ||= []).push({ id: "m", user_id: HOST, from_email: emma.email, is_sent: false, received_at: "2027-01-13T09:00:00Z" });
    day("2027-01-13T16:35:00Z"); await cron(); expect(mails).toHaveLength(2);
    expect(db.bookings[0].follow_state.d1.skipped).toBe(true);
    expect(await adm({ action: "save_link", link: { ...l, slug: "b", follow: { ...l.follow, steps: [st("a1", 60, { body: "" })] } } })).toMatchObject({ code: "invalid", step: 6 });
  });
  it("si no vino, se le propone otra hora; si ya ha vuelto a reservar, no", async () => {
    await call({ action: "book", ...emma, start: START });
    day("2027-01-12T17:00:00Z"); await adm({ action: "outcome", id: db.bookings[0].id, outcome: "no_show" });
    await cron(); expect(mails).toHaveLength(0);
    day("2027-01-12T17:16:00Z"); await call({ action: "book", ...emma, start: "2027-01-19T16:00:00.000Z" });
    await cron(); expect(mails).toHaveLength(0);
    db.bookings.pop(); delete db.bookings[0].follow_state.nov;
    await cron(); expect(mails[0].subject).toBe("Shall we find another time?");
  });
  it("las que creáis a mano tú o un compañero entran en la lista, sin tocar el seguimiento ni repetir las reservas", async () => {
    await call({ action: "book", ...emma, start: START });
    const put = (id: string, acc: string, o: Row) => events.push({ id, ical_uid: `${id}@g`, acc, calendar: "main", title: "Propuesta", start: { type: "datetime", date_time: "2027-01-13T10:00:00Z" }, end: { type: "datetime", date_time: "2027-01-13T10:30:00Z" }, attendees: [{ email: "bruno@salas.es", response_status: "noreply" }], ...o });
    put("mia", "acc_1", { organizer: { email: "yo@mio.es" } }); put("suya", "acc_2", { organizer: { email: "acc_2@equipo.es" } }); put("dentista", "acc_2", { attendees: [] });
    await cron();
    const seen = () => db.booking_events.filter((e) => /mia|suya|dentista/.test(e.event_uid)).map((e) => [e.event_uid, e.member_ids, e.guest_email, e.event_status]);
    expect(seen()).toEqual([["mia@g", [ME], "bruno@salas.es", "confirmed"], ["suya@g", [MARC], "bruno@salas.es", "confirmed"]]);
    expect(db.gcal_meetings).toHaveLength(1); expect(mails.filter((m) => m.to === "bruno@salas.es")).toEqual([]);
    downAcc = "acc_2"; events.find((e) => e.id === "mia")!.is_cancelled = true; await cron();
    expect(seen().map((e) => e[3])).toEqual(["cancelled", "confirmed"]);
    const id = db.booking_events.find((e) => e.event_uid === "suya@g")!.id;
    expect((await adm({ action: "event_outcome", id, outcome: "show" })).code).toBe("early");
    day("2027-01-13T10:05:00Z"); await adm({ action: "event_outcome", id, outcome: "show" });
    expect(db.booking_events.find((e) => e.id === id)!.outcome).toBe("show");
    session = "22222222-2222-4222-8222-222222222222"; expect((await call({ action: "event_outcome", id, outcome: null }, { auth: "jwt" })).status).toBe(403);
  });
  it("lo que muevas, canceles o acepten en Google se apunta solo", async () => {
    await call({ action: "book", ...emma, start: START });
    Object.assign(events[0], { start: { type: "datetime", date_time: "2027-01-12T17:30:00Z" }, end: { type: "datetime", date_time: "2027-01-12T18:00:00Z" }, attendees: [{ email: emma.email, response_status: "yes" }] });
    await cron();
    expect(db.bookings[0]).toMatchObject({ start_at: "2027-01-12T17:30:00.000Z", partstat: "ACCEPTED", status: "confirmed" });
    expect(db.gcal_meetings[0]).toMatchObject({ start_at: "2027-01-12T17:30:00.000Z", partstat: "ACCEPTED" });
    events[0].is_cancelled = true;
    await cron();
    expect(db.bookings[0].status).toBe("cancelled");
  });
  it("sin el secreto, el repaso no se puede lanzar", async () => { expect((await call({})).status).toBe(401); });
});

describe("panel: solo admins", () => {
  it("sin sesión, 401; con sesión de cliente, 403", async () => {
    expect((await call({ action: "home" })).status).toBe(401);
    session = "22222222-2222-4222-8222-222222222222";
    for (const action of ["home", "save_link", "preview", "host_cancel", "connect", "approve", "transfer"]) expect((await call({ action }, { auth: "jwt" })).status).toBe(403);
  });
  it("la primera vez aprovecha el Google Calendar que ya estaba conectado, con todos sus calendarios", async () => {
    db.booking_members = []; db.booking_calendars = []; db.booking_links = []; db.profiles = [{ user_id: HOST, full_name: "Lucía Gómez" }];
    const h = await adm({ action: "home" });
    expect(h.members).toHaveLength(1);
    expect(h.members[0]).toMatchObject({ name: "Lucía Gómez", is_owner: true, ready: true });
    expect(h.members[0].calendars.map((c: Row) => [c.name, c.is_target])).toEqual([["yo@mio.es", true], ["Calendario", false]]);
  });
  it("crea el enlace, y no lo abre si nadie tiene calendario", async () => {
    db.booking_links = [];
    const l = { type: "turnos", title: "Demo", slug: "demo", minutes: 30, members: [ME, MARC], timezone: "Europe/Madrid", week: { "2": [["16:00", "19:00"]] }, active: true };
    expect((await adm({ action: "save_link", link: l })).link).toMatchObject({ url: "https://www.funnyleads.com/reunion", mode: "prioridad", active: true });
    expect((await adm({ action: "save_link", link: { ...l, slug: "otra" } })).link.url).toBe("https://www.funnyleads.com/reunion/otra");
    db.booking_calendars = []; db.gcal_connections = [];
    expect((await adm({ action: "save_link", link: { ...l, slug: "tres" } })).code).toBe("no_calendar");
  });
  it("nadie toca los enlaces ni el equipo de otro administrador", async () => {
    const o = "33333333-3333-4333-8333-333333333333"; db.user_roles.push({ user_id: o, role: "admin" }); session = o;
    for (const b of [{ action: "delete_link", id: LINK }, { action: "remove_member", member_id: MARC }, { action: "connect", member_id: MARC }]) expect((await call(b, { auth: "jwt" })).status).toBe(404);
  });
  it("no deja quitar a quien tiene reuniones pendientes", async () => {
    link({ members: [MARC] });
    await call({ action: "book", ...emma, start: START });
    expect((await adm({ action: "remove_member", member_id: MARC })).code).toBe("busy");
    await adm({ action: "host_cancel", id: db.bookings[0].id });
    expect((await adm({ action: "remove_member", member_id: MARC })).ok).toBe(true);
    expect(db.booking_links[0]).toMatchObject({ active: false });
    expect(calls.some((c) => c.method === "DELETE" && c.path.includes("acc_2"))).toBe(true);
  });
  it("un trabajador entra con su enlace, ve solo lo suyo y elige dónde le caen las reuniones", async () => {
    const { url } = await adm({ action: "invite", member_id: MARC });
    const token = url.split("equipo=")[1];
    db.booking_calendars.push(cal(MARC, "acc_3", "otro", { is_target: false }));
    const i = await call({ action: "invite_info", token });
    expect(i.calendars).toHaveLength(2);
    expect(await call({ action: "invite_calendar", token, id: db.booking_calendars[0].id, check_busy: false })).toMatchObject({ status: 404 });
    expect((await call({ action: "invite_calendar", token, id: i.calendars[1].id, is_target: true })).calendars.map((c: Row) => c.is_target)).toEqual([false, true]);
    await adm({ action: "invite_off", member_id: MARC });
    expect((await call({ action: "invite_info", token })).status).toBe(404);
  });
  it("apagado, la página pública no da huecos", async () => {
    db.booking_links[0].active = false;
    expect(await call({ action: "info" })).toMatchObject({ active: false });
    expect((await call({ action: "slots" })).code).toBe("closed");
  });
});
