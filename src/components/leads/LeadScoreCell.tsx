import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { SCORE_LEVEL, type LeadScore } from "@/lib/lead-score";

const BAR = { high: "bg-emerald-500", medium: "bg-emerald-500", low: "bg-amber-400" } as const;
const PILL = { high: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300", medium: "bg-muted text-foreground/80", low: "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300" } as const;
const NUM = { high: "text-emerald-600 dark:text-[#6FF6CC]", medium: "text-foreground/80", low: "text-amber-600 dark:text-[#F6BB76]" } as const;

function when(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "" : d.toLocaleDateString("es-ES", { day: "numeric", month: "short", year: d.getFullYear() !== new Date().getFullYear() ? "2-digit" : undefined });
}

function Bars({ bars, level }: { bars: number; level: keyof typeof BAR | null }) {
  return (
    <span className="flex items-end gap-[2px]" aria-hidden>
      {[1, 2, 3].map((i) => <span key={i} className={`w-[3px] rounded-[1px] ${level && i <= bars ? BAR[level] : "bg-muted-foreground/25"}`} style={{ height: 4 + i * 3 }} />)}
    </span>
  );
}

/** Barras + etiqueta Alto/Medio/Bajo en píldora; al pulsar, el desglose con el historial. */
export function LeadScoreCell({ score, campaigns = [] }: { score: LeadScore | null; campaigns?: string[] }) {
  if (!score) return <span className="inline-flex items-center gap-2" aria-label="Calculando puntuación"><Bars bars={0} level={null} /><span className="h-6 w-14 animate-pulse rounded-full bg-muted" /></span>;
  const meta = SCORE_LEVEL[score.level];
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" className="group inline-flex items-center gap-2 rounded-full" title={`Puntuación ${score.score} de 100`}
          aria-label={`Puntuación ${meta.label}, ${score.score} de 100. Ver historial`}>
          <Bars bars={meta.bars} level={score.level} />
          <span className={`rounded-full px-2.5 py-[3px] text-[14px] font-medium leading-5 transition-shadow group-hover:ring-2 group-hover:ring-primary/20 ${PILL[score.level]}`}>{meta.label}</span>
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-0">
        <div className="flex items-center justify-between border-b border-border/60 px-3 py-2">
          <span className="text-sm font-semibold">Puntuación</span>
          <span className={`text-sm font-bold ${NUM[score.level]}`}>{score.score}<span className="text-xs font-normal text-muted-foreground"> / 100</span></span>
        </div>
        <ul className="max-h-72 overflow-y-auto py-1">
          {score.reasons.map((r, i) => (
            <li key={i} className="flex items-center gap-2 px-3 py-1.5 text-[13px]">
              <span className="min-w-0 flex-1 truncate">{r.label}</span>
              {r.when && <span className="flex-shrink-0 text-[11px] text-muted-foreground">{when(r.when)}</span>}
              <span className={`w-9 flex-shrink-0 text-right text-xs font-semibold tabular-nums ${r.points > 0 ? "text-emerald-600 dark:text-[#6FF6CC]" : r.points < 0 ? "text-destructive" : "text-muted-foreground"}`}>
                {r.points > 0 ? `+${r.points}` : r.points < 0 ? r.points : "·"}
              </span>
            </li>
          ))}
          {campaigns.length > 0 && <li className="px-3 py-1.5 text-[13px] text-muted-foreground">En campaña: <span className="text-foreground">{campaigns.join(", ")}</span></li>}
        </ul>
        <p className="border-t border-border/60 px-3 py-2 text-[11px] leading-snug text-muted-foreground">
          Parte de 40. Responder suma mucho; rebotar o darse de baja resta. Se recalcula con cada envío.
        </p>
      </PopoverContent>
    </Popover>
  );
}
