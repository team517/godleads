// Programación de campañas (04-12-2026): lotes de leads y cambios de copy que entran solos, y la PREVISIÓN de
// envío para saber qué día la campaña llega a un % (p. ej. 80 %) y cuándo se queda sin leads nuevos.
// SOLO para las cuentas de la agencia (hello@ y support@). La base de datos aplica la misma lista (schedule_allowed).
//
// La previsión es una simulación día a día, PURA (sin red), con las mismas reglas que el motor:
//   · capacidad del día = suma de topes de los buzones de la campaña (con su subida de warm-up/slow ramp), cada
//     uno repartido entre las campañas activas que lo usan, y nunca más que el límite diario de la campaña;
//   · reparto entre primeros correos y seguimientos según el modo de la campaña (lead-mix);
//   · los seguimientos vencen «espera» días después del paso anterior; lo que no cabe, sale al día siguiente;
//   · solo se envía en los días de envío de la campaña.
// Es una ESTIMACIÓN: no cuenta respuestas, rebotes ni bajas (que acortan las secuencias).
import { effectiveDailyLimit, type WarmupAccount } from "@/lib/warmup";
import { resolveNewPct } from "@/lib/lead-mix";

export const SCHEDULE_EMAILS = ["hello@onepulso.blog", "support@onepulso.online"];

export function canUseSchedule(email: string | null | undefined): boolean {
  return SCHEDULE_EMAILS.includes(String(email || "").trim().toLowerCase());
}

const DAY_KEYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;

export interface ForecastAccount extends WarmupAccount {
  id: string;
  status?: string | null;
  /** En cuántas campañas activas está el buzón (esta incluida): su tope se reparte entre ellas. */
  share?: number | null;
}

export interface ForecastBatch {
  id: string;
  count: number;
  /** Por fecha: el día (YYYY-MM-DD) en que entra. */
  date?: string | null;
  /** Por progreso: entra al día siguiente de llegar a este %. */
  atPct?: number | null;
}

/** Follow-ups programados: pasos que se añaden al final de la secuencia (sus esperas, en días). */
export interface ForecastStepAdd {
  id: string;
  delays: number[];
  date?: string | null;
  atPct?: number | null;
}

export interface ForecastInput {
  /** Hoy, YYYY-MM-DD (en la zona de la campaña). */
  today: string;
  horizonDays?: number;
  total: number;
  pending: number;
  /** delay_days de cada paso, en orden (el primero no cuenta). */
  steps: number[];
  /** Leads en secuencia: pasos ya enviados (current_step), fecha del último envío y cuántos. */
  followups?: { step: number; last_sent: string; n: number }[];
  sendDays?: string[] | null;
  dailyLimit?: number | null;
  mixMode?: string | null;
  newLeadPct?: number | null;
  accounts: ForecastAccount[];
  /** Días de envío reales que lleva cada buzón (my_account_sending_days), para su rampa. */
  realSendDays?: Record<string, number>;
  batches?: ForecastBatch[];
  stepAdds?: ForecastStepAdd[];
}

export interface ForecastDay {
  date: string;
  sendDay: boolean;
  cap: number;
  newSent: number;
  fuSent: number;
  contacted: number;
  total: number;
  pending: number;
  pct: number;
  batches: string[];
  /** Follow-ups programados que entran ese día. */
  stepAdds: string[];
  /** Pasos que tiene la secuencia ese día. */
  steps: number;
}

export interface Forecast {
  days: ForecastDay[];
  /** Capacidad de hoy (o del primer día de envío) para la campaña. */
  capToday: number;
  pctNow: number;
  /** Primer día en que no quedan leads nuevos por contactar (null = no pasa en el horizonte). */
  outOfLeads: string | null;
}

