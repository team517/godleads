// Lead Finder (16/17-12-2026; diseño «Buscar» y «Resultados» del 18-12-2026): búsqueda de Instantly.
// Portada «¿A quién quieres vender?» con la caja de IA (la frase se convierte en filtros), filtros en
// el «+», sugerencias para empezar y resultados por páginas con la ficha de cada persona.
// Sin correos, sin exportar y sin copiar. Guardar (19-12-2026): se marcan leads y se quedan (con su
// LinkedIn) en una carpeta por 1 Funny Coin cada uno, para usarlos en campañas de LinkedIn.
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import {
  ArrowLeft, ArrowRight, BarChart3, Briefcase, Building2, ChevronLeft, ChevronRight, History, Info, Layers, LayoutGrid,
  Loader2, MapPin, Plus, Search, Users, UsersRound, X, type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useProfile } from "@/contexts/ProfileContext";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { CompanyLogo, ContactAvatar } from "@/components/leads/CompanyLogo";
import { DetailGrid, LeadSheet, LinkedinButton, SheetSection } from "@/components/leads/LeadDrawer";
import { shortLinkedin } from "@/components/leads/lead-fields";
import {
  BUSINESS_ES, BUSINESS_TYPES, COUNTRIES, COUNTRY_ES, DEPARTMENTS, DEPT_ES, INDUSTRIES, INDUSTRY_ES, LEVELS, LEVEL_ES, PAGE_SIZE, SIZES, SIZE_ES,
  pageCount, pageToBatch, type FinderFilters, type FinderLead, type FinderLocation,
} from "../../supabase/functions/_shared/lead-finder";
import { SaveLeadsDialog, SavedLeadsSheet } from "@/components/leads/FinderSave";
import { notifyCoinsChanged } from "@/lib/coins";
import "@/components/leads/leads-diseno.css";

/** Respuesta del servidor a una búsqueda (una tanda de hasta 50 contactos). */
export type FinderResult = {
  total: number; redacted: number; leads: FinderLead[]; cached: boolean; label?: string; batch?: number; has_more?: boolean;
  remaining: { hour: number; day: number } | null;
};
export type FinderHome = {
  suggestions: { label: string; subtitle: string; filters: FinderFilters; total: number | null; names: string[] }[];
  history: { label: string; filters: FinderFilters; total: number; created_at: string }[];
};
type Mode = "people" | "companies";
/** Búsqueda abierta: tandas cargadas y página que se ve. */
type Session = { filters: FinderFilters; mode: Mode; total: number; label: string; remaining: { hour: number; day: number } | null; batches: FinderLead[][]; hasMore: boolean; page: number };

const nf = new Intl.NumberFormat("es-ES");
const fmtTotal = (n: number) => (n >= 1_000_000 ? "Más de 1.000.000" : nf.format(n));
/** 1.000.000 → «1M», 6.540 → «6.5K», 66 → «66» (como en la portada). */
export function compact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n >= 10_000_000 ? 0 : 1).replace(/\.0$/, "")}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n >= 10_000 ? 0 : 1).replace(/\.0$/, "")}K`;
  return String(n);
}
/** «Obtener 1,2K leads» como en el diseño (coma decimal). */
const compactEs = (n: number) => compact(n).replace(".", ",");
function ago(iso: string): string {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (m < 60) return m <= 1 ? "ahora" : `hace ${m} min`;
  const h = Math.round(m / 60);
  if (h < 24) return `hace ${h} h`;
  const d = Math.round(h / 24);
  return d === 1 ? "ayer" : `hace ${d} días`;
}

async function callFinder<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("lead-finder", { body });
  const payload = (data || {}) as T & { error?: string };
  if (error || payload.error) {
    let msg = payload.error || "";
    if (!msg && error && "context" in error) { try { msg = (await (error as { context: Response }).context.json())?.error || ""; } catch { /* sin cuerpo */ } }
    throw new Error(msg || "No se pudo completar la búsqueda");
  }
  return payload;
}

// ── Controles de filtro (dentro del «+») ────────────────────────────────────

/* Tres círculos con las iniciales de personas reales del resultado (s.names). Antes del 18-12 se
   ponían fotos de stock del diseño, y sobre resultados reales parecían personas de la búsqueda. */
const NAME_TONES = [["var(--dk-b-eef0ff)", "var(--dk-f-1d33fd)"], ["var(--dk-b-f3e8ff)", "var(--dk-f-6a1bfd)"], ["var(--dk-b-e7f6ee)", "var(--dk-f-0c7a4b)"], ["var(--dk-b-fff4e5)", "var(--dk-f-b45309)"], ["var(--dk-b-fdecef)", "var(--dk-f-be123c)"]];
function iniciales(n: string): string {
  const p = n.trim().split(/\s+/).filter(Boolean);
  return ((p[0]?.[0] || "") + (p.length > 1 ? p[p.length - 1][0] : "")).toUpperCase() || "·";
}
function NameStack({ names }: { names: string[] }) {
  const list = (names || []).filter((n) => n && n.trim()).slice(0, 3);
  const show = list.length ? list : ["", "", ""];
  return (
    <div className="flex flex-shrink-0" aria-hidden>
      {show.map((n, i) => {
        let h = 0;
        for (let k = 0; k < n.length; k++) h = (h * 31 + n.charCodeAt(k)) >>> 0;
        const [bg, fg] = NAME_TONES[(n ? h : i) % NAME_TONES.length];
        return (
          <span key={i} className="flex items-center justify-center rounded-full text-[13px] font-bold"
            style={{ width: 40, height: 40, background: bg, color: fg, border: "2px solid var(--dk-l-f4f4f5)", marginLeft: i ? -12 : 0 }}>
            {n ? iniciales(n) : ""}
          </span>
        );
      })}
    </div>
  );
}

function Chips({ items, onRemove, label }: { items: string[]; onRemove: (v: string) => void; label?: (v: string) => string }) {
  if (!items.length) return null;
  return (
    <div className="flex flex-wrap gap-1.5">
      {items.map((v) => (
        <span key={v} className="inline-flex max-w-full items-center gap-1 rounded-full bg-[#EEF0FF] dark:bg-[#1D234E] py-0.5 pl-2.5 pr-1 text-[12.5px] font-medium text-[#1D33FD] dark:text-[#7B87F7]">
          <span className="truncate">{label ? label(v) : v}</span>
          <button type="button" onClick={() => onRemove(v)} className="rounded-full p-0.5 hover:bg-[#1D33FD]/10 dark:hover:bg-[rgba(29,51,253,0.15)]" aria-label={`Quitar ${label ? label(v) : v}`}><X className="h-3 w-3" /></button>
        </span>
      ))}
    </div>
  );
}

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
      <input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} onBlur={add} placeholder={placeholder}
        className="h-10 w-full rounded-[10px] border border-[#E4E4E7] dark:border-[#323C52] bg-white dark:bg-[#161B2A] px-3 text-[14px] outline-none placeholder:text-[#A1A1AA] dark:placeholder:text-[#7786A8] focus:border-[#1D33FD]/50 dark:focus:border-[rgba(92,107,245,0.5)]" />
      <Chips items={values} onRemove={(v) => onChange(values.filter((x) => x !== v))} />
    </div>
  );
}

/** Opciones como píldoras que se encienden (azul) y se apagan. */
function PillPick({ options, values, onChange, label }: { options: readonly string[]; values: string[]; onChange: (v: string[]) => void; label: (v: string) => string }) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => {
        const on = values.includes(o);
        return (
          <button key={o} type="button" aria-pressed={on} onClick={() => onChange(on ? values.filter((x) => x !== o) : [...values, o])}
            className={`rounded-full border px-2.5 py-1 text-[13px] transition-colors ${on ? "border-[#1D33FD] dark:border-[#5C6BF5] bg-[#EEF0FF] dark:bg-[#1D234E] font-medium text-[#1D33FD] dark:text-[#7B87F7]" : "border-[#E4E4E7] dark:border-[#323C52] bg-white dark:bg-[#161B2A] text-[#3F3F46] dark:text-[#C9CFDD] hover:border-[#D4D4D8] dark:hover:border-[#323C52]"}`}>
            {label(o)}
          </button>
        );
      })}
    </div>
  );
}

function FilterRow({ icon: Icon, label, count, open, onToggle, children }: { icon: LucideIcon; label: string; count: number; open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <div className="border-b border-[#ECECEE] dark:border-[#323C52] last:border-0">
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-[#FAFAFA] dark:hover:bg-[#111625]">
        <Icon className="h-[17px] w-[17px] flex-shrink-0 text-[#52525B] dark:text-[#B9C0D2]" strokeWidth={1.9} />
        <span className="flex-1 text-[14.5px] font-medium text-[#18181B] dark:text-[#EFF1F5]">{label}</span>
        {count > 0 && <span className="rounded-md bg-[#1D33FD] px-1.5 text-[11.5px] font-bold leading-[18px] text-white">{count}</span>}
        <ChevronRight className={`h-4 w-4 text-[#A1A1AA] dark:text-[#7786A8] transition-transform ${open ? "rotate-90" : ""}`} strokeWidth={2} />
      </button>
      {open && <div className="space-y-2 px-4 pb-4">{children}</div>}
    </div>
  );
}

