// Leads → CSV en el ordenador del usuario. Lo usan «Procesar» y Funny IA (28-12-2026).
import { supabase } from "@/integrations/supabase/client";

type Fila = { email: string; custom_fields?: Record<string, unknown> | null };

/** Lo que trae una lista → CSV (correo + todas las columnas). Puro. */
export function leadsToCsv(leads: Fila[]): string {
  const cols: string[] = [], vistas = new Set<string>();
  for (const l of leads) for (const k of Object.keys(l.custom_fields || {})) if (!vistas.has(k)) { vistas.add(k); cols.push(k); }
  const esc = (v: unknown) => { const t = String(v ?? ""); return /[",\n\r;]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const lines = [["email", ...cols].map(esc).join(",")];
  for (const l of leads) lines.push([l.email, ...cols.map((c) => (l.custom_fields || {})[c] ?? "")].map(esc).join(","));
  return "\ufeff" + lines.join("\r\n");
}

/** Todos los leads de una lista o de una campaña, de mil en mil y siempre a partir del último visto. */
export async function leerLeads(de: { lista_id?: string | null; campana_id?: string | null }): Promise<Fila[]> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const db = supabase as any;
  const all: Fila[] = [];
  for (let ultimo = ""; ;) {
    let q = de.lista_id
      ? db.from("leads").select("id, email, custom_fields").eq("list_id", de.lista_id)
      : db.from("campaign_leads").select("id, leads!inner(email, custom_fields)").eq("campaign_id", de.campana_id);
    if (ultimo) q = q.gt("id", ultimo);
    const { data, error } = await q.order("id").limit(1000);
    if (error) throw new Error(error.message);
    const filas = (data || []) as { id: string; email?: string; custom_fields?: Fila["custom_fields"]; leads?: Fila }[];
    for (const f of filas) { const l = f.leads || (f as Fila); all.push({ email: l.email, custom_fields: l.custom_fields }); }
    if (filas.length < 1000) return all;
    ultimo = filas[filas.length - 1].id;
  }
}

export function bajarCsv(leads: Fila[], nombre: string): void {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([leadsToCsv(leads)], { type: "text/csv;charset=utf-8" }));
  a.download = `${nombre.replace(/[\\/:*?"<>|]+/g, " ").trim() || "leads"}.csv`;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
