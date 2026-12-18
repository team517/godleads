import { describe, expect, it } from "vitest";
import { buildFeed, dayLabel, groupByDay, meetingTag, replyTag } from "@/lib/actividad";

const now = new Date("2026-12-18T12:00:00");

describe("Actividad", () => {
  it("mezcla respuestas, reuniones y campañas, de la más nueva a la más vieja", () => {
    const feed = buildFeed(
      [{ id: "r1", from_email: "lucia@nexora.example", from_name: "Lucía Romero", subject: "Re: idea", received_at: "2026-12-18T10:00:00", labels: ["Interesado"], campaign_id: "c1" }],
      [{ id: "m1", summary: "Demo", start_at: "2026-12-20T09:00:00", attendee_email: "dani@kubbo.example", attendee_name: null, partstat: "ACCEPTED", event_status: "confirmed", created_at: "2026-12-18T11:00:00" }],
      [{ id: "c1", name: "SaaS Q1", status: "active", created_at: "2026-12-16T09:00:00" }],
      (id) => (id === "c1" ? "SaaS Q1" : null),
    );
    expect(feed.map((f) => f.kind)).toEqual(["meeting", "reply", "campaign"]);
    expect(feed[0]).toMatchObject({ title: "Reunión con dani@kubbo.example", tag: "Aceptada", tone: "green" });
    expect(feed[1]).toMatchObject({ title: "Lucía Romero ha respondido", detail: "Re: idea · SaaS Q1", tag: "Interesado" });
    expect(feed[2]).toMatchObject({ title: "Campaña creada: SaaS Q1", tag: "Activa" });
  });
  it("etiquetas", () => {
    expect(replyTag(null).tag).toBeNull();
    expect(replyTag(["Fuera / Auto"]).tag).toBe("Fuera de oficina");
    expect(meetingTag("NEEDS-ACTION", "confirmed").tag).toBe("Pendiente");
    expect(meetingTag("ACCEPTED", "cancelled").tag).toBe("Cancelada");
  });
  it("días: Hoy, Ayer y luego la fecha", () => {
    expect(dayLabel("2026-12-18T08:00:00", now)).toBe("Hoy");
    expect(dayLabel("2026-12-17T23:00:00", now)).toBe("Ayer");
    expect(dayLabel("2026-12-15T10:00:00", now)).toBe("martes 15 de diciembre");
    const g = groupByDay(buildFeed([], [], [
      { id: "a", name: "A", status: "draft", created_at: "2026-12-18T10:00:00" },
      { id: "b", name: "B", status: "draft", created_at: "2026-12-18T09:00:00" },
      { id: "c", name: "C", status: "draft", created_at: "2026-12-17T09:00:00" },
    ]), now);
    expect(g.map((x) => [x.label, x.items.length])).toEqual([["Hoy", 2], ["Ayer", 1]]);
  });
});

import { permisoDe } from "@/lib/route-alias";
describe("permisos de las páginas nuevas (cuentas con allowed_routes)", () => {
  it("Actividad va con Inicio y Empresas con Leads; el resto no cambia", () => {
    expect(permisoDe("/actividad")).toBe("/dashboard");
    expect(permisoDe("/empresas")).toBe("/leads");
    expect(permisoDe("/empresas/x")).toBe("/leads/x");
    expect(permisoDe("/empresasx")).toBe("/empresasx");
    expect(permisoDe("/unibox")).toBe("/unibox");
  });
  it("permisoDe ignora la query (Buscar leads = /leads/contactos?tab=buscar)", () => {
    expect(permisoDe("/leads/contactos?tab=buscar")).toBe("/leads/contactos");
    expect(permisoDe("/empresas?x=1")).toBe("/leads");
  });
});
