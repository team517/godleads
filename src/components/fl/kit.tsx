import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

/* Piezas del diseño «Funnyleads rebranding» (18-12-2026) para las pantallas que el diseño no trae
   (Inicio, Actividad…): mismas medidas, colores y radios que las del diseño. */

export type FlTone = "green" | "blue" | "violet" | "amber" | "gray" | "red";
const TONES: Record<FlTone, string> = {
  green: "bg-[#E7F6EE] text-[#0C7A4B] dark:bg-emerald-500/15 dark:text-emerald-300",
  blue: "bg-[#EEF0FF] text-[#1D33FD] dark:bg-primary/15 dark:text-primary",
  violet: "bg-[#F1EEFF] text-[#6A1BFD] dark:bg-violet-500/15 dark:text-violet-300",
  amber: "bg-[#FFF4E5] text-[#B45309] dark:bg-amber-500/15 dark:text-amber-300",
  gray: "bg-[#F4F4F5] text-[#52525B] dark:bg-secondary dark:text-muted-foreground",
  red: "bg-[#FDECEC] text-[#B42318] dark:bg-red-500/15 dark:text-red-300",
};

/** Etiqueta de estado: 12 px, seminegrita, pastilla. */
export function FlTag({ tone = "gray", dot, children, className }: { tone?: FlTone; dot?: boolean; children: ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-0.5 text-[12px] font-semibold", TONES[tone], className)}>
      {dot && <span className="h-1.5 w-1.5 rounded-full bg-current" />}
      {children}
    </span>
  );
}

