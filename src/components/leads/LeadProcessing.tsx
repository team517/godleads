// Procesamiento de leads (02-12-2026), según el diseño: enlace de búsqueda de Apollo + número de leads
// (1k–50k) + nombre del archivo → "Procesar"; debajo, el historial con su estado y los créditos usados.
// Se paga en CRÉDITOS (1 crédito = 1 lead), no en monedas. El servicio que lee Apollo aún no está
// conectado: "Procesar" valida todo pero no cobra ni crea nada hasta que se conecte.
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowRight, CalendarDays, CheckCircle2, Clock, FileText, Layers, Link2, Loader2, MoreHorizontal, Play, Plus, Search, Users, XCircle, Zap } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Input } from "@/components/ui/input";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { fmtNum } from "@/lib/coins";
import { COSTE_LEAD, LEADS_MAX, LEADS_MIN, esEnlaceApollo, notifyCreditsChanged, openCreditStore, useCreditStatus } from "@/lib/credits";
import goldCoin from "@/assets/credit-coin.webp";
import leadsHero from "@/assets/leads-hero.webp";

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

const STATUS: Record<LeadJob["status"], { label: string; cls: string; Icon: typeof CheckCircle2 }> = {
  completed: { label: "Completado", cls: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300", Icon: CheckCircle2 },
  processing: { label: "Procesando", cls: "bg-violet-50 text-violet-700 dark:bg-violet-500/10 dark:text-violet-300", Icon: Loader2 },
  queued: { label: "Pendiente", cls: "bg-slate-100 text-slate-600 dark:bg-muted dark:text-muted-foreground", Icon: Clock },
  failed: { label: "No se pudo", cls: "bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300", Icon: XCircle },
};


function Stat({ icon, value, label, tone }: { icon: React.ReactNode; value: string; label: string; tone: string }) {
  return (
    <div className="flex min-w-0 items-center gap-4 rounded-[20px] border border-[#ebe8f8] bg-white/95 px-5 py-4 shadow-[0_10px_28px_-20px_rgba(110,88,241,.6)] dark:border-border dark:bg-card">
      <span className={`flex h-12 w-12 flex-shrink-0 items-center justify-center rounded-2xl ${tone}`}>{icon}</span>
      <div className="min-w-0"><p className="whitespace-nowrap text-[26px] font-extrabold leading-none tracking-tight text-[#0b1040] dark:text-foreground">{value}</p>
        <p className="mt-1.5 truncate whitespace-nowrap text-[14.5px] text-slate-600 dark:text-muted-foreground" title={label}>{label}</p></div>
    </div>
  );
}

/** Dibujo de la cabecera (el del diseño): ficha, Apollo.io y Funnyleads, con los bordes fundidos. */
function HeroArt() {
  return (
    <img src={leadsHero} alt="" aria-hidden draggable={false}
      className="pointer-events-none absolute -top-10 -right-4 hidden w-[480px] select-none xl:block 2xl:w-[560px]"
      style={{ WebkitMaskImage: "radial-gradient(ellipse 66% 62% at 56% 52%, #000 48%, transparent 98%)", maskImage: "radial-gradient(ellipse 66% 62% at 56% 52%, #000 48%, transparent 98%)" }} />
  );
}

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
    if (!user) return;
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
    if (!enough) { toast.error(`Necesitas ${fmtNum(cost)} créditos y tienes ${fmtNum(credits?.credits || 0)}.`, { action: { label: "Comprar créditos", onClick: openCreditStore } }); return; }
    if (!APOLLO_PROCESSING_ENABLED) {
      toast.info("El procesamiento de búsquedas de Apollo se activa muy pronto.", { description: "No se ha cobrado nada. Tus créditos siguen intactos." });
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
      toast.success("Pedido creado", { description: `${fmtNum(n)} leads${credits?.free ? "" : ` · ${fmtNum(cost)} créditos`}. Te aparecerá aquí y en Contactos cuando esté listo.` });
      setUrl(""); setLeads(""); setFileName("");
      notifyCreditsChanged(); void refresh(); void load();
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
      if (!all.length) { toast.error("Esta carpeta ya no tiene leads (puede que se hayan borrado en Contactos)."); return; }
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
  const INPUT = "h-12 rounded-xl border-[#e3e1f3] bg-[#fbfaff] text-[15px] shadow-none focus-visible:border-violet-400 focus-visible:ring-violet-300/40 dark:border-border dark:bg-background";

  return (
    <div className="relative space-y-6">
      {/* Cabecera: título, cifras e ilustración (Apollo → Funnyleads) */}
      <div className="relative">
        <HeroArt />
        <div className="relative flex items-start gap-4">
          <span className="flex h-14 w-14 flex-shrink-0 items-center justify-center rounded-2xl border border-[#ebe8f8] bg-white text-violet-600 shadow-[0_6px_18px_-10px_rgba(110,88,241,.5)] dark:border-border dark:bg-card"><Users className="h-7 w-7" strokeWidth={1.8} /></span>
          <div className="min-w-0 max-w-[600px]">
            <h1 className="font-display text-[28px] font-extrabold leading-tight tracking-[-0.03em] text-[#0b1040] dark:text-foreground sm:text-[36px]">Procesamiento de leads</h1>
            <p className="mt-1 text-[15.5px] leading-relaxed text-slate-600 dark:text-muted-foreground sm:text-[17px]">Saca y procesa tus búsquedas de Apollo con Funnyleads.<br className="hidden sm:block" /> Se paga con créditos: 1 crédito = 1 lead.</p>
          </div>
        </div>
        <div className="relative mt-6 grid gap-3 sm:grid-cols-3 lg:max-w-[880px]">
          <Stat icon={<Users className="h-6 w-6" strokeWidth={1.8} />} value={fmtK(stats.processed)} label="Leads procesados" tone="bg-violet-50 text-violet-600 dark:bg-violet-500/10" />
          <Stat icon={<Layers className="h-6 w-6" strokeWidth={1.8} />} value="1k – 50k" label="Rango disponible" tone="bg-indigo-50 text-indigo-600 dark:bg-indigo-500/10" />
          <Stat icon={<CheckCircle2 className="h-6 w-6" strokeWidth={1.8} />} value={stats.rate === null ? "—" : `${stats.rate}%`} label="Procesamientos exitosos" tone="bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10" />
        </div>
      </div>

      {/* Formulario */}
      <div className="rounded-[24px] border-2 border-violet-200/70 bg-white/95 p-4 shadow-[0_18px_40px_-24px_rgba(110,88,241,.45)] dark:border-border dark:bg-card sm:p-6">
        <div className="grid items-end gap-4 lg:grid-cols-[auto_1.25fr_1fr_1.1fr_auto]">
          <span className="hidden h-12 w-12 items-center justify-center rounded-2xl border border-[#ebe8f8] bg-white text-violet-600 shadow-sm dark:border-border dark:bg-background lg:flex"><Link2 className="h-5 w-5" /></span>
          <label className="block space-y-2">
            <span className="block text-[16px] font-bold text-[#0b1040] dark:text-foreground">Apollo Link<span className="text-violet-600">*</span></span>
            <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://app.apollo.io/#/people" inputMode="url" aria-label="Enlace de búsqueda de Apollo"
              className={`${INPUT} ${url && !esEnlaceApollo(url) ? "border-amber-400 focus-visible:ring-amber-300/50" : ""}`} />
          </label>
          <label className="block space-y-2">
            <span className="flex items-center gap-2 text-[16px] font-bold text-[#0b1040] dark:text-foreground"><Users className="h-[18px] w-[18px] text-violet-600" /> Número de leads</span>
            <div className="relative">
              <Input value={leads} onChange={(e) => setLeads(e.target.value.replace(/[^\d.]/g, ""))} placeholder="1.000" inputMode="numeric" aria-label="Número de leads"
                className={`${INPUT} pr-32 font-semibold text-[#0b1040] dark:text-foreground`} />
              <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-[14px] text-slate-500">1k – 50k leads</span>
            </div>
          </label>
          <label className="block space-y-2">
            <span className="flex items-center gap-2 text-[16px] font-bold text-[#0b1040] dark:text-foreground"><FileText className="h-[18px] w-[18px] text-violet-600" /> Nombre del archivo</span>
            <Input value={fileName} onChange={(e) => setFileName(e.target.value.slice(0, 120))} placeholder="Leads de ferias · diciembre" className={INPUT} aria-label="Nombre del archivo" />
          </label>
          <button type="button" onClick={() => void submit()} disabled={busy}
            className="flex h-[52px] items-center justify-center gap-2.5 rounded-2xl bg-gradient-to-r from-violet-600 to-indigo-600 px-9 text-[17px] font-bold text-white shadow-[0_12px_26px_-10px_rgba(110,88,241,.8)] transition hover:brightness-110 disabled:opacity-60">
            {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Play className="h-5 w-5" />} Procesar
          </button>
        </div>
        <div className="mt-5 flex flex-wrap items-center gap-x-5 gap-y-2 rounded-2xl bg-gradient-to-r from-amber-50 via-amber-50/70 to-orange-50/60 px-4 py-3 text-[15px] text-[#3b2f12] dark:from-amber-500/10 dark:via-amber-500/5 dark:to-transparent dark:text-amber-100">
          <span className="flex items-center gap-2"><img src={goldCoin} alt="" className="h-6 w-6" />
            {n > 0 ? <>Costará <b>{fmtNum(cost)} créditos</b></> : "1 crédito por lead"}
            {credits && <> · tienes <b className={!credits.free && n > 0 && !enough ? "text-red-600" : ""}>{credits.free ? "ilimitados" : fmtNum(credits.credits)}</b></>}
            {credits && !credits.free && <button type="button" onClick={openCreditStore} className="ml-1 inline-flex items-center gap-1 font-semibold text-violet-700 hover:underline dark:text-violet-300"><Plus className="h-3.5 w-3.5" /> Comprar</button>}
          </span>
          <span className="hidden h-6 w-px bg-amber-200 dark:bg-amber-500/30 sm:block" aria-hidden />
          <span className="flex items-center gap-2 text-amber-800 dark:text-amber-200"><Zap className="h-5 w-5 text-amber-500" />
            {APOLLO_PROCESSING_ENABLED ? "Te avisamos aquí cuando esté listo · si salen menos leads, te devolvemos los créditos." : "Se activa muy pronto · no se cobra nada hasta entonces."}
          </span>
        </div>
      </div>

      {/* Historial */}
      <div className="rounded-[24px] border border-[#ebe8f8] bg-white/95 p-3 shadow-[0_1px_2px_rgba(16,24,64,.04)] dark:border-border dark:bg-card sm:p-4">
        <div className="flex flex-col gap-3 pb-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-md">
            <Search className="absolute left-3.5 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-slate-400" />
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar archivo, enlace o estado..." className="h-11 rounded-xl border-[#e3e1f3] pl-10 text-[14.5px] dark:border-border" aria-label="Buscar" />
          </div>
          <Select value={range} onValueChange={setRange}>
            <SelectTrigger className="h-11 w-full rounded-xl border-[#e3e1f3] text-[14.5px] sm:w-[220px] dark:border-border" aria-label="Fechas"><CalendarDays className="mr-2 h-[18px] w-[18px] text-slate-500" /><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="all">Todas las fechas</SelectItem><SelectItem value="7">Últimos 7 días</SelectItem>
              <SelectItem value="30">Últimos 30 días</SelectItem><SelectItem value="90">Últimos 90 días</SelectItem>
            </SelectContent>
          </Select>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1000px] text-left text-[14px]">
            <thead>
              <tr className="bg-[#f6f5fd] text-[13.5px] text-[#1b1f45] dark:bg-muted/40 dark:text-foreground">
                {["Fecha", "Nombre del archivo", "Enlace de búsqueda", "Archivo de resultados", "Estado", "Leads solicitados", "Leads enriquecidos", "Créditos deducidos", ""].map((h, i) => (
                  <th key={h || i} className={`whitespace-nowrap px-3 py-3 font-semibold first:rounded-l-xl last:rounded-r-xl`}>
                    {h}{h === "Fecha" && <ArrowDown className="ml-1.5 inline h-3.5 w-3.5" />}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {jobs === null ? (
                <tr><td colSpan={9} className="py-14 text-center"><Loader2 className="mx-auto h-5 w-5 animate-spin text-slate-400" /></td></tr>
              ) : shown.length === 0 ? (
                <tr><td colSpan={9} className="px-4 py-16 text-center">
                  <span className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-violet-50 text-violet-600 dark:bg-violet-500/10"><Search className="h-6 w-6" /></span>
                  <p className="font-semibold text-[#0b1040] dark:text-foreground">{jobs.length ? "No hay procesamientos con ese filtro" : "Aún no has procesado ninguna búsqueda"}</p>
                  <p className="mt-1 text-[13.5px] text-slate-500 dark:text-muted-foreground">{jobs.length ? "Prueba con otra búsqueda u otras fechas." : "Pega arriba el enlace de una búsqueda de personas de Apollo, elige cuántos leads y pulsa Procesar."}</p>
                </td></tr>
              ) : shown.map((j) => {
                const st = STATUS[j.status];
                const net = Math.max(0, j.credits_charged - j.credits_refunded);
                return (
                  <tr key={j.id} className="border-b border-[#f1f0f8] last:border-0 hover:bg-violet-50/40 dark:border-border dark:hover:bg-muted/30">
                    <td className="whitespace-nowrap px-3 py-3.5 text-[#1b1f45] dark:text-foreground">{fmtDate(j.created_at)}</td>
                    <td className="max-w-[210px] truncate px-3 py-3.5 font-medium text-[#0b1040] dark:text-foreground" title={j.file_name}>{j.file_name}</td>
                    <td className="max-w-[250px] truncate px-3 py-3.5 text-slate-600 dark:text-muted-foreground" title={j.apollo_url}>{j.apollo_url}</td>
                    <td className="px-3 py-3.5">
                      {j.result_list_id && j.status === "completed"
                        ? <button type="button" onClick={() => void download(j)} disabled={downloading === j.id} title="Descargar los leads en CSV" className="inline-flex items-center gap-1.5 rounded-lg bg-orange-50 px-3 py-1 text-[13px] font-semibold text-orange-600 hover:bg-orange-100 disabled:opacity-60 dark:bg-orange-500/10 dark:text-orange-300">{downloading === j.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ArrowRight className="h-3.5 w-3.5" />} Resultados</button>
                        : <span className="text-[13px] text-slate-400">—</span>}
                    </td>
                    <td className="px-3 py-3.5">
                      <span title={j.error || undefined} className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1 text-[13px] font-semibold ${st.cls}`}><st.Icon className={`h-4 w-4 ${j.status === "processing" ? "animate-spin" : ""}`} /> {st.label}</span>
                      {j.credits_refunded > 0 && <p className="mt-1 text-[12px] text-emerald-700 dark:text-emerald-300">+{fmtNum(j.credits_refunded)} créditos devueltos</p>}
                    </td>
                    <td className="px-3 py-3.5 tabular-nums">{fmtNum(j.requested)}</td>
                    <td className="px-3 py-3.5 tabular-nums">{fmtNum(j.enriched)}</td>
                    <td className="px-3 py-3.5 tabular-nums">{fmtNum(net)}</td>
                    <td className="px-2 py-3.5 text-right">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild><button type="button" aria-label="Más opciones" className="rounded-lg p-1.5 text-violet-600 hover:bg-violet-50 dark:hover:bg-muted"><MoreHorizontal className="h-5 w-5" /></button></DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem onClick={() => { void navigator.clipboard?.writeText(j.apollo_url); toast.success("Enlace copiado"); }}>Copiar enlace de búsqueda</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => { setUrl(j.apollo_url); setLeads(String(j.requested)); setFileName(`${j.file_name} (2)`); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Repetir búsqueda</DropdownMenuItem>
                          {j.result_list_id && j.status === "completed" && <DropdownMenuItem onClick={() => void download(j)}>Descargar CSV</DropdownMenuItem>}
                          {j.result_list_id && <DropdownMenuItem onClick={() => onOpenList?.(j.result_list_id!)}>Ver en Contactos</DropdownMenuItem>}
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
