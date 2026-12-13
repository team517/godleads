import { useCallback, useEffect, useMemo, useState } from "react";
import { Navigate, useSearchParams } from "react-router-dom";
import { ArrowRight, Download, KeyRound, Loader2, MessageSquareText, Plus, RefreshCw, Rocket, Rss, Send, Unplug, UserCheck, UserPlus, Users } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { LinkedInSetup } from "@/components/linkedin/LinkedInSetup";
import { LinkedInHeader } from "@/components/linkedin/LinkedInHeader";
import { LinkedInGlyph, LinkedInLogo } from "@/components/linkedin/LinkedInLogo";
import { ConnectLinkedInDialog } from "@/components/channels/ConnectLinkedInDialog";
import { necesitaPlazaExtra, textoUso, CUENTA_EXTRA_USD, type Plazas } from "@/lib/channel-seats";
import { CHANNEL_TAB, CHANNEL_TAB_LIST, ChannelEmpty, ChannelSkeleton, ChannelHero, ChannelStat, LogoTile, PRIMARY_BTN, TabCount } from "@/components/channels/ChannelUI";

const LI_HERO = <ChannelHero tile={<LogoTile from="#1d9be6" to="#0266a8" glow="rgba(2,102,168,0.55)"><LinkedInGlyph className="h-[80px] w-[80px]" /></LogoTile>} icons={[UserPlus, Users, MessageSquareText]} />;
import { ServiceKeyCard } from "@/components/linkedin/ServiceKeyCard";
import { AccountAvatar, LinkedInAccountCard } from "@/components/linkedin/LinkedInAccountCard";
import { emptyStats, LinkedInCampaignView, pct, type LiStats } from "@/components/linkedin/LinkedInCampaignView";
import { NewCampaignDialog } from "@/components/linkedin/NewCampaignDialog";
import { useMailboxes } from "@/components/linkedin/MailboxSelect";
import { useSubscription } from "@/contexts/SubscriptionContext";
import { CAMPAIGN_STATUS, canUseLinkedIn, FOLLOW_FLOW_ID, followsPerDay, isFollowFlow, liCall, type LiAccount, type LiCampaign } from "@/lib/linkedin";

/* LinkedIn (28-11-2026): pestaña de campañas de LinkedIn. Unipile va por debajo con una clave de la
   plataforma (la pone el administrador una vez); cada usuario sólo pulsa "Conectar LinkedIn" e inicia
   sesión desde una ventana propia. Abierto a los planes Growth y Scale (la función aplica lo mismo). */

type Status = { ready: boolean; is_admin: boolean; webhooks: number; has_service_key: boolean; unclaimed: number; accounts: LiAccount[]; seats?: Plazas };
type Usage = Record<string, { invite: number; message: number; visit: number; inviteWeek: number; follow: number; followWeek: number }>;

const n = (v: number) => v.toLocaleString("es-ES");

// Lo último cargado: al volver a la página se ve al instante (y se actualiza por detrás).
let CACHE: { status: Status; campaigns: LiCampaign[]; stats: Map<string, LiStats>; usage: Usage; followIds: Set<string> } | null = null;

