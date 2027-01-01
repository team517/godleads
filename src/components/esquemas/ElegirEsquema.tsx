// Seguimiento › «Importar a un esquema» (01-01-2027): eliges el esquema y se abre «Añadir cliente» con esa
// persona y ESA conversación ya puestas. Nada sale hasta que das a «Ponerlo en marcha».
import { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { derivados } from "../../../supabase/functions/_shared/esquemas-flujo";
import { apiReal, faltaEnEsquema, type ApiEsquemas, type Esquema, type Todo } from "./comun";
import { cuantos, D, Ic } from "./piezas";
import "./esquemas.css";

export interface AEsquema { email: string; nombre?: string | null; asunto?: string | null }
const VIVAS = ["activo", "esperando", "pausado"];

/** Por qué todavía no se puede meter a nadie en este esquema, o null. */
export function noListo(x: Esquema): string | null {
  if (!x.flujo?.raiz) return "Todavía no tiene ningún mensaje";
  return faltaEnEsquema({ ...x, ...derivados(x.flujo) });
}

export function ElegirEsquema({ persona, cierra, elige, crea, api = apiReal }: { persona: AEsquema | null; cierra: () => void; elige: (esquemaId: string) => void; crea: () => void; api?: ApiEsquemas }) {
  const [todo, setTodo] = useState<Todo | null>(null), [error, setError] = useState(""), abierto = !!persona, clave = `${persona?.email || ""}|${persona?.asunto || ""}`;
  useEffect(() => {
    if (!abierto) return;
    let vivo = true; setError(""); setTodo(null);
    api.pide<Todo>("carga").then((t) => { if (vivo) setTodo(t); }, (e) => { if (vivo) setError((e as Error).message); });
    return () => { vivo = false; };
  }, [abierto, clave, api]);
  const email = (persona?.email || "").trim().toLowerCase(), quien = persona?.nombre || persona?.email || "";
  const ya = todo?.personas.find((p) => p.email.toLowerCase() === email && VIVAS.includes(p.estado));
  const cuenta = (id: string) => todo?.personas.filter((p) => p.esquema_id === id && VIVAS.includes(p.estado)).length || 0;
  return (
    <Dialog open={!!persona} onOpenChange={(o) => !o && cierra()}>
      <DialogContent className="max-w-lg rounded-[22px] font-sans">
        <DialogHeader>
          <DialogTitle>¿A qué esquema lo importas?</DialogTitle>
          <DialogDescription>{persona && <>Con <b>{quien}</b>, siguiendo la conversación «{persona.asunto || "(sin asunto)"}». Antes de empezar revisas sus datos y la fecha: no sale nada hasta que lo pongas en marcha.</>}</DialogDescription>
        </DialogHeader>
        <div className="esq" style={{ gap: 0 }}>
          {error ? <p className="es-g" style={{ margin: 0 }}>{error}</p>
            : !todo ? <p className="es-g" role="status" style={{ margin: 0 }}>Cargando tus esquemas…</p>
            : ya ? <div className="es-globo" style={{ marginTop: 0, fontSize: 14.5 }}>Ya está en «{ya.esquema_nombre}».
                <button type="button" className="ag-btn es-go1" style={{ minHeight: 46 }} onClick={() => ya.esquema_id && elige(ya.esquema_id)} disabled={!ya.esquema_id}>Ver dónde va</button></div>
            : <>
              {todo.esquemas.length === 0 && <p className="es-g" style={{ margin: 0 }}>Aún no tienes ningún esquema.</p>}
              <div className="es-lista" style={{ marginTop: 0, maxHeight: 340 }}>
                {todo.esquemas.map((x) => {
                  const mal = noListo(x), n = cuenta(x.id);
                  return (
                    <button key={x.id} type="button" className="es-fila" disabled={!!mal} title={mal || undefined} onClick={() => elige(x.id)} style={mal ? { opacity: .55, cursor: "default" } : undefined}>
                      <span className="es-ini k1" style={{ width: 38, height: 38, background: "var(--s)", color: "var(--t)" }}><Ic d={D.next} size={17} /></span>
                      <span className="es-dos"><b>{x.nombre}</b><span>{mal || (n ? `Dentro: ${cuantos(n)}` : "Sin clientes todavía")}</span></span>
                      {!mal && <Ic d={D.next} size={17} />}
                    </button>
                  );
                })}
              </div>
              <button type="button" className="ag-ghost fl-b" style={{ marginTop: 14, justifyContent: "center" }} onClick={crea}><Ic d={D.plus} size={17} />Crear un esquema nuevo</button>
            </>}
        </div>
      </DialogContent>
    </Dialog>
  );
}
