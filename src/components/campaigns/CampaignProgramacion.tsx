import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CalendarClock, FileSpreadsheet, Loader2, PenLine, Play, Plus, Send, Trash2, Upload, Users, X } from "lucide-react";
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
import { fmtDay, forecastCampaign, reachDate, todayIn, type ForecastAccount, type ForecastBatch, type ForecastStepAdd } from "@/lib/campaign-schedule";
import CampaignForecastRing, { type ForecastEventLabel } from "./CampaignForecastRing";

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

const STATUS: Record<string, { label: string; cls: string }> = {
  draft: { label: "Subiendo…", cls: "bg-muted text-muted-foreground" },
  scheduled: { label: "Programado", cls: "bg-primary/10 text-primary" },
  done: { label: "Aplicado", cls: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400" },
  failed: { label: "Falló", cls: "bg-destructive/10 text-destructive" },
  cancelled: { label: "Cancelado", cls: "bg-muted text-muted-foreground line-through" },
};
const fmtN = (n: number) => Math.round(n).toLocaleString("es-ES");
/** Follow-ups de un cambio programado (varios en `steps`; los antiguos, uno suelto). */
type FollowUp = { subject: string; body: string; delay_days: number };
function addSteps(payload: any): FollowUp[] {
  if (Array.isArray(payload?.steps)) return payload.steps as FollowUp[];
  return payload?.body != null ? [{ subject: payload.subject || "", body: payload.body || "", delay_days: Number(payload.delay_days) || 0 }] : [];
}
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
  const [copyMode, setCopyMode] = useState<"add" | "edit">("add");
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

  const stepAdds: ForecastStepAdd[] = useMemo(() => scheduled.filter((i) => i.kind === "copy" && i.payload?.action === "add").map((i) => ({
    id: i.id, delays: addSteps(i.payload).map((x) => Number(x.delay_days) || 0),
    date: i.trigger === "date" && i.run_at ? todayIn(inputs?.campaign.timezone, new Date(i.run_at)) : null,
    atPct: i.trigger === "progress" ? i.at_pct : null,
  })), [scheduled, inputs?.campaign.timezone]);
  const events = useMemo(() => {
    const out: Record<string, ForecastEventLabel> = {};
    for (const i of scheduled) {
      if (i.kind === "leads") out[i.id] = { id: i.id, kind: "leads", text: `Entran ${fmtN(i.lead_count)} leads${i.label ? ` · ${i.label}` : ""}` };
      else if (i.payload?.action === "add") { const n = addSteps(i.payload).length; out[i.id] = { id: i.id, kind: "followups", text: `Se ${n === 1 ? "añade 1 follow-up" : `añaden ${n} follow-ups`} a la secuencia` }; }
    }
    return out;
  }, [scheduled]);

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
      stepAdds: withScheduled ? stepAdds : [],
    });
  }, [inputs, realDays, leadBatches, stepAdds, withScheduled]);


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
    const hit2 = hitIdx >= 0 ? hitIdx : forecast.days.findIndex((d) => d.stepAdds.includes(it.id));
    if (hit2 >= 0) return forecast.days[hit2].date;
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
      {/* ── Previsión: rueda que sube al avanzar los días ── */}
      {forecast && (
        <CampaignForecastRing forecast={forecast} total={Number(inputs?.counts.total) || 0} pending={Number(inputs?.counts.pending) || 0}
          connected={connected} threshold={threshold} onThreshold={setThreshold}
          withScheduled={withScheduled} onWithScheduled={setWithScheduled} events={events} />
      )}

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
            <h2 id="copy-title" className="font-display text-lg font-semibold text-foreground">Follow-ups y copy programados</h2>
            <p className="text-sm text-muted-foreground">Añade follow-ups al final de la secuencia o cambia un mensaje que ya existe, en una fecha o al llegar a un %.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => { setCopyMode("add"); setCopyOpen(true); }} className="gap-2"><Send className="h-4 w-4" /> Programar follow-ups</Button>
            <Button variant="outline" onClick={() => { setCopyMode("edit"); setCopyOpen(true); }} disabled={!steps.length} className="gap-2"><PenLine className="h-4 w-4" /> Cambiar un mensaje</Button>
          </div>
        </div>
        <ItemList items={items.filter((i) => i.kind === "copy")} empty="Aún no hay follow-ups ni cambios de copy programados." busyId={busyId}
          etaFor={etaFor} onApply={applyNow} onCancel={cancel} onRemove={remove} steps={steps} />
      </section>

      <LeadsDialog open={leadsOpen} onOpenChange={setLeadsOpen} campaignId={campaignId} onSaved={load}
        pctHint={(p) => { const d = forecast ? reachDate(forecast, p) : null; return d ? `Según la previsión, hacia el ${fmtDay(d)}.` : null; }} />
      <CopyDialog open={copyOpen} onOpenChange={setCopyOpen} mode={copyMode} campaignId={campaignId} steps={steps} onSaved={load}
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
          : it.payload?.action === "add"
            ? (() => { const n = addSteps(it.payload).length; return n === 1 ? `1 follow-up: «${addSteps(it.payload)[0]?.subject || "en el mismo hilo"}»` : `${n} follow-ups`; })()
            : `Cambiar paso ${stepN ?? "?"}: «${it.payload?.subject || "sin asunto"}»`;
        const when = it.trigger === "date" && it.run_at ? fmtWhen(it.run_at) : `Al llegar al ${it.at_pct} %${eta && it.status === "scheduled" ? ` (≈ ${fmtDay(eta)})` : ""}`;
        return (
          <li key={it.id} className="flex flex-wrap items-center gap-3 px-3 py-3 sm:px-4">
            <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-xl", it.kind === "leads" ? "bg-primary/10 text-primary" : "bg-sky-500/10 text-sky-600")}>
              {it.kind === "leads" ? <Users className="h-4 w-4" /> : it.payload?.action === "add" ? <Send className="h-4 w-4" /> : <PenLine className="h-4 w-4" />}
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

/* ── Programar follow-ups o cambiar un mensaje ───────────────────────────────────────────────────────────── */
function CopyDialog({ open, onOpenChange, mode, campaignId, steps, onSaved, pctHint }: {
  open: boolean; onOpenChange: (v: boolean) => void; mode: "add" | "edit"; campaignId: string; steps: Step[]; onSaved: () => void; pctHint: (p: number) => string | null;
}) {
  const blank = (): FollowUp => ({ subject: "", body: "", delay_days: 3 });
  const [fus, setFus] = useState<FollowUp[]>([blank()]);
  const [stepId, setStepId] = useState<string>("");
  const [edit, setEdit] = useState<FollowUp>(blank());
  const [trigger, setTrigger] = useState<"date" | "progress">("date");
  const [when, setWhen] = useState(defaultWhen());
  const [pct, setPct] = useState(80);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setFus([blank()]); setStepId(""); setEdit(blank()); setTrigger("date"); setWhen(defaultWhen()); setPct(80);
  }, [open]);

  const pickStep = (id: string) => {
    setStepId(id);
    const s = steps.find((x) => x.id === id);
    if (s) setEdit({ subject: s.subject || "", body: s.body || "", delay_days: s.delay_days ?? 0 });
  };
  const setFu = (i: number, patch: Partial<FollowUp>) => setFus((list) => list.map((f, k) => (k === i ? { ...f, ...patch } : f)));

  const save = async () => {
    if (trigger === "date" && (!when || new Date(when).getTime() < Date.now() - 60_000)) { toast.error("Elige una fecha y hora futura"); return; }
    let payload: any;
    if (mode === "add") {
      const list = fus.filter((f) => f.body.trim());
      if (!list.length) { toast.error("Escribe el mensaje del follow-up"); return; }
      if (list.length < fus.length) { toast.error("Hay un follow-up sin mensaje: escríbelo o quítalo"); return; }
      payload = { action: "add", steps: list.map((f) => ({ subject: f.subject, body: f.body, delay_days: f.delay_days })) };
    } else {
      if (!stepId) { toast.error("Elige el mensaje que quieres cambiar"); return; }
      if (!edit.body.trim()) { toast.error("El mensaje no puede ir vacío"); return; }
      payload = { action: "edit", step_id: stepId, subject: edit.subject, body: edit.body, delay_days: edit.delay_days };
    }
    setSaving(true);
    const { error } = await (supabase as any).from("campaign_schedule_items").insert({
      campaign_id: campaignId, kind: "copy", trigger, status: "scheduled", payload,
      run_at: trigger === "date" ? new Date(when).toISOString() : null, at_pct: trigger === "progress" ? pct : null,
    });
    setSaving(false);
    if (error) return toast.error(error.message);
    toast.success(mode === "add" ? (payload.steps.length === 1 ? "Follow-up programado" : `${payload.steps.length} follow-ups programados`) : "Cambio programado");
    onOpenChange(false);
    onSaved();
  };

  const delayRow = (value: number, onChange: (n: number) => void, id: string) => (
    <div className="flex flex-wrap items-center gap-2">
      <Label htmlFor={id} className="shrink-0">Espera</Label>
      <Input id={id} type="number" min={0} max={60} value={value} onChange={(e) => onChange(Math.max(0, Math.min(60, parseInt(e.target.value) || 0)))} className="w-20" />
      <span className="text-sm text-muted-foreground">días después del mensaje anterior</span>
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!saving) onOpenChange(v); }}>
      <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{mode === "add" ? "Programar follow-ups" : "Cambiar un mensaje"}</DialogTitle>
          <DialogDescription>
            {mode === "add"
              ? `Se añaden al final de la secuencia (desde el paso ${steps.length + 1}). Los reciben los leads que siguen en secuencia y los nuevos; los que ya terminaron, no.`
              : "Se cambia el mensaje en la secuencia de esta campaña cuando toque. Las variantes A/B, si las tiene, no se tocan."}
            {" "}Puedes usar variables como {"{{first_name}}"}.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {mode === "add" ? (
            <ol className="space-y-3">
              {fus.map((f, i) => (
                <li key={i} className="space-y-2.5 rounded-2xl border border-border p-3">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-2 text-sm font-semibold text-foreground">
                      <span className="grid h-6 w-6 place-items-center rounded-full bg-sky-500/10 text-xs text-sky-700 dark:text-sky-300">{steps.length + 1 + i}</span>
                      Follow-up {i + 1}
                    </span>
                    {fus.length > 1 && (
                      <Button size="sm" variant="ghost" className="h-7 w-7 p-0" onClick={() => setFus((l) => l.filter((_, k) => k !== i))} aria-label={`Quitar follow-up ${i + 1}`}>
                        <X className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                  {delayRow(f.delay_days, (n) => setFu(i, { delay_days: n }), `fu-espera-${i}`)}
                  <div className="space-y-1.5">
                    <Label htmlFor={`fu-asunto-${i}`}>Asunto</Label>
                    <Input id={`fu-asunto-${i}`} value={f.subject} onChange={(e) => setFu(i, { subject: e.target.value })} placeholder="Vacío = va en el mismo hilo" />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor={`fu-cuerpo-${i}`}>Mensaje</Label>
                    <Textarea id={`fu-cuerpo-${i}`} value={f.body} onChange={(e) => setFu(i, { body: e.target.value })} rows={5} placeholder="Hola {{first_name}}, …" />
                  </div>
                </li>
              ))}
              <li>
                <Button type="button" variant="outline" className="w-full gap-2 border-dashed" onClick={() => setFus((l) => [...l, blank()])} disabled={fus.length >= 8}>
                  <Plus className="h-4 w-4" /> Añadir otro follow-up
                </Button>
              </li>
            </ol>
          ) : (
            <>
              <div className="space-y-1.5">
                <Label>Mensaje que se cambia</Label>
                <Select value={stepId} onValueChange={pickStep}>
                  <SelectTrigger><SelectValue placeholder="Elige un paso" /></SelectTrigger>
                  <SelectContent>
                    {steps.map((s) => <SelectItem key={s.id} value={s.id}>Paso {s.step_order}: {s.subject || "(mismo hilo)"}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="copy-asunto">Asunto</Label>
                <Input id="copy-asunto" value={edit.subject} onChange={(e) => setEdit((x) => ({ ...x, subject: e.target.value }))} placeholder="Vacío = va en el mismo hilo" />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="copy-cuerpo">Mensaje</Label>
                <Textarea id="copy-cuerpo" value={edit.body} onChange={(e) => setEdit((x) => ({ ...x, body: e.target.value }))} rows={8} placeholder="Hola {{first_name}}, …" />
              </div>
              {delayRow(edit.delay_days, (n) => setEdit((x) => ({ ...x, delay_days: n })), "copy-espera")}
            </>
          )}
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
