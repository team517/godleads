// El esquema como una pizarra (31-12-2026): cajas unidas por flechas «Sí», «No» y «No contesta».
// Parte pura: poner, quitar, unir y colocar las cajas. La usan la web y las pruebas.
import { datosDelTexto, esId, HORA_DESDE, HORA_HASTA, nombrePdf, nuevoId, rutaMia, type Esquema, type Paso } from "./esquemas.ts";

export type TipoCaja = "msg" | "pdf" | "meet" | "call" | "cliente" | "otro" | "fin";
export type TipoOpcion = "si" | "no" | "silencio" | "otra";
/** Lo que Funny ha entendido de lo que has escrito en una flecha. Vale mientras `de` sea el texto que hay. */
export interface Lee { de: string; ve: string }
/** Una flecha. `texto` es lo que has escrito tú («Si dice que es caro»); `tipo` lo dice Funny al leerlo. */
export interface Opcion { id: string; tipo: TipoOpcion; texto: string; a: string | null; lee?: Lee }
/** `espera`: días desde lo anterior. `dx`/`dy`: cuánto la ha movido la persona (arrastra también lo que cuelga). */
export interface Caja { id: string; tipo: TipoCaja; espera: number; fecha?: boolean; texto: string; pdf?: { quien: "todos" | "persona"; ruta?: string; nombre?: string; bytes?: number }; esquema?: string; opciones: Opcion[]; dx?: number; dy?: number }
/** El primer correo (02-01-2027): con el que nace la conversación cuando todavía no habéis hablado. Es una plantilla. */
export interface Inicio { asunto: string; texto: string; pdf?: Caja["pdf"] }
export interface Flujo { raiz: string | null; cajas: Caja[]; inicio?: Inicio }
/** La «caja» de ese primer correo en los envíos: no está en el dibujo, va antes de la primera. */
export const PRIMERO = "inicio";
/** El sitio donde se pone una caja: el principio (null) o una opción de otra caja. */
export type Hueco = { caja: string; opcion: string } | null;

export const VACIO: Flujo = { raiz: null, cajas: [] };
export const MAX_CAJAS = 40, MAX_OPCIONES = 8, MAX_ESPERA = 365;
export const ENVIA: TipoCaja[] = ["msg", "pdf", "meet", "call"];
export const sigue = (t: TipoCaja) => ENVIA.includes(t);
export const NOMBRE_OPCION: Record<TipoOpcion, string> = { si: "Sí", no: "No", silencio: "No contesta", otra: "Otra respuesta" };
export const rotulo = (o: Opcion) => mayus(o.texto.trim()) || NOMBRE_OPCION[o.tipo];
/** Lo que pone en la flecha, con tus palabras. */
export const enTuTexto = (o: Opcion) => o.texto.trim().replace(/^./, (c) => c.toUpperCase()) || { si: "Si dice que sí", no: "Si dice que no", silencio: "Si no contesta", otra: "" }[o.tipo];
/** Lo que Funny ha entendido, o null si aún no lo ha leído. Las flechas sin texto propio se entienden solas. */
export const entendido = (o: Opcion): string | null => (o.texto.trim() ? (o.lee?.de === o.texto ? o.lee.ve : null) : { si: "Acepta o quiere seguir adelante", no: "No le interesa o ahora no", silencio: "No responde: sigue solo", otra: null }[o.tipo]);
/** Sólo se dibujan las flechas que has puesto tú; las demás esperan calladas. */
export const puesta = (o: Opcion) => !!o.a || !!o.texto.trim();
export const salidas = (c: Caja) => orden(c.opciones).filter(puesta);
/** «que lo tiene que hablar con su socio» → «Lo tiene que hablar con su socio». */
const mayus = (t: string) => t.replace(/^(si\s+)?(dice\s+)?(que\s+)?/i, "").replace(/^./, (c) => c.toUpperCase());
const PESO: Record<TipoOpcion, number> = { si: 0, otra: 1, silencio: 2, no: 3 };
const orden = (o: Opcion[]) => [...o].sort((a, b) => PESO[a.tipo] - PESO[b.tipo]);

