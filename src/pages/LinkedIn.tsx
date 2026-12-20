import { useCallback, useEffect, useMemo, useState } from "react";
import { Navigate, useSearchParams } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { LinkedInSetup } from "@/components/linkedin/LinkedInSetup";
import { ConnectLinkedInDialog } from "@/components/channels/ConnectLinkedInDialog";
import { necesitaPlazaExtra, textoUso, CUENTA_EXTRA_USD, type Plazas } from "@/lib/channel-seats";
import { ServiceKeyCard } from "@/components/linkedin/ServiceKeyCard";
import { LinkedInAccountCard } from "@/components/linkedin/LinkedInAccountCard";
import { LinkedInCampaignView } from "@/components/linkedin/LinkedInCampaignView";
import { emptyStats, type LiStats } from "@/components/linkedin/stats";
import { LinkedInList, STATUS_VIEW, type DayUsage } from "@/components/linkedin/LinkedInList";
import { LinkedInTemplates, SCRATCH_FLOW } from "@/components/linkedin/LinkedInTemplates";
import { LinkedInWizard } from "@/components/linkedin/LinkedInWizard";
import { BackBtn, Ico, IC, LiImg, nf } from "@/components/linkedin/design";
import { flowName } from "@/components/linkedin/workflow-graph";
import { useSubscription } from "@/contexts/SubscriptionContext";
import { canUseLinkedIn, FLOW_TEMPLATES, FOLLOW_FLOW_ID, followsPerDay, isFollowFlow, liCall, type FlowTemplate, type LiAccount, type LiCampaign } from "@/lib/linkedin";
import { listSavedFlows, removeSavedFlow, SAVED_PREFIX, savedToTemplate, type SavedFlow } from "@/lib/saved-flows";

/* LinkedIn (28-11-2026): campañas de LinkedIn. Unipile va por debajo con una clave de la plataforma (la pone
   el administrador una vez); cada usuario sólo pulsa "Conectar LinkedIn" e inicia sesión desde una ventana
   propia. Abierto a los planes Growth y Scale (la función aplica lo mismo).
   18-12-2026: rediseño «Funnyleads · LinkedIn»: lista → plantillas → asistente de 5 pasos → campaña.
   Todo va en la dirección (?v=plantillas, ?v=nueva&f=…, ?c=…&paso=…, ?v=cuentas, ?v=seguidores). */

type Status = { ready: boolean; is_admin: boolean; webhooks: number; has_service_key: boolean; unclaimed: number; accounts: LiAccount[]; seats?: Plazas };
type Usage = Record<string, DayUsage>;
type StepRow = { campaign_id: string; kind: string; body: string | null; step_order: number };

// Lo último cargado: al volver a la página se ve al instante (y se actualiza por detrás).
let CACHE: { status: Status; campaigns: LiCampaign[]; stats: Map<string, LiStats>; usage: Usage; stepRows: StepRow[] } | null = null;

const ZERO: DayUsage = { invite: 0, message: 0, visit: 0, inviteWeek: 0, follow: 0, followWeek: 0 };

