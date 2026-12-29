// Piezas de Funny Verified: el sello, los iconos y la animación de los correos cruzando el arco.
import { useId, type CSSProperties } from "react";

export const D = {
  ok: "M5 12.5l4.5 4.5L19 7.5", no: "M7 7l10 10M17 7L7 17", duda: "M9.2 9.2a2.9 2.9 0 1 1 4.2 2.6c-.9.5-1.4 1-1.4 2M12 17.2h.01",
  subir: "M12 16V4M7 9l5-5 5 5M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3", bajar: "M12 4v12M7 11l5 5 5-5M4 19h16", atras: "M15 6l-6 6 6 6", flecha: "M5 12h14M13 6l6 6-6 6",
  lista: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01", camp: "M3 11l18-8-8 18-2-8z", doc: "M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1zM14 3v5h5",
  campana: "M6 9a6 6 0 0 1 12 0c0 6 2 7 2 7H4s2-1 2-7M10 20h4", parar: "M5 5h14v14H5z", ojo: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7-10-7-10-7zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  papelera: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5", mas: "M12 5v14M5 12h14",
};
export function Ico({ d, t = 16, w = 2, className }: { d: string; t?: number | string; w?: number; className?: string }) {
  return <svg viewBox="0 0 24 24" width={t} height={t} fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className} style={{ flex: "none" }}><path d={d} /></svg>;
}

const FESTON = (() => {
  const R = 47, n = 12, a = 13.4, p = Array.from({ length: n }, (_, i) => { const g = (2 * Math.PI * i) / n - Math.PI / 2; return [50 + R * 0.9 * Math.cos(g), 50 + R * 0.9 * Math.sin(g)].map((x) => x.toFixed(1)); });
  return `M${p[0].join(" ")}${[...p.slice(1), p[0]].map((q) => `A${a} ${a} 0 0 1 ${q.join(" ")}`).join("")}Z`;
})();
/** El sello: borde ondulado con el degradado de la marca y el visto. */
export function Sello({ t, className }: { t: number; className?: string }) {
  const g = `fv${useId().replace(/:/g, "")}`;
  return (
    <svg viewBox="0 0 100 100" width={t} height={t} className={className} style={{ display: "block", flex: "none" }} aria-hidden="true">
      <defs><linearGradient id={g} x1="0" y1="1" x2="1" y2="0"><stop offset="0" stopColor="#00CFFF" /><stop offset=".38" stopColor="#1D33FD" /><stop offset=".7" stopColor="#6A1BFD" /><stop offset="1" stopColor="#D001FB" /></linearGradient></defs>
      <path d={FESTON} fill={`url(#${g})`} /><path d="M31 51.5l13 13L70 38" fill="none" stroke="#FFFFFF" strokeWidth="9.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const L: [string, 0 | 1 | 2][][] = [
  [["marta@clinicasol.es", 1], ["info@webantigua.es", 0], ["javier@tallio.com", 1], ["sara@lumbra.io", 1], ["ventas@norteobra.com", 2], ["david@bitlane.io", 1], ["pedro@gmail.con", 0], ["clara@quadrant.es", 1]],
  [["lucia@nexora.es", 1], ["hola@veranda.cat", 2], ["alvaro@kubbo.app", 1], ["test@correotemporal.xyz", 0], ["nuria@pontalba.com", 1], ["ines@faro.legal", 1], ["jose@tallercerrado.es", 0], ["pablo@mirador.io", 1]],
  [["elena@brisalab.com", 1], ["marc@nexora.es", 1], ["admin@dominiocaido.com", 0], ["rosa@casaolmo.es", 1], ["contacto@granito.pro", 2], ["hugo@velero.app", 1], ["laia@mirador.io", 1], ["a.perez@hotmail.con", 0]],
  [["irene@clinicasol.es", 1], ["luis@norteobra.com", 2], ["carla@brisalab.com", 1], ["sergio@kubbo.app", 1], ["webmaster@sinservidor.es", 0], ["teo@bitlane.io", 1], ["paula@faro.legal", 1], ["oscar@velero.app", 1]],
];
const DUR = [46, 58, 52, 64], RET = [-9, -31, -20, -44], K = ["no", "ok", "du"], IC = [D.no, D.ok, D.duda];
function Tira({ l, ver, n }: { l: (typeof L)[number]; ver: boolean; n: number }) {
  return (
    <div className={`fe-m ${ver ? "b" : "a"}`}><div className="fe-s" style={{ animationDuration: `${DUR[n]}s`, animationDelay: `${RET[n]}s` }}>
      {[...l, ...l].map(([e, v], i) => <span key={i} className={`fe-p ${ver ? K[v] : "an"}`}><span className="t">{e}</span><span className="c">{ver && <Ico d={IC[v]} t="100%" w={3.2} />}</span></span>)}
    </div></div>
  );
}
/** Dos copias de la misma tira a la misma velocidad, cortadas en el centro: a la izquierda sin comprobar, a la derecha ya con su veredicto. */
export function Escena({ sello, style }: { sello: number; style?: CSSProperties }) {
  return (
    <div className="fe" style={style} role="img" aria-label="Los correos de una lista pasan por Funny Verified y salen marcados como válidos, dudosos o no válidos">
      {L.map((l, n) => <div key={n} className="fe-l"><Tira l={l} ver={false} n={n} /><Tira l={l} ver n={n} /></div>)}
      <div className="fe-arco"><i className="fe-luz" /><Sello t={sello} className="fe-sel" /></div>
    </div>
  );
}
