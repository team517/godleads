import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import CampaignSequences from "@/components/campaigns/CampaignSequences";
import { ConfirmProvider } from "@/hooks/useConfirm";
import { hablarConFunny, leerLineas, type EventoFunny } from "@/lib/funny-hace";

/* «Editar con Funny» (28-12-2026): el panel junto a la secuencia. Pide permiso una vez, se ve cómo lo hace y,
   al terminar, el editor enseña lo que hay de verdad en la base de datos. */

let tables: Record<string, any[]>;
let token: string | null = null;
const invoke = vi.fn();
vi.mock("@/integrations/supabase/client", () => {
  const make = (t: string) => {
    const q: any = {};
    for (const m of ["select", "eq", "order", "limit", "in", "is", "gt", "gte", "not", "single", "maybeSingle", "range", "update", "delete", "insert", "upsert"]) q[m] = () => q;
    q.then = (res: (v: any) => void) => res({ data: structuredClone(tables[t] || []), error: null });
    return q;
  };
  return { supabase: {
    from: make, rpc: vi.fn(async () => ({ data: null, error: null })),
    auth: { getSession: async () => ({ data: { session: token ? { access_token: token } : null } }) },
    functions: { invoke: (...a: any[]) => invoke(...a) },
    storage: { from: () => ({}) },
  } };
});
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1", email: "x@y.test" }, loading: false }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() } }));

const enc = new TextEncoder();
const cuerpo = (...trozos: string[]) => new ReadableStream<Uint8Array>({ start(c) { trozos.forEach((t) => c.enqueue(enc.encode(t))); c.close(); } });
const msg = (id: string, role: string, content: string, cards: any = null) => ({ id, role, content, cards, attachment: null, created_at: "2026-12-28T10:00:00Z" });

beforeEach(() => {
  invoke.mockReset(); token = null; localStorage.clear(); vi.unstubAllGlobals();
  tables = {
    campaign_steps: [{ id: "s1", step_order: 1, subject: "Asunto de la A", body: "Cuerpo de la A", delay_days: 0, variants: [], variants_off: [], attachments: [], senders: null }],
    email_accounts: [{ id: "a1", email: "carla@x.test", first_name: "Carla", tags: [] }, { id: "a2", email: "carol@x.test", first_name: "Carol", tags: [] }],
    campaign_accounts: [{ account_id: "a1" }, { account_id: "a2" }],
  };
});

describe("Funny en directo", () => {
  it("lee las líneas aunque lleguen partidas y se salta una rota", async () => {
    const vistos: EventoFunny[] = [];
    await leerLineas(cuerpo('{"e":"ini', 'cio","chat_id":"c"}\nesto no\n{"e":"pens', 'ando"}'), (e) => vistos.push(e));
    expect(vistos.map((e) => e.e)).toEqual(["inicio", "pensando"]);
  });
  it("con sesión lo cuenta en directo y devuelve el final", async () => {
    token = "t";
    const f = vi.fn(async () => new Response(cuerpo('{"e":"inicio","chat_id":"c"}\n{"e":"fin","datos":{"chat_id":"c","messages":[],"actions":[]}}\n'), { headers: { "Content-Type": "application/x-ndjson" } }));
    vi.stubGlobal("fetch", f);
    expect((await hablarConFunny({ action: "send" }, () => {})).chat_id).toBe("c");
    expect(JSON.parse((f.mock.calls as any)[0][1].body)).toEqual({ action: "send", stream: true });
  });
  it("si la función falla, se dice su error", async () => {
    token = "t";
    vi.stubGlobal("fetch", vi.fn(async () => new Response('{"error":"Sin saldo"}', { status: 402, headers: { "Content-Type": "application/json" } })));
    await expect(hablarConFunny({ action: "send" }, () => {})).rejects.toThrow("Sin saldo");
  });
});

describe("Editar con Funny", { timeout: 20000 }, () => {
  const abre = async () => {
    render(<MemoryRouter><ConfirmProvider><CampaignSequences campaignId="c1" campaignName="Clínicas" /></ConfirmProvider></MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: "Editar con Funny" }));
    return within(await screen.findByTestId("panel-funny", undefined, { timeout: 10000 }));
  };

  it("propone repartir por nombre, pide permiso una vez y enseña el resultado real", async () => {
    invoke.mockImplementation(async (_: string, { body }: any) => {
      if (body.action === "send") return { data: { chat_id: "ch", actions: [], messages: [msg("m1", "user", body.text), msg("m2", "assistant", "Lo tengo.", [{ type: "permiso", estado: "pide", campana_id: "c1", pasos: [{ texto: "Repartir las versiones", escena: null }] }])] } };
      tables.campaign_steps[0] = { ...tables.campaign_steps[0], senders: { names: ["Carla"] }, variants: [{ subject: "Asunto de la B", body: "Cuerpo de la B", senders: { names: ["Carol"] } }] };
      return { data: { chat_id: "ch", actions: [], messages: [msg("m3", "assistant", "Listo.", [{ type: "cambio", change_id: "k1", campaign_id: "c1", summary: "Cada cuenta envía su versión" }])] } };
    });
    const p = await abre();
    fireEvent.click(await p.findByText("Que Carla envíe la versión A y Carol la B"));
    fireEvent.click(await p.findByRole("button", { name: /Permitir que haga cambios/ }));
    await p.findByText("Cada cuenta envía su versión");
    expect(invoke.mock.calls.map((c) => c[1].body).slice(0, 2)).toMatchObject([
      { action: "send", campaign_id: "c1" }, { action: "permit", message_id: "m2", always: true, campaign_id: "c1" },
    ]);
    // El editor ha releído: está la B, con quién envía cada una, y la A conserva SU asunto.
    await waitFor(() => expect(screen.getByRole("button", { name: "Versión B" })).toBeInTheDocument());
    await waitFor(() => expect(screen.getByDisplayValue("Cuerpo de la B")).toBeInTheDocument());
    expect(screen.getByText("Asunto: Asunto de la A")).toBeInTheDocument();
    expect(screen.getByText("Asunto: Asunto de la B")).toBeInTheDocument();
    expect(screen.getAllByTitle("Elegir qué cuentas envían esta versión").map((b) => b.textContent)).toEqual(["CSolo Carla1", "CSolo Carol1"]);
  });

  it("«Ahora no» no aplica nada", async () => {
    invoke.mockImplementation(async (_: string, { body }: any) => body.action === "send"
      ? { data: { chat_id: "ch", actions: [], messages: [msg("m2", "assistant", "Lo tengo.", [{ type: "permiso", estado: "pide", campana_id: "c1", pasos: [{ texto: "Borrar", escena: null }] }])] } }
      : { data: { ok: true } });
    const p = await abre();
    fireEvent.change(p.getByLabelText("Mensaje para Funny"), { target: { value: "haz algo" } });
    fireEvent.click(p.getByRole("button", { name: "Enviar" }));
    fireEvent.click(await p.findByRole("button", { name: "Ahora no" }));
    await waitFor(() => expect(invoke.mock.calls.some((c) => c[1].body.action === "deny")).toBe(true));
    expect(invoke.mock.calls.some((c) => c[1].body.action === "permit")).toBe(false);
  });
});
