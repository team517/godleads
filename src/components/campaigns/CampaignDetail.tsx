import { useState, useEffect, useRef, lazy, Suspense, useCallback, type ReactNode } from "react";
import { CalendarClock, ChevronRight, MoreHorizontal, Pause, Play, Redo2, SendHorizonal, ShieldCheck, Sparkles, Undo2, AlertTriangle } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Popover, PopoverAnchor, PopoverContent } from "@/components/ui/popover";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useWidget } from "@/hooks/useWidget";
import type { DailyRpcRow } from "@/lib/daily-rows";
import { campaignHealthReason, type CampaignHealthRow } from "@/lib/campaign-health";
import { CampaignHealthChip } from "@/components/campaigns/CampaignsTable";
import { useAuth } from "@/contexts/AuthContext";
import { canUseSchedule } from "@/lib/campaign-schedule";
import { LAUNCH_TERMS, allTermsAccepted, readLaunchTerms, writeLaunchTerms } from "@/lib/launch-terms";
import { myZone, shortStart, longWhen, type CampaignStart } from "@/lib/campaign-start";
import "./campaigns-design.css";

/* Ficha de una campaña con el diseño de Funnyleads (18-12-2026): ruta «Campañas › nombre · estado»,
   «Guardar» y «Lanzar campaña» a la derecha y las pestañas Analítica · Leads · Secuencia ·
   Calendario · Opciones. Todo lo de antes sigue: «Enviados» es la pestaña «Actividad» de Analítica;
   CRM y Bajas van en Leads; Cuentas, Horario y Opciones son la página única «Opciones»; las órdenes
   del menú ⋯ (prueba, IA, variables, deshacer) siguen actuando sobre el editor. */

// Cada sección se carga sólo al abrirla (Analítica trae recharts, las demás también pesan).
const CampaignAnalytics = lazy(() => import("./CampaignAnalytics"));
const CampaignLeads = lazy(() => import("./CampaignLeads"));
const CampaignSequences = lazy(() => import("./CampaignSequences"));
const CampaignOptions = lazy(() => import("./CampaignOptions"));
const CampaignCRM = lazy(() => import("./CampaignCRM"));
const CampaignUnsubscribes = lazy(() => import("./CampaignUnsubscribes"));
const CampaignProgramacion = lazy(() => import("./CampaignProgramacion"));
const CampaignStartPanel = lazy(() => import("./CampaignStartPanel"));

export type CampaignTab = "analytics" | "leads" | "editor" | "programacion" | "settings";
type Command = { type: "undo" | "redo" | "fix" | "generate" | "test" | "save"; n: number };

const TABS: { id: CampaignTab; label: string }[] = [
  { id: "analytics", label: "Analítica" },
  { id: "leads", label: "Leads" },
  { id: "editor", label: "Secuencia" },
  { id: "programacion", label: "Calendario" }, // solo hello@ y support@ (canUseSchedule)
  { id: "settings", label: "Opciones" },
];

const STATUS: Record<string, { label: string; cls: string }> = {
  active: { label: "Activa", cls: "fc-pill-active" },
  paused: { label: "Pausada", cls: "fc-pill-paused" },
  draft: { label: "Borrador", cls: "fc-pill-draft" },
  completed: { label: "Completada", cls: "fc-pill-completed" },
};


interface Props {
  campaign: any;
  /** El nombre editable (lo pinta la página, que sabe guardarlo). */
  nameSlot: ReactNode;
  /** Métricas de la lista (la página mezcla `contacted` con el progreso de leads). */
  metrics?: any;
  /** Salud de la campaña activa (campaign_health_mine): por qué no envía; null/ausente = sin chip. */
  health?: CampaignHealthRow | null;
  /** Fila CRUDA de campaign_metrics_v2 para la pestaña Analítica (respeta "Reiniciar analíticas"). */
  rawMetrics?: any;
  /** Leads ya escritos / total de la campaña (campaign_lead_counts). */
  progress?: { sent: number; total: number } | null;
  metricsError?: string | null;
  onRetryMetrics?: () => void;
  onBack: () => void;
  onToggleStatus: () => void;
  /** «Programar campaña»: la fecha puesta (o null). Sin `onSchedule` no sale el botón. */
  start?: CampaignStart | null;
  onSchedule?: (t: number) => Promise<boolean>;
  onCancelStart?: () => Promise<boolean>;
  /** Tras "Reiniciar analíticas": la página vuelve a pedir las métricas de las campañas. */
  onMetricsStale?: () => void;
  /** Funny ha cambiado algo de la campaña (nombre, opciones…): la página la vuelve a leer. */
  onChanged?: () => void;
  /** Pestaña con la que se abre (por defecto la Secuencia). */
  initialTab?: CampaignTab;
  /** Orden para el editor al abrir (p. ej. «generate» al crearla con «Que Funny la escriba»). */
  initialCommand?: "generate" | null;
}

