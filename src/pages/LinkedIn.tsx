import { useCallback, useEffect, useMemo, useState } from "react";
import { Navigate, useSearchParams } from "react-router-dom";
import { ArrowRight, KeyRound, Loader2, MessageSquareReply, Network, Plus, RefreshCw, Rocket, Send, Unplug, UserCheck, UserPlus } from "lucide-react";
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
import { AccountAvatar, LinkedInAccountCard } from "@/components/linkedin/LinkedInAccountCard";
import { emptyStats, LinkedInCampaignView, pct, type LiStats } from "@/components/linkedin/LinkedInCampaignView";
import { CAMPAIGN_STATUS, DEFAULT_STEPS, canUseLinkedIn, liCall, type LiAccount, type LiCampaign } from "@/lib/linkedin";

/* LinkedIn (28-11-2026): campañas de LinkedIn sobre Unipile. Sólo hello@ (la función aplica la misma lista).
   1) clave de Unipile → 2) conectar la cuenta de LinkedIn → 3) campañas. */

type Status = { configured: boolean; webhooks: number; accounts: LiAccount[] };
type Usage = Record<string, { invite: number; message: number; visit: number }>;

const n = (v: number) => v.toLocaleString("es-ES");

function Stat({ icon: Icon, label, value, sub }: { icon: typeof Send; label: string; value: string; sub?: string }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border bg-card px-4 py-3 shadow-sm">
      <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary"><Icon className="h-4 w-4" /></span>
      <div className="min-w-0">
        <p className="truncate text-[11px] font-medium uppercase tracking-wide text-muted-foreground">{label}</p>
        <p className="text-xl font-light tabular-nums leading-tight">{value}{sub && <span className="ml-1.5 text-xs text-muted-foreground">{sub}</span>}</p>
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
      u[a.account_id] ||= { invite: 0, message: 0, visit: 0 };
      u[a.account_id][a.kind]++;
    }
    setUsage(u);
  }, []);

  const load = useCallback(async () => {
    try {
      setLoadError("");
      const s = await liCall<Status>("status");
      setStatus(s);
      if (s.configured) await loadData();
    } catch (e) {
      setLoadError((e as Error).message);
    }
  }, [loadData]);

  useEffect(() => { void load(); }, [load]);

  // Vuelta desde la página de Unipile tras conectar la cuenta.
  useEffect(() => {
    // Unipile vuelve a /linkedin?unipile=1 con account_id (bien) o error_type/error_title (mal).
    if (params.get("unipile") === null) return;
    const failed = params.get("error_title") || params.get("error_type");
    const next = new URLSearchParams(params);
    ["unipile", "account_id", "provider", "state", "error_type", "error_title", "error_detail"].forEach((k) => next.delete(k));
    setParams(next, { replace: true });
    if (!failed) {
      setSyncing(true);
      liCall<{ accounts: LiAccount[] }>("sync_accounts")
        .then((r) => { setStatus((s) => (s ? { ...s, accounts: r.accounts } : s)); toast.success("Cuenta de LinkedIn conectada"); })
        .catch((e) => toast.error((e as Error).message))
        .finally(() => setSyncing(false));
    } else toast.error(`No se ha conectado la cuenta de LinkedIn: ${failed}`);
  }, [params, setParams]);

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

  const create = async () => {
    if (!user || !newName.trim()) return;
    setCreating(true);
    try {
      const { data, error } = await (supabase as any).from("linkedin_campaigns")
        .insert({ user_id: user.id, name: newName.trim().slice(0, 120), account_id: newAccount || okAccounts[0]?.id || null })
        .select("*").single();
      if (error) throw new Error(error.message);
      const { error: e2 } = await (supabase as any).from("linkedin_steps").insert(DEFAULT_STEPS.map((s) => ({ ...s, campaign_id: data.id })));
      if (e2) throw new Error(e2.message);
      setNewOpen(false); setNewName("");
      await loadData();
      open(data.id);
      toast.success("Campaña creada con una secuencia de ejemplo: adáptala a tu mensaje");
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

  if (!status.configured) return <LinkedInSetup onDone={() => void load()} />;

  const selected = selectedId ? campaigns.find((c) => c.id === selectedId) : null;
  if (selected) {
    return (
      <div className="mx-auto max-w-6xl p-4 md:p-6">
        <LinkedInCampaignView campaign={selected} accounts={accounts} stats={stats.get(selected.id) || emptyStats(selected.id)} onBack={() => open(null)} onChanged={() => void loadData()} />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-light tracking-tight"><Network className="h-6 w-6 text-primary" /> LinkedIn</h1>
          <p className="text-sm text-muted-foreground">Secuencias de visita, invitación y mensajes. Se paran solas en cuanto alguien contesta.</p>
        </div>
        {okAccounts.length > 0 && <Button className="gap-1.5" onClick={() => { setNewAccount(okAccounts[0]?.id || ""); setNewOpen(true); }}><Plus className="h-4 w-4" /> Nueva campaña</Button>}
      </div>

      {accounts.length === 0 ? (
        <div className="relative overflow-hidden rounded-2xl border bg-gradient-to-br from-primary/10 via-card to-card p-8 text-center md:p-12">
          <div className="absolute -left-20 -top-20 h-64 w-64 rounded-full bg-primary/10 blur-3xl" aria-hidden />
          <span className="relative mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-md"><Network className="h-6 w-6" /></span>
          <h2 className="relative mt-5 text-2xl font-light tracking-tight">Conecta tu cuenta de LinkedIn</h2>
          <p className="relative mx-auto mt-2 max-w-md text-sm text-muted-foreground">Te llevamos a la página segura de Unipile para iniciar sesión en LinkedIn. Al terminar vuelves aquí y ya puedes crear campañas.</p>
          <Button size="lg" className="relative mt-6 gap-2" onClick={() => void connect()} disabled={connecting || syncing}>
            {connecting || syncing ? <Loader2 className="h-4 w-4 animate-spin" /> : <ArrowRight className="h-4 w-4" />}
            {syncing ? "Comprobando la cuenta…" : "Conectar LinkedIn"}
          </Button>
          <p className="relative mt-4 text-xs text-muted-foreground">¿Ya la conectaste en Unipile? <button type="button" className="font-medium text-primary hover:underline" onClick={() => void sync()}>Buscar cuentas</button></p>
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
                <p className="mt-1 max-w-sm text-sm text-muted-foreground">Te dejamos una secuencia de ejemplo (visita, invitación y dos mensajes) para que solo tengas que adaptar el texto y añadir contactos.</p>
                <Button className="mt-5 gap-1.5" onClick={() => { setNewAccount(okAccounts[0]?.id || ""); setNewOpen(true); }} disabled={!okAccounts.length}><Plus className="h-4 w-4" /> Nueva campaña</Button>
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
                <LinkedInAccountCard key={a.id} account={a} usage={usage[a.id] || { invite: 0, message: 0, visit: 0 }}
                  onReconnect={() => void connect(a.id)} onRemove={() => setRemoveAcc(a)} onSaved={() => void load()} />
              ))}
              <button type="button" onClick={() => void connect()} disabled={connecting}
                className="flex min-h-[150px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed text-sm text-muted-foreground transition-colors hover:border-primary/50 hover:text-primary">
                {connecting ? <Loader2 className="h-5 w-5 animate-spin" /> : <Plus className="h-5 w-5" />} Conectar otra cuenta
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2 rounded-xl border bg-muted/30 px-4 py-3 text-xs text-muted-foreground">
              <KeyRound className="h-4 w-4" />
              <span>Unipile conectado · <b className="text-foreground">API V2</b>{status.webhooks ? ` · avisos activos (${status.webhooks})` : " · sin avisos: las respuestas se detectan antes de cada mensaje"}</span>
              <span className="ml-auto flex gap-1">
                <Button variant="ghost" size="sm" className="h-7 gap-1 text-xs" onClick={() => void sync()} disabled={syncing}>{syncing ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />} Actualizar cuentas</Button>
                <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setKeyOpen(true)}>Cambiar clave</Button>
                <Button variant="ghost" size="sm" className="h-7 gap-1 text-xs text-destructive hover:text-destructive" onClick={() => setRemoveKeyOpen(true)}><Unplug className="h-3 w-3" /> Quitar</Button>
              </span>
            </div>
          </TabsContent>
        </Tabs>
      )}

      <Dialog open={newOpen} onOpenChange={setNewOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Nueva campaña</DialogTitle>
            <DialogDescription>Empieza con una secuencia de ejemplo que luego cambias a tu gusto.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5"><Label htmlFor="li-name">Nombre</Label><Input id="li-name" value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Directores de operaciones · logística" maxLength={120} autoFocus onKeyDown={(e) => { if (e.key === "Enter") void create(); }} /></div>
            <div className="space-y-1.5">
              <Label>Cuenta de LinkedIn</Label>
              <Select value={newAccount} onValueChange={setNewAccount}>
                <SelectTrigger><SelectValue placeholder="Elige cuenta" /></SelectTrigger>
                <SelectContent>{okAccounts.map((a) => <SelectItem key={a.id} value={a.id}>{a.name || a.username || "Cuenta de LinkedIn"}</SelectItem>)}</SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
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
            <AlertDialogDescription>Se desconecta de Unipile y sus campañas activas se pausan. Lo enviado y los contactos se quedan. Podrás volver a conectarla.</AlertDialogDescription>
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
            <AlertDialogTitle>¿Quitar la clave de Unipile?</AlertDialogTitle>
            <AlertDialogDescription>Las campañas activas se pausan y no se hará nada en LinkedIn hasta que vuelvas a poner una clave. Las campañas y los contactos se quedan.</AlertDialogDescription>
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
