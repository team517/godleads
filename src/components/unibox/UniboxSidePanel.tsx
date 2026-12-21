// Ficha lateral del Unibox (21-12-2026), la tercera columna del diseño «Unibox · respuestas»:
// logo de la empresa, nombre, cargo · empresa, «Lo que Funny sabe», los botones del CRM y la
// actividad de la conversación.
//
// «Lo que Funny sabe» sólo enseña lo que sirve para vender, sacado de la ficha del lead (las
// columnas del CSV que subió el cliente; los exports de Apollo traen descripción de la empresa,
// nivel del cargo, empleados, facturación y LinkedIn): a qué se dedica la empresa, si es quien
// decide la compra y su tamaño. Si la ficha no tiene nada de eso, la caja no sale.
import { useMemo, useState, type ReactNode } from "react";
import { ExternalLink, Linkedin, Phone, Sparkles } from "lucide-react";
import { ContactCard, ContactMark, identityOf, type UniboxContact } from "@/components/unibox/ContactIdentity";
import type { ReplySignature } from "@/lib/reply-signature";

export type SideActivity = { color: string; text: string; when: string };

export type FunnyKnows = {
  /** A qué se dedica la empresa, tal cual viene en la ficha. */
  description: string | null;
  /** Es quien firma (fundador, CEO, dueño, socio, gerente…). */
  decider: boolean;
  /** Datos cortos: nivel del cargo, empleados, facturación, sector, ciudad. */
  facts: string[];
  linkedin: string | null;
  /** Teléfono de la firma de su respuesta. */
  phone: string | null;
  /** Cargo: el de la ficha o, si no hay, el de su firma. */
  title: string;
  warnings: string[];
};

const DESC_KEYS = ["company_short_description", "short_description", "short description", "organization_short_description",
  "company_description", "company description", "description", "descripción", "descripcion", "descripción de la empresa",
  "seo_description", "seo description", "organization_seo_description", "company_seo_description"];
const EMPLOYEE_KEYS = ["# employees", "employees", "estimated_num_employees", "organization_estimated_num_employees",
  "num_employees", "number of employees", "company_size", "company size", "empleados", "nº empleados", "n.º empleados", "tamaño"];
const REVENUE_KEYS = ["annual revenue", "annual_revenue", "organization_annual_revenue", "revenue", "facturación", "facturacion"];
const SENIORITY_KEYS = ["seniority", "nivel", "seniority_level"];
const LINKEDIN_KEYS = ["person linkedin url", "person_linkedin_url", "linkedin_url", "linkedin url", "linkedin", "perfil linkedin"];

const SENIORITY: Record<string, string> = {
  c_suite: "Alta dirección", "c suite": "Alta dirección", vp: "Vicepresidencia", director: "Dirección", head: "Responsable de área",
  manager: "Mando intermedio", senior: "Perfil senior", entry: "Perfil junior", intern: "En prácticas",
};
const DECIDER_SENIORITY = new Set(["owner", "founder", "c_suite", "c suite", "partner"]);
const DECIDER_TITLE = /\b(ceo|coo|cfo|cmo|cto|founder|co-?founder|fundador(a)?|cofundador(a)?|owner|propietari[oa]|dueñ[oa]|soci[oa]|managing director|director(a)? general|gerente|presidente|presidenta|president)\b/i;

/** «Company Short Description», «company_short_description» y «company short description» son la misma columna. */
const norm = (k: string) => k.trim().toLowerCase().replace(/[\s_]+/g, " ");

function field(f: Record<string, unknown> | null | undefined, keys: string[]): string {
  if (!f) return "";
  const lower = new Map(Object.entries(f).map(([k, v]) => [norm(k), v]));
  for (const k of keys) {
    const v = lower.get(norm(k));
    if ((typeof v === "string" && v.trim()) || (typeof v === "number" && v > 0)) return String(v).trim();
  }
  return "";
}

const num = (v: string): number | null => {
  const n = Number(v.replace(/[$€\s,]/g, ""));
  return Number.isFinite(n) && n > 0 ? n : null;
};
const grouped = (n: number, d = 0) => new Intl.NumberFormat("es-ES", { maximumFractionDigits: d, useGrouping: "always" } as unknown as Intl.NumberFormatOptions).format(n);
/** 5000000 → «5 M $», 14000000000 → «14.000 M $», 750000 → «750 mil $». */
const money = (n: number) => n >= 1e6 ? `${grouped(n / 1e6, n < 1e7 ? 1 : 0)} M $` : n >= 1e3 ? `${grouped(n / 1e3)} mil $` : `${grouped(n)} $`;

