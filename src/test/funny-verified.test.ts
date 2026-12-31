// @vitest-environment node
// Funny Verified: el motor de verdad contra una base de datos y un proveedor simulados. Lo importante: cobrar una sola
// vez, devolver lo que no se comprobó, no dar por buena una lista a medias y seguir solo hasta el final.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { borra, CANCELADA, correoLimpio, correosDe, empieza, ErrorProveedor, ESPERA, leerInforme, mira, para, proveedor, repasa, saldo, type Entorno, type Fichero, type Resultado } from "../../supabase/functions/_shared/funny-verified";
import { crearDb } from "./helpers/fake-db";

const ID = "11111111-1111-4111-8111-111111111111", YO = { id: "u1", email: "ana@cliente.es" };
const CORREOS = Array.from({ length: 10 }, (_, i) => `p${i}@empresa.es`);
const TIPOS: Resultado[] = ["ok", "ok", "ok", "ok", "ok", "ok", "catch_all", "unknown", "invalid", "disposable"];

function monta(o: { coins?: number; perfil?: Record<string, unknown>; correos?: string[]; sinClave?: boolean; agencia?: string } = {}) {
  const archivos = new Map<string, Blob>([[`u1/${ID}/correos.csv`, new Blob([(o.correos ?? CORREOS).join("\n")])]]);
  const listas: any[] = [];
  const db: any = crearDb({
    email_verifications: [], lead_lists: [{ id: "22222222-2222-4222-8222-222222222222", user_id: "u1" }], clients: [{ id: "c1", owner_user_id: "ag" }],
    profiles: [{ user_id: "u1", coins: o.coins ?? 100, ...o.perfil }, { user_id: "ag", coins: 50 }],
  }, [], {
    spend_coins: (a: any, t: any) => { const p = t.profiles.find((x: any) => x.user_id === a.p_user); if (p.coins < a.p_amount) return null; p.coins -= a.p_amount; return p.coins; },
    refund_coins: (a: any, t: any) => (t.profiles.find((x: any) => x.user_id === a.p_user).coins += a.p_amount),
    apply_email_verification: (a: any) => { listas.push(a); return a.p_rows.length; },
  });
  // Los valores de fábrica que pone la base de datos de verdad.
  const from = db.from.bind(db);
  db.from = (t: string) => { const q = from(t); const ins = q.insert.bind(q); q.insert = (p: any) => ins(t === "email_verifications" ? { percent: 0, ok: 0, catch_all: 0, unknown: 0, invalid: 0, disposable: 0, coins_charged: 0, coins_refunded: 0, payer_id: null, provider_file_id: null, ...p } : p); return q; };
  db.storage = { from: () => ({
    download: async (k: string) => ({ data: archivos.get(k) ?? null }), upload: async (k: string, b: Blob) => { archivos.set(k, b); return { error: null }; },
    remove: async (ks: string[]) => { ks.forEach((k) => archivos.delete(k)); return { error: null }; },
  }) };
  db.auth = { admin: { getUserById: async () => ({ data: { user: { email: o.agencia ?? "agencia@otra.es" } } }) } };
  const fich = (x: Partial<Fichero>): Fichero => ({ file_id: "77", status: "in_progress", percent: 40, ok: 3, catch_all: 0, unknown: 1, invalid: 0, disposable: 0, seg: 90, error: "", ...x });
  const prov = {
    sube: vi.fn(async () => fich({ percent: 0, ok: 0, unknown: 0 })), mira: vi.fn(async () => fich({})), busca: vi.fn(async (): Promise<Fichero | null> => null),
    baja: vi.fn(async () => new Map<string, Resultado>(CORREOS.map((c, i) => [c, TIPOS[i]]))), para: vi.fn(async () => {}),
  };
  const avisa = vi.fn(async () => {}); let reloj = Date.now();
  const e: Entorno = { db, prov: o.sinClave ? null : prov as any, avisa, ahora: () => reloj };
  return { e, db, prov, avisa, archivos, listas, fich, pasa: (ms: number) => { reloj += ms; }, coins: (u = "u1") => db.t.profiles.find((p: any) => p.user_id === u).coins, fila: () => db.t.email_verifications[0] };
}
const B = { id: ID, name: "lista.csv", total_rows: 12 };

