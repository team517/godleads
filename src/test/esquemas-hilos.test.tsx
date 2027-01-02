import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: vi.fn() }, auth: { getSession: vi.fn() }, storage: { from: vi.fn() } } }));
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => async () => true }));
import { EsquemasPanel } from "@/components/esquemas/Esquemas";
import { ElegirEsquema } from "@/components/esquemas/ElegirEsquema";
import { HILO_NUEVO } from "@/lib/esquemas-api";
import { ACCIONES, claveHilo } from "../../supabase/functions/_shared/esquemas-motor";
import type { Esquema } from "../../supabase/functions/_shared/esquemas";
import { mundo, OWNER, uuid } from "./esquemas-mundo";
import { demo } from "./esquemas-demo";

/* Elegir en qué conversación sigue un esquema (01-01-2027). Datos inventados; no sale ningún correo. */
const ANA = "ana@brumavel.es";
const dos = (w: ReturnType<typeof mundo>, email = ANA) => {
  w.conversas[email] = {
    suyos: [
      { id: uuid(61), account_id: uuid(50), message_id: "enlace@brumavel.es", ref_chain: "", subject: "Re: Enlace de la reunión", from_name: "Ana Pons", received_at: "2026-12-30T10:00:00+00:00" },
      { id: uuid(60), account_id: uuid(50), message_id: "m1@brumavel.es", ref_chain: "", subject: "RE: Propuesta", from_name: "Ana Pons", received_at: "2026-12-20T10:00:00+00:00" },
    ],
    nuestros: [{ account_id: uuid(50), message_id: "n1@funny-demo.es", subject: "Re: Propuesta", cuando: "2026-12-21T10:00:00+00:00" }],
  };
};
const di = async (w: ReturnType<typeof mundo>, action: string, b: object = {}) => ACCIONES[action](w.e, OWNER, b);
const prepara = async () => {
  const w = mundo(); dos(w);
  const esq = ((await di(w, "carga")).body.esquemas as Esquema[]).find((x) => x.nombre === "Consulta interna")!;
  w.t.esquemas_ajustes[0].enlace = "https://www.funnyleads.com/reunion"; w.t.esquemas_ajustes[0].mi_nombre = "Xavi";
  const empieza = (x: object) => di(w, "empieza", { esquema_id: esq.id, personas: [{ email: ANA, nombre: "Ana", empresa: "Brumavel", datos: { "Quién decide": "tu socio" }, ...x }] });
  return { w, esq, empieza, p: () => w.t.esquema_personas[0] };
};

describe("esquemas: en qué conversación sigue", () => {
  it("la clave de una conversación no depende de Re:, RV: ni mayúsculas", () => {
    expect(["Re: Propuesta", "RE: RV: propuesta", "Fwd:  Propuesta ", "Propuesta"].map(claveHilo)).toEqual(Array(4).fill("propuesta"));
  });
  it("la ficha enseña todas sus conversaciones, la más reciente primero", async () => {
    const { w } = await prepara();
    const f = (await di(w, "ficha", { email: ANA })).body;
    expect(f.hilos.map((h: { asunto: string; mensajes: number }) => [h.asunto, h.mensajes])).toEqual([["Enlace de la reunión", 1], ["Propuesta", 2]]);
    const g = (await di(w, "ficha", { email: ANA, hilo: "propuesta" })).body;
    expect(g).toMatchObject({ hilo: "propuesta", asunto: "Re: Propuesta", hay_hilo: true, no_encontrado: false, dentro: null });
    const x = (await di(w, "ficha", { email: ANA, hilo: "Una que no existe" })).body;
    expect(x.no_encontrado).toBe(true); expect(x.hay_hilo).toBe(true);
  });
  it("sigue en la conversación elegida aunque no sea la última", async () => {
    const { empieza, p } = await prepara();
    expect((await empieza({ hilo: "propuesta" })).status).toBe(200);
    // Se contesta a lo último de ESA conversación (nuestro), con toda la cadena.
    expect(p()).toMatchObject({ asunto: "Re: Propuesta", hilo_id: "n1@funny-demo.es", account_id: uuid(50) });
    expect(p().hilo_refs).toContain("<m1@brumavel.es>"); expect(p().hilo_refs).not.toContain("enlace@");
  });
  it("o en la otra", async () => {
    const { empieza, p } = await prepara();
    await empieza({ hilo: "enlace de la reunión" });
    expect(p()).toMatchObject({ asunto: "Re: Enlace de la reunión", hilo_id: "enlace@brumavel.es" });
  });
  it("conversación nueva: sin hilo, con el asunto que escribes y el buzón que eliges", async () => {
    const { empieza, p } = await prepara();
    expect((await empieza({ hilo: HILO_NUEVO })).status).toBe(400);
    await empieza({ hilo: HILO_NUEVO, asunto: "Hola de nuevo", account_id: uuid(50) });
    expect(p()).toMatchObject({ asunto: "Hola de nuevo", hilo_id: null, estado: "activo" });
  });
  it("una conversación que ya no está no se cambia por otra a escondidas", async () => {
    const { empieza, w } = await prepara();
    const r = await empieza({ hilo: "otra cosa" });
    expect(r.status).toBe(400); expect(r.body.error).toMatch(/No encuentro esa conversación/); expect(w.t.esquema_personas).toHaveLength(0);
  });
  it("si ya está en un esquema, la ficha lo dice", async () => {
    const { empieza, w, p } = await prepara();
    await empieza({});
    expect((await di(w, "ficha", { email: ANA })).body.dentro).toBe(p().id);
  });
});

