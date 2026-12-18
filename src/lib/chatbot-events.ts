// Abrir el asistente (FunnyBot) desde cualquier sitio, p. ej. el botón «Pregunta a la IA» (13-11-2026).
export const OPEN_CHATBOT = "fl:open-chatbot";
/** Texto que el chat pone en su caja al abrirse (p. ej. el objetivo escrito en «Funny te ayuda a
 *  elegir», 18-12-2026). Se guarda aquí porque el chat puede montarse DESPUÉS del aviso. */
let pendingDraft: string | null = null;
export function openChatbot(text?: string) {
  // typeof: openChatbot también se usa como onClick directo (llega el evento del clic, no un texto).
  pendingDraft = typeof text === "string" && text.trim() ? text.trim() : null;
  try { window.dispatchEvent(new CustomEvent(OPEN_CHATBOT, { detail: { text: pendingDraft } })); } catch { /* fuera del navegador */ }
}
/** El chat recoge (una sola vez) el texto pendiente, si lo hay. */
export function takeChatDraft(): string | null {
  const d = pendingDraft;
  pendingDraft = null;
  return d;
}

/** El chat avisa al abrirse o cerrarse (detail.open): la web pública esconde entonces su propio
 *  botón de Funny para que no se vean dos (18-12-2026). */
export const CHAT_STATE_EVENT = "fl:chat-state";
export function announceChatState(open: boolean) {
  try { window.dispatchEvent(new CustomEvent(CHAT_STATE_EVENT, { detail: { open } })); } catch { /* fuera del navegador */ }
}
