import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as PE, type ReactNode } from "react";
import {
  ALTO, alto, ancho, aplica, caja, cabeOtra, cambia, cambiaTipo, coloca, conDias, cuandoSale, ejemplo, enFlecha, enHueco, entendido, enTuTexto, falta, HUECO, MAX_ESPERA, minEspera, movida, ordena, otraOpcion, padre, pon, PRIMERO, puedeFecha, puedeSer, puedeUnir, quita, quitaOpcion, rotulo, salidas, sigue, TARJETA, titulo, une, Y_INICIO,
  type Caja, type Flecha, type Flujo, type Hueco, type Opcion, type Punto, type TipoCaja,
} from "../../../supabase/functions/_shared/esquemas-flujo";
import { nuevoId, type LeeFlecha } from "../../../supabase/functions/_shared/esquemas";
import { Cara, D, Ic, pila, quien } from "./piezas";
import "./pizarra.css";

/** Un cliente encima de la pizarra. */
export interface Ficha { id: string; nombre: string; email: string; caja: string; espera: boolean }
/** Quien ha contestado (o tras una llamada): en las flechas de su caja se elige por dónde sigue. `propone`: la de Funny. */
export interface Decide { id: string; nombre: string; email: string; caja: string; propone: string | null; seguro: boolean; /** Las flechas entre las que elige (las de su caja y las de la línea de la que cuelga). */ ops: string[] }
/** La vía marcada (en amarillo) de un cliente, para que el panel y la pizarra digan lo mismo. */
export interface Marca { op: string | null; pon: (op: string | null) => void }
type Sel = { k: "caja" | "gente" | "primero"; id: string } | null;
interface Sitio { x: number; y: number; z: number }
interface Menu extends Sitio { en: Hueco }
/** La flecha que se está escribiendo. `nuevo`: todavía no está en el esquema. */
interface Edita { caja: string; op: string; t: string; nuevo: boolean }
/** Cómo va la lectura de Funny en cada flecha: leyendo, una duda suya o que no ha podido. */
type Lectura = { k: "lee" } | { k: "duda" | "mal"; t: string };

