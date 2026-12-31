import { describe, expect, it } from "vitest";
import {
  asuntoRe, aUtc, conEsquemas, datosQueFaltan, dentroDeHorario, faltaEnEsquema, fechas, leeFlecha, leeRespuesta, plantillas, preguntaRespuesta,
  primerHueco, recoloca, rellena, rutaMia, sumaHilo, trozos, unDiaMas, type Esquema,
} from "../../supabase/functions/_shared/esquemas";
import { alDia, caja, cambia, deLinea, derivados, limpiaFlujo, pon, ponRespuesta, puedeFecha, quita, ruta, tramo, VACIO, type Flujo, type TipoCaja, type TipoOpcion } from "../../supabase/functions/_shared/esquemas-flujo";
import { inZone } from "../../supabase/functions/_shared/booking";
import { NOW, OWNER, mundo, uuid } from "./esquemas-mundo";
import { ACCIONES, repasa } from "../../supabase/functions/_shared/esquemas-motor";

const M = "Europe/Madrid", dia = (t: number) => { const z = inZone(t, M); return `${z.day} ${z.time}`; };
const T = (d: string, h = "09:00") => aUtc(d, h);
const plan = () => { let i = 0; return plantillas(() => uuid(++i)); };

describe("fechas", () => {
  it("a su hora de Madrid, nunca en fin de semana ni dos el mismo día", () => {
    // Jueves 31-12-2026. Día 3 = domingo → lunes 4; día 4 = lunes → martes 5.
    expect(fechas([{ dia: 3 }, { dia: 4 }, { dia: 12 }], "2026-12-31", "10:00", T("2026-12-31")).map(dia)).toEqual(["2027-01-04 10:00", "2027-01-05 10:00", "2027-01-12 10:00"]);
  });
  it("respeta el cambio de hora de marzo", () => {
    expect(new Date(aUtc("2027-03-26", "10:00")).toISOString()).toBe("2027-03-26T09:00:00.000Z");
    expect(new Date(aUtc("2027-03-29", "10:00")).toISOString()).toBe("2027-03-29T08:00:00.000Z");
  });
  it("lo de hoy que ya ha pasado sale enseguida; de noche o en sábado, el siguiente día laborable", () => {
    expect(dia(fechas([{ dia: 0 }], "2026-12-30", "10:00", T("2026-12-30", "15:00"))[0])).toBe("2026-12-30 15:01");
    expect(dia(primerHueco(T("2026-12-30", "22:00"), "10:00"))).toBe("2026-12-31 10:00");
    expect(dia(primerHueco(T("2027-01-02", "12:00"), "10:00"))).toBe("2027-01-04 10:00");
    expect(dia(primerHueco(T("2027-01-04", "06:00"), "10:00"))).toBe("2027-01-04 10:00");
    expect(dentroDeHorario(T("2027-01-02", "12:00"))).toBe(false);
  });
  it("al seguir después de una pausa mueve en bloque sólo si algo se había pasado", () => {
    const a = [T("2027-01-04", "10:00"), T("2027-01-08", "10:00")];
    expect(recoloca(a, T("2027-01-03"), "10:00")).toEqual(a);
    expect(recoloca(a, T("2027-01-13", "12:00"), "10:00").map(dia)).toEqual(["2027-01-14 10:00", "2027-01-18 10:00"]);
  });
  it("un día más tarde salta el fin de semana", () => { expect(dia(unDiaMas(T("2027-01-08", "10:00")))).toBe("2027-01-11 10:00"); });
});

const op = (f: Flujo, id: string, t: TipoOpcion) => caja(f, id)!.opciones.find((o) => o.tipo === t)!;
const mas = (f: Flujo, id: string | null, t: TipoOpcion, tipo: TipoCaja) => pon(f, id ? { caja: id, opcion: op(f, id, t).id } : null, tipo)!;

