import { describe, expect, it } from "vitest";
import { parseLeadsText, publicIdFromUrl } from "@/lib/linkedin";
import { cleanCompanyName, cleanFirstName, invitesLeftToday } from "../../supabase/functions/_shared/linkedin";

describe("parseLeadsText (CSV de contactos)", () => {
  it("CSV de Apollo: usa linkedin_url (la persona), no organization_linkedin_url (la empresa)", () => {
    const csv = [
      "id,first_name,last_name,name,title,linkedin_url,organization_name,organization_linkedin_url",
      'SL-1,Mikel,Ogara,Mikel Ogara,Project Manager,https://www.linkedin.com/in/mikel-ogara-67800866,"Erhardt, S.L.U.",https://www.linkedin.com/company/erhardt',
    ].join("\n");
    const r = parseLeadsText(csv);
    expect(r.columns).toMatchObject({ url: "linkedin_url", first_name: "first_name", last_name: "last_name", company_name: "organization_name", title: "title" });
    expect(r.rows).toHaveLength(1);
    expect(publicIdFromUrl(r.rows[0].url)).toBe("mikel-ogara-67800866");
    expect(r.rows[0].company_name).toBe("Erhardt, S.L.U.");
  });

  it("aguanta comillas, comas y saltos de línea dentro de una celda", () => {
    const csv = 'linkedin_url,first_name,organization_name,organization_linkedin_description\n' +
      'https://linkedin.com/in/ana-lopez,Ana,"Logística ""Norte""","Empresa de transporte.\nCon sede en Bilbao, desde 1990"\n' +
      'https://linkedin.com/in/pedro-gil,Pedro,Transgil,Otra';
    const r = parseLeadsText(csv);
    expect(r.rows.map((x) => publicIdFromUrl(x.url))).toEqual(["ana-lopez", "pedro-gil"]);
    expect(r.rows[0].company_name).toBe('Logística "Norte"');
  });

  it("separador ; y cabeceras en español, con nombre completo", () => {
    const r = parseLeadsText("Nombre completo;Empresa;Perfil LinkedIn\r\nLaura Martín;Transportes Iberia;https://es.linkedin.com/in/laura-martin/\r\n");
    expect(r.columns).toMatchObject({ full_name: "Nombre completo", company_name: "Empresa", url: "Perfil LinkedIn" });
    expect(r.rows[0]).toMatchObject({ full_name: "Laura Martín", company_name: "Transportes Iberia" });
  });

  it("lista de enlaces sin cabecera, y columna de perfil con nombre raro detectada por su contenido", () => {
    expect(parseLeadsText("https://www.linkedin.com/in/a-b\nhttps://www.linkedin.com/in/c-d").rows).toHaveLength(2);
    const r = parseLeadsText("first_name,Enlace del contacto,company\nAna,https://www.linkedin.com/in/ana-1,Acme\nLuis,https://www.linkedin.com/in/luis-2,Beta");
    expect(r.columns.url).toBe("Enlace del contacto");
    expect(r.rows).toHaveLength(2);
  });

  it("en un CSV solo cuentan los enlaces de perfil reales", () => {
    const r = parseLeadsText(["linkedin_url,first_name", "https://www.linkedin.com/in/ana-1,Ana", "sin-enlace,Luis", "https://acme.com,Eva"].join("\n"));
    expect(r.rows).toHaveLength(1);
    expect(r.skipped).toBe(2);
  });

  it("sin columna de perfil: no inventa contactos", () => {
    const r = parseLeadsText("first_name,email,company\nAna,ana@acme.com,Acme");
    expect(r.rows).toHaveLength(0);
    expect(r.withHeader).toBe(true);
  });
});

describe("cleanCompanyName / cleanFirstName", () => {
  it("empresa sin forma jurídica ni eslogan", () => {
    expect(cleanCompanyName("Erhardt, S.L.U.")).toBe("Erhardt");
    expect(cleanCompanyName("Transportes Fernandez Renedo,s.L")).toBe("Transportes Fernandez Renedo");
    expect(cleanCompanyName("Grupo Ronco - Operadores Logísticos")).toBe("Grupo Ronco");
    expect(cleanCompanyName("TRANSPORTES IBERIA SA")).toBe("Transportes Iberia");
    expect(cleanCompanyName("MRW")).toBe("MRW");
    expect(cleanCompanyName("")).toBe("");
  });
  it("nombre de pila usable", () => {
    expect(cleanFirstName("MIKEL")).toBe("Mikel");
    expect(cleanFirstName("J.")).toBe("");
    expect(cleanFirstName("Ana María")).toBe("Ana María");
    expect(cleanFirstName("info@acme.com")).toBe("");
  });
});

describe("invitesLeftToday (anti-bloqueos)", () => {
  it("rampa las dos primeras semanas", () => {
    expect(invitesLeftToday({ daily: 20, weekly: 80, sentToday: 0, sentWeek: 0, daysSinceFirstInvite: null })).toBe(10);
    expect(invitesLeftToday({ daily: 20, weekly: 80, sentToday: 3, sentWeek: 10, daysSinceFirstInvite: 9 })).toBe(12);
    expect(invitesLeftToday({ daily: 20, weekly: 80, sentToday: 5, sentWeek: 30, daysSinceFirstInvite: 30 })).toBe(15);
  });
  it("tope semanal y máximo de Unipile", () => {
    expect(invitesLeftToday({ daily: 20, weekly: 80, sentToday: 2, sentWeek: 78, daysSinceFirstInvite: 30 })).toBe(2);
    expect(invitesLeftToday({ daily: 20, weekly: 80, sentToday: 0, sentWeek: 80, daysSinceFirstInvite: 30 })).toBe(0);
    expect(invitesLeftToday({ daily: 80, weekly: 200, sentToday: 0, sentWeek: 0, daysSinceFirstInvite: 60 })).toBe(50);
  });
});