export default function LinkedIn() {
  const { user } = useAuth();
  const { tier: planTier, loading: planLoading } = useSubscription();
  const [params, setParams] = useSearchParams();
  const [status, setStatus] = useState<Status | null>(() => CACHE?.status ?? null);
  const [campaigns, setCampaigns] = useState<LiCampaign[]>(() => CACHE?.campaigns ?? []);
  const [stats, setStats] = useState<Map<string, LiStats>>(() => CACHE?.stats ?? new Map());
  const [usage, setUsage] = useState<Usage>(() => CACHE?.usage ?? {});
  const [stepRows, setStepRows] = useState<StepRow[]>(() => CACHE?.stepRows ?? []);
  const [loadError, setLoadError] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [removeAcc, setRemoveAcc] = useState<LiAccount | null>(null);
  const [removeCamp, setRemoveCamp] = useState<LiCampaign | null>(null);
  const [keyOpen, setKeyOpen] = useState(false);
  const [removeKeyOpen, setRemoveKeyOpen] = useState(false);
  const [saved, setSaved] = useState<SavedFlow[] | null>(null);

  const view = params.get("v");
  const selectedId = params.get("c");
  const paso = Number(params.get("paso")) || 0;

  // Ya se han leído las campañas al menos una vez (para no girar sin fin con ?c= de una borrada).
  const [dataLoaded, setDataLoaded] = useState(false);
  const loadData = useCallback(async () => {
    const [{ data: camps }, { data: st }, { data: rows }] = await Promise.all([
      (supabase as any).from("linkedin_campaigns").select("*").order("created_at", { ascending: false }),
      (supabase as any).rpc("linkedin_campaign_stats"),
      (supabase as any).from("linkedin_steps").select("campaign_id, kind, body, step_order").order("step_order").limit(5000),
    ]);
    setCampaigns((camps || []) as LiCampaign[]);
    setDataLoaded(true);
    setStepRows((rows || []) as StepRow[]);
    const m = new Map<string, LiStats>();
    for (const r of (st || []) as Record<string, unknown>[]) {
      const row = Object.fromEntries(Object.entries(r).map(([k, v]) => [k, k === "campaign_id" ? v : Number(v) || 0])) as unknown as LiStats;
      m.set(row.campaign_id, row);
    }
    setStats(m);
    const midnight = new Date(); midnight.setHours(0, 0, 0, 0);
    const { data: acts } = await (supabase as any).from("linkedin_activity").select("account_id, kind")
      .eq("ok", true).gte("created_at", midnight.toISOString()).in("kind", ["visit", "invite", "message", "follow"]).limit(5000);
    const u: Usage = {};
    for (const a of (acts || []) as { account_id: string; kind: "visit" | "invite" | "message" | "follow" }[]) {
      u[a.account_id] ||= { ...ZERO };
      u[a.account_id][a.kind]++;
    }
    // Invitaciones de los últimos 7 días (tope semanal) y seguidos desde el lunes (tope semanal de seguir).
    const monday = new Date(midnight); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    const { data: week } = await (supabase as any).from("linkedin_activity").select("account_id, kind, created_at")
      .eq("ok", true).in("kind", ["invite", "follow"]).gte("created_at", new Date(Math.min(monday.getTime(), Date.now() - 7 * 86_400_000)).toISOString()).limit(5000);
    for (const a of (week || []) as { account_id: string; kind: "invite" | "follow"; created_at: string }[]) {
      u[a.account_id] ||= { ...ZERO };
      if (a.kind === "invite" && Date.parse(a.created_at) >= Date.now() - 7 * 86_400_000) u[a.account_id].inviteWeek++;
      if (a.kind === "follow" && Date.parse(a.created_at) >= monday.getTime()) u[a.account_id].followWeek++;
    }
    setUsage(u);
  }, []);

  const load = useCallback(async () => {
    try {
      setLoadError("");
      // Estado y datos a la vez; primero los datos y luego la página: así nunca se ve "crea tu primera
      // campaña" un instante.
      const data = loadData().then(() => true, () => false);
      const s = await liCall<Status>("status");
      if (s.ready) await data;
      setStatus(s);
      // Aviso de cuentas sin reclamar (solo administrador): recorre Unipile y es lento, va detrás.
      if (s.ready && s.is_admin) void liCall<Status>("status", { with_unclaimed: true }).then((x) => setStatus((cur) => (cur ? { ...cur, unclaimed: x.unclaimed } : cur)), () => undefined);
    } catch (e) {
      setLoadError((e as Error).message);
    }
  }, [loadData]);
  const refreshAll = useCallback(async () => {
    await Promise.all([loadData(), liCall<Status>("status").then((s) => setStatus((cur) => (cur ? { ...cur, accounts: s.accounts, seats: s.seats } : s)), () => undefined)]);
  }, [loadData]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (status) CACHE = { status, campaigns, stats, usage, stepRows }; }, [status, campaigns, stats, usage, stepRows]);

  // Plantillas guardadas: al ir a elegir plantilla o a crear desde una.
  useEffect(() => {
    // Se vuelve a leer cada vez que se entra: así sale la que acabas de «Guardar como plantilla».
    if (view === "plantillas" || view === "nueva") listSavedFlows("linkedin").then(setSaved).catch(() => setSaved((cur) => cur ?? []));
  }, [view]);

  // Vuelta del inicio de sesión en LinkedIn: /linkedin?unipile=1&account_id=…&state=… (o error_*).
  // El vale (state) es de un solo uso y de quien pulsó "Conectar": así la cuenta queda a su nombre.
  useEffect(() => {
    if (params.get("unipile") === null) return;
    const failed = params.get("error_title") || params.get("error_type");
    const accountId = params.get("account_id");
    const state = params.get("state");
    const next = new URLSearchParams(params);
    ["unipile", "account_id", "provider", "state", "error_type", "error_title", "error_detail"].forEach((k) => next.delete(k));
    setParams(next, { replace: true });
    if (failed || !accountId || !state) { toast.error(`No se ha conectado la cuenta de LinkedIn${failed ? `: ${failed}` : ""}. Vuelve a intentarlo.`); return; }
    setSyncing(true);
    liCall<{ accounts: LiAccount[] }>("claim_account", { account_id: accountId, state })
      .then((r) => { setStatus((s) => (s ? { ...s, accounts: r.accounts } : s)); toast.success("Cuenta de LinkedIn conectada"); void loadData(); })
      .catch((e) => toast.error((e as Error).message))
      .finally(() => setSyncing(false));
  }, [params, setParams, loadData]);

  const accounts = useMemo(() => status?.accounts || [], [status]);
  const okAccounts = accounts.filter((a) => a.status === "ok");

  // Conectar (02-12-2026): ventana propia (QR / login) sin salir de Funnyleads; la página segura queda de reserva.
  const [connectFor, setConnectFor] = useState<{ reconnect?: string; another?: boolean } | null>(null);
  const connect = (reconnect?: string, another = false) => setConnectFor({ reconnect, another });
  const connectHosted = async (reconnect?: string, another = false) => {
    setConnecting(true);
    try {
      const r = await liCall<{ url?: string; code?: string; message?: string }>("connect_link", { origin: window.location.origin, reconnect, another });
      if (!r.url) { toast.error(r.message || "No se ha podido preparar la conexión."); setConnecting(false); return; }
      window.location.href = r.url;
    } catch (e) {
      toast.error((e as Error).message);
      setConnecting(false);
    }
  };
  const importAccounts = async () => {
    setSyncing(true);
    try {
      const r = await liCall<{ imported: number; skipped: string[]; accounts: LiAccount[] }>("import_accounts");
      setStatus((s) => (s ? { ...s, accounts: r.accounts, unclaimed: 0 } : s));
      toast.success(r.imported ? `${r.imported} cuenta${r.imported === 1 ? "" : "s"} importada${r.imported === 1 ? "" : "s"}` : "No había cuentas nuevas", { description: r.skipped.length ? `Ya eran de otro usuario: ${r.skipped.join(", ")}` : undefined });
    } catch (e) { toast.error((e as Error).message); } finally { setSyncing(false); }
  };
  const sync = async () => {
    setSyncing(true);
    try { const r = await liCall<{ accounts: LiAccount[] }>("sync_accounts"); setStatus((s) => (s ? { ...s, accounts: r.accounts } : s)); toast.success("Cuentas actualizadas"); }
    catch (e) { toast.error((e as Error).message); } finally { setSyncing(false); }
  };

  /** Cambia la dirección (sin arrastrar lo de otras pantallas). */
  const nav = (p: Record<string, string | number | undefined>) => {
    const next = new URLSearchParams();
    for (const [k, v] of Object.entries(p)) if (v !== undefined && v !== "") next.set(k, String(v));
    setParams(next);
    window.scrollTo({ top: 0 });
  };
  const openCampaign = (c: LiCampaign) => nav(c.launched_at ? { c: c.id } : { c: c.id, paso: 3 });

  const flows = useMemo(() => {
    const by = new Map<string, StepRow[]>();
    for (const r of stepRows) { if (!by.has(r.campaign_id)) by.set(r.campaign_id, []); by.get(r.campaign_id)!.push(r); }
    const m = new Map<string, { name: string; invite: boolean }>();
    for (const c of campaigns) { const s = by.get(c.id) || []; m.set(c.id, { name: flowName(s), invite: s.some((x) => x.kind === "invite") }); }
    return { m, by };
  }, [stepRows, campaigns]);
  const followIds = useMemo(() => new Set([...flows.by.entries()].filter(([, s]) => isFollowFlow(s)).map(([id]) => id)), [flows]);

  const pauseCampaign = async (c: LiCampaign) => {
    const { error } = await (supabase as any).from("linkedin_campaigns").update({ status: "paused", updated_at: new Date().toISOString() }).eq("id", c.id);
    if (error) toast.error(error.message); else { toast.success("Campaña pausada: no se enviará nada hasta que la reanudes"); void loadData(); }
  };
  const deleteCampaign = async (c: LiCampaign) => {
    const { error } = await (supabase as any).from("linkedin_campaigns").delete().eq("id", c.id);
    if (error) toast.error(error.message); else { toast.success("Campaña eliminada"); void loadData(); }
  };
  const removeSaved = async (tid: string) => {
    const id = tid.slice(SAVED_PREFIX.length);
    const f = saved?.find((x) => x.id === id);
    if (!f || !window.confirm(`¿Borrar la plantilla guardada «${f.name}»?`)) return;
    try { await removeSavedFlow(id); setSaved((l) => (l || []).filter((x) => x.id !== id)); toast.success("Plantilla borrada"); }
    catch (e) { toast.error((e as Error).message); }
  };
  const templateById = (id: string | null): FlowTemplate | null => {
    if (!id || id === SCRATCH_FLOW) return { id: SCRATCH_FLOW, name: "Desde cero", description: "", steps: [] };
    if (id.startsWith(SAVED_PREFIX)) { const f = saved?.find((x) => SAVED_PREFIX + x.id === id); return f ? savedToTemplate(f) : null; }
    return FLOW_TEMPLATES.find((t) => t.id === id) || null;
  };
  // «Cambiar plantilla» en un borrador: se sustituyen sus pasos por los de la plantilla elegida.
  const replaceSteps = async (campaignId: string, flowId: string) => {
    const t = templateById(flowId);
    if (!t) return;
    const { error } = await (supabase as any).from("linkedin_steps").delete().eq("campaign_id", campaignId);
    if (error) { toast.error(error.message); return; }
    if (t.steps.length) {
      const { error: e2 } = await (supabase as any).from("linkedin_steps").insert(t.steps.map((s, i) => ({ campaign_id: campaignId, step_order: i, kind: s.kind, delay_days: s.delay_days, body: s.body, subject: s.subject || "" })));
      if (e2) { toast.error(e2.message); return; }
    }
    toast.success(t.steps.length ? `Workflow cambiado a «${flowName(t.steps)}»` : "Workflow vacío: añade los pasos con el +");
    await loadData();
    nav({ c: campaignId, paso: 3 });
  };

  // Starter (26 €) no incluye LinkedIn (01-12-2026): sólo Growth, Scale y el equipo.
  if (!canUseLinkedIn(user?.email, planTier)) return planLoading ? null : <Navigate to="/dashboard" replace />;

  if (!status) {
    return loadError
      ? (
        <div className="lkd-page" style={{ maxWidth: 520, margin: "0 auto", padding: 40, textAlign: "center" }}>
          <p style={{ fontSize: 14, color: "var(--dk-f-dc2626)" }}>{loadError}</p>
          <button type="button" className="lkd-ghost" style={{ marginTop: 16 }} onClick={() => void load()}>Reintentar</button>
        </div>
      )
      : (
        <div className="lkd-page lkd-pad" style={{ padding: "28px 36px" }}>
          <h1 style={{ margin: 0, fontSize: 28, fontWeight: 700, letterSpacing: "-.02em", display: "flex", alignItems: "center", gap: 10 }}><LiImg size={28} />Campañas de LinkedIn</h1>
          <div style={{ display: "flex", gap: 18, marginTop: 26, flexWrap: "wrap" }}>
            {[0, 1].map((i) => <div key={i} className="animate-pulse" style={{ flex: "1 1 420px", height: 230, borderRadius: 22, background: "var(--dk-b-f1f1f5)" }} />)}
          </div>
          <div className="animate-pulse" style={{ height: 320, borderRadius: 22, background: "var(--dk-b-f1f1f5)", marginTop: 18 }} />
        </div>
      );
  }

  if (!status.ready) {
    if (status.is_admin) return <LinkedInSetup onDone={() => void load()} />;
    return (
      <div className="lkd-page" style={{ maxWidth: 520, margin: "0 auto", padding: 40, textAlign: "center" }}>
        <span style={{ display: "flex", justifyContent: "center" }}><LiImg size={52} radius={12} /></span>
        <h1 style={{ marginTop: 16, fontSize: 24, fontWeight: 700 }}>LinkedIn llega muy pronto</h1>
        <p style={{ marginTop: 8, fontSize: 14.5, color: "var(--dk-f-71717a)" }}>Estamos activando las campañas de LinkedIn. En cuanto estén listas podrás conectar tu cuenta desde aquí con un clic.</p>
      </div>
    );
  }

  const selected = selectedId ? campaigns.find((c) => c.id === selectedId) || null : null;
  const adminNotice = status.is_admin && (!status.webhooks || status.unclaimed > 0) ? (
    <div style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 10 }}>
      {!status.webhooks && <ServiceKeyCard onDone={() => void load()} />}
      {status.unclaimed > 0 && (
        <div style={{ display: "flex", alignItems: "center", gap: 10, background: "var(--dk-b-ffffff)", border: "1px solid var(--dk-l-e6e6ef)", borderRadius: 16, padding: "12px 16px", fontSize: 14, flexWrap: "wrap" }}>
          <Ico d={IC.key} /><span style={{ flex: 1 }}>Hay {status.unclaimed} cuenta{status.unclaimed === 1 ? "" : "s"} conectada{status.unclaimed === 1 ? "" : "s"} en Unipile sin asignar.</span>
          <button type="button" className="lkd-add" onClick={() => void importAccounts()} disabled={syncing}>Importar</button>
        </div>
      )}
    </div>
  ) : null;

  let body: JSX.Element;
  if (view === "plantillas") {
    const replacing = params.get("cambiar") === "1" && selected && !selected.launched_at ? selected : null;
    body = (
      <LinkedInTemplates saved={saved} onRemoveSaved={(id) => void removeSaved(id)}
        backLabel={replacing ? "Workflow" : "LinkedIn"}
        onBack={() => (replacing ? nav({ c: replacing.id, paso: 3 }) : nav({}))}
        title={replacing ? "Cambiar plantilla" : undefined}
        subtitle={replacing ? `El workflow de «${replacing.name}» se sustituye por el que elijas` : undefined}
        onUse={(id) => (replacing ? void replaceSteps(replacing.id, id) : nav({ v: "nueva", f: id }))} />
    );
  } else if (view === "nueva") {
    const fId = params.get("f");
    const t = templateById(fId);
    body = !t && fId?.startsWith(SAVED_PREFIX) && saved === null
      ? <div style={{ display: "flex", justifyContent: "center", padding: 80 }}><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
      : (
        <LinkedInWizard key={`nueva-${fId}`} campaign={null} template={t} accounts={accounts} step={1} onStep={() => undefined}
          backLabel="Plantillas" onBack={() => nav({ v: "plantillas" })}
          onCreated={async (id) => { await loadData(); nav({ c: id, paso: 2 }); }}
          onChanged={refreshAll} onLaunched={(id) => nav({ c: id, lanzada: 1 })}
          onConnect={() => connect(undefined, accounts.length > 0)} connecting={connecting} />
      );
  } else if (selectedId && !selected) {
    body = <div style={{ display: "flex", justifyContent: "center", padding: 80 }}><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
    if (campaigns.length || stats.size || dataLoaded) body = (
      <div className="lkd-view lkd-pad" style={{ padding: "28px 36px" }}>
        <BackBtn label="LinkedIn" onClick={() => nav({})} />
        <p style={{ marginTop: 18, fontSize: 15, color: "var(--dk-f-71717a)" }}>Esta campaña ya no existe.</p>
      </div>
    );
  } else if (selected && (paso || !selected.launched_at)) {
    const step = Math.min(5, Math.max(1, paso || 3));
    body = (
      <LinkedInWizard key={selected.id} campaign={selected} template={null} accounts={accounts} step={step}
        onStep={(n) => nav({ c: selected.id, paso: n })}
        backLabel={selected.launched_at ? "Campaña" : "LinkedIn"} onBack={() => nav(selected.launched_at ? { c: selected.id } : {})}
        onCreated={() => undefined} onChanged={refreshAll} onLaunched={(id) => nav(selected.launched_at ? { c: id } : { c: id, lanzada: 1 })}
        onConnect={() => connect(undefined, accounts.length > 0)} connecting={connecting}
        onChangeTemplate={() => nav({ v: "plantillas", c: selected.id, cambiar: 1 })} />
    );
  } else if (selected) {
    body = (
      <LinkedInCampaignView campaign={selected} accounts={accounts} stats={stats.get(selected.id) || emptyStats(selected.id)}
        justLaunched={params.get("lanzada") === "1"}
        onBack={() => nav({})} onChanged={() => void loadData()} onEdit={(n) => nav({ c: selected.id, paso: n })} />
    );
  } else if (view === "cuentas") {
    body = (
      <div className="lkd-view lkd-pad" style={{ padding: "24px 36px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <BackBtn label="LinkedIn" onClick={() => nav({})} />
          <div>
            <h1 style={{ margin: 0, fontSize: 26, fontWeight: 700, letterSpacing: "-.02em" }}>Cuentas de LinkedIn</h1>
            <div style={{ fontSize: 15, color: "var(--dk-f-71717a)" }}>Su uso de hoy, sus topes y su horario</div>
          </div>
          <button type="button" className="lkd-ghost" style={{ marginLeft: "auto" }} onClick={() => void sync()} disabled={syncing}>{syncing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Ico d={IC.refresh} />}Actualizar estado</button>
        </div>
        {status.seats && (
          <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 8, marginTop: 18, background: "var(--dk-b-ffffff)", border: "1px solid var(--dk-l-e6e6ef)", borderRadius: 16, padding: "12px 16px", fontSize: 14, color: "var(--dk-f-52525b)" }}>
            <span><b style={{ color: "var(--dk-f-18181b)" }}>Cuentas:</b> {textoUso(status.seats)}</span>
            {!status.seats.unlimited && <span>Cada cuenta extra: {CUENTA_EXTRA_USD} $/mes</span>}
          </div>
        )}
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(460px, 100%), 1fr))", gap: 16, marginTop: 16 }}>
          {accounts.map((a) => (
            <LinkedInAccountCard key={a.id} account={a} usage={usage[a.id] || ZERO} campaigns={campaigns.filter((c) => c.account_id === a.id).length}
              onReconnect={() => connect(a.id)} onRemove={() => setRemoveAcc(a)} onSaved={() => void load()} />
          ))}
          <button type="button" onClick={() => connect(undefined, true)} disabled={connecting}
            style={{ minHeight: 160, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 8, border: "1.5px dashed var(--dk-l-c9c3f5)", borderRadius: 22, background: "transparent", color: "var(--dk-f-6a1bfd)", fontSize: 15, fontWeight: 600 }}>
            {connecting ? <Loader2 className="h-5 w-5 animate-spin" /> : <Ico d={IC.plus} size={20} sw={2.2} />}
            {necesitaPlazaExtra(status.seats, accounts) && status.seats?.can_buy ? `Conectar otra cuenta · ${CUENTA_EXTRA_USD} $/mes` : accounts.length ? "Conectar otra cuenta" : "Conectar tu cuenta de LinkedIn"}
          </button>
        </div>
        {status.is_admin && (
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, marginTop: 16, background: "var(--dk-b-ffffff)", border: "1px solid var(--dk-l-e6e6ef)", borderRadius: 16, padding: "12px 16px", fontSize: 13.5, color: "var(--dk-f-52525b)" }}>
            <Ico d={IC.key} />
            <span><b style={{ color: "var(--dk-f-18181b)" }}>Administración</b> · conexión de la plataforma activa (Unipile API V2){status.webhooks ? " · avisos al instante activos" : " · sin avisos: las respuestas se detectan antes de cada mensaje"}</span>
            <span style={{ marginLeft: "auto", display: "flex", gap: 6, flexWrap: "wrap" }}>
              {status.unclaimed > 0 && <button type="button" className="lkd-add" style={{ padding: "6px 10px", fontSize: 13 }} onClick={() => void importAccounts()} disabled={syncing}>Importar {status.unclaimed} de Unipile</button>}
              <button type="button" className="lkd-add" style={{ padding: "6px 10px", fontSize: 13 }} onClick={() => setKeyOpen(true)}>Cambiar clave</button>
              <button type="button" className="lkd-add" style={{ padding: "6px 10px", fontSize: 13, color: "var(--dk-f-dc2626)", borderColor: "var(--dk-l-f5d0d0)" }} onClick={() => setRemoveKeyOpen(true)}><Ico d={IC.unplug} size={14} />Quitar</button>
            </span>
          </div>
        )}
      </div>
    );
  } else if (view === "seguidores") {
    const followCampaigns = campaigns.filter((c) => followIds.has(c.id));
    const today = Object.values(usage).reduce((s, x) => ({ follow: s.follow + (x.follow || 0), week: s.week + (x.followWeek || 0) }), { follow: 0, week: 0 });
    const followTotal = [...stats.values()].reduce((s, x) => s + (Number(x.follows_sent) || 0), 0);
    const cap = okAccounts.reduce((s, a) => s + followsPerDay(a), 0);
    const weekCap = okAccounts.reduce((s, a) => s + (a.weekly_follows ?? 100), 0);
    body = (
      <div className="lkd-view lkd-pad" style={{ padding: "24px 36px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
          <BackBtn label="LinkedIn" onClick={() => nav({})} />
          <div>
            <h1 style={{ margin: 0, fontSize: 26, fontWeight: 700, letterSpacing: "-.02em" }}>Seguidores</h1>
            <div style={{ fontSize: 15, color: "var(--dk-f-71717a)" }}>Seguir perfiles cada día para ganar visibilidad, sin invitaciones ni mensajes</div>
          </div>
          <button type="button" className="lkd-btn" style={{ marginLeft: "auto" }} onClick={() => nav({ v: "nueva", f: FOLLOW_FLOW_ID })}><Ico d={IC.plus} size={17} sw={2.4} />Nuevo flujo de seguidores</button>
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(200px, 100%), 1fr))", gap: 12, marginTop: 20 }}>
          {[
            { c: "#D001FB", k: "Seguidos hoy", v: nf(today.follow), s: cap ? `de ${nf(cap)} posibles entre tus cuentas` : "conecta una cuenta" },
            { c: "#6A1BFD", k: "Esta semana", v: nf(today.week), s: weekCap ? `de ${nf(weekCap)} · ${nf(followTotal)} en total` : `${nf(followTotal)} en total` },
            { c: "#16A34A", k: "Flujos activos", v: nf(followCampaigns.filter((c) => c.status === "active").length), s: `de ${nf(followCampaigns.length)}` },
            { c: "#0A66C2", k: "Cuentas", v: nf(okAccounts.length), s: okAccounts.length ? okAccounts.map((a) => `${followsPerDay(a)}/día`).join(" · ") : "ninguna conectada" },
          ].map((m) => (
            <div key={m.k} className="lkd-metric"><div className="k"><i style={{ background: m.c }} />{m.k}</div><div className="v">{m.v}</div><div style={{ fontSize: 13, color: "var(--dk-f-71717a)" }}>{m.s}</div></div>
          ))}
        </div>
        <div style={{ marginTop: 14, background: "var(--dk-b-f5f3ff)", borderRadius: 16, padding: "14px 16px", fontSize: 14, lineHeight: 1.55, color: "var(--dk-f-3f3f46)" }}>
          <b>Cómo funciona.</b> Cada flujo sigue a la gente de su lista con ritmo humano: el tope semanal de la cuenta se reparte entre sus días de envío para agotarse el último día, y los de cada día se reparten por toda la franja horaria (nunca de golpe), con pausas al azar. Los topes se cambian en Cuentas → Topes y horario. Si LinkedIn avisa de límite, la cuenta para hasta el día siguiente.
        </div>
        <div style={{ background: "var(--dk-b-ffffff)", border: "1px solid var(--dk-l-e6e6ef)", borderRadius: 22, marginTop: 14, overflow: "hidden" }}>
          {followCampaigns.length === 0 ? (
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", textAlign: "center", gap: 8, padding: "40px 20px" }}>
              <b style={{ fontSize: 17 }}>Activa tu primer flujo de seguidores</b>
              <span style={{ fontSize: 14.5, color: "var(--dk-f-71717a)", maxWidth: 480 }}>Sube una lista de perfiles de LinkedIn y la cuenta los irá siguiendo a diario. Es la forma más suave de ganar visibilidad.</span>
            </div>
          ) : followCampaigns.map((c) => {
            const s = stats.get(c.id) || emptyStats(c.id);
            const acc = accounts.find((a) => a.id === c.account_id);
            const perDay = acc ? followsPerDay(acc) : 0;
            const done = s.total - s.queued;
            const prog = s.total ? Math.round((done / s.total) * 100) : 0;
            return (
              <div key={c.id} role="button" tabIndex={0} className="lkd-lrow" onClick={() => openCampaign(c)} onKeyDown={(e) => { if (e.key === "Enter") openCampaign(c); }}>
                <span style={{ flex: 2.2, minWidth: 0 }}>
                  <b style={{ display: "block", fontSize: 15, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{c.name}</b>
                  <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12.5, color: STATUS_VIEW[c.status].fg, fontWeight: 700 }}><span style={{ width: 7, height: 7, borderRadius: "50%", background: STATUS_VIEW[c.status].fg }} />{STATUS_VIEW[c.status].label}<span style={{ color: "var(--dk-f-71717a)", fontWeight: 500 }}>· {acc?.name || "sin cuenta"}</span></span>
                </span>
                <span style={{ flex: 1.4, minWidth: 0 }} className="lkd-hide-m">
                  <span style={{ display: "block", height: 7, borderRadius: 99, background: "var(--dk-b-eeeef5)", overflow: "hidden" }}><span style={{ display: "block", height: "100%", width: `${prog}%`, borderRadius: 99, background: "linear-gradient(90deg, var(--dk-b-d001fb), var(--dk-b-6a1bfd))" }} /></span>
                  <span style={{ fontSize: 12.5, color: "var(--dk-f-71717a)" }}>{nf(s.follows_sent || 0)} seguidos de {nf(s.total)}</span>
                </span>
                <span style={{ flex: 0.9, fontWeight: 700 }} className="lkd-hide-m">{nf(s.queued)} <span style={{ fontWeight: 500, color: "var(--dk-f-71717a)", fontSize: 12.5 }}>en cola</span></span>
                <span style={{ flex: 0.9, fontWeight: 700 }} className="lkd-hide-m">{perDay ? `${nf(perDay)}/día` : "—"}</span>
                <span style={{ flex: 0.9, fontWeight: 700 }} className="lkd-hide-m">{perDay && s.queued ? `~${nf(Math.ceil(s.queued / perDay))} días` : "—"}</span>
              </div>
            );
          })}
        </div>
      </div>
    );
  } else {
    body = (
      <LinkedInList accounts={accounts} usage={usage} campaigns={campaigns} stats={stats} flows={flows.m} followIds={followIds}
        connecting={connecting || syncing} notice={adminNotice}
        onCreate={() => nav({ v: "plantillas" })} onOpen={openCampaign}
        onConnect={() => connect(undefined, accounts.length > 0)} onAccounts={() => nav({ v: "cuentas" })} onFollowers={() => nav({ v: "seguidores" })}
        onPause={(c) => void pauseCampaign(c)} onDelete={setRemoveCamp} />
    );
  }

  return (
    <div className="lkd-page" style={{ minHeight: "100%", background: "var(--dk-b-fafafa)" }}>
      {body}

      <Dialog open={keyOpen} onOpenChange={setKeyOpen}>
        <DialogContent className="max-w-4xl p-0">
          <LinkedInSetup onDone={() => { setKeyOpen(false); void load(); }} />
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!removeCamp} onOpenChange={(o) => { if (!o) setRemoveCamp(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Eliminar «{removeCamp?.name}»?</AlertDialogTitle>
            <AlertDialogDescription>Se borran la campaña, sus {nf((removeCamp && stats.get(removeCamp.id)?.total) || 0)} leads y su actividad. Lo ya enviado en LinkedIn no se deshace. No se puede recuperar.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => { const c = removeCamp; setRemoveCamp(null); if (c) void deleteCampaign(c); }}>Eliminar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={!!removeAcc} onOpenChange={(o) => { if (!o) setRemoveAcc(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Desconectar {removeAcc?.name || "esta cuenta"}?</AlertDialogTitle>
            <AlertDialogDescription>Se desconecta de Funnyleads y sus campañas activas se pausan. Lo enviado y los leads se quedan. Podrás volver a conectarla.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => {
              const a = removeAcc; setRemoveAcc(null);
              if (a) liCall("remove_account", { id: a.id }).then(() => { toast.success("Cuenta desconectada"); void load(); }).catch((e) => toast.error((e as Error).message));
            }}>Desconectar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={removeKeyOpen} onOpenChange={setRemoveKeyOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Quitar la conexión de la plataforma con Unipile?</AlertDialogTitle>
            <AlertDialogDescription>Afecta a TODOS los usuarios: se pausan todas las campañas de LinkedIn activas y no se hará nada en LinkedIn hasta que vuelvas a poner una clave. Las campañas, leads y cuentas se quedan.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => {
              liCall("remove_key").then(() => { toast.success("Clave quitada"); void load(); }).catch((e) => toast.error((e as Error).message));
            }}>Quitar clave</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <ConnectLinkedInDialog open={!!connectFor} onOpenChange={(o) => { if (!o) setConnectFor(null); }}
        limit={necesitaPlazaExtra(status?.seats, accounts, connectFor?.reconnect) ? status?.seats : null}
        onConnected={(accs: LiAccount[]) => { if (accs.length) setStatus((s) => (s ? { ...s, accounts: accs } : s)); void load(); }}
        onFallback={() => { const f = connectFor; setConnectFor(null); void connectHosted(f?.reconnect, !!f?.another); }} />
    </div>
  );
}
