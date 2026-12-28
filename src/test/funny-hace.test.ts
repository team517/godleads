// Funny hace los cambios (28-12-2026): permiso una vez, se aplica, se comprueba y se puede deshacer. Se ejecuta el
// código de la función funny-ai contra la base simulada; sólo el modelo es de mentira.
import { describe, expect, it } from "vitest";
import { decidirPermiso, responder, type Ctx, type Modelo } from "../../supabase/functions/funny-ai/agente";
import { TOOLS_FUNNY, cambiaAlgo } from "../../supabase/functions/_shared/funny-ai-tools";
import { escenaDe, textoPaso, type EventoFunny } from "../../supabase/functions/_shared/funny-hace";
import { construirAccion, horaMadrid } from "../../supabase/functions/_shared/funny-ai-rules";
import { crearDb } from "./helpers/fake-db";

const YO = "u1", C1 = "11111111-1111-4111-8111-111111111111", S1 = "21111111-1111-4111-8111-111111111111", S2 = "22222222-1111-4111-8111-111111111111";
const base = (estado = "draft", ajustes: any[] = []) => {
  const db: any = crearDb({
    campaigns: [{ id: C1, user_id: YO, name: "Clínicas", status: estado, account_tags: ["ES"], daily_limit: 50 }],
    campaign_steps: [
      { id: S1, campaign_id: C1, step_order: 1, subject: "Hola", body: "Texto A", delay_days: 0, variants: [], variants_off: [], senders: null },
      { id: S2, campaign_id: C1, step_order: 2, subject: "", body: "Seguimiento", delay_days: 2, variants: [], variants_off: [], senders: null },
    ],
    email_accounts: [
      { id: "a1", user_id: YO, email: "carla@a.com", first_name: "Carla", tags: ["ES"], status: "connected" },
      { id: "a2", user_id: YO, email: "carol@a.com", first_name: "Carol", tags: ["ES"], status: "connected" },
    ],
    campaign_accounts: [], campaign_leads: [], ai_settings: ajustes, ai_sources: [], ai_memories: [], ai_actions: [], ia_mod_changes: [], auto_reply_rules: [], campaign_starts: [],
    ai_chats: [{ id: "ch", user_id: YO, title: "x" }],
    ai_messages: [{ id: "m0", chat_id: "ch", user_id: YO, role: "user", content: "hazlo", hidden: false, created_at: "2026-01-01T00:00:00Z" }],
  });
  // Como en producción: hidden=false por defecto y fechas crecientes.
  let n = 0;
  const from = db.from.bind(db);
  db.from = (t: string) => { const q = from(t); const ins = q.insert.bind(q); q.insert = (p: any) => ins((Array.isArray(p) ? p : [p]).map((x) => (t === "ai_messages" ? { hidden: false, cards: null, created_at: new Date(Date.UTC(2026, 1, 1, 0, 0, ++n)).toISOString(), ...x } : x))); return q; };
  return db;
};
type Llamada = [string, Record<string, unknown>];
/** Un modelo que contesta lo que le pongamos, por turnos. */
const guion = (...turnos: (string | Llamada[])[]) => {
  const vistos: any[][] = []; let k = 0, id = 0;
  const modelo: Modelo = async (m) => {
    vistos.push(JSON.parse(JSON.stringify(m)));
    const t = turnos[k++] ?? "Fin.";
    return typeof t === "string" ? { content: t } : { content: "", tool_calls: t.map(([name, args]) => ({ id: `t${++id}`, function: { name, arguments: JSON.stringify(args) } })) };
  };
  return { modelo, vistos };
};
const ctx = (db: any, modelo: Modelo, eventos?: EventoFunny[]): Ctx => ({ admin: db, user: db, uid: YO, email: "yo@x.es", modelo, emitir: eventos ? (e) => eventos.push(e) : undefined });
const ENCARGO: Llamada[] = [["crear_variante", { step_id: S1, asunto: "Otra idea", cuerpo: "Hola {{first_name}},\n\nTexto B" }]];
const REPARTO: Llamada[] = [["asignar_version", { campaign_id: C1, repartos: [{ version: "A", personas: ["Carla"] }, { version: "B", personas: ["Carol"] }] }]];