const P = { ...D, play: "M8 5.500v13l10.500-6.500z", ok: "M5 12.500l4.500 4.500L19 7.500", fin: "M7 7h10v10H7z", salta: "M5 12h13M13 6l6 6-6 6", une: "M9 15l6-6M8 12l-2.500 2.500a4 4 0 0 0 5.700 5.700L13 18M16 12l2.500-2.500a4 4 0 0 0-5.700-5.700L11 6", mas: "M12 5v14M5 12h14", menos: "M5 12h14", todo: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5", atras: "M9 14l-5-5 5-5M4 9h10a6 6 0 0 1 0 12h-3", orden: "M12 4v5M5 20v-5h14v5M12 9v6" };
const VE: Record<TipoCaja, { i: string; t: string; s: string }> = {
  msg: { i: P.mail, t: "Follow-up", s: "Un mensaje" }, pdf: { i: P.pdf, t: "Enviar PDF", s: "Mensaje y archivo" }, meet: { i: P.video, t: "Reunión", s: "Con tu enlace" }, call: { i: P.phone, t: "Llamarle", s: "Te aviso y llamas" },
  cliente: { i: P.ok, t: "Ya es cliente", s: "" }, fin: { i: P.fin, t: "Se acaba", s: "" }, otro: { i: P.salta, t: "Otro esquema", s: "" },
};
const movil = () => window.matchMedia("(max-width: 760px)").matches;
const ESQUINA = { x: 0, y: 0, z: 1 };

function Dibujo({ f, cls, pinta }: { f: Pick<Flecha, "o" | "p" | "q"> & Partial<Flecha>; cls: string; pinta?: boolean }) {
  const { p, q, t } = f, y = t ? t.y - TARJETA : 0, k = t ? Math.max(26, Math.min(60, (y - p.y) * 0.7)) : 0;
  const d = !t ? `M${p.x} ${p.y}L${q.x} ${q.y - 7}` : `M${p.x} ${p.y}C${p.x} ${p.y + k} ${t.x} ${y - k} ${t.x} ${y}${f.otra ? `L${t.x} ${t.y - 24}C${t.x} ${t.y + 6} ${q.x} ${q.y - 40} ${q.x} ${q.y - 7}` : `L${q.x} ${q.y - 7}`}`;
  return <g className={`pz-fl o-${f.o.tipo} ${cls}`}><path d={d} />{!pinta && <path className="pz-pu" d={`M${q.x - 6} ${q.y - 9}L${q.x} ${q.y - 1}L${q.x + 6} ${q.y - 9}Z`} />}</g>;
}

/** El esquema en pequeño, para la lista. */
export function Mini({ f }: { f: Flujo }) {
  const { pos, flechas, caja: b } = useMemo(() => coloca(f), [f]), w = Math.max(700, b.x1 - b.x0 + 60), h = Math.max(400, b.y1 - b.y0);
  return (
    <svg className="pz-mini" viewBox={`${(b.x0 + b.x1 - w) / 2} ${b.y0 + 30 - (h - (b.y1 - b.y0)) / 2} ${w} ${h}`} aria-hidden="true">
      {flechas.filter((x) => x.a).map((x) => <Dibujo key={x.o.id} f={x} cls="" pinta />)}
      {f.cajas.map((c) => { const p = pos.get(c.id); return p && <rect key={c.id} className={`t-${c.tipo}`} x={p.x - ancho(c) / 2} y={p.y} width={ancho(c)} height={alto(c)} rx={sigue(c.tipo) ? 22 : 25} />; })}
    </svg>
  );
}

export function Pizarra({ flujo, onCambia, gente, esquemas = [], subePdf, entiende, panel, abierto = null, decide = [], inicia, primero }: {
  /** Lo que se abre al tocar el principio: el correo que se manda a quien todavía no se ha escrito. */
  primero?: (cierra: () => void) => ReactNode;
  flujo: Flujo; onCambia: (f: Flujo) => void; gente: Ficha[]; esquemas?: { id: string; nombre: string }[]; subePdf: (f: File) => Promise<{ ruta: string; nombre: string; bytes: number }>;
  /** Funny lee lo que has escrito en una flecha y dice qué ha entendido. */
  entiende: (x: { flujo: Flujo; caja: string; opcion: string; texto: string }) => Promise<LeeFlecha>;
  /** Lo que se abre al tocar a un cliente. `completa` lleva al dibujo: a una respuesta suya, o a escribir una nueva. */
  panel: (id: string, cierra: () => void, completa: (opcion: string | null, caja: string) => void, marca: Marca) => ReactNode; abierto?: string | null;
  /** Quien espera que elijas. `inicia`: arrancar esa vía ya (o "abre" si antes falta algo y hay que abrir su panel). */
  decide?: Decide[]; inicia?: (persona: string, opcion: string) => Promise<"abre" | void>;
}) {
  const [sel, setSel] = useState<Sel>(abierto ? { k: "gente", id: abierto } : null), [menu, setMenu] = useState<Menu | null>(null), [dias, setDias] = useState<(Sitio & { id: string }) | null>(null), [edita, setEdita] = useState<Edita | null>(null), [lect, setLect] = useState<Record<string, Lectura>>({}), [uniendo, setUniendo] = useState<Hueco>(null), [atras, setAtras] = useState<Flujo[]>([]);
  const [v, setV] = useState(ESQUINA), [suave, setSuave] = useState(false), [arrastra, setArrastra] = useState<{ id: string; dx: number; dy: number } | null>(null), [nueva, setNueva] = useState(""), [encaja, setEncaja] = useState(0);
  const hoja = useRef<HTMLDivElement>(null), vr = useRef(v), dedos = useRef(new Map<number, Punto>()), gesto = useRef<{ t: "hoja" | "caja"; id: string; ini: Punto; v: typeof ESQUINA; dx: number; dy: number; mov: boolean; va?: { dx: number; dy: number } } | null>(null), pinza = useRef<{ d: number; v: typeof ESQUINA; c: Punto } | null>(null), tecla = useRef("");
  // La vía en amarillo de cada cliente que espera (si no la has tocado, la de Funny) y la que se está iniciando.
  const [marca, setMarca] = useState<Record<string, string | null>>({}), [yendo, setYendo] = useState("");
  const fr = useRef(flujo), er = useRef(edita), vivo = useRef(true);
  vr.current = v; fr.current = flujo; er.current = edita;
  useEffect(() => { vivo.current = true; return () => { vivo.current = false; }; }, []);
  const fuera = () => { setMenu(null); setDias(null); };

  const nuevaEn = edita?.nuevo ? `${edita.caja} ${edita.op}` : "";
  const visto = useMemo(() => {
    let f = flujo; if (nuevaEn) { const [a, b] = nuevaEn.split(" "); f = otraOpcion(f, a, "…", b); }
    const c = arrastra && caja(f, arrastra.id); return c ? cambia(f, c.id, { dx: arrastra.dx, dy: arrastra.dy }) : f;
  }, [flujo, arrastra, nuevaEn]);
  const L = useMemo(() => coloca(visto), [visto]);

  const pide = useCallback((f: Flujo, junto = "", callado = false) => {
    // Escribir seguido en la misma caja cuenta como un solo cambio para «Deshacer». Lo que hace Funny sola, ni eso.
    const antes = fr.current; if (!callado && (!junto || junto !== tecla.current)) setAtras((a) => [...a.slice(-39), antes]);
    if (!callado) tecla.current = junto;
    fr.current = f; onCambia(f);
  }, [onCambia]);
  const deshaz = () => setAtras((a) => { const f = a[a.length - 1]; if (f) { tecla.current = ""; fr.current = f; onCambia(f); setSel(null); fuera(); } return a.slice(0, -1); });

  const vuela = (n: typeof ESQUINA) => { setSuave(true); setV(n); window.setTimeout(() => setSuave(false), 320); };
  const verTodo = useCallback((anim = true) => {
    const r = hoja.current?.getBoundingClientRect(); if (!r?.width) return;
    const b = coloca(flujo).caja, w = b.x1 - b.x0 + 60, h = b.y1 - b.y0 + 40, z = Math.max(movil() ? 0.5 : 0.4, Math.min(1, r.width / w, (r.height - 40) / h));
    // Si no cabe a lo alto, se empieza por arriba, que es donde empieza todo.
    const n = { z, x: r.width / 2 - ((w * z > r.width ? 0 : (b.x0 + b.x1) / 2)) * z, y: h * z > r.height - 40 ? 20 - b.y0 * z : (r.height - 40 - (b.y0 + b.y1) * z) / 2 };
    if (anim) vuela(n); else setV(n);
  }, [flujo]);
  useLayoutEffect(() => { verTodo(encaja > 0); const g = !encaja && gente.find((x) => x.id === abierto); if (g) enseña(flujo, g.caja); }, [encaja]); // eslint-disable-line react-hooks/exhaustive-deps
  /** `frase`: que se vea también lo que has escrito encima (no hay ningún panel abierto). */
  const enseña = (f: Flujo, id: string, frase = false) => {
    const r = hoja.current?.getBoundingClientRect(), p = coloca(f).pos.get(id); if (!r || !p) return;
    const m = movil(), w = m ? r.width : r.width - 372, h = m && !frase ? r.height * 0.42 : r.height, z = Math.max(vr.current.z, m ? 0.7 : 0.75), x = p.x * z + vr.current.x, y = p.y * z + vr.current.y;
    if (z === vr.current.z && x > 130 * z && x < w - 130 * z && y > (frase ? TARJETA * z + 8 : 20) && y + 150 * z < h) return;
    vuela({ z, x: w / 2 - p.x * z, y: (frase && m ? TARJETA * z + 26 : h * (m ? 0.3 : 0.42)) - p.y * z });
  };

  /* Lo que escribes en una flecha: Funny lo lee, dice qué ha entendido y monta lo que pasa entonces. */
  const lee = async (id: string, op: string, texto: string, callado = false) => {
    const di = (x: Lectura | null) => { if (vivo.current) setLect((l) => { const { [op]: _, ...o } = l; return x ? { ...o, [op]: x } : o; }); };
    di({ k: "lee" });
    let r: LeeFlecha; try { r = await entiende({ flujo: fr.current, caja: id, opcion: op, texto }); } catch (e) { di({ k: "mal", t: (e as Error).message || "Funny no ha podido leerlo." }); return; }
    // Mientras leía, la flecha se puede haber quitado o vuelto a escribir.
    if (!vivo.current || caja(fr.current, id)?.opciones.find((o) => o.id === op)?.texto !== texto) { di(null); return; }
    if (!("l" in r)) { di({ k: "duda", t: r.duda }); return; }
    const h = aplica(fr.current, id, op, r.l); if (typeof h === "string") { di({ k: "duda", t: h }); return; }
    di(null); pide(h.f, `lee${op}`, callado);
    if (h.nueva) { setNueva(h.nueva); if (!er.current) enseña(h.f, h.nueva, true); }
  };
  // Lo que ya estaba escrito y Funny todavía no ha leído, de uno en uno.
  const suelta1 = useMemo(() => { if (Object.values(lect).some((x) => x.k === "lee")) return null; for (const c of flujo.cajas) for (const o of c.opciones) if (o.texto.trim() && entendido(o) === null && !lect[o.id] && edita?.op !== o.id) return { c: c.id, o }; return null; }, [flujo, lect, edita]);
  useEffect(() => { if (suelta1) void lee(suelta1.c, suelta1.o.id, suelta1.o.texto, true); }, [suelta1]); // eslint-disable-line react-hooks/exhaustive-deps
  const escribe = (id: string) => { const op = nuevoId(), g = otraOpcion(flujo, id, "…", op); if (g === flujo) return; fuera(); setSel(null); setUniendo(null); setEdita({ caja: id, op, t: "", nuevo: true }); enseña(g, HUECO + op, true); };
  const acaba = (vale: boolean) => {
    const e = er.current; if (!e) return; er.current = null; setEdita(null);
    const t = e.t.replace(/\s+/g, " ").trim(), o = caja(fr.current, e.caja)?.opciones.find((x) => x.id === e.op);
    if (!vale || !t || (!e.nuevo && (!o || t === enTuTexto(o)))) return;
    // Hasta que Funny lo entienda es una respuesta más: así nunca avanza sola por error.
    const f = e.nuevo ? otraOpcion(fr.current, e.caja, t, e.op) : cambia(fr.current, e.caja, { opciones: caja(fr.current, e.caja)!.opciones.map((x) => (x.id === e.op ? { id: x.id, a: x.a, tipo: "otra" as const, texto: t } : x)) });
    tecla.current = ""; pide(f, `lee${e.op}`); void lee(e.caja, e.op, t);
  };

  const zoom = (k: number, c?: Punto) => { const r = hoja.current!.getBoundingClientRect(), a = c || { x: r.width / 2, y: r.height / 2 }; setV((o) => { const z = Math.max(0.3, Math.min(1.6, o.z * k)); return { z, x: a.x - ((a.x - o.x) * z) / o.z, y: a.y - ((a.y - o.y) * z) / o.z }; }); };

  useEffect(() => {
    const el = hoja.current!;
    const rueda = (e: WheelEvent) => {
      if ((e.target as Element).closest(".pz-panel, .pz-menu")) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      if (e.ctrlKey || e.metaKey) zoom(Math.exp(-e.deltaY * 0.01), { x: e.clientX - r.left, y: e.clientY - r.top }); else setV((o) => ({ ...o, x: o.x - e.deltaX, y: o.y - e.deltaY }));
      fuera();
    };
    el.addEventListener("wheel", rueda, { passive: false });
    return () => el.removeEventListener("wheel", rueda);
  }, []);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") { if (er.current) return; if (menu || dias) fuera(); else if (uniendo) setUniendo(null); else setSel(null); } }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [menu, dias, uniendo]);

  const dentro = (e: { clientX: number; clientY: number }) => { const r = hoja.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const baja = (e: PE<HTMLDivElement>) => {
    if ((e.target as Element).closest("button, textarea, .pz-panel, .pz-menu, .pz-barra") || e.button) return;
    const p = dentro(e), id = (e.target as Element).closest<HTMLElement>("[data-caja]")?.dataset.caja || "", c = caja(flujo, id);
    dedos.current.set(e.pointerId, p); hoja.current!.setPointerCapture(e.pointerId);
    if (dedos.current.size === 2) { const [a, b] = [...dedos.current.values()]; pinza.current = { d: Math.hypot(a.x - b.x, a.y - b.y) || 1, v: vr.current, c: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } }; gesto.current = null; setArrastra(null); return; }
    gesto.current = { t: c && !uniendo ? "caja" : "hoja", id, ini: p, v: vr.current, dx: c?.dx || 0, dy: c?.dy || 0, mov: false };
  };
  const mueve = (e: PE<HTMLDivElement>) => {
    if (!dedos.current.has(e.pointerId)) return;
    const p = dentro(e); dedos.current.set(e.pointerId, p);
    const z2 = pinza.current;
    if (z2 && dedos.current.size === 2) { const [a, b] = [...dedos.current.values()], z = Math.max(0.3, Math.min(1.6, (z2.v.z * Math.hypot(a.x - b.x, a.y - b.y)) / z2.d)), c = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; setV({ z, x: c.x - ((z2.c.x - z2.v.x) * z) / z2.v.z, y: c.y - ((z2.c.y - z2.v.y) * z) / z2.v.z }); return; }
    const g = gesto.current; if (!g) return;
    const dx = p.x - g.ini.x, dy = p.y - g.ini.y;
    if (!g.mov && Math.hypot(dx, dy) < 5) return;
    g.mov = true; fuera();
    if (g.t === "hoja") setV({ ...g.v, x: g.v.x + dx, y: g.v.y + dy }); else { g.va = { dx: Math.round(g.dx + dx / g.v.z), dy: Math.round(g.dy + dy / g.v.z) }; setArrastra({ id: g.id, ...g.va }); }
  };
  const suelta = (e: PE<HTMLDivElement>) => {
    dedos.current.delete(e.pointerId); if (dedos.current.size < 2) pinza.current = null;
    const g = gesto.current; gesto.current = null; if (!g) return;
    if (g.mov) { if (g.va) pide(cambia(flujo, g.id, g.va)); setArrastra(null); return; }
    if (g.id) toca(g.id); else { setSel(null); fuera(); setUniendo(null); }
  };
  const toca = (id: string) => {
    fuera();
    if (uniendo) { if (puedeUnir(flujo, uniendo, id)) { pide(une(flujo, uniendo, id)); setUniendo(null); } return; }
    setSel({ k: "caja", id }); enseña(flujo, id);
  };

  const sitio = (e: { currentTarget: Element }): Sitio => { const r = e.currentTarget.getBoundingClientRect(), h = hoja.current!.getBoundingClientRect(); return { x: r.left - h.left + r.width / 2, y: r.bottom - h.top + 8, z: vr.current.z }; };
  const abre = (en: Hueco, e: { currentTarget: Element }) => { fuera(); setUniendo(null); setMenu({ en, ...sitio(e) }); };
  const abreDias = (id: string, e: { currentTarget: Element }) => { fuera(); setUniendo(null); setDias({ id, ...sitio(e) }); };
  /** Desde el panel de un cliente: se cierra y se abre la etiqueta de su caja, como si se tocara en el dibujo. */
  const completa = (op: string | null, id: string) => { if (!op) { escribe(id); return; } setSel(null); enseña(flujo, HUECO + op); window.setTimeout(() => hoja.current?.querySelector<HTMLElement>(`[data-op="${op}"]`)?.click(), 340); };
  const mete = (t: TipoCaja) => { if (menu) puesta(pon(flujo, menu.en, t), t); };
  const puesta = (r: { f: Flujo; id: string } | null, t: TipoCaja) => {
    fuera(); if (!r) return;
    pide(r.f); setNueva(r.id); enseña(r.f, r.id);
    setSel(sigue(t) || t === "otro" ? { k: "caja", id: r.id } : null);
  };

  const marcada = (d: Decide) => (d.id in marca ? marca[d.id] : d.propone);
  /** Quién decide en esa flecha: el cliente abierto si puede elegirla; si no, el primero que espera. */
  const quienDecide = (op: string) => { const ds = decide.filter((d) => d.ops.includes(op)); return { d: ds.find((d) => sel?.k === "gente" && sel.id === d.id) || ds[0], n: ds.length }; };
  const arranca = async (d: Decide, op: string) => {
    if (!inicia || yendo) return;
    setMarca((m) => ({ ...m, [d.id]: op })); setYendo(`${d.id} ${op}`);
    try { if ((await inicia(d.id, op)) === "abre" && vivo.current) { fuera(); setSel({ k: "gente", id: d.id }); enseña(flujo, d.caja); } }
    finally { if (vivo.current) setYendo(""); }
  };
  const cSel = sel?.k === "caja" ? caja(flujo, sel.id) : undefined, gSel = sel?.k === "gente" ? gente.find((g) => g.id === sel.id) : undefined, raiz = caja(flujo, flujo.raiz), pr = raiz && L.pos.get(raiz.id);
  const ini = flujo.inicio, pIni = L.pos.get(PRIMERO);
  const enCaja = (id: string) => gente.filter((g) => g.caja === id);
  const mundo: CSSProperties = { transform: `translate(${v.x}px,${v.y}px) scale(${v.z})` };

  return (
    <div ref={hoja} className={`pz ${uniendo ? "une" : ""} ${arrastra ? "coge" : ""}`} onPointerDown={baja} onPointerMove={mueve} onPointerUp={suelta} onPointerCancel={suelta}
      style={{ backgroundSize: `${24 * v.z}px ${24 * v.z}px`, backgroundPosition: `${v.x}px ${v.y}px` }}>
      <div className={`pz-mundo ${suave ? "suave" : ""}`} style={mundo}>
        <svg className="pz-svg" width="1" height="1" aria-hidden="true">
          {pr && <Dibujo f={{ o: { id: "", tipo: "silencio", texto: "", a: null }, p: { x: pr.x, y: Math.min(Y_INICIO + 56, pr.y - 20) }, q: pr }} cls="" />}
          {L.flechas.map((x) => <Dibujo key={x.o.id} f={x} cls="" />)}
        </svg>
        {raiz && pIni && <button type="button" className={`pz-ini ${sel?.k === "primero" ? "on" : ""}`} style={{ left: pIni.x, top: pIni.y }} disabled={!primero} onClick={() => { fuera(); setUniendo(null); setSel({ k: "primero", id: PRIMERO }); enseña(flujo, PRIMERO); }}><Ic d={ini ? P.send : P.user} size={17} sw={2} /><span><b>Añades a un cliente</b><small>{ini ? `Primer correo: ${ini.asunto.replace(/[{}]/g, "") || "sin asunto"}` : "Escribir el primer correo"}</small></span></button>}
        {raiz && pr && <Tramo m={{ x: pr.x, y: (pr.y + Y_INICIO + 52) / 2 }} c={raiz} dias={(e) => abreDias(raiz.id, e)} mas={(e) => abre(null, e)} />}
        {L.flechas.map((x) => {
          const c = caja(flujo, x.a), ed = edita?.op === x.o.id ? edita : null, l = lect[x.o.id];
          const { d, n } = x.o.tipo === "silencio" ? { d: undefined, n: 0 } : quienDecide(x.o.id), m = !!d && marcada(d) === x.o.id;
          return (
            <div key={x.o.id} className={`pz-cond o-${x.o.tipo} ${ed ? "ed" : ""} ${m ? "marca" : ""}`} style={{ left: x.t.x, top: x.t.y - 24 }}>
              {ed ? <Escribe t={ed.t} nuevo={ed.nuevo} cambia={(t) => setEdita({ ...ed, t })} acaba={acaba} quita={() => { er.current = null; setEdita(null); pide(quitaOpcion(flujo, x.de, x.o.id)); }} />
                : <Dicho o={x.o} l={l} edita={() => { fuera(); setUniendo(null); setEdita({ caja: x.de, op: x.o.id, t: enTuTexto(x.o), nuevo: false }); }} otra={() => void lee(x.de, x.o.id, x.o.texto)}
                  via={d && inicia ? { marca: m, funny: d.propone === x.o.id, seguro: d.seguro, quien: n > 1 ? pila(d) : "", yendo: yendo === `${d.id} ${x.o.id}`, ocupado: !!yendo, elige: () => setMarca((k) => ({ ...k, [d.id]: x.o.id })), inicia: () => void arranca(d, x.o.id) } : undefined} />}
              {c && !ed && <div className="pz-tramo">{!x.otra && conDias(flujo, c) && <BotonDias c={c} dias={(e) => abreDias(c.id, e)} />}<Mas mas={(e) => abre({ caja: x.de, opcion: x.o.id }, e)} /></div>}
            </div>
          );
        })}
        {L.flechas.filter((x) => !x.a).map((x) => { const lee = lect[x.o.id]?.k === "lee"; return <button key={x.o.id} type="button" data-op={x.o.id} className={`pz-hueco ${lee ? "lee" : ""}`} style={{ left: x.q.x, top: x.q.y }} disabled={lee || edita?.op === x.o.id} onClick={(e) => abre({ caja: x.de, opcion: x.o.id }, e)}>{lee ? "Funny lo está montando…" : edita?.op === x.o.id ? "Aquí irá lo que pasa entonces" : <><Ic d={P.mas} size={15} sw={2.4} />¿Qué pasa entonces?</>}</button>; })}
        {flujo.cajas.map((c) => {
          const p = L.pos.get(c.id); if (!p) return null;
          const g = enCaja(c.id), aviso = falta(c, esquemas), env = sigue(c.tipo), t = c.tipo === "otro" ? esquemas.find((e) => e.id === c.esquema)?.nombre || titulo(flujo, c) : titulo(flujo, c);
          return (
            <div key={c.id} className={`pz-caja t-${c.tipo} ${env ? "" : "fin"} ${sel?.id === c.id ? "on" : ""} ${nueva === c.id ? "nace" : ""} ${g.some((x) => x.espera) ? "avisa" : ""} ${uniendo && !puedeUnir(flujo, uniendo, c.id) ? "no" : ""}`} style={{ left: p.x - ancho(c) / 2, top: p.y, width: ancho(c), height: alto(c) }}>
              <div data-caja={c.id} role="button" tabIndex={0} className="pz-toca" aria-label={`${t}. ${env ? cuandoSale(c) : ""}`} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); toca(c.id); } }}>
                <span className="pz-ic"><Ic d={VE[c.tipo].i} size={env ? 17 : 16} sw={2} /></span>
                <span className="pz-t"><b>{t}</b></span>
                {env && (aviso ? <span className="pz-av">{aviso}</span> : <span className="pz-tx">{c.tipo === "call" ? "Te aviso ese día para que le llames." : resumen(c.texto)}</span>)}
                {!env && aviso && <span className="pz-av">{aviso}</span>}
              </div>
              {cabeOtra(c) && <button type="button" data-dice={c.id} className="pz-si" style={{ top: ALTO - 3 }} aria-label={`Escribir qué pasa después de «${t}»`} title="Escribe qué puede pasar: si dice que…, si no contesta…" onClick={() => escribe(c.id)}><Ic d={P.mas} size={14} sw={2.6} />{salidas(c).length ? "Si…" : "Si pasa esto…"}</button>}
            </div>
          );
        })}
        {[null, ...flujo.cajas].flatMap((c) => { const k = c?.id || PRIMERO, p = L.pos.get(k), g = enCaja(k); return p ? g.slice(0, 4).map((x, i) => ({ x, i, p, w: c ? ancho(c) : 236, n: g.length })) : []; }).map(({ x, i, p, w, n }) => (
          <button key={x.id} type="button" className={`pz-cara ${x.espera ? "esperando" : ""} ${sel?.id === x.id ? "on" : ""}`} style={{ transform: `translate(${p.x + w / 2 - 22 - i * 27}px,${p.y - 17}px)`, zIndex: 9 - i }} aria-label={`${quien(x)}: ${x.espera ? "te espera, elige" : "ver"}`} title={quien(x)} onClick={() => { fuera(); setSel({ k: "gente", id: x.id }); enseña(flujo, x.caja); }}>
            {i === 3 && n > 4 ? <span className="es-ini" style={{ width: 34, height: 34, fontSize: 12 }}>+{n - 3}</span> : <Cara p={x} s={34} />}
          </button>
        ))}
      </div>

      {!flujo.raiz && (
        <div className="pz-vacio">
          <b>Tu esquema está en blanco</b><span>Pon el primer mensaje. Debajo escribes tú qué puede pasar: «si dice que es caro», «si no contesta en 4 días». Funny lo entiende y lo monta.</span>
          <button type="button" className="ag-btn fl-b" onClick={() => { const r = pon(flujo, null, "msg")!; pide(r.f); setNueva(r.id); setSel({ k: "caja", id: r.id }); enseña(r.f, r.id); }}><Ic d={P.mas} size={17} sw={2.4} />Poner el primer follow-up</button>
          <button type="button" className="pz-link" onClick={() => { pide(ejemplo()); setEncaja((n) => n + 1); }}>Empezar con un ejemplo hecho</button>
        </div>
      )}
      {uniendo && <div className="pz-aviso" role="status">Haz clic en la caja a la que va la flecha<button type="button" onClick={() => setUniendo(null)}>Cancelar</button></div>}

      <div className="pz-barra">
        <button type="button" onClick={() => zoom(1 / 1.2)} aria-label="Alejar"><Ic d={P.menos} size={17} sw={2} /></button>
        <button type="button" onClick={() => zoom(1.2)} aria-label="Acercar"><Ic d={P.mas} size={17} sw={2} /></button>
        <button type="button" onClick={() => verTodo()}><Ic d={P.todo} size={16} sw={2} /><span>Ver todo</span></button>
        <button type="button" onClick={deshaz} disabled={!atras.length}><Ic d={P.atras} size={16} sw={2} /><span>Deshacer</span></button>
        {movida(flujo) && <button type="button" onClick={() => pide(ordena(flujo))}><Ic d={P.orden} size={16} sw={2} /><span>Ordenar</span></button>}
      </div>

      {menu && <Elige menu={menu} hoja={hoja.current!} enMedio={!!enHueco(flujo, menu.en)} hayOtros={esquemas.length > 0} puedeUnirse={!!menu.en && flujo.cajas.some((c) => puedeUnir(flujo, menu.en, c.id))} mete={mete} une={() => { setUniendo(menu.en); setMenu(null); setSel(null); }} cierra={() => setMenu(null)} opcion={menu.en ? caja(flujo, menu.en.caja)?.opciones.find((o) => o.id === menu.en!.opcion) : undefined} />}
      {cSel && <PanelCaja key={cSel.id} f={flujo} c={cSel} esquemas={esquemas} pide={pide} subePdf={subePdf} cierra={() => setSel(null)} une={() => { const p = padre(flujo, cSel.id); if (!p) return; pide(quita(flujo, cSel.id)); setSel(null); setUniendo({ caja: p.caja.id, opcion: p.opcion.id }); }} />}
      {sel?.k === "primero" && primero?.(() => setSel(null))}
      {gSel && (() => { const d = decide.find((x) => x.id === gSel.id); return panel(gSel.id, () => setSel(null), completa, { op: d ? marcada(d) : null, pon: (op) => setMarca((k) => ({ ...k, [gSel.id]: op })) }); })()}
      {dias && caja(flujo, dias.id) && <Dias s={dias} hoja={hoja.current!} f={flujo} c={caja(flujo, dias.id)!} pon={(x) => pide(cambia(flujo, dias.id, x), `d${dias.id}`)} cierra={fuera} />}
    </div>
  );
}

