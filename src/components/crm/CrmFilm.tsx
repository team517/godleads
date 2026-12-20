/* Vídeo del CRM para la web pública (20-12-2026), con el mismo lenguaje que el vídeo de la portada:
   la interfaz ocupa todo el cuadro, la cámara se acerca y sigue cada acción, las escenas se funden
   con un difuminado y un rótulo pequeño abajo dice qué pasa. Termina con una tarjeta final.
   No es un mp4: es la propia interfaz animada (nítida a cualquier tamaño y ligera). Todo se calcula
   a partir del instante `t`, así que cada apartado de la web puede reproducir solo su trozo (`clip`)
   en bucle. Las medidas van en cqw: 100 = ancho del vídeo; el escenario mide 100 × 56,25. */
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import "./crm-film.css";

export const FILM_TOTAL = 43000;
export const FILM_SCENES = [
  { start: 0, end: 5400, title: "Los interesados de Unibox entran solos" },
  { start: 5400, end: 11000, title: "Sube tus clientes desde un CSV" },
  { start: 11000, end: 16000, title: "Tu ticket medio hace las cuentas" },
  { start: 16000, end: 21300, title: "Agenda con Google Calendar" },
  { start: 21300, end: 27000, title: "Llamadas, notas y follow-ups en su ficha" },
  { start: 27000, end: 33100, title: "Crea una campaña con tus interesados" },
  { start: 33100, end: 38400, title: "Y lo cierras como cliente" },
] as const;
const END_CARD = 38400;

/** Trozos del vídeo que usa cada apartado de la web: [inicio, fin) en ms. */
export const CLIPS = {
  full: [0, FILM_TOTAL],
  subelos: [0, 11000],
  organizalos: [10800, 16000],
  seguimiento: [16000, 27000],
  campana: [27000, 33100],
  cierra: [33100, END_CARD],
} as const;
export type CrmClip = keyof typeof CLIPS;
/** Fotograma que se enseña quieto si el sistema pide menos movimiento. */
const STILL: Record<CrmClip, number> = { full: 14000, subelos: 8700, organizalos: 14200, seguimiento: 26000, campana: 30200, cierra: 36600 };

const DEF_ASSETS = {
  marta: "assets/personas/marta.jpg", sara: "assets/personas/sara.jpg", david: "assets/personas/david.jpg", alvaro: "assets/personas/alvaro.jpg",
  javier: "assets/personas/javier.jpg", lucia: "assets/personas/lucia.jpg", pablo: "assets/personas/pablo.jpg", clara: "assets/personas/clara.jpg",
  gcal: "assets/logos/google-calendar.png", gmail: "assets/logos/gmail.png", sheets: "assets/logos/googlesheets.svg", icon: "assets/funnyleads-icono-app.png",
};
export type FilmAssets = Partial<typeof DEF_ASSETS>;
type A = typeof DEF_ASSETS;

