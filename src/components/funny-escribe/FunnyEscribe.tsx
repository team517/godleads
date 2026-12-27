import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import "./funny-escribe.css";

/* «Funny escribiendo» (27-12-2026). El logo escribe él mismo cada vez que la IA redacta algo:
     · TintaFunny        mientras se espera: va dejando líneas de tinta.
     · TextoFunny        cuando llega el texto: lo escribe palabra a palabra y se seca.
     · RevelaFunny       lo mismo para contenido con formato (las respuestas del chat).
     · FunnyPensando     en los chats: hace malabares con tres bolitas.
     · SecuenciaFunny    una secuencia entera: una tarjeta por correo.
     · CasaFunny         el logo de la cabecera (recoge los datos del lead y suelta chispas al acabar).
   Nunca retrasa nada: el texto ya está guardado y los botones funcionan desde el primer momento.
   Con «reducir movimiento» (o sin animaciones en el navegador) el texto sale directamente. */

const LOGO = "/brand/funnyleads-mark.svg";
const COLORES = ["#00CFFF", "#0E96FE", "#1D33FD", "#6A1BFD", "#BE04FA"];

const sinMovimiento = () => typeof window !== "undefined" && !!window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;
const puedeAnimar = (el: Element | null): el is HTMLElement => !!el && typeof (el as HTMLElement).animate === "function" && !sinMovimiento();

const Logo = ({ size = 22, className }: { size?: number; className?: string }) => (
  <img src={LOGO} alt="" width={size} height={size} className={cn("fe-logo", className)} style={{ width: size, height: size }} />
);

/** Lo que tarda en escribirse un texto: ágil, y nunca más de 2,8 s por largo que sea. */
export const duracionEscritura = (palabras: number) => Math.min(2800, Math.max(500, palabras * 48));

export function TintaFunny({ lineas = 3, estado = "escribe", className }: { lineas?: 1 | 3; estado?: "escribe" | "seca" | "vacia"; className?: string }) {
  return (
    <span className={cn("fe-tinta", estado !== "escribe" && estado, className)} data-n={lineas} aria-hidden="true">
      {Array.from({ length: lineas }, (_, i) => <span key={i} className="fe-linea"><i /></span>)}
      {estado === "escribe" && <span className="fe-viaje"><span className="fe-salto" style={{ width: 22 }}><Logo /></span></span>}
    </span>
  );
}

export function CasaFunny({ size = 24, fase, datos = [] }: { size?: number; fase: "lee" | "fuera" | "lista"; datos?: string[] }) {
  return (
    <span className={cn("fe-casa", fase === "lista" && "llega", fase === "lee" && datos.length > 0 && "come")} style={{ width: size, height: size }} aria-hidden="true">
      {fase !== "fuera" && <Logo key={fase} size={size} />}
      {fase === "lee" && datos.map((d, i) => (
        <span key={d} className="fe-dato" style={{ "--d": `${i * 0.18}s`, "--x": `${36 + i * 130}px` } as CSSProperties}>{d}</span>
      ))}
      {fase === "lista" && [[-20, -16], [2, -24], [22, -12], [20, 14], [-4, 22], [-22, 10]].map(([x, y], i) => (
        <i key={i} style={{ "--c": COLORES[i % 5], "--x": `${x}px`, "--y": `${y}px` } as CSSProperties} />
      ))}
    </span>
  );
}

export function FunnyPensando({ children = "Pensando…", className }: { children?: ReactNode; className?: string }) {
  return (
    <span className={cn("fe-pensando", className)} role="status">
      <span className="fe-malabar" aria-hidden="true">
        <Logo />
        {[COLORES[0], COLORES[2], COLORES[4]].map((c, i) => <i key={c} style={{ "--c": c, "--d": `${-i * 0.52}s` } as CSSProperties} />)}
      </span>
      <span className="fe-brillo">{children}</span>
    </span>
  );
}

type Tramo = { x0: number; x1: number; y: number; h: number; t0: number; t1: number };

