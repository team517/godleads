import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: vi.fn() }, auth: { getSession: vi.fn() }, storage: { from: vi.fn() } } }));
const pregunta = vi.hoisted(() => ({ si: true }));
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => async () => pregunta.si }));
import { supabase } from "@/integrations/supabase/client";
import { apiReal, malPdf } from "@/lib/esquemas-api";
import { EsquemasPanel } from "@/components/esquemas/Esquemas";
import { deQuienEs } from "@/components/esquemas/Varios";
import { enMeses } from "@/components/esquemas/comun";
import { repasa } from "../../supabase/functions/_shared/esquemas-motor";
import { demo } from "./esquemas-demo";

/* Las pantallas con el motor de verdad detrás y una base de datos de mentira: no sale ningún correo. */
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-31T10:00:00Z") }); pregunta.si = true; });
afterEach(() => { cleanup(); vi.useRealTimers(); });
const abre = async (o: Parameters<typeof demo>[0] = {}) => { const d = await demo(o), n = vi.fn(); render(<EsquemasPanel api={d.api} onEspera={n} />); await screen.findByText("Dónde está cada cliente"); return { ...d, n, persona: (e: string) => d.w.t.esquema_personas.find((p) => p.email.startsWith(e))! }; };
const clic = (n: RegExp | string, i = 0) => fireEvent.click(screen.getAllByRole("button", { name: n })[i]);
const pon = (l: RegExp | string, v: string) => fireEvent.change(screen.getByLabelText(l), { target: { value: v } });

