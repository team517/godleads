import { describe, expect, it } from "vitest";
import { aUtc, type Esquema } from "../../supabase/functions/_shared/esquemas";
import { alDia, enInicio, enQueCaja, INICIO, limpiaFlujo, olvidaPdf, PRIMERO, quita, type Flujo } from "../../supabase/functions/_shared/esquemas-flujo";
import { ACCIONES, repasa } from "../../supabase/functions/_shared/esquemas-motor";
import { inZone } from "../../supabase/functions/_shared/booking";
import { mundo, NOW, OWNER, uuid } from "./esquemas-mundo";

/* El primer correo sale del esquema y de él cuelga todo (02-01-2027). Datos inventados; no sale ningún correo. */
/* eslint-disable @typescript-eslint/no-explicit-any */
const EVA = "eva@lumbre.test", TEXTO = { asunto: "Propuesta para {Empresa}", texto: "Hola {Nombre},\n\nTe paso la propuesta.\n\n{Mi nombre}" };
const cuando = (s: any) => { const z = inZone(Date.parse(s.cuando), "Europe/Madrid"); return `${z.day} ${z.time}`; };
const ruta = (n: number) => `${OWNER.id}/propuesta-${n}.pdf`;
/** «Pendiente de firma»: mensajes a los 2, 5, 8 días y una llamada. Hoy es jueves 31-12-2026, 11:00. */
const prepara = async () => {
  const w = mundo(), di = (a: string, b: object = {}) => ACCIONES[a](w.e, OWNER, b);
  const esq = ((await di("carga")).body.esquemas as Esquema[]).find((x) => x.nombre === "Pendiente de firma")!;
  const empieza = (b: object = {}, p: object = {}) => di("empieza", { esquema_id: esq.id, primero: TEXTO, personas: [{ email: EVA, nombre: "Eva Lago", empresa: "Lumbre", account_id: uuid(50), ...p }], ...b });
  return { w, di, esq, empieza, p: () => w.t.esquema_personas[0], ev: () => w.t.esquema_envios.filter((x) => x.estado !== "cancelado").sort((a, b) => a.orden - b.orden) };
};

