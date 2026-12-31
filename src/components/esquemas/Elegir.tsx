import { useEffect, useMemo, useState } from "react";
import { enMeses, faltaEnEsquema, inicioHoy, SALIDAS, type ApiEsquemas, type Datos, type Esquema, type Pdf, type Persona, type Todo } from "./comun";
import { Archivo, Cara, D, deTipo, dia, donde, guardaFijos, icono, Ic, intenta, Mayus, pila, PISTA, Plan, PREGUNTA, quien, SubePdf, usaDatos, Volver } from "./piezas";

const PREG: Record<string, string> = { respuesta: "¿Por dónde seguimos?", llamada: "¿Qué te ha dicho?", fin: "¿Qué hacemos ahora?", reunion: "¿Qué toca después de la reunión?", error: "¿Qué hacemos?" };

/** Elegir la fecha para retomarlo: botones rápidos o el día que sea. */
export function Fecha({ v, pon, titulo = "¿Cuándo le escribes?" }: { v: string; pon: (d: string) => void; titulo?: string }) {
  const r = [["En 1 mes", enMeses(1)], ["En 3 meses", enMeses(3)], ["En 6 meses", enMeses(6)]];
  return (
    <div style={{ marginTop: 14 }}><b style={{ fontSize: 14.5 }}>{titulo}</b><div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
      {r.map(([t, d]) => <button key={t} type="button" className={`fl-pill${v === d ? " on" : ""}`} aria-pressed={v === d} onClick={() => pon(d)}>{t}</button>)}
      <input type="date" className="es-fecha" aria-label="Otro día" min={inicioHoy()} value={v} onChange={(e) => pon(e.target.value)} /></div></div>
  );
}

