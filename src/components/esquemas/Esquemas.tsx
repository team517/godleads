// Esquemas de seguimiento (31-12-2026): una pizarra por esquema, con los clientes encima. Se guarda solo.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useConfirm } from "@/hooks/useConfirm";
import { toast } from "sonner";
import { alDia, caja, derivados, elecciones, enInicio, enQueCaja, enTuTexto, falta, INICIO, PRIMERO, ruta, VACIO } from "../../../supabase/functions/_shared/esquemas-flujo";
import type { LeeFlecha } from "../../../supabase/functions/_shared/esquemas";
import { apiReal, faltaEnEsquema, HORA_DESDE, HORA_HASTA, type ApiEsquemas, type Esquema, type Persona, type Todo } from "./comun";
import { corta, cuantos, D, Ic, intenta, pila, quien, usaDatos, Volver } from "./piezas";
import { Mini, Panel, Pizarra, type Decide } from "./Pizarra";
import { Redacta } from "./Primero";
import { Anadir, type Inicial } from "./Anadir";
import { Cliente } from "./Cliente";
import { Varios } from "./Varios";
import "./esquemas.css";

const SIN_NOMBRE = "Esquema nuevo", viva = (p: Persona) => ["activo", "esperando", "pausado"].includes(p.estado);
const HORAS = Array.from({ length: HORA_HASTA - HORA_DESDE }, (_, i) => `${String(HORA_DESDE + i).padStart(2, "0")}:00`);
type Donde = { id: string; v: "pizarra" | "anade" | "varios"; persona: string | null } | null;
type Cambio = Partial<Pick<Esquema, "nombre" | "hora" | "flujo">>;

/** Llegar ya con alguien elegido: abre «Añadir cliente» en ese esquema. `n` cambia en cada llegada. */
export type Entra = Inicial & { esquema_id: string; n: number };