/** Cabecera de página: icono en baldosa azul, título de 30 px y subtítulo; acciones a la derecha. */
export function FlPageHeader({ icon, title, subtitle, actions }: { icon?: ReactNode; title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start gap-4">
      {icon && (
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[14px] bg-[linear-gradient(135deg,#1D33FD,#6A1BFD)] text-white shadow-[0_10px_22px_rgba(29,51,253,.28)]">
          {icon}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <h1 className="text-[30px] font-bold leading-tight tracking-[-0.025em] text-foreground">{title}</h1>
        {subtitle && <p className="mt-1 max-w-[640px] text-[15px] leading-relaxed text-[#3F3F46] dark:text-muted-foreground">{subtitle}</p>}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </div>
  );
}

/** Tarjeta blanca del diseño: radio 16, borde #ECECF2. */
export function FlCard({ className, children, ...rest }: React.HTMLAttributes<HTMLDivElement>) {
  return <div className={cn("rounded-2xl border border-[#ECECF2] bg-card shadow-[0_1px_2px_rgba(20,20,60,.04)] dark:border-border", className)} {...rest}>{children}</div>;
}

/** Pestañas en cápsula gris con contador (como Follow-ups 6 · Reuniones 7 · Embudo 30). */
export function FlTabs<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { value: T; label: string; count?: number | null }[] }) {
  return (
    <div role="tablist" className="inline-flex flex-wrap gap-1 rounded-[14px] bg-[#F1F1F4] p-1 dark:bg-secondary">
      {items.map((it) => {
        const on = it.value === value;
        return (
          <button key={it.value} role="tab" aria-selected={on} type="button" onClick={() => onChange(it.value)}
            className={cn("inline-flex items-center gap-2 rounded-[10px] px-3.5 py-2 text-[14.5px] transition-colors",
              on ? "bg-card font-semibold text-foreground shadow-[0_1px_2px_rgba(0,0,0,.06),0_0_0_1px_#ECECEE] dark:shadow-none" : "font-medium text-[#3F3F46] hover:text-foreground dark:text-muted-foreground")}>
            {it.label}
            {it.count != null && <span className={cn("text-[12px] font-bold", on ? "text-[#1D33FD] dark:text-[#7B87F7]" : "text-[#71717A] dark:text-[#9FA9C2]")}>{it.count}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** Cifra con su etiqueta (las tarjetas pequeñas «Programados 6»). */
export function FlStat({ label, value, hint, accent }: { label: string; value: ReactNode; hint?: ReactNode; accent?: string }) {
  return (
    <FlCard className="px-4 py-3.5">
      <div className="text-[13px] text-[#71717A] dark:text-[#9FA9C2]">{label}</div>
      <div className="mt-0.5 text-[28px] font-bold leading-tight tracking-[-0.02em] tabular-nums" style={accent ? { color: accent } : undefined}>{value}</div>
      {hint && <div className="mt-0.5 text-[12.5px] text-[#71717A] dark:text-[#9FA9C2]">{hint}</div>}
    </FlCard>
  );
}

/** Botón principal del diseño: degradado azul→violeta, pastilla, sombra azul. */
export const FL_BTN_PRIMARY = "inline-flex items-center justify-center gap-2 rounded-xl bg-[linear-gradient(90deg,#1D33FD,#6A1BFD)] px-4 py-2.5 text-[15px] font-semibold text-white shadow-[0_10px_22px_rgba(29,51,253,.28)] transition hover:brightness-110 disabled:opacity-60";
/** Botón secundario: blanco con borde. */
export const FL_BTN_SECONDARY = "inline-flex items-center justify-center gap-2 rounded-xl border border-[#E4E4E7] bg-card px-3.5 py-2 text-[14.5px] font-semibold text-foreground shadow-[0_1px_2px_rgba(0,0,0,.04)] transition hover:bg-secondary dark:border-border";
/** Botón oscuro (el «Ver cómo funciona» / «Recomendar»). */
export const FL_BTN_DARK = "inline-flex items-center justify-center gap-2 rounded-full bg-[#0B0B1E] px-5 py-3 text-[15px] font-semibold text-white transition hover:bg-black dark:hover:bg-[#E9ECF1]";

/** Tarjeta de cifra de Analítica: cuadradito de color, etiqueta de 15 px, cifra de 40 px abajo. */
export function FlKpi({ label, value, dot, delta, deltaColor = "#0C7A4B", note, money, title, busy, muted }: {
  label: string; value: ReactNode; dot: string; delta?: ReactNode; deltaColor?: string; note?: ReactNode; money?: ReactNode; title?: string; busy?: boolean; muted?: boolean;
}) {
  return (
    <div className="flex min-h-[168px] flex-col rounded-[18px] border border-[#E4E4E7] bg-card px-[18px] pb-4 pt-[18px] dark:border-border" aria-busy={busy}>
      <div className="flex items-start gap-2 text-[15px] leading-[1.3] text-[#27272A] dark:text-foreground">
        <span className="mt-[5px] block h-[9px] w-[9px] shrink-0 rounded-[2px]" style={{ background: dot }} />
        <span className="flex-1">{label}</span>
        {title && <span title={title} className="flex h-4 w-4 shrink-0 cursor-help items-center justify-center rounded-full border-[1.5px] border-[#A1A1AA] dark:border-[#424E6C] text-[10px] text-[#71717A] dark:text-[#9FA9C2]">i</span>}
      </div>
      <div className={cn("mt-auto pt-3 font-semibold tracking-[-0.01em]", muted ? "text-[24px] text-[#71717A] dark:text-[#9FA9C2]" : "text-[40px] leading-[1.1] text-[#18181B] dark:text-foreground", busy && "animate-pulse rounded bg-muted text-transparent")}>
        {value}
        {money && <span className="mt-0.5 block text-[17px] font-medium text-[#3F3F46] dark:text-muted-foreground">{money}</span>}
      </div>
      {delta != null && <div className="mt-1 text-[14px]" style={{ color: deltaColor }}>{delta}</div>}
      {note && <div className="text-[14px] text-[#52525B] dark:text-muted-foreground">{note}</div>}
    </div>
  );
}

/** Pestañas en cápsula #F4F4F5 sin contador (Por paso · Actividad · Rebotes). */
export function FlSegment<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { value: T; label: string }[] }) {
  return (
    <div role="tablist" className="inline-flex gap-1 self-start rounded-[14px] bg-[#F4F4F5] p-1 dark:bg-secondary">
      {items.map((it) => (
        <button key={it.value} type="button" role="tab" aria-selected={it.value === value} onClick={() => onChange(it.value)}
          className={cn("rounded-[10px] px-4 py-2 text-[15px]", it.value === value ? "bg-card font-semibold text-[#18181B] shadow-[0_1px_2px_rgba(0,0,0,.08)] dark:text-foreground" : "text-[#3F3F46] hover:text-foreground dark:text-muted-foreground")}>
          {it.label}
        </button>
      ))}
    </div>
  );
}

/** Tabla del diseño: cabecera en mayúsculas 12,5 px, filas de 15 px. */
export const FL_TABLE = {
  wrap: "overflow-x-auto rounded-[14px] border border-[#E4E4E7] bg-card dark:border-border",
  table: "w-full border-collapse text-[15px]",
  th: "whitespace-nowrap border-b border-[#ECECEE] px-4 py-3.5 text-left text-[12.5px] font-bold uppercase tracking-[.04em] text-[#3F3F46] dark:border-border dark:text-muted-foreground",
  td: "border-b border-[#F4F4F5] px-4 py-3.5 text-[#18181B] dark:border-border/60 dark:text-foreground",
};
