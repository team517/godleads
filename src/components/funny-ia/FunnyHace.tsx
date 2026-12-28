import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { Check, ChevronDown, Folder, Loader2, Mail, Send, ShieldCheck, Undo2, Users, X } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { CasaFunny, FunnyMini, FunnyPensando, TextoFunny } from "@/components/funny-escribe/FunnyEscribe";
import { hablarConFunny, llamarFunny, type Escena, type EstadoCambio, type EventoFunny, type RespuestaFunny } from "@/lib/funny-hace";
import type { AiCard } from "@/lib/funny-ai";
import "./funny-hace.css";

/* Funny haciendo cosas en el panel (28-12-2026):
     · useFunnyHace      habla con Funny y va recogiendo cada paso según lo hace.
     · MiniPantalla      la pantallita donde se ve: el correo escribiéndose, las cuentas recibiendo su etiqueta…
     · PermisoCard       «esto es lo que voy a hacer»: un clic y lo hace.
     · CambioCard        lo que ha quedado (comprobado) y su «Deshacer».
   La pantallita va al ritmo de los ojos, no al del servidor: cada paso se ve un momento aunque ya esté hecho, y al
   terminar se pone al día enseguida (nunca hace esperar más de 3 s). */

export interface PasoVivo { id: string; texto: string; escena: Escena; escribe: boolean; ok?: boolean; error?: string }

/** Lo que se ve cada paso como mínimo. Mirar es rápido; escribir se disfruta. */
export const tiempoDe = (p: PasoVivo) => {
  if (!p.escribe) return 650;
  if (p.escena.t === "correo") return Math.min(3600, 1300 + p.escena.cuerpo.split(/\s+/).length * 30);
  if (p.escena.t === "secuencia") return 1400 + p.escena.correos.length * 500;
  return 1900;
};
const PUESTA_AL_DIA = 3000;
const espera = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const sinMovimiento = () => typeof window === "undefined" || !!window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches;

export function useFunnyHace(onCambio?: (e: Extract<EventoFunny, { e: "hecho" }>) => void) {
  const [pasos, setPasos] = useState<PasoVivo[]>([]);
  const [va, setVa] = useState(-1);
  const [activo, setActivo] = useState(false);
  const [pensando, setPensando] = useState(true);
  const cola = useRef<PasoVivo[]>([]), sitio = useRef(-1), prisa = useRef(0), vivo = useRef(true), aviso = useRef(onCambio);
  aviso.current = onCambio;
  useEffect(() => { vivo.current = true; return () => { vivo.current = false; }; }, []);

  const hablar = useCallback(async (body: Record<string, unknown>): Promise<RespuestaFunny> => {
    cola.current = []; sitio.current = -1; prisa.current = 0;
    setPasos([]); setVa(-1); setPensando(true); setActivo(true);
    let acabo = false;
    // El proyector: pasa de paso en paso a su ritmo.
    const proyector = (async () => {
      while (vivo.current) {
        const sig = cola.current[sitio.current + 1];
        if (!sig) { if (acabo) return; await espera(60); continue; }
        sitio.current++;
        setVa(sitio.current); setPensando(false);
        const quedan = cola.current.length - sitio.current;
        const min = sinMovimiento() ? 0 : prisa.current ? Math.min(tiempoDe(sig), PUESTA_AL_DIA / Math.max(1, quedan)) : tiempoDe(sig);
        const t0 = Date.now();
        while (vivo.current && (Date.now() - t0 < (prisa.current ? Math.min(min, PUESTA_AL_DIA / Math.max(1, quedan)) : min) || (sig.ok === undefined && !acabo))) await espera(40);
        setPasos([...cola.current]);
        if (!cola.current[sitio.current + 1] && !acabo) setPensando(true);
      }
    })();
    try {
      const r = await hablarConFunny(body, (e) => {
        if (e.e === "paso") { cola.current.push({ id: e.id, texto: e.texto, escena: e.escena, escribe: e.escribe }); setPasos([...cola.current]); }
        else if (e.e === "hecho") {
          const p = cola.current.find((x) => x.id === e.id);
          if (p) { p.ok = e.ok; p.error = e.error; if (e.ok && e.texto) p.texto = e.texto; }
          setPasos([...cola.current]);
          aviso.current?.(e);
        }
      });
      acabo = true; prisa.current = Date.now();
      await proyector;
      return r;
    } finally {
      acabo = true;
      if (vivo.current) setActivo(false);
    }
  }, []);

  return { hablar, activo, pasos, va, pensando };
}

