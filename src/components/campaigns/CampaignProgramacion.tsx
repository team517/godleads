import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  Bold, Braces, CalendarClock, CalendarDays, ChevronDown, Clock, Copy, FileSpreadsheet, Italic, Layers, Link2, List, Loader2, Mail,
  MessageSquare, Minus, MoreHorizontal, PenLine, Play, Plus, Send, Smile, Target, Trash2, Underline, Upload, Users, X,
} from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { parseCSVToObjects } from "@/lib/csv-parser";
import { findEmailStatusColumn } from "@/lib/email-status";
import { dedupeImportRows, importInChunks, leadFieldsFromRow, type ImportRow } from "@/lib/lead-import-rows";
import { sendDaysMap } from "@/lib/warmup";
import { fmtDay, forecastCampaign, reachDate, todayIn, type ForecastAccount, type ForecastBatch, type ForecastStepAdd } from "@/lib/campaign-schedule";
import CampaignForecastRing, { IconTile, fmtN, type ForecastEventLabel } from "./CampaignForecastRing";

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
  done: { label: "Aplicado", cls: "bg-emerald-500/10 dark:bg-[rgba(16,185,129,0.15)] text-emerald-700 dark:text-emerald-400" },
  failed: { label: "Falló", cls: "bg-destructive/10 text-destructive" },
  cancelled: { label: "Cancelado", cls: "bg-muted text-muted-foreground line-through" },
};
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
  const opts = [["date", "En una fecha", CalendarDays], ["progress", "Al llegar a un %", Target]] as const;
  return (
    <div className="space-y-3 rounded-[20px] border border-[#ecebfa] bg-[#fbfbff] p-4 dark:border-border dark:bg-muted/30 sm:p-5">
      <p className="inline-flex items-center gap-2.5 text-[17px] font-bold text-foreground">
        <span className="grid h-8 w-8 place-items-center rounded-full bg-[#f1edff] text-[#6a4cff] dark:text-[#9480F7] dark:bg-primary/15"><CalendarClock className="h-4 w-4" /></span>
        Cuándo
      </p>
      <div className="grid grid-cols-1 gap-2 min-[420px]:grid-cols-2" role="radiogroup" aria-label="Cuándo se aplica">
        {opts.map(([id, label, Icon]) => (
          <button key={id} type="button" role="radio" aria-checked={trigger === id} onClick={() => setTrigger(id)}
            className={cn("flex h-12 items-center justify-center gap-2 rounded-2xl border text-[15px] font-semibold transition-colors",
              trigger === id ? "border-[#6a4cff] bg-[#f4f1ff] text-[#6a4cff] dark:text-[#9480F7] shadow-[0_0_0_1px_#6a4cff_inset] dark:bg-primary/10" : "border-[#e4e4f0] bg-card text-[#4b5275] hover:text-foreground dark:border-border dark:text-muted-foreground")}>
            <Icon className="h-4 w-4" /> {label}
          </button>
        ))}
      </div>
      {trigger === "date" ? (
        <div className="relative">
          <CalendarDays className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#6a4cff] dark:text-[#9480F7]" aria-hidden />
          <Input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} aria-label="Fecha y hora" className="h-12 rounded-2xl pl-10 text-[15px]" />
        </div>
      ) : (
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-muted-foreground">Cuando la campaña llegue al</span>
            <Input type="number" min={1} max={100} value={pct} onChange={(e) => setPct(Math.max(1, Math.min(100, parseInt(e.target.value) || 1)))} className="h-11 w-20 rounded-xl text-center" aria-label="Porcentaje" />
            <span className="text-sm text-muted-foreground">%</span>
          </div>
          {pctHint && <p className="text-xs text-muted-foreground">{pctHint}</p>}
        </div>
      )}
    </div>
  );
}

