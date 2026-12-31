import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type PointerEvent as PE, type ReactNode } from "react";
import {
  ALTO, alto, ancho, bocas, caja, cabeOtra, cambia, coloca, conDias, cuandoSale, ejemplo, enFlecha, enHueco, falta, MAX_ESPERA, minEspera, movida, NOMBRE_OPCION, ordena, OTRA, otraOpcion, pon, ponRespuesta, puedeFecha, puedeUnir, quita, quitaOpcion, rotulo, sigue, titulo, une,
  type Caja, type Flecha, type Flujo, type Hueco, type Opcion, type Punto, type TipoCaja,
} from "../../../supabase/functions/_shared/esquemas-flujo";
import { Cara, D, Ic, quien } from "./piezas";
import "./pizarra.css";

/** Un cliente encima de la pizarra. */
export interface Ficha { id: string; nombre: string; email: string; caja: string; espera: boolean }
type Sel = { k: "caja" | "gente"; id: string } | null;
interface Sitio { x: number; y: number; z: number }
interface Menu extends Sitio { en: Hueco }
/** «Si dice…»: una respuesta tuya, nueva (sin `op`) o para cambiarla. */
interface Dice extends Sitio { caja: string; op?: string }
const EJEMPLOS = ["le parece caro", "tiene que hablarlo con alguien", "quiere más información", "que le escriba más adelante"];

const P = { ...D, ok: "M5 12.500l4.500 4.500L19 7.500", fin: "M7 7h10v10H7z", salta: "M5 12h13M13 6l6 6-6 6", une: "M9 15l6-6M8 12l-2.500 2.500a4 4 0 0 0 5.700 5.700L13 18M16 12l2.500-2.500a4 4 0 0 0-5.700-5.700L11 6", mas: "M12 5v14M5 12h14", menos: "M5 12h14", todo: "M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5", atras: "M9 14l-5-5 5-5M4 9h10a6 6 0 0 1 0 12h-3", orden: "M12 4v5M5 20v-5h14v5M12 9v6" };
const VE: Record<TipoCaja, { i: string; t: string; s: string }> = {
  msg: { i: P.mail, t: "Follow-up", s: "Un mensaje" }, pdf: { i: P.pdf, t: "Enviar PDF", s: "Mensaje y archivo" }, meet: { i: P.video, t: "Reunión", s: "Con tu enlace" }, call: { i: P.phone, t: "Llamarle", s: "Te aviso y llamas" },
  cliente: { i: P.ok, t: "Ya es cliente", s: "" }, fin: { i: P.fin, t: "Se acaba", s: "" }, otro: { i: P.salta, t: "Otro esquema", s: "" },
};
const movil = () => window.matchMedia("(max-width: 760px)").matches;
const ESQUINA = { x: 0, y: 0, z: 1 };

function Dibujo({ f, cls, pinta }: { f: Flecha; cls: string; pinta?: boolean }) {
  const { p, q } = f, k = Math.max(26, Math.min(70, (q.y - p.y) / 2));
  return <g className={`pz-fl o-${f.o.tipo} ${cls}`}><path d={`M${p.x} ${p.y}C${p.x} ${p.y + k} ${q.x} ${q.y - k - 7} ${q.x} ${q.y - 7}`} />{!pinta && <path className="pz-pu" d={`M${q.x - 6} ${q.y - 9}L${q.x} ${q.y - 1}L${q.x + 6} ${q.y - 9}Z`} />}</g>;
}

/** El esquema en pequeño, para la lista. */
export function Mini({ f }: { f: Flujo }) {
  const { pos, flechas, caja: b } = useMemo(() => coloca(f), [f]), w = Math.max(700, b.x1 - b.x0 + 60), h = Math.max(400, b.y1 - b.y0);
  return (
    <svg className="pz-mini" viewBox={`${(b.x0 + b.x1 - w) / 2} ${b.y0 + 30 - (h - (b.y1 - b.y0)) / 2} ${w} ${h}`} aria-hidden="true">
      {flechas.map((x) => <Dibujo key={x.o.id} f={x} cls="" pinta />)}
      {f.cajas.map((c) => { const p = pos.get(c.id); return p && <rect key={c.id} className={`t-${c.tipo}`} x={p.x - ancho(c) / 2} y={p.y} width={ancho(c)} height={alto(c)} rx={sigue(c.tipo) ? 22 : 25} />; })}
    </svg>
  );
}

