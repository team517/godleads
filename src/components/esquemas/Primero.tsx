// Cómo se empieza con un cliente (02-01-2027): seguir la conversación que ya tenéis, o mandarle aquí el primer correo.
import { useRef, useState } from "react";
import { TintaFunny } from "@/components/funny-escribe/FunnyEscribe";
import { faltaInicio, olvidaPdf, pasoInicio, type Inicio } from "../../../supabase/functions/_shared/esquemas-flujo";
import { addDays, aUtc, esCorreo, HORA_DESDE, HORA_HASTA, inicioHoy, laborable, type ApiEsquemas, type Datos, type Esquema, type Pdf } from "./comun";
import { Archivo, D, Ic, intenta, PdfTag, SubePdf, Texto } from "./piezas";

export type Modo = "sigue" | "primero";
/** Cuándo sale: null = ahora. */
export type Cuando = { dia: string; hora: string } | null;
export const saleA = (s: Cuando, ahora = Date.now()) => (s ? aUtc(s.dia, s.hora) : ahora);
/** El esquema con el primer correo delante, para saber qué datos y qué PDF hacen falta. */
export const conPrimero = <T extends Pick<Esquema, "pasos" | "pide_fecha">>(e: T, i: Inicio): T => ({ ...e, pasos: [{ ...pasoInicio(i), texto: `${i.asunto}\n${i.texto}` }, ...e.pasos] });

const LINEA = "M44 30V98";
/** El dibujito de cada opción: lo gris ya existe, lo de color lo pone el esquema. */
const Dibujito = ({ m }: { m: Modo }) => (
  <svg viewBox="0 0 88 104" width="88" height="104" aria-hidden="true" className="ep-dib">
    <path d={LINEA} className="l" />
    {m === "sigue" ? <><rect x="8" y="4" width="50" height="16" rx="8" className="g" /><rect x="30" y="25" width="50" height="16" rx="8" className="g" /></> : <><rect x="6" y="3" width="76" height="40" rx="10" className="p" /><path d="M16 15h34M16 24h46" className="w" /><rect x="16" y="30" width="18" height="8" rx="2.500" className="r" /></>}
    {[56, 82].map((y) => <g key={y}><rect x="20" y={y} width="48" height="17" rx="8.500" className="f" /><path d={`M29 ${y + 8.5}h22`} className="ft" /></g>)}
  </svg>
);

export function Opciones({ modo, pon, varios, hilo }: { modo: Modo; pon: (m: Modo) => void; varios?: boolean; /** La conversación que se ha encontrado (o null si no hay ninguna). */ hilo?: string | null }) {
  const l: [Modo, string, string][] = [
    ["sigue", varios ? "Ya he hablado con ellos" : "Ya he hablado con él", varios ? "Los follow-ups siguen en la conversación que tienes con cada uno." : hilo ? `Los follow-ups siguen en «${hilo}».` : hilo === null ? "No encuentro ningún correo con él en tus buzones." : "Los follow-ups siguen en vuestra conversación."],
    ["primero", "Es el primer correo", "Lo escribes aquí, con su PDF. Sale y los follow-ups van detrás, en el mismo hilo."],
  ];
  return <div className="ep-2" role="radiogroup" aria-label="Cómo empieza">{l.map(([m, t, s]) => (
    <button key={m} type="button" role="radio" aria-checked={modo === m} className={`ep-op${modo === m ? " on" : ""}`} onClick={() => pon(m)}><Dibujito m={m} /><span><b>{t}</b><small>{s}</small></span><i aria-hidden="true">{modo === m && <Ic d={D.check} size={13} sw={3} />}</i></button>
  ))}</div>;
}

