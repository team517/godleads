import { describe, expect, it } from "vitest";
import {
  asuntoRe, aUtc, conEsquemas, datosQueFaltan, destinoDe, dentroDeHorario, faltaEnEsquema, fechas, leeLectura, leeTexto, limpiaEsquema, pasoNuevo, plantillas, preguntaLectura,
  primerHueco, recoloca, rellena, rutaMia, sumaHilo, trozos, unDiaMas, type Esquema,
} from "../../supabase/functions/_shared/esquemas";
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

describe("escribirlo y que se dibuje", () => {
  it("entiende el texto del dueño tal cual", () => {
    const r = leeTexto("📞 Consulta interna\nPara cuando tiene que hablarlo con su socio\n* Día 3: Preguntar si lo han comentado.\n* Día 7: Ofrecer reunión conjunta.\n• Día 12 - Enviar PDF con información\nDía 18: Llamarle\nSi dice que sí → Pendiente de firma\nSi no contesta: sacarlo");
    expect(r.nombre).toBe("Consulta interna");
    expect(r.cuando).toBe("Tiene que hablarlo con su socio");
    expect(r.pasos).toEqual([{ dia: 3, tipo: "msg", nombre: "Preguntar si lo han comentado" }, { dia: 7, tipo: "meet", nombre: "Ofrecer reunión conjunta" }, { dia: 12, tipo: "pdf", nombre: "Enviar PDF con información" }, { dia: 18, tipo: "call", nombre: "Llamarle" }]);
    expect(r.dice).toEqual([{ si: "Dice que sí", va: "Pendiente de firma" }, { si: "No contesta", va: "sacarlo" }]);
  });
  it("sin nombre, con días repetidos o vacío no se rompe", () => {
    expect(leeTexto("Día 2: Uno\nDía 2: Dos")).toMatchObject({ nombre: "", pasos: [{ dia: 2 }, { dia: 3 }] });
    expect(leeTexto("")).toEqual({ nombre: "", cuando: "", pasos: [], dice: [] });
  });
  it("encuentra a dónde va cada camino", () => {
    const e = plan();
    expect(destinoDe("pendiente de FIRMA", e)).toBe(e[2].id);
    expect(destinoDe("ya es cliente", e)).toBe("cliente");
    expect(destinoDe("sacarlo", e)).toBe("fuera");
    expect(destinoDe("xyz", e)).toBeNull();
  });
});

describe("un esquema bien guardado", () => {
  it("los 4 de partida son válidos y sólo les falta el PDF del caso de éxito", () => {
    const e = plan();
    expect(e.map((x) => faltaEnEsquema(x))).toEqual([null, "Falta subir el PDF de «Caso de éxito».", null, null]);
    for (const x of e) { const l = limpiaEsquema(x, OWNER.id); expect(l.ok && l.esquema.pasos.length).toBe(x.pasos.length); expect(l.ok && l.esquema.caminos).toEqual(x.caminos); }
  });
  it("no deja colar el PDF de otra persona, días desordenados ni destinos inventados", () => {
    const l = limpiaEsquema({ nombre: "X", hora: "03:00", color: "rojo", pasos: [{ dia: 5, tipo: "pdf", texto: "a", adjuntos: [{ quien: "todos", ruta: `${uuid(9)}/abcdefgh12.pdf` }] }, { dia: 5, tipo: "raro", texto: "b" }], caminos: [{ si: "a", va: "nada" }, { tipo: "silencio", va: "fuera" }, { tipo: "silencio", va: "cliente" }] }, OWNER.id);
    expect(l).toMatchObject({ ok: true, esquema: { hora: "10:00", color: "k5", pasos: [{ dia: 5, adjuntos: [] }, { dia: 6, tipo: "msg" }], caminos: [{ tipo: "silencio", va: "fuera" }] } });
    expect(limpiaEsquema({ pasos: [] }, OWNER.id)).toMatchObject({ ok: false });
    expect(rutaMia(`${OWNER.id}/../otro/abcdefgh.pdf`, OWNER.id)).toBe(false);
  });
  it("sólo support y hello", () => { expect(["support@onepulso.online", "HELLO@onepulso.blog ", "otro@onepulso.online", ""].map(conEsquemas)).toEqual([true, true, false, false]); });
});

