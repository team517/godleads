/* CRM (20-12-2026): embudo de interesados y clientes. Aquí va todo lo que no es pantalla —
   etapas, importes, importar CSV, enlace de Google Calendar— para poder probarlo sin la base. */
import Papa from "papaparse";
import { findEmailColumn } from "@/lib/email-column";

export type CrmStage = "interesado" | "reunion" | "propuesta" | "negociacion" | "cliente" | "perdido";
export type CrmSource = "campana" | "linkedin" | "importado" | "manual" | "unibox";
export type CrmActivityKind = "nota" | "llamada" | "no_contesta" | "email" | "reunion" | "etapa" | "follow_up" | "respuesta" | "importado" | "tarea";

export interface CrmContact {
  id: string;
  user_id?: string;
  email: string;
  name: string | null;
  company: string | null;
  title: string | null;
  phone: string | null;
  linkedin: string | null;
  website: string | null;
  city: string | null;
  stage: CrmStage;
  source: CrmSource;
  source_label: string | null;
  campaign_id: string | null;
  lead_id: string | null;
  value: number | null;
  next_step: string | null;
  next_step_at: string | null;
  won_at: string | null;
  last_activity_at: string;
  created_at: string;
  updated_at?: string;
}

export interface CrmActivity {
  id: string;
  contact_id: string;
  kind: CrmActivityKind;
  text: string | null;
  at: string;
  meta: Record<string, unknown> | null;
}

export interface CrmSettings { ticket_medio: number; auto_interesados: boolean }
export const DEFAULT_SETTINGS: CrmSettings = { ticket_medio: 0, auto_interesados: true };

export interface StageDef { key: CrmStage; label: string; short: string; color: string; prob: number; chip: string }
/** Las 5 etapas del embudo + Perdido (fuera del tablero). prob = probabilidad de cierre para la previsión. */
export const STAGES: StageDef[] = [
  { key: "interesado", label: "Interesado", short: "Interesado", color: "#16A34A", prob: 0.2, chip: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300" },
  { key: "reunion", label: "Reunión", short: "Reunión", color: "#1D33FD", prob: 0.4, chip: "bg-indigo-50 text-[#1D33FD] dark:bg-indigo-500/15 dark:text-indigo-300" },
  { key: "propuesta", label: "Propuesta", short: "Propuesta", color: "#6A1BFD", prob: 0.6, chip: "bg-violet-50 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300" },
  { key: "negociacion", label: "Negociación", short: "Negociación", color: "#F59E0B", prob: 0.8, chip: "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300" },
  { key: "cliente", label: "Cliente", short: "Cliente", color: "#0C7A4B", prob: 1, chip: "bg-green-100 text-green-800 dark:bg-green-500/20 dark:text-green-300" },
];
export const LOST: StageDef = { key: "perdido", label: "Perdido", short: "Perdido", color: "#71717A", prob: 0, chip: "bg-zinc-100 text-zinc-600 dark:bg-zinc-500/20 dark:text-zinc-300" };
export const stageDef = (s: CrmStage): StageDef => STAGES.find((x) => x.key === s) || LOST;
export const OPEN_STAGES: CrmStage[] = ["interesado", "reunion", "propuesta", "negociacion"];

export const SOURCE_LABEL: Record<CrmSource, string> = {
  campana: "Campaña", linkedin: "LinkedIn", importado: "Importado", manual: "Añadido a mano", unibox: "Unibox",
};

/** Importe de un contacto: el suyo o, si no tiene, el ticket medio. */
export const valueOf = (c: Pick<CrmContact, "value">, ticket: number): number =>
  c.value != null && Number.isFinite(Number(c.value)) ? Number(c.value) : ticket;

// es-ES no agrupa los números de 4 cifras: se agrupa a mano para que 8400 salga 8.400.
const group = (a: number) => String(a).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
export function money(n: number, compact = false): string {
  const v = Math.round(Number(n) || 0), sign = v < 0 ? "-" : "", a = Math.abs(v);
  if (compact && a >= 100_000) return `${sign}${group(Math.round(a / 1000))} k€`;
  return `${sign}${group(a)} €`;
}

export interface CrmTotals {
  open: number; openCount: number; forecast: number; wonMonth: number; wonMonthCount: number;
  interested: number; interestedValue: number; clients: number;
}
/** Cifras de la cabecera: en juego, previsión (ponderada por etapa), ganado este mes. */
export function totals(list: CrmContact[], ticket: number, now = new Date()): CrmTotals {
  const t: CrmTotals = { open: 0, openCount: 0, forecast: 0, wonMonth: 0, wonMonthCount: 0, interested: 0, interestedValue: 0, clients: 0 };
  const y = now.getFullYear(), m = now.getMonth();
  for (const c of list) {
    const v = valueOf(c, ticket);
    if (OPEN_STAGES.includes(c.stage)) { t.open += v; t.openCount++; t.forecast += v * stageDef(c.stage).prob; }
    if (c.stage === "interesado") { t.interested++; t.interestedValue += v; }
    if (c.stage === "cliente") {
      t.clients++;
      const w = c.won_at ? new Date(c.won_at) : null;
      if (w && w.getFullYear() === y && w.getMonth() === m) { t.wonMonth += v; t.wonMonthCount++; }
    }
  }
  return t;
}

/** Nombre visible: el del contacto o la parte local del email, con mayúscula. */
export function displayName(c: Pick<CrmContact, "name" | "email">): string {
  const n = (c.name || "").trim();
  if (n) return n;
  const local = (c.email || "").split("@")[0].replace(/[._-]+/g, " ").trim();
  return local ? local.replace(/\b\w/g, (x) => x.toUpperCase()) : c.email;
}
export function initials(c: Pick<CrmContact, "name" | "email">): string {
  const parts = displayName(c).split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] || "") + (parts[1]?.[0] || "")).toUpperCase() || "?";
}
const AVATAR_COLORS = ["#1D33FD", "#6A1BFD", "#0EA5E9", "#16A34A", "#F97316", "#D001FB", "#0C7A4B", "#E11D48"];
export const avatarColor = (email: string): string => {
  let h = 0; for (const ch of email || "") h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
};

