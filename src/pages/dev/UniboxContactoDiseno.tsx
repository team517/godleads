// Vista SOLO en desarrollo (/_diseno/unibox-contacto): la ficha del contacto de la Unibox con datos
// de ejemplo, para verla sin iniciar sesión.
import { ContactCard, ContactMark, companyLabel, type UniboxContact } from "@/components/unibox/ContactIdentity";

const ROWS: { from_name: string; from_email: string; subject: string; contact: UniboxContact | null }[] = [
  {
    from_name: "Julia Park", from_email: "julia.park@google.com", subject: "Re: Propuesta para vuestro equipo",
    contact: {
      email: "julia.park@google.com", lead_id: "l1", custom_fields: { first_name: "Julia", company_name: "Google", website: "google.com", industry: "Tecnología", city: "Madrid", title: "Head of Search Quality" },
      verification_status: "valid", lead_status: "replied", list_name: "Tecnología España",
      sent: 3, replied: 1, bounced: 0, failed: 0, campaigns: 2, received: 2, unsubscribed: false,
      first_sent_at: "2026-11-20T10:00:00Z", last_sent_at: "2026-12-10T10:00:00Z", last_replied_at: "2026-12-11T10:00:00Z", last_bounced_at: null,
      campaign_names: ["Empresas sector Logística", "Tech Q4"],
    },
  },
  { from_name: "Marcus O'Neill", from_email: "marcus@airbnb.com", subject: "Re: Reunión", contact: { email: "marcus@airbnb.com", lead_id: null, custom_fields: null, verification_status: null, lead_status: null, list_name: null, sent: 2, replied: 0, bounced: 1, failed: 0, campaigns: 1, received: 1, unsubscribed: false, first_sent_at: "2026-12-01T10:00:00Z", last_sent_at: "2026-12-04T10:00:00Z", last_replied_at: null, last_bounced_at: "2026-12-04T10:00:00Z", campaign_names: ["Tech Q4"] } },
  { from_name: "María López", from_email: "maria.lopez@gmail.com", subject: "Consulta", contact: null },
  { from_name: "", from_email: "pepe@ferreteria-sol.es", subject: "Presupuesto", contact: null },
];

export default function UniboxContactoDiseno() {
  return (
    <div className="mx-auto max-w-3xl space-y-6 p-8">
      <h1 className="font-display text-xl font-semibold">Unibox · contacto (solo desarrollo)</h1>
      <div className="rounded-xl border border-border/60 bg-card">
        {ROWS.map((m) => (
          <div key={m.from_email} className="flex items-center gap-3 border-b border-border/30 px-4 py-3.5 last:border-0">
            <ContactMark email={m.from_email} fromName={m.from_name} contact={m.contact} size={36} />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <span className="truncate text-[15px] font-semibold text-foreground">{m.from_name || m.from_email.split("@")[0]}</span>
                {(() => { const co = companyLabel(m.from_email, m.contact); return co ? <span className="truncate text-[12.5px] text-muted-foreground">· {co}</span> : null; })()}
              </div>
              <p className="truncate text-[13px] text-muted-foreground">{m.subject}</p>
            </div>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-3">
        {ROWS.map((m) => (
          <ContactCard key={m.from_email} email={m.from_email} fromName={m.from_name} contact={m.contact}>
            <button type="button" className="inline-flex items-center gap-2 rounded-lg border border-border/60 bg-card py-1 pl-1 pr-2.5 hover:bg-muted/60">
              <ContactMark email={m.from_email} fromName={m.from_name} contact={m.contact} size={26} />
              <span className="text-[13px] font-medium">{m.from_name || m.from_email.split("@")[0]}</span>
              {(() => { const co = companyLabel(m.from_email, m.contact); return co ? <span className="text-[12.5px] text-muted-foreground">· {co}</span> : null; })()}
            </button>
          </ContactCard>
        ))}
      </div>
    </div>
  );
}
