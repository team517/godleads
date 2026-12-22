/* El mes y las horas, en pequeño, para la vista previa del asistente. Son las horas libres de verdad. */
import { useMemo, useState } from "react";
import { addDays, dayIn, hourIn, inZone, isoWeekday, slotsByDay } from "../../../supabase/functions/_shared/booking";
import { Spin } from "./ui";

export function SlotPreview({ slots, tz, empty }: { slots: string[] | null; tz: string; empty: string }) {
  const days = useMemo(() => slotsByDay(slots || [], tz), [slots, tz]);
  const [pick, setPick] = useState<string | null>(null);
  if (empty) return <p className="rz-mu" style={{ fontSize: 14.5, padding: "10px 0", lineHeight: 1.5 }}>{empty}</p>;
  if (!slots) return <p className="rz-mu" style={{ fontSize: 14.5, padding: "10px 0", display: "flex", gap: 8, alignItems: "center" }}><Spin />Mirando tus horas libres…</p>;
  if (!slots.length) return <p className="rz-mu" style={{ fontSize: 14.5, padding: "10px 0", lineHeight: 1.5 }}>Con este horario no queda ninguna hora libre.</p>;
  const day = pick && days.has(pick) ? pick : [...days.keys()][0], today = inZone(Date.now(), tz).day, from = addDays(day < addDays(today, 21) ? today : day, 1 - isoWeekday(day < addDays(today, 21) ? today : day));
  const list = days.get(day)!;
  return (
    <>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(7,1fr)", gap: "3px 0" }}>
        {["L", "M", "X", "J", "V", "S", "D"].map((d) => <span key={d} className="rz-day" aria-hidden="true">{d}</span>)}
        {Array.from({ length: 21 }, (_, i) => { const d = addDays(from, i), n = days.has(d); return <button key={d} type="button" disabled={!n} aria-pressed={d === day} aria-label={dayIn(`${d}T12:00:00Z`, "UTC")} onClick={() => setPick(d)} className={`rz-day${d === day ? " on" : n ? " av" : ""}`} style={{ opacity: 1 }}>{Number(d.slice(8))}</button>; })}
      </div>
      <div style={{ fontSize: 14.5, fontWeight: 700, marginTop: 14, textTransform: "capitalize" }}>{dayIn(list[0], tz).split(" ").slice(0, 2).join(" ")}</div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: 8, marginTop: 8 }}>{list.slice(0, 6).map((s) => <span key={s} className="rz-slot" style={{ cursor: "default", minHeight: 40, fontSize: 14 }}>{hourIn(s, tz)}</span>)}</div>
      {list.length > 6 && <p className="rz-mu" style={{ fontSize: 13.5, marginTop: 8 }}>Y {list.length - 6} más ese día</p>}
    </>
  );
}
