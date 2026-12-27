import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen } from "@testing-library/react";
import { CuadroFunny, FunnyPensando, RevelaFunny, SecuenciaFunny, TextoFunny, duracionEscritura } from "@/components/funny-escribe/FunnyEscribe";
import { datosClave } from "@/components/funny-escribe/datos";

afterEach(() => { cleanup(); vi.useRealTimers(); delete (HTMLElement.prototype as any).animate; });

describe("Funny escribiendo: el texto nunca se pierde", () => {
  it("sin animaciones en el navegador, el texto sale entero y avisa al acabar", () => {
    const fin = vi.fn();
    render(<TextoFunny texto={"Hola Marta:\n\n¿Hablamos el jueves?"} onFin={fin} />);
    expect(document.body.textContent).toBe("Hola Marta:\n\n¿Hablamos el jueves?");
    expect(fin).toHaveBeenCalledTimes(1);
  });
  it("con animaciones, mientras escribe está todo el texto (con sus saltos) y al acabar queda limpio", () => {
    vi.useFakeTimers();
    const cancel = vi.fn();
    (HTMLElement.prototype as any).animate = vi.fn(() => ({ cancel }));
    const fin = vi.fn();
    const texto = "Hola  Marta:\n\n¿Hablamos?";
    const { container } = render(<TextoFunny texto={texto} onFin={fin} />);
    expect(container.textContent).toBe(texto);
    expect(container.querySelector(".fe-pluma")).not.toBeNull();
    expect(fin).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(4000); });
    expect(fin).toHaveBeenCalledTimes(1);
    expect(container.querySelector(".fe-pluma")).toBeNull();
    expect(container.textContent).toBe(texto);
  });
  it("por largo que sea el texto, no tarda más de 2,8 s", () => {
    expect(duracionEscritura(5)).toBe(500);
    expect(duracionEscritura(5000)).toBe(2800);
  });
  it("el contenido con formato se ve aunque no se pueda animar", () => {
    const fin = vi.fn();
    render(<RevelaFunny activo onFin={fin}><p>Tu <b>campaña</b></p></RevelaFunny>);
    expect(screen.getByText("campaña")).toBeInTheDocument();
    expect(fin).toHaveBeenCalled();
  });
  it("cuadro de texto: se tapa mientras espera y se destapa al llegar la propuesta", () => {
    const pinta = (e: boolean, t: string) => <CuadroFunny escribiendo={e} texto={t} capa="x">{(c) => <textarea className={c} value={t} readOnly aria-label="Mensaje" />}</CuadroFunny>;
    const { rerender } = render(pinta(false, ""));
    expect(screen.getByLabelText("Mensaje")).not.toHaveClass("fe-cubierto");
    rerender(pinta(true, ""));
    expect(screen.getByLabelText("Mensaje")).toHaveClass("fe-cubierto");
    rerender(pinta(false, "Hola"));
    expect(screen.getByLabelText("Mensaje")).not.toHaveClass("fe-cubierto");
    expect(screen.getByLabelText("Mensaje")).toHaveValue("Hola");
  });
  it("la secuencia enseña una tarjeta por correo y el chat dice que está pensando", () => {
    render(<><SecuenciaFunny correos={4} /><FunnyPensando /></>);
    expect(screen.getByText("Email 4")).toBeInTheDocument();
    expect(screen.getByText("Pensando…")).toBeInTheDocument();
  });
});

describe("datosClave: lo que el logo recoge del correo del lead", () => {
  it("coge cifras con su palabra y días, como mucho dos", () => {
    expect(datosClave("Hola, sí me interesa. Tenemos 3 clínicas y podríamos hablar el jueves o el viernes.")).toEqual(["3 clínicas", "jueves"]);
  });
  it("no mira el correo citado, ni enlaces, ni teléfonos", () => {
    expect(datosClave("Vale.\n\nEl lun, 3 nov 2026 a las 9:00, Ana <ana@x.com> escribió:\n> 30 reuniones al mes")).toEqual([]);
    expect(datosClave("Llámame al 612 345 678 o mira https://x.com/12meses")).toEqual([]);
  });
  it("si no hay nada claro, no inventa", () => { expect(datosClave("Ok")).toEqual([]); expect(datosClave(null)).toEqual([]); });
});
