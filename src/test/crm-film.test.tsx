import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { CLIPS, CrmFilm, FILM_SCENES, FILM_TOTAL, SPEED, sceneAt } from "@/components/crm/CrmFilm";

/* Vídeo del CRM de la web (20-12-2026): escenas seguidas, trozos por apartado y se puede pausar. */
describe("vídeo del CRM de la web", () => {
  it("las escenas van seguidas y dejan sitio a la tarjeta final", () => {
    expect(FILM_SCENES[0].start).toBe(0);
    for (let i = 1; i < FILM_SCENES.length; i++) expect(FILM_SCENES[i].start).toBe(FILM_SCENES[i - 1].end);
    expect(FILM_SCENES[FILM_SCENES.length - 1].end).toBeLessThan(FILM_TOTAL);
    expect(sceneAt(0)).toBe(0);
    expect(sceneAt(29000)).toBe(5);
  });

  it("cada trozo cae dentro del vídeo", () => {
    for (const [k, [a, b]] of Object.entries(CLIPS)) {
      expect(a, k).toBeGreaterThanOrEqual(0);
      expect(b, k).toBeLessThanOrEqual(FILM_TOTAL);
      expect(b - a, k).toBeGreaterThan(3000);
    }
  });

  it("enseña el rótulo de la escena y se pausa", () => {
    render(<CrmFilm clip="campana" at={30000} />);
    expect(screen.getByRole("region", { name: "Así funciona el CRM de Funnyleads" })).toBeInTheDocument();
    expect(screen.getByText("Crea una campaña con tus interesados")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Reproducir el vídeo" }));
    expect(screen.getByRole("button", { name: "Pausar el vídeo" })).toBeInTheDocument();
  });

  it("en modo foto es una captura: sin rótulo, cursor ni botones", () => {
    render(<CrmFilm clip="cierra" photo={36800} label="Captura del CRM" />);
    expect(screen.getByRole("img", { name: "Captura del CRM" })).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByText("Y lo cierras como cliente")).toBeNull();
  });

  it("va despacio: más lento que el tiempo real", () => {
    expect(SPEED).toBeGreaterThan(0.4);
    expect(SPEED).toBeLessThan(1);
  });

  it("al final sale la tarjeta de Funnyleads", () => {
    const { container } = render(<CrmFilm at={41000} />);
    expect(container.querySelector(".cf-end")?.textContent).toContain("Tus clientes, en orden.");
  });
});
