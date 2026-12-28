import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";

/* Entrar (rediseño 18-12-2026, «Login» del diseño): primero el email, luego la contraseña; Google y
   Microsoft sólo si el servicio de acceso los tiene activados. */
const auth = vi.hoisted(() => ({ signIn: vi.fn(async () => ({ error: null as string | null })) }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: null, signIn: auth.signIn }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { signInWithOAuth: vi.fn(async () => ({ error: null })) } } }));
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));

import Auth from "@/pages/Auth";
import { toast } from "sonner";

const pinta = () => render(
  <MemoryRouter initialEntries={["/auth"]}>
    <Routes>
      <Route path="/auth" element={<Auth />} />
      <Route path="/dashboard" element={<p>Panel</p>} />
    </Routes>
  </MemoryRouter>,
);

describe("Entrar — como el diseño", () => {
  beforeEach(() => {
    auth.signIn.mockClear();
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ external: { email: true, google: false, azure: false } }) })));
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  it("textos del diseño y sin botones de Google/Microsoft si no están activados", async () => {
    pinta();
    expect(screen.getByText("Funny te estaba esperando")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Bienvenido de nuevo" })).toBeTruthy();
    expect(screen.getByText("Entra para ver tus campañas, tus leads y las respuestas de hoy.")).toBeTruthy();
    // 18-12-2026: sin prueba de 14 días; quien no tiene cuenta pide su propuesta.
    expect(screen.getByRole("link", { name: "Pide tu propuesta" }).getAttribute("href")).toBe("/precios#propuesta");
    expect(screen.queryByText(/14 días/)).toBeNull();
    expect(screen.getByText("© 2026 Funnyleads")).toBeTruthy();
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(screen.queryByText("Continuar con Google")).toBeNull();
    expect(screen.queryByText("Continuar con Microsoft")).toBeNull();
    expect(screen.queryByText("Usar una passkey")).toBeNull();
    expect(screen.queryByText("o con tu email")).toBeNull();
  });

  it("enseña Google cuando el servicio lo tiene activado", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, json: async () => ({ external: { email: true, google: true } }) })));
    vi.resetModules();
    const { default: AuthFresca } = await import("@/pages/Auth");
    render(<MemoryRouter><AuthFresca /></MemoryRouter>);
    expect(await screen.findByRole("button", { name: "Continuar con Google" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Continuar con Microsoft" })).toBeNull();
    expect(screen.getByText("o con tu email")).toBeTruthy();
  });

  it("en dos pasos: email → contraseña → entra con signIn y va al panel", async () => {
    pinta();
    expect(screen.queryByLabelText("Contraseña")).toBeNull();
    fireEvent.change(screen.getByPlaceholderText("tu@empresa.com"), { target: { value: "ana@ejemplo.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Continuar con email" }));
    const pw = await screen.findByLabelText("Contraseña");
    expect(auth.signIn).not.toHaveBeenCalled();
    fireEvent.change(pw, { target: { value: "secreto-de-prueba" } });
    fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
    await waitFor(() => expect(auth.signIn).toHaveBeenCalledWith("ana@ejemplo.com", "secreto-de-prueba"));
    expect(await screen.findByText("Panel")).toBeTruthy();
  });

  it("si falla, avisa con el error y se queda en la pantalla", async () => {
    auth.signIn.mockResolvedValueOnce({ error: "Invalid login credentials" });
    pinta();
    fireEvent.change(screen.getByPlaceholderText("tu@empresa.com"), { target: { value: "ana@ejemplo.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Continuar con email" }));
    fireEvent.change(await screen.findByLabelText("Contraseña"), { target: { value: "mal" + "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Entrar" }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("El email o la contraseña no son correctos."));
    expect(screen.queryByText("Panel")).toBeNull();
    // «Cambiar» vuelve al paso del email.
    fireEvent.click(screen.getByRole("button", { name: "Cambiar" }));
    expect(screen.getByRole("button", { name: "Continuar con email" })).toBeTruthy();
  });
});
