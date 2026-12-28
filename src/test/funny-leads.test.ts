// Funny y los leads (28-12-2026): descargarlos, meterlos en su campaña y moverlos. Corre el código de verdad de funny-ai
// contra la base simulada; sólo el modelo y la petición de la descarga son de mentira.
import { describe, expect, it, vi } from "vitest";
import { deshacerLeads, ejecutarAccion, responder, type Ctx, type Modelo } from "../../supabase/functions/funny-ai/agente";
import { busquedaApollo, lugarApollo, milesDe, tramosDe } from "../../supabase/functions/_shared/apollo-busqueda";
import { esEnlaceApollo } from "../../supabase/functions/_shared/credits";
import { cambiaAlgo, seApruebaSola, TOOLS_FUNNY } from "../../supabase/functions/_shared/funny-ai-tools";
import { construirAccion, detalleAccion, necesitaConfirmacion } from "../../supabase/functions/_shared/funny-ai-rules";
import { escenaDe, textoPaso } from "../../supabase/functions/_shared/funny-hace";
import { faseDescarga, type Descarga } from "@/components/funny-ia/LeadCards";
import { cerrarPedidos } from "../../supabase/functions/_shared/cerrar-pedidos";
import { crearDb } from "./helpers/fake-db";

const YO = "u1", A = "11111111-1111-4111-8111-111111111111", B = "22222222-1111-4111-8111-111111111111", L = "33333333-1111-4111-8111-111111111111";
const FILTROS = { nombre: "Clínicas Madrid", cargos: ["CEO", "gerente"], ubicaciones: ["Madrid, España"], sectores: ["clínica dental"], empleados_min: 11, empleados_max: 200, cantidad: 1000 };

const base = (o: { auto?: boolean; coins?: number; gratis?: boolean; nLista?: number } = {}) => {
  let quedanLista = o.nLista ?? 4500, movibles = 3000; const pedidos: any[] = [];
  const mete = (t: any, camp: string, n: number) => { for (let i = 0; i < n; i++) t.campaign_leads.push({ id: `cl${t.campaign_leads.length}`, campaign_id: camp }); };
  const db: any = crearDb({
    campaigns: [{ id: A, user_id: YO, name: "Origen", status: "draft" }, { id: B, user_id: YO, name: "Destino", status: "draft" }],
    lead_lists: [{ id: L, user_id: YO, name: "Mi lista" }], leads: [], campaign_leads: [], campaign_steps: [], campaign_accounts: [], email_accounts: [], lead_processing_jobs: [],
    ai_settings: o.auto ? [{ user_id: YO, autonomy: "full" }] : [], ai_sources: [], ai_memories: [], ai_actions: [], ia_mod_changes: [], auto_reply_rules: [], campaign_starts: [],
    ai_chats: [{ id: "ch", user_id: YO, title: "x" }], ai_messages: [{ id: "m0", chat_id: "ch", user_id: YO, role: "user", content: "hazlo", hidden: false, created_at: "2026-01-01T00:00:00Z" }],
  }, [], {
    my_credit_status: () => [{ free: !!o.gratis, credits: o.coins ?? 5000 }],
    list_to_campaign: (a: any, t: any) => {
      if (!a.p_max) return { disponibles: quedanLista };
      const n = Math.min(a.p_max, quedanLista); quedanLista -= n; mete(t, a.p_campaign, n); return { added: n };
    },
    move_campaign_leads: (a: any, t: any) => {
      const hay = a.p_campo ? 40 : movibles;
      if (!a.p_max) return { disponibles: hay };
      const n = Math.min(a.p_max, hay, movibles); movibles -= n; mete(t, a.p_to, n); return { added: n };
    },
    undo_lead_move: (() => { let v = 0; return () => (v++ ? { hechas: 995, total: 1000, quedan: false } : { hechas: 2000, total: 2000, quedan: true }); })(),
  });
  db.functions = { invoke: vi.fn(async (_n: string, { body }: any) => { pedidos.push(body); return { data: { ok: true, job: { id: "job-1" } }, error: null }; }) };
  let n = 0; const from = db.from.bind(db);
  db.from = (t: string) => { const q = from(t); const ins = q.insert.bind(q); q.insert = (p: any) => ins((Array.isArray(p) ? p : [p]).map((x) => (t === "ai_messages" ? { hidden: false, cards: null, created_at: new Date(Date.UTC(2026, 1, 1, 0, 0, ++n)).toISOString(), ...x } : t === "ai_actions" ? { status: "pending", ...x } : x))); return q; };
  return { db, pedidos };
};
type Llamada = [string, Record<string, unknown>];
const guion = (...turnos: (string | Llamada[])[]) => {
  const vistos: any[][] = []; let k = 0, id = 0;
  const modelo: Modelo = async (m) => { vistos.push(JSON.parse(JSON.stringify(m))); const t = turnos[k++] ?? "Fin."; return typeof t === "string" ? { content: t } : { content: "", tool_calls: t.map(([name, a]) => ({ id: `t${++id}`, function: { name, arguments: JSON.stringify(a) } })) }; };
  return { modelo, vistos };
};
const ctx = (db: any, modelo: Modelo): Ctx => ({ admin: db, user: db, uid: YO, email: "yo@x.es", modelo });

