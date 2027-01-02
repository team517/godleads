export * from "@/lib/esquemas-api";
import { addDays, inZone } from "../../../supabase/functions/_shared/booking";
import { ZONA } from "@/lib/esquemas-api";
export const inicioHoy = (ahora = Date.now()) => inZone(ahora, ZONA).day;
/** «En 1 mes», «En 3 meses»… en AAAA-MM-DD. */
export function enMeses(n: number, ahora = Date.now()): string {
  const [y, m, d] = inicioHoy(ahora).split("-").map(Number), t = new Date(Date.UTC(y, m - 1 + n, 1)), fin = new Date(Date.UTC(y, m + n, 0)).getUTCDate();
  return `${t.toISOString().slice(0, 8)}${String(Math.min(d, fin)).padStart(2, "0")}`;
}
export { addDays };
export { laborable } from "../../../supabase/functions/_shared/esquemas";
