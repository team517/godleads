// Vista SOLO en desarrollo (/_diseno/buscador): el Buscador con resultados de ejemplo, sin iniciar sesión.
import { LeadFinderInner, type FinderResult } from "@/pages/LeadFinder";

const SAMPLE: FinderResult = {
  total: 119329, redacted: 0, cached: false, remaining: { hour: 29, day: 149 },
  leads: [
    ["Laura Martín", "CEO", "Madrid, Spain", "Cabify", "cabify.com", true],
    ["Javier Ortega", "Director Comercial", "Barcelona, Spain", "Glovo", "glovoapp.com", true],
    ["Marta Ruiz", "CEO & Founder", "Valencia, Spain", "Jobandtalent", "jobandtalent.com", false],
    ["Carlos Gómez", "Director General", "Bilbao, Spain", "Iberdrola", "iberdrola.com", true],
    ["Nombre oculto", "CEO", "Sevilla, Spain", "Factorial", "factorialhr.com", false],
    ["Ana Torres", "Directora Comercial", "Madrid, Spain", "Telefónica", "telefonica.com", true],
  ].map(([name, title, location, company, domain, li]) => ({
    name: name as string, title: title as string, location: location as string, company: company as string,
    company_logo: null, company_domain: domain as string, linkedin: null, has_linkedin: li as boolean, hidden: name === "Nombre oculto",
  })),
};

export default function BuscadorDiseno() {
  return <div className="p-6"><LeadFinderInner initialResult={SAMPLE} /></div>;
}
