// Empresas (18-12-2026, con el lenguaje del diseño «Resultados»): las empresas de TUS contactos,
// agrupadas por el dominio del correo. Logo, nº de contactos, emails verificados y el mejor estado
// que tiene alguno de ellos. Al pulsar una empresa se abren sus contactos en Listas.
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { ArrowDown, ArrowUp, Building2, ChevronLeft, ChevronRight, Search, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { CompanyLogo } from "@/components/leads/CompanyLogo";
import { CreditsPill, useAppHref } from "@/components/leads/LeadsChrome";
import { StatusPill } from "@/components/leads/LeadDrawer";
import { leadStatusMeta, locationOf, sectorOf } from "@/components/leads/lead-fields";
import type { ContactRow } from "@/components/leads/ContactsTable";
import { companyOf } from "@/lib/lead-score";
import { fmtNum } from "@/lib/coins";
import "@/components/leads/leads-diseno.css";

export type CompanyGroup = {
  domain: string; name: string; contacts: number; verified: number; bestStatus: string; location: string; sector: string;
};

function mode(values: string[]): string {
  const m = new Map<string, number>();
  let best = "", n = 0;
  for (const v of values) {
    if (!v) continue;
    const c = (m.get(v) || 0) + 1;
    m.set(v, c);
    if (c > n) { n = c; best = v; }
  }
  return best;
}

/** Agrupa contactos por dominio de empresa (los correos personales no cuentan como empresa). */
export function groupCompanies(rows: ContactRow[]): CompanyGroup[] {
  const by = new Map<string, { names: string[]; locs: string[]; sectors: string[]; contacts: number; verified: number; best: string; rank: number }>();
  for (const r of rows) {
    const c = companyOf(r);
    if (!c.domain || c.personal) continue;
    const g = by.get(c.domain) || { names: [], locs: [], sectors: [], contacts: 0, verified: 0, best: "new", rank: -1 };
    g.names.push(c.name);
    g.locs.push(locationOf(r));
    g.sectors.push(sectorOf(r));
    g.contacts++;
    if (r.verification_status === "valid") g.verified++;
    const meta = leadStatusMeta(r.status);
    if (meta.rank > g.rank) { g.rank = meta.rank; g.best = (r.status || "new").toLowerCase(); }
    by.set(c.domain, g);
  }
  return Array.from(by, ([domain, g]) => ({
    domain, name: mode(g.names) || domain, contacts: g.contacts, verified: g.verified, bestStatus: g.best, location: mode(g.locs), sector: mode(g.sectors),
  }));
}

type SortKey = "contacts" | "name" | "status";
const PAGE = 50;
const MAX_ROWS = 10_000;

/** La pantalla, sin cargar datos (la usa también la vista de desarrollo). */
export function EmpresasView({ companies, total, loading, truncated, onOpen }: {
  companies: CompanyGroup[]; total: number; loading: boolean; truncated: boolean; onOpen?: (c: CompanyGroup) => void;
}) {
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "contacts", desc: true });
  const [page, setPage] = useState(0);

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    const list = t ? companies.filter((c) => c.name.toLowerCase().includes(t) || c.domain.includes(t) || c.sector.toLowerCase().includes(t) || c.location.toLowerCase().includes(t)) : companies.slice();
    const dir = sort.desc ? -1 : 1;
    list.sort((a, b) => {
      if (sort.key === "name") return dir * a.name.localeCompare(b.name, "es");
      if (sort.key === "status") return dir * (leadStatusMeta(a.bestStatus).rank - leadStatusMeta(b.bestStatus).rank) || b.contacts - a.contacts;
      return dir * (a.contacts - b.contacts) || a.name.localeCompare(b.name, "es");
    });
    return list;
  }, [companies, q, sort]);
  useEffect(() => { setPage(0); }, [q, sort]);

  const pages = Math.max(1, Math.ceil(shown.length / PAGE));
  const view = shown.slice(page * PAGE, page * PAGE + PAGE);
  const sortBy = (key: SortKey) => setSort((s) => (s.key === key ? { key, desc: !s.desc } : { key, desc: key !== "name" }));
  const Arrow = ({ k }: { k: SortKey }) => (sort.key === k ? (sort.desc ? <ArrowDown className="h-3.5 w-3.5" /> : <ArrowUp className="h-3.5 w-3.5" />) : null);
  const th = (k: SortKey, label: string) => (
    <button type="button" onClick={() => sortBy(k)} className="inline-flex items-center gap-1 uppercase tracking-[.04em] hover:text-[#18181B] dark:hover:text-[#EFF1F5]" aria-label={`Ordenar por ${label.toLowerCase()}`}>{label}<Arrow k={k} /></button>
  );

  return (
    <div className="font-sans text-[#18181B] dark:text-[#EFF1F5]">
      <nav className="lds-tabs flex-wrap" aria-label="Empresas">
        <span className="lds-tab" aria-current="page">Empresas</span>
        <div className="ml-auto self-center"><CreditsPill /></div>
      </nav>

      <div className="pt-5">
        <div className="lds-rise flex flex-wrap items-end gap-4">
          <div className="min-w-0">
            <h1 className="text-[18px] font-normal">
              {loading && !companies.length ? <span className="text-[#71717A] dark:text-[#9FA9C2]">Cargando empresas…</span>
                : <><b className="font-semibold">{fmtNum(companies.length)}</b> {companies.length === 1 ? "empresa" : "empresas"}</>}
            </h1>
            <p className="mt-2 text-[15px] text-[#71717A] dark:text-[#9FA9C2]">
              Agrupadas por el dominio del correo de tus {fmtNum(total)} contactos{truncated ? ` (los ${fmtNum(MAX_ROWS)} más recientes)` : ""}. Pulsa una para ver sus contactos.
            </p>
          </div>
          {pages > 1 && (
            <div className="ml-auto flex items-center gap-2.5">
              <span className="border-b border-dashed border-[#A1A1AA] dark:border-[#424E6C] text-[15px] text-[#52525B] dark:text-[#B9C0D2]">{fmtNum(page * PAGE + 1)}–{fmtNum(Math.min(shown.length, (page + 1) * PAGE))} de {fmtNum(shown.length)}</span>
              <button type="button" className="lds-icon-btn" aria-label="Página anterior" disabled={page === 0} onClick={() => setPage((p) => p - 1)}><ChevronLeft className="h-4 w-4" /></button>
              <button type="button" className="lds-icon-btn" aria-label="Página siguiente" disabled={page >= pages - 1} onClick={() => setPage((p) => p + 1)}><ChevronRight className="h-4 w-4" /></button>
            </div>
          )}
        </div>

        <div className="lds-rise lds-rise-1 mt-[18px] flex flex-wrap items-center gap-2.5">
          <div className="relative min-w-[240px] flex-1 sm:max-w-[420px]">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#71717A] dark:text-[#9FA9C2]" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar empresa, dominio, sector o ciudad…" aria-label="Buscar empresas"
              className="h-10 w-full rounded-[10px] border border-[#E4E4E7] dark:border-[#323C52] bg-white dark:bg-[#161B2A] pl-10 pr-9 text-[15px] outline-none shadow-[0_1px_2px_rgba(0,0,0,.04)] placeholder:text-[#A1A1AA] dark:placeholder:text-[#7786A8] focus:border-[#C7CCFE] dark:focus:border-[#323B90] focus:shadow-[0_0_0_4px_rgba(29,51,253,.06)]" />
            {q && <button type="button" aria-label="Borrar búsqueda" onClick={() => setQ("")} className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-[#A1A1AA] dark:text-[#7786A8] hover:text-[#18181B] dark:hover:text-[#EFF1F5]"><X className="h-4 w-4" /></button>}
          </div>
        </div>

        {loading && !companies.length ? (
          <div className="mt-3 overflow-hidden rounded-[14px] border border-[#E4E4E7] dark:border-[#323C52] bg-white dark:bg-[#161B2A]" aria-hidden>
            <div className="h-[46px] border-b border-[#ECECEE] dark:border-[#323C52] bg-[#FAFAFA] dark:bg-[#111625]" />
            {Array.from({ length: 8 }, (_, i) => (
              <div key={i} className="lds-ghost flex h-[53px] items-center gap-4 border-b border-[#F1F1F3] dark:border-[#323C52] px-[18px] last:border-0" style={{ animationDelay: `${i * 60}ms` }}>
                <span className="block h-[22px] w-[22px] rounded-md bg-[#EFEFF1] dark:bg-[#232939]" /><span className="block h-2.5 w-40 rounded-full bg-[#E4E4E7] dark:bg-[#2D3549]" /><span className="block h-2.5 w-28 rounded-full bg-[#EFEFF1] dark:bg-[#232939]" />
              </div>
            ))}
          </div>
        ) : shown.length === 0 ? (
          <div className="lds-rise lds-rise-2 mt-3 rounded-[14px] border border-[#E4E4E7] dark:border-[#323C52] bg-white dark:bg-[#161B2A] px-6 py-16 text-center">
            <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-[12px] bg-[#EEF0FF] dark:bg-[#1D234E] text-[#1D33FD] dark:text-[#7B87F7]" aria-hidden><Building2 className="h-6 w-6" strokeWidth={1.9} /></span>
            <h3 className="mt-4 text-[18px] font-semibold">{q ? "Ninguna empresa coincide" : "Aún no hay empresas"}</h3>
            <p className="mx-auto mt-1 max-w-[440px] text-[15px] text-[#71717A] dark:text-[#9FA9C2]">{q ? "Prueba con otro nombre, dominio o ciudad." : "Cuando tengas contactos con correo de empresa, aparecerán aquí agrupados."}</p>
          </div>
        ) : (
          <div className="lds-rise lds-rise-2 mt-3 overflow-x-auto rounded-[14px] border border-[#E4E4E7] dark:border-[#323C52] bg-white dark:bg-[#161B2A]">
            <table className="lds-table min-w-[900px]" aria-label="Empresas">
              <thead>
                <tr>
                  <th>{th("name", "Empresa")}</th>
                  <th>Dominio</th>
                  <th>{th("contacts", "Contactos")}</th>
                  <th>Verificados</th>
                  <th>{th("status", "Mejor estado")}</th>
                  <th>Ubicación</th>
                  <th>Sector</th>
                </tr>
              </thead>
              <tbody>
                {view.map((c) => (
                  <tr key={c.domain} className="cursor-pointer" onClick={() => onOpen?.(c)} tabIndex={0} onKeyDown={(e) => { if (e.key === "Enter") onOpen?.(c); }}>
                    <td className="max-w-[280px]">
                      <span className="flex items-center gap-2.5"><CompanyLogo name={c.name} domain={c.domain} size={22} /><span className="truncate font-medium">{c.name}</span></span>
                    </td>
                    <td className="max-w-[220px] truncate text-[#3F3F46] dark:text-[#C9CFDD]">{c.domain}</td>
                    <td className="tabular-nums">{fmtNum(c.contacts)}</td>
                    <td className="tabular-nums text-[#3F3F46] dark:text-[#C9CFDD]">{c.verified ? fmtNum(c.verified) : <span className="text-[#A1A1AA] dark:text-[#7786A8]">—</span>}</td>
                    <td><StatusPill status={c.bestStatus} /></td>
                    <td className="max-w-[200px] truncate text-[#3F3F46] dark:text-[#C9CFDD]">{c.location || <span className="text-[#A1A1AA] dark:text-[#7786A8]">—</span>}</td>
                    <td className="max-w-[200px] truncate text-[#3F3F46] dark:text-[#C9CFDD]">{c.sector || <span className="text-[#A1A1AA] dark:text-[#7786A8]">—</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export default function Empresas() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const href = useAppHref();
  const [rows, setRows] = useState<ContactRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [truncated, setTruncated] = useState(false);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);

  useEffect(() => {
    if (!user) { setLoading(false); return; }
    let off = false;
    setLoading(true);
    setFailed(false);
    (async () => {
      const all: ContactRow[] = [];
      for (let from = 0; from < MAX_ROWS; from += 1000) {
        const { data, error } = await supabase.from("leads").select("id, email, status, verification_status, custom_fields")
          .eq("user_id", user.id).order("created_at", { ascending: false }).range(from, from + 999);
        if (off) return;
        if (error) { if (!all.length) setFailed(true); break; }
        all.push(...((data || []) as ContactRow[]));
        setRows(all.slice());
        if (!data || data.length < 1000) { setTruncated(false); break; }
        if (from + 1000 >= MAX_ROWS) setTruncated(true);
      }
      if (!off) setLoading(false);
    })();
    return () => { off = true; };
  }, [user, retry]);

  const companies = useMemo(() => groupCompanies(rows), [rows]);
  if (failed && !loading && !rows.length) return (
    <div className="mx-auto max-w-[520px] rounded-[14px] border border-[#E4E4E7] dark:border-[#323C52] bg-white dark:bg-[#161B2A] px-6 py-14 text-center" role="alert">
      <h3 className="text-[18px] font-semibold">No se pudieron cargar tus empresas</h3>
      <p className="mt-1.5 text-[14.5px] text-[#71717A] dark:text-[#9FA9C2]">Puede ser un corte momentáneo de conexión.</p>
      <button type="button" className="lds-btn mt-5 px-4 py-2 text-[15px]" onClick={() => setRetry((n) => n + 1)}>Reintentar</button>
    </div>
  );
  return (
    <EmpresasView companies={companies} total={rows.length} loading={loading} truncated={truncated}
      onOpen={(c) => navigate(href(`/leads/contactos?q=${encodeURIComponent(`@${c.domain}`)}`))} />
  );
}