export function Elegir({ todo, p, api, vuelve, hecho, edita, cambiando }: { todo: Todo; p: Persona; api: ApiEsquemas; vuelve: () => void; hecho: () => Promise<void>; edita: (e: Esquema) => void; cambiando: boolean }) {
  const l = p.lectura, propuesto = l && todo.esquemas.some((e) => e.id === l.va) ? l.va : null;
  const [sel, setSel] = useState<string | null>(propuesto), [tocado, setTocado] = useState(false), [ocupado, setOcupado] = useState(false);
  const [puesto, setPuesto] = useState<Datos>({}), [pdfs, setPdfs] = useState<Record<string, Pdf>>({}), [fecha, setFecha] = useState(l?.fecha || "");
  // Funny puede tardar unos segundos en leerla: cuando llega, se marca sola si aún no has elegido.
  useEffect(() => { if (!tocado && propuesto) setSel(propuesto); if (l?.fecha) setFecha((f) => f || l.fecha!); }, [propuesto, l?.fecha]); // eslint-disable-line react-hooks/exhaustive-deps
  const e = todo.esquemas.find((x) => x.id === sel) || null, falta = e ? faltaEnEsquema(e) : null;
  const base = useMemo<Datos>(() => ({ ...p.datos, ...(l?.quien ? { "Quién decide": l.quien } : {}) }), [p.datos, l?.quien]);
  const u = usaDatos(todo, e, { ...base, ...puesto }), pedir = [...new Set([...usaDatos(todo, e, p.datos).faltan, ...(l?.quien && u.usa.includes("Quién decide") ? ["Quién decide"] : [])])];
  const sinPdf = u.pdfs.filter((x) => !pdfs[x.id]), inicio = e?.pide_fecha ? fecha : inicioHoy();
  const listo = !!e && !falta && !u.faltan.length && !sinPdf.length && !!inicio;
  const { toca } = donde(p), sigue = p.esquema_id && todo.esquemas.find((x) => x.id === p.esquema_id);

  const va = async (f: () => Promise<unknown>, bien: string) => { setOcupado(true); if (await intenta(f, bien)) await hecho(); setOcupado(false); };
  const empieza = () => va(async () => { await guardaFijos(api, todo, u.datos, u.fijosQueFaltan); await api.pide("elige", { id: p.id, va: e!.id, datos: Object.fromEntries(u.usa.map((k) => [k, u.datos[k]])), pdfs, inicio: e!.pide_fecha ? fecha : undefined }); }, `${pila(p)} empieza «${e?.nombre}»`);
  const fuera = (k: string) => va(() => api.pide("elige", { id: p.id, va: k }), k === "cliente" ? `¡${pila(p)} ya es cliente!` : k === "yo" ? "Le contestas tú. Su esquema se queda en pausa." : `${pila(p)} ya no está en seguimiento`);
  const r = p.respuesta || "", c = l?.cita || "", i = c ? r.indexOf(c) : -1;

  return (
    <>
      <div className="es-top1"><Volver a={vuelve} /><Cara p={p} s={46} /><div style={{ flex: "1 1 240px", minWidth: 0 }}><h2 className="es-t1">{cambiando ? `Cambiar el esquema de ${pila(p)}` : p.motivo === "respuesta" ? `${quien(p)} ha contestado` : quien(p)}</h2><div className="es-g" style={{ marginTop: 2 }}>{p.empresa || p.email} · {cambiando ? "está" : "estaba"} en {p.esquema_nombre}</div></div></div>
      {p.motivo === "respuesta" && <div className="es-say"><div style={{ fontSize: 19, lineHeight: 1.5, letterSpacing: "-.01em", whiteSpace: "pre-wrap", overflowWrap: "anywhere", maxHeight: 320, overflowY: "auto" }}>«{i < 0 ? r : <>{r.slice(0, i)}<mark>{c}</mark>{r.slice(i + c.length)}</>}»</div><div style={{ fontSize: 14, marginTop: 8 }}>El esquema se ha parado. Funny no contesta nada: eliges tú.</div></div>}
      {p.estado === "esperando" && p.motivo !== "respuesta" && p.aviso && <div className="es-say"><div style={{ fontSize: 17, lineHeight: 1.5 }}>{p.aviso}</div>
        {p.motivo === "llamada" && <button type="button" className="fl-dark fl-b" style={{ marginTop: 12 }} disabled={ocupado} onClick={() => void va(() => api.pide("sigue", { id: p.id }), "Llamada hecha. Sigue su esquema.")}><Ic d={D.check} size={16} />Ya le he llamado, seguir igual</button>}
        {p.motivo === "error" && toca?.estado === "error" && <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}><button type="button" className="fl-dark fl-b" disabled={ocupado} onClick={() => void va(() => api.pide("sigue", { id: p.id, repetir: true }), "Se vuelve a intentar.")}>Volver a intentarlo</button><button type="button" className="ag-ghost fl-b" disabled={ocupado} onClick={() => void va(() => api.pide("sigue", { id: p.id }), "Pasa al siguiente mensaje.")}>Saltar este mensaje</button></div>}</div>}
      <div className="fl-2 es-2">
        <section style={{ minWidth: 0 }}><h3 style={{ margin: "0 0 12px", fontSize: 19, letterSpacing: "-.01em" }}>{(!cambiando && PREG[p.motivo || ""]) || "¿Qué esquema le pones?"}</h3>
          <div className="es-ops">{todo.esquemas.map((o) => {
            const f = faltaEnEsquema(o), sug = l?.va === o.id;
            return (
              <button key={o.id} type="button" className={`es-op ${o.color}${sel === o.id ? " on" : ""}`} aria-pressed={sel === o.id} onClick={() => { setSel(o.id); setTocado(true); }}>
                <span style={{ display: "flex", alignItems: "center", gap: 9, minHeight: 26, flexWrap: "wrap" }}><i className="es-sq" />{sug && <span className="es-sug"><Ic d={D.star} size={13} />Funny cree que es esta</span>}{o.id === p.esquema_id && <span className="ag-chip es-gris">{cambiando ? "Está aquí" : "Estaba aquí"}</span>}</span>
                <b style={{ fontSize: 18, letterSpacing: "-.01em" }}>{o.nombre}</b><span style={{ fontSize: 14.5, lineHeight: 1.4 }}>{o.cuando}</span>
                {sug && l?.por && <span className="es-regla">Tu camino: si {l.por.replace(/^./, (x) => x.toLowerCase())}</span>}
                {f ? <span className="es-falta" style={{ alignSelf: "flex-start" }}>{f}</span> : o.pasos.length <= 6 && <span className="es-mini">{o.pasos.map((d) => <span className="es-md" key={d.id} title={`${d.nombre} (${deTipo(d.tipo)})`}><span className="es-mn"><Ic d={icono[d.tipo]} size={14} /></span><span>Día {d.dia}</span></span>)}</span>}
              </button>
            );
          })}</div>
          <div className="es-out"><span className="es-g">O sácalo de aquí</span>{Object.entries({ cliente: SALIDAS.cliente, fuera: "No le interesa", yo: "Le contesto yo" }).map(([k, t]) => <button key={k} type="button" className="fl-pill" disabled={ocupado} onClick={() => void fuera(k)}>{l?.va === k && <Ic d={D.star} size={13} style={{ marginRight: 6, verticalAlign: -2 }} />}{t}</button>)}
            {!cambiando && p.motivo === "respuesta" && sigue && toca && <button type="button" className="fl-pill" disabled={ocupado} onClick={() => void va(() => api.pide("sigue", { id: p.id }), `${pila(p)} sigue donde estaba.`)}>Seguir donde estaba</button>}</div>
          {l && !propuesto && l.va && l.va in SALIDAS && <p className="es-g" style={{ margin: "10px 0 0" }}>Funny cree que toca: <b>{l.va === "yo" ? "contestarle tú" : l.va === "fuera" ? "sacarlo, no le interesa" : "ya es cliente"}</b>.</p>}
        </section>
        {e ? (
          <section className={`sg-card es-pad ${e.color}`} style={{ alignSelf: "start" }}><div className="es-top1"><i className="es-sq" /><h3 className="es-t2">{e.nombre}</h3></div>
            {falta ? <><p className="es-g">{falta}</p><button type="button" className="fl-dark fl-b" onClick={() => edita(e)}>Completar el esquema</button></> : <>
              {e.pide_fecha && <Fecha v={fecha} pon={setFecha} />}
              {inicio ? <Plan e={e} desde={inicio} /> : <p className="es-g" style={{ marginBottom: 0 }}>Elige la fecha y verás aquí cuándo sale cada mensaje.</p>}
              {pedir.map((k) => <label key={k} className="es-campo">{PREGUNTA[k] || k}<input className={`fl-in${u.datos[k] ? "" : " miss"}`} placeholder={PISTA[k] || "Escríbelo"} value={puesto[k] ?? base[k] ?? ""} onChange={(x) => setPuesto({ ...puesto, [k]: x.target.value })} /></label>)}
              {pedir.includes("Quién decide") && l?.quien && puesto["Quién decide"] === undefined && <div className="es-g" style={{ marginTop: 6 }}>Lo ha leído Funny en su respuesta.</div>}
              {u.pdfs.map((s) => <div key={s.id} style={{ marginTop: 12 }}>{pdfs[s.id] ? <Archivo api={api} a={pdfs[s.id]} sub={`Para «${s.nombre}»`} quitar={() => { const x = { ...pdfs }; delete x[s.id]; setPdfs(x); }} /> : <SubePdf api={api} className="fl-up" style={{ width: "100%", justifyContent: "center", boxSizing: "border-box" }} onPdf={(f) => setPdfs((x) => ({ ...x, [s.id]: f }))}><Ic d={D.subir} size={17} />Subir el PDF de «{s.nombre}»</SubePdf>}</div>)}
              <button type="button" className="ag-btn es-go1" disabled={!listo || ocupado} onClick={() => void empieza()}>{ocupado ? "Un momento…" : !inicio ? "Elige la fecha" : u.faltan.length ? `Falta: ${u.faltan.join(", ")}` : sinPdf.length ? "Falta su PDF" : `Empezar «${e.nombre}»`}</button></>}
          </section>
        ) : <section className="es-vacio" style={{ alignSelf: "start" }}><p className="es-g" style={{ margin: 0 }}>{p.motivo === "respuesta" && !p.leida ? "Funny está leyendo la respuesta. También puedes elegir tú." : "Elige un esquema y verás aquí qué le llega y qué día."}</p></section>}
      </div>
      {p.estado === "pausado" && <p className="es-g" style={{ margin: 0 }}>Está en pausa desde {dia(p.updated_at)}. {Mayus("al elegir un esquema vuelve a estar en marcha.")}</p>}
    </>
  );
}