describe("sin permiso no toca nada; con un clic lo hace", () => {
  it("enseña lo que va a hacer, y al permitir hace justo eso y sigue hasta el final", async () => {
    const db = base(), g = guion(ENCARGO);
    const r: any = await responder(ctx(db, g.modelo), "ch", { campanaId: C1 });
    expect(r.message.cards).toEqual([{ type: "permiso", estado: "pide", campana_id: C1, pasos: [expect.objectContaining({ texto: "Escribir una versión nueva del mensaje 1 de «Clínicas»", escena: expect.objectContaining({ t: "correo", asunto: "Otra idea" }) })] }]);
    expect(db.t.campaign_steps[0].variants).toEqual([]);
    expect(db.t.ia_mod_changes).toHaveLength(0);

    expect(await decidirPermiso(db, "otro", r.message.id, true)).toBeNull();
    expect(await decidirPermiso(db, YO, r.message.id, true)).toEqual({ chat_id: "ch", campana_id: C1 });
    expect(await decidirPermiso(db, YO, r.message.id, true)).toBeNull(); // dos clics no lo hacen dos veces

    const g2 = guion(REPARTO, "Listo: Carla envía la A y Carol la B."), ev: EventoFunny[] = [];
    const r2: any = await responder(ctx(db, g2.modelo, ev), "ch", { permiso: true, sigue: true, campanaId: C1 });
    const s1 = db.t.campaign_steps[0];
    expect(s1.variants).toHaveLength(1);
    expect(s1.senders).toEqual({ names: ["Carla"] });
    expect(s1.variants[0].senders).toEqual({ names: ["Carol"] });
    expect(r2.message.content).toBe("Listo: Carla envía la A y Carol la B.");
    expect(r2.message.cards.map((c: any) => c.type)).toEqual(["cambio", "cambio"]);
    // La primera vuelta ya ve el resultado de lo permitido, no el aviso de «falta permiso».
    expect(JSON.stringify(g2.vistos[0].filter((m) => m.role === "tool"))).not.toContain("falta_permiso");
    expect(ev.filter((e) => e.e === "paso")).toHaveLength(2);
    expect(ev.filter((e) => e.e === "hecho").every((e: any) => e.ok && e.cambia && e.campaign_id === C1)).toBe(true);
  });
  it("«Ahora no» deja todo igual y la IA se entera", async () => {
    const db = base();
    const r: any = await responder(ctx(db, guion(ENCARGO).modelo), "ch");
    await decidirPermiso(db, YO, r.message.id, false);
    expect(db.t.ai_messages.find((m: any) => m.role === "tool").content).toContain("rechazado");
    expect(db.t.campaign_steps[0].variants).toEqual([]);
  });
  it("mirar no pide permiso", async () => {
    const db = base(), g = guion([["ver_reparto", { campaign_id: C1 }]], "Envían Carla y Carol.");
    const r: any = await responder(ctx(db, g.modelo), "ch");
    expect(r.message.content).toBe("Envían Carla y Carol.");
    expect(r.message.cards).toBeNull();
  });
});