const resumen = (t: string) => t.split("\n").map((x) => x.trim()).filter((x) => x && !/^hola\b.{0,20},?$/i.test(x) && x !== "{Mi nombre}").join(" ").replace(/\{([^}]+)\}/g, "$1");
type Toca = { currentTarget: Element };
const BotonDias = ({ c, dias }: { c: Caja; dias: (e: Toca) => void }) => <button type="button" className="pz-dias" onClick={dias} aria-label={`Esperar: ${enFlecha(c)}. Cambiar los días`} title="Cambiar los días"><Ic d={P.clock} size={13} sw={2.2} />{enFlecha(c)}</button>;
const Mas = ({ mas }: { mas: (e: Toca) => void }) => <button type="button" className="pz-mas" onClick={mas} aria-label="Poner algo en medio" title="Poner algo en medio"><Ic d={P.mas} size={14} sw={2.6} /></button>;
/** La primera flecha: cuántos días se espera desde que añades a alguien. */
const Tramo = ({ m, c, dias, mas }: { m: Punto; c: Caja; dias: (e: Toca) => void; mas: (e: Toca) => void }) => <div className="pz-tramo suelto" style={{ left: m.x, top: m.y }}><BotonDias c={c} dias={dias} /><Mas mas={mas} /></div>;

/** Con un cliente esperando en esa caja: elegir esta vía (se pone en amarillo) e iniciarla. */
interface Via { marca: boolean; funny: boolean; seguro: boolean; quien: string; yendo: boolean; ocupado: boolean; elige: () => void; inicia: () => void }

