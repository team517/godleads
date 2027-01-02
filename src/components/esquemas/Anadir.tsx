import { useEffect, useRef, useState } from "react";
import { INICIO, PRIMERO, type Inicio } from "../../../supabase/functions/_shared/esquemas-flujo";
import { toast } from "sonner";
import { enMeses, esCorreo, faltaEnEsquema, inicioHoy, type ApiEsquemas, type Datos, type Esquema, type Ficha, type Hallado, type Pdf, type Todo } from "./comun";
import { Archivo, Cara, corta, D, dia, guardaFijos, Ic, intenta, pila, PISTA, Plan, quien, SubePdf, Texto, usaDatos, Volver } from "./piezas";
import { conPrimero, faltaInicio, faltaSale, igual, Llega, Opciones, Redacta, Sale, saleA, type Cuando, type Modo } from "./Primero";

/** Elegir la fecha para retomarlo: botones rápidos o el día que sea. */
export function Fecha({ v, pon, titulo = "¿Cuándo le escribes?" }: { v: string; pon: (d: string) => void; titulo?: string }) {
  const r = [["En 1 mes", enMeses(1)], ["En 3 meses", enMeses(3)], ["En 6 meses", enMeses(6)]];
  return (
    <div style={{ marginTop: 14 }}><b style={{ fontSize: 14.5 }}>{titulo}</b><div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 8 }}>
      {r.map(([t, d]) => <button key={t} type="button" className={`fl-pill${v === d ? " on" : ""}`} aria-pressed={v === d} onClick={() => pon(d)}>{t}</button>)}
      <input type="date" className="es-fecha" aria-label="Otro día" min={inicioHoy()} value={v} onChange={(e) => pon(e.target.value)} /></div></div>
  );
}

/** Buscar en el CRM, entre los que ya te han escrito y, como en Follow-ups, en tu buzón en vivo. */
export function Buscador({ api, elige, marcados, buzon }: { api: ApiEsquemas; elige: (h: Hallado) => void; marcados?: Set<string>; buzon?: string }) {
  const [q, setQ] = useState(""), [l0, setL] = useState<Hallado[] | null>(null), [vivo, setVivo] = useState<Hallado[]>([]), [mirando, setMirando] = useState(false), n = useRef(0), email = q.trim().toLowerCase();
  useEffect(() => {
    const yo = ++n.current, larga = !!buzon && q.trim().length >= 3;
    setVivo([]); setMirando(larga);
    const t = setTimeout(() => { void intenta(async () => { const r = await api.pide<{ personas: Hallado[] }>("busca", { q }); if (yo === n.current) setL(r.personas); }); }, q ? 300 : 0);
    // El buzón tarda más: se pregunta cuando dejas de escribir y lo que encuentra se añade debajo.
    const t2 = larga ? setTimeout(() => {
      void api.pide<{ personas: Hallado[] }>("busca_buzon", { q, account_id: buzon }).then((r) => { if (yo === n.current) setVivo(r.personas); }, () => undefined).finally(() => { if (yo === n.current) setMirando(false); });
    }, 700) : undefined;
    return () => { clearTimeout(t); clearTimeout(t2); };
  }, [q, api, buzon]);
  // Lo guardado primero; del buzón, sólo quien no estaba ya (y a los de la lista se les apunta el buzón).
  const l = l0 && [...l0.map((h) => { const v = vivo.find((x) => x.email === h.email); return v ? { ...h, buzon: v.buzon, asunto: h.asunto || v.asunto } : h; }), ...vivo.filter((v) => !l0.some((h) => h.email === v.email))];
  return (
    <>
      <label className="es-find" style={{ flex: "none", width: "100%" }}><Ic d={D.search} size={17} sw={2} /><span className="fl-sr">Buscar por nombre, empresa o correo</span><input autoFocus placeholder="Nombre, empresa o correo" value={q} onChange={(e) => setQ(e.target.value)} /></label>
      <div className="es-lista">{l === null ? <p className="es-g" style={{ padding: 14 }}>Buscando…</p> : l.map((h) => <button key={h.email} type="button" className="es-fila" aria-pressed={marcados?.has(h.email)} disabled={!!marcados && !!h.dentro} onClick={() => elige(h)}><Cara p={h} s={40} /><span className="es-dos"><b>{quien(h)}</b><span>{[h.empresa, h.nombre ? h.email : h.asunto].filter(Boolean).join(" · ")}</span></span>{h.dentro ? <span className="ag-chip es-gris">En seguimiento</span> : marcados?.has(h.email) ? <span className="ag-chip es-ok"><Ic d={D.check} size={13} sw={2.4} />Añadido</span> : <Ic d={marcados ? D.plus : D.next} size={17} />}</button>)}
        {l !== null && mirando && <p className="es-g" role="status" style={{ padding: 14 }}>Buscando también en tu buzón…</p>}
        {l?.length === 0 && !mirando && !esCorreo(email) && <p className="es-g" style={{ padding: 14 }}>{q ? "No encuentro a nadie. Escribe su correo entero." : "Busca a alguien o escribe su correo."}</p>}
        {esCorreo(email) && !l?.some((h) => h.email === email) && <button type="button" className="es-fila" onClick={() => elige({ email, nombre: "", empresa: "", asunto: "", dentro: null })}><span className="es-ini a" style={{ width: 40, height: 40 }}><Ic d={D.plus} size={18} /></span><span className="es-dos"><b>{email}</b><span>Usar este correo</span></span></button>}</div>
    </>
  );
}