/* ── Las escenas ───────────────────────────────────────────────────────────────────────── */

const TONOS: Record<string, string> = { A: "#1D33FD", B: "#BE04FA", C: "#0E96FE", D: "#6A1BFD", E: "#00A6CC" };
const inicial = (s: string) => (s.trim()[0] || "?").toUpperCase();
const d = (i: number, base = 0.12, paso = 0.16) => ({ "--d": `${(base + i * paso).toFixed(2)}s` }) as CSSProperties;

/** Un correo que se escribe solo; si no cabe, la hoja sube a la vez que se escribe. */
function EscenaCorreo({ e }: { e: Extract<Escena, { t: "correo" }> }) {
  const ventana = useRef<HTMLDivElement>(null), hoja = useRef<HTMLDivElement>(null);
  const [conCuerpo, setConCuerpo] = useState(!e.asunto);
  useLayoutEffect(() => {
    const v = ventana.current, h = hoja.current;
    if (!conCuerpo || !v || !h || typeof h.animate !== "function" || sinMovimiento()) return;
    const sobra = h.scrollHeight - v.clientHeight;
    if (sobra <= 4) return;
    const total = Math.min(2800, Math.max(500, e.cuerpo.split(/\s+/).length * 48));
    const a = h.animate([{ transform: "none" }, { transform: "none", offset: 0.35 }, { transform: `translateY(${-sobra}px)` }], { duration: total, fill: "forwards", easing: "linear" });
    return () => a.cancel();
  }, [conCuerpo, e.cuerpo]);
  return (
    <div className="fh-correo">
      <div className="fh-correo-c"><Mail className="h-3.5 w-3.5" /><b>{e.titulo || "Mensaje"}</b>{e.espera ? <span>a los {e.espera} días</span> : null}</div>
      {e.asunto && <div className="fh-asunto"><span>Asunto</span><TextoFunny texto={e.asunto} size={16} onFin={() => setConCuerpo(true)} /></div>}
      <div className="fh-ventana" ref={ventana}>
        <div ref={hoja} className="fh-cuerpo">{conCuerpo && (e.cuerpo ? <TextoFunny texto={e.cuerpo} size={18} style={{ whiteSpace: "pre-wrap" }} /> : <span className="fh-suave">El texto se queda como está</span>)}</div>
      </div>
    </div>
  );
}

