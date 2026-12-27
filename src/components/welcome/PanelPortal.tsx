import type { ReactNode } from "react";
import { FunnyMark } from "@/components/brand/FunnyMark";
import { GmailLogo, OutlookLogo } from "@/components/brand/MailLogos";
import { SourceMark } from "@/components/welcome/BrandMarks";
import { GOALS } from "@/lib/first-run";

/* El panel de color de la bienvenida: enseña lo que se va contestando. Es decorado (aria-hidden): todo lo
   que dice está también en la columna de la izquierda. Los nombres y el correo son inventados. */

export type PasoBienvenida = "source" | "intro" | "website" | "goals" | "portal";

export function Tic({ size }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="#FFFFFF" strokeWidth={3.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M5 12.5 9.5 17 19 7.5" />
    </svg>
  );
}

/* Cada objetivo con su color del degradado de la marca y su icono. */
const OBJETIVO: Record<string, { color: string; dibujo: ReactNode }> = {
  cold_email: { color: "#0E96FE", dibujo: <path d="M21 3 10.5 13.5M21 3l-6.5 18-4-7.5L3 9.500z" /> },
  leads: { color: "#1D33FD", dibujo: <><circle cx="12" cy="12" r="9" /><circle cx="12" cy="12" r="4.5" /><path d="M12 12h.01" strokeWidth={3} /></> },
  campaigns: { color: "#4527FD", dibujo: <path d="M4 10v4.500h3.500L18 19V5.500L7.5 10zM8.5 14.500l1.5 5h2.500l-1.2-4M21 10.500v3.5" /> },
  analytics: { color: "#6A1BFD", dibujo: <path d="M5 20v-7M12 20V4M19 20v-11" strokeWidth={3} /> },
  ai_agents: { color: "#8A12FC", dibujo: <path d="M12 3l2.2 6.300L20.5 12l-6.3 2.700L12 21l-2.2-6.300L3.5 12l6.3-2.700z" /> },
  automation: { color: "#A50AFB", dibujo: <><rect x="3" y="3.5" width="7" height="7" rx="2" /><rect x="14" y="13.5" width="7" height="7" rx="2" /><path d="M6.5 10.500V14a3 3 0 0 0 3 3H14" /></> },
  unibox: { color: "#BE04FA", dibujo: <path d="M3 13l3-8h12l3 8v6H3zM3 13h5.500l1.5 3h4l1.5-3H21" /> },
};

/** La baldosa de un objetivo; apagada, en gris. */
export function IconoObjetivo({ id, className, apagado }: { id: string; className: string; apagado?: boolean }) {
  const o = OBJETIVO[id];
  return (
    <span className={className} style={{ background: apagado ? "#EDEDF4" : o.color }}>
      <svg viewBox="0 0 24 24" fill="none" stroke={apagado ? "#77778A" : "#FFFFFF"} strokeWidth={2.1} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{o.dibujo}</svg>
    </span>
  );
}

function Canal({ source }: { source: string | null }) {
  return (
    <div className="bv-st f1">
      <svg className="bv-dash" viewBox="0 0 480 560" fill="none"><path d="M118 150C250 150 340 230 340 390" stroke="#FFFFFF" strokeWidth={7} strokeLinecap="round" /></svg>
      {source
        ? <div key={source} className="bv-you bv-sh bv-pop"><span className="bv-m"><SourceMark id={source} /></span></div>
        : <div className="bv-you bv-q" />}
      <div className="bv-fun bv-sh"><FunnyMark size={142} /></div>
    </div>
  );
}

const Buzon = ({ n, children }: { n: number; children: ReactNode }) => (
  <div className={`bv-row bv-sh bv-up${n}`}>{children}<span className="bv-ok"><Tic /></span></div>
);
const Respuesta = ({ n, foto, nombre, tag, fondo, color }: { n: number; foto: string; nombre: string; tag: string; fondo: string; color: string }) => (
  <div className={`bv-row bv-sh bv-up${n}`}>
    <img src={`/brand/personas/${foto}.webp`} alt="" /><b>{nombre}</b>
    <span className="bv-tag" style={{ background: fondo, color }}>{tag}</span>
  </div>
);

