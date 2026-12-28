import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import {
  construirAccion, contextoNegocio, cuerpoPlano, detalleAccion, necesitaConfirmacion, normalizarOpciones, normalizarPasos,
  grupoRespuesta, pasoRazonamiento, sistemaFunnyIA, textoDeHtml, tituloAccion, tituloChat, TOOLS, TOOLS_ESCRITURA, urlPublica,
} from "../../supabase/functions/_shared/funny-ai-rules";
import { agruparChats, conversacionTexto, pensado, prepararCsv, saludo } from "@/lib/funny-ai";

/* Funny IA (18-12-2026): la IA del portal que crea campañas, sube leads, lee respuestas y webs y
   enseña métricas. Copiloto (confirma todo) o piloto automático (lanzar solo con condiciones aceptadas). */

const ID = "11111111-2222-4333-8444-555555555555";

describe("Funny IA — qué se confirma", () => {
  it("en copiloto todo se confirma", () => {
    for (const k of ["create_campaign", "update_sequence", "update_settings", "add_leads", "pause_campaign", "launch_campaign"] as const) {
      expect(necesitaConfirmacion(k, "confirm")).toBe(true);
      expect(necesitaConfirmacion(k, "confirm", true)).toBe(true);
    }
  });
  it("con piloto automático lo demás va solo; lanzar solo si aceptó las condiciones", () => {
    for (const k of ["create_campaign", "update_sequence", "update_settings", "add_leads", "pause_campaign"] as const) expect(necesitaConfirmacion(k, "full")).toBe(false);
    expect(necesitaConfirmacion("launch_campaign", "full")).toBe(true);
    expect(necesitaConfirmacion("launch_campaign", "full", false)).toBe(true);
    expect(necesitaConfirmacion("launch_campaign", "full", true)).toBe(false);
  });
  it("no hay ninguna herramienta para borrar ni para enviar correos sueltos", () => {
    const names = TOOLS.map((t) => t.function.name);
    expect(names.some((n) => /borr|elimin|delete|enviar_correo|send/i.test(n))).toBe(false);
    for (const n of TOOLS_ESCRITURA) expect(names).toContain(n);
    for (const n of ["ver_respuestas", "buscar_leads", "leer_web", "recordar"]) expect(names).toContain(n);
  });
});

