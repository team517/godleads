import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: vi.fn() }, auth: { getSession: vi.fn() }, storage: { from: vi.fn() } } }));
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => async () => true }));
import { EsquemasPanel } from "@/components/esquemas/Esquemas";
import { demo } from "./esquemas-demo";

/* «Iniciar esta vía» en la pizarra (02-01-2027): Funny marca en amarillo la vía que cree, tú puedes marcar otra,
   y al iniciarla sale ya su primer mensaje. Gente inventada; los correos no salen de verdad. */
beforeEach(() => { vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-31T10:00:00Z") }); });
afterEach(() => { cleanup(); vi.useRealTimers(); });
const abre = async () => {
  const d = await demo();
  render(<EsquemasPanel api={d.api} />);
  fireEvent.click(await screen.findByRole("button", { name: /^Pendiente de decisión/ }, { timeout: 4000 }));
  await screen.findByLabelText("Nombre del esquema");
  return { ...d, laura: () => d.w.t.esquema_personas.find((p) => p.email.startsWith("laura"))! };
};
const via = (t: RegExp) => screen.getByRole("button", { name: t });
const tarjeta = (t: RegExp) => via(t).closest(".pz-dicho") as HTMLElement;

describe("esquemas: elegir la vía en la pizarra", () => {
  it("la que cree Funny sale marcada; si tocas otra, se marca esa", async () => {
    await abre();
    const funny = await screen.findByRole("button", { name: /^Si tiene que hablarlo con otra persona\. Es la elegida/ }, { timeout: 4000 });
    expect(funny).toHaveAttribute("aria-pressed", "true");
    expect(within(tarjeta(/^Si tiene que hablarlo/)).getByText("Funny cree que es esta")).toBeInTheDocument();
    fireEvent.click(via(/^Si dice que sí\. Elegir esta vía/));
    expect(via(/^Si dice que sí\. Es la elegida/)).toHaveAttribute("aria-pressed", "true");
    expect(via(/^Si tiene que hablarlo con otra persona\. Elegir esta vía/)).toHaveAttribute("aria-pressed", "false");
    expect(within(tarjeta(/^Si dice que sí/)).getByText("La eliges tú")).toBeInTheDocument();
    // «No contesta» no es una respuesta: ahí no se elige.
    expect(screen.getAllByRole("button", { name: /Iniciar esta vía/ })).toHaveLength(3);
  });
  it("«Iniciar esta vía»: sale ya su primer mensaje y empieza ese flujo", async () => {
    const { w, laura } = await abre(), antes = w.enviados.length;
    const t = await screen.findByRole("button", { name: /^Si tiene que hablarlo con otra persona\./ }, { timeout: 4000 });
    fireEvent.click(within(t.closest(".pz-dicho") as HTMLElement).getByRole("button", { name: /Iniciar esta vía/ }));
    await waitFor(() => expect(laura()).toMatchObject({ estado: "activo", esquema_nombre: "Consulta interna", datos: { "Quién decide": "Marta" } }), { timeout: 4000 });
    expect(w.enviados).toHaveLength(antes + 1);
    expect(w.enviados.at(-1)).toMatchObject({ to: "laura@brumavel.test" });
    expect(w.enviados.at(-1).html).toContain("Marta");
    expect(w.t.esquema_envios.filter((x) => x.persona_id === laura().id && x.estado === "enviado" && x.forzado).length).toBeGreaterThan(0);
  });
  it("si a esa vía le falta algo, no envía: abre su panel con esa vía elegida", async () => {
    const { w, laura } = await abre(), antes = w.enviados.length;
    const t = await screen.findByRole("button", { name: /^Si dice que no\./ }, { timeout: 4000 });
    fireEvent.click(within(t.closest(".pz-dicho") as HTMLElement).getByRole("button", { name: /Iniciar esta vía/ }));
    expect(await screen.findByRole("complementary", { name: "Laura Ferrer" })).toBeInTheDocument();
    // Marcada a la vez en la pizarra y en su panel.
    expect(screen.getAllByRole("button", { name: /^Si dice que no/, pressed: true })).toHaveLength(2);
    expect(laura().estado).toBe("esperando"); expect(w.enviados).toHaveLength(antes);
  });
});