describe("esquemas: el primer correo", () => {
  it("sale en el momento, con su asunto, sus datos y su PDF, y abre la conversación", async () => {
    const { w, empieza, p, ev } = await prepara();
    const r = await empieza({ primero: { ...TEXTO, pdf: { quien: "persona" } } }, { pdfs: { [PRIMERO]: { ruta: ruta(1), nombre: "Propuesta Lumbre.pdf", bytes: 9 } } });
    expect(r).toMatchObject({ status: 200, body: { enviado: true, aviso: null } });
    expect(w.enviados).toHaveLength(1);
    expect(w.enviados[0]).toMatchObject({ to: EVA, subject: "Propuesta para Lumbre", inReplyTo: null, references: null, attachments: [{ filename: "Propuesta Lumbre.pdf", mime: "application/pdf" }] });
    expect(w.enviados[0].html).toContain("Hola Eva,");
    expect(p()).toMatchObject({ estado: "activo", asunto: "Re: Propuesta para Lumbre", hilo_id: w.enviados[0].messageId });
    expect(ev().map((x) => [x.orden, x.caja === PRIMERO, x.estado])).toEqual([[0, true, "enviado"], [1, false, "pendiente"], [2, false, "pendiente"], [3, false, "pendiente"], [4, false, "pendiente"]]);
  });
  it("los follow-ups van en ese mismo hilo y se cuentan desde que salió", async () => {
    const { w, empieza, ev } = await prepara(); await empieza();
    // Día 2 = sábado → lunes 4; día 5 = martes 5; día 8 = viernes 8.
    expect(ev().slice(1, 4).map(cuando)).toEqual(["2027-01-04 10:00", "2027-01-05 10:00", "2027-01-08 10:00"]);
    w.ve("2027-01-04", "10:00"); await repasa(w.e); w.ve("2027-01-05", "10:00"); await repasa(w.e);
    const [a, b, c] = w.enviados;
    expect([b.subject, b.inReplyTo]).toEqual(["Re: Propuesta para Lumbre", a.messageId]);
    expect([c.subject, c.inReplyTo]).toEqual(["Re: Propuesta para Lumbre", b.messageId]);
    expect(c.references).toContain(a.messageId); expect(c.references).toContain(b.messageId);
  });
  it("aunque haya otras conversaciones, abre una nueva", async () => {
    const { w, empieza, p } = await prepara();
    await empieza({}, { email: "ana@brumavel.es", hilo: "propuesta" });
    expect(w.enviados[0].inReplyTo).toBeNull(); expect(p().asunto).toBe("Re: Propuesta para Lumbre");
  });
  it("en sábado y de noche también sale si dices «ahora», y el siguiente nunca ese día", async () => {
    const { w, empieza, ev } = await prepara(); w.ve("2027-01-02", "23:00"); await empieza();
    expect(w.enviados).toHaveLength(1); expect(cuando(ev()[1])).toBe("2027-01-04 10:00");
  });
  it("si el primer follow-up es «enseguida», igualmente espera al día siguiente", async () => {
    const { w, empieza, ev } = await prepara();
    const f = w.t.esquemas.find((x) => x.nombre === "Pendiente de firma")!.flujo; f.cajas.find((c: any) => c.id === f.raiz).espera = 0;
    w.ve("2027-01-04", "09:00"); await empieza();
    expect(cuando(ev()[1])).toBe("2027-01-05 10:00");
  });
  it("con día y hora: espera, sale a esa hora y los follow-ups cuentan desde ahí", async () => {
    const { w, empieza, ev } = await prepara();
    expect((await empieza({ sale: { dia: "2027-01-06", hora: "17:00" } })).body.enviado).toBeNull();
    expect(w.enviados).toHaveLength(0); expect(ev().slice(0, 2).map(cuando)).toEqual(["2027-01-06 17:00", "2027-01-08 10:00"]);
    w.ve("2027-01-06", "16:59"); await repasa(w.e); expect(w.enviados).toHaveLength(0);
    w.ve("2027-01-06", "17:00"); await repasa(w.e); expect(w.enviados).toHaveLength(1);
  });
  it("«Enviar ahora» antes de su día adelanta también los follow-ups", async () => {
    const { w, di, empieza, p, ev } = await prepara(); await empieza({ sale: { dia: "2027-01-20", hora: "10:00" } });
    w.ve("2027-01-05", "12:00"); expect((await di("ya", { id: p().id })).status).toBe(200);
    expect(w.enviados).toHaveLength(1); expect(cuando(ev()[1])).toBe("2027-01-07 10:00");
  });
  it("si contesta al primero se para, y se puede elegir por dónde sigue", async () => {
    const { w, di, empieza, p, esq } = await prepara(); await empieza();
    w.t.inbox_messages.push({ id: uuid(70), user_id: OWNER.id, account_id: uuid(50), from_email: EVA, subject: "Re: Propuesta para Lumbre", body_text: "Me encaja, adelante", message_id: "<r1@lumbre.test>", ref_chain: "", received_at: w.iso(6e4), created_at: w.iso(6e4) });
    w.novedad("mensaje", uuid(70), w.iso(6e4), EVA); w.ve("2027-01-04", "10:00"); await repasa(w.e);
    expect(w.enviados).toHaveLength(1); expect(p()).toMatchObject({ estado: "esperando", motivo: "respuesta" });
    expect(enQueCaja(p() as any, w.t.esquema_envios as any)).toBe(esq.flujo.raiz);
    const si = esq.flujo.cajas.find((c) => c.id === esq.flujo.raiz)!.opciones.find((o) => o.tipo !== "silencio" && o.a)!;
    expect((await di("elige", { id: p().id, opcion: si.id, respuesta_id: uuid(70) })).status).toBe(200);
  });
  it("si escribe él antes de que salga, no le llega y se sigue en lo suyo", async () => {
    const { w, empieza, p } = await prepara(); await empieza({ sale: { dia: "2027-01-06", hora: "17:00" } });
    w.t.inbox_messages.push({ id: uuid(71), user_id: OWNER.id, account_id: uuid(50), from_email: EVA, subject: "¿Hablamos?", body_text: "Hola", message_id: "<h1@lumbre.test>", ref_chain: "", received_at: w.iso(6e4), created_at: w.iso(6e4) });
    w.novedad("mensaje", uuid(71), w.iso(6e4), EVA); w.ve("2027-01-06", "17:00"); await repasa(w.e);
    expect(w.enviados).toHaveLength(0); expect(p()).toMatchObject({ estado: "esperando", asunto: "Re: ¿Hablamos?", hilo_id: "<h1@lumbre.test>" });
  });
  it("no empieza si falta algo, y lo dice", async () => {
    const { w, empieza } = await prepara(), e = async (b: object, p?: object) => (await empieza(b, p)).body.error;
    expect(await e({ primero: { ...TEXTO, asunto: " " } })).toBe("Falta el asunto del primer correo.");
    expect(await e({ primero: { ...TEXTO, texto: "" } })).toBe("Falta el mensaje del primer correo.");
    expect(await e({ primero: { ...TEXTO, asunto: "Para {Ciudad}" } })).toBe("Falta: Ciudad.");
    expect(await e({ primero: { ...TEXTO, pdf: { quien: "persona" } } })).toBe("Falta el PDF de «Primer correo».");
    expect(await e({ primero: { ...TEXTO, pdf: { quien: "todos", ruta: `${uuid(2)}/de-otra-persona.pdf` } } })).toBe("Falta el PDF de «Primer correo».");
    expect(await e({ sale: { dia: "2026-12-30", hora: "10:00" } })).toMatch(/ya ha pasado/);
    expect(await e({ sale: { dia: "2027-01-05", hora: "" } })).toMatch(/Elige qué día/);
    expect(await e({}, { account_id: uuid(99) })).toMatch(/desde qué buzón/);
    expect(w.enviados).toHaveLength(0); expect(w.t.esquema_personas).toHaveLength(0);
  });
  it("si no sale a la primera, lo dice y lo reintenta sin repetirlo", async () => {
    const { w, empieza, ev } = await prepara(); w.respuesta = { ok: false, error: "timeout" };
    expect((await empieza()).body).toMatchObject({ enviado: false, aviso: expect.stringMatching(/10 minutos/) });
    w.respuesta = { ok: true }; w.ve("2026-12-31", "11:10"); await repasa(w.e);
    expect(w.enviados).toHaveLength(2); expect(ev()[0].estado).toBe("enviado");
    await repasa(w.e); expect(w.enviados).toHaveLength(2);
  });
  it("varios: el primero ya y los demás cada 3 minutos; los de después de las 20:00, otro día", async () => {
    const { w, di, esq } = await prepara(), personas = Array.from({ length: 4 }, (_, i) => ({ email: `p${i}@lumbre.test`, nombre: `P${i} X`, empresa: `E${i}`, account_id: uuid(50) }));
    w.ve("2027-01-04", "19:56"); const r = await di("empieza", { esquema_id: esq.id, primero: TEXTO, personas });
    expect(r.body.hechas).toHaveLength(4); expect(w.enviados.map((x) => x.subject)).toEqual(["Propuesta para E0"]);
    w.ve("2027-01-04", "19:59"); await repasa(w.e); w.ve("2027-01-04", "20:02"); await repasa(w.e); w.ve("2027-01-04", "20:05"); await repasa(w.e);
    expect(w.enviados).toHaveLength(2);
    w.ve("2027-01-05", "08:00"); await repasa(w.e); w.ve("2027-01-05", "08:01"); await repasa(w.e); expect(w.enviados).toHaveLength(4);
    // El que salió un día más tarde, sus follow-ups también.
    const suyo = w.t.esquema_envios.filter((x) => x.persona_id === w.t.esquema_personas[2].id && x.orden === 1)[0]; expect(cuando(suyo).slice(0, 10)).toBe("2027-01-07");
  });
  it("cambiar el esquema no quita el primer correo que aún no ha salido", async () => {
    const { w, di, empieza, esq, ev } = await prepara(); await empieza({ sale: { dia: "2027-01-06", hora: "17:00" } });
    const f: Flujo = structuredClone(esq.flujo); f.cajas.find((c) => c.id === f.raiz)!.espera = 5;
    expect(alDia(f, ev() as any)).toBe(false);
    await di("guarda", { esquema: { ...esq, flujo: f } }); expect((await di("actualiza", { id: esq.id })).body.hechas).toBe(1);
    expect(ev().slice(0, 2).map((x) => [x.caja === PRIMERO, x.estado, cuando(x)])).toEqual([[true, "pendiente", "2027-01-06 17:00"], [false, "pendiente", "2027-01-11 10:00"]]);
    expect(w.enviados).toHaveLength(0);
  });
  it("en qué punto está: en el primer correo hasta que le llega un follow-up", async () => {
    const { w, empieza } = await prepara(); await empieza();
    expect(enInicio(w.t.esquema_envios as any)).toBe(true);
    w.ve("2027-01-04", "10:00"); await repasa(w.e); expect(enInicio(w.t.esquema_envios as any)).toBe(false);
  });
});

