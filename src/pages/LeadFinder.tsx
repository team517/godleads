// Buscador de contactos (16-12-2026): filtros tipo Apollo sobre la búsqueda de Instantly. Solo
// buscar y ver: sin correos, sin exportar y sin copiar la tabla; el servidor limita las búsquedas.
import { useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
import { Briefcase, Building2, ChevronDown, Globe2, Layers, Linkedin, Loader2, MapPin, Search, SlidersHorizontal, Tags, Users, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useProfile } from "@/contexts/ProfileContext";
import { useSubscription } from "@/contexts/SubscriptionContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card } from "@/components/ui/card";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { CompanyLogo, ContactAvatar } from "@/components/leads/CompanyLogo";
import { DEPARTMENTS, INDUSTRIES, LEVELS, SIZES, type FinderFilters, type FinderLead, type FinderLocation } from "../../supabase/functions/_shared/lead-finder";

const INDUSTRY_ES: Record<string, string> = {
  "Agriculture & Mining": "Agricultura y minería", "Business Services": "Servicios a empresas", "Computers & Electronics": "Informática y electrónica",
  "Consumer Services": "Servicios al consumidor", Education: "Educación", "Energy & Utilities": "Energía y suministros", "Financial Services": "Servicios financieros",
  Government: "Administración pública", "Healthcare, Pharmaceuticals, & Biotech": "Salud, farmacia y biotecnología", Manufacturing: "Industria y fabricación",
  "Media & Entertainment": "Medios y entretenimiento", "Non-Profit": "Sin ánimo de lucro", Other: "Otros", "Real Estate & Construction": "Inmobiliaria y construcción",
  Retail: "Comercio minorista", "Software & Internet": "Software e internet", Telecommunications: "Telecomunicaciones", "Transportation & Storage": "Transporte y logística",
  "Travel, Recreation, and Leisure": "Viajes, ocio y turismo", "Wholesale & Distribution": "Mayoristas y distribución",
};
const DEPT_ES: Record<string, string> = {
  Engineering: "Ingeniería", "Finance & Administration": "Finanzas y administración", "Human Resources": "Recursos humanos", "IT & IS": "Informática (IT)",
  Marketing: "Marketing", Operations: "Operaciones", Sales: "Ventas", Support: "Soporte", Other: "Otros",
};
const LEVEL_ES: Record<string, string> = {
  "C-Level": "Dirección general (C-Level)", "VP-Level": "Vicepresidencia", "Director-Level": "Director", "Manager-Level": "Mánager", Owner: "Propietario",
  Partner: "Socio", Senior: "Senior", Staff: "Empleado", "Entry level": "Júnior",
};
const SIZE_ES: Record<string, string> = {
  "0 - 25": "1 a 25", "25 - 100": "25 a 100", "100 - 250": "100 a 250", "250 - 1000": "250 a 1.000", "1K - 10K": "1.000 a 10.000",
  "10K - 50K": "10.000 a 50.000", "50K - 100K": "50.000 a 100.000", "> 100K": "Más de 100.000",
};
const COUNTRIES: [string, string][] = [
  ["España", "Spain"], ["Portugal", "Portugal"], ["Francia", "France"], ["Italia", "Italy"], ["Alemania", "Germany"], ["Reino Unido", "United Kingdom"],
  ["Irlanda", "Ireland"], ["Países Bajos", "Netherlands"], ["Bélgica", "Belgium"], ["Suiza", "Switzerland"], ["Austria", "Austria"], ["Suecia", "Sweden"],
  ["Polonia", "Poland"], ["Estados Unidos", "United States"], ["Canadá", "Canada"], ["México", "Mexico"], ["Colombia", "Colombia"], ["Argentina", "Argentina"],
  ["Chile", "Chile"], ["Perú", "Peru"], ["Brasil", "Brazil"],
];
const COUNTRY_ES = Object.fromEntries(COUNTRIES.map(([es, en]) => [en, es]));

export type FinderResult = { total: number; redacted: number; leads: FinderLead[]; cached: boolean; remaining: { hour: number; day: number } };

const nf = new Intl.NumberFormat("es-ES");
const fmtTotal = (n: number) => (n >= 1_000_000 ? "Más de 1.000.000" : nf.format(n));

function Section({ icon, title, children }: { icon: ReactNode; title: string; children: ReactNode }) {
  return (
    <div className="space-y-2 border-b border-border/60 px-4 py-4 last:border-0">
      <div className="flex items-center gap-2 text-[13px] font-semibold text-foreground">{icon}{title}</div>
      {children}
    </div>
  );
}

function Chips({ items, onRemove, label }: { items: string[]; onRemove: (v: string) => void; label?: (v: string) => string }) {
  if (!items.length) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {items.map((v) => (
        <span key={v} className="inline-flex max-w-full items-center gap-1 rounded-full bg-primary/10 py-0.5 pl-2.5 pr-1 text-[12.5px] font-medium text-primary">
          <span className="truncate">{label ? label(v) : v}</span>
          <button type="button" onClick={() => onRemove(v)} className="rounded-full p-0.5 hover:bg-primary/15" aria-label={`Quitar ${label ? label(v) : v}`}><X className="h-3 w-3" /></button>
        </span>
      ))}
    </div>
  );
}

