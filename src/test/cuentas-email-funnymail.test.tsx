import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { BuzonesRedirect } from "@/pages/CuentasEmail";

function Where() {
  const l = useLocation();
  return <p data-testid="where">{l.pathname + l.search}</p>;
}

describe("FunnyMail dentro de Cuentas email", () => {
  it("la vuelta de Stripe a /buzones cae en la pestaña FunnyMail con el pedido", () => {
    render(
      <MemoryRouter initialEntries={["/buzones?pedido=abc&pago=ok"]}>
        <Routes>
          <Route path="/buzones" element={<BuzonesRedirect />} />
          <Route path="/email-accounts" element={<Where />} />
        </Routes>
      </MemoryRouter>,
    );
    const q = new URLSearchParams(screen.getByTestId("where").textContent!.split("?")[1]);
    expect(screen.getByTestId("where").textContent!.startsWith("/email-accounts?")).toBe(true);
    expect(q.get("vista")).toBe("funnymail");
    expect(q.get("pedido")).toBe("abc");
    expect(q.get("pago")).toBe("ok");
  });

  it("/buzones a secas abre FunnyMail", () => {
    render(
      <MemoryRouter initialEntries={["/buzones"]}>
        <Routes>
          <Route path="/buzones" element={<BuzonesRedirect />} />
          <Route path="/email-accounts" element={<Where />} />
        </Routes>
      </MemoryRouter>,
    );
    expect(screen.getByTestId("where").textContent).toBe("/email-accounts?vista=funnymail");
  });
});

describe("Vídeo de FunnyMail", () => {
  it("muestra el pedido, los cuatro buzones de ejemplo y el aviso final, sin ser leído por lectores de pantalla", async () => {
    const { default: FunnyMailVideo } = await import("@/components/cuentas-correo/FunnyMailVideo");
    const { container } = render(<FunnyMailVideo />);
    const stage = container.querySelector(".fm-stage")!;
    expect(stage.getAttribute("aria-hidden")).toBe("true");
    expect(stage.textContent).toContain("Confirmar pedido");
    expect(container.querySelectorAll(".fm-row")).toHaveLength(4);
    expect(stage.textContent).toContain("15 buzones listos");
    expect(container.querySelector('img[src="/brand/funny-app-icon.webp"]')).not.toBeNull();
  });
});
