// Flujos guardados, "Desde cero" y los botones de "Añadir paso" con logo (02-12-2026).
import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";

vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));

import { cleanSteps, SAVED_PREFIX, savedToTemplate } from "@/lib/saved-flows";
import { FlowTemplatePicker } from "@/components/linkedin/FlowTemplatePicker";
import { SequenceEditor } from "@/components/linkedin/SequenceEditor";
import type { LiStep } from "@/lib/linkedin";

const step = (kind: LiStep["kind"], extra: Partial<LiStep> = {}): LiStep => ({ step_order: 0, kind, delay_days: 0, body: "Hola", subject: "", ...extra });

describe("flujos guardados", () => {
  it("se guardan sin ids de la campaña, con orden y esperas limpias", () => {
    const r = cleanSteps([{ ...step("whatsapp"), id: "x1", step_order: 7 } as LiStep, step("email", { delay_days: 99 as never, subject: "Asunto" })]);
    expect(r).toEqual([
      { step_order: 0, kind: "whatsapp", delay_days: 0, body: "Hola", subject: "" },
      { step_order: 1, kind: "email", delay_days: 60, body: "Hola", subject: "Asunto" },
    ]);
  });

  it("salen como tarjeta «Guardado» con su papelera, y «Desde cero» sin pasos dice que se eligen dentro", () => {
    const onRemove = vi.fn(); const onChange = vi.fn();
    const saved = savedToTemplate({ id: "f1", name: "Mi flujo de ferias", steps: [step("whatsapp"), step("email")], created_at: "" });
    render(<FlowTemplatePicker value="" onChange={onChange} onRemove={onRemove} wide={[]}
      templates={[saved, { id: "desde-cero", name: "Desde cero", description: "", steps: [] }]} />);
    expect(screen.getByText("Mi flujo de ferias")).toBeTruthy();
    expect(screen.getByText("Guardado")).toBeTruthy();
    expect(screen.getByText("Tú eliges los pasos dentro de la campaña")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Borrar el flujo Mi flujo de ferias"));
    expect(onRemove).toHaveBeenCalledWith(SAVED_PREFIX + "f1");
    expect(onChange).not.toHaveBeenCalled(); // borrar no lo selecciona
    fireEvent.click(screen.getByText("Desde cero"));
    expect(onChange).toHaveBeenCalledWith("desde-cero");
  });
});

describe("Añadir paso con logos", () => {
  it("LinkedIn ofrece sus pasos y correo, pero ya no WhatsApp (quitado el 05-12-2026)", () => {
    const { unmount } = render(<SequenceEditor steps={[]} onChange={() => {}} locked={false} />);
    expect(screen.getByText("Añadir el primer paso")).toBeTruthy();
    expect(screen.queryByLabelText("Añadir WhatsApp")).toBeNull();
    expect(screen.getByLabelText("Añadir Correo")).toBeTruthy();
    unmount();
    const onChange = vi.fn();
    render(<SequenceEditor steps={[step("invite")]} onChange={onChange} locked={false} />);
    expect(screen.getByText("Añadir seguimiento")).toBeTruthy();
    expect((screen.getByLabelText("Añadir LinkedIn · Invitación") as HTMLButtonElement).disabled).toBe(true); // ya hay una
    fireEvent.click(screen.getByLabelText("Añadir LinkedIn · Mensaje"));
    expect(onChange.mock.calls[0][0].map((s: LiStep) => s.kind)).toEqual(["invite", "message"]);
  });
});

describe("flujo guardado con WhatsApp (quitado el 05-12-2026)", () => {
  it("se usa sin el paso de WhatsApp y con el orden rehecho", () => {
    const t = savedToTemplate({ id: "f1", name: "Mío", channel: "linkedin", steps: [step("invite"), { ...step("whatsapp"), step_order: 1 }, { ...step("email"), step_order: 2 }] } as any);
    expect(t.steps.map((s) => [s.kind, s.step_order])).toEqual([["invite", 0], ["email", 1]]);
  });
});