function Ventaja({ i }: { i: number }) {
  return (
    <div className="bv-st f2">
      {i === 0 && (
        <div className="bv-pasos">
          <Buzon n={1}><GmailLogo /><b>Gmail</b></Buzon>
          <Buzon n={2}><OutlookLogo /><b>Outlook</b></Buzon>
          <Buzon n={3}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.1} strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="5" width="18" height="14" rx="3" /><path d="M3.5 7.5 12 13.5l8.5-6" /></svg>
            <b>Cualquier SMTP</b>
          </Buzon>
        </div>
      )}
      {i === 1 && (
        <div className="bv-carta bv-sh bv-up1">
          <FunnyMark size={44} />
          <span className="bv-ln" style={{ animationDelay: ".35s" }}>Hola <span className="bv-var">Marta</span>,</span>
          <span className="bv-ln" style={{ animationDelay: ".9s", marginTop: 14 }}>he visto que abrís</span>
          <span className="bv-ln" style={{ animationDelay: "1.5s", marginTop: 6 }}><span className="bv-var">clínica en Valencia</span>.</span>
          <span className="bv-ln" style={{ animationDelay: "2.1s", marginTop: 14 }}>¿Lo vemos el jueves?</span>
        </div>
      )}
      {i === 2 && (
        <div className="bv-pasos w">
          <Respuesta n={1} foto="marta" nombre="Marta" tag="Interesada" fondo="#DDF6E6" color="#0B6B33" />
          <Respuesta n={2} foto="pablo" nombre="Pablo" tag="Más adelante" fondo="#FFEFD0" color="#8A4B00" />
          <Respuesta n={3} foto="lucia" nombre="Lucía" tag="No interesada" fondo="#ECECF3" color="#4E4E60" />
        </div>
      )}
    </div>
  );
}

/** El menú del portal: lo elegido sube arriba y, al construirse, se va marcando de arriba abajo. */
function Menu({ empresa, goals, hechos }: { empresa: string; goals: string[]; hechos: number | null }) {
  const orden = [...goals, ...GOALS.map((g) => g.id).filter((id) => !goals.includes(id))];
  return (
    <div className="bv-st">
      <div className="bv-menu bv-sh bv-up1">
        <div className="bv-ws"><span className="bv-av">{empresa[0]}</span><b>{empresa}</b></div>
        <div className="relative h-[388px]">
          {GOALS.map((g) => {
            const p = orden.indexOf(g.id);
            const ok = hechos !== null && hechos > p;
            const on = hechos === null ? goals.includes(g.id) : ok;
            return (
              <div key={g.id} className={on ? "bv-mi on" : "bv-mi"} style={{ transform: `translateY(${p * 56}px)` }}>
                <IconoObjetivo id={g.id} className="bv-mic" apagado={!on} />
                {g.label}
                {ok && <span className="bv-ok"><Tic /></span>}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

interface Props {
  paso: PasoBienvenida;
  source: string | null;
  ventaja: number;
  /** Nombre y dominio sacados de la web que escribe; vacíos mientras no hay nada. */
  empresa: string;
  dominio: string;
  goals: string[];
  /** Pasos hechos de «Preparando tu portal». */
  hechos: number;
}

export function PanelPortal({ paso, source, ventaja, empresa, dominio, goals, hechos }: Props) {
  const nombre = empresa || "Tu empresa";
  return (
    <aside className={`bv-r${paso === "goals" ? " none" : paso === "portal" ? " big" : ""}`} aria-hidden="true">
      <FunnyMark mono="#FFFFFF" size={820} className="bv-wm" />
      {paso === "source" && <Canal source={source} />}
      {paso === "intro" && <Ventaja i={ventaja} />}
      {paso === "website" && (
        <div className="bv-st f3">
          <div className="bv-big bv-sh bv-up1">
            <span className="bv-av">{nombre[0]}</span>
            <div className="bv-emp">{nombre}</div>
            <div className="bv-dom">{dominio || "tuempresa.com"}</div>
          </div>
        </div>
      )}
      {(paso === "goals" || paso === "portal") && <Menu empresa={nombre} goals={goals} hechos={paso === "portal" ? hechos : null} />}
    </aside>
  );
}