/** Reparte el tiempo entre los tramos según lo largos que son (y un respiro al saltar de línea). */
function repartir(tramos: Omit<Tramo, "t0" | "t1">[], total: number): Tramo[] {
  const peso = (i: number) => Math.max(8, tramos[i].x1 - tramos[i].x0);
  const salta = (i: number) => i > 0 && Math.abs(tramos[i].y - tramos[i - 1].y) > tramos[i].h / 2;
  const suma = tramos.reduce((s, _, i) => s + peso(i) + (salta(i) ? 60 : 0), 0) || 1;
  let t = 0;
  return tramos.map((r, i) => {
    if (salta(i)) t += (60 / suma) * total;
    const t0 = t;
    t += (peso(i) / suma) * total;
    return { ...r, t0, t1: t };
  });
}

/** Dónde va el logo en cada instante: por la punta de la tinta, a saltitos. */
function sitio(tramos: Tramo[], t: number, ancho: number, size: number) {
  let i = tramos.findIndex((r) => t < r.t1);
  if (i < 0) i = tramos.length - 1;
  const r = tramos[i], prev = tramos[i - 1];
  let x: number, y: number;
  if (t < r.t0 && prev) {
    const k = (t - prev.t1) / Math.max(1, r.t0 - prev.t1);
    x = prev.x1 + (r.x0 - prev.x1) * k;
    y = prev.y + (r.y - prev.y) * k;
  } else {
    x = r.x0 + (r.x1 - r.x0) * Math.min(1, Math.max(0, (t - r.t0) / Math.max(1, r.t1 - r.t0)));
    y = r.y;
  }
  const s = Math.sin((t / 300) * Math.PI);
  return { i, x, y, h: r.h, tf: `translate(${Math.min(Math.max(0, ancho - size), x).toFixed(1)}px, ${(y + r.h / 2 - size / 2 - Math.abs(s) * 6).toFixed(1)}px) rotate(${(s * 8).toFixed(1)}deg)` };
}

/** Escribe un texto palabra a palabra con el logo en la punta. Al acabar queda el texto normal. */
export function TextoFunny({ texto, onFin, espera = 0, size = 20, className, style }: {
  texto: string; onFin?: () => void; espera?: number; size?: number; className?: string; style?: CSSProperties;
}) {
  const caja = useRef<HTMLDivElement>(null), pluma = useRef<HTMLSpanElement>(null), fin = useRef(onFin);
  fin.current = onFin;
  const [hecho, setHecho] = useState<string | null>(null);
  const listo = hecho === texto;
  const trozos = useMemo(() => texto.split(/(\s+)/), [texto]);

  useLayoutEffect(() => {
    if (listo) return;
    const el = caja.current;
    let vivo = true;
    const acaba = () => { if (!vivo) return; vivo = false; setHecho(texto); fin.current?.(); };
    const ps = el ? [...el.querySelectorAll<HTMLElement>("[data-p]")] : [];
    if (!puedeAnimar(el) || !pluma.current || !ps.length) { acaba(); return; }
    const total = duracionEscritura(ps.length), color = getComputedStyle(el).color;
    const tinta = el.closest(".dark") ? ["#5FE0FF", "#6FB8FF", "#8C9BFF", "#D68BFF"] : [COLORES[0], COLORES[1], COLORES[2], COLORES[4]];
    const tramos = repartir(ps.map((p) => ({ x0: p.offsetLeft, x1: p.offsetLeft + p.offsetWidth, y: p.offsetTop, h: p.offsetHeight })), total);
    const anims = ps.map((p, i) => p.animate([
      { opacity: 0, color: tinta[0] },
      { opacity: 1, color: tinta[1], offset: 0.12 },
      { color: tinta[2], offset: 0.4 },
      { color: tinta[3], offset: 0.72 },
      { opacity: 1, color },
    ], { duration: 620, delay: espera + (tramos[i].t0 + tramos[i].t1) / 2, fill: "backwards" }));
    const pasos = Math.ceil(total / 40), ancho = el.clientWidth;
    const viaje = pluma.current.animate(
      Array.from({ length: pasos + 1 }, (_, i) => ({ transform: sitio(tramos, (i / pasos) * total, ancho, size).tf })),
      { duration: total, delay: espera, fill: "both" },
    );
    const sale = pluma.current.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, delay: espera + total, fill: "forwards" });
    const reloj = window.setTimeout(acaba, espera + total + 620);
    return () => { vivo = false; window.clearTimeout(reloj); [...anims, viaje, sale].forEach((a) => a.cancel()); };
  }, [texto, listo, espera, size]);

  return (
    <div ref={caja} className={cn("fe-texto", className)} style={style}>
      {listo ? texto : (
        <>
          {trozos.map((w, i) => (w.trim() ? <span key={i} data-p>{w}</span> : w))}
          <span ref={pluma} className="fe-pluma" aria-hidden="true"><Logo size={size} /></span>
        </>
      )}
    </div>
  );
}

