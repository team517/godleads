import { describe, expect, it } from "vitest";
import { ALTO, alto, ancho, aplica, caja, cambiaTipo, entendido, enTuTexto, limpiaFlujo, quitaOpcion, salidas, cambia, coloca, elecciones, ejemplo, falta, FILA, movida, ordena, otraOpcion, padre, pon, puedeUnir, quita, titulo, une, VACIO, type Flujo, type TipoCaja, type TipoOpcion } from "../../supabase/functions/_shared/esquemas-flujo";

const op = (f: Flujo, id: string, t: TipoOpcion) => ({ caja: id, opcion: caja(f, id)!.opciones.find((o) => o.tipo === t)!.id });
const mas = (f: Flujo, id: string | null, t: TipoOpcion, tipo: TipoCaja) => pon(f, id ? op(f, id, t) : null, tipo)!;
const chocan = (f: Flujo) => {
  const { pos } = coloca(f), l = f.cajas.map((c) => ({ c, p: pos.get(c.id)! })), r: string[] = [];
  l.forEach((a, i) => l.slice(i + 1).forEach((b) => { if (Math.abs(a.p.x - b.p.x) < (ancho(a.c) + ancho(b.c)) / 2 && a.p.y < b.p.y + alto(b.c) && b.p.y < a.p.y + alto(a.c)) r.push(`${titulo(f, a.c)}/${titulo(f, b.c)}`); }));
  return r;
};

