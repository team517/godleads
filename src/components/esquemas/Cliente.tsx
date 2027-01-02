import { useEffect, useMemo, useState } from "react";
import { caja, elecciones, enInicio, enQueCaja, PRIMERO, ruta, enTuTexto, sigue as envia, titulo, type Ruta } from "../../../supabase/functions/_shared/esquemas-flujo";
import { DATOS_CRM, faltaEnEsquema, inicioHoy, type ApiEsquemas, type Datos, type Esquema, type Pdf, type Persona, type Todo } from "./comun";
import { Archivo, Cara, cuando, D, donde, guardaFijos, Ic, intenta, Mayus, pila, PISTA, Plan, PREGUNTA, quien, SubePdf, Texto, usaDatos } from "./piezas";
import { Fecha } from "./Anadir";
import { Panel } from "./Pizarra";

/** Lo que se abre al tocar a un cliente: qué ha dicho y por dónde sigue. Nada se mueve sin «Confirmar». */
export function Cliente({ todo, es, e, p, api, antes, hecho, cierra, completa, marca, marcar }: {
  todo: Todo; es: Esquema[]; e: Esquema; p: Persona; api: ApiEsquemas; antes: () => Promise<void>; hecho: () => Promise<void>; cierra: () => void; completa: (opcion: string | null, caja: string) => void;
  /** La vía en amarillo en la pizarra: lo que eliges aquí se ve allí y al revés. */
  marca?: string | null; marcar?: (op: string | null) => void;
}) {
  const f = e.flujo, en = enQueCaja(p, p.envios), c = caja(f, en), l = p.lectura, ops = useMemo(() => (c && envia(c.tipo) ? elecciones(f, c.id).filter((x) => x.opcion.tipo !== "otra" || x.opcion.texto.trim()) : []), [f, c]);
  const propone = ops.find((x) => x.opcion.id === l?.opcion)?.opcion.id || null, nombre = pila(p);
  const [sel, setSel] = useState<string | null>(marca !== undefined ? marca : propone), [tocado, setTocado] = useState(false), [mueve, setMueve] = useState(""), [ocupado, setOcupado] = useState(false), [edita, setEdita] = useState<string | null>(null), [d, setD] = useState<Datos | null>(null);
  // Funny puede tardar unos segundos: cuando la lee, se marca la suya si aún no has elegido.
  useEffect(() => { if (!tocado && marca == null) setSel(propone); }, [propone]); // eslint-disable-line react-hooks/exhaustive-deps
  // Si la eliges en la pizarra, aquí se abre esa.
  useEffect(() => { if (marca !== undefined && marca !== sel) { setTocado(true); setMueve(""); setSel(marca); } }, [marca]); // eslint-disable-line react-hooks/exhaustive-deps
  const va = async (g: () => Promise<unknown>, bien: string) => { setOcupado(true); const ok = await intenta(g, bien); await hecho(); setOcupado(false); return ok; };
  const nom = (id: string | null) => { const h = caja(f, id); return !h ? "" : h.tipo === "otro" ? es.find((x) => x.id === h.esquema)?.nombre || titulo(f, h) : titulo(f, h); };
  const o = ops.find((x) => x.opcion.id === sel), espera = p.estado === "esperando", { toca } = donde(p), r = p.respuesta || "", i = l?.cita ? r.indexOf(l.cita) : -1;
  const confirma = async (x: { opcion?: string; caja?: string }, mas: object, fijos: () => Promise<void>, bien: string) => { if (await va(async () => { await antes(); await fijos(); await api.pide("elige", { id: p.id, ...x, ...mas, respuesta_id: p.respuesta_id }); }, bien)) cierra(); };
  const fuera = (k: string, t: string) => void va(() => api.pide("elige", { id: p.id, va: k }), t).then((ok) => { if (ok) cierra(); });
  const cabeza = { titulo: quien(p), sub: p.empresa || (p.nombre ? p.email : ""), tipo: "gente", cierra, icono: <Cara p={p} s={42} /> };

  if (p.estado === "cliente" || p.estado === "fuera") return <Panel {...cabeza}><div className="pz-hoy"><b>{p.estado === "cliente" ? "Ya es cliente" : "Su esquema ha terminado"}</b><span>No le sale ningún mensaje más.</span></div><p className="pz-p">Para volver a escribirle, añádelo otra vez con «Añadir cliente».</p></Panel>;

  const camino = <Camino key={`${sel}${mueve}`} todo={todo} es={es} p={p} api={api} r={mueve ? ruta(es, e.id, mueve) : o?.opcion.a ? ruta(es, e.id, o.opcion.a) : null} ocupado={ocupado} t={mueve ? nom(mueve) : `${enTuTexto(o?.opcion || { id: "", tipo: "si", texto: "", a: null })} → ${nom(o?.opcion.a || null)}`}
    confirma={(m, g) => void confirma(mueve ? { caja: mueve } : { opcion: sel! }, m, g, `${nombre} sigue por «${mueve ? nom(mueve) : enTuTexto(o!.opcion)}»`)} />;
  const elegir = (
    <div className="pz-cam"><label>{p.motivo === "llamada" ? "¿Qué te ha dicho?" : espera && p.motivo !== "respuesta" ? "¿Por dónde sigue?" : "¿Qué te ha dicho?"}</label>
      {ops.map(({ opcion: x, de }) => (
        <div key={x.id} className={`pz-elx o-${x.tipo} ${sel === x.id ? "on" : ""}`}>
          <button type="button" className={`pz-el o-${x.tipo} ${sel === x.id ? "on" : ""}`} aria-pressed={sel === x.id} onClick={() => { const n = sel === x.id ? null : x.id; setTocado(true); setMueve(""); setSel(n); marcar?.(n); }}><strong>{enTuTexto(x)}</strong><span>{nom(x.a) || "Todavía no lleva a ningún sitio"}</span>{l?.opcion === x.id && <em><Ic d={D.star} size={13} />{l.seguro ? "Funny cree que es esto" : "Funny duda, pero cree que es esto"}</em>}</button>
          {sel === x.id && (x.a ? camino : <button type="button" className="ag-ghost fl-b" style={{ justifyContent: "center" }} onClick={() => completa(x.id, de)}>Elegir qué pasa entonces</button>)}
        </div>
      ))}
      {c && envia(c.tipo) && <button type="button" className="pz-link i" onClick={() => completa(null, c.id)}><Ic d={D.edit} size={14} sw={2.2} />Ha dicho otra cosa: escribirla</button>}
    </div>
  );
  const salidas = (
    <div className="pz-sal">
      {espera && p.motivo === "respuesta" && toca && <button type="button" className="fl-pill" disabled={ocupado} onClick={() => void va(() => api.pide("sigue", { id: p.id }), `${nombre} sigue donde estaba.`).then((ok) => { if (ok) cierra(); })}>Seguir donde estaba</button>}
      {p.motivo !== "yo" && espera && <button type="button" className="fl-pill" disabled={ocupado} onClick={() => fuera("yo", "Le contestas tú. Su esquema se queda en pausa.")}>Le contesto yo</button>}
      <button type="button" className="fl-pill" disabled={ocupado} onClick={() => fuera("cliente", `¡${nombre} ya es cliente!`)}>Ya es cliente</button>
      <button type="button" className="fl-pill" disabled={ocupado} onClick={() => fuera("fuera", `${nombre} ya no está en seguimiento.`)}>Sacarlo</button>
    </div>
  );

  if (espera) return (
    <Panel {...cabeza}>
      {p.motivo === "respuesta" ? <div className="pz-dice"><small>Ha contestado</small><p>«{i < 0 ? r : <>{r.slice(0, i)}<mark>{l!.cita}</mark>{r.slice(i + l!.cita.length)}</>}»</p>
        <div className="pz-lee" role="status"><Ic d={D.star} size={14} />{!p.leida ? "Funny la está leyendo…" : !l ? "Funny no ha podido leerla. Elige tú." : <span>{l.entiende || "Funny la ha leído."}{!propone && " No está en ninguna de tus flechas."}</span>}</div></div>
        : <div className="pz-dice"><p style={{ margin: 0 }}>{p.aviso}</p>
          {p.motivo === "llamada" && <button type="button" className="fl-dark fl-b" disabled={ocupado} onClick={() => void va(() => api.pide("sigue", { id: p.id }), "Llamada hecha. Sigue su esquema.").then((ok) => { if (ok) cierra(); })}>No lo ha cogido, seguir</button>}
          {p.motivo === "error" && toca?.estado === "error" && <><button type="button" className="fl-dark fl-b" disabled={ocupado} onClick={() => void va(() => api.pide("sigue", { id: p.id, repetir: true }), "Se vuelve a intentar.")}>Volver a intentarlo</button><button type="button" className="ag-ghost fl-b" disabled={ocupado} onClick={() => void va(() => api.pide("sigue", { id: p.id }), "Pasa al siguiente mensaje.")}>Saltar este mensaje</button></>}</div>}
      {(ops.length > 0 || (c && envia(c.tipo))) && elegir}
      {salidas}
    </Panel>
  );

  const pausado = p.estado === "pausado", sig = toca && caja(f, toca.caja), cajas = f.cajas.filter((x) => x.id !== en && envia(x.tipo));
  return (
    <Panel {...cabeza}>
      <div className="pz-hoy"><b>{pausado ? (p.motivo === "yo" ? "Le contestas tú" : "En pausa") : toca?.caja === PRIMERO ? "Primer correo programado" : enInicio(p.envios) ? "Ya tiene tu primer correo" : `Está en «${c ? titulo(f, c) : p.esquema_nombre}»`}</b><span>{pausado ? "No le sale nada hasta que sigas." : toca ? `${toca.nombre}: ${toca.tipo === "call" ? "te aviso" : "sale"} ${cuando(toca.cuando)}` : p.acaba_at ? `Todo enviado. Si no contesta, termina ${cuando(p.acaba_at)}` : "Todo enviado"}</span></div>
      {p.aviso && <p className="pz-p">{p.aviso}</p>}
      {pausado && <><button type="button" className="ag-btn fl-b" style={{ justifyContent: "center" }} disabled={ocupado} onClick={() => void va(() => api.pide("sigue", { id: p.id }), "Vuelve a estar en marcha.")}>Seguir con su esquema</button>{p.motivo === "yo" && ops.length > 0 && elegir}</>}
      {toca && toca.tipo !== "call" && (edita !== null
        ? <div className="pz-cam"><label htmlFor="pz-suyo">Mensaje sólo para {nombre}</label><textarea id="pz-suyo" className="li-ta" value={edita} onChange={(x) => setEdita(x.target.value)} /><div style={{ display: "flex", gap: 8 }}><button type="button" className="fl-dark fl-b" disabled={ocupado} onClick={() => void va(() => api.pide("texto", { id: p.id, envio: toca.id, texto: edita }), `Cambiado, sólo para ${nombre}.`).then((ok) => { if (ok) setEdita(null); })}>Guardar</button><button type="button" className="ag-ghost fl-b" onClick={() => setEdita(null)}>Cancelar</button></div></div>
        : <div className="pz-cam"><label>Lo siguiente que recibe</label><div className="pz-msg">{toca.caja === PRIMERO && <><b>{p.asunto}</b>{"\n\n"}</>}<Texto t={toca.texto} d={p.datos} /></div>{toca.adjuntos.map((a, k) => <Archivo key={k} api={api} a={a} />)}
          <div className="pz-sal"><button type="button" className="fl-pill" onClick={() => setEdita(toca.texto)}>Cambiar el texto</button><button type="button" className="fl-pill" disabled={ocupado} onClick={() => void va(() => api.pide("tarde", { id: p.id }), "Un día más tarde, y los siguientes también.")}>Un día más tarde</button><button type="button" className="fl-pill" disabled={ocupado} onClick={() => void va(() => api.pide("ya", { id: p.id }), "Enviado.")}>Enviar ahora</button>{!pausado && <button type="button" className="fl-pill" disabled={ocupado} onClick={() => void va(() => api.pide("pausa", { id: p.id }), "En pausa: no sale nada.")}>Pausar</button>}</div></div>)}
      {!pausado && <p className="pz-p">Si {nombre} contesta, se para y te aviso. {sig ? "Si no, sigue solo por «No contesta»." : ""}</p>}
      {cajas.length > 0 && <div className="pz-cam"><label htmlFor="pz-mueve">Llevarlo a otra caja</label><select id="pz-mueve" className="fl-in" style={{ flex: "none" }} value={mueve} onChange={(x) => { setSel(null); setTocado(true); setMueve(x.target.value); }}><option value="">Elige la caja</option>{cajas.map((x) => <option key={x.id} value={x.id}>{titulo(f, x)}</option>)}</select>{mueve && camino}</div>}
      <div className="pz-cam"><label style={{ display: "flex", alignItems: "center" }}><span style={{ flex: 1 }}>Sus datos</span>{d ? <button type="button" className="es-mas" disabled={ocupado} onClick={() => void va(() => api.pide("datos", { id: p.id, datos: d }), "Guardado.").then((ok) => { if (ok) setD(null); })}>Guardar</button> : <button type="button" className="es-mas" onClick={() => setD({ ...p.datos })}>Editar</button>}</label>
        {[...new Set([...DATOS_CRM, ...Object.keys(p.datos)])].map((x) => <label key={x} className="es-kv"><span>{x}</span>{d ? <input className="fl-in" value={d[x] || ""} onChange={(k) => setD({ ...d, [x]: k.target.value })} /> : <b style={{ fontWeight: 600, overflowWrap: "anywhere" }}>{p.datos[x] || "Sin poner"}</b>}</label>)}</div>
      {salidas}
    </Panel>
  );
}