/** Como TextoFunny pero sobre contenido con formato (negritas, listas…): se destapa línea a línea. */
export function RevelaFunny({ activo, onFin, children, size = 20 }: { activo: boolean; onFin?: () => void; children: ReactNode; size?: number }) {
  const caja = useRef<HTMLDivElement>(null), dentro = useRef<HTMLDivElement>(null), pluma = useRef<HTMLSpanElement>(null), cola = useRef<HTMLDivElement>(null), fin = useRef(onFin);
  fin.current = onFin;
  useLayoutEffect(() => {
    const c = caja.current, d = dentro.current;
    if (!activo || !c || !d) return;
    if (!puedeAnimar(d) || typeof document.createRange !== "function" || !pluma.current || !cola.current) { fin.current?.(); return; }
    const base = c.getBoundingClientRect(), lineas: { x0: number; x1: number; y: number; h: number }[] = [];
    const nodos = document.createTreeWalker(d, NodeFilter.SHOW_TEXT);
    while (nodos.nextNode()) {
      const r = document.createRange();
      r.selectNodeContents(nodos.currentNode);
      for (const q of r.getClientRects()) {
        if (q.width < 1) continue;
        const y = q.top - base.top, igual = lineas.find((l) => Math.abs(l.y + l.h / 2 - (y + q.height / 2)) < q.height * 0.6);
        if (igual) { igual.x0 = Math.min(igual.x0, q.left - base.left); igual.x1 = Math.max(igual.x1, q.right - base.left); }
        else lineas.push({ x0: q.left - base.left, x1: q.right - base.left, y, h: q.height });
      }
    }
    if (!lineas.length) { fin.current?.(); return; }
    lineas.sort((a, b) => a.y - b.y);
    const total = duracionEscritura((d.textContent || "").split(/\s+/).length), tramos = repartir(lineas, total), ancho = c.clientWidth;
    // La tinta fresca es una copia del texto pintada sólo en la punta (así sirve sobre cualquier fondo).
    const tinta = cola.current;
    tinta.replaceChildren(d.cloneNode(true));
    const seco = getComputedStyle(d).color, vivos = d.closest(".dark") ? ["#D68BFF", "#8C9BFF", "#5FE0FF"] : [COLORES[4], COLORES[2], COLORES[0]];
    tinta.style.backgroundImage = `linear-gradient(90deg, ${seco}, ${vivos[0]} 34%, ${vivos[1]} 70%, ${vivos[2]})`;
    let raf = 0;
    const inicio = performance.now();
    const limpia = () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(reloj);
      d.style.clipPath = "";
      tinta.replaceChildren();
      if (pluma.current) pluma.current.style.display = "none";
    };
    const pinta = () => {
      const t = Math.min(total, performance.now() - inicio), s = sitio(tramos, t, ancho, size);
      const arriba = s.y - 4, abajo = s.y + s.h + 5, w = Math.max(0, Math.min(150, s.x - tramos[s.i].x0)), x = s.x - w;
      d.style.clipPath = `polygon(-40px -20px, calc(100% + 40px) -20px, calc(100% + 40px) ${arriba}px, ${x}px ${arriba}px, ${x}px ${abajo}px, -40px ${abajo}px)`;
      if (pluma.current) { pluma.current.style.display = "block"; pluma.current.style.transform = s.tf; }
      tinta.style.backgroundSize = `${w}px ${s.h + 6}px`;
      tinta.style.backgroundPosition = `${x}px ${s.y - 3}px`;
      if (t < total) raf = requestAnimationFrame(pinta);
      else { limpia(); fin.current?.(); }
    };
    // Si la pestaña está de fondo no hay fotogramas: el texto se enseña igualmente.
    const reloj = window.setTimeout(() => { limpia(); fin.current?.(); }, total + 900);
    pinta();
    return limpia;
  }, [activo, size]);
  return (
    <div ref={caja} style={{ position: "relative" }}>
      <div ref={dentro}>{children}</div>
      {activo && <><div ref={cola} className="fe-cola" aria-hidden="true" /><span ref={pluma} className="fe-pluma" style={{ display: "none" }} aria-hidden="true"><Logo size={size} /></span></>}
    </div>
  );
}

