import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle, ArrowDown, ArrowUp, CalendarCheck2, CalendarX2, Check, ChevronDown, Clock, ExternalLink, Filter, Loader2, Mail, Plus, RefreshCw, RotateCcw, Send, Settings2, Trash2, UserX, Video, X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { gcalCall, GoogleCalendarMark, type GcalStatus } from "@/components/settings/GoogleCalendarCard";
import { FlujoSinAceptar } from "@/components/seguimiento/FlujoSinAceptar";
import { HistorialInvitado } from "@/components/seguimiento/HistorialInvitado";

/* Embudo de ventas (09-12-2026, petición del dueño): conectado a Google Calendar. Cada lead es una bola en
   la capa donde está (agendada → aceptó → reunión → show → etapas propias). Tras la reunión se marca show o
   no-show; a los no-show se les reenvía solo el enlace del calendario del que vinieron para volver a agendar. */

export interface FunnelLead {
  email: string; name: string | null; place: string; rebooked: boolean; reached: number; manual_stage: string | null; note: string | null;
  mails: number; last_mail_at: string | null; agenda: string | null; agenda_source: string | null; agenda_from_event: boolean;
  noshow_sent: number; noshow_next: string | null;
  current: { id: string; summary: string | null; start_at: string; end_at: string | null; partstat: string; outcome: string | null; meeting_url: string | null; last_error: string | null } | null;
  meetings: { id: string; summary: string | null; start_at: string; partstat: string; event_status: string; outcome: string | null }[];
}
interface FunnelResp {
  stages: { id: string; name: string }[]; leads: FunnelLead[]; noshow_auto: boolean; auto_send: boolean;
  rebook_url: string | null; calendly_url: string | null; timezone: string | null;
}

const CORE = [
  { id: "invited", name: "Agendada", hint: "Invitación enviada, sin aceptar" },
  { id: "accepted", name: "Aceptó", hint: "Ha aceptado la invitación" },
  { id: "meeting", name: "Reunión", hint: "Ya pasó: márcala como show o no-show" },
  { id: "show", name: "Show", hint: "Se presentó a la reunión" },
];
export const PLACE_LABEL: Record<string, string> = {
  invited: "Agendada · sin aceptar", accepted: "Aceptó", meeting: "Reunión por marcar", show: "Show", no_show: "No-show", declined: "Rechazó o canceló", lost: "Perdido",
};

/** Capas del embudo (las fijas y las propias) con cuántos están ahí ahora y cuántos han llegado. Puro. */
export function funnelLayers(leads: FunnelLead[], stages: { id: string; name: string }[]) {
  const layers = [...CORE.map((c) => ({ ...c, custom: false })), ...stages.map((s) => ({ id: s.id, name: s.name, hint: "Etapa tuya: muévelos a mano", custom: true }))];
  return layers.map((l, i) => {
    const reached = leads.filter((x) => x.reached >= i).length;
    const prev = i ? leads.filter((x) => x.reached >= i - 1).length : reached;
    return { ...l, index: i, here: leads.filter((x) => x.place === l.id), reached, rate: i && prev ? Math.round((reached / prev) * 100) : null };
  });
}

