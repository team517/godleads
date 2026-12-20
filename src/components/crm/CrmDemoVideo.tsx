/* «Vídeo» del CRM para cuando aún está vacío (20-12-2026): una animación de 21 s con la estética de
   Funny que enseña el recorrido entero — llega un interesado desde Unibox, el ticket hace las cuentas,
   se agenda con Google Calendar, se apuntan llamadas y follow-ups y se cierra como cliente.
   Hecho con la propia interfaz (no es un mp4): nítido a cualquier tamaño, ligero, con pausa y escenas. */
import { useCallback, useEffect, useRef, useState, type CSSProperties } from "react";
import { Pause, Play } from "lucide-react";
import { FunnyMark } from "@/components/brand/FunnyMark";
import "./crm-demo.css";

export const SCENES = [
  { start: 0, end: 4200, title: "Llega un interesado", sub: "Te responde «me interesa» en Unibox y entra solo en tu CRM." },
  { start: 4200, end: 8300, title: "Tu ticket hace las cuentas", sub: "Interesados × ticket medio = lo que puedes ganar." },
  { start: 8300, end: 12600, title: "Agendas con Google Calendar", sub: "Eliges hueco y le llega la invitación al momento." },
  { start: 12600, end: 16900, title: "Llamadas, notas y follow-ups", sub: "Todo queda apuntado. Nada se te olvida." },
  { start: 16900, end: 21000, title: "Y lo cierras", sub: "Pasa a cliente y lo ves en «Ganado este mes»." },
] as const;
export const TOTAL = 21000;

const STAGES = [
  { label: "Interesado", color: "#16A34A" },
  { label: "Reunión", color: "#1D33FD" },
  { label: "Propuesta", color: "#6A1BFD" },
  { label: "Negociación", color: "#F59E0B" },
  { label: "Cliente", color: "#0C7A4B" },
];
type Card = { name: string; co: string; val: string; src?: string; ini?: string; bg?: string; chip: string; chipTone: string; next: string; when: string; tone: string };
const CAMP = "bg-[#EEF0FF] text-[#1D33FD]";
const IMP = "bg-[#F4F4F8] text-[#52525B]";
const T = { today: "bg-[#FFF4E5] text-[#B45309]", soon: "bg-[#EEF0FF] text-[#1D33FD]", later: "bg-[#F4F4F8] text-[#3F3F46]", none: "bg-[#F4F4F8] text-[#8B8B96]", vio: "bg-[#F3EEFF] text-[#6A1BFD]", won: "bg-[#E7F8EE] text-[#0C7A4B]" };
const COLS: Card[][] = [
  [
    { name: "Jorge Martín", co: "Dental Plus", val: "1.500 €", ini: "JM", bg: "#16A34A", chip: "✉ Clínicas Madrid", chipTone: CAMP, next: "Follow-up", when: "Mié 10:00", tone: T.soon },
    { name: "Laura Pérez", co: "FisioMove", val: "1.500 €", ini: "LP", bg: "#6A1BFD", chip: "✉ Fisio BCN", chipTone: CAMP, next: "Enviar caso", when: "Vie", tone: T.later },
  ],
  [{ name: "Pablo Serrano", co: "Inmo Valencia", val: "3.600 €", src: "/brand/personas/alvaro.webp", chip: "in Inmobiliarias", chipTone: "bg-[#E8F3FB] text-[#0A66C2]", next: "Demo", when: "Mañana 11:00", tone: T.soon }],
  [{ name: "Sara Gómez", co: "Legalia", val: "7.800 €", src: "/brand/personas/sara.webp", chip: "✉ Despachos", chipTone: CAMP, next: "Revisar propuesta", when: "Mar", tone: T.later }],
  [{ name: "David López", co: "GymFit", val: "5.400 €", src: "/brand/personas/david.webp", chip: "✉ Gimnasios", chipTone: CAMP, next: "Cerrar condiciones", when: "Hoy 9:30", tone: T.today }],
  [
    { name: "Elena Vidal", co: "Estudio Arq", val: "4.200 €", ini: "EV", bg: "#E11D48", chip: "↑ clientes.csv", chipTone: IMP, next: "Cliente", when: "", tone: T.won },
    { name: "Rubén Castro", co: "Autoescuela Ya", val: "4.200 €", ini: "RC", bg: "#0EA5E9", chip: "↑ clientes.csv", chipTone: IMP, next: "Cliente", when: "", tone: T.won },
  ],
];
const BASE_SUM = [3000, 3600, 7800, 5400, 8400];

