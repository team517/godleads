// Cuentas de correo (18-12-2026): lo que la pantalla deduce de cada buzón y del pedido. Puro y probado
// (src/test/cuentas-correo.test.ts). Precios y reglas de compra: supabase/functions/_shared/mailbox-shop-core.ts.
import { supabase } from "@/integrations/supabase/client";
import { SHOP } from "../../supabase/functions/_shared/mailbox-shop-core";

export * from "../../supabase/functions/_shared/mailbox-shop-core";

export async function shop<T = any>(action: string, extra: Record<string, unknown> = {}): Promise<T> {
  // Solo en desarrollo, en /_diseno/app/buzones (sin sesión): respuestas de ejemplo.
  if (import.meta.env.DEV && (globalThis as { __MC_DEMO__?: boolean }).__MC_DEMO__) {
    const { demoShop } = await import("@/components/cuentas-correo/demo");
    return demoShop(action, extra) as Promise<T>;
  }
  const { data, error } = await supabase.functions.invoke("mailbox-shop", { body: { action, ...extra } });
  if (error) throw new Error("No se pudo conectar con el servidor");
  return data as T;
}

export type AccountRow = {
  id: string; email: string; first_name: string | null; last_name: string | null; smtp_host: string | null; status: string;
  daily_limit: number | null; sent_today: number | null; warmup_score: number | null; warmup_status_instantly: number | null;
  instantly_account_status: number | null; warmup_started_at: string | null; instantly_synced_at: string | null;
  sending_paused_at: string | null; created_at: string;
};

export const ACCOUNT_COLS = "id, email, first_name, last_name, smtp_host, status, daily_limit, sent_today, warmup_score, warmup_status_instantly, instantly_account_status, warmup_started_at, instantly_synced_at, sending_paused_at, created_at";

export type ProviderKind = "google" | "microsoft" | "other";
export const providerOf = (smtpHost: string | null | undefined): ProviderKind =>
  /gmail|google/i.test(smtpHost || "") ? "google" : /office365|outlook|microsoft/i.test(smtpHost || "") ? "microsoft" : "other";
export const providerLabel = (p: ProviderKind) => (p === "google" ? "Google Workspace" : p === "microsoft" ? "Microsoft 365" : "Otro (SMTP)");

/** Días que dura el calentamiento hasta dar el buzón por listo para campañas. */
export const WARM_DAYS = SHOP.warmDays;

export type AccountState = "active" | "warm" | "pause" | "off";

export function accountState(a: AccountRow, now = Date.now()): { state: AccountState; warmPct: number; readyAt: number | null } {
  if (a.sending_paused_at) return { state: "pause", warmPct: 0, readyAt: null };
  if (a.status !== "connected") return { state: "off", warmPct: 0, readyAt: null };
  const warming = a.warmup_status_instantly === 1 && (a.instantly_account_status == null || a.instantly_account_status === 1);
  const start = Date.parse(a.warmup_started_at || a.instantly_synced_at || "");
  if (warming && Number.isFinite(start)) {
    const days = (now - start) / 86_400_000;
    if (days < WARM_DAYS) {
      return { state: "warm", warmPct: Math.max(5, Math.min(99, Math.round((days / WARM_DAYS) * 100))), readyAt: start + WARM_DAYS * 86_400_000 };
    }
  }
  return { state: "active", warmPct: 100, readyAt: null };
}

export function healthOf(a: AccountRow): number | null {
  const s = a.warmup_score;
  return typeof s === "number" && Number.isFinite(s) ? Math.round(Math.max(0, Math.min(100, s))) : null;
}

export type Stats = { active: number; google: number; microsoft: number; other: number; capacity: number; health: number | null; warming: number; readyAt: number | null };

export function accountStats(rows: AccountRow[], now = Date.now()): Stats {
  let active = 0, google = 0, microsoft = 0, other = 0, warming = 0, hSum = 0, hN = 0;
  let readyAt: number | null = null;
  for (const a of rows) {
    const st = accountState(a, now);
    if (st.state === "warm") { warming++; if (st.readyAt && (readyAt == null || st.readyAt < readyAt)) readyAt = st.readyAt; }
    if (st.state === "active" || st.state === "warm") {
      active++;
      const p = providerOf(a.smtp_host);
      if (p === "google") google++; else if (p === "microsoft") microsoft++; else other++;
      const h = healthOf(a);
      if (h != null) { hSum += h; hN++; }
    }
  }
  return { active, google, microsoft, other, capacity: active * SHOP.safePerMailboxDay, health: hN ? Math.round(hSum / hN) : null, warming, readyAt };
}

/** «listas para enviar el lunes» / «listas en 9 días». */
export function readyText(readyAt: number | null, now = Date.now()): string {
  if (!readyAt) return "ninguna ahora mismo";
  const days = Math.ceil((readyAt - now) / 86_400_000);
  if (days <= 0) return "listas hoy";
  if (days <= 6) return `la primera, lista el ${new Date(readyAt).toLocaleDateString("es-ES", { weekday: "long" })}`;
  return `la primera, lista en ${days} días`;
}

/**
 * Cuántos buzones lleva cada dominio elegido: se llenan en orden, cada uno hasta «por dominio» (y un
 * dominio que ya es suyo, hasta sus huecos libres). Devuelve lo que falta y lo que sobra.
 */
export function fillDomains(n: number, per: number, domains: { name: string; cap: number }[]): { counts: number[]; missing: number; spare: number } {
  let left = n;
  const counts = domains.map((d) => {
    const c = Math.max(0, Math.min(per, d.cap, left));
    left -= c;
    return c;
  });
  return { counts, missing: left, spare: counts.filter((c) => c === 0).length };
}

export const ORDER_STEP_LABELS = [
  ["Dominios comprados", "a tu nombre"],
  ["DNS configurado", "SPF, DKIM y DMARC"],
  ["Buzones creados", "con tus nombres"],
  ["Calentamiento", "Conversaciones reales entre cuentas"],
  ["Conectadas a tus campañas", "Listas para enviar"],
] as const;

/** Texto corto del estado de un pedido para el cliente (sin detalles internos). */
export function orderStatusText(status: string): string {
  switch (status) {
    case "awaiting_payment": return "Esperando el pago";
    case "review": return "Pago recibido · lo preparamos";
    case "queued": return "En cola · empieza en unos minutos";
    case "buying_domains": return "Comprando los dominios";
    case "creating": return "Creando los buzones";
    case "connecting": return "Conectando y encendiendo el calentamiento";
    case "warming": return "Calentando";
    case "done": return "Listo";
    case "needs_attention": return "Lo está revisando el equipo";
    case "cancelled": return "Cancelado";
    case "expired": return "Pago caducado";
    default: return status;
  }
}