/** Lo que has escrito en una flecha y, debajo, si Funny lo ha entendido (o, si alguien espera, elegir e iniciar esta vía). */
function Dicho({ o, l, edita, otra, via }: { o: Opcion; l?: Lectura; edita: () => void; otra: () => void; via?: Via }) {
  const ve = entendido(o);
  if (via) return (
    <div className={`pz-dicho via ${via.marca ? "marca" : ""}`}>
      <button type="button" onClick={via.elige} aria-pressed={via.marca} aria-label={`${enTuTexto(o)}. ${via.marca ? "Es la elegida" : "Elegir esta vía"}`} title={via.marca ? enTuTexto(o) : "Elegir esta vía"}><b>{enTuTexto(o)}</b>
        {(via.funny || via.marca) && <small className="pz-fun">{via.funny ? <><Ic d={P.star} size={12} />{via.seguro ? "Funny cree que es esta" : "Funny duda, pero cree que es esta"}</> : "La eliges tú"}</small>}</button>
      <div className="pz-via">
        <span />
        <button type="button" className="pz-lapiz" onClick={edita} aria-label={`Cambiar el texto de «${enTuTexto(o)}»`} title="Cambiar el texto"><Ic d={P.edit} size={13} sw={2.2} /></button>
        <button type="button" className="pz-inicia" disabled={via.ocupado} onClick={via.inicia} title={via.quien ? `Con ${via.quien}` : "Sale ya el mensaje de esta vía y empieza su flujo"}>{via.yendo ? "Enviando…" : <><Ic d={P.play} size={12} sw={2.2} />Iniciar esta vía{via.quien ? ` (${via.quien})` : ""}</>}</button>
      </div>
    </div>
  );
  return (
    <div className={`pz-dicho ${l?.k || (ve ? "ok" : "")}`}>
      <button type="button" onClick={edita} aria-label={`${enTuTexto(o)}. Cambiar`} title={enTuTexto(o)}><b>{enTuTexto(o)}</b></button>
      <div role="status">{l?.k === "lee" ? <><i className="pz-gira" />Funny lo está leyendo…</>
        : l ? <><i className="pz-ojo">{l.k === "duda" ? "?" : "!"}</i><span title={l.t}>{l.t}</span>{l.k === "mal" && <button type="button" onClick={otra}>Reintentar</button>}</>
        : ve ? <><i className="pz-tick"><Ic d={P.ok} size={11} sw={3.4} /></i><span title={`Funny lo ha entendido: ${ve}`}><b>Entendido.</b> {ve}</span></> : null}</div>
    </div>
  );
}
function Escribe({ t, nuevo, cambia: c, acaba, quita: q }: { t: string; nuevo: boolean; cambia: (t: string) => void; acaba: (vale: boolean) => void; quita: () => void }) {
  const r = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => { const e = r.current!; e.focus({ preventScroll: true }); e.setSelectionRange(e.value.length, e.value.length); }, []);
  useLayoutEffect(() => { const e = r.current!; e.style.height = "auto"; e.style.height = `${e.scrollHeight}px`; }, [t]);
  return (
    <div className="pz-dicho ed">
      <textarea ref={r} rows={1} maxLength={200} value={t} aria-label="Escribe qué pasa" placeholder="Si dice que… o si no contesta…" enterKeyHint="done" onChange={(e) => c(e.target.value.replace(/\n/g, " "))} onBlur={() => acaba(true)} onKeyDown={(e) => { e.stopPropagation(); if (e.nativeEvent.isComposing) return; if (e.key === "Enter") { e.preventDefault(); acaba(true); } if (e.key === "Escape") acaba(false); }} />
      <div><span>{t.trim() ? "Pulsa Enter y Funny lo lee" : "Con tus palabras"}</span>{!nuevo && <button type="button" className="mal" onPointerDown={(e) => e.preventDefault()} onMouseDown={(e) => e.preventDefault()} onClick={q}>Quitar</button>}</div>
    </div>
  );
}

