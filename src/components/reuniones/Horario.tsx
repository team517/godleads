/* Horario semanal pintado, como en el diseño: siete columnas de 8 a 20 (se estira si hace falta), con lo que
   ya tienes en Google rayado. Sirve para cada enlace y para el horario propio de una persona. */
import { useMemo, useState } from "react";
import type { Busy, Range, Week } from "../../../supabase/functions/_shared/booking";
import { addDays, inZone, isoWeekday } from "../../../supabase/functions/_shared/booking";
import { Ic, Stp, Sw } from "./ui";

const DN = ["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"], DL = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
const m = (h: string) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3));
const hm = (n: number) => `${String(Math.floor(n / 60)).padStart(2, "0")}:${String(n % 60).padStart(2, "0")}`;
const short = (h: string) => h.replace(/^0/, "");
const LAST = 23 * 60 + 30;
const five = (r: Range[], f = r): Week => ({ "1": r, "2": r, "3": r, "4": r, "5": f, "6": [], "7": [] });
export const PRESETS: [string, Week][] = [["Mañanas", five([["09:00", "14:00"]])], ["Tardes", five([["15:00", "19:00"]])], ["Mañana y tarde", five([["09:00", "14:00"], ["16:00", "19:00"]], [["09:00", "14:00"]])]];