describe("la búsqueda", () => {
  it("sale con el formato de Apollo, email comprobado y tramos que existen", () => {
    const b: any = busquedaApollo(FILTROS);
    expect(esEnlaceApollo(b.url)).toBe(true);
    expect(b.url).toContain("contactEmailStatusV2[]=verified");
    expect(b.url).toContain("personLocations[]=Madrid%2C%20Spain");
    for (const t of ["11%2C20", "21%2C50", "51%2C100", "101%2C200"]) expect(b.url).toContain(`organizationNumEmployeesRanges[]=${t}`);
    expect(b.url).not.toContain("51%2C200");
  });
  it("de mil en mil, y dice qué falta", () => {
    expect([100, 1000, 1001, 999999].map(milesDe)).toEqual([1000, 1000, 2000, 50000]);
    expect(tramosDe(null, null)).toEqual([]);
    expect(tramosDe(50, null)[0]).toEqual([51, 100]);      // «más de 50»
    expect(tramosDe(11, 50)).toEqual([[11, 20], [21, 50]]);
    expect(tramosDe(null, 50)).toEqual([[1, 10], [11, 20], [21, 50]]);
    expect(tramosDe(10, 10)).toEqual([[1, 10]]);
    expect(tramosDe(5, 8)).toEqual([[1, 10]]);
    expect(lugarApollo("Alemania")).toBe("Germany");
    expect(busquedaApollo({ ...FILTROS, cargos: [] })).toHaveProperty("error");
    expect(busquedaApollo({ ...FILTROS, ubicaciones: [] })).toHaveProperty("error");
    expect((busquedaApollo({ ...FILTROS, nombre: "x".repeat(90) }) as any).nombre.length).toBeLessThanOrEqual(45);
  });
});

describe("descargar gasta coins: siempre se aprueba viendo el coste", () => {
  it("ni con piloto automático se pide sola; al aprobar va a su campaña y a su chat", async () => {
    expect(necesitaConfirmacion("download_leads", "full", true as any)).toBe(true);
    const { db, pedidos } = base({ auto: true });
    const r: any = await responder(ctx(db, guion([["descargar_leads", { ...FILTROS, campana_id: B }]], "Te la dejo lista para aprobar.").modelo), "ch");
    expect(pedidos).toHaveLength(0);
    const card = r.message.cards.find((c: any) => c.type === "action");
    expect(card.detail.join(" ")).toMatch(/Cuesta 1\.000 coins de los 5\.000/);
    const row = db.t.ai_actions[0];
    expect(row).toMatchObject({ kind: "download_leads", status: "pending" });
    const e = await ejecutarAccion(db, db, YO, row);
    expect(e.ok).toBe(true); expect(e.texto).toMatch(/entran solos en «Destino»/);
    expect(pedidos).toEqual([expect.objectContaining({ action: "start", requested: 1000, campaign_id: B, chat_id: "ch", file_name: "Clínicas Madrid" })]);
  });
  it("sin permiso general también enseña directamente la tarjeta con el coste", async () => {
    const { db } = base();
    const r: any = await responder(ctx(db, guion([["descargar_leads", FILTROS]], "Lista.").modelo), "ch");
    expect(r.message.cards.map((c: any) => c.type)).toEqual(["action"]);
    expect(seApruebaSola("descargar_leads")).toBe(true); expect(cambiaAlgo("mover_leads")).toBe(true);
  });
  it("si no llegan los coins no se pide nada y se dice", async () => {
    const { db, pedidos } = base({ auto: true, coins: 300 }), g = guion([["descargar_leads", FILTROS]], "Te faltan coins.");
    await responder(ctx(db, g.modelo), "ch");
    expect(JSON.stringify(g.vistos[1])).toMatch(/Le faltan coins/);
    expect(db.t.ai_actions).toHaveLength(0); expect(pedidos).toHaveLength(0);
  });
  it("si el pedido falla, queda como fallido con el motivo", async () => {
    const { db } = base(); db.functions.invoke = async () => ({ data: null, error: { context: { json: async () => ({ error: "No tienes coins suficientes." }) } } });
    const p = construirAccion("descargar_leads", FILTROS);
    db.t.ai_actions.push({ id: "x", user_id: YO, chat_id: "ch", kind: "download_leads", payload: p, status: "pending" });
    expect(await ejecutarAccion(db, db, YO, db.t.ai_actions[0])).toMatchObject({ ok: false, error: "No tienes coins suficientes." });
    expect(db.t.ai_actions[0].status).toBe("failed");
  });
  it("en Tareas también se ve lo que cuesta", () => {
    expect(detalleAccion(construirAccion("descargar_leads", FILTROS) as any).join(" ")).toContain("Hasta 1.000 coins");
  });
});

