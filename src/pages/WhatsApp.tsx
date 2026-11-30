import { useCallback, useEffect, useMemo, useState } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { ArrowRight, Download, Loader2, MessageSquareReply, Plus, QrCode, RefreshCw, Rocket, Send, ShieldCheck, Users } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { CAMPAIGN_STATUS } from "@/lib/linkedin";
import { canUseWhatsApp, emptyWaStats, formatPhone, waCall, type WaAccount, type WaCampaign, type WaStats } from "@/lib/whatsapp";
import { pct } from "@/components/linkedin/LinkedInCampaignView";
import { useMailboxes } from "@/components/linkedin/MailboxSelect";
import { WhatsAppHeader } from "@/components/whatsapp/WhatsAppHeader";
import { WhatsAppLogo } from "@/components/whatsapp/WhatsAppLogo";
import { WaAvatar, WhatsAppAccountCard } from "@/components/whatsapp/WhatsAppAccountCard";
import { WhatsAppCampaignView } from "@/components/whatsapp/WhatsAppCampaignView";
import { NewWaCampaignDialog } from "@/components/whatsapp/NewWaCampaignDialog";

/* WhatsApp (30-11-2026): campañas por WhatsApp sobre Unipile (misma clave de la plataforma que
   LinkedIn). Cada usuario conecta su WhatsApp escaneando un QR. De momento, sólo las cuentas de
   LINKEDIN_EMAILS (la función whatsapp-api aplica la misma lista). */

type Status = { ready: boolean; is_admin: boolean; webhooks: number; unclaimed: number; accounts: WaAccount[] };
type Usage = Record<string, { newChats: number; messages: number; firstNewChatAt: string | null }>;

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

