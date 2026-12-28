import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { resetEmailHtml, RESET_LINK_TTL_MS } from "../../supabase/functions/signup-flow/rules";

/* Contraseña olvidada (18-12-2026): /restablecer pide el email y, con el enlace del correo, deja
   elegir una contraseña nueva. Mismo sistema que la verificación del alta (signup-flow). */

const sb = vi.hoisted(() => ({
  invoke: vi.fn(),
  verifyOtp: vi.fn(async () => ({ error: null })),
  updateUser: vi.fn(async () => ({ error: null as null | { message: string } })),
  getSession: vi.fn(async () => ({ data: { session: null } })),
  signOut: vi.fn(async () => ({ error: null })),
}));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: { invoke: sb.invoke },
    auth: { verifyOtp: sb.verifyOtp, updateUser: sb.updateUser, getSession: sb.getSession, signOut: sb.signOut },
  },
}));
vi.mock("@/components/KeepSessionBanner", () => ({ markJustLoggedIn: vi.fn() }));

import Restablecer from "@/pages/Restablecer";

const TOKEN = "a".repeat(43);
const pinta = (url: string, state?: unknown) => render(
  <MemoryRouter initialEntries={[{ pathname: url.split("?")[0], search: url.includes("?") ? `?${url.split("?")[1]}` : "", state }]}>
    <Routes>
      <Route path="/restablecer" element={<Restablecer />} />
      <Route path="/dashboard" element={<p>Panel</p>} />
    </Routes>
  </MemoryRouter>,
);

describe("/restablecer — pedir el enlace", () => {
  beforeEach(() => { sb.invoke.mockReset(); });

  it("trae el email del login, lo manda en minúsculas y no dice si la cuenta existe", async () => {
    sb.invoke.mockResolvedValue({ data: { ok: true }, error: null });
    pinta("/restablecer", { email: "Ana@Acme.com " });
    expect((screen.getByLabelText("Email de trabajo") as HTMLInputElement).value.trim()).toBe("Ana@Acme.com");
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Enviarme el enlace" })); });
    expect(sb.invoke).toHaveBeenCalledWith("signup-flow", { body: { action: "reset_request", email: "ana@acme.com", lang: "es" } });
    expect(screen.getByText("Revisa tu correo")).toBeTruthy();
    expect(screen.getByText(/Si hay una cuenta con/)).toBeTruthy();
  });

  it("email mal escrito: avisa sin llamar al servidor", async () => {
    pinta("/restablecer");
    fireEvent.change(screen.getByLabelText("Email de trabajo"), { target: { value: "ana@" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Enviarme el enlace" })); });
    expect(sb.invoke).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toBe("Escribe un email válido.");
  });

  it("si el correo no sale, lo dice sin detalles técnicos", async () => {
    sb.invoke.mockResolvedValue({ data: null, error: { message: "non-2xx", context: { json: async () => ({ error: "mail_unavailable" }) } } });
    pinta("/restablecer");
    fireEvent.change(screen.getByLabelText("Email de trabajo"), { target: { value: "ana@acme.com" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Enviarme el enlace" })); });
    expect(screen.getByRole("alert").textContent).toMatch(/No hemos podido enviar el correo/);
    expect(screen.getByRole("alert").textContent).not.toMatch(/mail_unavailable|non-2xx/);
  });
});

describe("/restablecer?t= — elegir la contraseña nueva", () => {
  beforeEach(() => { sb.invoke.mockReset(); sb.verifyOtp.mockClear(); sb.updateUser.mockReset(); });

  it("enlace bueno: abre la sesión, pide la contraseña dos veces y entra al panel", async () => {
    sb.invoke.mockResolvedValue({ data: { email: "ana@acme.com", token_hash: "h123" }, error: null });
    sb.updateUser.mockResolvedValue({ error: null });
    pinta(`/restablecer?t=${TOKEN}`);
    expect(await screen.findByText("Elige tu contraseña nueva")).toBeTruthy();
    expect(sb.invoke).toHaveBeenCalledWith("signup-flow", { body: { action: "reset_verify", token: TOKEN } });
    expect(sb.verifyOtp).toHaveBeenCalledWith({ type: "magiclink", token_hash: "h123" });

    fireEvent.change(screen.getByLabelText("Contraseña nueva"), { target: { value: "corta" } });
    fireEvent.change(screen.getByLabelText("Repítela"), { target: { value: "corta" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Guardar y entrar" })); });
    expect(screen.getByRole("alert").textContent).toMatch(/al menos 8/);

    fireEvent.change(screen.getByLabelText("Contraseña nueva"), { target: { value: "Nueva-segura-1" } });
    fireEvent.change(screen.getByLabelText("Repítela"), { target: { value: "Nueva-segura-2" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Guardar y entrar" })); });
    expect(screen.getByRole("alert").textContent).toMatch(/no coinciden/);
    expect(sb.updateUser).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText("Repítela"), { target: { value: "Nueva-segura-1" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Guardar y entrar" })); });
    expect(sb.updateUser).toHaveBeenCalledWith({ password: "Nueva-segura-1" });
    expect(screen.getByText("Contraseña cambiada")).toBeTruthy();
    expect(await screen.findByText("Panel", {}, { timeout: 3000 })).toBeTruthy();
  });

  it.each([
    ["expired_link", "El enlace ha caducado"],
    ["used_link", "Este enlace ya se ha usado"],
    ["invalid_link", "Este enlace no es válido"],
  ])("%s → «%s» y botón para pedir otro", async (code, titulo) => {
    sb.invoke.mockResolvedValue({ data: null, error: { message: "non-2xx", context: { json: async () => ({ error: code }) } } });
    pinta(`/restablecer?t=${TOKEN}`);
    expect(await screen.findByText(titulo)).toBeTruthy();
    expect(sb.verifyOtp).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Pedir un enlace nuevo" }));
    expect(screen.getByText("¿Has olvidado tu contraseña?")).toBeTruthy();
  });
});

describe("correo «Restablece tu contraseña»", () => {
  it("lleva el botón al enlace (escapado), el saludo y dura 1 hora", () => {
    const html = resetEmailHtml({ name: "Ana López", link: "https://www.funnyleads.com/restablecer?t=abc&x=<b>" });
    expect(html).toContain("Hola Ana, restablece tu contraseña");
    expect(html).toContain("Elegir contraseña nueva");
    expect(html).toContain("https://www.funnyleads.com/restablecer?t=abc&amp;x=&lt;b&gt;");
    expect(html).not.toContain("<b>");
    expect(html).toContain("caduca en 1 hora");
    expect(RESET_LINK_TTL_MS).toBe(60 * 60 * 1000);
  });
});
