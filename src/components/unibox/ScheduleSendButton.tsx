import { useMemo, useState } from "react";
import { CalendarClock, ChevronDown, Clock, Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { fromInputs, scheduleError, schedulePresets, shortWhen, toDateInput, toTimeInput } from "@/lib/schedule-send";

/**
 * "Programar" junto a "Responder" (27-11-2026): opciones rápidas con su fecha real y, debajo, un
 * día y una hora a elegir. Al elegir, `onSchedule` guarda la respuesta y el hilo la enseña como
 * "Se enviará …".
 */
export function ScheduleSendButton({ disabled, busy, onSchedule, note, triggerClassName }: {
  disabled: boolean;
  busy: boolean;
  onSchedule: (when: Date) => Promise<boolean>;
  /** Texto de ayuda de abajo (por defecto, el de los correos). */
  note?: string;
  triggerClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => new Date());
  const presets = useMemo(() => schedulePresets(now), [now]);
  const [date, setDate] = useState("");
  const [time, setTime] = useState("09:00");
  const custom = fromInputs(date, time);
  const customError = date ? scheduleError(custom, now) : null;

  const pick = async (when: Date) => {
    if (await onSchedule(when)) setOpen(false);
  };

  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          const n = new Date();
          setNow(n);
          if (!date) { const t = new Date(n); t.setDate(t.getDate() + 1); setDate(toDateInput(t)); setTime("09:00"); }
        }
      }}
    >
      <PopoverTrigger asChild>
        <Button variant="outline" size="sm" className={triggerClassName || "h-8 gap-1.5 text-xs"} disabled={disabled || busy} title="Programar el envío para más tarde">
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CalendarClock className="h-3.5 w-3.5" />}
          <span className="hidden sm:inline">Programar</span>
          <ChevronDown className="h-3 w-3 opacity-60" />
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-80 max-w-[calc(100vw-1.5rem)] p-2" align="end" side="top">
        <p className="mb-1.5 px-1 text-xs font-medium">Programar envío</p>
        <div className="space-y-0.5">
          {presets.map((p) => (
            <button
              key={p.key}
              type="button"
              disabled={busy}
              onClick={() => void pick(p.at)}
              className="flex w-full items-center gap-2 rounded px-2 py-1.5 text-left text-sm transition-colors hover:bg-muted disabled:opacity-50"
            >
              <Clock className="h-3.5 w-3.5 flex-shrink-0 text-muted-foreground" />
              <span className="flex-1">{p.label}</span>
              <span className="text-[11px] tabular-nums text-muted-foreground">{shortWhen(p.at)}</span>
            </button>
          ))}
        </div>
        <div className="my-2 border-t" />
        <p className="mb-1.5 px-1 text-[11px] font-medium text-muted-foreground">Elegir día y hora</p>
        <div className="flex gap-1.5 px-1">
          <Input type="date" value={date} min={toDateInput(now)} onChange={(e) => setDate(e.target.value)} className="h-8 flex-1 text-xs" aria-label="Día" />
          <Input type="time" value={time} onChange={(e) => setTime(e.target.value)} className="h-8 w-[5.5rem] text-xs" aria-label="Hora" />
        </div>
        {customError && <p className="mt-1.5 px-1 text-[11px] text-destructive">{customError}</p>}
        <Button
          size="sm"
          className="mt-2 h-8 w-full gap-1.5 text-xs"
          disabled={busy || !custom || !!customError}
          onClick={() => custom && void pick(custom)}
        >
          <CalendarClock className="h-3.5 w-3.5" />
          {custom && !customError ? `Programar para ${shortWhen(custom)}` : "Programar"}
        </Button>
        <p className="mt-2 px-1 text-[10px] leading-snug text-muted-foreground">
          {note || "Sale a esa hora desde el mismo buzón, con tu firma, adjuntos y el hilo, como si pulsaras Responder."} Hora de tu ordenador ({toTimeInput(now)} ahora).
        </p>
      </PopoverContent>
    </Popover>
  );
}
