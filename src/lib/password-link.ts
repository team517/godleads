import { supabase } from "@/integrations/supabase/client";

/* Las contraseñas de los clientes ya no se guardan ni se envían por correo (20-12-2026).
   El cliente elige la suya: o entra en /restablecer y pide el enlace, o se lo mandamos
   desde el panel con sendPasswordLink (el mismo correo de team@, 1 hora, un solo uso). */

/** Página donde cualquiera pide «Elegir contraseña nueva» con su email. */
export function passwordPageUrl(origin: string = window.location.origin): string {
  return `${origin.replace(/\/+$/, "")}/restablecer`;
}

/** Manda a `email` el enlace para elegir contraseña. Devuelve un mensaje de error o null. */
export async function sendPasswordLink(email: string): Promise<string | null> {
  const { data, error } = await supabase.functions.invoke("signup-flow", {
    body: { action: "reset_request", email: email.trim().toLowerCase() },
  });
  const code = (data as { error?: string } | null)?.error;
  if (error || code) {
    return code === "mail_unavailable" || !code
      ? "No se pudo enviar el enlace (revisa que team@ esté conectado en Cuentas Email)."
      : code;
  }
  return null;
}