describe("un esquema bien guardado", () => {
  it("los 4 de partida pasan a ser cajas y flechas sin perder nada", () => {
    const e = plan();
    expect(e.map((x) => faltaEnEsquema(derivados(deLinea(x))))).toEqual([null, "Falta subir el PDF de «Enviar PDF».", null, null]);
    for (const x of e) {
      const f = deLinea(x), d = derivados(f);
      expect(d.pasos.map((k) => [k.dia, k.tipo, k.texto])).toEqual(x.pasos.map((k) => [k.dia, k.tipo, k.texto])); expect(d.pide_fecha).toBe(x.pide_fecha);
      expect(caja(f, f.raiz)!.opciones.filter((o) => o.a)).toHaveLength(x.caminos.length + 1); expect(limpiaFlujo(f, OWNER.id)).toEqual(f);
    }
    const f = deLinea(e[1]); expect(caja(f, f.raiz)!.opciones.map((o) => [o.tipo, o.texto])).toEqual([["si", ""], ["otra", "Tiene que hablarlo con otra persona"], ["silencio", ""], ["no", ""]]);
  });
  it("no deja colar el PDF de otra persona, círculos ni flechas a ningún sitio", () => {
    const a = mas(VACIO, null, "si", "pdf"), b = mas(a.f, a.id, "silencio", "msg"), f = cambia(b.f, a.id, { pdf: { quien: "todos", ruta: `${uuid(9)}/abcdefgh12.pdf` }, espera: 9999 });
    expect(caja(limpiaFlujo(f, OWNER.id)!, a.id)).toMatchObject({ pdf: { quien: "todos" }, espera: 365 }); expect(caja(limpiaFlujo(f, OWNER.id)!, a.id)!.pdf!.ruta).toBeUndefined();
    const lleva = (id: string, va: string) => cambia(b.f, id, { opciones: caja(b.f, id)!.opciones.map((o) => (o.tipo === "si" ? { ...o, a: va } : o)) });
    expect(limpiaFlujo(lleva(b.id, a.id), OWNER.id)).toBeNull(); expect(limpiaFlujo(lleva(b.id, "nada"), OWNER.id)).toBeNull();
    expect(limpiaFlujo({ raiz: "x", cajas: [] }, OWNER.id)).toBeNull(); expect(limpiaFlujo(null, OWNER.id)).toBeNull(); expect(limpiaFlujo(VACIO, OWNER.id)).toEqual(VACIO);
    expect(rutaMia(`${OWNER.id}/../otro/abcdefgh.pdf`, OWNER.id)).toBe(false);
  });
  it("«el día que te pida» sólo tras una respuesta o al empezar, nunca tras un silencio", () => {
    const a = mas(VACIO, null, "si", "msg"), b = mas(a.f, a.id, "silencio", "msg"), n = mas(b.f, a.id, "no", "msg");
    expect([a.id, b.id, n.id].map((x) => puedeFecha(n.f, x))).toEqual([true, false, true]);
    expect(caja(limpiaFlujo(cambia(n.f, b.id, { fecha: true }), OWNER.id)!, b.id)!.fecha).toBeUndefined();
  });
  it("los días de las flechas se van sumando; entre dos mensajes, al menos uno", () => {
    const a = mas(VACIO, null, "si", "msg"), b = mas(a.f, a.id, "silencio", "msg"), c = mas(b.f, b.id, "silencio", "fin"), f = cambia(cambia(c.f, a.id, { espera: 0 }), b.id, { espera: 0 });
    expect(tramo(f, a.id).pasos.map((x) => x.dia)).toEqual([0, 1]); expect(tramo(f, a.id).final?.id).toBe(c.id);
  });
  it("sólo support y hello", () => { expect(["support@onepulso.online", "HELLO@onepulso.blog ", "otro@onepulso.online", ""].map(conEsquemas)).toEqual([true, true, false, false]); });
});