describe("Funny IA — leer webs con seguridad", () => {
  it("solo webs públicas", () => {
    expect(urlPublica("nexora.es")?.toString()).toBe("https://nexora.es/");
    expect(urlPublica("http://empresa.com/servicios")?.hostname).toBe("empresa.com");
    for (const bad of ["localhost", "http://127.0.0.1", "http://10.0.0.1/x", "http://[::1]/", "file:///etc/passwd", "ftp://x.com", "https://user:pw@x.com", "https://x.com:8080", "intranet", "https://db.internal", "https://abc.supabase.co/rest/v1", "javascript:alert(1)", ""]) {
      expect(urlPublica(bad)).toBeNull();
    }
  });
  it("saca el texto de una página sin scripts ni estilos", () => {
    const t = textoDeHtml("<html><head><title>Nexora · Ventas</title><meta name=\"description\" content=\"Software B2B\"><style>.a{}</style></head><body><script>alert(1)</script><h1>Hola</h1><p>Más &amp; mejor</p></body></html>");
    expect(t.title).toBe("Nexora · Ventas");
    expect(t.text).toContain("Software B2B");
    expect(t.text).toContain("Hola");
    expect(t.text).toContain("Más & mejor");
    expect(t.text).not.toContain("alert");
  });
  it("agrupa las respuestas por etiqueta", () => {
    expect(grupoRespuesta(["Interesado"])).toBe("interesados");
    expect(grupoRespuesta(["Reunión agendada"])).toBe("interesados");
    expect(grupoRespuesta(["No interesado"])).toBe("no_interesados");
    expect(grupoRespuesta(["No contactar"])).toBe("no_interesados");
    expect(grupoRespuesta(["Pregunta"])).toBe("preguntas");
    expect(grupoRespuesta([])).toBe("otras");
    expect(pasoRazonamiento("leer_web", { url: "nexora.es" })).toBe("Leí nexora.es");
    expect(pasoRazonamiento("ver_metricas", {}, false)).toContain("no se pudo");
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
  it("título del chat y prompt con lo del negocio, fuentes y memoria", () => {
    expect(tituloChat("  Hola   que tal ")).toBe("Hola que tal");
    expect(tituloChat("x".repeat(10) + " " + "y".repeat(60)).length).toBeLessThanOrEqual(49);
    const neg = contextoNegocio(
      { company: "Nexora", website: "nexora.es", offer: "Prospección B2B", roles: ["CEO"], sectors: ["SaaS"], locations: ["Madrid"], tone_style: "directo", instructions: "Tutea siempre", business: "Agencia dental", knowledge: "Caso: +30 citas" },
      [{ name: "nexora.es", kind: "web", content: "Ayudamos a vender" }],
      ["Los CEOs responden más a emails cortos"],
    );
    for (const t of ["Nexora", "nexora.es", "Prospección B2B", "CEO", "SaaS", "Madrid", "directo al grano", "Tutea siempre", "Agencia dental", "+30 citas", "Ayudamos a vender", "emails cortos"]) expect(neg).toContain(t);
    expect(contextoNegocio({ company: " " })).toBe("");
    const p = sistemaFunnyIA({ autonomy: "full", autopilotTerms: true, hoy: "hoy", negocio: neg, copy: "COPY", formato: "FORMATO", modo: "leads" });
    expect(p).toContain("TIENES PERMISO");
    expect(p).toContain("también lanzar campañas");
    expect(p).toContain("buscar_leads");
    expect(sistemaFunnyIA({ autonomy: "full", hoy: "hoy", negocio: "", copy: "", formato: "" })).toContain("lanzar campañas lo sigue aprobando el usuario");
    expect(sistemaFunnyIA({ autonomy: "confirm", hoy: "hoy", negocio: "", copy: "", formato: "" })).toContain("«Permitir»");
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
  it("agrupa los chats como el diseño: Hoy, Últimos 7 días y Anteriores", () => {
    const now = new Date("2026-12-18T12:00:00");
    const c = (id: string, d: string) => ({ id, title: id, created_at: d, updated_at: d });
    const g = agruparChats([c("viejo", "2026-11-01T10:00:00"), c("hoy", "2026-12-18T09:00:00"), c("ayer", "2026-12-17T20:00:00"), c("semana", "2026-12-14T10:00:00")], now);
    expect(g.map((x) => [x.label, x.chats.map((y) => y.id)])).toEqual([["Hoy", ["hoy"]], ["Últimos 7 días", ["ayer", "semana"]], ["Anteriores", ["viejo"]]]);
  });
  it("textos: «Pensado durante», saludo y conversación para compartir", () => {
    expect(pensado(12_300)).toBe("Pensado durante 12 s");
    expect(pensado(65_000)).toBe("Pensado durante 1 min 5 s");
    expect(saludo("Lucía", new Date("2026-12-18T09:00:00"))).toBe("Buenos días, Lucía");
    expect(saludo("", new Date("2026-12-18T16:00:00"))).toBe("Buenas tardes");
    const t = conversacionTexto("Plan", [
      { id: "1", role: "user", content: "Hola", cards: null, attachment: null, created_at: "" },
      { id: "2", role: "assistant", content: "¿Qué tal?", cards: null, attachment: null, created_at: "" },
    ]);
    expect(t).toBe("# Plan\n\n**Tú:** Hola\n\n**Funny:** ¿Qué tal?");
  });
});

// ── Pantalla ──
const sb = vi.hoisted(() => {
  const tables: Record<string, unknown[]> = { ai_chats: [], ai_messages: [], ai_actions: [], ai_settings: [], ai_sources: [], ai_memories: [], campaigns: [] };
  const builder = (table: string) => {
    const res = () => Promise.resolve({ data: tables[table] || [], error: null, count: (tables[table] || []).length });
    const b: any = {
      select: () => b, eq: () => b, gte: () => b, in: () => b, order: () => b, limit: () => res(),
      maybeSingle: () => Promise.resolve({ data: (tables[table] || [])[0] ?? null, error: null }),
      upsert: vi.fn(() => Promise.resolve({ error: null })),
      then: (r: (v: unknown) => unknown, j?: (e: unknown) => unknown) => res().then(r, j),
    };
    return b;
  };
  return { tables, invoke: vi.fn(), from: vi.fn(builder), rpc: vi.fn(() => Promise.resolve({ data: [], error: null })) };
});
vi.mock("@/integrations/supabase/client", () => ({ supabase: { from: sb.from, rpc: sb.rpc, functions: { invoke: sb.invoke } } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1", user_metadata: {} } }) }));
vi.mock("@/contexts/ProfileContext", () => ({ useProfile: () => ({ profile: { full_name: "Xavi R", lead_finder_enabled: false } }) }));
vi.mock("@/contexts/SubscriptionContext", () => ({ useSubscription: () => ({ isAdmin: false }) }));
vi.mock("@/hooks/useConfirm", () => ({ useConfirm: () => async () => true }));
vi.mock("@/components/fl/FlLineChart", () => ({ FlLineChart: () => null }));

import FunnyIA from "@/pages/FunnyIA";

const pinta = () => render(<MemoryRouter><FunnyIA /></MemoryRouter>);
const caja = () => screen.findByLabelText("Mensaje para Funny");

describe("/ia — pantalla", () => {
  beforeEach(() => { sb.invoke.mockReset(); for (const k of Object.keys(sb.tables)) sb.tables[k] = []; });

  it("portada del diseño: saludo, columna, piloto automático y las 4 sugerencias", async () => {
    pinta();
    expect(await screen.findByText("¿En qué te ayudo hoy, Xavi?")).toBeInTheDocument();
    for (const t of ["Nuevo chat", "Buscar chats", "Tareas", "Personalizar Funny", "Piloto automático", "Te pide permiso antes de enviar", "Funny · Copiloto"]) expect(screen.getAllByText(t).length).toBeGreaterThan(0);
    for (const t of ["Consígueme reuniones con CEOs de SaaS en Madrid", "Descarga 1.000 leads y mételos en una campaña nueva", "¿Qué tal han ido las respuestas esta semana?", "Prepara la respuesta a mi último interesado"]) expect(screen.getByText(t)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cuéntame tu negocio" })).toBeInTheDocument();
    expect(screen.getByText("Aquí se guardan tus conversaciones.")).toBeInTheDocument();
    // «Descargar leads» cambia el texto de ayuda y se manda como modo.
    fireEvent.click(screen.getByRole("button", { name: /Descargar leads/ }));
    expect(screen.getByPlaceholderText("¿A quién quieres llegar? Cargo, sector y zona…")).toBeInTheDocument();
  });

  it("envía, pinta «Pensado durante», la tarjeta del plan y «Aprobar y crear» la aplica", async () => {
    const action = { id: ID, chat_id: "c1", kind: "create_campaign", title: "Crear la campaña «Q1»", status: "pending", auto: false, payload: { kind: "create_campaign", name: "Q1", steps: [{ subject: "Hola", body: "Cuerpo", delay_days: 0 }], settings: {}, file_id: null } };
    sb.invoke.mockResolvedValueOnce({ data: {
      chat_id: "c1",
      messages: [
        { id: "m1", role: "user", content: "Crea una campaña", cards: null, attachment: null, created_at: "" },
        { id: "m2", role: "assistant", content: "Te la dejo **lista**.", meta: { ms: 12000, steps: ["Escribí la campaña «Q1»"] }, cards: [{ type: "action", action_id: ID, detail: ["1 correo en la secuencia"] }], attachment: null, created_at: "" },
      ],
      actions: [action],
    }, error: null });
    pinta();
    fireEvent.click(await screen.findByRole("button", { name: /Descargar leads/ }));
    const box = await caja();
    fireEvent.change(box, { target: { value: "Crea una campaña" } });
    await act(async () => { fireEvent.keyDown(box, { key: "Enter" }); });
    expect(sb.invoke).toHaveBeenCalledWith("funny-ai", { body: { action: "send", chat_id: null, text: "Crea una campaña", file_id: null, mode: "leads" } });
    expect(await screen.findByText("Plan · Q1")).toBeInTheDocument();
    expect(screen.getAllByText("Por aprobar").length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole("button", { name: /Pensado durante 12 s/ }));
    expect(screen.getByText("Escribí la campaña «Q1»")).toBeInTheDocument();

    sb.invoke.mockResolvedValueOnce({ data: { ok: true, action: { ...action, status: "applied", result: { campaign_id: "camp1" } }, message: { id: "m3", role: "assistant", content: "Hecho: creada.", cards: null, attachment: null, created_at: "" } }, error: null });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Aprobar y crear" })); });
    expect(sb.invoke).toHaveBeenLastCalledWith("funny-ai", { body: { action: "apply", action_id: ID, accept_terms: undefined } });
    await waitFor(() => expect(screen.getByText("Campaña creada en borrador")).toBeInTheDocument());
    expect(screen.getByText("Hecho: creada.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Abrir campaña" })).toBeInTheDocument();
  });

  it("votar y regenerar llaman al servidor", async () => {
    sb.invoke.mockResolvedValueOnce({ data: { chat_id: "c1", messages: [
      { id: "m1", role: "user", content: "Hola", cards: null, attachment: null, created_at: "" },
      { id: "m2", role: "assistant", content: "¡Hola!", cards: null, attachment: null, created_at: "" },
    ], actions: [] }, error: null });
    pinta();
    const box = await caja();
    fireEvent.change(box, { target: { value: "Hola" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Enviar" })); });
    await screen.findByText("¡Hola!");
    sb.invoke.mockResolvedValueOnce({ data: { ok: true }, error: null });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Buena respuesta" })); });
    expect(sb.invoke).toHaveBeenLastCalledWith("funny-ai", { body: { action: "feedback", message_id: "m2", value: 1 } });
    expect(screen.getByRole("button", { name: "Buena respuesta" })).toHaveAttribute("aria-pressed", "true");
    sb.invoke.mockResolvedValueOnce({ data: { chat_id: "c1", messages: [], actions: [] }, error: null });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Regenerar" })); });
    expect(sb.invoke).toHaveBeenLastCalledWith("funny-ai", { body: { action: "regenerate", chat_id: "c1" } });
  });

  it("lanzar pide aceptar las 3 condiciones antes de habilitar el botón", async () => {
    const action = { id: ID, kind: "launch_campaign", title: "Lanzar «Q1»", status: "pending", auto: false, payload: { kind: "launch_campaign", campaign_id: "22222222-2222-4222-8222-222222222222" } };
    sb.invoke.mockResolvedValueOnce({ data: { chat_id: "c1", messages: [{ id: "m2", role: "assistant", content: "", cards: [{ type: "action", action_id: ID, detail: [] }], attachment: null, created_at: "" }], actions: [action] }, error: null });
    pinta();
    const box = await caja();
    fireEvent.change(box, { target: { value: "Lánzala" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Enviar" })); });
    const btn = await screen.findByRole("button", { name: "Aprobar y lanzar" });
    expect(btn).toBeDisabled();
    for (const c of screen.getAllByRole("checkbox")) fireEvent.click(c);
    expect(btn).not.toBeDisabled();
  });

  it("el piloto automático pide aceptar las condiciones y lo guarda", async () => {
    pinta();
    const sw = await screen.findByRole("switch", { name: "Piloto automático" });
    await waitFor(() => expect(sw).not.toBeDisabled());
    fireEvent.click(sw);
    const dlg = await screen.findByTestId("fia-piloto");
    const activar = screen.getByRole("button", { name: "Activar piloto automático" });
    expect(activar).toBeDisabled();
    for (const c of dlg.querySelectorAll("input[type=checkbox]")) fireEvent.click(c);
    await act(async () => { fireEvent.click(activar); });
    await waitFor(() => expect(screen.getByText("Lanza solo, dentro de tus límites")).toBeInTheDocument());
    expect(screen.getAllByText("Funny · Piloto automático").length).toBeGreaterThan(0);
  });

  it("Tareas enseña lo pendiente, lo que está en marcha y lo hecho hoy", async () => {
    sb.tables.ai_actions = [{ id: ID, chat_id: "c1", kind: "pause_campaign", title: "Pausar «Q1»", status: "pending", auto: false, payload: { kind: "pause_campaign", campaign_id: ID }, created_at: "2026-12-18T09:00:00Z", decided_at: null }];
    pinta();
    fireEvent.click(await screen.findByRole("button", { name: /Tareas/ }));
    expect(await screen.findByText(/Necesito tu OK en esta cosa/)).toBeInTheDocument();
    expect(screen.getAllByText("Pausar «Q1»").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Aprobar" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Editar/ })).toBeInTheDocument();
  });

  it("Personalizar Funny abre las 4 pestañas del diseño", async () => {
    pinta();
    fireEvent.click(await screen.findByRole("button", { name: /Personalizar Funny/ }));
    const m = await screen.findByTestId("fia-personalizar");
    expect(m).toHaveTextContent("Funny usa esto en cada búsqueda y en cada email.");
    fireEvent.click(screen.getByRole("button", { name: /^Tono$/ }));
    expect(m).toHaveTextContent("ASÍ SUENA");
    fireEvent.click(screen.getByRole("button", { name: /^Fuentes$/ }));
    expect(m).toHaveTextContent("Arrastra documentos o pega un enlace");
    fireEvent.click(screen.getByRole("button", { name: /^Memoria$/ }));
    expect(m).toHaveTextContent("Bórralo cuando quieras");
  });

  it("si la IA falla, vuelve a la portada con el texto en el cuadro", async () => {
    sb.invoke.mockResolvedValueOnce({ data: null, error: { context: { json: async () => ({ error: "Has llegado al máximo" }) } } });
    pinta();
    const box = await caja();
    fireEvent.change(box, { target: { value: "hola" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Enviar" })); });
    await waitFor(async () => expect(((await caja()) as HTMLTextAreaElement).value).toBe("hola"));
    expect(screen.getByText("¿En qué te ayudo hoy, Xavi?")).toBeInTheDocument();
  });
});
