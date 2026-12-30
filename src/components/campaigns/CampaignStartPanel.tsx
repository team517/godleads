import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, CalendarClock, Check, ChevronLeft, ChevronRight, Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { LAUNCH_TERMS } from "@/lib/launch-terms";
import {
  type CampaignStart, daySlots, defaultStart, firstSend, isSendDay, longWhen, monthCells, monthName, myZone, sendSchedule, shiftMonth, startError, untilStart, zonedTime, zoneName,
} from "@/lib/campaign-start";
import { addDays, dayIn, inZone } from "../../../supabase/functions/_shared/booking";
import "./campaigns-design.css";

/* «Programar campaña» (28-12-2026; calendario pequeño, 30-12-2026): sale pegado al botón. Se elige el día, la hora
   y ya está. En un borrador, las 3 condiciones de «Antes de lanzar» se aceptan aquí mismo: antes el botón mandaba
   a «Opciones» sin abrir el calendario y parecía que no funcionaba.
   Se elige en la hora de quien mira; abajo se dice cuándo empieza y cuándo saldrán de verdad los primeros correos. */

const WEEK = ["L", "M", "X", "J", "V", "S", "D"];
const SLOTS = daySlots();

export default function CampaignStartPanel({ campaign, start, needsTerms, onAcceptTerms, onSave, onCancelStart, onClose }: {
  campaign: any;
  start: CampaignStart | null;
  /** Borrador sin las 3 condiciones aceptadas: se piden aquí. */
  needsTerms: boolean;
  onAcceptTerms: () => void;
  /** true = guardado (se cierra). */
  onSave: (t: number) => Promise<boolean>;
  onCancelStart: () => Promise<boolean>;
  onClose: () => void;
}) {
  const [cfg, setCfg] = useState<any>(campaign);
  const s = useMemo(() => sendSchedule(cfg), [cfg]);
  const tz = useMemo(myZone, []);
  const [{ day, time }, setAt] = useState(() => (start?.status === "scheduled" ? inZone(Date.parse(start.run_at), tz) : defaultStart(sendSchedule(campaign), tz)));
  const [month, setMonth] = useState(day.slice(0, 7));
  const touched = useRef(start?.status === "scheduled");
  const [busy, setBusy] = useState<"save" | "cancel" | null>(null);
  const [agreed, setAgreed] = useState(false);
  const [askTerms, setAskTerms] = useState(false);
  const hours = useRef<HTMLDivElement>(null);

  // El horario se relee al abrir: en «Opciones» se guarda aparte y la campaña de la lista puede ir atrasada.
  // Con él se propone el próximo día de envío, salvo que la persona ya haya tocado algo.
  useEffect(() => {
    let alive = true;
    void supabase.from("campaigns").select("timezone, send_days, send_start_hour, send_end_hour").eq("id", campaign.id).maybeSingle()
      .then(({ data }) => {
        if (!alive || !data) return;
        setCfg(data);
        if (touched.current) return;
        const at = defaultStart(sendSchedule(data as any), tz);
        setAt(at); setMonth(at.day.slice(0, 7));
      });
    return () => { alive = false; };
  }, [campaign.id, tz]);

  // La hora elegida, a la vista en la lista.
  useEffect(() => {
    const box = hours.current, on = box?.querySelector<HTMLElement>(`[data-h="${time.slice(0, 2)}:${time.slice(3) < "30" ? "00" : "30"}"]`);
    if (box && on) box.scrollTop = on.offsetTop - box.clientHeight / 2 + on.offsetHeight / 2;
  }, [time]);

  const now = Date.now();
  const today = inZone(now, tz).day, last = addDays(today, 365);
  const t = zonedTime(day, time, tz);
  const problem = startError(t, now);
  const first = t !== null && !problem ? firstSend(t, s) : null;
  const cells = useMemo(() => monthCells(month), [month]);

  const pick = (d: string) => { touched.current = true; setAt((x) => ({ ...x, day: d })); };
  const pickTime = (v: string) => { touched.current = true; setAt((x) => ({ ...x, time: v })); };
  const save = async () => {
    if (t === null || problem || busy) return;
    if (needsTerms && !agreed) { setAskTerms(true); return; }
    setBusy("save");
    const ok = await onSave(t);
    setBusy(null);
    if (!ok) return;
    if (needsTerms) onAcceptTerms();
    onClose();
  };
  const quit = async () => {
    setBusy("cancel");
    const ok = await onCancelStart();
    setBusy(null);
    if (ok) onClose();
  };

  return (
    <>
      <div className="fc-st-b">
        <div className="fc-st-top">
          <div className="fc-st-cal">
            <div className="fc-st-m">
              <b aria-live="polite">{monthName(month)}</b>
              <span>
                <button type="button" onClick={() => setMonth(shiftMonth(month, -1))} disabled={month <= today.slice(0, 7)} aria-label="Mes anterior"><ChevronLeft className="h-[18px] w-[18px]" /></button>
                <button type="button" onClick={() => setMonth(shiftMonth(month, 1))} disabled={month >= last.slice(0, 7)} aria-label="Mes siguiente"><ChevronRight className="h-[18px] w-[18px]" /></button>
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
            <input type="time" value={time} onChange={(e) => pickTime(e.target.value)} aria-label="Hora exacta" />
            <div ref={hours} className="fc-st-hs" role="group" aria-label="Horas">
              {SLOTS.map((h) => {
                const at = zonedTime(day, h, tz);
                return <button key={h} type="button" data-h={h} aria-pressed={h === time} disabled={at !== null && at <= now} className={h === time ? "on" : ""} onClick={() => pickTime(h)}>{h.replace(/^0/, "")}</button>;
              })}
            </div>
          </div>
        </div>

        {problem || t === null ? (
          <p className="fc-st-bad" role="alert"><AlertTriangle className="h-4 w-4 shrink-0" />{problem}</p>
        ) : (
          <p className="fc-st-s" aria-live="polite">
            <b>Empieza el {longWhen(t, tz)}</b>
            <span>{untilStart(t, tz, now).replace(/^./, (x) => x.toUpperCase())} · {zoneName(tz)}</span>
          </p>
        )}
        {!problem && t !== null && first !== t && (
          <p className="fc-st-note">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            {first === null
              ? "Esta campaña no tiene ningún día de envío. Elígelos en Opciones › Horario o no saldrá ningún correo."
              : <span>A esa hora no envía, por su horario. Los primeros correos saldrán <b>el {longWhen(first, tz)}</b>.</span>}
          </p>
        )}

        {needsTerms && (
          <div className={cn("fc-st-ok", askTerms && !agreed && "bad")}>
            <button type="button" role="checkbox" aria-checked={agreed} onClick={() => setAgreed((v) => !v)}>
              <i className={agreed ? "on" : ""}>{agreed && <Check className="h-3.5 w-3.5" strokeWidth={3} />}</i>
              Acepto las 3 condiciones
            </button>
            <ul>{LAUNCH_TERMS.map((x) => <li key={x}>{x}</li>)}</ul>
            {askTerms && !agreed && <p role="alert">Márcalas para poder programarla.</p>}
          </div>
        )}
      </div>

      <div className="fc-st-a">
        {start && <button type="button" className="fc-st-x" onClick={() => void quit()} disabled={!!busy}>{busy === "cancel" && <Loader2 className="h-4 w-4 animate-spin" />}Quitar programación</button>}
        <button type="button" className="fc-btn" onClick={() => void save()} disabled={!!problem || !!busy}>
          {busy === "save" ? <Loader2 className="h-4 w-4 animate-spin" /> : <CalendarClock className="h-4 w-4" />}
          {start?.status === "scheduled" ? "Guardar cambio" : "Programar"}
        </button>
      </div>
    </>
  );
}