describe("datos y lectura", () => {
  it("rellena, dice lo que falta y lo pinta", () => {
    const e = { pasos: [pasoNuevo("meet", 1)] };
    expect(datosQueFaltan(e, { Nombre: "Ana", "Mi nombre": "Xavi" })).toEqual(["Enlace de reunión"]);
    expect(rellena("Hola {Nombre}, {X}", { Nombre: "Ana" })).toBe("Hola Ana, {X}");
    expect(trozos("Hola {Nombre} {X}", { Nombre: "Ana" })).toEqual([{ t: "Hola ", k: "" }, { t: "Ana", k: "dato" }, { t: " ", k: "" }, { t: "Falta: X", k: "falta" }]);
  });
  it("la cita sólo vale si está en el texto, la regla del comercial manda y las fechas tienen que ser futuras", () => {
    const e = plan(), q = preguntaLectura("Lo hablo con mi socio y te digo", e[1], e, "2026-12-31");
    expect(q.system).toContain("R1. Si Tiene que hablarlo con otra persona → E1");
    const l = (j: object) => leeLectura(JSON.stringify(j), "Lo hablo con mi socio y te digo", q.claves, e[1], "2026-12-31");
    expect(l({ punto: "E4", regla: "R1", cita: "lo hablo con mi socio", quien: "tu socio", fecha: "2020-01-01" })).toMatchObject({ va: e[0].id, cita: "Lo hablo con mi socio", quien: "tu socio", fecha: null, por: "Tiene que hablarlo con otra persona" });
    expect(l({ punto: "E2", cita: "quiero comprarlo ya" })).toMatchObject({ va: e[1].id, cita: "", por: null });
    expect(l({ punto: "E99" })).toBeNull();
    expect(leeLectura("no es json", "", q.claves, null, "2026-12-31")).toBeNull();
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
  const c = (await di(w, "carga")).body, esq = c.esquemas.find((x: Esquema) => x.nombre === nombre);
  w.t.esquemas_ajustes[0].enlace = "https://www.funnyleads.com/reunion"; w.t.esquemas_ajustes[0].mi_nombre = "Xavi";
  const r = await di(w, "empieza", { esquema_id: esq.id, personas: [{ email: "Ana@Brumavel.es", nombre: "Ana", empresa: "Brumavel", datos: { "Quién decide": "tu socio" } }], ...extra });
  return { w, r, esqs: c.esquemas as Esquema[], p: () => w.t.esquema_personas[0], ev: () => w.t.esquema_envios };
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
    const { w, p, ev, esqs } = await listo();
    w.ve("2027-01-04", "10:00"); await repasa(w.e);
    w.ia = () => JSON.stringify({ punto: "E3", regla: "R1", cita: "pásame el contrato", seguro: true });
    w.ve("2027-01-07", "09:30"); contesta(w, "Perfecto, pásame el contrato.\n\nEl lun, 4 ene 2027 a las 10:00, Xavi escribió:\n> Hola Ana"); await repasa(w.e);
    w.ve("2027-01-07", "10:05"); await repasa(w.e);
    expect(w.enviados).toHaveLength(1);
    expect(p()).toMatchObject({ estado: "esperando", motivo: "respuesta", respuesta: "Perfecto, pásame el contrato.", leida: true, lectura: { va: esqs[2].id, cita: "pásame el contrato" } });
    expect(w.avisos).toHaveLength(1);
    expect((await di(w, "elige", { id: p().id, va: esqs[2].id })).status).toBe(200);
    expect(p()).toMatchObject({ estado: "activo", esquema_nombre: "Pendiente de firma", respuesta: null, historial: [{ nombre: "Consulta interna", enviados: 1 }] });
    expect(ev().filter((x) => x.estado === "pendiente").map((x) => x.nombre)).toEqual(["¿Llegó el contrato?", "¿Alguna duda?", "Recordar la firma", "Llamarle"]);
    w.ve("2027-01-11", "10:00"); await repasa(w.e);
    expect(w.enviados[1].inReplyTo).toBe("r1@brumavel.es");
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
    w.ve("2027-01-18", "10:00"); await repasa(w.e);
    expect(p()).toMatchObject({ estado: "esperando", motivo: "fin" });
  });
  it("«si no contesta» sólo propone", async () => {
    const { w, p, ev, esqs } = await listo();
    w.t.esquemas.find((x) => x.id === esqs[0].id)!.caminos.push({ id: "s", tipo: "silencio", si: "", va: "fuera" });
    ev().forEach((x) => { x.estado = "enviado"; x.enviado_at = w.iso(); }); w.ve("2027-01-08", "10:00"); await repasa(w.e);
    expect(p()).toMatchObject({ estado: "esperando", motivo: "fin", lectura: { va: "fuera", por: "No contesta" } });
  });
  it("los PDF salen adjuntos; si falta uno no deja empezar", async () => {
    const x = await listo("Pendiente de decisión");
    expect(x.r).toMatchObject({ status: 400, body: { error: "Falta subir el PDF de «Caso de éxito»." } });
    const ruta = `${OWNER.id}/abcdefgh1234.pdf`, w = x.w, s = w.t.esquemas[1];
    s.pasos[1].adjuntos = [{ quien: "todos", ruta, nombre: "Caso.pdf" }];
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
