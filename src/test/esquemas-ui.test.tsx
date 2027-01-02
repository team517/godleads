import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: vi.fn() }, auth: { getSession: vi.fn() }, storage: { from: vi.fn() } } }));
const pregunta = vi.hoisted(() => ({ si: true }));
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => async () => pregunta.si }));
import { supabase } from "@/integrations/supabase/client";
import { apiReal, malPdf } from "@/lib/esquemas-api";
import { EsquemasPanel } from "@/components/esquemas/Esquemas";
import { deQuienEs } from "@/components/esquemas/Varios";
import { enMeses } from "@/components/esquemas/comun";
import { demo } from "./esquemas-demo";

/* Las pantallas con el motor de verdad detrás y una base de datos de mentira: no sale ningún correo. */
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-31T10:00:00Z") }); pregunta.si = true; });
afterEach(() => { cleanup(); vi.useRealTimers(); });
const abre = async (o: Parameters<typeof demo>[0] = {}) => { const d = await demo(o), n = vi.fn(); render(<EsquemasPanel api={d.api} onEspera={n} />); await screen.findByText("Crear esquema"); return { ...d, n, persona: (e: string) => d.w.t.esquema_personas.find((p) => p.email.startsWith(e))!, esq: (n: string) => d.w.t.esquemas.filter((x) => x.nombre === n).pop()! }; };
const clic = (n: RegExp | string, i = 0) => fireEvent.click(screen.getAllByRole("button", { name: n })[i]);
const pon = (l: RegExp | string, v: string) => fireEvent.change(screen.getByLabelText(l), { target: { value: v } });
const dice = (v: string) => { const t = screen.getByRole("textbox", { name: "Escribe qué pasa" }); fireEvent.change(t, { target: { value: v } }); fireEvent.keyDown(t, { key: "Enter" }); };
const guardado = () => waitFor(() => expect(screen.getByText("Guardado")).toBeInTheDocument(), { timeout: 4000 });

