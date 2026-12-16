// Quién nos escribe en la Unibox (16-12-2026): logo de la empresa en la lista y, al abrir el
// mensaje, la ficha del contacto como en Contactos: empresa, web, cargo, lista, puntuación y lo
// que ha pasado con él (envíos, respuestas, rebotes, campañas). Los datos vienen del RPC
// unibox_contacts por correo, así que funcionan aunque el lead ya no exista.
import { useMemo } from "react";
import { Link } from "react-router-dom";
import { BadgeCheck, Building2, ExternalLink, Globe, Mail, MapPin, Megaphone, Reply, Send, Users } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { CompanyLogo, ContactAvatar } from "@/components/leads/CompanyLogo";
import { LeadScoreCell } from "@/components/leads/LeadScoreCell";
import { companyOf, contactName, domainOf, isFreemail, prettyDomain, scoreLead, titleOf, type LeadScore } from "@/lib/lead-score";

export type UniboxContact = {
  email: string;
  lead_id: string | null;
  custom_fields: Record<string, unknown> | null;
  verification_status: string | null;
  lead_status: string | null;
  list_name: string | null;
  sent: number;
  replied: number;
  bounced: number;
  failed: number;
  campaigns: number;
  received: number;
  unsubscribed: boolean;
  first_sent_at: string | null;
  last_sent_at: string | null;
  last_replied_at: string | null;
  last_bounced_at: string | null;
  campaign_names: string[] | null;
};

export type ContactIdentity = {
  name: string;
  company: string;
  domain: string | null;
  personal: boolean;
  title: string;
  city: string;
  industry: string;
  website: string | null;
  score: LeadScore | null;
};

function field(f: Record<string, unknown> | null | undefined, keys: string[]): string {
  if (!f) return "";
  const lower = new Map(Object.entries(f).map(([k, v]) => [k.trim().toLowerCase(), v]));
  for (const k of keys) { const v = lower.get(k); if (typeof v === "string" && v.trim()) return v.trim(); }
  return "";
}