export const caja = (f: Flujo, id: string | null | undefined) => f.cajas.find((c) => c.id === id);
/** Quién lleva a esta caja (la primera flecha que llega). */
export function padre(f: Flujo, id: string): { caja: Caja; opcion: Opcion } | null {
  for (const c of f.cajas) for (const o of c.opciones) if (o.a === id) return { caja: c, opcion: o };
  return null;
}
/** Desde esta caja hacia arriba, sólo por «No contesta». */
function cadena(f: Flujo, id: string): Caja[] {
  const r: Caja[] = []; let c = caja(f, id);
  while (c && !r.includes(c)) { r.push(c); const p = padre(f, c.id); c = p?.opcion.tipo === "silencio" ? p.caja : undefined; }
  return r;
}
/** Los mensajes que le han llegado a alguien cuando está en esta caja, desde el principio. */
export function hastaAqui(f: Flujo, id: string): { nombre: string; texto: string }[] {
  const r: Caja[] = []; let c = caja(f, id);
  while (c && !r.includes(c)) { r.unshift(c); c = padre(f, c.id)?.caja; }
  return [...(f.inicio?.texto ? [{ nombre: "Primer correo", texto: f.inicio.texto }] : []), ...r.map((x) => ({ nombre: titulo(f, x), texto: x.tipo === "call" ? "" : x.texto }))];
}
/** «Follow-up 2», «Mensaje»… nadie tiene que ponerle nombre a nada. */
export function titulo(f: Flujo, c: Caja): string {
  if (c.tipo === "pdf") return "Enviar PDF";
  if (c.tipo === "meet") return "Proponer reunión";
  if (c.tipo === "call") return "Llamarle";
  if (c.tipo === "cliente") return "Ya es cliente";
  if (c.tipo === "otro") return "Pasa a otro esquema";
  if (c.tipo === "fin") return "Se acaba";
  const k = cadena(f, c.id), arriba = k[k.length - 1], rama = !!padre(f, arriba.id), n = k.filter((x) => x.tipo === "msg" && !(rama && x === arriba)).length;
  return rama && c === arriba ? "Mensaje" : `Follow-up ${n}`;
}
/** Los días que se esperan antes de esta caja, tal y como se ven en su flecha. */
export const enFlecha = (c: Caja) => (c.fecha ? "El día que pida" : c.espera <= 0 ? "Enseguida" : `${c.espera} ${c.espera === 1 ? "día" : "días"}`);
/** Tras un silencio siempre se espera algo: dos mensajes el mismo día sería insistir. */
export const minEspera = (f: Flujo, id: string) => (padre(f, id)?.opcion.tipo === "silencio" ? 1 : 0);
/** ¿Tiene sentido esperar antes de esta caja? Un final después de un «Sí» es al momento. */
export const conDias = (f: Flujo, c: Caja) => sigue(c.tipo) || minEspera(f, c.id) === 1;
export const cuandoSale = (c: Caja) => (c.fecha ? "El día que te diga" : c.espera <= 0 ? "Enseguida" : `${c.espera} ${c.espera === 1 ? "día" : "días"} después`);

/** Con lo que se empieza a escribir el primer correo: la propuesta de cada uno. */
export const INICIO: Inicio = { asunto: "Propuesta para {Empresa}", texto: "Hola {Nombre},\n\nTe envío la propuesta para {Empresa}. Mírala con calma y me dices qué te parece.\n\n{Mi nombre}", pdf: { quien: "persona" } };
export const pasoInicio = (i: Inicio): Paso => ({ id: PRIMERO, dia: 0, tipo: i.pdf ? "pdf" : "msg", nombre: "Primer correo", texto: i.texto, adjuntos: i.pdf ? [i.pdf.quien === "persona" ? { quien: "persona" } : { ...i.pdf, quien: "todos" }] : [] });
/** Lo que falta por escribir, antes de mirar a quién va. */
export const faltaInicio = (i: Inicio): string | null => (!i.asunto.trim() ? "Falta el asunto" : !i.texto.trim() ? "Falta el mensaje" : i.pdf?.quien === "todos" && !i.pdf.ruta ? "Falta el PDF" : null);
export const datosInicio = (i: Inicio) => [...new Set([...datosDelTexto(i.asunto), ...datosDelTexto(i.texto)])];
/** ¿El mensaje habla de un documento y no lleva ninguno? */
export const olvidaPdf = (i: Inicio) => !i.pdf && /\badjunt|\b(te|os) (env[ií]o|paso|mando|dejo) (la|el|una|un|nuestra|tu|vuestra) (propuesta|presupuesto|documento|pdf|dossier|contrato|presentaci[oó]n)/i.test(i.texto);

const TEXTOS = [
  "Hola {Nombre},\n\n¿Has podido ver la propuesta?\n\n{Mi nombre}",
  "Hola {Nombre},\n\n¿Te ha surgido alguna duda? Si me dices cuál, te la aclaro.\n\n{Mi nombre}",
  "Hola {Nombre},\n\n¿Cómo lo veis en {Empresa}? Me sirve un sí o un no.\n\n{Mi nombre}",
  "Hola {Nombre},\n\nNo te escribo más por ahora. Si lo retomáis en {Empresa}, aquí me tienes.\n\n{Mi nombre}",
];
const vacia = (tipo: TipoOpcion): Opcion => ({ id: nuevoId(), tipo, texto: "", a: null });
const opcionesDe = (): Opcion[] => (["si", "silencio", "no"] as const).map(vacia);
function nueva(f: Flujo, en: Hueco, tipo: TipoCaja): Caja {
  const c = en && caja(f, en.caja), o = c?.opciones.find((x) => x.id === en!.opcion), callado = !!c && o?.tipo === "silencio";
  const n = callado ? cadena(f, c.id).filter((x) => x.tipo === "msg").length : 0;
  const texto = tipo === "msg" ? (c && !callado ? (o?.tipo === "no" ? "Hola {Nombre},\n\nGracias por decírmelo. Si más adelante cambia algo, aquí me tienes.\n\n{Mi nombre}" : "Hola {Nombre},\n\n¡Genial! Te cuento los siguientes pasos.\n\n{Mi nombre}") : TEXTOS[Math.min(n, 3)])
    : tipo === "pdf" ? "Hola {Nombre},\n\nTe adjunto el documento para que lo veas con calma.\n\n{Mi nombre}"
    : tipo === "meet" ? "Hola {Nombre},\n\nElige el hueco que mejor te vaya y lo vemos: {Enlace de reunión}\n\n{Mi nombre}" : "";
  return { id: nuevoId(), tipo, espera: !c || callado ? 3 : 0, texto, ...(tipo === "pdf" ? { pdf: { quien: "todos" as const } } : {}), opciones: sigue(tipo) ? opcionesDe() : [] };
}
const conectada = (f: Flujo, en: Hueco, a: string | null): Flujo => (en === null ? { ...f, raiz: a } : { ...f, cajas: f.cajas.map((c) => (c.id !== en.caja ? c : { ...c, opciones: c.opciones.map((o) => (o.id === en.opcion ? { ...o, a } : o)) })) });
export const enHueco = (f: Flujo, en: Hueco): string | null => (en === null ? f.raiz : caja(f, en.caja)?.opciones.find((o) => o.id === en.opcion)?.a ?? null);