const initials = (l: FunnelLead) => {
  const n = (l.name || l.email.split("@")[0]).replace(/[^\p{L}\s.]/gu, " ").trim().split(/[\s.]+/).filter(Boolean);
  return ((n[0]?.[0] || "?") + (n[1]?.[0] || "")).toUpperCase();
};
const HUES = [262, 221, 199, 172, 142, 32, 340, 291];
const hueOf = (s: string) => HUES[[...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % HUES.length];
const when = (iso: string) => new Date(iso).toLocaleString("es-ES", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

function Bubble({ lead, onClick, size = 36 }: { lead: FunnelLead; onClick: () => void; size?: number }) {
  const h = hueOf(lead.email);
  return (
    <button type="button" onClick={onClick} title={`${lead.name || lead.email} · ${PLACE_LABEL[lead.place] || "Etapa propia"}`} aria-label={lead.name || lead.email}
      className="group relative flex-shrink-0 rounded-full transition-transform hover:z-10 hover:scale-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white">
      <span className="flex items-center justify-center rounded-full font-semibold text-white shadow-md ring-2 ring-white/80"
        style={{ width: size, height: size, fontSize: size * 0.36, background: `linear-gradient(135deg, hsl(${h} 70% 58%), hsl(${h + 25} 70% 46%))` }}>
        {initials(lead)}
      </span>
      {lead.place === "meeting" && <span className="absolute -right-0.5 -top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-amber-400 text-[10px] font-bold text-amber-950 ring-2 ring-white">?</span>}
      {lead.rebooked && <span className="absolute -right-0.5 -top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-emerald-500 text-white ring-2 ring-white"><RotateCcw className="h-2.5 w-2.5" /></span>}
    </button>
  );
}

function BubbleRow({ leads, onPick, max = 18, size }: { leads: FunnelLead[]; onPick: (l: FunnelLead) => void; max?: number; size?: number }) {
  const [all, setAll] = useState(false);
  const shown = all ? leads : leads.slice(0, max);
  return (
    <div className="flex flex-wrap items-center justify-center gap-1.5">
      {shown.map((l) => <Bubble key={l.email} lead={l} onClick={() => onPick(l)} size={size} />)}
      {leads.length > max && !all && (
        <button type="button" onClick={() => setAll(true)} className="flex h-9 items-center rounded-full bg-white/25 px-3 text-xs font-semibold text-white ring-1 ring-white/50 hover:bg-white/35">+{leads.length - max}</button>
      )}
    </div>
  );
}

export function EmbudoPanel() {
  const [conn, setConn] = useState<GcalStatus | null>(null);
  const [data, setData] = useState<FunnelResp | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [hist, setHist] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [design, setDesign] = useState(false);

  const load = useCallback(async () => {
    try {
      const s = await gcalCall({ action: "status" });
      setConn(s);
      if (s.connected) setData(await gcalCall<FunnelResp>({ action: "funnel" }));
    } catch (e: any) { toast.error(e.message); setConn((c) => c || { connected: false }); }
  }, []);
  useEffect(() => { void load(); const t = setInterval(() => { if (!document.hidden) void load(); }, 60_000); return () => clearInterval(t); }, [load]);

  const leads = data?.leads || [];
  const layers = useMemo(() => funnelLayers(leads, data?.stages || []), [leads, data?.stages]);
  const exits = useMemo(() => ({
    no_show: leads.filter((l) => l.place === "no_show"),
    declined: leads.filter((l) => l.place === "declined"),
    lost: leads.filter((l) => l.place === "lost"),
  }), [leads]);
  const kpi = useMemo(() => {
    const shows = leads.filter((l) => l.meetings.some((m) => m.outcome === "show")).length;
    const noshows = leads.filter((l) => l.meetings.some((m) => m.outcome === "no_show")).length;
    const recovered = leads.filter((l) => l.rebooked).length;
    const last = layers[layers.length - 1];
    return { total: leads.length, showRate: shows + noshows ? Math.round((shows / (shows + noshows)) * 100) : null, shows, noshows, recovered, won: last?.reached || 0, wonName: last?.name || "" };
  }, [leads, layers]);
  const toMark = leads.filter((l) => l.place === "meeting");
  const lead = sel ? leads.find((l) => l.email === sel) || null : null;

  const outcome = async (l: FunnelLead, o: "show" | "no_show" | null) => {
    if (!l.current) return;
    setBusy(l.email);
    try {
      await gcalCall({ action: "outcome", id: l.current.id, outcome: o });
      toast.success(o === "show" ? `${l.name || l.email}: show` : o === "no_show" ? `${l.name || l.email}: no-show${data?.noshow_auto && data?.auto_send ? " · le reenviaremos el enlace para agendar" : ""}` : "Sin marcar");
      await load();
    } catch (e: any) { toast.error(e.message); }
    finally { setBusy(null); }
  };
  const moveTo = async (l: FunnelLead, stage: string | null) => {
    setBusy(l.email);
    try { await gcalCall({ action: "lead_stage", email: l.email, stage }); await load(); toast.success(stage ? `Movido a «${stage === "lost" ? "Perdido" : data?.stages.find((s) => s.id === stage)?.name}»` : "Vuelve a su etapa automática"); }
    catch (e: any) { toast.error(e.message); }
    finally { setBusy(null); }
  };

  if (!conn) return <p className="flex items-center gap-2 p-6 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Cargando embudo…</p>;
  if (!conn.connected) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center gap-3 p-10 text-center">
          <GoogleCalendarMark size={52} />
          <h2 className="text-lg font-semibold">Conecta tu Google Calendar</h2>
          <p className="max-w-md text-sm text-muted-foreground">El embudo se llena solo con tus reuniones: quién agenda, quién acepta, quién se presenta y quién no.</p>
          <Button asChild><Link to="/settings?tab=conexiones">Ir a Configuración › Conexiones</Link></Button>
        </CardContent>
      </Card>
    );
  }

  const n = layers.length;
  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: "Leads en el embudo", v: String(kpi.total), sub: "últimos 4 meses" },
          { label: "Show rate", v: kpi.showRate === null ? "—" : `${kpi.showRate} %`, sub: `${kpi.shows} show · ${kpi.noshows} no-show` },
          { label: "No-shows recuperados", v: String(kpi.recovered), sub: "volvieron a agendar" },
          { label: `Llegan a ${kpi.wonName}`, v: String(kpi.won), sub: kpi.total ? `${Math.round((kpi.won / kpi.total) * 100)} % de los agendados` : "aún sin datos" },
        ].map((k) => (
          <Card key={k.label}><CardContent className="p-4"><p className="text-2xl font-semibold">{k.v}</p><p className="text-xs font-medium text-foreground/80">{k.label}</p><p className="text-[11px] text-muted-foreground">{k.sub}</p></CardContent></Card>
        ))}
      </div>

      {toMark.length > 0 && (
        <Card className="border-amber-300/70 bg-amber-50/70 dark:border-amber-500/30 dark:bg-amber-950/20">
          <CardContent className="space-y-2 p-4">
            <p className="flex items-center gap-2 text-sm font-semibold text-amber-900 dark:text-amber-200"><AlertTriangle className="h-4 w-4" /> {toMark.length} reunión{toMark.length === 1 ? "" : "es"} por marcar: ¿se presentaron?</p>
            <ul className="divide-y divide-amber-200/70 dark:divide-amber-500/20">
              {toMark.slice(0, 8).map((l) => (
                <li key={l.email} className="flex flex-wrap items-center gap-2 py-2">
                  <Bubble lead={l} onClick={() => setSel(l.email)} size={30} />
                  <button type="button" onClick={() => setSel(l.email)} className="min-w-0 flex-1 text-left">
                    <p className="truncate text-sm font-medium">{l.name || l.email}</p>
                    <p className="truncate text-xs text-muted-foreground">{l.current?.summary || "Reunión"} · {l.current ? when(l.current.start_at) : ""}</p>
                  </button>
                  <Button size="sm" variant="outline" className="h-8 gap-1 border-emerald-300 text-emerald-700 hover:bg-emerald-50" disabled={busy === l.email} onClick={() => void outcome(l, "show")}><Check className="h-3.5 w-3.5" /> Show</Button>
                  <Button size="sm" variant="outline" className="h-8 gap-1 border-red-300 text-red-700 hover:bg-red-50" disabled={busy === l.email} onClick={() => void outcome(l, "no_show")}><UserX className="h-3.5 w-3.5" /> No-show</Button>
                </li>
              ))}
            </ul>
          </CardContent>
        </Card>
      )}

      <div className="grid gap-4 lg:grid-cols-[1fr_280px]">
        <Card className="overflow-hidden">
          <CardContent className="p-4 sm:p-6">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
              <p className="flex items-center gap-2 text-sm font-semibold"><Filter className="h-4 w-4 text-primary" /> Embudo de ventas</p>
              <div className="flex gap-2">
                <Button variant="ghost" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => void load()}><RefreshCw className="h-3.5 w-3.5" /> Actualizar</Button>
                <Button variant={design ? "default" : "outline"} size="sm" className="h-8 gap-1.5 text-xs" onClick={() => setDesign((v) => !v)}><Settings2 className="h-3.5 w-3.5" /> Diseñar embudo</Button>
              </div>
            </div>
            <div className="flex flex-col items-center" aria-label="Embudo">
              {layers.map((l, i) => {
                const w = 100 - (i * 52) / Math.max(1, n - 1);
                const wn = 100 - ((i + 1) * 52) / Math.max(1, n - 1);
                const inset = i === n - 1 ? 3 : ((w - wn) / 2 / w) * 100;
                const light = 62 - i * (22 / Math.max(1, n - 1));
                return (
                  <div key={l.id} className="w-full">
                    <div className="relative mx-auto" style={{ width: `${w}%` }}>
                      <div className="flex min-h-[92px] flex-col items-center justify-center gap-2 py-3 text-white"
                        style={{
                          clipPath: `polygon(0 0, 100% 0, ${100 - inset}% 100%, ${inset}% 100%)`,
                          paddingLeft: `${inset + 2}%`, paddingRight: `${inset + 2}%`,
                          background: `linear-gradient(180deg, hsl(${262 - i * 9} 78% ${light}%), hsl(${262 - i * 9} 74% ${light - 7}%))`,
                        }}>
                        <div className="flex items-baseline gap-2 text-center">
                          <span className="text-sm font-semibold drop-shadow-sm">{l.name}</span>
                          <span className="text-xs text-white/85">{l.here.length} aquí</span>
                        </div>
                        {l.here.length ? <BubbleRow leads={l.here} onPick={(x) => setSel(x.email)} max={Math.max(4, Math.round(18 * (w / 100)))} size={i > n - 3 ? 32 : 36} />
                          : <span className="text-[11px] text-white/70">{l.hint}</span>}
                      </div>
                    </div>
                    {i < n - 1 && (
                      <p className="flex items-center justify-center gap-1.5 py-1 text-[11px] text-muted-foreground">
                        <ArrowDown className="h-3 w-3" /> {layers[i + 1].reached} de {l.reached} llegan a «{layers[i + 1].name}»{layers[i + 1].rate !== null && <b className="text-foreground">· {layers[i + 1].rate} %</b>}
                        {l.reached - layers[i + 1].reached > 0 && <span className="text-red-600/80">· se quedan {l.reached - layers[i + 1].reached}</span>}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
            {!leads.length && <p className="mt-4 text-center text-sm text-muted-foreground">Todavía no hay reuniones con gente de fuera: cuando agenden, aparecerán aquí.</p>}
          </CardContent>
        </Card>

        <div className="space-y-3">
          {[
            { key: "no_show", title: "No-show", icon: UserX, cls: "text-red-600", text: data?.noshow_auto && data?.auto_send ? "Les reenviamos el enlace para volver a agendar." : "Reenvío del enlace apagado.", list: exits.no_show },
            { key: "declined", title: "Rechazó o canceló", icon: CalendarX2, cls: "text-slate-500", text: "Dijeron que no a la invitación.", list: exits.declined },
            { key: "lost", title: "Perdidos", icon: X, cls: "text-slate-500", text: "Los que marcas tú como perdidos.", list: exits.lost },
          ].map((x) => (
            <Card key={x.key}>
              <CardContent className="space-y-2 p-4">
                <p className={cn("flex items-center gap-2 text-sm font-semibold", x.cls)}><x.icon className="h-4 w-4" /> {x.title} <span className="ml-auto rounded-full bg-muted px-2 py-0.5 text-xs text-foreground">{x.list.length}</span></p>
                <p className="text-[11px] text-muted-foreground">{x.text}</p>
                {x.list.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 rounded-xl bg-muted/50 p-2">
                    {x.list.map((l) => <Bubble key={l.email} lead={l} onClick={() => setSel(l.email)} size={30} />)}
                  </div>
                )}
              </CardContent>
            </Card>
          ))}
        </div>
      </div>

      {design && data && <DisenoEmbudo conn={conn} data={data} onSaved={(s) => { setConn(s); void load(); }} />}

      <LeadSheet lead={lead} stages={data?.stages || []} busy={busy === lead?.email} auto={!!(data?.noshow_auto && data?.auto_send)}
        onClose={() => setSel(null)} onOutcome={outcome} onMove={moveTo} onReload={load}
        onHistory={(id) => { setSel(null); setHist(id); }} />
      <HistorialInvitado meetingId={hist} onClose={() => setHist(null)} />
    </div>
  );
}

function LeadSheet({ lead, stages, busy, auto, onClose, onOutcome, onMove, onReload, onHistory }: {
  lead: FunnelLead | null; stages: { id: string; name: string }[]; busy: boolean; auto: boolean;
  onClose: () => void; onOutcome: (l: FunnelLead, o: "show" | "no_show" | null) => void; onMove: (l: FunnelLead, s: string | null) => void;
  onReload: () => Promise<void>; onHistory: (meetingId: string) => void;
}) {
  const [note, setNote] = useState("");
  const [sending, setSending] = useState(false);
  useEffect(() => { setNote(lead?.note || ""); }, [lead?.email, lead?.note]);
  if (!lead) return <Sheet open={false} onOpenChange={() => onClose()}><SheetContent /></Sheet>;
  const cur = lead.current;
  const started = cur ? Date.parse(cur.start_at) <= Date.now() : false;
  const saveNote = async () => {
    if ((lead.note || "") === note) return;
    try { await gcalCall({ action: "lead_stage", email: lead.email, note }); toast.success("Nota guardada"); await onReload(); } catch (e: any) { toast.error(e.message); }
  };
  const sendNoShow = async () => {
    if (!cur) return;
    setSending(true);
    try { const r = await gcalCall<{ step: string }>({ action: "noshow_send", id: cur.id }); toast.success(`«${r.step}» enviado a ${lead.email}`); await onReload(); }
    catch (e: any) { toast.error(e.message); }
    finally { setSending(false); }
  };
  return (
    <Sheet open onOpenChange={(v) => { if (!v) onClose(); }}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        <SheetHeader className="text-left">
          <div className="flex items-center gap-3">
            <Bubble lead={lead} onClick={() => undefined} size={48} />
            <div className="min-w-0">
              <SheetTitle className="truncate">{lead.name || lead.email}</SheetTitle>
              <SheetDescription className="truncate">{lead.email}</SheetDescription>
            </div>
          </div>
        </SheetHeader>

        <div className="mt-5 space-y-4">
          <div className="flex flex-wrap gap-2">
            <span className="rounded-full bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary">{PLACE_LABEL[lead.place] || stages.find((s) => s.id === lead.place)?.name || lead.place}</span>
            {lead.rebooked && <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2.5 py-1 text-xs font-semibold text-emerald-700"><RotateCcw className="h-3 w-3" /> Volvió a agendar</span>}
            <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2.5 py-1 text-xs"><Mail className="h-3 w-3" /> {lead.mails} correo{lead.mails === 1 ? "" : "s"}</span>
          </div>

          {cur && (
            <div className="space-y-2 rounded-xl border border-border p-3">
              <p className="text-sm font-medium">{cur.summary || "Reunión"}</p>
              <p className="flex items-center gap-1.5 text-xs text-muted-foreground"><Clock className="h-3 w-3" /> {when(cur.start_at)}</p>
              {cur.meeting_url && <a href={cur.meeting_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-primary hover:underline"><Video className="h-3 w-3" /> Enlace de la reunión</a>}
              {started ? (
                <div className="flex flex-wrap gap-2 pt-1">
                  <Button size="sm" variant={cur.outcome === "show" ? "default" : "outline"} className={cn("h-9 flex-1 gap-1.5", cur.outcome === "show" && "bg-emerald-600 hover:bg-emerald-700")} disabled={busy} onClick={() => onOutcome(lead, cur.outcome === "show" ? null : "show")}>
                    <Check className="h-4 w-4" /> Show
                  </Button>
                  <Button size="sm" variant={cur.outcome === "no_show" ? "default" : "outline"} className={cn("h-9 flex-1 gap-1.5", cur.outcome === "no_show" && "bg-red-600 hover:bg-red-700")} disabled={busy} onClick={() => onOutcome(lead, cur.outcome === "no_show" ? null : "no_show")}>
                    <UserX className="h-4 w-4" /> No-show
                  </Button>
                </div>
              ) : <p className="text-[11px] text-muted-foreground">Cuando empiece la reunión podrás marcar si se presentó.</p>}
              {cur.last_error && <p className="text-xs text-red-600">{cur.last_error}</p>}
            </div>
          )}

          {lead.place === "no_show" && (
            <div className="space-y-2 rounded-xl border border-red-200 bg-red-50/60 p-3 dark:border-red-500/30 dark:bg-red-950/20">
              <p className="text-sm font-semibold text-red-800 dark:text-red-300">No se presentó</p>
              <p className="text-xs text-muted-foreground">
                {lead.agenda
                  ? <>Enlace para volver a agendar: <a href={lead.agenda} target="_blank" rel="noreferrer" className="break-all text-primary hover:underline">{lead.agenda}</a> <span className="whitespace-nowrap">({lead.agenda_source}{lead.agenda_from_event ? ", del calendario de donde vino" : ", el de tus ajustes"})</span></>
                  : <>No sé de qué calendario vino: pon tu enlace para agendar en «Diseñar embudo».</>}
              </p>
              <p className="text-xs text-muted-foreground">
                {lead.noshow_sent ? `Ya le hemos escrito ${lead.noshow_sent} ${lead.noshow_sent === 1 ? "vez" : "veces"}. ` : ""}
                {auto ? (lead.noshow_next ? `Ahora sale: ${lead.noshow_next}.` : "El flujo sigue solo hasta que vuelva a agendar.") : "El envío automático está apagado."}
              </p>
              <Button size="sm" className="h-8 gap-1.5" disabled={sending || !lead.agenda} onClick={() => void sendNoShow()}>
                {sending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />} Reenviar el enlace ahora
              </Button>
            </div>
          )}

          <div className="space-y-1.5">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Etapa</p>
            <Select value={lead.manual_stage || "auto"} onValueChange={(v) => onMove(lead, v === "auto" ? null : v)} disabled={busy}>
              <SelectTrigger aria-label="Etapa del lead"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="auto">Automática (según el calendario)</SelectItem>
                {stages.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
                <SelectItem value="lost">Perdido</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-1.5">
            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Notas</p>
            <Textarea rows={3} value={note} onChange={(e) => setNote(e.target.value)} onBlur={() => void saveNote()} placeholder="Lo que quieras recordar de este lead" aria-label="Notas del lead" />
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Reuniones</p>
              {cur && <Button variant="ghost" size="sm" className="h-7 gap-1 text-xs" onClick={() => onHistory(cur.id)}><Mail className="h-3 w-3" /> Ver correos</Button>}
            </div>
            <ul className="space-y-1.5">
              {lead.meetings.map((m) => (
                <li key={m.id} className="flex items-center gap-2 rounded-lg border border-border px-2.5 py-1.5 text-xs">
                  {m.event_status === "cancelled" ? <CalendarX2 className="h-3.5 w-3.5 text-muted-foreground" /> : <CalendarCheck2 className="h-3.5 w-3.5 text-primary" />}
                  <span className="min-w-0 flex-1 truncate">{m.summary || "Reunión"} · {when(m.start_at)}</span>
                  <span className="text-muted-foreground">{m.event_status === "cancelled" ? "cancelada" : m.outcome === "show" ? "show" : m.outcome === "no_show" ? "no-show" : m.partstat === "ACCEPTED" ? "aceptada" : m.partstat === "DECLINED" ? "rechazada" : "sin aceptar"}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}

/** Diseñar el embudo: etapas propias y qué pasa con los no-show. */
function DisenoEmbudo({ conn, data, onSaved }: { conn: GcalStatus; data: FunnelResp; onSaved: (s: GcalStatus) => void }) {
  const [stages, setStages] = useState(data.stages);
  const [url, setUrl] = useState(data.rebook_url || "");
  const [busy, setBusy] = useState(false);
  useEffect(() => { setStages(data.stages); }, [JSON.stringify(data.stages)]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = JSON.stringify(stages) !== JSON.stringify(data.stages);
  const save = async (patch: Record<string, unknown>, msg: string) => {
    setBusy(true);
    try { const s = await gcalCall<GcalStatus>({ action: "settings", ...patch }); onSaved(s); toast.success(msg); }
    catch (e: any) { toast.error(e.message); }
    finally { setBusy(false); }
  };
  const move = (i: number, d: -1 | 1) => setStages((xs) => { const a = [...xs]; [a[i], a[i + d]] = [a[i + d], a[i]]; return a; });

  return (
    <div className="space-y-4">
      <Card>
        <CardContent className="space-y-3 p-5">
          <p className="text-sm font-semibold">Capas del embudo</p>
          <p className="text-xs text-muted-foreground">Las cuatro primeras se mueven solas con el calendario. Después de «Show» van las tuyas (propuesta, negociación, cliente…): a esas mueves tú a cada lead desde su ficha.</p>
          <ol className="space-y-1.5">
            {CORE.map((c, i) => (
              <li key={c.id} className="flex items-center gap-2 rounded-lg bg-muted/50 px-3 py-2 text-sm">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary/15 text-xs font-semibold text-primary">{i + 1}</span>
                <span className="font-medium">{c.name}</span><span className="text-xs text-muted-foreground">· {c.hint}</span><span className="ml-auto text-[11px] text-muted-foreground">automática</span>
              </li>
            ))}
            {stages.map((s, i) => (
              <li key={s.id} className="flex items-center gap-2 rounded-lg border border-border px-3 py-1.5">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-primary text-xs font-semibold text-primary-foreground">{CORE.length + i + 1}</span>
                <Input aria-label={`Nombre de la etapa ${i + 1}`} value={s.name} maxLength={40} className="h-8 flex-1" onChange={(e) => setStages((xs) => xs.map((x) => (x.id === s.id ? { ...x, name: e.target.value } : x)))} />
                <Button size="icon" variant="ghost" className="h-7 w-7" aria-label="Subir" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp className="h-3.5 w-3.5" /></Button>
                <Button size="icon" variant="ghost" className="h-7 w-7" aria-label="Bajar" disabled={i === stages.length - 1} onClick={() => move(i, 1)}><ArrowDown className="h-3.5 w-3.5" /></Button>
                <Button size="icon" variant="ghost" className="h-7 w-7 text-muted-foreground hover:text-red-600" aria-label={`Quitar «${s.name}»`} onClick={() => setStages((xs) => xs.filter((x) => x.id !== s.id))}><Trash2 className="h-3.5 w-3.5" /></Button>
              </li>
            ))}
          </ol>
          <div className="flex flex-wrap justify-between gap-2">
            <Button variant="outline" size="sm" className="gap-1.5" disabled={stages.length >= 8} onClick={() => setStages((xs) => [...xs, { id: `e${Date.now().toString(36)}`, name: "Nueva etapa" }])}><Plus className="h-3.5 w-3.5" /> Añadir etapa</Button>
            <Button size="sm" disabled={!dirty || busy} onClick={() => void save({ funnel_stages: stages }, "Embudo guardado")} className="gap-1.5">{busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Guardar capas</Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardContent className="space-y-3 p-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="text-sm font-semibold">Reenviar el enlace a los no-show</p>
              <p className="text-xs text-muted-foreground">Al marcar un no-show le escribimos con el enlace del calendario de donde vino la reunión (el «Reprogramar» de Calendly, tu página de Cal.com o de Google…). Se para en cuanto vuelve a agendar.</p>
            </div>
            <Switch aria-label="Reenviar el enlace a los no-show" checked={conn.noshow_auto !== false} disabled={busy} onCheckedChange={(v) => void save({ noshow_auto: v }, v ? "Reenvío a no-show activado" : "Reenvío a no-show apagado")} />
          </div>
          <div className="space-y-1.5">
            <p className="text-xs font-medium">Si la reunión no trae enlace, usar este</p>
            <div className="flex gap-2">
              <Input value={url} onChange={(e) => setUrl(e.target.value)} placeholder={data.calendly_url || "https://calendly.com/tu-usuario/30min"} aria-label="Enlace para agendar por defecto" />
              <Button size="sm" variant="outline" className="h-10" disabled={busy || url === (data.rebook_url || "")} onClick={() => void save({ rebook_url: url }, "Enlace guardado")}>Guardar</Button>
            </div>
            {data.calendly_url && !data.rebook_url && <p className="text-[11px] text-muted-foreground">Si lo dejas vacío, se usa tu página de Calendly conectada: <a className="text-primary hover:underline" href={data.calendly_url} target="_blank" rel="noreferrer">{data.calendly_url} <ExternalLink className="inline h-3 w-3" /></a></p>}
            {!data.auto_send && <p className="text-[11px] text-amber-700">Ojo: «Enviar los correos solo» está apagado en Conexiones › Google Calendar, así que no sale nada solo.</p>}
          </div>
        </CardContent>
      </Card>

      <FlujoSinAceptar status={conn} onSaved={onSaved} mode="noshow" />
      <div className="flex justify-end"><Button variant="ghost" size="sm" className="gap-1 text-xs" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}><ChevronDown className="h-3 w-3 rotate-180" /> Volver arriba</Button></div>
    </div>
  );
}
