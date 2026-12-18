// LinkedIn (18-12-2026): las variables se ven como en el diseño ({Nombre}, {Empresa}…) pero se guardan
// como las entiende el motor ({{first_name}}, {{company_name}}…). Solo las que el motor rellena.
import { SAMPLE_LEAD } from "@/lib/linkedin";

export const LI_VARS: { key: string; label: string; example: string }[] = [
  { key: "first_name", label: "Nombre", example: SAMPLE_LEAD.first_name },
  { key: "last_name", label: "Apellido", example: SAMPLE_LEAD.last_name },
  { key: "full_name", label: "Nombre completo", example: `${SAMPLE_LEAD.first_name} ${SAMPLE_LEAD.last_name}` },
  { key: "title", label: "Cargo", example: SAMPLE_LEAD.title },
  { key: "company_name", label: "Empresa", example: SAMPLE_LEAD.company_name },
];
const BY_KEY = new Map(LI_VARS.map((v) => [v.key, v]));
const BY_LABEL = new Map(LI_VARS.map((v) => [v.label.toLowerCase(), v]));

/** «Hola {{first_name}}» → «Hola {Nombre}». Las que no conoce se quedan tal cual. */
export const toDisplay = (body: string) => (body || "").replace(/\{\{\s*([a-z_]+)\s*\}\}/gi, (m, k: string) => { const v = BY_KEY.get(k.toLowerCase()); return v ? `{${v.label}}` : m; });

/** «Hola {Nombre}» → «Hola {{first_name}}». */
// Sin «lookbehind» (rompe Safari antiguo): las {{clave}} ya guardadas se saltan con la primera alternativa.
export const toStore = (text: string) => (text || "").replace(/\{\{[^{}]*\}\}|\{([^{}]+)\}(?!\})/g, (m, l?: string) => {
  if (l === undefined) return m;
  const v = BY_LABEL.get(l.trim().toLowerCase());
  return v ? `{{${v.key}}}` : m;
});

/** Trozos para la vista previa: las variables con el valor de ejemplo y resaltadas. */
export function previewSegments(display: string): { t: string; hl: boolean }[] {
  const out: { t: string; hl: boolean }[] = [];
  const re = /\{([^{}]+)\}/g;
  let last = 0, m: RegExpExecArray | null;
  while ((m = re.exec(display))) {
    const v = BY_LABEL.get(m[1].trim().toLowerCase());
    if (!v) continue;
    if (m.index > last) out.push({ t: display.slice(last, m.index), hl: false });
    out.push({ t: v.example, hl: true });
    last = re.lastIndex;
  }
  if (last < display.length) out.push({ t: display.slice(last), hl: false });
  return out;
}
