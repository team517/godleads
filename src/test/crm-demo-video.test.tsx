import { describe, expect, it } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { CrmDemoVideo, SCENES, TOTAL, heroCol, sceneAt } from "@/components/crm/CrmDemoVideo";

/* Vídeo del CRM vacío (20-12-2026): la historia va en orden y se puede pausar y saltar de escena. */
describe("vídeo del CRM", () => {
  it("las escenas van seguidas y cubren el vídeo entero", () => {
    expect(SCENES[0].start).toBe(0);
    for (let i = 1; i < SCENES.length; i++) expect(SCENES[i].start).toBe(SCENES[i - 1].end);
    expect(SCENES[SCENES.length - 1].end).toBe(TOTAL);
    expect(sceneAt(0)).toBe(0);
    expect(sceneAt(TOTAL - 1)).toBe(SCENES.length - 1);
  });

  it("Marta llega desde Unibox y recorre el embudo hasta Cliente, sin volver atrás", () => {
    expect(heroCol(500)).toBe(-1);
    let prev = -1;
    for (let t = 0; t < TOTAL; t += 100) { const c = heroCol(t); expect(c).toBeGreaterThanOrEqual(prev); prev = c; }
    expect(heroCol(3000)).toBe(0);
    expect(heroCol(TOTAL - 1)).toBe(4);
  });

  it("se pausa, se reanuda y salta a una escena", () => {
    render(<CrmDemoVideo />);
    expect(screen.getByRole("region", { name: "Así funciona el CRM de Funnyleads" })).toBeInTheDocument();
    expect(screen.getByText("Llega un interesado")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Pausar" }));
    expect(screen.getByRole("button", { name: "Reproducir" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Escena 3/ }));
    expect(screen.getByText("Agendas con Google Calendar")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Pausar" })).toBeInTheDocument();
  });
});