/* ---------- Tiempos ---------- */
const clamp = (x: number) => Math.max(0, Math.min(1, x));
const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const ramp = (t: number, a: number, b: number) => ease(clamp((t - a) / (b - a)));
const between = (t: number, a: number, b: number) => t >= a && t < b;
const eur = (n: number) => `${String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ".")} €`;

/** Columna de la protagonista (Marta) en cada momento; -1 = aún en Unibox. */
export function heroCol(t: number): number {
  if (t < 1900) return -1;
  if (t < 11350) return 0;
  if (t < 15500) return 1;
  if (t < 16300) return 2;
  if (t < 17300) return 3;
  return 4;
}
export const sceneAt = (t: number) => Math.max(0, SCENES.findIndex((s) => t >= s.start && t < s.end));

/* Cursor: puntos (ms, x, y en cqw dentro de la ventana de la app) y clics. */
const CURSOR: [number, number, number][] = [
  [8300, 62, 30], [9300, 36.2, 18.6], [9900, 36.2, 18.6], [10600, 24, 26], [11000, 10.5, 29], [11300, 10.5, 29], [12100, 28, 22.5],
  [12400, 28, 22.5], [16000, 63.5, 22.5], [16600, 63.5, 22.5], [17300, 81.5, 29], [18200, 81.5, 29],
];
const CLICKS = [9600, 11000, 16600];
function cursorAt(t: number): { x: number; y: number; on: boolean } {
  if (t < CURSOR[0][0] || t > 18400 || between(t, 12500, 15700)) return { x: CURSOR[0][1], y: CURSOR[0][2], on: false };
  for (let i = 0; i < CURSOR.length - 1; i++) {
    const [ta, xa, ya] = CURSOR[i], [tb, xb, yb] = CURSOR[i + 1];
    if (t >= ta && t <= tb) { const k = ease(clamp((t - ta) / Math.max(1, tb - ta))); return { x: xa + (xb - xa) * k, y: ya + (yb - ya) * k, on: true }; }
  }
  const last = CURSOR[CURSOR.length - 1];
  return { x: last[1], y: last[2], on: true };
}

