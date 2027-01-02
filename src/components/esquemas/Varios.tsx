import { useState } from "react";
import { INICIO, PRIMERO, type Inicio } from "../../../supabase/functions/_shared/esquemas-flujo";
import { toast } from "sonner";
import { DATOS_FIJOS, inicioHoy, type ApiEsquemas, type Datos, type Esquema, type Ficha, type Pdf, type Todo } from "./comun";
import { Cara, cuantos, D, guardaFijos, Ic, intenta, PISTA, quien, SubePdf, usaDatos, Volver } from "./piezas";
import { Buscador, Fecha } from "./Anadir";
import { conPrimero, faltaInicio, faltaSale, igual, Llega, Opciones, Redacta, Sale, type Cuando, type Modo } from "./Primero";

interface Fila { email: string; nombre: string; datos: Datos; pdfs: Record<string, Pdf>; f: Ficha | null; /** El buzón donde se miró su conversación en vivo. */ vivo?: string }
const plano = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
/** «Contrato Brumavel.pdf» → la fila de Brumavel. Sólo si no hay duda. */
export function deQuienEs(archivo: string, filas: { email: string; nombre: string; empresa: string }[]): string | null {
  const a = ` ${plano(archivo.replace(/\.pdf$/i, ""))} `, tiene = (s: string) => { const x = plano(s); return x.length > 2 && a.includes(` ${x} `); };
  for (const prueba of [(f: typeof filas[0]) => tiene(f.email), (f: typeof filas[0]) => tiene(f.nombre), (f: typeof filas[0]) => tiene(f.empresa), (f: typeof filas[0]) => tiene(f.email.split("@")[1].split(".")[0]), (f: typeof filas[0]) => tiene(f.nombre.split(" ")[0])]) { const r = filas.filter(prueba); if (r.length === 1) return r[0].email; }
  return null;
}

