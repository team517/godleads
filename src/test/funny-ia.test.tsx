import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import {
  construirAccion, contextoNegocio, cuerpoPlano, detalleAccion, necesitaConfirmacion, normalizarOpciones, normalizarPasos,
  sistemaFunnyIA, tituloAccion, tituloChat, TOOLS, TOOLS_ESCRITURA,
} from "../../supabase/functions/_shared/funny-ai-rules";
import { agruparChats, prepararCsv } from "@/lib/funny-ai";

/* Funny IA (18-12-2026): la IA del portal que crea campañas, sube leads y enseña métricas,
   confirmando cada cambio o con «Acceso total» (lanzar SIEMPRE se confirma). */

const ID = "11111111-2222-4333-8444-555555555555";

describe("Funny IA — qué se confirma", () => {
  it("lanzar una campaña siempre se confirma, también con acceso total", () => {
    expect(necesitaConfirmacion("launch_campaign", "full")).toBe(true);
    expect(necesitaConfirmacion("launch_campaign", "confirm")).toBe(true);
  });
  it("con acceso total lo demás se aplica solo; si no, se confirma", () => {
    for (const k of ["create_campaign", "update_sequence", "update_settings", "add_leads", "pause_campaign"] as const) {
      expect(necesitaConfirmacion(k, "full")).toBe(false);
      expect(necesitaConfirmacion(k, "confirm")).toBe(true);
    }
  });
  it("no hay ninguna herramienta para borrar", () => {
    const names = TOOLS.map((t) => t.function.name);
    expect(names.some((n) => /borr|elimin|delete/i.test(n))).toBe(false);
    for (const n of TOOLS_ESCRITURA) expect(names).toContain(n);
  });
});

describe("Funny IA — validar lo que propone la IA", () => {
  it("crea la campaña: primer correo con asunto, follow-ups en el mismo hilo y sin HTML", () => {
    const a = construirAccion("crear_campana", {
      nombre: "Clínicas Madrid",
      pasos: [
        { asunto: "Agenda llena", cuerpo: "<p>Hola {{first_name}},</p><p>Una idea.</p>", espera_dias: 5 },
        { asunto: "esto se ignora", cuerpo: "¿Lo viste?" },
        { cuerpo: "Último", espera_dias: 4 },
      ],
      dias_envio: ["mon", "TUE", "domingo", "fri"], hora_inicio: 9, hora_fin: 14, limite_diario: 80, etiquetas_buzones: ["ES", "ES", " "],
      archivo_id: ID,
    });
    if ("error" in a || a.kind !== "create_campaign") throw new Error("debería ser válida");
    expect(a.steps).toEqual([
      { subject: "Agenda llena", body: "Hola {{first_name}},\n\nUna idea.", delay_days: 0 },
      { subject: "", body: "¿Lo viste?", delay_days: 2 },
      { subject: "", body: "Último", delay_days: 4 },
    ]);
    expect(a.settings).toEqual({ daily_limit: 80, send_start_hour: 9, send_end_hour: 14, send_days: ["mon", "tue", "fri"], account_tags: ["ES"] });
    expect(a.file_id).toBe(ID);
  });
  it("rechaza lo que no tiene sentido", () => {
    expect(construirAccion("crear_campana", { nombre: "", pasos: [{ asunto: "a", cuerpo: "b" }] })).toHaveProperty("error");
    expect(construirAccion("crear_campana", { nombre: "x", pasos: [] })).toHaveProperty("error");
    expect(construirAccion("crear_campana", { nombre: "x", pasos: [{ cuerpo: "sin asunto" }] })).toHaveProperty("error");
    expect(construirAccion("crear_campana", { nombre: "x", pasos: Array(7).fill({ asunto: "a", cuerpo: "b" }) })).toHaveProperty("error");
    expect(construirAccion("editar_opciones", { campana_id: ID, hora_inicio: 15, hora_fin: 10 })).toHaveProperty("error");
    expect(construirAccion("editar_opciones", { campana_id: ID })).toHaveProperty("error");
    expect(construirAccion("pausar_campana", { campana_id: "1; drop table" })).toHaveProperty("error");
    expect(construirAccion("anadir_leads", { campana_id: ID })).toHaveProperty("error");
    expect(construirAccion("borrar_campana", { campana_id: ID })).toHaveProperty("error");
    expect(normalizarOpciones({ zona_horaria: "'; select" })).toEqual(expect.any(String));
  });
  it("las opciones aceptan los nombres de la base y los límites se acotan", () => {
    expect(normalizarOpciones({ daily_limit: 99999, stop_on_reply: false, timezone: "Europe/Madrid" })).toEqual({ daily_limit: 5000, stop_on_reply: false, timezone: "Europe/Madrid" });
    expect(normalizarPasos([{ subject: "S", body: "B" }])).toEqual([{ subject: "S", body: "B", delay_days: 0 }]);
    expect(cuerpoPlano("a<br>b<div>c</div>")).toBe("a\nbc");
  });
  it("títulos y detalle de las tarjetas", () => {
    const a = construirAccion("crear_campana", { nombre: "Q1", pasos: [{ asunto: "a", cuerpo: "b" }] });
    if ("error" in a) throw new Error();
    expect(tituloAccion(a)).toBe("Crear la campaña «Q1»");
    expect(detalleAccion(a)).toEqual(["1 correo en la secuencia", "Sin leads todavía (los añades luego)", "Se crea en borrador: no envía nada hasta que la lances"]);
    expect(detalleAccion({ kind: "add_leads", campaign_id: ID, file_id: ID }, { leads: 12345, archivo: "lista.csv" })).toContain("12.345 leads de lista.csv");
    expect(tituloAccion({ kind: "launch_campaign", campaign_id: ID }, "Q1")).toBe("Lanzar «Q1»");
  });
  it("título del chat y prompt con lo del negocio", () => {
    expect(tituloChat("  Hola   que tal ")).toBe("Hola que tal");
    expect(tituloChat("x".repeat(10) + " " + "y".repeat(60)).length).toBeLessThanOrEqual(49);
    const neg = contextoNegocio({ business: "Agencia dental", knowledge: "Caso: +30 citas" });
    expect(neg).toContain("Agencia dental");
    expect(neg).toContain("+30 citas");
    expect(contextoNegocio({ business: " " })).toBe("");
    const p = sistemaFunnyIA({ autonomy: "full", hoy: "hoy", negocio: neg, copy: "COPY", formato: "FORMATO" });
    expect(p).toContain("ACCESO TOTAL");
    expect(p).toContain("ver_metricas");
    expect(sistemaFunnyIA({ autonomy: "confirm", hoy: "hoy", negocio: "", copy: "", formato: "" })).toContain("«Aplicar»");
  });
});