function Pintar({ e }: { e: Escena }): ReactNode {
  switch (e.t) {
    case "correo": return <EscenaCorreo e={e} />;
    case "secuencia": return (
      <div className="fh-sec">
        {e.correos.map((c, i) => (
          <div key={i} className="fh-sec-c fh-entra" style={d(i, 0.1, 0.42)}>
            <span className="fh-num">{i + 1}</span>
            <span className="fh-sec-t"><b>{c.asunto || (i ? "Mismo hilo" : "Asunto")}</b><span>{c.cuerpo}</span></span>
          </div>
        ))}
      </div>
    );
    case "versiones": return (
      <div className="fh-vers">
        {e.filas.map((f, i) => (
          <div key={f.version} className="fh-ver fh-entra" style={{ ...d(i, 0.05, 0.3), "--c": TONOS[f.version] || TONOS.A } as CSSProperties}>
            <span className="fh-ver-l">{f.version}</span>
            <span className="fh-hilo" aria-hidden="true"><i /></span>
            <span className="fh-gente">
              {f.quien.length ? f.quien.map((q, j) => <span key={q} className="fh-persona fh-salta" style={d(j, 0.55 + i * 0.3, 0.16)}><i>{inicial(q)}</i>{q}</span>) : <span className="fh-suave fh-salta" style={d(0, 0.5)}>Cualquier cuenta</span>}
            </span>
          </div>
        ))}
      </div>
    );
    case "cuentas": return (
      <div className="fh-cuentas">
        <p className="fh-pie">{e.campana ? <>Para «{e.campana}»</> : e.quienes}</p>
        {[0, 1, 2].map((i) => (
          <div key={i} className="fh-cuenta fh-entra" style={d(i, 0.05, 0.1)}>
            <span className="fh-sobre"><Mail className="h-3.5 w-3.5" /></span>
            <span className="fh-raya" style={{ width: `${[38, 46, 32][i]}%` }} />
            <span className="fh-tags">
              {e.quitar.slice(0, 1).map((t) => <span key={t} className="fh-tag fuera" style={d(i, 0.5, 0.14)}>{t}</span>)}
              {e.poner.slice(0, 2).map((t, j) => <span key={t} className="fh-tag fh-salta" style={d(i + j, 0.6, 0.18)}>{t}</span>)}
              {!e.poner.length && !e.quitar.length && <span className="fh-ok fh-salta" style={d(i, 0.6, 0.18)}><Check className="h-3 w-3" strokeWidth={3} /></span>}
            </span>
          </div>
        ))}
      </div>
    );
    case "ajustes": return (
      <div className="fh-ajustes">
        {e.campana && <p className="fh-pie">{e.campana}</p>}
        {(e.filas.length ? e.filas : [{ k: "Ajustes", v: "Actualizando" }]).map((f, i) => (
          <div key={f.k} className="fh-ajuste fh-entra" style={d(i, 0.05, 0.12)}>
            <span>{f.k}</span>
            {"on" in f && typeof f.on === "boolean" ? <span className={cn("fh-sw", f.on ? "va-on" : "va-off")} style={d(i, 0.6, 0.2)} aria-label={f.v}><i /></span> : <b className="fh-salta" style={d(i, 0.5, 0.2)}>{f.v}</b>}
          </div>
        ))}
      </div>
    );
    case "carpeta": return (
      <div className="fh-carpeta">
        <span className="fh-vuela" aria-hidden="true">{[0, 1, 2].map((i) => <i key={i} style={d(i, 0.15, 0.3)}><Send className="h-3 w-3" /></i>)}</span>
        <span className="fh-carp"><Folder className="h-9 w-9" /></span>
        <b>{e.nombre || "Carpeta"}</b>
        {e.campanas[0] && <span className="fh-suave">{e.campanas[0]}</span>}
      </div>
    );
    case "agente": return (
      <div className="fh-agente">
        <div className="fh-ag-c"><CasaFunny size={34} fase="lista" /><span><b>{e.nombre}</b>{e.objetivo && <small>{e.objetivo}</small>}</span></div>
        {e.texto && <div className="fh-ventana baja"><TextoFunny texto={e.texto.slice(0, 260)} size={18} /></div>}
      </div>
    );
    case "contacto": return (
      <div className="fh-crm">
        <div className="fh-col"><span>Antes</span></div>
        <div className="fh-col meta"><span>{e.etapa || "CRM"}</span></div>
        <div className="fh-ficha"><i>{inicial(e.quien)}</i>{e.quien}</div>
      </div>
    );
    case "leads": return (
      <div className="fh-leads">
        <div className="fh-lado"><span className="fh-lado-i"><Users className="h-[18px] w-[18px]" /></span><b>{e.de}</b></div>
        <span className="fh-pasan" aria-hidden="true">{[0, 1, 2, 3].map((i) => <i key={i} style={d(i, 0.1, 0.32)} />)}</span>
        <div className="fh-lado meta"><span className="fh-lado-i"><Send className="h-[18px] w-[18px]" /></span><b>{e.a}</b></div>
        {(e.cuantos || e.filtros.length > 0) && <div className="fh-leads-f">{e.cuantos && <b className="fh-salta" style={d(0, 0.35)}>{e.cuantos} leads</b>}{e.filtros.map((f, i) => <span key={f} className="fh-tag fh-salta" style={d(i, 0.5, 0.12)}>{f}</span>)}</div>}
      </div>
    );
    default: return (
      <div className="fh-leer" aria-hidden="true">
        {[76, 58, 68, 46].map((w, i) => <span key={i} className="fh-fila"><i /><em style={{ width: `${w}%` }} /></span>)}
        <span className="fh-lupa"><FunnyMini size={26} /></span>
      </div>
    );
  }
}

/** La escena de un paso, sin nada alrededor (tarjeta de permiso). */
export const EscenaFunny = ({ e }: { e: Escena }) => <div className="fh-escena suelta"><Pintar e={e} /></div>;

