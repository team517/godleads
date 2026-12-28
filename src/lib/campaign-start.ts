// Programar campaña (28-12-2026): qué día y a qué hora arranca sola. Una fila por campaña en
// `campaign_starts`; a su hora, el servidor la pone en marcha (run_campaign_starts, cada minuto).
// El día y la hora se eligen y se dicen en la hora de QUIEN MIRA (su reloj), como en el Unibox y el Calendario:
// muchas campañas llevan «UTC» de fábrica. El horario de envío, en cambio, va siempre en la zona de la campaña.
import { addDays, dayIn, inZone, isoWeekday, offsetMin, tzCity, validTz } from "../../supabase/functions/_shared/booking";

export type CampaignStart = { campaign_id: string; run_at: string; status: "scheduled" | "failed"; error: string | null };
export type StartMap = Record<string, CampaignStart>;

export interface SendSchedule { tz: string; days: string[]; start: number; end: number }

const KEYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];
const DIA = ["lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];
const MES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sept", "oct", "nov", "dic"];
const MIN = 60_000, DAY = 86_400_000;

/** El horario de envío de la campaña con las mismas reglas que el motor (sin zona, UTC; franja imposible, 9–18). */
export function sendSchedule(c: { timezone?: string | null; send_days?: string[] | null; send_start_hour?: number | null; send_end_hour?: number | null } | null | undefined): SendSchedule {
  const start = c?.send_start_hour ?? 9, end = c?.send_end_hour ?? 18;
  return { tz: validTz(c?.timezone) ? c!.timezone! : "UTC", days: c?.send_days ?? KEYS.slice(0, 5), ...(start < end ? { start, end } : { start: 9, end: 18 }) };
}

/** «2027-01-04» + «09:00» en esa zona → instante. null si falta algo. */
export function zonedTime(day: string, time: string, tz: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !/^\d{2}:\d{2}$/.test(time)) return null;
  const wall = Date.parse(`${day}T${time}:00Z`);
  if (Number.isNaN(wall)) return null;
  return wall - offsetMin(wall - offsetMin(wall, tz) * MIN, tz) * MIN;
}

/** La zona del reloj de quien mira. */
export function myZone(): string {
  try { const tz = Intl.DateTimeFormat().resolvedOptions().timeZone; if (validTz(tz)) return tz; } catch { /* navegador antiguo */ }
  return "Europe/Madrid";
}

/** «9:00» en vez de «09:00». */
const hm = (time: string) => time.replace(/^0/, "");
export const isSendDay = (day: string, s: SendSchedule) => s.days.includes(KEYS[isoWeekday(day) - 1]);
export const zoneName = (tz: string) => (tz === "UTC" ? "hora UTC" : `hora de ${tzCity(tz)}`);

/** «lunes 4 de enero a las 9:00» */
export function longWhen(t: number, tz: string): string {
  return `${dayIn(new Date(t).toISOString(), tz)} a las ${hm(inZone(t, tz).time)}`;
}
/** «lun 4 ene, 9:00» (con el año sólo si queda lejos). */
export function shortStart(t: number, tz: string, now = Date.now()): string {
  const { day, time } = inZone(t, tz), [y, m, d] = day.split("-").map(Number);
  return `${DIA[isoWeekday(day) - 1].slice(0, 3)} ${d} ${MES[m - 1]}${t - now > 200 * DAY ? ` ${y}` : ""}, ${hm(time)}`;
}
/** «dentro de 20 minutos», «hoy, dentro de 5 horas», «mañana», «dentro de 6 días». */
export function untilStart(t: number, tz: string, now = Date.now()): string {
  const min = Math.max(1, Math.round((t - now) / MIN));
  const days = Math.round((Date.parse(inZone(t, tz).day) - Date.parse(inZone(now, tz).day)) / DAY);
  if (min < 60) return `dentro de ${min} ${min === 1 ? "minuto" : "minutos"}`;
  if (days === 0) { const h = Math.round(min / 60); return `hoy, dentro de ${h} ${h === 1 ? "hora" : "horas"}`; }
  return days === 1 ? "mañana" : `dentro de ${days} días`;
}