const DATOS = ["Nombre", "Empresa", "Mi nombre", "Enlace de reunión"];
/** Asunto, mensaje y PDF. Con `suyo` es para una persona concreta; sin él, para todos los que entren. */
export function Redacta({ v, pon, api, suyo }: { v: Inicio; pon: (v: Inicio) => void; api: ApiEsquemas; suyo?: { pdf?: Pdf; pon: (p?: Pdf) => void } }) {
  const ta = useRef<HTMLTextAreaElement>(null), as = useRef<HTMLInputElement>(null), ult = useRef<"asunto" | "texto">("texto"), vr = useRef(v), [pista, setPista] = useState<string | null>(null), [escribe, setEscribe] = useState(false); vr.current = v;
  const dato = (k: string) => {
    const c = ult.current, el = (c === "asunto" ? as : ta).current!, a = el.selectionStart ?? v[c].length, b = el.selectionEnd ?? a, s = `{${k}}`;
    pon({ ...v, [c]: v[c].slice(0, a) + s + v[c].slice(b) }); window.setTimeout(() => { el.focus(); el.setSelectionRange(a + s.length, a + s.length); }, 0);
  };
  const funny = async () => {
    setEscribe(true);
    if (await intenta(async () => { const r = await api.pide<{ asunto: string; texto: string }>("escribe", { tipo: "primero", pista, pdf: !!v.pdf, asunto: v.asunto, texto: v.texto }); pon({ ...vr.current, ...r }); })) setPista(null);
    setEscribe(false);
  };
  const sinPdf = () => { const { pdf: _, ...o } = v; pon(o); suyo?.pon(undefined); }, todos = v.pdf?.quien === "todos" && !!v.pdf.ruta;
  return (
    <div className="ep-red">
      <label className="es-campo" style={{ marginTop: 0 }}>Asunto<input ref={as} className={`fl-in${v.asunto.trim() ? "" : " miss"}`} maxLength={200} placeholder="Ej.: Propuesta para {Empresa}" value={v.asunto} disabled={escribe} onFocus={() => { ult.current = "asunto"; }} onChange={(x) => pon({ ...v, asunto: x.target.value })} /></label>
      <label className="es-campo">Mensaje{escribe ? <span className="li-ta ep-tinta" role="status" aria-label="Funny está escribiendo"><TintaFunny /></span> : <textarea ref={ta} className="li-ta" style={{ marginTop: 7, fontWeight: 400 }} maxLength={6000} value={v.texto} placeholder="Escribe tu mensaje" onFocus={() => { ult.current = "texto"; }} onChange={(x) => pon({ ...v, texto: x.target.value })} />}</label>
      <div className="pz-ch">{DATOS.map((k) => <button key={k} type="button" className="li-var" disabled={escribe} onClick={() => dato(k)}>{k}</button>)}</div>
      {pista === null ? <button type="button" className="ag-ghost fl-b ep-fun" onClick={() => setPista("")}><Ic d={D.star} size={16} />Que lo escriba Funny</button>
        : <form className="ep-pide" onSubmit={(x) => { x.preventDefault(); void funny(); }}><input autoFocus className="fl-in" aria-label="Qué le quieres decir" placeholder="Ej.: le mando la propuesta y le pido una llamada" maxLength={600} value={pista} disabled={escribe} onChange={(x) => setPista(x.target.value)} /><button type="submit" className="fl-dark fl-b" disabled={escribe}>{escribe ? "Escribiendo…" : "Escribir"}</button><button type="button" className="ag-ghost fl-b" disabled={escribe} onClick={() => setPista(null)}>Cancelar</button></form>}
      <div className="ep-pdf">
        {todos ? <Archivo api={api} a={v.pdf!} sub="El mismo para todos" quitar={sinPdf} />
          : suyo ? (v.pdf ? (suyo.pdf ? <Archivo api={api} a={suyo.pdf} sub="Va con este correo" quitar={() => suyo.pon(undefined)} /> : <div className="ep-fila"><SubePdf api={api} className="fl-up" style={{ flex: "1 1 200px", justifyContent: "center" }} onPdf={(p) => suyo.pon(p)}><Ic d={D.subir} size={17} />Subir su PDF</SubePdf><button type="button" className="es-mas" onClick={sinPdf}>Va sin PDF</button></div>)
            : <SubePdf api={api} className="ag-ghost fl-b" onPdf={(p) => { pon({ ...v, pdf: { quien: "persona" } }); suyo.pon(p); }}><Ic d={D.clip} size={16} />Adjuntar un PDF</SubePdf>)
          : <>{v.pdf?.quien !== "persona" && <SubePdf api={api} className="ag-ghost fl-b" onPdf={(p) => pon({ ...v, pdf: { quien: "todos", ...p } })}><Ic d={D.clip} size={16} />Adjuntar un PDF</SubePdf>}<label className="pz-chk"><input type="checkbox" checked={v.pdf?.quien === "persona"} onChange={(x) => (x.target.checked ? pon({ ...v, pdf: { quien: "persona" } }) : sinPdf())} />Un PDF distinto para cada cliente</label></>}
        {olvidaPdf(v) && <p className="ep-ojo">El mensaje habla de un documento y no hay ningún PDF.</p>}
      </div>
    </div>
  );
}

const HORAS = Array.from({ length: HORA_HASTA - HORA_DESDE }, (_, i) => `${String(HORA_DESDE + i).padStart(2, "0")}:00`);
export function Sale({ v, pon, hora }: { v: Cuando; pon: (v: Cuando) => void; hora: string }) {
  return (
    <div className="ep-sale"><b>¿Cuándo sale?</b><div><button type="button" className={`fl-pill${v ? "" : " on"}`} aria-pressed={!v} onClick={() => pon(null)}>Ahora</button>
      <button type="button" className={`fl-pill${v ? " on" : ""}`} aria-pressed={!!v} onClick={() => { if (!v) pon({ dia: laborable(addDays(inicioHoy(), 1)), hora: HORAS.includes(hora) ? hora : "10:00" }); }}>Otro día</button>
      {v && <><input type="date" className="es-fecha" aria-label="Qué día sale" min={inicioHoy()} value={v.dia} onChange={(x) => pon({ ...v, dia: x.target.value })} /><select className="es-fecha" aria-label="A qué hora sale" value={v.hora} onChange={(x) => pon({ ...v, hora: x.target.value })}>{HORAS.map((h) => <option key={h}>{h}</option>)}</select></>}</div></div>
  );
}
export const faltaSale = (s: Cuando) => (s && !s.dia ? "Elige qué día sale" : s && saleA(s) < Date.now() ? "Esa hora ya ha pasado" : null);

/** Tal y como le llega. */
export const Llega = ({ v, d, pdf, de }: { v: Inicio; d: Datos; pdf?: string; de?: string }) => (
  <div className="ep-llega"><header>{de && esCorreo(de) && <small>De {de}</small>}<b>{v.asunto.trim() ? <Texto t={v.asunto} d={d} /> : "Sin asunto"}</b></header><div className="es-msg">{v.texto.trim() ? <Texto t={v.texto} d={d} /> : "…"}</div>{v.pdf && <footer><PdfTag />{pdf || "Su PDF"}</footer>}</div>
);
export const igual = (a: Inicio | undefined, b: Inicio) => !!a && a.asunto === b.asunto && a.texto === b.texto && JSON.stringify(a.pdf || null) === JSON.stringify(b.pdf || null);
export { faltaInicio };
