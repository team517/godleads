// La IA hace cambios en todo el panel y comprueba que han quedado (28-12-2026). El código del servidor,
// tal cual, contra la base simulada.
import { describe, expect, it } from "vitest";
import { confirmarCambio, deshacer, ejecutar } from "../../supabase/functions/ia-modificaciones/agente";
import { repartoDe, versionesDeCuenta } from "../../supabase/functions/_shared/version-senders";
import { crearDb } from "./helpers/fake-db";

const YO = "u1";
const cuentas = [
  ...Array.from({ length: 3 }, (_, i) => ({ id: `ca${i}`, user_id: YO, email: `carla${i}@a.com`, first_name: "Carla", last_name: "Ruiz", tags: ["ES"], status: "connected" })),
  ...Array.from({ length: 2 }, (_, i) => ({ id: `co${i}`, user_id: YO, email: `carol${i}@b.com`, first_name: "Carol", last_name: "Vega", tags: ["ES"], status: "connected" })),
];
const base = (estado = "draft") => crearDb({
  campaigns: [
    { id: "c1", user_id: YO, name: "Clínicas", status: estado, account_tags: ["ES"], daily_limit: 50 },
    { id: "c2", user_id: YO, name: "Pymes", status: "draft", account_tags: [] },
    { id: "ajena", user_id: "otro", name: "Ajena", status: "draft", account_tags: [] },
  ],
  campaign_steps: [
    { id: "s1", campaign_id: "c1", step_order: 1, subject: "A1", body: "Texto A", delay_days: 0, variants: [{ subject: "B1", body: "Texto B" }], variants_off: [], senders: null },
    { id: "s2", campaign_id: "c1", step_order: 2, subject: "", body: "Seguimiento", delay_days: 2, variants: [], variants_off: [], senders: null },
  ],
  campaign_accounts: [], email_accounts: cuentas, ia_mod_changes: [], campaign_folders: [], campaign_folder_items: [], auto_reply_rules: [], crm_contacts: [],
});
const ctx = (db: any) => ({ db, cliente: { id: YO, email: "yo@x.es", nombre: "", empresa: "", instrucciones: "", skills: "", enlace: "" }, autor: "yo@x.es", tarjetas: [] as any[] });
const cambio = (db: any, i = -1) => db.t.ia_mod_changes.at(i);

describe("quién envía cada versión", () => {
  const repartos = [{ version: "A", personas: ["Carla"] }, { version: "B", personas: ["carol"] }];
  it("Carla la A y Carol la B: guardado, comprobado y sin cruzarse", async () => {
    const db = base(), c = ctx(db);
    const r: any = await ejecutar(c, "asignar_version", { campaign_id: "c1", repartos });
    expect(r).toMatchObject({ hecho: true, verificado: true, cuentas_sin_version: 0, mensajes_sin_esas_versiones: [2] });
    const s1 = db.t.campaign_steps[0];
    for (const a of cuentas) expect(versionesDeCuenta(s1, a)).toEqual([a.first_name === "Carla" ? 0 : 1]);
    expect(c.tarjetas[0]).toMatchObject({ type: "cambio", lineas: expect.arrayContaining(["Versión A: Carla · 3 cuentas", "Versión B: carol · 2 cuentas"]) });
    // El seguimiento no tiene B: se queda como estaba.
    expect(db.t.campaign_steps[1].senders).toBeNull();
    await deshacer(db, cambio(db), YO);
    expect(repartoDe(db.t.campaign_steps[0], cuentas).porVersion.map((x) => x.length)).toEqual([5, 5]);
  });
  it("cambiar a alguien de versión lo quita de la otra", async () => {
    const db = base(), c = ctx(db);
    await ejecutar(c, "asignar_version", { campaign_id: "c1", repartos });
    await ejecutar(c, "asignar_version", { campaign_id: "c1", repartos: [{ version: "B", personas: ["Carla", "Carol"] }] });
    const s1 = db.t.campaign_steps[0];
    expect(s1.senders).toBeNull();
    expect(versionesDeCuenta(s1, cuentas[0])).toEqual([1]);
  });
  it("no inventa: persona que no está, versión que no existe o alguien repetido", async () => {
    const db = base(), c = ctx(db);
    expect(await ejecutar(c, "asignar_version", { campaign_id: "c1", repartos: [{ version: "B", personas: ["Marta"] }] })).toMatchObject({ error: expect.stringContaining("marta"), personas_de_la_campana: ["Carla", "Carol"] });
    expect(await ejecutar(c, "asignar_version", { campaign_id: "c1", repartos: [{ version: "C", personas: ["Carla"] }] })).toMatchObject({ error: expect.stringContaining("crear_variante") });
    expect(await ejecutar(c, "asignar_version", { campaign_id: "c1", repartos: [{ version: "A", personas: ["Carla"] }, { version: "B", personas: ["Carla"] }] })).toHaveProperty("error");
    expect(await ejecutar(c, "asignar_version", { campaign_id: "c2", repartos })).toHaveProperty("error"); // sin cuentas
    expect(db.t.ia_mod_changes).toHaveLength(0);
  });
  it("en una campaña activa espera confirmación y luego se aplica igual", async () => {
    const db = base("active"), c = ctx(db);
    expect(await ejecutar(c, "asignar_version", { campaign_id: "c1", repartos })).toMatchObject({ pendiente: true });
    expect(db.t.campaign_steps[0].senders).toBeNull();
    expect(await confirmarCambio(db, cambio(db))).toMatchObject({ status: "applied" });
    expect(db.t.campaign_steps[0].senders).toEqual({ names: ["Carla"] });
    await deshacer(db, cambio(db), YO);
    expect(db.t.campaign_steps[0].senders).toBeNull();
  });
  it("ver_reparto cuenta quién envía qué, y quitar lo deja libre", async () => {
    const db = base(), c = ctx(db);
    await ejecutar(c, "asignar_version", { campaign_id: "c1", repartos });
    const v: any = await ejecutar(c, "ver_reparto", { campaign_id: "c1" });
    expect(v.personas).toEqual([{ nombre: "Carla", cuentas: 3 }, { nombre: "Carol", cuentas: 2 }]);
    expect(v.mensajes[0].versiones).toEqual([{ version: "A", la_envian: "Carla", cuentas: 3 }, { version: "B", la_envian: "carol", cuentas: 2 }]);
    await ejecutar(c, "asignar_version", { campaign_id: "c1", quitar: true });
    expect(versionesDeCuenta(db.t.campaign_steps[0], cuentas[0])).toEqual([0, 1]);
  });
});