describe("esquemas: pantallas", () => {
  it("la lista enseña cada esquema y arriba a quien te espera", async () => {
    const { n } = await abre();
    expect(n).toHaveBeenLastCalledWith(2);
    expect(screen.getByRole("button", { name: /Laura Ferrer ha contestado/ })).toHaveTextContent("«Tengo que hablarlo con Marta»");
    expect(screen.getByRole("button", { name: /Pendiente de decisión.*1 te espera/ })).toBeInTheDocument();
  });
  it("Funny propone y nada se mueve hasta que tú confirmas", async () => {
    const { w, persona } = await abre(), antes = w.enviados.length;
    clic(/Laura Ferrer ha contestado/);
    expect(await screen.findByText("Le encaja, pero tiene que hablarlo con Marta")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Funny cree que es esto/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByLabelText("¿Con quién lo decide?")).toHaveValue("Marta");
    expect(persona("laura").estado).toBe("esperando");
    clic("Confirmar");
    await waitFor(() => expect(persona("laura")).toMatchObject({ estado: "activo", esquema_nombre: "Consulta interna", datos: { "Quién decide": "Marta" } }));
    expect(w.enviados).toHaveLength(antes);
  });
  it("puedes elegir otra vía que la de Funny; una sin destino lleva al dibujo", async () => {
    const { persona } = await abre();
    clic(/Laura Ferrer ha contestado/); await screen.findByText("¿Qué te ha dicho?");
    clic(/^Si dice que no.*Retomar más adelante/);
    expect(screen.getByRole("button", { name: "Elige el día" })).toBeDisabled();
    fireEvent.click(screen.getByRole("button", { name: "En 1 mes" }));
    clic("Confirmar");
    await waitFor(() => expect(persona("laura").esquema_nombre).toBe("Retomar más adelante"));
  });
  it("crear de cero: «si dice que…» con tus palabras, y los días en la flecha", async () => {
    const { esq } = await abre();
    clic("Crear esquema"); await screen.findByText("Tu esquema está en blanco");
    pon("Nombre del esquema", "Ferias");
    clic(/Poner el primer follow-up/); clic("Cerrar");
    fireEvent.click(screen.getByRole("button", { name: /^Esperar: / }));
    pon("Días", "5"); fireEvent.keyDown(window, { key: "Escape" });
    clic(/^Escribir qué pasa después de/); dice("si dice que es caro, le llamo en 2 dias");
    expect(screen.getByText("Funny lo está leyendo…")).toBeInTheDocument();
    expect(await screen.findByText(/Cree que el precio es alto o se sale de presupuesto/)).toBeInTheDocument();
    expect(screen.queryByText("Funny lo está leyendo…")).toBeNull();
    clic(/^Escribir qué pasa después de/); dice("si no contesta en 4 dias"); await screen.findByText(/No responde al último mensaje/);
    await guardado();
    const f = esq("Ferias").flujo, r = f.cajas.find((c: { id: string }) => c.id === f.raiz), va = (t: string) => { const o = r.opciones.find((x: { tipo: string }) => x.tipo === t); return [o.texto, f.cajas.find((c: { id: string }) => c.id === o.a)]; };
    expect(r.espera).toBe(5); expect(va("otra")).toEqual(["Si dice que es caro", expect.objectContaining({ tipo: "call", espera: 2 })]); expect(va("silencio")).toEqual(["Si no contesta", expect.objectContaining({ tipo: "msg", espera: 4 })]);
  });
  it("lo escrito se cambia tocándolo, se deshace de una vez y se quita", async () => {
    const { esq } = await abre();
    clic(/^Consulta interna/); await screen.findByLabelText("Nombre del esquema"); const cajas = () => document.querySelectorAll(".pz-caja").length, antes = cajas();
    clic(/^Escribir qué pasa después de/); dice("es caro"); await screen.findByText(/Cree que el precio/); expect(cajas()).toBe(antes + 1);
    clic("Deshacer"); expect(cajas()).toBe(antes); clic(/^Escribir qué pasa después de/); dice("es caro"); await screen.findByText(/Cree que el precio/);
    clic("Si es caro. Cambiar"); dice("si dice que no tiene presupuesto"); await screen.findByRole("button", { name: "Si dice que no tiene presupuesto. Cambiar" });
    await guardado(); expect(JSON.stringify(esq("Consulta interna").flujo)).toContain("no tiene presupuesto");
    await waitFor(() => expect(screen.queryByText("Funny lo está leyendo…")).toBeNull()); clic("Si dice que no tiene presupuesto. Cambiar"); clic("Quitar");
    expect(screen.queryByRole("button", { name: /no tiene presupuesto/ })).toBeNull(); expect(cajas()).toBe(antes);
  });
  it("si Funny no lo entiende te lo pregunta, y si falla deja reintentar", async () => {
    const d = await demo({}); let mal = false;
    render(<EsquemasPanel api={{ ...d.api, pide: ((a: string, b?: Record<string, unknown>) => (mal && a === "entiende" ? Promise.reject(new Error("Sin red")) : d.api.pide(a, b))) as typeof d.api.pide }} />);
    fireEvent.click(await screen.findByRole("button", { name: /^Consulta interna/ })); await screen.findByLabelText("Nombre del esquema");
    clic(/^Escribir qué pasa después de/); dice("asdf"); expect(await screen.findByText("¿Qué dice o qué hace el cliente?")).toBeInTheDocument();
    clic("Asdf. Cambiar"); mal = true; dice("si dice que es caro"); expect(await screen.findByText("Sin red")).toBeInTheDocument();
    mal = false; clic("Reintentar"); expect(await screen.findByText(/Cree que el precio/)).toBeInTheDocument();
  });
  it("Escape o dejarlo vacío no crea nada", async () => {
    await abre(); clic(/^Consulta interna/); await screen.findByLabelText("Nombre del esquema"); const n = document.querySelectorAll(".pz-cond").length;
    clic(/^Escribir qué pasa después de/); expect(document.querySelectorAll(".pz-cond")).toHaveLength(n + 1); fireEvent.keyDown(screen.getByRole("textbox", { name: "Escribe qué pasa" }), { key: "Escape" });
    expect(document.querySelectorAll(".pz-cond")).toHaveLength(n); clic(/^Escribir qué pasa después de/); dice("  "); expect(document.querySelectorAll(".pz-cond")).toHaveLength(n);
  });
  it("un esquema en blanco que se deja no se queda guardado", async () => {
    const { w } = await abre(), n = () => w.t.esquemas.filter((x) => !x.archivado_at).length, antes = n();
    clic("Crear esquema"); await screen.findByText("Tu esquema está en blanco"); expect(n()).toBe(antes + 1);
    clic(/Volver a los esquemas/); await screen.findByText("Crear esquema"); await waitFor(() => expect(n()).toBe(antes));
  });
  it("cambiar los días no toca a los de dentro hasta que tú lo dices", async () => {
    const { persona } = await abre(), envios = () => JSON.stringify(persona("clara")) ;
    const antes = envios();
    clic(/^Pendiente de decisión/); await screen.findByLabelText("Nombre del esquema");
    clic(/^Esperar: 5 días/); pon("Días", "9"); fireEvent.keyDown(window, { key: "Escape" }); await guardado();
    expect(envios()).toBe(antes);
    clic("Pasar a este"); await waitFor(() => expect(screen.queryByRole("button", { name: "Pasar a este" })).toBeNull());
  });
  it("añadir un cliente: lo que falta se pide y no empieza hasta tenerlo", async () => {
    const { w } = await abre();
    clic(/^Consulta interna/); await screen.findByLabelText("Nombre del esquema"); clic(/Añadir cliente/);
    fireEvent.change(await screen.findByRole("searchbox").catch(() => screen.getByRole("textbox")), { target: { value: "ana@funny-demo.test" } });
    fireEvent.click(await screen.findByRole("button", { name: /ana@funny-demo\.test/ }));
    await screen.findByText(/^Datos de/);
    // No hay ninguna conversación con ella: se entra por «Es el primer correo». También se puede seguir sin él.
    expect(screen.getByRole("radio", { name: /^Es el primer correo/ })).toHaveAttribute("aria-checked", "true");
    fireEvent.click(screen.getByRole("radio", { name: /^Ya he hablado con él/ }));
    expect(screen.queryByRole("button", { name: "Ponerlo en marcha" })).toBeNull();
    pon("Nombre", "Ana"); pon("Empresa", "Lumbre"); pon("Quién decide", "Iker"); if (screen.queryByLabelText("Asunto")) pon("Asunto", "La propuesta");
    clic("Ponerlo en marcha");
    await waitFor(() => expect(w.t.esquema_personas.find((p) => p.email === "ana@funny-demo.test")).toMatchObject({ estado: "activo", esquema_nombre: "Consulta interna" }));
  });
  it("el primer correo: con su asunto y su PDF, sale al momento y se queda guardado para el siguiente", async () => {
    const { w, esq } = await abre(), antes = w.enviados.length, entra = async (email: string) => {
      clic(/Añadir cliente/); fireEvent.change(await screen.findByRole("searchbox").catch(() => screen.getByRole("textbox")), { target: { value: email } });
      fireEvent.click(await screen.findByRole("button", { name: new RegExp(email) })); await screen.findByText(/^Datos de/);
    };
    clic(/^Pendiente de firma/); await screen.findByLabelText("Nombre del esquema"); await entra("ana@funny-demo.test");
    pon("Nombre", "Ana"); pon("Empresa", "Lumbre"); pon("Asunto", "Lo de {Empresa}");
    expect(screen.getByRole("button", { name: "Falta su PDF" })).toBeDisabled();
    fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File(["%PDF-"], "Propuesta Lumbre.pdf", { type: "application/pdf" })] } });
    fireEvent.click(await screen.findByRole("button", { name: "Enviar y ponerlo en marcha" }));
    await waitFor(() => expect(w.enviados).toHaveLength(antes + 1));
    expect(w.enviados[antes]).toMatchObject({ to: "ana@funny-demo.test", subject: "Lo de Lumbre", inReplyTo: null, attachments: [{ filename: "Propuesta Lumbre.pdf" }] });
    expect(await screen.findByText("Ya tiene tu primer correo")).toBeInTheDocument();
    await waitFor(() => expect(esq("Pendiente de firma").flujo.inicio).toMatchObject({ asunto: "Lo de {Empresa}", pdf: { quien: "persona" } }), { timeout: 4000 });
    await entra("eva@funny-demo.test"); expect(screen.getByLabelText("Asunto")).toHaveValue("Lo de {Empresa}");
  });
  it("el primer correo se escribe también en la pizarra, tocando el principio", async () => {
    const { esq } = await abre(); clic(/^Pendiente de firma/); await screen.findByLabelText("Nombre del esquema");
    clic(/Añades a un cliente/); clic("Escribir el primer correo"); pon("Asunto", "Hola {Nombre}"); await guardado();
    expect(esq("Pendiente de firma").flujo.inicio!.asunto).toBe("Hola {Nombre}");
    expect(screen.getByRole("button", { name: /Primer correo: Hola Nombre/ })).toBeInTheDocument();
    clic("Quitar el primer correo"); await waitFor(() => expect(esq("Pendiente de firma").flujo.inicio).toBeUndefined(), { timeout: 4000 });
  });
  it("en un cliente: cambiar el texto sólo para él, pausar y seguir", async () => {
    const { w, persona } = await abre();
    clic(/^Consulta interna/); await screen.findByLabelText("Nombre del esquema");
    clic(/^Marc Vidal/); clic("Cambiar el texto"); pon(/Mensaje sólo para Marc/, "Hola Marc, ¿cómo lo ves?"); clic("Guardar");
    await waitFor(() => expect(w.t.esquema_envios.some((x) => x.persona_id === persona("marc").id && x.texto === "Hola Marc, ¿cómo lo ves?" && x.propio)).toBe(true));
    await waitFor(() => expect(screen.getByRole("button", { name: "Pausar" })).toBeEnabled()); clic("Pausar"); await waitFor(() => expect(persona("marc").estado).toBe("pausado"));
    fireEvent.click(await screen.findByRole("button", { name: "Seguir con su esquema" })); await waitFor(() => expect(persona("marc").estado).toBe("activo"));
  });
  it("si el servidor falla, lo dice y deja volver a probar", async () => {
    const d = await demo({}); let mal = true;
    render(<EsquemasPanel api={{ ...d.api, pide: ((...a: Parameters<typeof d.api.pide>) => (mal ? Promise.reject(new Error("No hay conexión")) : d.api.pide(...a))) as typeof d.api.pide }} />);
    expect(await screen.findByText("No hay conexión")).toBeInTheDocument();
    mal = false; clic("Volver a probar"); expect(await screen.findByText("Crear esquema")).toBeInTheDocument();
  });
  it("si no se puede guardar, avisa y al reintentar no se pierde nada", async () => {
    const d = await demo({}); let mal = false;
    render(<EsquemasPanel api={{ ...d.api, pide: ((a: string, b?: Record<string, unknown>) => (mal && a === "guarda" ? Promise.reject(new Error("Sin red")) : d.api.pide(a, b))) as typeof d.api.pide }} />);
    fireEvent.click(await screen.findByRole("button", { name: /^Consulta interna/ })); await screen.findByLabelText("Nombre del esquema");
    mal = true; pon("Nombre del esquema", "Lo hablan dentro");
    const b = await screen.findByRole("button", { name: /Reintentar/ }, { timeout: 4000 }); mal = false; fireEvent.click(b); await guardado();
    expect(d.w.t.esquemas.some((x) => x.nombre === "Lo hablan dentro")).toBe(true);
  });
});

