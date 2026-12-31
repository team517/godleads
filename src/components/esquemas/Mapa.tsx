import { useState } from "react";
import { faltaEnEsquema, type Esquema, type Persona, type Todo } from "./comun";
import { Cara, cuando, D, destino, dia, donde, icono, Ic, Mayus, PdfTag, quien } from "./piezas";

const plano = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
export const cuantos = (n: number) => (n === 1 ? "1 cliente" : `${n} clientes`);
const CORTO: Record<string, string> = { respuesta: "Ha contestado", reunion: "Tiene reunión", llamada: "Llámale", fin: "No contesta", error: "No ha salido" };
const MAX = 4;

function Ficha({ p, apagada, abre }: { p: Persona; apagada: boolean; abre: () => void }) {
  const { toca } = donde(p), hot = p.estado === "esperando";
  const t = hot ? CORTO[p.motivo || ""] || "Te espera" : p.estado === "pausado" ? (p.motivo === "yo" ? "Le contestas tú" : "En pausa") : toca ? Mayus(dia(toca.cuando)) : "Todo enviado";
  return (
    <button type="button" className={`es-pill${hot ? " hot" : ""}${p.estado === "pausado" ? " off" : ""}${apagada ? " dim" : ""}`} aria-label={`${quien(p)}: ${t}`} onClick={abre}>
      <Cara p={p} s={30} /><span style={{ minWidth: 0 }}><b>{quien(p)}</b><span>{t}</span></span>
    </button>
  );
}

function Linea({ e, gente, todos, busca, abre, edita }: { e: Esquema; gente: Persona[]; todos: Esquema[]; busca: (p: Persona) => boolean; abre: (p: Persona) => void; edita: () => void }) {
  const [mas, setMas] = useState<number | null>(null), n = e.pasos.length, falta = faltaEnEsquema(e);
  const en = (i: number) => gente.filter((p) => Math.min(Math.max(0, donde(p).i), n - 1) === i);
  return (
    <section className={`sg-card es-lane ${e.color}`} aria-label={e.nombre}>
      <div className="es-lh"><i className="es-sq" /><h3 className="es-t2">{e.nombre}</h3><span className="es-g">{gente.length ? cuantos(gente.length) : "Vacío"}</span>
        {falta && <span className="es-falta">{falta}</span>}<button type="button" className="es-ed0" onClick={edita}>{falta ? "Completar" : "Editar"}</button></div>
      {n > 0 && <div className="es-line" style={{ gridTemplateColumns: `repeat(${n}, minmax(${n > 6 ? 150 : 0}px, 1fr))` }}>{e.pasos.map((s, i) => {
        const g = en(i), ve = mas === i ? g : g.slice(0, MAX);
        return (
          <div className="es-stop" key={s.id}><div className="es-top"><span className="es-nd"><Ic d={icono[s.tipo]} size={17} /></span></div>
            <div className="es-lb"><span className="es-day">Día {s.dia}</span><b>{s.nombre}</b>{s.adjuntos.length > 0 && <PdfTag />}</div>
            <div className="es-ppl">{ve.map((p) => <Ficha key={p.id} p={p} apagada={!busca(p)} abre={() => abre(p)} />)}{g.length > MAX && <button type="button" className="es-mas" onClick={() => setMas(mas === i ? null : i)}>{mas === i ? "Ver menos" : `${g.length - MAX} más`}</button>}</div></div>
        );
      })}</div>}
      {e.caminos.length > 0 && <div className="es-si-l">{e.caminos.map((c) => { const d = destino(c.va, todos); return <span key={c.id} className={d.k}>Si {c.tipo === "silencio" ? "no contesta" : c.si.replace(/^./, (x) => x.toLowerCase())}<Ic d={D.next} size={13} sw={2.4} /><b>{d.t}</b></span>; })}</div>}
    </section>
  );
}

