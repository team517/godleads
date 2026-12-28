import { describe, expect, it } from "vitest";
import { cuentaEncaja, firmaDeCuenta, hayReparto, leerRemitentes, repartoDe, versionesDeCuenta } from "@/lib/version-senders";
import { gruposDeCuentas, moverRemitente, type VersionReparto } from "@/components/campaigns/VersionSenders";

/* «Carla solo puede enviar la versión A y Carol solo la versión B, sin equivocarse» (28-12-2026). */
const carla = { id: "1", email: "carla@a.com", first_name: "Carla", last_name: "Ruiz", tags: ["ES"] };
const carla2 = { id: "2", email: "carla.r@b.com", first_name: "carla ", last_name: "Ruiz", tags: [] };
const carol = { id: "3", email: "carol@a.com", first_name: "Carol", last_name: "Vega", tags: ["UK"] };
const xavi = { id: "4", email: "xavi@a.com", first_name: "Xavi", last_name: "", tags: [] };
const paso = { senders: { names: ["Carla"] }, variants: [{ body: "B", senders: { names: ["Carol"] } }] };

describe("qué versión envía cada cuenta", () => {
  it("Carla sólo la A, Carol sólo la B, y quien no está en ninguna no envía", () => {
    expect(versionesDeCuenta(paso, carla)).toEqual([0]);
    expect(versionesDeCuenta(paso, carla2)).toEqual([0]);
    expect(versionesDeCuenta(paso, carol)).toEqual([1]);
    expect(versionesDeCuenta(paso, xavi)).toEqual([]);
  });
  it("mil envíos al azar: jamás se cruza una versión", () => {
    const cuentas = [carla, carla2, carol, xavi];
    for (let i = 0; i < 1000; i++) {
      const c = cuentas[i % 4], v = versionesDeCuenta(paso, c);
      if (!v.length) { expect(c).toBe(xavi); continue; }
      const x = v[Math.floor(Math.random() * v.length)];
      expect(x).toBe(c === carol ? 1 : 0);
    }
  });
  it("sin remitentes todo sigue igual: cualquier cuenta, cualquier versión", () => {
    const libre = { variants: [{ body: "B" }, { body: "C", tag_filter: null }] };
    expect(hayReparto(libre)).toBe(false);
    expect(versionesDeCuenta(libre, xavi)).toEqual([0, 1, 2]);
    expect(versionesDeCuenta({ senders: {}, variants: null }, xavi)).toEqual([0]);
  });
  it("con la A libre: Carol sólo la suya y los demás la A", () => {
    const p = { variants: [{ body: "B", senders: { names: ["Carol"] } }] };
    expect(versionesDeCuenta(p, carol)).toEqual([1]);
    expect(versionesDeCuenta(p, carla)).toEqual([0]);
  });
  it("la etiqueta antigua sigue valiendo, por etiqueta exacta sin mirar mayúsculas", () => {
    const p = { variants: [{ body: "B", tag_filter: "uk" }] };
    expect(versionesDeCuenta(p, carol)).toEqual([1]);
    expect(versionesDeCuenta(p, carla)).toEqual([0]);
  });
  it("su versión vacía no se rellena con la de otra persona: no envía", () => {
    expect(versionesDeCuenta({ senders: { names: ["Carla"] }, variants: [{ body: " ", senders: { names: ["Carol"] } }] }, carol)).toEqual([]);
  });
  it("«Carla» no es «Carlota» ni «Carl»; sin acentos ni mayúsculas sí es la misma", () => {
    const r = leerRemitentes({ names: ["Mário Gil"] })!;
    expect(cuentaEncaja(r, { first_name: "mario", last_name: "gil" })).toBe(true);
    expect(cuentaEncaja(r, { first_name: "Mario", last_name: "López" })).toBe(false);
    expect(cuentaEncaja({ names: ["Carla"] }, { first_name: "Carlota" })).toBe(false);
    expect(cuentaEncaja({ names: ["Carla"] }, { first_name: "" })).toBe(false);
  });
  it("la firma distingue a Carla de Carol en toda la secuencia y junta a las dos cuentas de Carla", () => {
    const pasos = [paso, { variants: [] }];
    expect(firmaDeCuenta(pasos, carla)).toBe(firmaDeCuenta(pasos, carla2));
    expect(firmaDeCuenta(pasos, carla)).not.toBe(firmaDeCuenta(pasos, carol));
  });
});

describe("la ventana de elegir", () => {
  const vs: VersionReparto[] = [{ slot: 0, label: "A", senders: { names: ["Carla"] }, body: "a" }, { slot: 1, label: "B", senders: null, body: "b" }];
  it("elegir a alguien que ya enviaba otra versión lo mueve; volver a pulsarlo lo quita", () => {
    const m = moverRemitente(vs, 1, "names", "Carla");
    expect(m.map((v) => v.senders)).toEqual([null, { names: ["Carla"] }]);
    expect(moverRemitente(m, 1, "names", "carla").map((v) => v.senders)).toEqual([null, null]);
  });
  it("junta las cuentas por persona", () => {
    expect(gruposDeCuentas([carla, carla2, carol, xavi]).nombres.map((x) => [x.nombre, x.n])).toEqual([["Carla", 2], ["Carol", 1], ["Xavi", 1]]);
  });
  it("cuenta el reparto y quién se queda fuera", () => {
    const r = repartoDe(paso, [carla, carla2, carol, xavi]);
    expect(r.porVersion.map((x) => x.length)).toEqual([2, 1]);
    expect(r.sinVersion).toEqual([xavi]);
  });
});
