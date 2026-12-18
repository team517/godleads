import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { AgentsList } from "@/components/agents/AgentsList";
import { AgentDetail } from "@/components/agents/AgentDetail";
import { agentesFunnyleads, tarjetasAsistente, tarjetasRespuesta } from "@/lib/agents-view";

/* Agentes IA con el diseño del 18-12-2026: la lista enseña los agentes reales y lleva a lo real. */

vi.mock("@/components/reply-agent/ReplyAgentLog", () => ({ ReplyAgentLog: ({ ruleId }: { ruleId?: string }) => <div>registro {ruleId}</div> }));

const ahora = new Date(2026, 11, 18, 12, 0);
const cards = [
  ...tarjetasRespuesta([{ id: "r1", name: "Respuestas Nexora", is_active: true, reply_mode: "draft", category_mode: "all" }],
    [{ rule_id: "r1", status: "sent", created_at: new Date(2026, 11, 18, 9).toISOString() }], ahora, { r1: 4 }),
  ...tarjetasAsistente([{ id: "p1", name: "Asistente Kubbo", tags: ["ventas"] }], { ventas: 2 }),
];
const access = { canFind: false, canLeads: true, canDeliver: true, canLinkedIn: false, canFollow: false, canMeet: true };

function list(over: Partial<Parameters<typeof AgentsList>[0]> = {}) {
  const props = {
    cards, loading: false, stats: { sent30: 7, pending: 4 }, builtins: agentesFunnyleads(access),
    onOpen: vi.fn(), onEdit: vi.fn(), onToggle: vi.fn(), onDelete: vi.fn(), onCreate: vi.fn(), onOpenLog: vi.fn(), onBuiltin: vi.fn(), ...over,
  };
  render(<AgentsList {...props} />);
  return props;
}

describe("Agentes IA · lista", () => {
  it("cabecera y cifras reales del bloque «Nuevo»", () => {
    list();
    expect(screen.getByRole("heading", { name: "Agentes IA" })).toBeInTheDocument();
    expect(screen.getByText("Agentes que responden, buscan y agendan por ti")).toBeInTheDocument();
    expect(screen.getByText("7")).toBeInTheDocument();
    expect(screen.getByText("por revisar")).toBeInTheDocument();
  });

  it("cada agente es una tarjeta que se abre; crear lleva al asistente de creación", () => {
    const p = list();
    fireEvent.click(screen.getByRole("button", { name: "Abrir Respuestas Nexora" }));
    expect(p.onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: "r1" }));
    expect(screen.getByText("Asistente del Unibox")).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: /Crear agente/ })[0]);
    expect(p.onCreate).toHaveBeenCalled();
  });

  it("buscar filtra las tarjetas", () => {
    list();
    fireEvent.change(screen.getByLabelText("Buscar agentes"), { target: { value: "kubbo" } });
    expect(screen.queryByText("Respuestas Nexora")).not.toBeInTheDocument();
    expect(screen.getByText("Asistente Kubbo")).toBeInTheDocument();
  });

  it("los agentes de Funnyleads llevan a su pantalla; el web sale «Próximamente» y no hace nada", () => {
    const p = list();
    expect(screen.queryByText("Agente de LinkedIn")).not.toBeInTheDocument();
    expect(screen.queryByText("Agente de seguimiento")).not.toBeInTheDocument();
    fireEvent.click(screen.getByText("Agente de entregabilidad"));
    expect(p.onBuiltin).toHaveBeenCalledWith(expect.objectContaining({ key: "deliver", href: "/deliverability" }));
    expect(screen.getByText("Próximamente")).toBeInTheDocument();
    fireEvent.click(screen.getByText("Agente web"));
    expect(p.onBuiltin).toHaveBeenCalledTimes(1);
  });
});

describe("Agentes IA · detalle", () => {
  const logs = [
    { id: "a", rule_id: "r1", status: "sent", mode: "auto", to_email: "ana@example.com", created_at: new Date(2026, 11, 18, 11, 48).toISOString() },
    { id: "b", rule_id: "r1", status: "failed", mode: "draft", to_email: "luis@example.com", created_at: new Date(2026, 11, 18, 10).toISOString() },
  ];
  it("enseña la actividad real y las pestañas de configuración llevan a su paso", () => {
    const onConfigure = vi.fn();
    const onToggle = vi.fn();
    render(<AgentDetail card={cards[0]} logs={logs} pending={4} tab="resumen" onTab={vi.fn()} onBack={vi.fn()} onToggle={onToggle} onConfigure={onConfigure} now={ahora} />);
    expect(screen.getByText("Respuesta enviada a ana@example.com")).toBeInTheDocument();
    expect(screen.getByText("hace 12 min")).toBeInTheDocument();
    expect(screen.getByText("No se pudo enviar a luis@example.com")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("tab", { name: "Conocimiento" }));
    expect(onConfigure).toHaveBeenCalledWith(3);
    fireEvent.click(screen.getByRole("button", { name: /Pausar/ }));
    expect(onToggle).toHaveBeenCalled();
  });

  it("la pestaña Conversaciones enseña solo el registro de este agente", () => {
    render(<AgentDetail card={cards[0]} logs={[]} pending={0} tab="conversaciones" onTab={vi.fn()} onBack={vi.fn()} onToggle={vi.fn()} onConfigure={vi.fn()} now={ahora} />);
    expect(screen.getByText("registro r1")).toBeInTheDocument();
  });
});