/** Una ventanita encima de la pizarra, junto a lo que se ha tocado y sin salirse. */
function Flota({ s, hoja, t, ancho: w = 300, cierra, children, foco = "button" }: { s: Sitio; hoja: HTMLElement; t: string; ancho?: number; cierra: () => void; children: ReactNode; foco?: string }) {
  const r = useRef<HTMLDivElement>(null), [{ x, y }, setP] = useState({ x: 0, y: s.y });
  useLayoutEffect(() => {
    const h = r.current!.offsetHeight, W = hoja.clientWidth, cabe = s.y + h + 10 <= hoja.clientHeight, izq = s.x - w - 130 * s.z;
    // Si no cabe debajo, se pone al lado: así no tapa la caja de la que sale.
    setP({ x: Math.max(10, Math.min(cabe ? s.x - w / 2 : izq >= 10 ? izq : s.x + 130 * s.z, W - w - 10)), y: Math.max(10, Math.min(s.y, hoja.clientHeight - h - 10)) }); r.current!.querySelector<HTMLElement>(foco)?.focus({ preventScroll: true });
  }, [s, hoja, w, foco]);
  return <><div className="pz-velo" onPointerDown={(e) => { e.stopPropagation(); cierra(); }} /><div ref={r} className="pz-menu" role="dialog" aria-label={t} style={{ left: x, top: y, width: w }}><b>{t}</b>{children}</div></>;
}