describe("datos y lectura", () => {
  it("rellena, dice lo que falta y lo pinta", () => {
    const a = mas(VACIO, null, "si", "meet"), e = tramo(a.f, a.id);
    expect(datosQueFaltan(e, { Nombre: "Ana", "Mi nombre": "Xavi" })).toEqual(["Enlace de reunión"]);
    expect(rellena("Hola {Nombre}, {X}", { Nombre: "Ana" })).toBe("Hola Ana, {X}");
    expect(trozos("Hola {Nombre} {X}", { Nombre: "Ana" })).toEqual([{ t: "Hola ", k: "" }, { t: "Ana", k: "dato" }, { t: " ", k: "" }, { t: "Falta: X", k: "falta" }]);
  });
  it("a Funny se le dan las respuestas escritas por la persona, y la suya sólo vale si está entre ellas", () => {
    const a = mas(VACIO, null, "si", "msg"), f = ponRespuesta(a.f, a.id, "si dice que le parece caro", "call")!.f, os = caja(f, a.id)!.opciones, q = preguntaRespuesta("Se nos va de presupuesto", os, "¿Cómo lo ves?", "2026-12-31");
    expect(q.system).toContain("R2. Si el cliente dice o da a entender: «le parece caro»"); expect(q.user).toContain("¿Cómo lo ves?"); expect(Object.keys(q.claves)).toEqual(["R1", "R2", "R3"]);
    const l = (j: object) => leeRespuesta(JSON.stringify(j), "Se nos va de presupuesto", q.claves, "2026-12-31");
    expect(l({ camino: "R2", entiende: "Le parece caro", cita: "se nos va de presupuesto", fecha: "2020-01-01" })).toMatchObject({ opcion: os[1].id, cita: "Se nos va de presupuesto", fecha: null, seguro: true });
    expect(l({ camino: "NINGUNO", cita: "quiero comprarlo ya" })).toMatchObject({ opcion: null, cita: "" });
    expect(l({ camino: "R9" })).toBeNull(); expect(leeRespuesta("no es json", "", q.claves, "2026-12-31")).toBeNull();
  });
  it("Funny lee una flecha: lo que no vale se descarta y nunca se cuela un dato que no existe", () => {
    const es = [{ id: "e1", nombre: "Consulta interna" }], l = (j: object) => leeFlecha(JSON.stringify({ claro: true, si: "Si dice que es caro.", tipo: "otra", ve: "cree que es caro.", dias: null, fecha: false, hace: "mensaje", dicho: false, esquema: "", mensaje: "Hola {Nombre},\n\n¿Lo ajustamos?\n\n{Mi nombre}", ...j }), "x", es);
    expect(l({})).toMatchObject({ duda: null, l: { si: "Si dice que es caro", ve: "Cree que es caro", hace: "msg", mensaje: expect.stringContaining("¿Lo ajustamos?") } });
    expect(l({ mensaje: "Hola {Nombre}, tu descuento es {Descuento}" })).toMatchObject({ l: { mensaje: "" } }); expect(l({ hace: "reunion" })).toMatchObject({ l: { hace: "meet", mensaje: "" } });
    expect(l({ hace: "esquema", esquema: "consulta interna" })).toMatchObject({ l: { hace: "otro", esquema: "e1" } }); expect(l({ hace: "esquema", esquema: "No existe" })).toMatchObject({ l: { hace: "msg", esquema: null } });
    expect(l({ claro: false, duda: "" })).toMatchObject({ duda: expect.stringContaining("No lo he entendido") }); expect(l({ tipo: "raro" })).toBeNull(); expect(leeFlecha("no", "x", es)).toBeNull(); expect(l({ dias: 9999 })).toMatchObject({ l: { dias: 365 } });
  });
  it("hilo: asunto con un solo Re y la cadena sin repetir, con < > siempre", () => {
    expect(asuntoRe("RE: Re: Propuesta\r\nBcc: x@y.es")).toBe("Re: Propuesta Bcc: x@y.es");
    expect(sumaHilo("<a@x.es> b@x.es", "a@x.es", null)).toBe("<b@x.es> <a@x.es>");
  });
});

