import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import CampaignDetail from "@/components/campaigns/CampaignDetail";

/* La barra de una campaña con el diseño de Funnyleads (18-12-2026): ruta «Campañas › nombre · estado»,
   pestañas Analítica · Leads · Secuencia · Calendario · Opciones, «Guardar», «Lanzar campaña» (que en un
   borrador pide antes las 3 condiciones de «Antes de lanzar») y el menú ⋯ que manda órdenes al editor. */

const seqProps: any[] = [];
vi.mock("@/components/campaigns/CampaignSequences", () => ({ default: (p: any) => { seqProps.push(p); return <div>EDITOR</div>; } }));
vi.mock("@/components/campaigns/CampaignAnalytics", () => ({ default: () => <div>RESUMEN</div> }));
vi.mock("@/components/campaigns/CampaignSentLog", () => ({ default: () => <div>ENVIADOS</div> }));
vi.mock("@/components/campaigns/CampaignLeads", () => ({ default: () => <div>LEADS</div> }));
vi.mock("@/components/campaigns/CampaignCRM", () => ({ default: () => <div>CRM</div> }));
// Opciones (con «Antes de lanzar»): un botón que acepta las 3 condiciones y la señal de «Guardar».
const optProps: any[] = [];
vi.mock("@/components/campaigns/CampaignOptions", () => ({
  default: (p: any) => { optProps.push(p); return <div>OPCIONES<button onClick={() => p.onTermsChange([true, true, true])}>ACEPTAR</button></div>; },
}));
vi.mock("@/components/campaigns/CampaignUnsubscribes", () => ({ default: () => <div>BAJAS</div> }));
vi.mock("@/integrations/supabase/client", () => {
  const q: any = { select: () => q, eq: () => q, update: () => q, single: () => Promise.resolve({ data: { crm_enabled: false }, error: null }) };
  // La ficha pide la gráfica diaria (campaign_daily_sends) UNA vez al abrir Analítica.
  return { supabase: { from: () => q, rpc: () => Promise.resolve({ data: [], error: null }) } };
});
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
// Quién mira la campaña: la pestaña «Programación» solo la ven hello@ y support@.
const who = vi.hoisted(() => ({ email: "cliente@empresa.com" }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1", email: who.email } }) }));
vi.mock("@/components/campaigns/CampaignProgramacion", () => ({ default: () => <div>PROGRAMACION</div> }));

const renderDetail = (status = "draft", onToggleStatus = vi.fn()) =>
  render(<CampaignDetail campaign={{ id: "c1", name: "Mi campaña", status }} nameSlot={<h1>Mi campaña</h1>} onBack={vi.fn()} onToggleStatus={onToggleStatus} />);

describe("barra de la campaña", () => {
  beforeEach(() => { localStorage.clear(); seqProps.length = 0; optProps.length = 0; });

  it("abre en la Secuencia con las pestañas del diseño", async () => {
    renderDetail("draft");
    expect(await screen.findByText("EDITOR")).toBeInTheDocument();
    for (const t of ["Analítica", "Leads", "Secuencia", "Opciones"]) expect(screen.getByRole("button", { name: t })).toBeInTheDocument();
    expect(screen.getByText("Borrador")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Guardar" })).toBeInTheDocument();
  });

  it("un borrador no se lanza sin aceptar «Antes de lanzar»; aceptadas, sí", async () => {
    const onToggle = vi.fn();
    renderDetail("draft", onToggle);
    fireEvent.click(screen.getByRole("button", { name: /Lanzar campaña/ }));
    expect(onToggle).not.toHaveBeenCalled();
    expect(await screen.findByText("OPCIONES")).toBeInTheDocument();          // lleva a Opciones
    expect(screen.getByRole("alert")).toHaveTextContent(/Acepta las 3 condiciones/);
    fireEvent.click(screen.getByRole("button", { name: "ACEPTAR" }));
    fireEvent.click(screen.getByRole("button", { name: /Lanzar campaña/ }));
    expect(onToggle).toHaveBeenCalledTimes(1);
    expect(JSON.parse(localStorage.getItem("fl:launch-terms:c1") || "[]")).toEqual([true, true, true]);
  });

  it("activa se pausa y pausada se reanuda", () => {
    const onToggle = vi.fn();
    const { unmount } = renderDetail("active", onToggle);
    fireEvent.click(screen.getByRole("button", { name: /Pausar/ }));
    expect(onToggle).toHaveBeenCalledTimes(1);
    unmount();
    renderDetail("paused");
    expect(screen.getByRole("button", { name: /Reanudar/ })).toBeInTheDocument();
  });

  it("todas las secciones de antes siguen estando", async () => {
    renderDetail();
    fireEvent.click(screen.getByRole("button", { name: "Analítica" }));
    expect(await screen.findByText("RESUMEN")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Opciones" }));
    expect(await screen.findByText("OPCIONES")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Leads" }));
    expect(await screen.findByText("LEADS")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Bajas" }));
    expect(await screen.findByText("BAJAS")).toBeInTheDocument();
  });

  it("«Guardar» manda guardar al editor y a Opciones", async () => {
    renderDetail();
    await screen.findByText("EDITOR");
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(seqProps[seqProps.length - 1].command?.type).toBe("save"));
    fireEvent.click(screen.getByRole("button", { name: "Opciones" }));
    await screen.findByText("OPCIONES");
    const before = optProps[optProps.length - 1].saveSignal;
    fireEvent.click(screen.getByRole("button", { name: "Guardar" }));
    await waitFor(() => expect(optProps[optProps.length - 1].saveSignal).toBe(before + 1));
  });

  it("la pestaña Calendario (Programación) solo sale a hello@ y support@", async () => {
    who.email = "cliente@empresa.com";
    const { unmount } = renderDetail();
    expect(screen.queryByRole("button", { name: "Calendario" })).toBeNull();
    unmount();
    for (const email of ["support@onepulso.online", "hello@onepulso.blog"]) {
      who.email = email;
      const r = renderDetail();
      fireEvent.click(screen.getByRole("button", { name: "Calendario" }));
      expect(await screen.findByText("PROGRAMACION")).toBeInTheDocument();
      r.unmount();
    }
    who.email = "cliente@empresa.com";
  });
});
