import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { UniboxFilm, UNIBOX_SCENES, UNIBOX_TOTAL, uniboxCamera } from "@/components/crm/UniboxFilm";

describe("UniboxFilm (de Unibox al CRM)", () => {
  it("cuenta su propia historia en tres escenas seguidas", () => {
    expect(UNIBOX_SCENES.map((s) => s.title)).toEqual(["Llega una respuesta a Unibox", "Funny IA la marca como «Interesado»", "Y entra sola en tu CRM"]);
    UNIBOX_SCENES.forEach((s, i) => { if (i) expect(s.start).toBe(UNIBOX_SCENES[i - 1].end); });
    expect(UNIBOX_SCENES[2].end).toBe(UNIBOX_TOTAL);
  });

  it("en Unibox, la respuesta de Marta queda marcada y añadida al CRM", () => {
    render(<UniboxFilm at={5000} />);
    expect(screen.getAllByText("Marta Ruiz").length).toBeGreaterThan(0);
    expect(screen.getByText("Añadida a tu CRM en «Interesado»")).toBeInTheDocument();
    expect(screen.getByText("En tu CRM")).toBeInTheDocument();
  });

  it("después aparece en el tablero del CRM, en Interesado", () => {
    render(<UniboxFilm at={8000} />);
    expect(screen.getByText("Nuevo · desde Unibox")).toBeInTheDocument();
    expect(screen.getByText("47")).toBeInTheDocument();
  });

  it("como foto no lleva botones ni rótulo", () => {
    render(<UniboxFilm photo={5000} label="Captura de Unibox" />);
    expect(screen.getByRole("img", { name: "Captura de Unibox" })).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("la cámara se mueve con suavidad (sin saltos dentro de cada parte)", () => {
    let max = 0;
    for (let t = 40; t < UNIBOX_TOTAL; t += 40) {
      if (Math.abs(t - 6100) < 60) continue;
      const [a, b, z] = uniboxCamera(t), [c, d, w] = uniboxCamera(t - 40);
      max = Math.max(max, Math.hypot(a - c, b - d) + Math.abs(z - w) * 20);
    }
    expect(max).toBeLessThan(2.5);
  });
});