/* El buzón en vivo (como Follow-ups): conversaciones que NO están guardadas en la base de datos. */
const IMAP = (email: string) => [
  { direction: "outbound", from: "Xavi <xavi@funny-demo.es>", from_addr: "xavi@funny-demo.es", subject: "Pedido tienda online", date: Date.parse("2026-12-10T09:00:00Z"), message_id: "<a1@funny-demo.es>", body_text: "Hola" },
  { direction: "inbound", from: `Xavi Comm <${email}>`, from_addr: email, subject: "Re: Pedido tienda online", date: Date.parse("2026-12-11T09:00:00Z"), message_id: "<b2@ecomm.test>", body_text: "Me interesa, ¿cuánto cuesta?" },
];
const conBuzon = (w: ReturnType<typeof mundo>, email: string, falla = false) => {
  const pedidas: [string, any][] = [];
  w.e.buzon = async (que, body) => {
    pedidas.push([que, body]);
    if (falla) throw new Error("imap caído");
    if (que === "search") return { results: [{ contact_email: email, contact_name: "Xavi Comm", subject: "Re: Pedido tienda online" }, { contact_email: "xavi@funny-demo.es", contact_name: "", subject: "x" }, { contact_email: "mailer-daemon@googlemail.com", subject: "fallo" }] };
    return { messages: body.contactEmail === email ? IMAP(email) : [] };
  };
  return pedidas;
};

describe("esquemas: también en el buzón en vivo", () => {
  it("la búsqueda encuentra a quien sólo está en el buzón (sin tus buzones ni rebotes)", async () => {
    const w = mundo(); w.t.email_accounts[0].email = "xavi@funny-demo.es"; const pedidas = conBuzon(w, "compras@xaviecomm.test");
    expect((await di(w, "busca", { q: "xaviecomm" })).body.personas).toEqual([]);
    const r = (await di(w, "busca_buzon", { q: "xaviecomm", account_id: uuid(50) })).body.personas;
    expect(r).toEqual([{ email: "compras@xaviecomm.test", nombre: "Xavi Comm", empresa: "", asunto: "Re: Pedido tienda online", dentro: null, buzon: uuid(50) }]);
    expect(pedidas[0]).toEqual(["search", { query: "xaviecomm", account_id: uuid(50) }]);
    expect((await di(w, "busca_buzon", { q: "xa", account_id: uuid(50) })).body.personas).toEqual([]);
  });
  it("su conversación del buzón sale en la ficha y el esquema sigue en ella", async () => {
    const w = mundo(), email = "ventas@xaviecomm.test"; conBuzon(w, email);
    const esq = ((await di(w, "carga")).body.esquemas as Esquema[]).find((x) => x.nombre === "Consulta interna")!;
    w.t.esquemas_ajustes[0].enlace = "https://www.funnyleads.com/reunion"; w.t.esquemas_ajustes[0].mi_nombre = "Xavi";
    const f = (await di(w, "ficha", { email, buzon: uuid(50) })).body;
    expect(f).toMatchObject({ hay_hilo: true, hilo: "pedido tienda online", asunto: "Re: Pedido tienda online", buzon: uuid(50), ultimo: { texto: "Me interesa, ¿cuánto cuesta?" } });
    expect(f.hilos).toHaveLength(1); expect(f.hilos[0].mensajes).toBe(2);
    const r = await di(w, "empieza", { esquema_id: esq.id, personas: [{ email, nombre: "Xavi", empresa: "Xavi Comm", datos: { "Quién decide": "su socio" }, hilo: f.hilo, buzon: uuid(50) }] });
    expect(r.status).toBe(200);
    const p = w.t.esquema_personas.find((x) => x.email === email)!;
    expect(p).toMatchObject({ asunto: "Re: Pedido tienda online", hilo_id: "<b2@ecomm.test>", account_id: uuid(50) });
    expect(p.hilo_refs).toContain("<a1@funny-demo.es>"); expect(p.hilo_refs).toContain("<b2@ecomm.test>");
  });
  it("si el buzón falla, sigue con lo guardado sin romperse", async () => {
    const w = mundo(); conBuzon(w, ANA, true);
    const f = (await di(w, "ficha", { email: ANA, buzon: uuid(50) })).body;
    expect(f).toMatchObject({ hay_hilo: true, asunto: "Re: Propuesta" });
    expect((await di(w, "busca_buzon", { q: "brumavel", account_id: uuid(50) })).status).toBe(400);
  });
});

beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-31T10:00:00Z") }); });
afterEach(() => { cleanup(); vi.useRealTimers(); });
const PABLO = "pablo@ritmia.test";

describe("esquemas: importar desde Seguimiento", () => {
  it("llega con la persona y la conversación puestas; se puede cambiar y empieza en la elegida", async () => {
    const d = await demo(), antes = d.w.enviados.length; dos(d.w, PABLO);
    const esq = d.w.t.esquemas.find((x) => x.nombre === "Consulta interna")!;
    render(<EsquemasPanel api={d.api} entra={{ esquema_id: esq.id, email: PABLO, nombre: "Pablo Navarro", hilo: "Re: Propuesta", n: 1 }} />);
    const g = await screen.findByRole("radiogroup", { name: "Conversación en la que sigue" }, { timeout: 4000 });
    expect(within(g).getByRole("radio", { name: /^Propuesta/ })).toHaveAttribute("aria-checked", "true");
    expect(within(g).getByRole("radio", { name: /^Enlace de la reunión/ })).toHaveAttribute("aria-checked", "false");
    // Empezar de cero es la otra opción: «Es el primer correo». Y se puede volver.
    expect(screen.getByRole("radio", { name: /^Ya he hablado con él/ })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByRole("radio", { name: /^Es el primer correo/ }));
    expect(screen.getByLabelText("Asunto")).toBeInTheDocument(); expect(screen.queryByRole("radiogroup", { name: "Conversación en la que sigue" })).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: /^Ya he hablado con él/ }));
    const g2 = screen.getByRole("radiogroup", { name: "Conversación en la que sigue" });
    fireEvent.click(within(g2).getByRole("radio", { name: /^Enlace de la reunión/ }));
    await waitFor(() => expect(within(g2).getByRole("radio", { name: /^Enlace de la reunión/ })).toHaveAttribute("aria-checked", "true"));
    expect(screen.queryByLabelText("Asunto")).toBeNull();
    fireEvent.change(screen.getByLabelText("Quién decide"), { target: { value: "Marta" } });
    if (!(screen.getByLabelText("Empresa") as HTMLInputElement).value) fireEvent.change(screen.getByLabelText("Empresa"), { target: { value: "Ritmia" } });
    fireEvent.click(screen.getByRole("button", { name: "Ponerlo en marcha" }));
    await waitFor(() => expect(d.w.t.esquema_personas.find((p) => p.email === PABLO)).toMatchObject({ estado: "activo", hilo_id: "enlace@brumavel.es", asunto: "Re: Enlace de la reunión" }));
    expect(d.w.enviados).toHaveLength(antes); // nada sale al ponerlo en marcha: sale en su día
  });
  it("el buscador añade lo que encuentra en el buzón en vivo, como Follow-ups", async () => {
    const d = await demo(); conBuzon(d.w, "compras@xaviecomm.test");
    const esq = d.w.t.esquemas.find((x) => x.nombre === "Consulta interna")!;
    render(<EsquemasPanel api={d.api} buzon={uuid(50)} />);
    fireEvent.click(await screen.findByRole("button", { name: /^Consulta interna/ }, { timeout: 4000 }));
    await screen.findByLabelText("Nombre del esquema"); fireEvent.click(screen.getAllByRole("button", { name: /Añadir cliente/ })[0]);
    fireEvent.change(await screen.findByPlaceholderText("Nombre, empresa o correo"), { target: { value: "xaviecomm" } });
    fireEvent.click(await screen.findByRole("button", { name: /Xavi Comm/ }, { timeout: 4000 }));
    // Con una sola conversación no hay nada que elegir: la opción ya dice cuál es.
    expect(await screen.findByRole("radio", { name: /^Ya he hablado con él.*Pedido tienda online/ }, { timeout: 4000 })).toHaveAttribute("aria-checked", "true");
    expect(esq).toBeTruthy();
  });
  it("si ya tiene un esquema, no se duplica: te lleva a él", async () => {
    const d = await demo();
    const esq = d.w.t.esquemas.find((x) => x.nombre === "Consulta interna")!;
    render(<EsquemasPanel api={d.api} entra={{ esquema_id: esq.id, email: "marc@nortia.test", nombre: "Marc Vidal", hilo: "Propuesta", n: 1 }} />);
    expect(await screen.findByLabelText("Nombre del esquema", {}, { timeout: 4000 })).toBeInTheDocument();
    expect(screen.queryByRole("radiogroup")).toBeNull();
  });
  it("elegir esquema: los que aún no tienen mensajes no se pueden elegir", async () => {
    const d = await demo(), elige = vi.fn();
    d.w.t.esquemas.push({ ...structuredClone(d.w.t.esquemas[0]), id: uuid(999), nombre: "A medias", flujo: { cajas: [], flechas: [], raiz: null } });
    render(<ElegirEsquema api={d.api} persona={{ email: PABLO, nombre: "Pablo Navarro", asunto: "Propuesta" }} cierra={() => undefined} elige={elige} crea={() => undefined} />);
    fireEvent.click(await screen.findByRole("button", { name: /^Consulta interna/ }));
    expect(elige).toHaveBeenCalledWith(d.w.t.esquemas.find((x) => x.nombre === "Consulta interna")!.id);
    expect(screen.getByRole("button", { name: /^A medias/ })).toBeDisabled();
  });
  it("elegir esquema: si ya está en uno, lo dice en vez de dejar meterlo en otro", async () => {
    const d = await demo(), elige = vi.fn();
    render(<ElegirEsquema api={d.api} persona={{ email: "marc@nortia.test", nombre: "Marc Vidal", asunto: "Propuesta" }} cierra={() => undefined} elige={elige} crea={() => undefined} />);
    expect(await screen.findByText(/Ya está en «/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Pendiente de firma/ })).toBeNull();
  });
});

