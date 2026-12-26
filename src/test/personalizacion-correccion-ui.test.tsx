import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const h = vi.hoisted(() => ({ rpc: vi.fn(), leads: [] as any[], filtros: [] as any[] }));
vi.mock("@/integrations/supabase/client", () => {
  const consulta = () => {
    const f: any[] = []; let rango = [0, 999];
    const q: any = {};
    for (const m of ["select", "eq", "is", "in", "not", "ilike", "order"]) q[m] = (...a: any[]) => { f.push([m, ...a]); return q; };
    q.range = (a: number, b: number) => { rango = [a, b]; return q; };
    q.then = (ok: any, ko: any) => {
      h.filtros.push(f);
      let L = h.leads;
      if (f.some((x) => x[0] === "not" && x[1] === "error")) L = L.filter((l) => l.error);
      return Promise.resolve({ data: L.slice(rango[0], rango[1] + 1), error: null, count: L.length }).then(ok, ko);
    };
    return q;
  };
  return { supabase: { rpc: h.rpc, from: consulta } };
});
import CorreccionDialog, { paradaAMedias, planDe } from "@/components/personalizacion/CorreccionDialog";
import { corrigiendo, estadoTrabajo, resumenRevision, textoAviso, type TrabajoCola } from "@/lib/personalization-queue";

const lista = (id: string, x: Partial<TrabajoCola> = {}): TrabajoCola => ({ id, filename: `${id}.csv`, status: "completed", total: 100, done: 100, ok: 90, failed: 10, created_at: "2026-12-25T00:00:00Z", columns: ["email"], email_column: "email", ...x });
const LISTAS = [lista("alemania"), lista("italia", { failed: 0, ok: 100 }), lista("parada", { status: "cancelled", total: 500, done: 50, ok: 50, failed: 0 }), lista("vacia", { done: 0, ok: 0, failed: 0, status: "pending" })];
const abrir = (p: any = {}) => { const onStarted = vi.fn(), onOpenChange = vi.fn(); render(<CorreccionDialog open onOpenChange={onOpenChange} listas={LISTAS} onStarted={onStarted} {...p} />); return { onStarted, onOpenChange }; };
const corregidas = () => h.rpc.mock.calls.filter((c) => c[0] === "personalizacion_corregir").map((c) => c[1]);

beforeEach(() => {
  h.filtros = [];
  h.leads = Array.from({ length: 120 }, (_, i) => ({ idx: i, data: { email: `lead${i}@x.es` }, message: `Hola ${i}`, error: i < 60 ? "Error" : null, done: true, revision: null, revisado_at: null, revision_nota: null, antes: null }));
  h.rpc.mockReset();
  h.rpc.mockImplementation(async (n: string) => n === "personalizacion_correccion_resumen"
    ? { data: [{ job_id: "alemania", errores: 10, revisados: 0 }, { job_id: "italia", errores: 0, revisados: 40 }, { job_id: "parada", errores: 0, revisados: 0 }], error: null }
    : { data: { rehacer: 10, revisar: 90 }, error: null });
});

