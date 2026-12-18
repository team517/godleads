import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { canUseLinkedIn, planIncludesChannels } from "@/lib/linkedin";
import { canUseWhatsApp } from "@/lib/whatsapp";
import { channelsAllowedForUser, planIncludesChannels as serverPlan } from "../../supabase/functions/_shared/channel-plans";

// 01-12-2026: el plan Starter (26 €) no incluye LinkedIn ni WhatsApp; Growth y Scale sí; el equipo siempre.
describe("LinkedIn y WhatsApp según el plan", () => {
  it("Starter no; Growth y Scale (y el plan a medida, que va como Scale) sí", () => {
    expect(planIncludesChannels("starter")).toBe(false);
    expect(planIncludesChannels("free")).toBe(false);
    expect(planIncludesChannels(null)).toBe(false);
    expect(planIncludesChannels("growth")).toBe(true);
    expect(planIncludesChannels("scale")).toBe(true);
  });
  it("el equipo los ve siempre, aunque no tenga plan", () => {
    expect(canUseLinkedIn("hello@onepulso.blog", "free")).toBe(true);
    expect(canUseWhatsApp("Hello@OnePulso.blog", undefined)).toBe(true);
    // 05-12-2026: support@ y equipo@ también (cuentas de la agencia, acceso a todo).
    expect(canUseLinkedIn("support@onepulso.online", "free")).toBe(true);
    expect(canUseWhatsApp("equipo@onepulso.online", null)).toBe(true);
  });
  it("02-12-2026: abierto a clientes Growth/Scale; con Starter o sin plan, nunca", () => {
    expect(canUseLinkedIn("cliente@example.test", "starter")).toBe(false);
    expect(canUseWhatsApp("cliente@example.test", null)).toBe(false);
    expect(canUseWhatsApp("cliente@example.test", "growth")).toBe(true);
    expect(canUseLinkedIn("cliente@example.test", "scale")).toBe(true);
  });
  it("en el servidor: además del plan, tiene que estar en vigor", () => {
    expect(serverPlan("growth", "active")).toBe(true);
    expect(serverPlan("scale", "trialing")).toBe(true);
    expect(serverPlan("growth", "canceled")).toBe(false);
    expect(serverPlan("starter", "active")).toBe(false);
  });
  it("channelsAllowedForUser mira el correo del equipo y, si no, el plan del usuario", async () => {
    const db = (email: string, ent: { tier: string; status: string } | null) => ({
      auth: { admin: { getUserById: async () => ({ data: { user: { email } } }) } },
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: ent }) }) }) }),
    });
    expect(await channelsAllowedForUser(db("hello@onepulso.blog", null), "u1")).toBe(true);
    expect(await channelsAllowedForUser(db("a@example.test", { tier: "starter", status: "active" }), "u2")).toBe(false);
    expect(await channelsAllowedForUser(db("a@example.test", { tier: "growth", status: "active" }), "u3")).toBe(true);
    expect(await channelsAllowedForUser(db("support@onepulso.online", null), "u4")).toBe(true);
    // Admin por rol, sin plan: también.
    const roleDb = {
      auth: { admin: { getUserById: async () => ({ data: { user: { email: "x@example.test" } } }) } },
      from: (t: string) => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: t === "user_roles" ? { role: "admin" } : null }) }) }) }),
    };
    expect(await channelsAllowedForUser(roleDb, "u5")).toBe(true);
  });
  it("la web pública no enseña planes de pago ni WhatsApp (18-12-2026: precios = formulario de propuesta)", () => {
    const pages = ["index", "buscar-leads", "agentes-ia", "campanas", "precios", "formacion", "partners"];
    for (const p of pages) {
      const html = readFileSync(`landing-src/web/${p}.html`, "utf-8");
      expect(html.toLowerCase()).not.toContain("whatsapp");
      // Los precios de los planes antiguos (26 / 65 / 420 €); «126 €» de comisión de partners sí puede salir.
      expect(html, p).not.toMatch(/(^|[^0-9.,])(26|65|420) ?€/);
    }
    expect(readFileSync("landing-src/web/precios.html", "utf-8")).toContain("Recibir mi propuesta");
  });
});