const reduced = () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** `at`: foto fija de ese instante (ms), sin pie ni controles; la usa la web como «captura» del CRM. */
export function CrmDemoVideo({ className = "", at, label }: { className?: string; at?: number; label?: string }) {
  const still = at != null;
  const [t, setT] = useState(() => (still ? at : reduced() ? 6900 : 0));
  const [playing, setPlaying] = useState(() => !still && !reduced());
  const [visible, setVisible] = useState(true);
  const box = useRef<HTMLDivElement>(null);

  // Solo corre mientras se ve (y la pestaña está delante: requestAnimationFrame se para solo).
  useEffect(() => {
    const el = box.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { threshold: 0.2 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (!playing || !visible) return;
    let raf = 0, last = performance.now();
    const tick = (now: number) => {
      const dt = now - last;
      if (dt >= 30) { last = now; setT((p) => (p + Math.min(dt, 120)) % TOTAL); }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, visible]);

  const toggle = useCallback(() => setPlaying((p) => !p), []);
  const jump = (i: number) => { setT(SCENES[i].start + 1); setPlaying(true); };

  const scene = sceneAt(t);
  const col = heroCol(t);
  const hero = col >= 0 ? col : 0;
  // Datos que cambian con la historia
  const interesados = 2 + (col === 0 ? 1 : 0);
  const ganado = 8400 + 1500 * ramp(t, 17600, 18600);
  const sums = BASE_SUM.map((s, i) => s + (col === i ? 1500 : 0));
  const potencial = interesados * 1500;
  const next =
    t < 10600 ? { text: "Llamar para agendar demo", when: "Hoy 17:00", tone: T.today }
    : t < 14200 ? { text: "Reunión · demo", when: "Mañana 10:00", tone: T.soon }
    : t < 17300 ? { text: "Follow-up programado", when: "Jue 10:00", tone: T.vio }
    : { text: "Cliente desde hoy", when: "", tone: T.won };
  const cur = cursorAt(t);
  const dragging = between(t, 11000, 12100) || between(t, 16600, 17300);
  const typed = "1.500".slice(0, Math.floor(ramp(t, 4700, 5500) * 5 + 0.0001));
  const count = 4500 * ramp(t, 5900, 7100);
  const heroStyle: CSSProperties = {
    left: `calc(${hero} * ((100% - 4 * var(--gap)) / 5 + var(--gap)) + .45cqw)`,
    top: `calc(var(--head) + ${COLS[hero].length} * var(--cardH))`,
  };

  return (
    <div ref={box} className={`cdv ${still ? "cdv-still" : ""} ${className}`} onClick={still ? undefined : toggle}
      {...(still ? { role: "img", "aria-label": label || `Captura del CRM de Funnyleads: ${SCENES[sceneAt(t)].title}` } : { role: "region", "aria-roledescription": "vídeo", "aria-label": label || "Así funciona el CRM de Funnyleads" })}>
      <div className="cdv-win" aria-hidden="true">
        <div className="cdv-bar">
          <i className="cdv-dot" style={{ background: "#FF5F57" }} /><i className="cdv-dot" style={{ background: "#FEBC2E" }} /><i className="cdv-dot" style={{ background: "#28C840" }} />
          <span className="cdv-brand"><FunnyMark size="1.5cqw" />Funnyleads <span>/ CRM</span></span>
          <span className="cdv-pill-top">Ticket 1.500 €</span>
        </div>
        <div className="cdv-stats">
          <div className={`cdv-stat ${between(t, 1900, 3800) || between(t, 5700, 8300) ? "on" : ""}`}><small><i style={{ background: "#16A34A" }} />Interesados</small><b>{interesados}</b><em>Potencial {eur(potencial)}</em></div>
          <div className="cdv-stat"><small><i style={{ background: "#1D33FD" }} />Reuniones</small><b>{col === 1 ? 2 : 1}</b><em>En tu Google Calendar</em></div>
          <div className="cdv-stat"><small><i style={{ background: "#6A1BFD" }} />En juego</small><b>{eur(sums.slice(0, 4).reduce((a, b) => a + b, 0))}</b><em>Previsión con tu ticket</em></div>
          <div className={`cdv-stat ${t >= 17600 ? "win" : ""}`}><small><i style={{ background: "#0C7A4B" }} />Ganado este mes</small><b className="cdv-green">{eur(ganado)}</b><em>{t >= 17600 ? "3 clientes nuevos" : "2 clientes nuevos"}</em></div>
        </div>
        <div className="cdv-board">
          {STAGES.map((s, i) => (
            <div key={s.label} className="cdv-col">
              <div className="cdv-colh"><i style={{ background: s.color }} />{s.label}<span>{COLS[i].length + (col === i ? 1 : 0)}</span><b style={{ color: s.color }}>{eur(sums[i])}</b></div>
              {COLS[i].map((c) => <MiniCard key={c.name} c={c} />)}
            </div>
          ))}
          <div className={`cdv-card cdv-hero ${col < 0 ? "hide" : ""} ${dragging ? "lift" : ""} ${col === 4 ? "won" : ""}`} style={heroStyle}>
            <div className="cdv-row">
              <img className="cdv-av" src="/brand/personas/marta.webp" alt="" />
              <div style={{ minWidth: 0 }}><div className="cdv-name">Marta Ruiz</div><div className="cdv-co">Clínica Sonrisa</div></div>
            </div>
            <div className="cdv-row" style={{ marginTop: ".35cqw" }}><span className={`cdv-chip ${CAMP}`}>✉ Clínicas Madrid</span><span className="cdv-val">1.500 €</span></div>
            <div className={`cdv-next ${next.tone}`}><span>{next.text}</span>{next.when && <b>{next.when}</b>}</div>
          </div>
          {between(t, 18050, 19300) && (
            <div className="cdv-burst" style={{ left: "calc(4 * ((100% - 4 * var(--gap)) / 5 + var(--gap)) + 8.5cqw)", top: "calc(var(--head) + 2 * var(--cardH) + 3cqw)" }}>
              {Array.from({ length: 14 }).map((_, i) => {
                const a = (i / 14) * Math.PI * 2;
                return <i key={i} style={{ background: ["#1D33FD", "#6A1BFD", "#D001FB", "#16A34A", "#F59E0B"][i % 5], ["--x" as string]: `${Math.cos(a) * 7}cqw`, ["--y" as string]: `${Math.sin(a) * 5}cqw`, ["--r" as string]: `${i * 40}deg`, animationDelay: `${(i % 3) * 40}ms` }} />;
              })}
            </div>
          )}
        </div>

        {/* 1 · Correo de Unibox */}
        <div className={`cdv-mail ${t < 300 ? "out" : t >= 1450 ? "fly" : ""}`}>
          <div className="cdv-row">
            <img className="cdv-av" src="/brand/personas/marta.webp" alt="" style={{ width: "2.3cqw", height: "2.3cqw" }} />
            <div style={{ minWidth: 0 }}><div className="cdv-name" style={{ fontSize: ".95cqw" }}>Marta Ruiz</div><div className="cdv-co">Unibox · ahora</div></div>
            <span className="cdv-tag" style={{ marginLeft: "auto", background: "#E7F8EE", color: "#067647" }}>● Interesado</span>
          </div>
          <p>«Hola, sí me interesa. Tenemos 3 clínicas y queremos más pacientes. ¿Hablamos esta semana?»</p>
        </div>

        {/* 2 · Ticket medio */}
        <div className={`cdv-pop cdv-ticket ${between(t, 4400, 8100) ? "" : "off"}`}>
          <h4>Tu ticket medio</h4>
          <div className="mut">Lo que te paga de media un cliente</div>
          <div className="cdv-input">{typed || <span style={{ color: "#C4C4CC" }}>0</span>}{t < 5700 && <i className="cdv-caret" />}<span style={{ marginLeft: "auto", color: "#A1A1AA" }}>€</span></div>
          <div className="cdv-calc">
            <div className="mut" style={{ fontWeight: 700 }}>Si cierras a tus interesados</div>
            <div style={{ fontSize: "1.1cqw", marginTop: ".2cqw" }}><b>3</b> interesados × <b>1.500 €</b> =</div>
            <div className="cdv-big">{eur(count)}</div>
          </div>
        </div>

        {/* 3 · Agendar */}
        <div className={`cdv-pop cdv-cal ${between(t, 8500, 10850) ? "" : "off"}`}>
          <div className="cdv-row"><h4>Agendar con Marta</h4><span className="mut" style={{ marginLeft: "auto" }}>Reunión · 30 min</span></div>
          <div className="mut" style={{ marginTop: ".2cqw" }}>Huecos libres según tu Google Calendar</div>
          <div className="cdv-days">
            {[["Lun", "21"], ["Mar", "22"], ["Mié", "23"], ["Jue", "24"], ["Vie", "25"]].map(([d, n], i) => <div key={n} className={`cdv-day ${i === 1 ? "sel" : ""}`}>{d}<b>{n}</b></div>)}
          </div>
          <div className="cdv-slots">
            {["9:00", "9:30", "10:00", "10:30", "11:00", "11:30", "12:00", "16:30"].map((s) => (
              <div key={s} className={`cdv-slot ${s === "11:00" || s === "9:30" ? "busy" : ""} ${s === "10:00" && t >= 9600 ? "pick" : ""}`}>{s}{s === "10:00" && <span className="cdv-spark">✨</span>}</div>
            ))}
          </div>
          <div className={`cdv-sent ${t >= 10000 ? "" : "off"}`}><img src="/brand/google-calendar-icon.png" alt="" />Invitación enviada · mar 22, 10:00</div>
        </div>

        {/* 4 · Ficha con la actividad */}
        <div className={`cdv-pop cdv-drawer ${between(t, 12700, 15400) ? "" : "off"}`}>
          <div className="cdv-row">
            <img className="cdv-av" src="/brand/personas/marta.webp" alt="" style={{ width: "2.8cqw", height: "2.8cqw" }} />
            <div><h4>Marta Ruiz</h4><div className="mut">Directora · Clínica Sonrisa</div></div>
          </div>
          <div className="cdv-acts">
            <Act on={t >= 13000} icon="✆" bg="#0EA5E9" title="Llamada" text="Le encaja. Pide propuesta para sus 3 clínicas." />
            <Act on={t >= 13500} icon="✎" bg="#F59E0B" title="Nota" text="Decide ella; prefiere llamadas por la tarde." />
            <Act on={t >= 14000} icon="➤" bg="#6A1BFD" title="Follow-up programado" text="Jueves 10:00 · desde Seguimiento" />
            <Act on={t >= 14500} icon="✓" bg="#16A34A" title="Próximo paso" text="Enviar propuesta · hoy" />
          </div>
        </div>

        {/* 5 · ¡Cliente! */}
        <div className={`cdv-pop cdv-win-toast ${between(t, 18300, 20700) ? "" : "off"}`}>
          <div style={{ display: "flex", justifyContent: "center" }}><FunnyMark size="3.4cqw" /></div>
          <h4 style={{ marginTop: ".6cqw" }}>¡Nuevo cliente!</h4>
          <div className="mut">Marta Ruiz · Clínica Sonrisa</div>
          <div className="cdv-big" style={{ marginTop: ".3cqw" }}>+1.500 €</div>
        </div>

        <div className={`cdv-cursor ${cur.on ? "" : "off"}`} style={{ left: `${cur.x}cqw`, top: `${cur.y}cqw` }}>
          <svg viewBox="0 0 24 24" width="100%" height="100%"><path d="M4 2.5 20 12l-7.2 1.6L9.4 21z" fill="#fff" stroke="#18181B" strokeWidth="1.6" strokeLinejoin="round" /></svg>
          {CLICKS.map((c) => between(t, c, c + 500) && <i key={c} className="cdv-click" />)}
        </div>
      </div>

      {!still && <div className="cdv-cap">
        <span className="cdv-num" aria-hidden="true">{scene + 1}</span>
        <div className="cdv-txt" key={scene} aria-live="polite">
          <h3>{SCENES[scene].title}</h3>
          <p>{SCENES[scene].sub}</p>
        </div>
        <div className="cdv-ctrl" onClick={(e) => e.stopPropagation()}>
          <div className="cdv-segs">
            {SCENES.map((s, i) => (
              <button key={s.title} type="button" className="cdv-seg" onClick={() => jump(i)} aria-label={`Escena ${i + 1}: ${s.title}`} aria-current={i === scene ? "step" : undefined}>
                <span><i style={{ width: `${i < scene ? 100 : i > scene ? 0 : ((t - s.start) / (s.end - s.start)) * 100}%` }} /></span>
              </button>
            ))}
          </div>
          <button type="button" className="cdv-play" onClick={toggle} aria-label={playing ? "Pausar" : "Reproducir"}>
            {playing ? <Pause style={{ width: "1.3cqw", height: "1.3cqw" }} fill="currentColor" /> : <Play style={{ width: "1.3cqw", height: "1.3cqw", marginLeft: ".15cqw" }} fill="currentColor" />}
          </button>
        </div>
      </div>}
    </div>
  );
}

function MiniCard({ c }: { c: Card }) {
  return (
    <div className="cdv-card">
      <div className="cdv-row">
        {c.src ? <img className="cdv-av" src={c.src} alt="" /> : <span className="cdv-av" style={{ background: c.bg }}>{c.ini}</span>}
        <div style={{ minWidth: 0 }}><div className="cdv-name">{c.name}</div><div className="cdv-co">{c.co}</div></div>
      </div>
      <div className="cdv-row" style={{ marginTop: ".35cqw" }}><span className={`cdv-chip ${c.chipTone}`}>{c.chip}</span><span className="cdv-val">{c.val}</span></div>
      <div className={`cdv-next ${c.tone}`}><span>{c.next}</span>{c.when && <b>{c.when}</b>}</div>
    </div>
  );
}

function Act({ on, icon, bg, title, text }: { on: boolean; icon: string; bg: string; title: string; text: string }) {
  return (
    <div className={`cdv-act ${on ? "" : "off"}`}>
      <i style={{ background: bg }}>{icon}</i>
      <div><b>{title}</b><span>{text}</span></div>
    </div>
  );
}
