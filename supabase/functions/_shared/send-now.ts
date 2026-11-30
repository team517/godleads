// "Enviar ahora" de un contacto de LinkedIn o WhatsApp (30-11-2026): la API pide al motor que haga YA
// el siguiente paso de ese contacto y traduce lo que pasó a un mensaje para la pantalla.

export async function runEngineFor(engine: "linkedin-engine" | "whatsapp-engine", leadId: string): Promise<string> {
  const r = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/${engine}`, {
    method: "POST",
    headers: { Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`, "content-type": "application/json" },
    body: JSON.stringify({ force_lead: leadId }),
  });
  const j = await r.json().catch(() => ({}));
  return String(j?.result || (r.ok ? "no_pendiente" : `error: HTTP ${r.status}`));
}

const OK: Record<string, string> = {
  "visita": "Perfil visitado: el siguiente paso sale a su hora.",
  "invitación": "Invitación enviada por LinkedIn.",
  "ya era contacto": "Ya era tu contacto: pasa al siguiente paso.",
  "ya estaba invitado": "Ya tenía tu invitación pendiente.",
  "mensaje": "Mensaje enviado por LinkedIn.",
  "whatsapp": "WhatsApp enviado.",
  "enviado": "WhatsApp enviado.",
  "enviado_nuevo": "WhatsApp enviado (conversación nueva).",
  "correo": "Correo enviado.",
};
const KO: Record<string, string> = {
  "cupo": "Hoy ya se ha llegado al tope de envíos de la cuenta: saldrá mañana.",
  "cupo_correo": "Hoy ya se ha llegado al tope de correos de la campaña: saldrá mañana.",
  "sin_buzon": "Elige el buzón de correo de la campaña (Correo desde) para poder enviarle el correo.",
  "sin_correo": "No tiene correo: se ha saltado ese paso.",
  "sin_movil": "No tiene móvil: se ha saltado el WhatsApp.",
  "sin_whatsapp": "Ese número no tiene WhatsApp.",
  "wa_pausado": "El WhatsApp de la campaña está pausado o desconectado.",
  "ya_respondio": "Ya te había respondido: su secuencia se ha parado.",
  "ya había contestado": "Ya te había respondido: su secuencia se ha parado.",
  "no es contacto": "No es contacto tuyo y la secuencia no tiene invitación: se ha saltado.",
  "no_pendiente": "Este contacto no tiene nada pendiente ahora (ya terminó, respondió o espera a que acepte).",
  "no_account": "La cuenta de la campaña no está conectada.",
  "no_key": "La conexión con Unipile no está configurada.",
  "no_lead": "Contacto no encontrado.",
  "sin campañas activas": "La campaña no existe.",
  "límite de LinkedIn": "LinkedIn ha puesto un límite temporal: la cuenta sigue mañana.",
  "esperando (429)": "Demasiadas acciones seguidas: inténtalo en un rato.",
  "cuenta desconectada": "La cuenta de LinkedIn se ha desconectado: reconéctala.",
  "contacto no válido": "LinkedIn no encuentra ese perfil.",
  "reintento más tarde": "No ha salido; se reintentará más tarde.",
};

export function sendNowMessage(result: string): { ok: boolean; message: string } {
  if (result.startsWith("calentando:")) {
    const when = new Date(result.slice(11)).toLocaleString("es-ES", { timeZone: "Europe/Madrid", weekday: "long", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
    return { ok: false, message: `Ese WhatsApp se conectó hace menos de 24 h y WhatsApp vigila los números recién conectados: podrá escribir a partir del ${when}.` };
  }
  if (OK[result]) return { ok: true, message: OK[result] };
  if (KO[result]) return { ok: false, message: KO[result] };
  if (result.startsWith("pausada")) return { ok: false, message: "La cuenta se ha pausado para protegerla. Mira el aviso en Cuentas." };
  if (result.startsWith("error: ")) return { ok: false, message: `No ha salido: ${result.slice(7)}` };
  return { ok: false, message: `No ha salido (${result}).` };
}
