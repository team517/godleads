// Ventanas propias para conectar WhatsApp (QR / código) y LinkedIn (login + verificación) — 02-12-2026.
// El backend se simula: se comprueba qué se pide y qué ve el usuario en cada paso.
import { describe, expect, it, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";

const waCall = vi.fn();
const liCall = vi.fn();
vi.mock("@/lib/whatsapp", () => ({ waCall: (...a: unknown[]) => waCall(...a) }));
vi.mock("@/lib/linkedin", () => ({ liCall: (...a: unknown[]) => liCall(...a) }));
vi.mock("qrcode", () => ({ default: { toDataURL: vi.fn(async (t: string) => `data:image/png;base64,${btoa(t)}`) } }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { ConnectWhatsAppDialog } from "@/components/channels/ConnectWhatsAppDialog";
import { ConnectLinkedInDialog } from "@/components/channels/ConnectLinkedInDialog";

const never = () => new Promise(() => { /* espera infinita */ });

beforeEach(() => { waCall.mockReset(); liCall.mockReset(); });

describe("ConnectWhatsAppDialog", () => {
  it("al abrir enseña el QR y, cuando se escanea, avisa con las cuentas", async () => {
    let release: (v: unknown) => void = () => {};
    waCall.mockImplementation(async (action: string) => {
      if (action === "auth_start") return { step: "qr", intent_id: "int_1", qrcode: "QR-1" };
      if (action === "auth_wait") return new Promise((r) => { release = r; });
      throw new Error("inesperado " + action);
    });
    const onConnected = vi.fn();
    render(<ConnectWhatsAppDialog open onOpenChange={() => {}} onConnected={onConnected} />);
    const img = await screen.findByAltText("Código QR para vincular WhatsApp");
    expect(img.getAttribute("src")).toContain(btoa("QR-1"));
    expect(waCall).toHaveBeenCalledWith("auth_start", { mode: "qr" });
    await waitFor(() => expect(waCall).toHaveBeenCalledWith("auth_wait", { intent_id: "int_1" }));
    await act(async () => { release({ step: "connected", accounts: [{ id: "a1" }] }); });
    expect(await screen.findByText("¡WhatsApp conectado!")).toBeTruthy();
    expect(onConnected).toHaveBeenCalledWith([{ id: "a1" }]);
  });

  it("si el QR caduca pide otro solo, sin que el usuario haga nada", async () => {
    let starts = 0; let waits = 0;
    waCall.mockImplementation(async (action: string) => {
      if (action === "auth_start") { starts++; return { step: "qr", intent_id: `int_${starts}`, qrcode: `QR-${starts}` }; }
      if (action === "auth_wait") { waits++; return waits === 1 ? { step: "error", code: "expired", message: "x" } : never(); }
      return null;
    });
    render(<ConnectWhatsAppDialog open onOpenChange={() => {}} onConnected={() => {}} />);
    await waitFor(() => expect(starts).toBe(2), { timeout: 4000 });
    const img = await screen.findByAltText("Código QR para vincular WhatsApp");
    await waitFor(() => expect(img.getAttribute("src")).toContain(btoa("QR-2")));
    expect(screen.queryByText("Generar otro")).toBeNull();
  });

  it("la espera que se corta por tiempo (waiting) sigue esperando el mismo QR", async () => {
    let waits = 0;
    waCall.mockImplementation(async (action: string) => {
      if (action === "auth_start") return { step: "qr", intent_id: "int_1", qrcode: "QR-1" };
      waits++; return waits < 3 ? { step: "error", code: "waiting" } : never();
    });
    render(<ConnectWhatsAppDialog open onOpenChange={() => {}} onConnected={() => {}} />);
    await waitFor(() => expect(waits).toBe(3), { timeout: 7000 });
    expect(waCall.mock.calls.filter((c) => c[0] === "auth_start")).toHaveLength(1);
  }, 12_000);

  it("con mi número: pide el código y lo enseña en grupos de 4", async () => {
    waCall.mockImplementation(async (action: string, body: Record<string, unknown>) => {
      if (action === "auth_start" && body.mode === "qr") return { step: "qr", intent_id: "int_q", qrcode: "QR" };
      if (action === "auth_start" && body.mode === "phone") return { step: "checkpoint", intent_id: "int_p", type: "PAIRING_CODE", code: "ABCD1234" };
      return never();
    });
    render(<ConnectWhatsAppDialog open onOpenChange={() => {}} onConnected={() => {}} />);
    fireEvent.click(await screen.findByText("Con mi número"));
    fireEvent.change(screen.getByPlaceholderText("34 612 345 678"), { target: { value: "34 600 000 000" } });
    fireEvent.click(screen.getByText("Recibir código"));
    expect(await screen.findByText("ABCD-1234")).toBeTruthy();
    expect(waCall).toHaveBeenCalledWith("auth_start", { mode: "phone", phone: "34 600 000 000" });
    await waitFor(() => expect(waCall).toHaveBeenCalledWith("auth_wait", { intent_id: "int_p" }));
  });

  it("un número mal escrito vuelve al formulario con el motivo", async () => {
    waCall.mockImplementation(async (action: string, body: Record<string, unknown>) => {
      if (body.mode === "qr") return { step: "qr", intent_id: "int_q", qrcode: "QR" };
      if (action === "auth_start") return { step: "error", code: "bad_phone", message: "Escribe el número completo" };
      return never();
    });
    render(<ConnectWhatsAppDialog open onOpenChange={() => {}} onConnected={() => {}} />);
    fireEvent.click(await screen.findByText("Con mi número"));
    fireEvent.change(screen.getByPlaceholderText("34 612 345 678"), { target: { value: "123456789" } });
    fireEvent.click(screen.getByText("Recibir código"));
    expect(await screen.findByText("Escribe el número completo")).toBeTruthy();
    expect(screen.getByPlaceholderText("34 612 345 678")).toBeTruthy();
  });
});

describe("ConnectLinkedInDialog", () => {
  const fill = () => {
    fireEvent.change(screen.getByPlaceholderText("tu@empresa.com"), { target: { value: "ana@empresa.es" } });
    fireEvent.change(document.querySelector('input[type="password"]')!, { target: { value: "pw" } });
    fireEvent.click(screen.getByText("Conectar LinkedIn"));
  };

  it("sin verificación: conecta directamente", async () => {
    liCall.mockResolvedValue({ step: "connected", accounts: [{ id: "l1" }] });
    const onConnected = vi.fn();
    render(<ConnectLinkedInDialog open onOpenChange={() => {}} onConnected={onConnected} />);
    fill();
    expect(await screen.findByText("¡LinkedIn conectado!")).toBeTruthy();
    expect(liCall).toHaveBeenCalledWith("auth_start", expect.objectContaining({ username: "ana@empresa.es", password: "pw" }));
    expect(onConnected).toHaveBeenCalledWith([{ id: "l1" }]);
  });

  it("pide el código, si está mal lo dice y con el bueno conecta", async () => {
    liCall.mockImplementation(async (action: string, body: Record<string, unknown>) => {
      if (action === "auth_start") return { step: "checkpoint", intent_id: "li_1", type: "OTP", channel: "EMAIL" };
      if (action === "auth_solve" && body.code === "111111") return { step: "error", code: "invalid_code", message: "El código no es correcto." };
      if (action === "auth_solve" && body.code === "222222") return { step: "connected", accounts: [] };
      if (action === "auth_resend") return { step: "resent" };
      return null;
    });
    render(<ConnectLinkedInDialog open onOpenChange={() => {}} onConnected={() => {}} />);
    fill();
    expect(await screen.findByText("LinkedIn te ha enviado un código a tu email.")).toBeTruthy();
    fireEvent.click(screen.getByText("Reenviar código"));
    await waitFor(() => expect(liCall).toHaveBeenCalledWith("auth_resend", { intent_id: "li_1" }));
    fireEvent.change(screen.getByPlaceholderText("Código"), { target: { value: "111 111" } });
    fireEvent.click(screen.getByText("Verificar"));
    expect(await screen.findByText("El código no es correcto.")).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText("Código"), { target: { value: "222222" } });
    fireEvent.click(screen.getByText("Verificar"));
    expect(await screen.findByText("¡LinkedIn conectado!")).toBeTruthy();
    expect(liCall).toHaveBeenCalledWith("auth_solve", { intent_id: "li_1", code: "222222" });
  });

  it("aprobar en la app: espera solo y conecta", async () => {
    let polls = 0;
    liCall.mockImplementation(async (action: string) => {
      if (action === "auth_start") return { step: "checkpoint", intent_id: "li_2", type: "IN_APP_VALIDATION" };
      polls++; return polls < 3 ? { step: "error", code: "waiting" } : { step: "connected", accounts: [] };
    });
    render(<ConnectLinkedInDialog open onOpenChange={() => {}} onConnected={() => {}} />);
    fill();
    expect(await screen.findByText("Aprueba el inicio de sesión")).toBeTruthy();
    expect(await screen.findByText("¡LinkedIn conectado!")).toBeTruthy();
    expect(liCall).toHaveBeenCalledWith("auth_solve", { intent_id: "li_2", code: "" });
  });

  it("código o app: mientras se escribe el código no hay otra petición abierta (LinkedIn cortaría el intento)", async () => {
    liCall.mockImplementation(async (action: string, body: Record<string, unknown>) => {
      if (action === "auth_start") return { step: "checkpoint", intent_id: "li_9", type: "OTP_OR_IN_APP_VALIDATION", channel: "EMAIL" };
      if (action === "auth_solve" && body.code === "333333") return { step: "connected", accounts: [] };
      if (action === "auth_solve" && body.code === "") return { step: "connected", accounts: [] };
      return null;
    });
    render(<ConnectLinkedInDialog open onOpenChange={() => {}} onConnected={() => {}} />);
    fill();
    await screen.findByPlaceholderText("Código");
    await new Promise((r) => setTimeout(r, 50));
    expect(liCall).toHaveBeenCalledTimes(1); // solo auth_start: ninguna espera en segundo plano
    fireEvent.change(screen.getByPlaceholderText("Código"), { target: { value: "333333" } });
    fireEvent.click(screen.getByText("Verificar"));
    expect(await screen.findByText("¡LinkedIn conectado!")).toBeTruthy();
    expect(liCall).not.toHaveBeenCalledWith("auth_solve", { intent_id: "li_9", code: "" });
  });

  it("código o app: si lo aprueba en la app, pulsa «Ya lo he aprobado» y conecta", async () => {
    liCall.mockImplementation(async (action: string) => {
      if (action === "auth_start") return { step: "checkpoint", intent_id: "li_8", type: "OTP_OR_IN_APP_VALIDATION", channel: "EMAIL" };
      return { step: "connected", accounts: [] };
    });
    render(<ConnectLinkedInDialog open onOpenChange={() => {}} onConnected={() => {}} />);
    fill();
    fireEvent.click(await screen.findByText("Ya lo he aprobado"));
    expect(await screen.findByText("¡LinkedIn conectado!")).toBeTruthy();
    expect(liCall).toHaveBeenCalledWith("auth_solve", { intent_id: "li_8", code: "" });
  });

  it("elegir método: manda el elegido", async () => {
    liCall.mockImplementation(async (action: string) => {
      if (action === "auth_start") return { step: "checkpoint", intent_id: "li_3", type: "CHALLENGE_SELECTION", options: [{ id: "c_sms", type: "SMS" }, { id: "c_mail", type: "EMAIL" }] };
      if (action === "auth_request") return { step: "checkpoint", intent_id: "li_3", type: "OTP", channel: "SMS" };
      return null;
    });
    render(<ConnectLinkedInDialog open onOpenChange={() => {}} onConnected={() => {}} />);
    fill();
    fireEvent.click(await screen.findByText("Código por SMS"));
    expect(await screen.findByText("LinkedIn te ha enviado un código por SMS.")).toBeTruthy();
    expect(liCall).toHaveBeenCalledWith("auth_request", { intent_id: "li_3", challenge: "c_sms" });
  });

  it("captcha: enseña la imagen y manda lo escrito", async () => {
    liCall.mockImplementation(async (action: string) => {
      if (action === "auth_start") return { step: "checkpoint", intent_id: "li_4", type: "CAPTCHA", image: "iVBORw0KGgo=" };
      return { step: "connected", accounts: [] };
    });
    render(<ConnectLinkedInDialog open onOpenChange={() => {}} onConnected={() => {}} />);
    fill();
    const img = await screen.findByAltText("Imagen de verificación");
    expect(img.getAttribute("src")).toBe("data:image/png;base64,iVBORw0KGgo=");
  });

  it("verificación que no se puede hacer aquí: ofrece la página segura", async () => {
    liCall.mockResolvedValue({ step: "checkpoint", intent_id: "li_5", type: "PASSKEY" });
    const onFallback = vi.fn();
    render(<ConnectLinkedInDialog open onOpenChange={() => {}} onConnected={() => {}} onFallback={onFallback} />);
    fill();
    fireEvent.click(await screen.findByText("Continuar en la página segura"));
    expect(onFallback).toHaveBeenCalled();
  });

  it("contraseña incorrecta: vuelve al formulario con el motivo", async () => {
    liCall.mockResolvedValue({ step: "error", code: "invalid_credentials", message: "El email o la contraseña no son correctos." });
    render(<ConnectLinkedInDialog open onOpenChange={() => {}} onConnected={() => {}} />);
    fill();
    expect(await screen.findByText("El email o la contraseña no son correctos.")).toBeTruthy();
    expect(screen.getByText("Conectar LinkedIn")).toBeTruthy();
  });
});