describe("Funny IA — CSV de leads y chats", () => {
  it("prepara el CSV: plantilla + columnas extra, sin duplicados ni emails malos", () => {
    const csv = "Email,First Name,Company Name,Job Title,email_status\nana@acme.com,Ana,Acme,CEO,valid\nANA@acme.com,Ana,Acme,CEO,valid\nmal-email,Luis,X,CTO,\nbea@beta.io,Bea,Beta,,\n";
    const r = prepararCsv("lista.csv", csv);
    if ("error" in r) throw new Error(r.error);
    expect(r.rows.map((x) => x.email)).toEqual(["ana@acme.com", "bea@beta.io"]);
    expect(r.rows[0].custom_fields).toMatchObject({ first_name: "Ana", company_name: "Acme", job_title: "CEO" });
    expect(r.rows[0].custom_fields).not.toHaveProperty("email_status");
    expect(r.rows[0].verification_status).toBe("valid");
    expect(r.columns).toEqual(expect.arrayContaining(["first_name", "company_name", "job_title"]));
  });
  it("sin columna de email avisa", () => {
    expect(prepararCsv("x.csv", "nombre,empresa\nAna,Acme\n")).toHaveProperty("error");
  });
  it("agrupa los chats por fecha", () => {
    const now = new Date("2026-12-18T12:00:00");
    const c = (id: string, d: string) => ({ id, title: id, created_at: d, updated_at: d });
    const g = agruparChats([c("viejo", "2026-11-01T10:00:00"), c("hoy", "2026-12-18T09:00:00"), c("ayer", "2026-12-17T20:00:00"), c("semana", "2026-12-14T10:00:00")], now);
    expect(g.map((x) => [x.label, x.chats.map((y) => y.id)])).toEqual([["Hoy", ["hoy"]], ["Ayer", ["ayer"]], ["Últimos 7 días", ["semana"]], ["Anteriores", ["viejo"]]]);
  });
});

// ── Pantalla ──
const sb = vi.hoisted(() => {
  const tables: Record<string, unknown[]> = { ai_chats: [], ai_messages: [], ai_actions: [], ai_settings: [] };
  const builder = (table: string) => {
    const b: any = {
      select: () => b, eq: () => b, order: () => b, limit: () => Promise.resolve({ data: tables[table] || [], error: null }),
      maybeSingle: () => Promise.resolve({ data: (tables[table] || [])[0] ?? null, error: null }),
      upsert: vi.fn(() => Promise.resolve({ error: null })),
      then: (r: (v: unknown) => unknown) => Promise.resolve({ data: tables[table] || [], error: null }).then(r),
    };
    return b;
  };
  return { tables, invoke: vi.fn(), from: vi.fn(builder) };
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: sb.from, functions: { invoke: sb.invoke } } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1", user_metadata: { full_name: "Xavi R" } } }) }));
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => async () => true }));
vi.mock("@/components/fl/FlLineChart", () => ({ FlLineChart: () => null }));

