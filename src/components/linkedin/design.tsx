// LinkedIn (18-12-2026): piezas comunes del diseño «Funnyleads · LinkedIn» (iconos de trazo, logos,
// botones, chips y el contador ±). Las clases vienen de linkedin-design.css (prefijo lkd-).
import type { CSSProperties, ReactNode } from "react";
import "./linkedin-design.css";
import liLogo from "@/assets/linkedin/linkedin.png";
import gmailLogo from "@/assets/linkedin/gmail.png";

export const LI_LOGO = liLogo;
export const GMAIL_LOGO = gmailLogo;

/** Trazos de los iconos del diseño (viewBox 24). */
export const IC = {
  plus: "M12 5v14M5 12h14",
  back: "M15 18l-6-6 6-6",
  next: "M9 6l6 6-6 6",
  shield: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM9 12l2 2 4-4",
  eye: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  invite: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM19 8v6M22 11h-6",
  check: "M5 12l5 5 9-10",
  msg: "M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z",
  reply: "M9 14L4 9l5-5M4 9h10a6 6 0 0 1 6 6v5",
  dots: "M5 12h.01M12 12h.01M19 12h.01",
  list: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-3.5-3.5",
  upload: "M12 16V4M6 10l6-6 6 6M4 20h16",
  edit: "M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z",
  clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2",
  cond: "M6 3v12M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 9a9 9 0 0 1-9 9",
  flag: "M5 21V4M5 4h11l-2 4 2 4H5",
  mail: "M3 6h18v12H3zM3 7l9 6 9-6",
  follow: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM16 11l2 2 4-4",
  rocket: "M5 15c-1 1-1.5 4-1.5 4s3-.5 4-1.5M9 15l-3-3c1-3 4-8 12-9-1 8-6 11-9 12zM14 9h.01",
  pause: "M8 5v14M16 5v14",
  play: "M7 4l13 8-13 8z",
  gear: "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM19 12l2-1-1-3-2 .2-1.3-1.3.2-2-3-1-1 2h-1.8l-1-2-3 1 .2 2L6.9 7.2 5 7 4 10l2 1v2l-2 1 1 3 2-.2 1.3 1.3-.2 2 3 1 1-2h1.8l1 2 3-1-.2-2 1.3-1.3 2 .2 1-3-2-1z",
  swap: "M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3",
  zoomOut: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-3.5-3.5M8 11h6",
  zoomIn: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-3.5-3.5M11 8v6M8 11h6",
  close: "M6 6l12 12M18 6L6 18",
  braces: "M8 3H7a2 2 0 0 0-2 2v5a2 2 0 0 1-2 2 2 2 0 0 1 2 2v5a2 2 0 0 0 2 2h1M16 21h1a2 2 0 0 0 2-2v-5a2 2 0 0 1 2-2 2 2 0 0 1-2-2V5a2 2 0 0 0-2-2h-1",
  chevron: "M6 9l6 6 6-6",
  trash: "M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13",
  left: "M19 12H5M11 18l-6-6 6-6",
  right: "M5 12h14M13 6l6 6-6 6",
  bookmark: "M6 3h12v18l-6-4-6 4z",
  users: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8",
  refresh: "M21 12a9 9 0 1 1-2.6-6.4M21 3v6h-6",
  link: "M10 13a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 11a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1",
  alert: "M12 3l10 18H2zM12 10v4M12 17h.01",
  key: "M15 7a4 4 0 1 1-3.5 6L5 19.5 3.5 18l1.5-1.5L3.5 15 5 13.5l1.5 1.5 3-3A4 4 0 0 1 15 7z",
  unplug: "M19 5l-3 3M5 19l3-3M9 7l8 8M7 9l-3 3a4 4 0 0 0 6 6l3-3M17 15l3-3a4 4 0 0 0-6-6l-3 3",
  calendar: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  gauge: "M12 15l3-6M4 18a9 9 0 1 1 16 0",
} as const;

export function Ico({ d, size = 16, sw = 1.9, style, className }: { d: string; size?: number; sw?: number; style?: CSSProperties; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={style} className={className}>
      <path d={d} />
    </svg>
  );
}

/** Logo de LinkedIn del diseño (png con esquinas redondeadas). */
export function LiImg({ size = 28, radius = 6, style }: { size?: number; radius?: number; style?: CSSProperties }) {
  return <img src={LI_LOGO} alt="" style={{ width: size, height: size, borderRadius: radius, display: "block", ...style }} />;
}

/** Botón de volver del diseño («‹ LinkedIn», «‹ Plantillas»). */
export function BackBtn({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" className="lkd-ghost" onClick={onClick} style={{ padding: "8px 12px" }}>
      <Ico d={IC.back} />{label}
    </button>
  );
}

export const CHIP = {
  green: { background: "var(--dk-b-e7f6ee)", color: "var(--dk-f-0c7a4b)" },
  amber: { background: "var(--dk-b-fff4e5)", color: "var(--dk-f-b45309)" },
  red: { background: "var(--dk-b-fdecec)", color: "var(--dk-f-b42318)" },
  blue: { background: "var(--dk-b-eef0ff)", color: "var(--dk-f-1d33fd)" },
  violet: { background: "var(--dk-b-f1eeff)", color: "var(--dk-f-6a1bfd)" },
  magenta: { background: "var(--dk-b-fbe5ff)", color: "var(--dk-f-d001fb)" },
  gray: { background: "var(--dk-b-f1f1f5)", color: "var(--dk-f-52525b)" },
  li: { background: "var(--dk-b-e8f3fc)", color: "var(--dk-f-0a66c2)" },
} as const;
export type ChipTone = keyof typeof CHIP;

export function Chip({ tone, children, style }: { tone: ChipTone; children: ReactNode; style?: CSSProperties }) {
  return <span className="lkd-chip" style={{ ...CHIP[tone], ...style }}>{children}</span>;
}

/** El contador − n + del diseño. */
export function Stepper({ value, onChange, min, max, step = 1, label }: { value: number; onChange: (n: number) => void; min: number; max: number; step?: number; label: string }) {
  return (
    <span className="lkd-stp" role="group" aria-label={label}>
      <button type="button" aria-label={`Menos ${label}`} disabled={value <= min} onClick={() => onChange(Math.max(min, value - step))}>−</button>
      <b aria-live="polite">{value}</b>
      <button type="button" aria-label={`Más ${label}`} disabled={value >= max} onClick={() => onChange(Math.min(max, value + step))}>+</button>
    </span>
  );
}

/** Avatar redondo: foto o iniciales. */
export function Avatar({ name, src, size = 34, style }: { name: string; src?: string | null; size?: number; style?: CSSProperties }) {
  const initials = (name || "?").split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  return src
    ? <img src={src} alt="" style={{ width: size, height: size, borderRadius: "50%", objectFit: "cover", display: "block", flex: "none", ...style }} />
    : <span aria-hidden style={{ width: size, height: size, borderRadius: "50%", background: "var(--dk-b-eef0ff)", color: "var(--dk-f-1d33fd)", fontWeight: 700, fontSize: Math.round(size / 2.8), display: "flex", alignItems: "center", justifyContent: "center", flex: "none", ...style }}>{initials}</span>;
}

/** Número a la española. */
export const nf = (v: number) => (Number(v) || 0).toLocaleString("es-ES");
/** Porcentaje con un decimal («39,8%»), o «—» sin base. */
export const pct1 = (a: number, b: number) => (b > 0 ? `${((a / b) * 100).toLocaleString("es-ES", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%` : "—");
