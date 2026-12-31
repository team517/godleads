import { useEffect, useRef, useState } from "react";
import { esCorreo, faltaEnEsquema, inicioHoy, pasoNuevo, type ApiEsquemas, type Datos, type Esquema, type Ficha, type Hallado, type Lectura, type Pdf, type Todo } from "./comun";
import { Archivo, Cara, D, guardaFijos, Ic, intenta, pila, PISTA, Plan, quien, SubePdf, Texto, usaDatos, Volver } from "./piezas";
import { Fecha } from "./Elegir";
import { corta } from "./Mapa";

/** Buscar en el CRM y entre los que ya te han escrito. */
export function Buscador({ api, elige, marcados }: { api: ApiEsquemas; elige: (h: Hallado) => void; marcados?: Set<string> }) {
  const [q, setQ] = useState(""), [l, setL] = useState<Hallado[] | null>(null), n = useRef(0), email = q.trim().toLowerCase();
  useEffect(() => { const yo = ++n.current, t = setTimeout(() => { void intenta(async () => { const r = await api.pide<{ personas: Hallado[] }>("busca", { q }); if (yo === n.current) setL(r.personas); }); }, q ? 300 : 0); return () => clearTimeout(t); }, [q, api]);
  return (
    <>
      <label className="es-find" style={{ flex: "none", width: "100%" }}><Ic d={D.search} size={17} sw={2} /><span className="fl-sr">Buscar por nombre, empresa o correo</span><input autoFocus placeholder="Nombre, empresa o correo" value={q} onChange={(e) => setQ(e.target.value)} /></label>
      <div className="es-lista">{l === null ? <p className="es-g" style={{ padding: 14 }}>Buscando…</p> : l.map((h) => <button key={h.email} type="button" className="es-fila" aria-pressed={marcados?.has(h.email)} disabled={!!marcados && !!h.dentro} onClick={() => elige(h)}><Cara p={h} s={40} /><span className="es-dos"><b>{quien(h)}</b><span>{[h.empresa, h.nombre ? h.email : h.asunto].filter(Boolean).join(" · ")}</span></span>{h.dentro ? <span className="ag-chip es-gris">En seguimiento</span> : marcados?.has(h.email) ? <span className="ag-chip es-ok"><Ic d={D.check} size={13} sw={2.4} />Añadido</span> : <Ic d={marcados ? D.plus : D.next} size={17} />}</button>)}
        {l?.length === 0 && !esCorreo(email) && <p className="es-g" style={{ padding: 14 }}>{q ? "No encuentro a nadie. Escribe su correo entero." : "Busca a alguien o escribe su correo."}</p>}
        {esCorreo(email) && !l?.some((h) => h.email === email) && <button type="button" className="es-fila" onClick={() => elige({ email, nombre: "", empresa: "", asunto: "", dentro: null })}><span className="es-ini a" style={{ width: 40, height: 40 }}><Ic d={D.plus} size={18} /></span><span className="es-dos"><b>{email}</b><span>Usar este correo</span></span></button>}</div>
    </>
  );
}