describe("esquemas: la plantilla del primer correo", () => {
  it("se guarda con el esquema, limpia, y no se pierde al quitar cajas", async () => {
    const { w, di, esq } = await prepara(), pdf = { quien: "todos" as const, ruta: ruta(3), nombre: "Dossier", bytes: 5 };
    const r = (await di("guarda", { esquema: { ...esq, flujo: { ...esq.flujo, inicio: { asunto: " Hola\n{Nombre} ", texto: "Hola", pdf } } } })).body.esquema as Esquema;
    expect(r.flujo.inicio).toEqual({ asunto: "Hola {Nombre}", texto: "Hola", pdf: { ...pdf, nombre: "Dossier.pdf" } });
    expect(quita(r.flujo, r.flujo.raiz!).inicio).toEqual(r.flujo.inicio);
    expect(limpiaFlujo({ ...esq.flujo, inicio: { asunto: "", texto: " " } }, OWNER.id)!.inicio).toBeUndefined();
    expect(limpiaFlujo({ ...esq.flujo, inicio: { asunto: "A", texto: "B", pdf: { quien: "todos", ruta: `${uuid(2)}/de-otra-persona.pdf` } } }, OWNER.id)!.inicio).toEqual({ asunto: "A", texto: "B" });
    expect(w.t.esquemas).toHaveLength(4); expect(NOW).toBe(aUtc("2026-12-31", "11:00"));
  });
  it("avisa si el mensaje habla de un documento que no lleva", () => {
    expect(olvidaPdf(INICIO)).toBe(false); expect(olvidaPdf({ ...INICIO, pdf: undefined })).toBe(true);
    expect(olvidaPdf({ asunto: "", texto: "Te adjunto el dossier" })).toBe(true); expect(olvidaPdf({ asunto: "", texto: "¿Hablamos el lunes?" })).toBe(false);
  });
  it("Funny lo escribe con asunto; si no devuelve las dos cosas, lo dice", async () => {
    const { w, di } = await prepara(); let sis = "";
    w.ia = (s) => { sis = s; return '{"asunto":"Propuesta para {Empresa}","texto":"Hola {Nombre},\\n\\nTe la dejo aquí — mírala.\\n\\n{Mi nombre}"}'; };
    expect((await di("escribe", { tipo: "primero", pista: "mando la propuesta", pdf: true })).body).toEqual({ asunto: "Propuesta para {Empresa}", texto: "Hola {Nombre},\n\nTe la dejo aquí, mírala.\n\n{Mi nombre}" });
    expect(sis).toContain("lleva un PDF adjunto");
    w.ia = () => '{"asunto":"Hola","texto":"Hola {Nombre},\\n\\n¿Hablamos?"}'; expect((await di("escribe", { tipo: "primero" })).body.texto).toMatch(/¿Hablamos\?\n\n\{Mi nombre\}$/);
    w.ia = () => "no sé"; expect((await di("escribe", { tipo: "primero" })).status).toBe(502);
  });
});
