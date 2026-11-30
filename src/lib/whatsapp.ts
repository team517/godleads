// WhatsApp (30-11-2026): lo que usa el apartado /whatsapp en el navegador.
import { supabase } from "@/integrations/supabase/client";
import { canUseLinkedIn, LEAD_COLUMN_NAMES, normHeader, parseCsv, type FlowTemplate, type LiStep, type StepKind } from "@/lib/linkedin";
import { formatPhone, looksMobile, normalizePhone, waSequenceProblem, WA_NEW_CHATS_DEFAULT } from "../../supabase/functions/_shared/whatsapp";

export { formatPhone, looksMobile, normalizePhone, waSequenceProblem, WA_NEW_CHATS_DEFAULT };

/** Quién ve el apartado (la función whatsapp-api aplica la misma lista). */
export const canUseWhatsApp = canUseLinkedIn;

export async function waCall<T = any>(action: string, extra: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.functions.invoke("whatsapp-api", { body: { action, ...extra } });
  if (error) {
    let msg = error.message;
    try { const ctx = (error as { context?: Response }).context; const j = ctx ? await ctx.json() : null; if (j?.error) msg = j.error; } catch { /* sin cuerpo */ }
    throw new Error(msg);
  }
  if ((data as { error?: string })?.error) throw new Error((data as { error: string }).error);
  return data as T;
}

export interface WaAccount {
  id: string; unipile_account_id: string; name: string | null; phone: string | null; picture_url: string | null; status: string;
  daily_new_chats: number; daily_messages: number; send_start_hour: number; send_end_hour: number; timezone: string; send_days: number[];
  paused_until: string | null; pause_reason: string | null; last_action_at: string | null; created_at: string; connected_at?: string | null;
}
export interface WaCampaign {
  id: string; name: string; status: "draft" | "active" | "paused" | "completed"; account_id: string | null; email_account_id: string | null;
  launched_at: string | null; created_at: string; updated_at: string;
  start_at?: string | null; daily_new_leads?: number | null;
}
export type WaLeadStatus = "pending" | "active" | "replied" | "finished" | "no_whatsapp" | "failed" | "skipped";
export interface WaLead {
  id: string; campaign_id: string; phone: string; first_name: string | null; last_name: string | null; company_name: string | null; title: string | null; email: string | null;
  status: WaLeadStatus; current_step: number; next_action_at: string; chat_id: string | null; started_at: string | null; replied_at: string | null;
  last_action_at: string | null; last_error: string | null; created_at: string;
}
export interface WaStats {
  campaign_id: string; total: number; queued: number; started: number; replied: number; finished: number; no_whatsapp: number; failed: number;
  messages_sent: number; emails_sent: number;
}
export const emptyWaStats = (id: string): WaStats => ({ campaign_id: id, total: 0, queued: 0, started: 0, replied: 0, finished: 0, no_whatsapp: 0, failed: 0, messages_sent: 0, emails_sent: 0 });

export const WA_KINDS: StepKind[] = ["whatsapp", "email"];

