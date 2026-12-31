import { useState, type CSSProperties, type ReactNode } from "react";
import "./seguimiento.css";

/* Piezas comunes del diseño de Seguimiento (18-12-2026): iconos con los trazos exactos del export,
   avatares con iniciales y la cabecera «hero» con su maqueta animada de cada pestaña. */

export const D = {
  cal: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M12 13v3l2 1",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-3.5-3.5",
  chat: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z",
  x: "M6 6l12 12M18 6L6 18",
  send: "M4 12l16-8-6 16-3-7z",
  sync: "M20 11a8 8 0 0 0-14.9-3M4 5v4h4M4 13a8 8 0 0 0 14.9 3M20 19v-4h-4",
  prev: "M15 18l-6-6 6-6",
  next: "M9 6l6 6-6 6",
  move: "M5 9l-3 3 3 3M9 5l3-3 3 3M15 19l-3 3-3-3M19 9l3 3-3 3M2 12h20M12 2v20",
  spark: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z",
  mail: "M3 6h18v12H3zM3 7l9 6 9-6",
  video: "M3 7h12v10H3zM15 10l6-3v10l-6-3",
  clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2",
  check: "M5 12l5 5L20 7",
  checkCircle: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8 12l3 3 5-6",
  calX: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M10 13l4 4M14 13l-4 4",
  help: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6M12 17h.01",
  eyeOff: "M3 3l18 18M10.6 6.1A10 10 0 0 1 12 6c6.5 0 10 6 10 6a17 17 0 0 1-3.2 3.9M6.6 6.6C3.9 8.3 2 12 2 12s3.5 6 10 6a9.6 9.6 0 0 0 4.4-1M9.9 9.9a3 3 0 0 0 4.2 4.2",
  eye: "M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  down: "M6 9l6 6 6-6",
  flow: "M4 4h6v6H4zM14 14h6v6h-6zM7 10v4a3 3 0 0 0 3 3h4",
  funnel: "M3 4h18l-7 9v6l-4 2v-8z",
  sliders: "M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M14 4v4M8 10v4M16 16v4",
  arrowDown: "M12 5v14M6 13l6 6 6-6",
  arrowRight: "M5 12h14M13 6l6 6-6 6",
  userX: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM17 8l5 5M22 8l-5 5",
  edit: "M4 20h4L19 9l-4-4L4 16zM14 6l4 4",
  up: "M18 15l-6-6-6 6",
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
  plus: "M12 5v14M5 12h14",
  undo: "M9 14L4 9l5-5M4 9h11a5 5 0 0 1 0 10h-3",
  alert: "M12 3l10 18H2zM12 10v4M12 17h.01",
  ext: "M14 4h6v6M20 4l-9 9M18 14v6H4V6h6",
  list: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01",
};

export function Ic({ d, size = 16, sw = 1.9, style, className }: { d: string; size?: number; sw?: number; style?: CSSProperties; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: "none", ...style }} className={className}>
      <path d={d} />
    </svg>
  );
}

/** Iniciales de un nombre o, si no hay, de la parte de antes de la @. */
export function initialsOf(name?: string | null, email?: string | null) {
  const n = (name || (email || "").split("@")[0] || "?").replace(/[^\p{L}\s.]/gu, " ").trim().split(/[\s.]+/).filter(Boolean);
  return ((n[0]?.[0] || "?") + (n[1]?.[0] || "")).toUpperCase();
}

/** Colores de las bolitas del diseño (embudo y avatares sin foto). Siempre el mismo para la misma persona. */
const COLS = ["#22C55E", "#E11D48", "#DC2626", "#06B6D4", "#14B8A6", "#7C3AED", "#9333EA", "#0EA5E9", "#16A34A", "#2DD4BF", "#CA8A04", "#4F46E5", "#3B82F6", "#C026D3", "#6366F1", "#2563EB", "#4338CA", "#DB2777"];
export const colorOf = (key: string) => COLS[[...(key || "?")].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % COLS.length];

/** Avatar redondo con iniciales (degradado violeta del diseño, o color propio). */
export function Av({ name, email, size = 36, color, style }: { name?: string | null; email?: string | null; size?: number; color?: string; style?: CSSProperties }) {
  return (
    <span className="seg-av" aria-hidden="true" style={{ width: size, height: size, fontSize: Math.max(7, Math.round(size * 0.34)), ...(color ? { background: color } : null), ...style }}>
      {initialsOf(name, email)}
    </span>
  );
}