export function Horario({ week, onChange, busy = [], tz }: { week: Week; onChange: (w: Week) => void; busy?: Busy[]; tz: string }) {
  const [sel, setSel] = useState(() => { const d = isoWeekday(inZone(Date.now(), tz).day); return d > 5 ? 1 : d; });
  const all = Object.values(week).flat();
  const lo = Math.min(480, ...all.map((r) => m(r[0]))), hi = Math.max(1200, ...all.map((r) => m(r[1])));
  const a = Math.floor(lo / 60) * 60, b = Math.ceil(hi / 60) * 60, pc = (x: number) => `${((x - a) / (b - a)) * 100}%`;
  // Lo ocupado de los próximos 7 días, cada tramo en su día de la semana.
  const byDay = useMemo(() => {
    const out: Record<string, [number, number][]> = {}, today = inZone(Date.now(), tz).day;
    for (const x of busy) for (let i = 0; i < 7; i++) {
      const day = addDays(today, i), s = inZone(x.start, tz), e = inZone(x.end, tz);
      if (s.day > day || e.day < day) continue;
      const f = s.day === day ? m(s.time) : 0, t = e.day === day ? m(e.time) : 1440;
      if (t > f) (out[String(isoWeekday(day))] ||= []).push([f, t]);
    }
    return out;
  }, [busy, tz]);
  const cur = week[String(sel)] || [];
  const put = (r: Range[]) => onChange({ ...week, [String(sel)]: r });
  const edit = (i: number, k: 0 | 1, v: number) => put(cur.map((r, j) => (j === i ? (k ? [r[0], hm(v)] : [hm(v), r[1]]) : r)) as Range[]);
  const last = cur[cur.length - 1];
  const canAdd = cur.length > 0 && cur.length < 4 && m(last[1]) <= LAST - 120;
  return (
    <>
      <div className="rz-card" style={{ padding: "18px 18px 16px" }}>
        <div style={{ display: "flex", gap: 8 }}>
          <div className="rz-mu" aria-hidden="true" style={{ width: 38, flex: "none", position: "relative", height: 266, fontSize: 12.5 }}>
            {[0, 1, 2, 3].map((i) => { const x = a + Math.round(((b - a) * i) / 180) * 60; return <span key={i} style={{ position: "absolute", top: `calc(32px + ${((x - a) / (b - a)) * 234}px - 8px)` }}>{short(hm(x))}</span>; })}
          </div>
          {DN.map((d, i) => {
            const k = String(i + 1), r = week[k] || [];
            return (
              <button key={k} type="button" className={`rz-col${sel === i + 1 ? " on" : ""}`} onClick={() => setSel(i + 1)} aria-pressed={sel === i + 1} aria-label={`${DL[i]}, ${r.length ? r.map((x) => `de ${short(x[0])} a ${short(x[1])}`).join(" y ") : "cerrado"}`}>
                <span className={r.length ? "" : "rz-mu"} style={{ fontSize: 14.5, fontWeight: 700, textAlign: "center", lineHeight: "24px" }}>{d}</span>
                <span className="rz-trk">
                  {r.map((x, j) => <span key={j} className="rz-bk" style={{ top: pc(m(x[0])), height: `${((m(x[1]) - m(x[0])) / (b - a)) * 100}%` }} />)}
                  {r.flatMap((x) => (byDay[k] || []).map(([f, t]) => [Math.max(f, m(x[0])), Math.min(t, m(x[1]))])).filter(([f, t]) => t > f).map(([f, t], j) => <span key={`b${j}`} className="rz-bz" style={{ top: pc(f), height: `${((t - f) / (b - a)) * 100}%` }} />)}
                </span>
              </button>
            );
          })}
        </div>
        <div className="rz-t2" style={{ display: "flex", gap: 18, marginTop: 14, fontSize: 13.5, flexWrap: "wrap" }}>
          <span style={{ display: "flex", alignItems: "center", gap: 7 }}><i style={{ width: 14, height: 14, borderRadius: 5, background: "#3A2FFD", display: "block" }} />Se puede reservar</span>
          {busy.length > 0 && <span style={{ display: "flex", alignItems: "center", gap: 7 }}><i style={{ width: 14, height: 14, borderRadius: 5, background: "repeating-linear-gradient(135deg,#FFFFFF 0 3px,#B9BFFF 3px 6px)", border: "1px solid #C9CDFF", boxSizing: "border-box", display: "block" }} />Esta semana ya tienes algo</span>}
        </div>
      </div>
      <div className="ag-row" style={{ marginTop: 12, flexWrap: "wrap", alignItems: "flex-start" }}>
        <span style={{ display: "flex", alignItems: "center", gap: 12, minHeight: 42 }}><b style={{ fontSize: 16, minWidth: 82 }}>{DL[sel - 1]}</b><Sw on={cur.length > 0} label={`Abrir o cerrar ${DL[sel - 1]}`} onChange={(v) => put(v ? [["09:00", "14:00"]] : [])} /></span>
        {cur.length > 0 && <div style={{ display: "flex", flexDirection: "column", gap: 8, flex: "1 1 300px" }}>
          {cur.map((r, i) => (
            <span key={i} className="rz-span" style={{ display: "flex", alignItems: "center", gap: 9, flexWrap: "wrap", fontSize: 15 }}>
              <span className="rz-hide-m">de</span> <Stp w={56} label={`inicio del tramo ${i + 1}`} value={m(r[0])} step={30} min={i ? m(cur[i - 1][1]) : 0} max={m(r[1]) - 30} show={(v) => short(hm(v))} set={(v) => edit(i, 0, v)} />
              a <Stp w={56} label={`fin del tramo ${i + 1}`} value={m(r[1])} step={30} min={m(r[0]) + 30} max={i < cur.length - 1 ? m(cur[i + 1][0]) : LAST} show={(v) => short(hm(v))} set={(v) => edit(i, 1, v)} />
              {cur.length > 1 && <button type="button" className="rz-icb s" aria-label={`Quitar el tramo de ${short(r[0])} a ${short(r[1])}`} onClick={() => put(cur.filter((_, j) => j !== i))}><Ic n="x" /></button>}
            </span>
          ))}
          <span style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {canAdd && <button type="button" className="li-add" style={{ minHeight: 42 }} onClick={() => put([...cur, [hm(m(last[1]) + 60), hm(Math.min(LAST, m(last[1]) + 240))]])}><Ic n="plus" s={14} w={2.4} />Otro tramo</button>}
            <button type="button" className="li-add" style={{ minHeight: 42 }} onClick={() => onChange({ ...week, "1": cur, "2": cur, "3": cur, "4": cur, "5": cur })}>Igual de lunes a viernes</button>
          </span>
        </div>}
      </div>
    </>
  );
}
