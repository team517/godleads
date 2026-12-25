// Qué columna de un archivo trae los correos (25-12-2026). Se decide por lo que HAY dentro, no sólo
// por el nombre: los exports de Apollo pasados por MillionVerifier traen «personal_email» vacía antes
// de «email», y «email_status» («VALID») también suena a correo. Un único criterio para todos los
// importadores (Leads, Campañas, Personalización, CRM, pedidos y adjuntos de la IA).

const VALUE_RE = /^[^\s@,;<>"']+@[^\s@,;<>"']+\.[a-z]{2,}$/i;
const NAME_RE = /e[\s_-]?mail|correo|courriel|(^|[^a-z])mail([^a-z]|$)/i;
/** Suenan a correo pero hablan DE él: estado, fecha, calidad… */
const ABOUT_RE = /status|estado|verif|valid|quality|calidad|result|type|tipo|provider|proveedor|source|fuente|confidence|date|fecha|sent|open|subject|asunto|body/i;
const PERSONAL_RE = /personal|private|privado|secondary|secundari|alternativ/i;
const MUESTRA = 3000;

const isEmail = (v: unknown): boolean => {
  const s = String(v ?? "");
  return s.includes("@") && VALUE_RE.test(s.trim().replace(/^["'<]+|["'>,;]+$/g, "").replace(/^mailto:/i, ""));
};

/** Posición de la columna de los correos, o -1. `cell(fila, columna)` lee una celda. */
export function findEmailColumn(headers: readonly string[], rowCount: number, cell: (row: number, col: number) => unknown): number {
  const n = Math.min(rowCount, MUESTRA);
  const cols = headers.map((h, i) => {
    const name = String(h ?? "").trim();
    let hits = 0;
    for (let r = 0; r < n; r++) if (isEmail(cell(r, i))) hits++;
    return { i, hits, exact: /^e[\s_-]?mail$/i.test(name), named: NAME_RE.test(name) && !ABOUT_RE.test(name), personal: PERSONAL_RE.test(name) };
  });

  // Con nombre de correo y correos dentro: «email» manda; luego la de trabajo antes que la personal,
  // salvo que esté casi vacía al lado de otra.
  const named = cols.filter((c) => c.named && c.hits > 0);
  if (named.length) {
    const max = Math.max(...named.map((c) => c.hits));
    const good = named.filter((c) => c.hits * 2 >= max);
    return [...good].sort((a, b) => Number(b.exact) - Number(a.exact) || Number(a.personal) - Number(b.personal) || b.hits - a.hits || a.i - b.i)[0].i;
  }
  // El nombre no dice nada, pero la columna está llena de correos.
  const best = [...cols].sort((a, b) => b.hits - a.hits || a.i - b.i)[0];
  if (best && best.hits >= Math.max(1, Math.floor(n * 0.3))) return best.i;
  // Ningún correo en ningún sitio: la que se llame así, para poder decir «0 correos válidos».
  return (cols.find((c) => c.exact) ?? cols.find((c) => c.named))?.i ?? -1;
}

/** Cabeceras con la columna de los correos llamada «email» (si otra se llamaba así, se cambian el nombre). */
export function withEmailHeader(headers: readonly string[], rows: readonly (readonly string[])[]): string[] {
  const i = findEmailColumn(headers, rows.length, (r, c) => rows[r]?.[c]);
  if (i < 0 || headers[i] === "email") return [...headers];
  const old = headers.indexOf("email");
  return headers.map((h, j) => (j === i ? "email" : j === old ? headers[i] : h));
}
