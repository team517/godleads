import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CalendarClock, ChevronLeft, ChevronRight, Clock, Loader2, Rocket } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import {
  type CampaignStart, defaultStart, firstSend, isSendDay, longWhen, monthCells, monthName, myZone, sendSchedule, shiftMonth, startError, startPresets, untilStart, zonedTime, zoneName,
} from "@/lib/campaign-start";
import { addDays, dayIn, inZone } from "../../../supabase/functions/_shared/booking";
import "./campaigns-design.css";

/* «Programar campaña» (28-12-2026): qué día y a qué hora arranca sola. Se elige en la hora de quien mira;
   abajo se dice, en una frase, cuándo empieza y cuándo saldrán de verdad los primeros correos. */

const WEEK = ["L", "M", "X", "J", "V", "S", "D"];
const HOURS = ["08:00", "09:00", "10:00", "12:00", "16:00", "18:00"];

export default function CampaignStartDialog({ open, onOpenChange, campaign, start, onSave, onCancelStart }: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  campaign: any;
  start: CampaignStart | null;
  /** true = guardado (se cierra). */
  onSave: (t: number) => Promise<boolean>;
  onCancelStart: () => Promise<boolean>;
}) {
  const [cfg, setCfg] = useState<any>(campaign);
  const s = useMemo(() => sendSchedule(cfg), [cfg]);
  const tz = useMemo(myZone, []);
  const [day, setDay] = useState("");
  const [time, setTime] = useState("09:00");
  const [month, setMonth] = useState("2026-01");
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState<"save" | "cancel" | null>(null);

  // El horario se relee al abrir: en «Opciones» se guarda aparte y la campaña de la lista puede ir atrasada.
  useEffect(() => {
    if (!open) return;
    let alive = true;
    setCfg(campaign); setTouched(false); setBusy(null);
    void supabase.from("campaigns").select("timezone, send_days, send_start_hour, send_end_hour").eq("id", campaign.id).maybeSingle()
      .then(({ data }) => { if (alive && data) setCfg(data); });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, campaign.id]);

  // Lo ya programado, o el próximo día de envío. Lo que la persona ha tocado no se le cambia.
  useEffect(() => {
    if (!open || touched) return;
    const at = start?.status === "scheduled" ? inZone(Date.parse(start.run_at), tz) : defaultStart(s, tz);
    setDay(at.day); setTime(at.time); setMonth(at.day.slice(0, 7));
  }, [open, touched, start, s, tz]);

  const now = Date.now();
  const today = inZone(now, tz).day, last = addDays(today, 365);
  const t = zonedTime(day, time, tz);
  const problem = startError(t, now);
  const first = t !== null && !problem ? firstSend(t, s) : null;
  const cells = useMemo(() => monthCells(month), [month]);
  const there = t !== null && !problem && inZone(t, tz).time !== inZone(t, s.tz).time ? inZone(t, s.tz).time.replace(/^0/, "") : null;

  const pick = (d: string) => { setTouched(true); setDay(d); setMonth(d.slice(0, 7)); };
  const pickTime = (v: string) => { setTouched(true); setTime(v); };
  const save = async () => {
    if (t === null || problem || busy) return;
    setBusy("save");
    if (await onSave(t)) onOpenChange(false);
    setBusy(null);
  };
  const quit = async () => {
    setBusy("cancel");
    if (await onCancelStart()) onOpenChange(false);
    setBusy(null);
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!busy) onOpenChange(v); }}>
      <DialogContent className="fc-root fc-st max-h-[calc(100dvh-24px)] w-[calc(100vw-24px)] max-w-[720px] gap-0 overflow-y-auto border-0 p-0 sm:rounded-[26px]">
        <div className="fc-st-h">
          <span className="fc-st-ic"><CalendarClock className="h-[22px] w-[22px]" /></span>
          <span className="min-w-0">
            <DialogTitle className="fc-st-t">Programar campaña</DialogTitle>
            <DialogDescription className="fc-st-d">«{campaign.name}» empezará sola el día y a la hora que elijas.</DialogDescription>
          </span>
        </div>

        <div className="fc-st-b">
          <div>
            <div className="fc-st-m">
              <b aria-live="polite">{monthName(month)}</b>
              <span>
                <button type="button" onClick={() => setMonth(shiftMonth(month, -1))} disabled={month <= today.slice(0, 7)} aria-label="Mes anterior"><ChevronLeft className="h-5 w-5" /></button>
                <button type="button" onClick={() => setMonth(shiftMonth(month, 1))} disabled={month >= last.slice(0, 7)} aria-label="Mes siguiente"><ChevronRight className="h-5 w-5" /></button>
              </span>
            </div>
            <div className="fc-st-g">
              {WEEK.map((w) => <i key={w} aria-hidden="true">{w}</i>)}
              {cells.map((d, i) => d ? (
                <button key={d} type="button" disabled={d < today || d > last} aria-pressed={d === day} aria-label={dayIn(`${d}T12:00:00Z`, "UTC")}
                  title={isSendDay(d, s) ? undefined : "Este día la campaña no envía"} onClick={() => pick(d)}
                  className={cn(d === day && "on", d === today && "hoy", !isSendDay(d, s) && "off")}>{Number(d.slice(8))}</button>
              ) : <span key={`x${i}`} />)}
            </div>
          </div>

          <div className="fc-st-r">
            <div>
              <span className="fc-lbl">Atajos</span>
              <div className="fc-st-c">
                {startPresets(tz, now).map((p) => <button key={p.label} type="button" aria-pressed={p.day === day} className={p.day === day ? "on" : ""} onClick={() => pick(p.day)}>{p.label}</button>)}
              </div>
            </div>
            <div>
              <label className="fc-lbl" htmlFor="fc-st-time">Hora</label>
              <span className="fc-st-time">
                <Clock className="h-[19px] w-[19px]" aria-hidden />
                <input id="fc-st-time" type="time" value={time} onChange={(e) => pickTime(e.target.value)} />
                <small>{zoneName(tz)}</small>
              </span>
              <div className="fc-st-c h">
                {HOURS.map((h) => <button key={h} type="button" aria-pressed={h === time} className={h === time ? "on" : ""} onClick={() => pickTime(h)}>{h.replace(/^0/, "")}</button>)}
              </div>
            </div>
          </div>
        </div>

        <div className="fc-st-f">
          {problem || t === null ? (
            <p className="fc-st-bad" role="alert"><AlertTriangle className="h-[18px] w-[18px] shrink-0" />{problem}</p>
          ) : (
            <div className="fc-summary fc-st-s" aria-live="polite">
              <span className="fc-st-si"><Rocket className="h-5 w-5" /></span>
              <span className="min-w-0">
                <b>Empieza el {longWhen(t, tz)}</b>
                <span>{untilStart(t, tz, now).replace(/^./, (x) => x.toUpperCase())}{there && <> · las {there}, {zoneName(s.tz)} (la de la campaña)</>}</span>
              </span>
            </div>
          )}
          {!problem && t !== null && first !== t && (
            <p className="fc-st-note">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              {first === null
                ? "Esta campaña no tiene ningún día de envío. Elígelos en Opciones › Horario o no saldrá ningún correo."
                : <span>A esa hora la campaña no envía, por su horario. Los primeros correos saldrán <b>el {longWhen(first, tz)}</b>.</span>}
            </p>
          )}
          <div className="fc-st-a">
            {start && <button type="button" className="fc-st-x" onClick={() => void quit()} disabled={!!busy}>{busy === "cancel" && <Loader2 className="h-4 w-4 animate-spin" />}Quitar programación</button>}
            <button type="button" className="fc-ghost" onClick={() => onOpenChange(false)} disabled={!!busy}>Cerrar</button>
            <button type="button" className="fc-btn" onClick={() => void save()} disabled={!!problem || !!busy}>
              {busy === "save" ? <Loader2 className="h-4 w-4 animate-spin" /> : <CalendarClock className="h-4 w-4" />}
              {start?.status === "scheduled" ? "Guardar cambio" : "Programar campaña"}
            </button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
