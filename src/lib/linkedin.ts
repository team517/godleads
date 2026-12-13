// LinkedIn (28-11-2026): lo que usa el apartado /linkedin en el navegador.
import { supabase } from "@/integrations/supabase/client";
import { INVITE_NOTE_MAX, publicIdFromUrl, renderText, sequenceProblem, type StepKind } from "../../supabase/functions/_shared/linkedin";

import { CHANNEL_ADMINS, CHANNEL_PLANS } from "../../supabase/functions/_shared/channel-plans";

export { INVITE_NOTE_MAX, publicIdFromUrl, renderText, sequenceProblem };
export type { StepKind };

/** Quién ve el apartado. La función linkedin-api aplica la misma lista. */
export const LINKEDIN_EMAILS = ["hello@onepulso.blog"];
/** Planes con LinkedIn y WhatsApp (01-12-2026): Growth y Scale (y el plan a medida, que va como Scale).
 *  Starter (26 €) no. El equipo (CHANNEL_ADMINS) los ve siempre. Igual que _shared/channel-plans.ts. */
export const planIncludesChannels = (tier?: string | null) => CHANNEL_PLANS.includes(String(tier || "").toLowerCase());
export const canUseLinkedIn = (email?: string | null, tier?: string | null) => {
  const e = String(email || "").trim().toLowerCase();
  if (CHANNEL_ADMINS.includes(e)) return true;
  // 02-12-2026: abierto a todo cliente Growth/Scale (conexión propia con QR / login dentro de Funnyleads).
  return planIncludesChannels(tier);
};

export async function liCall<T = any>(action: string, extra: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await supabase.functions.invoke("linkedin-api", { body: { action, ...extra } });
  // Las respuestas 4xx traen el motivo en el cuerpo: se enseña ése, no "non-2xx status code".
  if (error) {
    let msg = error.message;
    try { const ctx = (error as { context?: Response }).context; const j = ctx ? await ctx.json() : null; if (j?.error) msg = j.error; } catch { /* sin cuerpo */ }
    throw new Error(msg);
  }
  if ((data as { error?: string })?.error) throw new Error((data as { error: string }).error);
  return data as T;
}

export interface LiAccount {
  id: string; unipile_account_id: string; name: string | null; username: string | null; picture_url: string | null;
  status: string; daily_invites: number; daily_messages: number; daily_visits: number;
  send_start_hour: number; send_end_hour: number; timezone: string; send_days: number[];
  paused_until: string | null; pause_reason: string | null; last_action_at: string | null;
  weekly_invites?: number; is_premium?: boolean | null; daily_follows?: number; weekly_follows?: number;
}
/** Cuántos "seguir" tocan al día con un reparto uniforme del tope semanal entre los días de envío (lo que ve el usuario). */
export const followsPerDay = (a: Pick<LiAccount, "daily_follows" | "weekly_follows" | "send_days">) => {
  const daily = a.daily_follows ?? 30, weekly = a.weekly_follows ?? 100, days = Math.max(1, (a.send_days || []).length);
  return weekly > 0 ? Math.min(daily, Math.ceil(weekly / days)) : daily;
};
export interface LiCampaign {
  id: string; name: string; status: "draft" | "active" | "paused" | "completed"; account_id: string | null; email_account_id?: string | null; whatsapp_account_id?: string | null;
  withdraw_after_days: number; launched_at: string | null; created_at: string; updated_at: string;
  start_at?: string | null; daily_new_leads?: number | null;
}
export interface LiStep { id?: string; step_order: number; kind: StepKind; delay_days: number; body: string; subject?: string }
export interface LiLead {
  id: string; campaign_id: string; public_identifier: string; linkedin_url: string;
  first_name: string | null; last_name: string | null; company_name: string | null; title: string | null; picture_url: string | null; email?: string | null; phone?: string | null; withdrawn_at?: string | null;
  status: LeadStatus; current_step: number; next_action_at: string; invited_at: string | null; connected_at: string | null;
  replied_at: string | null; last_action_at: string | null; last_error: string | null; created_at: string;
}
export type LeadStatus = "pending" | "active" | "invited" | "connected" | "replied" | "finished" | "not_accepted" | "failed" | "skipped";