/** null si vale; si no, por qué. */
export function startError(t: number | null, now = Date.now()): string | null {
  if (t === null) return "Elige el día y la hora.";
  if (t < now + MIN) return "Esa hora ya ha pasado.";
  if (t > now + 366 * DAY) return "Como mucho, dentro de un año.";
  return null;
}

/** Cuándo podrán salir los primeros correos si arranca en `t`: dentro de sus días y horas de envío. */
export function firstSend(t: number, s: SendSchedule): number | null {
  const at = inZone(t, s.tz), hour = Number(at.time.slice(0, 2));
  if (isSendDay(at.day, s) && hour >= s.start && hour < s.end) return t;
  for (let i = isSendDay(at.day, s) && hour < s.start ? 0 : 1; i <= 7; i++) {
    const day = addDays(at.day, i);
    if (isSendDay(day, s)) return zonedTime(day, `${String(s.start).padStart(2, "0")}:00`, s.tz);
  }
  return null;
}

/** Lo primero que se propone: el próximo día de envío (desde mañana) a la hora en que empieza a enviar, dicho en `tz`. */
export function defaultStart(s: SendSchedule, tz: string, now = Date.now()): { day: string; time: string } {
  let day = addDays(inZone(now, s.tz).day, 1);
  for (let i = 0; i < 7 && s.days.length && !isSendDay(day, s); i++) day = addDays(day, 1);
  return inZone(zonedTime(day, `${String(s.start).padStart(2, "0")}:00`, s.tz)!, tz);
}

/** Atajos del calendario. */
export function startPresets(tz: string, now = Date.now()): { label: string; day: string }[] {
  const today = inZone(now, tz).day, monday = addDays(today, 8 - isoWeekday(today));
  const list = [{ label: "Mañana", day: addDays(today, 1) }, { label: "Próximo lunes", day: monday }, { label: "En una semana", day: addDays(today, 7) }];
  return list.filter((p, i) => list.findIndex((x) => x.day === p.day) === i);
}

/** Las semanas de un mes («2027-01»), de lunes a domingo; null = hueco. */
export function monthCells(month: string): (string | null)[] {
  const out: (string | null)[] = Array(isoWeekday(`${month}-01`) - 1).fill(null);
  for (let d = `${month}-01`; d.startsWith(month); d = addDays(d, 1)) out.push(d);
  return out;
}
export function shiftMonth(month: string, n: number): string {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
}
export function monthName(month: string): string {
  const s = new Intl.DateTimeFormat("es-ES", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(`${month}-01T12:00:00Z`));
  return s.charAt(0).toUpperCase() + s.slice(1).replace(" de ", " ");
}

/* ── Base de datos ── */

/** Las programaciones de mis campañas. null: no se pudieron leer (o la tabla aún no está) → sin botón. */
export async function loadStarts(db: any, userId: string): Promise<StartMap | null> {
  const { data, error } = await db.from("campaign_starts").select("campaign_id, run_at, status, error").eq("user_id", userId);
  if (error || !Array.isArray(data)) return null;
  return Object.fromEntries((data as CampaignStart[]).map((r) => [r.campaign_id, r]));
}
export async function saveStart(db: any, userId: string, campaignId: string, t: number): Promise<string | null> {
  const { error } = await db.from("campaign_starts")
    .upsert({ campaign_id: campaignId, user_id: userId, run_at: new Date(t).toISOString(), status: "scheduled", error: null }, { onConflict: "campaign_id" });
  return error ? error.message || "No se pudo programar la campaña" : null;
}
export async function cancelStart(db: any, campaignId: string): Promise<string | null> {
  const { error } = await db.from("campaign_starts").delete().eq("campaign_id", campaignId);
  return error ? error.message || "No se pudo quitar la programación" : null;
}