/* ── El motor, con una base de datos de mentira: no sale ningún correo ─────────────────────────── */
const di = async (w: ReturnType<typeof mundo>, action: string, b: object = {}) => ACCIONES[action](w.e, OWNER, b);
const listo = async (nombre = "Consulta interna", extra: object = {}) => {
  const w = mundo();
  const c = (await di(w, "carga")).body, esq = c.esquemas.find((x: Esquema) => x.nombre === nombre) as Esquema;
  w.t.esquemas_ajustes[0].enlace = "https://www.funnyleads.com/reunion"; w.t.esquemas_ajustes[0].mi_nombre = "Xavi";
  const r = await di(w, "empieza", { esquema_id: esq.id, personas: [{ email: "Ana@Brumavel.es", nombre: "Ana", empresa: "Brumavel", datos: { "Quién decide": "tu socio" } }], ...extra });
  return { w, r, esq, esqs: c.esquemas as Esquema[], p: () => w.t.esquema_personas[0], ev: () => w.t.esquema_envios };
};
const contesta = (w: ReturnType<typeof mundo>, texto: string, x: object = {}) => {
  const m = { id: uuid(500 + w.t.inbox_messages.length), user_id: OWNER.id, account_id: uuid(50), from_email: "ana@brumavel.es", subject: "Re: Propuesta", body_text: texto, body_html: null, message_id: `r${w.t.inbox_messages.length}@brumavel.es`, ref_chain: "", in_reply_to: "", received_at: w.iso(), created_at: w.iso(), auto_signal: null, ...x };
  w.t.inbox_messages.push(m); w.novedad("mensaje", m.id, m.created_at);
};

