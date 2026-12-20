import type { ComponentType, ReactNode } from "react";
import { SparkMark } from "@/components/linkedin/BrandMarks";

/* Piezas comunes de los apartados de canales (LinkedIn, WhatsApp), con el diseño de 30-11-2026:
   cabecera con logo grande y onda de fondo, pestañas subrayadas, tarjetas de números e ilustración
   para los estados vacíos. */

/** Onda suave morada detrás de la cabecera (decorativa). */
function Wave() {
  return (
    <svg aria-hidden className="pointer-events-none absolute -top-6 right-0 h-[190px] w-[68%] max-w-[900px] sm:-top-10" viewBox="0 0 900 200" preserveAspectRatio="none">
      <defs>
        <linearGradient id="channel-wave" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#c4b5fd" stopOpacity="0" />
          <stop offset="0.45" stopColor="#c4b5fd" stopOpacity="0.32" />
          <stop offset="1" stopColor="#a78bfa" stopOpacity="0.14" />
        </linearGradient>
      </defs>
      <path d="M0 200 C 220 200 300 30 520 22 S 800 110 900 40 L 900 200 Z" fill="url(#channel-wave)" />
    </svg>
  );
}

export function ChannelHeader({ logo, title, subtitle, action }: { logo: ReactNode; title: string; subtitle: string; action?: ReactNode }) {
  return (
    <div className="relative">
      <Wave />
      <div className="relative flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-4 sm:gap-5">
          <span className="flex-shrink-0">{logo}</span>
          <div className="min-w-0">
            <h1 className="text-[28px] font-bold leading-tight tracking-tight text-[#16122e] dark:text-foreground sm:text-[36px]">{title}</h1>
            <p className="text-sm text-slate-600 dark:text-muted-foreground sm:text-lg">{subtitle}</p>
          </div>
        </div>
        {action}
      </div>
    </div>
  );
}

/** Botón principal morado (Nueva campaña). */
export const PRIMARY_BTN = "h-12 gap-2.5 rounded-xl bg-gradient-to-r from-violet-600 to-purple-600 px-7 text-base font-semibold text-white shadow-lg shadow-violet-500/35 hover:from-violet-700 hover:to-purple-700";

/** Pestañas subrayadas (Campañas · Números/Cuentas). */
export const CHANNEL_TAB_LIST = "h-auto gap-6 rounded-none bg-transparent p-0";
export const CHANNEL_TAB = "relative gap-2 rounded-none bg-transparent px-1 pb-3 pt-1 text-[17px] font-medium text-slate-600 shadow-none transition-colors hover:text-foreground data-[state=active]:bg-transparent data-[state=active]:font-semibold data-[state=active]:text-violet-700 data-[state=active]:shadow-none after:absolute after:inset-x-0 after:-bottom-px after:h-[3px] after:rounded-full after:bg-transparent data-[state=active]:after:bg-violet-600 dark:text-muted-foreground dark:data-[state=active]:text-violet-300";
export function TabCount({ n }: { n: number }) {
  return <span className="rounded-md bg-violet-100 px-2 py-0.5 text-sm font-semibold tabular-nums text-violet-700 dark:bg-violet-500/15 dark:text-violet-300">{n}</span>;
}

/** Tarjeta de un número (Hoy, Conversaciones…). */
export function ChannelStat({ icon: Icon, label, value, sub, dot }: { icon: ComponentType<{ className?: string }>; label: string; value: string; sub?: string; dot?: boolean }) {
  return (
    <div className="flex flex-col items-start gap-2.5 rounded-2xl border border-slate-200/80 bg-white px-4 py-4 shadow-sm dark:border-border dark:bg-card sm:flex-row sm:gap-4 sm:px-5 sm:py-5">
      <span className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl bg-violet-100/70 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300 sm:h-14 sm:w-14"><Icon className="h-5 w-5 sm:h-6 sm:w-6" /></span>
      <div className="min-w-0">
        <p className="truncate text-[15px] font-medium text-[#16122e] dark:text-foreground sm:text-[17px]">{label}</p>
        <p className="mt-0.5 flex items-center gap-2 text-2xl font-bold leading-tight tabular-nums text-[#16122e] dark:text-foreground sm:text-[30px]">
          {value}{dot && <span className="h-3 w-3 rounded-full bg-emerald-500 shadow-[0_0_0_4px_rgba(16,185,129,0.15)]" aria-hidden />}
        </p>
        {sub && <p className="text-xs leading-snug text-slate-500 dark:text-muted-foreground sm:text-[15px]">{sub}</p>}
      </div>
    </div>
  );
}

const FLOAT = "absolute flex items-center justify-center rounded-2xl border border-white/90 dark:border-[rgba(41,48,66,0.9)] bg-gradient-to-br from-white/95 to-violet-100/80 text-violet-600 dark:text-[#AA80F3] shadow-[0_14px_30px_-12px_rgba(109,40,217,0.45)] backdrop-blur dark:from-white/90 dark:to-violet-200/80";