/** Lo que va a pasar si confirmas: qué falta, qué sale y qué día. */
function Camino({ todo, es, p, api, r, t, ocupado, confirma }: { todo: Todo; es: Esquema[]; p: Persona; api: ApiEsquemas; r: Ruta | null; t: string; ocupado: boolean; confirma: (mas: object, fijos: () => Promise<void>) => void }) {
  const l = p.lectura, [puesto, setPuesto] = useState<Datos>(l?.quien ? { "Quién decide": l.quien } : {}), [pdfs, setPdfs] = useState<Record<string, Pdf>>({}), [fecha, setFecha] = useState(l?.fecha || "");
  const u = usaDatos(todo, r, { ...p.datos, ...puesto }), pedir = [...new Set([...usaDatos(todo, r, p.datos).faltan, ...(l?.quien && u.usa.includes("Quién decide") ? ["Quién decide"] : [])])], sinPdf = u.pdfs.filter((x) => !pdfs[x.id]);
  if (!r) return <p className="pz-p">Falta elegir a qué esquema pasa. Tócalo en el dibujo.</p>;
  const falta = r.fin ? null : faltaEnEsquema(r), inicio = r.pide_fecha ? fecha : inicioHoy(), mal = falta || (r.pide_fecha && !fecha ? "Elige el día" : u.faltan.length ? `Falta: ${u.faltan.join(", ")}` : sinPdf.length ? "Falta su PDF" : null);
  return (
    <div className="pz-camino">
      {!falta && r.pide_fecha && <Fecha v={fecha} pon={setFecha} />}
      {!falta && pedir.map((k) => <label key={k} className="es-campo">{PREGUNTA[k] || k}<input className={`fl-in${u.datos[k] ? "" : " miss"}`} placeholder={PISTA[k] || "Escríbelo"} value={puesto[k] ?? p.datos[k] ?? ""} onChange={(x) => setPuesto({ ...puesto, [k]: x.target.value })} /></label>)}
      {!falta && u.pdfs.map((s) => <div key={s.id} style={{ marginTop: 10 }}>{pdfs[s.id] ? <Archivo api={api} a={pdfs[s.id]} quitar={() => { const x = { ...pdfs }; delete x[s.id]; setPdfs(x); }} /> : <SubePdf api={api} className="fl-up" style={{ width: "100%", justifyContent: "center", boxSizing: "border-box" }} onPdf={(x) => setPdfs((k) => ({ ...k, [s.id]: x }))}><Ic d={D.subir} size={17} />Subir su PDF</SubePdf>}</div>)}
      {r.fin ? <p className="pz-p">{r.fin === "cliente" ? "Se marca como cliente y no le sale nada más." : "Se acaba aquí: no le sale nada más."}</p> : !falta && inicio && <div className="k1"><Plan e={{ pasos: r.pasos, hora: es.find((x) => x.id === r.esquema)?.hora || "10:00" }} desde={inicio} /></div>}
      <button type="button" className="ag-btn fl-b" style={{ justifyContent: "center", width: "100%", boxSizing: "border-box" }} disabled={!!mal || ocupado} title={t} onClick={() => confirma({ datos: Object.fromEntries(u.usa.map((k) => [k, u.datos[k]])), pdfs, inicio: r.pide_fecha ? fecha : undefined }, () => guardaFijos(api, todo, u.datos, u.fijosQueFaltan))}>{ocupado ? "Un momento…" : mal ? Mayus(mal) : <><Ic d={D.check} size={17} sw={2.4} />Confirmar</>}</button>
    </div>
  );
}