export function Pizarra({ flujo, onCambia, gente, esquemas = [], subePdf, panel, abierto = null }: {
  flujo: Flujo; onCambia: (f: Flujo) => void; gente: Ficha[]; esquemas?: { id: string; nombre: string }[]; subePdf: (f: File) => Promise<{ ruta: string; nombre: string; bytes: number }>;
  /** Lo que se abre al tocar a un cliente. `completa` lleva al dibujo: a una respuesta suya, o a escribir una nueva. */
  panel: (id: string, cierra: () => void, completa: (opcion: string | null, caja: string) => void) => ReactNode; abierto?: string | null;
}) {
  const [sel, setSel] = useState<Sel>(abierto ? { k: "gente", id: abierto } : null), [menu, setMenu] = useState<Menu | null>(null), [dias, setDias] = useState<(Sitio & { id: string }) | null>(null), [dice, setDice] = useState<Dice | null>(null), [uniendo, setUniendo] = useState<Hueco>(null), [atras, setAtras] = useState<Flujo[]>([]);
  const [v, setV] = useState(ESQUINA), [suave, setSuave] = useState(false), [arrastra, setArrastra] = useState<{ id: string; dx: number; dy: number } | null>(null), [nueva, setNueva] = useState(""), [encaja, setEncaja] = useState(0);
  const hoja = useRef<HTMLDivElement>(null), vr = useRef(v), dedos = useRef(new Map<number, Punto>()), gesto = useRef<{ t: "hoja" | "caja"; id: string; ini: Punto; v: typeof ESQUINA; dx: number; dy: number; mov: boolean; va?: { dx: number; dy: number } } | null>(null), pinza = useRef<{ d: number; v: typeof ESQUINA; c: Punto } | null>(null), tecla = useRef("");
  vr.current = v;
  const fuera = () => { setMenu(null); setDias(null); setDice(null); };

  const visto = useMemo(() => { if (!arrastra) return flujo; const c = caja(flujo, arrastra.id); return c ? cambia(flujo, c.id, { dx: arrastra.dx, dy: arrastra.dy }) : flujo; }, [flujo, arrastra]);
  const L = useMemo(() => coloca(visto), [visto]);

  const pide = useCallback((f: Flujo, junto = "") => {
    // Escribir seguido en la misma caja cuenta como un solo cambio para «Deshacer».
    if (!junto || junto !== tecla.current) setAtras((a) => [...a.slice(-39), flujo]);
    tecla.current = junto; onCambia(f);
  }, [flujo, onCambia]);
  const deshaz = () => setAtras((a) => { const f = a[a.length - 1]; if (f) { tecla.current = ""; onCambia(f); setSel(null); fuera(); } return a.slice(0, -1); });

  const vuela = (n: typeof ESQUINA) => { setSuave(true); setV(n); window.setTimeout(() => setSuave(false), 320); };
  const verTodo = useCallback((anim = true) => {
    const r = hoja.current?.getBoundingClientRect(); if (!r?.width) return;
    const b = coloca(flujo).caja, w = b.x1 - b.x0 + 60, h = b.y1 - b.y0 + 40, z = Math.max(movil() ? 0.5 : 0.4, Math.min(1, r.width / w, (r.height - 40) / h));
    // Si no cabe a lo alto, se empieza por arriba, que es donde empieza todo.
    const n = { z, x: r.width / 2 - ((w * z > r.width ? 0 : (b.x0 + b.x1) / 2)) * z, y: h * z > r.height - 40 ? 20 - b.y0 * z : (r.height - 40 - (b.y0 + b.y1) * z) / 2 };
    if (anim) vuela(n); else setV(n);
  }, [flujo]);
  useLayoutEffect(() => { verTodo(encaja > 0); const g = !encaja && gente.find((x) => x.id === abierto); if (g) enseña(flujo, g.caja); }, [encaja]); // eslint-disable-line react-hooks/exhaustive-deps
  const enseña = (f: Flujo, id: string) => {
    const r = hoja.current?.getBoundingClientRect(), p = coloca(f).pos.get(id); if (!r || !p) return;
    const m = movil(), w = m ? r.width : r.width - 372, h = m ? r.height * 0.42 : r.height, z = Math.max(vr.current.z, m ? 0.7 : 0.75), x = p.x * z + vr.current.x, y = p.y * z + vr.current.y;
    if (z === vr.current.z && x > 130 * z && x < w - 130 * z && y > 20 && y + 150 * z < h) return;
    vuela({ z, x: w / 2 - p.x * z, y: h * (m ? 0.3 : 0.42) - p.y * z });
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
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") { if (menu || dias || dice) fuera(); else if (uniendo) setUniendo(null); else setSel(null); } }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [menu, dias, dice, uniendo]);

  const dentro = (e: { clientX: number; clientY: number }) => { const r = hoja.current!.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const baja = (e: PE<HTMLDivElement>) => {
    if ((e.target as Element).closest("button, .pz-panel, .pz-menu, .pz-barra") || e.button) return;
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
  const abreDice = (id: string, e: { currentTarget: Element }, op?: string) => { fuera(); setUniendo(null); setDice({ caja: id, op, ...sitio(e) }); };
  /** Desde el panel de un cliente: se cierra y se abre la etiqueta de su caja, como si se tocara en el dibujo. */
  const completa = (op: string | null, id: string) => { setSel(null); enseña(flujo, id); window.setTimeout(() => hoja.current?.querySelector<HTMLElement>(op ? `[data-op="${op}"]` : `[data-dice="${id}"]`)?.click(), 340); };
  const mete = (t: TipoCaja) => { if (menu) puesta(pon(flujo, menu.en, t), t); };
  const puesta = (r: { f: Flujo; id: string } | null, t: TipoCaja) => {
    fuera(); if (!r) return;
    pide(r.f); setNueva(r.id); enseña(r.f, r.id);
    setSel(sigue(t) || t === "otro" ? { k: "caja", id: r.id } : null);
  };

  const cSel = sel?.k === "caja" ? caja(flujo, sel.id) : undefined, gSel = sel?.k === "gente" ? gente.find((g) => g.id === sel.id) : undefined, raiz = caja(flujo, flujo.raiz), pr = raiz && L.pos.get(raiz.id);
  const enCaja = (id: string) => gente.filter((g) => g.caja === id);
  const mundo: CSSProperties = { transform: `translate(${v.x}px,${v.y}px) scale(${v.z})` };

  return (
    <div ref={hoja} className={`pz ${uniendo ? "une" : ""} ${arrastra ? "coge" : ""}`} onPointerDown={baja} onPointerMove={mueve} onPointerUp={suelta} onPointerCancel={suelta}
      style={{ backgroundSize: `${24 * v.z}px ${24 * v.z}px`, backgroundPosition: `${v.x}px ${v.y}px` }}>
      <div className={`pz-mundo ${suave ? "suave" : ""}`} style={mundo}>
        <svg className="pz-svg" width="1" height="1" aria-hidden="true">
          {pr && <Dibujo f={{ de: "", a: raiz.id, o: { id: "", tipo: "silencio", texto: "", a: null }, p: { x: 0, y: -76 }, q: pr, m: pr }} cls="" />}
          {L.flechas.map((x) => <Dibujo key={x.o.id} f={x} cls="" />)}
        </svg>
        {raiz && <div className="pz-ini" style={{ left: 0, top: -112 }}><Ic d={P.user} size={16} sw={2} />Añades a un cliente</div>}
        {raiz && pr && <Tramo m={{ x: pr.x / 2, y: (pr.y - 84) / 2 }} c={raiz} dias={(e) => abreDias(raiz.id, e)} mas={(e) => abre(null, e)} />}
        {L.flechas.map((x) => { const c = caja(flujo, x.a)!; return <Tramo key={x.o.id} m={x.m} c={!x.otra && conDias(flujo, c) ? c : null} dias={(e) => abreDias(c.id, e)} mas={(e) => abre({ caja: x.de, opcion: x.o.id }, e)} />; })}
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
              {env && bocas(c).map((b) => (
                <button key={b.o.id} data-op={b.o.id} type="button" className={`pz-boca o-${b.o.tipo} ${b.o.a ? "ya" : ""}`} style={{ left: ancho(c) / 2 + b.x - b.w / 2, width: b.w, top: ALTO }} title={b.o.tipo === "otra" ? rotulo(b.o) : b.o.a ? undefined : `Si ${b.o.tipo === "silencio" ? "no contesta" : `dice «${rotulo(b.o)}»`}, ¿qué pasa?`}
                  aria-label={b.o.tipo === "otra" ? `Si dice: ${rotulo(b.o)}. Cambiar` : b.o.a ? `${rotulo(b.o)}: ver a dónde va` : `Añadir qué pasa si: ${rotulo(b.o)}`} onClick={(e) => (b.o.tipo === "otra" ? abreDice(c.id, e, b.o.id) : b.o.a ? toca(b.o.a) : abre({ caja: c.id, opcion: b.o.id }, e))}>
                  <span>{rotulo(b.o)}</span>{!b.o.a && <Ic d={P.mas} size={13} sw={2.6} />}
                </button>
              ))}
              {cabeOtra(c) && <button type="button" data-dice={c.id} className="pz-boca pz-dice1" style={{ left: ancho(c) / 2 + Math.max(...bocas(c).map((b) => b.x + b.w / 2)) + 6, width: OTRA, top: ALTO }} title="Escribe tú qué puede contestar" aria-label="Escribir otra respuesta: si dice…" onClick={(e) => abreDice(c.id, e)}><Ic d={P.edit} size={12} sw={2.2} /><span>Si dice…</span></button>}
            </div>
          );
        })}
        {flujo.cajas.flatMap((c) => { const p = L.pos.get(c.id), g = enCaja(c.id); return p ? g.slice(0, 4).map((x, i) => ({ x, i, p, c, n: g.length })) : []; }).map(({ x, i, p, c, n }) => (
          <button key={x.id} type="button" className={`pz-cara ${x.espera ? "esperando" : ""} ${sel?.id === x.id ? "on" : ""}`} style={{ transform: `translate(${p.x + ancho(c) / 2 - 22 - i * 27}px,${p.y - 17}px)`, zIndex: 9 - i }} aria-label={`${quien(x)}: ${x.espera ? "te espera, elige" : "ver"}`} title={quien(x)} onClick={() => { fuera(); setSel({ k: "gente", id: x.id }); enseña(flujo, x.caja); }}>
            {i === 3 && n > 4 ? <span className="es-ini" style={{ width: 34, height: 34, fontSize: 12 }}>+{n - 3}</span> : <Cara p={x} s={34} />}
          </button>
        ))}
      </div>

      {!flujo.raiz && (
        <div className="pz-vacio">
          <b>Tu esquema está en blanco</b><span>Pon el primer mensaje. Debajo de cada caja eliges qué pasa si dice que sí, si dice que no, si no contesta… o lo que tú escribas.</span>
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
      {cSel && <PanelCaja key={cSel.id} f={flujo} c={cSel} esquemas={esquemas} pide={pide} subePdf={subePdf} cierra={() => setSel(null)} abre={(o, e) => abre({ caja: cSel.id, opcion: o.id }, e)} ve={(id) => { setSel({ k: "caja", id }); enseña(flujo, id); }} />}
      {gSel && panel(gSel.id, () => setSel(null), completa)}
      {dias && caja(flujo, dias.id) && <Dias s={dias} hoja={hoja.current!} f={flujo} c={caja(flujo, dias.id)!} pon={(x) => pide(cambia(flujo, dias.id, x), `d${dias.id}`)} cierra={fuera} />}
      {dice && caja(flujo, dice.caja) && <SiDice key={dice.op || "n"} s={dice} hoja={hoja.current!} f={flujo} nombre={(h) => (h.tipo === "otro" && esquemas.find((e) => e.id === h.esquema)?.nombre) || titulo(flujo, h)} hayOtros={esquemas.length > 0}
        pon={(t, k) => puesta(ponRespuesta(flujo, dice.caja, t, k), k)} guarda={(t) => { const c = caja(flujo, dice.caja)!; if (!dice.op) { pide(otraOpcion(flujo, c.id, t)); fuera(); } else pide(cambia(flujo, c.id, { opciones: c.opciones.map((o) => (o.id === dice.op ? { ...o, texto: t } : o)) }), `o${dice.op}`); }}
        lleva={(k) => puesta(pon(flujo, { caja: dice.caja, opcion: dice.op! }, k), k)} ve={(id) => toca(id)} borra={() => { pide(quitaOpcion(flujo, dice.caja, dice.op!)); fuera(); }} une={!!dice.op && flujo.cajas.some((c) => puedeUnir(flujo, { caja: dice.caja, opcion: dice.op! }, c.id)) ? () => { setUniendo({ caja: dice.caja, opcion: dice.op! }); fuera(); setSel(null); } : undefined} cierra={fuera} />}
    </div>
  );
}

const resumen = (t: string) => t.split("\n").map((x) => x.trim()).filter((x) => x && !/^hola\b.{0,20},?$/i.test(x) && x !== "{Mi nombre}").join(" ").replace(/\{([^}]+)\}/g, "$1");
/** En cada flecha: cuántos días se espera y el «+» para poner algo en medio. */
const Tramo = ({ m, c, dias, mas }: { m: Punto; c: Caja | null; dias: (e: { currentTarget: Element }) => void; mas: (e: { currentTarget: Element }) => void }) => (
  <div className="pz-tramo" style={{ left: m.x, top: m.y }}>
    {c && <button type="button" className="pz-dias" onClick={dias} aria-label={`Esperar: ${enFlecha(c)}. Cambiar los días`} title="Cambiar los días"><Ic d={P.clock} size={13} sw={2.2} />{enFlecha(c)}</button>}
    <button type="button" className="pz-mas" onClick={mas} aria-label="Poner algo en medio" title="Poner algo en medio"><Ic d={P.mas} size={14} sw={2.6} /></button>
  </div>
);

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
    <Flota s={menu} hoja={hoja} cierra={cierra} t={enMedio ? "¿Qué pones en medio?" : !opcion ? "¿Con qué empiezas?" : opcion.tipo === "silencio" ? "Si no contesta…" : `Si dice «${rotulo(opcion)}»…`}>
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