export function PersonaNueva({ todo, api, de, vuelve, varios, hecho, dentro, edita }: { todo: Todo; api: ApiEsquemas; de: string | null; vuelve: () => void; varios: () => void; hecho: (id: string) => Promise<void>; dentro: (id: string) => void; edita: (e: Esquema) => void }) {
  const [f, setF] = useState<Ficha | null>(null), [cargando, setCargando] = useState(false), [modo, setModo] = useState<"esquema" | "uno">("esquema"), [sel, setSel] = useState<string | null>(null), [l, setL] = useState<Lectura | null>(null);
  const [nombre, setNombre] = useState(""), [puesto, setPuesto] = useState<Datos>({}), [pdfs, setPdfs] = useState<Record<string, Pdf>>({}), [fecha, setFecha] = useState(""), [asunto, setAsunto] = useState(""), [buzon, setBuzon] = useState(""), [ocupado, setOcupado] = useState(false);
  const [texto, setTexto] = useState("Hola {Nombre},\n\n\n\n{Mi nombre}"), [uno, setUno] = useState<Pdf[]>([]);
  const elige = async (h: Pick<Hallado, "email" | "dentro"> & Partial<Hallado>) => {
    if (h.dentro) { dentro(h.dentro); return; }
    setCargando(true);
    await intenta(async () => {
      const r = await api.pide<Ficha>("ficha", { email: h.email }), x = { ...r, nombre: r.nombre || h.nombre || "", empresa: r.empresa || h.empresa || "" };
      setF(x); setNombre(x.nombre); setPuesto({ Nombre: x.nombre.split(" ")[0], Empresa: x.empresa }); setBuzon(x.buzon || x.buzones[0]?.id || ""); setAsunto(""); setPdfs({}); setL(null); setSel(null); setFecha("");
      if (x.ultimo) void api.pide<{ lectura: Lectura | null }>("propone", { email: x.email }).then((r) => { if (!r.lectura) return; setL(r.lectura); setSel((s) => s || (todo.esquemas.some((e) => e.id === r.lectura!.va) ? r.lectura!.va : null)); setFecha((d) => d || r.lectura!.fecha || ""); if (r.lectura.quien) setPuesto((p) => ({ "Quién decide": r.lectura!.quien, ...p })); }, () => { /* sólo es una ayuda */ });
    });
    setCargando(false);
  };
  useEffect(() => { if (de) void elige({ email: de, dentro: null }); }, [de]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!f) return (
    <><div className="es-top1"><Volver a={vuelve} /><h2 className="es-t1" style={{ flex: "1 1 200px" }}>¿A quién le haces seguimiento?</h2><button type="button" className="ag-ghost fl-b" onClick={varios}><Ic d={D.users} size={17} />Varios a la vez</button></div>
      <section className="sg-card es-pad">{cargando ? <p className="es-g">Buscando su conversación…</p> : <Buscador api={api} elige={(h) => void elige(h)} />}</section></>
  );

  const e = modo === "esquema" ? todo.esquemas.find((x) => x.id === sel) || null : { ...pasoSuelto(texto, uno), hora: "10:00", pide_fecha: false, color: "k1", nombre: "Un mensaje" };
  const u = usaDatos(todo, e, puesto), falta = e ? (modo === "uno" && !texto.replace(/\{[^}]*\}|hola|,/gi, "").trim() ? "Escribe el mensaje" : faltaEnEsquema(e)) : "Elige un esquema", sinPdf = u.pdfs.filter((x) => !pdfs[x.id]);
  const inicio = e?.pide_fecha || modo === "uno" ? fecha || (modo === "uno" ? inicioHoy() : "") : fecha || inicioHoy();
  const mal = falta || (u.faltan.length ? `Falta: ${u.faltan.join(", ")}` : sinPdf.length ? "Falta su PDF" : !inicio ? "Elige la fecha" : !f.hay_hilo && !asunto.trim() ? "Falta el asunto" : !buzon ? "No tienes ningún buzón conectado" : null);
  const p = { nombre, email: f.email }, enseña = [...new Set(["Nombre", "Empresa", ...u.usa])].filter((k) => !(["Mi nombre", "Enlace de reunión"].includes(k) && !u.fijosQueFaltan.includes(k)));
  const empieza = async () => {
    setOcupado(true);
    await intenta(async () => {
      await guardaFijos(api, todo, u.datos, u.fijosQueFaltan);
      const r = await api.pide<{ hechas: string[] }>("empieza", { ...(modo === "uno" ? { suelto: { texto, tipo: uno.length ? "pdf" : "msg", adjuntos: uno.map((x) => ({ quien: "todos", ...x })) } } : { esquema_id: sel }), inicio, personas: [{ email: f.email, nombre, empresa: u.datos["Empresa"] || "", datos: u.datos, pdfs, asunto, account_id: buzon }] });
      await hecho(r.hechas[0]);
    }, modo === "uno" ? "Mensaje programado" : `${pila(p)} empieza «${e?.nombre}»`);
    setOcupado(false);
  };
  return (
    <>
      <div className="es-top1"><Volver a={vuelve} /><h2 className="es-t1" style={{ flex: "1 1 200px" }}>Nuevo seguimiento</h2><button type="button" className="ag-ghost fl-b" onClick={varios}><Ic d={D.users} size={17} />Varios a la vez</button></div>
      <div className="fl-2">
        <div style={{ display: "flex", flexDirection: "column", gap: 14, minWidth: 0 }}>
          <section className="sg-card" style={{ padding: "16px 18px" }}><div style={{ display: "flex", alignItems: "center", gap: 13, flexWrap: "wrap" }}><Cara p={p} s={48} /><div style={{ flex: "1 1 200px", minWidth: 0 }}><b style={{ display: "block", fontSize: 17 }}>{quien(p)}</b><span className="es-g" style={{ overflowWrap: "anywhere" }}>{f.email}</span>{f.hay_hilo && <div style={{ fontSize: 14, marginTop: 3, display: "flex", gap: 6, alignItems: "center" }}><Ic d={D.chat} size={15} /><span>Sigue la conversación «{f.asunto}»</span></div>}</div><button type="button" className="ag-ghost fl-b" onClick={() => setF(null)}>Cambiar</button></div>
            {f.ultimo && <div className="es-globo" style={{ marginTop: 12, padding: "11px 14px", fontSize: 14.5, lineHeight: 1.5 }}><b>Lo último que te dijo:</b> «{corta(f.ultimo.texto, 260)}»</div>}
            {!f.hay_hilo && <><p className="es-g" style={{ margin: "12px 0 0" }}>Con esta persona no hay ninguna conversación en tus buzones: empieza una nueva.</p><label className="es-campo">Asunto<input className={`fl-in${asunto ? "" : " miss"}`} placeholder="Ej.: La propuesta" value={asunto} onChange={(x) => setAsunto(x.target.value)} /></label></>}
            {!f.buzon && f.buzones.length > 1 && <label className="es-campo">Se le escribe desde<select className="fl-in" value={buzon} onChange={(x) => setBuzon(x.target.value)}>{f.buzones.map((b) => <option key={b.id} value={b.id}>{b.email}</option>)}</select></label>}</section>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(210px, 1fr))", gap: 12 }}>{([["uno", "Un mensaje", "Lo escribes y eliges el día", D.mail, "k2"], ["esquema", "Un esquema", "Varios mensajes que salen solos", D.flow, "k1"]] as const).map(([k, t, s, d, c]) => <button key={k} type="button" className={`fl-m${modo === k ? " on" : ""}`} aria-pressed={modo === k} onClick={() => setModo(k)}><span className={`es-kind ${c}`}><Ic d={d} size={20} /></span><span><b style={{ display: "block", fontSize: 16 }}>{t}</b><span className="es-g">{s}</span></span></button>)}</div>
          {modo === "uno" ? <section className="sg-card" style={{ padding: "18px 20px" }}><label htmlFor="esq-uno" style={{ fontSize: 16, fontWeight: 700 }}>Mensaje para {pila(p)}</label><textarea id="esq-uno" className="li-ta" style={{ marginTop: 10, minHeight: 190 }} value={texto} onChange={(x) => setTexto(x.target.value)} />{uno.map((a, i) => <div key={a.ruta} style={{ marginTop: 10 }}><Archivo api={api} a={a} quitar={() => setUno(uno.filter((_, j) => j !== i))} /></div>)}{uno.length < 3 && <SubePdf api={api} className="li-add" style={{ marginTop: 10, minHeight: 44 }} onPdf={(x) => setUno((o) => [...o, x])}><Ic d={D.clip} size={17} />Adjuntar un PDF</SubePdf>}</section>
            : <section className="sg-card" style={{ padding: "18px 20px" }}><h3 style={{ margin: 0, fontSize: 16 }}>¿Qué esquema?</h3><div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 10 }}>{todo.esquemas.map((x) => <button key={x.id} type="button" className={`fl-pill${sel === x.id ? " on" : ""}`} aria-pressed={sel === x.id} onClick={() => setSel(x.id)}>{l?.va === x.id && <Ic d={D.star} size={13} style={{ marginRight: 6, verticalAlign: -2 }} />}{x.nombre}</button>)}</div>{l && todo.esquemas.some((x) => x.id === l.va) && <p className="es-g" style={{ margin: "10px 0 0" }}>Funny lo propone por lo que te dijo{l.cita ? `: «${l.cita}»` : ""}.</p>}</section>}
          {e && <section className="sg-card" style={{ padding: "18px 20px 14px" }}><div className="es-top1"><h3 style={{ margin: 0, fontSize: 16, flex: 1 }}>Datos de {pila(p)}</h3><span className={`ag-chip ${u.faltan.length || sinPdf.length ? "es-ama" : "es-ok"}`}>{u.faltan.length + sinPdf.length ? `Falta${u.faltan.length + sinPdf.length > 1 ? "n" : ""} ${u.faltan.length + sinPdf.length}` : "Todo listo"}</span></div><div style={{ marginTop: 8 }}>
            {enseña.map((k) => <label className="es-kv" key={k}><span>{k}</span><input className={`fl-in${u.usa.includes(k) && !u.datos[k] ? " miss" : ""}`} placeholder={PISTA[k] || "Escríbelo"} value={puesto[k] ?? ""} onChange={(x) => setPuesto({ ...puesto, [k]: x.target.value })} /></label>)}
            {u.pdfs.map((s) => <div className="es-kv" key={s.id}><span>{s.nombre}</span>{pdfs[s.id] ? <div style={{ flex: 1, minWidth: 0 }}><Archivo api={api} a={pdfs[s.id]} quitar={() => { const x = { ...pdfs }; delete x[s.id]; setPdfs(x); }} /></div> : <SubePdf api={api} className="fl-up" style={{ flex: 1 }} onPdf={(x) => setPdfs((o) => ({ ...o, [s.id]: x }))}><Ic d={D.subir} size={17} />Subir su PDF</SubePdf>}</div>)}</div></section>}
        </div>
        <section className={`sg-card es-pad ${e?.color || "k6"}`} style={{ alignSelf: "start" }}><h3 className="es-t2">{modo === "uno" ? "Cuándo sale" : e ? e.nombre : "Lo que va a pasar"}</h3>
          {e && (!falta || modo === "uno") && <>{(e.pide_fecha || modo === "uno") ? <Fecha v={fecha} pon={setFecha} titulo={modo === "uno" ? "Sale hoy, o elige otro día" : undefined} /> : <label className="es-g" style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 12 }}>Empieza a contar <input type="date" className="es-fecha" min={inicioHoy()} value={fecha || inicioHoy()} onChange={(x) => setFecha(x.target.value)} /></label>}
            {inicio && <Plan e={e} desde={inicio} />}{!falta && e.pasos[0]?.texto && <div className="es-globo es-msg" style={{ marginTop: 0, fontSize: 14.5 }}><Texto t={e.pasos[0].texto} d={u.datos} /></div>}</>}
          {modo === "esquema" && e && falta ? <><p className="es-g">{falta}</p><button type="button" className="fl-dark fl-b" onClick={() => edita(e as Esquema)}>Completar el esquema</button></> : !e && <p className="es-g">Elige un esquema y verás qué le llega y qué día.</p>}
          <div className="fl-stop"><Ic d={D.check} size={18} sw={2.4} /><span><b>Si {pila(p)} contesta, se para solo</b></span></div>
          <button type="button" className="ag-btn es-go1" disabled={!!mal || ocupado} onClick={() => void empieza()}>{ocupado ? "Un momento…" : mal || (modo === "uno" ? "Programar el mensaje" : `Empezar «${e?.nombre}»`)}</button></section>
      </div>
    </>
  );
}
const pasoSuelto = (texto: string, pdfs: Pdf[]) => ({ pasos: [{ ...pasoNuevo("msg", 0, "Tu mensaje"), id: "uno", texto, adjuntos: pdfs.map((x) => ({ quien: "todos" as const, ...x })) }] });
