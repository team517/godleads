// @vitest-environment node
// El Excel que descarga Funny Verified se vuelve a abrir con el lector de Excel de la app.
import { expect, it } from "vitest";
import { readSheet } from "read-excel-file/node";
import { hacerXlsx, letra } from "@/lib/xlsx-write";

it("se abre, y no cambia acentos, símbolos ni ceros a la izquierda", async () => {
  const filas = [["nombre", "email", "teléfono"], ["José & <b> \"x\"", "a@x.es", "00034600"], ["", "b\u0001@x.es", "1/2"]];
  const b = Buffer.from(await (await hacerXlsx(filas)).arrayBuffer());
  expect(await readSheet(b)).toEqual([filas[0], filas[1], [null, "b@x.es", "1/2"]]);
});
it("las columnas se llaman como en Excel", () => expect([0, 25, 26, 701, 702].map(letra)).toEqual(["A", "Z", "AA", "ZZ", "AAA"]));