const PH = { alvaro: "/brand/personas/alvaro.webp", sara: "/brand/personas/sara.webp", javier: "/brand/seguimiento/javier.webp" };
const Ph = ({ src, size = 22 }: { src: string; size?: number }) => <img src={src} alt="" style={{ width: size, height: size, borderRadius: "50%", objectFit: "cover", flex: "none" }} />;

function MockShell({ children }: { children: ReactNode }) {
  return (
    <div className="seg-hx-r seg-hide-m" aria-hidden="true">
      <div className="seg-hx-frame">
        <div className="seg-hx-app">
          <div className="seg-hx-rail">
            <span style={{ width: 22, height: 22, borderRadius: 7, background: "linear-gradient(135deg,var(--dk-b-1d33fd),var(--dk-b-6a1bfd))", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <img src="/brand/funny-icono-app.webp" alt="" style={{ width: 16, height: 16, borderRadius: 4 }} />
            </span>
            {[D.spark, D.search, D.send, D.cal, D.mail, D.chat].map((d) => <Ic key={d} d={d} size={13} />)}
          </div>
          <div className="seg-hx-bg">
            <i style={{ top: 28 }} /><i style={{ top: 140, right: 90 }} /><i style={{ top: 168 }} /><i style={{ top: 196, right: 90 }} /><i style={{ top: 222 }} />
          </div>
          <div className="seg-hx-pop">{children}</div>
        </div>
      </div>
    </div>
  );
}

const MOCKS: Record<"fu" | "mt" | "fn", ReactNode> = {
  fu: (
    <>
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "2px 4px 8px", borderBottom: "1px solid var(--dk-l-f0f0f5)" }}>
        <Ph src={PH.alvaro} size={24} />
        <span style={{ flex: 1, minWidth: 0 }}><b style={{ display: "block", fontSize: 12.5 }}>Álvaro Méndez</b><span style={{ fontSize: 10.5, color: "var(--dk-f-8a8a96)" }}>Follow-up · lun 22 dic, 10:00</span></span>
        <span className="seg-hx-pill">
          <span style={{ background: "var(--dk-b-f1eeff)", color: "var(--dk-f-6a1bfd)", animationName: "segHxA" }}>Programado</span>
          <span style={{ background: "var(--dk-b-f1f1f5)", color: "var(--dk-f-3f3f46)", animationName: "segHxB" }}>Enviado ✓</span>
          <span style={{ background: "var(--dk-b-e7f6ee)", color: "var(--dk-f-0c7a4b)", animationName: "segHxC" }}>Respondió</span>
        </span>
      </div>
      <div style={{ padding: "9px 4px 2px", fontSize: 11.5, lineHeight: 1.55, color: "var(--dk-f-3f3f46)" }}>
        <span className="seg-hx-type">¡Hola Álvaro! Me dijiste de retomarlo después</span>
        <span className="seg-hx-type" style={{ animationDelay: ".9s" }}>de fiestas. ¿Te va bien el jueves a las 11?</span>
      </div>
      <div className="seg-hx-in" style={{ display: "flex", alignItems: "center", gap: 7, marginTop: 8, background: "var(--dk-b-f5f6ff)", borderRadius: 10, padding: "7px 8px" }}>
        <Ph src={PH.alvaro} size={18} /><span style={{ fontSize: 11 }}>«¡Perfecto, el jueves!»</span><span style={{ marginLeft: "auto", fontSize: 10, fontWeight: 800, color: "var(--dk-f-16a34a)" }}>Reunión</span>
      </div>
    </>
  ),
  mt: (
    <>
      <div style={{ display: "flex", alignItems: "center", gap: 6, border: "1px solid var(--dk-l-e8e8ef)", borderRadius: 9, padding: "6px 8px", color: "var(--dk-f-9a9aa6)", fontSize: 11.5 }}><Ic d={D.search} size={12} />Buscar invitado</div>
      <div className="seg-hx-row" style={{ background: "var(--dk-b-eef3ff)", marginTop: 6 }}>
        <Ph src={PH.alvaro} /><span style={{ flex: 1, minWidth: 0 }}><b style={{ display: "block", fontSize: 11.5 }}>alvaro@kubbo.io</b><span style={{ fontSize: 10, color: "var(--dk-f-8a8a96)" }}>Lun 21 · 10:00</span></span>
        <span className="seg-hx-pill"><span style={{ background: "var(--dk-b-e7f6ee)", color: "var(--dk-f-0c7a4b)" }}>Aceptada</span></span>
      </div>
      <div className="seg-hx-row">
        <Ph src={PH.sara} /><span style={{ flex: 1, minWidth: 0 }}><b style={{ display: "block", fontSize: 11.5 }}>sara@lumbra.app</b><span style={{ fontSize: 10, color: "var(--dk-f-8a8a96)" }}>Mar 22 · 12:30</span></span>
        <span className="seg-hx-pill"><span style={{ background: "var(--dk-b-fff4e5)", color: "var(--dk-f-b45309)", animationName: "segHxA2" }}>Sin aceptar</span><span style={{ background: "var(--dk-b-e7f6ee)", color: "var(--dk-f-0c7a4b)", animationName: "segHxB2" }}>Aceptada</span></span>
      </div>
      <div className="seg-hx-row">
        <Ph src={PH.javier} /><span style={{ flex: 1, minWidth: 0 }}><b style={{ display: "block", fontSize: 11.5 }}>javier@tallio.co</b><span style={{ fontSize: 10, color: "var(--dk-f-8a8a96)" }}>Mié 23 · 16:00</span></span>
        <span className="seg-hx-pill"><span style={{ background: "var(--dk-b-fdecec)", color: "var(--dk-f-b42318)" }}>Rechazada</span></span>
      </div>
      <div className="seg-hx-in" style={{ display: "flex", alignItems: "center", gap: 6, borderTop: "1px solid var(--dk-l-f0f0f5)", marginTop: 4, padding: "8px 6px 2px", fontSize: 11, color: "var(--dk-f-6a1bfd)", fontWeight: 700 }}><Ic d={D.mail} size={12} />«Insistir» enviado solo a sara@</div>
    </>
  ),
  fn: (
    <>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "2px 4px 8px" }}><b style={{ fontSize: 12.5 }}>Embudo · diciembre</b><span style={{ fontSize: 10.5, color: "var(--dk-f-8a8a96)" }}>30 personas</span></div>
      {[["Agendada", 100, "0.0s"], ["Reunión", 67, "0.2s"], ["Show", 40, "0.4s"], ["Ganado", 14, "0.6s"]].map(([t, w, dl]) => (
        <div key={t as string} style={{ display: "flex", alignItems: "center", gap: 8, height: 31, padding: "0 4px" }}>
          <span style={{ width: 62, fontSize: 11, color: "var(--dk-f-52525b)" }}>{t}</span>
          <span style={{ flex: 1, background: "var(--dk-b-f1f1f6)", borderRadius: 99, height: 8 }}><span className="seg-hx-bar" style={{ display: "block", width: `${w}%`, animationDelay: dl as string }} /></span>
          <b style={{ width: 30, textAlign: "right", fontSize: 11 }}>{w}%</b>
        </div>
      ))}
      <span className="seg-hx-dot" style={{ left: 82, top: 36, background: "linear-gradient(135deg,var(--dk-b-fbbf24),var(--dk-b-f59e0b))" }} />
    </>
  ),
};