describe("crear campaña con leads, meter y mover", () => {
  it("«crea una campaña y mete mi lista»: de una vez, con los 4.500 dentro", async () => {
    const { db } = base({ auto: true });
    await responder(ctx(db, guion([["crear_campana", { nombre: "Nueva", pasos: [{ asunto: "Hola", cuerpo: "Hola {{first_name}}" }], lista_id: L }]], "Hecho.").modelo), "ch");
    const c = db.t.campaigns.find((x: any) => x.name === "Nueva");
    expect(c).toBeTruthy();
    expect(db.t.campaign_leads.filter((x: any) => x.campaign_id === c.id)).toHaveLength(4500);
    expect(db.t.ai_actions[0]).toMatchObject({ status: "applied", result: { leads_added: 4500 } });
  });
  it("mueve la cantidad justa, lo comprueba y se puede deshacer", async () => {
    const { db } = base({ auto: true });
    const r: any = await responder(ctx(db, guion([["mover_leads", { de_campana_id: A, a_campana_id: B, cantidad: 2500 }]], "Movidos.").modelo), "ch");
    const a = db.t.ai_actions[0];
    expect(a).toMatchObject({ status: "applied", result: { leads_moved: 2500, total: 2500 } });
    expect(r.message.cards[0].detail.join(" ")).toMatch(/2\.500 leads de «Origen»/);
    const u = await deshacerLeads(db, db, YO, a.id);
    expect(u.nota).toBe("2.995 leads han vuelto a su campaña; 5 ya habían empezado y se quedan");
    await expect(deshacerLeads(db, db, YO, a.id)).rejects.toThrow(/ya no se puede/);
    await expect(deshacerLeads(db, db, "otro", a.id)).rejects.toThrow();
  });
  it("una lista ya metida, o una campaña que no es suya, no deja tarjetas falsas", async () => {
    const { db } = base({ auto: true, nLista: 0 }), g = guion([["anadir_leads", { campana_id: B, lista_id: L }], ["mover_leads", { de_campana_id: "99999999-1111-4111-8111-111111111111", a_campana_id: B }]], "Nada que hacer.");
    await responder(ctx(db, g.modelo), "ch");
    expect(db.t.ai_actions).toHaveLength(0);
    expect(JSON.stringify(g.vistos[1])).toMatch(/nadie nuevo que meter/);
    expect(JSON.stringify(g.vistos[1])).toMatch(/origen no existe/);
  });
  it("las herramientas validan lo que les llega y se ven en la mini pantalla", () => {
    expect(construirAccion("mover_leads", { de_campana_id: A, a_campana_id: A })).toHaveProperty("error");
    expect(construirAccion("mover_leads", { de_campana_id: A, a_campana_id: B, campo: "city" })).toHaveProperty("error");
    expect(construirAccion("anadir_leads", { campana_id: B })).toHaveProperty("error");
    expect(textoPaso("mover_leads", {}, { campana: "Destino", desde: "Origen" })).toBe("Moviendo leads de «Origen» a «Destino»");
    expect(escenaDe("descargar_leads", FILTROS, { campana: "Destino" })).toMatchObject({ t: "leads", a: "Destino", cuantos: "1.000" });
    const nombres = TOOLS_FUNNY.map((t: any) => t.function.name);
    for (const n of ["descargar_leads", "ver_listas", "ver_leads", "mover_leads", "preparar_csv", "anadir_leads", "crear_campana"]) expect(nombres.filter((x: string) => x === n)).toHaveLength(1);
  });
});