describe("leer correos e informes", () => {
  it("limpia, pasa a minúsculas y quita repetidos", () => {
    expect(correosDe("Correo\n Ana@X.es \n<ana@x.es>\n\"b@y.com\"\nmailto:c@z.io\nno-es\n")).toEqual(["ana@x.es", "b@y.com", "c@z.io"]);
    expect(correoLimpio("a@b")).toBeNull(); expect(correoLimpio(null)).toBeNull();
  });
  it("entiende el informe del proveedor aunque cambie el orden o el separador", () => {
    expect([...leerInforme("\ufeffemail,quality,result,free,role\nA@x.es,good,ok,0,0\nb@x.es,risky,catch_all,0,0\n")!]).toEqual([["a@x.es", "ok"], ["b@x.es", "catch_all"]]);
    expect(leerInforme('"quality";"result";"email"\n"bad";"Disposable";"q@x.es"')!.get("q@x.es")).toBe("disposable");
    expect(leerInforme("nada,que,ver\n1,2,3")).toBeNull();
  });
});

describe("empezar", () => {
  it("cobra 1 coin por correo único, manda sólo correos y no cobra dos veces", async () => {
    const m = monta();
    const r = await empieza(m.e, YO, B);
    expect(r.status).toBe(200); expect(m.coins()).toBe(90);
    expect(m.prov.sube).toHaveBeenCalledWith(`${ID}.csv`, CORREOS);
    expect(r.body.verification).toMatchObject({ status: "running", unique_emails: 10, total_rows: 12, coins_charged: 10 });
    expect(JSON.stringify(r.body)).not.toMatch(/provider|payer/);
    await empieza(m.e, YO, B);
    expect(m.coins()).toBe(90); expect(m.prov.sube).toHaveBeenCalledTimes(1);
  });
  it("sin coins suficientes no empieza ni deja rastro", async () => {
    const m = monta({ coins: 9 });
    expect(await empieza(m.e, YO, B)).toEqual({ status: 402, body: { error: "coins", required: 10, available: 9 } });
    expect(m.coins()).toBe(9); expect(m.archivos.size).toBe(0); expect(m.db.t.email_verifications).toHaveLength(0); expect(m.prov.sube).not.toHaveBeenCalled();
  });
  it("sólo las tres cuentas del equipo son ilimitadas; el resto paga", async () => {
    for (const email of ["support@onepulso.online", "HELLO@onepulso.blog", "equipo@onepulso.online"]) {
      const m = monta({ coins: 0 });
      expect((await empieza(m.e, { id: "u1", email }, B)).body.gratis).toBe(true); expect(m.fila().coins_charged).toBe(0);
    }
    const m = monta({ perfil: { is_client_manager: true, allowed_routes: ["/leads"] } });
    expect((await saldo(m.e, YO)).body).toEqual({ free: false, coins: 100, ready: true });
    await empieza(m.e, YO, B); expect(m.coins()).toBe(90);
  });
  it("el acceso de un cliente lo paga su agencia, salvo si la agencia es una de las tres", async () => {
    const a = monta({ perfil: { client_login_of: "c1" } }); await empieza(a.e, YO, B);
    expect([a.coins(), a.coins("ag")]).toEqual([100, 40]);
    const b = monta({ perfil: { client_login_of: "c1" }, agencia: "support@onepulso.online" }); await empieza(b.e, YO, B);
    expect([b.coins(), b.coins("ag")]).toEqual([90, 50]);
  });
  it("sin la clave puesta avisa y no cobra", async () => {
    const m = monta({ sinClave: true });
    expect((await empieza(m.e, YO, B)).status).toBe(503); expect(m.coins()).toBe(100);
  });
  it("si el proveedor la rechaza, devuelve los coins y no cuenta el motivo técnico", async () => {
    const m = monta(); m.prov.sube.mockRejectedValue(new ErrorProveedor("insufficient_credits"));
    const v: any = (await empieza(m.e, YO, B)).body.verification;
    expect(v).toMatchObject({ status: "error", coins_refunded: 10 }); expect(v.error).not.toMatch(/credit/i);
    expect(m.coins()).toBe(100); expect(m.fila().provider_error).toBe("insufficient_credits");
  });
  it("si se corta al subir, la recupera por su nombre; y si en un día no llega, devuelve", async () => {
    const m = monta(); m.prov.sube.mockRejectedValue(new ErrorProveedor("sin_conexion"));
    await empieza(m.e, YO, B); expect(m.fila().status).toBe("sending"); expect(m.coins()).toBe(90);
    await repasa(m.e); expect(m.prov.busca).not.toHaveBeenCalled();
    m.pasa(4 * 60_000); m.prov.busca.mockResolvedValueOnce(m.fich({ file_id: "88" }));
    await repasa(m.e); expect(m.fila()).toMatchObject({ status: "running", provider_file_id: "88" });
    const n = monta(); n.prov.sube.mockRejectedValue(new ErrorProveedor("sin_conexion"));
    await empieza(n.e, YO, B); n.pasa(4 * 60_000); await repasa(n.e); expect(n.fila().status).toBe("sending");
    n.pasa(25 * 3600_000); await repasa(n.e);
    expect(n.fila().status).toBe("error"); expect(n.coins()).toBe(100);
  });
});

