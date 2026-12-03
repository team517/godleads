// Cuentas de WhatsApp y LinkedIn por plan (03-12-2026). La regla vive en el servidor; aquí se reutiliza
// la misma (sin imports) para pintar el uso y el aviso de límite.
export * from "../../supabase/functions/_shared/channel-seats-core";
import { hayHueco, type Plazas } from "../../supabase/functions/_shared/channel-seats-core";

/** ¿Hay que ofrecer una cuenta extra antes de conectar? (no al reconectar ni si tiene alguna caída) */
export function necesitaPlazaExtra(seats: Plazas | null | undefined, accounts: { status: string }[], reconnect?: string | null): boolean {
  if (!seats || reconnect) return false;
  if (accounts.some((a) => a.status === "credentials" || a.status === "error")) return false;
  return !hayHueco(seats);
}

/** "1 de 2 incluidos" / "3 de 3 (1 extra)" / "Sin límite". */
export function textoUso(seats: Plazas | null | undefined): string {
  if (!seats) return "";
  if (seats.unlimited) return "Sin límite (equipo)";
  return `${seats.used} de ${seats.limit} en uso${seats.extra ? ` · ${seats.included} incluid${seats.canal === "whatsapp" ? "os" : "as"} + ${seats.extra} extra` : ` · incluid${seats.canal === "whatsapp" ? "os" : "as"} en tu plan`}`;
}
