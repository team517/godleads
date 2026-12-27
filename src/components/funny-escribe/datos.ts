/** Lo que el logo «recoge» del correo del lead antes de contestar: hasta dos trozos cortos y reales
 *  (una cifra, un día, el precio…). Si no hay nada claro, no se inventa: sale vacío. */
const DIA = "lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bado|domingo|monday|tuesday|wednesday|thursday|friday|luned[iì]|marted[iì]|mercoled[iì]|gioved[iì]|venerd[iì]|montag|dienstag|mittwoch|donnerstag|freitag";
const MES = "enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre|january|february|march|april|june|july|august|september|october|november|december";
const CLAVE = "precios?|coste|cu[aá]nto cuesta|presupuesto|propuesta|informaci[oó]n|llamada|reuni[oó]n|demo|ejemplos?|casos? de [eé]xito|me interesa|pricing|price|budget|call|meeting|more info(?:rmation)?|interested|prezzo|preventivo|chiamata|informazioni|preis|angebot|termin";

export function datosClave(texto: string | null | undefined): string[] {
  // Sólo lo que escribe la persona: hasta la cita del correo anterior o la firma.
  const suyo = String(texto || "").split(/\n\s*(?:>|--\s*$|_{5,}|-{5,}|El .{5,90} escribi[oó]:|On .{5,90} wrote:|Il .{5,90} ha scritto:|Am .{5,90} schrieb|De:|From:|Von:|Da:)/m)[0]
    .replace(/https?:\/\/\S+|\S+@\S+/g, " ").slice(0, 900);
  const salen: string[] = [];
  // El grupo 1 es lo de delante (sin «lookbehind»: los iPhone antiguos no lo entienden) y el 2, el dato.
  const mete = (re: RegExp) => {
    for (const m of suyo.matchAll(re)) {
      const t = m[2].replace(/\s+/g, " ").trim();
      if (salen.length < 2 && t.length >= 3 && !salen.some((x) => x.toLowerCase().includes(t.toLowerCase()) || t.toLowerCase().includes(x.toLowerCase()))) salen.push(t);
    }
  };
  // Una cifra corta con su palabra («3 clínicas»); nunca teléfonos ni códigos largos.
  mete(/(^|[^\d+.,/-])(\d{1,3}(?:[.,]\d{3})?\s?(?:€|%|\p{L}{4,14}))(?!\p{L})/gu);
  mete(new RegExp(`(^|[^\\p{L}])((?:${DIA})(?: por la (?:mañana|tarde))?|(?:${MES}))(?!\\p{L})`, "giu"));
  mete(new RegExp(`(^|[^\\p{L}])(${CLAVE})(?!\\p{L})`, "giu"));
  return salen;
}
