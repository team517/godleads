// Billete de Funny Coins (19-12-2026), calcado del diseño «Funnyleads-funny-coins-portal».
// · <FunnyBill size>: billete plano pequeño (barra lateral, pastilla de saldo, precios, costes).
// · <FunnyBillBig>: billete grande con la onda en S (el mismo SVG cortado en 10 tiras con skewY) y,
//   si se pide, el fajo: capas de papel debajo y la faja «10K / 25K / 100K».
// Los id de los SVG son únicos por billete (useId), así se pueden pintar muchos en la misma página.
import { useId, type CSSProperties, type ReactNode } from "react";
import "./funny-coins.css";

const LOGO = "/brand/funny-logo-f.webp";
const W = 120, H = 64; // viewBox del billete

const uid = (raw: string, pre: string) => `${pre}${raw.replace(/[^a-zA-Z0-9_-]/g, "")}`;

/** Definiciones comunes (papel, guilloché, óvalo, brillo, filtros del logo y silueta ondulada). */
function BillDefs({ id }: { id: string }) {
  return (
    <defs>
      <linearGradient id={`${id}p`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#EEF5EA" /><stop offset=".55" stopColor="#DCE9D6" /><stop offset="1" stopColor="#C8DCC1" /></linearGradient>
      <pattern id={`${id}g`} width="8" height="5" patternUnits="userSpaceOnUse"><path d="M0 2.5 Q2 0 4 2.5 T8 2.5" fill="none" stroke="#6F9B6A" strokeWidth=".35" opacity=".55" /></pattern>
      <radialGradient id={`${id}o`} cx=".5" cy=".42" r=".6"><stop offset="0" stopColor="#F4FAF1" /><stop offset="1" stopColor="#C9DDC2" /></radialGradient>
      <linearGradient id={`${id}f`} x1="0" y1="0" x2="1" y2="0"><stop offset="0" stopColor="#FFF" stopOpacity=".18" /><stop offset=".45" stopColor="#FFF" stopOpacity="0" /><stop offset="1" stopColor="#000" stopOpacity=".08" /></linearGradient>
      <filter id={`${id}l`} colorInterpolationFilters="sRGB"><feColorMatrix type="matrix" values="0 0 0 0 .19  0 0 0 0 .42  0 0 0 0 .24  0 0 0 1 0" /></filter>
      <filter id={`${id}w`} colorInterpolationFilters="sRGB"><feColorMatrix type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 .9 0" /></filter>
      <clipPath id={`${id}c`}><path d="M1 4 Q30 0.5 60 3 Q90 5.5 119 2 L119 60 Q90 63.5 60 61 Q30 58.5 1 62 Z" /></clipPath>
    </defs>
  );
}

/** Dibujo del billete (sin <defs>). `rich` = el grande, con textos; `tag` = faja del fajo. */
function BillArt({ id, rich, tag }: { id: string; rich?: boolean; tag?: string }) {
  const u = (k: string) => `url(#${id}${k})`;
  return (
    <g clipPath={u("c")}>
      <rect width={W} height={H} fill={u("p")} />
      <rect width={W} height={H} fill={u("g")} />
      <rect x="4.5" y="6" width="111" height="52.5" rx="3" fill="none" stroke="#3F6B41" strokeWidth="1.3" />
      <rect x="7" y="8.4" width="106" height="47.7" rx="2" fill="none" stroke="#6F9B6A" strokeWidth=".5" strokeDasharray="1 .8" />
      <g fill="none" stroke="#6F9B6A" strokeWidth=".45" opacity=".8"><circle cx="13" cy="13.5" r="5.5" /><circle cx="107" cy="13.5" r="5.5" /><circle cx="13" cy="52.5" r="5.5" /><circle cx="107" cy="52.5" r="5.5" /></g>
      <g transform="translate(26 32)">
        <polygon points="0,-6.5 1.5,-3.6 4.6,-4.6 3.6,-1.5 6.5,0 3.6,1.5 4.6,4.6 1.5,3.6 0,6.5 -1.5,3.6 -4.6,4.6 -3.6,1.5 -6.5,0 -3.6,-1.5 -4.6,-4.6 -1.5,-3.6" fill="#E6F2E1" stroke="#3F6B41" strokeWidth=".6" />
        <circle r="3" fill="none" stroke="#3BAA6A" strokeWidth=".6" />
      </g>
      <ellipse cx="60" cy="32" rx="17" ry="19.5" fill={u("o")} stroke="#3F6B41" strokeWidth="1.6" />
      <ellipse cx="60" cy="32" rx="14.2" ry="16.6" fill="none" stroke="#6F9B6A" strokeWidth=".5" strokeDasharray=".9 .7" />
      <image href={LOGO} x="48.6" y="21.2" width="23" height="23" filter={u("w")} transform="translate(.55 .65)" />
      <image href={LOGO} x="48.6" y="21.2" width="23" height="23" filter={u("l")} />
      {rich && (
        <>
          <text x="60" y="12.6" textAnchor="middle" fontFamily="Georgia,serif" fontSize="6.2" fontWeight="700" letterSpacing="1.4" fill="#335E37">FUNNY COINS</text>
          <rect x="40" y="51.5" width="40" height="6" rx="1.2" fill="#D6E6D1" stroke="#3F6B41" strokeWidth=".6" />
          <text x="60" y="56.2" textAnchor="middle" fontFamily="Georgia,serif" fontSize="4.2" fontWeight="700" letterSpacing=".9" fill="#335E37">FUNNYLEADS</text>
          <text x="98" y="38" textAnchor="middle" fontFamily="Georgia,serif" fontSize="11" fontWeight="700" fill="none" stroke="#3BAA6A" strokeWidth=".5" opacity=".7">FC</text>
          <g fill="#335E37" fontFamily="Georgia,serif" fontWeight="700" fontSize="7" textAnchor="middle"><text x="13" y="16">F</text><text x="107" y="16">F</text><text x="13" y="55">F</text><text x="107" y="55">F</text></g>
        </>
      )}
      {tag && (
        <>
          <rect x="82" y="-2" width="15" height="68" fill="#F1E6C4" stroke="#B9A574" strokeWidth=".5" />
          <rect x="82" y="-2" width="15" height="68" fill={u("g")} opacity=".5" />
          <text x="89.5" y="32" textAnchor="middle" dominantBaseline="middle" transform="rotate(-90 89.5 32)" fontFamily="Georgia,serif" fontSize="7" fontWeight="700" letterSpacing=".8" fill="#6B5A2E">{tag}</text>
        </>
      )}
      <rect width={W} height={H} fill={u("f")} />
    </g>
  );
}

const smallShadow = (size: number) =>
  size >= 50 ? "0 2px 5px" : size >= 40 ? "0 2px 4px" : size >= 28 ? "0 1px 3px" : "0 1px 2px";

/** Billete plano pequeño. `size` = ancho en px (alto = 64/120). `shine` = el brillo que lo cruza. */
export function FunnyBill({ size = 35, shine = true, className, style }: { size?: number; shine?: boolean; className?: string; style?: CSSProperties }) {
  const id = uid(useId(), "fcb");
  const h = Math.round((size * H) / W);
  const bill = (
    <span className={shine ? undefined : className} style={{ position: "relative", width: size, height: h, flex: "none", display: "inline-flex", overflow: "hidden", filter: `drop-shadow(${smallShadow(size)} rgba(30,70,40,.28))`, ...(shine ? null : style) }}>
      <svg viewBox={`0 0 ${W} ${H}`} width={size} height={h} aria-hidden="true" style={{ display: "block", overflow: "visible" }}>
        <BillDefs id={id} />
        <BillArt id={id} />
      </svg>
    </span>
  );
  return shine ? <span className={`fc-shine${className ? ` ${className}` : ""}`} style={style}>{bill}</span> : bill;
}

/* Onda en S: 10 tiras; la altura de cada tira sigue un seno de amplitud 0,11·alto (como el diseño),
   y cada tira se inclina con la pendiente hasta la siguiente. Las que bajan se aclaran y las que
   suben se oscurecen un poco. */
const N = 10;
function wave(w: number, h: number) {
  const step = w / N;
  const amp = h * 0.11;
  const raw = Array.from({ length: N }, (_, i) => amp * Math.sin((2 * Math.PI * i) / N - (20 * Math.PI) / 180));
  const min = Math.min(...raw);
  const y = raw.map((v) => v - min);
  const slopes = y.map((v, i) => (y[(i + 1) % N] - v) / step);
  const maxS = Math.max(...slopes.map(Math.abs));
  return {
    step,
    rise: Math.max(...y),
    strips: y.map((top, i) => {
      const n = slopes[i] / maxS;
      return {
        left: i * step,
        top,
        skew: (Math.atan(slopes[i]) * 180) / Math.PI,
        shade: n > 0 ? `rgba(255,255,255,${(n * 0.32).toFixed(3)})` : `rgba(20,60,30,${(-n * 0.14).toFixed(3)})`,
      };
    }),
  };
}

const PAPER: CSSProperties = { display: "block", width: "100%", height: "100%", background: "linear-gradient(180deg, var(--dk-b-ddead7), var(--dk-b-bfd5b7))", boxShadow: "inset 0 1px 0 var(--dk-s-7fa37a), inset 0 -1px 0 var(--dk-s-7fa37a)" };

/**
 * Billete grande con onda (cabecera y tienda). `w`×`h` = tamaño del billete; `layers` = capas de
 * papel del fajo (cada una 3 px más abajo); `tag` = texto de la faja; `bob` = flota suavemente.
 */
export function FunnyBillBig({ w = 77, h = 41, layers = 0, tag, bob = false, shadow = "0 5px 8px" }: { w?: number; h?: number; layers?: number; tag?: string; bob?: boolean; shadow?: string }) {
  const id = uid(useId(), "fcB");
  const { step, rise, strips } = wave(w, h);
  const boxH = Math.round(h + rise + layers * 3);
  const layer = (key: string | number, off: number, content: ReactNode) =>
    strips.map((s, i) => (
      <span key={`${key}-${i}`} style={{ position: "absolute", left: s.left, top: s.top + off, width: step + 0.6, height: h, overflow: "hidden", transformOrigin: "left top", transform: `skewY(${s.skew.toFixed(2)}deg)` }}>
        <span style={{ position: "absolute", left: -s.left, top: 0, width: w, height: h, display: "block" }}>{content}</span>
        <span style={{ position: "absolute", inset: 0, background: s.shade }} />
      </span>
    ));
  const art = (
    <svg viewBox={`0 0 ${W} ${H}`} width={w} height={h} aria-hidden="true" style={{ display: "block", overflow: "visible" }}>
      <BillArt id={id} rich tag={tag} />
    </svg>
  );
  return (
    <span className={bob ? "fc-big fc-bob" : "fc-big"} style={{ width: w, height: boxH, filter: `drop-shadow(${shadow} rgba(30,70,40,.3))` }}>
      <svg width="0" height="0" aria-hidden="true" style={{ position: "absolute", width: 0, height: 0, overflow: "hidden" }}><BillDefs id={id} /></svg>
      <span style={{ position: "absolute", inset: 0, transform: "rotate(-5deg)" }}>
        {Array.from({ length: layers }, (_, j) => layer(j, (layers - j) * 3, <span style={PAPER} />))}
        {layer("top", 0, art)}
      </span>
    </span>
  );
}

/** El fajo que toca a cada pack de la tienda (como en el diseño: 1 billete, 4, 8 y 14 capas). */
export function PackBills({ coins, tag }: { coins: number; tag?: string }) {
  if (coins >= 100_000) return <FunnyBillBig w={80} h={43} layers={14} tag={tag} bob />;
  if (coins >= 25_000) return <FunnyBillBig layers={8} tag={tag} bob />;
  if (coins >= 10_000) return <FunnyBillBig layers={4} tag={tag} bob />;
  return <FunnyBillBig bob />;
}
