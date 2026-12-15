import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { SCORE_LEVEL, type LeadScore } from "@/lib/lead-score";

const PILL = { high: "bg-success/12 text-success", medium: "bg-muted text-foreground/70", low: "bg-warning/15 text-warning" } as const;
const BAR = { high: "bg-success", medium: "bg-success", low: "bg-warning" } as const;
const NUM = { high: "text-success", medium: "text-foreground/80", low: "text-warning" } as const;

function when(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "" : d.toLocaleDateString("es-ES", { day: "numeric", month: "short", year: d.getFullYear() !== new Date().getFullYear() ? "2-digit" : undefined });
}

/** Barras + etiqueta Alto/Medio/Bajo; al pulsar, el desglose con el historial del contacto. */
export function LeadScoreCell({ score }: { score: LeadScore | null }) {
  if (!score) {
    return (
      <span className="inline-flex items-center gap-2.5" aria-label="Calculando puntuación">
        <span className="flex items-end gap-[2px]" aria-hidden>{[1, 2, 3].map((i) => <span key={i} className="w-[4px] rounded-sm bg-muted-foreground/20" style={{ height: 5 + i * 4 }} />)}</span>
        <span className="h-6 w-16 animate-pulse rounded-full bg-muted" />
      </span>
    );
  }
  const meta = SCORE_LEVEL[score.level];
  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" className="group inline-flex items-center gap-2.5 rounded-md py-0.5 pr-1 text-sm" title={`Puntuación ${score.score} de 100`}
          aria-label={`Puntuación ${meta.label}, ${score.score} de 100. Ver historial`}>
          <span className="flex items-end gap-[2px]" aria-hidden>
            {[1, 2, 3].map((i) => <span key={i} className={`w-[4px] rounded-sm ${i <= meta.bars ? BAR[score.level] : "bg-muted-foreground/25"}`} style={{ height: 5 + i * 4 }} />)}
          </span>
          <span className={`rounded-full px-2.5 py-0.5 text-[13px] font-medium transition-shadow group-hover:ring-2 group-hover:ring-primary/20 ${PILL[score.level]}`}>{meta.label}</span>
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
              <span className={`w-9 flex-shrink-0 text-right text-xs font-semibold tabular-nums ${r.points > 0 ? "text-success" : r.points < 0 ? "text-destructive" : "text-muted-foreground"}`}>
                {r.points > 0 ? `+${r.points}` : r.points < 0 ? r.points : "·"}
              </span>
            </li>
          ))}
        </ul>
        <p className="border-t border-border/60 px-3 py-2 text-[11px] leading-snug text-muted-foreground">
          Parte de 40. Responder suma mucho; rebotar o darse de baja resta. Se recalcula con cada envío.
        </p>
      </PopoverContent>
    </Popover>
  );
}