/** Cabecera de tarjeta: icono, título y explicación. */
function CardHead({ id, icon, title, sub, children }: { id: string; icon: ReactNode; title: string; sub: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 items-center gap-3.5">
        <IconTile>{icon}</IconTile>
        <div className="min-w-0">
          <h2 id={id} className="font-display text-xl font-bold text-foreground">{title}</h2>
          <p className="text-sm text-muted-foreground">{sub}</p>
        </div>
      </div>
      <div className="flex flex-wrap gap-2">{children}</div>
    </div>
  );
}
const purpleBtn = "h-11 gap-2 rounded-xl bg-[#6a4cff] px-5 text-white shadow-[0_8px_20px_rgba(106,76,255,.3)] hover:bg-[#5b3df5]";
const outlineBtn = "h-11 gap-2 rounded-xl border-[#e4e4f0] px-5 font-semibold dark:border-border";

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
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const csvRef = useRef<HTMLInputElement>(null);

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
  const card = "rounded-[24px] border border-[#ecebfa] bg-card p-4 shadow-[0_10px_30px_rgba(82,94,170,.07)] dark:border-border sm:p-6";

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
        <CardHead id="lotes-title" icon={<Users className="h-5 w-5" />} title="Leads programados" sub="Sube un CSV y elige cuándo entra en la campaña: en una fecha o al llegar a un %.">
          <Button variant="outline" className={outlineBtn} onClick={() => csvRef.current?.click()}><Upload className="h-4 w-4" /> Subir CSV</Button>
          <Button className={purpleBtn} onClick={() => { setCsvFile(null); setLeadsOpen(true); }}><CalendarDays className="h-4 w-4" /> Programar leads</Button>
          <input ref={csvRef} type="file" accept=".csv,text/csv" className="hidden" aria-label="Subir CSV de leads"
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) { setCsvFile(f); setLeadsOpen(true); } }} />
        </CardHead>
        <ItemList items={items.filter((i) => i.kind === "leads")} empty="Aún no hay lotes de leads programados." busyId={busyId}
          etaFor={etaFor} onApply={applyNow} onCancel={cancel} onRemove={remove} />
      </section>

      {/* ── Copy ── */}
      <section className={card} aria-labelledby="copy-title">
        <CardHead id="copy-title" icon={<Send className="h-5 w-5" />} title="Follow-ups y copy programados" sub="Añade follow-ups al final de la secuencia o cambia un mensaje que ya existe, en una fecha o al llegar a un %.">
          <Button variant="outline" className={outlineBtn} onClick={() => { setCopyMode("edit"); setCopyOpen(true); }} disabled={!steps.length}><PenLine className="h-4 w-4" /> Cambiar un mensaje</Button>
          <Button className={purpleBtn} onClick={() => { setCopyMode("add"); setCopyOpen(true); }}><CalendarDays className="h-4 w-4" /> Programar follow-ups</Button>
        </CardHead>
        <ItemList items={items.filter((i) => i.kind === "copy")} empty="Aún no hay follow-ups ni cambios de copy programados." busyId={busyId}
          etaFor={etaFor} onApply={applyNow} onCancel={cancel} onRemove={remove} steps={steps} />
      </section>

      <LeadsDialog open={leadsOpen} onOpenChange={setLeadsOpen} campaignId={campaignId} onSaved={load} initialFile={csvFile}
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
            <span className={cn("grid h-9 w-9 shrink-0 place-items-center rounded-xl", it.kind === "leads" ? "bg-primary/10 text-primary" : "bg-sky-500/10 dark:bg-[rgba(14,165,233,0.15)] text-sky-600 dark:text-[#74CAF6]")}>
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
function LeadsDialog({ open, onOpenChange, campaignId, onSaved, pctHint, initialFile }: {
  open: boolean; onOpenChange: (v: boolean) => void; campaignId: string; onSaved: () => void; pctHint: (p: number) => string | null; initialFile?: File | null;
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

  useEffect(() => {
    if (!open) return;
    setRows(null); setCols([]); setFileName(""); setLabel(""); setTrigger("date"); setWhen(defaultWhen()); setPct(80); setProgress(0);
    if (initialFile) onFile(initialFile); // «Subir CSV»: el diálogo se abre con el archivo ya leído
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialFile]);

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
      <DialogContent className="max-h-[94vh] overflow-y-auto overflow-x-hidden rounded-[28px] sm:max-w-xl sm:p-8">
        <div aria-hidden className="pointer-events-none absolute -right-16 -top-24 h-64 w-72 rounded-full bg-[radial-gradient(closest-side,rgba(143,123,255,.28),rgba(47,198,238,.12)_60%,transparent)] blur-2xl" />
        <DialogHeader className="relative flex-row items-start gap-4 space-y-0 pr-8 text-left">
          <IconTile className="h-12 w-12 sm:h-14 sm:w-14"><Users className="h-6 w-6" /></IconTile>
          <div className="min-w-0 space-y-1.5">
            <DialogTitle className="font-display text-xl font-bold sm:text-2xl">Programar leads</DialogTitle>
            <DialogDescription className="text-[14.5px] leading-relaxed">Los leads del CSV entran solos en esta campaña cuando toque, igual que con «Importar CSV».</DialogDescription>
          </div>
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
          <Button variant="outline" className="h-11 rounded-xl px-6" onClick={() => onOpenChange(false)} disabled={saving}>Cancelar</Button>
          <Button onClick={save} disabled={!rows?.length || saving} className={purpleBtn}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CalendarDays className="h-4 w-4" />} Programar leads
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ── Programar follow-ups o cambiar un mensaje ───────────────────────────────────────────────────────────── */
const EMOJIS = ["👋", "🙂", "🙌", "🚀", "✅", "📈", "💡", "🔧", "📩", "📞", "⏱️", "🎯", "🤝", "👀", "🔥", "⭐"];
const SENDER_VARS = [
  { label: "Nombre de quien envía", tag: "{{SenderFirstName}}" },
  { label: "Apellido de quien envía", tag: "{{SenderLastName}}" },
  { label: "Email de quien envía", tag: "{{SenderEmail}}" },
];
type Unit = "days" | "weeks";
interface FuDraft { key: number; on: boolean; subject: string; body: string; amount: number; unit: Unit }
let fuSeq = 0;
const blankFu = (): FuDraft => ({ key: ++fuSeq, on: true, subject: "", body: "", amount: 3, unit: "days" });
const toDays = (amount: number, unit: Unit) => (unit === "weeks" ? amount * 7 : amount);
const fromDays = (d: number): { amount: number; unit: Unit } => (d > 0 && d % 7 === 0 ? { amount: d / 7, unit: "weeks" } : { amount: d, unit: "days" });

/** Etiqueta en pastilla con icono (Espera / Asunto / Mensaje). */
function Pill({ htmlFor, icon, children }: { htmlFor?: string; icon: ReactNode; children: ReactNode }) {
  return (
    <label htmlFor={htmlFor} className="inline-flex h-9 shrink-0 items-center gap-2 rounded-xl bg-[#f3f2fb] px-3 text-sm font-semibold text-[#1f2547] dark:bg-muted dark:text-foreground">
      <span className="text-[#6a4cff] dark:text-[#9480F7]" aria-hidden>{icon}</span>{children}
    </label>
  );
}

/** Espera: − número + · días/semanas · después del mensaje anterior. */
function DelayRow({ id, amount, unit, onChange }: { id: string; amount: number; unit: Unit; onChange: (amount: number, unit: Unit) => void }) {
  const maxFor = (u: Unit) => (u === "weeks" ? 8 : 60);
  const set = (n: number, u: Unit = unit) => onChange(Math.max(0, Math.min(maxFor(u), Number.isFinite(n) ? n : 0)), u);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Pill htmlFor={id} icon={<Clock className="h-4 w-4" />}>Espera</Pill>
      <div className="flex h-10 items-center overflow-hidden rounded-xl border border-[#e4e4f0] bg-card dark:border-border">
        <button type="button" onClick={() => set(amount - 1)} disabled={amount <= 0} aria-label="Menos" className="grid h-full w-8 place-items-center text-muted-foreground hover:text-foreground disabled:opacity-40"><Minus className="h-3.5 w-3.5" /></button>
        <input id={id} type="number" inputMode="numeric" min={0} max={maxFor(unit)} value={amount}
          onChange={(e) => set(parseInt(e.target.value))}
          className="h-full w-10 border-x border-[#e4e4f0] bg-transparent text-center text-[15px] font-semibold tabular-nums text-foreground outline-none [appearance:textfield] dark:border-border [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none" />
        <button type="button" onClick={() => set(amount + 1)} disabled={amount >= maxFor(unit)} aria-label="Más" className="grid h-full w-8 place-items-center text-muted-foreground hover:text-foreground disabled:opacity-40"><Plus className="h-3.5 w-3.5" /></button>
      </div>
      <Select value={unit} onValueChange={(u) => set(unit === u ? amount : u === "weeks" ? Math.max(1, Math.round(amount / 7)) : amount * 7, u as Unit)}>
        <SelectTrigger className="h-10 w-[112px] rounded-xl" aria-label="Unidad de la espera"><SelectValue /></SelectTrigger>
        <SelectContent>
          <SelectItem value="days">{amount === 1 ? "día" : "días"}</SelectItem>
          <SelectItem value="weeks">{amount === 1 ? "semana" : "semanas"}</SelectItem>
        </SelectContent>
      </Select>
      <span className="text-sm text-muted-foreground">después del mensaje anterior</span>
    </div>
  );
}