/** Pone una caja en un hueco. Si ya había algo, la mete en medio: lo de antes pasa a «No contesta». */
export function pon(f: Flujo, en: Hueco, tipo: TipoCaja): { f: Flujo; id: string } | null {
  if (f.cajas.length >= MAX_CAJAS) return null;
  const c = nueva(f, en, tipo), antes = enHueco(f, en);
  if (antes && !sigue(tipo)) return null;
  if (antes) c.opciones = c.opciones.map((o) => (o.tipo === "silencio" ? { ...o, a: antes } : o));
  return { f: conectada({ ...f, cajas: [...f.cajas, c] }, en, c.id), id: c.id };
}
/** Todo lo que cuelga de una caja, ella incluida. */
export function cuelga(f: Flujo, id: string | null): Set<string> {
  const v = new Set<string>(), cola = id ? [id] : [];
  while (cola.length) { const c = caja(f, cola.pop()); if (!c || v.has(c.id)) continue; v.add(c.id); for (const o of c.opciones) if (o.a) cola.push(o.a); }
  return v;
}
const limpia = (f: Flujo): Flujo => { const v = cuelga(f, f.raiz); return { ...f, cajas: f.cajas.filter((c) => v.has(c.id)) }; };
/** Quita una caja y une lo de antes con lo que venía si no contestaba. */
export function quita(f: Flujo, id: string): Flujo {
  const c = caja(f, id); if (!c) return f;
  const sig = c.opciones.find((o) => o.tipo === "silencio")?.a ?? null;
  return limpia({ ...f, raiz: f.raiz === id ? sig : f.raiz, cajas: f.cajas.filter((x) => x.id !== id).map((x) => ({ ...x, opciones: x.opciones.map((o) => (o.a === id ? { ...o, a: sig } : o)) })) });
}
/** ¿Se puede unir este hueco con esa caja? Nunca hacia atrás: sería escribirle en bucle. */
export const puedeUnir = (f: Flujo, en: Hueco, id: string) => !!en && enHueco(f, en) === null && !!caja(f, id) && !cuelga(f, id).has(en.caja);
export const une = (f: Flujo, en: Hueco, id: string): Flujo => (puedeUnir(f, en, id) ? conectada(f, en, id) : f);
export const cambia = (f: Flujo, id: string, x: Partial<Caja>): Flujo => ({ ...f, cajas: f.cajas.map((c) => (c.id === id ? { ...c, ...x } : c)) });
export function otraOpcion(f: Flujo, id: string, texto = "", op = nuevoId()): Flujo {
  const c = caja(f, id); if (!c || !cabeOtra(c)) return f;
  return cambia(f, id, { opciones: orden([...c.opciones, { id: op, tipo: "otra", texto, a: null }]) });
}
/** Cambiar qué es una caja sin perder lo escrito. A un final sólo se pasa si no cuelga nada. */
export const puedeSer = (f: Flujo, id: string, tipo: TipoCaja) => { const c = caja(f, id); return !!c && (sigue(tipo) || (!!padre(f, id) && !c.opciones.some((o) => o.a))); };
export function cambiaTipo(f: Flujo, id: string, tipo: TipoCaja): Flujo {
  const c = caja(f, id); if (!c || c.tipo === tipo || !puedeSer(f, id, tipo)) return f;
  const p = padre(f, id), n = nueva(f, p && { caja: p.caja.id, opcion: p.opcion.id }, tipo), escribe = ["msg", "pdf", "meet"].includes(tipo);
  const { pdf: _p, esquema: _e, fecha, ...r } = c;
  return cambia({ ...f, cajas: f.cajas.map((x) => (x.id === id ? r : x)) }, id, {
    tipo, texto: escribe ? (c.texto.trim() && (tipo !== "meet" || c.texto.includes("{Enlace de reunión}")) ? c.texto : n.texto) : "",
    ...(tipo === "pdf" ? { pdf: n.pdf } : {}), ...(fecha && sigue(tipo) ? { fecha } : {}), opciones: sigue(tipo) ? (c.opciones.length ? c.opciones : opcionesDe()) : [],
  });
}

