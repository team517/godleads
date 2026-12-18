import { describe, expect, it } from "vitest";
import { curvaActividad, filtrarAgentes, serieDiaria, tarjetasAsistente, tarjetasRespuesta } from "@/lib/agents-view";

const AHORA = new Date(2026, 8, 30, 12, 0);
const dia = (atras: number, h = 10) => new Date(2026, 8, 30 - atras, h, 0).toISOString();

describe("Agentes IA", () => {
  it("la gráfica cuenta la actividad real por día, hoy a la derecha", () => {
    const s = serieDiaria([dia(0), dia(0, 23), dia(1), dia(13), dia(14), dia(30)], AHORA);
    expect(s).toHaveLength(14);
    expect(s[13]).toBe(2);
    expect(s[12]).toBe(1);
    expect(s[0]).toBe(1);
    expect(s.reduce((a, b) => a + b, 0)).toBe(4); // lo de hace 14 y 30 días no entra
  });

  it("un agente de respuestas enseña lo que ha enviado y los borradores pendientes", () => {
    const [c] = tarjetasRespuesta(
      [{ id: "r1", name: "Reuniones", is_active: true, reply_mode: "draft", primary_goal: "book_meeting", category_mode: "specific", categories: ["Interesado"] }],
      [
        { rule_id: "r1", status: "sent", created_at: dia(0) },
        { rule_id: "r1", status: "draft", created_at: dia(1) },
        { rule_id: "r1", status: "draft", created_at: dia(2) },
        { rule_id: "otro", status: "sent", created_at: dia(0) },
      ],
      AHORA,
    );
    expect(c.status).toBe("active");
    expect(c.metricA).toEqual({ value: 1, label: "Enviadas · 14 días" });
    expect(c.metricB).toEqual({ value: 2, label: "Borradores" });
    expect(c.tags).toEqual(["Borradores", "Interesado"]);
    expect(c.description).toMatch(/Consigue reuniones/);
  });

  it("un asistente sin etiquetas es un borrador (no se usa en ningún buzón)", () => {
    const [a, b] = tarjetasAsistente(
      [{ id: "p1", name: "Ventas", company_info: "Vendemos X", tags: ["LEADGEN", "PYMES"] }, { id: "p2", name: "Nuevo", tags: [] }],
      { LEADGEN: 38, PYMES: 38 },
    );
    expect(a.status).toBe("active");
    expect(a.metricB).toEqual({ value: 76, label: "Buzones" });
    expect(b.status).toBe("draft");
    expect(b.series.every((v) => v === 0)).toBe(true);
  });

  it("buscar y filtrar por tipo y estado", () => {
    const cards = [
      ...tarjetasRespuesta([{ id: "r1", name: "Reuniones", is_active: false }], [], AHORA),
      ...tarjetasAsistente([{ id: "p1", name: "Soporte", tags: ["X"] }], {}),
    ];
    expect(filtrarAgentes(cards, { q: "", kind: "all", status: "all" })).toHaveLength(2);
    expect(filtrarAgentes(cards, { q: "reun", kind: "all", status: "all" }).map((c) => c.id)).toEqual(["r1"]);
    expect(filtrarAgentes(cards, { q: "", kind: "assistant", status: "all" }).map((c) => c.id)).toEqual(["p1"]);
    expect(filtrarAgentes(cards, { q: "", kind: "all", status: "paused" }).map((c) => c.id)).toEqual(["r1"]);
  });

  it("la curva sin actividad es plana y con actividad sube", () => {
    expect(curvaActividad([0, 0, 0]).vacia).toBe(true);
    const c = curvaActividad([0, 5, 1], 100, 50, 5);
    expect(c.vacia).toBe(false);
    expect(c.line.startsWith("M0,45")).toBe(true);
    expect(c.area.endsWith("Z")).toBe(true);
  });
});

