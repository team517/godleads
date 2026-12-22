/* Elegir día y hora, como en Calendly: un mes, las horas del día y la zona de quien mira. Lo usan la reserva
   nueva y «Cambiar la hora». Los huecos llegan en UTC y aquí se enseñan en la zona elegida. */
import { useEffect, useMemo, useRef, useState } from "react";
import { addDays, dayIn, differs, gmtLabel, hourIn, inZone, isoWeekday, slotsByDay, tzCity, type Lang } from "../../../supabase/functions/_shared/booking";
import { Ic } from "./ui";

export const PICK_T = {
  es: { week: ["L", "M", "X", "J", "V", "S", "D"], prev: "Mes anterior", next: "Mes siguiente", tz: "Tu zona horaria", now: "ahora son las", none: "No quedan huecos libres por ahora.", free: "con huecos", hours: "Horas libres", host: (h: string, c: string) => `${h} en ${c}`, mine: (c: string) => `Las horas salen en la hora de ${c}`, zone: (c: string) => `Hora de ${c}` },
  en: { week: ["M", "T", "W", "T", "F", "S", "S"], prev: "Previous month", next: "Next month", tz: "Your time zone", now: "it is now", none: "No free times right now.", free: "available", hours: "Available times", host: (h: string, c: string) => `${h} in ${c}`, mine: (c: string) => `Times are shown in ${c} time`, zone: (c: string) => `${c} time` },
} as const;

export function browserTz(): string {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || "Europe/Madrid"; } catch { return "Europe/Madrid"; }
}
const FALLBACK = ["Europe/Madrid", "Atlantic/Canary", "Europe/London", "Europe/Dublin", "Europe/Lisbon", "Europe/Paris", "Europe/Berlin", "Europe/Rome", "America/New_York", "America/Chicago", "America/Denver", "America/Los_Angeles", "America/Mexico_City", "America/Bogota", "America/Lima", "America/Santiago", "America/Argentina/Buenos_Aires", "America/Sao_Paulo", "Africa/Casablanca", "Asia/Dubai", "Asia/Kolkata", "Asia/Singapore", "Asia/Tokyo", "Australia/Sydney"];
/** Todas las zonas del navegador, agrupadas por continente y ordenadas por ciudad. */
export function tzGroups(selected: string, lang: Lang): { region: string; zones: { id: string; city: string }[] }[] {
  let ids = FALLBACK;
  try { const all = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.("timeZone"); if (all?.length) ids = all; } catch { /* navegador antiguo */ }
  const NAMES: Record<string, [string, string]> = { Europe: ["Europa", "Europe"], America: ["América", "Americas"], Africa: ["África", "Africa"], Asia: ["Asia", "Asia"], Australia: ["Australia", "Australia"], Pacific: ["Pacífico", "Pacific"], Atlantic: ["Atlántico", "Atlantic"], Indian: ["Índico", "Indian Ocean"], Antarctica: ["Antártida", "Antarctica"], Arctic: ["Ártico", "Arctic"] };
  const by = new Map<string, { id: string; city: string }[]>();
  for (const id of new Set([...ids, selected])) {
    const r = id.includes("/") ? id.split("/")[0] : "UTC", name = NAMES[r]?.[lang === "es" ? 0 : 1] || r;
    if (!by.has(name)) by.set(name, []);
    by.get(name)!.push({ id, city: tzCity(id, lang) });
  }
  const order = Object.values(NAMES).map((n) => n[lang === "es" ? 0 : 1]);
  const at = (r: string) => { const i = order.indexOf(r); return i < 0 ? 99 : i; };
  return [...by.entries()].sort((a, b) => at(a[0]) - at(b[0])).map(([region, zones]) => ({ region, zones: zones.sort((a, b) => a.city.localeCompare(b.city, lang)) }));
}