/** Empresa a partir del dominio cuando no hay otra (gmail y similares no cuentan). */
const FREE = new Set(["gmail.com", "hotmail.com", "outlook.com", "yahoo.com", "yahoo.es", "icloud.com", "live.com", "hotmail.es", "outlook.es", "msn.com", "protonmail.com", "me.com"]);
export function companyFromEmail(email: string): string | null {
  const d = (email.split("@")[1] || "").toLowerCase();
  if (!d || FREE.has(d)) return null;
  const base = d.split(".")[0];
  return base ? base.charAt(0).toUpperCase() + base.slice(1) : null;
}

/* ---------- Próximo paso ---------- */
export type DueTone = "late" | "today" | "soon" | "later" | "none";
export function dueTone(at: string | null, now = new Date()): DueTone {
  if (!at) return "none";
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return "none";
  const startToday = new Date(now); startToday.setHours(0, 0, 0, 0);
  const startTomorrow = new Date(startToday); startTomorrow.setDate(startTomorrow.getDate() + 1);
  if (d < startToday) return "late";
  if (d < startTomorrow) return d < now ? "late" : "today";
  const week = new Date(startToday); week.setDate(week.getDate() + 7);
  return d < week ? "soon" : "later";
}
export const isDueToday = (c: Pick<CrmContact, "next_step_at">, now = new Date()) => {
  const t = dueTone(c.next_step_at, now); return t === "today" || t === "late";
};

/* ---------- Filtros ---------- */
export type CrmFilter = "todos" | "campanas" | "importados" | "hoy" | "perdidos";
export function applyFilter(list: CrmContact[], f: CrmFilter, q: string, now = new Date(), dueAt: (c: CrmContact) => string | null = (c) => c.next_step_at): CrmContact[] {
  const s = q.trim().toLowerCase();
  return list.filter((c) => {
    if (f === "perdidos" ? c.stage !== "perdido" : c.stage === "perdido") return false;
    if (f === "campanas" && !(c.source === "campana" || c.source === "linkedin" || c.source === "unibox")) return false;
    if (f === "importados" && c.source !== "importado") return false;
    if (f === "hoy" && !isDueToday({ next_step_at: dueAt(c) }, now)) return false;
    if (!s) return true;
    return [c.name, c.email, c.company, c.title, c.source_label, c.city].some((x) => (x || "").toLowerCase().includes(s));
  });
}

/* ---------- Google Calendar ---------- */
const gDate = (d: Date) => d.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}/, "");
/** Enlace que abre Google Calendar con la reunión ya rellenada y el contacto invitado:
 *  al guardar, Google le envía la invitación. No necesita permisos de escritura en el calendario. */