/** Quién llega ya elegido (desde Seguimiento › «Importar a un esquema») y en qué conversación. */
export interface Inicial { email: string; nombre?: string; hilo?: string; buzon?: string }

/** Poner a alguien en un esquema: lo que ya sabemos de él sale puesto y lo que falta se pide. */
export function Anadir({ todo, e, api, vuelve, varios, hecho, dentro, inicial, buzon: miBuzon, guardaPrimero }: { todo: Todo; e: Esquema; api: ApiEsquemas; vuelve: () => void; varios: () => void; hecho: (id: string) => Promise<void>; dentro: (id: string) => void; inicial?: Inicial | null; buzon?: string; /** Deja el primer correo guardado en el esquema, para los siguientes. */ guardaPrimero?: (i: Inicio) => void }) {
  const [f, setF] = useState<Ficha | null>(null), [cargando, setCargando] = useState(false), [nombre, setNombre] = useState(""), [puesto, setPuesto] = useState<Datos>({}), [pdfs, setPdfs] = useState<Record<string, Pdf>>({}), [fecha, setFecha] = useState(""), [asunto, setAsunto] = useState(""), [buzon, setBuzon] = useState(""), [ocupado, setOcupado] = useState(false);
  // Las dos formas de empezar: seguir vuestra conversación, o mandarle aquí el primer correo.
  const [modo, setModo] = useState<Modo>("sigue"), [ini1, setIni1] = useState<Inicio>(e.flujo.inicio || INICIO), [sale, setSale] = useState<Cuando>(null), [recuerda, setRecuerda] = useState(!e.flujo.inicio);
  // `vivo`: el buzón donde mirar sus conversaciones en vivo (el de arriba en Seguimiento, o donde se encontró).
  const [permitiendo, setPermitiendo] = useState(false);
  /** Su dominio está en no contactar: se deja pasar sólo a este correo y se vuelve a mirar su ficha. */
  const permitir = async () => {
    if (!f) return;
    setPermitiendo(true);
    await intenta(async () => { await api.pide("permite", { email: f.email }); setF({ ...f, bloqueo: null }); }, `Listo: a ${f.email} sí le puedes escribir`);
    setPermitiendo(false);
  };
  const [hiloCargando, setHiloCargando] = useState(false), ini = useRef(false), [vivo, setVivo] = useState<string | undefined>(miBuzon);
  const elige = async (h: Hallado, hilo?: string) => {
    if (h.dentro) { dentro(h.dentro); return; }
    setCargando(true);
    const bz = h.buzon || miBuzon; setVivo(bz);
    await intenta(async () => {
      const r = await api.pide<Ficha>("ficha", { email: h.email, ...(hilo ? { hilo } : {}), ...(bz ? { buzon: bz } : {}) }), x = { ...r, nombre: r.nombre || h.nombre || "", empresa: r.empresa || h.empresa || "" };
      if (r.dentro) { toast(`${quien(x)} ya tiene un esquema en marcha. Te lo enseño.`); dentro(r.dentro); return; }
      setF(x); setNombre(x.nombre); setPuesto({ Nombre: x.nombre.split(" ")[0], Empresa: x.empresa }); setBuzon((x.buzones.find((k) => k.id === miBuzon) || x.buzones.find((k) => k.id === x.buzon) || x.buzones[0])?.id || ""); setModo(x.hay_hilo || hilo ? "sigue" : "primero"); setAsunto(""); setPdfs({}); setFecha("");
    });
    setCargando(false);
  };
  // Si llega ya elegido, se abre su ficha con la conversación que escogiste.
  useEffect(() => { if (inicial && !ini.current) { ini.current = true; void elige({ email: inicial.email, nombre: inicial.nombre || "", empresa: "", asunto: "", dentro: null, buzon: inicial.buzon }, inicial.hilo); } }, [inicial]); // eslint-disable-line react-hooks/exhaustive-deps
  /** Seguir en otra conversación (o empezar una nueva): lo que ya has escrito se queda. */
  const cambiaHilo = async (clave: string) => {
    if (!f || clave === f.hilo) return;
    setHiloCargando(true);
    await intenta(async () => {
      const r = await api.pide<Ficha>("ficha", { email: f.email, hilo: clave, ...(vivo ? { buzon: vivo } : {}) });
      setF({ ...r, nombre: f.nombre, empresa: f.empresa });
      if (r.hay_hilo) setAsunto("");
    });
    setHiloCargando(false);
  };
  const cab = (t: string) => <div className="es-top1"><Volver a={vuelve} texto="Volver al esquema" /><div style={{ flex: "1 1 200px", minWidth: 0 }}><h2 className="es-t1">{t}</h2><div className="es-g" style={{ marginTop: 2 }}>{e.nombre}</div></div><button type="button" className="ag-ghost fl-b" onClick={varios}><Ic d={D.users} size={17} />Varios a la vez</button></div>;
  if (!f) return <>{cab("¿A quién añades?")}<section className="sg-card es-pad">{cargando || (inicial && !ini.current) ? <p className="es-g" role="status">Buscando su conversación…</p> : <Buscador api={api} buzon={miBuzon} elige={(h) => void elige(h)} />}</section></>;

  const nuevo = modo === "primero", u = usaDatos(todo, nuevo ? conPrimero(e, ini1) : e, puesto), falta = faltaEnEsquema(e), sinPdf = u.pdfs.filter((x) => !pdfs[x.id]), p = { nombre, email: f.email };
  const inicio = e.pide_fecha ? fecha : nuevo ? (sale ? sale.dia : inicioHoy()) : fecha || inicioHoy(), desde = !nuevo && f.buzon ? f.buzon : buzon, cambiado = !igual(e.flujo.inicio, ini1);
  const mal = f.bloqueo ? "Está en no contactar" : falta || (nuevo && (faltaInicio(ini1) || faltaSale(sale))) || (u.faltan.length ? `Falta: ${u.faltan.join(", ")}` : sinPdf.length ? "Falta su PDF" : !inicio ? "Elige la fecha" : !nuevo && !f.hay_hilo && !asunto.trim() ? "Falta el asunto" : !desde ? "No tienes ningún buzón conectado" : null), n = u.faltan.length + sinPdf.filter((x) => x.id !== PRIMERO).length;
  const enseña = [...new Set(["Nombre", "Empresa", ...u.usa])].filter((k) => !(["Mi nombre", "Enlace de reunión"].includes(k) && !u.fijosQueFaltan.includes(k)));
  const empieza = async () => {
    const llama = nombre || u.datos["Nombre"] || "", le = pila({ nombre: llama, email: f.email });
    setOcupado(true);
    await intenta(async () => {
      await guardaFijos(api, todo, u.datos, u.fijosQueFaltan);
      const r = await api.pide<{ hechas: string[]; enviado?: boolean | null; aviso?: string | null }>("empieza", { esquema_id: e.id, inicio: nuevo && !e.pide_fecha ? undefined : inicio, ...(nuevo ? { primero: ini1, sale } : {}), personas: [{ email: f.email, nombre: llama, empresa: u.datos["Empresa"] || "", datos: u.datos, pdfs, asunto, account_id: desde, ...(!nuevo && f.hilo ? { hilo: f.hilo } : {}), ...(!nuevo && vivo ? { buzon: vivo } : {}) }] });
      if (nuevo && recuerda && cambiado) guardaPrimero?.(ini1);
      if (r.aviso) toast.warning(`${le} está dentro, pero el primer correo no ha salido: ${r.aviso}`);
      else toast.success(r.enviado ? `Enviado a ${le}. Los follow-ups ya van detrás.` : `${le} ya está en marcha`);
      await hecho(r.hechas[0]);
    });
    setOcupado(false);
  };
  const suyos = (
          <section className="sg-card" style={{ padding: "18px 20px 14px" }}><div className="es-top1"><h3 style={{ margin: 0, fontSize: 16, flex: 1 }}>Datos de {pila(p)}</h3><span className={`ag-chip ${n ? "es-ama" : "es-ok"}`}>{n ? `Falta${n > 1 ? "n" : ""} ${n}` : "Todo listo"}</span></div><div style={{ marginTop: 8 }}>
            {enseña.map((k) => <label className="es-kv" key={k}><span>{k}</span><input className={`fl-in${u.usa.includes(k) && !u.datos[k] ? " miss" : ""}`} placeholder={PISTA[k] || "Escríbelo"} value={puesto[k] ?? ""} onChange={(x) => setPuesto({ ...puesto, [k]: x.target.value })} /></label>)}
            {u.pdfs.filter((s) => s.id !== PRIMERO).map((s) => <div className="es-kv" key={s.id}><span>{s.nombre}</span>{pdfs[s.id] ? <div style={{ flex: 1, minWidth: 0 }}><Archivo api={api} a={pdfs[s.id]} quitar={() => { const x = { ...pdfs }; delete x[s.id]; setPdfs(x); }} /></div> : <SubePdf api={api} className="fl-up" style={{ flex: 1 }} onPdf={(x) => setPdfs((o) => ({ ...o, [s.id]: x }))}><Ic d={D.subir} size={17} />Subir su PDF</SubePdf>}</div>)}</div></section>
  );
  return (
    <>{cab("Añadir cliente")}
      <div className="fl-2">
        <div style={{ display: "flex", flexDirection: "column", gap: 14, minWidth: 0 }}>
          <section className="sg-card" style={{ padding: "16px 18px" }}><div style={{ display: "flex", alignItems: "center", gap: 13, flexWrap: "wrap" }}><Cara p={p} s={48} /><div style={{ flex: "1 1 200px", minWidth: 0 }}><b style={{ display: "block", fontSize: 17 }}>{quien(p)}</b><span className="es-g" style={{ overflowWrap: "anywhere" }}>{f.email}</span>{!nuevo && f.hay_hilo && <div style={{ fontSize: 14, marginTop: 3, display: "flex", gap: 6, alignItems: "center" }}><Ic d={D.chat} size={15} /><span>Sigue la conversación «{f.asunto}»</span></div>}</div><button type="button" className="ag-ghost fl-b" onClick={() => setF(null)}>Cambiar</button></div>
            {f.bloqueo && <div className="es-globo es-aviso" role="alert" style={{ marginTop: 12, padding: "12px 14px", fontSize: 14.5, lineHeight: 1.5 }}>
              {f.bloqueo === "dominio" ? <>Todo <b>{f.dominio}</b> está en tu lista de no contactar, y este correo es de ahí. Puedes permitir sólo a este: el resto de {f.dominio} sigue bloqueado.
                <div style={{ marginTop: 10 }}><button type="button" className="ag-btn fl-b" disabled={permitiendo} onClick={() => void permitir()}>{permitiendo ? "Un momento…" : `Permitir sólo a ${f.email}`}</button></div></>
                : <>Este correo está en tu lista de no contactar (se dio de baja o lo bloqueaste). No se le puede escribir desde un esquema.</>}</div>}
            {!nuevo && !!f.ultimo?.texto && <div className="es-globo" style={{ marginTop: 12, padding: "11px 14px", fontSize: 14.5, lineHeight: 1.5 }}><b>Lo último que te dijo:</b> «{corta(f.ultimo.texto, 260)}»</div>}
          </section>
          <Opciones modo={modo} pon={setModo} hilo={f.hay_hilo ? f.asunto.replace(/^re:\s*/i, "") : null} />
          {nuevo && suyos}
          {nuevo ? <section className="sg-card es-pad"><Redacta v={ini1} pon={setIni1} api={api} suyo={{ pdf: pdfs[PRIMERO], pon: (x) => setPdfs((o) => { const { [PRIMERO]: _, ...r } = o; return x ? { ...r, [PRIMERO]: x } : r; }) }} />
            {f.buzones.length > 1 && <label className="es-campo">Sale desde<select className="fl-in" value={buzon} onChange={(x) => setBuzon(x.target.value)}>{f.buzones.map((b) => <option key={b.id} value={b.id}>{b.email}</option>)}</select></label>}
            {guardaPrimero && cambiado && <label className="pz-chk" style={{ marginTop: 12 }}><input type="checkbox" checked={recuerda} onChange={(x) => setRecuerda(x.target.checked)} />Guardar este correo para los próximos clientes</label>}</section>
          : (!f.hay_hilo || (!f.buzon && f.buzones.length > 1)) && <section className="sg-card" style={{ padding: "4px 18px 18px" }}>{!f.hay_hilo && <><p className="es-g" style={{ margin: "12px 0 0" }}>Como no hay ninguna conversación, el primer follow-up abre una nueva: ponle asunto.</p><label className="es-campo">Asunto<input className={`fl-in${asunto ? "" : " miss"}`} placeholder="Ej.: La propuesta" value={asunto} onChange={(x) => setAsunto(x.target.value)} /></label></>}
            {f.buzones.length > 1 && <label className="es-campo">Se le escribe desde<select className="fl-in" value={buzon} onChange={(x) => setBuzon(x.target.value)}>{f.buzones.map((b) => <option key={b.id} value={b.id}>{b.email}</option>)}</select></label>}</section>}
          {!nuevo && f.hay_hilo && (f.hilos?.length || 0) > (f.hilo && !f.no_encontrado ? 1 : 0) && <section className="sg-card" style={{ padding: "16px 18px 10px" }}>
            <div className="es-top1"><h3 style={{ margin: 0, fontSize: 16, flex: 1 }}>¿En qué conversación sigue?</h3>{hiloCargando && <span className="es-g" role="status">Un momento…</span>}</div>
            {f.no_encontrado && <p className="es-g" style={{ margin: "6px 0 0" }}>No encuentro esa conversación en tus buzones. Elige aquí la buena.</p>}
            <div className="es-lista" role="radiogroup" aria-label="Conversación en la que sigue" style={{ maxHeight: 320, marginTop: 6 }}>
              {f.hilos!.map((h) => ({ k: h.clave, t: h.asunto, s: `${h.mensajes} ${h.mensajes === 1 ? "mensaje" : "mensajes"} · ${dia(h.cuando)}${h.ultimo?.texto ? ` · «${corta(h.ultimo.texto, 90)}»` : ""}`, d: D.chat })).map((o) => (
                <button key={o.k} type="button" role="radio" aria-checked={f.hilo === o.k} className="es-fila" disabled={hiloCargando} onClick={() => void cambiaHilo(o.k)}>
                  <span className="es-ini a" style={{ width: 36, height: 36 }}><Ic d={o.d} size={16} /></span><span className="es-dos"><b>{o.t}</b><span>{o.s}</span></span>
                  {f.hilo === o.k && <span className="ag-chip es-ok"><Ic d={D.check} size={13} sw={2.4} />Sigue aquí</span>}</button>))}</div></section>}
          {!nuevo && suyos}
        </div>
        <section className="sg-card es-pad k1" style={{ alignSelf: "start" }}><h3 className="es-t2">{nuevo ? "Así le llega" : "Si no contesta, le llega esto"}</h3>
          {falta ? <><p className="es-g">{falta}</p><button type="button" className="fl-dark fl-b" onClick={vuelve}>Completar el esquema</button></> : <>
            {nuevo && <><Llega v={ini1} d={u.datos} pdf={ini1.pdf?.quien === "todos" ? ini1.pdf.nombre : pdfs[PRIMERO]?.nombre} de={f.buzones.find((b) => b.id === desde)?.email} /><Sale v={sale} pon={setSale} hora={e.hora} /><h4 className="ep-t">Todo lo que le llega si no contesta</h4></>}
            {e.pide_fecha ? <Fecha v={fecha} pon={setFecha} titulo={nuevo ? "¿Cuándo empiezan los follow-ups?" : undefined} /> : !nuevo && <label className="es-g" style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 12 }}>Empieza a contar <input type="date" className="es-fecha" min={inicioHoy()} value={inicio} onChange={(x) => setFecha(x.target.value)} /></label>}
            {inicio && <Plan e={e} desde={inicio} primero={nuevo ? { t: sale ? saleA(sale) : null, pdf: !!ini1.pdf } : undefined} />}{!nuevo && e.pasos[0]?.texto && <div className="es-globo es-msg" style={{ marginTop: 0, fontSize: 14.5 }}><Texto t={e.pasos[0].texto} d={u.datos} /></div>}</>}
          <div className="fl-stop"><Ic d={D.check} size={18} sw={2.4} /><span><b>Si {pila(p)} contesta, se para</b><br />Tú confirmas por dónde sigue.</span></div>
          <button type="button" className="ag-btn es-go1" disabled={!!mal || ocupado} onClick={() => void empieza()}>{ocupado ? (nuevo && !sale ? "Enviando…" : "Un momento…") : mal || (!nuevo ? "Ponerlo en marcha" : sale ? "Programar y ponerlo en marcha" : "Enviar y ponerlo en marcha")}</button></section>
      </div>
    </>
  );
}
