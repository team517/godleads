import { describe, expect, it } from "vitest";
import { companyLabel, identityOf, type UniboxContact } from "@/components/unibox/ContactIdentity";

const base: UniboxContact = {
  email: "ana@acme-corp.com", lead_id: "l1", custom_fields: { first_name: "Ana", company_name: "Acme Corp", website: "acme-corp.com", industry: "Logística", city: "Madrid", title: "CEO" },
  verification_status: "valid", lead_status: "replied", list_name: "Transporte",
  sent: 2, replied: 1, bounced: 0, failed: 0, campaigns: 1, received: 1, unsubscribed: false,
  first_sent_at: "2026-12-01T10:00:00Z", last_sent_at: "2026-12-05T10:00:00Z", last_replied_at: "2026-12-06T10:00:00Z", last_bounced_at: null,
  campaign_names: ["Empresas sector Logística"],
};

describe("identityOf", () => {
  it("usa el nombre del remitente y la empresa del lead", () => {
    const id = identityOf("Ana@Acme-Corp.com", "Ana Pérez", base);
    expect(id.name).toBe("Ana Pérez");
    expect(id.company).toBe("Acme Corp");
    expect(id.domain).toBe("acme-corp.com");
    expect(id.website).toBe("https://acme-corp.com");
    expect(id.title).toBe("CEO");
    expect(id.city).toBe("Madrid");
    expect(id.industry).toBe("Logística");
    expect(id.score?.level).toBe("high");
  });
  it("sin lead: empresa a partir del dominio y sin puntuación", () => {
    const id = identityOf("pepe.lopez@ferreteria-sol.es", "", null);
    expect(id.name).toBe("Pepe Lopez");
    expect(id.company).toBe("Ferreteria Sol");
    expect(id.website).toBe("https://ferreteria-sol.es");
    expect(id.score).toBeNull();
  });
  it("correo personal: sin logo ni web", () => {
    const id = identityOf("maria@gmail.com", "María", null);
    expect(id.personal).toBe(true);
    expect(id.website).toBeNull();
    expect(companyLabel("maria@gmail.com", null)).toBe("");
  });
  it("companyLabel prefiere la empresa del lead", () => {
    expect(companyLabel("ana@acme-corp.com", base)).toBe("Acme Corp");
    expect(companyLabel("x@acme-corp.com", null)).toBe("Acme Corp");
  });
});
