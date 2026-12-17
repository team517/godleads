// Vista SOLO en desarrollo (/_diseno/buscador): el Lead Finder con datos de ejemplo, sin iniciar sesión.
// ?vista=resultados enseña la tabla; por defecto, la portada.
import { useSearchParams } from "react-router-dom";
import { LeadFinderInner, type FinderHome, type FinderResult } from "@/pages/LeadFinder";

const HOME: FinderHome = {
  suggestions: [
    { label: "Account Manager", subtitle: "Basado en tus búsquedas recientes", filters: { titles: ["Account Manager"] }, total: 1_000_000, names: ["Laura Martín", "Ana Torres", "Javier Ortega"] },
    { label: "Directores de Supply Chain en Equipamiento industrial y logística", subtitle: "Desde tu ICP", filters: { titles: ["Supply Chain Director"] }, total: 6540, names: ["Marta Ruiz", "Carlos Gómez", "Pablo Sanz"] },
    { label: "Procurement Managers en empresas de Aeroespacial y Defensa", subtitle: "Desde tu ICP", filters: { titles: ["Procurement Manager"] }, total: 66, names: ["Diego Prieto", "Lucía Vera", "Hugo Mora"] },
  ],
  history: [{ label: "CEO · España", filters: { titles: ["CEO"], locations: [{ country: "Spain" }] }, total: 119329, created_at: new Date(Date.now() - 3 * 3600_000).toISOString() }],
};
const RESULT: FinderResult = {
  total: 119329, redacted: 0, cached: false, label: "CEO · España", remaining: { hour: 29, day: 149 }, has_more: true,
  leads: [
    ["Laura Martín", "CEO", "Madrid, Spain", "Cabify", "cabify.com", true],
    ["Javier Ortega", "Director Comercial", "Barcelona, Spain", "Glovo", "glovoapp.com", true],
    ["Marta Ruiz", "CEO & Founder", "Valencia, Spain", "Jobandtalent", "jobandtalent.com", false],
    ["Carlos Gómez", "Director General", "Bilbao, Spain", "Iberdrola", "iberdrola.com", true],
    ["Nombre oculto", "CEO", "Sevilla, Spain", "Factorial", "factorialhr.com", false],
    ["Ana Torres", "Directora Comercial", "Madrid, Spain", "Telefónica", "telefonica.com", true],
  ].concat(Array.from({ length: 44 }, (_, i) => [`Contacto ${i + 7}`, i % 2 ? "CEO" : "Director General", "Madrid, Spain", `Empresa ${i + 7}`, "", i % 3 === 0])).map(([name, title, location, company, domain, li]) => ({
    name: name as string, title: title as string, location: location as string, company: company as string,
    company_logo: null, company_domain: (domain as string) || null, linkedin: null, has_linkedin: li as boolean, hidden: name === "Nombre oculto",
  })),
};

export default function BuscadorDiseno() {
  const [sp] = useSearchParams();
  return <div className="p-6"><LeadFinderInner embedded demo={{ home: HOME, result: sp.get("vista") === "resultados" ? RESULT : undefined }} /></div>;
}
