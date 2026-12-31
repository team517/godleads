// Esquemas de seguimiento (31-12-2026): dónde está cada cliente, qué le toca y qué hacer cuando contesta.
import { useCallback, useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { apiReal, type ApiEsquemas, type Esquema, type Persona, type Todo } from "./comun";
import { intenta } from "./piezas";
import { Mapa } from "./Mapa";
import { Elegir } from "./Elegir";
import { Ruta } from "./Ruta";
import { Crear, type Borrador } from "./Crear";
import { Editor } from "./Editor";
import { PersonaNueva } from "./Persona";
import { Varios } from "./Varios";
import "./esquemas.css";

type Vista = { v: "mapa" | "crear" | "varios" } | { v: "cliente"; id: string; cambia?: boolean } | { v: "editor"; b: Borrador; escribe: boolean; de?: Vista } | { v: "nueva"; de: string | null };

export function EsquemasPanel({ api = apiReal, onEspera }: { api?: ApiEsquemas; onEspera?: (n: number) => void }) {
  const [todo, setTodo] = useState<Todo | null>(null), [error, setError] = useState(""), [w, setW] = useState<Vista>({ v: "mapa" }), [mios, setMios] = useState<{ mi_nombre: string; enlace: string } | null>(null);
  const vez = useRef(0), aviso = useRef(onEspera); aviso.current = onEspera;
  const recarga = useCallback(async () => {
    const yo = ++vez.current;
    try { const t = await api.pide<Todo>("carga"); if (yo === vez.current) { setTodo(t); setError(""); aviso.current?.(t.personas.filter((p) => p.estado === "esperando").length); } }
    catch (e) { if (yo === vez.current) setError((e as Error).message); }
  }, [api]);
  useEffect(() => { void recarga(); }, [recarga]);
  // Cada 30 segundos se mira si alguien ha contestado; cada 5 mientras Funny está leyendo una respuesta.
  const leyendo = !!todo?.personas.some((p) => p.estado === "esperando" && p.motivo === "respuesta" && !p.leida);
  useEffect(() => { const t = setInterval(() => { if (!document.hidden) void recarga(); }, leyendo ? 5000 : 30_000); return () => clearInterval(t); }, [leyendo, recarga]);
  const ve = (x: Vista) => { setW(x); try { document.querySelector(".seg-root")?.scrollIntoView({ block: "start" }); } catch { /* sin desplazamiento */ } };
  const mapa = () => ve({ v: "mapa" }), edita = (e: Esquema, de?: Vista) => ve({ v: "editor", b: structuredClone(e), escribe: false, de });

  if (!todo) return <div className="esq seg-body">{error ? <div className="es-vacio"><p style={{ margin: 0 }}>{error}</p><button type="button" className="ag-ghost fl-b" style={{ marginTop: 14 }} onClick={() => void recarga()}>Volver a probar</button></div> : <p className="es-g" role="status" style={{ textAlign: "center", padding: 40 }}>Cargando…</p>}</div>;
  const p: Persona | null = w.v === "cliente" ? todo.personas.find((x) => x.id === w.id) || null : null;
  const elegir = p && (p.estado === "esperando" || (w.v === "cliente" && w.cambia && p.estado !== "cliente" && p.estado !== "fuera"));
  const clave = w.v === "cliente" ? `${w.id}${elegir}${w.cambia ? p?.esquema_id : p?.respuesta_id}` : w.v;
  return (
    <div className="esq seg-body"><div key={clave} className="es-pinta" style={{ display: "contents" }}>
      {w.v === "mapa" || (w.v === "cliente" && !p) ? <Mapa todo={todo} abre={(x) => ve({ v: "cliente", id: x.id })} edita={(e) => edita(e)} crea={() => ve({ v: "crear" })} anade={() => ve({ v: "nueva", de: null })} datos={() => setMios({ ...todo.ajustes })} />
        : w.v === "cliente" && p ? (elegir ? <Elegir todo={todo} p={p} api={api} cambiando={p.estado !== "esperando"} vuelve={mapa} hecho={async () => { await recarga(); mapa(); }} edita={(e) => edita(e, w)} />
          : <Ruta p={p} api={api} vuelve={mapa} recarga={recarga} cambia={() => ve({ v: "cliente", id: p.id, cambia: true })} otraVez={() => ve({ v: "nueva", de: p.email })} />)
        : w.v === "crear" ? <Crear es={todo.esquemas} vuelve={mapa} sigue={(b, escribe) => ve({ v: "editor", b, escribe })} />
        : w.v === "editor" ? <Editor todo={todo} b0={w.b} escribe={w.escribe} api={api} vuelve={() => ve(w.de || { v: "mapa" })} hecho={async () => { await recarga(); ve(w.de || { v: "mapa" }); }} />
        : w.v === "varios" ? <Varios todo={todo} api={api} vuelve={mapa} hecho={async () => { await recarga(); mapa(); }} />
        : w.v === "nueva" ? <PersonaNueva todo={todo} api={api} de={w.de} vuelve={mapa} varios={() => ve({ v: "varios" })} edita={(e) => edita(e, w)} dentro={(id) => ve({ v: "cliente", id })} hecho={async (id) => { await recarga(); ve({ v: "cliente", id }); }} /> : null}
    </div>
      <Dialog open={!!mios} onOpenChange={(o) => !o && setMios(null)}><DialogContent className="max-w-md rounded-[22px] font-sans"><DialogHeader><DialogTitle>Tus datos</DialogTitle><DialogDescription>Se ponen solos en todos los mensajes nuevos.</DialogDescription></DialogHeader>
        {mios && <form className="esq" style={{ gap: 0 }} onSubmit={(e) => { e.preventDefault(); void intenta(() => api.pide("ajustes", { ...mios }), "Guardado").then((ok) => { if (ok) { setMios(null); void recarga(); } }); }}><label className="es-campo" style={{ marginTop: 0 }}>Con qué nombre firmas<input className="fl-in" value={mios.mi_nombre} onChange={(e) => setMios({ ...mios, mi_nombre: e.target.value })} /></label><label className="es-campo">Tu enlace para reservar una reunión<input className="fl-in" placeholder="https://…" value={mios.enlace} onChange={(e) => setMios({ ...mios, enlace: e.target.value })} /></label><button type="submit" className="ag-btn es-go1">Guardar</button></form>}</DialogContent></Dialog>
    </div>
  );
}