/** «Si dice…»: lo escribes con tus palabras y eliges qué pasa. Funny lo entiende aunque él lo diga de otra forma. */
function SiDice({ s, hoja, f, nombre, hayOtros, pon: p, guarda, lleva, ve, borra, une: u, cierra }: { s: Dice; hoja: HTMLElement; f: Flujo; nombre: (c: Caja) => string; hayOtros: boolean; pon: (t: string, k: TipoCaja) => void; guarda: (t: string) => void; lleva: (k: TipoCaja) => void; ve: (id: string) => void; borra: () => void; une?: () => void; cierra: () => void }) {
  const o = caja(f, s.caja)!.opciones.find((x) => x.id === s.op), [nuevo, setNuevo] = useState(""), t = o ? o.texto : nuevo, h = caja(f, o?.a), vacio = !t.trim(), escribe = (x: string) => (o ? guarda(x) : setNuevo(x)), mete = (k: TipoCaja) => (o ? lleva(k) : p(t, k));
  return (
    <Flota s={s} hoja={hoja} cierra={cierra} ancho={316} foco="textarea" t="Si el cliente dice que…">
      <textarea className="pz-dt" rows={2} maxLength={160} aria-label="Si el cliente dice que…" placeholder="Escríbelo con tus palabras" value={t} onChange={(e) => escribe(e.target.value.replace(/\n/g, " "))} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); if (o) cierra(); else if (!vacio) guarda(t.trim()); } }} />
      {!o && vacio && <div className="pz-ch">{EJEMPLOS.map((x) => <button key={x} type="button" className="pz-r" onClick={() => { setNuevo(x); hoja.querySelector<HTMLElement>(".pz-dt")?.focus(); }}>{x}</button>)}</div>}
      <p className="pz-nota"><Ic d={P.star} size={14} />Funny lo entiende aunque él lo diga con otras palabras. Tú confirmas siempre.</p>
      {h ? <div className="pz-l"><button type="button" className={`t-${h.tipo}`} onClick={() => ve(h.id)}><span className="pz-ic"><Ic d={VE[h.tipo].i} size={15} sw={2} /></span>Va a «{nombre(h)}»</button></div> : <><b className="pz-s">¿Y entonces?</b><Cuatro mete={mete} apagado={vacio} /><Finales mete={mete} une={u} hayOtros={hayOtros} apagado={vacio} /></>}
      {o && <button type="button" className="pz-quita" onClick={borra}><Ic d={P.trash} size={16} sw={1.9} />Quitar esta respuesta</button>}
    </Flota>
  );
}

