import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

/* «Reservar Calendly» en el Unibox (04-12-2026): un clic reserva y deja el correo para que acepte en la respuesta. */

const db = vi.hoisted(() => ({ calls: [] as any[], updates: [] as any[], plan: null as any }));
vi.mock("@/integrations/supabase/client", () => {
  const q: any = {
    select: () => q, eq: (_c: string, v: any) => { q._eq = v; return q; },
    maybeSingle: async () => ({ data: null, error: null }),
    update: (row: any) => ({ eq: async (_c: string, id: string) => { db.updates.push({ row, id }); return { error: null }; } }),
  };
  return {
    supabase: {
      rpc: async () => ({ data: { connected: true }, error: null }),
      from: () => q,
      functions: {
        invoke: async (_fn: string, { body }: any) => {
          db.calls.push(body);
          if (body.action === "plan") return { data: db.plan, error: null };
          if (body.action === "book") return { data: { ok: true, start_time: body.start_time, moved: false, draft: "Hola Laura, acéptala…", draft_id: "log1" }, error: null };
          return { data: null, error: null };
        },
      },
    },
  };
});
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), message: vi.fn() } }));

import { CalendlyBookPanel, resetCalendlyCache } from "@/components/unibox/CalendlyBookPanel";

const basePlan = {
  event_type: { uri: "et1", name: "Llamada", duration: 30 }, timezone: "Europe/Madrid", wants_meeting: true,
  requested: { start: null, day: null }, language: "es", slot: "2026-12-09T09:00:00Z", how: "next",
  slots: ["2026-12-09T09:00:00Z", "2026-12-09T09:30:00Z"], invitee: { email: "laura@cliente.com", name: "Laura", first_name: "Laura" },
  guests: ["pepe@cliente.com"], answers: [{ question: "Objetivo", answer: "Más ventas", position: 0 }], missing: [], sender_name: "Xavi",
};
beforeEach(() => { db.calls = []; db.updates = []; db.plan = { ...basePlan }; resetCalendlyCache(); });

describe("botón Reservar Calendly", () => {
  it("un clic: propone, reserva y deja el correo en el cuadro de respuesta (no lo envía)", async () => {
    const onDraft = vi.fn();
    render(<CalendlyBookPanel messageId="m1" onDraft={onDraft} />);
    fireEvent.click(await screen.findByRole("button", { name: /Reservar Calendly/ }));
    await waitFor(() => expect(onDraft).toHaveBeenCalledWith("Hola Laura, acéptala…"));
    expect(db.calls.map((c) => c.action)).toEqual(["plan", "book"]);
    expect(db.calls[1]).toMatchObject({ message_id: "m1", start_time: "2026-12-09T09:00:00Z", guests: ["pepe@cliente.com"] });
    expect(db.updates).toEqual([]); // nada marcado como enviado: lo envía el usuario
    expect(await screen.findByText(/Reunión agendada en Calendly/)).toBeInTheDocument();
  });

  it("si falta una respuesta obligatoria, abre el panel en vez de reservar", async () => {
    db.plan = { ...basePlan, missing: ["Teléfono"] };
    const onDraft = vi.fn();
    render(<CalendlyBookPanel messageId="m1" onDraft={onDraft} />);
    fireEvent.click(await screen.findByRole("button", { name: /Reservar Calendly/ }));
    expect(await screen.findByRole("button", { name: /^Reservar$/ })).toBeDisabled();
    expect(db.calls.map((c) => c.action)).toEqual(["plan"]);
    expect(onDraft).not.toHaveBeenCalled();
  });
});