/** Ilustración: el logo del canal en grande (tile 3D) sobre una órbita, con iconos flotando. */
export function ChannelHero({ tile, icons }: { tile: ReactNode; icons: [ComponentType<{ className?: string }>, ComponentType<{ className?: string }>, ComponentType<{ className?: string }>] }) {
  const [A, B, C] = icons;
  return (
    <div className="relative mx-auto h-[250px] w-full max-w-[420px] select-none" aria-hidden>
      <div className="absolute left-1/2 top-1/2 h-48 w-80 -translate-x-1/2 -translate-y-1/2 rounded-full bg-violet-400/25 dark:bg-[rgba(167,139,250,0.375)] blur-3xl" />
      <div className="absolute left-1/2 top-[56%] h-[150px] w-[360px] max-w-[96%] -translate-x-1/2 -translate-y-1/2 -rotate-[8deg] rounded-[50%] border-2 border-white/80 bg-gradient-to-b from-violet-100/70 to-violet-200/40 shadow-[0_18px_50px_-14px_rgba(139,92,246,0.5)] dark:border-white/10 dark:from-violet-500/10 dark:to-violet-500/5" />
      <div className="absolute left-1/2 top-[56%] h-[96px] w-[230px] -translate-x-1/2 -translate-y-1/2 -rotate-[8deg] rounded-[50%] border border-white/70 bg-white/30 dark:border-white/10" />
      <div className="absolute left-1/2 top-[48%] -translate-x-1/2 -translate-y-1/2 -rotate-[6deg]">{tile}</div>
      <span className={`${FLOAT} left-[16%] top-[4%] h-16 w-16 -rotate-[10deg]`}><A className="h-8 w-8" /></span>
      <span className={`${FLOAT} bottom-[12%] left-[10%] h-[60px] w-[60px] rotate-[6deg]`}><B className="h-7 w-7" /></span>
      <span className={`${FLOAT} bottom-[22%] right-[6%] h-[68px] w-[68px] rotate-[8deg]`}><C className="h-8 w-8" /></span>
      <SparkMark size={30} className="absolute right-[18%] top-[8%]" />
      <SparkMark size={22} className="absolute bottom-[4%] left-[38%]" />
    </div>
  );
}

/** Baldosa 3D del logo (verde WhatsApp, azul LinkedIn…). */
export function LogoTile({ children, from, to, glow }: { children: ReactNode; from: string; to: string; glow: string }) {
  return (
    <span className="relative flex h-[150px] w-[150px] items-center justify-center rounded-[38px] text-white" style={{ background: `linear-gradient(145deg, ${from}, ${to})`, boxShadow: `0 10px 0 -2px ${to}, 0 28px 50px -12px ${glow}` }}>
      <span className="absolute inset-0 rounded-[38px] bg-gradient-to-br from-white/35 via-transparent to-transparent" />
      <span className="relative">{children}</span>
    </span>
  );
}

/** Bloque grande para estados vacíos: ilustración a la izquierda y texto con botones a la derecha. */
export function ChannelEmpty({ hero, icon: Icon, title, text, children }: { hero: ReactNode; icon: ComponentType<{ className?: string }>; title: string; text: ReactNode; children?: ReactNode }) {
  return (
    <div className="grid items-center gap-8 rounded-3xl border border-slate-200/80 bg-white/70 px-5 py-8 shadow-sm dark:border-border dark:bg-card/70 sm:px-10 sm:py-12 lg:grid-cols-[1fr_auto_1.15fr]">
      <div>{hero}</div>
      <div className="hidden h-48 w-px bg-slate-200 dark:bg-border lg:block" aria-hidden />
      <div className="text-center lg:text-left">
        <span className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-violet-100/80 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300 lg:mx-0"><Icon className="h-8 w-8" /></span>
        <h2 className="text-2xl font-bold tracking-tight text-[#16122e] dark:text-foreground sm:text-[30px]">{title}</h2>
        <div className="mx-auto mt-3 max-w-lg text-base leading-relaxed text-slate-600 dark:text-muted-foreground sm:text-lg lg:mx-0">{text}</div>
        {children && <div className="mt-7 flex flex-wrap justify-center gap-3 lg:justify-start">{children}</div>}
      </div>
    </div>
  );
}

/** Mientras carga la primera vez: la forma de la página (pestañas, 4 tarjetas y el bloque grande),
 *  para que no se vea la pantalla vacía ni un "aún no tienes nada" que luego cambia. */
export function ChannelSkeleton() {
  const bar = "animate-pulse rounded-lg bg-slate-200/70 dark:bg-muted";
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Cargando">
      <div className="flex gap-6 pb-3"><div className={`${bar} h-6 w-24`} /><div className={`${bar} h-6 w-24`} /></div>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white px-5 py-5 shadow-sm dark:border-border dark:bg-card sm:flex-row">
            <div className={`${bar} h-11 w-11 flex-shrink-0 rounded-xl sm:h-14 sm:w-14`} />
            <div className="flex-1 space-y-2"><div className={`${bar} h-4 w-2/3`} /><div className={`${bar} h-7 w-1/3`} /><div className={`${bar} h-3 w-3/4`} /></div>
          </div>
        ))}
      </div>
      <div className={`${bar} h-[300px] w-full rounded-3xl`} />
    </div>
  );
}
