// "Desde cero" en la nueva campaña de WhatsApp (02-12-2026).
import { describe, expect, it } from "vitest";
import { useState } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { isLinkedInKind, newScratchStep, SCRATCH_MAX_STEPS, ScratchFlowBuilder, scratchStart } from "@/components/whatsapp/ScratchFlowBuilder";
import { sequenceProblem, type LiStep } from "@/lib/linkedin";
import { waSequenceProblem } from "@/lib/whatsapp";

function Harness({ onSteps }: { onSteps: (s: LiStep[]) => void }) {
  const [steps, setSteps] = useState<LiStep[]>(scratchStart);
  onSteps(steps);
  return <ScratchFlowBuilder steps={steps} onChange={setSteps} />;
}

describe("Desde cero", () => {
  it("empieza con un WhatsApp con texto y sin espera, y vale para lanzar", () => {
    const s = scratchStart();
    expect(s).toHaveLength(1);
    expect(s[0]).toMatchObject({ kind: "whatsapp", delay_days: 0 });
    expect(s[0].body.length).toBeGreaterThan(10);
    expect(waSequenceProblem(s as never)).toBeNull();
  });

  it("los seguimientos traen texto: el primer correo con asunto y el segundo en el mismo hilo", () => {
    let s = scratchStart();
    s = [...s, newScratchStep(s, "email")];
    s = [...s, newScratchStep(s, "email")];
    s = [...s, newScratchStep(s, "whatsapp")];
    expect(s[1].subject).not.toBe("");
    expect(s[2].subject).toBe("");
    expect(s[3].body).not.toBe(s[0].body);
    expect(waSequenceProblem(s as never)).toBeNull();
  });

  it("con LinkedIn el flujo sigue siendo válido para el motor de LinkedIn", () => {
    let s = scratchStart();
    s = [...s, newScratchStep(s, "invite")];
    s = [...s, newScratchStep(s, "message")];
    s = [...s, newScratchStep(s, "email")];
    expect(s.some((x) => isLinkedInKind(x.kind))).toBe(true);
    expect(sequenceProblem(s)).toBeNull();
  });

  it("en pantalla: añadir WhatsApp, correo y LinkedIn; LinkedIn empieza por invitación y luego mensaje", () => {
    let steps: LiStep[] = [];
    render(<Harness onSteps={(s) => { steps = s; }} />);
    fireEvent.click(screen.getByRole("button", { name: "Añadir Correo" }));
    fireEvent.click(screen.getByRole("button", { name: "Añadir LinkedIn" }));
    fireEvent.click(screen.getByRole("button", { name: "Añadir LinkedIn" }));
    fireEvent.click(screen.getByRole("button", { name: "Añadir WhatsApp" }));
    expect(steps.map((s) => s.kind)).toEqual(["whatsapp", "email", "invite", "message", "whatsapp"]);
    expect(steps.map((s) => s.step_order)).toEqual([0, 1, 2, 3, 4]);
    // Cambiar la acción de LinkedIn y quitar un paso.
    fireEvent.click(screen.getAllByRole("radio", { name: /Visitar perfil/ })[1]);
    expect(steps[3].kind).toBe("visit");
    fireEvent.click(screen.getByRole("button", { name: "Quitar paso 2" }));
    expect(steps.map((s) => s.kind)).toEqual(["whatsapp", "invite", "visit", "whatsapp"]);
    expect(screen.queryByRole("button", { name: "Quitar paso 1" })).toBeNull();
  });

  it("cambia la espera y no deja pasar de 8 pasos", () => {
    let steps: LiStep[] = [];
    render(<Harness onSteps={(s) => { steps = s; }} />);
    for (let i = 0; i < 12; i++) fireEvent.click(screen.getByRole("button", { name: "Añadir WhatsApp" }));
    expect(steps).toHaveLength(SCRATCH_MAX_STEPS);
    fireEvent.change(screen.getByLabelText("Días de espera antes del paso 2"), { target: { value: "99" } });
    expect(steps[1].delay_days).toBe(60);
  });
});