/** Mensaje con barra: negrita, cursiva, subrayado, lista, enlace, emoji y variables, siempre en el cursor. */
function MessageEditor({ id, value, onChange, vars, rows = 6 }: { id: string; value: string; onChange: (v: string) => void; vars: { label: string; tag: string }[]; rows?: number }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const [linkOpen, setLinkOpen] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const [linkText, setLinkText] = useState("");
  const sel = () => { const t = ref.current; return t ? [t.selectionStart ?? value.length, t.selectionEnd ?? value.length] : [value.length, value.length]; };
  const commit = (next: string, a: number, b = a) => {
    onChange(next);
    requestAnimationFrame(() => { const t = ref.current; if (t) { t.focus(); t.setSelectionRange(a, b); } });
  };
  const insert = (text: string) => { const [a, b] = sel(); commit(value.slice(0, a) + text + value.slice(b), a + text.length); };
  const wrap = (tag: string) => {
    const [a, b] = sel(); const open = `<${tag}>`, close = `</${tag}>`;
    commit(value.slice(0, a) + open + value.slice(a, b) + close + value.slice(b), a + open.length, b + open.length);
  };
  const list = () => {
    const [a, b] = sel();
    const start = value.lastIndexOf("\n", a - 1) + 1;
    const endNl = value.indexOf("\n", b); const end = endNl < 0 ? value.length : endNl;
    const block = value.slice(start, end).split("\n").map((l) => (l.startsWith("• ") ? l : `• ${l}`)).join("\n");
    commit(value.slice(0, start) + block + value.slice(end), start + block.length);
  };
  const openLink = (o: boolean) => {
    if (o) { const [a, b] = sel(); setLinkText(value.slice(a, b)); setLinkUrl(""); }
    setLinkOpen(o);
  };
  const addLink = () => {
    let url = linkUrl.trim(); if (!url) return;
    if (!/^(https?:|mailto:)/i.test(url)) url = `https://${url}`;
    const [a, b] = sel(); const html = `<a href="${url.replace(/"/g, "%22")}">${linkText.trim() || url}</a>`;
    commit(value.slice(0, a) + html + value.slice(b), a + html.length);
    setLinkOpen(false);
  };
  const tool = "grid h-8 w-8 place-items-center rounded-lg text-[#4b5275] transition-colors hover:bg-[#f1edff] dark:hover:bg-[#281D4E] hover:text-[#6a4cff] dark:hover:text-[#9480F7] dark:text-muted-foreground";

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Pill htmlFor={id} icon={<MessageSquare className="h-4 w-4" />}>Mensaje</Pill>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-[#e4e4f0] bg-card px-3 text-sm font-semibold text-[#6a4cff] dark:text-[#9480F7] hover:bg-[#f1edff] dark:hover:bg-[#281D4E] dark:border-border">
              <Braces className="h-4 w-4" /> Insertar variable <ChevronDown className="h-3.5 w-3.5 opacity-70" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="max-h-[50vh] w-60 overflow-y-auto">
            <DropdownMenuLabel className="text-xs text-muted-foreground">Del lead</DropdownMenuLabel>
            {vars.map((v) => <DropdownMenuItem key={v.tag} onSelect={() => insert(v.tag)}><span className="truncate">{v.label}</span><code className="ml-auto pl-2 text-[11px] text-muted-foreground">{v.tag}</code></DropdownMenuItem>)}
            <DropdownMenuSeparator />
            <DropdownMenuLabel className="text-xs text-muted-foreground">De quien envía</DropdownMenuLabel>
            {SENDER_VARS.map((v) => <DropdownMenuItem key={v.tag} onSelect={() => insert(v.tag)}>{v.label}</DropdownMenuItem>)}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <div className="overflow-hidden rounded-2xl border border-[#e4e4f0] bg-card focus-within:border-[#6a4cff]/60 focus-within:ring-2 focus-within:ring-[#6a4cff]/15 dark:border-border">
        <textarea ref={ref} id={id} value={value} onChange={(e) => onChange(e.target.value)} rows={rows} placeholder="Hola {{first_name}}, …"
          className="block w-full resize-y bg-transparent px-4 py-3 text-[15px] leading-relaxed text-foreground outline-none placeholder:text-muted-foreground/70" />
        <div className="flex flex-wrap items-center gap-0.5 border-t border-[#efeff6] px-2 py-1.5 dark:border-border" role="toolbar" aria-label="Formato del mensaje">
          <button type="button" className={tool} onClick={() => wrap("b")} aria-label="Negrita" title="Negrita"><Bold className="h-4 w-4" /></button>
          <button type="button" className={tool} onClick={() => wrap("i")} aria-label="Cursiva" title="Cursiva"><Italic className="h-4 w-4" /></button>
          <button type="button" className={tool} onClick={() => wrap("u")} aria-label="Subrayado" title="Subrayado"><Underline className="h-4 w-4" /></button>
          <span className="mx-1 h-5 w-px bg-border" aria-hidden />
          <button type="button" className={tool} onClick={list} aria-label="Lista" title="Lista"><List className="h-4 w-4" /></button>
          <Popover open={linkOpen} onOpenChange={openLink}>
            <PopoverTrigger asChild><button type="button" className={tool} aria-label="Insertar enlace" title="Insertar enlace"><Link2 className="h-4 w-4" /></button></PopoverTrigger>
            <PopoverContent align="start" className="w-72 space-y-2.5 p-3">
              <Input value={linkUrl} onChange={(e) => setLinkUrl(e.target.value)} placeholder="https://…" aria-label="Dirección del enlace" onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addLink(); } }} />
              <Input value={linkText} onChange={(e) => setLinkText(e.target.value)} placeholder="Texto (opcional)" aria-label="Texto del enlace" />
              <Button size="sm" className="w-full bg-[#6a4cff] hover:bg-[#5b3df5]" onClick={addLink} disabled={!linkUrl.trim()}>Insertar enlace</Button>
            </PopoverContent>
          </Popover>
          <Popover open={emojiOpen} onOpenChange={setEmojiOpen}>
            <PopoverTrigger asChild><button type="button" className={tool} aria-label="Insertar emoji" title="Emoji"><Smile className="h-4 w-4" /></button></PopoverTrigger>
            <PopoverContent align="start" className="w-auto p-2">
              <div className="grid grid-cols-8 gap-1">
                {EMOJIS.map((em) => <button key={em} type="button" className="grid h-8 w-8 place-items-center rounded-lg text-lg hover:bg-muted" onClick={() => { insert(em); setEmojiOpen(false); }}>{em}</button>)}
              </div>
            </PopoverContent>
          </Popover>
        </div>
      </div>
    </div>
  );
}

