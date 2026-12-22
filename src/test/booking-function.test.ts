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
    if (op === "insert") { const r = { id: uuid(), created_at: new Date().toISOString(), ...(name === "bookings" ? { manage_token: uuid(), status: "pending", moves: 0 } : {}), ...payload }; rows.push(r); return [r]; }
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
  const q: any = {
    select: (_c?: string, o?: { head?: boolean }) => { head = !!o?.head; return q; },
    insert: (p: any) => { op = "insert"; payload = p; return q; }, update: (p: any) => { op = "update"; payload = p; return q; }, delete: () => { op = "delete"; return q; },
    upsert: (p: any, o?: { onConflict: string }) => { op = "upsert"; payload = p; conflict = o?.onConflict || "user_id"; return q; },
    eq: (c: string, v: any) => { f.push((r) => (/_at$/.test(c) ? cmp(r[c], v) === 0 : r[c] === v)); return q; },
    gt: (c: string, v: any) => { f.push((r) => cmp(r[c], v) > 0); return q; },
    order: () => q, limit: (n: number) => { lim = n; return q; },
    maybeSingle: async () => ({ data: run()[0] || null, error: null }), single: async () => ({ data: run()[0] || null, error: null }),
    then: (ok: any, ko: any) => { const d = run(); return Promise.resolve({ data: head ? null : d.map((x) => ({ ...x })), count: d.length, error: null }).then(ok, ko); },
  };
  return q;
}
const HOST = "11111111-1111-4111-8111-111111111111";
const client = {
  from: table,
  rpc: async (_n: string, p: Row) => {   // misma regla que public.booking_hold
    const holds = (db.booking_holds ||= []), buf = p.p_buffer_min * 60_000;
    if (holds.some((h) => h.user_id === p.p_user && Date.parse(h.start_at) < Date.parse(p.p_end) + buf && Date.parse(h.end_at) > Date.parse(p.p_start) - buf)) return { data: null, error: null };
    const id = uuid(); holds.push({ id, user_id: p.p_user, start_at: p.p_start, end_at: p.p_end, expires_at: new Date(Date.now() + 180_000).toISOString() });
    return { data: id, error: null };
  },
  auth: { getUser: async () => ({ data: { user: session ? { id: session, email: "x@x.es" } : null } }) },
};
let session: string | null = null;

