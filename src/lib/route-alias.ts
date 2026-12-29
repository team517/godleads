/* Páginas nuevas del rediseño (18-12-2026) que heredan el permiso de otra para las cuentas con
   allowed_routes (clientes): Actividad va con Inicio, Empresas con Leads y Funny IA con Campañas.
   Cuentas de correo (18-12-2026) va con Cuentas email. Funny Verified (29-12-2026) va con Leads.
   El CRM (20-12-2026) va con Unibox: son sus interesados. */
const ALIAS: Record<string, string> = { "/actividad": "/dashboard", "/empresas": "/leads", "/verificar": "/leads", "/ia": "/campaigns", "/buzones": "/email-accounts", "/creditos": "/dashboard", "/crm": "/unibox" };

export function permisoDe(rawPath: string): string {
  // Sin ?query ni #: «/leads/contactos?tab=buscar» se permite como «/leads/contactos».
  const path = rawPath.split(/[?#]/)[0];
  for (const [k, v] of Object.entries(ALIAS)) if (path === k || path.startsWith(`${k}/`)) return v + path.slice(k.length);
  return path;
}
