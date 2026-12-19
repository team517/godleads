// Análisis en vivo de la página Entregabilidad (19-12-2026), con las reglas del diseño
// «Funnyleads-entregabilidad-portal» (README): empieza en 100 y resta por cada señal de spam.
// Es orientativo: el veredicto real es la prueba con los buzones de prueba.
import { normalizeKey, variablesUsed } from "@/lib/personalize";

/** Palabras que los filtros asocian a spam y la alternativa que pone «Arreglar con Funny». */
export const SPAM_SWAPS: Array<[string, string]> = [
  ["gratis", "sin coste"],
  ["garantizado", "comprobado"],
  ["oferta", "propuesta"],
  ["urgente", "importante"],
  ["dinero", "presupuesto"],
  ["100%", "del todo"],
  ["ganar", "conseguir"],
  ["haz clic", "echa un vistazo"],
];

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// Límite izquierdo «no letra» (sin lookbehind, que Safari antiguo no entiende). Por la derecha se
// deja abierto a propósito: «ofertas» o «garantizados» también cuentan y se cambian bien
// («propuestas», «comprobados»).
const wordRe = (w: string) => new RegExp(`(^|[^\\p{L}\\p{N}])(${esc(w).replace(/\\?\s+/g, "\\s+").replace("%", "\\s?%")})`, "giu");

/** Las palabras de spam (de SPAM_SWAPS) que aparecen en el texto, en el orden de la lista. */
export function findSpamWords(text: string): Array<[string, string]> {
  return SPAM_SWAPS.filter(([w]) => wordRe(w).test(text));
}

/** Cambia una palabra de spam por su alternativa, respetando la mayúscula inicial. */
export function swapWord(text: string, word: string, alt: string): string {
  return text.replace(wordRe(word), (_m, pre: string, hit: string) => {
    const up = hit[0] && hit[0] !== hit[0].toLowerCase();
    return pre + (up ? alt[0].toUpperCase() + alt.slice(1) : alt);
  });
}

export const countWords = (body: string) => (body.trim() ? body.trim().split(/\s+/).length : 0);
export const countLinks = (body: string) => (body.match(/https?:\/\/|www\./gi) || []).length;

const NAME_KEYS = new Set(["firstname", "nombre", "name"]);
/** ¿El cuerpo usa el nombre del lead ({{first_name}} o cualquiera de sus formas)? */
export const usesFirstName = (body: string) => variablesUsed(body).some((v) => NAME_KEYS.has(normalizeKey(v)));

/** Añade el saludo con el nombre, quitando el «Hola…» que hubiera en la primera línea. */
export function addGreeting(body: string): string {
  return "Hola {{first_name}},\n\n" + body.replace(/^\s*(hola|buenas|buenos días|buenas tardes)[^\n]*\n*/i, "");
}

/** Deja sólo el primer enlace del cuerpo. */
export function keepFirstLink(body: string): string {
  let n = 0;
  return body.replace(/(https?:\/\/|www\.)[^\s<>"')]+/gi, (m) => (n++ ? "" : m)).replace(/[ \t]{2,}/g, " ");
}

export type Level = "empty" | "good" | "fair" | "bad";

export interface CopyAnalysis {
  score: number;
  level: Level;
  words: number;
  links: number;
  spam: Array<[string, string]>;
  personalized: boolean;
  /** Asunto en mayúsculas (5+ letras seguidas) o con «!». */
  shouty: boolean;
  subjectLong: boolean;
  subjectMissing: boolean;
  lengthOff: boolean;
}

/** Nota de 0 a 100 según el README del diseño. */
export function analyzeCopy(subject: string, body: string): CopyAnalysis {
  const spam = findSpamWords(`${subject} ${body}`);
  const words = countWords(body);
  const links = countLinks(body);
  const personalized = usesFirstName(body);
  const shouty = /[A-ZÁÉÍÓÚÑ]{5,}/.test(subject) || /!/.test(subject);
  const subjectLong = subject.length > 55;
  const subjectMissing = !subject.trim();
  const tooLong = words > 140;
  const tooShort = words > 0 && words < 20;
  let score = 100
    - spam.length * 8
    - Math.max(0, links - 1) * 6
    - (tooLong ? 8 : 0)
    - (tooShort ? 6 : 0)
    - (subjectLong ? 5 : 0)
    - (shouty ? 5 : 0)
    - (personalized ? 0 : 4)
    - (subjectMissing ? 10 : 0);
  const empty = !body.trim();
  if (empty) score = 0;
  score = Math.max(0, Math.min(100, score));
  const level: Level = empty ? "empty" : score >= 85 ? "good" : score >= 65 ? "fair" : "bad";
  return { score, level, words, links, spam, personalized, shouty, subjectLong, subjectMissing, lengthOff: tooLong || tooShort };
}
