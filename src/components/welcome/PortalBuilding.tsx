import { useEffect, useRef, useState } from "react";
import { PASO_MIN_MS, type PasoPortal } from "@/lib/portal-build";
import { Tic } from "@/components/welcome/PanelPortal";

/* «Preparando tu portal» — la carga al terminar la bienvenida: la lista de pasos con su tic. Los pasos
   van de uno en uno y cada uno espera a que su trabajo termine. El panel de al lado (PanelPortal) se va
   encendiendo con `onProgress`. */

type Estado = "pending" | "active" | "done";
const CLASE: Record<Estado, string> = { pending: "", active: "now", done: "ok" };
const esperar = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface Props {
  pasos: PasoPortal[];
  onDone: () => void;
  /** Cuántos pasos van hechos. */
  onProgress?: (hechos: number) => void;
  minMs?: number;
}

export default function PortalBuilding({ pasos, onDone, onProgress, minMs = PASO_MIN_MS }: Props) {
  const [estados, setEstados] = useState<Estado[]>(() => pasos.map(() => "pending"));
  const hecho = useRef(false);

  useEffect(() => {
    if (hecho.current) return;
    hecho.current = true;
    let vivo = true;
    (async () => {
      for (let i = 0; i < pasos.length; i++) {
        if (!vivo) return;
        setEstados((e) => e.map((x, j) => (j === i ? "active" : x)));
        // Un paso que falla no bloquea: su trabajo es ayudar, no dejar a nadie fuera del panel.
        await Promise.all([pasos[i].run().catch(() => undefined), esperar(minMs)]);
        if (!vivo) return;
        setEstados((e) => e.map((x, j) => (j === i ? "done" : x)));
        onProgress?.(i + 1);
      }
      await esperar(Math.min(650, minMs));
      if (vivo) onDone();
    })();
    return () => { vivo = false; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const listo = estados.every((e) => e === "done");

  return (
    <div className="bv-main bv-in" role="status" aria-live="polite">
      <h1 className="bv-h">{listo ? "Todo listo" : "Preparando tu portal"}</h1>
      <ol className="bv-list">
        {pasos.map((p, i) => (
          <li key={p.id} className={CLASE[estados[i]]}>
            <span className="bv-c"><Tic size={16} /></span>
            {p.label}
          </li>
        ))}
      </ol>
    </div>
  );
}
