// Vista de desarrollo (/_diseno/vista/buscar-leads): «Buscar», «Resultados», «Listas» y «Ficha» con
// datos inventados (los del diseño) para compararlas con las capturas sin iniciar sesión.
// ?v=buscar (por defecto) · ?v=resultados · ?v=listas · ?v=ficha · ?v=empresas
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { AppSidebar } from "@/components/layout/AppSidebar";
import { LeadsTopTabs } from "@/components/leads/LeadsChrome";
import { ContactsTable, DEFAULT_COLS, type ContactRow } from "@/components/leads/ContactsTable";
import { ContactDrawer, type DrawerLead } from "@/components/leads/LeadDrawer";
import { LeadFinderInner, type FinderHome, type FinderResult } from "@/pages/LeadFinder";
import { EmpresasView, groupCompanies } from "@/pages/Empresas";
import type { LeadActivity } from "@/lib/lead-score";

const HOME: FinderHome = {
  suggestions: [
    { label: "CEOs de empresas SaaS en España", subtitle: "Basado en tus respuestas positivas", filters: { titles: ["CEO"] }, total: 1200, names: ["a", "b", "c"] },
    { label: "Heads of Sales en startups que están contratando comerciales", subtitle: "Desde tu cliente ideal", filters: { titles: ["Head of Sales"] }, total: 860, names: ["d", "e", "f"] },
    { label: "Directores de marketing en agencias de 11–50 empleados", subtitle: "Desde tu cliente ideal", filters: { titles: ["Marketing Director"] }, total: 2400, names: ["g", "h", "i"] },
  ],
  history: [{ label: "CEO · España", filters: { titles: ["CEO"], locations: [{ country: "Spain" }] }, total: 12480, created_at: new Date(Date.now() - 3 * 3600_000).toISOString() }],
};

const PEOPLE: [string, string, string, string, string, string][] = [
  ["Álvaro Méndez", "CEO & Co-Founder", "Kubbo", "kubbo.io", "Madrid, España", "alvaro"],
  ["Sara Prieto", "Head of Sales", "Lumbra", "lumbra.app", "Barcelona, España", "sara"],
  ["Javier Gil", "CEO", "Tallio", "tallio.co", "Valencia, España", "javier"],
  ["Marta Ruiz", "COO", "Quadrant", "quadrant.es", "Madrid, España", "marta"],
  ["David Sanz", "Founder", "Bitlane", "bitlane.io", "Bilbao, España", "david"],
  ["Clara Pons", "VP Sales", "Ovelo", "ovelo.com", "Barcelona, España", "clara"],
  ["Pablo Navarro", "Founder & CEO", "Ritmo AI", "ritmo.ai", "Sevilla, España", "pablo"],
  ["Marc Ferrer", "Head of Growth", "Nexora", "nexorahq.com", "Girona, España", "marc"],
  ["Lucía Romero", "Directora Comercial", "Cubik", "cubik.es", "Málaga, España", "lucia"],
];

const RESULT: FinderResult = {
  total: 12480, redacted: 0, cached: false, label: "CEOs y Heads of Sales · SaaS · España · 11–200 empleados · contratando comerciales",
  remaining: { hour: 29, day: 149 }, has_more: true,
  leads: PEOPLE.map(([name, title, company, domain, location, slug]) => ({
    name, title, location, company, company_logo: null, company_domain: domain, linkedin: `https://www.linkedin.com/in/${slug}-ejemplo`, has_linkedin: true, hidden: false,
  })),
};

const ROWS: DrawerLead[] = PEOPLE.map(([name, title, company, domain, location, slug], i) => ({
  id: `demo-${i}`, email: `${slug}@${domain}`, status: i === 0 ? "replied" : i < 4 ? "active" : "new",
  verification_status: i % 3 === 2 ? null : "valid",
  custom_fields: { first_name: name.split(" ")[0], last_name: name.split(" ").slice(1).join(" "), title, company, location, linkedin: `linkedin.com/in/${slug}-ejemplo`, industry: "Software · Logística", phone: "+34 600 000 000" },
  lead_lists: { name: "SaaS España" },
}));
const ACT = new Map<string, Omit<LeadActivity, "lead_id">>(ROWS.map((r, i) => [r.id, {
  sent: i < 4 ? 3 : 0, opened: i < 3 ? 2 : 0, replied: i === 0 ? 1 : 0, bounced: 0, failed: 0, campaigns: i < 4 ? 1 : 0, unsubscribed: false,
  last_sent_at: i < 4 ? new Date(Date.now() - 6 * 864e5).toISOString() : null, last_opened_at: null, last_replied_at: i === 0 ? new Date(Date.now() - 2 * 864e5).toISOString() : null, last_bounced_at: null,
  campaign_names: i < 4 ? ["Q1 · SaaS España"] : [],
}]));

export default function BuscarLeadsVista() {
  const [sp] = useSearchParams();
  const v = sp.get("v") || "buscar";
  const [sel, setSel] = useState<Set<string>>(new Set(["demo-0", "demo-1", "demo-3"]));
  const [open, setOpen] = useState<DrawerLead | null>(v === "ficha" ? ROWS[0] : null);
  return (
    <div className="min-h-screen bg-background">
      <AppSidebar isMobile={false} isOpen={false} onClose={() => {}} collapsed={false} onToggleCollapse={() => {}} />
      <div className="ml-[248px]">
        <main className="px-8 py-7 font-sans">
          {v === "empresas" ? <EmpresasView companies={groupCompanies(ROWS as ContactRow[])} total={ROWS.length} loading={false} truncated={false} /> : <>
            {(v === "listas" || v === "ficha") && <LeadsTopTabs active="listas" canFind />}
            {v === "buscar" && <LeadFinderInner embedded demo={{ home: HOME }} header={<LeadsTopTabs active="buscar" canFind />} />}
            {v === "resultados" && <LeadFinderInner embedded demo={{ home: HOME, result: RESULT }} header={<LeadsTopTabs active="buscar" canFind />} />}
            {(v === "listas" || v === "ficha") && (
              <div className="mt-5 overflow-x-auto rounded-[14px] border border-[#E4E4E7] bg-white">
                <ContactsTable rows={ROWS} activity={ACT} selected={sel} visible={DEFAULT_COLS}
                  onToggle={(id, on) => setSel((p) => { const n = new Set(p); if (on) n.add(id); else n.delete(id); return n; })}
                  onToggleAll={() => setSel((p) => (p.size === ROWS.length ? new Set() : new Set(ROWS.map((r) => r.id))))}
                  onOpen={(r) => setOpen(r as DrawerLead)} />
              </div>
            )}
          </>}
        </main>
      </div>
      <ContactDrawer lead={open} activity={open ? ACT.get(open.id) : undefined} onClose={() => setOpen(null)} onAddToCampaign={() => {}} onOpenLead={setOpen} />
    </div>
  );
}
