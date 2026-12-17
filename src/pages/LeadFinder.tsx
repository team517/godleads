// Lead Finder (16/17-12-2026): pestaña «Lead Finder» de Contactos sobre la búsqueda de Instantly.
// Portada con búsquedas para empezar, filtros guiados (o clásicos), «Búsqueda con IA» que convierte una
// frase en filtros y resultados por páginas. Solo buscar y ver: sin correos, sin exportar y sin copiar.
import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import {
  ArrowLeft, ArrowLeftRight, ArrowRight, BarChart3, Briefcase, Building2, ChevronDown, ChevronLeft, ChevronRight, History, Layers,
  LayoutGrid, Linkedin, Loader2, MapPin, Search, Sparkles, Users, UsersRound, X, type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { CompanyLogo, ContactAvatar } from "@/components/leads/CompanyLogo";
import {
  BUSINESS_ES, BUSINESS_TYPES, COUNTRIES, COUNTRY_ES, DEPARTMENTS, DEPT_ES, INDUSTRIES, INDUSTRY_ES, LEVELS, LEVEL_ES, PAGE_SIZE, SIZES, SIZE_ES,
  pageCount, pageToBatch, type FinderFilters, type FinderLead, type FinderLocation,
} from "../../supabase/functions/_shared/lead-finder";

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

// ── Piezas de la portada ────────────────────────────────────────────────────

function hashOf(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
const BG = ["#ECE8FF", "#FCE9DC", "#DDEFFC", "#E4F4E8", "#F4E8FF", "#FFF1CC"];
const SKIN = ["#F3CDAA", "#E3B08A", "#C98D66", "#9A6544", "#F6D9BF", "#D9A07A"];
const HAIR = ["#2A1E16", "#4B3223", "#6E4C2F", "#1C1C20", "#8B6A47", "#3A2A20"];
const SHIRT = ["#3D3A63", "#1F2A44", "#5B4BDB", "#2F4A40", "#5F5F6E", "#7A2E3B", "#2D5F8A"];

/** Retrato ilustrado (decorativo) para las tarjetas: cabeza y hombros con colores según el nombre. */
function PersonGlyph({ seed, size = 44 }: { seed: string; size?: number }) {
  const id = useId().replace(/:/g, "");
  const h = hashOf(seed || "x");
  const bg = BG[h % BG.length], skin = SKIN[(h >>> 3) % SKIN.length], hair = HAIR[(h >>> 6) % HAIR.length], shirt = SHIRT[(h >>> 9) % SHIRT.length];
  const long = ((h >>> 12) & 3) < 2;
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" aria-hidden className="block rounded-full">
      <defs><clipPath id={`pg${id}`}><circle cx="50" cy="50" r="50" /></clipPath></defs>
      <g clipPath={`url(#pg${id})`}>
        <rect width="100" height="100" fill={bg} />
        {long && <path d="M28 46 Q28 18 50 18 Q72 18 72 46 L74 84 Q50 92 26 84 Z" fill={hair} />}
        <ellipse cx="50" cy="104" rx="38" ry="28" fill={shirt} />
        <rect x="43" y="58" width="14" height="16" rx="6" fill={skin} />
        <path d="M43 70 L50 80 L57 70 Z" fill="#fff" opacity="0.85" />
        <ellipse cx="50" cy="45" rx="16" ry="19" fill={skin} />
        {long
          ? <path d="M33 44 Q33 22 50 22 Q67 22 67 44 Q60 30 50 31 Q40 31 33 44 Z" fill={hair} />
          : <path d="M34 42 Q33 21 50 21 Q67 21 66 42 Q64 32 56 30 Q48 34 38 33 Q35 36 34 42 Z" fill={hair} />}
      </g>
    </svg>
  );
}

function AvatarStack({ names }: { names: string[] }) {
  const list = (names.length ? names : ["a", "b", "c"]).slice(0, 3);
  return (
    <div className="flex flex-shrink-0 items-center pl-2.5" aria-hidden>
      {list.map((n, i) => (
        <span key={`${n}-${i}`} className="-ml-2.5 rounded-full shadow-sm ring-[3px] ring-card"><PersonGlyph seed={n} size={44} /></span>
      ))}
    </div>
  );
}

/** Ondas moradas de la esquina superior derecha. */
function CornerWaves() {
  const id = useId().replace(/:/g, "");
  return (
    <svg aria-hidden className="pointer-events-none absolute right-0 top-0 h-[300px] w-[520px] max-w-[70%]" viewBox="0 0 520 300" preserveAspectRatio="xMaxYMin slice">
      <defs>
        <linearGradient id={`w1${id}`} x1="0" y1="0" x2="1" y2="0.6">
          <stop offset="0" style={{ stopColor: "hsl(var(--primary))", stopOpacity: 0 }} />
          <stop offset="0.55" style={{ stopColor: "hsl(var(--primary))", stopOpacity: 0.16 }} />
          <stop offset="1" style={{ stopColor: "hsl(var(--primary))", stopOpacity: 0.42 }} />
        </linearGradient>
        <linearGradient id={`w2${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" style={{ stopColor: "hsl(var(--primary))", stopOpacity: 0.05 }} />
          <stop offset="1" style={{ stopColor: "hsl(var(--primary))", stopOpacity: 0.5 }} />
        </linearGradient>
        <filter id={`wb${id}`} x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="6" /></filter>
      </defs>
      <g filter={`url(#wb${id})`}>
        <path d="M520 0 H120 C210 30 250 110 350 140 C430 164 480 210 520 290 Z" fill={`url(#w1${id})`} />
        <path d="M520 0 H300 C350 50 390 78 445 90 C485 99 506 120 520 150 Z" fill={`url(#w2${id})`} />
        <path d="M520 0 H440 C470 18 492 32 520 40 Z" fill="hsl(var(--primary))" fillOpacity="0.45" />
      </g>
    </svg>
  );
}

// ── Controles de filtro ─────────────────────────────────────────────────────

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
      <Input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={onKey} onBlur={add} placeholder={placeholder} className="h-10 rounded-lg text-[14px]" />
      <Chips items={values} onRemove={(v) => onChange(values.filter((x) => x !== v))} />
    </div>
  );
}

function MultiPick({ options, values, onChange, label, placeholder }: { options: readonly string[]; values: string[]; onChange: (v: string[]) => void; label: (v: string) => string; placeholder: string }) {
  return (
    <div className="space-y-2">
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button variant="outline" className="h-10 w-full justify-between rounded-lg px-3 text-[14px] font-normal text-muted-foreground">
            {values.length ? `${values.length} seleccionado${values.length > 1 ? "s" : ""}` : placeholder}
            <ChevronDown className="h-4 w-4 opacity-60" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="max-h-72 w-[280px] overflow-y-auto">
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

function FilterRow({ icon: Icon, label, count, open, onToggle, children }: { icon: LucideIcon; label: string; count: number; open: boolean; onToggle: () => void; children: ReactNode }) {
  return (
    <div className="border-b border-border/70">
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-center gap-3.5 px-4 py-[13px] text-left transition-colors hover:bg-muted/40">
        <Icon className="h-5 w-5 flex-shrink-0 text-foreground/75" strokeWidth={1.7} />
        <span className="flex-1 text-[16px] font-semibold text-foreground/90">{label}</span>
        {count > 0 && <span className="rounded-full bg-primary px-1.5 text-[11px] font-bold leading-[18px] text-primary-foreground">{count}</span>}
        <ChevronRight className={`h-[18px] w-[18px] text-foreground/70 transition-transform ${open ? "rotate-90" : ""}`} strokeWidth={2} />
      </button>
      {open && <div className="space-y-2 px-4 pb-4">{children}</div>}
    </div>
  );
}

// ── Resultados ──────────────────────────────────────────────────────────────

/** Tabla de contactos. Sin copiar ni menú contextual: es para mirar, no para llevarse la lista. */
function LeadsTable({ leads, mode, dim }: { leads: FinderLead[]; mode: Mode; dim?: boolean }) {
  const company = (l: FinderLead) => (
    <div className="flex min-w-0 items-center gap-2.5">
      <CompanyLogo name={l.company || "?"} domain={l.company_domain} size={mode === "companies" ? 30 : 24} />
      <span className={`truncate ${mode === "companies" ? "font-semibold text-foreground" : "text-foreground/90"}`}>{l.company || "—"}</span>
    </div>
  );
  const person = (l: FinderLead) => (
    <div className="flex min-w-0 items-center gap-2.5">
      {l.hidden ? (
        <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full bg-muted text-[12px] font-semibold text-muted-foreground" aria-hidden>?</span>
      ) : <ContactAvatar name={l.name} size={28} />}
      <span className={`truncate ${mode === "people" ? "font-semibold" : ""} ${l.hidden ? "italic text-muted-foreground" : "text-foreground"}`}>{l.name}</span>
      {l.linkedin ? (
        <a href={l.linkedin} target="_blank" rel="noopener noreferrer" className="flex-shrink-0 text-[#0A66C2] hover:opacity-80" aria-label={`LinkedIn de ${l.name}`}><Linkedin className="h-4 w-4" /></a>
      ) : l.has_linkedin ? <Linkedin className="h-4 w-4 flex-shrink-0 text-[#0A66C2]/60" aria-label="Tiene LinkedIn" /> : null}
    </div>
  );
  const cols = mode === "companies" ? ["Empresa", "Contacto", "Cargo", "Ubicación"] : ["Contacto", "Cargo", "Empresa", "Ubicación"];
  return (
    <div className={`overflow-x-auto transition-opacity ${dim ? "opacity-50" : ""}`}
      onCopy={(e) => e.preventDefault()} onCut={(e) => e.preventDefault()} onContextMenu={(e) => e.preventDefault()} onDragStart={(e) => e.preventDefault()}>
      <table className="w-full select-none text-[14px]" aria-label="Contactos encontrados">
        <thead>
          <tr className="h-11 border-b border-border/70 bg-muted/40 text-left">
            {cols.map((c) => <th key={c} className="px-5 text-[12.5px] font-semibold uppercase tracking-wide text-muted-foreground">{c}</th>)}
          </tr>
        </thead>
        <tbody>
          {leads.map((l, i) => (
            <tr key={`${l.name}-${l.company}-${i}`} className="h-[56px] border-b border-border/50 last:border-0 hover:bg-muted/30">
              {mode === "companies" ? (
                <>
                  <td className="max-w-[260px] px-5">{company(l)}</td>
                  <td className="max-w-[240px] px-5">{person(l)}</td>
                </>
              ) : <td className="max-w-[280px] px-5">{person(l)}</td>}
              <td className="max-w-[260px] truncate px-5 text-muted-foreground">{l.title || "—"}</td>
              {mode === "people" && <td className="max-w-[240px] px-5">{company(l)}</td>}
              <td className="max-w-[220px] truncate px-5 text-muted-foreground">{l.location || "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** «‹ 1 2 3 … 20 ›» */
function Pager({ page, pages, onGo, busy }: { page: number; pages: number; onGo: (p: number) => void; busy: boolean }) {
  const nums: (number | "…")[] = [];
  for (let p = 1; p <= pages; p++) {
    const show = p === 1 || p === pages || Math.abs(p - page) <= 1;
    if (show) nums.push(p);
    else if (nums[nums.length - 1] !== "…") nums.push("…");
  }
  const btn = "flex h-9 min-w-9 items-center justify-center rounded-lg px-2 text-[14px] font-semibold transition-colors disabled:opacity-40";
  return (
    <nav className="flex items-center gap-1" aria-label="Páginas">
      <button type="button" className={`${btn} text-foreground/80 hover:bg-muted`} disabled={busy || page <= 1} onClick={() => onGo(page - 1)} aria-label="Página anterior"><ChevronLeft className="h-[18px] w-[18px]" /></button>
      {nums.map((n, i) => n === "…"
        ? <span key={`e${i}`} className="px-1 text-muted-foreground">…</span>
        : <button key={n} type="button" disabled={busy} onClick={() => onGo(n)} aria-current={n === page ? "page" : undefined}
            className={`${btn} ${n === page ? "bg-primary text-primary-foreground shadow-sm shadow-primary/30" : "text-foreground/80 hover:bg-muted"}`}>{n}</button>)}
      <button type="button" className={`${btn} text-foreground/80 hover:bg-muted`} disabled={busy || page >= pages} onClick={() => onGo(page + 1)} aria-label="Página siguiente"><ChevronRight className="h-[18px] w-[18px]" /></button>
    </nav>
  );
}

// ── Pantalla ────────────────────────────────────────────────────────────────

type SectionId = "title" | "level" | "dept" | "location" | "industry" | "business" | "size" | "keywords";

function sessionFrom(r: FinderResult, filters: FinderFilters, mode: Mode): Session {
  return { filters, mode, total: r.total, label: r.label || "", remaining: r.remaining, batches: [r.leads], hasMore: !!r.has_more, page: 1 };
}

/**
 * El buscador. `embedded`: dentro de Contactos. `demo`: datos de ejemplo (vista de desarrollo) sin
 * llamar al servidor.
 */
export function LeadFinderInner({ embedded = false, demo }: { embedded?: boolean; demo?: { home?: FinderHome; result?: FinderResult } } = {}) {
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
  const [classic, setClassic] = useState(false);
  const [open, setOpen] = useState<Set<SectionId>>(new Set());
  const [busy, setBusy] = useState(false);
  const [paging, setPaging] = useState(false);
  const [session, setSession] = useState<Session | null>(demo?.result ? sessionFrom(demo.result, { titles: ["CEO"] }, "people") : null);
  const [error, setError] = useState<string | null>(null);
  const [home, setHome] = useState<FinderHome | null>(demo?.home ?? null);
  const [homeBusy, setHomeBusy] = useState(false);
  const [homeFailed, setHomeFailed] = useState(false);
  const [aiText, setAiText] = useState("");
  const [aiBusy, setAiBusy] = useState(false);
  const homeReq = useRef(0);
  const searchReq = useRef(0);
  const topRef = useRef<HTMLDivElement>(null);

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
    if (demo) return;
    const req = ++searchReq.current;
    setBusy(true); setError(null);
    try {
      const r = await callFinder<FinderResult>({ action: "search", batch: 0, filters: m === "companies" ? { ...f, onePerCompany: true } : f });
      if (req === searchReq.current) { setSession(sessionFrom(r, f, m)); scrollTop(); }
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
    if (q.length < 3) { toast.error("Escribe a quién quieres contactar"); return; }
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

  const clear = () => { applyFilters({}); setSession(null); setError(null); };
  const switchMode = (m: Mode) => {
    if (m === mode) return;
    setMode(m);
    if (session) runSearch(session.filters, m);
  };
  const toggle = (id: SectionId) => setOpen((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const isOpen = (id: SectionId) => classic || open.has(id);

  const SECTIONS: { id: SectionId; icon: LucideIcon; label: string; count: number; body: ReactNode }[] = [
    { id: "title", icon: Briefcase, label: "Cargo / Job Title", count: titles.length, body: <TagInput values={titles} onChange={setTitles} placeholder="CEO, Director comercial…" /> },
    { id: "level", icon: BarChart3, label: "Nivel de gestión", count: levels.length, body: <MultiPick options={LEVELS} values={levels} onChange={setLevels} label={(v) => LEVEL_ES[v] || v} placeholder="Cualquier nivel" /> },
    { id: "dept", icon: Layers, label: "Departamento", count: departments.length, body: <MultiPick options={DEPARTMENTS} values={departments} onChange={setDepartments} label={(v) => DEPT_ES[v] || v} placeholder="Cualquier departamento" /> },
    { id: "location", icon: MapPin, label: "Ubicación", count: countries.length + cities.length, body: (
      <>
        <MultiPick options={COUNTRIES.map(([, en]) => en)} values={countries} onChange={setCountries} label={(v) => COUNTRY_ES[v] || v} placeholder="Cualquier país" />
        <TagInput values={cities} onChange={setCities} placeholder="Ciudad: Madrid, Barcelona…" />
      </>
    ) },
    { id: "industry", icon: LayoutGrid, label: "Industria", count: industries.length, body: <MultiPick options={INDUSTRIES} values={industries} onChange={setIndustries} label={(v) => INDUSTRY_ES[v] || v} placeholder="Cualquier industria" /> },
    { id: "business", icon: Building2, label: "Tipo de empresa", count: businessTypes.length, body: <MultiPick options={BUSINESS_TYPES} values={businessTypes} onChange={setBusinessTypes} label={(v) => BUSINESS_ES[v] || v} placeholder="Cualquier tipo" /> },
    { id: "size", icon: Users, label: "Tamaño de empresa", count: sizes.length, body: <MultiPick options={SIZES} values={sizes} onChange={setSizes} label={(v) => `${SIZE_ES[v] || v} empleados`} placeholder="Cualquier tamaño" /> },
    { id: "keywords", icon: Search, label: "Palabras clave", count: (keywords.trim() ? 1 : 0) + companies.length, body: (
      <>
        <Input value={keywords} onChange={(e) => setKeywords(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") runSearch(filters); }} placeholder="logística, SaaS, maquinaria…" className="h-10 rounded-lg text-[14px]" maxLength={100} />
        <TagInput values={companies} onChange={setCompanies} placeholder="Empresa concreta (opcional)" />
      </>
    ) },
  ];

  const MODES: { id: Mode | "creators"; icon: LucideIcon; label: string }[] = [
    { id: "people", icon: UsersRound, label: "Personas" },
    { id: "companies", icon: Building2, label: "Empresas" },
    { id: "creators", icon: Users, label: "Creadores" },
  ];

  // Página visible
  const view = useMemo(() => {
    if (!session) return [];
    const { batch, offset } = pageToBatch(session.page);
    return (session.batches[batch] || []).slice(offset, offset + PAGE_SIZE);
  }, [session]);
  const firstIdx = session ? (session.page - 1) * PAGE_SIZE + 1 : 0;

  const modeWord = mode === "companies" ? "Empresas" : "Personas";

  return (
    <div className={`grid overflow-hidden rounded-2xl border border-border/60 bg-card lg:grid-cols-[380px_minmax(0,1fr)] ${embedded ? "" : "mt-2"}`}>
      {/* ── Panel izquierdo ── */}
      <aside className="flex flex-col border-b border-border/60 px-6 pb-6 pt-8 lg:border-b-0 lg:border-r">
        <div className="flex items-center gap-3 px-2">
          <Search className="h-[22px] w-[22px] text-primary" strokeWidth={2.2} />
          <h2 className="font-display text-[23px] font-bold tracking-[-0.03em] text-foreground">Lead Finder</h2>
        </div>

        <div className="mt-6 grid grid-cols-3 overflow-hidden rounded-xl bg-card shadow-[0_1px_3px_rgba(16,12,40,0.08),0_0_0_1px_rgba(16,12,40,0.05)]" role="tablist" aria-label="Qué buscar">
          {MODES.map((m) => {
            const active = m.id === mode;
            return (
              <button key={m.id} type="button" role="tab" aria-selected={active}
                onClick={() => { if (m.id === "creators") toast("La búsqueda de creadores llegará pronto"); else switchMode(m.id); }}
                className={`flex flex-col items-center gap-1 py-3 text-[15px] transition-colors ${active ? "bg-primary/10 font-semibold text-primary" : "font-medium text-foreground/80 hover:bg-muted/50"}`}>
                <m.icon className="h-[22px] w-[22px]" strokeWidth={1.7} fill={active ? "currentColor" : "none"} fillOpacity={active ? 0.9 : 0} />
                {m.label}
              </button>
            );
          })}
        </div>

        <div className="mt-[18px] flex items-center gap-3.5 rounded-xl bg-primary/[0.07] px-4 py-3.5">
          <UsersRound className="h-[26px] w-[26px] flex-shrink-0 text-primary/75" strokeWidth={1.7} />
          <div className="min-w-0">
            <p className="text-[17px] font-bold leading-tight text-foreground">+450M leads</p>
            <p className="text-[13px] leading-snug text-muted-foreground">Personas y empresas en todo el mundo</p>
          </div>
        </div>

        <div className="mt-7 flex items-center justify-between">
          <span className="flex items-center gap-2.5 font-display text-[22px] font-bold tracking-[-0.02em] text-foreground">
            Filtros <span className="flex h-[22px] min-w-[22px] items-center justify-center rounded-full bg-primary px-1.5 text-[12px] font-bold text-primary-foreground">{nFilters}</span>
          </span>
          <button type="button" onClick={clear} className="text-[15px] text-muted-foreground transition-colors hover:text-foreground">Limpiar</button>
        </div>
        <div className="mt-3">
          {SECTIONS.map((s) => (
            <FilterRow key={s.id} icon={s.icon} label={s.label} count={s.count} open={isOpen(s.id)} onToggle={() => toggle(s.id)}>{s.body}</FilterRow>
          ))}
        </div>

        <div className="mt-6 space-y-3">
          {nFilters > 0 && (
            <Button className="h-12 w-full gap-2 rounded-xl text-[15.5px] font-semibold shadow-md shadow-primary/25" onClick={() => runSearch(filters)} disabled={busy}>
              {busy ? <Loader2 className="h-[18px] w-[18px] animate-spin" /> : <Search className="h-[18px] w-[18px]" />} Buscar con {nFilters} filtro{nFilters > 1 ? "s" : ""}
            </Button>
          )}
          <button type="button" onClick={() => setClassic((c) => !c)}
            className="flex h-[54px] w-full items-center gap-3.5 rounded-xl bg-card px-5 text-[16px] font-medium text-foreground shadow-[0_1px_3px_rgba(16,12,40,0.08),0_0_0_1px_rgba(16,12,40,0.06)] transition-colors hover:bg-muted/40">
            <ArrowLeftRight className="h-5 w-5 text-foreground/75" strokeWidth={1.8} /> {classic ? "Cambiar a filtros guiados" : "Cambiar a filtros clásicos"}
          </button>
        </div>
      </aside>

      {/* ── Zona principal ── */}
      <main className="relative flex min-w-0 flex-col overflow-hidden px-5 pb-10 pt-10 sm:px-10 lg:pt-[68px]">
        <CornerWaves />
        <div ref={topRef} className="relative mx-auto w-full max-w-[1040px] scroll-mt-4">
          {session || busy || error ? (
            <div>
              <button type="button" className="inline-flex h-9 items-center gap-1.5 rounded-lg px-2 text-[14.5px] font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                onClick={() => { searchReq.current++; setSession(null); setError(null); setBusy(false); }}>
                <ArrowLeft className="h-4 w-4" /> Nueva búsqueda
              </button>
              <div>
                <span className="mt-4 inline-block rounded-md bg-primary/10 px-3 py-1 text-[15px] font-bold uppercase tracking-[0.02em] text-primary">
                  {modeWord} · {session && !busy ? `${fmtTotal(session.total)} contactos` : "buscando…"}
                </span>
              </div>
              <h1 className="mt-3 font-display text-[34px] font-bold leading-[1.12] tracking-[-0.035em] text-foreground sm:text-[40px]">
                {session && !busy ? session.label : "Buscando contactos…"}
              </h1>
              {session?.remaining && !busy && <p className="mt-1.5 text-[16px] text-muted-foreground">Te quedan {session.remaining.day} búsquedas hoy.</p>}

              <div className="mt-8 overflow-hidden rounded-2xl border border-border/60 bg-card shadow-[0_2px_10px_rgba(16,12,40,0.05)]">
                {error ? (
                  <div className="px-6 py-14 text-center font-medium text-destructive">{error}</div>
                ) : busy || !session ? (
                  <div className="flex items-center justify-center gap-2 py-28 text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" /> Buscando…</div>
                ) : view.length === 0 ? (
                  <div className="px-6 py-20 text-center text-muted-foreground">No hay contactos con esos filtros. Prueba a quitar alguno.</div>
                ) : (
                  <>
                    <LeadsTable leads={view} mode={session.mode} dim={paging} />
                    <div className="flex flex-col gap-3 border-t border-border/60 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                      <p className="text-[13.5px] text-muted-foreground">
                        {paging ? <span className="inline-flex items-center gap-1.5"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Cargando…</span>
                          : <>Mostrando <b className="font-semibold text-foreground">{nf.format(firstIdx)}–{nf.format(firstIdx + view.length - 1)}</b> de {fmtTotal(session.total)}</>}
                      </p>
                      <Pager page={session.page} pages={pages} onGo={goPage} busy={paging} />
                    </div>
                  </>
                )}
              </div>
            </div>
          ) : (
            <div>
              <span className="inline-block rounded-md bg-primary/10 px-3 py-1 text-[15px] font-bold uppercase tracking-[0.02em] text-primary">
                {modeWord} · 450M+ contactos
              </span>
              <h1 className="mt-3 font-display text-[38px] font-bold leading-[1.08] tracking-[-0.04em] text-foreground sm:text-[50px]">
                {mode === "companies" ? "¿A qué empresas quieres llegar?" : "¿A quién quieres contactar?"}
              </h1>
              <p className="mt-2 text-[18px] text-muted-foreground sm:text-[22px]">Encuentra leads cualificados para tu próxima campaña, en segundos.</p>

              <div className="mt-12 flex items-center justify-between gap-3">
                <span className="text-[16px] font-bold uppercase tracking-[0.02em] text-foreground/65">Empieza desde:</span>
                <Popover>
                  <PopoverTrigger asChild>
                    <button type="button" className="inline-flex h-[46px] items-center gap-2.5 rounded-xl bg-card px-5 text-[17px] font-semibold text-foreground shadow-[0_1px_3px_rgba(16,12,40,0.08),0_0_0_1px_rgba(16,12,40,0.08)] transition-colors hover:bg-muted/40">
                      <History className="h-5 w-5" strokeWidth={1.9} /> Tus búsquedas
                    </button>
                  </PopoverTrigger>
                  <PopoverContent align="end" className="w-[380px] p-0">
                    <p className="border-b border-border/60 px-4 py-3 text-sm font-semibold">Tus búsquedas recientes</p>
                    {home?.history?.length ? (
                      <ul className="max-h-80 overflow-y-auto py-1">
                        {home.history.map((h, i) => (
                          <li key={i}>
                            <button type="button" onClick={() => fromCard(h.filters)} className="flex w-full items-center gap-3 px-4 py-2.5 text-left hover:bg-muted/60">
                              <History className="h-4 w-4 flex-shrink-0 text-muted-foreground" />
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-[13.5px] font-medium text-foreground">{h.label}</span>
                                <span className="text-[12px] text-muted-foreground">{fmtTotal(h.total)} contactos · {ago(h.created_at)}</span>
                              </span>
                              <ArrowRight className="h-4 w-4 flex-shrink-0 text-primary" />
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : <p className="px-4 py-6 text-center text-[13px] text-muted-foreground">Aún no has hecho ninguna búsqueda.</p>}
                  </PopoverContent>
                </Popover>
              </div>

              <div className="mt-4 space-y-3">
                {home?.suggestions?.length ? home.suggestions.map((s, i) => (
                  <div key={i} className="flex items-center gap-6 rounded-2xl bg-card px-7 py-[22px] shadow-[0_1px_4px_rgba(16,12,40,0.06),0_0_0_1px_rgba(16,12,40,0.05)] transition-shadow hover:shadow-[0_6px_20px_rgba(16,12,40,0.08),0_0_0_1px_rgba(16,12,40,0.06)]">
                    <AvatarStack names={s.names} />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[21px] font-bold tracking-[-0.02em] text-foreground">{s.label}</p>
                      <p className="truncate text-[16.5px] text-muted-foreground">{s.subtitle}</p>
                    </div>
                    <button type="button" onClick={() => fromCard(s.filters)} disabled={busy}
                      className="inline-flex h-[46px] flex-shrink-0 items-center gap-2.5 rounded-xl border-2 border-primary/55 bg-card px-6 text-[17px] font-bold text-primary transition-colors hover:border-primary hover:bg-primary/5 disabled:opacity-60">
                      {s.total != null ? `Obtener ${compact(s.total)} leads` : "Obtener leads"} <ArrowRight className="h-5 w-5" strokeWidth={2.2} />
                    </button>
                  </div>
                )) : homeBusy || (!home && !homeFailed) ? (
                  [0, 1, 2].map((i) => <div key={i} className="h-[96px] animate-pulse rounded-2xl bg-muted/50" />)
                ) : null}
              </div>
            </div>
          )}
        </div>

        {/* ── Búsqueda con IA ── */}
        <form className="relative mx-auto mt-14 w-full max-w-[1160px]" onSubmit={(e) => { e.preventDefault(); aiSearch(); }}>
          <div className="flex items-center gap-3 rounded-[20px] border-2 border-primary/30 bg-card p-[10px] pl-4 shadow-[0_10px_34px_hsl(var(--primary)/0.16)] transition-colors focus-within:border-primary/60">
            <span className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary"><Search className="h-[22px] w-[22px]" strokeWidth={2.1} /></span>
            <input value={aiText} onChange={(e) => setAiText(e.target.value)} maxLength={300} aria-label="Describe a quién quieres contactar"
              placeholder="Directores de Supply Chain en fabricantes de equipamiento de telecomunicaciones…"
              className="min-w-0 flex-1 bg-transparent text-[16px] text-foreground outline-none placeholder:text-foreground/80 sm:text-[20px]" />
            <Button type="submit" disabled={aiBusy} className="h-14 flex-shrink-0 gap-2.5 rounded-[14px] px-5 text-[17px] font-semibold shadow-md shadow-primary/35 sm:px-8 sm:text-[19px]">
              {aiBusy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Sparkles className="h-5 w-5" />} <span className="hidden sm:inline">Búsqueda con IA</span>
            </Button>
          </div>
        </form>
      </main>
    </div>
  );
}
