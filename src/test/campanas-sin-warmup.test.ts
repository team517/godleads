import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

// La regla de la pestaña "Campañas" vive en la base de datos (inbox_campaign_match_compute).
// Petición del dueño (27-12-2026): sólo leads que están EN una campaña, su dominio o una variación.
const sql = readFileSync("supabase/migrations/20261227190000_campanas_sin_warmup.sql", "utf8");

describe("pestaña Campañas sin warm-up", () => {
  it("citar uno de nuestros buzones ya no basta para entrar en Campañas", () => {
    expect(sql).toContain("z.w in ('hilo','lead','dominio','marca','asunto')");
    expect(sql).toContain("then 'ajeno'");
    expect(sql).not.toContain("then 'responde'");
  });
  it("lead y dominio salen de campaign_leads o de envíos de campaña, no de cualquier lead de la base", () => {
    expect(sql).not.toMatch(/exists \(select 1 from leads l where/);
    expect(sql).toContain("delete from _icm_email t where t.campaign_id is null;");
    expect(sql).toContain("delete from _icm_domain t where t.campaign_id is null;");
    expect(sql).toContain("delete from _icm_brand t where t.campaign_id is null;");
  });
  it("la regla sigue cerrada a los usuarios", () => {
    expect(sql).toContain("revoke all on function public.inbox_campaign_match_compute(uuid, uuid[]) from public, anon, authenticated;");
  });
});
