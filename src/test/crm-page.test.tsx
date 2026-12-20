import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";

/* Página del CRM (20-12-2026) con la base simulada: embudo, ticket medio, ficha, Seguimiento y Unibox. */

type Res = { data: unknown; error: { code?: string; message: string } | null };
const st = vi.hoisted(() => ({
  tables: {} as Record<string, Res>,
  calls: [] as { table: string; op: string; arg?: unknown }[],
}));

function builder(table: string) {
  const b: Record<string, unknown> = {};
  const res = () => st.tables[table] ?? { data: [], error: null };
  for (const m of ["select", "order", "range", "eq", "in", "gte", "lt", "neq", "limit"]) b[m] = vi.fn(() => b);
  for (const m of ["update", "insert", "upsert", "delete"]) b[m] = vi.fn((arg?: unknown) => { st.calls.push({ table, op: m, arg }); return b; });
  b.maybeSingle = vi.fn(() => Promise.resolve(table === "crm_settings" ? res() : { data: null, error: res().error }));
  b.single = vi.fn(() => Promise.resolve({ data: { id: "act1", contact_id: "c1", kind: "nota", text: "x", at: new Date().toISOString(), meta: {} }, error: null }));
  b.then = (ok: (r: Res) => unknown, ko?: (e: unknown) => unknown) => Promise.resolve(res()).then(ok, ko);
  return b;
}
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    from: (t: string) => builder(t),
    rpc: () => Promise.resolve({ data: [], error: null }),
    functions: { invoke: () => Promise.resolve({ data: { connected: false }, error: null }) },
  },
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1" } }) }));

import CRM from "@/pages/CRM";

const now = new Date().toISOString();
const row = (o: Record<string, unknown>) => ({
  email: "a@b.com", name: null, company: null, title: null, phone: null, linkedin: null, website: null, city: null, stage: "interesado",
  source: "campana", source_label: "Clínicas Madrid", campaign_id: null, lead_id: null, value: null, next_step: null, next_step_at: null,
  won_at: null, last_activity_at: now, created_at: now, updated_at: now, ...o,
});

function Where() { const l = useLocation(); return <p data-testid="where">{l.pathname}{l.search}</p>; }
const pintar = (path = "/crm") => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes><Route path="/crm" element={<CRM />} /><Route path="*" element={<Where />} /></Routes>
  </MemoryRouter>,
);

describe("CRM", () => {
  beforeEach(() => {
    st.calls = [];
    st.tables = {
      crm_contacts: { data: [
        row({ id: "c1", email: "marta@acme.es", name: "Marta Ruiz", company: "Acme", title: "CEO", phone: "+34 600 000 000" }),
        row({ id: "c2", email: "luis@beta.com", name: "Luis Gil", stage: "propuesta", value: 4000 }),
        row({ id: "c3", email: "ana@gamma.com", name: "Ana Sol", stage: "cliente", source: "importado", source_label: "clientes.csv", value: 2500, won_at: now }),
      ], error: null },
      crm_settings: { data: { ticket_medio: 1500, auto_interesados: true }, error: null },
      crm_activities: { data: [{ id: "a1", contact_id: "c1", kind: "respuesta", text: "Me interesa, ¿hablamos?", at: now, meta: {} }], error: null },
    };
  });

  it("pinta el embudo con el ticket medio y las cifras", async () => {
    pintar();
    expect(await screen.findByText("Marta Ruiz")).toBeInTheDocument();
    const interesado = screen.getByRole("region", { name: "Interesado" });
    expect(within(interesado).getByText("Marta Ruiz")).toBeInTheDocument();
    expect(within(interesado).getByText("1.500 €", { selector: "span" })).toBeInTheDocument(); // columna = ticket
    expect(within(screen.getByRole("region", { name: "Cliente" })).getByText("Ana Sol")).toBeInTheDocument();
    expect(screen.getByText("Potencial 1.500 €")).toBeInTheDocument();
    expect(screen.getByText("Ganado este mes").parentElement).toHaveTextContent("2.500 €");
    expect(screen.getByRole("button", { name: /Ticket 1\.500 €/ })).toBeInTheDocument();
  });

  it("la ficha registra una llamada sin respuesta y lleva a Seguimiento con el contacto", async () => {
    pintar();
    fireEvent.click(await screen.findByText("Marta Ruiz"));
    expect(await screen.findByText("Me interesa, ¿hablamos?")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /No contesta/ }));
    await waitFor(() => expect(st.calls.some((c) => c.table === "crm_activities" && c.op === "insert" && (c.arg as { kind: string }).kind === "no_contesta")).toBe(true));
    fireEvent.click(screen.getByRole("button", { name: /Follow-up/ }));
    expect(await screen.findByTestId("where")).toHaveTextContent("/seguimiento?tab=followups&email=marta%40acme.es");
  });

  it("?email= abre la ficha de ese contacto (desde Unibox)", async () => {
    pintar("/crm?email=luis@beta.com");
    expect(await screen.findByRole("dialog")).toHaveTextContent("Luis Gil");
  });

  it("antes de aplicar la migración no se rompe: avisa de que se está activando", async () => {
    st.tables.crm_contacts = { data: null, error: { code: "42P01", message: 'relation "public.crm_contacts" does not exist' } };
    st.tables.crm_settings = { data: null, error: { code: "42P01", message: 'relation "public.crm_settings" does not exist' } };
    pintar();
    expect(await screen.findByText("Estamos activando tu CRM")).toBeInTheDocument();
  });

  it("sin contactos explica que los interesados entran solos", async () => {
    st.tables.crm_contacts = { data: [], error: null };
    pintar();
    expect(await screen.findByText("Tu CRM está listo")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Importar clientes/ })).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "Así funciona el CRM de Funnyleads" })).toBeInTheDocument(); // el vídeo
    expect(screen.queryByText("Contactos")).toBeNull(); // sin cifras a cero (esa solo está en la página)
  });

  it("«Crear campaña»: crea la campaña con los interesados como leads y lleva a Campañas", async () => {
    st.tables.leads = { data: [{ id: "l1", email: "marta@acme.es" }], error: null };
    pintar();
    fireEvent.click(await screen.findByRole("button", { name: /Crear campaña/ }));
    const dlg = await screen.findByRole("dialog");
    // Interesados (1), Clientes (1), En juego (1: propuesta) y todos menos clientes (2).
    expect(within(dlg).getByRole("radio", { name: /^Interesados/ })).toHaveAttribute("aria-checked", "true");
    expect(within(dlg).getByRole("radio", { name: /Todos menos clientes/ })).toHaveTextContent("2");
    fireEvent.click(within(dlg).getByRole("button", { name: "Crear con 1 lead" }));
    await waitFor(() => expect(screen.getByTestId("where")).toHaveTextContent("/campaigns"));
    const camp = st.calls.find((c) => c.table === "campaigns" && c.op === "insert");
    expect(camp?.arg).toMatchObject({ user_id: "u1", status: "draft" });
    expect(String((camp?.arg as { name: string }).name)).toMatch(/^Interesados del CRM/);
    // Marta ya era lead: se reutiliza, no se duplica.
    expect(st.calls.some((c) => c.table === "leads" && c.op === "insert")).toBe(false);
    expect(st.calls.find((c) => c.table === "campaign_leads")?.arg).toEqual([{ campaign_id: "act1", lead_id: "l1" }]);
  });
});

