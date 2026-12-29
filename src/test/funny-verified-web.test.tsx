// Funny Verified en la web: leer la lista, prepararla, la descarga (CSV y Excel) y la pantalla de principio a fin.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { aCsv, columnaCorreo, columnasMuestra, junta, leerArchivo, leerResultado, paraDescargar, prepara, queda, tablaDeTexto, type Grupo, type Verificacion } from "@/lib/funny-verified";
import { FaltanCoins, filasLeads, type ApiVerified } from "@/lib/funny-verified-api";
import { normalizeEmailStatus } from "@/lib/email-status";
import { ConfirmProvider } from "@/hooks/useConfirm";
import { VerificarView } from "@/pages/Verificar";

const CSV = 'Nombre,Empresa,Correo\n"Ruiz, Marta",Clínica Sol,Marta@clinicasol.es\nJavier,Tallio,javier@tallio.com\nMarta,Clínica Sol,marta@clinicasol.es\nNadie,Vacía,\n';

describe("leer y preparar", () => {
  it("encuentra la columna y quita repetidos y vacíos", () => {
    const t = tablaDeTexto(CSV), c = columnaCorreo(t), p = prepara(t, c);
    expect(t.cab[c]).toBe("Correo"); expect(p.correos).toEqual(["marta@clinicasol.es", "javier@tallio.com"]);
    expect(p.total).toBe(4); expect([...p.sobra]).toEqual([2, 3]); expect(p.filas[0][0]).toBe("Ruiz, Marta");
    expect(columnasMuestra(t, c).map((i) => t.cab[i])).toEqual(["Nombre", "Empresa", "Correo"]);
  });
  it("un TXT sin cabecera no pierde el primer correo, y las cabeceras repetidas no se pisan", async () => {
    const t = await leerArchivo(new File(["a@x.es\r\nb@y.com\r\n"], "l.txt", { type: "text/plain" }));
    expect(t).toEqual({ cab: ["email"], filas: [["a@x.es"], ["b@y.com"]] });
    expect(tablaDeTexto("Ana\ta@x.es\nLuis\tb@x.es").cab).toEqual(["columna 1", "email"]);
    expect(tablaDeTexto("email,x,x,\na@x.es,1,2,3").cab).toEqual(["email", "x", "x_2", "columna 4"]);
    expect(tablaDeTexto("nombre;email\nAna;a@x.es").filas).toEqual([["Ana", "a@x.es"]]);
  });
  it("entiende los acentos de un CSV de Windows y rechaza lo que no es una lista", async () => {
    const f = new File([new Uint8Array([...new TextEncoder().encode("nombre,email\nMar"), 0xed, ...new TextEncoder().encode("a,m@x.es")])], "w.csv");
    expect((await leerArchivo(f)).filas[0][0]).toBe("María");
    await expect(leerArchivo(new File(["x"], "foto.png", { type: "image/png" }))).rejects.toThrow("no es un CSV");
    await expect(leerArchivo(new File([], "v.csv"))).rejects.toThrow("vacío");
  });
});

describe("descargar y usar", () => {
  const t = tablaDeTexto("nombre,email,resultado\nAna,A@x.es,viejo\nLuis,b@x.es,\nEva,c@x.es,\nIvo,d@x.es,"), res = leerResultado("email,result\na@x.es,ok\nb@x.es,catch_all\nc@x.es,invalid"), s = junta(t, "email", res);
  it("tus columnas y una con el resultado, sólo lo elegido", () => {
    expect(aCsv(paraDescargar(t, "email", s, new Set<Grupo>(["v", "n"])))).toBe("nombre,email,resultado\r\nAna,A@x.es,Válido\r\nEva,c@x.es,No válido");
    expect(paraDescargar(t, "email", s, new Set<Grupo>(["d"])).slice(1).map((f) => f[1])).toEqual(["b@x.es", "d@x.es"]);
    // Lo que se descarga se vuelve a entender al importarlo.
    expect(["Válido", "Dudoso", "No válido"].map(normalizeEmailStatus)).toEqual(["valid", "risky", "invalid"]);
  });
  it("a una campaña llega con su estado y sin duplicar el correo", () => {
    expect(filasLeads(t, "email", s).slice(0, 3)).toEqual([
      { email: "a@x.es", custom_fields: { nombre: "Ana" }, verification_status: "valid" }, { email: "b@x.es", custom_fields: { nombre: "Luis" }, verification_status: "risky" }, { email: "c@x.es", custom_fields: { nombre: "Eva" }, verification_status: "invalid" }]);
    const dos = tablaDeTexto("email,work\nviejo@x.es,bueno@x.es"), r = filasLeads(dos, "work", junta(dos, "work", new Map([["bueno@x.es", "ok"]])));
    expect(r).toEqual([{ email: "bueno@x.es", custom_fields: { email_2: "viejo@x.es" }, verification_status: "valid" }]);
  });
});