describe("el proveedor se cae (502)", () => {
  const caido = async () => {
    const m = monta(); m.prov.sube.mockRejectedValue(new ErrorProveedor("http_502")); m.prov.busca.mockRejectedValue(new ErrorProveedor("http_502"));
    const v: any = (await empieza(m.e, YO, B)).body.verification;
    expect(v).toMatchObject({ status: "sending", error: ESPERA });
    m.pasa(4 * 60_000); await repasa(m.e); expect(m.fila()).toMatchObject({ status: "sending", error: ESPERA }); return m;
  };
  it("la guarda, la manda sola cuando vuelve y sólo una vez, sin volver a cobrar", async () => {
    const m = await caido(); m.prov.sube.mockClear(); m.prov.sube.mockResolvedValue(m.fich({ percent: 0 })); m.prov.busca.mockResolvedValue(null);
    await repasa(m.e); expect(m.prov.sube).not.toHaveBeenCalled();
    m.pasa(4 * 60_000); await Promise.all([repasa(m.e), repasa(m.e), mira(m.e, "u1", ID)]);
    expect(m.prov.sube).toHaveBeenCalledTimes(1); expect(m.prov.sube).toHaveBeenCalledWith(`${ID}.csv`, CORREOS);
    expect(m.fila()).toMatchObject({ status: "running", provider_file_id: "77", error: null }); expect(m.coins()).toBe(90);
  });
  it("mientras espera se puede cancelar y devuelve todo", async () => {
    const m = await caido(); expect((await para(m.e, "u1", ID)).body.verification).toMatchObject({ status: "error", error: CANCELADA, coins_refunded: 10 });
    expect(m.coins()).toBe(100); m.pasa(9 * 60_000); await repasa(m.e); expect(m.prov.sube).toHaveBeenCalledTimes(1);
  });
  it("si al volver rechaza la clave, no espera un día", async () => {
    const m = await caido(); m.prov.busca.mockRejectedValue(new ErrorProveedor("invalid_api_key")); m.pasa(4 * 60_000); await repasa(m.e);
    expect(m.fila()).toMatchObject({ status: "error", provider_error: "invalid_api_key" }); expect(m.coins()).toBe(100);
  });
});