/** Un cuadro de texto que la IA rellena: tinta mientras se espera y, al llegar, el logo lo escribe
 *  encima (con la misma clase que el cuadro). Al tocarlo se quita y se puede editar. */
export function CuadroFunny({ escribiendo, texto, capa, children }: {
  escribiendo: boolean; texto: string; capa: string; children: (clase: string, para: () => void) => ReactNode;
}) {
  const antes = useRef({ escribiendo, texto });
  const [sale, setSale] = useState("");
  useLayoutEffect(() => {
    if (antes.current.escribiendo && !escribiendo && texto.trim() && texto !== antes.current.texto) setSale(texto);
    if (escribiendo !== antes.current.escribiendo) antes.current = { escribiendo, texto };
  }, [escribiendo, texto]);
  const tapa = escribiendo || (!!sale && sale === texto);
  return (
    <div style={{ position: "relative" }}>
      {children(tapa ? "fe-cubierto" : "", () => setSale(""))}
      {tapa && (
        <div className={cn(capa, "fe-encima")}>
          {escribiendo ? <TintaFunny /> : <TextoFunny texto={texto} onFin={() => setSale("")} className="whitespace-pre-wrap" />}
        </div>
      )}
    </div>
  );
}

/** Funny escribiendo una secuencia: pasa de correo en correo y se queda en el último hasta que acaba. */
export function SecuenciaFunny({ correos }: { correos: number }) {
  const [va, setVa] = useState(0);
  useEffect(() => {
    const iv = window.setInterval(() => setVa((v) => Math.min(correos - 1, v + 1)), 3200);
    return () => window.clearInterval(iv);
  }, [correos]);
  return (
    <div className="fe-seq" role="status" aria-label="Funny está escribiendo tu secuencia">
      {Array.from({ length: correos }, (_, i) => (
        <div key={i} className={cn("fe-seq-c", i === va && "on", i > va && "luego")}>
          <div className="fe-seq-t">Email {i + 1}</div>
          {i === va ? <TintaFunny /> : <TintaFunny lineas={1} estado={i < va ? "seca" : "vacia"} />}
        </div>
      ))}
    </div>
  );
}

/** El logo saltando en la punta de una barra de progreso (va dentro de un «fe-barra»). */
export const JineteFunny = ({ pct, size = 16 }: { pct: number; size?: number }) => (
  <span className="fe-jinete" style={{ left: `${Math.min(100, Math.max(0, pct))}%` }} aria-hidden="true"><span className="fe-salto"><Logo size={size} /></span></span>
);

export const FunnyMini = ({ size = 14 }: { size?: number }) => <span className="fe-salto" style={{ display: "inline-block" }} aria-hidden="true"><Logo size={size} /></span>;