const HERO = {
  fu: { t: <>Cada follow-up,<br />a su hora</>, s: "Funny escribe el seguimiento, lo programa en tu calendario y lo envía solo. Tú solo lo revisas.",
    steps: [["1 · Importa", "Busca la conversación en tu bandeja."], ["2 · Programa", "Elige día o arrástralo en el calendario."], ["3 · Olvídate", "Se envía solo y te avisa si responde."]] },
  mt: { t: <>Sabes quién ha aceptado,<br />al momento</>, s: "Cada invitación con su estado. Si alguien no acepta, Funny le insiste solo hasta que diga sí o no.",
    steps: [["1 · Lee tu calendario", "Cada 5 minutos, solo reuniones con gente de fuera."], ["2 · Insiste por ti", "Con tu flujo de correos, y para cuando acepta o rechaza."], ["3 · Recuerda", "El día antes y antes de empezar, con el enlace."]] },
  fn: { t: <>Tu embudo,<br />claro de un vistazo</>, s: "De la primera reunión agendada al cliente ganado. Mira dónde se queda la gente y muévela con un clic.",
    steps: [["1 · Mira", "Cuántos pasan de cada etapa a la siguiente."], ["2 · Marca", "Si vino a la reunión o fue un no-show."], ["3 · Actúa", "Follow-up o reagendar desde aquí."]] },
};