describe("agentes, carpetas, copias y CRM", () => {
  it("un agente nace apagado y en borradores; encenderlo siempre se confirma", async () => {
    const db = base(), c = ctx(db);
    const r: any = await ejecutar(c, "crear_agente", { nombre: "Clínicas", instrucciones: "Contesta corto", campanas: ["c1"], encendido: true, modo: "responde_solo" });
    expect(r).toMatchObject({ hecho: true, verificado: true });
    const ag = db.t.auto_reply_rules[0];
    expect(ag).toMatchObject({ name: "Clínicas", is_active: false, reply_mode: "draft", scope_type: "campaign", campaign_ids: ["c1"], categories: ["Interesado", "Pregunta"], tone: "friendly", length: "short", user_id: YO });
    expect(await ejecutar(c, "editar_agente", { agente_id: ag.id, encendido: true })).toMatchObject({ pendiente: true });
    expect(c.tarjetas.at(-1)).toMatchObject({ type: "pendiente", sensible: true });
    expect(db.t.auto_reply_rules[0].is_active).toBe(false);
    expect(await ejecutar(c, "editar_agente", { agente_id: ag.id, tono: "directo" })).toMatchObject({ hecho: true });
    expect(db.t.auto_reply_rules[0].tone).toBe("direct");
    await deshacer(db, cambio(db), YO);
    expect(db.t.auto_reply_rules[0].tone).toBe("friendly");
    await deshacer(db, cambio(db, 0), YO);
    expect(db.t.auto_reply_rules).toHaveLength(0);
  });
  it("carpetas: crea la que falta, mueve, comprueba y se deshace", async () => {
    const db = base(), c = ctx(db);
    expect(await ejecutar(c, "organizar_carpetas", { carpeta: "Clientes", campaign_ids: ["c1", "c2"] })).toMatchObject({ hecho: true, verificado: true });
    expect(db.t.campaign_folder_items.map((x: any) => x.campaign_id)).toEqual(["c1", "c2"]);
    await ejecutar(c, "organizar_carpetas", { carpeta: "clientes ", campaign_ids: ["c1"] });
    expect(db.t.campaign_folders).toHaveLength(1);
    await deshacer(db, cambio(db, 0), YO);
    expect(db.t.campaign_folders).toHaveLength(0);
  });
  it("copia una campaña con sus versiones y su reparto", async () => {
    const db = base("active"), c = ctx(db);
    db.t.campaign_steps[0].senders = { names: ["Carla"] };
    const r: any = await ejecutar(c, "duplicar_campana", { campaign_id: "c1", nombre: "Clínicas 2" });
    const pasos = db.t.campaign_steps.filter((x: any) => x.campaign_id === r.campaign_id);
    expect(pasos).toHaveLength(2);
    expect(pasos[0]).toMatchObject({ senders: { names: ["Carla"] }, variants: [{ subject: "B1", body: "Texto B" }] });
    expect(db.t.campaigns.at(-1)).toMatchObject({ name: "Clínicas 2", status: "draft", daily_limit: 50 });
  });
  it("CRM, nombre y encender o apagar una versión", async () => {
    const db = base(), c = ctx(db);
    await ejecutar(c, "mover_contacto_crm", { email: "Ana@Acme.com", etapa: "reunión", valor: 1200 });
    expect(db.t.crm_contacts[0]).toMatchObject({ email: "ana@acme.com", stage: "reunion", value: 1200, user_id: YO });
    await ejecutar(c, "renombrar_campana", { campaign_id: "c1", nombre: "Clínicas ES" });
    expect(db.t.campaigns[0].name).toBe("Clínicas ES");
    await ejecutar(c, "encender_variante", { step_id: "s1", letra: "B", encendida: false });
    expect(db.t.campaign_steps[0].variants).toEqual([]);
    await ejecutar(c, "encender_variante", { step_id: "s1", letra: "B", encendida: true });
    expect(db.t.campaign_steps[0].variants).toMatchObject([{ subject: "B1", body: "Texto B" }]);
  });
  it("nunca toca lo de otra persona", async () => {
    const db = base(), c = ctx(db);
    await expect(ejecutar(c, "renombrar_campana", { campaign_id: "ajena", nombre: "x" })).rejects.toThrow();
    await expect(ejecutar(c, "organizar_carpetas", { carpeta: "x", campaign_ids: ["ajena"] })).rejects.toThrow();
    await expect(ejecutar(c, "crear_agente", { nombre: "x", instrucciones: "y", campanas: ["ajena"] })).rejects.toThrow();
    expect(db.t.ia_mod_changes).toHaveLength(0);
  });
});
