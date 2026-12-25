// Soltar un archivo en la pestaña de leads de una campaña (25-12-2026): se sube solo, en formato plantilla.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createEvent, fireEvent, render, screen, waitFor } from "@testing-library/react";

const h = vi.hoisted(() => ({ rpc: vi.fn(), toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }));
vi.mock("sonner", () => ({ toast: h.toast }));
vi.mock("@/contexts/AuthContext", () => { const user = { id: "u1" }; return { useAuth: () => ({ user }) }; });
vi.mock("@/contexts/ProfileContext", () => ({ useProfile: () => ({ profile: null, refreshProfile: vi.fn() }) }));
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => vi.fn().mockResolvedValue(true) }));
vi.mock("@/integrations/supabase/client", () => {
  const q: any = new Proxy({}, { get: (_t, k) => k === "then" ? (ok: any) => Promise.resolve({ data: [], error: null, count: 0 }).then(ok) : k === "single" || k === "maybeSingle" ? () => Promise.resolve({ data: null, error: null }) : () => q });
  return { supabase: { from: () => q, rpc: h.rpc, functions: { invoke: vi.fn().mockResolvedValue({ data: null, error: null }) } } };
});
import CampaignLeads from "@/components/campaigns/CampaignLeads";
import { leadFileProblem, readLeadFile, tsvToCsv } from "@/lib/lead-file";

const subidas = () => h.rpc.mock.calls.filter((c) => c[0] === "import_campaign_leads").map((c) => c[1]);
const csv = (texto: BlobPart, name = "leads.csv") => new File([texto], name, { type: name.endsWith(".csv") ? "text/csv" : "" });
const suelta = (files: File[], types = ["Files"]) => {
  const e = createEvent.drop(document.body, { dataTransfer: { files, types } });
  fireEvent(document.body, e);
  return e;
};

beforeEach(() => {
  vi.clearAllMocks();
  h.rpc.mockImplementation(async (_n: string, a: any) => ({ data: { added: a?.p_rows?.length || 0, updated: 0 }, error: null }));
});

describe("soltar un archivo en los leads de la campaña", () => {
  it("lo sube solo a esta campaña, en formato plantilla y sin las columnas que no son de la plantilla", async () => {
    render(<CampaignLeads campaignId="c1" />);
    const e = suelta([csv("Email,Nombre,Empresa,Color\nana@acme.es,Ana,Acme,rojo\nleo@beta.es,Leo,Beta,azul\n")]);
    expect(e.defaultPrevented).toBe(true); // si no, el navegador abriría el archivo
    await waitFor(() => expect(h.toast.success).toHaveBeenCalled());
    expect(subidas()).toHaveLength(1);
    expect(subidas()[0]).toMatchObject({ p_campaign: "c1", p_rows: [
      { email: "ana@acme.es", custom_fields: { first_name: "Ana", company_name: "Acme" } },
      { email: "leo@beta.es", custom_fields: { first_name: "Leo", company_name: "Beta" } },
    ] });
    expect(JSON.stringify(subidas())).not.toContain("rojo");
  });

  it("al pasar el archivo por encima avisa de que se puede soltar; con texto arrastrado, no", async () => {
    render(<CampaignLeads campaignId="c1" />);
    fireEvent.dragOver(document.body, { dataTransfer: { types: ["text/plain"], files: [] } });
    expect(screen.queryByText("Suelta el archivo para subirlo")).toBeNull();
    fireEvent.dragOver(document.body, { dataTransfer: { types: ["Files"], files: [] } });
    expect(screen.getByText("Suelta el archivo para subirlo")).toBeTruthy();
    await waitFor(() => expect(screen.queryByText("Suelta el archivo para subirlo")).toBeNull(), { timeout: 2000 });
  });

  it("varios archivos a la vez: se suben todos, de uno en uno", async () => {
    render(<CampaignLeads campaignId="c1" />);
    suelta([csv("email\na@a.es\n", "uno.csv"), csv("email\nb@b.es\n", "dos.csv")]);
    await waitFor(() => expect(h.toast.success).toHaveBeenCalledTimes(2));
    expect(subidas().map((s) => s.p_rows[0].email)).toEqual(["a@a.es", "b@b.es"]);
  });

  it("soltarlo dos veces seguidas no lo sube dos veces", async () => {
    render(<CampaignLeads campaignId="c1" />);
    suelta([csv("email\na@a.es\n")]);
    suelta([csv("email\na@a.es\n")]);
    await waitFor(() => expect(h.toast.success).toHaveBeenCalled());
    expect(subidas()).toHaveLength(1);
    expect(h.toast.info).toHaveBeenCalled();
  });

  it("un archivo que no vale lo dice y no sube nada; al salir de la pestaña ya no escucha", async () => {
    const { unmount } = render(<CampaignLeads campaignId="c1" />);
    suelta([csv("hola", "foto.png")]);
    expect(h.toast.error).toHaveBeenCalledWith(expect.stringContaining("no es un CSV ni un Excel"));
    unmount();
    expect(suelta([csv("email\na@a.es\n")]).defaultPrevented).toBe(false);
    expect(subidas()).toHaveLength(0);
  });
});

describe("leer el archivo de leads", () => {
  it("un CSV de Excel en Windows conserva tildes y eñes", async () => {
    const bytes = Uint8Array.from("email,nombre\na@a.es,Núñez".split("").map((c) => c.charCodeAt(0)));
    expect(await readLeadFile(csv(bytes))).toContain("Núñez");
    expect(await readLeadFile(csv("email,nombre\na@a.es,Núñez"))).toContain("Núñez");
  });
  it("Excel → CSV: una coma o unas comillas no parten la celda", () => {
    expect(tsvToCsv('email\tcompany\na@a.es\tAcme, S.L.\nb@b.es\tEl "Bar"')).toBe('email,company\na@a.es,"Acme, S.L."\nb@b.es,"El ""Bar"""');
  });
  it("motivos: Excel antiguo, vacío y otros formatos", () => {
    expect(leadFileProblem(csv("x", "a.xls"))).toContain(".xls");
    expect(leadFileProblem(csv("", "a.csv"))).toContain("vacío");
    expect(leadFileProblem(csv("x", "a.xlsx"))).toBeNull();
    expect(leadFileProblem(csv("x", "LEADS.CSV"))).toBeNull();
  });
});
