// Procesamiento de leads (02-12-2026), según el diseño: enlace de búsqueda de Apollo + número de leads
// (1k–50k) + nombre del archivo → "Procesar"; debajo, el historial con su estado y los créditos usados.
// Se paga en CRÉDITOS (1 crédito = 1 lead), no en monedas. El servicio que lee Apollo aún no está
// conectado: "Procesar" valida todo pero no cobra ni crea nada hasta que se conecte.
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowRight, CalendarDays, CheckCircle2, Clock, FileText, Info, Loader2, MoreHorizontal, Play, Plus, Search, Users, XCircle } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { fmtNum, notifyCoinsChanged } from "@/lib/coins";
import { COSTE_LEAD, LEADS_MAX, LEADS_MIN, esEnlaceApollo, notifyCreditsChanged, openCreditStore, useCreditStatus } from "@/lib/credits";
import "./leads-diseno.css";

/** Los pedidos los prepara el equipo (Mensajes › Pedidos de leads). */
export const APOLLO_PROCESSING_ENABLED = true;

export interface LeadJob {
  id: string; apollo_url: string; file_name: string; requested: number; status: "queued" | "processing" | "completed" | "failed";
  enriched: number; credits_charged: number; credits_refunded: number; result_list_id: string | null; result_path: string | null;
  error: string | null; created_at: string;
}

/** "0k" / "12k" / "1,5k" para las cifras de arriba. */
export function fmtK(n: number): string {
  if (n < 1000) return String(n);
  const k = n / 1000;
  return `${k.toLocaleString("es-ES", { maximumFractionDigits: k < 10 && !Number.isInteger(k) ? 1 : 0 })}k`;
}

/** Comprueba el formulario. Devuelve el problema o null. */
export function processingProblem(url: string, leads: number, fileName: string): string | null {
  if (!url.trim()) return "Pega el enlace de tu búsqueda de Apollo.";
  if (!esEnlaceApollo(url)) return "El enlace tiene que ser una búsqueda de personas de Apollo (empieza por https://app.apollo.io/#/people).";
  if (!Number.isInteger(leads) || leads < LEADS_MIN || leads > LEADS_MAX) return `El número de leads va de ${fmtNum(LEADS_MIN)} a ${fmtNum(LEADS_MAX)}.`;
  if (!fileName.trim()) return "Ponle un nombre al archivo.";
  return null;
}

const STATUS: Record<LeadJob["status"], { label: string; fg: string; bg: string; Icon: typeof CheckCircle2 }> = {
  completed: { label: "Completado", fg: "var(--dk-f-0c7a4b)", bg: "var(--dk-b-e7f6ee)", Icon: CheckCircle2 },
  processing: { label: "Procesando", fg: "var(--dk-f-1d33fd)", bg: "var(--dk-b-eef0ff)", Icon: Loader2 },
  queued: { label: "Pendiente", fg: "var(--dk-f-52525b)", bg: "var(--dk-b-f4f4f5)", Icon: Clock },
  failed: { label: "No se pudo", fg: "var(--dk-f-b91c1c)", bg: "var(--dk-b-fee2e2)", Icon: XCircle },
};