const Cuatro = ({ mete, apagado }: { mete: (t: TipoCaja) => void; apagado?: boolean }) => <div className="pz-4">{(["msg", "pdf", "meet", "call"] as const).map((t) => <button key={t} type="button" disabled={apagado} className={`t-${t}`} onClick={() => mete(t)}><span className="pz-ic"><Ic d={VE[t].i} size={18} sw={2} /></span><strong>{VE[t].t}</strong><small>{VE[t].s}</small></button>)}</div>;
const Finales = ({ mete, une, hayOtros, apagado }: { mete: (t: TipoCaja) => void; une?: () => void; hayOtros: boolean; apagado?: boolean }) => (
  <div className="pz-l">
    <button type="button" disabled={apagado} className="t-cliente" onClick={() => mete("cliente")}><span className="pz-ic"><Ic d={P.ok} size={15} sw={2.4} /></span>Ya es cliente</button>
    <button type="button" disabled={apagado} className="t-fin" onClick={() => mete("fin")}><span className="pz-ic"><Ic d={P.fin} size={14} sw={2.4} /></span>Se acaba aquí</button>
    {une && <button type="button" className="t-une" onClick={une}><span className="pz-ic"><Ic d={P.une} size={15} sw={2} /></span>Unir con otra caja</button>}
    {hayOtros && <button type="button" disabled={apagado} className="t-otro" onClick={() => mete("otro")}><span className="pz-ic"><Ic d={P.salta} size={15} sw={2} /></span>Pasar a otro esquema</button>}
  </div>
);

