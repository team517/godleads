// LinkedIn (28-11-2026): lo que usa el apartado /linkedin en el navegador.
import { supabase } from "@/integrations/supabase/client";
import { INVITE_NOTE_MAX, publicIdFromUrl, renderText, sequenceProblem, type StepKind } from "../../supabase/functions/_shared/linkedin";

export { INVITE_NOTE_MAX, publicIdFromUrl, renderText, sequenceProblem };
export type { StepKind };

/** Quién ve el apartado. La función linkedin-api aplica la misma lista. */
export const LINKEDIN_EMAILS = ["hello@onepulso.blog"];
export const canUseLinkedIn = (email?: string | null) => LINKEDIN_EMAILS.includes(String(email || "").trim().toLowerCase());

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
}
export interface LiCampaign {
  id: string; name: string; status: "draft" | "active" | "paused" | "completed"; account_id: string | null;
  withdraw_after_days: number; launched_at: string | null; created_at: string; updated_at: string;
}
export interface LiStep { id?: string; step_order: number; kind: StepKind; delay_days: number; body: string }
export interface LiLead {
  id: string; campaign_id: string; public_identifier: string; linkedin_url: string;
  first_name: string | null; last_name: string | null; company_name: string | null; title: string | null; picture_url: string | null;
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

/** "Esperar…" de cada paso, según lo que viene antes. */
export function delayLabel(steps: LiStep[], i: number): string {
  const s = steps[i];
  const prevInvite = steps.slice(0, i).some((x) => x.kind === "invite");
  const afterInvite = i > 0 && steps[i - 1].kind === "invite";
  const d = s.delay_days;
  const dias = d === 1 ? "1 día" : `${d} días`;
  if (i === 0) return d === 0 ? "Nada más lanzar" : `${dias} después de lanzar`;
  if (afterInvite) return d === 0 ? "En cuanto acepte" : `${dias} después de que acepte`;
  if (prevInvite && s.kind === "message") return d === 0 ? "Justo después del paso anterior" : `${dias} después del paso anterior`;
  return d === 0 ? "Justo después" : `${dias} después`;
}

export interface ParsedRow { url: string; first_name?: string; last_name?: string; company_name?: string; title?: string }

const HEADERS: Record<string, keyof ParsedRow> = {
  linkedin_url: "url", linkedin: "url", url: "url", "linkedin url": "url", perfil: "url", profile: "url", "person linkedin url": "url",
  first_name: "first_name", nombre: "first_name", "first name": "first_name",
  last_name: "last_name", apellido: "last_name", apellidos: "last_name", "last name": "last_name",
  company_name: "company_name", company: "company_name", empresa: "company_name", organization_name: "company_name", "company name": "company_name",
  title: "title", cargo: "title", puesto: "title", "job title": "title",
};

function splitCsvLine(line: string, sep: string): string[] {
  const out: string[] = []; let cur = ""; let q = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (q) { if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c; }
    else if (c === '"') q = true;
    else if (c === sep) { out.push(cur); cur = ""; }
    else cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

/** Texto pegado o CSV → filas. Un CSV con cabecera reconoce sus columnas; si no, cada línea con un
 *  enlace de LinkedIn es un contacto. */
export function parseLeadsText(text: string): ParsedRow[] {
  const lines = (text || "").replace(/^﻿/, "").split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return [];
  const sep = [";", ",", "\t"].sort((a, b) => lines[0].split(b).length - lines[0].split(a).length)[0];
  const head = splitCsvLine(lines[0], sep).map((h) => HEADERS[h.toLowerCase().replace(/^"|"$/g, "")]);
  if (head.includes("url")) {
    return lines.slice(1).map((l) => {
      const cells = splitCsvLine(l, sep);
      const row: ParsedRow = { url: "" };
      head.forEach((k, i) => { if (k && cells[i]) row[k] = cells[i]; });
      return row;
    }).filter((r) => r.url);
  }
  return lines.map((l) => {
    const m = /(https?:\/\/)?([a-z]{2,3}\.)?linkedin\.com\/in\/[^\s,;"']+/i.exec(l);
    return { url: m ? m[0] : l.trim() };
  });
}