/** Lo que Funny saca de una frase tuya: cuándo pasa («si dice que es caro») y, si lo has dicho, qué hay que hacer. */
export interface Entiende { si: string; tipo: TipoOpcion; ve: string; dias: number | null; fecha: boolean; hace: TipoCaja; dicho: boolean; esquema: string | null; mensaje: string }
/** Pone en el dibujo lo que Funny ha entendido. Devuelve la frase si no puede ser. */
export function aplica(f: Flujo, id: string, op: string, l: Entiende): { f: Flujo; nueva: string | null } | string {
  const c = caja(f, id), o = c?.opciones.find((x) => x.id === op); if (!c || !o) return "Esa flecha ya no está.";
  if (l.tipo === "silencio" && c.opciones.some((x) => x.id !== op && x.tipo === "silencio" && puesta(x))) return "Ya tienes otra flecha para cuando no contesta. Cambia esa.";
  let ops = c.opciones.filter((x) => x.id === op || x.tipo !== l.tipo || puesta(x)).map((x) => (x.id === op ? { ...x, tipo: l.tipo, texto: l.si, lee: { de: l.si, ve: l.ve } } : x));
  if (!ops.some((x) => x.tipo === "silencio")) ops = [...ops, vacia("silencio")];
  let g = cambia(f, id, { opciones: orden(ops) }), a = o.a, hecha: string | null = null;
  if (!a) {
    const r = pon(g, { caja: id, opcion: op }, l.hace); if (!r) return "Este esquema ya tiene demasiadas cajas.";
    g = r.f; a = hecha = r.id;
    if (l.mensaje && ["msg", "pdf", "meet"].includes(l.hace)) g = cambia(g, a, { texto: l.mensaje });
  } else if (l.dicho && caja(g, a)!.tipo !== l.hace && puedeSer(g, a, l.hace)) g = cambiaTipo(g, a, l.hace);
  const h = caja(g, a)!;
  if (h.tipo === "otro" && l.esquema) g = cambia(g, a, { esquema: l.esquema });
  const min = minEspera(g, a), espera = Math.max(min, Math.min(MAX_ESPERA, l.dias ?? (min && h.espera < 1 ? 3 : h.espera)));
  return { f: cambia(g, a, { espera, fecha: sigue(h.tipo) && puedeFecha(g, a) && (l.fecha || (l.dias === null && !!h.fecha)) }), nueva: hecha };
}
/** «Si dice esto…» escrito por la persona, y lo que pasa entonces, de una vez. */
export function ponRespuesta(f: Flujo, id: string, texto: string, tipo: TipoCaja): { f: Flujo; id: string } | null {
  const g = otraOpcion(f, id, texto.trim().slice(0, 160)), o = caja(g, id)?.opciones.find((x) => !caja(f, id)!.opciones.some((y) => y.id === x.id));
  return o ? pon(g, { caja: id, opcion: o.id }, tipo) : null;
}
/** Quita una flecha y lo que sólo colgaba de ella. */
export function quitaOpcion(f: Flujo, id: string, op: string): Flujo {
  const ops = caja(f, id)!.opciones.filter((o) => o.id !== op);
  return limpia(cambia(f, id, { opciones: orden(ops.some((o) => o.tipo === "silencio") ? ops : [...ops, vacia("silencio")]) }));
}
export const ordena = (f: Flujo): Flujo => ({ ...f, cajas: f.cajas.map(({ dx: _x, dy: _y, ...c }) => c) });
export const movida = (f: Flujo) => f.cajas.some((c) => c.dx || c.dy);

const clave = (o: Opcion) => (o.texto.trim() ? rotulo(o).toLowerCase() : `#${o.tipo}`);
/** Lo que se puede elegir cuando contesta aquí. Si esta caja no dice nada para «Sí», vale lo de la anterior. */
export function elecciones(f: Flujo, id: string): { opcion: Opcion; de: string }[] {
  const r: { opcion: Opcion; de: string }[] = [];
  for (const c of cadena(f, id)) for (const o of c.opciones) {
    if (o.tipo === "silencio" || !puesta(o)) continue;
    const i = r.findIndex((x) => clave(x.opcion) === clave(o));
    if (i < 0) { if (c.id === id || o.a) r.push({ opcion: o, de: c.id }); } else if (!r[i].opcion.a && o.a) r[i] = { opcion: o, de: c.id };
  }
  return r.sort((a, b) => PESO[a.opcion.tipo] - PESO[b.opcion.tipo]);
}

/* ── Colocar ───────────────────────────────────────────────────────────────────────────────────── */