describe("la pizarra de esquemas", () => {
  it("se crea de cero: un follow-up con Sí, No y No contesta", () => {
    const a = mas(VACIO, null, "si", "msg"), b = mas(a.f, a.id, "silencio", "msg"), c = mas(b.f, a.id, "si", "meet"), d = mas(c.f, a.id, "no", "fin");
    expect(d.f.cajas.map((x) => titulo(d.f, x))).toEqual(["Follow-up 1", "Follow-up 2", "Proponer reunión", "Se acaba"]);
    expect(caja(d.f, a.id)!.opciones.map((o) => o.tipo)).toEqual(["si", "silencio", "no"]);
    expect(caja(d.f, c.id)!.espera).toBe(0); expect(caja(d.f, b.id)!.espera).toBe(3);
  });
  it("meter algo en medio no pierde lo que ya había", () => {
    const a = mas(VACIO, null, "si", "msg"), b = mas(a.f, a.id, "silencio", "msg"), m = pon(b.f, op(b.f, a.id, "silencio"), "pdf")!;
    expect(padre(m.f, b.id)!.caja.id).toBe(m.id); expect(padre(m.f, b.id)!.opcion.tipo).toBe("silencio");
    expect(pon(b.f, op(b.f, a.id, "silencio"), "fin")).toBeNull();
    const r = pon(b.f, null, "call")!; expect(r.f.raiz).toBe(r.id); expect(padre(r.f, a.id)!.caja.id).toBe(r.id);
  });
  it("quitar una caja une lo de antes con lo de después", () => {
    const a = mas(VACIO, null, "si", "msg"), b = mas(a.f, a.id, "silencio", "msg"), s = mas(b.f, b.id, "si", "meet"), c = mas(s.f, b.id, "silencio", "msg"), q = quita(c.f, b.id);
    expect(q.cajas.map((x) => x.id)).toEqual([a.id, c.id]); expect(padre(q, c.id)!.caja.id).toBe(a.id);
    expect(quita(a.f, a.id)).toEqual({ raiz: null, cajas: [] });
  });
  it("unir con otra caja, pero nunca hacia atrás (le escribiría en bucle)", () => {
    const a = mas(VACIO, null, "si", "msg"), b = mas(a.f, a.id, "silencio", "msg"), s = mas(b.f, a.id, "si", "meet");
    expect(puedeUnir(s.f, op(s.f, b.id, "si"), a.id)).toBe(false); expect(puedeUnir(s.f, op(s.f, b.id, "si"), b.id)).toBe(false);
    const u = une(s.f, op(s.f, b.id, "si"), s.id); expect(coloca(u).flechas).toHaveLength(3); expect(chocan(u)).toEqual([]);
  });
  it("si una caja no dice qué pasa con «Sí», vale lo de la anterior", () => {
    const a = mas(VACIO, null, "si", "msg"), b = mas(a.f, a.id, "silencio", "msg"), s = mas(b.f, a.id, "si", "meet");
    const e = elecciones(s.f, b.id); expect(e.map((x) => [x.opcion.tipo, x.opcion.a])).toEqual([["si", s.id]]);
    const f = otraOpcion(s.f, a.id, "Lo tiene que hablar"), g = pon(f, { caja: a.id, opcion: caja(f, a.id)!.opciones.find((o) => o.tipo === "otra")!.id }, "msg")!.f;
    expect(elecciones(g, b.id).map((x) => x.opcion.tipo)).toEqual(["si", "otra"]);
    // Dentro de la rama del «Sí» no se arrastran las respuestas de antes.
    expect(elecciones(g, s.id).every((x) => x.opcion.a === null)).toBe(true);
  });
  it("las cajas no se pisan nunca, por grande que sea el esquema", () => {
    let f = ejemplo(); expect(chocan(f)).toEqual([]);
    let n = 7; const azar = () => (n = (n * 16807) % 2147483647) / 2147483647, T: TipoCaja[] = ["msg", "msg", "pdf", "meet", "call", "fin", "cliente", "otro"];
    for (let k = 0; k < 60 && f.cajas.length < 40; k++) {
      const libres = f.cajas.flatMap((c) => c.opciones.filter((o) => !o.a).map((o) => ({ caja: c.id, opcion: o.id }))), h = libres[Math.floor(azar() * libres.length)];
      f = pon(f, h, T[Math.floor(azar() * T.length)])!.f; if (k % 9 === 0) f = otraOpcion(f, h.caja, `Respuesta ${k}`);
      expect(chocan(f)).toEqual([]);
    }
    expect(f.cajas).toHaveLength(40); expect(pon(f, null, "msg")).toBeNull();
  });
  it("mover una caja arrastra lo que cuelga; «Ordenar» lo deja como estaba", () => {
    const a = mas(VACIO, null, "si", "msg"), b = mas(a.f, a.id, "silencio", "msg"), f = cambia(b.f, a.id, { dx: 50, dy: 20 }), p = coloca(f).pos;
    expect(p.get(a.id)).toEqual({ x: 50, y: 20 }); expect(p.get(b.id)).toEqual({ x: 50, y: FILA + 20 }); expect(movida(f)).toBe(true);
    expect(coloca(ordena(f)).pos.get(b.id)).toEqual({ x: 0, y: FILA }); expect(ALTO).toBeLessThan(FILA);
  });
  describe("lo que escribes en una flecha", () => {
    const base = mas(VACIO, null, "si", "msg"), L = { si: "Si dice que es caro", tipo: "otra" as TipoOpcion, ve: "Cree que el precio es alto", dias: null, fecha: false, hace: "msg" as TipoCaja, dicho: false, esquema: null, mensaje: "Hola {Nombre},\n\n¿Lo ajustamos?\n\n{Mi nombre}" };
    const escribe = (f: Flujo, l: object, op = "nueva1") => { const r = aplica(otraOpcion(f, base.id, "lo que sea", op), base.id, op, { ...L, ...l }); if (typeof r === "string") throw new Error(r); return { ...r, o: caja(r.f, base.id)!.opciones.find((o) => o.id === op)! }; };
    it("sólo se ven las flechas que has puesto tú", () => {
      expect(salidas(caja(base.f, base.id)!)).toEqual([]); expect(coloca(base.f).flechas).toEqual([]);
      const r = escribe(base.f, {}); expect(salidas(caja(r.f, base.id)!).map(enTuTexto)).toEqual(["Si dice que es caro"]);
    });
    it("Funny pone el tick, crea lo que pasa entonces y con su mensaje", () => {
      const r = escribe(base.f, {}); expect(entendido(r.o)).toBe("Cree que el precio es alto"); expect(caja(r.f, r.nueva)).toMatchObject({ tipo: "msg", texto: L.mensaje, espera: 0 });
      expect(entendido({ ...r.o, texto: "Si dice otra cosa" })).toBeNull();
    });
    it("«si no contesta en 4 días» sigue solo a los 4 días, y sólo puede haber una", () => {
      const r = escribe(base.f, { si: "Si no contesta", tipo: "silencio", ve: "No responde", dias: 4 });
      expect(caja(r.f, r.nueva)!.espera).toBe(4); expect(caja(r.f, base.id)!.opciones.filter((o) => o.tipo === "silencio").map((o) => o.id)).toEqual(["nueva1"]);
      expect(() => escribe(r.f, { tipo: "silencio" }, "nueva2")).toThrow("Ya tienes otra flecha");
      expect(caja(escribe(base.f, { tipo: "silencio", dias: 0 }).f, null)).toBeFalsy(); expect(escribe(base.f, { tipo: "silencio", dias: 0 }).f.cajas[1].espera).toBeGreaterThan(0);
    });
    it("cambiar la frase no toca lo que ya habías montado, salvo que digas qué hacer", () => {
      const a = escribe(base.f, {}), f = cambia(a.f, a.nueva!, { texto: "Mi mensaje" }), va = (l: object) => { const r = aplica(f, base.id, "nueva1", { ...L, ...l }); return caja((r as { f: Flujo }).f, a.nueva)!; };
      expect(va({ si: "Si se le va de precio" })).toMatchObject({ tipo: "msg", texto: "Mi mensaje" });
      expect(va({ hace: "pdf", dicho: true })).toMatchObject({ tipo: "pdf", texto: "Mi mensaje" }); expect(va({ hace: "call", dicho: true }).tipo).toBe("call");
    });
    it("al guardar se queda lo entendido, y si la frase cambió ya no vale", () => {
      const r = escribe(base.f, {}), g = limpiaFlujo(r.f, "yo")!; expect(entendido(caja(g, base.id)!.opciones.find((o) => o.id === "nueva1")!)).toBe(L.ve);
      const malo = structuredClone(r.f); caja(malo, base.id)!.opciones.find((o) => o.id === "nueva1")!.texto = "Si dice otra cosa";
      expect(caja(limpiaFlujo(malo, "yo")!, base.id)!.opciones.find((o) => o.id === "nueva1")!.lee).toBeUndefined();
    });
    it("quitar una flecha deja siempre la de silencio lista; una caja con cosas debajo no pasa a ser un final", () => {
      const r = escribe(base.f, { tipo: "silencio", dias: 3 }), q = quitaOpcion(r.f, base.id, "nueva1"); expect(q.cajas).toHaveLength(1); expect(caja(q, base.id)!.opciones.filter((o) => o.tipo === "silencio")).toHaveLength(1);
      expect(cambiaTipo(r.f, base.id, "fin")).toBe(r.f); expect(caja(cambiaTipo(r.f, r.nueva!, "fin"), r.nueva)).toMatchObject({ tipo: "fin", opciones: [] });
    });
  });
  it("avisa de lo que falta", () => {
    const a = mas(VACIO, null, "si", "pdf"); expect(falta(caja(a.f, a.id)!)).toBe("Falta el PDF");
    expect(falta(caja(cambia(a.f, a.id, { pdf: { quien: "persona" } }), a.id)!)).toBeNull(); expect(falta(caja(cambia(a.f, a.id, { texto: " " }), a.id)!)).toBe("Falta el mensaje");
  });
});