export function TzSelect({ tz, onTz, lang, label, plain = false }: { tz: string; onTz: (t: string) => void; lang: Lang; label: string; plain?: boolean }) {
  const groups = useMemo(() => tzGroups(tz, lang), [tz, lang]);
  const now = Date.now();
  return (
    <label className={`sp-tz${plain ? " plain" : ""}`}>
      <span className={plain ? undefined : "rz-blue"} style={{ display: "flex" }}><Ic n="globe" /></span>
      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{plain ? PICK_T[lang].zone(tzCity(tz, lang)) : <>{tzCity(tz, lang)} <span className="rz-mu" style={{ fontWeight: 500 }}>({gmtLabel(now, tz)}), {PICK_T[lang].now} {inZone(now, tz).time}</span></>}</span>
      <span className="rz-mu" style={{ display: "flex" }}><Ic n="down" s={15} /></span>
      <select value={tz} onChange={(e) => onTz(e.target.value)} aria-label={label}>
        {groups.map((g) => <optgroup key={g.region} label={g.region}>{g.zones.map((z) => <option key={z.id} value={z.id}>{z.city} ({gmtLabel(now, z.id)})</option>)}</optgroup>)}
      </select>
    </label>
  );
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const monthOf = (day: string) => day.slice(0, 7);
const shiftMonth = (m: string, n: number) => { const [y, mo] = m.split("-").map(Number); return new Date(Date.UTC(y, mo - 1 + n, 1)).toISOString().slice(0, 7); };
const monthName = (m: string, lang: Lang, year = true) => { const s = new Intl.DateTimeFormat(lang === "es" ? "es-ES" : "en-GB", { month: "long", ...(year ? { year: "numeric" } : {}), timeZone: "UTC" }).format(new Date(`${m}-01T12:00:00Z`)); return cap(s); };

export function SlotPicker({ slots, tz, onTz, hostTz, lang, value, onPick, stack = false, plain = false }: { slots: string[]; tz: string; onTz: (t: string) => void; hostTz: string; lang: Lang; value: string | null; onPick: (iso: string) => void; /** En un sitio estrecho: las horas, debajo del mes. */ stack?: boolean; /** La página de reservas: solo lo justo, sin aclaraciones. */ plain?: boolean }) {
  const t = PICK_T[lang];
  const days = useMemo(() => slotsByDay(slots, tz), [slots, tz]);
  const keys = useMemo(() => [...days.keys()], [days]);
  const [day, setDay] = useState<string | null>(null);
  const [month, setMonth] = useState<string>(() => monthOf(keys[0] || inZone(Date.now(), tz).day));
  // Al cambiar de zona (o de huecos), un día que ya no existe pasa al primero libre.
  useEffect(() => {
    const keep = value ? inZone(Date.parse(value), tz).day : day;
    const next = keep && days.has(keep) ? keep : keys[0] || null;
    setDay(next);
    if (next) setMonth(monthOf(next));
  }, [days, tz]); // eslint-disable-line react-hooks/exhaustive-deps

  const cells = useMemo(() => {
    const first = `${month}-01`, lead = isoWeekday(first) - 1, out: (string | null)[] = Array(lead).fill(null);
    for (let d = first; monthOf(d) === month; d = addDays(d, 1)) out.push(d);
    return out;
  }, [month]);
  const today = inZone(Date.now(), tz).day;
  const minM = monthOf(keys[0] || today), maxM = monthOf(keys[keys.length - 1] || today);
  const list = (day && days.get(day)) || [];
  // En el móvil las horas quedan debajo del mes: al tocar un día, se acercan.
  const hours = useRef<HTMLDivElement>(null);
  const choose = (d: string) => { setDay(d); if (plain) requestAnimationFrame(() => { const r = hours.current?.getBoundingClientRect?.(); if (r && r.bottom > window.innerHeight) hours.current?.scrollIntoView?.({ block: r.height > window.innerHeight ? "start" : "end", behavior: "smooth" }); }); };
  const long = day ? dayIn(list[0] || `${day}T12:00:00Z`, tz, lang) : "";
  const other = !plain && list[0] && differs(list[0], tz, hostTz);

  return (
    <div className={`sp${stack ? "" : " wide"}`}>
      <div>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
          <b className={plain ? "pb-h" : undefined} style={plain ? undefined : { fontSize: 17 }} aria-live="polite">{monthName(month, lang, !plain)}</b>
          <span style={{ display: "flex" }}>
            <button type="button" className="sp-nav" disabled={month <= minM} onClick={() => setMonth(shiftMonth(month, -1))} aria-label={t.prev}><Ic n="back" s={20} /></button>
            <button type="button" className="sp-nav" disabled={month >= maxM} onClick={() => setMonth(shiftMonth(month, 1))} aria-label={t.next}><Ic n="next" s={20} /></button>
          </span>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(7,minmax(0,1fr))", gap: "4px 0" }}>
          {t.week.map((w, i) => <span key={i} className="rz-mu" style={{ textAlign: "center", fontSize: 13, fontWeight: 700, lineHeight: "28px" }} aria-hidden="true">{w}</span>)}
          {cells.map((d, i) => {
            if (!d) return <span key={`x${i}`} />;
            const n = days.get(d)?.length || 0, on = d === day;
            return (
              <button key={d} type="button" disabled={!n} onClick={() => choose(d)} aria-pressed={on} aria-label={`${dayIn(`${d}T12:00:00Z`, "UTC", lang)}${n ? `, ${t.free}` : ""}`} className={`rz-day sp-day${on ? " on" : n ? " av" : ""}`} style={{ opacity: 1 }}>
                {Number(d.slice(8))}{d === today && !plain && <i />}
              </button>
            );
          })}
        </div>
        {!plain && <div style={{ marginTop: 16 }}><TzSelect tz={tz} onTz={onTz} lang={lang} label={t.tz} /></div>}
      </div>

      <div ref={hours} style={{ minWidth: 0 }} aria-live="polite">
        {!keys.length ? <p className="rz-sub rz-t2" style={{ padding: "22px 16px", textAlign: "center", fontSize: 14.5 }}>{t.none}</p> : day && <>
          <b className="sp-when">{cap(plain ? long.split(" ").slice(0, 2).join(" ") : long)}</b>
          {!plain && <p className="rz-mu" style={{ fontSize: 13.5, margin: "3px 0 12px", lineHeight: 1.35 }}>{t.mine(tzCity(tz, lang))}</p>}
          <div role="group" aria-label={t.hours} className="sp-hours">
            {list.map((s) => <button key={s} type="button" onClick={() => onPick(s)} aria-pressed={s === value} className={`rz-slot${s === value ? " on" : ""}`}>{hourIn(s, tz)}{other && <small>{t.host(hourIn(s, hostTz), tzCity(hostTz, lang))}</small>}</button>)}
          </div>
        </>}
      </div>
      {plain && <div className="sp-foot"><TzSelect tz={tz} onTz={onTz} lang={lang} label={t.tz} plain /></div>}
    </div>
  );
}
