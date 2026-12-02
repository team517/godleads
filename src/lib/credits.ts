// Créditos en el navegador (02-12-2026). OTRA moneda, distinta de las monedas (src/lib/coins.ts):
// los créditos sirven para sacar y procesar leads (1 crédito = 1 lead); las monedas, para verificar
// correos y personalizar con IA. Las reglas (packs y costes) son las mismas del servidor.
import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { COSTE_LEAD, LEADS_MAX, LEADS_MIN, PACKS_CREDITOS, PACK_PRUEBA_CREDITOS, esCuentaPruebas, esEnlaceApollo, precioPorMil, type PackCreditos } from "../../supabase/functions/_shared/credits";

export { COSTE_LEAD, LEADS_MAX, LEADS_MIN, PACKS_CREDITOS, PACK_PRUEBA_CREDITOS, esCuentaPruebas, esEnlaceApollo, precioPorMil, type PackCreditos };

/** "$30" / "$2,64" (dólares con coma decimal, como el resto de la web en español). */
export function fmtUsd(dollars: number): string {
  const s = dollars.toLocaleString("es-ES", { minimumFractionDigits: Number.isInteger(dollars) ? 0 : 2, maximumFractionDigits: 2 });
  return `$${s}`;
}

/** Abre la tienda de créditos desde cualquier sitio. */
export const OPEN_CREDIT_STORE = "fl:open-credit-store";
export function openCreditStore() {
  try { window.dispatchEvent(new Event(OPEN_CREDIT_STORE)); } catch { /* fuera del navegador */ }
}
export const CREDITS_CHANGED = "fl:credits-changed";
export function notifyCreditsChanged() {
  try { window.dispatchEvent(new Event(CREDITS_CHANGED)); } catch { /* */ }
}

/** Enlace de pago del pack con la cuenta del usuario dentro (el webhook le suma los créditos). */
export function creditPackUrl(p: PackCreditos, user: { id: string; email?: string | null } | null | undefined): string {
  const u = new URL(p.url);
  if (user?.id) u.searchParams.set("client_reference_id", user.id);
  if (user?.email) u.searchParams.set("prefilled_email", user.email);
  u.searchParams.set("locale", "es");
  return u.toString();
}

export interface CreditStatus { credits: number; free: boolean; payerIsAgency: boolean }

export function parseCreditStatus(data: unknown): CreditStatus | null {
  const r = (Array.isArray(data) ? data[0] : data) as Record<string, unknown> | null;
  if (!r || typeof r !== "object") return null;
  return { credits: Number(r.credits) || 0, free: r.free === true, payerIsAgency: r.payer_is_agency === true };
}

/** Saldo de créditos desde el servidor. `refresh` vuelve a preguntar (tras comprar o procesar). */
export function useCreditStatus(enabled = true): { status: CreditStatus | null; refresh: () => Promise<CreditStatus | null> } {
  const [status, setStatus] = useState<CreditStatus | null>(null);
  const refresh = useCallback(async () => {
    try {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const db = supabase as any;
      await db.rpc("claim_my_credit_purchases");   // compras hechas sin la cuenta enlazada
      const { data, error } = await db.rpc("my_credit_status");
      if (error) return null;
      const st = parseCreditStatus(data);
      setStatus(st);
      return st;
    } catch { return null; }
  }, []);
  useEffect(() => { if (enabled) void refresh(); }, [enabled, refresh]);
  useEffect(() => {
    const on = () => void refresh();
    window.addEventListener(CREDITS_CHANGED, on);
    return () => window.removeEventListener(CREDITS_CHANGED, on);
  }, [refresh]);
  return { status, refresh };
}
