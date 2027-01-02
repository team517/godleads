import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { toast } from "sonner";
import { Ic, D as SD, initialsOf } from "@/components/seguimiento/SegUi";
import {
  DATOS_FIJOS, datosQueUsa, fechas, trozos, ZONA,
  type Adjunto, type ApiEsquemas, type Datos, type Envio, type Esquema, type Pdf, type Persona, type TipoPaso, type Todo,
} from "./comun";

export const D = {
  ...SD,
  pdf: "M6 2h8l5 5v15H6zM14 2v5h5", phone: "M6 3h4l2 5-2.5 1.5a11 11 0 0 0 5 5L16 12l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 4 5a2 2 0 0 1 2-2z", users: "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21v-1a6 6 0 0 1 6-6h2a6 6 0 0 1 6 6v1M16 3.5a4 4 0 0 1 0 7M18 14.5a6 6 0 0 1 4 5.500v1",
  clip: "M20 11l-8.500 8.500a5 5 0 0 1-7-7L13 4a3.300 3.300 0 0 1 4.700 4.700l-8.500 8.500a1.700 1.700 0 0 1-2.400-2.400L14 7.500", star: SD.spark, subir: "M12 16V4M7 9l5-5 5 5M4 20h16", back: SD.prev, user: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1",
};
export const icono: Record<TipoPaso, string> = { msg: D.mail, pdf: D.pdf, meet: D.video, call: D.phone };
export { Ic };

const dice = (e: unknown) => (e as Error)?.message || "Algo ha fallado. Prueba otra vez.";
/** Hace una cosa, enseña el error si falla y dice si ha ido bien. */
export async function intenta(f: () => Promise<unknown>, bien?: string): Promise<boolean> {
  try { await f(); if (bien) toast.success(bien); return true; } catch (e) { toast.error(dice(e)); return false; }
}

const F = (o: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("es-ES", { timeZone: ZONA, ...o });
const fDia = F({ weekday: "short", day: "numeric", month: "short" }), fHora = F({ hour: "2-digit", minute: "2-digit" }), fClave = new Intl.DateTimeFormat("en-CA", { timeZone: ZONA });
/** «hoy», «mañana» o «lun, 4 ene». */
export function dia(t: number | string, ahora = Date.now()): string {
  const x = +new Date(t), k = fClave.format(x);
  return k === fClave.format(ahora) ? "hoy" : k === fClave.format(ahora + 864e5) ? "mañana" : k === fClave.format(ahora - 864e5) ? "ayer" : fDia.format(x).replace(",", "").replace(/\./g, "");
}
export const cuando = (t: number | string) => `${dia(t)}, ${fHora.format(+new Date(t))}`;
export const Mayus = (s: string) => s.replace(/^./, (c) => c.toUpperCase());
export const quien = (p: { nombre: string; email: string }) => p.nombre || p.email;
export const pila = (p: { nombre: string; email: string }) => p.nombre.split(" ")[0] || p.email;

export function Cara({ p, s = 36 }: { p: { nombre: string; email: string }; s?: number }) {
  const n = [...p.email].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % 5;
  return <span className={`es-ini ${["", "a", "b", "c", "d"][n]}`} aria-hidden="true" style={{ width: s, height: s, fontSize: Math.round(s * 0.38) }}>{initialsOf(p.nombre, p.email)}</span>;
}
export const Volver = ({ a, texto = "Volver" }: { a: () => void; texto?: string }) => <button type="button" className="ag-ghost fl-b es-back" onClick={a} aria-label={texto}><Ic d={D.back} size={18} /></button>;
export const PdfTag = () => <span className="fl-pdf">PDF</span>;

/** El texto con los datos puestos en color y lo que falta en amarillo. */
export const Texto = ({ t, d }: { t: string; d: Datos }) => <>{trozos(t, d).map((x, i) => (x.k ? <span key={i} className={x.k === "dato" ? "es-dato" : "es-hueco"}>{x.t}</span> : x.t))}</>;

/** Los pasos en vertical, con su fecha. */
export function Plan({ e, desde, ahora, primero }: { e: Pick<Esquema, "pasos" | "hora">; desde: string; ahora?: number; /** El primer correo: cuándo sale (null = ahora) y si lleva PDF. Lo demás va siempre después. */ primero?: { t: number | null; pdf: boolean } }) {
  const hoy = ahora ?? Date.now(), f = fechas(e.pasos, desde, e.hora, hoy, ZONA, primero ? fClave.format(primero.t ?? hoy) : "");
  return (
    <ol className="es-v">{primero && <li key="0"><span className="es-nd es-nd1"><Ic d={D.send} size={16} /></span><span className="es-dos"><b>Primer correo</b><span>{primero.t === null ? "Ahora mismo" : Mayus(cuando(primero.t))}</span></span>{primero.pdf && <PdfTag />}</li>}{e.pasos.map((s, i) => (
      <li key={s.id}><span className="es-nd"><Ic d={icono[s.tipo]} size={16} /></span><span className="es-dos"><b>{s.nombre}</b><span>{s.tipo === "call" ? `${Mayus(dia(f[i]))}, le llamas tú` : Mayus(cuando(f[i]))}</span></span>{s.adjuntos.length > 0 && <PdfTag />}</li>
    ))}</ol>
  );
}

/** Un botón que abre el selector de archivos, sube el PDF y lo devuelve. */
export function SubePdf({ api, className, children, onPdf, varios, style, etiqueta }: { api: ApiEsquemas; className: string; children: ReactNode; onPdf: (p: Pdf) => void; varios?: boolean; style?: CSSProperties; etiqueta?: string }) {
  const r = useRef<HTMLInputElement>(null), [subiendo, setSubiendo] = useState(false);
  const sube = async (fs: File[]) => {
    setSubiendo(true);
    for (const f of fs) await intenta(async () => onPdf(await api.subePdf(f)));
    setSubiendo(false);
  };
  return (
    <>
      <button type="button" className={className} style={style} disabled={subiendo} aria-label={etiqueta} onClick={() => r.current?.click()}
        onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void sube([...e.dataTransfer.files].slice(0, varios ? 100 : 1)); }}>{subiendo ? "Subiendo…" : children}</button>
      <input ref={r} type="file" accept="application/pdf,.pdf" multiple={varios} hidden onChange={(e) => { const f = [...(e.target.files || [])]; e.target.value = ""; if (f.length) void sube(f); }} />
    </>
  );
}
export function Archivo({ api, a, sub, quitar }: { api: ApiEsquemas; a: Adjunto | Pdf; sub?: string; quitar?: () => void }) {
  const abre = () => void intenta(async () => { const w = window.open("", "_blank"); try { const u = await api.abrePdf(a.ruta!); if (w) w.location.href = u; } catch (e) { w?.close(); throw e; } });
  return (
    <div className="fl-file"><PdfTag /><span className="es-dos"><b>{a.nombre || "PDF"}</b>{sub && <span>{sub}</span>}</span>
      {a.ruta && <button type="button" className="es-mas" onClick={abre}>Ver</button>}
      {quitar && <button type="button" className="fl-x" style={{ position: "static" }} onClick={quitar} aria-label={`Quitar ${a.nombre || "el PDF"}`}><Ic d={D.x} size={15} /></button>}</div>
  );
}