export default function WhatsApp() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [status, setStatus] = useState<Status | null>(null);
  const [campaigns, setCampaigns] = useState<WaCampaign[]>([]);
  const [stats, setStats] = useState<Map<string, WaStats>>(new Map());
  const [usage, setUsage] = useState<Usage>({});
  const [loadError, setLoadError] = useState("");
  const [connecting, setConnecting] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const [removeAcc, setRemoveAcc] = useState<WaAccount | null>(null);
  const mailboxes = useMailboxes();
  const selectedId = params.get("c");
  const tab = params.get("v") === "cuentas" ? "cuentas" : "campanas";

  const loadData = useCallback(async () => {
    const [{ data: camps }, { data: st }] = await Promise.all([
      (supabase as any).from("whatsapp_campaigns").select("*").order("created_at", { ascending: false }),
      (supabase as any).rpc("whatsapp_campaign_stats"),
    ]);
    setCampaigns((camps || []) as WaCampaign[]);
    const m = new Map<string, WaStats>();
    for (const r of (st || []) as Record<string, unknown>[]) {
      const row = Object.fromEntries(Object.entries(r).map(([k, v]) => [k, k === "campaign_id" ? v : Number(v) || 0])) as unknown as WaStats;
      m.set(row.campaign_id, row);
    }
    setStats(m);
    // Lo enviado hoy por cada WhatsApp (campañas de WhatsApp y paso WhatsApp de LinkedIn).
    const midnight = new Date(); midnight.setHours(0, 0, 0, 0);
    const [{ data: acts }, { data: firsts }] = await Promise.all([
      (supabase as any).from("whatsapp_activity").select("account_id, new_chat").eq("ok", true).eq("kind", "message").gte("created_at", midnight.toISOString()).limit(5000),
      (supabase as any).from("whatsapp_activity").select("account_id, created_at").eq("ok", true).eq("kind", "message").eq("new_chat", true).order("created_at").limit(1000),
    ]);
    const u: Usage = {};
    for (const a of (acts || []) as { account_id: string; new_chat: boolean }[]) {
      u[a.account_id] ||= { newChats: 0, messages: 0, firstNewChatAt: null };
      u[a.account_id].messages++;
      if (a.new_chat) u[a.account_id].newChats++;
    }
    for (const f of (firsts || []) as { account_id: string; created_at: string }[]) {
      u[f.account_id] ||= { newChats: 0, messages: 0, firstNewChatAt: null };
      u[f.account_id].firstNewChatAt ||= f.created_at;
    }
    setUsage(u);
  }, []);

  const load = useCallback(async () => {
    try {
      setLoadError("");
      const s = await waCall<Status>("status");
      setStatus(s);
      if (s.ready) await loadData();
    } catch (e) {
      setLoadError((e as Error).message);
    }
  }, [loadData]);

  useEffect(() => { void load(); }, [load]);

  // Vuelta del QR: /whatsapp?unipile=1&account_id=…&state=… (o error_*).
  useEffect(() => {
    if (params.get("unipile") === null) return;
    const failed = params.get("error_title") || params.get("error_type");
    const accountId = params.get("account_id");
    const state = params.get("state");
    const next = new URLSearchParams(params);
    ["unipile", "account_id", "provider", "state", "error_type", "error_title", "error_detail"].forEach((k) => next.delete(k));
    setParams(next, { replace: true });
    if (failed || !accountId || !state) { toast.error(`No se ha conectado el WhatsApp${failed ? `: ${failed}` : ""}. Vuelve a intentarlo.`); return; }
    setSyncing(true);
    waCall<{ accounts: WaAccount[] }>("claim_account", { account_id: accountId, state })
      .then((r) => { setStatus((s) => (s ? { ...s, accounts: r.accounts } : s)); toast.success("WhatsApp conectado"); void loadData(); })
      .catch((e) => toast.error((e as Error).message))
      .finally(() => setSyncing(false));
  }, [params, setParams, loadData]);

  const accounts = status?.accounts || [];
  const okAccounts = accounts.filter((a) => a.status === "ok");

  const connect = async (reconnect?: string) => {
    setConnecting(true);
    try {
      const r = await waCall<{ url: string }>("connect_link", { origin: window.location.origin, reconnect });
      window.location.href = r.url;
    } catch (e) {
      toast.error((e as Error).message);
      setConnecting(false);
    }
  };
  const importAccounts = async () => {
    setSyncing(true);
    try {
      const r = await waCall<{ imported: number; skipped: string[]; accounts: WaAccount[] }>("import_accounts");
      setStatus((s) => (s ? { ...s, accounts: r.accounts, unclaimed: 0 } : s));
      toast.success(r.imported ? `${r.imported} WhatsApp importado${r.imported === 1 ? "" : "s"}` : "No había WhatsApp nuevos", { description: r.skipped.length ? `Ya eran de otro usuario: ${r.skipped.join(", ")}` : undefined });
      void loadData();
    } catch (e) { toast.error((e as Error).message); } finally { setSyncing(false); }
  };
  const sync = async () => {
    setSyncing(true);
    try { const r = await waCall<{ accounts: WaAccount[] }>("sync_accounts"); setStatus((s) => (s ? { ...s, accounts: r.accounts } : s)); toast.success("Estado actualizado"); }
    catch (e) { toast.error((e as Error).message); } finally { setSyncing(false); }
  };

  const open = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set("c", id); else next.delete("c");
    setParams(next);
    window.scrollTo({ top: 0 });
  };
  const setTab = (v: string) => { const next = new URLSearchParams(params); if (v === "cuentas") next.set("v", "cuentas"); else next.delete("v"); next.delete("c"); setParams(next); };

  const totals = useMemo(() => {
    const all = [...stats.values()];
    const sum = (k: keyof WaStats) => all.reduce((s, x) => s + (Number(x[k]) || 0), 0);
    const today = Object.values(usage).reduce((s, x) => ({ newChats: s.newChats + x.newChats, messages: s.messages + x.messages }), { newChats: 0, messages: 0 });
    return { started: sum("started"), replied: sum("replied"), sent: sum("messages_sent"), total: sum("total"), today };
  }, [stats, usage]);

  if (!canUseWhatsApp(user?.email)) return <Navigate to="/dashboard" replace />;

  if (!status) {
    return loadError
      ? <div className="mx-auto max-w-lg p-8 text-center"><p className="text-sm text-destructive">{loadError}</p><Button variant="outline" className="mt-4" onClick={() => void load()}>Reintentar</Button></div>
      : <div className="flex justify-center p-16"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>;
  }

  if (!status.ready) {
    return (
      <div className="mx-auto max-w-lg p-10 text-center">
        <span className="mx-auto flex w-fit overflow-hidden rounded-2xl"><WhatsAppLogo size={52} /></span>
        <h1 className="mt-4 text-2xl font-light tracking-tight">WhatsApp llega muy pronto</h1>
        <p className="mt-2 text-sm text-muted-foreground">{status.is_admin ? "Primero configura la conexión con Unipile en el apartado LinkedIn (se pone una sola vez para los dos)." : "Estamos activando las campañas de WhatsApp. En cuanto estén listas podrás conectar tu número desde aquí."}</p>
        {status.is_admin && <Button className="mt-5" onClick={() => navigate("/linkedin")}>Ir a LinkedIn</Button>}
      </div>
    );
  }

  const selected = selectedId ? campaigns.find((c) => c.id === selectedId) : null;
  if (selected) {
    return (
      <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-6">
        <WhatsAppHeader />
        <WhatsAppCampaignView campaign={selected} accounts={accounts} stats={stats.get(selected.id) || emptyWaStats(selected.id)} onBack={() => open(null)} onChanged={() => void loadData()} />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 md:p-6">
      <WhatsAppHeader action={okAccounts.length > 0 ? (
        <Button className="h-11 gap-2 rounded-xl px-5 shadow-lg shadow-primary/25" onClick={() => setNewOpen(true)}><Plus className="h-4 w-4" /> Nueva campaña</Button>
      ) : undefined} />

      {accounts.length === 0 ? (
        <div className="relative overflow-hidden rounded-2xl border bg-gradient-to-br from-[#25D366]/10 via-card to-card p-8 text-center md:p-12">
          <div className="absolute -left-20 -top-20 h-64 w-64 rounded-full bg-[#25D366]/10 blur-3xl" aria-hidden />
          <span className="relative mx-auto flex w-fit overflow-hidden rounded-2xl shadow-lg shadow-[#25D366]/25"><WhatsAppLogo size={60} /></span>
          <h2 className="relative mt-5 text-2xl font-light tracking-tight">Conecta tu WhatsApp</h2>
          <p className="relative mx-auto mt-2 max-w-md text-sm text-muted-foreground">Te llevamos a una página segura con un código QR. En el móvil abre WhatsApp › Ajustes › Dispositivos vinculados › Vincular un dispositivo y escanéalo. Mejor con un número de trabajo.</p>
          <div className="relative mt-6 flex flex-wrap justify-center gap-2">
            <Button size="lg" className="gap-2" onClick={() => void connect()} disabled={connecting || syncing}>
              {connecting || syncing ? <Loader2 className="h-4 w-4 animate-spin" /> : <QrCode className="h-4 w-4" />}
              {syncing ? "Comprobando el WhatsApp…" : "Conectar WhatsApp"}
            </Button>
            {status.is_admin && status.unclaimed > 0 && (
              <Button size="lg" variant="outline" className="gap-2" onClick={() => void importAccounts()} disabled={syncing}>
                <Download className="h-4 w-4" /> Importar {status.unclaimed === 1 ? "el WhatsApp ya conectado" : `${status.unclaimed} WhatsApp ya conectados`}
              </Button>
            )}
          </div>
          {status.is_admin && status.unclaimed > 0 && (
            <p className="relative mt-3 text-xs text-muted-foreground">Ya hay {status.unclaimed} WhatsApp conectado{status.unclaimed === 1 ? "" : "s"} en Unipile sin asignar: impórtalo{status.unclaimed === 1 ? "" : "s"} y no tendrás que escanear otra vez.</p>
          )}
        </div>
      ) : (
        <Tabs value={tab} onValueChange={setTab}>
          <TabsList>
            <TabsTrigger value="campanas">Campañas</TabsTrigger>
            <TabsTrigger value="cuentas">Números <span className="ml-1 text-muted-foreground">{accounts.length}</span></TabsTrigger>
          </TabsList>

          <TabsContent value="campanas" className="mt-5 space-y-5">
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat icon={Send} label="Hoy" value={n(totals.today.messages)} sub={`WhatsApp · ${n(totals.today.newChats)} conversaciones nuevas`} />
              <Stat icon={Users} label="Conversaciones" value={n(totals.started)} sub={totals.total ? `de ${n(totals.total)} contactos` : undefined} />
              <Stat icon={MessageSquareReply} label="Respondieron" value={n(totals.replied)} sub={totals.started ? pct(totals.replied, totals.started) : undefined} />
              <Stat icon={ShieldCheck} label="Anti-bloqueo" value="Activo" sub="de uno en uno, con rampa" />
            </div>

            {campaigns.length === 0 ? (
              <div className="flex flex-col items-center rounded-2xl border border-dashed px-6 py-14 text-center">
                <Rocket className="h-9 w-9 text-primary/60" />
                <p className="mt-3 font-medium">Crea tu primera campaña de WhatsApp</p>
                <p className="mt-1 max-w-sm text-sm text-muted-foreground">Elige un flujo ya hecho (por ejemplo, WhatsApp y un correo si no contesta), adapta el texto y añade contactos con móvil.</p>
                <Button className="mt-5 gap-1.5" onClick={() => setNewOpen(true)} disabled={!okAccounts.length}><Plus className="h-4 w-4" /> Nueva campaña</Button>
              </div>
            ) : (
              <div className="grid gap-3 md:grid-cols-2">
                {campaigns.map((c) => {
                  const s = stats.get(c.id) || emptyWaStats(c.id);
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
                            {acc ? <><WaAvatar account={acc} size={18} /><span className="truncate">{acc.name || formatPhone(acc.phone)}</span></> : <span className="text-amber-600">Sin número</span>}
                          </div>
                        </div>
                        <span className={`inline-flex flex-shrink-0 items-center rounded-md px-2 py-0.5 text-[11px] font-semibold ${cs.cls}`}>{cs.label}</span>
                      </div>
                      <div className="mt-4">
                        <div className="flex justify-between text-[11px] text-muted-foreground"><span>{n(done)} de {n(s.total)} contactos en marcha</span><span className="tabular-nums">{progress} %</span></div>
                        <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted"><div className="h-full rounded-full bg-[#25D366] transition-all" style={{ width: `${progress}%` }} /></div>
                      </div>
                      <div className="mt-4 grid grid-cols-3 gap-2 border-t pt-3 text-center">
                        <div><p className="text-lg font-light tabular-nums">{n(s.messages_sent)}</p><p className="text-[10.5px] text-muted-foreground">WhatsApp</p></div>
                        <div><p className="text-lg font-light tabular-nums">{n(s.started)}</p><p className="text-[10.5px] text-muted-foreground">Conversaciones</p></div>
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
                <WhatsAppAccountCard key={a.id} account={a} usage={usage[a.id] || { newChats: 0, messages: 0 }} firstNewChatAt={usage[a.id]?.firstNewChatAt || null}
                  onReconnect={() => void connect(a.id)} onRemove={() => setRemoveAcc(a)} onSaved={() => void load()} />
              ))}
              <button type="button" onClick={() => void connect()} disabled={connecting}
                className="flex min-h-[150px] flex-col items-center justify-center gap-2 rounded-xl border border-dashed text-sm text-muted-foreground transition-colors hover:border-primary/50 hover:text-primary">
                {connecting ? <Loader2 className="h-5 w-5 animate-spin" /> : <Plus className="h-5 w-5" />} Conectar otro WhatsApp
              </button>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-2">
              {status.is_admin && status.unclaimed > 0 && <Button variant="ghost" size="sm" className="h-7 gap-1 text-xs" onClick={() => void importAccounts()} disabled={syncing}><Download className="h-3 w-3" /> Importar {status.unclaimed} de Unipile</Button>}
              <Button variant="ghost" size="sm" className="h-7 gap-1 text-xs" onClick={() => void sync()} disabled={syncing}>{syncing ? <Loader2 className="h-3 w-3 animate-spin" /> : <RefreshCw className="h-3 w-3" />} Actualizar estado</Button>
            </div>
            <div className="flex items-start gap-2 rounded-xl border bg-muted/30 px-4 py-3 text-xs text-muted-foreground">
              <ArrowRight className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
              <span>Las conversaciones de tus WhatsApp conectados están en la <button type="button" className="font-medium text-primary hover:underline" onClick={() => navigate("/unibox")}>Unibox › WhatsApp</button>. Para que no te bloqueen: número de trabajo, mensajes personalizados y pocas conversaciones nuevas al día.</span>
            </div>
          </TabsContent>
        </Tabs>
      )}

      <NewWaCampaignDialog open={newOpen} onOpenChange={setNewOpen} accounts={okAccounts} mailboxes={mailboxes}
        onCreated={async (id) => { await loadData(); open(id); }} />

      <AlertDialog open={!!removeAcc} onOpenChange={(o) => { if (!o) setRemoveAcc(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Desconectar {removeAcc?.name || "este WhatsApp"}?</AlertDialogTitle>
            <AlertDialogDescription>Se quita de Funnyleads (y de los dispositivos vinculados del móvil) y sus campañas activas se pausan. Lo enviado y los contactos se quedan. Podrás volver a conectarlo escaneando el QR.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction className="bg-destructive text-destructive-foreground hover:bg-destructive/90" onClick={() => {
              const a = removeAcc; setRemoveAcc(null);
              if (a) waCall("remove_account", { id: a.id }).then(() => { toast.success("WhatsApp desconectado"); void load(); }).catch((e) => toast.error((e as Error).message));
            }}>Desconectar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
