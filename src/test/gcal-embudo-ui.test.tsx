// Embudo de ventas (09-12-2026): capas, bolas por lead, ficha, show/no-show y diseño.
import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

const fx = vi.hoisted(() => ({ calls: [] as any[], funnel: null as any }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: {
      invoke: async (_fn: string, { body }: any) => {
        fx.calls.push(body);
        if (body.action === "status") return { data: { connected: true, calendar: "yo@miempresa.test", auto_send: true, noshow_auto: true, funnel_stages: fx.funnel.stages, noshow_flow: [] }, error: null };
        if (body.action === "funnel") return { data: fx.funnel, error: null };
        if (body.action === "noshow_send") return { data: { ok: true, step: "Te reenvío el enlace" }, error: null };
        return { data: { ok: true, connected: true }, error: null };
      },
    },
  },
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1", email: "hello@onepulso.blog" } }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { EmbudoPanel, funnelLayers, funnelStats, type FunnelLead } from "@/components/seguimiento/EmbudoPanel";

const H = 3_600_000;
const iso = (h: number) => new Date(Date.now() + h * H).toISOString();
const lead = (email: string, name: string, place: string, reached: number, over: Partial<FunnelLead> = {}): FunnelLead => ({
  email, name, place, rebooked: false, reached, manual_stage: null, note: null, mails: 1, last_mail_at: null,
  agenda: "https://calendly.com/reschedulings/abc", agenda_source: "Calendly", agenda_from_event: true, noshow_sent: 0, noshow_next: null,
  current: { id: `m-${email}`, summary: "Demo", start_at: iso(place === "invited" || place === "accepted" ? 24 : -3), end_at: null, partstat: "ACCEPTED", outcome: place === "no_show" ? "no_show" : place === "show" ? "show" : null, meeting_url: null, last_error: null },
  meetings: [{ id: `m-${email}`, summary: "Demo", start_at: iso(-3), partstat: "ACCEPTED", event_status: "confirmed", outcome: null }],
  ...over,
});
const STAGES = [{ id: "propuesta", name: "Propuesta" }, { id: "cliente", name: "Cliente" }];

beforeEach(() => {
  fx.calls = [];
  fx.funnel = {
    noshow_mails: [{ id: 7, meeting_id: "m-e", to_email: "eva@cliente.test", name: "Eva Mora", step_name: "Te reenvío el enlace", subject: "¿Buscamos otro hueco, Eva?",
      body: "Hola Eva,\n\nHe visto que al final no hemos podido reunirnos hoy.", ok: true, error: null, manual: false, created_at: new Date(Date.now() - 3 * H).toISOString() }],
    mail_kinds: { ask: 12, flow: 4, thanks: 6, noshow: 1 },
    stages: STAGES, noshow_auto: true, auto_send: true, rebook_url: null, calendly_url: null, timezone: "Europe/Madrid",
    leads: [
      lead("ana@cliente.test", "Ana López", "invited", 0),
      lead("bea@cliente.test", "Bea Ruiz", "accepted", 1),
      lead("carlos@cliente.test", "Carlos Gil", "meeting", 2),
      lead("dani@cliente.test", "Dani Sanz", "show", 3, { meetings: [{ id: "m-d", summary: "Demo", start_at: iso(-30), partstat: "ACCEPTED", event_status: "confirmed", outcome: "show" }] }),
      lead("eva@cliente.test", "Eva Mora", "no_show", 2, { meetings: [{ id: "m-e", summary: "Demo", start_at: iso(-30), partstat: "ACCEPTED", event_status: "confirmed", outcome: "no_show" }] }),
      lead("fran@cliente.test", "Fran Paz", "cliente", 5, { manual_stage: "cliente" }),
    ],
  };
});

describe("embudo", () => {
  it("cuenta quién llega a cada capa y la conversión", () => {
    const L = funnelLayers(fx.funnel.leads, STAGES);
    expect(L.map((l) => l.name)).toEqual(["Agendada", "Aceptó", "Reunión", "Show", "Propuesta", "Cliente"]);
    expect(L.map((l) => l.reached)).toEqual([6, 5, 4, 2, 1, 1]);
    expect(L[3].rate).toBe(50);
  });

  it("bolas por lead; clic abre su ficha y se marca no-show", async () => {
    render(<MemoryRouter><EmbudoPanel /></MemoryRouter>);
    expect(await screen.findByText("Embudo de ventas")).toBeTruthy();
    expect(screen.getByText(/1 reunión por marcar/)).toBeTruthy();
    expect(screen.getAllByText("50 %").length).toBeGreaterThan(0);   // show rate: 1 show, 1 no-show
    fireEvent.click(screen.getAllByRole("button", { name: "Carlos Gil" })[0]);
    // Rediseño 18-12-2026: la ficha corta sale en la columna derecha, como en el diseño.
    const card = await screen.findByRole("region", { name: /Ficha de Carlos Gil/ });
    expect(within(card).getByText(/Ahora en «Reunión»/)).toBeTruthy();
    expect(within(card).getByText("¿Se presentó a la reunión?")).toBeTruthy();
    fireEvent.click(within(card).getByRole("button", { name: /No-show/ }));
    await waitFor(() => expect(fx.calls.find((c) => c.action === "outcome")).toMatchObject({ id: "m-carlos@cliente.test", outcome: "no_show" }));
  });

  it("no-show: enseña de qué calendario viene el enlace y deja reenviarlo a mano", async () => {
    render(<MemoryRouter><EmbudoPanel /></MemoryRouter>);
    await screen.findByText("Embudo de ventas");
    fireEvent.click(screen.getAllByRole("button", { name: "Eva Mora" })[0]);
    const card = await screen.findByRole("region", { name: /Ficha de Eva Mora/ });
    expect(within(card).getByText(/Calendly, del calendario de donde vino/)).toBeTruthy();
    fireEvent.click(within(card).getByRole("button", { name: /Reenviar el enlace ahora/ }));
    await waitFor(() => expect(fx.calls.find((c) => c.action === "noshow_send")).toMatchObject({ id: "m-eva@cliente.test" }));
  });

  it("la ficha completa (notas, reuniones) sigue a un clic: «Ver ficha»", async () => {
    render(<MemoryRouter><EmbudoPanel /></MemoryRouter>);
    await screen.findByText("Embudo de ventas");
    fireEvent.click(screen.getAllByRole("button", { name: "Fran Paz" })[0]);
    const card = await screen.findByRole("region", { name: /Ficha de Fran Paz/ });
    expect(within(card).getByText(/Ahora en «Cliente»/)).toBeTruthy();
    fireEvent.click(within(card).getByRole("button", { name: /Volver a «Propuesta»/ }));
    await waitFor(() => expect(fx.calls.find((c) => c.action === "lead_stage")).toMatchObject({ email: "fran@cliente.test", stage: "propuesta" }));
    fireEvent.click(within(card).getByRole("button", { name: /Ver ficha/ }));
    const sheet = await screen.findByRole("dialog");
    expect(within(sheet).getByText("fran@cliente.test")).toBeTruthy();
    expect(within(sheet).getByLabelText("Notas del lead")).toBeTruthy();
  });

  it("show rápido desde «por marcar» y diseño de capas", async () => {
    render(<MemoryRouter><EmbudoPanel /></MemoryRouter>);
    await screen.findByText("Embudo de ventas");
    fireEvent.click(screen.getByRole("button", { name: /^Show$/ }));
    await waitFor(() => expect(fx.calls.find((c) => c.action === "outcome")).toMatchObject({ outcome: "show" }));
    fireEvent.click(screen.getByRole("button", { name: /Diseñar embudo/ }));
    fireEvent.click(screen.getByRole("button", { name: /Añadir etapa/ }));
    fireEvent.click(screen.getByRole("button", { name: /Guardar capas/ }));
    await waitFor(() => expect(fx.calls.find((c) => c.action === "settings" && c.funnel_stages)?.funnel_stages).toHaveLength(3));
  });

  it("estadísticas: aceptan, no responden, rechazan, show, no-show y recuperados", () => {
    const st = funnelStats(fx.funnel.leads);
    expect(st.meetings).toBe(6);
    expect(st.accepted).toBe(6);
    expect(st.show).toBe(1);
    expect(st.noShow).toBe(1);
    expect(st.showRate).toBe(50);
    expect(st.noShowLeads).toBe(1);
  });

  it("no-show: total, correos enviados y el mensaje al hacer clic; estadísticas abajo", async () => {
    render(<MemoryRouter><EmbudoPanel /></MemoryRouter>);
    await screen.findByText("Embudo de ventas");
    expect(screen.getByText(/1 reunión sin presentarse/)).toBeTruthy();
    expect(screen.getByText(/Correos enviados · 1/)).toBeTruthy();
    fireEvent.click(screen.getByText(/Te reenvío el enlace · ¿Buscamos otro hueco, Eva\?/));
    const dlg = await screen.findByRole("dialog");
    expect(within(dlg).getByText(/He visto que al final no hemos podido reunirnos hoy/)).toBeTruthy();
    expect(within(dlg).getByText(/eva@cliente.test/)).toBeTruthy();
    fireEvent.keyDown(dlg, { key: "Escape" });
    expect(screen.getByText("Estadísticas")).toBeTruthy();
    expect(screen.getByText("¿Aceptan la invitación?")).toBeTruthy();
    expect(screen.getByText("¿Se presentan?")).toBeTruthy();
    expect(screen.getByText("Pedir que acepte")).toBeTruthy();
    expect(screen.getByText("No-show (volver a agendar)")).toBeTruthy();
  });
});