function Elige({ menu, hoja, enMedio, hayOtros, puedeUnirse, mete, une: u, cierra, opcion }: { menu: Menu; hoja: HTMLElement; enMedio: boolean; hayOtros: boolean; puedeUnirse: boolean; mete: (t: TipoCaja) => void; une: () => void; cierra: () => void; opcion?: Opcion }) {
  return (
    <Flota s={menu} hoja={hoja} cierra={cierra} t={enMedio ? "¿Qué pones en medio?" : !opcion ? "¿Con qué empiezas?" : `${enTuTexto(opcion) || rotulo(opcion)}…`}>
      <Cuatro mete={mete} />{!enMedio && opcion && <Finales mete={mete} une={puedeUnirse ? u : undefined} hayOtros={hayOtros} />}
    </Flota>
  );
}

/** Los días de una flecha. */
function Dias({ s, hoja, f, c, pon: p, cierra }: { s: Sitio; hoja: HTMLElement; f: Flujo; c: Caja; pon: (x: Partial<Caja>) => void; cierra: () => void }) {
  return <Flota s={s} hoja={hoja} cierra={cierra} ancho={268} t="¿Cuántos días espera?"><Espera f={f} c={c} pon={p} /></Flota>;
}
function Espera({ f, c, pon: p }: { f: Flujo; c: Caja; pon: (x: Partial<Caja>) => void }) {
  const min = minEspera(f, c.id), va = (n: number) => p({ espera: Math.max(min, Math.min(MAX_ESPERA, Math.round(n) || 0)), fecha: false });
  return (
    <div className="pz-cam">
      <div className={`pz-esp ${c.fecha ? "no" : ""}`}><button type="button" aria-label="Un día menos" disabled={!!c.fecha || c.espera <= min} onClick={() => va(c.espera - 1)}><Ic d={P.menos} size={16} sw={2.2} /></button>
        <label><input type="number" inputMode="numeric" aria-label="Días" min={min} max={MAX_ESPERA} value={c.fecha ? "" : c.espera} disabled={!!c.fecha} onFocus={(e) => e.target.select()} onChange={(e) => va(Number(e.target.value))} />{c.espera === 1 ? "día" : "días"}</label>
        <button type="button" aria-label="Un día más" disabled={!!c.fecha || c.espera >= MAX_ESPERA} onClick={() => va(c.espera + 1)}><Ic d={P.mas} size={16} sw={2.2} /></button></div>
      <div className="pz-ch">{(min ? [1, 2, 3, 7] : [0, 1, 3, 7]).map((n) => <button key={n} type="button" className={`pz-r ${!c.fecha && c.espera === n ? "on" : ""}`} aria-pressed={!c.fecha && c.espera === n} onClick={() => va(n)}>{n ? `${n} ${n === 1 ? "día" : "días"}` : "Enseguida"}</button>)}</div>
      {sigue(c.tipo) && puedeFecha(f, c.id) && <label className="pz-chk"><input type="checkbox" checked={!!c.fecha} onChange={(e) => p({ fecha: e.target.checked })} />El día que él te pida</label>}
    </div>
  );
}