export const ANCHO = 236, ALTO = 104, ANCHO_FIN = 228, ALTO_FIN = 50, FILA = 318, AIRE = 34, TARJETA = 126;
export const ancho = (c: Caja) => (sigue(c.tipo) ? ANCHO : ANCHO_FIN), alto = (c: Caja) => (sigue(c.tipo) ? ALTO : ALTO_FIN);
/** ¿Cabe otra flecha en esta caja? */
export const cabeOtra = (c: Caja) => sigue(c.tipo) && c.opciones.length < MAX_OPCIONES + 3 && salidas(c).length < MAX_OPCIONES;
export interface Punto { x: number; y: number }
/** `t`: donde va lo que has escrito, justo encima de la caja a la que llega (o del hueco, si `q` no es una caja). */
export interface Flecha { de: string; o: Opcion; a: string | null; p: Punto; t: Punto; q: Punto; otra?: boolean }
export const HUECO = "op:", Y_INICIO = -138;
/** Dónde va cada caja (centro de arriba) y cada flecha. Lo que cuelga nunca se pisa. */
export function coloca(f: Flujo): { pos: Map<string, Punto>; flechas: Flecha[]; caja: { x0: number; x1: number; y0: number; y1: number } } {
  const visto = new Set<string>();
  interface R { nodos: { id: string; x: number; n: number }[]; i: number[]; d: number[] }
  // Una flecha sin destino, o que va a una caja que ya cuelga de otra, también ocupa su sitio.
  const hueco = (o: Opcion): R => ({ nodos: [{ id: HUECO + o.id, x: 0, n: 0 }], i: [-ANCHO / 2], d: [ANCHO / 2] });
  const arbol = (id: string): R | null => {
    const c = caja(f, id); if (!c || visto.has(id)) return null;
    visto.add(id);
    const r: R = { nodos: [{ id, x: 0, n: 0 }], i: [-ancho(c) / 2], d: [ancho(c) / 2] };
    const mete = (h: R, lado: -1 | 0 | 1) => {
      let s = 0;
      if (lado) { s = 135; h.i.forEach((_, k) => { const y = k + 1; if (r.i[y] === undefined) return; s = Math.max(s, lado > 0 ? r.d[y] + AIRE - h.i[k] : h.d[k] + AIRE - r.i[y]); }); s *= lado; }
      for (const n of h.nodos) r.nodos.push({ id: n.id, x: n.x + s, n: n.n + 1 });
      h.i.forEach((_, k) => { r.i[k + 1] = Math.min(r.i[k + 1] ?? Infinity, h.i[k] + s); r.d[k + 1] = Math.max(r.d[k + 1] ?? -Infinity, h.d[k] + s); });
    };
    // «No contesta» va siempre en el centro, con las demás repartidas a los lados.
    const l = salidas(c).filter((o) => o.tipo !== "silencio"), calla = salidas(c).find((o) => o.tipo === "silencio"); if (calla) l.splice(Math.ceil(l.length / 2), 0, calla);
    const hs = l.map((o) => (o.a && arbol(o.a)) || hueco(o)), sil = l.findIndex((o) => o.tipo === "silencio"), m = sil >= 0 ? sil : l.length % 2 ? (l.length - 1) / 2 : -1, medio = m >= 0 ? m : l.length / 2;
    if (m >= 0) mete(hs[m], 0);
    for (let i = (m >= 0 ? m : medio) - 1; i >= 0; i--) mete(hs[i], -1);
    for (let i = m >= 0 ? m + 1 : medio; i < l.length; i++) mete(hs[i], 1);
    return r;
  };
  const pos = new Map<string, Punto>(), r = f.raiz ? arbol(f.raiz) : null;
  for (const n of r?.nodos || []) pos.set(n.id, { x: n.x, y: n.n * FILA });
  // Lo que ha movido la persona se lleva detrás todo lo que cuelga.
  const mueve = (id: string, dx: number, dy: number, v: Set<string>) => {
    const c = caja(f, id), p = pos.get(id); if (!c || !p || v.has(id)) return;
    v.add(id); dx += c.dx || 0; dy += c.dy || 0; pos.set(id, { x: p.x + dx, y: p.y + dy });
    for (const o of c.opciones) { const h = pos.get(HUECO + o.id); if (h) pos.set(HUECO + o.id, { x: h.x + dx, y: h.y + dy }); if (o.a) mueve(o.a, dx, dy, v); }
  };
  if (f.raiz) mueve(f.raiz, 0, 0, new Set());
  // Donde empieza todo: encima de la primera caja.
  const r0 = f.raiz && pos.get(f.raiz); if (r0) pos.set(PRIMERO, { x: r0.x, y: Y_INICIO });
  const flechas: Flecha[] = [], b = { x0: -ANCHO / 2, x1: ANCHO / 2, y0: Y_INICIO - 14, y1: 60 };
  for (const c of f.cajas) {
    const p = pos.get(c.id); if (!p) continue;
    b.x0 = Math.min(b.x0, p.x - ancho(c) / 2); b.x1 = Math.max(b.x1, p.x + ancho(c) / 2); b.y1 = Math.max(b.y1, p.y + alto(c) + 34);
    for (const o of salidas(c)) {
      const h = pos.get(HUECO + o.id), q = (o.a && pos.get(o.a)) || h; if (!q) continue;
      const t = h || q; flechas.push({ de: c.id, o, a: o.a, p: { x: p.x, y: p.y + ALTO }, t, q, ...(h && o.a ? { otra: true } : {}) });
      if (h) { b.x0 = Math.min(b.x0, h.x - ANCHO / 2); b.x1 = Math.max(b.x1, h.x + ANCHO / 2); b.y1 = Math.max(b.y1, h.y + ALTO_FIN + 20); }
    }
  }
  return { pos, flechas, caja: b };
}