import FunnyIA from "@/pages/FunnyIA";

const pinta = () => render(<MemoryRouter><FunnyIA /></MemoryRouter>);

describe("/ia — pantalla", () => {
  beforeEach(() => { sb.invoke.mockReset(); });

  it("portada con saludo, sugerencias de Crear/Analizar y vídeo", async () => {
    pinta();
    expect(await screen.findByText(/¿Qué campaña montamos, Xavi\?/)).toBeInTheDocument();
    expect(screen.getByText(/Crea una campaña para agencias/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Ver el vídeo/ })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Analizar" }));
    expect(screen.getByText(/¿Cómo han ido mis campañas/)).toBeInTheDocument();
    expect(screen.getByText("Aquí se guardan tus conversaciones.")).toBeInTheDocument();
  });

  it("envía el mensaje, pinta la respuesta y la tarjeta; «Aplicar» la aplica", async () => {
    const action = { id: ID, kind: "create_campaign", title: "Crear la campaña «Q1»", status: "pending", auto: false, payload: { kind: "create_campaign", name: "Q1", steps: [{ subject: "Hola", body: "Cuerpo", delay_days: 0 }], settings: {}, file_id: null } };
    sb.invoke.mockResolvedValueOnce({ data: {
      chat_id: "c1",
      messages: [
        { id: "m1", role: "user", content: "Crea una campaña", cards: null, attachment: null, created_at: "" },
        { id: "m2", role: "assistant", content: "Te la dejo **lista**.", cards: [{ type: "action", action_id: ID, detail: ["1 correo en la secuencia"] }], attachment: null, created_at: "" },
      ],
      actions: [action],
    }, error: null });
    pinta();
    const box = await screen.findByLabelText("Mensaje para Funny IA");
    fireEvent.change(box, { target: { value: "Crea una campaña" } });
    await act(async () => { fireEvent.keyDown(box, { key: "Enter" }); });
    expect(sb.invoke).toHaveBeenCalledWith("funny-ai", { body: { action: "send", chat_id: null, text: "Crea una campaña", file_id: null } });
    expect(await screen.findByText("Crear la campaña «Q1»")).toBeInTheDocument();
    expect(screen.getByText("Pendiente de confirmar")).toBeInTheDocument();

    sb.invoke.mockResolvedValueOnce({ data: { ok: true, action: { ...action, status: "applied", result: { campaign_id: "camp1" } }, message: { id: "m3", role: "assistant", content: "Hecho: creada.", cards: null, attachment: null, created_at: "" } }, error: null });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Aplicar" })); });
    expect(sb.invoke).toHaveBeenLastCalledWith("funny-ai", { body: { action: "apply", action_id: ID, accept_terms: undefined } });
    await waitFor(() => expect(screen.getByText("Aplicado")).toBeInTheDocument());
    expect(screen.getByText("Hecho: creada.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Abrir campaña" })).toBeInTheDocument();
  });

  it("lanzar pide aceptar las 3 condiciones antes de habilitar el botón", async () => {
    const action = { id: ID, kind: "launch_campaign", title: "Lanzar «Q1»", status: "pending", auto: false, payload: { kind: "launch_campaign", campaign_id: "22222222-2222-4222-8222-222222222222" } };
    sb.invoke.mockResolvedValueOnce({ data: { chat_id: "c1", messages: [{ id: "m2", role: "assistant", content: "", cards: [{ type: "action", action_id: ID, detail: [] }], attachment: null, created_at: "" }], actions: [action] }, error: null });
    pinta();
    const box = await screen.findByLabelText("Mensaje para Funny IA");
    fireEvent.change(box, { target: { value: "Lánzala" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Enviar" })); });
    const btn = await screen.findByRole("button", { name: "Lanzar campaña" });
    expect(btn).toBeDisabled();
    for (const c of screen.getAllByRole("checkbox")) fireEvent.click(c);
    expect(btn).not.toBeDisabled();
  });

  it("si la IA falla, devuelve el texto al cuadro", async () => {
    sb.invoke.mockResolvedValueOnce({ data: null, error: { context: { json: async () => ({ error: "Has llegado al máximo" }) } } });
    pinta();
    const box = await screen.findByLabelText("Mensaje para Funny IA");
    fireEvent.change(box, { target: { value: "hola" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Enviar" })); });
    await waitFor(() => expect((box as HTMLTextAreaElement).value).toBe("hola"));
  });
});