/** Cabecera de cada pestaña: título grande, texto, «Ver cómo funciona» (pasos) y la maqueta animada. */
export function SegHero({ kind }: { kind: "fu" | "mt" | "fn" }) {
  const [on, setOn] = useState(false);
  const h = HERO[kind];
  return (
    <div className="seg-hx">
      <div className="seg-hx-l">
        <h2 className="seg-hx-t">{h.t}</h2>
        <div className="seg-hx-s">{h.s}</div>
        <button type="button" className="seg-hx-btn" onClick={() => setOn((v) => !v)} aria-expanded={on}>{on ? "Ocultar pasos" : "Ver cómo funciona"}</button>
        {on && (
          <div className="seg-hx-steps">
            {h.steps.map(([b, t]) => <div key={b} className="seg-hx-step"><b>{b}</b>{t}</div>)}
          </div>
        )}
      </div>
      <MockShell>{MOCKS[kind]}</MockShell>
    </div>
  );
}

export type SegTab = "esquemas" | "followups" | "reuniones" | "embudo";

/** Cabecera de la página: icono, título, buzón conectado, «Sincronizado hace…» y las pestañas con su cifra. */
export function SegHeader({ mailbox, host, boxes, boxId, onBox, agoMin, tab, onTab, counts, esquemas }: {
  mailbox: string; host?: string; agoMin: number | null; tab: SegTab; onTab: (t: SegTab) => void; counts: Record<Exclude<SegTab, "esquemas">, number | null> & { esquemas?: number | null };
  /** Los esquemas sólo están en algunas cuentas (31-12-2026). */
  esquemas?: boolean;
  /** Buzones del usuario: con más de uno se puede elegir desde cuál se trabaja. */
  boxes?: { id: string; email: string }[]; boxId?: string; onBox?: (id: string) => void;
}) {
  const h = (host || "").toLowerCase();
  return (
    <div className="seg-pad">
      <div className="seg-dots seg-hide-m" />
      <div style={{ display: "flex", alignItems: "flex-start", gap: 14, flexWrap: "wrap", position: "relative" }}>
        <span style={{ width: 46, height: 46, borderRadius: 14, background: "linear-gradient(135deg, var(--dk-b-1d33fd), var(--dk-b-6a1bfd))", color: "var(--dk-f-ffffff)", display: "flex", alignItems: "center", justifyContent: "center", boxShadow: "0 10px 22px var(--dk-s-1d33fd47)", flex: "none" }}><Ic d={D.cal} size={24} /></span>
        <div style={{ flex: 1, minWidth: 260 }}>
          <h1 style={{ margin: 0, fontSize: 28, fontWeight: 700, letterSpacing: "-.02em", lineHeight: 1.2 }}>Seguimiento</h1>
          <div style={{ fontSize: 15, color: "var(--dk-f-52525b)", marginTop: 3, lineHeight: 1.5, maxWidth: 720 }}>Conectado a {boxes && boxes.length > 1 && onBox ? (
            <select aria-label="Buzón" value={boxId} onChange={(e) => onBox(e.target.value)}
              style={{ font: "inherit", fontWeight: 700, color: "var(--dk-f-18181b)", background: "var(--dk-b-ffffff)", border: "1px solid var(--dk-l-e4e4e7)", borderRadius: 10, padding: "2px 8px", maxWidth: 320 }}>
              {boxes.map((b) => <option key={b.id} value={b.id}>{b.email}</option>)}
            </select>
          ) : <b style={{ color: "var(--dk-f-18181b)" }}>{mailbox}</b>}. Busca a una persona, importa la conversación y programa follow-ups en el calendario. Funny IA te propone la respuesta.</div>
        </div>
        {agoMin !== null && (
          <span className="seg-chip" style={{ background: "var(--dk-b-e7f6ee)", color: "var(--dk-f-0c7a4b)", marginTop: 6 }} title="Follow-ups y respuestas leídos de tu buzón">
            {h.includes("gmail") || h.includes("google") ? <img src="/brand/seguimiento/gmail.png" alt="" style={{ width: 14 }} /> : <Ic d={D.mail} size={13} />}
            ● Sincronizado {agoMin < 1 ? "ahora mismo" : `hace ${agoMin} min`}
          </span>
        )}
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 18, flexWrap: "wrap" }}>
        <div role="tablist" aria-label="Seguimiento" className="seg-tabs">
          {([...(esquemas ? [["esquemas", "Esquemas"] as const] : []), ["followups", "Follow-ups"], ["reuniones", "Reuniones"], ["embudo", "Embudo"]] as const).map(([k, label]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} onClick={() => onTab(k)}>
              {label}<span className="seg-tab-n" data-n={counts[k] ?? ""} aria-hidden="true" />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