describe("esquemas: pantallas", () => {
  it("el mapa enseña a cada cliente en su paso y arriba a los que esperan", async () => {
    const { n } = await abre();
    expect(n).toHaveBeenLastCalledWith(2);
    const hot = screen.getByRole("region", { name: "Te esperan" });
    expect(within(hot).getByText("«Tengo que hablarlo con Marta»")).toBeInTheDocument();
    expect(within(hot).getByText("Consulta interna")).toBeInTheDocument();
    expect(within(screen.getByRole("region", { name: "Consulta interna" })).getByRole("button", { name: /Marc Vidal/ })).toBeInTheDocument();
    pon("Buscar un cliente", "nortia");
    expect(screen.getByRole("button", { name: /^Marc Vidal/ })).not.toHaveClass("dim");
    expect(screen.getByRole("button", { name: /^Hugo Peña/ })).toHaveClass("dim");
  });
  it("Funny propone, con un clic empieza el esquema y nada se contesta solo", async () => {
    const { w, persona } = await abre(), antes = w.enviados.length;
    clic(/Elegir/);
    expect(await screen.findByText("Laura Ferrer ha contestado")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Funny cree que es esta/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByLabelText("¿Con quién lo decide?")).toHaveValue("Marta");
    clic("Empezar «Consulta interna»");
    await screen.findByText("Dónde está cada cliente");
    expect(persona("laura")).toMatchObject({ estado: "activo", esquema_nombre: "Consulta interna", datos: { "Quién decide": "Marta" } });
    expect(w.enviados).toHaveLength(antes);
    clic(/^Laura Ferrer/);
    expect(await screen.findByText("«Tengo que hablarlo con Marta»")).toBeInTheDocument();
  });
  it("retomar pide la fecha", async () => {
    await abre(); clic(/Elegir/); await screen.findByText("Laura Ferrer ha contestado");
    clic(/^Retomar más adelante/);
    expect(screen.getByRole("button", { name: "Elige la fecha" })).toBeDisabled();
    clic("En 3 meses");
    expect(screen.getByRole("button", { name: "Empezar «Retomar más adelante»" })).toBeEnabled();
  });
  it("sacarlo: ya es cliente", async () => {
    const { persona } = await abre(); clic(/Elegir/); await screen.findByText("Laura Ferrer ha contestado"); clic("Ya es cliente");
    await waitFor(() => expect(persona("laura").estado).toBe("cliente"));
    expect(await screen.findByText(/Ya no están en seguimiento/)).toBeInTheDocument();
  });
  it("crear de cero: pasos, «si dice esto → esto», y se guarda tal cual", async () => {
    const { w } = await abre();
    clic("Crear esquema"); clic(/Desde cero/);
    pon("Nombre del esquema", "Le parece caro");
    clic("Mensaje"); clic("Llamada");
    clic("Dice que sí");
    expect(screen.getByRole("button", { name: /Falta elegir a dónde va/ })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("Entonces"), { target: { value: "cliente" } });
    clic(/Si no contesta/);
    fireEvent.change(screen.getAllByLabelText("Entonces")[1], { target: { value: "+" } });
    pon("Nombre del esquema nuevo", "Último intento"); clic("Crear");
    await waitFor(() => expect(screen.getAllByLabelText("Entonces")).toHaveLength(2));
    clic("Guardar");
    expect(await screen.findByRole("region", { name: "Le parece caro" })).toBeInTheDocument();
    const e = w.t.esquemas.find((x) => x.nombre === "Le parece caro")!, otro = w.t.esquemas.find((x) => x.nombre === "Último intento")!;
    expect(e.pasos.map((p: { tipo: string; dia: number }) => [p.tipo, p.dia])).toEqual([["msg", 2], ["call", 6]]);
    expect(e.caminos).toMatchObject([{ tipo: "dice", si: "Dice que sí", va: "cliente" }, { tipo: "silencio", va: otro.id }]);
  });
  it("escribirlo: se dibuja solo y Funny escribe los mensajes", async () => {
    const { w } = await abre();
    clic("Crear esquema");
    fireEvent.change(screen.getByLabelText("O escríbelo"), { target: { value: "Negociando\nDía 2: Preguntar por el precio\nDía 5: Llamarle\nSi dice que sí → Pendiente de firma" } });
    clic("Crear esquema");
    await waitFor(() => expect(screen.getByRole("button", { name: "Guardar" })).toBeEnabled());
    expect((screen.getByLabelText("Texto del mensaje") as HTMLTextAreaElement).value).toContain("¿Pudiste comentarlo");
    clic("Guardar"); await screen.findByRole("region", { name: "Negociando" });
    expect(w.t.esquemas.find((x) => x.nombre === "Negociando")!.caminos[0].va).toBe(w.t.esquemas.find((x) => x.nombre === "Pendiente de firma")!.id);
  });
  it("mover los días nunca los cruza y salir sin guardar pregunta", async () => {
    await abre(); clic("Editar");
    const menos = () => fireEvent.click(screen.getByLabelText("Un día antes")); for (let i = 0; i < 4; i++) menos();
    expect(screen.getAllByText("Día 0").length).toBeGreaterThan(0);
    clic(/Reunión todos juntos/); for (let i = 0; i < 9; i++) menos();
    expect(screen.getAllByText("Día 1").length).toBeGreaterThan(0);
    pregunta.si = false; clic("Volver al mapa"); await Promise.resolve();
    expect(screen.getByLabelText("Nombre del esquema")).toBeInTheDocument();
    pregunta.si = true; clic("Volver al mapa"); await screen.findByText("Dónde está cada cliente");
  });
  it("añadir un cliente: lo que falta se pide y no empieza hasta tenerlo", async () => {
    const { persona } = await abre(); clic("Añadir cliente");
    fireEvent.click(await screen.findByRole("button", { name: /Pablo Navarro/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Consulta interna" }));
    expect(screen.getByRole("button", { name: "Falta: Quién decide" })).toBeDisabled();
    pon("Quién decide", "tu gerente"); clic("Empezar «Consulta interna»");
    await waitFor(() => expect(persona("pablo")).toMatchObject({ estado: "activo", nombre: "Pablo Navarro", datos: { Nombre: "Pablo", "Quién decide": "tu gerente" } }));
    expect(await screen.findByText("En marcha")).toBeInTheDocument();
  });
  it("un mensaje suelto, sin conversación, pide el asunto", async () => {
    const { w, persona } = await abre(); clic("Añadir cliente");
    fireEvent.click(await screen.findByRole("button", { name: /David Sanz/ })); await screen.findByText("Nuevo seguimiento");
    clic(/^Un mensaje/); pon(/Mensaje para David/, "Hola {Nombre}, ¿cómo lo ves?");
    expect(screen.getByRole("button", { name: "Falta el asunto" })).toBeDisabled();
    pon("Asunto", "La propuesta"); clic("Programar el mensaje");
    await waitFor(() => expect(persona("david")).toMatchObject({ esquema_nombre: "Un mensaje", asunto: "La propuesta" }));
    expect(w.t.esquema_envios.at(-1)!.texto).toBe("Hola {Nombre}, ¿cómo lo ves?");
  });
  it("tu enlace se pide una vez y se queda guardado", async () => {
    const { w } = await abre({ enlace: "" }); clic("Añadir cliente");
    fireEvent.click(await screen.findByRole("button", { name: /Pablo Navarro/ })); fireEvent.click(await screen.findByRole("button", { name: "Consulta interna" }));
    pon("Quién decide", "tu socio"); pon("Enlace de reunión", "https://ejemplo.test/r"); clic("Empezar «Consulta interna»");
    await waitFor(() => expect(w.t.esquemas_ajustes[0].enlace).toBe("https://ejemplo.test/r"));
  });
  it("varios a la vez: sólo empiezan los que están completos", async () => {
    const { w, persona } = await abre(); clic("Añadir cliente"); clic("Varios a la vez");
    fireEvent.click(await screen.findByRole("button", { name: /Pablo Navarro/ })); clic(/David Sanz/);
    expect(await screen.findByText("2 clientes")).toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByText("Falta un dato")).toHaveLength(2));
    pon("Quién decide de Pablo Navarro", "tu socio");
    clic("Empezar con el que está listo");
    await waitFor(() => expect(persona("pablo")).toBeTruthy()); expect(w.t.esquema_personas.some((p) => p.email.startsWith("david"))).toBe(false);
  });
  it("en el esquema de un cliente: cambiar el texto sólo para él, pausar y seguir", async () => {
    const { w, persona } = await abre(); clic(/^Hugo Peña/); await screen.findByText("En marcha");
    clic("Cambiar el texto"); pon("Mensaje", "Hola {Nombre}, una cosa más"); clic("Guardar");
    await waitFor(() => expect(w.t.esquema_envios.some((s) => s.texto === "Hola {Nombre}, una cosa más")).toBe(true));
    clic("Pausar"); await waitFor(() => expect(persona("hugo").estado).toBe("pausado"));
    fireEvent.click(await screen.findByRole("button", { name: "Seguir" })); await waitFor(() => expect(persona("hugo").estado).toBe("activo"));
    w.ve("2027-01-04", "10:00"); for (let i = 0; i < 4; i++) { w.ve("2027-01-04", `10:0${i * 2}`); await repasa(w.e); }
    expect(w.enviados.at(-1).html + w.enviados.at(-2).html).toContain("Hola Hugo, una cosa más");
  });
  it("un PDF por persona: se pide al empezar y sin él no se puede", async () => {
    const { w, persona } = await abre(); clic("Editar"); clic(/Uno por persona/); clic("Guardar"); await screen.findByText("Dónde está cada cliente");
    clic(/Elegir/); await screen.findByText("Laura Ferrer ha contestado");
    expect(screen.getByRole("button", { name: "Falta su PDF" })).toBeDisabled();
    fireEvent.change(document.querySelector('input[type="file"]')!, { target: { files: [new File(["%PDF-1"], "Contrato Brumavel.pdf", { type: "application/pdf" })] } });
    expect(await screen.findByText("Contrato Brumavel.pdf")).toBeInTheDocument(); clic("Empezar «Consulta interna»");
    await waitFor(() => expect(persona("laura").estado).toBe("activo"));
    const v = w.t.esquema_envios.filter((x) => x.persona_id === persona("laura").id && x.estado === "pendiente"); expect(v[0].adjuntos[0]).toMatchObject({ quien: "persona", nombre: "Contrato Brumavel.pdf" });
    for (const m of ["00", "02", "04", "06"]) { w.ve("2027-01-04", `10:${m}`); await repasa(w.e); }
    expect(w.enviados.find((c) => c.to.startsWith("laura") && c.attachments.some((a: { filename: string }) => a.filename === "Contrato Brumavel.pdf"))).toBeTruthy();
  });
  it("si el servidor falla, lo dice y deja volver a probar", async () => {
    let mal = true; const d = await demo();
    render(<EsquemasPanel api={{ ...d.api, pide: async (a, b) => { if (mal) throw new Error("No hemos podido conectar."); return d.api.pide(a, b); } }} />);
    expect(await screen.findByText("No hemos podido conectar.")).toBeInTheDocument(); mal = false; clic("Volver a probar");
    expect(await screen.findByText("Dónde está cada cliente")).toBeInTheDocument();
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