/* ---------- tiempo ---------- */
const clamp = (x: number, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const ramp = (t: number, a: number, b: number) => ease(clamp((t - a) / (b - a)));
/** 0 → 1 → 0: aparece en [a, a+fi] y se va en [b-fo, b]. */
const win = (t: number, a: number, b: number, fi = 300, fo = 260) => (t < a || t > b ? 0 : Math.min(ramp(t, a, a + fi), 1 - ramp(t, b - fo, b)));
const eur = (n: number) => `${String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ".")} €`;
/** Interpola fotogramas clave [t, ...valores] con aceleración suave. */
function track(frames: number[][], t: number): number[] {
  if (t <= frames[0][0]) return frames[0].slice(1);
  for (let i = 0; i < frames.length - 1; i++) {
    const a = frames[i], b = frames[i + 1];
    if (t <= b[0]) { const k = ease(clamp((t - a[0]) / Math.max(1, b[0] - a[0]))); return a.slice(1).map((v, j) => v + (b[j + 1] - v) * k); }
  }
  return frames[frames.length - 1].slice(1);
}
export const sceneAt = (t: number) => Math.max(0, FILM_SCENES.findIndex((s) => t >= s.start && t < s.end));

/* ---------- escenario ---------- */
const colX = (i: number) => 7 + i * 18.5;
const slot = (i: number, k: number) => ({ x: colX(i) + 0.6, y: 16.4 + k * 8 });
const CARD_W = 16.3, CARD_H = 7.2;

/* Cámara: [t, x, y, zoom] — punto que queda en el centro del cuadro. Zoom suave (máx. 1,7),
 * sin acercamientos rápidos a botones: el cursor ya señala dónde mirar. */
const CAM = [
  [0, 80.5, 10, 1.7], [1600, 80.5, 10, 1.7], [3000, 15.75, 34, 1.6], [4300, 15.75, 34, 1.6], [5400, 50, 28.125, 1.05],
  [6000, 58, 18, 1.2], [6600, 58, 18, 1.2], [7400, 50, 25, 1.4], [9200, 50, 25, 1.4], [10100, 80, 34, 1.4], [10900, 80, 34, 1.4],
  [11900, 78, 13, 1.55], [13100, 78, 13, 1.55], [14100, 60, 14, 1.35], [15300, 60, 14, 1.35],
  [16400, 30, 30, 1.35], [17400, 34, 28, 1.5], [19300, 34, 28, 1.5], [20700, 30, 28, 1.45], [21300, 30, 28, 1.45],
  [22400, 82, 20, 1.5], [24200, 82, 26, 1.5], [26400, 82, 34, 1.5], [26900, 82, 34, 1.5],
  [27700, 62, 18, 1.3], [28600, 50, 26, 1.4], [31300, 50, 26, 1.4], [32300, 50, 33, 1.3], [33000, 50, 33, 1.3],
  [33700, 36, 27, 1.5], [34100, 36, 27, 1.5], [35500, 80, 22, 1.45], [36400, 72, 16, 1.3], [37600, 50, 28.125, 1.05], [38400, 50, 28.125, 1], [FILM_TOTAL, 50, 28.125, 1],
];
/** Cámara suavizada: media gaussiana de la trayectoria (±0,9 s), así no hay arranques ni frenazos bruscos. */
const SMOOTH = [-900, -750, -600, -450, -300, -150, 0, 150, 300, 450, 600, 750, 900].map((o) => [o, Math.exp(-(o * o) / (2 * 380 * 380))]);
const SMOOTH_SUM = SMOOTH.reduce((n, [, w]) => n + w, 0);
export function camera(t: number): number[] {
  const out = [0, 0, 0];
  for (const [o, w] of SMOOTH) { const v = track(CAM, clamp(t + o, 0, FILM_TOTAL)); out[0] += v[0] * w; out[1] += v[1] * w; out[2] += Math.log(v[2]) * w; }
  return [out[0] / SMOOTH_SUM, out[1] / SMOOTH_SUM, Math.exp(out[2] / SMOOTH_SUM)];
}
/* Cursor: [t, x, y]; se ve en estos tramos y hace clic en estos instantes. */
const CUR = [
  [5600, 80, 30], [6300, 67.25, 2.6], [6800, 58, 20], [8900, 60.4, 38.4], [9600, 70, 42],
  [11200, 86, 25], [11600, 77.75, 2.6], [12100, 81, 12],
  [16000, 40, 40], [16700, 15.75, 35], [17600, 35, 25], [18400, 43.5, 24.2], [19200, 47, 30],
  [21400, 50, 40], [21800, 34.25, 28], [22600, 81.5, 16.4], [23400, 74.6, 16.4], [24200, 88.5, 16.4], [25000, 95.4, 16.4], [26000, 93, 30],
  [27100, 70, 20], [27700, 90.75, 2.6], [28700, 39.9, 17.4], [30600, 62.2, 40.4], [31400, 64, 43],
  [33300, 50, 40], [33900, 34.25, 28], [34100, 34.25, 28], [35400, 89.75, 20], [36000, 93, 30],
];
const CUR_ON: [number, number][] = [[5600, 10000], [11200, 14200], [16000, 19500], [21400, 26300], [27100, 31600], [33300, 36400]];
const CLICKS = [6400, 9100, 11700, 16800, 18600, 21900, 22800, 23600, 24400, 25200, 27800, 28900, 31000, 33950];
/* La protagonista (Marta): esquina de su tarjeta. */
const HERO = [[2600, slot(0, 2).x, slot(0, 2).y], [19600, slot(0, 2).x, slot(0, 2).y], [20600, slot(1, 1).x, slot(1, 1).y], [34100, slot(1, 1).x, slot(1, 1).y], [35400, slot(4, 0).x, slot(4, 0).y]];
/* Fundidos con difuminado entre escenas. */
const DISSOLVES = [5300, 15800, 21200, 26950, 33050];

type Tone = "today" | "soon" | "later" | "vio" | "won" | "none";
type Person = { name: string; co: string; val: string; img?: keyof A; ini?: string; bg?: string; chip: string; chipTone: "camp" | "li" | "imp"; next: string; when?: string; tone: Tone };
const COL0: Person[] = [
  { name: "Jorge Martín", co: "Dental Plus", val: "1.500 €", ini: "JM", bg: "#16A34A", chip: "✉ Clínicas Madrid", chipTone: "camp", next: "Follow-up", when: "Mié 10:00", tone: "soon" },
  { name: "Laura Pérez", co: "FisioMove", val: "1.500 €", ini: "LP", bg: "#6A1BFD", chip: "✉ Fisio BCN", chipTone: "camp", next: "Enviar caso", when: "Vie", tone: "later" },
];
const COL1: Person[] = [{ name: "Pablo Serrano", co: "Inmo Valencia", val: "3.600 €", img: "alvaro", chip: "in Inmobiliarias", chipTone: "li", next: "Demo", when: "Mañana 11:00", tone: "soon" }];
const COL2: Person[] = [{ name: "Sara Gómez", co: "Legalia", val: "7.800 €", img: "sara", chip: "✉ Despachos", chipTone: "camp", next: "Revisar propuesta", when: "Mar", tone: "later" }];
const COL3: Person[] = [{ name: "David López", co: "GymFit", val: "5.400 €", img: "david", chip: "✉ Gimnasios", chipTone: "camp", next: "Cerrar condiciones", when: "Hoy 9:30", tone: "today" }];
const COL4: Person[] = [
  { name: "Elena Vidal", co: "Estudio Arq", val: "4.200 €", ini: "EV", bg: "#E11D48", chip: "↑ Importado", chipTone: "imp", next: "Cliente", tone: "won" },
  { name: "Rubén Castro", co: "Autoescuela Ya", val: "4.200 €", ini: "RC", bg: "#0EA5E9", chip: "↑ Importado", chipTone: "imp", next: "Cliente", tone: "won" },
  { name: "Clara Ortega", co: "Estudio Clara", val: "2.400 €", img: "clara", chip: "↑ clientes.csv", chipTone: "imp", next: "Cliente", tone: "won" },
  { name: "Javier Moreno", co: "Taller Norte", val: "3.100 €", img: "javier", chip: "↑ clientes.csv", chipTone: "imp", next: "Cliente", tone: "won" },
];
const STAGES = [["Interesado", "#16A34A"], ["Reunión", "#1D33FD"], ["Propuesta", "#6A1BFD"], ["Negociación", "#F59E0B"], ["Cliente", "#0C7A4B"]] as const;

const ICONS: Record<string, string> = {
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4",
  send: "M4 12l16-8-6 16-2-7z",
  inbox: "M3 13h5l1 3h6l1-3h5M5 5h14l2 8v6H3v-6z",
  repeat: "M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3",
  kanban: "M4 4h4v16H4zM10 4h4v10h-4zM16 4h4v13h-4z",
  bot: "M5 9h14v10H5zM12 5v4M9 14h.01M15 14h.01",
  upload: "M12 16V4M7 9l5-5 5 5M4 15v5h16v-5",
  check: "M5 12l5 5 9-10",
  arrow: "M5 12h14M13 6l6 6-6 6",
  phone: "M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2",
  off: "M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2M3 3l18 18",
  note: "M5 3h10l4 4v14H5zM9 11h6M9 15h6",
  file: "M6 3h8l4 4v14H6zM14 3v4h4",
  mail: "M3 6h18v12H3zM3 7l9 6 9-6",
  spark: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 16l.7 1.8 1.8.7-1.8.7-.7 1.8-.7-1.8-1.8-.7 1.8-.7z",
  reply: "M10 8L4 13l6 5M4 13h11a5 5 0 0 1 5 5v1",
};
function Ico({ n, s = 1.3, w = 2 }: { n: string; s?: number; w?: number }) {
  return <svg viewBox="0 0 24 24" width={`${s}cqw`} height={`${s}cqw`} fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ display: "block", flexShrink: 0 }}><path d={ICONS[n]} /></svg>;
}
const box = (x: number, y: number, w?: number, h?: number): CSSProperties => ({ left: `${x}cqw`, top: `${y}cqw`, ...(w != null ? { width: `${w}cqw` } : {}), ...(h != null ? { height: `${h}cqw` } : {}) });
const pop = (p: number, dy = 1): CSSProperties => ({ opacity: p, transform: `translateY(${(1 - p) * dy}cqw) scale(${0.96 + 0.04 * p})`, visibility: p <= 0.001 ? "hidden" : undefined });

