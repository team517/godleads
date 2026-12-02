// Subir contactos desde Excel (02-12-2026): un .xlsx real (hecho aquí con fflate) llega al importador
// como texto con tabuladores y el lector de LinkedIn reconoce perfil, correo y móvil.
import { describe, expect, it } from "vitest";
import { strToU8, zipSync } from "fflate";
import { cellText, readContactsFile, rowsToTsv } from "@/lib/spreadsheet";
import { parseLeadsText } from "@/lib/linkedin";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;");
function xlsx(rows: (string | number)[][]): Uint8Array {
  const col = (i: number) => String.fromCharCode(65 + i);
  const sheet = `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${
    rows.map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => typeof v === "number"
      ? `<c r="${col(ci)}${ri + 1}"><v>${v}</v></c>`
      : `<c r="${col(ci)}${ri + 1}" t="inlineStr"><is><t>${esc(v)}</t></is></c>`).join("")}</row>`).join("")
  }</sheetData></worksheet>`;
  return zipSync({
    "[Content_Types].xml": strToU8(`<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`),
    "_rels/.rels": strToU8(`<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`),
    "xl/workbook.xml": strToU8(`<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Contactos" sheetId="1" r:id="rId1"/></sheets></workbook>`),
    "xl/_rels/workbook.xml.rels": strToU8(`<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`),
    "xl/worksheets/sheet1.xml": strToU8(sheet),
  });
}

describe("contactos desde Excel", () => {
  it("celdas: números enteros sin decimales, fechas, y sin tabuladores ni saltos", () => {
    expect(cellText(34600112233)).toBe("34600112233");
    expect(cellText(new Date("2026-12-02T10:00:00Z"))).toBe("2026-12-02");
    expect(cellText("Hola\tqué\ntal ")).toBe("Hola qué tal");
    expect(cellText(null)).toBe("");
    expect(rowsToTsv([["a", "b"], [null, ""], ["c", 1]])).toBe("a\tb\nc\t1");
  });

  it("un .xlsx con perfil, correo y móvil sirve para una campaña de LinkedIn de tres canales", async () => {
    const bytes = xlsx([
      ["Nombre", "Empresa", "LinkedIn", "Email", "Móvil"],
      ["Laura Martín", "Transportes Ibérica", "https://www.linkedin.com/in/laura-martin-123", "laura@example.test", 34600112233],
      ["Pedro Gil", "Gil & Hijos", "https://www.linkedin.com/in/pedro-gil", "", ""],
    ]);
    const file = new File([bytes], "contactos.xlsx", { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
    const text = await readContactsFile(file);
    expect(text.split("\n")).toHaveLength(3);
    const r = parseLeadsText(text);
    expect(r.rows).toHaveLength(2);
    expect(r.rows[0]).toMatchObject({ url: "https://www.linkedin.com/in/laura-martin-123", email: "laura@example.test", phone: "34600112233", company_name: "Transportes Ibérica" });
    expect(r.rows[1].company_name).toBe("Gil & Hijos");
  });

  it("CSV con punto y coma (el que exporta Excel en español) y con comas: mismos datos", async () => {
    const semi = "﻿Nombre;Empresa;LinkedIn;Email;Móvil\nLaura Martín;Transportes Ibérica;https://www.linkedin.com/in/laura-martin-123;laura@example.test;+34 600 11 22 33\n";
    const comma = "linkedin_url,first_name,company_name,email,phone\nhttps://www.linkedin.com/in/laura-martin-123,Laura,\"Transportes Ibérica, S.L.\",laura@example.test,600112233\n";
    const a = parseLeadsText(await readContactsFile(new File([semi], "contactos.csv", { type: "text/csv" })));
    const b = parseLeadsText(await readContactsFile(new File([comma], "contactos.csv", { type: "text/csv" })));
    expect(a.rows[0]).toMatchObject({ url: "https://www.linkedin.com/in/laura-martin-123", email: "laura@example.test" });
    expect(a.rows[0].phone).toMatch(/600 ?11 ?22 ?33|600112233/);
    expect(b.rows[0]).toMatchObject({ url: "https://www.linkedin.com/in/laura-martin-123", email: "laura@example.test", phone: "600112233" });
  });

  it("un .xls antiguo pide guardarlo como .xlsx o CSV; un CSV se lee tal cual", async () => {
    await expect(readContactsFile(new File(["x"], "viejo.xls"))).rejects.toThrow(/\.xlsx o CSV/);
    expect(await readContactsFile(new File(["a,b\n1,2"], "c.csv", { type: "text/csv" }))).toBe("a,b\n1,2");
  });
});