/** «Lo que Funny sabe»: sólo lo que hay de verdad en la ficha del lead y ayuda a cerrar la venta. */
export function funnyKnows(email: string, fromName: string | null | undefined, c: UniboxContact | null | undefined, sig?: ReplySignature | null): FunnyKnows {
  const id = identityOf(email, fromName, c);
  const title = id.title || sig?.title || "";
  const f = c?.custom_fields;
  const description = id.personal ? null : field(f, DESC_KEYS).replace(/\s+/g, " ") || null;
  const seniority = field(f, SENIORITY_KEYS).toLowerCase();
  const decider = DECIDER_SENIORITY.has(seniority) || DECIDER_TITLE.test(title);
  const facts: string[] = [];
  if (!decider && !title && SENIORITY[seniority]) facts.push(SENIORITY[seniority]);
  if (!id.personal) {
    const emp = field(f, EMPLOYEE_KEYS);
    if (emp) { const n = num(emp); facts.push(`${n ? grouped(n) : emp} empleados`); }
    const rev = field(f, REVENUE_KEYS);
    if (rev) { const n = num(rev); facts.push(`Factura ${n ? `~${money(n)}` : rev}`); }
    if (id.industry) facts.push(id.industry.charAt(0).toUpperCase() + id.industry.slice(1));
  }
  if (id.city) facts.push(id.city);
  let linkedin = field(f, LINKEDIN_KEYS) || sig?.linkedin || null;
  if (linkedin && !/^https?:\/\//i.test(linkedin)) linkedin = /linkedin\.com/i.test(linkedin) ? `https://${linkedin}` : null;
  const warnings: string[] = [];
  if (c?.unsubscribed) warnings.push("Se dio de baja de tus envíos.");
  else if (c && c.bounced > 0) warnings.push(`Su correo rebotó ${c.bounced === 1 ? "una vez" : `${c.bounced} veces`}.`);
  return { description, decider, facts, linkedin, phone: sig?.phone || null, title, warnings };
}

export function UniboxSidePanel({ email, fromName, contact, loading, activity, crm, signature, className = "" }: {
  email: string;
  fromName?: string | null;
  contact?: UniboxContact | null;
  loading?: boolean;
  /** Ya sale como etiqueta en la conversación; se acepta por compatibilidad. */
  category?: string | null;
  activity: SideActivity[];
  crm?: ReactNode;
  /** Lo que se lee de la firma de sus respuestas (teléfono, LinkedIn, cargo). */
  signature?: ReplySignature | null;
  className?: string;
}) {
  const id = useMemo(() => identityOf(email, fromName, contact), [email, fromName, contact]);
  const knows = useMemo(() => funnyKnows(email, fromName, contact, signature), [email, fromName, contact, signature]);
  const [more, setMore] = useState(false);
  const longDesc = (knows.description?.length ?? 0) > 220;
  const hasKnows = !!(knows.description || knows.decider || knows.facts.length || knows.phone || knows.warnings.length);
  const role = [knows.title, !id.personal ? id.company : ""].filter(Boolean).join(" · ");
  const site = id.website ? id.website.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "") : null;
  return (
    <aside className={`min-h-0 flex-col gap-3.5 overflow-y-auto p-4 ${className}`} aria-label="Ficha del contacto">
      <div className="text-center">
        <ContactCard email={email} fromName={fromName} contact={contact} loading={loading}>
          <button type="button" className="mx-auto block rounded-full transition hover:opacity-90" title="Ver la ficha del contacto">
            <ContactMark email={email} fromName={fromName} contact={contact} size={64} />
          </button>
        </ContactCard>
        <b className="mt-2 block truncate text-[16px] font-bold tracking-[-0.01em] text-foreground">{id.name}</b>
        {role && <span className="block text-[13px] leading-snug text-[#71717A] dark:text-muted-foreground">{role}</span>}
        <span className="mt-0.5 block truncate text-[12px] text-[#A1A1AA] dark:text-muted-foreground/80" title={email}>{email}</span>
        {((site && !id.personal) || knows.linkedin) && (
          <div className="mt-1 flex flex-wrap items-center justify-center gap-x-3 gap-y-1">
            {site && !id.personal && (
              <a href={id.website!} target="_blank" rel="noopener noreferrer" className="inline-flex max-w-full items-center gap-1 truncate text-[12.5px] font-medium text-primary hover:underline">
                <span className="truncate">{site}</span><ExternalLink className="h-3 w-3 flex-shrink-0" />
              </a>
            )}
            {knows.linkedin && (
              <a href={knows.linkedin} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-[12.5px] font-medium text-[#0A66C2] hover:underline dark:text-sky-400">
                <Linkedin className="h-3 w-3" /> LinkedIn
              </a>
            )}
          </div>
        )}
      </div>

      {loading && !contact ? (
        <div className="rounded-[14px] bg-[#F7F7FB] px-3.5 py-3 dark:bg-muted/50">
          <div className="flex items-center gap-1.5 text-[13px] font-bold text-[#6A1BFD] dark:text-violet-300">
            <Sparkles className="h-3.5 w-3.5" /> Lo que Funny sabe
          </div>
          <div className="mt-2 h-12 animate-pulse rounded-lg bg-muted" aria-label="Cargando" />
        </div>
      ) : hasKnows && (
        <div className="rounded-[14px] bg-[#F7F7FB] px-3.5 py-3 dark:bg-muted/50">
          <div className="flex items-center gap-1.5 text-[13px] font-bold text-[#6A1BFD] dark:text-violet-300">
            <Sparkles className="h-3.5 w-3.5" /> Lo que Funny sabe
          </div>
          {knows.description && (
            <div className="mt-1.5">
              <p className={`text-[13.5px] leading-[1.55] text-[#3F3F46] dark:text-foreground/85 ${longDesc && !more ? "line-clamp-4" : ""}`}>{knows.description}</p>
              {longDesc && (
                <button type="button" onClick={() => setMore((v) => !v)} className="mt-0.5 text-[12.5px] font-semibold text-[#6A1BFD] hover:underline dark:text-violet-300">
                  {more ? "Ver menos" : "Ver más"}
                </button>
              )}
            </div>
          )}
          {knows.phone && (
            <a href={`tel:${knows.phone.replace(/[^\d+]/g, "")}`} className="mt-2 flex items-center gap-2 rounded-xl border border-[#E6E6EF] bg-white px-2.5 py-2 text-[13.5px] font-semibold text-[#18181B] transition hover:border-[#6A1BFD]/40 dark:border-border dark:bg-background dark:text-foreground" title="Sacado de la firma de su correo">
              <Phone className="h-4 w-4 flex-shrink-0 text-[#16A34A]" />
              <span className="min-w-0">
                <span className="block whitespace-nowrap">{knows.phone}</span>
                <span className="block text-[11px] font-medium text-[#A1A1AA] dark:text-muted-foreground">Llámale · de su firma</span>
              </span>
            </a>
          )}
          {(knows.decider || knows.facts.length > 0) && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {knows.decider && (
                <span className="rounded-full bg-[#DCFCE7] px-2.5 py-0.5 text-[12px] font-semibold text-[#15803D] dark:bg-emerald-500/15 dark:text-emerald-300">Decide la compra</span>
              )}
              {knows.facts.map((t) => (
                <span key={t} className="rounded-full border border-[#E6E6EF] bg-white px-2.5 py-0.5 text-[12px] font-medium text-[#3F3F46] dark:border-border dark:bg-background dark:text-foreground/85">{t}</span>
              ))}
            </div>
          )}
          {knows.warnings.map((w) => (
            <p key={w} className="mt-2 text-[12.5px] font-medium text-[#DC2626] dark:text-red-400">{w}</p>
          ))}
        </div>
      )}

      {crm}

      {activity.length > 0 && (
        <div>
          <div className="mb-2 text-[12px] font-extrabold tracking-[.06em] text-[#8A8A96] dark:text-muted-foreground">ACTIVIDAD</div>
          {activity.map((a, i) => (
            <div key={i} className="flex gap-2 py-1 text-[13px] text-[#3F3F46] dark:text-foreground/85">
              <span className="mt-[5px] h-2 w-2 flex-shrink-0 rounded-full" style={{ background: a.color }} />
              <span className="min-w-0 flex-1">{a.text}</span>
              <span className="flex-shrink-0 whitespace-nowrap text-[#A1A1AA] dark:text-muted-foreground">{a.when}</span>
            </div>
          ))}
        </div>
      )}
    </aside>
  );
}