export function googleCalendarUrl(o: { title: string; start: Date; minutes: number; guest: string; details?: string; location?: string }): string {
  const end = new Date(o.start.getTime() + o.minutes * 60_000);
  const p = new URLSearchParams({ action: "TEMPLATE", text: o.title, dates: `${gDate(o.start)}/${gDate(end)}`, add: o.guest });
  if (o.details) p.set("details", o.details);
  if (o.location) p.set("location", o.location);
  return `https://calendar.google.com/calendar/render?${p.toString()}`;
}

/* ---------- Importar CSV / Excel guardado como CSV ---------- */
export type CrmField = "email" | "name" | "first_name" | "last_name" | "company" | "title" | "phone" | "linkedin" | "website" | "city" | "value" | "ignore";
export const FIELD_LABEL: Record<CrmField, string> = {
  email: "Email", name: "Nombre", first_name: "Nombre (pila)", last_name: "Apellidos", company: "Empresa", title: "Cargo",
  phone: "Teléfono", linkedin: "LinkedIn", website: "Web", city: "Ciudad", value: "Valor (€)", ignore: "No importar",
};
const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
const GUESS: [CrmField, RegExp][] = [
  ["email", /^(e ?mail|correo|correo electronico|mail|email address)$/],
  ["first_name", /^(first name|nombre de pila|firstname)$/],
  ["last_name", /^(last name|apellidos?|surname|lastname)$/],
  ["name", /^(nombre|name|full name|nombre completo|contacto|contact)$/],
  ["company", /^(empresa|company|company name|compania|organizacion|organization|cuenta|account)$/],
  ["title", /^(cargo|puesto|title|job title|position|rol)$/],
  ["phone", /^(telefono|phone|movil|mobile|tel|telefono movil|phone number|celular|whatsapp)$/],
  ["linkedin", /^(linkedin|linkedin url|perfil linkedin|linkedin profile)$/],
  ["website", /^(web|website|sitio web|url|dominio|domain)$/],
  ["city", /^(ciudad|city|localidad|ubicacion|location)$/],
  ["value", /^(valor|importe|ticket|facturacion|precio|amount|value|deal value|ingresos|mrr)$/],
];
export function guessField(header: string): CrmField {
  const h = norm(header);
  for (const [f, re] of GUESS) if (re.test(h)) return f;
  if (/mail/.test(h)) return "email";
  if (/linkedin/.test(h)) return "linkedin";
  if (/tel|phone|movil/.test(h)) return "phone";
  return "ignore";
}

export interface ParsedCsv { headers: string[]; rows: string[][] }
/** Qué es cada columna de un archivo. UNA sola es el email (la que trae los correos de verdad: ni la
 *  «personal_email» vacía ni «email_status») y una sola el LinkedIn (la primera: la de la persona). */
export function guessMap(p: ParsedCsv): CrmField[] {
  const map = p.headers.map(guessField);
  const email = findEmailColumn(p.headers, p.rows.length, (r, c) => p.rows[r]?.[c]);
  const linkedin = map.indexOf("linkedin");
  return map.map((f, i) => (i === email ? "email" : f === "email" || (f === "linkedin" && i !== linkedin) ? "ignore" : f));
}
export function parseCsv(text: string): ParsedCsv {
  const clean = text.replace(/^\uFEFF/, "");
  const res = Papa.parse<string[]>(clean, { skipEmptyLines: "greedy", delimiter: "" });
  const data = (res.data || []).filter((r) => Array.isArray(r) && r.some((x) => String(x || "").trim()));
  if (!data.length) return { headers: [], rows: [] };
  return { headers: data[0].map((h) => String(h || "").trim()), rows: data.slice(1).map((r) => r.map((x) => String(x ?? "").trim())) };
}

/** "7.800 €", "7,800.50", "7800" → número. */
export function parseMoney(s: string): number | null {
  let t = (s || "").replace(/[^\d.,-]/g, "");
  if (!t) return null;
  if (t.includes(",") && t.includes(".")) t = t.lastIndexOf(",") > t.lastIndexOf(".") ? t.replace(/\./g, "").replace(",", ".") : t.replace(/,/g, "");
  else if (t.includes(",")) t = /,\d{1,2}$/.test(t) ? t.replace(",", ".") : t.replace(/,/g, "");
  else if (/\.\d{3}(\.|$)/.test(t)) t = t.replace(/\./g, "");
  const n = Number(t);
  return Number.isFinite(n) && n >= 0 ? n : null;
}

