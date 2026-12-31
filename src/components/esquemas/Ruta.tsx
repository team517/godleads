import { useState } from "react";
import { DATOS_CRM, type ApiEsquemas, type Datos, type Persona } from "./comun";
import { Archivo, Cara, cuando, D, dia, donde, icono, Ic, intenta, Mayus, PdfTag, pila, quien, Texto, Volver } from "./piezas";
import { corta } from "./Mapa";

const EST: Record<string, [string, string]> = { pendiente: ["Pendiente", "es-gris"], enviando: ["Saliendo…", "es-gris"], enviado: ["Enviado", "es-ok"], hecho: ["Hecha", "es-ok"], saltado: ["Saltado", "es-gris"], error: ["No ha salido", "es-mal"] };

export function Ruta({ p, api, vuelve, recarga, cambia, otraVez }: { p: Persona; api: ApiEsquemas; vuelve: () => void; recarga: () => Promise<void>; cambia: () => void; otraVez: () => void }) {
  const { envios, toca, i: aqui } = donde(p), [sel, setSel] = useState<string | null>(null), s = envios.find((x) => x.id === sel) || toca || envios[envios.length - 1];
  const [edita, setEdita] = useState<string | null>(null), [d, setD] = useState<Datos | null>(null), [ocupado, setOcupado] = useState(false);
  const vivo = p.estado === "activo" || p.estado === "pausado", k = p.esquema_color, previo = p.historial[p.historial.length - 1];
  const va = async (f: () => Promise<unknown>, bien: string) => { setOcupado(true); const ok = await intenta(f, bien); await recarga(); setOcupado(false); return ok; };
  const chip = p.estado === "activo" ? (toca ? ["En marcha", "es-ok"] : ["Todo enviado", "es-gris"]) : p.estado === "pausado" ? [p.motivo === "yo" ? "Le contestas tú" : "En pausa", "es-ama"] : p.estado === "cliente" ? ["Ya es cliente", "es-ok"] : ["Fuera", "es-gris"];
  return (
    <>
      <div className="es-top1"><Volver a={vuelve} /><Cara p={p} s={46} /><div style={{ flex: "1 1 200px", minWidth: 0 }}><h2 className="es-t1">{quien(p)}{p.empresa && <span className="es-g" style={{ fontSize: "inherit", fontWeight: 500 }}> · {p.empresa}</span>}</h2><div className="es-g" style={{ marginTop: 2, overflowWrap: "anywhere" }}>{p.email}</div></div>
        <span className={`ag-chip ${chip[1]}`}>{chip[0]}</span>
        {vivo ? <><button type="button" className="ag-ghost fl-b" disabled={ocupado} onClick={() => void va(() => api.pide(p.estado === "activo" ? "pausa" : "sigue", { id: p.id }), p.estado === "activo" ? "En pausa: no sale nada." : "Vuelve a estar en marcha.")}>{p.estado === "activo" ? "Pausar" : "Seguir"}</button><button type="button" className="fl-dark fl-b" onClick={cambia}>Cambiar de esquema</button></> : <button type="button" className="fl-dark fl-b" onClick={otraVez}>Volver a escribirle</button>}</div>
      {p.aviso && <div className="es-say" style={{ padding: "13px 18px", fontSize: 15 }}>{p.aviso}</div>}
      {previo && <div className="es-prev"><span className={`es-tag ${previo.color}`}>{previo.nombre}</span>{previo.dijo && <><span className="es-ar"><Ic d={D.next} size={16} sw={2.2} /></span><span style={{ fontSize: 15, fontStyle: "italic", minWidth: 0 }}>«{corta(previo.dijo, 90)}»</span></>}<span className="es-ar"><Ic d={D.next} size={16} sw={2.2} /></span><span className={`es-tag ${k}`}>{vivo ? p.esquema_nombre : chip[0]}</span></div>}
      {envios.length > 0 && <section className={`sg-card es-route ${k}`} aria-label="Su esquema"><div className="es-lh"><i className="es-sq" /><h3 className="es-t2">{p.esquema_nombre}</h3></div>
        <div className="es-big" style={{ gridTemplateColumns: `repeat(${envios.length}, minmax(${envios.length > 6 ? 130 : 0}px, 1fr))`, overflowX: "auto" }}>{envios.map((x, i) => {
          const yo = vivo && i === aqui && !!toca, pasado = ["enviado", "hecho", "saltado"].includes(x.estado);
          return <button key={x.id} type="button" className={`es-st ${yo ? "here" : pasado ? "done" : "next"}${s?.id === x.id ? " sel" : ""}`} aria-pressed={s?.id === x.id} onClick={() => { setSel(x.id); setEdita(null); }}><span className="es-top">{yo ? <span className="es-me"><Cara p={p} s={56} /></span> : <span className="es-nd"><Ic d={pasado && x.estado !== "saltado" ? D.check : icono[x.tipo]} size={20} /></span>}</span><span className="es-lb"><b>{x.nombre}</b><span className="es-g" style={{ fontSize: 13.5 }}>{Mayus(dia(x.enviado_at || x.cuando))}</span>{x.adjuntos.length > 0 && <PdfTag />}</span></button>;
        })}</div></section>}
      <div className="fl-2">
        {s && <section className="sg-card es-pad"><div style={{ display: "flex", alignItems: "center", gap: 11, flexWrap: "wrap" }}><span className={`es-kind ${k}`}><Ic d={icono[s.tipo]} size={18} /></span><div style={{ flex: "1 1 180px" }}><b style={{ display: "block", fontSize: 17 }}>{s.nombre}</b><span className="es-g">{Mayus(cuando(s.enviado_at || s.cuando))}</span></div><span className={`ag-chip ${EST[s.estado]?.[1] || "es-gris"}`}>{s.nota === "Reintentando" && s.estado === "pendiente" ? "Reintentando" : EST[s.estado]?.[0]}</span></div>
          {s.tipo === "call" ? <p style={{ fontSize: 15.5, lineHeight: 1.55, margin: "14px 0 0" }}>Ese día te sale en amarillo para que le llames. Después marcas qué te ha dicho.</p>
            : edita !== null ? <><textarea className="li-ta" style={{ marginTop: 14, minHeight: 170 }} aria-label="Mensaje" value={edita} onChange={(e) => setEdita(e.target.value)} /><div style={{ display: "flex", gap: 8, marginTop: 10 }}><button type="button" className="fl-dark fl-b" disabled={ocupado} onClick={() => void va(() => api.pide("texto", { id: p.id, envio: s.id, texto: edita }), `Cambiado, sólo para ${pila(p)}.`).then((ok) => ok && setEdita(null))}>Guardar</button><button type="button" className="ag-ghost fl-b" onClick={() => setEdita(null)}>Cancelar</button></div></>
            : <div className="es-globo es-msg"><Texto t={s.texto} d={p.datos} /></div>}
          {s.adjuntos.map((a, i) => <div key={i} style={{ marginTop: 10 }}><Archivo api={api} a={a} /></div>)}
          {vivo && s.estado === "pendiente" && edita === null && <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 14 }}>
            {s.id === toca?.id && s.tipo !== "call" && <button type="button" className="fl-dark fl-b" disabled={ocupado} onClick={() => void va(() => api.pide("ya", { id: p.id }), "Enviado.")}><Ic d={D.send} size={16} />{ocupado ? "Un momento…" : "Enviar ahora"}</button>}
            {s.id === toca?.id && <button type="button" className="ag-ghost fl-b" disabled={ocupado} onClick={() => void va(() => api.pide("tarde", { id: p.id }), "Un día más tarde, y los siguientes también.")}><Ic d={D.clock} size={16} />Un día más tarde</button>}
            {s.tipo !== "call" && <button type="button" className="ag-ghost fl-b" onClick={() => setEdita(s.texto)}><Ic d={D.edit} size={16} />Cambiar el texto</button>}</div>}
        </section>}
        <div style={{ display: "flex", flexDirection: "column", gap: 14, minWidth: 0 }}>
          {vivo && <div className="es-say" style={{ padding: "16px 18px" }}><b style={{ fontSize: 15.5 }}>Si {pila(p)} contesta, se para solo</b><div style={{ fontSize: 14.5, lineHeight: 1.5, marginTop: 3 }}>Te sale en amarillo y eliges qué toca.</div></div>}
          <section className="sg-card" style={{ padding: "18px 20px 12px" }}><div style={{ display: "flex", alignItems: "center", marginBottom: 6 }}><h3 style={{ margin: 0, fontSize: 16, flex: 1 }}>Sus datos</h3>{vivo && (d ? <button type="button" className="es-mas" disabled={ocupado} onClick={() => void va(() => api.pide("datos", { id: p.id, datos: d }), "Guardado.").then((ok) => ok && setD(null))}>Guardar</button> : <button type="button" className="es-mas" onClick={() => setD({ ...p.datos })}>Editar</button>)}</div>
            {[...new Set([...DATOS_CRM, ...Object.keys(p.datos)])].map((x) => <label key={x} className="es-kv"><span>{x}</span>{d ? <input className="fl-in" value={d[x] || ""} onChange={(e) => setD({ ...d, [x]: e.target.value })} /> : <b style={{ fontWeight: 600, overflowWrap: "anywhere" }}>{p.datos[x] || "Sin poner"}</b>}</label>)}</section>
        </div>
      </div>
    </>
  );
}