/* ── Ejemplo y lo que falta ────────────────────────────────────────────────────────────────────── */

/** El de siempre, ya montado: tres follow-ups, con su «Sí» y su «No». */
export function ejemplo(): Flujo {
  let f = VACIO, en: Hueco = null; const ids: string[] = [];
  for (const t of ["msg", "msg", "msg", "fin"] as const) { const r = pon(f, en, t)!; f = r.f; ids.push(r.id); const s = caja(f, r.id)!.opciones.find((o) => o.tipo === "silencio"); if (s) en = { caja: r.id, opcion: s.id }; }
  const rama = (id: string, tipo: TipoOpcion, t: TipoCaja) => { const r = pon(f, { caja: id, opcion: caja(f, id)!.opciones.find((o) => o.tipo === tipo)!.id }, t)!; f = r.f; return r.id; };
  const m = rama(ids[0], "si", "meet"); rama(m, "si", "cliente"); rama(ids[0], "no", "fin");
  return f;
}
export function falta(c: Caja, esquemas: { id: string }[] = []): string | null {
  if (["msg", "pdf", "meet"].includes(c.tipo) && !c.texto.trim()) return "Falta el mensaje";
  if (c.tipo === "pdf" && c.pdf?.quien !== "persona" && !c.pdf?.ruta) return "Falta el PDF";
  if (c.tipo === "otro" && !esquemas.some((e) => e.id === c.esquema)) return "Elige cuál";
  return null;
}

/* ── Lo que el motor necesita ──────────────────────────────────────────────────────────────────── */

const silencio = (c: Caja | undefined) => c?.opciones.find((o) => o.tipo === "silencio")?.a ?? null;
const paso = (f: Flujo, c: Caja, dia: number): Paso => ({ id: c.id, dia, tipo: c.tipo as Paso["tipo"], nombre: titulo(f, c), texto: c.tipo === "call" ? "" : c.texto, adjuntos: c.tipo === "pdf" ? [c.pdf?.quien === "persona" ? { quien: "persona" } : { ...c.pdf, quien: "todos" }] : [] });
/** Lo que sale solo desde una caja si no contesta nunca, y dónde acaba. */
export function tramo(f: Flujo, id: string | null, desde = 0): { pasos: Paso[]; final: Caja | null } {
  const pasos: Paso[] = [], v = new Set<string>(); let c = caja(f, id), dia = desde;
  while (c && sigue(c.tipo) && !v.has(c.id)) {
    v.add(c.id); dia += c.fecha && !pasos.length ? 0 : pasos.length || desde ? Math.max(1, c.espera) : c.espera;
    pasos.push(paso(f, c, dia)); c = caja(f, silencio(c));
  }
  return { pasos, final: c && !sigue(c.tipo) ? c : null };
}
export const pideFecha = (f: Flujo, id: string | null = f.raiz) => { const c = caja(f, id); return !!c && sigue(c.tipo) && !!c.fecha; };
/** La fecha sólo la puede decir él en una respuesta (o tú al empezar): nunca después de un silencio. */
export const puedeFecha = (f: Flujo, id: string) => { const p = padre(f, id); return !p || p.opcion.tipo !== "silencio"; };