/** Lo que trae una carpeta de resultados → CSV (correo + todas las columnas). Puro. */
export function leadsToCsv(leads: { email: string; custom_fields?: Record<string, unknown> | null }[]): string {
  const cols: string[] = [];
  for (const l of leads) for (const k of Object.keys(l.custom_fields || {})) if (!cols.includes(k)) cols.push(k);
  const esc = (v: unknown) => { const t = String(v ?? ""); return /[",\n\r;]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const lines = [["email", ...cols].map(esc).join(",")];
  for (const l of leads) lines.push([l.email, ...cols.map((c) => (l.custom_fields || {})[c] ?? "")].map(esc).join(","));
  return "\ufeff" + lines.join("\r\n");
}

export function LeadProcessing({ onOpenList }: { onOpenList?: (listId: string) => void }) {
  const { user } = useAuth();
  const { status: credits, refresh } = useCreditStatus(!!user);
  const [jobs, setJobs] = useState<LeadJob[] | null>(null);
  const [url, setUrl] = useState("");
  const [leads, setLeads] = useState("");
  const [fileName, setFileName] = useState("");
  const [busy, setBusy] = useState(false);
  const [q, setQ] = useState("");
  const [range, setRange] = useState("all");

  const load = useCallback(async () => {
    // Sin sesión solo en las vistas de desarrollo (/_diseno/…): se enseña vacío en vez de cargando.
    if (!user) { if (import.meta.env.DEV && window.location.pathname.startsWith("/_diseno")) setJobs([]); return; }
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data } = await (supabase as any).from("lead_processing_jobs").select("*").eq("user_id", user.id).order("created_at", { ascending: false }).limit(500);
    setJobs((data || []) as LeadJob[]);
  }, [user]);
  useEffect(() => { void load(); }, [load]);
  const hasOpen = !!jobs?.some((j) => j.status === "queued" || j.status === "processing");
  useEffect(() => {
    if (!hasOpen) return;
    const t = setInterval(() => { void load(); }, 30_000);
    return () => clearInterval(t);
  }, [hasOpen, load]);


  const n = Number(String(leads).replace(/\D/g, "")) || 0;
  const cost = n * COSTE_LEAD;
  const enough = !!credits && (credits.free || credits.credits >= cost);
  const problem = processingProblem(url, n, fileName);

  const stats = useMemo(() => {
    const list = jobs || [];
    const done = list.filter((j) => j.status === "completed" || j.status === "failed");
    const ok = done.filter((j) => j.status === "completed").length;
    return { processed: list.reduce((s, j) => s + (j.enriched || 0), 0), rate: done.length ? Math.round((ok / done.length) * 100) : null };
  }, [jobs]);

  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    const since = range === "7" ? Date.now() - 7 * 864e5 : range === "30" ? Date.now() - 30 * 864e5 : range === "90" ? Date.now() - 90 * 864e5 : 0;
    return (jobs || []).filter((j) => (!since || Date.parse(j.created_at) >= since)
      && (!t || j.file_name.toLowerCase().includes(t) || j.apollo_url.toLowerCase().includes(t) || STATUS[j.status].label.toLowerCase().includes(t)));
  }, [jobs, q, range]);

  const submit = async () => {
    if (problem) { toast.error(problem); return; }
    if (!enough) { toast.error(`Te faltan coins: necesitas ${fmtNum(cost)} y tienes ${fmtNum(credits?.credits || 0)}.`, { action: { label: "Comprar coins", onClick: openCreditStore } }); return; }
    if (!APOLLO_PROCESSING_ENABLED) {
      toast.info("El procesamiento de búsquedas de Apollo se activa muy pronto.", { description: "No se ha cobrado nada. Tus coins siguen intactos." });
      return;
    }
    setBusy(true);
    try {
      const { data, error } = await supabase.functions.invoke("lead-processing", { body: { action: "start", apollo_url: url.trim(), requested: n, file_name: fileName.trim() } });
      let msg = (data as { error?: string } | null)?.error;
      if (error && !msg) {
        try { const ctx = (error as { context?: Response }).context; const j = ctx ? await ctx.json() : null; msg = j?.error; } catch { /* sin cuerpo */ }
        msg = msg || error.message;
      }
      if (msg) throw new Error(msg);
      toast.success("Pedido creado", { description: `${fmtNum(n)} leads${credits?.free ? "" : ` · ${fmtNum(cost)} coins`}. Te aparecerá aquí y en Listas cuando esté listo.` });
      setUrl(""); setLeads(""); setFileName("");
      notifyCreditsChanged(); notifyCoinsChanged(); void refresh(); void load();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };

  const [downloading, setDownloading] = useState<string | null>(null);
  const download = async (j: LeadJob) => {
    if (!j.result_list_id) return;
    setDownloading(j.id);
    try {
      const all: { email: string; custom_fields: Record<string, unknown> | null }[] = [];
      for (let from = 0; ; from += 1000) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const { data, error } = await (supabase as any).from("leads").select("email, custom_fields").eq("list_id", j.result_list_id).order("created_at").order("id").range(from, from + 999);
        if (error) throw new Error(error.message);
        all.push(...(data || []));
        if (!data || data.length < 1000) break;
      }
      if (!all.length) { toast.error("Esta lista ya no tiene leads (puede que se hayan borrado en Listas)."); return; }
      const blob = new Blob([leadsToCsv(all)], { type: "text/csv;charset=utf-8" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = `${j.file_name.replace(/[\\/:*?"<>|]+/g, " ").trim() || "leads"}.csv`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      toast.success(`${fmtNum(all.length)} leads descargados`);
    } catch (e) { toast.error(`No se pudo descargar: ${(e as Error).message}`); } finally { setDownloading(null); }
  };

  const fmtDate = (s: string) => new Date(s).toLocaleDateString("es-ES", { day: "2-digit", month: "2-digit", year: "2-digit" });
  const urlBad = !!url && !esEnlaceApollo(url);

  return (
    <div className="font-sans text-[#18181B] dark:text-[#EFF1F5]">
      {/* Portada (diseño «Buscar»): ¿A quién quieres vender? + la caja con el enlace de Apollo */}
      <div className="mx-auto w-full max-w-[864px] pb-4 pt-9">
        <div className="lds-rise text-[14px] font-bold tracking-[.02em] text-[#1D33FD] dark:text-[#7B87F7]">PERSONAS · LEADS B2B VERIFICADOS</div>
        <h1 className="lds-rise lds-rise-1 mt-2.5 text-[32px] font-semibold leading-[1.15] tracking-[-.02em] sm:text-[40px]">¿A quién quieres vender?</h1>

        <form className={`lds-rise lds-rise-2 mt-[26px] rounded-[20px] border bg-white dark:bg-[#161B2A] px-[18px] pb-3.5 pt-[18px] shadow-[0_1px_2px_rgba(0,0,0,.04)] transition-[border-color,box-shadow] focus-within:shadow-[0_0_0_4px_rgba(29,51,253,.06)] ${urlBad ? "border-amber-400 dark:border-[#F5CA5C]" : "border-[#E4E4E7] dark:border-[#323C52] focus-within:border-[#C7CCFE] dark:focus-within:border-[#323B90]"}`}
          onSubmit={(e) => { e.preventDefault(); void submit(); }}>
          <label htmlFor="lds-apollo" className="sr-only">Enlace de búsqueda de Apollo</label>
          <textarea id="lds-apollo" rows={2} value={url} onChange={(e) => setUrl(e.target.value.replace(/\s*\n\s*/g, ""))} inputMode="url" spellCheck={false}
            onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void submit(); } }}
            placeholder="Pega aquí el enlace de tu búsqueda de personas de Apollo (https://app.apollo.io/#/people…)"
            className="block w-full resize-none border-0 bg-transparent text-[17px] leading-[1.5] text-[#18181B] dark:text-[#EFF1F5] outline-none placeholder:text-[#A1A1AA] dark:placeholder:text-[#7786A8]" />
          <div className="mt-2.5 flex flex-wrap items-center gap-2.5">
            <label className="flex h-10 items-center gap-2 rounded-[10px] border border-[#E4E4E7] dark:border-[#323C52] bg-white dark:bg-[#161B2A] pl-3 pr-3 focus-within:border-[#C7CCFE] dark:focus-within:border-[#323B90]">
              <Users className="h-4 w-4 flex-shrink-0 text-[#71717A] dark:text-[#9FA9C2]" />
              <input value={leads} onChange={(e) => setLeads(e.target.value.replace(/[^\d.]/g, ""))} placeholder="1.000" inputMode="numeric" aria-label="Número de leads"
                className="w-[70px] bg-transparent text-[15px] font-semibold outline-none placeholder:font-normal placeholder:text-[#A1A1AA] dark:placeholder:text-[#7786A8]" />
              <span className="text-[13px] text-[#71717A] dark:text-[#9FA9C2]">leads</span>
            </label>
            <label className="flex h-10 min-w-[200px] flex-1 items-center gap-2 rounded-[10px] border border-[#E4E4E7] dark:border-[#323C52] bg-white dark:bg-[#161B2A] px-3 focus-within:border-[#C7CCFE] dark:focus-within:border-[#323B90] sm:max-w-[300px]">
              <FileText className="h-4 w-4 flex-shrink-0 text-[#71717A] dark:text-[#9FA9C2]" />
              <input value={fileName} onChange={(e) => setFileName(e.target.value.slice(0, 120))} placeholder="Nombre del archivo" aria-label="Nombre del archivo"
                className="min-w-0 flex-1 bg-transparent text-[15px] outline-none placeholder:text-[#A1A1AA] dark:placeholder:text-[#7786A8]" />
            </label>
            <button type="submit" disabled={busy}
              className="ml-auto flex items-center gap-2 rounded-[12px] bg-[#1D33FD] px-[18px] py-[11px] text-[15px] font-semibold text-white transition-[background-color,box-shadow] hover:bg-[#1527D9] hover:shadow-[0_8px_20px_-10px_rgba(29,51,253,.7)] disabled:opacity-70">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />} Procesar
            </button>
          </div>
        </form>
        <div className="lds-rise lds-rise-2 mt-2.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13.5px] text-[#71717A] dark:text-[#9FA9C2]">
          <Info className="h-[15px] w-[15px] flex-shrink-0" strokeWidth={2} />
          {urlBad ? <span className="text-amber-700 dark:text-[#F6AB73]">Tiene que ser una búsqueda de personas de Apollo (empieza por https://app.apollo.io/#/people).</span>
            : <span>{n > 0 ? <>Costará <b className="font-semibold text-[#18181B] dark:text-[#EFF1F5]">{fmtNum(cost)} coins</b></> : "1 coin = 1 lead, de 1.000 a 50.000"}
              {credits && <> · tienes <b className={`font-semibold ${!credits.free && n > 0 && !enough ? "text-red-600 dark:text-[#EB8484]" : "text-[#18181B] dark:text-[#EFF1F5]"}`}>{credits.free ? "coins ilimitados" : `${fmtNum(credits.credits)} coins`}</b></>}
              {APOLLO_PROCESSING_ENABLED ? " · si salen menos leads, te devolvemos los coins." : " · se activa muy pronto, no se cobra nada hasta entonces."}</span>}
          {credits && !credits.free && <button type="button" onClick={openCreditStore} className="inline-flex items-center gap-1 font-semibold text-[#1D33FD] dark:text-[#7B87F7] hover:underline"><Plus className="h-3.5 w-3.5" /> Comprar coins</button>}
        </div>
      </div>

      {/* Tus pedidos */}
      <div className="lds-rise lds-rise-3 mx-auto w-full max-w-[864px] pb-10 pt-8">
        <div className="flex flex-wrap items-center gap-3">
          <div className="text-[15px] text-[#52525B] dark:text-[#B9C0D2]">
            <b className="font-bold tracking-[.02em]">TUS PEDIDOS</b>
            {jobs && jobs.length > 0 && <> · {fmtK(stats.processed)} leads procesados{stats.rate !== null ? ` · ${stats.rate}% con éxito` : ""}</>}
          </div>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#71717A] dark:text-[#9FA9C2]" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar pedido o estado…" aria-label="Buscar pedidos"
                className="h-10 w-[230px] rounded-[10px] border border-[#E4E4E7] dark:border-[#323C52] bg-white dark:bg-[#161B2A] pl-9 pr-3 text-[14px] outline-none placeholder:text-[#A1A1AA] dark:placeholder:text-[#7786A8] focus:border-[#C7CCFE] dark:focus:border-[#323B90]" />
            </div>
            <Select value={range} onValueChange={setRange}>
              <SelectTrigger className="h-10 w-[180px] rounded-[10px] border-[#E4E4E7] dark:border-[#323C52] bg-white dark:bg-[#161B2A] text-[14px]" aria-label="Fechas"><CalendarDays className="mr-2 h-4 w-4 text-[#71717A] dark:text-[#9FA9C2]" /><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Todas las fechas</SelectItem><SelectItem value="7">Últimos 7 días</SelectItem>
                <SelectItem value="30">Últimos 30 días</SelectItem><SelectItem value="90">Últimos 90 días</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {jobs === null ? (
          <div className="mt-3.5 flex flex-col gap-2.5">{[0, 1].map((i) => <div key={i} className="lds-ghost h-[64px] rounded-[18px] bg-[#F4F4F5] dark:bg-[#232939]" />)}</div>
        ) : shown.length === 0 ? (
          <div className="mt-3.5 rounded-[18px] bg-[#F4F4F5] dark:bg-[#232939] px-[22px] py-[18px]">
            <div className="text-[18px] font-semibold leading-[1.35]">{jobs.length ? "No hay pedidos con ese filtro" : "Aún no has pedido leads"}</div>
            <div className="mt-0.5 text-[15px] text-[#71717A] dark:text-[#9FA9C2]">{jobs.length ? "Prueba con otra búsqueda u otras fechas." : "Pega arriba el enlace de una búsqueda de personas de Apollo, elige cuántos leads y pulsa Procesar."}</div>
          </div>
        ) : (
          <div className="mt-3.5 overflow-x-auto rounded-[14px] border border-[#E4E4E7] dark:border-[#323C52] bg-white dark:bg-[#161B2A]">
            <table className="lds-table min-w-[960px]">
              <thead>
                <tr>
                  <th>Fecha <ArrowDown className="ml-1 inline h-3 w-3" /></th><th>Nombre</th><th>Estado</th><th>Solicitados</th><th>Enriquecidos</th><th>Coins</th><th>Resultados</th><th className="w-12" aria-label="Acciones" />
                </tr>
              </thead>
              <tbody>
                {shown.map((j) => {
                  const st = STATUS[j.status];
                  const net = Math.max(0, j.credits_charged - j.credits_refunded);
                  return (
                    <tr key={j.id}>
                      <td className="text-[#3F3F46] dark:text-[#C9CFDD]">{fmtDate(j.created_at)}</td>
                      <td className="max-w-[260px]">
                        <span className="block truncate font-medium" title={j.file_name}>{j.file_name}</span>
                        <span className="block max-w-[260px] truncate text-[12.5px] text-[#71717A] dark:text-[#9FA9C2]" title={j.apollo_url}>{j.apollo_url}</span>
                      </td>
                      <td>
                        <span title={j.error || undefined} className="inline-flex items-center gap-1 whitespace-nowrap rounded-md px-1.5 py-px text-[11.5px] font-semibold" style={{ color: st.fg, background: st.bg }}>
                          <st.Icon className={`h-3 w-3 ${j.status === "processing" ? "animate-spin" : ""}`} /> {st.label}
                        </span>
                        {j.credits_refunded > 0 && <span className="mt-1 block text-[12px] text-[#0C7A4B] dark:text-[#74F1BC]">+{fmtNum(j.credits_refunded)} coins devueltos</span>}
                      </td>
                      <td className="tabular-nums">{fmtNum(j.requested)}</td>
                      <td className="tabular-nums">{fmtNum(j.enriched)}</td>
                      <td className="tabular-nums">{fmtNum(net)}</td>
                      <td>
                        {j.result_list_id && j.status === "completed"
                          ? <button type="button" onClick={() => void download(j)} disabled={downloading === j.id} title="Descargar los leads en CSV" className="lds-btn px-2.5 py-1 text-[13px]">{downloading === j.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ArrowRight className="h-3.5 w-3.5" />} Descargar</button>
                          : <span className="text-[#A1A1AA] dark:text-[#7786A8]">—</span>}
                      </td>
                      <td className="!px-2 text-right">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild><button type="button" aria-label="Más opciones" className="rounded-lg p-1.5 text-[#52525B] dark:text-[#B9C0D2] hover:bg-[#F4F4F5] dark:hover:bg-[#232939]"><MoreHorizontal className="h-[18px] w-[18px]" /></button></DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="font-sans">
                            <DropdownMenuItem onClick={() => { void navigator.clipboard?.writeText(j.apollo_url); toast.success("Enlace copiado"); }}>Copiar enlace de búsqueda</DropdownMenuItem>
                            <DropdownMenuItem onClick={() => { setUrl(j.apollo_url); setLeads(String(j.requested)); setFileName(`${j.file_name} (2)`); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Repetir búsqueda</DropdownMenuItem>
                            {j.result_list_id && j.status === "completed" && <DropdownMenuItem onClick={() => void download(j)}>Descargar CSV</DropdownMenuItem>}
                            {j.result_list_id && <DropdownMenuItem onClick={() => onOpenList?.(j.result_list_id!)}>Ver en Listas</DropdownMenuItem>}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