describe("seguir y terminar", () => {
  let m: ReturnType<typeof monta>;
  beforeEach(async () => { m = monta(); await empieza(m.e, YO, B); });
  it("va contando y al acabar guarda el resultado y avisa una vez", async () => {
    expect((await mira(m.e, "u1", ID)).body.verification).toMatchObject({ status: "running", percent: 40, ok: 3, seconds_left: 90 });
    m.prov.mira.mockResolvedValue(m.fich({ status: "finished", percent: 100 }));
    await Promise.all([repasa(m.e), repasa(m.e)]);
    expect(m.fila()).toMatchObject({ status: "done", ok: 6, catch_all: 1, unknown: 1, invalid: 1, disposable: 1, coins_refunded: 0 });
    expect(await m.archivos.get(`u1/${ID}/resultado.csv`)!.text()).toContain("p6@empresa.es,catch_all");
    expect(m.avisa).toHaveBeenCalledTimes(1); expect(m.coins()).toBe(90);
  });
  it("lo que el informe no trae se devuelve; un informe casi vacío no vale", async () => {
    m.prov.mira.mockResolvedValue(m.fich({ status: "finished" }));
    m.prov.baja.mockResolvedValueOnce(new Map([["p0@empresa.es", "ok" as Resultado]]));
    await repasa(m.e); expect(m.fila().status).toBe("running");
    m.prov.baja.mockResolvedValueOnce(new Map(CORREOS.slice(0, 8).map((c) => [c, "ok" as Resultado])));
    await repasa(m.e); expect(m.fila()).toMatchObject({ status: "done", ok: 8, unknown: 2, coins_refunded: 2 }); expect(m.coins()).toBe(92);
  });
  it("al parar devuelve lo que no se llegó a mirar", async () => {
    m.prov.para.mockImplementation(async () => { m.prov.mira.mockResolvedValue(m.fich({ status: "canceled", unknown: 7 })); });
    m.prov.baja.mockResolvedValue(new Map(CORREOS.map((c, i) => [c, (i < 3 ? "ok" : "unknown") as Resultado])));
    const r = await para(m.e, "u1", ID);
    expect(r.body.verification).toMatchObject({ status: "stopped", ok: 3, unknown: 7, coins_refunded: 6 });   // 1 «unknown» ya estaba mirado
    expect(m.coins()).toBe(96); expect(m.avisa).not.toHaveBeenCalled();
  });
  it("un fallo suelto no la da por perdida; dos días seguidos sí, y devuelve todo", async () => {
    m.prov.mira.mockRejectedValue(new ErrorProveedor("http_500"));
    await repasa(m.e); expect(m.fila().status).toBe("running");
    m.pasa(49 * 3600_000); await repasa(m.e); expect(m.fila().status).toBe("error"); expect(m.coins()).toBe(100);
  });
  it("nadie ve, para ni borra la lista de otra persona", async () => {
    for (const f of [mira, para]) expect((await f(m.e, "otro", ID)).status).toBe(404);
    await borra(m.e, "otro", ID); expect(m.db.t.email_verifications).toHaveLength(1);
    expect((await borra(m.e, "u1", ID)).status).toBe(409);
    m.prov.mira.mockResolvedValue(m.fich({ status: "finished" })); await repasa(m.e);
    expect((await borra(m.e, "u1", ID)).status).toBe(200); expect(m.archivos.size).toBe(0);
  });
});

it("si era una de tus listas, apunta el resultado en sus contactos", async () => {
  const m = monta(); await empieza(m.e, YO, { ...B, source: "list", list_id: "22222222-2222-4222-8222-222222222222" });
  m.prov.mira.mockResolvedValue(m.fich({ status: "finished" })); await repasa(m.e);
  expect(m.listas[0].p_rows.map((x: any) => x.s)).toEqual(["valid", "valid", "valid", "valid", "valid", "valid", "risky", "risky", "invalid", "invalid"]);
});

describe("hablar con el proveedor", () => {
  const con = (...rs: (string | Error)[]) => { const f = vi.fn(async (_u: any, _i?: any) => { const r = rs.shift()!; if (r instanceof Error) throw r; return new Response(r); }); return { p: proveedor("CLAVE", f as any), f }; };
  it("sube un archivo con sólo la columna email", async () => {
    const { p, f } = con('{"file_id":"9","status":"in_queue_to_start","percent":0}');
    expect((await p.sube("x.csv", ["a@b.es"])).file_id).toBe("9");
    const fd = f.mock.calls[0][1].body as FormData; expect(await (fd.get("file_contents") as File).text()).toBe("email\na@b.es\n");
  });
  it("los errores no llevan nunca la clave", async () => {
    for (const r of ['{"error":"invalid_api_key"}', new Error("fallo en https://x?key=CLAVE"), "<html>"]) {
      const { p } = con(r); const x: any = await p.mira("1").catch((e) => e);
      expect(x).toBeInstanceOf(ErrorProveedor); expect(String(x.message)).not.toContain("CLAVE");
    }
    const { p } = con('{"error":"invalid_api_key"}'); await expect(p.baja("1")).rejects.toThrow("invalid_api_key");
  });
});