/** Une lo que dice el mensaje (nombre del remitente) con lo que sabemos del lead. */
export function identityOf(email: string | null | undefined, fromName: string | null | undefined, c: UniboxContact | null | undefined): ContactIdentity {
  const mail = (email || "").trim().toLowerCase();
  const lead = { email: mail, custom_fields: c?.custom_fields ?? null, verification_status: c?.verification_status ?? null, status: c?.lead_status ?? null };
  const { name: company, domain, personal } = companyOf(lead);
  const fromCsv = c?.custom_fields ? contactName(lead) : "";
  const name = (fromName || "").trim() || (fromCsv && fromCsv !== mail ? fromCsv : "") || contactName({ email: mail });
  let website = field(c?.custom_fields, ["website", "web", "url", "sitio web", "organization_primary_domain", "domain"]);
  if (website && !/^https?:\/\//i.test(website)) website = `https://${website}`;
  if (!website && domain && !personal) website = `https://${domain}`;
  const score = c ? scoreLead(lead, { ...c, opened: 0, last_opened_at: null }) : null;
  return {
    name, company, domain, personal,
    title: titleOf(lead),
    city: field(c?.custom_fields, ["city", "ciudad", "location", "localidad"]),
    industry: field(c?.custom_fields, ["industry", "sector", "industria"]),
    website: website || null, score,
  };
}

/** Avatar de la lista: logo de la empresa; si es correo personal, iniciales. */
export function ContactMark({ email, fromName, contact, size = 36 }: { email: string | null | undefined; fromName?: string | null; contact?: UniboxContact | null; size?: number }) {
  const id = useMemo(() => identityOf(email, fromName, contact), [email, fromName, contact]);
  if (id.personal || !id.domain) return <ContactAvatar name={id.name} size={size} />;
  return <CompanyLogo name={id.company || id.name} domain={id.domain} size={size} />;
}

function when(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "" : d.toLocaleDateString("es-ES", { day: "numeric", month: "short", year: d.getFullYear() !== new Date().getFullYear() ? "numeric" : undefined });
}

function Stat({ icon, value, label }: { icon: React.ReactNode; value: number; label: string }) {
  return (
    <div className="rounded-lg border border-border/60 bg-muted/30 px-2.5 py-2">
      <div className="flex items-center gap-1.5 text-muted-foreground">{icon}<span className="text-[11px] font-medium">{label}</span></div>
      <div className="mt-0.5 font-display text-[17px] font-semibold tracking-[-0.02em] text-foreground">{value}</div>
    </div>
  );
}

/**
 * Ficha del contacto: se pulsa en el nombre del remitente (cabecera del mensaje) y se abre
 * con todo lo que sabemos. `loading` mientras el RPC no ha contestado.
 */
export function ContactCard({ email, fromName, contact, loading, children }: { email: string; fromName?: string | null; contact?: UniboxContact | null; loading?: boolean; children: React.ReactNode }) {
  const id = useMemo(() => identityOf(email, fromName, contact), [email, fromName, contact]);
  const mail = email.trim().toLowerCase();
  const known = !!contact?.lead_id;
  const touched = !!contact && (contact.sent > 0 || contact.received > 0);
  const camps = (contact?.campaign_names || []).filter(Boolean);
  const verified = contact?.verification_status === "valid";
  return (
    <Popover>
      <PopoverTrigger asChild>{children}</PopoverTrigger>
      <PopoverContent align="start" className="w-[340px] p-0" onOpenAutoFocus={(e) => e.preventDefault()}>
        <div className="flex items-start gap-3 border-b border-border/60 px-4 py-3.5">
          {id.personal || !id.domain ? <ContactAvatar name={id.name} size={44} /> : <CompanyLogo name={id.company || id.name} domain={id.domain} size={44} />}
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5">
              <span className="truncate font-display text-[15px] font-semibold tracking-[-0.02em] text-foreground">{id.name}</span>
              {verified && <BadgeCheck className="h-4 w-4 flex-shrink-0 fill-primary text-primary-foreground" aria-label="Correo verificado" />}
            </div>
            {id.title && <p className="truncate text-[12.5px] text-muted-foreground">{id.title}</p>}
            <p className="mt-0.5 flex items-center gap-1 truncate text-[12.5px] text-muted-foreground"><Mail className="h-3 w-3 flex-shrink-0" />{mail}</p>
          </div>
        </div>

        <div className="space-y-1.5 px-4 py-3 text-[13px]">
          <div className="flex items-center gap-2">
            <Building2 className="h-3.5 w-3.5 flex-shrink-0 text-muted-foreground" />
            <span className="truncate font-medium text-foreground">{id.company || (id.personal ? "Correo personal" : "—")}</span>
            {id.industry && <span className="truncate text-muted-foreground">· {id.industry}</span>}
          </div>
          {id.domain && !id.personal && (
            <a href={id.website || `https://${id.domain}`} target="_blank" rel="noopener noreferrer" className="flex items-center gap-2 text-primary hover:underline">
              <Globe className="h-3.5 w-3.5 flex-shrink-0 text-muted-foreground" />
              <span className="truncate">{id.website ? id.website.replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, "") : prettyDomain(id.domain)}</span>
              <ExternalLink className="h-3 w-3 flex-shrink-0" />
            </a>
          )}
          {id.city && <div className="flex items-center gap-2 text-muted-foreground"><MapPin className="h-3.5 w-3.5 flex-shrink-0" /><span className="truncate">{id.city}</span></div>}
          {contact?.list_name && <div className="flex items-center gap-2 text-muted-foreground"><Users className="h-3.5 w-3.5 flex-shrink-0" /><span className="truncate">Lista: {contact.list_name}</span></div>}
        </div>

        <div className="border-t border-border/60 px-4 py-3">
          {loading && !contact ? (
            <div className="h-8 animate-pulse rounded-md bg-muted" aria-label="Cargando ficha" />
          ) : !known && !touched ? (
            <p className="text-[12.5px] text-muted-foreground">No está en tus contactos ni le hemos escrito desde aquí.</p>
          ) : (
            <>
              <div className="mb-2.5 flex items-center justify-between">
                <span className="text-[12px] font-medium text-muted-foreground">Puntuación</span>
                <LeadScoreCell score={id.score} campaigns={camps} />
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <Stat icon={<Send className="h-3 w-3" />} value={contact!.sent} label="Enviados" />
                <Stat icon={<Reply className="h-3 w-3" />} value={Math.max(contact!.received, contact!.replied)} label="Respuestas" />
                <Stat icon={<Megaphone className="h-3 w-3" />} value={Math.max(contact!.campaigns, camps.length)} label="Campañas" />
              </div>
              {(contact!.bounced > 0 || contact!.unsubscribed) && (
                <p className="mt-2 text-[12px] font-medium text-destructive">{contact!.unsubscribed ? "Se dio de baja" : `Rebotó ${contact!.bounced > 1 ? `${contact!.bounced} veces` : "una vez"}`}</p>
              )}
              {camps.length > 0 && <p className="mt-2 truncate text-[12px] text-muted-foreground" title={camps.join(", ")}>En campaña: {camps.join(", ")}</p>}
              {contact!.first_sent_at && (
                <p className="mt-1 text-[12px] text-muted-foreground">
                  Primer correo {when(contact!.first_sent_at)}{contact!.last_sent_at && contact!.last_sent_at !== contact!.first_sent_at ? ` · último ${when(contact!.last_sent_at)}` : ""}
                </p>
              )}
            </>
          )}
        </div>

        {known && (
          <div className="border-t border-border/60 px-4 py-2.5">
            <Link to={`/leads/contactos?q=${encodeURIComponent(mail)}`} className="inline-flex items-center gap-1.5 text-[12.5px] font-medium text-primary hover:underline">
              <Users className="h-3.5 w-3.5" /> Ver en Contactos
            </Link>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

/** Texto corto de la empresa para la lista («Acme» o nada si es correo personal). */
export function companyLabel(email: string | null | undefined, contact?: UniboxContact | null): string {
  const d = domainOf(email);
  if (!d || isFreemail(d)) return "";
  return identityOf(email, null, contact).company;
}