export type CrmDraft = Partial<Pick<CrmContact, "email" | "name" | "company" | "title" | "phone" | "linkedin" | "website" | "city" | "value">>;
export interface ImportPlan { valid: CrmDraft[]; invalid: number; duplicatesInFile: number }
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
/** Filas → contactos. Sin email válido no entra; el mismo email dos veces cuenta una. */
export function buildImport(p: ParsedCsv, map: CrmField[]): ImportPlan {
  const seen = new Set<string>(); const valid: CrmDraft[] = []; let invalid = 0, dup = 0;
  for (const row of p.rows) {
    const d: CrmDraft = {}; let first = "", last = "";
    map.forEach((f, i) => {
      const v = (row[i] || "").trim(); if (!v || f === "ignore") return;
      if (f === "email") d.email = v.toLowerCase();
      else if (f === "first_name") first = v;
      else if (f === "last_name") last = v;
      else if (f === "value") { const n = parseMoney(v); if (n != null) d.value = n; }
      else (d as Record<string, unknown>)[f] = v;
    });
    if (!d.name && (first || last)) d.name = `${first} ${last}`.trim();
    else if (d.name && last && !d.name.toLowerCase().includes(last.toLowerCase())) d.name = `${d.name} ${last}`; // «Nombre» + «Apellidos»
    if (!d.email || !EMAIL_RE.test(d.email)) { invalid++; continue; }
    if (seen.has(d.email)) { dup++; continue; }
    seen.add(d.email); valid.push(d);
  }
  return { valid, invalid, duplicatesInFile: dup };
}

/** ¿El error es que la tabla aún no existe (migración sin aplicar)? */
export const isMissingTable = (e: { code?: string; message?: string } | null | undefined): boolean =>
  !!e && (e.code === "42P01" || e.code === "PGRST205" || /does not exist|could not find the table/i.test(e.message || ""));

/** Texto corto para la actividad. */
export const ACTIVITY_LABEL: Record<CrmActivityKind, string> = {
  nota: "Nota", llamada: "Llamada", no_contesta: "No contesta", email: "Email", reunion: "Reunión", etapa: "Cambio de etapa",
  follow_up: "Follow-up", respuesta: "Respondió", importado: "Importado", tarea: "Tarea",
};
export const ACTIVITY_COLOR: Record<CrmActivityKind, string> = {
  nota: "#F59E0B", llamada: "#0EA5E9", no_contesta: "#E11D48", email: "#1D33FD", reunion: "#1D33FD", etapa: "#6A1BFD",
  follow_up: "#6A1BFD", respuesta: "#16A34A", importado: "#A1A1AA", tarea: "#F97316",
};

/* ---------- Reuniones de Google Calendar y follow-ups de Seguimiento ---------- */
export interface CrmMeeting { attendee_email: string; attendee_name: string | null; summary: string | null; start_at: string; end_at: string | null; meeting_url: string | null; event_status: string | null; partstat: string | null }
export interface CrmFollowupLite { contact_email: string; scheduled_at: string; status: string; subject: string | null }
export const meetingLive = (m: CrmMeeting) => m.event_status !== "cancelled" && m.partstat !== "declined";

export interface NextStep { text: string | null; at: string | null; kind: "tarea" | "reunion" | "follow_up" | "none" }
/** Lo próximo que toca con este contacto: su tarea, una reunión del calendario o un follow-up programado.
 *  Una tarea vencida manda (hay que hacerla); si no, lo que llegue antes. */
export function nextOf(c: Pick<CrmContact, "next_step" | "next_step_at">, meetings: CrmMeeting[], fus: CrmFollowupLite[], now = new Date()): NextStep {
  const t = now.getTime();
  const own: NextStep | null = c.next_step || c.next_step_at ? { text: c.next_step, at: c.next_step_at, kind: "tarea" } : null;
  if (own?.at && new Date(own.at).getTime() < t) return own;
  const cands: NextStep[] = [];
  if (own?.at) cands.push(own);
  for (const m of meetings) if (meetingLive(m) && new Date(m.start_at).getTime() >= t - 30 * 60_000) cands.push({ text: m.summary ? `Reunión · ${m.summary}` : "Reunión", at: m.start_at, kind: "reunion" });
  for (const f of fus) if (f.status === "scheduled" && new Date(f.scheduled_at).getTime() >= t - 60 * 60_000) cands.push({ text: "Follow-up programado", at: f.scheduled_at, kind: "follow_up" });
  cands.sort((a, b) => new Date(a.at!).getTime() - new Date(b.at!).getTime());
  return cands[0] || own || { text: null, at: null, kind: "none" };
}