export interface Hecho { caja?: string | null; vuelta: number; orden: number; dia: number; tipo: string; texto: string; adjuntos: { quien: string; ruta?: string }[]; estado: string; propio?: boolean; cuando: string; enviado_at?: string | null }
const vueltaDe = <T extends Hecho>(e: T[]): T[] => { const v = Math.max(0, ...e.map((x) => x.vuelta)); return e.filter((x) => x.vuelta === v && x.estado !== "cancelado").sort((a, b) => a.orden - b.orden); };
// El primer correo no es una caja del dibujo: para saber dónde está alguien no cuenta.
const deAhora = <T extends Hecho>(e: T[]): T[] => vueltaDe(e).filter((x) => x.caja !== PRIMERO);
/** Está en el primer correo: le tiene que llegar, o ya le ha llegado y todavía ningún follow-up. */
export const enInicio = (envios: Hecho[]) => { const l = vueltaDe(envios); return l[0]?.caja === PRIMERO && !l.slice(1).some((x) => ["enviando", "enviado", "hecho", "saltado", "error"].includes(x.estado)); };
/** En qué caja está alguien: la del último mensaje que le ha llegado; antes del primero, la primera. */
export function enQueCaja(p: { caja?: string | null; estado?: string; motivo?: string | null }, envios: Hecho[]): string | null {
  if (p.estado === "cliente" || p.estado === "fuera") return p.caja ?? null;
  const l = deAhora(envios), sin = l.find((x) => ["pendiente", "enviando", "error"].includes(x.estado)), ya = l.filter((x) => ["enviado", "hecho", "saltado"].includes(x.estado)).pop();
  if (sin && (sin.estado === "error" || (p.motivo === "llamada" && sin.tipo === "call"))) return sin.caja ?? p.caja ?? null;
  return ya?.caja ?? sin?.caja ?? p.caja ?? null;
}
/** Lo que le queda a alguien según el esquema de ahora. null = no se puede saber (su caja ya no está). */
export function leQueda(f: Flujo, envios: Hecho[]): Paso[] | null {
  const l = deAhora(envios), ya = l.filter((x) => x.estado !== "pendiente").pop(), q = l.find((x) => x.estado === "pendiente"), c = caja(f, (ya || q)?.caja);
  if (!c) return null;
  return ya ? tramo(f, silencio(c), ya.dia || 1).pasos.map((x) => (ya.dia ? x : { ...x, dia: x.dia - 1 })) : tramo(f, c.id).pasos;
}
/** ¿Los mensajes que tiene programados son los que dice el esquema ahora? */
export function alDia(f: Flujo, envios: Hecho[]): boolean {
  const l = deAhora(envios), q = l.filter((x) => x.estado === "pendiente"), r = leQueda(f, envios);
  if (!r) return true;
  return r.length === q.length && r.every((x, i) => q[i].caja === x.id && q[i].tipo === x.tipo && q[i].dia === x.dia && (q[i].propio || q[i].texto === x.texto) && x.adjuntos.every((a, k) => a.quien === "persona" || a.ruta === q[i].adjuntos[k]?.ruta));
}

/** A dónde lleva una flecha de verdad: si la caja dice «otro esquema», se entra en ese. */
export interface Ruta { fin: "cliente" | "fuera" | null; esquema: string; nombre: string; caja: string; pasos: Paso[]; pide_fecha: boolean }
export function ruta(es: { id: string; nombre: string; flujo: Flujo }[], id: string, a: string | null, v = 0): Ruta | null {
  const e = es.find((x) => x.id === id), c = e && caja(e.flujo, a); if (!e || !c) return null;
  if (c.tipo === "otro") { const o = es.find((x) => x.id === c.esquema); return o && v < 3 ? ruta(es, o.id, o.flujo.raiz, v + 1) : null; }
  const b = { esquema: e.id, nombre: e.nombre, caja: c.id };
  return sigue(c.tipo) ? { ...b, fin: null, pasos: tramo(e.flujo, c.id).pasos, pide_fecha: pideFecha(e.flujo, c.id) } : { ...b, fin: c.tipo === "cliente" ? "cliente" : "fuera", pasos: [], pide_fecha: false };
}
/** Qué pasa cuando se le han acabado los mensajes y no ha contestado. */
export const trasSilencio = (f: Flujo, id: string | null) => caja(f, silencio(caja(f, id)));

