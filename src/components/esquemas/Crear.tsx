import { useMemo, useState } from "react";
import { destinoDe, leeTexto, nuevoId, pasoNuevo, type Camino, type Esquema } from "./comun";
import { D, deTipo, destino, icono, Ic, Volver } from "./piezas";

const EJEMPLO = `Pendiente de decisión
Para cuando está valorando la propuesta
Día 3: Preguntar qué le parece
Día 7: Enviar PDF con un caso de éxito
Día 12: Ofrecer una reunión
Día 18: Llamarle
Si dice que sí → Ya es cliente
Si no contesta → Sacarlo`;
export type Borrador = Omit<Esquema, "id" | "posicion"> & { id: string | null };
export const libre = (es: Esquema[]) => ["k5", "k6", "k1", "k2", "k3", "k4"].find((k) => !es.some((e) => e.color === k)) || "k5";
export const enBlanco = (es: Esquema[]): Borrador => ({ id: null, nombre: "", cuando: "", color: libre(es), hora: "10:00", pide_fecha: false, pasos: [], caminos: [] });

/** Dos maneras de empezar: dibujarlo de cero o escribirlo y que se dibuje solo. */
export function Crear({ es, vuelve, sigue }: { es: Esquema[]; vuelve: () => void; sigue: (b: Borrador, escribe: boolean) => void }) {
  const [t, setT] = useState(EJEMPLO), r = useMemo(() => leeTexto(t), [t]);
  const caminos = r.dice.map((c): Camino & { a: string } => ({ id: nuevoId(), tipo: /^no (contesta|responde)/i.test(c.si) ? "silencio" : "dice", si: c.si, va: destinoDe(c.va, es) || "", a: c.va }));
  const crea = () => sigue({ ...enBlanco(es), nombre: r.nombre || "Esquema nuevo", cuando: r.cuando, pasos: r.pasos.map((p) => pasoNuevo(p.tipo, p.dia, p.nombre)), caminos: caminos.map(({ a: _a, ...c }) => ({ ...c, si: c.tipo === "silencio" ? "" : c.si })) }, true);
  return (
    <>
      <div className="es-top1"><Volver a={vuelve} /><div style={{ flex: "1 1 300px" }}><h2 className="es-t1">Crear un esquema</h2><div className="es-g" style={{ fontSize: 15, marginTop: 3 }}>Dibújalo desde cero o escríbelo y se dibuja solo.</div></div></div>
      <button type="button" className="fl-m k1" onClick={() => sigue(enBlanco(es), false)}><span className="es-kind"><Ic d={D.plus} size={20} sw={2.4} /></span><span style={{ flex: 1 }}><b style={{ display: "block", fontSize: 17 }}>Desde cero</b><span className="es-g">Una hoja en blanco: vas poniendo mensajes, PDF, reuniones y qué hacer si te dice una cosa u otra.</span></span><Ic d={D.next} size={18} sw={2.2} /></button>
      <div className="es-c2">
        <section className="sg-card es-pad"><label htmlFor="esq-plan" style={{ fontSize: 16, fontWeight: 700 }}>O escríbelo</label><div className="es-g" style={{ marginTop: 2 }}>La primera línea es el nombre. Después, los días y los «Si… → …».</div><textarea id="esq-plan" className="li-ta" style={{ marginTop: 10, minHeight: 270, fontSize: 16, lineHeight: 1.65 }} value={t} onChange={(e) => setT(e.target.value)} /></section>
        <section className="sg-card es-pad k5" style={{ display: "flex", flexDirection: "column" }}><div className="es-top1"><i className="es-sq" /><h3 className="es-t2">{r.nombre || "Esquema nuevo"}</h3></div>
          {r.pasos.length ? <ol className="es-v" style={{ marginTop: 18 }}>{r.pasos.map((s, i) => <li key={i}><span className="es-nd"><Ic d={icono[s.tipo]} size={16} /></span><span className="es-dos"><b>{s.nombre}</b><span>{deTipo(s.tipo)}</span></span><span className="es-day">Día {s.dia}</span></li>)}</ol> : <p className="es-g" style={{ fontSize: 15 }}>Escribe un paso, por ejemplo: «Día 3: Preguntar si lo han hablado».</p>}
          {caminos.length > 0 && <ul className="es-tree">{caminos.map((c) => { const d = destino(c.va, es); return <li key={c.id}><span className="es-si">Si</span><span style={{ fontSize: 15 }}>{c.tipo === "silencio" ? "no contesta" : c.si.replace(/^./, (x) => x.toLowerCase())}</span><span className={`es-tag ${d.k}`}>{d.esta ? d.t : `¿${c.a}?`}</span></li>; })}</ul>}
          <button type="button" className="ag-btn es-go1" style={{ marginTop: "auto" }} disabled={!r.pasos.length} onClick={crea}>Crear esquema</button><div className="es-g" style={{ textAlign: "center", marginTop: 8 }}>Funny escribe los mensajes y tú los repasas.</div></section>
      </div>
    </>
  );
}