describe("motor", () => {
  it("la primera vez deja los 4 esquemas; si se borran no vuelven", async () => {
    const w = mundo(), a = (await di(w, "carga")).body;
    expect(a.esquemas.map((x: Esquema) => x.nombre)).toEqual(["Consulta interna", "Pendiente de decisión", "Pendiente de firma", "Retomar más adelante"]);
    await di(w, "borra", { id: a.esquemas[0].id });
    expect((await di(w, "carga")).body.esquemas).toHaveLength(3);
  });
  it("programa, y cada mensaje sale en su día, en el mismo hilo y desde el buzón de la conversación", async () => {
    const { w, r, p, ev } = await listo();
    expect(r.status).toBe(200);
    expect(ev().map((x) => dia(Date.parse(x.cuando)))).toEqual(["2027-01-04 10:00", "2027-01-07 10:00", "2027-01-12 10:00", "2027-01-18 10:00"]);
    await repasa(w.e); expect(w.enviados).toHaveLength(0);
    w.ve("2027-01-04", "10:00"); await repasa(w.e); await repasa(w.e);
    expect(w.enviados).toHaveLength(1);
    const c = w.enviados[0];
    expect(c).toMatchObject({ to: "ana@brumavel.es", subject: "Re: Propuesta", inReplyTo: "m1@brumavel.es" });
    expect(c.buzon.id).toBe(uuid(50));
    expect(c.html).toContain("comentar la propuesta con tu socio");
    expect(w.t.sent_emails).toHaveLength(1);
    w.ve("2027-01-07", "10:00"); await repasa(w.e);
    expect(w.enviados[1].inReplyTo).toBe(c.messageId);
    expect(w.enviados[1].references).toContain("<m1@brumavel.es>");
    expect(p().estado).toBe("activo");
  });
  it("cuando contesta se para todo, Funny propone y no sale nada hasta que se elige", async () => {
    const { w, p, ev, esq } = await listo();
    w.ve("2027-01-04", "10:00"); await repasa(w.e);
    w.ia = () => JSON.stringify({ camino: "R1", entiende: "Quiere el contrato", cita: "pásame el contrato", seguro: true });
    w.ve("2027-01-07", "09:30"); contesta(w, "Perfecto, pásame el contrato.\n\nEl lun, 4 ene 2027 a las 10:00, Xavi escribió:\n> Hola Ana"); await repasa(w.e);
    const si = op(esq.flujo, esq.flujo.raiz!, "si");
    // Pueden pasar días: sin que la persona confirme, no sale nada ni cambia de caja.
    for (const d of ["2027-01-07", "2027-01-08", "2027-01-12", "2027-01-29"]) { w.ve(d, "10:05"); await repasa(w.e); }
    expect(w.enviados).toHaveLength(1);
    expect(p()).toMatchObject({ estado: "esperando", motivo: "respuesta", respuesta: "Perfecto, pásame el contrato.", leida: true, lectura: { opcion: si.id, cita: "pásame el contrato" } });
    expect(w.avisos).toHaveLength(1);
    w.ve("2027-01-07", "10:05");
    expect((await di(w, "elige", { id: p().id, opcion: "inventada" })).status).toBe(400);
    expect(await di(w, "elige", { id: p().id, opcion: si.id, respuesta_id: uuid(1) })).toMatchObject({ status: 409 });
    expect((await di(w, "elige", { id: p().id, opcion: si.id, respuesta_id: p().respuesta_id })).status).toBe(200);
    expect(p()).toMatchObject({ estado: "activo", esquema_nombre: "Pendiente de firma", respuesta: null, historial: [{ nombre: "Consulta interna", enviados: 1 }] });
    expect(ev().filter((x) => x.estado === "pendiente").map((x) => x.tipo)).toEqual(["msg", "msg", "msg", "call"]);
    w.ve("2027-01-11", "10:00"); await repasa(w.e);
    expect(w.enviados[1].inReplyTo).toBe("r1@brumavel.es");
  });
  it("una ruta escrita por la persona: se propone, se confirma y sale lo de esa caja", async () => {
    const { w, p, ev, esq } = await listo(), r = ponRespuesta(esq.flujo, esq.flujo.raiz!, "dice que es caro", "msg")!, f = cambia(r.f, r.id, { espera: 2, texto: "Hola {Nombre}, vemos el precio" });
    expect((await di(w, "guarda", { esquema: { ...esq, flujo: f } })).status).toBe(200);
    w.ve("2027-01-04", "10:00"); await repasa(w.e);
    w.ia = () => JSON.stringify({ camino: "R3", cita: "se nos va" }); contesta(w, "Uf, se nos va de precio"); await repasa(w.e);
    expect(caja(f, f.raiz)!.opciones.find((o) => o.id === p().lectura.opcion)!.texto).toBe("dice que es caro");
    await di(w, "elige", { id: p().id, opcion: p().lectura.opcion });
    expect(ev().filter((x) => x.estado === "pendiente").map((x) => [x.texto, dia(Date.parse(x.cuando))])).toEqual([["Hola {Nombre}, vemos el precio", "2027-01-06 10:00"]]);
  });
  it("fuera de la oficina: no se pone en amarillo y espera a que vuelva", async () => {
    const { w, p, ev } = await listo();
    w.ve("2027-01-04", "10:00"); await repasa(w.e);
    contesta(w, "Estaré fuera de la oficina hasta el 15 de enero.", { auto_signal: "auto-submitted:auto-replied" }); await repasa(w.e);
    expect(p().estado).toBe("activo");
    expect(p().aviso).toContain("fuera hasta");
    expect(Date.parse(ev()[1].cuando)).toBeGreaterThan(T("2027-01-15", "00:00"));
    expect(w.avisos).toHaveLength(0);
  });
  it("reunión reservada o correo que no existe: se para", async () => {
    for (const [que, motivo] of [["reunion", "reunion"], ["rebote", "error"]]) {
      const { w, p } = await listo();
      w.novedad(que, null, w.iso(60_000)); w.ve("2027-01-04", "10:00"); await repasa(w.e);
      expect(p()).toMatchObject({ estado: "esperando", motivo }); expect(w.enviados).toHaveLength(0);
    }
  });
  it("si no se puede mirar si han contestado, no se envía nada", async () => {
    const { w } = await listo();
    w.roto = true; w.ve("2027-01-04", "10:00");
    await expect(repasa(w.e)).rejects.toThrow(); expect(w.enviados).toHaveLength(0);
  });
  it("un corte a medias nunca se repite solo; un fallo claro sí se reintenta", async () => {
    const a = await listo();
    a.w.respuesta = { ok: false, error: "timeout", uncertain: true }; a.w.ve("2027-01-04", "10:00"); await repasa(a.w.e); await repasa(a.w.e);
    expect(a.w.enviados).toHaveLength(1); expect(a.p()).toMatchObject({ estado: "esperando", motivo: "error" });
    a.w.respuesta = { ok: true }; await di(a.w, "sigue", { id: a.p().id });
    expect(a.ev()[0].estado).toBe("saltado"); expect(a.p().estado).toBe("activo");
    const b = await listo();
    b.w.respuesta = { ok: false, error: "connect timeout" }; b.w.ve("2027-01-04", "10:00"); await repasa(b.w.e);
    expect(b.ev()[0]).toMatchObject({ estado: "pendiente", intentos: 1 });
    b.w.respuesta = { ok: true }; b.w.ve("2027-01-04", "10:11"); await repasa(b.w.e);
    expect(b.ev()[0].estado).toBe("enviado");
  });
  it("si la función se cortó enviando, avisa y no repite", async () => {
    const { w, p, ev } = await listo();
    ev()[0].estado = "enviando"; ev()[0].updated_at = w.iso(); w.ve("2027-01-04", "10:00"); await repasa(w.e);
    expect(w.enviados).toHaveLength(0); expect(ev()[0].estado).toBe("error"); expect(p().motivo).toBe("error");
  });
  it("la llamada no envía nada: amarillo, y al marcarla sigue", async () => {
    const { w, p, ev } = await listo("Pendiente de firma");
    ev().slice(0, 3).forEach((x) => { x.estado = "enviado"; x.enviado_at = w.iso(); });
    w.ve("2027-01-12", "10:00"); await repasa(w.e);
    expect(p()).toMatchObject({ estado: "esperando", motivo: "llamada" }); expect(w.enviados).toHaveLength(0);
    await di(w, "sigue", { id: p().id });
    expect(ev()[3].estado).toBe("hecho"); expect(p().estado).toBe("activo");
    w.ve("2027-01-14", "10:00"); await repasa(w.e); expect(p().estado).toBe("activo");
    w.ve("2027-01-18", "10:00"); await repasa(w.e);
    expect(p()).toMatchObject({ estado: "esperando", motivo: "fin" });
  });
  it("tras la llamada, elegir qué te ha dicho la da por hecha", async () => {
    const { w, p, ev, esq } = await listo("Pendiente de firma");
    ev().slice(0, 3).forEach((x) => { x.estado = "enviado"; x.enviado_at = w.iso(); }); w.ve("2027-01-12", "10:00"); await repasa(w.e);
    await di(w, "elige", { id: p().id, opcion: op(esq.flujo, esq.flujo.raiz!, "si").id });
    expect(p().estado).toBe("cliente"); expect(ev()[3].estado).toBe("hecho");
  });
  it("«No contesta» es lo único que avanza solo: se acaba, o pasa al otro esquema sin dar vueltas para siempre", async () => {
    const monta = async (tipo: TipoCaja, x: object = {}) => {
      const a = await listo(), n = mas(VACIO, null, "si", "msg"), z = mas(n.f, n.id, "silencio", tipo);
      await di(a.w, "guarda", { esquema: { ...a.esq, flujo: cambia(cambia(z.f, n.id, { texto: "Hola {Nombre}", espera: 1 }), z.id, { espera: 2, ...x }) } });
      await di(a.w, "elige", { id: a.p().id, caja: n.id }); a.w.ve("2027-01-01", "10:00"); await repasa(a.w.e); expect(a.w.enviados).toHaveLength(1); return { ...a, fin: z.id };
    };
    const a = await monta("fin"); a.w.ve("2027-01-04", "09:00"); await repasa(a.w.e); expect(a.p().estado).toBe("activo");
    a.w.ve("2027-01-04", "10:00"); await repasa(a.w.e); expect(a.p()).toMatchObject({ estado: "fuera", caja: a.fin }); expect(a.w.avisos).toHaveLength(0);
    const w = mundo(), firma = (await di(w, "carga")).body.esquemas[2].id; expect(firma).toBeTruthy();
    const b = await monta("otro"); const o = b.esqs[2]; b.w.t.esquemas.find((k) => k.id === b.esq.id)!.flujo.cajas.at(-1).esquema = o.id;
    b.w.ve("2027-01-04", "10:00"); await repasa(b.w.e); expect(b.p()).toMatchObject({ estado: "activo", esquema_id: o.id }); expect(b.ev().filter((x) => x.estado === "pendiente")).toHaveLength(4);
    // «Pendiente de firma» vuelve al primero si no contesta: la segunda vez pregunta.
    const vuelve = b.w.t.esquemas.find((k) => k.id === o.id)!, c = vuelve.flujo.cajas.find((k: { tipo: string }) => k.tipo === "call"), y = pon(vuelve.flujo, { caja: c.id, opcion: op(vuelve.flujo, c.id, "silencio").id }, "otro")!; vuelve.flujo = cambia(y.f, y.id, { esquema: b.esq.id });
    b.ev().filter((x) => x.estado === "pendiente").forEach((x) => { x.estado = "hecho"; x.enviado_at = b.w.iso(); }); await di(b.w, "pausa", { id: b.p().id }); await di(b.w, "sigue", { id: b.p().id });
    b.w.ve("2027-01-08", "10:00"); await repasa(b.w.e); expect(b.p()).toMatchObject({ estado: "esperando", motivo: "fin" }); expect(b.p().aviso).toContain("Ya ha pasado por ahí");
  });
  it("cambiar el esquema no toca a quien está dentro hasta que se pide, y respeta lo ya enviado y lo escrito para él", async () => {
    const { w, p, ev, esq } = await listo(), sil = (f: Flujo, id: string) => op(f, id, "silencio").a!, uno = esq.flujo.raiz!, dos = sil(esq.flujo, uno), tres = sil(esq.flujo, dos);
    w.ve("2027-01-04", "10:00"); await repasa(w.e);
    await di(w, "texto", { id: p().id, envio: ev()[2].id, texto: "Sólo para Ana" });
    const f = cambia(cambia(quita(esq.flujo, dos), tres, { espera: 2, texto: "Nuevo" }), sil(esq.flujo, tres), { texto: "Último nuevo" }), pend = () => ev().filter((x) => x.estado === "pendiente").map((x) => [x.texto, dia(Date.parse(x.cuando))]);
    await di(w, "guarda", { esquema: { ...esq, flujo: f } }); expect(pend()).toHaveLength(3); expect(alDia(f, ev() as never)).toBe(false);
    expect((await di(w, "actualiza", { id: esq.id })).body).toEqual({ hechas: 1, fallan: [] });
    expect(pend()).toEqual([["Sólo para Ana", "2027-01-06 10:00"], ["Último nuevo", "2027-01-12 10:00"]]); expect(alDia(f, ev() as never)).toBe(true); expect(ev()[0].estado).toBe("enviado");
    expect((await di(w, "actualiza", { id: esq.id })).body.hechas).toBe(0);
  });
  it("borrar un esquema para a quien está dentro", async () => {
    const { w, p, ev, esq } = await listo(); await di(w, "borra", { id: esq.id });
    expect(p().estado).toBe("fuera"); expect(ev().every((x) => x.estado === "cancelado")).toBe(true);
  });
  it("una flecha a otro esquema entra en su primera caja; si no lleva a nada, se dice", async () => {
    const { w, p, esq, esqs } = await listo(), r = ruta(esqs, esq.id, op(esq.flujo, esq.flujo.raiz!, "si").a)!;
    expect(r).toMatchObject({ esquema: esqs[2].id, caja: esqs[2].flujo.raiz, fin: null });
    expect((await di(w, "elige", { id: p().id, caja: "nada" })).body.error).toContain("no lleva a ningún sitio");
  });
  it("los PDF salen adjuntos; si falta uno no deja empezar", async () => {
    const x = await listo("Pendiente de decisión");
    expect(x.r).toMatchObject({ status: 400, body: { error: "Falta subir el PDF de «Enviar PDF»." } });
    const ruta = `${OWNER.id}/abcdefgh1234.pdf`, w = x.w, s = w.t.esquemas[1];
    s.flujo = cambia(s.flujo, s.flujo.cajas.find((c: { tipo: string }) => c.tipo === "pdf").id, { pdf: { quien: "todos", ruta, nombre: "Caso.pdf", bytes: 9 } });
    expect((await di(w, "empieza", { esquema_id: s.id, personas: [{ email: "ana@brumavel.es", nombre: "Ana", empresa: "Brumavel" }] })).status).toBe(200);
    w.ve("2027-01-08", "10:00"); await repasa(w.e); w.ve("2027-01-11", "10:00"); await repasa(w.e);
    expect(w.enviados.map((c) => c.attachments.map((a: { filename: string }) => a.filename))).toEqual([[], ["Caso.pdf"]]);
  });
  it("retomar pide fecha; varios a la vez avisa de los que no pueden y no salen todos de golpe", async () => {
    const w = mundo(), e = (await di(w, "carga")).body.esquemas; w.t.esquemas_ajustes[0] = { ...w.t.esquemas_ajustes[0], enlace: "https://x.es/r", mi_nombre: "Xavi" };
    const g = (n: string, x = {}) => ({ email: `${n}@brumavel.es`, nombre: n, empresa: "B", asunto: "Hola", account_id: uuid(50), ...x });
    expect((await di(w, "empieza", { esquema_id: e[3].id, personas: [g("a")] })).body.error).toContain("fecha");
    const r = (await di(w, "empieza", { esquema_id: e[3].id, inicio: "2027-02-01", personas: [g("a"), g("b"), g("c", { empresa: "" }), g("a"), { email: "mal" }] })).body;
    expect(r.hechas).toHaveLength(2); expect(r.fallan.map((f: { error: string }) => f.error)).toEqual(["Falta: Empresa.", "El correo no está bien escrito."]);
    expect(w.t.esquema_envios.filter((x) => x.orden === 1).map((x) => dia(Date.parse(x.cuando)))).toEqual(["2027-02-01 10:00", "2027-02-01 10:03"]);
    expect((await di(w, "empieza", { esquema_id: e[3].id, inicio: "2027-02-01", personas: [g("a")] })).body.error).toContain("Ya tiene");
  });
  it("enviar ahora, más tarde, pausar, cambiar el texto y sacarlo", async () => {
    const { w, p, ev } = await listo(), id = p().id;
    w.ve("2027-01-02", "23:00");
    expect((await di(w, "ya", { id })).status).toBe(200); expect(w.enviados).toHaveLength(1);
    await di(w, "tarde", { id }); expect(dia(Date.parse(ev()[1].cuando))).toBe("2027-01-08 10:00");
    await di(w, "pausa", { id }); w.ve("2027-01-13", "10:00"); await repasa(w.e); expect(w.enviados).toHaveLength(1);
    expect((await di(w, "texto", { id, envio: ev()[0].id, texto: "x" })).body.error).toContain("ya ha salido");
    expect((await di(w, "texto", { id, envio: ev()[1].id, texto: "Hola {Otra}" })).body.error).toContain("Otra");
    await di(w, "texto", { id, envio: ev()[1].id, texto: "Hola {Nombre}, cambio" });
    await di(w, "sigue", { id }); w.ve("2027-01-14", "10:00"); await repasa(w.e); expect(w.enviados[1].html).toContain("Hola Ana, cambio");
    await di(w, "elige", { id, va: "cliente" }); expect(p().estado).toBe("cliente"); expect(ev().filter((x) => x.estado === "pendiente")).toHaveLength(0);
  });
  it("si acaba de contestar, «Enviar ahora» no envía", async () => {
    const { w, p } = await listo(); w.ve("2027-01-04", "09:00"); contesta(w, "Hola, lo vemos");
    expect(await di(w, "ya", { id: p().id })).toMatchObject({ status: 409 }); expect(w.enviados).toHaveLength(0);
  });
  it("nadie toca los clientes ni los esquemas de otra cuenta", async () => {
    const { w, p, esqs } = await listo(), otro = { id: uuid(77), email: "hello@onepulso.blog" };
    for (const a of ["elige", "pausa", "sigue", "tarde", "ya", "datos"]) expect((await ACCIONES[a](w.e, otro, { id: p().id, va: "fuera" })).status).toBe(400);
    await ACCIONES.borra(w.e, otro, { id: esqs[0].id });
    expect(p().estado).toBe("activo"); expect(w.t.esquemas.find((x) => x.id === esqs[0].id)!.archivado_at).toBeNull();
  });
  it("no escribe a quien está en no contactar", async () => {
    const { w, p } = await listo(); w.t.blocklist.push({ id: "b", user_id: OWNER.id, value: "brumavel.es" }); w.ve("2027-01-04", "10:00"); await repasa(w.e);
    expect(w.enviados).toHaveLength(0); expect(p().motivo).toBe("error"); expect(NOW).toBeTruthy();
  });
});
