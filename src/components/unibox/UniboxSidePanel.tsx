// Ficha lateral del Unibox (21-12-2026), la tercera columna del diseño «Unibox · respuestas»:
// logo de la empresa, nombre, cargo · empresa, «Lo que Funny sabe» (sólo datos reales: lo que dice
// la ficha del lead y lo que ha pasado con él), los botones del CRM y la actividad de la conversación.
import { useMemo, type ReactNode } from "react";
import { ExternalLink, Sparkles } from "lucide-react";
import { ContactCard, ContactMark, identityOf, type UniboxContact } from "@/components/unibox/ContactIdentity";
import { SCORE_LEVEL } from "@/lib/lead-score";

export type SideActivity = { color: string; text: string; when: string };

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Frases de «Lo que Funny sabe» a partir de lo que hay de verdad en la ficha. */
export function knowLines(email: string, fromName: string | null | undefined, c: UniboxContact | null | undefined, category: string | null): string[] {
  const id = identityOf(email, fromName, c);
  const out: string[] = [];
  if (category) out.push(`Funny ha leído su respuesta y la marca como «${category}».`);
  if (id.company && !id.personal) {
    const where = [id.industry && `sector ${id.industry.toLowerCase()}`, id.city && `en ${id.city}`].filter(Boolean).join(", ");
    out.push(`${id.title ? `${id.title} en` : "Trabaja en"} ${id.company}${where ? ` (${where})` : ""}.`);
  } else if (id.personal) {
    out.push("Escribe desde un correo personal, no de empresa.");
  }
  if (c) {
    const camps = (c.campaign_names || []).filter(Boolean);
    if (c.sent > 0) out.push(`Le has enviado ${plural(c.sent, "correo", "correos")}${camps.length ? ` (${camps.length === 1 ? `campaña «${camps[0]}»` : plural(camps.length, "campaña", "campañas")})` : ""}.`);
    const replies = Math.max(c.received, c.replied);
    if (replies > 1) out.push(`Te ha respondido ${replies} veces.`);
    if (id.score) out.push(`Puntuación del lead: ${SCORE_LEVEL[id.score.level].label.toLowerCase()}.`);
    if (c.unsubscribed) out.push("Se dio de baja de tus envíos.");
    else if (c.bounced > 0) out.push(`Su correo rebotó ${c.bounced === 1 ? "una vez" : `${c.bounced} veces`}.`);
    if (c.list_name) out.push(`Está en tu lista «${c.list_name}».`);
  }
  if (!out.length) out.push("Todavía no hay más datos de este contacto: no está en tus contactos.");
  return out;
}

export function UniboxSidePanel({ email, fromName, contact, loading, category, activity, crm, className = "" }: {
  email: string;
  fromName?: string | null;
  contact?: UniboxContact | null;
  loading?: boolean;
  category: string | null;
  activity: SideActivity[];
  crm?: ReactNode;
  className?: string;
}) {
  const id = useMemo(() => identityOf(email, fromName, contact), [email, fromName, contact]);
  const lines = useMemo(() => knowLines(email, fromName, contact, category), [email, fromName, contact, category]);
  const role = [id.title, !id.personal ? id.company : ""].filter(Boolean).join(" · ");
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
        {site && !id.personal && (
          <a href={id.website!} target="_blank" rel="noopener noreferrer" className="mt-1 inline-flex max-w-full items-center gap-1 truncate text-[12.5px] font-medium text-primary hover:underline">
            <span className="truncate">{site}</span><ExternalLink className="h-3 w-3 flex-shrink-0" />
          </a>
        )}
      </div>

      <div className="rounded-[14px] bg-[#F7F7FB] px-3.5 py-3 dark:bg-muted/50">
        <div className="flex items-center gap-1.5 text-[13px] font-bold text-[#6A1BFD] dark:text-violet-300">
          <Sparkles className="h-3.5 w-3.5" /> Lo que Funny sabe
        </div>
        {loading && !contact ? (
          <div className="mt-2 h-12 animate-pulse rounded-lg bg-muted" aria-label="Cargando" />
        ) : (
          <div className="mt-1.5 space-y-1 text-[13.5px] leading-[1.55] text-[#3F3F46] dark:text-foreground/85">
            {lines.map((l) => <p key={l}>{l}</p>)}
          </div>
        )}
      </div>

      {crm}

      {activity.length > 0 && (
        <div>
          <div className="mb-2 text-[12px] font-extrabold tracking-[.06em] text-[#8A8A96]">ACTIVIDAD</div>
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