export const WA_LEAD_STATUS: Record<WaLeadStatus, { label: string; cls: string }> = {
  pending: { label: "En cola", cls: "bg-muted text-muted-foreground" },
  active: { label: "En curso", cls: "bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300" },
  replied: { label: "Respondió", cls: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300" },
  finished: { label: "Secuencia hecha", cls: "bg-slate-100 text-slate-700 dark:bg-slate-500/15 dark:text-slate-300" },
  no_whatsapp: { label: "Sin WhatsApp", cls: "bg-orange-100 text-orange-800 dark:bg-orange-500/15 dark:text-orange-300" },
  failed: { label: "Error", cls: "bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300" },
  skipped: { label: "Saltado", cls: "bg-muted text-muted-foreground" },
};

export const WA_STEP_META: Record<string, { label: string; help: string }> = {
  whatsapp: { label: "WhatsApp", help: "Le llega un WhatsApp desde tu número. Si contesta (por WhatsApp o al correo), no recibe nada más." },
  email: { label: "Correo", help: "Si no ha contestado, le llega un correo desde tu buzón, con tu firma. Sin correo, se salta." },
};

const WA_INTRO = "Hola {{first_name}}, ¿qué tal? Te escribo porque ayudamos a empresas como {{company_name}} a conseguir más reuniones con clientes sin aumentar el equipo comercial.\n\n¿Te puedo contar en 2 minutos cómo lo hacemos?";
const WA_FOLLOW = "{{first_name}}, por si se te pasó mi mensaje: ¿tiene sentido que lo hablemos o prefieres que te escriba más adelante?";
const WA_LAST = "Último mensaje por aquí, {{first_name}}. Si ahora no es buen momento, lo entiendo perfectamente. Si más adelante te interesa, aquí estoy.";
const WA_REACT = "Hola {{first_name}}, hace tiempo que no hablamos. ¿Cómo va todo por {{company_name}}?\n\nTenemos novedades que creo que te pueden interesar. ¿Te cuento?";
const WA_AFTER_EMAIL = "Hola {{first_name}}, te escribí por correo hace unos días y no sé si te llegó. Ayudamos a empresas como {{company_name}} a conseguir más reuniones con clientes. ¿Te va bien que lo hablemos 10 minutos?";
const EMAIL_AFTER_WA_SUBJECT = "{{first_name}}, te escribí por WhatsApp";
const EMAIL_AFTER_WA = "Hola {{first_name}},\n\nTe escribí por WhatsApp hace un par de días y no sé si te llegó, así que te lo dejo también por aquí.\n\nAyudamos a empresas como {{company_name}} a conseguir más reuniones con clientes sin aumentar el equipo comercial. ¿Te encaja que lo hablemos 10 minutos esta semana?\n\nUn saludo,";
const EMAIL_FIRST_SUBJECT = "{{first_name}}, una idea para {{company_name}}";
const EMAIL_FIRST = "Hola {{first_name}},\n\nHe visto lo que hacéis en {{company_name}} y creo que te puede interesar: ayudamos a empresas como la vuestra a conseguir más reuniones con clientes sin aumentar el equipo comercial.\n\n¿Te encaja que lo hablemos 10 minutos esta semana?\n\nUn saludo,";
const EMAIL_FOLLOW = "{{first_name}}, te escribo de nuevo por si se te pasó mi correo. ¿Tiene sentido que lo hablemos o prefieres que te escriba más adelante?\n\nUn saludo,";

const st = (kind: StepKind, delay_days: number, body = "", subject = ""): Omit<LiStep, "step_order"> => ({ kind, delay_days, body, subject });
const withOrder = (steps: Omit<LiStep, "step_order">[]): LiStep[] => steps.map((s, i) => ({ ...s, step_order: i }));

/** Flujos predeterminados de WhatsApp (se cambian después). */
export const WA_FLOW_TEMPLATES: FlowTemplate[] = [
  {
    id: "wa-presentacion", name: "Presentación por WhatsApp", badge: "Recomendada",
    description: "Un primer mensaje y, si no contesta, un recordatorio a los 3 días.",
    steps: withOrder([st("whatsapp", 0, WA_INTRO), st("whatsapp", 3, WA_FOLLOW)]),
  },
  {
    id: "wa-correo", name: "WhatsApp + correo", badge: "Multicanal",
    description: "WhatsApp; si no contesta, un correo; y si tampoco, un último WhatsApp.",
    steps: withOrder([st("whatsapp", 0, WA_INTRO), st("email", 2, EMAIL_AFTER_WA, EMAIL_AFTER_WA_SUBJECT), st("whatsapp", 4, WA_LAST)]),
  },
  {
    id: "correo-wa", name: "Correo y después WhatsApp",
    description: "Empieza por correo con un seguimiento y, si no responde, le escribe por WhatsApp.",
    steps: withOrder([st("email", 0, EMAIL_FIRST, EMAIL_FIRST_SUBJECT), st("email", 3, EMAIL_FOLLOW, ""), st("whatsapp", 3, WA_AFTER_EMAIL)]),
  },
  {
    id: "wa-tres", name: "Tres toques",
    description: "Tres WhatsApp espaciados: presentación, recordatorio y despedida.",
    steps: withOrder([st("whatsapp", 0, WA_INTRO), st("whatsapp", 3, WA_FOLLOW), st("whatsapp", 5, WA_LAST)]),
  },
  {
    id: "wa-reactivar", name: "Reactivar contactos",
    description: "Para clientes o leads antiguos que ya te conocen: un saludo y un recordatorio.",
    steps: withOrder([st("whatsapp", 0, WA_REACT), st("whatsapp", 5, WA_FOLLOW)]),
  },
  {
    id: "wa-uno", name: "Un solo WhatsApp", badge: "Suave",
    description: "Un único mensaje, sin seguimientos. Lo más prudente para números nuevos.",
    steps: withOrder([st("whatsapp", 0, WA_INTRO)]),
  },
];

// ── Contactos desde CSV o texto pegado ─────────────────────────────────────────────────────────
export interface WaParsedRow { phone: string; first_name?: string; last_name?: string; full_name?: string; company_name?: string; title?: string; email?: string }
export type WaColumnKey = "phone" | "first_name" | "last_name" | "full_name" | "company_name" | "title" | "email";
export interface WaParsedLeads { rows: WaParsedRow[]; columns: Partial<Record<WaColumnKey, string>>; withHeader: boolean; skipped: number }

const PHONE_NAMES = LEAD_COLUMN_NAMES.phone;
const looksPhone = (v: string) => !!normalizePhone(v) && !/@|[a-z]{3,}/i.test(v || "");

/** CSV o texto → contactos con móvil. Con cabecera se reconocen las columnas (la del móvil, la
 *  primera que haya por orden de preferencia: whatsapp, móvil… y la de la empresa la última). Sin
 *  cabecera, cada línea con un número es un contacto (y lo de al lado, su nombre). */
export function parseWaLeadsText(text: string): WaParsedLeads {
  const table = parseCsv(text);
  if (!table.length) return { rows: [], columns: {}, withHeader: false, skipped: 0 };
  const head = table[0];
  const keys = head.map(normHeader);
  const known = new Set(Object.values(LEAD_COLUMN_NAMES).flat());
  const headerLooksReal = !head.some(looksPhone) && keys.some((k) => known.has(k));
  if (!headerLooksReal) {
    const rows: WaParsedRow[] = [];
    let skipped = 0;
    for (const r of table) {
      const i = r.findIndex(looksPhone);
      if (i < 0) { skipped++; continue; }
      const name = r.find((c, j) => j !== i && c && !looksPhone(c) && !/@/.test(c));
      rows.push({ phone: r[i], ...(name ? { full_name: name } : {}) });
    }
    return { rows, columns: {}, withHeader: false, skipped };
  }
  const idx: Partial<Record<WaColumnKey, number>> = {};
  // Móvil: por orden de preferencia de nombre.
  for (const name of PHONE_NAMES) { const i = keys.indexOf(name); if (i >= 0) { idx.phone = i; break; } }
  for (const key of ["first_name", "last_name", "full_name", "company_name", "title", "email"] as const) {
    for (const name of LEAD_COLUMN_NAMES[key]) {
      const i = keys.findIndex((k, j) => k === name && !Object.values(idx).includes(j));
      if (i >= 0) { idx[key] = i; break; }
    }
  }
  if (idx.phone === undefined) {
    const sample = table.slice(1, 30);
    const i = head.findIndex((_, j) => !Object.values(idx).includes(j) && sample.filter((r) => looksPhone(r[j])).length >= Math.max(1, Math.floor(sample.length / 2)));
    if (i >= 0) idx.phone = i;
  }
  const columns: Partial<Record<WaColumnKey, string>> = {};
  for (const [k, i] of Object.entries(idx)) columns[k as WaColumnKey] = head[i as number];
  if (idx.phone === undefined) return { rows: [], columns, withHeader: true, skipped: table.length - 1 };
  const body = table.slice(1);
  // Si la columna elegida viene vacía en una fila, se prueba con las demás columnas de teléfono.
  const otherPhones = PHONE_NAMES.map((n) => keys.indexOf(n)).filter((i) => i >= 0 && i !== idx.phone);
  const rows: WaParsedRow[] = [];
  let skipped = 0;
  for (const r of body) {
    const cell = [idx.phone, ...otherPhones].map((i) => r[i!]).find((v) => looksPhone(v || ""));
    if (!cell) { skipped++; continue; }
    const row: WaParsedRow = { phone: cell };
    for (const k of ["first_name", "last_name", "full_name", "company_name", "title", "email"] as const) if (idx[k] !== undefined && r[idx[k]!]) row[k] = r[idx[k]!];
    rows.push(row);
  }
  return { rows, columns, withHeader: true, skipped };
}
