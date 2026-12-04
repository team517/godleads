import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CalendarClock, FileSpreadsheet, Loader2, PenLine, Play, Plus, Trash2, Upload, Users, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { parseCSVToObjects } from "@/lib/csv-parser";
import { findEmailStatusColumn } from "@/lib/email-status";
import { dedupeImportRows, importInChunks, leadFieldsFromRow, type ImportRow } from "@/lib/lead-import-rows";
import { sendDaysMap } from "@/lib/warmup";
import { fmtDay, forecastCampaign, reachDate, todayIn, type ForecastAccount, type ForecastBatch } from "@/lib/campaign-schedule";

/* Programación de la campaña (04-12-2026), solo hello@ y support@:
   · Previsión: con los leads y los buzones de la campaña, qué día llega a un % y cuándo se queda sin leads nuevos.
   · Lotes de leads programados: un CSV que entra solo en una fecha o al llegar a un %.
   · Copy programado: añadir un paso o cambiar uno existente en una fecha o al llegar a un %.
   El vigilante de la base de datos lo aplica cada 5 minutos. */

interface Item {
  id: string; kind: "leads" | "copy"; trigger: "date" | "progress"; run_at: string | null; at_pct: number | null;
  label: string | null; payload: any; lead_count: number; status: string; result: any; error: string | null;
  created_at: string; applied_at: string | null;
}
interface Step { id: string; step_order: number; subject: string; body: string; delay_days: number }
interface Inputs {
  campaign: { status: string; daily_limit: number | null; send_days: string[] | null; timezone: string; mix_mode: string; new_lead_pct: number };
  counts: { total: number; pending: number; in_progress: number };
  steps: number[];
  followups: { step: number; last_sent: string; n: number }[];
  accounts: ForecastAccount[];
}

const THRESHOLDS = [50, 70, 80, 90, 100];
const STATUS: Record<string, { label: string; cls: string }> = {
  draft: { label: "Subiendo…", cls: "bg-muted text-muted-foreground" },
  scheduled: { label: "Programado", cls: "bg-primary/10 text-primary" },
  done: { label: "Aplicado", cls: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" },
  failed: { label: "Falló", cls: "bg-destructive/10 text-destructive" },
  cancelled: { label: "Cancelado", cls: "bg-muted text-muted-foreground line-through" },
};
const fmtN = (n: number) => Math.round(n).toLocaleString("es-ES");
const fmtWhen = (iso: string) => new Date(iso).toLocaleString("es-ES", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }).replace(/\./g, "");
/** Mañana a las 8:00 (hora local) en formato de <input type="datetime-local">. */
function defaultWhen(): string {
  const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(8, 0, 0, 0);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/* ── Cuándo: fecha y hora o al llegar a un % ─────────────────────────────────────────────────────────────── */
function WhenPicker({ trigger, setTrigger, when, setWhen, pct, setPct, pctHint }: {
  trigger: "date" | "progress"; setTrigger: (t: "date" | "progress") => void;
  when: string; setWhen: (v: string) => void; pct: number; setPct: (n: number) => void; pctHint?: string | null;
}) {
  return (
    <div className="space-y-2">
      <Label>Cuándo</Label>
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Cuándo se aplica">
        {([["date", "En una fecha"], ["progress", "Al llegar a un %"]] as const).map(([id, label]) => (
          <button key={id} type="button" role="radio" aria-checked={trigger === id} onClick={() => setTrigger(id)}
            className={cn("rounded-xl border px-3 py-2 text-sm font-medium transition-colors",
              trigger === id ? "border-primary bg-primary/5 text-primary" : "border-border text-muted-foreground hover:text-foreground")}>
            {label}
          </button>
        ))}
      </div>
      {trigger === "date" ? (
        <Input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} aria-label="Fecha y hora" />
      ) : (
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">Cuando la campaña llegue al</span>
            <Input type="number" min={1} max={100} value={pct} onChange={(e) => setPct(Math.max(1, Math.min(100, parseInt(e.target.value) || 1)))} className="w-20" aria-label="Porcentaje" />
            <span className="text-sm text-muted-foreground">%</span>
          </div>
          {pctHint && <p className="text-xs text-muted-foreground">{pctHint}</p>}
        </div>
      )}
    </div>
  );
}