const reduced = () => typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Velocidad de reproducción: el guion está en ms "de guion"; 0,62 lo deja tranquilo, sin prisas. */
export const SPEED = 0.62;

/** `at` lo deja en pausa en ese instante (ms). `photo` lo convierte en una foto fija del CRM en ese
 *  instante: sin rótulo, cursor ni botones, como una captura de pantalla. */
export function CrmFilm({ clip = "full", label, assets, className = "", at, photo }: { clip?: CrmClip; label?: string; assets?: FilmAssets; className?: string; at?: number; photo?: number }) {
  const [a, b] = CLIPS[clip] ?? CLIPS.full;
  const img = { ...DEF_ASSETS, ...(assets || {}) } as A;
  const still = photo != null ? photo : at != null ? at : reduced() ? STILL[clip] : null;
  const [t, setT] = useState(() => still ?? a);
  const [playing, setPlaying] = useState(() => still == null);
  const [visible, setVisible] = useState(true);
  const el = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const node = el.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { threshold: 0.15 });
    io.observe(node);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (!playing || !visible) return;
    let raf = 0, last = performance.now();
    const tick = (now: number) => {
      const dt = now - last;
      if (dt >= 30) { last = now; setT((p) => { const n = p + Math.min(dt, 100) * SPEED; return n >= b ? a : n; }); }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, visible, a, b]);
  const toggle = useCallback(() => setPlaying((p) => !p), []);

  /* ---- cámara ---- */
  const boost = clip === "full" ? 1 : 1.06;
  const camAt = (x: number) => { const [cx, cy, cz] = camera(x); return [cx, cy, Math.max(1, cz * boost)]; };
  const [cx, cy, z] = camAt(t);
  const [px, py, pz] = camAt(t - 60);
  const tx = clamp(50 - cx * z, 100 - 100 * z, 0), ty = clamp(28.125 - cy * z, 56.25 - 56.25 * z, 0);
  const speed = Math.hypot(cx - px, cy - py) + Math.abs(z - pz) * 20;
  const veil = photo != null ? 0 : Math.max(
    1 - ramp(t, a, a + 520), clip === "full" ? 0 : ramp(t, b - 420, b),
    ...DISSOLVES.map((d) => (d > a && d < b ? 0.55 * clamp(1 - Math.abs(t - d) / 320) : 0)),
  );
  /* Desenfoque de movimiento suave (en píxeles de pantalla: el escenario está escalado ×z). */
  const blur = photo != null ? 0 : (Math.min(0.9, speed * 0.22) + veil * 3.2) / z;
  const endP = clip === "full" ? ramp(t, END_CARD, END_CARD + 700) : 0;

  /* ---- datos que cambian con la historia ---- */
  const imported = Math.round(248 * ramp(t, 9500, 10400));
  const cnt = [46 + (t >= 2600 && t < 20600 ? 1 : 0), 7 + (t >= 20600 && t < 35400 ? 1 : 0), 5, 3, 18 + imported + (t >= 35400 ? 1 : 0)];
  const ticketSet = t >= 12900;
  const money = ramp(t, 13000, 14000);
  const meetings = 3 + (t >= 19000 ? 1 : 0);
  const ganado = 12000 + 1500 * ramp(t, 35800, 36600);
  const typed = "1.500".slice(0, Math.floor(ramp(t, 12150, 12850) * 5 + 0.0001));

  const [hx, hy] = track(HERO, t);
  const heroIn = ramp(t, 2450, 2750);
  const lifted = (t > 19600 && t < 20600) || (t > 33950 && t < 35450);
  const won = t >= 35400;
  const shift4 = ramp(t, 35000, 35500);
  const heroNext: { text: string; when?: string; tone: Tone } =
    t < 19000 ? { text: "Llamar para agendar", when: "Hoy 17:00", tone: "today" }
    : t < 25400 ? { text: "Reunión · demo", when: "Mar 22, 10:00", tone: "soon" }
    : t < 35400 ? { text: "Follow-up programado", when: "Jue 10:00", tone: "vio" }
    : { text: "Cliente desde hoy", tone: "won" };

  /* cursor */
  const onCur = CUR_ON.some(([s, e]) => t >= s && t <= e);
  const curP = Math.min(...CUR_ON.filter(([s, e]) => t >= s - 300 && t <= e + 300).map(([s, e]) => Math.min(ramp(t, s, s + 250), 1 - ramp(t, e - 250, e))), 1);
  const [mx, my] = track(CUR, t);
  const clicking = CLICKS.find((c) => t >= c && t < c + 480);
  const pressed = (c: number) => t >= c && t < c + 260;

  /* ventanas */
  const mailIn = win(t, 250, 2650, 400, 1);
  const fly = ramp(t, 1900, 2600);
  const importP = Math.min(ramp(t, 6550, 6900), 1 - ramp(t, 9300, 9550));
  const ticketP = win(t, 11850, 15300, 350, 300);
  const agendaP = win(t, 16950, 20200, 350, 300);
  const drawerP = win(t, 22000, 26900, 450, 350);
  const campP = Math.min(ramp(t, 27950, 28300), 1 - ramp(t, 31800, 32100));
  const scene = sceneAt(t);
  const chipOn = t < END_CARD - 200 || clip !== "full";

  /* Se llama como función (no como componente) para que las fotos no se vuelvan a montar en cada fotograma. */
  const card = (key: string, p: Person, style: CSSProperties, extra = "", children?: ReactNode) => (
    <div key={key} className={`cf-card ${extra}`} style={style}>
      <div className="cf-row">
        {p.img ? <img className="cf-av" src={img[p.img]} alt="" /> : <span className="cf-av" style={{ background: p.bg }}>{p.ini}</span>}
        <div style={{ minWidth: 0 }}><div className="cf-name">{p.name}</div><div className="cf-co">{p.co}</div></div>
      </div>
      <div className="cf-row" style={{ marginTop: ".45cqw" }}><span className={`cf-chip ${p.chipTone}`}>{p.chip}</span><span className="cf-val">{p.val}</span></div>
      <div className={`cf-next ${p.tone}`}><span>{p.next}</span>{p.when && <b>{p.when}</b>}</div>
      {children}
    </div>
  );

  const cols: Person[][] = [COL0, COL1, COL2, COL3, COL4];
  const marta: Person = { name: "Marta Ruiz", co: "Clínica Sonrisa", val: "1.500 €", img: "marta", chip: "✉ Clínicas Madrid", chipTone: "camp", next: heroNext.text, when: heroNext.when, tone: heroNext.tone };

  return (
    <div ref={el} className={`cf ${photo != null ? "cf-photo" : ""} ${className}`} onClick={photo != null ? undefined : toggle}
      {...(photo != null ? { role: "img" } : { role: "region", "aria-roledescription": "vídeo" })} aria-label={label || "Así funciona el CRM de Funnyleads"}>
      <div className="cf-stage" aria-hidden="true" style={{ transform: `translate(${tx}cqw, ${ty}cqw) scale(${z})`, filter: blur > 0.2 ? `blur(${blur.toFixed(2)}px)` : undefined }}>
        {/* barra lateral */}
        <div className="cf-side">
          <img src={img.icon} alt="" className="cf-logo" />
          {[["search", 0], ["send", 0], ["inbox", 0], ["repeat", 0], ["kanban", 1], ["bot", 0]].map(([n, on], i) => (
            <span key={i} className={`cf-nav ${on ? "on" : ""}`} style={{ top: `${6.2 + i * 3.6}cqw` }}><Ico n={n as string} s={1.45} /></span>
          ))}
        </div>
        {/* barra superior */}
        <div className="cf-top">
          <b className="cf-h1">CRM</b>
          <span className="cf-tabs"><i className="on">Tablero</i><i>Lista</i></span>
          <span className="cf-search"><Ico n="search" s={1} />Buscar contacto…</span>
        </div>
        <span className={`cf-btn ghost ${pressed(6400) ? "press" : ""}`} style={box(63, 1, 8.5, 2.6)}><Ico n="upload" s={1} />Importar</span>
        <span className={`cf-btn ghost ${pressed(11700) ? "press" : ""} ${ticketSet ? "set" : ""}`} style={box(72.5, 1, 10.5, 2.6)}>{ticketSet ? "Ticket 1.500 €" : "Ticket medio"}</span>
        <span className={`cf-btn primary ${pressed(27800) ? "press" : ""}`} style={box(84, 1, 13.5, 2.6)}><Ico n="send" s={1} />Crear campaña</span>

        {/* resumen */}
        {[
          { l: "Interesados", c: "#16A34A", v: String(cnt[0]), s: ticketSet ? `Potencial ${eur(cnt[0] * 1500 * money)}` : "Pon tu ticket medio", on: t > 13000 && t < 15300 },
          { l: "Reuniones esta semana", c: "#1D33FD", v: String(meetings), s: "En tu Google Calendar", on: t > 19000 && t < 20600 },
          { l: "En juego", c: "#6A1BFD", v: ticketSet ? eur((cnt[1] + cnt[2] + cnt[3]) * 1500 * money) : "—", s: "Previsión con tu ticket", on: t > 13300 && t < 15300 },
          { l: "Ganado este mes", c: "#0C7A4B", v: eur(ganado), s: t >= 35800 ? "9 clientes nuevos" : "8 clientes nuevos", on: false, win: t > 35800 && t < 38200 },
        ].map((s, i) => (
          <div key={s.l} className={`cf-stat ${s.on ? "on" : ""} ${s.win ? "win" : ""}`} style={box(7 + i * 23.175, 5.6, 21.975, 6)}>
            <small><i style={{ background: s.c }} />{s.l}</small><b className={i === 3 ? "cf-green" : ""}>{s.v}</b><em>{s.s}</em>
          </div>
        ))}

        {/* tablero */}
        {STAGES.map(([lab, c], i) => (
          <div key={lab} className="cf-col" style={box(colX(i), 12.8, 17.5, 42.8)}>
            <div className="cf-colh"><i style={{ background: c }} />{lab}<span>{cnt[i]}</span>{i === 4 && imported > 0 && <em className="cf-new">+{imported} del CSV</em>}</div>
          </div>
        ))}
        {cols.map((list, i) => list.map((p, k) => {
          if (i === 4 && k >= 2) { const ap = ramp(t, 9550 + (k - 2) * 250, 9950 + (k - 2) * 250); if (ap <= 0) return null; const s = slot(4, k + shift4); return card(p.name, p, { ...box(s.x, s.y, CARD_W, CARD_H), opacity: ap, transform: `scale(${0.9 + 0.1 * ap})` }, "fresh"); }
          const s = slot(i, i === 4 ? k + shift4 : k);
          return card(p.name, p, box(s.x, s.y, CARD_W, CARD_H));
        }))}
        {heroIn > 0 && card("marta", marta, { ...box(hx, hy, CARD_W, CARD_H), opacity: heroIn, transform: lifted ? "rotate(-2.5deg) scale(1.05)" : `scale(${0.9 + 0.1 * heroIn})` },
          `hero ${lifted ? "lift" : ""} ${won ? "won" : ""} ${t < 4700 ? "glow" : ""}`,
          t < 4700 ? <span className="cf-badge" style={{ opacity: 1 - ramp(t, 4300, 4700) }}><Ico n="mail" s={0.8} />Nuevo · desde Unibox</span> : null)}
        {t > 35450 && t < 36700 && (
          <div className="cf-burst" style={box(slot(4, 0).x + CARD_W / 2, slot(4, 0).y + CARD_H / 2)}>
            {Array.from({ length: 16 }).map((_, i) => { const ang = (i / 16) * Math.PI * 2, k = ramp(t, 35450, 36500); return <i key={i} style={{ background: ["#1D33FD", "#6A1BFD", "#D001FB", "#16A34A", "#F59E0B"][i % 5], transform: `translate(${Math.cos(ang) * 7 * k}cqw, ${Math.sin(ang) * 5 * k + 2 * k * k}cqw) rotate(${i * 40 * k}deg)`, opacity: 1 - k }} />; })}
          </div>
        )}

        {/* 1 · correo de Unibox */}
        {mailIn > 0 && (
          <div className="cf-pop cf-mail" style={{ ...box(64, 5.2, 33), opacity: mailIn * (1 - ramp(t, 2250, 2600)), transform: `translate(${-56.4 * fly}cqw, ${27.2 * fly + (1 - ramp(t, 250, 650)) * -2}cqw) scale(${1 - 0.5 * fly})` }}>
            <div className="cf-row"><img src={img.gmail} alt="" style={{ width: "1.4cqw", height: "1.4cqw" }} /><span className="cf-mut b">Unibox · ahora</span><span className="cf-tag" style={{ marginLeft: "auto" }}>● Interesado</span></div>
            <div className="cf-row" style={{ marginTop: ".8cqw" }}><img className="cf-av" src={img.marta} alt="" style={{ width: "2.6cqw", height: "2.6cqw" }} /><div><div className="cf-name" style={{ fontSize: "1.05cqw" }}>Marta Ruiz · Clínica Sonrisa</div><div className="cf-co">Respuesta a «Clínicas Madrid»</div></div></div>
            <p>«Hola, sí me interesa. Tenemos 3 clínicas y queremos más pacientes. ¿Hablamos esta semana?»</p>
          </div>
        )}

        {/* 2 · importar */}
        {importP > 0 && (
          <div className="cf-pop" style={{ ...box(31, 8, 38, 33.5), ...pop(importP) }}>
            <div className="cf-row"><b className="cf-h4">Importar clientes</b><span className="cf-tag" style={{ marginLeft: "auto", opacity: ramp(t, 8600, 8800) }}>Columnas reconocidas</span></div>
            <div className="cf-drop">
              <div className="cf-row" style={{ opacity: ramp(t, 6950, 7350), transform: `translateY(${(1 - ramp(t, 6950, 7350)) * -2}cqw)` }}>
                <img src={img.sheets} alt="" style={{ width: "2.2cqw", height: "2.2cqw" }} /><div><div className="cf-name">clientes.csv</div><div className="cf-co">248 filas · 5 columnas</div></div><span style={{ marginLeft: "auto", color: "#1D33FD" }}><Ico n="upload" s={1.4} /></span>
              </div>
            </div>
            {[["email", "Email"], ["nombre", "Nombre"], ["empresa", "Empresa"], ["telefono", "Teléfono"], ["facturacion", "Valor (€)"]].map(([c, f], i) => (
              <div key={c} className="cf-map" style={{ opacity: 0.35 + 0.65 * ramp(t, 7450 + i * 250, 7650 + i * 250) }}>
                <span className="mono">{c}</span><span style={{ color: "#A1A1AA" }}><Ico n="arrow" s={1.1} /></span><b>{f}</b><span style={{ color: "#16A34A", opacity: ramp(t, 7600 + i * 250, 7800 + i * 250) }}><Ico n="check" s={1.1} w={2.6} /></span>
              </div>
            ))}
            <div className="cf-row" style={{ position: "absolute", left: "1.6cqw", bottom: "2.1cqw" }}><span className="cf-mut">Entran como</span><span className="cf-tag">Cliente</span></div>
            <span className={`cf-btn primary ${pressed(9100) ? "press" : ""}`} style={{ position: "absolute", right: "1.6cqw", bottom: "1.6cqw", width: "14cqw", height: "3cqw" }}>Importar 248 contactos</span>
          </div>
        )}
        <div className="cf-pop cf-toast" style={{ ...box(68, 46.3, 29.5), ...pop(win(t, 9700, 11000)) }}>
          <span className="cf-ok"><Ico n="check" s={1.1} w={2.8} /></span><div><b>248 clientes importados</b><div className="cf-mut">3 ya estaban: se completaron sin duplicar</div></div>
        </div>

        {/* 3 · ticket medio */}
        {ticketP > 0 && (
          <div className="cf-pop" style={{ ...box(64.5, 4.4, 30, 22), ...pop(ticketP) }}>
            <b className="cf-h4">Tu ticket medio</b>
            <div className="cf-mut">Lo que te paga de media un cliente</div>
            <div className="cf-input">{typed || <span style={{ color: "#C4C4CC" }}>0</span>}{t < 12950 && <i className="cf-caret" />}<span style={{ marginLeft: "auto", color: "#A1A1AA" }}>€</span></div>
            <div className="cf-calc" style={{ opacity: ramp(t, 12950, 13250) }}>
              <div className="cf-mut b">Si cierras a tus interesados</div>
              <div style={{ fontSize: "1.05cqw", marginTop: ".2cqw" }}><b>{cnt[0]}</b> interesados × <b>1.500 €</b> =</div>
              <div className="cf-big">{eur(cnt[0] * 1500 * money)}</div>
            </div>
          </div>
        )}

        {/* 4 · agendar */}
        {agendaP > 0 && (
          <div className="cf-pop" style={{ ...box(25, 14, 30, 20), ...pop(agendaP) }}>
            <div className="cf-row" style={{ position: "absolute", left: "1.3cqw", right: "1.3cqw", top: "1.2cqw" }}><b className="cf-h4">Agendar con Marta</b><span className="cf-mut" style={{ marginLeft: "auto" }}>Reunión · 30 min</span></div>
            <div className="cf-mut" style={{ position: "absolute", left: "1.3cqw", top: "3cqw" }}>Huecos libres según tu Google Calendar</div>
            <div className="cf-days" style={{ top: "4.8cqw" }}>
              {[["Lun", "21"], ["Mar", "22"], ["Mié", "23"], ["Jue", "24"], ["Vie", "25"]].map(([d, n], i) => <div key={n} className={`cf-day ${i === 1 ? "sel" : ""}`}>{d}<b>{n}</b></div>)}
            </div>
            <div className="cf-slots" style={{ top: "9cqw" }}>
              {["9:00", "9:30", "10:00", "10:30", "11:00", "11:30", "12:00", "16:30"].map((s) => (
                <div key={s} className={`cf-slot ${s === "9:30" || s === "11:00" ? "busy" : ""} ${s === "10:00" && t >= 18600 ? "pick" : ""}`}>{s}</div>
              ))}
            </div>
            <div className="cf-sent" style={{ top: "15.4cqw", opacity: ramp(t, 18950, 19250), transform: `translateY(${(1 - ramp(t, 18950, 19250)) * 0.6}cqw)` }}><img src={img.gcal} alt="" />Invitación enviada · mar 22, 10:00</div>
          </div>
        )}

        {/* 5 · ficha con la actividad */}
        {drawerP > 0 && (
          <div className="cf-pop cf-drawer" style={{ ...box(70, 4.6, 30, 51.65), opacity: drawerP, transform: `translateX(${(1 - drawerP) * 5}cqw)` }}>
            <div className="cf-row"><img className="cf-av" src={img.marta} alt="" style={{ width: "3.2cqw", height: "3.2cqw" }} /><div><b className="cf-h4">Marta Ruiz</b><div className="cf-mut">Directora · Clínica Sonrisa</div></div><span className={`cf-next ${t >= 25400 ? "vio" : "soon"}`} style={{ marginLeft: "auto", marginTop: 0 }}>Reunión</span></div>
            <div className="cf-row" style={{ marginTop: ".9cqw", gap: ".6cqw" }}><span className="cf-info"><Ico n="mail" s={0.9} />marta@clinicasonrisa.es</span><span className="cf-info"><Ico n="phone" s={0.9} />612 48 90 21</span></div>
            <div className="cf-acts-btns">
              {[["phone", "Llamar", 23600], ["off", "No contesta", 22800], ["note", "Nota", 24400], ["repeat", "Follow-up", 25200]].map(([n, l, c]) => (
                <span key={l as string} className={`cf-btn ghost ${pressed(c as number) ? "press" : ""}`}><Ico n={n as string} s={0.95} />{l}</span>
              ))}
            </div>
            <div className="cf-mut b" style={{ position: "absolute", left: "1.4cqw", top: "14.2cqw" }}>Actividad</div>
            {[
              [23000, "off", "#8B8B96", "Llamada · no contesta", "Hoy 12:10 · vuelve a intentarlo por la tarde"],
              [23800, "phone", "#0EA5E9", "Llamada · 4 min", "Le encaja. Pide propuesta para sus 3 clínicas."],
              [24600, "note", "#F59E0B", "Nota", "Decide ella; prefiere llamadas por la tarde."],
              [25400, "repeat", "#6A1BFD", "Follow-up programado", "Jueves 10:00 · desde Seguimiento"],
              [26000, "check", "#16A34A", "Próximo paso", "Enviar propuesta · hoy"],
            ].map(([at, n, c, ti, tx2], i) => {
              const k = ramp(t, at as number, (at as number) + 350);
              return (
                <div key={ti as string} className="cf-act" style={{ top: `${15.6 + i * 6.1}cqw`, opacity: k, transform: `translateX(${(1 - k) * 1.6}cqw)` }}>
                  <i style={{ background: c as string }}><Ico n={n as string} s={1} w={2.2} /></i><div><b>{ti}</b><span>{tx2}</span></div>
                </div>
              );
            })}
          </div>
        )}

        {/* 6 · crear campaña */}
        {campP > 0 && (
          <div className="cf-pop" style={{ ...box(29, 8, 42, 36), ...pop(campP) }}>
            <div className="cf-row"><span style={{ color: "#6A1BFD" }}><Ico n="send" s={1.5} /></span><b className="cf-h4" style={{ fontSize: "1.45cqw" }}>Crear campaña</b></div>
            <div className="cf-mut" style={{ marginTop: ".3cqw" }}>¿A quién quieres escribir?</div>
            <div className="cf-opts">
              {[["Interesados", cnt[0], "Respondieron con interés"], ["Clientes", cnt[4], "Para venderles más o pedir reseñas"], ["En juego", cnt[1] + cnt[2] + cnt[3], "Reunión, propuesta o negociación"], ["Todos menos clientes", cnt[0] + cnt[1] + cnt[2] + cnt[3], "Interesados y en juego"]].map(([l, n, s], i) => (
                <div key={l as string} className={`cf-opt ${i === 0 && t >= 28900 ? "on" : ""}`}><div className="cf-row"><b>{l}</b><span>{n}</span></div><em>{s}</em></div>
              ))}
            </div>
            <div className="cf-row" style={{ position: "absolute", left: "1.3cqw", top: "18.9cqw", opacity: ramp(t, 29000, 29300) }}>
              <span style={{ display: "flex" }}>{(["marta", "javier", "clara", "pablo", "lucia"] as const).map((p, i) => <img key={p} className="cf-av" src={img[p]} alt="" style={{ marginLeft: i ? "-.6cqw" : 0, border: ".15cqw solid #fff" }} />)}</span>
              <span className="cf-mut">Marta Ruiz, Javier Moreno y {cnt[0] - 2} más</span>
            </div>
            <div className="cf-mut b" style={{ position: "absolute", left: "1.3cqw", top: "22.4cqw" }}>Nombre de la campaña</div>
            <div className="cf-input" style={{ position: "absolute", left: "1.3cqw", right: "1.3cqw", top: "24.1cqw", marginTop: 0, fontSize: "1.1cqw", height: "3.2cqw" }}>
              {"Interesados del CRM · 20 dic".slice(0, Math.floor(ramp(t, 29400, 30400) * 28 + 0.0001))}{t > 29300 && t < 30600 && <i className="cf-caret" />}
            </div>
            <div className="cf-mut" style={{ position: "absolute", left: "1.3cqw", top: "28.1cqw" }}>Se crea en borrador. No sale nada hasta que la lances.</div>
            <div className="cf-progress" style={{ opacity: ramp(t, 31000, 31150) }}><i style={{ width: `${ramp(t, 31050, 31750) * 100}%` }} /></div>
            <span className={`cf-btn primary ${pressed(31000) ? "press" : ""}`} style={{ position: "absolute", right: "1.3cqw", bottom: "1.6cqw", width: "15cqw", height: "3.2cqw" }}><Ico n="send" s={1} />Crear con {cnt[0]} leads</span>
          </div>
        )}
        <div className="cf-pop cf-toast" style={{ ...box(33, 39, 34), ...pop(win(t, 32050, 33100)) }}>
          <span className="cf-ok" style={{ background: "#6A1BFD" }}><Ico n="send" s={1} w={2.4} /></span><div><b>Campaña creada con {cnt[0]} leads</b><div className="cf-mut">Abriendo Campañas para escribir la secuencia…</div></div>
        </div>

        {/* 7 · ¡cliente! */}
        <div className="cf-pop cf-wintoast" style={{ ...box(51.5, 21, 25), ...pop(win(t, 35700, 37900, 350, 400)) }}>
          <img src={img.icon} alt="" style={{ width: "3.2cqw", height: "3.2cqw", borderRadius: ".8cqw", margin: "0 auto", display: "block" }} />
          <b className="cf-h4" style={{ display: "block", marginTop: ".6cqw" }}>¡Nuevo cliente!</b>
          <div className="cf-mut">Marta Ruiz · Clínica Sonrisa</div>
          <div className="cf-big green">+1.500 €</div>
        </div>

        {/* cursor */}
        <div className="cf-cursor" style={{ ...box(mx, my), opacity: onCur && photo == null ? curP : 0 }}>
          <svg viewBox="0 0 24 24" width="100%" height="100%"><path d="M4 2.5 20 12l-7.2 1.6L9.4 21z" fill="#fff" stroke="#18181B" strokeWidth="1.6" strokeLinejoin="round" /></svg>
          {clicking != null && <i className="cf-click" style={{ transform: `scale(${0.4 + 1.4 * ((t - clicking) / 480)})`, opacity: 1 - (t - clicking) / 480 }} />}
        </div>
      </div>

      {/* fundido con difuminado */}
      <div className="cf-veil" style={{ opacity: veil * 0.85 }} aria-hidden="true" />

      {/* tarjeta final */}
      {endP > 0 && (
        <div className="cf-end" style={{ opacity: endP }} aria-hidden="true">
          {STARS.map(([x, y, s], i) => <i key={i} style={{ left: `${x}%`, top: `${y}%`, width: `${s}cqw`, height: `${s}cqw` }} />)}
          <img src={img.icon} alt="" style={{ transform: `translateY(${(1 - ramp(t, END_CARD + 200, END_CARD + 900)) * 2}cqw)` }} />
          <h3 style={{ opacity: ramp(t, END_CARD + 350, END_CARD + 1000) }}>Tus clientes, en orden.</h3>
          <p style={{ opacity: ramp(t, END_CARD + 600, END_CARD + 1200) }}>Interesados, reuniones y clientes en un solo sitio.</p>
          <span style={{ opacity: ramp(t, END_CARD + 900, END_CARD + 1500) }}>Pruébalo en tu empresa →</span>
        </div>
      )}

      {/* rótulo, como en el vídeo de la portada */}
      {chipOn && photo == null && (
        <div className="cf-cap" key={scene} aria-live="polite">
          <span className="cf-num">{scene + 1}</span>{FILM_SCENES[scene].title}
        </div>
      )}
      {photo == null && <button type="button" className={`cf-play ${playing ? "" : "paused"}`} onClick={(e) => { e.stopPropagation(); toggle(); }} aria-label={playing ? "Pausar el vídeo" : "Reproducir el vídeo"}>
        {playing
          ? <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor" /></svg>
          : <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5l11 7-11 7z" fill="currentColor" /></svg>}
      </button>}
      {photo == null && <div className="cf-prog" aria-hidden="true"><i style={{ width: `${((t - a) / (b - a)) * 100}%` }} /></div>}
    </div>
  );
}

/* Estrellas de la tarjeta final (fijas para que no cambien en cada fotograma). */
const STARS: [number, number, number][] = Array.from({ length: 38 }, (_, i) => {
  const r = (n: number) => { const x = Math.sin(i * 12.9898 + n * 78.233) * 43758.5453; return x - Math.floor(x); };
  return [r(1) * 100, r(2) * 100, 0.12 + r(3) * 0.22];
});

/* Piezas compartidas con el vídeo de Unibox (UniboxFilm). */
export { clamp, ramp, win, track, box, pop, reduced, Ico, DEF_ASSETS, COL0, COL1, COL2, COL3, COL4, STAGES, colX, CARD_W, CARD_H };
export type { Person, Tone, A as FilmAssetMap };
