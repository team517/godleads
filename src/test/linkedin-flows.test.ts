import { describe, expect, it } from "vitest";
import { delayLabel, FLOW_TEMPLATES, FOLLOW_FLOW_ID, isFollowFlow, parseLeadsText, renderText, SAMPLE_LEAD } from "@/lib/linkedin";
import { cleanEmail, INVITE_NOTE_MAX, sequenceProblem } from "../../supabase/functions/_shared/linkedin";

describe("Flujos predeterminados", () => {
  it("todos los flujos con pasos son secuencias válidas", () => {
    for (const t of FLOW_TEMPLATES.filter((f) => f.steps.length)) {
      expect(sequenceProblem(t.steps), t.id).toBeNull();
      t.steps.forEach((s, i) => expect(s.step_order).toBe(i));
    }
  });

  it("siete flujos (sin WhatsApp desde el 05-12-2026; Seguidores desde el 13-12-2026), sin ids repetidos y todos con pasos", () => {
    const ids = FLOW_TEMPLATES.map((f) => f.id);
    expect(ids).toEqual(["conexion", "multicanal", "sin-nota", "solo-conectar", "seguidores", "contactos", "solo-correo"]);
    for (const f of FLOW_TEMPLATES) expect(f.steps.some((s) => s.kind === "whatsapp")).toBe(false);
    for (const f of FLOW_TEMPLATES) expect(f.steps.length).toBeGreaterThan(0);
  });

  it("Seguidores: un solo paso «seguir», sin texto, y se reconoce como flujo de seguidores", () => {
    const t = FLOW_TEMPLATES.find((f) => f.id === FOLLOW_FLOW_ID)!;
    expect(t.steps.map((s) => s.kind)).toEqual(["follow"]);
    expect(t.steps[0].delay_days).toBe(0);
    expect(isFollowFlow(t.steps)).toBe(true);
    expect(isFollowFlow([{ kind: "visit" }, { kind: "follow" }])).toBe(true);
    expect(isFollowFlow([{ kind: "follow" }, { kind: "invite" }])).toBe(false);
    expect(isFollowFlow([{ kind: "visit" }])).toBe(false);
    expect(isFollowFlow([])).toBe(false);
  });

  it("Solo correo: primer correo con asunto y seguimiento en el mismo hilo (sin asunto)", () => {
    const t = FLOW_TEMPLATES.find((f) => f.id === "solo-correo")!;
    expect(t.steps.map((s) => s.kind)).toEqual(["email", "email"]);
    expect(t.steps[0].subject?.trim()).toBeTruthy();
    expect(t.steps[1].subject).toBe("");
    expect(t.steps[1].delay_days).toBe(4);
  });

  it("LinkedIn + correo: tres mensajes y después el correo con asunto", () => {
    const t = FLOW_TEMPLATES.find((f) => f.id === "multicanal")!;
    expect(t.steps.map((s) => s.kind)).toEqual(["visit", "invite", "message", "message", "message", "email"]);
    const mail = t.steps[t.steps.length - 1];
    expect(mail.subject?.trim()).toBeTruthy();
    expect(renderText(mail.subject || "", SAMPLE_LEAD)).toContain(SAMPLE_LEAD.first_name);
    expect(delayLabel(t.steps, t.steps.length - 1)).toMatch(/después del paso anterior/);
  });

  it("las notas de invitación caben con un nombre y empresa reales", () => {
    for (const t of FLOW_TEMPLATES) for (const s of t.steps.filter((x) => x.kind === "invite")) {
      expect(renderText(s.body, { first_name: "Maximiliano", company_name: "Transportes y Logística del Mediterráneo" }).length).toBeLessThanOrEqual(INVITE_NOTE_MAX);
    }
  });
});

describe("Paso de correo", () => {
  it("el primer correo necesita asunto; todos necesitan texto", () => {
    expect(sequenceProblem([{ kind: "email", body: "Hola", delay_days: 0, subject: "" }])).toMatch(/primer correo necesita asunto/);
    expect(sequenceProblem([{ kind: "email", body: " ", delay_days: 0, subject: "Hola" }])).toMatch(/sin texto/);
    expect(sequenceProblem([{ kind: "email", body: "Hola", delay_days: 0, subject: "Asunto" }])).toBeNull();
  });
  it("un correo posterior puede ir sin asunto (responde en el mismo hilo)", () => {
    expect(sequenceProblem([
      { kind: "email", body: "Hola", delay_days: 0, subject: "Asunto" },
      { kind: "email", body: "Seguimiento", delay_days: 3, subject: "" },
    ])).toBeNull();
  });
});

describe("cleanEmail", () => {
  it("acepta correos válidos y los normaliza", () => {
    expect(cleanEmail("  Laura.Martin@Empresa.ES ")).toBe("laura.martin@empresa.es");
    expect(cleanEmail("mailto:pedro@gil.com")).toBe("pedro@gil.com");
  });
  it("descarta lo que no es un correo", () => {
    for (const v of ["", null, undefined, "sin correo", "a@b", "a b@c.com", "<a@b.com>", "x@y.c"]) expect(cleanEmail(v as string)).toBeNull();
  });
});

describe("CSV con correo", () => {
  it("detecta la columna email y la guarda en cada fila", () => {
    const csv = [
      "first_name,company,linkedin_url,email",
      "Laura,Acme,https://www.linkedin.com/in/laura-test,laura@acme.test",
      "Pedro,Beta,https://www.linkedin.com/in/pedro-test,",
    ].join("\n");
    const r = parseLeadsText(csv);
    expect(r.columns.email).toBe("email");
    expect(r.rows[0].email).toBe("laura@acme.test");
    expect(r.rows[1].email).toBeUndefined();
  });
  it("reconoce cabeceras en español y de Apollo", () => {
    expect(parseLeadsText("Nombre,Correo electrónico,LinkedIn\nAna,ana@x.test,https://linkedin.com/in/ana-x").columns.email).toBe("Correo electrónico");
    expect(parseLeadsText("first_name,linkedin_url,work_email\nAna,https://linkedin.com/in/ana-x,ana@x.test").rows[0].email).toBe("ana@x.test");
  });
});