/** Caja de texto que añade una etiqueta al pulsar Intro o coma. */
function TagInput({ values, onChange, placeholder }: { values: string[]; onChange: (v: string[]) => void; placeholder: string }) {
  const [text, setText] = useState("");
  const add = () => {
    const parts = text.split(",").map((s) => s.trim()).filter(Boolean);
    if (!parts.length) return;
    onChange(Array.from(new Set([...values, ...parts])).slice(0, 10));
    setText("");
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter" || e.key === ",") { e.preventDefault(); add(); }
    else if (e.key === "Backspace" && !text && values.length) onChange(values.slice(0, -1));
  };
  return (
    <div className="space-y-2">
      <Input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} onBlur={add} placeholder={placeholder} className="h-9 text-[13px]" />
      <Chips items={values} onRemove={(v) => onChange(values.filter((x) => x !== v))} />
    </div>
  );
}

function MultiPick({ options, values, onChange, label, placeholder }: { options: readonly string[]; values: string[]; onChange: (v: string[]) => void; label: (v: string) => string; placeholder: string }) {
  return (
    <div className="space-y-2">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" className="h-9 w-full justify-between rounded-md px-3 text-[13px] font-normal text-muted-foreground">
            {values.length ? `${values.length} seleccionado${values.length > 1 ? "s" : ""}` : placeholder}
            <ChevronDown className="h-4 w-4 opacity-60" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="max-h-72 w-[260px] overflow-y-auto">
          {options.map((o) => (
            <DropdownMenuCheckboxItem key={o} checked={values.includes(o)} onSelect={(e) => e.preventDefault()}
              onCheckedChange={(c) => onChange(c ? [...values, o] : values.filter((x) => x !== o))}>
              {label(o)}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
      <Chips items={values} onRemove={(v) => onChange(values.filter((x) => x !== v))} label={label} />
    </div>
  );
}

export default function LeadFinder() {
  const { profile } = useProfile();
  const { isAdmin } = useSubscription();
  if (!isAdmin && !profile.lead_finder_enabled) {
    return (
      <Card className="mx-auto mt-10 max-w-md rounded-2xl border-border/60 p-8 text-center shadow-rest">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary"><Search className="h-7 w-7" /></span>
        <h1 className="mt-4 font-display text-xl font-semibold tracking-[-0.02em]">Buscador no disponible</h1>
        <p className="mt-1.5 text-sm text-muted-foreground">El buscador de contactos no está activado en tu cuenta. Pídeselo a tu gestor.</p>
      </Card>
    );
  }
  return <LeadFinderInner />;
}

export function LeadFinderInner({ initialResult }: { initialResult?: FinderResult } = {}) {
  const [titles, setTitles] = useState<string[]>(initialResult ? ["CEO", "Director comercial"] : []);
  const [countries, setCountries] = useState<string[]>(initialResult ? ["Spain"] : []);
  const [cities, setCities] = useState<string[]>([]);
  const [industries, setIndustries] = useState<string[]>([]);
  const [levels, setLevels] = useState<string[]>([]);
  const [departments, setDepartments] = useState<string[]>([]);
  const [sizes, setSizes] = useState<string[]>([]);
  const [companies, setCompanies] = useState<string[]>([]);
  const [keywords, setKeywords] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<FinderResult | null>(initialResult ?? null);
  const [error, setError] = useState<string | null>(null);

  const filters = useMemo<FinderFilters>(() => {
    // Una ciudad va con el país si solo hay uno elegido («Madrid» + España); si no, sola.
    const country = countries.length === 1 ? countries[0] : undefined;
    const locs: FinderLocation[] = [
      ...cities.map((c) => (country ? { city: c, country } : { city: c })),
      ...(cities.length && country ? [] : countries.map((c) => ({ country: c }))),
    ];
    const f: FinderFilters = {};
    if (titles.length) f.titles = titles;
    if (locs.length) f.locations = locs;
    if (industries.length) f.industries = industries;
    if (levels.length) f.levels = levels;
    if (departments.length) f.departments = departments;
    if (sizes.length) f.sizes = sizes;
    if (companies.length) f.companies = companies;
    if (keywords.trim()) f.keywords = keywords.trim();
    return f;
  }, [titles, countries, cities, industries, levels, departments, sizes, companies, keywords]);
  const nFilters = Object.keys(filters).length;

  const search = async () => {
    if (!nFilters) { toast.error("Pon al menos un filtro"); return; }
    setBusy(true); setError(null);
    try {
      const { data, error: err } = await supabase.functions.invoke("lead-finder", { body: { action: "search", filters } });
      const payload = (data || {}) as Partial<FinderResult> & { error?: string };
      if (err || payload.error) {
        let msg = payload.error || "";
        if (!msg && err && "context" in err) { try { msg = (await (err as { context: Response }).context.json())?.error || ""; } catch { /* sin cuerpo */ } }
        throw new Error(msg || "No se pudo buscar");
      }
      setResult(payload as FinderResult);
    } catch (e) {
      setError((e as Error).message);
    } finally { setBusy(false); }
  };

  const clear = () => {
    setTitles([]); setCountries([]); setCities([]); setIndustries([]); setLevels([]); setDepartments([]); setSizes([]); setCompanies([]); setKeywords("");
    setResult(null); setError(null);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-4">
          <span className="flex h-16 w-16 flex-shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary" aria-hidden><Search className="h-8 w-8" strokeWidth={1.8} /></span>
          <div>
            <h1 className="font-display text-2xl font-semibold tracking-[-0.03em] sm:text-[28px]">Buscador</h1>
            <p className="text-[15px] text-muted-foreground">Encuentra contactos por cargo, sector, ubicación y empresa.</p>
          </div>
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[300px_minmax(0,1fr)]">
        <Card className="h-fit overflow-hidden rounded-2xl border-border/60 shadow-rest lg:sticky lg:top-4">
          <div className="flex items-center justify-between border-b border-border/60 px-4 py-3">
            <span className="flex items-center gap-2 text-sm font-semibold"><SlidersHorizontal className="h-4 w-4 text-primary" /> Filtros{nFilters ? <span className="rounded-full bg-primary px-1.5 text-[11px] font-bold text-primary-foreground">{nFilters}</span> : null}</span>
            {nFilters > 0 && <button type="button" onClick={clear} className="text-[12.5px] font-medium text-muted-foreground hover:text-foreground">Limpiar</button>}
          </div>
          <Section icon={<Briefcase className="h-4 w-4 text-muted-foreground" />} title="Cargo">
            <TagInput values={titles} onChange={setTitles} placeholder="CEO, Director comercial…" />
          </Section>
          <Section icon={<Layers className="h-4 w-4 text-muted-foreground" />} title="Nivel">
            <MultiPick options={LEVELS} values={levels} onChange={setLevels} label={(v) => LEVEL_ES[v] || v} placeholder="Cualquier nivel" />
          </Section>
          <Section icon={<Users className="h-4 w-4 text-muted-foreground" />} title="Departamento">
            <MultiPick options={DEPARTMENTS} values={departments} onChange={setDepartments} label={(v) => DEPT_ES[v] || v} placeholder="Cualquier departamento" />
          </Section>
          <Section icon={<Globe2 className="h-4 w-4 text-muted-foreground" />} title="País">
            <MultiPick options={COUNTRIES.map(([, en]) => en)} values={countries} onChange={setCountries} label={(v) => COUNTRY_ES[v] || v} placeholder="Cualquier país" />
          </Section>
          <Section icon={<MapPin className="h-4 w-4 text-muted-foreground" />} title="Ciudad">
            <TagInput values={cities} onChange={setCities} placeholder="Madrid, Barcelona…" />
          </Section>
          <Section icon={<Tags className="h-4 w-4 text-muted-foreground" />} title="Sector">
            <MultiPick options={INDUSTRIES} values={industries} onChange={setIndustries} label={(v) => INDUSTRY_ES[v] || v} placeholder="Cualquier sector" />
          </Section>
          <Section icon={<Building2 className="h-4 w-4 text-muted-foreground" />} title="Tamaño de empresa">
            <MultiPick options={SIZES} values={sizes} onChange={setSizes} label={(v) => `${SIZE_ES[v] || v} empleados`} placeholder="Cualquier tamaño" />
          </Section>
          <Section icon={<Building2 className="h-4 w-4 text-muted-foreground" />} title="Empresa">
            <TagInput values={companies} onChange={setCompanies} placeholder="Nombre de la empresa" />
          </Section>
          <Section icon={<Search className="h-4 w-4 text-muted-foreground" />} title="Palabras clave">
            <Input value={keywords} onChange={(e) => setKeywords(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") search(); }} placeholder="logística, SaaS, maquinaria…" className="h-9 text-[13px]" maxLength={100} />
          </Section>
          <div className="border-t border-border/60 p-4">
            <Button className="h-11 w-full gap-2 rounded-xl text-[15px] font-semibold shadow-md shadow-primary/25" onClick={search} disabled={busy || !nFilters}>
              {busy ? <Loader2 className="h-[18px] w-[18px] animate-spin" /> : <Search className="h-[18px] w-[18px]" />} Buscar
            </Button>
          </div>
        </Card>

        <div className="min-w-0 space-y-4">
          {result && (
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex items-center gap-4 rounded-2xl border border-border/60 bg-card px-5 py-4 shadow-rest">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary"><Users className="h-5 w-5" /></span>
                <div>
                  <div className="font-display text-2xl font-semibold tracking-[-0.03em]">{fmtTotal(result.total)}</div>
                  <div className="text-[13px] text-muted-foreground">contactos encontrados</div>
                </div>
              </div>
              <div className="flex items-center gap-4 rounded-2xl border border-border/60 bg-card px-5 py-4 shadow-rest">
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary"><Search className="h-5 w-5" /></span>
                <div>
                  <div className="font-display text-2xl font-semibold tracking-[-0.03em]">{result.remaining.day}</div>
                  <div className="text-[13px] text-muted-foreground">búsquedas que te quedan hoy</div>
                </div>
              </div>
            </div>
          )}

          <Card className="overflow-hidden rounded-2xl border-border/60 shadow-rest">
            {error ? (
              <div className="px-6 py-16 text-center">
                <p className="font-medium text-destructive">{error}</p>
              </div>
            ) : busy && !result ? (
              <div className="flex items-center justify-center gap-2 py-24 text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" /> Buscando…</div>
            ) : !result ? (
              <div className="px-6 py-20 text-center">
                <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary"><Search className="h-7 w-7" /></span>
                <h2 className="mt-4 font-display text-lg font-semibold tracking-[-0.02em]">Busca tus próximos clientes</h2>
                <p className="mx-auto mt-1 max-w-sm text-sm text-muted-foreground">Elige uno o varios filtros a la izquierda y pulsa Buscar para ver los contactos que encajan.</p>
              </div>
            ) : result.leads.length === 0 ? (
              <div className="px-6 py-16 text-center text-muted-foreground">No hay contactos con esos filtros. Prueba a quitar alguno.</div>
            ) : (
              <div className={`relative overflow-x-auto ${busy ? "opacity-60" : ""}`}
                // Sin copiar ni menú contextual sobre la tabla: es para mirar, no para llevarse la lista.
                onCopy={(e) => e.preventDefault()} onCut={(e) => e.preventDefault()} onContextMenu={(e) => e.preventDefault()} onDragStart={(e) => e.preventDefault()}>
                <table className="w-full select-none text-[14px]" aria-label="Contactos encontrados">
                  <thead>
                    <tr className="h-11 border-b border-border/70 bg-muted/40 text-left">
                      <th className="px-4 font-semibold text-primary">Contacto</th>
                      <th className="px-4 font-semibold text-primary">Cargo</th>
                      <th className="px-4 font-semibold text-primary">Empresa</th>
                      <th className="px-4 font-semibold text-primary">Ubicación</th>
                    </tr>
                  </thead>
                  <tbody>
                    {result.leads.map((l, i) => (
                      <tr key={`${l.name}-${l.company}-${i}`} className="h-[52px] border-b border-border/50 last:border-0 hover:bg-muted/30">
                        <td className="px-4">
                          <div className="flex min-w-0 items-center gap-2.5">
                            {l.hidden ? (
                              <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-muted text-[12px] font-semibold text-muted-foreground" aria-hidden>?</span>
                            ) : <ContactAvatar name={l.name} size={28} />}
                            <span className={`truncate font-medium ${l.hidden ? "italic text-muted-foreground" : "text-foreground"}`}>{l.name}</span>
                            {l.linkedin ? (
                              <a href={l.linkedin} target="_blank" rel="noopener noreferrer" className="flex-shrink-0 text-[#0A66C2] hover:opacity-80" aria-label={`LinkedIn de ${l.name}`}><Linkedin className="h-4 w-4" /></a>
                            ) : l.has_linkedin ? (
                              <Linkedin className="h-4 w-4 flex-shrink-0 text-[#0A66C2]/60" aria-label="Tiene LinkedIn" />
                            ) : null}
                          </div>
                        </td>
                        <td className="max-w-[260px] truncate px-4 text-muted-foreground">{l.title || "—"}</td>
                        <td className="px-4">
                          <div className="flex min-w-0 items-center gap-2.5">
                            <CompanyLogo name={l.company || "?"} domain={l.company_domain} size={24} />
                            <span className="truncate text-foreground/90">{l.company || "—"}</span>
                          </div>
                        </td>
                        <td className="max-w-[220px] truncate px-4 text-muted-foreground">{l.location || "—"}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="border-t border-border/60 px-4 py-3 text-[12.5px] text-muted-foreground">
                  Vista previa con los {result.leads.length} primeros contactos{result.total > result.leads.length ? ` de ${fmtTotal(result.total)}` : ""}. Afina los filtros para ver otros.
                </p>
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