export function EsquemasPanel({ api = apiReal, onEspera, entra, buzon }: { api?: ApiEsquemas; onEspera?: (n: number) => void; entra?: Entra | null; /** El buzón elegido arriba: se busca también en él en vivo. */ buzon?: string }) {
  const [todo, setTodo] = useState<Todo | null>(null), [error, setError] = useState(""), [w, setW] = useState<Donde>(null), [mios, setMios] = useState<{ mi_nombre: string; enlace: string } | null>(null), [borr, setBorr] = useState<Record<string, Cambio>>({}), [est, setEst] = useState<"" | "guardando" | "guardado" | "mal">(""), [creando, setCreando] = useState(false);
  const vez = useRef(0), guardadas = useRef(0), aviso = useRef(onEspera), confirma = useConfirm(); aviso.current = onEspera;
  const recarga = useCallback(async () => {
    const yo = ++vez.current, g = guardadas.current;
    // Si mientras tanto se ha guardado algo, los esquemas que llegan ya son viejos: se quedan los de aquí.
    try { const t = await api.pide<Todo>("carga"); if (yo === vez.current) { setTodo((o) => (o && g !== guardadas.current ? { ...t, esquemas: o.esquemas } : t)); setError(""); aviso.current?.(t.personas.filter((p) => p.estado === "esperando").length); } }
    catch (e) { if (yo === vez.current) setError((e as Error).message); }
  }, [api]);
  useEffect(() => { void recarga(); }, [recarga]);
  // Viene de Seguimiento › «Importar a un esquema»: directo a añadirlo, con su conversación.
  const [ini, setIni] = useState<Inicial | null>(null), atendida = useRef<number | null>(null), cargado = !!todo;
  useEffect(() => {
    if (!cargado || !entra || atendida.current === entra.n) return;
    atendida.current = entra.n;
    setIni({ email: entra.email, nombre: entra.nombre, hilo: entra.hilo, buzon: entra.buzon }); setW({ id: entra.esquema_id, v: "anade", persona: null });
  }, [cargado, entra]);
  useEffect(() => { if (w?.v !== "anade") setIni(null); }, [w?.v]);
  const leyendo = !!todo?.personas.some((p) => p.estado === "esperando" && p.motivo === "respuesta" && !p.leida);
  useEffect(() => { const t = setInterval(() => { if (!document.hidden) void recarga(); }, leyendo ? 5000 : 30_000); return () => clearInterval(t); }, [leyendo, recarga]);

  /* Lo que se dibuja se guarda solo, de uno en uno y en orden. */
  const sucio = useRef<Record<string, Cambio>>({}), reloj = useRef<number>(), cola = useRef<Promise<void>>(Promise.resolve()), base = useRef<Esquema[]>([]); base.current = todo?.esquemas || [];
  const guarda = useCallback((): Promise<void> => {
    window.clearTimeout(reloj.current);
    const p = cola.current.then(async () => {
      for (const id of Object.keys(sucio.current)) {
        const x = sucio.current[id], e = base.current.find((k) => k.id === id); if (!e) { delete sucio.current[id]; continue; }
        try {
          const r = await api.pide<{ esquema: Esquema }>("guarda", { esquema: { ...e, ...x } }); guardadas.current++;
          setTodo((t) => t && { ...t, esquemas: t.esquemas.map((k) => (k.id === id ? r.esquema : k)) });
          // Si has seguido dibujando mientras se guardaba, queda pendiente lo último.
          if (sucio.current[id] === x) { delete sucio.current[id]; setBorr((b) => { const { [id]: _, ...o } = b; return o; }); setEst("guardado"); } else reloj.current = window.setTimeout(() => void guarda().catch(() => undefined), 700);
        } catch (y) { setEst("mal"); throw y; }
      }
    });
    cola.current = p.catch(() => undefined); return p;
  }, [api]);
  const cambia = (id: string, x: Cambio) => { const n = { ...sucio.current[id], ...x }; sucio.current[id] = n; setBorr((b) => ({ ...b, [id]: n })); setEst("guardando"); window.clearTimeout(reloj.current); reloj.current = window.setTimeout(() => void guarda().catch(() => undefined), 700); };
  useEffect(() => () => { void guarda().catch(() => undefined); }, [guarda]);
  useEffect(() => { const f = (e: BeforeUnloadEvent) => { if (Object.keys(sucio.current).length) { void guarda().catch(() => undefined); e.preventDefault(); } }; window.addEventListener("beforeunload", f); return () => window.removeEventListener("beforeunload", f); }, [guarda]);

  const es = useMemo<Esquema[]>(() => (todo?.esquemas || []).map((e) => { const x = borr[e.id]; return { ...e, ...x, ...derivados(x?.flujo || e.flujo) }; }), [todo, borr]);
  const ve = setW, sitio = `${w?.id || ""}${w?.v || ""}`;
  // La pizarra se queda con toda la pantalla; al volver, se ve desde arriba.
  useEffect(() => { if (!todo) return; try { document.querySelector(w?.v === "pizarra" ? ".pz-cab" : ".seg-root")?.scrollIntoView({ block: "start" }); } catch { /* sin desplazamiento */ } }, [sitio]); // eslint-disable-line react-hooks/exhaustive-deps
  const abre = (p: Persona) => ve(p.esquema_id ? { id: p.esquema_id, v: "pizarra", persona: p.id } : null);

  if (!todo) return <div className="esq seg-body">{error ? <div className="es-vacio"><p style={{ margin: 0 }}>{error}</p><button type="button" className="ag-ghost fl-b" style={{ marginTop: 14 }} onClick={() => void recarga()}>Volver a probar</button></div> : <p className="es-g" role="status" style={{ textAlign: "center", padding: 40 }}>Cargando…</p>}</div>;
  const e = w && es.find((x) => x.id === w.id), vivas = todo.personas.filter(viva);

  if (e && w.v !== "pizarra") {
    const p = { todo: { ...todo, esquemas: es }, e, api, vuelve: () => ve({ id: e.id, v: "pizarra", persona: null }), guardaPrimero: (i: NonNullable<Esquema["flujo"]["inicio"]>) => cambia(e.id, { flujo: { ...e.flujo, inicio: i } }) };
    return <div className="esq seg-body">{w.v === "anade" ? <Anadir key={ini ? `${ini.email}${ini.hilo || ""}` : "a"} {...p} inicial={ini} buzon={buzon} varios={() => ve({ ...w, v: "varios" })} dentro={(id) => { const x = todo.personas.find((k) => k.id === id); if (x) abre(x); }} hecho={async (id) => { await recarga(); ve({ id: e.id, v: "pizarra", persona: id }); }} /> : <Varios {...p} buzon={buzon} hecho={async () => { await recarga(); p.vuelve(); }} />}</div>;
  }
  if (e) {
    const suyas = todo.personas.filter((p) => p.esquema_id === e.id), dentro = suyas.filter(viva), f = e.flujo, viejos = dentro.filter((p) => !alDia(f, p.envios)), otros = es.filter((x) => x.id !== e.id), malas = f.cajas.filter((c) => falta(c, otros)).length;
    const gente = suyas.flatMap((p) => { const c = enQueCaja(p, p.envios), k = p.estado !== "esperando" && viva(p) && enInicio(p.envios) ? PRIMERO : c && caja(f, c) ? c : viva(p) ? f.raiz : null; return k ? [{ id: p.id, nombre: p.nombre, email: p.email, caja: k, espera: p.estado === "esperando" }] : []; });
    // Quien ha contestado (y Funny ya lo ha leído) o tras una llamada: en sus flechas eliges la vía y la inicias.
    const decide: Decide[] = suyas.flatMap((p) => {
      const k = enQueCaja(p, p.envios), c = k && caja(f, k);
      if (!c || p.estado !== "esperando" || !(p.motivo === "llamada" || (p.motivo === "respuesta" && p.leida))) return [];
      const ops = elecciones(f, c.id).filter((x) => x.opcion.tipo !== "silencio" && (x.opcion.tipo !== "otra" || x.opcion.texto.trim())).map((x) => x.opcion.id);
      return [{ id: p.id, nombre: p.nombre, email: p.email, caja: c.id, propone: ops.find((x) => x === p.lectura?.opcion) || null, seguro: !!p.lectura?.seguro, ops }];
    });
    /** «Iniciar esta vía»: si no falta nada, sale ya su primer mensaje y empieza ese flujo; si falta algo, se abre su panel. */
    const inicia = async (pid: string, op: string): Promise<"abre" | void> => {
      const p = suyas.find((x) => x.id === pid), k = p && enQueCaja(p, p.envios), o = k ? elecciones(f, k).find((x) => x.opcion.id === op) : undefined;
      if (!p || !o) return;
      const r = o.opcion.a ? ruta(es, e.id, o.opcion.a) : null, t = { ...todo, esquemas: es }, l = p.lectura;
      if (!r) return "abre";
      const u = usaDatos(t, r.fin ? null : r, { ...p.datos, ...(l?.quien ? { "Quién decide": l.quien } : {}) });
      if (!r.fin && (faltaEnEsquema(r) || r.pide_fecha || u.faltan.length || u.pdfs.length || u.fijosQueFaltan.length)) return "abre";
      let aviso = "";
      const bien = await intenta(async () => {
        await guarda();
        const x = await api.pide<{ enviado?: boolean; error?: string | null }>("elige", { id: p.id, opcion: op, datos: Object.fromEntries(u.usa.map((n) => [n, u.datos[n]])), pdfs: {}, respuesta_id: p.respuesta_id, ya: true });
        aviso = x?.error || "";
      }, r.fin === "cliente" ? `¡${pila(p)} ya es cliente!` : r.fin ? `${pila(p)}: se acaba aquí.` : `${pila(p)} sigue por «${enTuTexto(o.opcion)}»`);
      if (bien && aviso) toast.warning(`Ha empezado, pero el primer mensaje no ha salido: ${aviso}`);
      await recarga();
    };
    const sal = async () => { if (!f.raiz && e.nombre === SIN_NOMBRE && !dentro.length) { delete sucio.current[e.id]; await intenta(() => api.pide("borra", { id: e.id })); await recarga(); } else void guarda().catch(() => undefined); ve(null); };
    const borra = async () => { if (!(await confirma({ title: `¿Borrar «${e.nombre}»?`, description: dentro.length ? `Dentro hay ${cuantos(dentro.length)}. No les saldrá ningún mensaje más.` : "No hay ningún cliente dentro.", confirmText: "Borrar", destructive: true }))) return; delete sucio.current[e.id]; if (await intenta(() => api.pide("borra", { id: e.id }), "Esquema borrado")) { ve(null); await recarga(); } };
    return (
      <div className="esq seg-body pz-hoja">
        <div className="pz-cab"><Volver a={() => void sal()} texto="Volver a los esquemas" />
          <input className="fl-name" aria-label="Nombre del esquema" placeholder="Ponle nombre" maxLength={60} value={e.nombre === SIN_NOMBRE ? "" : e.nombre} onChange={(x) => cambia(e.id, { nombre: x.target.value || SIN_NOMBRE })} />
          {est && <span className="pz-est" role="status">{est === "mal" ? <button type="button" onClick={() => void intenta(guarda)}>No se ha guardado. Reintentar</button> : est === "guardando" ? "Guardando…" : "Guardado"}</span>}
          <label className="pz-hora" title="A qué hora salen los mensajes"><Ic d={D.clock} size={15} sw={2} /><span className="fl-sr">A qué hora salen</span><select value={HORAS.includes(e.hora) ? e.hora : "10:00"} onChange={(x) => cambia(e.id, { hora: x.target.value })}>{HORAS.map((h) => <option key={h}>{h}</option>)}</select></label>
          <button type="button" className="pz-x" onClick={() => void borra()} aria-label="Borrar el esquema" title="Borrar el esquema"><Ic d={D.trash} size={18} /></button>
          <button type="button" className="ag-btn fl-b" disabled={!f.raiz || malas > 0} title={malas ? "Completa antes las cajas marcadas" : undefined} style={!f.raiz || malas ? { opacity: .45, boxShadow: "none" } : undefined} onClick={() => void intenta(guarda).then((ok) => { if (ok) ve({ id: e.id, v: "anade", persona: null }); })}><Ic d={D.user} size={17} sw={2} /><span className="pz-an"><i>Añadir </i>cliente</span></button></div>
        {viejos.length > 0 && <div className="pz-viejos"><span>{viejos.length === 1 ? `${pila(viejos[0])} sigue` : `${cuantos(viejos.length)} siguen`} con el esquema de antes de tus cambios.</span><button type="button" onClick={() => void intenta(async () => { await guarda(); const r = await api.pide<{ hechas: number; fallan: { email: string; error: string }[] }>("actualiza", { id: e.id }); await recarga(); if (r.fallan.length) throw new Error(`${r.fallan[0].email}: ${r.fallan[0].error}`); }, "Ya siguen el esquema nuevo")}>Pasar a este</button></div>}
        <Pizarra key={`${e.id}${w.persona || ""}`} flujo={f} primero={(cierra) => { const i = f.inicio; return (
          <Panel titulo="Primer correo" sub="Para quien todavía no has escrito" tipo="meet" cierra={cierra} icono={<span className="pz-ic"><Ic d={D.send} size={18} sw={2} /></span>}>
            {i ? <><Redacta v={i} pon={(x) => cambia(e.id, { flujo: { ...f, inicio: x } })} api={api} /><p className="pz-p">Sale al añadir a un cliente si eliges «Es el primer correo». Ahí lo puedes retocar para él.</p><button type="button" className="pz-quita" onClick={() => { const { inicio: _, ...o } = f; cierra(); cambia(e.id, { flujo: o }); }}><Ic d={D.trash} size={16} sw={1.9} />Quitar el primer correo</button></>
              : <><p className="pz-p">Escríbelo una vez y sirve para todos: cada uno lo recibe con su nombre y su empresa. Los follow-ups van detrás, en el mismo hilo.</p><button type="button" className="ag-btn fl-b" style={{ justifyContent: "center" }} onClick={() => cambia(e.id, { flujo: { ...f, inicio: INICIO } })}><Ic d={D.edit} size={16} sw={2} />Escribir el primer correo</button><p className="pz-p">Si ya has hablado con el cliente no hace falta: se sigue vuestra conversación.</p></>}
          </Panel>); }} esquemas={otros} gente={gente} abierto={w.persona} decide={decide} inicia={inicia} onCambia={(x) => cambia(e.id, { flujo: x })} subePdf={async (a) => { let r = null as Awaited<ReturnType<typeof api.subePdf>> | null; await intenta(async () => { r = await api.subePdf(a); }); if (!r) throw new Error("sin subir"); return r; }}
          entiende={(x) => api.pide<LeeFlecha>("entiende", { id: e.id, nombre: e.nombre, ...x })}
          panel={(id, cierra, completa, m) => { const p = suyas.find((x) => x.id === id); return p && <Cliente key={p.id} todo={{ ...todo, esquemas: es }} es={es} e={e} p={p} api={api} antes={guarda} hecho={recarga} cierra={cierra} completa={completa} marca={m.op} marcar={m.pon} />; }} />
      </div>
    );
  }

  const espera = vivas.filter((p) => p.estado === "esperando");
  const crea = async () => { setCreando(true); await intenta(async () => { const r = await api.pide<{ esquema: Esquema }>("guarda", { esquema: { nombre: SIN_NOMBRE, hora: "10:00", flujo: VACIO } }); guardadas.current++; setTodo((t) => t && { ...t, esquemas: [...t.esquemas, r.esquema] }); setEst(""); ve({ id: r.esquema.id, v: "pizarra", persona: null }); }); setCreando(false); };
  return (
    <div className="esq seg-body">
      <div className="pz-cab"><h2 style={{ margin: 0, flex: 1, fontSize: 26, letterSpacing: "-.02em" }}>Esquemas</h2><button type="button" className="ag-ghost fl-b" onClick={() => setMios({ ...todo.ajustes })}><Ic d={D.edit} size={16} />Tus datos</button></div>
      {espera.map((p) => <button key={p.id} type="button" className="pz-te" onClick={() => abre(p)}><b>{p.motivo === "respuesta" ? `${quien(p)} ha contestado` : quien(p)}</b><span>{p.motivo === "respuesta" ? `«${corta(p.lectura?.cita || p.respuesta || "", 110)}»` : p.aviso}</span><em>Elegir</em></button>)}
      <div className="pz-lista">
        <button type="button" className="pz-card crea" disabled={creando} onClick={() => void crea()}><span><Ic d={D.plus} size={26} sw={2.2} /></span><b>Crear esquema</b></button>
        {es.map((x) => { const g = vivas.filter((p) => p.esquema_id === x.id), n = g.filter((p) => p.estado === "esperando").length; return <button key={x.id} type="button" className="pz-card" onClick={() => { setEst(""); ve({ id: x.id, v: "pizarra", persona: null }); }}><div><Mini f={x.flujo} /></div><footer><span className="es-dos"><b>{x.nombre}</b><span>{g.length ? cuantos(g.length) : "Sin clientes"}</span></span>{n > 0 && <span className="ag-chip">{n === 1 ? "1 te espera" : `${n} te esperan`}</span>}</footer></button>; })}
      </div>
      <Dialog open={!!mios} onOpenChange={(o) => !o && setMios(null)}><DialogContent className="max-w-md rounded-[22px] font-sans"><DialogHeader><DialogTitle>Tus datos</DialogTitle><DialogDescription>Se ponen solos en todos los mensajes nuevos.</DialogDescription></DialogHeader>
        {mios && <form className="esq" style={{ gap: 0 }} onSubmit={(x) => { x.preventDefault(); void intenta(() => api.pide("ajustes", { ...mios }), "Guardado").then((ok) => { if (ok) { setMios(null); void recarga(); } }); }}><label className="es-campo" style={{ marginTop: 0 }}>Con qué nombre firmas<input className="fl-in" value={mios.mi_nombre} onChange={(x) => setMios({ ...mios, mi_nombre: x.target.value })} /></label><label className="es-campo">Tu enlace para reservar una reunión<input className="fl-in" placeholder="https://…" value={mios.enlace} onChange={(x) => setMios({ ...mios, enlace: x.target.value })} /></label><button type="submit" className="ag-btn es-go1">Guardar</button></form>}</DialogContent></Dialog>
    </div>
  );
}