describe("con permiso", () => {
  const full = [{ user_id: YO, autonomy: "full", autopilot_terms_at: null }];
  it("también cambia una campaña activa, comprobado", async () => {
    const db = base("active", full), g = guion([["editar_mensaje", { step_id: S2, cuerpo: "¿Lo viste, {{first_name}}?" }]], "Cambiado.");
    const r: any = await responder(ctx(db, g.modelo), "ch");
    expect(db.t.campaign_steps[1].body).toContain("¿Lo viste");
    expect(r.message.cards[0].type).toBe("cambio");
    expect(db.t.ia_mod_changes[0].status).toBe("applied");
  });
  it("borrar, encender un agente y lanzar siguen esperando al usuario", async () => {
    const db = base("draft", full);
    db.t.auto_reply_rules.push({ id: "ag", user_id: YO, name: "Bot", is_active: false, reply_mode: "draft", campaign_ids: [] });
    const g = guion([["eliminar_mensaje", { step_id: S2 }], ["editar_agente", { agente_id: "ag", encendido: true }], ["lanzar_campana", { campana_id: C1 }]], "Te lo dejo para confirmar.");
    const r: any = await responder(ctx(db, g.modelo), "ch");
    expect(db.t.campaign_steps).toHaveLength(2);
    expect(db.t.auto_reply_rules[0].is_active).toBe(false);
    expect(db.t.campaigns[0].status).toBe("draft");
    expect(r.message.cards.map((c: any) => c.type)).toEqual(["pendiente", "pendiente", "action"]);
  });
  it("si dice que está hecho sin haberlo hecho, se le obliga a hacerlo", async () => {
    const db = base("draft", full), g = guion("He cambiado el asunto del primer correo.", [["editar_mensaje", { step_id: S1, asunto: "Nuevo asunto" }]], "Ahora sí.");
    const r: any = await responder(ctx(db, g.modelo), "ch");
    expect(db.t.campaign_steps[0].subject).toBe("Nuevo asunto");
    expect(r.message.content).toBe("Ahora sí.");
  });
  it("un fallo no se disfraza de éxito", async () => {
    const db = base("draft", full), g = guion([["asignar_version", { campaign_id: C1, repartos: [{ version: "A", personas: ["Marta"] }] }]], "He asignado la versión A a Marta.");
    const r: any = await responder(ctx(db, g.modelo), "ch");
    expect(r.message.content).toContain("NO se ha podido aplicar");
  });
  it("sabe qué campañas tiene, qué se cambió antes y lo que hay en pantalla", async () => {
    const db = base("draft", full);
    db.t.ia_mod_changes.push({ id: "x", client_user_id: YO, summary: "Límite a 80", status: "applied", created_at: "2026-01-01T00:00:00Z" });
    const g = guion("Vale.");
    await responder(ctx(db, g.modelo), "ch", { campanaId: C1 });
    const sis = g.vistos[0][0].content;
    for (const t of [`Clínicas · draft · ${C1}`, "Límite a 80", "LO QUE TIENE DELANTE", "Texto A", S1]) expect(sis).toContain(t);
  });
});

describe("herramientas y mini pantalla", () => {
  it("sin nombres repetidos y con todo lo del panel", () => {
    const n = TOOLS_FUNNY.map((t) => t.function.name);
    expect(new Set(n).size).toBe(n.length);
    for (const x of ["asignar_version", "crear_agente", "organizar_cuentas", "organizar_carpetas", "programar_campana", "editar_mensaje"]) expect(n).toContain(x);
    for (const x of ["editar_secuencia", "editar_opciones"]) expect(n).not.toContain(x);
    expect(n.some((x) => /campana/.test(x) && /elimin|borr/.test(x))).toBe(false);
    for (const x of n) { expect(textoPaso(x, {}), x).not.toBe("Trabajando en ello"); expect(escenaDe(x, {})).toHaveProperty("t"); }
    expect(cambiaAlgo("ver_campana")).toBe(false);
    expect(cambiaAlgo("asignar_version")).toBe(true);
  });
  it("programar: hora de Madrid, en verano y en invierno", () => {
    expect(new Date(horaMadrid("2027-01-05", "09:00")!).toISOString()).toBe("2027-01-05T08:00:00.000Z");
    expect(new Date(horaMadrid("2027-07-05", "9:00")!).toISOString()).toBe("2027-07-05T07:00:00.000Z");
    expect(horaMadrid("2027-02-31", "09:00")).toBeNull();
    expect(construirAccion("programar_campana", { campana_id: C1, dia: "2020-01-01", hora: "09:00" })).toHaveProperty("error");
  });
});
