/* Vídeo «de Unibox al CRM» para la web pública (20-12-2026). Mismo lenguaje que CrmFilm (cámara
   suave, fundidos con difuminado, rótulo, cursor), pero cuenta otra historia: llega una respuesta a
   Unibox, Funny IA la marca como «Interesado» y entra sola en el CRM con su conversación.
   Todo se calcula a partir del instante `t`; las medidas van en cqw (100 = ancho del vídeo). */
import { useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import {
  CARD_H, CARD_W, COL0, COL1, COL2, COL3, COL4, DEF_ASSETS, Ico, SPEED, STAGES,
  box, clamp, colX, pop, ramp, reduced, track, win,
  type FilmAssetMap, type FilmAssets, type Person,
} from "./CrmFilm";
import "./crm-film.css";
import "./unibox-film.css";

export const UNIBOX_TOTAL = 11400;
const CUT = 6100; // de Unibox al CRM
export const UNIBOX_SCENES = [
  { start: 0, end: 2600, title: "Llega una respuesta a Unibox" },
  { start: 2600, end: CUT, title: "Funny IA la marca como «Interesado»" },
  { start: CUT, end: UNIBOX_TOTAL, title: "Y entra sola en tu CRM" },
] as const;
const STILL = 4900;

/* ---------- cámara: [t, x, y, zoom], suavizada por tramo ---------- */
const CAM_U = [
  [0, 50, 28.125, 1], [600, 50, 28.125, 1], [1400, 24, 17, 1.45], [2300, 24, 17, 1.45],
  [3200, 66, 20, 1.3], [4100, 66, 22, 1.35], [5000, 68, 30, 1.35], [CUT, 64, 29, 1.25],
];
const CAM_C = [[CUT, 32, 24, 1.2], [7000, 24, 22, 1.45], [9000, 26, 22, 1.45], [10300, 38, 26, 1.2], [UNIBOX_TOTAL, 38, 26, 1.2]];
const SMOOTH = [-900, -600, -300, 0, 300, 600, 900].map((o) => [o, Math.exp(-(o * o) / (2 * 380 * 380))]);
const SMOOTH_SUM = SMOOTH.reduce((n, [, w]) => n + w, 0);
export function uniboxCamera(t: number): number[] {
  const [keys, lo, hi] = t < CUT ? [CAM_U, 0, CUT - 1] : [CAM_C, CUT, UNIBOX_TOTAL];
  const out = [0, 0, 0];
  for (const [o, w] of SMOOTH) { const v = track(keys, clamp(t + o, lo, hi)); out[0] += v[0] * w; out[1] += v[1] * w; out[2] += Math.log(v[2]) * w; }
  return [out[0] / SMOOTH_SUM, out[1] / SMOOTH_SUM, Math.exp(out[2] / SMOOTH_SUM)];
}

/* ---------- cursor ---------- */
const CUR = [[1500, 55, 30], [2250, 21, 12.4], [2600, 21, 12.4], [3400, 60, 24], [4400, 76, 30], [5300, 90.6, 36.2], [6000, 90.6, 36.2]];
const CUR_ON: [number, number] = [1500, 6000];
const CLICKS = [2400, 5600];

/* ---------- bandeja ---------- */
type Mail = { name: string; co: string; img?: keyof FilmAssetMap; ini?: string; bg?: string; time: string; subj: string; text: string; label: string; tone: "int" | "meet" | "later" | "ooo" | "no" };
const INBOX: Mail[] = [
  { name: "Lucía Herrera", co: "Estudio Lume", img: "lucia", time: "10:42", subj: "Re: Más reservas para Estudio Lume", text: "Genial, te paso el contacto de mi socia…", label: "Interesado", tone: "int" },
  { name: "Pablo Serrano", co: "Inmo Valencia", img: "alvaro", time: "9:15", subj: "Re: Más captaciones este trimestre", text: "Te va bien el martes a las 11?", label: "Reunión", tone: "meet" },
  { name: "Javier Moreno", co: "Taller Norte", img: "javier", time: "Ayer", subj: "Re: Clientes nuevos para Taller Norte", text: "Ahora no, escríbeme en enero.", label: "Más adelante", tone: "later" },
  { name: "Clara Ortega", co: "Estudio Clara", img: "clara", time: "Ayer", subj: "Fuera de la oficina", text: "Vuelvo el lunes 23. Un saludo.", label: "Fuera de oficina", tone: "ooo" },
  { name: "Andrés Gil", co: "Gil Asesores", ini: "AG", bg: "#0EA5E9", time: "Lun", subj: "Re: Más clientes para Gil Asesores", text: "No nos interesa, gracias.", label: "No interesado", tone: "no" },
];
const MARTA: Mail = { name: "Marta Ruiz", co: "Clínica Sonrisa", img: "marta", time: "ahora", subj: "Re: Más pacientes para Clínica Sonrisa", text: "Hola, sí me interesa. Tenemos 3 clínicas…", label: "Interesado", tone: "int" };
const LIST_X = 5.5, LIST_W = 31.5, ROW_Y = 8.4, ROW_H = 7.2;

/* ---------- tablero (después del corte) ---------- */
const bSlot = (i: number, k: number) => ({ x: colX(i) + 0.6, y: 10 + k * 8 });
const MARTA_CARD: Person = { name: "Marta Ruiz", co: "Clínica Sonrisa", val: "1.500 €", img: "marta", chip: "✉ Clínicas Madrid", chipTone: "camp", next: "Llamar", when: "Jue 10:00", tone: "today" };

export function UniboxFilm({ label, assets, className = "", at, photo }: { label?: string; assets?: FilmAssets; className?: string; at?: number; photo?: number }) {
  const img = { ...DEF_ASSETS, ...(assets || {}) } as FilmAssetMap;
  const still = photo != null ? photo : at != null ? at : reduced() ? STILL : null;
  const [t, setT] = useState(() => still ?? 0);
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
      if (dt >= 30) { last = now; setT((p) => { const n = p + Math.min(dt, 100) * SPEED; return n >= UNIBOX_TOTAL ? 0 : n; }); }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, visible]);
  const toggle = useCallback(() => setPlaying((p) => !p), []);
  const isPhoto = photo != null;

  /* cámara */
  const [cx, cy, z] = uniboxCamera(t);
  const [px, py, pz] = uniboxCamera(Math.max(0, t - 60));
  const tx = clamp(50 - cx * z, 100 - 100 * z, 0), ty = clamp(28.125 - cy * z, 56.25 - 56.25 * z, 0);
  const speed = t >= CUT && t - 60 < CUT ? 0 : Math.hypot(cx - px, cy - py) + Math.abs(z - pz) * 20;
  const veil = isPhoto ? 0 : Math.max(1 - ramp(t, 0, 520), 0.62 * clamp(1 - Math.abs(t - CUT) / 340), ramp(t, UNIBOX_TOTAL - 480, UNIBOX_TOTAL));
  const blur = isPhoto ? 0 : (Math.min(0.9, speed * 0.22) + veil * 3.2) / z;

  /* historia */
  const inCrm = t >= CUT;
  const newP = ramp(t, 700, 1300);
  const classified = ramp(t, 2600, 2950);
  const opened = t >= 2400;
  const paneP = ramp(t, 2450, 2900);
  const iaP = ramp(t, 3100, 3500);
  const crmP = ramp(t, 4300, 4750);
  const added = t >= 4300;
  const shiftP = ramp(t, 6250, 6750);
  const dropP = ramp(t, 6550, 7050);
  const tipP = win(t, 7700, 10500, 400, 350);
  const count = 46 + (t >= 6850 ? 1 : 0);

  const curP = Math.min(ramp(t, CUR_ON[0], CUR_ON[0] + 250), 1 - ramp(t, CUR_ON[1] - 250, CUR_ON[1]));
  const onCur = t >= CUR_ON[0] && t <= CUR_ON[1];
  const [mx, my] = track(CUR, t);
  const clicking = CLICKS.find((c) => t >= c && t < c + 480);
  const pressed = (c: number) => t >= c && t < c + 260;
  const scene = Math.max(0, UNIBOX_SCENES.findIndex((s) => t >= s.start && t < s.end));

  const av = (m: { img?: keyof FilmAssetMap; ini?: string; bg?: string }, size?: number) => m.img
    ? <img className="cf-av" src={img[m.img]} alt="" style={size ? { width: `${size}cqw`, height: `${size}cqw` } : undefined} />
    : <span className="cf-av" style={{ background: m.bg, ...(size ? { width: `${size}cqw`, height: `${size}cqw` } : {}) }}>{m.ini}</span>;

  const row = (m: Mail, y: number, extra: CSSProperties = {}, cls = "") => (
    <div key={m.name} className={`ub-row ${cls}`} style={{ ...box(LIST_X, y, LIST_W, ROW_H), ...extra }}>
      {av(m, 2.3)}
      <div className="ub-rowb">
        <div className="cf-row"><b className="ub-from">{m.name}</b><span className="ub-time">{m.time}</span></div>
        <div className="ub-subj">{m.subj}</div>
        <div className="cf-row"><span className="ub-snip">{m.text}</span><span className={`ub-lab ${m.tone}`}>{m.label}</span></div>
      </div>
    </div>
  );

  const card = (key: string, p: Person, style: CSSProperties, extra = "", children?: ReactNode) => (
    <div key={key} className={`cf-card ${extra}`} style={style}>
      <div className="cf-row">{av(p)}<div style={{ minWidth: 0 }}><div className="cf-name">{p.name}</div><div className="cf-co">{p.co}</div></div></div>
      <div className="cf-row" style={{ marginTop: ".45cqw" }}><span className={`cf-chip ${p.chipTone}`}>{p.chip}</span><span className="cf-val">{p.val}</span></div>
      <div className={`cf-next ${p.tone}`}><span>{p.next}</span>{p.when && <b>{p.when}</b>}</div>
      {children}
    </div>
  );

  return (
    <div ref={el} className={`cf ${isPhoto ? "cf-photo" : ""} ${className}`} onClick={isPhoto ? undefined : toggle}
      {...(isPhoto ? { role: "img" } : { role: "region", "aria-roledescription": "vídeo" })} aria-label={label || "Una respuesta llega a Unibox y entra sola en el CRM de Funnyleads"}>
      <div className="cf-stage" aria-hidden="true" style={{ transform: `translate(${tx}cqw, ${ty}cqw) scale(${z})`, filter: blur > 0.2 ? `blur(${blur.toFixed(2)}px)` : undefined }}>
        <div className="cf-side">
          <img src={img.icon} alt="" className="cf-logo" />
          {(["search", "send", "inbox", "repeat", "kanban", "bot"] as const).map((n, i) => (
            <span key={n} className={`cf-nav ${(inCrm ? n === "kanban" : n === "inbox") ? "on" : ""}`} style={{ top: `${6.2 + i * 3.6}cqw` }}><Ico n={n} s={1.45} /></span>
          ))}
        </div>

        {!inCrm ? (
          <>
            <div className="cf-top">
              <b className="cf-h1">Unibox</b>
              <span className="cf-tabs"><i className="on">Todas</i><i>Interesados <em className="ub-n">{12 + (classified > 0.5 ? 1 : 0)}</em></i><i>Reuniones</i></span>
              <span className="cf-search"><Ico n="search" s={1} />Buscar en las respuestas…</span>
            </div>
            {/* lista */}
            <div className="ub-list" style={box(LIST_X, 4.6, LIST_W, 51.65)} />
            <div className="ub-listh" style={box(LIST_X, 4.6, LIST_W, 3.8)}><b>Respuestas</b><span>{12 + (newP > 0.5 ? 1 : 0)} sin leer</span></div>
            {INBOX.map((m, i) => row(m, ROW_Y + (i + newP) * ROW_H))}
            {newP > 0 && row(
              { ...MARTA, label: classified > 0.5 ? "Interesado" : "Clasificando…", tone: classified > 0.5 ? "int" : "no" },
              ROW_Y, { opacity: newP, transform: `translateY(${(1 - newP) * -3}cqw)` },
              `new ${opened ? "sel" : "unread"} ${classified > 0 && classified < 1 ? "flash" : ""} ${classified <= 0.5 ? "pending" : ""}`,
            )}

            {/* conversación */}
            <div className="ub-pane" style={box(LIST_X + LIST_W, 4.6, 100 - LIST_X - LIST_W, 51.65)} />
            {paneP < 1 && (
              <div className="ub-empty" style={{ ...box(LIST_X + LIST_W, 22, 100 - LIST_X - LIST_W), opacity: 1 - paneP }}>
                <span><Ico n="inbox" s={2.4} w={1.6} /></span><b>Elige una respuesta</b><em>Todas tus cuentas en una sola bandeja</em>
              </div>
            )}
            {paneP > 0 && (
              <>
                <div className="ub-head" style={{ ...box(37, 4.6, 63, 6.4), opacity: paneP }}>
                  {av(MARTA, 3)}
                  <div style={{ minWidth: 0 }}><b className="ub-hname">Marta Ruiz</b><div className="cf-co">Clínica Sonrisa · Campaña «Clínicas Madrid»</div></div>
                  <span className="ub-lab int big" style={{ marginLeft: "auto", opacity: classified, transform: `scale(${0.8 + 0.2 * classified})` }}><Ico n="spark" s={0.8} />Interesado</span>
                  <span className={`cf-btn ${added ? "ub-in" : "ghost"}`} style={{ width: "10.5cqw", height: "2.6cqw" }}>{added ? <><Ico n="check" s={0.95} w={2.6} />En tu CRM</> : <><Ico n="kanban" s={0.95} />Añadir al CRM</>}</span>
                </div>
                <div className="ub-msg me" style={{ ...box(39.5, 12.4, 58), ...pop(paneP) }}>
                  <div className="cf-row"><b>Tú</b><span className="cf-mut">· Lun 9:02</span></div>
                  <p>Hola Marta, ayudamos a clínicas como Clínica Sonrisa a llenar la agenda con pacientes nuevos cada mes. ¿Te cuento cómo en 10 minutos?</p>
                </div>
                <div className="ub-msg her" style={{ ...box(39.5, 19.6, 58), ...pop(ramp(t, 2650, 3050)) }}>
                  <div className="cf-row">{av(MARTA, 1.8)}<b>Marta Ruiz</b><span className="cf-mut">· ahora</span></div>
                  <p>Hola, sí me interesa. Tenemos 3 clínicas en Madrid y queremos más pacientes. ¿Hablamos esta semana? El jueves por la mañana me va bien.</p>
                </div>
                <div className="ub-ia" style={{ ...box(39.5, 29.6, 58, 3.4), ...pop(iaP) }}>
                  <Ico n="spark" s={1.1} /><b>Funny IA</b><span>Interesada · quiere hablar el jueves por la mañana</span>
                </div>
                <div className="ub-crm" style={{ ...box(39.5, 34.2, 58, 5.2), ...pop(crmP) }}>
                  <span className="cf-ok"><Ico n="check" s={1.1} w={2.8} /></span>
                  <div><b>Añadida a tu CRM en «Interesado»</b><div className="cf-mut">Próximo paso: llamar el jueves a las 10:00 · 1.500 €</div></div>
                  <span className={`cf-btn primary ${pressed(CLICKS[1]) ? "press" : ""}`} style={{ marginLeft: "auto", width: "10cqw", height: "2.7cqw" }}>Ver en CRM<Ico n="arrow" s={0.95} /></span>
                </div>
                <div className="ub-reply" style={{ ...box(39.5, 46.4, 58, 7.4), opacity: paneP }}>
                  <span className="cf-mut">Responder a Marta…</span>
                  <span className="ub-send"><Ico n="send" s={1} /></span>
                </div>
              </>
            )}
          </>
        ) : (
          <>
            <div className="cf-top">
              <b className="cf-h1">CRM</b>
              <span className="cf-tabs"><i className="on">Tablero</i><i>Lista</i></span>
              <span className="cf-search"><Ico n="search" s={1} />Buscar contacto…</span>
            </div>
            {STAGES.map(([lab, c], i) => (
              <div key={lab} className="cf-col" style={box(colX(i), 6.4, 17.5, 49.4)}>
                <div className="cf-colh"><i style={{ background: c }} />{lab}<span className={i === 0 && t >= 6850 && t < 7600 ? "ub-tick" : ""}>{i === 0 ? count : [7, 5, 3, 18][i - 1]}</span></div>
              </div>
            ))}
            {[COL0, COL1, COL2, COL3, COL4].map((list, i) => list.slice(0, 5).map((p, k) => {
              const s = bSlot(i, i === 0 ? k + shiftP : k);
              return card(p.name, p, box(s.x, s.y, CARD_W, CARD_H));
            }))}
            {dropP > 0 && card("marta", MARTA_CARD,
              { ...box(bSlot(0, 0).x, bSlot(0, 0).y, CARD_W, CARD_H), opacity: dropP, transform: `translateY(${(1 - dropP) * -4}cqw) scale(${0.92 + 0.08 * dropP})` },
              `hero ${t < 9800 ? "glow" : ""}`,
              <span className="cf-badge" style={{ opacity: 1 - ramp(t, 9400, 9800) }}><Ico n="mail" s={0.8} />Nuevo · desde Unibox</span>)}
            <div className="cf-pop ub-tip" style={{ ...box(bSlot(0, 0).x + CARD_W + 1.2, 9.4, 21), ...pop(tipP) }}>
              <div className="cf-row"><Ico n="reply" s={1} /><b>Su conversación viene con ella</b></div>
              <div className="cf-mut">«Hola, sí me interesa. Tenemos 3 clínicas en Madrid…»</div>
              <div className="ub-tipnext"><Ico n="phone" s={0.9} />Llamar · jueves 10:00</div>
            </div>
          </>
        )}

        <div className="cf-cursor" style={{ ...box(mx, my), opacity: onCur && !isPhoto ? curP : 0 }}>
          <svg viewBox="0 0 24 24" width="100%" height="100%"><path d="M4 2.5 20 12l-7.2 1.6L9.4 21z" fill="#fff" stroke="#18181B" strokeWidth="1.6" strokeLinejoin="round" /></svg>
          {clicking != null && <i className="cf-click" style={{ transform: `scale(${0.4 + 1.4 * ((t - clicking) / 480)})`, opacity: 1 - (t - clicking) / 480 }} />}
        </div>
      </div>

      <div className="cf-veil" style={{ opacity: veil * 0.85 }} aria-hidden="true" />

      {!isPhoto && (
        <div className="cf-cap" key={scene} aria-live="polite">
          <span className="cf-num">{scene + 1}</span>{UNIBOX_SCENES[scene].title}
        </div>
      )}
      {!isPhoto && <button type="button" className={`cf-play ${playing ? "" : "paused"}`} onClick={(e) => { e.stopPropagation(); toggle(); }} aria-label={playing ? "Pausar el vídeo" : "Reproducir el vídeo"}>
        {playing
          ? <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z" fill="currentColor" /></svg>
          : <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5l11 7-11 7z" fill="currentColor" /></svg>}
      </button>}
      {!isPhoto && <div className="cf-prog" aria-hidden="true"><i style={{ width: `${(t / UNIBOX_TOTAL) * 100}%` }} /></div>}
    </div>
  );
}