export const ACCOUNT_STATUS: Record<string, { label: string; tone: "ok" | "warn" | "bad" }> = {
  ok: { label: "Conectada", tone: "ok" },
  connecting: { label: "Conectando…", tone: "warn" },
  credentials: { label: "Hay que reconectarla", tone: "bad" },
  error: { label: "Con errores", tone: "bad" },
  stopped: { label: "Parada", tone: "warn" },
};

export const CAMPAIGN_STATUS: Record<LiCampaign["status"], { label: string; cls: string }> = {
  draft: { label: "Borrador", cls: "bg-muted text-muted-foreground" },
  active: { label: "Activa", cls: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300" },
  paused: { label: "Pausada", cls: "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300" },
  completed: { label: "Terminada", cls: "bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300" },
};

export const LEAD_STATUS: Record<LeadStatus, { label: string; cls: string }> = {
  pending: { label: "En cola", cls: "bg-muted text-muted-foreground" },
  active: { label: "En curso", cls: "bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300" },
  invited: { label: "Invitado", cls: "bg-violet-100 text-violet-800 dark:bg-violet-500/15 dark:text-violet-300" },
  connected: { label: "Conectado", cls: "bg-indigo-100 text-indigo-800 dark:bg-indigo-500/15 dark:text-indigo-300" },
  replied: { label: "Respondió", cls: "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300" },
  finished: { label: "Secuencia hecha", cls: "bg-slate-100 text-slate-700 dark:bg-slate-500/15 dark:text-slate-300" },
  not_accepted: { label: "No aceptó", cls: "bg-orange-100 text-orange-800 dark:bg-orange-500/15 dark:text-orange-300" },
  failed: { label: "Error", cls: "bg-red-100 text-red-700 dark:bg-red-500/15 dark:text-red-300" },
  skipped: { label: "Saltado", cls: "bg-muted text-muted-foreground" },
};

export const STEP_META: Record<StepKind, { label: string; help: string }> = {
  visit: { label: "Visitar perfil", help: "Ve su perfil de LinkedIn y deja rastro de tu visita. Genera familiaridad antes de invitar." },
  invite: { label: "Invitación", help: `Envía una invitación de contacto con una nota personalizada (hasta ${INVITE_NOTE_MAX} caracteres).` },
  message: { label: "Mensaje", help: "Envía un mensaje solo a quienes acepten tu invitación. Si no acepta, la secuencia se detiene." },
  email: { label: "Correo", help: "Si no ha respondido por LinkedIn, le llega un correo desde tu buzón. También si no acepta la invitación. Sin correo, se salta." },
  whatsapp: { label: "WhatsApp", help: "Si no ha respondido por LinkedIn ni al correo, le llega un WhatsApp desde tu número. Sin móvil, se salta." },
  follow: { label: "Seguir", help: "Sigue su perfil en LinkedIn. No hace falta ser contacto ni que acepte nada: verá que le sigues y tus publicaciones." },
};

export const VARIABLES = [
  { key: "first_name", label: "Nombre" },
  { key: "last_name", label: "Apellido" },
  { key: "company_name", label: "Empresa" },
  { key: "title", label: "Cargo" },
];

export const SAMPLE_LEAD = { first_name: "Laura", last_name: "Martín", company_name: "Transportes Iberia", title: "Directora de Operaciones" };

export const DEFAULT_STEPS: LiStep[] = [
  { step_order: 0, kind: "visit", delay_days: 0, body: "" },
  { step_order: 1, kind: "invite", delay_days: 1, body: "Hola {{first_name}}, he visto lo que hacéis en {{company_name}} y me encantaría conectar contigo." },
  { step_order: 2, kind: "message", delay_days: 1, body: "Gracias por aceptar, {{first_name}}.\n\nTe escribo porque ayudamos a empresas como {{company_name}} a conseguir más reuniones con clientes sin aumentar el equipo comercial.\n\n¿Te encaja que te cuente en 10 minutos cómo lo hacemos?" },
  { step_order: 3, kind: "message", delay_days: 4, body: "{{first_name}}, por si se te pasó mi mensaje: ¿tiene sentido que lo hablemos esta semana o prefieres que te escriba más adelante?" },
];

const INVITE_NOTE = "Hola {{first_name}}, he visto lo que hacéis en {{company_name}} y me encantaría conectar contigo.";
const MSG_1 = "Gracias por aceptar, {{first_name}}.\n\nTe escribo porque ayudamos a empresas como {{company_name}} a conseguir más reuniones con clientes sin aumentar el equipo comercial.\n\n¿Te encaja que te cuente en 10 minutos cómo lo hacemos?";
const MSG_2 = "{{first_name}}, por si se te pasó mi mensaje: ¿tiene sentido que lo hablemos esta semana o prefieres que te escriba más adelante?";
const MSG_3 = "Último mensaje por aquí, {{first_name}}: si ahora no es buen momento, lo entiendo perfectamente. Si más adelante te interesa, aquí estoy.";
const EMAIL_SUBJECT = "{{first_name}}, te escribí por LinkedIn";
const EMAIL_DIRECT_SUBJECT = "{{first_name}}, una idea para {{company_name}}";
const EMAIL_DIRECT = "Hola {{first_name}},\n\nHe visto lo que hacéis en {{company_name}} y creo que te puede interesar: ayudamos a empresas como la vuestra a conseguir más reuniones con clientes sin aumentar el equipo comercial.\n\n¿Te encaja que lo hablemos 10 minutos esta semana?\n\nUn saludo,";
const EMAIL_FOLLOW = "{{first_name}}, te escribo de nuevo por si se te pasó mi correo. ¿Tiene sentido que lo hablemos o prefieres que te escriba más adelante?\n\nUn saludo,";
const EMAIL_BODY = "Hola {{first_name}},\n\nTe escribí hace unos días por LinkedIn y no sé si te llegó, así que te lo dejo también por aquí.\n\nAyudamos a empresas como {{company_name}} a conseguir más reuniones con clientes sin aumentar el equipo comercial. ¿Te encaja que lo hablemos 10 minutos esta semana?\n\nUn saludo,";

export interface FlowTemplate { id: string; name: string; description: string; badge?: string; steps: LiStep[] }
/** Flujo de Seguidores (13-12-2026): el que se preselecciona desde la pestaña Seguidores. */
export const FOLLOW_FLOW_ID = "seguidores";
export const isFollowFlow = (steps: { kind: string }[]) => steps.length > 0 && steps.every((s) => s.kind === "follow" || s.kind === "visit") && steps.some((s) => s.kind === "follow");
const st = (kind: StepKind, delay_days: number, body = "", subject = ""): Omit<LiStep, "step_order"> => ({ kind, delay_days, body, subject });
const withOrder = (steps: Omit<LiStep, "step_order">[]): LiStep[] => steps.map((s, i) => ({ ...s, step_order: i }));

/** Flujos predeterminados al crear una campaña (se pueden cambiar después). */
export const FLOW_TEMPLATES: FlowTemplate[] = [
  {
    id: "conexion", name: "Conexión y conversación", badge: "Recomendada",
    description: "Visita su perfil, invita con nota y, cuando acepta, dos mensajes.",
    steps: withOrder([st("visit", 0), st("invite", 1, INVITE_NOTE), st("message", 1, MSG_1), st("message", 4, MSG_2)]),
  },
  {
    id: "multicanal", name: "LinkedIn + correo", badge: "Multicanal",
    description: "Tres mensajes por LinkedIn y, si no responde, un correo. Si no acepta la invitación, también le llega el correo.",
    steps: withOrder([st("visit", 0), st("invite", 1, INVITE_NOTE), st("message", 1, MSG_1), st("message", 3, MSG_2), st("message", 4, MSG_3), st("email", 3, EMAIL_BODY, EMAIL_SUBJECT)]),
  },
  {
    id: "sin-nota", name: "Invitación sin nota", badge: "Cuentas gratuitas",
    description: "Invita sin nota (LinkedIn gratis solo deja ~5 notas al mes) y escribe al aceptar.",
    steps: withOrder([st("visit", 0), st("invite", 1, ""), st("message", 1, MSG_1), st("message", 5, MSG_2)]),
  },
  {
    id: "solo-conectar", name: "Solo conectar",
    description: "Visita e invita con nota. Para crecer tu red antes de escribir.",
    steps: withOrder([st("visit", 0), st("invite", 2, INVITE_NOTE)]),
  },
  {
    id: "seguidores", name: "Seguidores", badge: "Nuevo",
    description: "Sigue a la gente de la lista, un poco cada día y sin pasar el tope de la cuenta. Sin invitaciones ni mensajes: solo ganar visibilidad.",
    steps: withOrder([st("follow", 0)]),
  },
  {
    id: "contactos", name: "Ya son tus contactos",
    description: "Para tus contactos de primer grado: dos mensajes y un correo si no responden.",
    steps: withOrder([st("message", 0, "Hola {{first_name}}, ¿qué tal todo por {{company_name}}?\n\nTe escribo porque ayudamos a empresas como la vuestra a conseguir más reuniones con clientes. ¿Te encaja que lo hablemos 10 minutos?"), st("message", 4, MSG_2), st("email", 4, EMAIL_BODY, EMAIL_SUBJECT)]),
  },
  {
    id: "solo-correo", name: "Solo correo",
    description: "Inicia la conversación directamente por email.",
    steps: withOrder([st("email", 0, EMAIL_DIRECT, EMAIL_DIRECT_SUBJECT), st("email", 4, EMAIL_FOLLOW, "")]),
  },
];

/** "Esperar…" de cada paso, según lo que viene antes. */
export function delayLabel(steps: LiStep[], i: number): string {
  const s = steps[i];
  const prevInvite = steps.slice(0, i).some((x) => x.kind === "invite");
  const afterInvite = i > 0 && steps[i - 1].kind === "invite";
  const d = s.delay_days;
  const dias = d === 1 ? "1 día" : `${d} días`;
  if (i === 0) return d === 0 ? "Nada más lanzar" : `${dias} después de lanzar`;
  if (afterInvite) return d === 0 ? "En cuanto acepte" : `${dias} después de que acepte`;
  if (prevInvite && (s.kind === "message" || s.kind === "email" || s.kind === "whatsapp")) return d === 0 ? "Justo después del paso anterior" : `${dias} después del paso anterior`;
  return d === 0 ? "Justo después" : `${dias} después`;
}

export interface ParsedRow { url: string; first_name?: string; last_name?: string; full_name?: string; company_name?: string; title?: string; email?: string; phone?: string }
export type ColumnKey = "url" | "first_name" | "last_name" | "full_name" | "company_name" | "title" | "email" | "phone";
export interface ParsedLeads { rows: ParsedRow[]; columns: Partial<Record<ColumnKey, string>>; withHeader: boolean; skipped: number }

/** CSV de verdad (RFC 4180): comillas, comillas dobles escapadas, comas y saltos de línea DENTRO de
 *  un campo. El separador (, ; o tabulador) se deduce de la primera línea. */
export function parseCsv(text: string): string[][] {
  const raw = text || "";
  const src = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;   // quita el BOM de Excel
  const firstLine = src.split(/\r?\n/, 1)[0] || "";
  const count = (ch: string) => firstLine.split(ch).length - 1;
  const sep = [",", ";", "\t"].sort((a, b) => count(b) - count(a))[0];
  const rows: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) {
      if (c === '"') { if (src[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === sep) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((x) => x.trim())) rows.push(row.map((x) => x.trim()));
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((x) => x.trim())) rows.push(row.map((x) => x.trim()));
  return rows;
}

/** Columnas de móvil (primero las de móvil; las de la empresa, las últimas). */
export const PHONE_COLUMNS = ["whatsapp", "mobilephone", "mobile", "mobilenumber", "validmobilenumber", "movil", "telefonomovil", "celular", "cellphone",
  "phone", "phonenumber", "telefono", "telephone", "tel", "numero", "numerodetelefono", "sanitizedphone", "workdirectphone", "directphone", "personalphone",
  "corporatephone", "companyphone", "companyphonenumber"];
const norm = (h: string) => h.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z0-9]/g, "");
// Nombres de columna conocidos (Apollo, Sales Navigator, Phantom, hechos a mano; inglés y español).
const COLUMN_NAMES: Record<ColumnKey, string[]> = {
  url: ["linkedinurl", "personlinkedinurl", "linkedinprofileurl", "linkedinprofile", "profileurl", "linkedin", "perfillinkedin", "urllinkedin", "linkedinlink", "perfil", "profile", "url"],
  first_name: ["firstname", "nombre", "first", "givenname", "nombredepila"],
  last_name: ["lastname", "apellidos", "apellido", "surname", "last", "familyname"],
  full_name: ["name", "fullname", "nombrecompleto", "contactname", "persona", "contacto"],
  company_name: ["companyname", "company", "organizationname", "organization", "empresa", "nombreempresa", "accountname", "companyname1", "currentcompany"],
  title: ["title", "jobtitle", "cargo", "puesto", "position", "headline"],
  email: ["email", "correo", "correoelectronico", "emailaddress", "workemail", "businessemail", "mail", "email1", "personalemail"],
  phone: PHONE_COLUMNS,
};
// Columnas de la EMPRESA que también traen "linkedin": nunca son el perfil de la persona.
const NOT_PERSON = /organization|company|empresa|account|compania/;