/** Guardar: nunca se confía en lo que llega de la web. */
export function limpiaFlujo(x: unknown, dueno: string): Flujo | null {
  const f = x as Flujo; if (!f || !Array.isArray(f.cajas) || f.cajas.length > MAX_CAJAS) return null;
  const id = (v: unknown) => (/^[\w-]{1,60}$/.test(String(v ?? "")) ? String(v) : null), t = (v: unknown, n: number) => String(v ?? "").replace(/\u0000/g, "").slice(0, n), num = (v: unknown, a: number, b: number) => Math.max(a, Math.min(b, Math.round(Number(v) || 0)));
  const ids = new Set<string>(), cajas: Caja[] = [];
  for (const c of f.cajas) {
    const i = id(c?.id); if (!i || ids.has(i) || !(["msg", "pdf", "meet", "call", "cliente", "otro", "fin"] as string[]).includes(c.tipo)) return null;
    ids.add(i);
    const pdf = c.pdf?.quien === "persona" ? { quien: "persona" as const } : c.pdf?.ruta && rutaMia(String(c.pdf.ruta), dueno) ? { quien: "todos" as const, ruta: String(c.pdf.ruta), nombre: nombrePdf(c.pdf.nombre), bytes: num(c.pdf.bytes, 0, 1e9) } : { quien: "todos" as const };
    const ops: Opcion[] = [];
    if (sigue(c.tipo)) for (const o of Array.isArray(c.opciones) ? c.opciones.slice(0, MAX_OPCIONES + 3) : []) {
      const oi = id(o?.id), tipo = (["si", "no", "silencio", "otra"] as const).find((k) => k === o?.tipo); if (!oi || !tipo || (ops.some((k) => k.id === oi) || (tipo === "silencio" && ops.some((k) => k.tipo === tipo)))) return null;
      const texto = t(o.texto, 160).trim(), ve = o.lee && String(o.lee.de).trim() === texto ? t(o.lee.ve, 160).trim() : "";
      if (!texto && !o.a && (tipo === "otra" || ops.some((k) => k.tipo === tipo))) continue;
      ops.push({ id: oi, tipo, texto, a: id(o.a), ...(texto && ve ? { lee: { de: texto, ve } } : {}) });
    }
    if (sigue(c.tipo)) for (const k of ["si", "silencio", "no"] as const) if (!ops.some((o) => o.tipo === k)) ops.push({ id: nuevoId(), tipo: k, texto: "", a: null });
    cajas.push({ id: i, tipo: c.tipo, espera: num(c.espera, 0, MAX_ESPERA), texto: sigue(c.tipo) && c.tipo !== "call" ? t(c.texto, 6000) : "", ...(c.fecha ? { fecha: true } : {}), ...(c.tipo === "pdf" ? { pdf } : {}), ...(c.tipo === "otro" && esId(c.esquema) ? { esquema: String(c.esquema) } : {}), opciones: orden(ops), ...(c.dx || c.dy ? { dx: num(c.dx, -9999, 9999), dy: num(c.dy, -9999, 9999) } : {}) });
  }
  const raiz = f.raiz === null ? null : id(f.raiz); if (raiz && !ids.has(raiz)) return null;
  for (const c of cajas) for (const o of c.opciones) if (o.a && !ids.has(o.a)) return null;
  // Un círculo sería escribirle para siempre.
  const i = f.inicio, asunto = t(i?.asunto, 200).replace(/\s+/g, " ").trim(), cuerpo = t(i?.texto, 6000), ip = i?.pdf;
  const pdf0 = ip?.quien === "persona" ? { quien: "persona" as const } : ip?.ruta && rutaMia(String(ip.ruta), dueno) ? { quien: "todos" as const, ruta: String(ip.ruta), nombre: nombrePdf(ip.nombre), bytes: num(ip.bytes, 0, 1e9) } : null;
  const g: Flujo = { raiz, cajas, ...(asunto || cuerpo.trim() ? { inicio: { asunto, texto: cuerpo, ...(pdf0 ? { pdf: pdf0 } : {}) } } : {}) }, est = new Map<string, 1 | 2>();
  const circulo = (i: string): boolean => { if (est.get(i) === 1) return true; if (est.get(i) === 2) return false; est.set(i, 1); const r = caja(g, i)!.opciones.some((o) => o.a && circulo(o.a)); est.set(i, 2); return r; };
  if (raiz && circulo(raiz)) return null;
  const l = limpia(g);
  return { ...l, cajas: l.cajas.map(({ fecha, ...c }) => ({ ...c, ...(fecha && puedeFecha(l, c.id) ? { fecha: true } : {}) })) };
}
export const horaBuena = (h: unknown) => (/^([01]\d|2[0-3]):[0-5]\d$/.test(String(h)) && Number(String(h).slice(0, 2)) >= HORA_DESDE && Number(String(h).slice(0, 2)) < HORA_HASTA ? String(h) : "10:00");

/** Los esquemas de antes (una línea y sus «si dice…») pasan a ser cajas y flechas. */
export function deLinea(e: Pick<Esquema, "pasos" | "caminos" | "pide_fecha">): Flujo {
  let f: Flujo = VACIO, en: Hueco = null, dia = 0, primera = ""; const sil = (id: string) => ({ caja: id, opcion: caja(f, id)!.opciones.find((o) => o.tipo === "silencio")!.id });
  for (const p of e.pasos) {
    const r = pon(f, en, p.tipo); if (!r) break;
    f = cambia(r.f, r.id, { espera: Math.max(0, p.dia - dia), texto: p.texto, ...(p.tipo === "pdf" ? { pdf: p.adjuntos[0]?.quien === "persona" ? { quien: "persona" } : { ...p.adjuntos[0], quien: "todos" } } : {}), ...(!primera && e.pide_fecha ? { fecha: true } : {}) });
    dia = p.dia; primera = primera || r.id; en = sil(r.id);
  }
  for (const c of primera ? e.caminos : []) {
    const t: TipoCaja | null = c.va === "cliente" ? "cliente" : c.va === "fuera" ? "fin" : c.va === "yo" ? null : "otro"; if (!t) continue;
    const tipo: TipoOpcion = c.tipo === "silencio" ? "silencio" : /^(dice que s[ií]|ya ha firmado)/i.test(c.si) ? "si" : /^(ahora no|dice que no)/i.test(c.si) ? "no" : "otra";
    const r = tipo === "silencio" ? pon(f, en, t) : tipo === "otra" ? ponRespuesta(f, primera, c.si, t) : pon(f, { caja: primera, opcion: caja(f, primera)!.opciones.find((o) => o.tipo === tipo)!.id }, t);
    if (r) f = t === "otro" ? cambia(r.f, r.id, { esquema: c.va }) : r.f;
  }
  return f;
}
/** Lo que se guarda además del dibujo: la línea principal, que es lo que sale solo. */
export const derivados = (f: Flujo) => ({ pasos: tramo(f, f.raiz).pasos, pide_fecha: pideFecha(f), caminos: [] as never[] });