describe("Corrección: qué se corrige", () => {
  it("de entrada van todas menos la que se paró a medias, y dice cuántos se rehacen y cuántos se revisan", async () => {
    const { onStarted, onOpenChange } = abrir();
    await screen.findByText(/10 con error se rehacen · 150 se revisan y sólo se arreglan los malos · en 2 listas/);
    fireEvent.click(screen.getByRole("button", { name: /Revisar 160/ }));
    await waitFor(() => expect(onStarted).toHaveBeenCalled());
    expect(corregidas()).toEqual([{ p_job: "alemania", p_idx: null }, { p_job: "italia", p_idx: null }]);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("se puede quitar y volver a poner cualquiera", async () => {
    abrir({ listas: [LISTAS[1]] });
    await screen.findByText(/60 se revisan y sólo se arreglan los malos · en 1 lista/);
    fireEvent.click(screen.getByRole("checkbox", { name: /italia/ }));
    expect(screen.getByText(/Elige al menos una lista/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Revisar/ })).toBeDisabled();
  });

  it("leads sueltos: se eligen dentro de la lista y sólo se mandan esos", async () => {
    abrir({ listas: [LISTAS[0]] });
    await screen.findByText(/en 1 lista/);
    fireEvent.click(within(screen.getByText("alemania.csv").closest("li")!).getByRole("button", { name: /Elegir leads/ }));
    fireEvent.click(await screen.findByRole("checkbox", { name: "Elegir lead3@x.es" }));
    fireEvent.click(screen.getByRole("checkbox", { name: "Elegir lead1@x.es" }));
    fireEvent.click(screen.getByRole("button", { name: "Usar estos" }));
    expect(screen.getByText("Sólo 2 leads elegidos")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Revisar 2/ }));
    await waitFor(() => expect(corregidas()).toEqual([{ p_job: "alemania", p_idx: [1, 3] }]));
  });

  it("«Elegir los N» coge todos los del filtro, no sólo los de la página", async () => {
    abrir({ listas: [LISTAS[0]] });
    await screen.findByText(/en 1 lista/);
    fireEvent.click(within(screen.getByText("alemania.csv").closest("li")!).getByRole("button", { name: /Elegir leads/ }));
    fireEvent.click(await screen.findByRole("button", { name: "Elegir los 60" })); // entra ya filtrado por error
    await screen.findByText("60 elegidos");
  });

  it("si una lista falla, lo dice y las demás siguen", async () => {
    const antes = h.rpc.getMockImplementation()!;
    h.rpc.mockImplementation(async (n: string, a: any) => (a?.p_job === "alemania" ? { data: null, error: { message: "nope" } } : antes(n, a)));
    const { onStarted } = abrir();
    await screen.findByText(/en 2 listas/);
    fireEvent.click(screen.getByRole("button", { name: /Revisar 160/ }));
    await waitFor(() => expect(onStarted).toHaveBeenCalled(), { timeout: 8000 });
    expect(corregidas().some((c) => c.p_job === "italia")).toBe(true);
  }, 12000);
});

describe("Corrección: lo que se ve en la cola", () => {
  it("cuentas de cada lista", () => {
    expect(planDe(LISTAS[1], { italia: { errores: 0, revisados: 40 } })).toEqual({ rehacer: 0, revisar: 60, revisados: 40 });
    expect(planDe(LISTAS[0], {})).toMatchObject({ rehacer: 10, revisar: 90 }); // sin resumen aún, con lo de la lista
    expect(paradaAMedias(LISTAS[2])).toBe(true);
    expect(paradaAMedias(LISTAS[0])).toBe(false);
  });
  it("estado y resultado", () => {
    const enMarcha = lista("a", { status: "pending", rev_total: 100, rev_hechos: 40, rev_corregidos: 3 });
    expect(estadoTrabajo(enMarcha)).toMatchObject({ txt: "Revisando", activo: true });
    expect(resumenRevision(enMarcha)).toBe("Revisados 40/100 · 37 ya estaban bien · 3 arreglados");
    expect(corrigiendo(lista("b"))).toBe(false);
    expect(resumenRevision(lista("b"))).toBeNull();
    expect(resumenRevision(lista("c", { rev_total: 5, rev_hechos: 5 }))).toBe("Revisada: todo bien");
    expect(resumenRevision(lista("e", { rev_total: 50, rev_hechos: 50, rev_corregidos: 2, rev_rehechos: 7, rev_fallos: 1 }))).toBe("Revisada: 40 ya estaban bien · 7 rehechos · 2 arreglados · 1 sin poder revisar");
    expect(estadoTrabajo(lista("d", { rev_total: 5, rev_hechos: 5 })).txt).toBe("Completada");
  });
  it("sin saldo en la IA: se dice, y no se enseña a un cliente de quién es la cuenta", () => {
    expect(estadoTrabajo(lista("a", { status: "pending", aviso: "ia_sin_saldo" })).txt).toBe("Esperando a la IA");
    expect(estadoTrabajo(lista("a", { status: "pending", aviso: "ia_saturada" })).txt).toBe("Generando");
    expect(textoAviso("ia_sin_saldo", true)).toContain("DeepSeek");
    expect(textoAviso("ia_sin_saldo", false)).not.toContain("DeepSeek");
    expect(textoAviso(null, true)).toBeNull();
  });
});