describe("Agentes IA · detalle y catálogo (diseño 18-12-2026)", () => {
  const ahora = new Date(2026, 11, 18, 12, 0);
  const row = (status: string, mode = "draft", min = 5) => ({ id: `${status}${min}`, rule_id: "r1", status, mode, to_email: "ana@example.com", created_at: new Date(ahora.getTime() - min * 60_000).toISOString() });

  it("las cifras del resumen salen del registro real del agente", async () => {
    const { metricasAgente } = await import("@/lib/agents-view");
    const m = metricasAgente([row("sent", "auto"), row("sent", "draft"), row("draft"), row("discarded"), row("failed"), row("skipped")], 3);
    expect(m).toMatchObject({ total: 6, enviadas: 2, borradores: 1, descartadas: 1, fallidas: 1, omitidas: 1, pendientes: 3 });
    expect(m.sinTi).toBe(17); // 1 de 6 salió sola
    expect(metricasAgente([], 0).sinTi).toBeNull();
  });

  it("las dos líneas de la gráfica comparten escala", async () => {
    const { curvasComunes } = await import("@/lib/agents-view");
    const [a, b] = curvasComunes([[0, 4], [0, 2]], 640, 150, 12);
    expect(a.line).toBe("M0,150 C320,150 320,12 640,12");
    expect(b.line).toBe("M0,150 C320,150 320,81 640,81");
    expect(a.area.endsWith("L640,150 L0,150 Z")).toBe(true);
    const [vacia] = curvasComunes([[0, 0, 0]], 640, 150, 12);
    expect(vacia.line).toBe("M0,150 C160,150 160,150 320,150 C480,150 480,150 640,150");
  });

  it("«hace X» como en el diseño", async () => {
    const { haceCuanto } = await import("@/lib/agents-view");
    const t = (min: number) => new Date(ahora.getTime() - min * 60_000).toISOString();
    expect(haceCuanto(t(12), ahora)).toBe("hace 12 min");
    expect(haceCuanto(t(125), ahora)).toBe("hace 2 h");
    expect(haceCuanto(t(24 * 60), ahora)).toBe("ayer");
    expect(haceCuanto(t(3 * 24 * 60), ahora)).toBe("hace 3 días");
    expect(haceCuanto(new Date(2026, 10, 18, 9).toISOString(), ahora)).toBe("18 nov");
  });

  it("cada línea de actividad dice qué pasó y con quién", async () => {
    const { lineaActividad } = await import("@/lib/agents-view");
    expect(lineaActividad(row("sent"))).toEqual({ kind: "sent", text: "Respuesta enviada a ana@example.com" });
    expect(lineaActividad(row("failed")).text).toBe("No se pudo enviar a ana@example.com");
    expect(lineaActividad({ ...row("draft"), to_email: null }).text).toContain("un lead");
  });

  it("los agentes de Funnyleads solo salen si la cuenta los puede usar", async () => {
    const { agentesFunnyleads } = await import("@/lib/agents-view");
    const nada = { canFind: false, canLeads: false, canDeliver: false, canLinkedIn: false, canFollow: false, canMeet: false };
    expect(agentesFunnyleads(nada).map((a) => a.key)).toEqual(["funny", "web"]);
    const web = agentesFunnyleads(nada).find((a) => a.key === "web");
    expect(web?.soon).toBe(true);
    expect(web?.href).toBeUndefined();
    const sinBuscador = agentesFunnyleads({ ...nada, canLeads: true });
    expect(sinBuscador.find((a) => a.key === "find")?.href).toBe("/leads");
    const todo = agentesFunnyleads({ canFind: true, canLeads: true, canDeliver: true, canLinkedIn: true, canFollow: true, canMeet: true });
    expect(todo.map((a) => a.key)).toEqual(["funny", "find", "deliver", "linkedin", "follow", "meet", "web"]);
    expect(todo.find((a) => a.key === "find")?.href).toBe("/leads/contactos?tab=buscar");
    expect(todo.find((a) => a.key === "funny")?.chat).toBe(true);
  });
});
