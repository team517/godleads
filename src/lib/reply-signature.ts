// Datos de la firma de una respuesta (21-12-2026), para la ficha de la derecha del Unibox: el teléfono,
// el LinkedIn y el cargo que el propio contacto pone al final de su correo. Sólo se mira lo NUEVO de
// la respuesta (el hilo citado se corta antes), porque ahí abajo va nuestro propio correo con nuestra
// firma y nuestro teléfono.
import { cleanBodyText, stripQuotedReply } from "@/lib/unibox-text";

export type ReplySignature = { phone: string | null; linkedin: string | null; title: string | null };

const PHONE_LABEL = /\b(tel[eé]fono|telefono|tel|tlf|telf|m[oó]vil|movil|mobile|mob|phone|cel|celular|whats ?app)\b\.?\s*:?|(^|\s)[TM]\.?\s*:/i;
const PHONE = /(?:\+|00)?\d[\d ().-]{7,}\d/g;
const LINKEDIN = /https?:\/\/(?:[a-z]{2,3}\.)?linkedin\.com\/in\/[A-Za-z0-9_%-]+\/?/i;
const NOT_TITLE = /^(un saludo|saludos|gracias|muchas gracias|atentamente|cordialmente|best|regards|kind regards|thanks|thank you|cheers|enviado desde|sent from|get outlook)/i;

function phoneIn(line: string): string | null {
  const labelled = PHONE_LABEL.test(line);
  for (const m of line.matchAll(PHONE)) {
    const raw = m[0].trim();
    const digits = raw.replace(/\D/g, "");
    if (digits.length < 9 || digits.length > 15) continue;
    if (/\d{1,4}[./-]\d{1,2}[./-]\d{2,4}/.test(raw) && !labelled) continue; // fechas
    const intl = /^(\+|00)/.test(raw);
    // Sin prefijo ni etiqueta sólo vale un número español de 9 cifras (6, 7, 8 o 9 delante).
    if (!intl && !labelled && !(digits.length === 9 && /^[6789]/.test(digits))) continue;
    return raw.replace(/\s+/g, " ");
  }
  return null;
}

function titleAfterName(lines: string[], fromName: string | null | undefined): string | null {
  const first = (fromName || "").trim().split(/\s+/)[0]?.toLowerCase();
  if (!first || first.length < 2) return null;
  const i = lines.findIndex((l) => l.toLowerCase().includes(first) && l.length <= 50);
  const next = i >= 0 ? lines[i + 1] : undefined;
  if (!next || next.length > 60 || /\d|@|https?:|www\./i.test(next) || NOT_TITLE.test(next)) return null;
  const t = next.split(/\s+[·|–—-]\s+/)[0].trim();
  return t.length >= 2 ? t : null;
}

/** Lee la firma de las respuestas del contacto (la más reciente primero). */
export function replySignature(messages: { body_text?: string | null; body_html?: string | null }[], fromName?: string | null): ReplySignature {
  const out: ReplySignature = { phone: null, linkedin: null, title: null };
  for (const m of messages) {
    let text = cleanBodyText(m.body_text || "");
    if (text.replace(/\s+/g, " ").trim().length < 15 && m.body_html) text = cleanBodyText(m.body_html);
    const reply = stripQuotedReply(text);
    const lines = reply.split(/\n/).map((l) => l.trim()).filter(Boolean);
    const tail = lines.slice(-15);
    if (!out.phone) for (const l of tail) { const p = phoneIn(l); if (p) { out.phone = p; break; } }
    if (!out.linkedin) {
      const html = m.body_html ? stripQuotedReply(m.body_html) : "";
      const hit = reply.match(LINKEDIN) || html.match(LINKEDIN);
      if (hit) out.linkedin = hit[0];
    }
    if (!out.title) out.title = titleAfterName(tail, fromName);
    if (out.phone && out.linkedin && out.title) break;
  }
  return out;
}
