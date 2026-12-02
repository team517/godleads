// Pedidos de leads (02-12-2026): fila del CSV que sube el equipo → lead del cliente. Puro.
const EMAIL = /^[^\s@,;<>"']+@[^\s@,;<>"']+\.[a-z]{2,}$/i;

/** Fila del CSV del equipo → lead (email + el resto de columnas como variables). Pura. */
export function rowToLead(row: Record<string, unknown>): { email: string; custom_fields: Record<string, string> } | null {
  const email = String(row.email ?? "").trim().toLowerCase().replace(/^mailto:/, "");
  if (!EMAIL.test(email)) return null;
  const custom_fields: Record<string, string> = {};
  for (const [k, v] of Object.entries(row)) {
    if (k === "email" || v === null || v === undefined) continue;
    const s = String(v).trim();
    if (s) custom_fields[String(k).slice(0, 80)] = s.slice(0, 2000);
  }
  return { email, custom_fields };
}