function CopyDialog({ open, onOpenChange, mode, campaignId, steps, onSaved, pctHint }: {
  open: boolean; onOpenChange: (v: boolean) => void; mode: "add" | "edit"; campaignId: string; steps: Step[]; onSaved: () => void; pctHint: (p: number) => string | null;
}) {
  const [fus, setFus] = useState<FuDraft[]>(() => [blankFu()]);
  const [stepId, setStepId] = useState<string>("");
  const [edit, setEdit] = useState<FuDraft>(blankFu());
  const [trigger, setTrigger] = useState<"date" | "progress">("date");
  const [when, setWhen] = useState(defaultWhen());
  const [pct, setPct] = useState(80);
  const [saving, setSaving] = useState(false);
  const [vars, setVars] = useState<{ label: string; tag: string }[]>([{ label: "email", tag: "{{email}}" }]);

  useEffect(() => {
    if (!open) return;
    setFus([blankFu()]); setStepId(""); setEdit(blankFu()); setTrigger("date"); setWhen(defaultWhen()); setPct(80);
    // Variables: las columnas de los leads de la campaña (una muestra basta para sacar las claves).
    void (async () => {
      const { data } = await supabase.from("campaign_leads").select("leads(custom_fields)").eq("campaign_id", campaignId).limit(300);
      const keys = new Set<string>(["first_name", "last_name", "company", "email"]);
      for (const r of (data || []) as any[]) { const cf = r?.leads?.custom_fields; if (cf && typeof cf === "object") Object.keys(cf).forEach((k) => k && keys.add(k)); }
      setVars([...keys].map((k) => ({ label: k, tag: `{{${k}}}` })));
    })();
  }, [open, campaignId]);

  const pickStep = (id: string) => {
    setStepId(id);
    const s = steps.find((x) => x.id === id);
    if (s) setEdit({ ...blankFu(), subject: s.subject || "", body: s.body || "", ...fromDays(s.delay_days ?? 0) });
  };
  const setFu = (key: number, patch: Partial<FuDraft>) => setFus((list) => list.map((f) => (f.key === key ? { ...f, ...patch } : f)));
  const included = fus.filter((f) => f.on);

  const save = async () => {
    if (trigger === "date" && (!when || new Date(when).getTime() < Date.now() - 60_000)) { toast.error("Elige una fecha y hora futura"); return; }
    let payload: any;
    if (mode === "add") {
      if (!included.length) { toast.error("Activa al menos un follow-up"); return; }
      if (included.some((f) => !f.body.trim())) { toast.error("Hay un follow-up activo sin mensaje: escríbelo o desactívalo"); return; }
      payload = { action: "add", steps: included.map((f) => ({ subject: f.subject, body: f.body, delay_days: toDays(f.amount, f.unit) })) };
    } else {
      if (!stepId) { toast.error("Elige el mensaje que quieres cambiar"); return; }
      if (!edit.body.trim()) { toast.error("El mensaje no puede ir vacío"); return; }
      payload = { action: "edit", step_id: stepId, subject: edit.subject, body: edit.body, delay_days: toDays(edit.amount, edit.unit) };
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

  const subjectRow = (id: string, value: string, onChange: (v: string) => void) => (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
      <Pill htmlFor={id} icon={<Mail className="h-4 w-4" />}>Asunto</Pill>
      <Input id={id} value={value} onChange={(e) => onChange(e.target.value)} placeholder="Vacío = va en el mismo hilo" className="h-10 flex-1 rounded-xl" />
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={(v) => { if (!saving) onOpenChange(v); }}>
      <DialogContent className="max-h-[94vh] gap-0 overflow-y-auto overflow-x-hidden rounded-[28px] p-0 sm:max-w-[720px]">
        {/* Cabecera con mancha de color */}
        <div className="relative overflow-hidden px-5 pb-4 pt-6 sm:px-8 sm:pt-7">
          <div aria-hidden className="pointer-events-none absolute -right-16 -top-24 h-64 w-72 rounded-full bg-[radial-gradient(closest-side,rgba(143,123,255,.28),rgba(47,198,238,.12)_60%,transparent)] blur-2xl" />
          <DialogHeader className="relative flex-row items-start gap-4 space-y-0 pr-8 text-left">
            <IconTile className="h-12 w-12 sm:h-14 sm:w-14">{mode === "add" ? <Send className="h-6 w-6" /> : <PenLine className="h-6 w-6" />}</IconTile>
            <div className="min-w-0 space-y-1.5">
              <DialogTitle className="font-display text-xl font-bold sm:text-2xl">{mode === "add" ? "Programar follow-ups" : "Cambiar un mensaje"}</DialogTitle>
              <DialogDescription className="text-[14.5px] leading-relaxed">
                {mode === "add"
                  ? `Se añaden al final de la secuencia (desde el paso ${steps.length + 1}). Los reciben los leads que siguen en secuencia y los nuevos; los que ya terminaron, no.`
                  : "Se cambia el mensaje en la secuencia de esta campaña cuando toque. Las variantes A/B, si las tiene, no se tocan."}
                {" "}Puedes usar variables como <span className="font-semibold text-[#6a4cff] dark:text-[#9480F7]">{"{{first_name}}"}</span>.
              </DialogDescription>
            </div>
          </DialogHeader>
        </div>

        <div className="space-y-4 px-5 pb-2 sm:px-8">
          {mode === "add" ? (
            <ol className="space-y-4">
              {fus.map((f, i) => (
                <li key={f.key} className={cn("space-y-3.5 rounded-[20px] border border-[#ecebfa] bg-card p-4 shadow-[0_6px_18px_rgba(82,94,170,.06)] transition-opacity dark:border-border sm:p-5", !f.on && "opacity-60")}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2.5 text-[17px] font-bold text-foreground">
                      <span className="grid h-8 w-8 place-items-center rounded-full bg-[#6a4cff] text-sm font-bold text-white shadow-[0_4px_10px_rgba(106,76,255,.35)]">{steps.length + 1 + i}</span>
                      Follow-up {i + 1}
                    </span>
                    <span className="flex items-center gap-1.5">
                      <Switch checked={f.on} onCheckedChange={(v) => setFu(f.key, { on: v })} aria-label={`Incluir follow-up ${i + 1}`} className="data-[state=checked]:bg-[#6a4cff]" />
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button type="button" className="grid h-8 w-8 place-items-center rounded-lg text-muted-foreground hover:bg-muted hover:text-foreground" aria-label={`Opciones del follow-up ${i + 1}`}><MoreHorizontal className="h-5 w-5" /></button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end">
                          <DropdownMenuItem disabled={fus.length >= 8} onSelect={() => setFus((l) => { const k = l.findIndex((x) => x.key === f.key); const c = { ...f, key: ++fuSeq }; return [...l.slice(0, k + 1), c, ...l.slice(k + 1)]; })}>
                            <Copy className="mr-2 h-4 w-4" /> Duplicar
                          </DropdownMenuItem>
                          <DropdownMenuItem disabled={fus.length <= 1} className="text-destructive focus:text-destructive" onSelect={() => setFus((l) => l.filter((x) => x.key !== f.key))}>
                            <Trash2 className="mr-2 h-4 w-4" /> Quitar
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </span>
                  </div>
                  <DelayRow id={`fu-espera-${f.key}`} amount={f.amount} unit={f.unit} onChange={(amount, unit) => setFu(f.key, { amount, unit })} />
                  {subjectRow(`fu-asunto-${f.key}`, f.subject, (v) => setFu(f.key, { subject: v }))}
                  <MessageEditor id={`fu-cuerpo-${f.key}`} value={f.body} onChange={(v) => setFu(f.key, { body: v })} vars={vars} />
                </li>
              ))}
              <li>
                <button type="button" onClick={() => setFus((l) => [...l, blankFu()])} disabled={fus.length >= 8}
                  className="flex h-12 w-full items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[#c9bfff] text-[15px] font-semibold text-[#6a4cff] dark:text-[#9480F7] transition-colors hover:bg-[#f6f4ff] disabled:opacity-50 dark:border-primary/40 dark:hover:bg-primary/10">
                  <Plus className="h-4 w-4" /> Añadir otro follow-up
                </button>
              </li>
            </ol>
          ) : (
            <div className="space-y-3.5 rounded-[20px] border border-[#ecebfa] bg-card p-4 shadow-[0_6px_18px_rgba(82,94,170,.06)] dark:border-border sm:p-5">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <Pill icon={<Layers className="h-4 w-4" />}>Paso</Pill>
                <Select value={stepId} onValueChange={pickStep}>
                  <SelectTrigger className="h-10 flex-1 rounded-xl" aria-label="Mensaje que se cambia"><SelectValue placeholder="Elige el mensaje que quieres cambiar" /></SelectTrigger>
                  <SelectContent>
                    {steps.map((s) => <SelectItem key={s.id} value={s.id}>Paso {s.step_order}: {s.subject || "(mismo hilo)"}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <DelayRow id="copy-espera" amount={edit.amount} unit={edit.unit} onChange={(amount, unit) => setEdit((x) => ({ ...x, amount, unit }))} />
              {subjectRow("copy-asunto", edit.subject, (v) => setEdit((x) => ({ ...x, subject: v })))}
              <MessageEditor id="copy-cuerpo" value={edit.body} onChange={(v) => setEdit((x) => ({ ...x, body: v }))} vars={vars} rows={8} />
            </div>
          )}
          <WhenPicker trigger={trigger} setTrigger={setTrigger} when={when} setWhen={setWhen} pct={pct} setPct={setPct} pctHint={pctHint(pct)} />
        </div>

        <DialogFooter className="sticky bottom-0 mt-4 gap-2 border-t border-[#efeff6] bg-card/95 px-5 py-4 backdrop-blur dark:border-border sm:px-8">
          <Button variant="outline" className="h-11 rounded-xl px-6" onClick={() => onOpenChange(false)} disabled={saving}>Cancelar</Button>
          <Button onClick={save} disabled={saving} className="h-11 gap-2 rounded-xl bg-[#6a4cff] px-6 text-white shadow-[0_8px_20px_rgba(106,76,255,.35)] hover:bg-[#5b3df5]">
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CalendarDays className="h-4 w-4" />}
            {mode === "add" ? "Programar follow-ups" : "Programar cambio"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