// ── Resultados ──────────────────────────────────────────────────────────────

/** Tabla del diseño. Sin copiar ni menú contextual: es para mirar, no para llevarse la lista. */
function LeadsTable({ leads, mode, dim, onOpen, base = 0, picked, onPick }: {
  leads: FinderLead[]; mode: Mode; dim?: boolean; onOpen: (l: FinderLead) => void;
  /** Posición del primer lead en la búsqueda (tanda × 50 + desplazamiento), para marcarlos. */
  base?: number; picked?: Set<number>; onPick?: (idx: number[], on: boolean) => void;
}) {
  const canPick = (l: FinderLead) => !l.hidden && l.has_linkedin;
  const pickable = leads.map((l, i) => (canPick(l) ? base + i : -1)).filter((x) => x >= 0);
  const allOn = !!picked && pickable.length > 0 && pickable.every((x) => picked.has(x));
  const company = (l: FinderLead) => (
    <span className="flex min-w-0 items-center gap-2.5">
      <CompanyLogo name={l.company || "?"} domain={l.company_domain} size={22} />
      <span className="truncate">{l.company || "—"}</span>
    </span>
  );
  const person = (l: FinderLead) => (
    <button type="button" onClick={() => onOpen(l)} className="flex min-w-0 max-w-full items-center gap-2.5 text-left hover:text-[#1D33FD] dark:hover:text-[#7B87F7]">
      {l.hidden
        ? <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-[#F4F4F5] dark:bg-[#232939] text-[12px] font-semibold text-[#71717A] dark:text-[#9FA9C2]" aria-hidden>?</span>
        : <ContactAvatar name={l.name} size={28} />}
      <span className={`truncate ${l.hidden ? "italic text-[#71717A] dark:text-[#9FA9C2]" : ""}`}>{l.name}</span>
    </button>
  );
  const linkedin = (l: FinderLead) => l.linkedin
    ? <a href={l.linkedin} target="_blank" rel="noopener noreferrer" className="text-[#3F3F46] dark:text-[#C9CFDD] underline decoration-[#A1A1AA] dark:decoration-[#7786A8] underline-offset-2 hover:text-[#1D33FD] dark:hover:text-[#7B87F7]">{shortLinkedin(l.linkedin)}</a>
    : l.has_linkedin ? <span className="text-[#71717A] dark:text-[#9FA9C2]">Perfil disponible</span> : <span className="text-[#A1A1AA] dark:text-[#7786A8]">—</span>;
  const cols = mode === "companies" ? ["Empresa", "Contacto", "Cargo", "Ubicación", "LinkedIn"] : ["Nombre", "Cargo", "Empresa", "Ubicación", "LinkedIn"];
  const box = (on: boolean, disabled: boolean, label: string, flip: () => void) => (
    <input type="checkbox" checked={on} disabled={disabled} onChange={flip} aria-label={label}
      className="h-4 w-4 cursor-pointer rounded accent-[#1D33FD] disabled:cursor-not-allowed disabled:opacity-30" />
  );
  return (
    <div className={`overflow-x-auto rounded-[14px] border border-[#E4E4E7] dark:border-[#323C52] bg-white dark:bg-[#161B2A] transition-opacity ${dim ? "opacity-50" : ""}`}
      onCopy={(e) => e.preventDefault()} onCut={(e) => e.preventDefault()} onContextMenu={(e) => e.preventDefault()} onDragStart={(e) => e.preventDefault()}>
      <table className="lds-table min-w-[960px] select-none" aria-label="Contactos encontrados">
        <thead><tr>{onPick && <th className="w-[44px]">{box(allOn, !pickable.length, "Marcar toda la página", () => onPick(pickable, !allOn))}</th>}{cols.map((c) => <th key={c}>{c}</th>)}</tr></thead>
        <tbody>
          {leads.map((l, i) => (
            <tr key={`${l.name}-${l.company}-${i}`} className="cursor-pointer" onClick={(e) => { if (!(e.target as HTMLElement).closest("a,button,input")) onOpen(l); }}>
              {onPick && <td className="w-[44px]">{box(!!picked?.has(base + i), !canPick(l), `Marcar a ${l.name}`, () => onPick([base + i], !picked?.has(base + i)))}</td>}
              {mode === "companies" ? (
                <>
                  <td className="max-w-[260px] font-medium">{company(l)}</td>
                  <td className="max-w-[240px]">{person(l)}</td>
                </>
              ) : <td className="max-w-[260px]">{person(l)}</td>}
              <td className="max-w-[260px] truncate">{l.title || <span className="text-[#A1A1AA] dark:text-[#7786A8]">—</span>}</td>
              {mode === "people" && <td className="max-w-[240px]">{company(l)}</td>}
              <td className="max-w-[220px] truncate text-[#3F3F46] dark:text-[#C9CFDD]">{l.location || <span className="text-[#A1A1AA] dark:text-[#7786A8]">—</span>}</td>
              <td className="max-w-[240px] truncate">{linkedin(l)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function GhostTable() {
  return (
    <div className="overflow-hidden rounded-[14px] border border-[#E4E4E7] dark:border-[#323C52] bg-white dark:bg-[#161B2A]" aria-hidden>
      <div className="h-[46px] border-b border-[#ECECEE] dark:border-[#323C52] bg-[#FAFAFA] dark:bg-[#111625]" />
      {Array.from({ length: 9 }, (_, i) => (
        <div key={i} className="lds-ghost flex h-[53px] items-center gap-4 border-b border-[#F1F1F3] dark:border-[#323C52] px-[18px] last:border-0" style={{ animationDelay: `${i * 60}ms` }}>
          <span className="block h-7 w-7 rounded-full bg-[#EFEFF1] dark:bg-[#232939]" />
          <span className="block h-2.5 w-40 rounded-full bg-[#E4E4E7] dark:bg-[#2D3549]" />
          <span className="block h-2.5 w-52 rounded-full bg-[#EFEFF1] dark:bg-[#232939]" />
          <span className="block h-2.5 w-32 rounded-full bg-[#EFEFF1] dark:bg-[#232939]" />
        </div>
      ))}
    </div>
  );
}

// ── Pantalla ────────────────────────────────────────────────────────────────

type SectionId = "title" | "level" | "dept" | "location" | "industry" | "business" | "size" | "keywords";

function sessionFrom(r: FinderResult, filters: FinderFilters, mode: Mode): Session {
  return { filters, mode, total: r.total, label: r.label || "", remaining: r.remaining, batches: [r.leads], hasMore: !!r.has_more, page: 1 };
}

/**
 * El buscador. `embedded`: dentro de Leads. `header`: la barra de pestañas, que solo se ve en la
 * portada (en «Resultados» manda el «← Volver», como en el diseño). `demo`: datos de ejemplo (vista
 * de desarrollo) sin llamar al servidor.
 */
export function LeadFinderInner({ embedded = false, demo, header }: { embedded?: boolean; demo?: { home?: FinderHome; result?: FinderResult }; header?: ReactNode } = {}) {
  const { profile } = useProfile();
  // Desde Funny IA («Buscar estos leads») se llega con la búsqueda ya escrita.
  const location = useLocation();
  const [mode, setMode] = useState<Mode>("people");
  const [titles, setTitles] = useState<string[]>([]);
  const [countries, setCountries] = useState<string[]>([]);
  const [cities, setCities] = useState<string[]>([]);
  const [industries, setIndustries] = useState<string[]>([]);
  const [levels, setLevels] = useState<string[]>([]);
  const [departments, setDepartments] = useState<string[]>([]);
  const [sizes, setSizes] = useState<string[]>([]);
  const [companies, setCompanies] = useState<string[]>([]);
  const [businessTypes, setBusinessTypes] = useState<string[]>([]);
  const [keywords, setKeywords] = useState("");
  const [open, setOpen] = useState<Set<SectionId>>(new Set());
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [paging, setPaging] = useState(false);
  const [session, setSession] = useState<Session | null>(demo?.result ? sessionFrom(demo.result, { titles: ["CEO"] }, "people") : null);
  const [error, setError] = useState<string | null>(null);
  const [home, setHome] = useState<FinderHome | null>(demo?.home ?? null);
  const [homeBusy, setHomeBusy] = useState(false);
  const [homeFailed, setHomeFailed] = useState(false);
  const [aiText, setAiText] = useState(() => {
    const q = (location.state as { buscarIa?: unknown } | null)?.buscarIa;
    return typeof q === "string" ? q.slice(0, 300) : "";
  });
  const [aiBusy, setAiBusy] = useState(false);
  const [person, setPerson] = useState<FinderLead | null>(null);
  const navigate = useNavigate();
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [saveOpen, setSaveOpen] = useState(false);
  const [savedOpen, setSavedOpen] = useState(false);
  const [personTab, setPersonTab] = useState("resumen");
  const homeReq = useRef(0);
  const searchReq = useRef(0);
  const topRef = useRef<HTMLDivElement>(null);
  const aiRef = useRef<HTMLTextAreaElement>(null);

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
    if (businessTypes.length) f.businessTypes = businessTypes;
    if (keywords.trim()) f.keywords = keywords.trim();
    return f;
  }, [titles, countries, cities, industries, levels, departments, sizes, companies, businessTypes, keywords]);
  const nFilters = Object.keys(filters).length;

  const applyFilters = (f: FinderFilters) => {
    setTitles(f.titles || []);
    setCountries(Array.from(new Set((f.locations || []).map((l) => l.country).filter((x): x is string => !!x))));
    setCities(Array.from(new Set((f.locations || []).map((l) => l.city).filter((x): x is string => !!x))));
    setIndustries(f.industries || []); setLevels(f.levels || []); setDepartments(f.departments || []); setSizes(f.sizes || []);
    setCompanies(f.companies || []); setBusinessTypes(f.businessTypes || []); setKeywords(f.keywords || "");
  };

  const loadHome = useCallback(async (m: Mode) => {
    if (demo) return;
    const req = ++homeReq.current;
    setHomeBusy(true); setHomeFailed(false);
    try {
      const data = await callFinder<FinderHome>({ action: "home", mode: m });
      if (req === homeReq.current) setHome(data);
    } catch { if (req === homeReq.current) setHomeFailed(true); /* sin portada: quedan la IA y los filtros */ }
    finally { if (req === homeReq.current) setHomeBusy(false); }
  }, [demo]);
  useEffect(() => { loadHome(mode); }, [loadHome, mode]);

  const scrollTop = () => topRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });

  const runSearch = async (f: FinderFilters, m: Mode = mode) => {
    if (!Object.keys(f).length) { toast.error("Pon al menos un filtro"); return; }
    setFiltersOpen(false);
    if (demo) return;
    const req = ++searchReq.current;
    setBusy(true); setError(null);
    try {
      const r = await callFinder<FinderResult>({ action: "search", batch: 0, filters: m === "companies" ? { ...f, onePerCompany: true } : f });
      if (req === searchReq.current) { setSession(sessionFrom(r, f, m)); setPicked(new Set()); scrollTop(); }
    } catch (e) { if (req === searchReq.current) setError((e as Error).message); }
    finally { if (req === searchReq.current) setBusy(false); }
  };

  const pages = session ? pageCount(session.total, session.batches.map((b) => b?.length || 0), session.hasMore) : 1;

  const goPage = async (p: number) => {
    if (!session || p < 1 || p > pages || paging) return;
    const { batch } = pageToBatch(p);
    if (session.batches[batch]) { setSession({ ...session, page: p }); scrollTop(); return; }
    if (demo) return;
    setPaging(true);
    try {
      const f = session.mode === "companies" ? { ...session.filters, onePerCompany: true } : session.filters;
      const r = await callFinder<FinderResult>({ action: "search", batch, filters: f });
      setSession((s) => {
        if (!s) return s;
        const batches = s.batches.slice();
        batches[batch] = r.leads;
        return { ...s, batches, hasMore: !!r.has_more, page: r.leads.length ? p : s.page };
      });
      if (!r.leads.length) toast("No hay más contactos con estos filtros");
      scrollTop();
    } catch (e) { toast.error((e as Error).message); }
    finally { setPaging(false); }
  };

  const fromCard = (f: FinderFilters) => { applyFilters(f); runSearch(f); };

  const aiSearch = async () => {
    const q = aiText.trim();
    if (q.length < 3) {
      if (nFilters) { void runSearch(filters); return; }
      toast.error("Describe a quién quieres vender"); aiRef.current?.focus(); return;
    }
    if (demo) return;
    setAiBusy(true); setError(null);
    try {
      const { filters: f, label, relaxed } = await callFinder<{ filters: FinderFilters; label: string; relaxed?: boolean }>({ action: "ai", query: q });
      applyFilters(f);
      setOpen(new Set());
      toast.success(relaxed ? `No había nadie con todo eso; he ampliado un poco: ${label}` : `Filtros aplicados: ${label}`);
      await runSearch(f);
    } catch (e) { toast.error((e as Error).message); }
    finally { setAiBusy(false); }
  };

  const clear = () => { applyFilters({}); setError(null); };
  const backHome = () => { searchReq.current++; setSession(null); setError(null); setBusy(false); setPicked(new Set()); };

  const onPick = (idx: number[], on: boolean) => setPicked((prev) => {
    const n = new Set(prev);
    for (const i of idx) { if (on) n.add(i); else n.delete(i); }
    return n;
  });

  /** Guarda lo marcado (una llamada por tanda de 50) y enseña el LinkedIn de lo guardado. */
  const saveLeads = async (dest: { list_id?: string; list_name?: string }) => {
    if (!session || !picked.size) return;
    const byBatch = new Map<number, { i: number; name: string; company: string }[]>();
    for (const abs of [...picked].sort((a, b) => a - b)) {
      const b = Math.floor(abs / 50), i = abs % 50;
      const l = session.batches[b]?.[i];
      if (!l) continue;
      byBatch.set(b, [...(byBatch.get(b) || []), { i, name: l.name, company: l.company }]);
    }
    const f = session.mode === "companies" ? { ...session.filters, onePerCompany: true } : session.filters;
    let saved = 0, charged = 0, already = 0, skipped = 0, listId = dest.list_id, listName = dest.list_name;
    const reveal = new Map<number, string>();
    try {
      for (const [batch, picks] of byBatch) {
        const r = await callFinder<{ list: { id: string; name: string }; saved: number; already: number; skipped: number; charged: number; items: { i: number; linkedin: string }[] }>(
          { action: "save", filters: f, batch, picks, ...(listId ? { list_id: listId } : { list_name: listName }) });
        listId = r.list.id; listName = r.list.name;
        saved += r.saved; charged += r.charged; already += r.already; skipped += r.skipped;
        for (const it of r.items || []) reveal.set(batch * 50 + it.i, it.linkedin);
      }
    } catch (e) {
      const msg = (e as Error).message;
      if (saved) toast.success(`${nf.format(saved)} guardados antes del error`);
      toast.error(msg, /coins/i.test(msg) ? { action: { label: "Comprar coins", onClick: () => navigate("/creditos") } } : undefined);
      notifyCoinsChanged();
      return;
    }
    setSession((s) => s && ({ ...s, batches: s.batches.map((b, bi) => b?.map((l, i) => (reveal.has(bi * 50 + i) ? { ...l, linkedin: reveal.get(bi * 50 + i)! } : l))) }));
    setPicked(new Set());
    setSaveOpen(false);
    notifyCoinsChanged();
    const extra = [charged ? `${nf.format(charged)} coins` : "sin coste", already ? `${nf.format(already)} ya los tenías` : "", skipped ? `${nf.format(skipped)} no disponibles` : ""].filter(Boolean).join(" · ");
    toast.success(`${nf.format(saved || already)} leads en «${listName}»`, { description: extra, action: { label: "Ver guardados", onClick: () => setSavedOpen(true) } });
  };
  const switchMode = (m: Mode) => {
    if (m === mode) return;
    setMode(m);
    setPicked(new Set());
    if (session) runSearch(session.filters, m);
  };
  const toggle = (id: SectionId) => setOpen((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const openFilters = (id?: SectionId) => { if (id) setOpen(new Set([id])); setFiltersOpen(true); };

  const SECTIONS: { id: SectionId; icon: LucideIcon; label: string; count: number; body: ReactNode }[] = [
    { id: "title", icon: Briefcase, label: "Cargo", count: titles.length, body: <TagInput values={titles} onChange={setTitles} placeholder="CEO, Director comercial…" /> },
    { id: "industry", icon: LayoutGrid, label: "Sector", count: industries.length, body: <PillPick options={INDUSTRIES} values={industries} onChange={setIndustries} label={(v) => INDUSTRY_ES[v] || v} /> },
    { id: "location", icon: MapPin, label: "Ubicación", count: countries.length + cities.length, body: (
      <>
        <PillPick options={COUNTRIES.map(([, en]) => en)} values={countries} onChange={setCountries} label={(v) => COUNTRY_ES[v] || v} />
        <TagInput values={cities} onChange={setCities} placeholder="Ciudad: Madrid, Barcelona…" />
      </>
    ) },
    { id: "size", icon: Users, label: "Tamaño de empresa", count: sizes.length, body: <PillPick options={SIZES} values={sizes} onChange={setSizes} label={(v) => `${SIZE_ES[v] || v} empleados`} /> },
    { id: "level", icon: BarChart3, label: "Nivel de gestión", count: levels.length, body: <PillPick options={LEVELS} values={levels} onChange={setLevels} label={(v) => LEVEL_ES[v] || v} /> },
    { id: "dept", icon: Layers, label: "Departamento", count: departments.length, body: <PillPick options={DEPARTMENTS} values={departments} onChange={setDepartments} label={(v) => DEPT_ES[v] || v} /> },
    { id: "business", icon: Building2, label: "Tipo de empresa", count: businessTypes.length, body: <PillPick options={BUSINESS_TYPES} values={businessTypes} onChange={setBusinessTypes} label={(v) => BUSINESS_ES[v] || v} /> },
    { id: "keywords", icon: Search, label: "Palabras clave", count: (keywords.trim() ? 1 : 0) + companies.length, body: (
      <>
        <input value={keywords} onChange={(e) => setKeywords(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") runSearch(filters); }} placeholder="logística, SaaS, maquinaria…" maxLength={100}
          className="h-10 w-full rounded-[10px] border border-[#E4E4E7] dark:border-[#323C52] bg-white dark:bg-[#161B2A] px-3 text-[14px] outline-none placeholder:text-[#A1A1AA] dark:placeholder:text-[#7786A8] focus:border-[#1D33FD]/50 dark:focus:border-[rgba(92,107,245,0.5)]" />
        <TagInput values={companies} onChange={setCompanies} placeholder="Empresa concreta (opcional)" />
      </>
    ) },
  ];
  const countOf = (id: SectionId) => SECTIONS.find((s) => s.id === id)?.count || 0;
  // Pistas de la caja (como en el diseño); se encienden en azul las que ya tienen filtro.
  const HINTS: { id: SectionId; label: string }[] = [
    { id: "industry", label: "Sector" }, { id: "title", label: "Cargo" }, { id: "location", label: "Ubicación" },
    { id: "size", label: "Tamaño" }, { id: "keywords", label: "Palabras clave" },
  ];

  // Página visible
  const view = useMemo(() => {
    if (!session) return [];
    const { batch, offset } = pageToBatch(session.page);
    return (session.batches[batch] || []).slice(offset, offset + PAGE_SIZE);
  }, [session]);
  const firstIdx = session ? (session.page - 1) * PAGE_SIZE + 1 : 0;
  const modeWord = mode === "companies" ? "EMPRESAS" : "PERSONAS";
  const basedOn = profile.company_name?.trim();

  const ModeToggle = ({ className = "" }: { className?: string }) => (
    <div className={`inline-flex rounded-[10px] border border-[#E4E4E7] dark:border-[#323C52] bg-white dark:bg-[#161B2A] p-0.5 ${className}`} role="tablist" aria-label="Qué buscar">
      {([["people", UsersRound, "Personas"], ["companies", Building2, "Empresas"]] as const).map(([id, Icon, label]) => (
        <button key={id} type="button" role="tab" aria-selected={mode === id} onClick={() => switchMode(id)}
          className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[13.5px] transition-colors ${mode === id ? "bg-[#EEF0FF] dark:bg-[#1D234E] font-semibold text-[#1D33FD] dark:text-[#7B87F7]" : "text-[#52525B] dark:text-[#B9C0D2] hover:text-[#18181B] dark:hover:text-[#EFF1F5]"}`}>
          <Icon className="h-4 w-4" strokeWidth={1.9} />{label}
        </button>
      ))}
    </div>
  );

  const filterPanel = (
    <PopoverContent align="start" sideOffset={8} className="w-[min(420px,calc(100vw-24px))] overflow-hidden rounded-[14px] border-[#E4E4E7] dark:border-[#323C52] p-0 font-sans shadow-[0_12px_40px_-12px_rgba(24,24,27,.25)]">
      <div className="flex items-center justify-between border-b border-[#ECECEE] dark:border-[#323C52] px-4 py-3">
        <span className="flex items-center gap-2 text-[15px] font-semibold">Filtros {nFilters > 0 && <span className="rounded-md bg-[#1D33FD] px-1.5 text-[11.5px] font-bold leading-[18px] text-white">{nFilters}</span>}</span>
        <div className="flex items-center gap-3">
          <ModeToggle />
          {nFilters > 0 && <button type="button" onClick={clear} className="text-[13.5px] text-[#71717A] dark:text-[#9FA9C2] hover:text-[#18181B] dark:hover:text-[#EFF1F5]">Limpiar</button>}
        </div>
      </div>
      <div className="max-h-[min(56vh,460px)] overflow-y-auto">
        {SECTIONS.map((s) => (
          <FilterRow key={s.id} icon={s.icon} label={s.label} count={s.count} open={open.has(s.id)} onToggle={() => toggle(s.id)}>{s.body}</FilterRow>
        ))}
      </div>
      <div className="border-t border-[#ECECEE] dark:border-[#323C52] p-3">
        <button type="button" className="lds-btn-primary w-full justify-center py-2.5 text-[14.5px]" disabled={!nFilters || busy} onClick={() => runSearch(filters)}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" strokeWidth={2.2} />}
          {nFilters ? `Buscar con ${nFilters} filtro${nFilters > 1 ? "s" : ""}` : "Elige al menos un filtro"}
        </button>
      </div>
    </PopoverContent>
  );

  const personSheet = person && (
    <LeadSheet noCopy open={!!person} onOpenChange={(o) => { if (!o) setPerson(null); }}
      avatar={person.hidden
        ? <span className="flex h-20 w-20 items-center justify-center rounded-full bg-[#F4F4F5] dark:bg-[#232939] text-[28px] font-semibold text-[#71717A] dark:text-[#9FA9C2]">?</span>
        : <ContactAvatar name={person.name} size={80} />}
      name={person.name}
      subtitle={[person.title, person.company].filter(Boolean).join(" @ ")}
      actions={person.linkedin ? <LinkedinButton url={person.linkedin} /> : undefined}
      tab={personTab} onTab={setPersonTab}
      tabs={[
        { id: "resumen", label: "Resumen", content: (
          <SheetSection title="Detalles" last>
            <DetailGrid items={[
              { label: "Empresa", value: <span className="flex items-center gap-1.5"><CompanyLogo name={person.company || "?"} domain={person.company_domain} size={18} />{person.company || "—"}</span> },
              { label: "Cargo", value: person.title || "—" },
              { label: "Ubicación", value: person.location || "—" },
              ...(person.company_domain ? [{ label: "Web", value: person.company_domain }] : []),
              { label: "LinkedIn", value: person.linkedin ? shortLinkedin(person.linkedin) : person.has_linkedin ? "Perfil disponible" : "—" },
            ]} />
          </SheetSection>
        ) },
        { id: "companeros", label: "Compañeros", content: (() => {
          const all = (session?.batches || []).flat().filter((l) => l && l !== person && l.company && l.company === person.company);
          return all.length ? (
            <ul className="pt-2">
              {all.map((m, i) => (
                <li key={`${m.name}-${i}`}>
                  <button type="button" onClick={() => { setPerson(m); setPersonTab("resumen"); }} className="flex w-full items-center gap-3 border-b border-[#ECECEE] dark:border-[#323C52] py-3 text-left transition-colors hover:bg-[#FAFAFA] dark:hover:bg-[#111625]">
                    <ContactAvatar name={m.name} size={36} />
                    <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-medium">{m.name}</span><span className="block truncate text-[13.5px] text-[#71717A] dark:text-[#9FA9C2]">{m.title || "—"}</span></span>
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className="py-10 text-center text-[15px] text-[#71717A] dark:text-[#9FA9C2]">No hay más personas de {person.company || "esta empresa"} en esta búsqueda.</p>;
        })() },
      ]}
    />
  );

  // ── Resultados ──
  if (session || busy || error) {
    const last = firstIdx + view.length - 1;
    return (
      <div ref={topRef} className={`scroll-mt-4 ${embedded ? "md:-mt-2" : ""}`}>
        <button type="button" onClick={backHome} className="inline-flex items-center gap-2 text-[16px] text-[#52525B] dark:text-[#B9C0D2] transition-colors hover:text-[#18181B] dark:hover:text-[#EFF1F5]">
          <ArrowLeft className="h-[18px] w-[18px]" strokeWidth={2} /> Volver
        </button>
        <div className="mt-[18px] flex flex-wrap items-end gap-4">
          <div className="min-w-0">
            <div className="text-[18px]">
              {session && !busy ? <><b className="font-semibold">{fmtTotal(session.total)}</b> resultados encontrados</> : <span className="text-[#71717A] dark:text-[#9FA9C2]">Buscando…</span>}
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-3">
              {session?.label && !busy && <span className="text-[15px] text-[#1D33FD] dark:text-[#7B87F7]">{session.label}</span>}
              <button type="button" className="lds-btn px-3 py-[7px]" onClick={() => { backHome(); setTimeout(() => aiRef.current?.focus(), 50); }}>Editar búsqueda</button>
            </div>
          </div>
          {session && !busy && view.length > 0 && (
            <div className="ml-auto flex items-center gap-2.5">
              <span className="border-b border-dashed border-[#A1A1AA] dark:border-[#424E6C] text-[15px] text-[#52525B] dark:text-[#B9C0D2]">
                {paging ? "Cargando…" : `${nf.format(firstIdx)}–${nf.format(last)} de ${fmtTotal(session.total)}`}
              </span>
              <button type="button" className="lds-icon-btn" aria-label="Página anterior" disabled={paging || session.page <= 1} onClick={() => goPage(session.page - 1)}><ChevronLeft className="h-4 w-4" /></button>
              <button type="button" className="lds-icon-btn" aria-label="Página siguiente" disabled={paging || session.page >= pages} onClick={() => goPage(session.page + 1)}><ChevronRight className="h-4 w-4" /></button>
            </div>
          )}
        </div>

        <div className="mt-[18px] flex flex-wrap items-center gap-3 rounded-[14px] border border-[#E4E4E7] dark:border-[#323C52] bg-white dark:bg-[#161B2A] py-2.5 pl-[18px] pr-3">
          <span className="text-[15px]">{session && !busy ? <><b className="font-semibold">{nf.format(view.length)}</b> en esta página</> : "Buscando contactos…"}</span>
          {session?.remaining && !busy && <span className="text-[14px] text-[#71717A] dark:text-[#9FA9C2]">· Te quedan {session.remaining.day} búsquedas hoy</span>}
          <span className="ml-auto flex flex-wrap items-center gap-2">
            {picked.size > 0 && !demo && (
              <button type="button" className="lds-btn-primary px-3.5 py-[7px] text-[14px]" onClick={() => setSaveOpen(true)}>
                Guardar {nf.format(picked.size)} · {nf.format(picked.size)} {picked.size === 1 ? "coin" : "coins"}
              </button>
            )}
            {!demo && <button type="button" className="lds-btn px-3 py-[7px] text-[14px]" onClick={() => setSavedOpen(true)}>Guardados</button>}
          </span>
          <ModeToggle />
        </div>

        <div className="mt-3">
          {error ? (
            <div className="rounded-[14px] border border-[#E4E4E7] dark:border-[#323C52] bg-white dark:bg-[#161B2A] px-6 py-14 text-center text-[15px] font-medium text-destructive">{error}</div>
          ) : busy || !session ? <GhostTable /> : view.length === 0 ? (
            <div className="rounded-[14px] border border-[#E4E4E7] dark:border-[#323C52] bg-white dark:bg-[#161B2A] px-6 py-16 text-center text-[15px] text-[#71717A] dark:text-[#9FA9C2]">No hay contactos con esos filtros. Prueba a quitar alguno.</div>
          ) : <LeadsTable leads={view} mode={session.mode} dim={paging} onOpen={(l) => { setPerson(l); setPersonTab("resumen"); }}
                base={(() => { const { batch, offset } = pageToBatch(session.page); return batch * 50 + offset; })()} picked={picked} onPick={demo ? undefined : onPick} />}
        </div>
        {session && !busy && view.length > 0 && !demo && (
          <p className="mt-2.5 text-[13px] text-[#71717A] dark:text-[#9FA9C2]">Marca los leads que quieras y guárdalos: te quedas su LinkedIn para tus campañas de LinkedIn por 1 coin cada uno. Los que ya tienes no se cobran.</p>
        )}
        {personSheet}
        <SaveLeadsDialog open={saveOpen} count={picked.size} defaultName={session?.label || "Leads del buscador"} onClose={() => setSaveOpen(false)} onConfirm={saveLeads} />
        <SavedLeadsSheet open={savedOpen} onClose={() => setSavedOpen(false)} />
      </div>
    );
  }

  // ── Portada ──
  return (
    <>
    {header}
    <div ref={topRef} className="mx-auto w-full max-w-[864px] scroll-mt-4 pb-14 pt-9 md:pb-[52px]">
      <div className="lds-rise flex items-center gap-3">
        <span className="text-[14px] font-bold tracking-[.02em] text-[#1D33FD] dark:text-[#7B87F7]">{modeWord} · LEADS B2B VERIFICADOS</span>
        {!demo && <button type="button" onClick={() => setSavedOpen(true)} className="ml-auto text-[14px] font-medium text-[#52525B] dark:text-[#B9C0D2] underline decoration-[#D4D4D8] dark:decoration-[#61739E] underline-offset-4 hover:text-[#18181B] dark:hover:text-[#EFF1F5]">Leads guardados</button>}
      </div>
      <h1 className="lds-rise lds-rise-1 mt-2.5 text-[32px] font-semibold leading-[1.15] tracking-[-.02em] text-[#18181B] dark:text-[#EFF1F5] sm:text-[40px]">
        {mode === "companies" ? "¿A qué empresas quieres vender?" : "¿A quién quieres vender?"}
      </h1>

      <form className="lds-rise lds-rise-2 mt-[26px] rounded-[20px] border border-[#E4E4E7] dark:border-[#323C52] bg-white dark:bg-[#161B2A] px-[18px] pb-3.5 pt-[18px] shadow-[0_1px_2px_rgba(0,0,0,.04)] transition-[border-color,box-shadow] focus-within:border-[#C7CCFE] dark:focus-within:border-[#323B90] focus-within:shadow-[0_0_0_4px_rgba(29,51,253,.06)]"
        onSubmit={(e) => { e.preventDefault(); void aiSearch(); }}>
        <label htmlFor="lds-ai" className="sr-only">Describe tu cliente ideal</label>
        <textarea id="lds-ai" ref={aiRef} rows={2} value={aiText} maxLength={300} onChange={(e) => setAiText(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void aiSearch(); } }}
          placeholder="CEOs y Heads of Sales de empresas SaaS en España con 11–200 empleados que están contratando comerciales"
          className="block w-full resize-none border-0 bg-transparent text-[17px] leading-[1.5] text-[#18181B] dark:text-[#EFF1F5] outline-none placeholder:text-[#A1A1AA] dark:placeholder:text-[#7786A8]" />
        <div className="mt-2.5 flex flex-wrap items-center gap-2.5">
          <Popover open={filtersOpen} onOpenChange={setFiltersOpen}>
            <PopoverTrigger asChild>
              <button type="button" aria-label="Añadir filtro" title="Filtros"
                className="relative flex h-10 w-10 items-center justify-center rounded-[10px] border border-[#E4E4E7] dark:border-[#323C52] bg-white dark:bg-[#161B2A] text-[#18181B] dark:text-[#EFF1F5] transition-colors hover:bg-[#FAFAFA] dark:hover:bg-[#111625]">
                <Plus className="h-[18px] w-[18px]" strokeWidth={2} />
                {nFilters > 0 && <span className="absolute -right-1.5 -top-1.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-[#1D33FD] px-1 text-[11px] font-bold text-white">{nFilters}</span>}
              </button>
            </PopoverTrigger>
            {filterPanel}
          </Popover>
          <span className="text-[13px] text-[#71717A] dark:text-[#9FA9C2]">
            {HINTS.map((h, i) => (
              <span key={h.id}>
                {i > 0 && " · "}
                <button type="button" onClick={() => openFilters(h.id)} className={`transition-colors hover:text-[#18181B] dark:hover:text-[#EFF1F5] ${countOf(h.id) ? "font-semibold text-[#1D33FD] dark:text-[#7B87F7]" : ""}`}>{h.label}</button>
              </span>
            ))}
            {nFilters > 0 && <> · <button type="button" onClick={clear} className="underline decoration-[#D4D4D8] dark:decoration-[#61739E] underline-offset-2 hover:text-[#18181B] dark:hover:text-[#EFF1F5]">Quitar filtros</button></>}
          </span>
          <button type="submit" disabled={aiBusy || busy}
            className="ml-auto flex items-center gap-2 rounded-[12px] bg-[#1D33FD] px-[18px] py-[11px] text-[15px] font-semibold text-white transition-[background-color,box-shadow] hover:bg-[#1527D9] hover:shadow-[0_8px_20px_-10px_rgba(29,51,253,.7)] disabled:opacity-70">
            {aiBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" strokeWidth={2.2} />}
            {!aiText.trim() && nFilters ? "Buscar" : "Buscar con IA"}
          </button>
        </div>
      </form>
      <div className="lds-rise lds-rise-2 mt-2.5 flex items-center gap-2 text-[13.5px] text-[#71717A] dark:text-[#9FA9C2]">
        <Info className="h-[15px] w-[15px] flex-shrink-0" strokeWidth={2} />
        Describe a tu cliente ideal y te damos una lista de decisores que encajan.
      </div>

      <div className="lds-rise lds-rise-3 mt-12 flex flex-wrap items-center gap-3">
        <div className="text-[15px] text-[#52525B] dark:text-[#B9C0D2]"><b className="font-bold tracking-[.02em]">EMPIEZA DESDE</b> · Sugerencias {basedOn ? `basadas en ${basedOn}` : "para tu negocio"}</div>
        <Popover>
          <PopoverTrigger asChild>
            <button type="button" className="lds-btn ml-auto px-3.5 py-[9px] text-[15px]"><History className="h-4 w-4" strokeWidth={2} /> Tus búsquedas</button>
          </PopoverTrigger>
          <PopoverContent align="end" className="w-[380px] rounded-[14px] border-[#E4E4E7] dark:border-[#323C52] p-0 font-sans">
            <p className="border-b border-[#ECECEE] dark:border-[#323C52] px-4 py-3 text-[14px] font-semibold">Tus búsquedas recientes</p>
            {home?.history?.length ? (
              <ul className="max-h-80 overflow-y-auto py-1">
                {home.history.map((h, i) => (
                  <li key={i}>
                    <button type="button" onClick={() => fromCard(h.filters)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-[#FAFAFA] dark:hover:bg-[#111625]">
                      <History className="h-4 w-4 flex-shrink-0 text-[#A1A1AA] dark:text-[#7786A8]" />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[14px] font-medium text-[#18181B] dark:text-[#EFF1F5]">{h.label}</span>
                        <span className="text-[12.5px] text-[#71717A] dark:text-[#9FA9C2]">{fmtTotal(h.total)} contactos · {ago(h.created_at)}</span>
                      </span>
                      <ArrowRight className="h-4 w-4 flex-shrink-0 text-[#1D33FD] dark:text-[#7B87F7]" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : <p className="px-4 py-6 text-center text-[13.5px] text-[#71717A] dark:text-[#9FA9C2]">Aún no has hecho ninguna búsqueda.</p>}
          </PopoverContent>
        </Popover>
      </div>
      <div className="mt-3.5 flex flex-col gap-2.5">
        {home?.suggestions?.length ? home.suggestions.map((s, i) => (
          <div key={i} className={`lds-sugg lds-rise lds-rise-${Math.min(4, i + 2)} flex flex-wrap items-center gap-5 rounded-[18px] bg-[#F4F4F5] dark:bg-[#232939] px-[22px] py-[18px]`}>
            <NameStack names={s.names} />
            <div className="min-w-[220px] flex-1">
              <div className="text-[18px] font-semibold leading-[1.35]">{s.label}</div>
              <div className="mt-0.5 text-[15px] text-[#71717A] dark:text-[#9FA9C2]">{s.subtitle}</div>
            </div>
            <button type="button" onClick={() => fromCard(s.filters)} disabled={busy}
              className="lds-btn px-3.5 py-[9px] text-[15px] shadow-[0_1px_2px_rgba(0,0,0,.04)]">
              {s.total != null ? `Obtener ${compactEs(s.total)} leads` : "Obtener leads"}
            </button>
          </div>
        )) : homeBusy || (!home && !homeFailed) ? (
          [0, 1, 2].map((i) => <div key={i} className="lds-ghost h-[80px] rounded-[18px] bg-[#F4F4F5] dark:bg-[#232939]" style={{ animationDelay: `${i * 90}ms` }} />)
        ) : (
          <div className="rounded-[18px] bg-[#F4F4F5] dark:bg-[#232939] px-[22px] py-[18px] text-[15px] text-[#71717A] dark:text-[#9FA9C2]">Escribe arriba a quién quieres vender o abre los filtros con el «+».</div>
        )}
      </div>
    </div>
    <SavedLeadsSheet open={savedOpen} onClose={() => setSavedOpen(false)} />
    </>
  );
}
