// Fechas de las respuestas programadas del Unibox (27-11-2026): las opciones rápidas del botón
// "Programar" y cómo se dice cuándo saldrá ("Se enviará mañana a las 9:00").
// Todo en la hora local de quien programa, que es la que ve en pantalla.

export interface SchedulePreset { key: string; label: string; at: Date }

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sept", "oct", "nov", "dic"];
const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const MIN_AHEAD_MS = 60_000;
const MAX_AHEAD_MS = 366 * 86_400_000;

const at = (base: Date, addDays: number, hour: number, minute = 0) => {
  const d = new Date(base);
  d.setDate(d.getDate() + addDays);
  d.setHours(hour, minute, 0, 0);
  return d;
};

const dayDiff = (a: Date, b: Date) => {
  const x = new Date(a); x.setHours(0, 0, 0, 0);
  const y = new Date(b); y.setHours(0, 0, 0, 0);
  return Math.round((y.getTime() - x.getTime()) / 86_400_000);
};

export const hora = (d: Date) => `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`;

/** Opciones del menú. "Esta tarde" sólo si aún falta para las 16:00. */
export function schedulePresets(now: Date = new Date()): SchedulePreset[] {
  const list: SchedulePreset[] = [];
  const inOneHour = new Date(now.getTime() + 3_600_000);
  inOneHour.setSeconds(0, 0);
  list.push({ key: "1h", label: "Dentro de 1 hora", at: inOneHour });
  const thisAfternoon = at(now, 0, 16);
  if (thisAfternoon.getTime() - now.getTime() >= 3_600_000) list.push({ key: "tarde", label: "Esta tarde", at: thisAfternoon });
  list.push({ key: "manana", label: "Mañana por la mañana", at: at(now, 1, 9) });
  list.push({ key: "manana-tarde", label: "Mañana por la tarde", at: at(now, 1, 16) });
  // Próximo lunes: nunca hoy; si mañana es lunes, ya sale arriba como "mañana" pero se deja igual.
  const toMonday = ((8 - now.getDay()) % 7) || 7;
  list.push({ key: "lunes", label: "Próximo lunes", at: at(now, toMonday, 9) });
  return list;
}

/** "hoy a las 16:00", "mañana a las 9:00", "el lunes 1 dic a las 9:00", "el 15 ene 2027 a las 9:00". */
export function whenLabel(d: Date, now: Date = new Date()): string {
  const diff = dayDiff(now, d);
  const h = hora(d);
  if (diff === 0) return `hoy a las ${h}`;
  if (diff === 1) return `mañana a las ${h}`;
  const fecha = `${d.getDate()} ${MESES[d.getMonth()]}${d.getFullYear() !== now.getFullYear() ? ` ${d.getFullYear()}` : ""}`;
  if (diff > 1 && diff < 7) return `el ${DIAS[d.getDay()]} ${fecha} a las ${h}`;
  return `el ${fecha} a las ${h}`;
}

/** Texto corto para la opción del menú: "lun 1 dic, 9:00". */
export function shortWhen(d: Date): string {
  return `${DIAS[d.getDay()].slice(0, 3)} ${d.getDate()} ${MESES[d.getMonth()]}, ${hora(d)}`;
}

/** null si la fecha vale; si no, por qué. */
export function scheduleError(d: Date | null, now: Date = new Date()): string | null {
  if (!d || Number.isNaN(d.getTime())) return "Elige el día y la hora.";
  if (d.getTime() - now.getTime() < MIN_AHEAD_MS) return "Elige una hora a partir de dentro de un minuto.";
  if (d.getTime() - now.getTime() > MAX_AHEAD_MS) return "Como mucho, dentro de un año.";
  return null;
}

/** "2026-11-27" y "09:30" (inputs date/time) → fecha local. */
export function fromInputs(date: string, time: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date || "");
  const t = /^(\d{2}):(\d{2})$/.exec(time || "");
  if (!m || !t) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(t[1]), Number(t[2]), 0, 0);
  return d.getMonth() === Number(m[2]) - 1 ? d : null;
}

export const toDateInput = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const toTimeInput = (d: Date) => `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