export const Panel = ({ titulo: t, sub, icono, tipo, cierra, children }: { titulo: string; sub?: string; icono: ReactNode; tipo: string; cierra: () => void; children: ReactNode }) => (
  <aside className={`pz-panel t-${tipo}`} aria-label={t}><header>{icono}<span className="es-dos"><b>{t}</b>{sub && <span>{sub}</span>}</span><button type="button" className="pz-x" onClick={cierra} aria-label="Cerrar"><Ic d={P.x} size={17} sw={2} /></button></header><div className="pz-cu">{children}</div></aside>
);
const DATOS = ["Nombre", "Empresa", "Mi nombre", "Enlace de reunión"];

function PanelCaja({ f, c, esquemas, pide, subePdf, cierra, abre, ve }: { f: Flujo; c: Caja; esquemas: { id: string; nombre: string }[]; pide: (f: Flujo, junto?: string) => void; subePdf: (f: File) => Promise<{ ruta: string; nombre: string; bytes: number }>; cierra: () => void; abre: (o: Opcion, e: { currentTarget: Element }) => void; ve: (id: string) => void }) {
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
      {env && <div className="pz-cam"><label>¿Y después?</label>
        {bocas(c).map(({ o }) => { const h = caja(f, o.a); return (
          <div key={o.id} className={`pz-des ${o.tipo}`}><span className={`pz-tag o-${o.tipo}`}>{o.tipo === "otra" ? <input aria-label="Si dice que…" value={o.texto} placeholder="Si dice que…" maxLength={160} onChange={(e) => pon1({ opciones: c.opciones.map((x) => (x.id === o.id ? { ...x, texto: e.target.value } : x)) }, `o${o.id}`)} /> : NOMBRE_OPCION[o.tipo]}</span>
            {h ? <button type="button" className="pz-va" onClick={() => ve(h.id)}><Ic d={VE[h.tipo].i} size={15} sw={2} />{h.tipo === "otro" ? esquemas.find((e) => e.id === h.esquema)?.nombre || titulo(f, h) : titulo(f, h)}</button> : <button type="button" className="pz-va nada" onClick={(e) => abre(o, e)}><Ic d={P.mas} size={14} sw={2.4} />Elegir</button>}
            {o.tipo === "otra" && <button type="button" className="pz-x" onClick={() => pide(quitaOpcion(f, c.id, o.id))} aria-label={`Quitar «${rotulo(o)}»`}><Ic d={P.x} size={14} sw={2} /></button>}</div>
        ); })}
        {cabeOtra(c) && <button type="button" className="pz-link i" onClick={() => pide(otraOpcion(f, c.id))}><Ic d={P.mas} size={14} sw={2.4} />Escribir otra respuesta</button>}</div>}
      <button type="button" className="pz-quita" onClick={() => { cierra(); pide(quita(f, c.id)); }}><Ic d={P.trash} size={16} sw={1.9} />Quitar esta caja</button>
    </Panel>
  );
}
