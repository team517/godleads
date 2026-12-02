// Procesamiento de leads (02-12-2026), según el diseño: enlace de búsqueda de Apollo + número de leads
// (1k–50k) + nombre del archivo → "Procesar"; debajo, el historial con su estado y los créditos usados.
// Se paga en CRÉDITOS (1 crédito = 1 lead), no en monedas. El servicio que lee Apollo aún no está
// conectado: "Procesar" valida todo pero no cobra ni crea nada hasta que se conecte.
import { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarDays, CheckCircle2, Clock, ExternalLink, FileText, Layers, Link2, Loader2, MoreHorizontal, Play, Plus, Search, Users, XCircle } from "lucide-react";
import { toast } from "sonner";
import { useSearchParams } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Input } from "@/components/ui/input";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { fmtNum } from "@/lib/coins";
import { COSTE_LEAD, LEADS_MAX, LEADS_MIN, esEnlaceApollo, notifyCreditsChanged, openCreditStore, useCreditStatus } from "@/lib/credits";
import goldCoin from "@/assets/credit-coin.webp";

/** El servicio que lee las búsquedas de Apollo aún no está conectado (cambiar a true al conectarlo). */
export const APOLLO_PROCESSING_ENABLED = false;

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

const STATUS: Record<LeadJob["status"], { label: string; cls: string; Icon: typeof CheckCircle2 }> = {
  completed: { label: "Completado", cls: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300", Icon: CheckCircle2 },
  processing: { label: "Procesando", cls: "bg-violet-50 text-violet-700 dark:bg-violet-500/10 dark:text-violet-300", Icon: Loader2 },
  queued: { label: "En cola", cls: "bg-slate-100 text-slate-600 dark:bg-muted dark:text-muted-foreground", Icon: Clock },
  failed: { label: "Fallido", cls: "bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300", Icon: XCircle },
};

const CARD = "rounded-2xl border border-[#ebe8f8] bg-white shadow-[0_1px_2px_rgba(16,24,64,.04)] dark:border-border dark:bg-card";

function Stat({ icon, value, label, tone }: { icon: React.ReactNode; value: string; label: string; tone: string }) {
  return (
    <div className={`${CARD} flex min-w-0 items-center gap-3 px-4 py-3.5`}>
      <span className={`flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl ${tone}`}>{icon}</span>
      <div className="min-w-0"><p className="whitespace-nowrap text-[22px] font-extrabold leading-none tracking-tight text-[#0b1040] dark:text-foreground">{value}</p>
        <p className="mt-1.5 truncate whitespace-nowrap text-[13px] text-slate-500 dark:text-muted-foreground" title={label}>{label}</p></div>
    </div>
  );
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
    if (!user) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const { data } = await (supabase as any).from("lead_processing_jobs").select("*").eq("user_id", user.id).order("created_at", { ascending: false }).limit(500);
    setJobs((data || []) as LeadJob[]);
  }, [user]);
  useEffect(() => { void load(); }, [load]);

  // Vuelta de Stripe tras comprar créditos (?creditos=ok): el webhook los suma en unos segundos.
  const [params, setParams] = useSearchParams();
  useEffect(() => {
    if (params.get("creditos") !== "ok") return;
    const next = new URLSearchParams(params); next.delete("creditos"); setParams(next, { replace: true });
    const before = credits?.credits ?? null;
    toast.success("Pago recibido", { description: "Estamos sumando tus créditos. Tardan unos segundos." });
    const timers = [2000, 5000, 10000, 20000].map((ms) => setTimeout(() => {
      notifyCreditsChanged(); void refresh().then((st) => { if (st && before !== null && st.credits > before) toast.success(`Ya tienes ${fmtNum(st.credits)} créditos`); });
    }, ms));
    return () => timers.forEach(clearTimeout);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params]);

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
    if (!enough) { toast.error(`Necesitas ${fmtNum(cost)} créditos y tienes ${fmtNum(credits?.credits || 0)}.`, { action: { label: "Comprar créditos", onClick: openCreditStore } }); return; }
    if (!APOLLO_PROCESSING_ENABLED) {
      toast.info("El procesamiento de búsquedas de Apollo se activa muy pronto.", { description: "No se ha cobrado nada. Tus créditos siguen intactos." });
      return;
    }
    setBusy(true);
    try {
      const { data, error } = await supabase.functions.invoke("lead-processing", { body: { action: "start", apollo_url: url.trim(), requested: n, file_name: fileName.trim() } });
      if (error || (data as { error?: string })?.error) throw new Error((data as { error?: string })?.error || error?.message);
      toast.success("Procesamiento en marcha", { description: `${fmtNum(n)} leads · ${fmtNum(cost)} créditos.` });
      setUrl(""); setLeads(""); setFileName("");
      void refresh(); void load();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };

  const fmtDate = (s: string) => new Date(s).toLocaleDateString("es-ES", { day: "2-digit", month: "2-digit", year: "2-digit" });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-[300px] flex-1 items-center gap-4">
          <span className={`${CARD} flex h-14 w-14 items-center justify-center text-violet-600`}><Users className="h-7 w-7" /></span>
          <div>
            <h2 className="font-display text-[22px] font-bold tracking-[-0.03em] text-[#0b1040] dark:text-foreground sm:text-[26px]">Procesamiento de leads</h2>
            <p className="text-[14px] text-slate-500 dark:text-muted-foreground">Saca y procesa tus búsquedas de Apollo con Funnyleads. Se paga con créditos: 1 crédito = 1 lead.</p>
          </div>
        </div>
        <div className="grid w-full grid-cols-1 gap-3 sm:grid-cols-3 2xl:w-auto 2xl:grid-cols-[repeat(3,minmax(210px,auto))]">
          <Stat icon={<Users className="h-5 w-5" />} value={fmtK(stats.processed)} label="Leads procesados" tone="bg-violet-50 text-violet-600 dark:bg-violet-500/10" />
          <Stat icon={<Layers className="h-5 w-5" />} value="1k – 50k" label="Rango disponible" tone="bg-indigo-50 text-indigo-600 dark:bg-indigo-500/10" />
          <Stat icon={<CheckCircle2 className="h-5 w-5" />} value={stats.rate === null ? "—" : `${stats.rate}%`} label="Procesamientos exitosos" tone="bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10" />
        </div>
      </div>

      <div className={`${CARD} p-4 sm:p-5`}>
        <div className="grid items-end gap-4 lg:grid-cols-[auto_1.2fr_1fr_1fr_auto]">
          <span className="hidden h-11 w-11 items-center justify-center rounded-xl bg-violet-50 text-violet-600 dark:bg-violet-500/10 lg:flex"><Link2 className="h-5 w-5" /></span>
          <label className="space-y-1.5">
            <span className="text-[13px] font-semibold text-[#0b1040] dark:text-foreground">Apollo Link<span className="text-violet-600">*</span></span>
            <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://app.apollo.io/#/people" inputMode="url" aria-label="Enlace de búsqueda de Apollo"
              className={`h-11 rounded-xl ${url && !esEnlaceApollo(url) ? "border-amber-400 focus-visible:ring-amber-300" : ""}`} />
          </label>
          <label className="space-y-1.5">
            <span className="flex items-center gap-1.5 text-[13px] font-semibold text-[#0b1040] dark:text-foreground"><Users className="h-3.5 w-3.5 text-violet-600" /> Número de leads</span>
            <div className="relative">
              <Input value={leads} onChange={(e) => setLeads(e.target.value.replace(/[^\d.]/g, ""))} placeholder="1.000" inputMode="numeric" aria-label="Número de leads"
                className="h-11 rounded-xl pr-28 text-[16px] font-bold text-amber-600 placeholder:font-normal placeholder:text-slate-400" />
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-[13px] text-slate-500">1k – 50k leads</span>
            </div>
          </label>
          <label className="space-y-1.5">
            <span className="flex items-center gap-1.5 text-[13px] font-semibold text-[#0b1040] dark:text-foreground"><FileText className="h-3.5 w-3.5 text-violet-600" /> Nombre del archivo</span>
            <Input value={fileName} onChange={(e) => setFileName(e.target.value.slice(0, 120))} placeholder="Leads de ferias · diciembre" className="h-11 rounded-xl" aria-label="Nombre del archivo" />
          </label>
          <button type="button" onClick={() => void submit()} disabled={busy}
            className="flex h-11 items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-indigo-600 px-7 text-[15px] font-semibold text-white shadow-md shadow-violet-500/30 transition hover:brightness-110 disabled:opacity-60">
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4 fill-current" />} Procesar
          </button>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[13px] text-slate-500 dark:text-muted-foreground">
          <span className="flex items-center gap-1.5"><img src={goldCoin} alt="" className="h-4 w-4" />
            {n > 0 ? <>Costará <b className="text-[#0b1040] dark:text-foreground">{fmtNum(cost)} créditos</b></> : "1 crédito por lead"}
            {credits && <> · tienes <b className={`${enough || !n ? "text-[#0b1040] dark:text-foreground" : "text-red-600"}`}>{credits.free ? "ilimitados" : fmtNum(credits.credits)}</b></>}
          </span>
          {!credits?.free && <button type="button" onClick={openCreditStore} className="inline-flex items-center gap-1 font-semibold text-violet-700 hover:underline dark:text-violet-300"><Plus className="h-3.5 w-3.5" /> Comprar créditos</button>}
          {!APOLLO_PROCESSING_ENABLED && <span className="rounded-md bg-amber-50 px-2 py-0.5 font-medium text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">Se activa muy pronto · no se cobra nada hasta entonces</span>}
        </div>
      </div>

      <div className={`${CARD} overflow-hidden`}>
        <div className="flex flex-col gap-3 border-b border-[#f0eef9] p-3 sm:flex-row sm:items-center sm:justify-between dark:border-border">
          <div className="relative w-full sm:max-w-sm">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar archivo, enlace o estado..." className="h-10 rounded-xl pl-9" aria-label="Buscar" />
          </div>
          <Select value={range} onValueChange={setRange}>
            <SelectTrigger className="h-10 w-full rounded-xl sm:w-[200px]" aria-label="Fechas"><CalendarDays className="mr-2 h-4 w-4 text-slate-500" /><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas las fechas</SelectItem><SelectItem value="7">Últimos 7 días</SelectItem>
              <SelectItem value="30">Últimos 30 días</SelectItem><SelectItem value="90">Últimos 90 días</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[980px] text-left text-[14px]">
            <thead className="text-[13px] text-slate-500 dark:text-muted-foreground">
              <tr className="border-b border-[#f0eef9] dark:border-border">
                {["Fecha", "Nombre del archivo", "Enlace de búsqueda", "Archivo de resultados", "Estado", "Leads solicitados", "Leads enriquecidos", "Créditos deducidos", ""].map((h) => (
                  <th key={h} className="whitespace-nowrap px-4 py-3 font-semibold">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {jobs === null ? (
                <tr><td colSpan={9} className="py-14 text-center"><Loader2 className="mx-auto h-5 w-5 animate-spin text-slate-400" /></td></tr>
              ) : shown.length === 0 ? (
                <tr><td colSpan={9} className="px-4 py-14 text-center">
                  <p className="font-semibold text-[#0b1040] dark:text-foreground">{jobs.length ? "No hay procesamientos con ese filtro" : "Aún no has procesado ninguna búsqueda"}</p>
                  <p className="mt-1 text-[13px] text-slate-500 dark:text-muted-foreground">{jobs.length ? "Prueba con otra búsqueda u otras fechas." : "Pega arriba el enlace de una búsqueda de personas de Apollo, elige cuántos leads y pulsa Procesar."}</p>
                </td></tr>
              ) : shown.map((j) => {
                const st = STATUS[j.status];
                const net = Math.max(0, j.credits_charged - j.credits_refunded);
                return (
                  <tr key={j.id} className="border-b border-[#f6f5fc] last:border-0 hover:bg-violet-50/30 dark:border-border dark:hover:bg-muted/30">
                    <td className="whitespace-nowrap px-4 py-3 text-slate-600 dark:text-muted-foreground">{fmtDate(j.created_at)}</td>
                    <td className="max-w-[200px] truncate px-4 py-3 font-medium text-[#0b1040] dark:text-foreground" title={j.file_name}>{j.file_name}</td>
                    <td className="max-w-[240px] truncate px-4 py-3 text-slate-600 dark:text-muted-foreground" title={j.apollo_url}>{j.apollo_url}</td>
                    <td className="px-4 py-3">
                      {j.result_list_id && j.status === "completed"
                        ? <button type="button" onClick={() => onOpenList?.(j.result_list_id!)} className="inline-flex items-center gap-1.5 rounded-lg bg-amber-50 px-2.5 py-1 text-[13px] font-semibold text-amber-700 hover:bg-amber-100 dark:bg-amber-500/10 dark:text-amber-300"><ExternalLink className="h-3.5 w-3.5" /> Archivo de resultados</button>
                        : <span className="text-[13px] text-slate-400">—</span>}
                    </td>
                    <td className="px-4 py-3"><span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[13px] font-semibold ${st.cls}`}><st.Icon className={`h-3.5 w-3.5 ${j.status === "processing" ? "animate-spin" : ""}`} /> {st.label}</span></td>
                    <td className="px-4 py-3 tabular-nums">{fmtNum(j.requested)}</td>
                    <td className="px-4 py-3 tabular-nums">{fmtNum(j.enriched)}</td>
                    <td className="px-4 py-3 tabular-nums">{fmtNum(net)}</td>
                    <td className="px-2 py-3 text-right">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild><button type="button" aria-label="Más opciones" className="rounded-lg p-1.5 text-slate-500 hover:bg-muted"><MoreHorizontal className="h-4 w-4" /></button></DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => { void navigator.clipboard?.writeText(j.apollo_url); toast.success("Enlace copiado"); }}>Copiar enlace de búsqueda</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => { setUrl(j.apollo_url); setLeads(String(j.requested)); setFileName(`${j.file_name} (2)`); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Repetir búsqueda</DropdownMenuItem>
                          {j.result_list_id && <DropdownMenuItem onClick={() => onOpenList?.(j.result_list_id!)}>Ver los leads</DropdownMenuItem>}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
