import { useState } from "react";
import { toast } from "sonner";
import { DATOS_FIJOS, faltaEnEsquema, inicioHoy, type ApiEsquemas, type Datos, type Ficha, type Pdf, type Todo } from "./comun";
import { Cara, D, guardaFijos, Ic, intenta, PISTA, quien, SubePdf, usaDatos, Volver } from "./piezas";
import { Fecha } from "./Elegir";
import { cuantos } from "./Mapa";
import { Buscador } from "./Persona";

interface Fila { email: string; nombre: string; datos: Datos; pdfs: Record<string, Pdf>; f: Ficha | null }
const plano = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
/** «Contrato Brumavel.pdf» → la fila de Brumavel. Sólo si no hay duda. */
export function deQuienEs(archivo: string, filas: { email: string; nombre: string; empresa: string }[]): string | null {
  const a = ` ${plano(archivo.replace(/\.pdf$/i, ""))} `, tiene = (s: string) => { const x = plano(s); return x.length > 2 && a.includes(` ${x} `); };
  for (const prueba of [(f: typeof filas[0]) => tiene(f.email), (f: typeof filas[0]) => tiene(f.nombre), (f: typeof filas[0]) => tiene(f.empresa), (f: typeof filas[0]) => tiene(f.email.split("@")[1].split(".")[0]), (f: typeof filas[0]) => tiene(f.nombre.split(" ")[0])]) { const r = filas.filter(prueba); if (r.length === 1) return r[0].email; }
  return null;
}