export function Varios({ todo, e, api, vuelve, hecho, buzon: miBuzon, guardaPrimero }: { todo: Todo; e: Esquema; api: ApiEsquemas; vuelve: () => void; hecho: () => Promise<void>; buzon?: string; guardaPrimero?: (i: Inicio) => void }) {
  const [modo, setModo] = useState<Modo>(e.flujo.inicio ? "primero" : "sigue"), [ini, setIni] = useState<Inicio>(e.flujo.inicio || INICIO), [sale, setSale] = useState<Cuando>(null), nuevo = modo === "primero", e1 = nuevo ? conPrimero(e, ini) : e;
  const [filas, setFilas] = useState<Fila[]>([]), [fecha, setFecha] = useState(""), [asunto, setAsunto] = useState(""), [buzon, setBuzon] = useState(""), [busca, setBusca] = useState(true), [ocupado, setOcupado] = useState(false), [fijos, setFijos] = useState<Datos>({});
  const uso = usaDatos(todo, e1, fijos), cols = ["Nombre", "Empresa", ...uso.usa.filter((k) => !["Nombre", "Empresa", ...DATOS_FIJOS].includes(k))], sinHilo = filas.filter((x) => x.f && !nuevo && !x.f.hay_hilo), buzones = (nuevo ? filas.find((x) => x.f) : sinHilo[0])?.f?.buzones || [];
  const pon = (email: string, x: (f: Fila) => Fila) => setFilas((l) => l.map((f) => (f.email === email ? x(f) : f)));
  const falta = (x: Fila) => !x.f ? "Buscando…" : usaDatos(todo, e1, { ...x.datos, ...fijos }).faltan.filter((k) => !DATOS_FIJOS.includes(k)).length ? "Falta un dato" : uso.pdfs.some((p) => !x.pdfs[p.id]) ? "Falta su PDF" : !nuevo && !x.f.hay_hilo && !asunto.trim() ? "Falta el asunto" : null;
  const listas = filas.filter((x) => !falta(x)), bloquea = (nuevo && (faltaInicio(ini) || faltaSale(sale))) || (uso.fijosQueFaltan.some((k) => !fijos[k]?.trim()) ? `Falta: ${uso.fijosQueFaltan.join(", ")}` : e.pide_fecha && !fecha ? "Elige la fecha" : !listas.length ? "Todavía no hay nadie listo" : null);
  const anade = (h: { email: string; nombre: string; empresa: string; buzon?: string }) => {
    const vivo = h.buzon || miBuzon;
    if (filas.some((x) => x.email === h.email)) { setFilas(filas.filter((x) => x.email !== h.email)); return; }
    if (filas.length >= 100) { toast.error("Como mucho, 100 a la vez."); return; }
    setFilas((l) => [...l, { email: h.email, nombre: h.nombre, datos: { Nombre: h.nombre.split(" ")[0] || "", Empresa: h.empresa }, pdfs: {}, f: null, vivo }]);
    void intenta(async () => { try { const f = await api.pide<Ficha>("ficha", { email: h.email, ...(vivo ? { buzon: vivo } : {}) }); setBuzon((b) => b || (f.buzones.find((k) => k.id === miBuzon) || f.buzones[0])?.id || ""); pon(h.email, (x) => ({ ...x, f, nombre: x.nombre || f.nombre, datos: { ...x.datos, Nombre: x.datos.Nombre || f.nombre.split(" ")[0] || "", Empresa: x.datos.Empresa || f.empresa } })); } catch (err) { setFilas((l) => l.filter((x) => x.email !== h.email)); throw err; } });
  };
  const reparte = (p: Pdf) => setFilas((l) => { const a = deQuienEs(p.nombre, l.map((x) => ({ email: x.email, nombre: x.nombre, empresa: x.datos.Empresa || "" }))); if (!a) { toast(`No sé de quién es «${p.nombre}»`, { description: "Súbelo en su fila, o ponle en el nombre su empresa." }); return l; } return l.map((x) => (x.email === a ? { ...x, pdfs: { ...x.pdfs, [uso.pdfs.find((s) => !x.pdfs[s.id])?.id || uso.pdfs[0].id]: p } } : x)); });
  const empieza = async () => {
    setOcupado(true);
    await intenta(async () => {
      await guardaFijos(api, todo, { ...uso.datos, ...fijos }, uso.fijosQueFaltan);
      const r = await api.pide<{ hechas: string[]; fallan: { email: string; error: string }[]; aviso?: string | null }>("empieza", { esquema_id: e.id, inicio: e.pide_fecha ? fecha : nuevo ? undefined : inicioHoy(), ...(nuevo ? { primero: ini, sale } : {}), personas: listas.map((x) => ({ email: x.email, nombre: x.nombre || x.datos.Nombre, empresa: x.datos.Empresa, datos: x.datos, pdfs: x.pdfs, asunto, account_id: (!nuevo && x.f?.buzon) || buzon, ...(!nuevo && x.f?.hilo ? { hilo: x.f.hilo } : {}), ...(!nuevo && x.vivo ? { buzon: x.vivo } : {}) })) });
      if (nuevo && !igual(e.flujo.inicio, ini)) guardaPrimero?.(ini);
      if (r.aviso) toast.warning(`El primer correo no ha salido: ${r.aviso}`);
      toast.success(`${cuantos(r.hechas.length)} en marcha`); for (const f of r.fallan.slice(0, 4)) toast.error(`${f.email}: ${f.error}`);
      await hecho();
    });
    setOcupado(false);
  };
  return (
    <>
      <div className="es-top1"><Volver a={vuelve} texto="Volver al esquema" /><div style={{ flex: "1 1 300px" }}><h2 className="es-t1">Varios clientes a la vez</h2><div className="es-g" style={{ fontSize: 15, marginTop: 3 }}>{e.nombre}. Cada uno recibe el suyo, con sus datos y su PDF.</div></div></div>
      <Opciones varios modo={modo} pon={setModo} />
      {nuevo && <div className="fl-2"><section className="sg-card es-pad"><Redacta v={ini} pon={setIni} api={api} />{buzones.length > 1 && <label className="es-campo">Sale desde<select className="fl-in" value={buzon} onChange={(x) => setBuzon(x.target.value)}>{buzones.map((b) => <option key={b.id} value={b.id}>{b.email}</option>)}</select></label>}</section>
        <section className="sg-card es-pad k1" style={{ alignSelf: "start" }}><h3 className="es-t2">{filas[0] ? `Así le llega a ${quien(filas[0])}` : "Así les llega"}</h3><Llega v={ini} d={{ ...uso.datos, ...fijos, ...(filas[0]?.datos || { Nombre: "Nombre", Empresa: "Empresa" }) }} pdf={ini.pdf?.quien === "todos" ? ini.pdf.nombre : filas[0]?.pdfs[PRIMERO]?.nombre} de={buzones.find((b) => b.id === buzon)?.email} /><Sale v={sale} pon={setSale} hora={e.hora} /></section></div>}
      {(e.pide_fecha || uso.fijosQueFaltan.length > 0 || sinHilo.length > 0) && <section className="sg-card" style={{ padding: "4px 20px 18px" }}>{e.pide_fecha && <Fecha v={fecha} pon={setFecha} titulo={nuevo ? "¿Cuándo empiezan los follow-ups?" : undefined} />}{uso.fijosQueFaltan.map((k) => <label key={k} className="es-campo">{k}<input className={`fl-in${fijos[k] ? "" : " miss"}`} placeholder={PISTA[k]} value={fijos[k] || ""} onChange={(x) => setFijos({ ...fijos, [k]: x.target.value })} /></label>)}
        {sinHilo.length > 0 && <><label className="es-campo">Asunto para los que no tienen conversación ({sinHilo.length})<input className={`fl-in${asunto ? "" : " miss"}`} placeholder="Ej.: La propuesta" value={asunto} onChange={(x) => setAsunto(x.target.value)} /></label>{buzones.length > 1 && <label className="es-campo">Y se les escribe desde<select className="fl-in" value={buzon} onChange={(x) => setBuzon(x.target.value)}>{buzones.map((b) => <option key={b.id} value={b.id}>{b.email}</option>)}</select></label>}</>}</section>}
      <section className="sg-card" style={{ padding: "18px 20px" }}><div className="es-top1"><h3 style={{ margin: 0, fontSize: 16, flex: "1 1 160px" }}>{filas.length ? cuantos(filas.length) : "¿A quién?"}</h3><button type="button" className="ag-ghost fl-b" aria-expanded={busca} onClick={() => setBusca(!busca)}><Ic d={busca ? D.up : D.plus} size={16} sw={2.4} />{busca ? "Cerrar la búsqueda" : "Añadir más"}</button>{uso.pdfs.length > 0 && filas.length > 0 && <SubePdf api={api} varios className="ag-ghost fl-b" onPdf={reparte}><Ic d={D.subir} size={16} />Subir varios PDF</SubePdf>}</div>
        {busca && <div style={{ marginTop: 12 }}><Buscador api={api} buzon={miBuzon} elige={anade} marcados={new Set(filas.map((x) => x.email))} /></div>}
        {filas.length > 0 && <div style={{ overflowX: "auto", marginTop: 12 }}><table className="fl-t" style={{ minWidth: 420 + 150 * (cols.length + uso.pdfs.length) }}><thead><tr><th>Persona</th>{cols.map((c) => <th key={c}>{c}</th>)}{uso.pdfs.map((s) => <th key={s.id}>{s.nombre}</th>)}<th /></tr></thead><tbody>{filas.map((x) => { const m = falta(x); return (
          <tr key={x.email}><td><span style={{ display: "flex", alignItems: "center", gap: 10, whiteSpace: "nowrap" }}><Cara p={x} /><span className="es-dos"><b>{quien(x)}</b><span>{x.email}</span></span></span></td>
            {cols.map((c) => <td key={c}><input aria-label={`${c} de ${quien(x)}`} className={`fl-in${uso.usa.includes(c) && !x.datos[c]?.trim() ? " miss" : ""}`} placeholder={PISTA[c] || "Escríbelo"} value={x.datos[c] || ""} onChange={(ev) => pon(x.email, (o) => ({ ...o, datos: { ...o.datos, [c]: ev.target.value } }))} /></td>)}
            {uso.pdfs.map((s) => <td key={s.id}><SubePdf api={api} className={`fl-cellpdf${x.pdfs[s.id] ? "" : " miss"}`} etiqueta={`PDF de ${quien(x)}`} onPdf={(p) => pon(x.email, (o) => ({ ...o, pdfs: { ...o.pdfs, [s.id]: p } }))}>{x.pdfs[s.id]?.nombre || "Subir PDF"}</SubePdf></td>)}
            <td><span style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", whiteSpace: "nowrap" }}><span className={`ag-chip ${m ? "es-ama" : "es-ok"}`}>{m || "Listo"}</span><button type="button" className="es-mas" aria-label={`Quitar a ${quien(x)}`} onClick={() => setFilas(filas.filter((o) => o.email !== x.email))}><Ic d={D.x} size={15} /></button></span></td></tr>); })}</tbody></table></div>}</section>
      {filas.length > 0 && <section className="sg-card" style={{ padding: "16px 20px", display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}><div style={{ flex: "1 1 320px" }}><b style={{ fontSize: 16 }}>{listas.length} de {filas.length} {filas.length === 1 ? "listo" : "listos"}</b><div className="es-g" style={{ marginTop: 2 }}>Salen con unos minutos entre uno y otro, nunca todos a la vez.</div></div><button type="button" className="ag-btn" style={{ minHeight: 50, fontSize: 16 }} disabled={!!bloquea || ocupado} onClick={() => void empieza()}>{ocupado ? "Un momento…" : bloquea || `Empezar con ${listas.length === 1 ? "el que está listo" : `los ${listas.length} listos`}`}</button></section>}
    </>
  );
}