export const Panel = ({ titulo: t, sub, icono, tipo, cierra, children }: { titulo: string; sub?: string; icono: ReactNode; tipo: string; cierra: () => void; children: ReactNode }) => (
  <aside className={`pz-panel t-${tipo}`} aria-label={t}><header>{icono}<span className="es-dos"><b>{t}</b>{sub && <span>{sub}</span>}</span><button type="button" className="pz-x" onClick={cierra} aria-label="Cerrar"><Ic d={P.x} size={17} sw={2} /></button></header><div className="pz-cu">{children}</div></aside>
);
const DATOS = ["Nombre", "Empresa", "Mi nombre", "Enlace de reunión"];

function PanelCaja({ f, c, esquemas, pide, subePdf, cierra, une: u }: { f: Flujo; c: Caja; esquemas: { id: string; nombre: string }[]; pide: (f: Flujo, junto?: string) => void; subePdf: (f: File) => Promise<{ ruta: string; nombre: string; bytes: number }>; cierra: () => void; une: () => void }) {
  const ta = useRef<HTMLTextAreaElement>(null), fi = useRef<HTMLInputElement>(null), [subiendo, setSubiendo] = useState(false), pon1 = (x: Partial<Caja>, junto = "") => pide(cambia(f, c.id, x), junto);
  const dato = (k: string) => { const t = ta.current!, a = t.selectionStart ?? c.texto.length, b = t.selectionEnd ?? a, s = `{${k}}`; pon1({ texto: c.texto.slice(0, a) + s + c.texto.slice(b) }); window.setTimeout(() => { t.focus(); t.setSelectionRange(a + s.length, a + s.length); }, 0); };
  const env = sigue(c.tipo);
  return (
    <Panel titulo={titulo(f, c)} tipo={c.tipo} cierra={cierra} icono={<span className="pz-ic"><Ic d={VE[c.tipo].i} size={18} sw={2} /></span>}>
      {conDias(f, c) && <div className="pz-cam"><label>¿Cuántos días espera?</label><Espera f={f} c={c} pon={(x) => pon1(x, `d${c.id}`)} /></div>}
      {env && c.tipo !== "call" && <div className="pz-cam"><label htmlFor={`pz-${c.id}`}>Mensaje</label>
        <textarea id={`pz-${c.id}`} ref={ta} className="li-ta" value={c.texto} maxLength={6000} onChange={(e) => pon1({ texto: e.target.value }, `t${c.id}`)} />
        <div className="pz-ch">{DATOS.map((k) => <button key={k} type="button" className="li-var" onClick={() => dato(k)}>{k}</button>)}</div></div>}
      {c.tipo === "pdf" && <div className="pz-cam"><label>PDF</label>
        {c.pdf?.quien !== "persona" && <button type="button" className={c.pdf?.ruta ? "fl-drop" : "fl-up"} style={{ width: "100%" }} disabled={subiendo} onClick={() => fi.current?.click()}>{c.pdf?.ruta ? <><span className="fl-pdf">PDF</span><span><b>{c.pdf.nombre}</b><br />Cambiar</span></> : <><Ic d={P.subir} size={17} sw={2} />{subiendo ? "Subiendo…" : "Subir el PDF"}</>}</button>}
        <label className="pz-chk"><input type="checkbox" checked={c.pdf?.quien === "persona"} onChange={(e) => pon1({ pdf: { quien: e.target.checked ? "persona" : "todos" } })} />Uno distinto para cada cliente</label>
        <input ref={fi} type="file" accept="application/pdf,.pdf" hidden onChange={(e) => { const a = e.target.files?.[0]; e.target.value = ""; if (!a) return; setSubiendo(true); void subePdf(a).then((p) => pon1({ pdf: { quien: "todos", ...p } })).finally(() => setSubiendo(false)); }} /></div>}
      {c.tipo === "call" && <p className="pz-p">Ese día te aviso. Cuando le hayas llamado, dices qué te ha dicho y el esquema sigue.</p>}
      {c.tipo === "otro" && <div className="pz-cam"><label>¿A cuál pasa?</label>{esquemas.map((e) => <button key={e.id} type="button" className={`pz-op ${c.esquema === e.id ? "on" : ""}`} aria-pressed={c.esquema === e.id} onClick={() => pon1({ esquema: e.id })}><span>{e.nombre}</span>{c.esquema === e.id && <Ic d={P.ok} size={16} sw={2.4} />}</button>)}</div>}
      <div className="pz-cam"><label>Aquí se hace esto</label><div className="pz-ch">{(Object.keys(VE) as TipoCaja[]).filter((t) => t === c.tipo || (puedeSer(f, c.id, t) && (t !== "otro" || esquemas.length))).map((t) => <button key={t} type="button" className={`pz-r ${c.tipo === t ? "on" : ""}`} aria-pressed={c.tipo === t} onClick={() => pide(cambiaTipo(f, c.id, t))}>{VE[t].t}</button>)}
        {padre(f, c.id) && !c.opciones.some((o) => o.a) && f.cajas.length > 2 && <button type="button" className="pz-r" onClick={u}>Unir con otra caja</button>}</div></div>
      <button type="button" className="pz-quita" onClick={() => { cierra(); pide(quita(f, c.id)); }}><Ic d={P.trash} size={16} sw={1.9} />Quitar esta caja</button>
    </Panel>
  );
}