export function Varios({ todo, api, vuelve, hecho }: { todo: Todo; api: ApiEsquemas; vuelve: () => void; hecho: () => Promise<void> }) {
  const utiles = todo.esquemas.filter((e) => !faltaEnEsquema(e)), [sel, setSel] = useState<string | null>(utiles[0]?.id || null), [filas, setFilas] = useState<Fila[]>([]), [fecha, setFecha] = useState(""), [asunto, setAsunto] = useState(""), [buzon, setBuzon] = useState(""), [busca, setBusca] = useState(true), [ocupado, setOcupado] = useState(false), [fijos, setFijos] = useState<Datos>({});
  const e = utiles.find((x) => x.id === sel) || null, uso = usaDatos(todo, e, fijos), cols = ["Nombre", "Empresa", ...uso.usa.filter((k) => !["Nombre", "Empresa", ...DATOS_FIJOS].includes(k))], sinHilo = filas.filter((x) => x.f && !x.f.hay_hilo), buzones = sinHilo[0]?.f?.buzones || [];
  const pon = (email: string, x: (f: Fila) => Fila) => setFilas((l) => l.map((f) => (f.email === email ? x(f) : f)));
  const falta = (x: Fila) => !x.f ? "Buscando…" : usaDatos(todo, e, { ...x.datos, ...fijos }).faltan.filter((k) => !DATOS_FIJOS.includes(k)).length ? "Falta un dato" : uso.pdfs.some((p) => !x.pdfs[p.id]) ? "Falta su PDF" : !x.f.hay_hilo && !asunto.trim() ? "Falta el asunto" : null;
  const listas = filas.filter((x) => !falta(x)), bloquea = !e ? "Elige un esquema" : uso.fijosQueFaltan.some((k) => !fijos[k]?.trim()) ? `Falta: ${uso.fijosQueFaltan.join(", ")}` : e.pide_fecha && !fecha ? "Elige la fecha" : !listas.length ? "Todavía no hay nadie listo" : null;
  const anade = (h: { email: string; nombre: string; empresa: string }) => {
    if (filas.some((x) => x.email === h.email)) { setFilas(filas.filter((x) => x.email !== h.email)); return; }
    if (filas.length >= 100) { toast.error("Como mucho, 100 a la vez."); return; }
    setFilas((l) => [...l, { email: h.email, nombre: h.nombre, datos: { Nombre: h.nombre.split(" ")[0] || "", Empresa: h.empresa }, pdfs: {}, f: null }]);
    void intenta(async () => { try { const f = await api.pide<Ficha>("ficha", { email: h.email }); setBuzon((b) => b || f.buzones[0]?.id || ""); pon(h.email, (x) => ({ ...x, f, nombre: x.nombre || f.nombre, datos: { ...x.datos, Nombre: x.datos.Nombre || f.nombre.split(" ")[0] || "", Empresa: x.datos.Empresa || f.empresa } })); } catch (err) { setFilas((l) => l.filter((x) => x.email !== h.email)); throw err; } });
  };
  const reparte = (p: Pdf) => setFilas((l) => { const a = deQuienEs(p.nombre, l.map((x) => ({ email: x.email, nombre: x.nombre, empresa: x.datos.Empresa || "" }))); if (!a) { toast(`No sé de quién es «${p.nombre}»`, { description: "Súbelo en su fila, o ponle en el nombre su empresa." }); return l; } return l.map((x) => (x.email === a ? { ...x, pdfs: { ...x.pdfs, [uso.pdfs.find((s) => !x.pdfs[s.id])?.id || uso.pdfs[0].id]: p } } : x)); });
  const empieza = async () => {
    setOcupado(true);
    await intenta(async () => {
      await guardaFijos(api, todo, { ...uso.datos, ...fijos }, uso.fijosQueFaltan);
      const r = await api.pide<{ hechas: string[]; fallan: { email: string; error: string }[] }>("empieza", { esquema_id: sel, inicio: e!.pide_fecha ? fecha : inicioHoy(), personas: listas.map((x) => ({ email: x.email, nombre: x.nombre || x.datos.Nombre, empresa: x.datos.Empresa, datos: x.datos, pdfs: x.pdfs, asunto, account_id: x.f?.buzon || buzon })) });
      toast.success(`${cuantos(r.hechas.length)} en marcha`); for (const f of r.fallan.slice(0, 4)) toast.error(`${f.email}: ${f.error}`);
      await hecho();
    });
    setOcupado(false);
  };
  return (
    <>
      <div className="es-top1"><Volver a={vuelve} /><div style={{ flex: "1 1 300px" }}><h2 className="es-t1">Un esquema para varios clientes</h2><div className="es-g" style={{ fontSize: 15, marginTop: 3 }}>Cada uno recibe el suyo, con sus datos y su PDF.</div></div></div>
      <section className="sg-card" style={{ padding: "16px 20px" }}><div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}><b style={{ fontSize: 15, marginRight: 4 }}>Esquema</b>{utiles.map((x) => <button key={x.id} type="button" className={`fl-pill${sel === x.id ? " on" : ""}`} aria-pressed={sel === x.id} onClick={() => setSel(x.id)}>{x.nombre}</button>)}{!utiles.length && <span className="es-g">Todavía no hay ningún esquema terminado.</span>}</div>
        {e?.pide_fecha && <Fecha v={fecha} pon={setFecha} />}{uso.fijosQueFaltan.map((k) => <label key={k} className="es-campo">{k}<input className={`fl-in${fijos[k] ? "" : " miss"}`} placeholder={PISTA[k]} value={fijos[k] || ""} onChange={(x) => setFijos({ ...fijos, [k]: x.target.value })} /></label>)}
        {sinHilo.length > 0 && <><label className="es-campo">Asunto para los que no tienen conversación ({sinHilo.length})<input className={`fl-in${asunto ? "" : " miss"}`} placeholder="Ej.: La propuesta" value={asunto} onChange={(x) => setAsunto(x.target.value)} /></label>{buzones.length > 1 && <label className="es-campo">Y se les escribe desde<select className="fl-in" value={buzon} onChange={(x) => setBuzon(x.target.value)}>{buzones.map((b) => <option key={b.id} value={b.id}>{b.email}</option>)}</select></label>}</>}</section>
      <section className="sg-card" style={{ padding: "18px 20px" }}><div className="es-top1"><h3 style={{ margin: 0, fontSize: 16, flex: "1 1 160px" }}>{filas.length ? cuantos(filas.length) : "¿A quién?"}</h3><button type="button" className="ag-ghost fl-b" aria-expanded={busca} onClick={() => setBusca(!busca)}><Ic d={busca ? D.up : D.plus} size={16} sw={2.4} />{busca ? "Cerrar la búsqueda" : "Añadir más"}</button>{uso.pdfs.length > 0 && filas.length > 0 && <SubePdf api={api} varios className="ag-ghost fl-b" onPdf={reparte}><Ic d={D.subir} size={16} />Subir varios PDF</SubePdf>}</div>
        {busca && <div style={{ marginTop: 12 }}><Buscador api={api} elige={anade} marcados={new Set(filas.map((x) => x.email))} /></div>}
        {filas.length > 0 && <div style={{ overflowX: "auto", marginTop: 12 }}><table className="fl-t" style={{ minWidth: 420 + 150 * (cols.length + uso.pdfs.length) }}><thead><tr><th>Persona</th>{cols.map((c) => <th key={c}>{c}</th>)}{uso.pdfs.map((s) => <th key={s.id}>{s.nombre}</th>)}<th /></tr></thead><tbody>{filas.map((x) => { const m = falta(x); return (
          <tr key={x.email}><td><span style={{ display: "flex", alignItems: "center", gap: 10, whiteSpace: "nowrap" }}><Cara p={x} /><span className="es-dos"><b>{quien(x)}</b><span>{x.email}</span></span></span></td>
            {cols.map((c) => <td key={c}><input aria-label={`${c} de ${quien(x)}`} className={`fl-in${uso.usa.includes(c) && !x.datos[c]?.trim() ? " miss" : ""}`} placeholder={PISTA[c] || "Escríbelo"} value={x.datos[c] || ""} onChange={(ev) => pon(x.email, (o) => ({ ...o, datos: { ...o.datos, [c]: ev.target.value } }))} /></td>)}
            {uso.pdfs.map((s) => <td key={s.id}><SubePdf api={api} className={`fl-cellpdf${x.pdfs[s.id] ? "" : " miss"}`} etiqueta={`PDF de ${quien(x)}`} onPdf={(p) => pon(x.email, (o) => ({ ...o, pdfs: { ...o.pdfs, [s.id]: p } }))}>{x.pdfs[s.id]?.nombre || "Subir PDF"}</SubePdf></td>)}
            <td><span style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", whiteSpace: "nowrap" }}><span className={`ag-chip ${m ? "es-ama" : "es-ok"}`}>{m || "Listo"}</span><button type="button" className="es-mas" aria-label={`Quitar a ${quien(x)}`} onClick={() => setFilas(filas.filter((o) => o.email !== x.email))}><Ic d={D.x} size={15} /></button></span></td></tr>); })}</tbody></table></div>}</section>
      {filas.length > 0 && <section className="sg-card" style={{ padding: "16px 20px", display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}><div style={{ flex: "1 1 320px" }}><b style={{ fontSize: 16 }}>{listas.length} de {filas.length} {filas.length === 1 ? "listo" : "listos"}</b><div className="es-g" style={{ marginTop: 2 }}>Salen con unos minutos entre uno y otro, nunca todos a la vez.</div></div><button type="button" className="ag-btn" style={{ minHeight: 50, fontSize: 16 }} disabled={!!bloquea || ocupado} onClick={() => void empieza()}>{ocupado ? "Un momento…" : bloquea || `Empezar con ${listas.length === 1 ? "el que está listo" : `los ${listas.length} listos`}`}</button></section>}
    </>
  );
}