describe("esquemas: no contactar y excepciones", () => {
  const BLOQ = "alguien@gmail.test";
  it("dominio entero bloqueado: se puede permitir sólo a ese correo, y el resto sigue bloqueado", async () => {
    const { w, esq } = await prepara();
    w.t.blocklist.push({ id: "d", user_id: OWNER.id, entry_type: "domain", value: "gmail.test" });
    const f = (await di(w, "ficha", { email: BLOQ })).body;
    expect(f).toMatchObject({ bloqueo: "dominio", dominio: "gmail.test" });
    const persona = (email: string) => ({ esquema_id: esq.id, personas: [{ email, nombre: "A", empresa: "B", datos: { "Quién decide": "x" }, asunto: "Hola", account_id: uuid(50) }] });
    const r = await di(w, "empieza", persona(BLOQ));
    expect(r.status).toBe(400); expect(r.body.error).toMatch(/gmail\.test/);
    expect((await di(w, "permite", { email: BLOQ.toUpperCase() })).status).toBe(200);
    expect(w.t.blocklist_excepciones).toEqual([expect.objectContaining({ user_id: OWNER.id, email: BLOQ })]);
    expect((await di(w, "ficha", { email: BLOQ })).body.bloqueo).toBeNull();
    expect((await di(w, "empieza", persona(BLOQ))).status).toBe(200);
    expect((await di(w, "ficha", { email: "otro@gmail.test" })).body.bloqueo).toBe("dominio");
    // La lista de no contactar no se toca.
    expect(w.t.blocklist).toHaveLength(1);
  });
  it("quien está bloqueado él solo (baja) no se puede permitir", async () => {
    const { w } = await prepara();
    w.t.blocklist.push({ id: "d", user_id: OWNER.id, entry_type: "domain", value: "gmail.test" }, { id: "e", user_id: OWNER.id, entry_type: "email", value: BLOQ });
    expect((await di(w, "ficha", { email: BLOQ })).body.bloqueo).toBe("correo");
    const r = await di(w, "permite", { email: BLOQ });
    expect(r.status).toBe(400); expect(w.t.blocklist_excepciones).toHaveLength(0);
  });
});