export function Mapa({ todo, abre, edita, crea, anade, datos }: { todo: Todo; abre: (p: Persona) => void; edita: (e: Esquema) => void; crea: () => void; anade: () => void; datos: () => void }) {
  const [q, setQ] = useState(""), n = plano(q.trim());
  const busca = (p: Persona) => !n || plano(`${p.nombre} ${p.empresa} ${p.email}`).includes(n);
  const vivas = todo.personas.filter((p) => ["activo", "esperando", "pausado"].includes(p.estado)), hot = vivas.filter((p) => p.estado === "esperando"), fin = todo.personas.filter((p) => ["cliente", "fuera"].includes(p.estado));
  const sueltas = vivas.filter((p) => !todo.esquemas.some((e) => e.id === p.esquema_id && e.pasos.length));
  const frase = (p: Persona) => (p.motivo === "respuesta" ? `«${corta(p.lectura?.cita || p.respuesta || "")}»` : p.aviso || "");
  return (
    <>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <div style={{ flex: "1 1 320px", minWidth: 0 }}><h2 className="fl-h" style={{ fontSize: 32 }}>Dónde está cada cliente</h2><p className="fl-p" style={{ marginTop: 6 }}>{vivas.length ? `${cuantos(vivas.length)} en seguimiento. ` : ""}Los mensajes salen solos y se paran cuando contestan.</p></div>
        {vivas.length > 0 && <label className="es-find"><Ic d={D.search} size={17} sw={2} /><span className="fl-sr">Buscar un cliente</span><input placeholder="Buscar cliente" value={q} onChange={(e) => setQ(e.target.value)} /></label>}
        <button type="button" className="ag-ghost fl-b" onClick={datos} aria-label="Tu nombre y tu enlace"><Ic d={D.sliders} size={17} />Tus datos</button>
        <button type="button" className="ag-ghost fl-b" onClick={crea}><Ic d={D.flow} size={17} />Crear esquema</button>
        <button type="button" className="ag-btn fl-b" onClick={anade}><Ic d={D.plus} size={17} sw={2.4} />Añadir cliente</button>
      </div>
      {hot.length > 0 && (
        <section className="es-hot es-pinta" aria-label="Te esperan"><h3 className="es-t2" style={{ display: "flex", alignItems: "center", gap: 9 }}><i className="es-dot" />{hot.length === 1 ? "1 cliente te espera" : `${hot.length} clientes te esperan`}</h3>
          <div className="es-hotg">{hot.filter(busca).map((p) => { const d = p.lectura?.va ? destino(p.lectura.va, todo.esquemas) : null; return (
            <button key={p.id} type="button" className="es-hc" onClick={() => abre(p)}>
              <span style={{ display: "flex", alignItems: "center", gap: 11 }}><Cara p={p} s={42} /><span className="es-dos"><b>{quien(p)}</b><span>{p.empresa || p.email}</span></span></span>
              <span className="es-q">{frase(p)}</span>
              <span className="es-hf">{p.motivo === "llamada" ? <span className="ag-chip es-gris"><Ic d={D.phone} size={14} />Llamada</span> : d?.esta ? <span className={`es-tag ${d.k}`}><Ic d={D.star} size={14} />{d.t}</span> : p.motivo === "respuesta" && !p.leida ? <span className="ag-chip es-gris">Funny lo está leyendo…</span> : null}
                <span className="es-go">{p.motivo === "error" ? "Ver" : "Elegir"}<Ic d={D.next} size={15} sw={2.4} /></span></span>
            </button>); })}</div>
        </section>
      )}
      {todo.esquemas.map((e) => <Linea key={e.id} e={e} todos={todo.esquemas} gente={vivas.filter((p) => p.esquema_id === e.id)} busca={busca} abre={abre} edita={() => edita(e)} />)}
      {sueltas.length > 0 && <section className="sg-card es-lane k6" aria-label="Mensajes sueltos"><div className="es-lh"><i className="es-sq" /><h3 className="es-t2">Mensajes sueltos</h3><span className="es-g">{cuantos(sueltas.length)}</span></div><div className="es-ppl" style={{ flexDirection: "row", flexWrap: "wrap", padding: "0 20px" }}>{sueltas.map((p) => <Ficha key={p.id} p={p} apagada={!busca(p)} abre={() => abre(p)} />)}</div></section>}
      <button type="button" className="fl-addstep" style={{ margin: 0, minHeight: 58 }} onClick={crea}><Ic d={D.plus} size={17} sw={2.4} />{todo.esquemas.length ? "Crear otro esquema" : "Crear tu primer esquema"}</button>
      {fin.length > 0 && <details className="es-cierra"><summary>Ya no están en seguimiento ({fin.length})</summary><ul className="sg-card" style={{ padding: "4px 14px" }}>{fin.map((p) => <li key={p.id}><button type="button" className="es-fila" onClick={() => abre(p)}><Cara p={p} /><span className="es-dos"><b>{quien(p)}</b><span>{p.empresa || p.email} · {cuando(p.updated_at)}</span></span><span className={`ag-chip ${p.estado === "cliente" ? "es-ok" : "es-gris"}`}>{p.estado === "cliente" ? "Ya es cliente" : "Fuera"}</span></button></li>)}</ul></details>}
    </>
  );
}
export const corta = (t: string, n = 150) => { const s = t.replace(/\s+/g, " ").trim(); return s.length > n ? `${s.slice(0, n).replace(/\s\S*$/, "")}…` : s; };