const V = (m: Partial<Verificacion> = {}): Verificacion => ({ id: "v1", name: "lista.csv", source: "file", list_id: null, email_column: "Correo", total_rows: 4, unique_emails: 2, status: "running", percent: 50, seconds_left: 100, ok: 1, catch_all: 0, unknown: 0, invalid: 0, disposable: 0, notify: true, coins_charged: 2, coins_refunded: 0, error: null, created_at: new Date().toISOString(), finished_at: null, ...m });
it("dice cuánto queda", () => { expect(queda(V())).toBe("Quedan unos 2 minutos."); expect(queda(V({ percent: 0, seconds_left: null }))).toBe("Empieza en unos segundos."); });

describe("la pantalla", () => {
  beforeEach(() => { window.scrollTo = vi.fn() as any; URL.createObjectURL = vi.fn(() => "blob:x"); URL.revokeObjectURL = vi.fn(); });
  afterEach(cleanup);
  const monta = (o: Partial<ApiVerified> = {}) => {
    let fin = false;
    const api = { saldo: vi.fn(async () => ({ free: false, coins: 10, ready: true })), todas: vi.fn(async () => []), empieza: vi.fn(async () => V()), mira: vi.fn(async () => (fin ? V({ status: "done", percent: 100, invalid: 1 }) : V())), para: vi.fn(), borra: vi.fn(),
      resultado: vi.fn(async () => ({ tabla: tablaDeTexto(CSV.split("\n").slice(0, 3).join("\n")), res: new Map([["marta@clinicasol.es", "ok"], ["javier@tallio.com", "invalid"]]) })), misListas: vi.fn(async () => []), leeLista: vi.fn(), misCampanas: vi.fn(async () => [{ id: "k1", name: "Madrid", status: "draft" }]),
      aCampana: vi.fn(async () => ({ id: "k1", entraron: 1, fallaron: 0 })), aLista: vi.fn(), ...o } as unknown as ApiVerified;
    render(<MemoryRouter><ConfirmProvider><VerificarView api={api} /></ConfirmProvider></MemoryRouter>);
    return { api, acaba: () => { fin = true; } };
  };
  const sube = async () => { fireEvent.change(await screen.findByLabelText("Archivo con tu lista"), { target: { files: [new File([CSV], "lista.csv", { type: "text/csv" })] } }); return await screen.findByRole("button", { name: /Verificar 2 correos/ }); };

  it("de soltar la lista a llevarla a una campaña", async () => {
    const { api, acaba } = monta(), b = await sube();
    await waitFor(() => expect(b).not.toBeDisabled()); expect(screen.getByText("8 coins")).toBeInTheDocument();
    acaba(); fireEvent.click(b);
    expect(await screen.findByRole("button", { name: "Descargar 1 correo" })).toBeInTheDocument();
    expect((api.empieza as any).mock.calls[0][0]).toMatchObject({ nombre: "lista.csv", columna: "Correo", avisa: true });
    await screen.findByText("marta@clinicasol.es");
    fireEvent.click(screen.getByRole("button", { name: /No válidos/ })); expect(await screen.findByText("No existe o está mal escrito")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Descargar 1 correo" })); expect(await screen.findByText("lista-verificada.csv")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Llevar a una campaña/ })); fireEvent.click(await screen.findByRole("button", { name: /Madrid/ }));
    await waitFor(() => expect((api.aCampana as any).mock.calls[0][3]).toHaveLength(1));
    expect(document.body.textContent).not.toMatch(/million/i);
  });
  it("al reintentar tras un corte usa el mismo número (no se cobra dos veces)", async () => {
    const empieza = vi.fn().mockRejectedValueOnce(new Error("No hemos podido conectar.")).mockResolvedValue(V());
    monta({ empieza }); const b = await sube(); await waitFor(() => expect(b).not.toBeDisabled());
    fireEvent.click(b); await waitFor(() => expect(empieza).toHaveBeenCalledTimes(1)); await waitFor(() => expect(b).not.toBeDisabled());
    fireEvent.click(b); await waitFor(() => expect(empieza).toHaveBeenCalledTimes(2));
    expect(empieza.mock.calls[0][0].id).toBe(empieza.mock.calls[1][0].id);
  });
  it("sin coins ofrece conseguirlas; las cuentas ilimitadas no ven precio; sin activar no deja empezar", async () => {
    monta({ saldo: async () => ({ free: false, coins: 1, ready: true }) }); fireEvent.change(await screen.findByLabelText("Archivo con tu lista"), { target: { files: [new File([CSV], "l.csv")] } });
    expect(await screen.findByRole("button", { name: "Conseguir coins" })).toBeInTheDocument(); expect(screen.getByText("Te faltan")).toBeInTheDocument(); cleanup();
    monta({ saldo: async () => ({ free: true, coins: 0, ready: false }) }); const b = await sube(); expect(await screen.findByText("Incluido, sin límite")).toBeInTheDocument(); expect(b).toBeDisabled();
  });
  it("si otra pestaña gastó las coins, lo dice en vez de fallar", async () => {
    monta({ empieza: vi.fn().mockRejectedValue(new FaltanCoins(2, 0)) }); const b = await sube(); await waitFor(() => expect(b).not.toBeDisabled());
    fireEvent.click(b); expect(await screen.findByRole("button", { name: "Conseguir coins" })).toBeInTheDocument();
  });
});
