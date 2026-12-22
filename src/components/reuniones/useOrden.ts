/* Ordenar una lista arrastrando (ratón, dedo o lápiz) o con las flechas del teclado. Mientras se arrastra no se
   toca la lista: los demás se apartan y, al soltar, se cambia de sitio una sola vez. */
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from "react";

export const mover = <T,>(l: T[], from: number, to: number): T[] => { const n = [...l]; n.splice(to, 0, ...n.splice(from, 1)); return n; };
/** Dónde cae: pasa por delante de cada vecino cuando cruza su mitad. `top` y `h` de cada uno, en su orden. Pura. */
export function destino(boxes: { top: number; h: number }[], from: number, dy: number): number {
  const a = boxes[from], up = a.top + dy, down = up + a.h;
  let to = from;
  for (let i = from + 1; i < boxes.length && down > boxes[i].top + boxes[i].h / 2; i++) to = i;
  for (let i = from - 1; i >= 0 && up < boxes[i].top + boxes[i].h / 2; i--) to = i;
  return to;
}

interface Drag { from: number; to: number; dy: number; step: number }
export function useOrden(n: number, onMove: (from: number, to: number) => void) {
  const els = useRef<(HTMLElement | null)[]>([]), [drag, setDrag] = useState<Drag | null>(null), stop = useRef<(() => void) | null>(null);
  const [said, setSaid] = useState("");
  useEffect(() => () => stop.current?.(), []);
  const go = (from: number, to: number) => { if (to < 0 || to >= n || to === from) return; onMove(from, to); setSaid(`Ahora es la número ${to + 1} de ${n}`); };

  const start = (i: number) => (e: PointerEvent<HTMLElement>) => {
    if (e.button || n < 2 || stop.current) return;
    e.preventDefault();
    const h = e.currentTarget, id = e.pointerId, y0 = e.clientY, s0 = window.scrollY;
    const boxes = Array.from({ length: n }, (_, k) => { const r = els.current[k]!.getBoundingClientRect(); return { top: r.top, h: r.height }; });
    const step = i + 1 < n ? boxes[i + 1].top - boxes[i].top : boxes[i].top - boxes[i - 1].top - boxes[i - 1].h + boxes[i].h;
    let y = y0, frame = 0, cur: Drag = { from: i, to: i, dy: 0, step };
    const draw = () => { const dy = y - y0 + window.scrollY - s0; cur = { ...cur, dy, to: destino(boxes, i, dy) }; setDrag(cur); };
    // Cerca del borde de la pantalla, la página acompaña.
    const roll = () => { const v = y < 90 ? -9 : y > window.innerHeight - 90 ? 9 : 0; if (v) { const b = window.scrollY; window.scrollBy(0, v); if (window.scrollY !== b) draw(); } frame = requestAnimationFrame(roll); };
    const move = (x: globalThis.PointerEvent) => { if (x.pointerId === id) { y = x.clientY; draw(); } };
    const end = (ok: boolean) => { stop.current?.(); setDrag(null); if (ok) go(i, cur.to); };
    const up = (x: globalThis.PointerEvent) => { if (x.pointerId === id) end(true); }, off = (x: globalThis.PointerEvent) => { if (x.pointerId === id) end(false); };
    const esc = (x: globalThis.KeyboardEvent) => { if (x.key === "Escape") { x.preventDefault(); end(false); } };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", off); window.addEventListener("keydown", esc);
    stop.current = () => { cancelAnimationFrame(frame); window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", off); window.removeEventListener("keydown", esc); stop.current = null; };
    try { h.setPointerCapture?.(id); } catch { /* sin captura también funciona: se escucha en la ventana */ }
    frame = requestAnimationFrame(roll);
    setDrag(cur);
  };
  const key = (i: number) => (e: KeyboardEvent<HTMLElement>) => { const d = e.key === "ArrowUp" ? -1 : e.key === "ArrowDown" ? 1 : 0; if (d) { e.preventDefault(); go(i, i + d); } };
  const style = (i: number): CSSProperties | undefined => {
    if (!drag) return undefined;
    if (i === drag.from) return { transform: `translateY(${drag.dy}px)`, position: "relative", zIndex: 5, boxShadow: "0 18px 40px rgba(20,20,60,.2)" };
    const s = i > drag.from && i <= drag.to ? -drag.step : i < drag.from && i >= drag.to ? drag.step : 0;
    return { transform: s ? `translateY(${s}px)` : undefined, transition: "transform .18s" };
  };
  return {
    ref: (i: number) => (el: HTMLElement | null) => { els.current[i] = el; }, style, said, dragging: !!drag, move: go,
    /** Para el asa: se arrastra con ella o, con el foco puesto, se mueve con las flechas. */
    handle: (i: number) => ({ onPointerDown: start(i), onKeyDown: key(i) }),
  };
}