/* ---- Google Calendar de mentira ---- */
let events: Row[] = [];
let calls: { method: string; path: string; json: any }[] = [];
let down = false, dropAfterCreate = false;
const fakeFetch = async (u: any, o: any = {}) => {
  const url = new URL(String(u)), method = o.method || "GET", body = o.body ? JSON.parse(o.body) : null;
  const path = url.pathname.replace("/v2/acc_1", "");
  calls.push({ method, path, json: body });
  const res = (b: any, s = 200) => new Response(s === 204 ? null : JSON.stringify(b), { status: s });
  if (down) return res({ title: "caído" }, 503);
  if (path === "/calendars") return res({ data: [{ id: "main", is_owned_by_user: true, is_default: true, timezone: "Europe/Madrid" }, { id: "personal", is_owned_by_user: true, timezone: "Europe/Madrid" }, { id: "festivos", is_owned_by_user: false }] });
  const m = /^\/calendars\/([^/]+)\/events(?:\/([^/]+))?(\/cancel)?$/.exec(path)!;
  if (method === "GET") return m[2] ? res(events.find((e) => e.id === m[2])) : res({ data: events.filter((e) => e.calendar === m[1]) });
  if (method === "POST" && !m[2]) {
    const e = { ...body, calendar: m[1], id: `ev${events.length + 1}`, ical_uid: `uid${events.length + 1}@google.com`, conference: { provider: "google_meet", url: "https://meet.google.com/abc-defg-hij" } };
    events.push(e);
    if (dropAfterCreate) throw new TypeError("network");
    return res(e, 201);
  }
  const e = events.find((x) => x.id === m[2]);
  if (!e) return res({ title: "no existe" }, 404);
  if (m[3]) { e.is_cancelled = true; return res(null, 204); }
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
    .replace(/createClient\d?\(/g, "globalThis.__client(");
  Object.assign(globalThis, {
    __serve: (h: any) => { handler = h; }, __client: () => client,
    Deno: { env: { get: (k: string) => ({ SUPABASE_URL: "https://x.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "svc", SUPABASE_ANON_KEY: "anon" } as Row)[k] } },
  });
  new Function(out)();   // el paquete no exporta nada: solo llama a serve()
}
const call = async (body: Row, o: { ip?: string; auth?: string } = {}) => {
  const r = await handler(new Request("https://x/booking", { method: "POST", body: JSON.stringify(body), headers: { "x-forwarded-for": o.ip || "1.1.1.1", ...(o.auth ? { Authorization: `Bearer ${o.auth}` } : {}) } }));
  return { status: r.status, ...(await r.json()) } as any;
};
const emma = { name: "Emma Clarke", email: "emma@example.com", company: "Acme Ltd", timezone: "Europe/London", lang: "en", minutes: 30 };
const START = "2027-01-12T16:00:00.000Z";   // 17:00 en Madrid, 16:00 en Londres

beforeEach(() => {
  vi.useFakeTimers({ now: Date.parse("2027-01-11T08:00:00Z"), toFake: ["Date"] });
  for (const k of Object.keys(db)) delete db[k];
  seq = 0; events = []; calls = []; down = false; dropAfterCreate = false; session = null;
  vi.stubGlobal("fetch", fakeFetch);
  db.user_roles = [{ user_id: HOST, role: "admin" }];
  db.linkedin_platform = [{ id: true, api_key: "k" }];
  db.gcal_connections = [{ user_id: HOST, auth_type: "unipile", unipile_account_id: "acc_1", unipile_calendar_id: "main", timezone: "Europe/Madrid", calendar_email: "Yo@Mio.es" }];
  db.booking_pages = [{ user_id: HOST, slug: "funnyleads", is_main: true, active: true, config: { buffer_min: 0, week: { "2": [["16:00", "19:00"]] } } }];
  if (!handler) load();
});

describe("reservar", () => {
  it("crea el evento con Meet, avisa al invitado y deja todo listo para el seguimiento", async () => {
    const s = await call({ action: "slots", minutes: 30 });
    expect(s.slots).toContain(START);
    const r = await call({ action: "book", ...emma, start: START });
    expect(r.booking).toMatchObject({ status: "confirmed", start_at: START, meeting_url: "https://meet.google.com/abc-defg-hij", timezone: "Europe/London", host_timezone: "Europe/Madrid" });
    const post = calls.find((c) => c.method === "POST")!;
    expect(post.path).toBe("/calendars/main/events");
    expect(post.json).toMatchObject({ attendees: [{ email: "emma@example.com" }], conference: { provider: "google_meet" }, notify: "all", transparency: "opaque", start: { date_time: START, timezone: "UTC" } });
    expect(post.json.body).toContain("16:00 (London) · 17:00 (Madrid)");
    expect(db.gcal_meetings[0]).toMatchObject({ event_uid: "uid1@google.com", attendee_email: "emma@example.com", attendee_name: "Emma Clarke", attendee_timezone: "Europe/London", organizer_email: "yo@mio.es", booking_url: "https://www.funnyleads.com/reunion" });
    expect(db.crm_contacts[0]).toMatchObject({ email: "emma@example.com", stage: "reunion", company: "Acme Ltd" });
    expect(db.crm_activities[0].text).toContain("16:00 (Londres) · 17:00 (Madrid)");
    expect((await call({ action: "slots", minutes: 30 })).slots).not.toContain(START);
  });
  it("dos personas a la vez en el mismo hueco: solo una se lo queda", async () => {
    const r = await Promise.all([call({ action: "book", ...emma, start: START }), call({ action: "book", ...emma, email: "otro@example.com", start: START }, { ip: "2.2.2.2" })]);
    expect(r.map((x) => x.status).sort()).toEqual([200, 409]);
    expect(events).toHaveLength(1);
  });
  it("no deja reservar encima de una cita personal ni fuera del horario", async () => {
    events.push({ id: "dentista", calendar: "personal", transparency: "opaque", start: { type: "datetime", date_time: "2027-01-12T17:00:00", timezone: "Europe/Madrid" }, end: { type: "datetime", date_time: "2027-01-12T18:00:00", timezone: "Europe/Madrid" } });
    expect((await call({ action: "book", ...emma, start: START })).code).toBe("slot_taken");
    expect((await call({ action: "book", ...emma, start: "2027-01-12T08:00:00.000Z" })).code).toBe("slot_taken");
    expect(events).toHaveLength(1);
  });
  it("si Google no contesta no enseña huecos ni reserva", async () => {
    down = true;
    expect(await call({ action: "slots", minutes: 30 })).toMatchObject({ status: 503, code: "calendar" });
    expect((await call({ action: "book", ...emma, start: START })).code).toBe("calendar");
    expect(db.bookings || []).toHaveLength(0);
  });
  it("si se corta la red justo al crearlo, encuentra el evento y no lo duplica", async () => {
    dropAfterCreate = true;
    const r = await call({ action: "book", ...emma, start: START });
    expect(r.booking?.status).toBe("confirmed");
    expect(events).toHaveLength(1);
    expect(db.bookings[0].event_id).toBe("ev1");
  });
  it("frena los abusos", async () => {
    expect((await call({ action: "book", ...emma, start: START, website: "x" })).ok).toBe(true);
    expect(events).toHaveLength(0);
    db.bookings = [1, 2, 3].map((i) => ({ id: `b${i}`, user_id: HOST, email: emma.email, status: "confirmed", start_at: `2027-01-1${i + 4}T10:00:00Z`, created_at: "2027-01-01T00:00:00Z" }));
    expect((await call({ action: "book", ...emma, start: START })).code).toBe("too_many_email");
  });
  it("no retrocede en el CRM a quien ya es cliente", async () => {
    db.crm_contacts = [{ id: "c1", user_id: HOST, email: emma.email, stage: "cliente", name: "Emma" }];
    await call({ action: "book", ...emma, start: START });
    expect(db.crm_contacts).toHaveLength(1);
    expect(db.crm_contacts[0].stage).toBe("cliente");
  });
});

describe("cambiar y cancelar", () => {
  const OTHER = "2027-01-12T17:00:00.000Z";
  it("quien reservó la mueve: cambia el mismo evento y los recordatorios empiezan de cero", async () => {
    const { booking } = await call({ action: "book", ...emma, start: START });
    Object.assign(db.gcal_meetings[0], { r1d_sent_at: "2027-01-11T09:00:00Z", flow_state: { s1: { at: "x" } } });
    const r = await call({ action: "reschedule", token: booking.token, start: OTHER, timezone: "Europe/London" });
    expect(r.booking.start_at).toBe(OTHER);
    expect(events).toHaveLength(1);
    expect(events[0].start.date_time).toBe(OTHER);
    expect(events[0].body).toContain("17:00 (London) · 18:00 (Madrid)");
    expect(db.gcal_meetings).toHaveLength(1);
    expect(db.gcal_meetings[0]).toMatchObject({ start_at: OTHER, r1d_sent_at: null, flow_state: {} });
    expect((await call({ action: "slots", minutes: 30 })).slots).toContain(START);   // el hueco viejo vuelve a estar libre
  });
  it("cancela en Google y libera el hueco", async () => {
    const { booking } = await call({ action: "book", ...emma, start: START });
    expect((await call({ action: "cancel", token: booking.token })).booking.status).toBe("cancelled");
    expect(events[0].is_cancelled).toBe(true);
    expect(db.gcal_meetings[0].event_status).toBe("cancelled");
    expect((await call({ action: "slots", minutes: 30 })).slots).toContain(START);
    expect((await call({ action: "cancel", token: booking.token })).code).toBe("cancelled");
  });
  it("si tú la mueves en Google, quien reservó ve la hora nueva", async () => {
    const { booking } = await call({ action: "book", ...emma, start: START });
    db.gcal_meetings[0].start_at = OTHER;
    expect((await call({ action: "manage", token: booking.token })).booking.start_at).toBe(OTHER);
    expect((await call({ action: "manage", token: "nada" })).status).toBe(404);
  });
});

describe("portal: solo admins", () => {
  it("sin sesión, 401; con sesión de cliente, 403", async () => {
    expect((await call({ action: "settings" })).status).toBe(401);
    session = "22222222-2222-4222-8222-222222222222";
    for (const action of ["settings", "save", "preview", "host_cancel"]) expect((await call({ action }, { auth: "jwt" })).status).toBe(403);
  });
  it("guarda el horario y no abre la página sin un calendario donde crear eventos", async () => {
    session = HOST;
    const { page } = await call({ action: "settings" }, { auth: "jwt" });
    expect((await call({ action: "save", page: { ...page, week: { "3": [["08:00", "10:00"]] } } }, { auth: "jwt" })).url).toBe("https://www.funnyleads.com/reunion");
    expect(db.booking_pages[0].config.week["3"]).toEqual([["08:00", "10:00"]]);
    db.gcal_connections[0].auth_type = "ics";
    expect((await call({ action: "save", page }, { auth: "jwt" })).code).toBe("no_calendar");
  });
  it("cerrada, la página pública no da huecos", async () => {
    db.booking_pages[0].active = false;
    expect(await call({ action: "info" })).toMatchObject({ active: false });
    expect((await call({ action: "slots", minutes: 30 })).code).toBe("closed");
  });
});