export default function LinkedIn() {
  const { user } = useAuth();
  const { tier: planTier, loading: planLoading } = useSubscription();
  const [params, setParams] = useSearchParams();
  const [status, setStatus] = useState<Status | null>(() => CACHE?.status ?? null);
  const [campaigns, setCampaigns] = useState<LiCampaign[]>(() => CACHE?.campaigns ?? []);
  const [stats, setStats] = useState<Map<string, LiStats>>(() => CACHE?.stats ?? new Map());
  const [usage, setUsage] = useState<Usage>(() => CACHE?.usage ?? {});
  // Seguidores (13-12-2026): campañas cuyo flujo es solo "seguir" (y visitas); van en su pestaña.
  const [followIds, setFollowIds] = useState<Set<string>>(() => CACHE?.followIds ?? new Set());
  const [newFlow, setNewFlow] = useState<string | undefined>(undefined);
  const [loadError, setLoadError] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const mailboxes = useMailboxes();
  const [removeAcc, setRemoveAcc] = useState<LiAccount | null>(null);
  const [keyOpen, setKeyOpen] = useState(false);
  const [removeKeyOpen, setRemoveKeyOpen] = useState(false);
  const selectedId = params.get("c");
  const tab = params.get("v") === "cuentas" ? "cuentas" : params.get("v") === "seguidores" ? "seguidores" : "campanas";

  const loadData = useCallback(async () => {
    const [{ data: camps }, { data: st }, { data: stepRows }] = await Promise.all([
      (supabase as any).from("linkedin_campaigns").select("*").order("created_at", { ascending: false }),
      (supabase as any).rpc("linkedin_campaign_stats"),
      (supabase as any).from("linkedin_steps").select("campaign_id, kind").limit(5000),
    ]);
    setCampaigns((camps || []) as LiCampaign[]);
    const byCamp = new Map<string, { kind: string }[]>();
    for (const r of (stepRows || []) as { campaign_id: string; kind: string }[]) { if (!byCamp.has(r.campaign_id)) byCamp.set(r.campaign_id, []); byCamp.get(r.campaign_id)!.push(r); }
    setFollowIds(new Set([...byCamp.entries()].filter(([, s]) => isFollowFlow(s)).map(([id]) => id)));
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
      u[a.account_id] ||= { invite: 0, message: 0, visit: 0, inviteWeek: 0, follow: 0, followWeek: 0 };
      u[a.account_id][a.kind]++;
    }
    // Invitaciones de los últimos 7 días (tope semanal) y seguidos desde el lunes (tope semanal de seguir).
    const monday = new Date(midnight); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7));
    const { data: week } = await (supabase as any).from("linkedin_activity").select("account_id, kind, created_at")
      .eq("ok", true).in("kind", ["invite", "follow"]).gte("created_at", new Date(Math.min(monday.getTime(), Date.now() - 7 * 86_400_000)).toISOString()).limit(5000);
    for (const a of (week || []) as { account_id: string; kind: "invite" | "follow"; created_at: string }[]) {
      u[a.account_id] ||= { invite: 0, message: 0, visit: 0, inviteWeek: 0, follow: 0, followWeek: 0 };
      if (a.kind === "invite" && Date.parse(a.created_at) >= Date.now() - 7 * 86_400_000) u[a.account_id].inviteWeek++;
      if (a.kind === "follow" && Date.parse(a.created_at) >= monday.getTime()) u[a.account_id].followWeek++;
    }
    setUsage(u);
  }, []);

  const load = useCallback(async () => {
    try {
      setLoadError("");
      // Estado y datos a la vez (05-12-2026: antes iban uno detrás de otro). Primero los datos y luego la
      // página: así nunca se ve "crea tu primera campaña" un instante.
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

  useEffect(() => { void load(); }, [load]);
  useEffect(() => { if (status) CACHE = { status, campaigns, stats, usage, followIds }; }, [status, campaigns, stats, usage, followIds]);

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

  const accounts = status?.accounts || [];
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

  const open = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set("c", id); else next.delete("c");
    setParams(next);
    window.scrollTo({ top: 0 });
  };
  const setTab = (v: string) => { const next = new URLSearchParams(params); if (v === "cuentas" || v === "seguidores") next.set("v", v); else next.delete("v"); next.delete("c"); setParams(next); };

  const openNew = (flow?: string) => { setNewFlow(flow); setNewOpen(true); };

  const totals = useMemo(() => {
    const all = [...stats.values()];
    const sum = (k: keyof LiStats) => all.reduce((s, x) => s + (Number(x[k]) || 0), 0);
    const today = Object.values(usage).reduce((s, x) => ({ invite: s.invite + x.invite, message: s.message + x.message, follow: s.follow + (x.follow || 0), followWeek: s.followWeek + (x.followWeek || 0) }), { invite: 0, message: 0, follow: 0, followWeek: 0 });
    const followTotal = [...stats.values()].reduce((s, x) => s + (Number(x.follows_sent) || 0), 0);
    return { invited: sum("invited"), accepted: sum("accepted"), replied: sum("replied"), today, followTotal };
  }, [stats, usage]);
  const followCampaigns = campaigns.filter((c) => followIds.has(c.id));
  const normalCampaigns = campaigns.filter((c) => !followIds.has(c.id));
  const followCap = accounts.filter((a) => a.status === "ok").reduce((s, a) => s + followsPerDay(a), 0);
  const followWeekCap = accounts.filter((a) => a.status === "ok").reduce((s, a) => s + (a.weekly_follows ?? 100), 0);

  // Starter (26 €) no incluye LinkedIn (01-12-2026): sólo Growth, Scale y el equipo.
  if (!canUseLinkedIn(user?.email, planTier)) return planLoading ? null : <Navigate to="/dashboard" replace />;

  if (!status) {
    return loadError
      ? <div className="mx-auto max-w-lg p-8 text-center"><p className="text-sm text-destructive">{loadError}</p><Button variant="outline" className="mt-4" onClick={() => void load()}>Reintentar</Button></div>
      : <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-6"><LinkedInHeader /><ChannelSkeleton /></div>;
  }

  if (!status.ready) {
    if (status.is_admin) return <LinkedInSetup onDone={() => void load()} />;
    return (
      <div className="mx-auto max-w-lg p-10 text-center">
        <span className="mx-auto flex w-fit overflow-hidden rounded-2xl"><LinkedInLogo size={52} /></span>
        <h1 className="mt-4 text-2xl font-light tracking-tight">LinkedIn llega muy pronto</h1>
        <p className="mt-2 text-sm text-muted-foreground">Estamos activando las campañas de LinkedIn. En cuanto estén listas podrás conectar tu cuenta desde aquí con un clic.</p>
      </div>
    );
  }

  const selected = selectedId ? campaigns.find((c) => c.id === selectedId) : null;
  if (selected) {
    return (
      <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-6">
        <LinkedInHeader />
        <LinkedInCampaignView campaign={selected} accounts={accounts} stats={stats.get(selected.id) || emptyStats(selected.id)} onBack={() => open(null)} onChanged={() => void loadData()} />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-6">
      <LinkedInHeader action={tab === "seguidores"
        ? <Button className={PRIMARY_BTN} onClick={() => openNew(FOLLOW_FLOW_ID)}><Rss className="h-5 w-5" /> Nuevo flujo de seguidores</Button>
        : <Button className={PRIMARY_BTN} onClick={() => openNew()}><Plus className="h-5 w-5" /> Nueva campaña</Button>} />

      {status.is_admin && !status.webhooks && <ServiceKeyCard onDone={() => void load()} />}

      {/* 09-12-2026: sin cuenta conectada también se ve todo y se crean campañas (en borrador); la cuenta se
          elige antes de lanzar. */}
      {accounts.length === 0 && (
        <div className="flex flex-col gap-3 rounded-2xl border border-violet-200/80 bg-white/80 p-4 shadow-sm dark:border-border dark:bg-card sm:flex-row sm:items-center sm:p-5">
          <span className="flex w-fit flex-shrink-0 overflow-hidden rounded-xl"><LinkedInLogo size={40} /></span>
          <div className="min-w-0 flex-1">
            <p className="font-semibold text-[#16122e] dark:text-foreground">Todavía no has conectado tu cuenta de LinkedIn</p>
            <p className="text-[13px] leading-snug text-muted-foreground">
              Puedes crear y preparar campañas ya; para lanzarlas, conecta tu cuenta. Inicias sesión aquí mismo y tu contraseña no se guarda.
              {status.is_admin && status.unclaimed > 0 && <> Hay {status.unclaimed} cuenta{status.unclaimed === 1 ? "" : "s"} ya conectada{status.unclaimed === 1 ? "" : "s"} en Unipile sin asignar.</>}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {status.is_admin && status.unclaimed > 0 && (
              <Button variant="outline" className="h-11 gap-2 rounded-xl px-4 font-semibold" onClick={() => void importAccounts()} disabled={syncing}>
                <Download className="h-4 w-4" /> Importar
              </Button>
            )}
            <Button className="h-11 gap-2 rounded-xl bg-gradient-to-r from-violet-600 to-purple-600 px-5 font-semibold text-white hover:from-violet-700 hover:to-purple-700" onClick={() => void connect()} disabled={connecting || syncing}>
              {connecting || syncing ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
              {syncing ? "Comprobando…" : "Conectar LinkedIn"}
            </Button>
          </div>
        </div>
      )}

      {(
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList className={CHANNEL_TAB_LIST}>
            <TabsTrigger value="campanas" className={CHANNEL_TAB}>Campañas</TabsTrigger>
            <TabsTrigger value="seguidores" className={CHANNEL_TAB}>Seguidores <TabCount n={followCampaigns.length} /></TabsTrigger>
            <TabsTrigger value="cuentas" className={CHANNEL_TAB}>Cuentas <TabCount n={accounts.length} /></TabsTrigger>
          </TabsList>

          <TabsContent value="campanas" className="mt-5 space-y-5">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
              <ChannelStat icon={Send} label="Hoy" value={n(totals.today.invite)} sub={`invitaciones · ${n(totals.today.message)} mensajes`} />
              <ChannelStat icon={UserPlus} label="Invitados" value={n(totals.invited)} sub="en total" />
              <ChannelStat icon={UserCheck} label="Aceptación" value={pct(totals.accepted, totals.invited)} sub={totals.accepted ? `${n(totals.accepted)} aceptadas` : "aún sin datos"} />
              <ChannelStat icon={MessageSquareText} label="Respondieron" value={n(totals.replied)} sub={totals.accepted ? pct(totals.replied, totals.accepted) : "de quienes aceptan"} />
            </div>

            {normalCampaigns.length === 0 ? (
              <ChannelEmpty hero={LI_HERO} icon={Rocket} title="Crea tu primera campaña de LinkedIn"
                text="Elige un flujo ya hecho (por ejemplo, LinkedIn, un correo y un WhatsApp si no responde), adapta el texto y añade contactos.">
                <Button className={PRIMARY_BTN} onClick={() => openNew()}><Plus className="h-5 w-5" /> Nueva campaña</Button>
              </ChannelEmpty>
            ) : (
              <div className="grid gap-3 md:grid-cols-2">
                {normalCampaigns.map((c) => {
                  const s = stats.get(c.id) || emptyStats(c.id);
                  const acc = accounts.find((a) => a.id === c.account_id);
                  const done = s.total - s.queued;
                  const progress = s.total ? Math.round((done / s.total) * 100) : 0;
                  const cs = CAMPAIGN_STATUS[c.status];
                  return (
                    <button key={c.id} type="button" onClick={() => open(c.id)}
                      className="group rounded-2xl border border-slate-200/80 bg-white p-5 text-left shadow-sm transition-all hover:-translate-y-0.5 hover:border-violet-300 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:border-border dark:bg-card">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate text-[17px] font-semibold text-[#16122e] group-hover:text-violet-700 dark:text-foreground">{c.name}</p>
                          <div className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                            {acc ? <><AccountAvatar account={acc} size={18} /><span className="truncate">{acc.name}</span></> : <span className="text-amber-600">Sin cuenta</span>}
                          </div>
                        </div>
                        <span className={`inline-flex flex-shrink-0 items-center rounded-md px-2 py-0.5 text-[11px] font-semibold ${cs.cls}`}>{cs.label}</span>
                      </div>
                      <div className="mt-4">
                        <div className="flex justify-between text-[11px] text-muted-foreground"><span>{n(done)} de {n(s.total)} contactos en marcha</span><span className="tabular-nums">{progress} %</span></div>
                        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-primary transition-all" style={{ width: `${progress}%` }} /></div>
                      </div>
                      <div className="mt-4 grid grid-cols-3 gap-2 border-t pt-3 text-center">
                        <div><p className="text-lg font-light tabular-nums">{n(s.invites_sent)}</p><p className="text-[10.5px] text-muted-foreground">Invitaciones</p></div>
                        <div><p className="text-lg font-light tabular-nums">{pct(s.accepted, s.invited)}</p><p className="text-[10.5px] text-muted-foreground">Aceptación</p></div>
                        <div><p className="text-lg font-light tabular-nums">{n(s.replied)}</p><p className="text-[10.5px] text-muted-foreground">Respuestas</p></div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </TabsContent>

          <TabsContent value="seguidores" className="mt-5 space-y-5">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
              <ChannelStat icon={Rss} label="Seguidos hoy" value={n(totals.today.follow)} sub={followCap ? `de ${n(followCap)} posibles entre tus cuentas` : "conecta una cuenta"} />
              <ChannelStat icon={Users} label="Esta semana" value={n(totals.today.followWeek)} sub={followWeekCap ? `de ${n(followWeekCap)} · ${n(totals.followTotal)} en total` : `${n(totals.followTotal)} en total`} />
              <ChannelStat icon={Rocket} label="Flujos" value={n(followCampaigns.filter((c) => c.status === "active").length)} sub={`activos de ${n(followCampaigns.length)}`} />
              <ChannelStat icon={UserCheck} label="Cuentas" value={n(okAccounts.length)} sub={okAccounts.length ? okAccounts.map((a) => `${followsPerDay(a)}/día`).join(" · ") : "ninguna conectada"} />
            </div>
            <div className="rounded-2xl border border-rose-200/70 bg-rose-50/60 px-4 py-3 text-[13px] leading-snug text-rose-950 dark:border-rose-500/20 dark:bg-rose-500/10 dark:text-rose-100">
              <b>Cómo funciona.</b> Cada flujo sigue a la gente de su lista con ritmo humano: el tope semanal de la cuenta se reparte entre sus días de envío para agotarse el último día, y los de cada día se reparten por toda la franja horaria (nunca de golpe), con pausas al azar. Los topes se cambian en Cuentas → Topes y horario. Si LinkedIn avisa de límite, la cuenta para hasta el día siguiente.
            </div>
            {followCampaigns.length === 0 ? (
              <ChannelEmpty hero={LI_HERO} icon={Rss} title="Activa tu primer flujo de seguidores"
                text="Sube una lista de perfiles de LinkedIn y la cuenta los irá siguiendo a diario, sin invitaciones ni mensajes. Es la forma más suave de ganar visibilidad.">
                <Button className={PRIMARY_BTN} onClick={() => openNew(FOLLOW_FLOW_ID)}><Rss className="h-5 w-5" /> Nuevo flujo de seguidores</Button>
              </ChannelEmpty>
            ) : (
              <div className="grid gap-3 md:grid-cols-2">
                {followCampaigns.map((c) => {
                  const s = stats.get(c.id) || emptyStats(c.id);
                  const acc = accounts.find((a) => a.id === c.account_id);
                  const done = s.total - s.queued;
                  const progress = s.total ? Math.round((done / s.total) * 100) : 0;
                  const cs = CAMPAIGN_STATUS[c.status];
                  const perDay = acc ? followsPerDay(acc) : 0;
                  const daysLeft = perDay > 0 ? Math.ceil(s.queued / perDay) : null;
                  return (
                    <button key={c.id} type="button" onClick={() => open(c.id)}
                      className="group rounded-2xl border border-slate-200/80 bg-white p-5 text-left shadow-sm transition-all hover:-translate-y-0.5 hover:border-rose-300 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:border-border dark:bg-card">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate text-[17px] font-semibold text-[#16122e] group-hover:text-rose-700 dark:text-foreground">{c.name}</p>
                          <div className="mt-1 flex items-center gap-1.5 text-xs text-muted-foreground">
                            {acc ? <><AccountAvatar account={acc} size={18} /><span className="truncate">{acc.name}</span></> : <span className="text-amber-600">Sin cuenta</span>}
                          </div>
                        </div>
                        <span className={`inline-flex flex-shrink-0 items-center rounded-md px-2 py-0.5 text-[11px] font-semibold ${cs.cls}`}>{cs.label}</span>
                      </div>
                      <div className="mt-4">
                        <div className="flex justify-between text-[11px] text-muted-foreground"><span>{n(s.follows_sent || 0)} seguidos de {n(s.total)}</span><span className="tabular-nums">{progress} %</span></div>
                        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-rose-500 transition-all" style={{ width: `${progress}%` }} /></div>
                      </div>
                      <div className="mt-4 grid grid-cols-3 gap-2 border-t pt-3 text-center">
                        <div><p className="text-lg font-light tabular-nums">{n(s.queued)}</p><p className="text-[10.5px] text-muted-foreground">En cola</p></div>
                        <div><p className="text-lg font-light tabular-nums">{perDay ? n(perDay) : "—"}</p><p className="text-[10.5px] text-muted-foreground">Al día</p></div>
                        <div><p className="text-lg font-light tabular-nums">{daysLeft === null ? "—" : s.queued ? `~${n(daysLeft)}` : "0"}</p><p className="text-[10.5px] text-muted-foreground">Días restantes</p></div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </TabsContent>

          <TabsContent value="cuentas" className="mt-5 space-y-4">
            {status.seats && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border bg-muted/30 px-4 py-2.5 text-xs text-muted-foreground">
                <span><b className="text-foreground">Cuentas:</b> {textoUso(status.seats)}</span>
                {!status.seats.unlimited && <span>Cada cuenta extra: {CUENTA_EXTRA_USD} $/mes</span>}
              </div>
            )}
            <div className="grid gap-3 md:grid-cols-2">
              {accounts.map((a) => (
                <LinkedInAccountCard key={a.id} account={a} usage={usage[a.id] || { invite: 0, message: 0, visit: 0, inviteWeek: 0, follow: 0, followWeek: 0 }}
                  onReconnect={() => void connect(a.id)} onRemove={() => setRemoveAcc(a)} onSaved={() => void load()} />
              ))}
              <button type="button" onClick={() => void connect(undefined, true)} disabled={connecting}
                className="flex min-h-[150px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed text-sm text-muted-foreground transition-colors hover:border-primary/50 hover:text-primary">
                {connecting ? <Loader2 className="h-5 w-5 animate-spin" /> : <Plus className="h-5 w-5" />} {necesitaPlazaExtra(status.seats, accounts) && status.seats?.can_buy ? `Conectar otra cuenta · ${CUENTA_EXTRA_USD} $/mes` : accounts.length ? "Conectar otra cuenta" : "Conectar tu cuenta de LinkedIn"}
              </button>
            </div>
            <div className="flex justify-end">
              <Button variant="ghost" size="sm" className="h-7 gap-1 text-xs" onClick={() => void sync()} disabled={syncing}>{syncing ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />} Actualizar estado</Button>
            </div>
            {status.is_admin && (
              <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-muted/30 px-4 py-3 text-xs text-muted-foreground">
                <KeyRound className="h-4 w-4" />
                <span><b className="text-foreground">Administración</b> · conexión de la plataforma activa (Unipile API V2){status.webhooks ? " · avisos al instante activos" : " · sin avisos: las respuestas se detectan antes de cada mensaje"}</span>
                <span className="ml-auto flex flex-wrap gap-1">
                  {status.unclaimed > 0 && <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => void importAccounts()} disabled={syncing}>Importar {status.unclaimed} de Unipile</Button>}
                  <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setKeyOpen(true)}>Cambiar clave</Button>
                  <Button variant="ghost" size="sm" className="h-7 gap-1 text-xs text-destructive hover:text-destructive" onClick={() => setRemoveKeyOpen(true)}><Unplug className="h-3 w-3" /> Quitar</Button>
                </span>
              </div>
            )}
          </TabsContent>
        </Tabs>
      )}

      <NewCampaignDialog open={newOpen} onOpenChange={setNewOpen} accounts={okAccounts} mailboxes={mailboxes} initialFlow={newFlow}
        onCreated={async (id) => { await loadData(); open(id); }} />

      <Dialog open={keyOpen} onOpenChange={setKeyOpen}>
        <DialogContent className="max-w-4xl p-0">
          <LinkedInSetup onDone={() => { setKeyOpen(false); void load(); }} />
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!removeAcc} onOpenChange={(o) => { if (!o) setRemoveAcc(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Desconectar {removeAcc?.name || "esta cuenta"}?</AlertDialogTitle>
            <AlertDialogDescription>Se desconecta de Funnyleads y sus campañas activas se pausan. Lo enviado y los contactos se quedan. Podrás volver a conectarla.</AlertDialogDescription>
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
            <AlertDialogDescription>Afecta a TODOS los usuarios: se pausan todas las campañas de LinkedIn activas y no se hará nada en LinkedIn hasta que vuelvas a poner una clave. Las campañas, contactos y cuentas se quedan.</AlertDialogDescription>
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
