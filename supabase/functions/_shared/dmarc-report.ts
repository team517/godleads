// Informes DMARC (27-11-2026).
//
// Google, Microsoft, GoDaddy, Zoho… mandan cada día un "DMARC Aggregate Report" a la dirección
// del registro `rua` de cada dominio. No los escribe nadie y no son respuestas: entraban en el
// Unibox, y como vienen de google.com / microsoft.com la sincronización los ataba a leads de esas
// empresas (63 "respuestas" de un lead de google.com) y hasta abría "fuera de oficina" falsos.
// Ahora no entran: se anotan en el registro de entrada como "informe_dmarc" y nada más.
//
// Asuntos reales:
//   Google    "Report domain: acme.com Submitter: google.com Report-ID: 1234"
//   Microsoft "Report Domain: acme.com Submitter: protection.outlook.com Report-ID: <…>"
//             "[Preview] Report Domain: acme.com Submitter: enterprise.protection.outlook.com …"
//   Zoho / GoDaddy / Rackspace: mismo formato, desde direcciones con "dmarc".
// Una RESPUESTA de una persona ("Re: … Dmarc Advisor") o un rebote nunca cuentan como informe.

const REPORT_SUBJECT = /report[\s-]*domain\s*:.*submitter\s*:/i;
const REPLY_OR_FORWARD = /^\s*(re|rv|fw|fwd|aw|sv|tr)\s*:/i;
const SYSTEM_SENDER = /^(mailer-daemon|postmaster)@/i;

export function isDmarcReport(fromEmail: string | null | undefined, subject: string | null | undefined): boolean {
  const from = String(fromEmail || "").trim().toLowerCase();
  const subj = String(subject || "").trim();
  if (!subj || REPLY_OR_FORWARD.test(subj)) return false;
  // Este asunto sólo lo llevan los informes, aunque alguno (metlife.com) salga de mailer-daemon@.
  // Los rebotes de verdad ya se han apartado antes y nunca lo traen.
  if (REPORT_SUBJECT.test(subj)) return true;
  if (SYSTEM_SENDER.test(from)) return false;
  const local = from.split("@")[0] || "";
  return local.includes("dmarc") && /\b(report|informe)\b/i.test(subj);
}
