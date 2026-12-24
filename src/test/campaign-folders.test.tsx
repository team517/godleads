import { beforeEach, describe, expect, it, vi } from "vitest";
import { createEvent, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));

import CampaignsTable, { type CampaignMetrics } from "@/components/campaigns/CampaignsTable";
import { folderTotals, groupByFolder, isMissingTable, moveInMap } from "@/lib/campaign-folders";
import { cacheSet } from "@/lib/instant-cache";

const campaigns = [
  { id: "c1", name: "México", status: "active", created_at: "2026-01-15T09:30:00Z" },
  { id: "c2", name: "Italia", status: "paused", created_at: "2026-02-02T11:00:00Z" },
  { id: "c3", name: "Reino Unido", status: "draft", created_at: "2026-03-01T08:00:00Z" },
];
const progressMap = { c1: { sent: 50, total: 200 }, c2: { sent: 10, total: 40 }, c3: { sent: 0, total: 7 } };
const metrics: Record<string, CampaignMetrics> = {
  c1: { sent: 100, contacted: 50, opened: 0, replied: 10, positive: 5, bounced: 6, sequences: 3 },
  c2: { sent: 20, contacted: 10, opened: 0, replied: 2, positive: 1, bounced: 0, sequences: 1 },
};
const folders = [{ id: "f1", name: "Internacional", color: "#1D33FD" }, { id: "f2", name: "Vacías", color: "#16A34A" }];
const metricsFor = (id: string) => metrics[id] ?? null;

function renderTable(folderOf: Record<string, string> = { c1: "f1", c2: "f1" }, withFolders = true) {
  const a = { onMove: vi.fn(), onNew: vi.fn(), onEdit: vi.fn(), onDelete: vi.fn() };
  const onSelect = vi.fn();
  render(
    <CampaignsTable
      campaigns={campaigns} progressMap={progressMap} metricsFor={metricsFor}
      onSelect={onSelect} onToggleStatus={vi.fn()} onDuplicate={vi.fn()} onRemix={vi.fn()} onDelete={vi.fn()}
      folderActions={withFolders ? { folders, folderOf, ...a } : undefined}
    />,
  );
  return { ...a, onSelect };
}
const rowOf = (name: string) => screen.getByText(name).closest("tr") as HTMLElement;
const dataTransfer = () => ({ setData: vi.fn(), setDragImage: vi.fn(), effectAllowed: "", dropEffect: "" });
async function dragStart(row: HTMLElement) {
  fireEvent.dragStart(row, { dataTransfer: dataTransfer() });
  await waitFor(() => expect(row.className).toContain("opacity-40"));
}

beforeEach(() => cacheSet("campaigns:folders-open", []));

describe("campaign-folders", () => {
  it("el total es la suma de las campañas de dentro", () => {
    const t = folderTotals([{ id: "c1" }, { id: "c2" }], metricsFor, progressMap);
    expect(t.leads).toBe(240);
    expect(t.leadsSent).toBe(60);
    expect(t.metrics).toMatchObject({ sent: 120, contacted: 60, replied: 12, positive: 6, bounced: 6 });
  });
  it("sin cifras todavía no inventa ceros; una carpeta vacía sí está a cero", () => {
    expect(folderTotals([{ id: "c3" }], metricsFor, progressMap).metrics).toBeNull();
    expect(folderTotals([], metricsFor, progressMap).metrics).toMatchObject({ sent: 0 });
  });
  it("una campaña que apunta a una carpeta borrada queda suelta, no desaparece", () => {
    expect(groupByFolder(campaigns, folders, { c1: "f1", c2: "ya-no-existe" }).loose.map((c) => c.id)).toEqual(["c2", "c3"]);
  });
  it("mover y sacar", () => {
    expect(moveInMap({ c1: "f1" }, ["c1", "c2"], "f2")).toEqual({ c1: "f2", c2: "f2" });
    expect(moveInMap({ c1: "f1", c2: "f1" }, ["c1"], null)).toEqual({ c2: "f1" });
  });
  it("reconoce que las tablas aún no existen", () => {
    expect(isMissingTable({ code: "PGRST205" })).toBe(true);
    expect(isMissingTable({ message: "canceling statement due to statement timeout" })).toBe(false);
  });
});