export function addDays(iso: string, n: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function dayDiff(a: string, b: string): number {
  return Math.round((Date.parse(`${a}T12:00:00Z`) - Date.parse(`${b}T12:00:00Z`)) / 86_400_000);
}
function weekday(iso: string): string {
  return DAY_KEYS[new Date(`${iso}T12:00:00Z`).getUTCDay()];
}

/** Tope del día para la campaña: buzones conectados, cada uno con su rampa y repartido entre sus campañas. */
export function campaignCapacity(accounts: ForecastAccount[], realSendDays: Record<string, number>, sendDaysAhead: number, dailyLimit: number | null | undefined): number {
  let cap = 0;
  for (const a of accounts) {
    if (a.status && a.status !== "connected") continue;
    const lim = effectiveDailyLimit(a, (realSendDays[a.id] ?? 0) + sendDaysAhead).limit;
    cap += lim / Math.max(1, Number(a.share) || 1);
  }
  cap = Math.floor(cap);
  const dl = Number(dailyLimit) || 0;
  return dl > 0 ? Math.min(dl, cap) : cap;
}

export function forecastCampaign(input: ForecastInput): Forecast {
  const horizon = Math.max(1, Math.min(365, input.horizonDays ?? 60));
  const steps = input.steps.length ? [...input.steps] : [0];
  const sendDays = new Set((input.sendDays && input.sendDays.length ? input.sendDays : ["mon", "tue", "wed", "thu", "fri"]).map((d) => d.toLowerCase()));
  const realSendDays = input.realSendDays || {};

  let total = Math.max(0, input.total);
  let pending = Math.max(0, Math.min(total, input.pending));
  let contacted = total - pending;
  // Seguimientos que vencen: día (índice desde hoy) → [{paso que toca (índice), n}]
  const due = new Map<number, { next: number; n: number }[]>();
  const push = (dayIdx: number, next: number, n: number) => {
    if (next >= steps.length || n <= 0) return;
    const at = Math.max(0, dayIdx);
    const list = due.get(at) || [];
    list.push({ next, n });
    due.set(at, list);
  };
  for (const f of input.followups || []) {
    const next = Math.max(1, Number(f.step) || 0);
    push(dayDiff(addDays(f.last_sent, steps[next] ?? 0), input.today), next, Number(f.n) || 0);
  }

  const byDate = new Map<string, ForecastBatch[]>();
  const byPct: ForecastBatch[] = [];
  for (const b of input.batches || []) {
    if (b.date) { const k = b.date < input.today ? input.today : b.date; byDate.set(k, [...(byDate.get(k) || []), b]); }
    else if (b.atPct != null) byPct.push(b);
  }
  byPct.sort((a, b) => (a.atPct ?? 0) - (b.atPct ?? 0));
  const addByDate = new Map<string, ForecastStepAdd[]>();
  const addByPct: ForecastStepAdd[] = [];
  for (const a of input.stepAdds || []) {
    if (a.date) { const k = a.date < input.today ? input.today : a.date; addByDate.set(k, [...(addByDate.get(k) || []), a]); }
    else if (a.atPct != null) addByPct.push(a);
  }
  addByPct.sort((a, b) => (a.atPct ?? 0) - (b.atPct ?? 0));
  // Al añadir pasos, los leads que esperaban el siguiente paso inexistente ya terminaron (el motor los da por
  // completados): solo los reciben los que siguen en secuencia y los nuevos.
  const extend = (a: ForecastStepAdd) => { for (const d of a.delays) steps.push(Math.max(0, Number(d) || 0)); };

  let backlog: { next: number; n: number }[] = [];
  let sendIdx = 0;
  let pctPendingBatch: ForecastBatch | null = null;
  const days: ForecastDay[] = [];
  let outOfLeads: string | null = null;
  let capToday = 0;

  for (let i = 0; i < horizon; i++) {
    const date = addDays(input.today, i);
    const applied: string[] = [];
    // Lotes que entran hoy: los de fecha y el de % que se cumplió ayer.
    for (const b of byDate.get(date) || []) { total += b.count; pending += b.count; applied.push(b.id); }
    if (pctPendingBatch) { total += pctPendingBatch.count; pending += pctPendingBatch.count; applied.push(pctPendingBatch.id); pctPendingBatch = null; }
    const added: string[] = [];
    for (const a of addByDate.get(date) || []) { extend(a); added.push(a.id); }
    while (addByPct.length && pctNowSim(contacted, total) >= (addByPct[0].atPct ?? 101)) { const a = addByPct.shift()!; extend(a); added.push(a.id); }

    backlog = [...backlog, ...(due.get(i) || [])];
    const isSend = sendDays.has(weekday(date));
    let cap = 0, newSent = 0, fuSent = 0;
    if (isSend) {
      cap = campaignCapacity(input.accounts, realSendDays, sendIdx, input.dailyLimit);
      if (!capToday) capToday = cap;
      const fuDue = backlog.reduce((s, x) => s + x.n, 0);
      const pctNew = resolveNewPct({ mode: input.mixMode, pct: input.newLeadPct, steps: steps.length, dailyLimit: cap, followupsDueToday: fuDue });
      let fuRoom: number, newRoom: number;
      if (pctNew == null) { fuRoom = Math.min(fuDue, cap); newRoom = cap - fuRoom; }
      else { newRoom = Math.round((cap * pctNew) / 100); fuRoom = cap - newRoom; }
      newSent = Math.min(pending, newRoom);
      fuSent = Math.min(fuDue, fuRoom);
      // Nada se desperdicia: lo que sobra de una parte pasa a la otra.
      if (fuSent < fuRoom) newSent = Math.min(pending, newSent + (fuRoom - fuSent));
      if (newSent < newRoom) fuSent = Math.min(fuDue, fuSent + (newRoom - newSent));
      // Seguimientos: primero los más antiguos.
      let left = fuSent;
      const rest: { next: number; n: number }[] = [];
      for (const x of backlog) {
        const take = Math.min(left, x.n);
        if (take > 0) { push(i + (steps[x.next + 1] ?? 0), x.next + 1, take); left -= take; }
        if (x.n - take > 0) rest.push({ next: x.next, n: x.n - take });
      }
      backlog = rest;
      pending -= newSent;
      contacted += newSent;
      push(i + (steps[1] ?? 0), 1, newSent);
      sendIdx++;
    }
    const pct = total > 0 ? Math.round((contacted / total) * 1000) / 10 : 0;
    days.push({ date, sendDay: isSend, cap, newSent, fuSent, contacted, total, pending, pct, batches: applied, stepAdds: added, steps: steps.length });
    if (outOfLeads == null && pending === 0 && total > 0) outOfLeads = date;
    if (outOfLeads && pending > 0) outOfLeads = null; // un lote nuevo lo rellenó
    // Lote por %: si hoy se llega, entra mañana (el vigilante pasa cada 5 min).
    if (!pctPendingBatch && byPct.length && pct >= (byPct[0].atPct ?? 101)) pctPendingBatch = byPct.shift()!;
  }

  const pctNow = input.total > 0 ? Math.round(((input.total - input.pending) / input.total) * 1000) / 10 : 0;
  return { days, capToday, pctNow, outOfLeads };
}

function pctNowSim(contacted: number, total: number): number {
  return total > 0 ? Math.round((contacted / total) * 1000) / 10 : 0;
}

/** Primer día de la previsión en que se llega a `pct` (null si no se llega en el horizonte). */
export function reachDate(f: Forecast, pct: number): string | null {
  return f.days.find((d) => d.pct >= pct)?.date ?? null;
}

/** Fecha corta en español: «vie 5 dic». */
export function fmtDay(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(`${iso}T12:00:00Z`);
  return d.toLocaleDateString("es-ES", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).replace(/\./g, "");
}

/** Hoy en una zona horaria, YYYY-MM-DD. */
export function todayIn(tz: string | null | undefined, now = new Date()): string {
  try { return new Intl.DateTimeFormat("en-CA", { timeZone: tz || "Europe/Madrid", year: "numeric", month: "2-digit", day: "2-digit" }).format(now); }
  catch { return now.toISOString().slice(0, 10); }
}
