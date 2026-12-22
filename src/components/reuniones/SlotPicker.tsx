/* Elegir día y hora, como en Calendly: un mes, las horas del día y la zona de quien mira. Lo usan la reserva
   nueva y «Cambiar la hora». Los huecos llegan en UTC y aquí se enseñan en la zona elegida. */
import { useEffect, useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Globe2 } from "lucide-react";
import { addDays, dayIn, differs, gmtLabel, hourIn, inZone, isoWeekday, slotsByDay, tzCity, type Lang } from "../../../supabase/functions/_shared/booking";

export const PICK_T = {
  es: { week: ["L", "M", "X", "J", "V", "S", "D"], prev: "Mes anterior", next: "Mes siguiente", tz: "Tu zona horaria", now: "ahora son las", none: "No quedan huecos libres por ahora.", free: "con huecos", hours: "Horas libres", host: (h: string, c: string) => `${h} en ${c}`, mine: (c: string) => `Las horas salen en la hora de ${c}` },
  en: { week: ["M", "T", "W", "T", "F", "S", "S"], prev: "Previous month", next: "Next month", tz: "Your time zone", now: "it is now", none: "No free times right now.", free: "available", hours: "Available times", host: (h: string, c: string) => `${h} in ${c}`, mine: (c: string) => `Times are shown in ${c} time` },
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

export function TzSelect({ tz, onTz, lang, label }: { tz: string; onTz: (t: string) => void; lang: Lang; label: string }) {
  const groups = useMemo(() => tzGroups(tz, lang), [tz, lang]);
  const now = Date.now();
  return (
    <label className="relative inline-flex min-h-[44px] max-w-full cursor-pointer items-center gap-2 rounded-xl border border-[#E4E4E7] bg-white px-3 text-[14px] font-semibold text-[#18181B] focus-within:border-[#1D33FD] focus-within:ring-2 focus-within:ring-[#1D33FD]/20 hover:border-[#C9CBF5]">
      <Globe2 className="h-4 w-4 shrink-0 text-[#1D33FD]" aria-hidden="true" />
      <span className="truncate">{tzCity(tz, lang)} <span className="font-medium text-[#71717A]">({gmtLabel(now, tz)}) · {PICK_T[lang].now} {inZone(now, tz).time}</span></span>
      <ChevronRight className="h-4 w-4 shrink-0 rotate-90 text-[#71717A]" aria-hidden="true" />
      <select value={tz} onChange={(e) => onTz(e.target.value)} aria-label={label} className="absolute inset-0 w-full cursor-pointer opacity-0" style={{ fontSize: 16 }}>
        {groups.map((g) => <optgroup key={g.region} label={g.region}>{g.zones.map((z) => <option key={z.id} value={z.id}>{z.city} ({gmtLabel(now, z.id)})</option>)}</optgroup>)}
      </select>
    </label>
  );
}

const monthOf = (day: string) => day.slice(0, 7);
const shiftMonth = (m: string, n: number) => { const [y, mo] = m.split("-").map(Number); return new Date(Date.UTC(y, mo - 1 + n, 1)).toISOString().slice(0, 7); };
const monthName = (m: string, lang: Lang) => { const s = new Intl.DateTimeFormat(lang === "es" ? "es-ES" : "en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${m}-01T12:00:00Z`)); return s.charAt(0).toUpperCase() + s.slice(1); };

export function SlotPicker({ slots, tz, onTz, hostTz, lang, value, onPick }: { slots: string[]; tz: string; onTz: (t: string) => void; hostTz: string; lang: Lang; value: string | null; onPick: (iso: string) => void }) {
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
  const other = list[0] && differs(list[0], tz, hostTz);
  const nav = "grid h-11 w-11 place-items-center rounded-full text-[#18181B] transition hover:bg-[#F1F2FF] disabled:opacity-25 disabled:hover:bg-transparent";

  return (
    <div className="grid gap-6 md:grid-cols-[minmax(0,1fr)_216px]">
      <div>
        <div className="mb-2 flex items-center justify-between">
          <b className="pl-1 text-[17px] font-bold tracking-[-0.01em]" aria-live="polite">{monthName(month, lang)}</b>
          <span className="flex">
            <button type="button" className={nav} disabled={month <= minM} onClick={() => setMonth(shiftMonth(month, -1))} aria-label={t.prev}><ChevronLeft className="h-5 w-5" /></button>
            <button type="button" className={nav} disabled={month >= maxM} onClick={() => setMonth(shiftMonth(month, 1))} aria-label={t.next}><ChevronRight className="h-5 w-5" /></button>
          </span>
        </div>
        <div className="grid grid-cols-7 gap-y-1 text-center">
          {t.week.map((w, i) => <span key={i} className="pb-1 text-[12px] font-bold text-[#71717A]" aria-hidden="true">{w}</span>)}
          {cells.map((d, i) => {
            if (!d) return <span key={`x${i}`} />;
            const n = days.get(d)?.length || 0, on = d === day;
            return (
              <button key={d} type="button" disabled={!n} onClick={() => setDay(d)} aria-pressed={on}
                aria-label={`${dayIn(`${d}T12:00:00Z`, "UTC", lang)}${n ? `, ${t.free}` : ""}`}
                className={`relative mx-auto grid aspect-square w-full max-w-[48px] place-items-center rounded-full text-[15px] transition ${on ? "bg-[#1D33FD] font-bold text-white" : n ? "bg-[#EEF0FF] font-bold text-[#1D33FD] hover:bg-[#DDE1FF]" : "text-[#A1A1AA]"}`}>
                {Number(d.slice(8))}
                {d === today && <i className={`absolute bottom-[6px] h-1 w-1 rounded-full ${on ? "bg-white" : "bg-current"}`} />}
              </button>
            );
          })}
        </div>
        <div className="mt-4"><TzSelect tz={tz} onTz={onTz} lang={lang} label={t.tz} /></div>
      </div>

      <div className="min-w-0" aria-live="polite">
        {!keys.length ? <p className="rounded-xl bg-[#F6F6FA] px-4 py-6 text-center text-[14px] text-[#52525B]">{t.none}</p> : day && <>
          <p className="text-[15px] font-bold first-letter:uppercase">{dayIn(list[0] || `${day}T12:00:00Z`, tz, lang)}</p>
          <p className="mb-3 mt-0.5 text-[12.5px] leading-snug text-[#71717A]">{t.mine(tzCity(tz, lang))}</p>
          <div role="group" aria-label={t.hours} className="grid grid-cols-3 gap-2 md:max-h-[336px] md:grid-cols-1 md:overflow-y-auto md:pr-1">
            {list.map((s) => {
              const on = s === value;
              return (
                <button key={s} type="button" onClick={() => onPick(s)} aria-pressed={on}
                  className={`min-h-[46px] shrink-0 rounded-xl border px-1 py-1.5 text-center transition ${on ? "border-[#1D33FD] bg-[#1D33FD] text-white" : "border-[#C9CEFF] bg-white text-[#1D33FD] hover:border-[#1D33FD] hover:bg-[#F6F7FF]"}`}>
                  <b className="block text-[15.5px] tabular-nums">{hourIn(s, tz)}</b>
                  {other && <span className={`block text-[11.5px] leading-tight ${on ? "text-white/85" : "text-[#71717A]"}`}>{t.host(hourIn(s, hostTz), tzCity(hostTz, lang))}</span>}
                </button>
              );
            })}
          </div>
        </>}
      </div>
    </div>
  );
}