const Loading = () => <div className="py-12 text-center text-sm text-muted-foreground">Cargando…</div>;

export default function CampaignDetail({ campaign, nameSlot, metrics, health, rawMetrics, progress, metricsError, onRetryMetrics, onBack, onToggleStatus, start = null, onSchedule, onCancelStart, onMetricsStale, onChanged, initialTab, initialCommand }: Props) {
  const campaignId: string = campaign.id;
  const { user } = useAuth();
  const scheduleOn = canUseSchedule(user?.email);
  const tabs = scheduleOn ? TABS : TABS.filter((t) => t.id !== "programacion");
  const [tab, setTab] = useState<CampaignTab>(initialTab ?? "editor");
  const [periodDays, setPeriodDays] = useState(28);
  // Envíos/respuestas por día del periodo y del anterior (para «vs. periodo anterior»): UNA llamada
  // al abrir Analítica que alimenta las dos gráficas de «Rendimiento».
  const daily = useWidget<DailyRpcRow[]>({
    enabled: tab === "analytics",
    load: () => (supabase as any).rpc("campaign_daily_sends", { p_campaign_id: campaignId, p_days: periodDays * 2 }),
    deps: [campaignId, periodDays],
  });
  const [leadsView, setLeadsView] = useState<"leads" | "crm" | "unsubscribes">("leads");
  const [crmEnabled, setCrmEnabled] = useState(false);
  const [preview, setPreview] = useState(false);
  const [command, setCommand] = useState<Command | null>(initialCommand ? { type: initialCommand, n: 1 } : null);
  const [saveSignal, setSaveSignal] = useState(0);
  // «Antes de lanzar»: las 3 condiciones, por campaña (en este navegador).
  const [terms, setTerms] = useState<boolean[]>(() => readLaunchTerms(campaignId));
  const [blocked, setBlocked] = useState(false);
  const [startOpen, setStartOpen] = useState(false);
  const startBtn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    setTab(initialTab ?? "editor"); setPreview(false); setCommand(initialCommand ? { type: initialCommand, n: 1 } : null);
    setTerms(readLaunchTerms(campaignId)); setBlocked(false); setStartOpen(false);
    supabase.from("campaigns").select("crm_enabled").eq("id", campaignId).single().then(({ data }) => {
      if (data) setCrmEnabled((data as any).crm_enabled ?? false);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaignId]);

  const toggleCrm = async (val: boolean) => {
    setCrmEnabled(val);
    if (!val && leadsView === "crm") setLeadsView("leads");
    await supabase.from("campaigns").update({ crm_enabled: val } as any).eq("id", campaignId);
    toast.success(val ? "CRM activado" : "CRM desactivado");
  };

  const changeTerms = useCallback((next: boolean[]) => {
    setTerms(next);
    writeLaunchTerms(campaignId, next);
    if (allTermsAccepted(next)) setBlocked(false);
  }, [campaignId]);

  /** Las órdenes del ⋯ actúan sobre el editor: se abre el editor y se le pasa la orden. */
  const run = (type: Exclude<Command["type"], "save">) => { setTab("editor"); setCommand((c) => ({ type, n: (c?.n || 0) + 1 })); };

  const save = () => {
    setSaveSignal((n) => n + 1);
    if (tab === "editor") setCommand((c) => ({ type: "save", n: (c?.n || 0) + 1 }));
    else if (tab !== "settings") toast.success("Todo está guardado");
  };

  const st = STATUS[campaign.status] || STATUS.draft;
  const active = campaign.status === "active";
  const isDraft = !campaign.status || campaign.status === "draft";
  const needsTerms = isDraft && !allTermsAccepted(terms);
  const launchLabel = active ? "Pausar" : isDraft ? "Lanzar campaña" : "Reanudar";

  const launch = () => {
    // Primera vez (borrador): antes hay que aceptar las 3 condiciones de «Antes de lanzar».
    if (needsTerms) { setTab("settings"); setBlocked(true); return; }
    onToggleStatus();
  };

  // Programar: sólo lo que aún no está en marcha. En un borrador, las 3 condiciones se aceptan en el propio calendario.
  const canSchedule = !!onSchedule && !active && campaign.status !== "completed" && !campaign.admin_paused;
  const planned = canSchedule && start?.status === "scheduled" ? start : null;
  const failed = canSchedule && start?.status === "failed" ? start : null;
  const tz = myZone();

  return (
    <div className="fc-root fc-bleed" data-tour-campaign={campaign.id}>
      <div className="fc-px" style={{ paddingTop: 18 }}>
        <div className="fc-crumb">
          <button type="button" className="fc-crumb-link" onClick={onBack} aria-label="Volver a campañas" title="Volver a campañas">Campañas</button>
          <ChevronRight className="h-3.5 w-3.5" aria-hidden />
          <span className="min-w-0">{nameSlot}</span>
          <span className={cn("fc-pill", st.cls)}>{st.label}</span>
          {planned && <span className="fc-pill fc-pill-sched"><CalendarClock className="h-[13px] w-[13px]" aria-hidden />Empieza el {shortStart(Date.parse(planned.run_at), tz)}</span>}
          <CampaignHealthChip reason={campaignHealthReason(campaign.status, health)} compact />
          <span className="fc-acts">
            <button type="button" className="fc-ghost" onClick={save}>Guardar</button>
            {canSchedule && (
              <Popover open={startOpen} onOpenChange={setStartOpen}>
                <PopoverAnchor asChild>
                  <button ref={startBtn} type="button" className={cn("fc-ghost", (planned || startOpen) && "on")} onClick={() => setStartOpen((v) => !v)} aria-haspopup="dialog" aria-expanded={startOpen}
                    aria-label={planned ? "Cambiar la fecha programada" : "Programar campaña"} title={planned ? "Cambiar o quitar la fecha programada" : "Elige qué día y a qué hora empieza sola"}>
                    <CalendarClock className="h-[16px] w-[16px]" aria-hidden />
                    {planned ? "Programada" : <><span className="fc-long">Programar campaña</span><span className="fc-short">Programar</span></>}
                  </button>
                </PopoverAnchor>
                {/* El botón abre y cierra: sin esto, al pulsarlo abierto se cerraría y se volvería a abrir. */}
                <PopoverContent align="end" sideOffset={8} collisionPadding={12} aria-label="Programar campaña" className="fc-root fc-st"
                  onOpenAutoFocus={(e) => e.preventDefault()} onInteractOutside={(e) => { if (startBtn.current?.contains(e.target as Node)) e.preventDefault(); }}>
                  <Suspense fallback={<Loading />}>
                    <CampaignStartPanel campaign={campaign} start={start} needsTerms={needsTerms} onAcceptTerms={() => changeTerms(LAUNCH_TERMS.map(() => true))}
                      onSave={onSchedule!} onCancelStart={onCancelStart ?? (async () => true)} onClose={() => setStartOpen(false)} />
                  </Suspense>
                </PopoverContent>
              </Popover>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button type="button" aria-label="Más opciones" title="Más opciones" className="fc-icon-btn" style={{ width: 40, height: 40, borderRadius: 11 }}>
                  <MoreHorizontal className="h-[18px] w-[18px]" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                <DropdownMenuItem onClick={() => run("test")}><SendHorizonal className="mr-2 h-4 w-4" /> Enviar prueba</DropdownMenuItem>
                <DropdownMenuItem onClick={() => run("generate")}><Sparkles className="mr-2 h-4 w-4" /> Generar secuencia con IA</DropdownMenuItem>
                <DropdownMenuItem onClick={() => run("fix")}><ShieldCheck className="mr-2 h-4 w-4" /> Corregir variables</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => run("undo")}><Undo2 className="mr-2 h-4 w-4" /> Deshacer último cambio</DropdownMenuItem>
                <DropdownMenuItem onClick={() => run("redo")}><Redo2 className="mr-2 h-4 w-4" /> Rehacer</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            {active ? (
              <button type="button" data-tour="campaign-launch" className="fc-ghost" onClick={onToggleStatus}>
                <Pause className="h-[15px] w-[15px]" /> {launchLabel}
              </button>
            ) : (
              <button
                type="button"
                data-tour="campaign-launch"
                className="fc-btn-solid"
                onClick={launch}
                style={needsTerms ? { opacity: .55 } : undefined}
                title={needsTerms ? "Antes, acepta las 3 condiciones de «Antes de lanzar» (en Opciones)" : undefined}
              >
                {isDraft
                  ? <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12l14-7-5 14-2-6z" /></svg>
                  : <Play className="h-[15px] w-[15px]" />}
                {isDraft ? <span>Lanzar<span className="fc-long"> campaña</span></span> : launchLabel}
              </button>
            )}
          </span>
        </div>

        {/* Pestañas */}
        <nav className="fc-tabs" aria-label="Secciones de la campaña">
          {tabs.map((t) => (
            <button key={t.id} type="button" data-tour-tab={t.id} onClick={() => setTab(t.id)} aria-current={tab === t.id ? "page" : undefined} className={cn("fc-tab", tab === t.id && "on")}>
              {t.label}
            </button>
          ))}
        </nav>
      </div>

      {blocked && needsTerms && tab === "settings" && (
        <div className="fc-px"><div className="fc-banner fc-banner-warn" style={{ marginTop: 16 }} role="alert">
          <AlertTriangle className="h-[18px] w-[18px] shrink-0" />
          Acepta las 3 condiciones de «Antes de lanzar» para poder lanzar la campaña.
        </div></div>
      )}
      {failed && (
        <div className="fc-px"><div className="fc-banner fc-banner-fail" style={{ marginTop: 16 }} role="alert">
          <AlertTriangle className="h-[18px] w-[18px] shrink-0" />
          <span>Estaba programada para el {longWhen(Date.parse(failed.run_at), tz)}, pero no ha empezado: {(failed.error || "ha fallado al lanzarla.").replace(/^./, (x) => x.toLowerCase())}</span>
          <button type="button" onClick={() => setStartOpen(true)}>Elegir otra fecha</button>
        </div></div>
      )}

      <div key={tab} className="fc-view" data-tour="campaign-body">
        {tab === "analytics" && (
          <div className="fc-px" style={{ paddingTop: 18, paddingBottom: 32 }}>
            <Suspense fallback={<Loading />}>
              <CampaignAnalytics
                campaignId={campaignId}
                campaign={campaign}
                metrics={rawMetrics ?? undefined}
                listMetrics={metrics}
                progress={progress ?? null}
                metricsError={metricsError}
                onRetryMetrics={onRetryMetrics}
                daily={daily.data}
                dailyLoading={daily.loading}
                dailyError={daily.error}
                onDailyReload={daily.reload}
                onMetricsStale={onMetricsStale}
                periodDays={periodDays}
                onPeriodChange={setPeriodDays}
              />
            </Suspense>
          </div>
        )}

        {tab === "editor" && (
          <div className="fc-px" style={{ paddingTop: 28 }}>
            <Suspense fallback={<Loading />}>
              <CampaignSequences campaignId={campaignId} campaignName={campaign.name} onCampaignChanged={onChanged} preview={preview} onPreviewChange={setPreview} command={command} onCommandHandled={() => setCommand(null)} />
            </Suspense>
          </div>
        )}

        {tab === "leads" && (
          <div className="fc-px" style={{ paddingTop: 18, paddingBottom: 32 }}>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="fc-seg2" role="tablist" aria-label="Vista de leads">
                <button type="button" role="tab" aria-selected={leadsView === "leads"} className={leadsView === "leads" ? "on" : ""} onClick={() => setLeadsView("leads")}>Leads</button>
                {crmEnabled && <button type="button" role="tab" aria-selected={leadsView === "crm"} className={leadsView === "crm" ? "on" : ""} onClick={() => setLeadsView("crm")}>CRM</button>}
                <button type="button" role="tab" aria-selected={leadsView === "unsubscribes"} className={leadsView === "unsubscribes" ? "on" : ""} onClick={() => setLeadsView("unsubscribes")}>Bajas</button>
              </div>
              <label className="flex items-center gap-2.5 text-[14px] text-[#52525B] dark:text-[#B9C0D2]">
                <button type="button" role="switch" aria-checked={crmEnabled} aria-label="Activar CRM (leads interesados)" className={cn("fc-sw fc-sw-sm", crmEnabled && "on")} onClick={() => void toggleCrm(!crmEnabled)}><i /></button>
                Activar CRM (leads interesados)
              </label>
            </div>
            <Suspense fallback={<Loading />}>
              {leadsView === "crm" && crmEnabled ? <CampaignCRM campaignId={campaignId} />
                : leadsView === "unsubscribes" ? <CampaignUnsubscribes campaignId={campaignId} />
                : <CampaignLeads campaignId={campaignId} />}
            </Suspense>
          </div>
        )}

        {tab === "programacion" && scheduleOn && (
          <div className="fc-px" style={{ paddingTop: 18, paddingBottom: 32 }}>
            <Suspense fallback={<Loading />}>
              <CampaignProgramacion campaignId={campaignId} />
            </Suspense>
          </div>
        )}

        {tab === "settings" && (
          <Suspense fallback={<Loading />}>
            <CampaignOptions campaignId={campaignId} saveSignal={saveSignal} terms={terms} onTermsChange={changeTerms} launchHint={isDraft} />
          </Suspense>
        )}
      </div>
    </div>
  );
}
