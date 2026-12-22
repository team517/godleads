/* Portal › Reuniones › Disponibilidad: cuándo te pueden reservar. A la derecha, los huecos de verdad (con tu
   Google Calendar ya descontado) en tu hora y en la de quien mira desde otro país. */
import { useEffect, useMemo, useState } from "react";
import { Copy, Loader2, Plus, RefreshCw, X } from "lucide-react";
import { toast } from "sonner";
import { Switch } from "@/components/ui/switch";
import { BTN_GHOST, BTN_PRIMARY, CARD, MUTED } from "@/components/crm/CrmUi";
import type { AdminApi, AdminSettings } from "@/lib/booking-api";
import { dayIn, hourIn, slotsByDay, tzCity, type BookingPage, type Range } from "../../../supabase/functions/_shared/booking";
import { tzGroups } from "./SlotPicker";

const DAYS = ["", "Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
const INPUT = "rounded-[10px] border border-[#E4E4E7] bg-white px-3 py-2 text-[14.5px] outline-none transition focus:border-[#1D33FD] focus:ring-2 focus:ring-[#1D33FD]/15 dark:border-[#323C52] dark:bg-[#0F1420] dark:text-[#EFF1F5]";
const LABEL = "mb-1.5 block text-[13.5px] font-bold text-[#3F3F46] dark:text-[#C9D0E0]";
const chip = (on: boolean) => `min-h-[38px] rounded-full px-3.5 text-[14px] font-bold transition ${on ? "bg-[#1D33FD] text-white" : "bg-white text-[#3F3F46] ring-1 ring-[#E4E4E7] hover:ring-[#C9CBF5] dark:bg-[#161B2A] dark:text-[#C9D0E0] dark:ring-[#323C52]"}`;
const COMPARE = ["Europe/London", "America/New_York", "America/Mexico_City", "America/Bogota", "America/Argentina/Buenos_Aires", "Asia/Dubai"];

function Block({ title, sub, children }: { title: string; sub?: string; children: React.ReactNode }) {
  return <section className={`${CARD} p-5`}><h2 className="text-[17px] font-extrabold tracking-[-0.01em]">{title}</h2>{sub && <p className={`mt-0.5 text-[14px] ${MUTED}`}>{sub}</p>}<div className="mt-4">{children}</div></section>;
}
const Opt = ({ label, value, onChange, options }: { label: string; value: number; onChange: (n: number) => void; options: [number, string][] }) => (
  <label className="block"><span className={LABEL}>{label}</span>
    <select className={`${INPUT} w-full`} value={value} onChange={(e) => onChange(Number(e.target.value))}>
      {(options.some(([v]) => v === value) ? options : [...options, [value, String(value)] as [number, string]]).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
    </select>
  </label>
);

export function Disponibilidad({ settings, api, onSaved }: { settings: AdminSettings; api: AdminApi; onSaved: (s: AdminSettings) => void }) {
  const [p, setP] = useState<BookingPage>(settings.page);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [newDay, setNewDay] = useState("");
  useEffect(() => { setP(settings.page); }, [settings.page]);
  const dirty = JSON.stringify(p) !== JSON.stringify(settings.page) || !settings.saved;
  const set = (patch: Partial<BookingPage>) => { setP((x) => ({ ...x, ...patch })); setError(null); };
  const setDay = (d: number, r: Range[]) => set({ week: { ...p.week, [d]: r } });
  const zones = useMemo(() => tzGroups(p.timezone, "es"), [p.timezone]);

  const save = async (patch: Partial<BookingPage> = {}) => {
    setSaving(true); setError(null);
    try {
      const r = await api.save({ ...p, ...patch });
      onSaved({ ...settings, ...r, saved: true });
      toast.success("Horario guardado");
    } catch (e) { setError((e as Error).message); }
    finally { setSaving(false); }
  };
  const addRange = (d: number) => {
    const list = p.week[d] || [], last = list[list.length - 1];
    if (!last) return setDay(d, [["09:00", "14:00"]]);
    const h = Math.min(22, Number(last[1].slice(0, 2)) + 1), hm = (n: number) => `${String(n).padStart(2, "0")}:00`;
    setDay(d, [...list, [hm(h), hm(Math.min(23, h + 2))]]);
  };

  return (
    <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
      <div className="space-y-4">
        <Block title="Horas en las que te pueden reservar" sub="Escríbelas en tu hora. A cada persona le salen en la suya.">
          <label className="mb-4 block max-w-[340px]"><span className={LABEL}>Tu zona horaria</span>
            <select className={`${INPUT} w-full`} value={p.timezone} onChange={(e) => set({ timezone: e.target.value })}>
              {zones.map((g) => <optgroup key={g.region} label={g.region}>{g.zones.map((z) => <option key={z.id} value={z.id}>{z.city}</option>)}</optgroup>)}
            </select>
          </label>
          <ul className="divide-y divide-[#F1F1F5] dark:divide-[#1E2536]">
            {[1, 2, 3, 4, 5, 6, 7].map((d) => {
              const list = p.week[d] || [];
              return (
                <li key={d} className="flex flex-wrap items-start gap-x-4 gap-y-2 py-3">
                  <label className="flex min-h-[42px] w-[132px] items-center gap-3 text-[15px] font-bold">
                    <Switch checked={list.length > 0} onCheckedChange={(on) => setDay(d, on ? [["09:00", "14:00"]] : [])} aria-label={`Abrir el ${DAYS[d].toLowerCase()}`} />{DAYS[d]}
                  </label>
                  <div className="order-3 flex min-w-0 basis-full flex-col gap-2 sm:order-none sm:flex-1 sm:basis-0">
                    {!list.length && <span className={`flex min-h-[42px] items-center text-[14.5px] ${MUTED}`}>Cerrado</span>}
                    {list.map((r, i) => (
                      <div key={i} className="flex items-center gap-2">
                        {[0, 1].map((k) => (
                          <span key={k} className="contents">
                            {k === 1 && <span className={MUTED}>a</span>}
                            <input type="time" step={300} className={`${INPUT} w-[112px] tabular-nums`} value={r[k]} aria-label={`${DAYS[d]}, tramo ${i + 1}, ${k ? "hasta" : "desde"}`}
                              onChange={(e) => setDay(d, list.map((x, j) => (j === i ? (k ? [x[0], e.target.value] : [e.target.value, x[1]]) : x) as Range))} />
                          </span>
                        ))}
                        <button type="button" onClick={() => setDay(d, list.filter((_, j) => j !== i))} className={`grid h-10 w-10 place-items-center rounded-full hover:bg-[#F4F4F8] dark:hover:bg-white/5 ${MUTED}`} aria-label={`Quitar el tramo ${i + 1} del ${DAYS[d].toLowerCase()}`}><X className="h-4 w-4" /></button>
                      </div>
                    ))}
                  </div>
                  {list.length > 0 && (
                    <div className="ml-auto">
                      <button type="button" onClick={() => addRange(d)} className="inline-flex min-h-[42px] items-center gap-1 rounded-[10px] px-2 text-[13.5px] font-bold text-[#1D33FD] hover:bg-[#EEF0FF] dark:text-[#8E9BFF] dark:hover:bg-indigo-500/10"><Plus className="h-4 w-4" />Tramo</button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          <button type="button" onClick={() => { const l = p.week["1"] || []; set({ week: { ...p.week, "2": l, "3": l, "4": l, "5": l } }); }} className="mt-1 inline-flex min-h-[42px] items-center gap-1.5 rounded-[10px] px-2 text-[14px] font-bold text-[#1D33FD] hover:bg-[#EEF0FF] dark:text-[#8E9BFF] dark:hover:bg-indigo-500/10"><Copy className="h-4 w-4" />Poner el horario del lunes de martes a viernes</button>
          <div className="mt-3 border-t border-[#F1F1F5] pt-4 dark:border-[#1E2536]">
            <span className={LABEL}>Días sueltos cerrados</span>
            <div className="flex flex-wrap items-center gap-2">
              {p.blocked.map((d) => (
                <span key={d} className="inline-flex min-h-[38px] items-center gap-1 rounded-full bg-[#F4F4F8] pl-3.5 pr-1 text-[14px] font-semibold dark:bg-white/10">{dayIn(`${d}T12:00:00Z`, "UTC")}{d.slice(0, 4) !== String(new Date().getFullYear()) ? ` de ${d.slice(0, 4)}` : ""}
                  <button type="button" onClick={() => set({ blocked: p.blocked.filter((x) => x !== d) })} className="grid h-8 w-8 place-items-center rounded-full hover:bg-black/5 dark:hover:bg-white/10" aria-label={`Volver a abrir el ${d}`}><X className="h-3.5 w-3.5" /></button>
                </span>
              ))}
              <input type="date" className={INPUT} value={newDay} onChange={(e) => setNewDay(e.target.value)} aria-label="Día que quieres cerrar" />
              <button type="button" disabled={!newDay} className={`${BTN_GHOST} disabled:opacity-50`} onClick={() => { set({ blocked: [...new Set([...p.blocked, newDay])].sort() }); setNewDay(""); }}>Cerrar ese día</button>
            </div>
          </div>
        </Block>

        <Block title="Cómo son las reuniones">
          <span className={LABEL}>Duración</span>
          <div className="flex flex-wrap gap-2">
            {[15, 20, 30, 45, 60, 90].map((n) => { const on = p.durations.includes(n); return <button key={n} type="button" aria-pressed={on} className={chip(on)} onClick={() => set({ durations: on ? p.durations.filter((x) => x !== n) : [...p.durations, n].sort((a, b) => a - b) })}>{n} min</button>; })}
          </div>
          <p className={`mt-1.5 text-[13.5px] ${MUTED}`}>Si marcas varias, elige quien reserva.</p>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            <Opt label="Un hueco cada" value={p.step_min} onChange={(n) => set({ step_min: n })} options={[[15, "15 minutos"], [20, "20 minutos"], [30, "30 minutos"], [60, "1 hora"]]} />
            <Opt label="Descanso entre reuniones" value={p.buffer_min} onChange={(n) => set({ buffer_min: n })} options={[[0, "Sin descanso"], [5, "5 minutos"], [10, "10 minutos"], [15, "15 minutos"], [30, "30 minutos"]]} />
            <Opt label="Antelación mínima" value={p.notice_hours} onChange={(n) => set({ notice_hours: n })} options={[[0, "Sin mínimo"], [1, "1 hora"], [2, "2 horas"], [4, "4 horas"], [12, "12 horas"], [24, "1 día"], [48, "2 días"]]} />
            <Opt label="Se puede reservar hasta" value={p.max_days} onChange={(n) => set({ max_days: n })} options={[[7, "1 semana vista"], [14, "2 semanas vista"], [30, "1 mes vista"], [60, "2 meses vista"], [90, "3 meses vista"]]} />
            <Opt label="Tope al día" value={p.max_per_day} onChange={(n) => set({ max_per_day: n })} options={[[0, "Sin tope"], [2, "2 reuniones"], [3, "3 reuniones"], [4, "4 reuniones"], [5, "5 reuniones"], [6, "6 reuniones"], [8, "8 reuniones"]]} />
          </div>
        </Block>

        <Block title="Lo que lee quien reserva" sub="La página sale en español o en inglés según el navegador de cada persona.">
          <div className="grid gap-4 sm:grid-cols-2">
            <label><span className={LABEL}>Título</span><input className={`${INPUT} w-full`} maxLength={90} value={p.title} onChange={(e) => set({ title: e.target.value })} /></label>
            <label><span className={LABEL}>Con quién se reúne</span><input className={`${INPUT} w-full`} maxLength={60} value={p.host_name} onChange={(e) => set({ host_name: e.target.value })} /></label>
            <label className="sm:col-span-2"><span className={LABEL}>Texto (opcional)</span><textarea className={`${INPUT} min-h-[84px] w-full`} maxLength={600} value={p.description || ""} onChange={(e) => set({ description: e.target.value })} placeholder="De qué hablaréis y para quién es" /></label>
            <label className="sm:col-span-2"><span className={LABEL}>Título en inglés (opcional)</span><input className={`${INPUT} w-full`} maxLength={90} value={p.title_en || ""} onChange={(e) => set({ title_en: e.target.value })} placeholder={`Meeting with ${p.host_name}`} /></label>
            <label className="sm:col-span-2"><span className={LABEL}>Texto en inglés (opcional)</span><textarea className={`${INPUT} min-h-[84px] w-full`} maxLength={600} value={p.description_en || ""} onChange={(e) => set({ description_en: e.target.value })} /></label>
          </div>
          {!settings.is_main && <label className="mt-4 block max-w-[340px]"><span className={LABEL}>Tu enlace: funnyleads.com/reunion/…</span><input className={`${INPUT} w-full`} maxLength={40} value={p.slug} onChange={(e) => set({ slug: e.target.value.toLowerCase() })} /></label>}
          <label className="mt-4 flex items-center gap-3 text-[14.5px] font-semibold"><Switch checked={p.ask_phone} onCheckedChange={(v) => set({ ask_phone: v })} />Pedir también el teléfono</label>
        </Block>

        {error && <p role="alert" className="rounded-[12px] bg-rose-50 px-4 py-3 text-[14.5px] font-semibold text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">{error}</p>}
        <div className={`z-10 flex lg:sticky lg:bottom-3 flex-wrap items-center justify-between gap-3 ${CARD} px-4 py-3 shadow-[0_12px_32px_rgba(16,24,40,.12)]`}>
          <span className={`text-[14px] font-semibold ${MUTED}`}>{dirty ? "Tienes cambios sin guardar" : "Todo guardado"}</span>
          <div className="flex gap-2">
            {dirty && settings.saved && <button type="button" className={BTN_GHOST} onClick={() => { setP(settings.page); setError(null); }}>Descartar</button>}
            <button type="button" className={BTN_PRIMARY} disabled={!dirty || saving} onClick={() => void save()}>{saving && <Loader2 className="h-4 w-4 animate-spin" />}Guardar horario</button>
          </div>
        </div>
      </div>
      <Preview api={api} settings={settings} />
    </div>
  );
}

function Preview({ api, settings }: { api: AdminApi; settings: AdminSettings }) {
  const [data, setData] = useState<{ slots: string[]; minutes: number; timezone: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [other, setOther] = useState("Europe/London");
  const can = settings.calendar.can_create && settings.saved;
  const load = async () => {
    setBusy(true); setError(null);
    try { setData(await api.preview()); } catch (e) { setData(null); setError((e as Error).message); } finally { setBusy(false); }
  };
  useEffect(() => { if (can) void load(); }, [can, settings.page]); // eslint-disable-line react-hooks/exhaustive-deps
  const days = data ? [...slotsByDay(data.slots, data.timezone).entries()].slice(0, 3) : [];
  return (
    <section className={`${CARD} p-5 xl:sticky xl:top-4`} aria-live="polite">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[17px] font-extrabold tracking-[-0.01em]">Tus próximos huecos</h2>
        {can && <button type="button" onClick={() => void load()} disabled={busy} className={`grid h-10 w-10 place-items-center rounded-full hover:bg-[#F4F4F8] dark:hover:bg-white/5 ${MUTED}`} aria-label="Volver a mirar"><RefreshCw className={`h-4 w-4 ${busy ? "animate-spin" : ""}`} /></button>}
      </div>
      {!can ? <p className={`mt-2 text-[14px] leading-relaxed ${MUTED}`}>{settings.calendar.can_create ? "Guarda tu horario y aquí verás los huecos que quedan libres." : "Conecta tu Google Calendar y aquí verás los huecos que quedan libres."}</p>
        : error ? <p role="alert" className="mt-3 rounded-[12px] bg-rose-50 px-3 py-2.5 text-[14px] text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">{error}</p>
        : !data ? <p className={`mt-4 flex items-center gap-2 text-[14px] ${MUTED}`}><Loader2 className="h-4 w-4 animate-spin" />Mirando tu Google Calendar…</p>
        : <>
          <p className={`mt-0.5 text-[14px] leading-relaxed ${MUTED}`}>Con lo que ya tienes en Google Calendar quitado.</p>
          <label className="mt-3 block"><span className={LABEL}>Comparar con la hora de</span>
            <select className={`${INPUT} w-full`} value={other} onChange={(e) => setOther(e.target.value)}>{COMPARE.map((z) => <option key={z} value={z}>{tzCity(z)}</option>)}</select>
          </label>
          {!days.length && <p className="mt-4 rounded-[12px] bg-[#FFF4E5] px-3 py-2.5 text-[14px] text-[#92400E] dark:bg-amber-500/15 dark:text-amber-300">No sale ningún hueco. Revisa el horario o la antelación.</p>}
          {days.map(([d, list]) => (
            <div key={d} className="mt-4">
              <p className="mb-1 text-[14.5px] font-bold first-letter:uppercase">{dayIn(list[0], data.timezone)}</p>
              <table className="w-full text-[14px] tabular-nums">
                <thead><tr className={`text-left text-[12.5px] ${MUTED}`}><th className="py-1 font-semibold">Tú ({tzCity(data.timezone)})</th><th className="py-1 font-semibold">{tzCity(other)}</th></tr></thead>
                <tbody>{list.slice(0, 6).map((s) => <tr key={s} className="border-t border-[#F1F1F5] dark:border-[#1E2536]"><td className="py-1.5 font-bold">{hourIn(s, data.timezone)}</td><td className="py-1.5">{hourIn(s, other)}</td></tr>)}</tbody>
              </table>
              {list.length > 6 && <p className={`mt-1 text-[13px] ${MUTED}`}>y {list.length - 6} más ese día</p>}
            </div>
          ))}
        </>}
    </section>
  );
}
