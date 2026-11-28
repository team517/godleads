import { useCallback, useEffect, useMemo, useState } from "react";
import { Navigate, useSearchParams } from "react-router-dom";
import { ArrowRight, KeyRound, Loader2, Mail, MessageSquareReply, Plus, RefreshCw, Rocket, Send, Unplug, UserCheck, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { LinkedInSetup } from "@/components/linkedin/LinkedInSetup";
import { LinkedInHeader } from "@/components/linkedin/LinkedInHeader";
import { LinkedInLogo } from "@/components/linkedin/LinkedInLogo";
import { ServiceKeyCard } from "@/components/linkedin/ServiceKeyCard";
import { AccountAvatar, LinkedInAccountCard } from "@/components/linkedin/LinkedInAccountCard";
import { emptyStats, LinkedInCampaignView, pct, type LiStats } from "@/components/linkedin/LinkedInCampaignView";
import { FlowTemplatePicker } from "@/components/linkedin/FlowTemplatePicker";
import { MailboxSelect, useMailboxes } from "@/components/linkedin/MailboxSelect";
import { CAMPAIGN_STATUS, FLOW_TEMPLATES, canUseLinkedIn, liCall, type LiAccount, type LiCampaign } from "@/lib/linkedin";

/* LinkedIn (28-11-2026): pestaña de campañas de LinkedIn. Unipile va por debajo con una clave de la
   plataforma (la pone el administrador una vez); cada usuario sólo pulsa "Conectar LinkedIn" e inicia
   sesión. De momento, sólo las cuentas de LINKEDIN_EMAILS (la función aplica la misma lista). */

type Status = { ready: boolean; is_admin: boolean; webhooks: number; has_service_key: boolean; unclaimed: number; accounts: LiAccount[] };
type Usage = Record<string, { invite: number; message: number; visit: number; inviteWeek: number }>;

const n = (v: number) => v.toLocaleString("es-ES");

function Stat({ icon: Icon, label, value, sub }: { icon: typeof Send; label: string; value: string; sub?: string }) {
  return (
    <div className="flex items-start gap-3 rounded-2xl border bg-card px-4 py-4 shadow-sm">
      <span className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary"><Icon className="h-5 w-5" /></span>
      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-foreground/80">{label}</p>
        <p className="mt-0.5 text-2xl font-semibold leading-tight tabular-nums">{value}</p>
        {sub && <p className="truncate text-xs text-muted-foreground">{sub}</p>}
      </div>
    </div>
  );
}

export default function LinkedIn() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const [status, setStatus] = useState<Status | null>(null);
  const [campaigns, setCampaigns] = useState<LiCampaign[]>([]);
  const [stats, setStats] = useState<Map<string, LiStats>>(new Map());
  const [usage, setUsage] = useState<Usage>({});
  const [loadError, setLoadError] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const [newName, setNewName] = useState("");
  const [newAccount, setNewAccount] = useState("");
  const [newFlow, setNewFlow] = useState(FLOW_TEMPLATES[0].id);
  const [newMailbox, setNewMailbox] = useState("");
  const mailboxes = useMailboxes();
  useEffect(() => { if (mailboxes?.length) setNewMailbox((m) => m || mailboxes[0].id); }, [mailboxes]);
  const [creating, setCreating] = useState(false);
  const [removeAcc, setRemoveAcc] = useState<LiAccount | null>(null);
  const [keyOpen, setKeyOpen] = useState(false);
  const [removeKeyOpen, setRemoveKeyOpen] = useState(false);
  const selectedId = params.get("c");
  const tab = params.get("v") === "cuentas" ? "cuentas" : "campanas";

  const loadData = useCallback(async () => {
    const [{ data: camps }, { data: st }] = await Promise.all([
      (supabase as any).from("linkedin_campaigns").select("*").order("created_at", { ascending: false }),
      (supabase as any).rpc("linkedin_campaign_stats"),
    ]);
    setCampaigns((camps || []) as LiCampaign[]);
    const m = new Map<string, LiStats>();
    for (const r of (st || []) as Record<string, unknown>[]) {
      const row = Object.fromEntries(Object.entries(r).map(([k, v]) => [k, k === "campaign_id" ? v : Number(v) || 0])) as unknown as LiStats;
      m.set(row.campaign_id, row);
    }
    setStats(m);
    const midnight = new Date(); midnight.setHours(0, 0, 0, 0);
    const { data: acts } = await (supabase as any).from("linkedin_activity").select("account_id, kind")
      .eq("ok", true).gte("created_at", midnight.toISOString()).in("kind", ["visit", "invite", "message"]).limit(5000);
    const u: Usage = {};
    for (const a of (acts || []) as { account_id: string; kind: "visit" | "invite" | "message" }[]) {
      u[a.account_id] ||= { invite: 0, message: 0, visit: 0, inviteWeek: 0 };
      u[a.account_id][a.kind]++;
    }
    // Invitaciones de los últimos 7 días (tope semanal).
    const { data: week } = await (supabase as any).from("linkedin_activity").select("account_id")
      .eq("ok", true).eq("kind", "invite").gte("created_at", new Date(Date.now() - 7 * 86_400_000).toISOString()).limit(5000);
    for (const a of (week || []) as { account_id: string }[]) {
      u[a.account_id] ||= { invite: 0, message: 0, visit: 0, inviteWeek: 0 };
      u[a.account_id].inviteWeek++;
    }
    setUsage(u);
  }, []);

  const load = useCallback(async () => {
    try {
      setLoadError("");
      const s = await liCall<Status>("status", { with_unclaimed: true });
      setStatus(s);
      if (s.ready) await loadData();
    } catch (e) {
      setLoadError((e as Error).message);
    }
  }, [loadData]);

  useEffect(() => { void load(); }, [load]);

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

  const connect = async (reconnect?: string) => {
    setConnecting(true);
    try {
      const r = await liCall<{ url: string }>("connect_link", { origin: window.location.origin, reconnect });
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
  const setTab = (v: string) => { const next = new URLSearchParams(params); if (v === "cuentas") next.set("v", "cuentas"); else next.delete("v"); next.delete("c"); setParams(next); };

  const flow = FLOW_TEMPLATES.find((f) => f.id === newFlow) || FLOW_TEMPLATES[0];
  const flowHasEmail = flow.steps.some((s) => s.kind === "email");
  const openNew = () => {
    setNewAccount(okAccounts[0]?.id || "");
    setNewFlow(FLOW_TEMPLATES[0].id);
    setNewMailbox((m) => m || mailboxes?.[0]?.id || "");
    setNewOpen(true);
  };

  const create = async () => {
    if (!user || !newName.trim()) return;
    setCreating(true);
    try {
      const { data, error } = await (supabase as any).from("linkedin_campaigns")
        .insert({
          user_id: user.id, name: newName.trim().slice(0, 120), account_id: newAccount || okAccounts[0]?.id || null,
          email_account_id: flowHasEmail && newMailbox ? newMailbox : null,
        })
        .select("*").single();
      if (error) throw new Error(error.message);
      if (flow.steps.length) {
        const { error: e2 } = await (supabase as any).from("linkedin_steps").insert(flow.steps.map((s, i) => ({
          campaign_id: data.id, step_order: i, kind: s.kind, delay_days: s.delay_days, body: s.body, subject: s.subject || "",
        })));
        if (e2) throw new Error(e2.message);
      }
      setNewOpen(false); setNewName("");
      await loadData();
      open(data.id);
      toast.success(flow.steps.length ? `Campaña creada con el flujo «${flow.name}»` : "Campaña creada", { description: flow.steps.length ? "Adapta los textos a tu mensaje y añade contactos." : "Añade los pasos de tu secuencia." });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setCreating(false);
    }
  };

  const totals = useMemo(() => {
    const all = [...stats.values()];
    const sum = (k: keyof LiStats) => all.reduce((s, x) => s + (Number(x[k]) || 0), 0);
    const today = Object.values(usage).reduce((s, x) => ({ invite: s.invite + x.invite, message: s.message + x.message }), { invite: 0, message: 0 });
    return { invited: sum("invited"), accepted: sum("accepted"), replied: sum("replied"), today };
  }, [stats, usage]);

  if (!canUseLinkedIn(user?.email)) return <Navigate to="/dashboard" replace />;

  if (!status) {
    return loadError
      ? <div className="mx-auto max-w-lg p-8 text-center"><p className="text-sm text-destructive">{loadError}</p><Button variant="outline" className="mt-4" onClick={() => void load()}>Reintentar</Button></div>
      : <div className="flex justify-center p-16"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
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
      <LinkedInHeader action={okAccounts.length > 0 ? (
        <Button className="h-11 gap-2 rounded-xl px-5 shadow-lg shadow-primary/25" onClick={openNew}><Plus className="h-4 w-4" /> Nueva campaña</Button>
      ) : undefined} />

      {status.is_admin && !status.webhooks && <ServiceKeyCard onDone={() => void load()} />}

      {accounts.length === 0 ? (
        <div className="relative overflow-hidden rounded-2xl border bg-gradient-to-br from-primary/10 via-card to-card p-8 text-center md:p-12">
          <div className="absolute -left-20 -top-20 h-64 w-64 rounded-full bg-primary/10 blur-3xl" aria-hidden />
          <span className="relative mx-auto flex w-fit overflow-hidden rounded-2xl shadow-lg shadow-[#0274B3]/25"><LinkedInLogo size={60} /></span>
          <h2 className="relative mt-5 text-2xl font-light tracking-tight">Conecta tu cuenta de LinkedIn</h2>
          <p className="relative mx-auto mt-2 max-w-md text-sm text-muted-foreground">Te llevamos a una página segura para iniciar sesión en LinkedIn. Tu contraseña no pasa por Funnyleads. Al terminar vuelves aquí y ya puedes crear campañas.</p>
          <Button size="lg" className="relative mt-6 gap-2" onClick={() => void connect()} disabled={connecting || syncing}>
            {connecting || syncing ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
            {syncing ? "Comprobando la cuenta…" : "Conectar LinkedIn"}
          </Button>
          {status.is_admin && status.unclaimed > 0 && (
            <p className="relative mt-4 text-xs text-muted-foreground">
              Hay {status.unclaimed} cuenta{status.unclaimed === 1 ? "" : "s"} de LinkedIn ya conectada{status.unclaimed === 1 ? "" : "s"} en Unipile sin asignar.{" "}
              <button type="button" className="font-medium text-primary hover:underline" onClick={() => void importAccounts()} disabled={syncing}>Importarla{status.unclaimed === 1 ? "" : "s"} a tu cuenta</button>
            </p>
          )}
        </div>
      ) : (
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList>
            <TabsTrigger value="campanas">Campañas</TabsTrigger>
            <TabsTrigger value="cuentas">Cuentas <span className="ml-1 text-muted-foreground">{accounts.length}</span></TabsTrigger>
          </TabsList>

          <TabsContent value="campanas" className="mt-5 space-y-5">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat icon={Send} label="Hoy" value={n(totals.today.invite)} sub={`invitaciones · ${n(totals.today.message)} mensajes`} />
              <Stat icon={UserPlus} label="Invitados" value={n(totals.invited)} />
              <Stat icon={UserCheck} label="Aceptación" value={pct(totals.accepted, totals.invited)} sub={totals.accepted ? `${n(totals.accepted)} aceptadas` : undefined} />
              <Stat icon={MessageSquareReply} label="Respondieron" value={n(totals.replied)} sub={totals.accepted ? pct(totals.replied, totals.accepted) : undefined} />
            </div>

            {campaigns.length === 0 ? (
              <div className="flex flex-col items-center rounded-2xl border border-dashed px-6 py-14 text-center">
                <Rocket className="h-9 w-9 text-primary/60" />
                <p className="mt-3 font-medium">Crea tu primera campaña</p>
                <p className="mt-1 max-w-sm text-sm text-muted-foreground">Elige un flujo ya hecho (por ejemplo, LinkedIn y un correo si no responde), adapta el texto y añade contactos.</p>
                <Button className="mt-5 gap-1.5" onClick={openNew} disabled={!okAccounts.length}><Plus className="h-4 w-4" /> Nueva campaña</Button>
              </div>
            ) : (
              <div className="grid gap-3 md:grid-cols-2">
                {campaigns.map((c) => {
                  const s = stats.get(c.id) || emptyStats(c.id);
                  const acc = accounts.find((a) => a.id === c.account_id);
                  const done = s.total - s.queued;
                  const progress = s.total ? Math.round((done / s.total) * 100) : 0;
                  const cs = CAMPAIGN_STATUS[c.status];
                  return (
                    <button key={c.id} type="button" onClick={() => open(c.id)}
                      className="group rounded-xl border bg-card p-4 text-left shadow-sm transition-all hover:-translate-y-0.5 hover:border-primary/40 hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary">
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="truncate font-medium group-hover:text-primary">{c.name}</p>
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

          <TabsContent value="cuentas" className="mt-5 space-y-4">
            <div className="grid gap-3 md:grid-cols-2">
              {accounts.map((a) => (
                <LinkedInAccountCard key={a.id} account={a} usage={usage[a.id] || { invite: 0, message: 0, visit: 0, inviteWeek: 0 }}
                  onReconnect={() => void connect(a.id)} onRemove={() => setRemoveAcc(a)} onSaved={() => void load()} />
              ))}
              <button type="button" onClick={() => void connect()} disabled={connecting}
                className="flex min-h-[150px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed text-sm text-muted-foreground transition-colors hover:border-primary/50 hover:text-primary">
                {connecting ? <Loader2 className="h-5 w-5 animate-spin" /> : <Plus className="h-5 w-5" />} Conectar otra cuenta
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

      <Dialog open={newOpen} onOpenChange={setNewOpen}>
        <DialogContent className="flex max-h-[92vh] max-w-3xl flex-col gap-0 overflow-hidden p-0">
          <DialogHeader className="border-b px-5 py-4 sm:px-6">
            <DialogTitle>Nueva campaña</DialogTitle>
            <DialogDescription>Elige un flujo ya preparado. Los textos y las esperas se cambian después.</DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-5 sm:px-6">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5"><Label htmlFor="li-name">Nombre</Label><Input id="li-name" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Directores de operaciones · logística" maxLength={120} autoFocus onKeyDown={(e) => { if (e.key === "Enter") void create(); }} /></div>
              <div className="space-y-1.5">
                <Label>Cuenta de LinkedIn</Label>
                <Select value={newAccount} onValueChange={setNewAccount}>
                  <SelectTrigger><SelectValue placeholder="Elige cuenta" /></SelectTrigger>
                  <SelectContent>{okAccounts.map((a) => <SelectItem key={a.id} value={a.id}>{a.name || a.username || "Cuenta de LinkedIn"}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-2">
              <Label>Flujo</Label>
              <FlowTemplatePicker value={newFlow} onChange={setNewFlow} />
            </div>
            {flowHasEmail && (
              <div className="space-y-2 rounded-2xl border border-amber-300/60 bg-amber-50/60 p-4 dark:border-amber-500/25 dark:bg-amber-500/5">
                <div className="flex items-start gap-2.5">
                  <Mail className="mt-0.5 h-4 w-4 flex-shrink-0 text-amber-600" />
                  <div className="min-w-0 text-sm">
                    <p className="font-medium text-foreground">Correo si no responde</p>
                    <p className="text-xs text-muted-foreground">Se envía desde tu buzón a quien no conteste por LinkedIn (o no acepte la invitación). Añade contactos con su correo; a los que no lo tengan se les salta.</p>
                  </div>
                </div>
                <MailboxSelect value={newMailbox} onChange={setNewMailbox} boxes={mailboxes} className="w-full" />
              </div>
            )}
          </div>
          <DialogFooter className="border-t px-5 py-3 sm:px-6">
            <Button variant="ghost" onClick={() => setNewOpen(false)}>Cancelar</Button>
            <Button onClick={() => void create()} disabled={creating || !newName.trim()} className="gap-1.5">{creating && <Loader2 className="h-4 w-4 animate-spin" />}Crear campaña</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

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
    </div>
  );
}