/** Texto pegado o CSV → filas y qué columna se ha usado para cada dato. Con cabecera se reconocen sus
 *  columnas; si la del perfil no se reconoce, se busca la que trae enlaces linkedin.com/in/. Sin
 *  cabecera, cada línea con un enlace de LinkedIn es un contacto. */
export function parseLeadsText(text: string): ParsedLeads {
  const table = parseCsv(text);
  if (!table.length) return { rows: [], columns: {}, withHeader: false, skipped: 0 };
  const head = table[0];
  const keys = head.map(norm);
  const isPersonUrl = (v: string) => /linkedin\.com\/in\//i.test(v || "");
  const headerLooksReal = !head.some(isPersonUrl) && keys.some((k) => Object.values(COLUMN_NAMES).some((names) => names.includes(k)));
  if (!headerLooksReal) {
    const rows = table.map((r) => { const v = r.find(isPersonUrl) || r[0]; const m = /(https?:\/\/)?([a-z]{2,3}\.)?linkedin\.com\/in\/[^\s,;"']+/i.exec(v || ""); return { url: m ? m[0] : (v || "").trim() }; });
    return { rows, columns: {}, withHeader: false, skipped: 0 };
  }
  const idx: Partial<Record<ColumnKey, number>> = {};
  for (const key of Object.keys(COLUMN_NAMES) as ColumnKey[]) {
    for (const name of COLUMN_NAMES[key]) {
      const i = keys.findIndex((k, j) => k === name && !(key === "url" && NOT_PERSON.test(k)) && !Object.values(idx).includes(j));
      if (i >= 0) { idx[key] = i; break; }
    }
  }
  // La columna del perfil por su contenido, si su nombre no se reconoció (sin coger la de la empresa).
  if (idx.url === undefined) {
    const sample = table.slice(1, 30);
    const i = head.findIndex((h, j) => !NOT_PERSON.test(norm(h)) && sample.filter((r) => isPersonUrl(r[j])).length >= Math.max(1, Math.floor(sample.length / 2)));
    if (i >= 0) idx.url = i;
  }
  const columns: Partial<Record<ColumnKey, string>> = {};
  for (const [k, i] of Object.entries(idx)) columns[k as ColumnKey] = head[i as number];
  if (idx.url === undefined) return { rows: [], columns, withHeader: true, skipped: table.length - 1 };
  // En un CSV la celda tiene que ser un enlace de perfil (linkedin.com/in/…): "sin enlace", un email o
  // la web de la empresa no cuentan.
  const body = table.slice(1);
  const rows = body.filter((r) => isPersonUrl(r[idx.url!])).map((r) => {
    const row: ParsedRow = { url: r[idx.url!] };
    for (const k of ["first_name", "last_name", "full_name", "company_name", "title", "email", "phone"] as const) if (idx[k] !== undefined && r[idx[k]!]) row[k] = r[idx[k]!];
    return row;
  });
  return { rows, columns, withHeader: true, skipped: body.length - rows.length };
}

/** Para otros apartados (WhatsApp): los mismos nombres de columnas y la misma limpieza de cabeceras. */
export const LEAD_COLUMN_NAMES = COLUMN_NAMES;
export const normHeader = norm;
