import { describe, expect, it } from "vitest";
import { findEmailColumn, withEmailHeader } from "@/lib/email-column";
import { parseCSVToObjects } from "@/lib/csv-parser";
import { prepararCsv } from "@/lib/ia-mod-csv";
import { buildImport, guessMap, parseCsv } from "@/lib/crm";
import { resultRows } from "@/components/leads/LeadOrdersAdmin";

const col = (headers: string[], rows: string[][]) => { const i = findEmailColumn(headers, rows.length, (r, c) => rows[r]?.[c]); return i < 0 ? null : headers[i]; };

// Export de Apollo pasado por MillionVerifier: «personal_email» vacía antes de «email», y el estado aparte.
const MV = "id,first_name,last_name,personal_email,email,quality,result,free,role,email_status,linkedin_url,organization_linkedin_description\n"
  + Array.from({ length: 5 }, (_, i) => `${i},Ana${i},Gil,,ana${i}@example.test,good,ok,no,no,VALID,https://linkedin.com/in/ana${i},Escríbenos a hola@example.test`).join("\n");

describe("columna de los correos", () => {
  it("archivo de MillionVerifier: usa «email», no la personal vacía ni el estado", () => {
    const p = parseCsv(MV);
    expect(col(p.headers, p.rows)).toBe("email");
    const r = parseCSVToObjects(MV) as { rows: Record<string, string>[] };
    expect(r.rows.map((x) => x.email)).toEqual([0, 1, 2, 3, 4].map((i) => `ana${i}@example.test`));
    expect(r.rows[0].email_status).toBe("VALID");
  });
  it("CRM: el mismo archivo entra entero y con el LinkedIn de la persona", () => {
    const p = parseCsv(MV); const plan = buildImport(p, guessMap(p));
    expect(plan).toMatchObject({ invalid: 0, duplicatesInFile: 0 });
    expect(plan.valid).toHaveLength(5);
    expect(plan.valid[0]).toMatchObject({ email: "ana0@example.test", linkedin: "https://linkedin.com/in/ana0" });
  });
  it("se llame como se llame la columna", () => {
    for (const h of ["Work Email", "Correo electrónico", "E-mail", "Contacto"]) {
      const r = parseCSVToObjects(`Nombre,${h}\nAna,ana@example.test\nLuis,luis@example.test\n`) as { rows: Record<string, string>[] };
      expect(r.rows.map((x) => x.email), h).toEqual(["ana@example.test", "luis@example.test"]);
    }
  });
  it("la de trabajo antes que la personal, salvo que esté casi vacía", () => {
    expect(col(["personal_email", "work_email"], [["a@x.com", "a@y.com"], ["b@x.com", "b@y.com"]])).toBe("work_email");
    expect(col(["personal_email", "work_email"], [["a@x.com", ""], ["b@x.com", ""], ["c@x.com", "c@y.com"]])).toBe("personal_email");
  });
  it("«email» vacía y los correos en otra: se intercambian los nombres, sin perder columnas", () => {
    expect(withEmailHeader(["email", "work_email"], [["", "a@y.com"]])).toEqual(["work_email", "email"]);
  });
  it("un correo suelto en una descripción no la convierte en la columna de correos", () => {
    expect(col(["empresa", "descripcion"], [["A", "escribe a a@x.com"], ["B", "nada"]])).toBeNull();
    expect(parseCSVToObjects("empresa,ciudad\nA,Madrid\n")).toEqual({ error: expect.stringMatching(/correos/) });
  });
  it("pedidos y adjuntos de la IA usan el mismo criterio", () => {
    expect(resultRows(MV, false).rows).toHaveLength(5);
    expect(prepararCsv(MV)).toMatchObject({ kind: "leads", descartadas: 0 });
  });
});
