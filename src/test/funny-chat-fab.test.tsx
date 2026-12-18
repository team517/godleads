import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { FunnyFab, chatbotWithoutFab } from "@/components/chatbot/FunnyFab";

/* Botón flotante de Funny (rediseño 18-12-2026, «ChatWidget» cerrado del diseño). */
describe("FunnyFab — el botón de Funny cerrado", () => {
  beforeEach(() => { sessionStorage.clear(); });

  it("saluda una vez por sesión y abre el chat desde el botón o desde la burbuja", () => {
    const abrir = vi.fn();
    const { unmount } = render(<FunnyFab onOpen={abrir} />);
    const saludo = screen.getByRole("button", { name: "Hola, soy Funny. ¿Te ayudo a conseguir más reuniones?" });
    fireEvent.click(saludo);
    expect(abrir).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Abrir chat con Funny" }));
    expect(abrir).toHaveBeenCalledTimes(2);
    unmount();
    // En la misma pestaña ya no vuelve a salir.
    render(<FunnyFab onOpen={abrir} />);
    expect(screen.queryByText(/Hola, soy Funny/)).toBeNull();
  });

  it("el número magenta sólo aparece si el equipo ha respondido de verdad", () => {
    const { rerender } = render(<FunnyFab onOpen={() => {}} />);
    expect(screen.getByRole("button", { name: "Abrir chat con Funny" }).textContent).toBe("");
    rerender(<FunnyFab onOpen={() => {}} unread={12} />);
    const boton = screen.getByRole("button", { name: /12 respuesta\(s\) nueva\(s\) del equipo/ });
    expect(boton.textContent).toBe("9+");
  });

  it("sin botón flotante en la web pública y en «Entrar»; con él en el panel", () => {
    expect(chatbotWithoutFab("/")).toBe(true);
    expect(chatbotWithoutFab("/precios")).toBe(true);
    expect(chatbotWithoutFab("/auth")).toBe(true);
    expect(chatbotWithoutFab("/dashboard")).toBe(false);
    expect(chatbotWithoutFab("/campaigns")).toBe(false);
  });
});