describe("esquemas: piezas", () => {
  it("reparte los PDF por el nombre sólo si no hay duda", () => {
    const f = [{ email: "laura@brumavel.test", nombre: "Laura Ferrer", empresa: "Brumavel" }, { email: "marc@nortia.test", nombre: "Marc Vidal", empresa: "Nortia" }, { email: "ana@nortia.test", nombre: "Ana Gil", empresa: "Nortia" }];
    expect(deQuienEs("Contrato_Brumavel-2027.pdf", f)).toBe("laura@brumavel.test");
    expect(deQuienEs("Contrato Nortia Marc.pdf", f)).toBe("marc@nortia.test");
    expect(deQuienEs("Contrato Nortia.pdf", f)).toBeNull(); expect(deQuienEs("contrato.pdf", f)).toBeNull();
  });
  it("«En 1 mes» no se sale del mes", () => { expect(enMeses(1, Date.parse("2027-01-31T10:00:00Z"))).toBe("2027-02-28"); expect(enMeses(3, Date.parse("2026-12-31T10:00:00Z"))).toBe("2027-03-31"); });
  it("sólo PDF de hasta 10 MB", () => {
    expect(malPdf({ name: "a.docx", type: "application/msword", size: 10 })).toContain("PDF"); expect(malPdf({ name: "a.pdf", size: 11 * 1024 * 1024 })).toContain("10 MB"); expect(malPdf({ name: "a.pdf", size: 0 })).toContain("vacío"); expect(malPdf({ name: "a.PDF", size: 5 })).toBeNull();
  });
  it("enseña la frase del servidor y, si no la hay, una clara", async () => {
    const inv = vi.mocked(supabase.functions.invoke);
    inv.mockResolvedValueOnce({ data: null, error: { context: { json: async () => ({ error: "Falta la fecha." }) } } } as never); await expect(apiReal.pide("elige")).rejects.toThrow("Falta la fecha.");
    inv.mockResolvedValueOnce({ data: null, error: new Error("x") } as never); await expect(apiReal.pide("elige")).rejects.toThrow("No hemos podido conectar");
  });
});