export default function CampaignProgramacion({ campaignId }: { campaignId: string }) {
  const [inputs, setInputs] = useState<Inputs | null>(null);
  const [realDays, setRealDays] = useState<Record<string, number>>({});
  const [items, setItems] = useState<Item[]>([]);
  const [steps, setSteps] = useState<Step[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [threshold, setThreshold] = useState(80);
  const [withScheduled, setWithScheduled] = useState(true);
  const [leadsOpen, setLeadsOpen] = useState(false);
  const [copyOpen, setCopyOpen] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    const [fi, it, st, sd] = await Promise.all([
      (supabase as any).rpc("campaign_forecast_inputs", { p_campaign: campaignId }),
      (supabase as any).from("campaign_schedule_items").select("*").eq("campaign_id", campaignId).order("created_at", { ascending: false }).limit(200),
      supabase.from("campaign_steps").select("id, step_order, subject, body, delay_days").eq("campaign_id", campaignId).order("step_order"),
      (supabase as any).rpc("my_account_sending_days"),
    ]);
    if (fi.error) setError(fi.error.message); else setInputs(fi.data as Inputs);
    if (!it.error) setItems((it.data || []) as Item[]);
    setSteps((st.data || []) as Step[]);
    if (!sd.error) setRealDays(sendDaysMap(sd.data));
    setLoading(false);
  }, [campaignId]);
  useEffect(() => { setLoading(true); void load(); }, [load]);

  const scheduled = items.filter((i) => i.status === "scheduled");
  const leadBatches: ForecastBatch[] = useMemo(() => scheduled.filter((i) => i.kind === "leads").map((i) => ({
    id: i.id, count: i.lead_count,
    date: i.trigger === "date" && i.run_at ? todayIn(inputs?.campaign.timezone, new Date(i.run_at)) : null,
    atPct: i.trigger === "progress" ? i.at_pct : null,
  })), [scheduled, inputs?.campaign.timezone]);

  const forecast = useMemo(() => {
    if (!inputs) return null;
    return forecastCampaign({
      today: todayIn(inputs.campaign.timezone),
      horizonDays: 120,
      total: Number(inputs.counts.total) || 0,
      pending: Number(inputs.counts.pending) || 0,
      steps: inputs.steps,
      followups: inputs.followups,
      sendDays: inputs.campaign.send_days,
      dailyLimit: inputs.campaign.daily_limit,
      mixMode: inputs.campaign.mix_mode,
      newLeadPct: inputs.campaign.new_lead_pct,
      accounts: inputs.accounts,
      realSendDays: realDays,
      batches: withScheduled ? leadBatches : [],
    });
  }, [inputs, realDays, leadBatches, withScheduled]);

  const reach = forecast ? reachDate(forecast, threshold) : null;
  // Días que se enseñan: hasta 7 después de llegar al 100 % (mín. 21, máx. 60).
  const shownDays = useMemo(() => {
    if (!forecast) return [];
    const full = forecast.days.findIndex((d) => d.pct >= 100);
    const n = Math.max(21, Math.min(60, full >= 0 ? full + 8 : 60));
    return forecast.days.slice(0, n);
  }, [forecast]);

  const applyNow = async (it: Item) => {
    if (!window.confirm(it.kind === "leads" ? `¿Meter ya los ${fmtN(it.lead_count)} leads de este lote en la campaña?` : "¿Aplicar ya este cambio de copy?")) return;
    setBusyId(it.id);
    const { data, error: e } = await (supabase as any).rpc("apply_my_schedule_item", { p_item: it.id });
    setBusyId(null);
    if (e) return toast.error(e.message);
    if ((data as any)?.error) toast.error(`No se pudo aplicar: ${(data as any).error}`);
    else toast.success(it.kind === "leads" ? `${fmtN((data as any)?.added ?? 0)} leads añadidos a la campaña` : "Copy actualizado");
    void load();
  };
  const cancel = async (it: Item) => {
    setBusyId(it.id);
    const { error: e } = await (supabase as any).from("campaign_schedule_items").update({ status: "cancelled" }).eq("id", it.id);
    setBusyId(null);
    if (e) return toast.error(e.message);
    toast.success("Cancelado");
    void load();
  };
  const remove = async (it: Item) => {
    if (!window.confirm("¿Borrar este elemento de la lista?")) return;
    const { error: e } = await (supabase as any).from("campaign_schedule_items").delete().eq("id", it.id);
    if (e) return toast.error(e.message);
    void load();
  };

  /** Fecha estimada en que se aplica un elemento por % (según la previsión). */
  const etaFor = (it: Item) => {
    if (it.trigger !== "progress" || !forecast) return null;
    const hitIdx = forecast.days.findIndex((d) => d.batches.includes(it.id));
    if (it.kind === "leads" && hitIdx >= 0) return forecast.days[hitIdx].date;
    return reachDate(forecast, it.at_pct ?? 100);
  };

  if (loading) return <div className="py-12 text-center text-sm text-muted-foreground">Cargando…</div>;
  if (error) return (
    <div className="rounded-2xl border border-destructive/30 bg-destructive/5 p-5 text-sm text-destructive">
      No se pudo cargar la programación: {error} <Button size="sm" variant="outline" className="ml-2" onClick={() => { setLoading(true); void load(); }}>Reintentar</Button>
    </div>
  );

  const connected = (inputs?.accounts || []).filter((a) => !a.status || a.status === "connected").length;
  const card = "rounded-[20px] border border-[#e8eaf5] bg-card p-4 shadow-[0_8px_24px_rgba(82,94,170,.05)] dark:border-border sm:p-5";

  return (
    <div className="space-y-5">
      {/* ── Previsión ── */}
      <section className={card} aria-labelledby="prev-title">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="prev-title" className="font-display text-lg font-semibold text-foreground">Previsión de envío</h2>
            <p className="text-sm text-muted-foreground">Con {fmtN(inputs?.counts.total ?? 0)} leads y {connected} buzón(es) conectado(s). Para saber cuándo renovar leads.</p>
          </div>
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Porcentaje objetivo">
            {THRESHOLDS.map((t) => (
              <button key={t} type="button" onClick={() => setThreshold(t)} aria-pressed={threshold === t}
                className={cn("rounded-full px-3 py-1 text-[13px] font-semibold transition-colors",
                  threshold === t ? "bg-[#111633] text-white dark:bg-foreground dark:text-background" : "bg-muted/60 text-muted-foreground hover:text-foreground")}>
                {t} %
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2.5 lg:grid-cols-4">
          {[
            { k: "Progreso hoy", v: `${forecast?.pctNow ?? 0} %`, s: `${fmtN((inputs?.counts.total ?? 0) - (inputs?.counts.pending ?? 0))} de ${fmtN(inputs?.counts.total ?? 0)} contactados` },
            { k: "Capacidad al día", v: fmtN(forecast?.capToday ?? 0), s: "correos (nuevos + seguimientos)" },
            { k: `Llega al ${threshold} %`, v: reach ? fmtDay(reach) : "—", s: reach ? "aprox." : "no en los próximos 4 meses", accent: true },
            { k: "Sin leads nuevos", v: forecast?.outOfLeads ? fmtDay(forecast.outOfLeads) : "—", s: forecast?.outOfLeads ? "a partir de ese día" : (inputs?.counts.pending ? "no en los próximos 4 meses" : "ya no quedan") },
          ].map((t) => (
            <div key={t.k} className={cn("rounded-2xl border p-3", t.accent ? "border-primary/30 bg-primary/5" : "border-border bg-muted/20")}>
              <p className="text-xs text-muted-foreground">{t.k}</p>
              <p className={cn("mt-0.5 text-xl font-bold tabular-nums", t.accent ? "text-primary" : "text-foreground")}>{t.v}</p>
              <p className="text-[11.5px] text-muted-foreground">{t.s}</p>
            </div>
          ))}
        </div>

        {/* Barra por día: % de la campaña contactado al final de cada día */}
        <div className="mt-5">
          <div className="relative h-44 overflow-x-auto overflow-y-hidden [scrollbar-width:thin]">
            <div className="relative flex h-full min-w-[560px] items-end gap-[3px] pb-6 pt-3">
              <div aria-hidden className="pointer-events-none absolute inset-x-0 border-t-2 border-dashed border-primary/50" style={{ bottom: `calc(24px + (100% - 36px) * ${threshold / 100})` }}>
                <span className="absolute -top-5 right-0 rounded bg-card px-1 text-[11px] font-semibold text-primary">{threshold} %</span>
              </div>
              {shownDays.map((d, i) => {
                const over = d.pct >= threshold;
                const hasBatch = d.batches.length > 0;
                const tip = `${fmtDay(d.date)} · ${d.pct} % contactado` + (d.sendDay ? ` · ${fmtN(d.newSent)} nuevos + ${fmtN(d.fuSent)} seguimientos` : " · no se envía") + (hasBatch ? " · entra un lote de leads" : "");
                return (
                  <div key={d.date} className="group relative flex h-full min-w-[8px] flex-1 flex-col items-center justify-end" title={tip}>
                    {hasBatch && <span aria-hidden className="absolute -top-0.5 h-2 w-2 rounded-full bg-amber-500 ring-2 ring-card" />}
                    <div className={cn("w-full rounded-t-md transition-[height] duration-500",
                      !d.sendDay ? "bg-muted" : over ? "bg-gradient-to-t from-[#6a4cff] to-[#2fc6ee]" : "bg-gradient-to-t from-[#6a4cff]/70 to-[#a08aff]/70")}
                      style={{ height: `${Math.min(100, Math.max(1, d.pct))}%` }} />
                    {(i % 7 === 0 || i === shownDays.length - 1) && (
                      <span className="absolute -bottom-5 whitespace-nowrap text-[10.5px] text-muted-foreground">{fmtDay(d.date)}</span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11.5px] text-muted-foreground">
            <span className="inline-flex items-center gap-3">
              <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-amber-500" /> entra un lote</span>
              <span className="inline-flex items-center gap-1"><span className="h-2 w-3 rounded-sm bg-muted" /> día sin envío</span>
            </span>
            <label className="inline-flex cursor-pointer items-center gap-1.5">
              <input type="checkbox" checked={withScheduled} onChange={(e) => setWithScheduled(e.target.checked)} className="accent-[#6a4cff]" />
              Contar los lotes programados
            </label>
          </div>
          <p className="mt-1 text-[11.5px] text-muted-foreground">Estimación con los topes de los buzones, sus días de envío y el reparto entre nuevos y seguimientos. No cuenta respuestas, rebotes ni bajas, que la adelantan.</p>
        </div>
      </section>

      {/* ── Lotes de leads ── */}
      <section className={card} aria-labelledby="lotes-title">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="lotes-title" className="font-display text-lg font-semibold text-foreground">Leads programados</h2>
            <p className="text-sm text-muted-foreground">Sube un CSV y elige cuándo entra en la campaña: en una fecha o al llegar a un %.</p>
          </div>
          <Button onClick={() => setLeadsOpen(true)} className="gap-2"><Upload className="h-4 w-4" /> Programar leads</Button>
        </div>
        <ItemList items={items.filter((i) => i.kind === "leads")} empty="Aún no hay lotes de leads programados." busyId={busyId}
          etaFor={etaFor} onApply={applyNow} onCancel={cancel} onRemove={remove} />
      </section>

      {/* ── Copy ── */}
      <section className={card} aria-labelledby="copy-title">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 id="copy-title" className="font-display text-lg font-semibold text-foreground">Copy programado</h2>
            <p className="text-sm text-muted-foreground">Añade un mensaje nuevo a la secuencia o cambia uno que ya existe, en una fecha o al llegar a un %.</p>
          </div>
          <Button variant="outline" onClick={() => setCopyOpen(true)} className="gap-2"><PenLine className="h-4 w-4" /> Programar cambio</Button>
        </div>
        <ItemList items={items.filter((i) => i.kind === "copy")} empty="Aún no hay cambios de copy programados." busyId={busyId}
          etaFor={etaFor} onApply={applyNow} onCancel={cancel} onRemove={remove} steps={steps} />
      </section>

      <LeadsDialog open={leadsOpen} onOpenChange={setLeadsOpen} campaignId={campaignId} onSaved={load}
        pctHint={(p) => { const d = forecast ? reachDate(forecast, p) : null; return d ? `Según la previsión, hacia el ${fmtDay(d)}.` : null; }} />
      <CopyDialog open={copyOpen} onOpenChange={setCopyOpen} campaignId={campaignId} steps={steps} onSaved={load}
        pctHint={(p) => { const d = forecast ? reachDate(forecast, p) : null; return d ? `Según la previsión, hacia el ${fmtDay(d)}.` : null; }} />
    </div>
  );
}

/* ── Lista de lo programado ─────────────────────────────────────────────────────────────────────────────── */
function ItemList({ items, empty, busyId, etaFor, onApply, onCancel, onRemove, steps }: {
  items: Item[]; empty: string; busyId: string | null; etaFor: (it: Item) => string | null;
  onApply: (it: Item) => void; onCancel: (it: Item) => void; onRemove: (it: Item) => void; steps?: Step[];
}) {
  if (!items.length) return <p className="mt-4 rounded-xl border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground">{empty}</p>;
  const sorted = [...items].sort((a, b) => {
    const rank = (s: string) => (s === "scheduled" || s === "draft" ? 0 : 1);
    if (rank(a.status) !== rank(b.status)) return rank(a.status) - rank(b.status);
    return (a.run_at || a.created_at).localeCompare(b.run_at || b.created_at);
  });
  return (
    <ul className="mt-4 divide-y divide-border rounded-xl border border-border">
      {sorted.map((it) => {
        const st = STATUS[it.status] || STATUS.scheduled;
        const eta = etaFor(it);
        const stepN = it.kind === "copy" && it.payload?.action === "edit" ? steps?.find((s) => s.id === it.payload?.step_id)?.step_order : null;
        const what = it.kind === "leads"
          ? `${fmtN(it.lead_count)} leads`
          : it.payload?.action === "add" ? `Paso nuevo: «${it.payload?.subject || "sin asunto"}»` : `Cambiar paso ${stepN ?? "?"}: «${it.payload?.subject || "sin asunto"}»`;
        const when = it.trigger === "date" && it.run_at ? fmtWhen(it.run_at) : `Al llegar al ${it.at_pct} %${eta && it.status === "scheduled" ? ` (≈ ${fmtDay(eta)})` : ""}`;
        return (
          <li key={it.id} className="flex flex-wrap items-center gap-3 px-3 py-3 sm:px-4">
            <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-xl", it.kind === "leads" ? "bg-primary/10 text-primary" : "bg-sky-500/10 text-sky-600")}>
              {it.kind === "leads" ? <Users className="h-4 w-4" /> : <PenLine className="h-4 w-4" />}
            </span>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-foreground">{it.label || what}</p>
              <p className="truncate text-xs text-muted-foreground">
                {it.label ? `${what} · ` : ""}<CalendarClock className="mr-0.5 inline h-3 w-3" /> {when}
                {it.status === "done" && it.applied_at ? ` · aplicado ${fmtWhen(it.applied_at)}` : ""}
                {it.status === "done" && it.kind === "leads" && it.result?.added != null ? ` · ${fmtN(it.result.added)} añadidos` : ""}
              </p>
              {it.status === "failed" && it.error && <p className="mt-0.5 text-xs text-destructive">{it.error}</p>}
            </div>
            <span className={cn("rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold", st.cls)}>{st.label}</span>
            <div className="flex items-center gap-1">
              {it.status === "scheduled" && (
                <>
                  <Button size="sm" variant="outline" className="h-8 gap-1" disabled={busyId === it.id} onClick={() => onApply(it)}>
                    {busyId === it.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Play className="h-3.5 w-3.5" />} Aplicar ya
                  </Button>
                  <Button size="sm" variant="ghost" className="h-8 w-8 p-0" disabled={busyId === it.id} onClick={() => onCancel(it)} aria-label="Cancelar" title="Cancelar">
                    <X className="h-4 w-4" />
                  </Button>
                </>
              )}
              {it.status !== "scheduled" && (
                <Button size="sm" variant="ghost" className="h-8 w-8 p-0" onClick={() => onRemove(it)} aria-label="Quitar de la lista" title="Quitar de la lista">
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
            </div>
          </li>
        );
      })}
    </ul>
  );
}

/* ── Programar un lote de leads ─────────────────────────────────────────────────────────────────────────── */
function LeadsDialog({ open, onOpenChange, campaignId, onSaved, pctHint }: {
  open: boolean; onOpenChange: (v: boolean) => void; campaignId: string; onSaved: () => void; pctHint: (p: number) => string | null;
}) {
  const [rows, setRows] = useState<ImportRow[] | null>(null);
  const [cols, setCols] = useState<string[]>([]);
  const [fileName, setFileName] = useState("");
  const [label, setLabel] = useState("");
  const [trigger, setTrigger] = useState<"date" | "progress">("date");
  const [when, setWhen] = useState(defaultWhen());
  const [pct, setPct] = useState(80);
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => { if (open) { setRows(null); setCols([]); setFileName(""); setLabel(""); setTrigger("date"); setWhen(defaultWhen()); setPct(80); setProgress(0); } }, [open]);

  const onFile = (file: File | undefined) => {
    if (!file) return;
    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      const res = parseCSVToObjects(String(reader.result || ""));
      if ("error" in res) { toast.error(res.error); setRows(null); return; }
      const statusCol = findEmailStatusColumn(res.headers);
      setRows(dedupeImportRows(res.rows.map((r) => ({ email: r.email, ...leadFieldsFromRow(r, { statusCol, importAllColumns: true }) }))));
      setCols(res.headers.filter((h) => h !== "email"));
      setLabel((l) => l || file.name.replace(/\.csv$/i, ""));
    };
    reader.readAsText(file);
    if (fileRef.current) fileRef.current.value = "";
  };

  const save = async () => {
    if (!rows?.length) return;
    if (trigger === "date" && (!when || new Date(when).getTime() < Date.now() - 60_000)) { toast.error("Elige una fecha y hora futura"); return; }
    setSaving(true);
    try {
      const { data: item, error } = await (supabase as any).from("campaign_schedule_items").insert({
        campaign_id: campaignId, kind: "leads", trigger, status: "draft", label: label.trim() || null,
        run_at: trigger === "date" ? new Date(when).toISOString() : null, at_pct: trigger === "progress" ? pct : null,
      }).select("id").single();
      if (error) throw error;
      const up = await importInChunks(rows, async (chunk) => {
        const { data, error: e } = await (supabase as any).rpc("schedule_add_leads", { p_item: item.id, p_rows: chunk });
        if (e) throw new Error(e.message);
        return { added: Number(data?.added) || 0, updated: 0 };
      }, { chunkSize: 1000, concurrency: 2, onProgress: (d) => setProgress(d) });
      if (up.failed.length) {
        await (supabase as any).from("campaign_schedule_items").delete().eq("id", item.id);
        throw new Error(`${up.failed.length} leads no se pudieron subir (${up.error || "error"}). No se ha programado nada; vuelve a intentarlo.`);
      }
      const { error: e2 } = await (supabase as any).from("campaign_schedule_items").update({ status: "scheduled" }).eq("id", item.id);
      if (e2) throw e2;
      toast.success(`${fmtN(rows.length)} leads programados`);
      onOpenChange(false);
      onSaved();
    } catch (e: any) {
      toast.error(e?.message || "No se pudo programar el lote");
    } finally { setSaving(false); }
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!saving) onOpenChange(v); }}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Programar leads</DialogTitle>
          <DialogDescription>Los leads del CSV entran solos en esta campaña cuando toque, igual que con «Importar CSV».</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <button type="button" onClick={() => fileRef.current?.click()}
            className="flex w-full items-center gap-3 rounded-2xl border-2 border-dashed border-border p-4 text-left transition-colors hover:border-primary/50">
            <FileSpreadsheet className="h-8 w-8 shrink-0 text-primary" />
            <span className="min-w-0">
              <span className="block text-sm font-semibold text-foreground">{rows ? fileName : "Elige un CSV"}</span>
              <span className="block truncate text-xs text-muted-foreground">
                {rows ? `${fmtN(rows.length)} leads con email válido${cols.length ? ` · columnas: ${cols.slice(0, 6).join(", ")}${cols.length > 6 ? "…" : ""}` : ""}` : "Con columna «email»; el resto de columnas se guardan como variables."}
              </span>
            </span>
          </button>
          <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" aria-label="CSV de leads" onChange={(e) => onFile(e.target.files?.[0])} />
          <div className="space-y-1.5">
            <Label htmlFor="lote-nombre">Nombre (opcional)</Label>
            <Input id="lote-nombre" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Lote diciembre" />
          </div>
          <WhenPicker trigger={trigger} setTrigger={setTrigger} when={when} setWhen={setWhen} pct={pct} setPct={setPct} pctHint={pctHint(pct)} />
          {saving && rows && <p className="text-xs text-muted-foreground">Subiendo… {fmtN(progress)} / {fmtN(rows.length)}</p>}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>Cancelar</Button>
          <Button onClick={save} disabled={!rows?.length || saving} className="gap-2">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CalendarClock className="h-4 w-4" />} Programar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ── Programar un cambio de copy ────────────────────────────────────────────────────────────────────────── */
function CopyDialog({ open, onOpenChange, campaignId, steps, onSaved, pctHint }: {
  open: boolean; onOpenChange: (v: boolean) => void; campaignId: string; steps: Step[]; onSaved: () => void; pctHint: (p: number) => string | null;
}) {
  const [action, setAction] = useState<"add" | "edit">("add");
  const [stepId, setStepId] = useState<string>("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [delay, setDelay] = useState(3);
  const [trigger, setTrigger] = useState<"date" | "progress">("date");
  const [when, setWhen] = useState(defaultWhen());
  const [pct, setPct] = useState(80);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setAction("add"); setStepId(""); setSubject(""); setBody(""); setDelay(3); setTrigger("date"); setWhen(defaultWhen()); setPct(80);
  }, [open]);

  const pickStep = (id: string) => {
    setStepId(id);
    const s = steps.find((x) => x.id === id);
    if (s) { setSubject(s.subject || ""); setBody(s.body || ""); setDelay(s.delay_days ?? 0); }
  };

  const save = async () => {
    if (action === "edit" && !stepId) { toast.error("Elige el paso que quieres cambiar"); return; }
    if (!body.trim()) { toast.error("El mensaje no puede ir vacío"); return; }
    if (trigger === "date" && (!when || new Date(when).getTime() < Date.now() - 60_000)) { toast.error("Elige una fecha y hora futura"); return; }
    setSaving(true);
    const payload = action === "add"
      ? { action, subject, body, delay_days: delay }
      : { action, step_id: stepId, subject, body, delay_days: delay };
    const { error } = await (supabase as any).from("campaign_schedule_items").insert({
      campaign_id: campaignId, kind: "copy", trigger, status: "scheduled", payload,
      run_at: trigger === "date" ? new Date(when).toISOString() : null, at_pct: trigger === "progress" ? pct : null,
    });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success("Cambio de copy programado");
    onOpenChange(false);
    onSaved();
  };

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!saving) onOpenChange(v); }}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Programar cambio de copy</DialogTitle>
          <DialogDescription>Se aplica solo en la secuencia de esta campaña. Puedes usar las mismas variables que en el editor, como {"{{first_name}}"}.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Qué cambio">
            {([["add", "Añadir mensaje nuevo", Plus], ["edit", "Cambiar un mensaje", PenLine]] as const).map(([id, label, Icon]) => (
              <button key={id} type="button" role="radio" aria-checked={action === id} disabled={id === "edit" && !steps.length}
                onClick={() => { setAction(id); if (id === "add") { setStepId(""); setSubject(""); setBody(""); setDelay(3); } }}
                className={cn("inline-flex items-center justify-center gap-2 rounded-xl border px-3 py-2 text-sm font-medium transition-colors disabled:opacity-50",
                  action === id ? "border-primary bg-primary/5 text-primary" : "border-border text-muted-foreground hover:text-foreground")}>
                <Icon className="h-4 w-4" /> {label}
              </button>
            ))}
          </div>
          {action === "edit" && (
            <div className="space-y-1.5">
              <Label>Mensaje que se cambia</Label>
              <Select value={stepId} onValueChange={pickStep}>
                <SelectTrigger><SelectValue placeholder="Elige un paso" /></SelectTrigger>
                <SelectContent>
                  {steps.map((s) => <SelectItem key={s.id} value={s.id}>Paso {s.step_order}: {s.subject || "(sin asunto, va en el mismo hilo)"}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
          )}
          {action === "add" && <p className="text-xs text-muted-foreground">Se añade al final, como paso {steps.length + 1}.</p>}
          <div className="space-y-1.5">
            <Label htmlFor="copy-asunto">Asunto</Label>
            <Input id="copy-asunto" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder={action === "add" && steps.length ? "Vacío = va en el mismo hilo" : "Asunto"} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="copy-cuerpo">Mensaje</Label>
            <Textarea id="copy-cuerpo" value={body} onChange={(e) => setBody(e.target.value)} rows={8} placeholder="Hola {{first_name}}, …" />
          </div>
          <div className="flex items-center gap-2">
            <Label htmlFor="copy-espera" className="shrink-0">Espera</Label>
            <Input id="copy-espera" type="number" min={0} max={60} value={delay} onChange={(e) => setDelay(Math.max(0, Math.min(60, parseInt(e.target.value) || 0)))} className="w-20" />
            <span className="text-sm text-muted-foreground">días después del mensaje anterior</span>
          </div>
          <WhenPicker trigger={trigger} setTrigger={setTrigger} when={when} setWhen={setWhen} pct={pct} setPct={setPct} pctHint={pctHint(pct)} />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)} disabled={saving}>Cancelar</Button>
          <Button onClick={save} disabled={saving} className="gap-2">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CalendarClock className="h-4 w-4" />} Programar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