/** Huecos de un día (cada 30 min) que no chocan con lo que ya hay en el calendario. */
export function freeSlots(day: Date, busy: { start_at: string; end_at: string | null }[], minutes: number, now = new Date(), from = 9, to = 19): Date[] {
  const out: Date[] = [];
  for (let h = from * 60; h + minutes <= to * 60; h += 30) {
    const s = new Date(day); s.setHours(Math.floor(h / 60), h % 60, 0, 0);
    const e = new Date(s.getTime() + minutes * 60_000);
    if (s.getTime() < now.getTime() + 60 * 60_000) continue;
    const clash = busy.some((b) => { const bs = new Date(b.start_at).getTime(); const be = b.end_at ? new Date(b.end_at).getTime() : bs + 30 * 60_000; return bs < e.getTime() && be > s.getTime(); });
    if (!clash) out.push(s);
  }
  return out;
}

/* ---------- Crear campaña con contactos del CRM (20-12-2026) ----------
   Interesados, clientes o los que están en juego pasan a ser los leads de una campaña nueva.
   Los perdidos nunca entran: dijeron que no. */
export type CampaignSegment = "interesados" | "clientes" | "en_juego" | "abiertos";
export const CAMPAIGN_SEGMENTS: { key: CampaignSegment; label: string; sub: string; stages: CrmStage[] }[] = [
  { key: "interesados", label: "Interesados", sub: "Respondieron con interés y aún no habéis hablado", stages: ["interesado"] },
  { key: "clientes", label: "Clientes", sub: "Para venderles más, pedir reseñas o recomendaciones", stages: ["cliente"] },
  { key: "en_juego", label: "En juego", sub: "En reunión, propuesta o negociación", stages: ["reunion", "propuesta", "negociacion"] },
  { key: "abiertos", label: "Todos menos clientes", sub: "Interesados y todo lo que está en juego", stages: ["interesado", "reunion", "propuesta", "negociacion"] },
];

export function segmentContacts(list: CrmContact[], seg: CampaignSegment): CrmContact[] {
  const def = CAMPAIGN_SEGMENTS.find((s) => s.key === seg);
  if (!def) return [];
  const seen = new Set<string>();
  return list.filter((c) => {
    const e = (c.email || "").trim().toLowerCase();
    if (!def.stages.includes(c.stage) || !EMAIL_OK.test(e) || seen.has(e)) return false;
    seen.add(e);
    return true;
  });
}
const EMAIL_OK = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Campos del lead con los nombres que usan las plantillas ({{first_name}}, {{company_name}}…). */
export function leadFieldsFor(c: CrmContact): Record<string, string> {
  const f: Record<string, string> = {};
  // El nombre a veces es el propio email (sin nombre) o lleva la empresa detrás («Iker Yeregui - Irudek»).
  const raw = (c.name || "").trim();
  const name = raw.includes("@") ? "" : raw.split(/\s+[-–—|·]\s+/)[0].trim();
  if (name) {
    const [first, ...rest] = name.split(/\s+/);
    f.first_name = first;
    if (rest.length) f.last_name = rest.join(" ");
  }
  const put = (k: string, v: string | null | undefined) => { const s = (v || "").trim(); if (s) f[k] = s; };
  put("company_name", c.company);
  put("title", c.title);
  put("phone", c.phone);
  put("linkedin_url", c.linkedin);
  put("website", c.website);
  put("city", c.city);
  f.crm_etapa = stageDef(c.stage).label;
  return f;
}

export function defaultCampaignName(seg: CampaignSegment, now = new Date()): string {
  const label = CAMPAIGN_SEGMENTS.find((s) => s.key === seg)?.label || "CRM";
  const d = now.toLocaleDateString("es-ES", { day: "numeric", month: "short" }).replace(".", "");
  return `${label} del CRM · ${d}`;
}