export function MiniPantalla({ pasos, va, pensando, compacta, alEmpezar }: { pasos: PasoVivo[]; va: number; pensando: boolean; compacta?: boolean; alEmpezar?: string }) {
  const ahora = va >= 0 ? pasos[va] : null;
  const hechos = pasos.slice(0, Math.max(0, va + (pensando ? 1 : 0)));
  if (!ahora) return <FunnyPensando>{alEmpezar}</FunnyPensando>;
  const titulo = pensando ? "Pensando lo siguiente…" : ahora.texto;
  return (
    <div className={cn("fh fe-luz on", compacta && "mini")} role="status" aria-live="polite" data-testid="funny-hace">
      <div className="fh-pant">
        <div className="fh-barra">
          <FunnyMini size={20} />
          <span className="fe-brillo fh-tit">{titulo}</span>
          {ahora.ok && ahora.escribe && <span key={ahora.id} className="fh-sello" style={{ "--d": `${(tiempoDe(ahora) * 0.72) / 1000}s` } as CSSProperties}><Check className="h-3.5 w-3.5" strokeWidth={3} />{ahora.escena.t === "leads" && ahora.escena.pide ? "Falta tu OK" : "Comprobado"}</span>}
        </div>
        <div className="fh-escena" key={ahora.id}><Pintar e={ahora.escena} /></div>
        {hechos.length > 0 && (
          <ul className="fh-lista">
            {hechos.slice(-4).map((p) => (
              <li key={p.id} className={cn("fh-entra", p.ok === false && "mal")}>
                <span className="fh-tick">{p.ok === false ? <X className="h-3 w-3" strokeWidth={3} /> : <Check className="h-3 w-3" strokeWidth={3} />}</span>
                <span>{p.texto}{p.ok === false && p.error ? <small>{p.error}</small> : null}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/* ── Permiso ───────────────────────────────────────────────────────────────────────────── */

type Permiso = Extract<AiCard, { type: "permiso" }>;
export type DecidePermiso = "siempre" | "una" | "no";

export function PermisoCard({ card, onDecide, busy, viejo }: { card: Permiso; onDecide: (d: DecidePermiso) => void; busy: boolean; viejo?: boolean }) {
  const [abierto, setAbierto] = useState<number | null>(null);
  if (card.estado !== "pide" || viejo) {
    return <div className="fh-nota">{card.estado === "dado" ? <><Check className="h-4 w-4" strokeWidth={2.6} />Con tu permiso</> : card.estado === "no" ? "Has dicho que no: no se ha cambiado nada" : "No se llegó a hacer"}</div>;
  }
  return (
    <div className="fh-card" data-testid="fia-permiso">
      <div className="fh-card-c">
        <span className="fh-ico"><ShieldCheck className="h-[18px] w-[18px]" /></span>
        <span><b>¿Me dejas hacerlo?</b><small>Esto es lo que voy a cambiar</small></span>
      </div>
      <ul className="fh-pasos">
        {card.pasos.map((p, i) => (
          <li key={i}>
            <button type="button" onClick={() => setAbierto((a) => (a === i ? null : i))} aria-expanded={abierto === i}>
              <span className="fh-num">{i + 1}</span><span className="t">{p.texto}</span><ChevronDown className={cn("h-4 w-4", abierto === i && "giro")} />
            </button>
            {abierto === i && <EscenaFunny e={p.escena} />}
          </li>
        ))}
      </ul>
      <div className="fh-btns">
        <button type="button" className="fh-b p" disabled={busy} onClick={() => onDecide("siempre")}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" strokeWidth={3} />}Permitir que haga cambios</button>
        <button type="button" className="fh-b" disabled={busy} onClick={() => onDecide("una")}>Solo esta vez</button>
        <button type="button" className="fh-b plano" disabled={busy} onClick={() => onDecide("no")}>Ahora no</button>
      </div>
      <p className="fh-letra">Todo se puede deshacer. Borrar, lanzar campañas, encender agentes y gastar coins te lo preguntaré siempre.</p>
    </div>
  );
}

/* ── Cambio hecho ──────────────────────────────────────────────────────────────────────── */

type Cambio = Extract<AiCard, { type: "cambio" | "pendiente" }>;
export type AccionCambio = "confirm" | "cancel" | "undo";
const ETIQUETA: Record<string, string> = { applied: "Hecho", pending: "Por confirmar", undone: "Deshecho", cancelled: "Cancelado", failed: "No se pudo" };

/** El estado real de los cambios (se guarda en el servidor: deshacerlo aquí se ve también en otra pantalla). */
export function useCambios(onHecho?: () => void) {
  const [estados, setEstados] = useState<Record<string, EstadoCambio>>({});
  const cargar = useCallback(async (msgs: { cards: AiCard[] | null }[]) => {
    const ids = msgs.flatMap((m) => (m.cards || []).filter((c): c is Cambio => c.type === "cambio" || c.type === "pendiente").map((c) => c.change_id));
    if (!ids.length) return;
    try { const r = await llamarFunny<{ changes: Record<string, string> }>({ action: "changes", ids }); setEstados((p) => ({ ...p, ...r.changes })); } catch { /* se quedan como salieron */ }
  }, []);
  const actuar = useCallback(async (id: string, a: AccionCambio) => {
    try {
      const r = await llamarFunny<{ status: string; error?: string; nota?: string | null }>({ action: `${a}_change`, change_id: id });
      setEstados((p) => ({ ...p, [id]: r.status }));
      if (r.status === "failed") toast.error(r.error || "No se pudo aplicar");
      else toast.success(r.nota || (a === "undo" ? "Deshecho: está como antes" : a === "cancel" ? "Cancelado" : "Hecho y comprobado"));
      if (a !== "cancel") onHecho?.();
    } catch (e) { toast.error((e as Error).message); }
  }, [onHecho]);
  return { estados, cargar, actuar };
}

export function CambioCard({ card, estado, onAccion, enlace = true }: { card: Cambio; estado?: EstadoCambio; onAccion: (id: string, a: AccionCambio) => Promise<void>; enlace?: boolean }) {
  const st = estado || (card.type === "pendiente" ? "pending" : "applied");
  const [ver, setVer] = useState(false);
  const [trabaja, setTrabaja] = useState(false);
  const hacer = async (a: AccionCambio) => { setTrabaja(true); try { await onAccion(card.change_id, a); } finally { setTrabaja(false); } };
  const correos = useMemo(() => card.mensajes?.map((m) => ({ t: `Mensaje ${m.posicion}`, asunto: m.asunto, cuerpo: m.cuerpo })) || (card.cuerpo !== undefined ? [{ t: `${card.letra ? `Versión ${card.letra} · ` : ""}Mensaje ${card.posicion ?? ""}`, asunto: card.asunto, cuerpo: card.cuerpo }] : []), [card]);
  return (
    <div className={cn("fh-card fh-cambio", st)} data-testid="fia-cambio" data-status={st}>
      <div className="fh-card-c">
        <span className={cn("fh-tick grande", st)}>{st === "applied" ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : st === "undone" ? <Undo2 className="h-3.5 w-3.5" /> : st === "pending" ? <ShieldCheck className="h-3.5 w-3.5" /> : <X className="h-3.5 w-3.5" strokeWidth={3} />}</span>
        <b className="t">{card.summary}</b>
        <span className={cn("fh-estado", st)}>{ETIQUETA[st] || st}</span>
      </div>
      {(card.lineas || []).length > 0 && <ul className="fh-lineas">{card.lineas!.map((l) => <li key={l}>{l}</li>)}</ul>}
      {st === "pending" && card.aviso && <p className="fh-letra">{card.aviso}</p>}
      {ver && correos.map((c) => (
        <div key={c.t} className="fh-correo quieto"><div className="fh-correo-c"><Mail className="h-3.5 w-3.5" /><b>{c.t}</b></div>{c.asunto && <div className="fh-asunto"><span>Asunto</span><div>{c.asunto}</div></div>}<div className="fh-cuerpo">{c.cuerpo}</div></div>
      ))}
      <div className="fh-btns">
        {st === "pending" && <>
          <button type="button" className="fh-b p" disabled={trabaja} onClick={() => void hacer("confirm")}>{trabaja ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" strokeWidth={3} />}Confirmar</button>
          <button type="button" className="fh-b" disabled={trabaja} onClick={() => void hacer("cancel")}>Cancelar</button>
        </>}
        {correos.length > 0 && <button type="button" className="fh-b" onClick={() => setVer((v) => !v)}>{ver ? "Ocultar el texto" : "Ver el texto"}</button>}
        {enlace && card.campaign_id && st !== "failed" && <Link to="/campaigns" state={{ abrir: card.campaign_id }} className="fh-b">Abrir campaña</Link>}
        {st === "applied" && <button type="button" className="fh-b plano" disabled={trabaja} onClick={() => void hacer("undo")}>{trabaja ? <Loader2 className="h-4 w-4 animate-spin" /> : <Undo2 className="h-4 w-4" />}Deshacer</button>}
      </div>
    </div>
  );
}