describe("CampaignsTable con carpetas", () => {
  it("la fila de la carpeta enseña el total y se abre al pulsarla", () => {
    const h = renderTable();
    const row = rowOf("Internacional");
    expect(within(row).getByText("240")).toBeInTheDocument();   // leads
    expect(within(row).getByText("120")).toBeInTheDocument();   // enviados
    expect(within(row).getByText("60")).toBeInTheDocument();    // contactados
    expect(within(row).getByText("20.0%")).toBeInTheDocument(); // respondidos 12/60
    expect(within(row).getByText(/2 campañas/)).toBeInTheDocument();
    expect(screen.queryByText("México")).not.toBeInTheDocument();
    expect(screen.getByText("Reino Unido")).toBeInTheDocument();
    fireEvent.click(row);
    expect(screen.getByText("México")).toBeInTheDocument();
    expect(h.onSelect).not.toHaveBeenCalled();
  });

  it("arrastrar una campaña suelta a la carpeta la mueve", async () => {
    const h = renderTable();
    await dragStart(rowOf("Reino Unido"));
    const over = createEvent.dragOver(rowOf("Internacional"), { dataTransfer: dataTransfer() });
    const enter = createEvent.dragEnter(rowOf("Internacional"), { dataTransfer: dataTransfer() });
    fireEvent(rowOf("Internacional"), enter);
    expect(enter.defaultPrevented).toBe(true); // sin esto el navegador puede descartar la suelta
    fireEvent(rowOf("Internacional"), over);
    expect(over.defaultPrevented).toBe(true);
    expect(rowOf("Internacional").className).toContain("drop");
    fireEvent.drop(rowOf("Internacional"), { dataTransfer: dataTransfer() });
    expect(h.onMove).toHaveBeenCalledWith(["c3"], "f1");
  });

  it("soltar al instante (sin esperar a que se repinte) también mueve", () => {
    const h = renderTable();
    const row = rowOf("Reino Unido"); // antes de arrastrar: la etiqueta del ratón repite el nombre
    fireEvent.dragStart(row, { dataTransfer: dataTransfer() });
    fireEvent.drop(rowOf("Internacional"), { dataTransfer: dataTransfer() });
    fireEvent.dragEnd(row);
    expect(h.onMove).toHaveBeenCalledWith(["c3"], "f1");
  });

  it("con varias seleccionadas van todas", async () => {
    const h = renderTable({});
    fireEvent.click(screen.getByLabelText("Seleccionar la campaña México"));
    fireEvent.click(screen.getByLabelText("Seleccionar la campaña Italia"));
    await dragStart(rowOf("Italia"));
    fireEvent.drop(rowOf("Vacías"), { dataTransfer: dataTransfer() });
    expect(h.onMove).toHaveBeenCalledWith(["c1", "c2"], "f2");
  });

  it("de dentro de la carpeta se puede sacar", async () => {
    const h = renderTable();
    fireEvent.click(rowOf("Internacional"));
    await dragStart(rowOf("México"));
    fireEvent.drop(screen.getByText("Suelta aquí para sacarla de la carpeta").closest("tr")!, { dataTransfer: dataTransfer() });
    expect(h.onMove).toHaveBeenCalledWith(["c1"], null);
  });

  it("buscar abre la carpeta y enseña la campaña, con el total de la carpeta entera", () => {
    renderTable();
    fireEvent.change(screen.getByLabelText("Buscar campaña"), { target: { value: "italia" } });
    expect(screen.getByText("Italia")).toBeInTheDocument();
    expect(screen.queryByText("México")).not.toBeInTheDocument();
    expect(within(rowOf("Internacional")).getByText(/1 de 2 campañas/)).toBeInTheDocument();
    expect(within(rowOf("Internacional")).getByText("120")).toBeInTheDocument();
    expect(screen.queryByText("Vacías")).not.toBeInTheDocument();
  });

  it("sin las tablas en la base, la lista es la de siempre", () => {
    renderTable({}, false);
    expect(screen.queryByLabelText("Mover a una carpeta la campaña México")).not.toBeInTheDocument();
    expect(rowOf("México")).toHaveAttribute("draggable", "false");
  });
});