/** Lo que falta para poder empezar un esquema con alguien: datos, PDF y fecha. */
export function usaDatos(todo: Todo, e: Pick<Esquema, "pasos" | "pide_fecha"> | null, dados: Datos) {
  const fijos: Datos = { "Mi nombre": todo.ajustes.mi_nombre, "Enlace de reunión": todo.ajustes.enlace };
  const datos: Datos = { ...dados }; for (const k of DATOS_FIJOS) if (fijos[k]) datos[k] = fijos[k];
  const usa = e ? datosQueUsa(e) : [], pdfs = e ? e.pasos.filter((p) => p.adjuntos.some((a) => a.quien === "persona")) : [];
  return { datos, usa, faltan: usa.filter((k) => !String(datos[k] || "").trim()), pdfs, fijosQueFaltan: usa.filter((k) => DATOS_FIJOS.includes(k) && !fijos[k]) };
}
/** Tu nombre y tu enlace se escriben una vez y se quedan guardados. */
export async function guardaFijos(api: ApiEsquemas, todo: Todo, d: Datos, cuales: string[]) {
  if (!cuales.length) return;
  await api.pide("ajustes", { mi_nombre: todo.ajustes.mi_nombre || d["Mi nombre"] || "", enlace: todo.ajustes.enlace || d["Enlace de reunión"] || "" });
}
export const PISTA: Record<string, string> = { "Quién decide": "Ej.: tu socio", "Mi nombre": "Con el que firmas", "Enlace de reunión": "https://…", Nombre: "Cómo le saludas", Empresa: "Su empresa" };
export const PREGUNTA: Record<string, string> = { "Quién decide": "¿Con quién lo decide?", "Mi nombre": "¿Con qué nombre firmas?", "Enlace de reunión": "¿Cuál es tu enlace para reservar?" };

/** El siguiente paso de una persona, y dónde está dentro de su línea. */
export function donde(p: Persona): { envios: Envio[]; toca: Envio | null; i: number } {
  const v = Math.max(0, ...p.envios.map((x) => x.vuelta)), envios = p.envios.filter((x) => x.vuelta === v && x.estado !== "cancelado").sort((a, b) => a.orden - b.orden);
  const i = envios.findIndex((x) => ["pendiente", "enviando", "error"].includes(x.estado));
  return { envios, toca: i < 0 ? null : envios[i], i: i < 0 ? envios.length - 1 : i };
}
export const corta = (t: string, n = 150) => { const s = t.replace(/\s+/g, " ").trim(); return s.length > n ? `${s.slice(0, n).replace(/\s\S*$/, "")}…` : s; };
export const cuantos = (n: number) => (n === 1 ? "1 cliente" : `${n} clientes`);