describe("la descarga en directo dice la verdad", () => {
  const j: Descarga = { status: "processing", requested: 1000, enriched: 0, campaign_id: B, campaign_added: 0, cerrado_at: null, credits_refunded: 0, result_list_id: null, error: null, created_at: "" };
  it("sólo dice «dentro» cuando están dentro", () => {
    expect(faseDescarga(j)).toMatchObject({ paso: 1, mal: false });
    expect(faseDescarga({ ...j, status: "completed", enriched: 900 })).toMatchObject({ paso: 2, texto: "900 encontrados: entrando en la campaña…" });
    expect(faseDescarga({ ...j, status: "completed", enriched: 900, campaign_added: 900, cerrado_at: "x", credits_refunded: 100 })).toMatchObject({ paso: 3, texto: "900 leads dentro de la campaña. Te hemos devuelto 100 coins." });
    expect(faseDescarga({ ...j, status: "completed", campaign_id: null, enriched: 900 }).texto).toMatch(/en tus Listas/);
    expect(faseDescarga({ ...j, status: "failed", error: "Sin leads" })).toMatchObject({ mal: true, texto: "Sin leads" });
  });
});

describe("cuando llega la descarga", () => {
  const monta = (job: any) => {
    let quedan = 4300; const topes: any[] = [];
    const db: any = crearDb({
      lead_processing_jobs: [{ id: "j", user_id: YO, status: "completed", file_name: "Clínicas", campaign_id: B, chat_id: "ch", campaign_added: 0, result_list_id: L, enriched: 4300, error: null, cerrado_at: null, created_at: "2026-01-01", ...job },
        { id: "viejo", user_id: YO, status: "completed", file_name: "De siempre", campaign_id: null, chat_id: null, campaign_added: 0, result_list_id: L, enriched: 10, error: null, cerrado_at: null, created_at: "2026-01-01" }],
      campaigns: [{ id: B, user_id: YO, name: "Destino" }], ai_messages: [], ai_chats: [{ id: "ch", user_id: YO }],
    }, [], { list_to_campaign_srv: (a: any) => { topes.push(a); const n = Math.min(a.p_max, quedan); quedan -= n; return { added: n }; } });
    return { db, topes };
  };
  it("los mete todos en su campaña, avisa una vez en el chat y no toca los pedidos de siempre", async () => {
    const { db, topes } = monta({});
    await cerrarPedidos(db);
    expect(topes[0]).toMatchObject({ p_user: YO, p_list: L, p_campaign: B, p_max: 2000 });
    expect(db.t.lead_processing_jobs[0]).toMatchObject({ campaign_added: 4300 });
    expect(db.t.lead_processing_jobs[0].cerrado_at).toBeTruthy();
    expect(db.t.lead_processing_jobs[1].cerrado_at).toBeNull();
    expect(db.t.ai_messages).toHaveLength(1);
    expect(db.t.ai_messages[0].content).toBe("Ya están: 4.300 leads nuevos dentro de «Destino». También los tienes en Listas como «Clínicas».");
    await cerrarPedidos(db);
    expect(db.t.ai_messages).toHaveLength(1);
  });
  it("sin campaña los deja en Listas; si no dio leads, lo cuenta", async () => {
    const a = monta({ campaign_id: null }); await cerrarPedidos(a.db);
    expect(a.topes).toHaveLength(0); expect(a.db.t.ai_messages[0].content).toMatch(/4\.300 leads en tu lista «Clínicas»/);
    const b = monta({ status: "failed", error: "Sin resultados.", result_list_id: null }); await cerrarPedidos(b.db);
    expect(b.db.t.ai_messages[0].content).toMatch(/no ha dado leads: Sin resultados\./);
    const c = monta({ status: "processing" }); await cerrarPedidos(c.db); expect(c.db.t.ai_messages).toHaveLength(0);
  });
});
