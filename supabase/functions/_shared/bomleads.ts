// Bomleads (07-12-2026): los pedidos de leads se mandan solos a su API y el resultado entra solo en la
// carpeta del cliente. API sacada de su panel (app.bomleads.com/api):
//   POST {BASE}/api/v1/jobs        Authorization: Bearer <clave>, Idempotency-Key: <único por pedido>
//        { apollo_url, lead_count (1.000–50.000 en saltos de 1.000), file_name }  → 202 { job: { job_id } }
//   GET  {BASE}/api/v1/jobs/{id}   → { job: { status: queued|running|completed|failed|needs_review, result: { sheet_url } } }
// Consultar cada 30–60 s. Reintentar con la misma Idempotency-Key no cobra dos veces.
// Aquí la parte pura (con pruebas en src/test/bomleads.test.ts) y las dos llamadas.

export const BOMLEADS_BASE = "https://bomleads-api.vercel.app";
const TIMEOUT_MS = 25_000;

export type BmlStatus = "queued" | "running" | "completed" | "failed" | "needs_review";
export interface BmlJob { id: string | null; status: BmlStatus | string | null; sheetUrl: string | null; error: string | null }
export interface BmlResult { ok: boolean; status: number; data: any; error?: string }

/** Leads a pedir a Bomleads: en saltos de 1.000 (hacia abajo; lo que no se pida se devuelve al cerrar). */
export function bmlLeadCount(requested: number): number {
  const n = Math.floor(Number(requested) / 1000) * 1000;
  return Math.min(50_000, Math.max(1000, Number.isFinite(n) ? n : 1000));
}

/** Clave de la API: «bml_» + letras, números, - y _. */
export const looksLikeBmlKey = (k: string) => /^bml_[A-Za-z0-9_-]{20,200}$/.test(String(k || "").trim());

/** Respuesta de Bomleads → lo que nos importa (tolerante: job.job_id, job.id, job_id, id…). */
export function parseBmlJob(data: any): BmlJob {
  const j = data?.job ?? data ?? {};
  const id = j.job_id ?? j.id ?? data?.job_id ?? null;
  const status = j.status ?? data?.status ?? null;
  const sheetUrl = j.result?.sheet_url ?? j.sheet_url ?? data?.result?.sheet_url ?? null;
  const err = j.error ?? j.result?.error ?? j.failure_reason ?? j.message ?? data?.error ?? null;
  return {
    id: id === null || id === undefined ? null : String(id),
    status: status ? String(status).toLowerCase() : null,
    sheetUrl: sheetUrl ? String(sheetUrl) : null,
    error: err ? (typeof err === "string" ? err : JSON.stringify(err)).slice(0, 300) : null,
  };
}

/** Mensaje de error de una respuesta fallida (sin datos sensibles). */
export function bmlErrorText(r: { status: number; data: any }): string {
  const d = r.data || {};
  const m = d?.error?.message ?? d?.message ?? d?.error ?? d?.detail ?? "";
  const txt = typeof m === "string" ? m : JSON.stringify(m);
  if (r.status === 401 || r.status === 403) return "La clave de Bomleads no es válida o se ha revocado.";
  if (r.status === 402) return "No quedan créditos en Bomleads.";
  if (r.status === 429) return "Bomleads pide esperar un poco (demasiadas peticiones).";
  if (r.status === 0) return "Bomleads no ha contestado a tiempo.";
  return (`Bomleads ${r.status}` + (txt ? `: ${txt}` : "")).slice(0, 300);
}

/** ¿Merece la pena reintentar más tarde? (caídas, límites, sin créditos) */
export const bmlRetryable = (status: number) => status === 0 || status === 402 || status === 408 || status === 409 || status === 429 || status >= 500;

