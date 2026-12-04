import { describe, expect, it, vi, beforeEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

/* Pestaña «Programación» (04-12-2026): previsión, lotes de leads y cambios de copy, con datos simulados. */

const db = vi.hoisted(() => ({
  items: [] as any[],
  inserted: [] as any[],
  rpcs: [] as { fn: string; args: any }[],
}));

vi.mock("@/integrations/supabase/client", () => {
  const table = (name: string) => {
    const q: any = {
      _rows: name === "campaign_schedule_items" ? db.items
        : name === "campaign_steps" ? [{ id: "s1", step_order: 1, subject: "Hola", body: "Cuerpo 1", delay_days: 0 }, { id: "s2", step_order: 2, subject: "", body: "Cuerpo 2", delay_days: 3 }]
        : [],
      select: () => q, eq: () => q, order: () => q, limit: () => q,
      insert: (row: any) => { db.inserted.push({ table: name, row }); return { select: () => ({ single: async () => ({ data: { id: "new1" }, error: null }) }), then: (r: any) => r({ error: null }) }; },
      update: () => ({ eq: async () => ({ error: null }) }),
      delete: () => ({ eq: async () => ({ error: null }) }),
      then: (r: any) => r({ data: q._rows, error: null }),
    };
    return q;
  };
  return {
    supabase: {
      from: table,
      rpc: async (fn: string, args: any) => {
        db.rpcs.push({ fn, args });
        if (fn === "campaign_forecast_inputs") return { data: {
          campaign: { status: "active", daily_limit: 0, send_days: ["mon", "tue", "wed", "thu", "fri"], timezone: "Europe/Madrid", mix_mode: "off", new_lead_pct: 35 },
          counts: { total: 1000, pending: 600, in_progress: 300 },
          steps: [0, 3],
          followups: [],
          accounts: [{ id: "a1", status: "connected", daily_limit: 50, share: 1 }, { id: "a2", status: "connected", daily_limit: 50, share: 1 }],
        }, error: null };
        if (fn === "my_account_sending_days") return { data: [], error: null };
        if (fn === "apply_my_schedule_item") return { data: { added: 120 }, error: null };
        return { data: null, error: null };
      },
    },
  };
});
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), message: vi.fn() } }));

import CampaignProgramacion from "@/components/campaigns/CampaignProgramacion";

beforeEach(() => { db.items = []; db.inserted = []; db.rpcs = []; });

describe("pestaña Programación", () => {
  it("rueda con el % de hoy que sube al avanzar los días; capacidad, objetivo y fin de leads", async () => {
    render(<CampaignProgramacion campaignId="c1" />);
    expect(await screen.findByText("Previsión de envío")).toBeInTheDocument();
    expect(screen.getByRole("img", { name: /^40 % contactado/ })).toBeInTheDocument();   // 400 de 1.000
    expect(screen.getByText("Capacidad al día").parentElement!.textContent).toContain("100"); // 2 buzones × 50
    expect(screen.getByRole("button", { name: /Llega al 80 %/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Sin leads nuevos/ })).toBeInTheDocument();
    // avanzar días con el deslizador: la rueda sube
    const slider = screen.getByRole("slider", { name: "Día de la previsión" });
    fireEvent.change(slider, { target: { value: "10" } });
    const label = screen.getByRole("img").getAttribute("aria-label")!;
    expect(parseInt(label)).toBeGreaterThan(40);
    // saltar al día en que llega al objetivo
    fireEvent.click(screen.getByRole("button", { name: /Llega al 80 %/ }));
    expect(parseInt(screen.getByRole("img").getAttribute("aria-label")!)).toBeGreaterThanOrEqual(80);
    // cambiar el objetivo
    fireEvent.click(screen.getByRole("button", { name: "90 %" }));
    expect(screen.getByRole("button", { name: /Llega al 90 %/ })).toBeInTheDocument();
  });

  it("lista lo programado y deja aplicarlo ya", async () => {
    db.items = [
      { id: "i1", kind: "leads", trigger: "progress", run_at: null, at_pct: 80, label: "Lote diciembre", payload: {}, lead_count: 120, status: "scheduled", result: null, error: null, created_at: "2026-12-04T10:00:00Z", applied_at: null },
      { id: "i2", kind: "copy", trigger: "date", run_at: "2026-12-10T08:00:00Z", at_pct: null, label: null, payload: { action: "edit", step_id: "s2", subject: "Nuevo seguimiento", body: "x" }, lead_count: 0, status: "scheduled", result: null, error: null, created_at: "2026-12-04T10:00:00Z", applied_at: null },
    ];
    vi.spyOn(window, "confirm").mockReturnValue(true);
    render(<CampaignProgramacion campaignId="c1" />);
    expect(await screen.findByText("Lote diciembre")).toBeInTheDocument();
    expect(screen.getByText(/Cambiar paso 2: «Nuevo seguimiento»/)).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: /Aplicar ya/ })[0]);
    await waitFor(() => expect(db.rpcs.some((r) => r.fn === "apply_my_schedule_item" && r.args.p_item === "i1")).toBe(true));
  });

  it("programa dos follow-ups a la vez para una fecha", async () => {
    render(<CampaignProgramacion campaignId="c1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Programar follow-ups/ }));
    fireEvent.change(screen.getByLabelText("Mensaje"), { target: { value: "Hola {{first_name}}, ¿lo vemos?" } });
    fireEvent.click(screen.getByRole("button", { name: /Añadir otro follow-up/ }));
    fireEvent.change(screen.getAllByLabelText("Mensaje")[1], { target: { value: "Último toque" } });
    fireEvent.change(screen.getAllByLabelText("Espera")[1], { target: { value: "5" } });
    // un tercero desactivado con el interruptor no se guarda
    fireEvent.click(screen.getByRole("button", { name: /Añadir otro follow-up/ }));
    fireEvent.click(screen.getByRole("switch", { name: "Incluir follow-up 3" }));
    // la barra mete negrita en el cursor del mensaje
    const m1 = screen.getAllByLabelText("Mensaje")[0] as HTMLTextAreaElement;
    m1.setSelectionRange(0, 4);
    fireEvent.click(within(screen.getAllByRole("toolbar")[0]).getByRole("button", { name: "Negrita" }));
    expect(m1.value).toBe("<b>Hola</b> {{first_name}}, ¿lo vemos?");
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: /^Programar follow-ups$/ }));
    await waitFor(() => expect(db.inserted.length).toBe(1));
    expect(db.inserted[0].row.payload.steps).toHaveLength(2);
    expect(db.inserted[0].row).toMatchObject({
      campaign_id: "c1", kind: "copy", trigger: "date", status: "scheduled",
      payload: { action: "add", steps: [{ body: "<b>Hola</b> {{first_name}}, ¿lo vemos?", delay_days: 3 }, { body: "Último toque", delay_days: 5 }] },
    });
    expect(new Date(db.inserted[0].row.run_at).getTime()).toBeGreaterThan(Date.now());
  });

  it("cambiar un mensaje: se elige el paso y se carga su texto", async () => {
    render(<CampaignProgramacion campaignId="c1" />);
    fireEvent.click(await screen.findByRole("button", { name: /Cambiar un mensaje/ }));
    expect(screen.getByRole("heading", { name: "Cambiar un mensaje" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /^Programar cambio$/ }));
    expect(db.inserted.length).toBe(0); // sin paso elegido no se programa nada
  });
});