async function req(key: string, method: "GET" | "POST", path: string, body?: unknown, idem?: string): Promise<BmlResult> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const headers: Record<string, string> = { Authorization: `Bearer ${key}`, accept: "application/json" };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    if (idem) headers["Idempotency-Key"] = idem;
    const r = await fetch(`${BOMLEADS_BASE}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), signal: ctrl.signal });
    const text = await r.text();
    let data: any = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = { message: text.slice(0, 200) }; }
    return { ok: r.ok, status: r.status, data };
  } catch (e) {
    return { ok: false, status: 0, data: null, error: (e as Error).name === "AbortError" ? "timeout" : "network" };
  } finally { clearTimeout(t); }
}

/** Nombre que acepta su API: letras, números, espacios, guiones y paréntesis, corto (los de más de 50 letras volvían con error 400). */
export function bmlFileName(name: string): string {
  return String(name || "").replace(/[^\p{L}\p{N} _()-]/gu, " ").replace(/\s+/g, " ").trim().slice(0, 46).trim() || "leads";
}

export function bmlSubmit(key: string, job: { id: string; apollo_url: string; requested: number; file_name: string }): Promise<BmlResult> {
  return req(key, "POST", "/api/v1/jobs", { apollo_url: job.apollo_url, lead_count: bmlLeadCount(job.requested), file_name: bmlFileName(job.file_name) }, `funnyleads-${job.id}`);
}

export function bmlGet(key: string, jobId: string): Promise<BmlResult> {
  return req(key, "GET", `/api/v1/jobs/${encodeURIComponent(jobId)}`);
}

/** Enlace del resultado → enlace de descarga en CSV (Google Sheets: /export?format=csv con su pestaña). */
export function sheetCsvUrl(url: string): string | null {
  let u: URL;
  try { u = new URL(String(url || "").trim()); } catch { return null; }
  if (u.protocol !== "https:") return null;
  if (u.hostname === "docs.google.com") {
    const m = /\/spreadsheets\/d\/([A-Za-z0-9_-]+)/.exec(u.pathname);
    if (!m) return null;
    const gid = u.searchParams.get("gid") || /gid=(\d+)/.exec(u.hash)?.[1];
    return `https://docs.google.com/spreadsheets/d/${m[1]}/export?format=csv${gid ? `&gid=${gid}` : ""}`;
  }
  return u.toString();
}

/** CSV (RFC 4180: comillas, comas y saltos de línea dentro de comillas) → tabla. */
export function parseCsv(text: string): string[][] {
  const out: string[][] = [];
  let row: string[] = [], cell = "", q = false;
  const s = text.replace(/^﻿/, "");
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') { if (s[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ",") { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && s[i + 1] === "\n") i++;
      row.push(cell); cell = "";
      if (row.some((v) => v.trim())) out.push(row);
      row = [];
    } else cell += c;
  }
  row.push(cell);
  if (row.some((v) => v.trim())) out.push(row);
  return out;
}

const EMAIL_HEADERS = ["email", "email_address", "work_email", "business_email", "correo", "correo_electronico", "e-mail", "e_mail", "personal_email", "contact_email"];
const EMAIL_RE = /^[^\s@,;<>"']+@[^\s@,;<>"']+\.[a-z]{2,}$/i;

/** Tabla → filas con `email` (cabeceras en minúsculas_con_guiones; la del correo pasa a «email»). */
export function tableToRows(table: string[][]): { rows: Record<string, string>[]; error?: string } {
  if (table.length < 2) return { rows: [], error: "El resultado está vacío." };
  const seen: Record<string, number> = {};
  const headers = table[0].map((h) => {
    const k = String(h || "").trim().toLowerCase().replace(/\s+/g, "_") || "columna";
    seen[k] = (seen[k] || 0) + 1;
    return seen[k] > 1 ? `${k}_${seen[k]}` : k;
  });
  const emailIdx = headers.findIndex((h) => EMAIL_HEADERS.includes(h));
  if (emailIdx < 0) return { rows: [], error: "El resultado no tiene columna de correo (email)." };
  headers[emailIdx] = "email";
  const rows = table.slice(1).map((vals) => {
    const o: Record<string, string> = {};
    headers.forEach((h, i) => { const v = String(vals[i] ?? "").trim(); if (v) o[h] = v; });
    return o;
  }).filter((r) => EMAIL_RE.test(String(r.email || "").replace(/^mailto:/i, "")));
  return { rows };
}
