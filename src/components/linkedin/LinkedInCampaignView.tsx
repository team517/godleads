import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { CampaignOptions } from "@/components/channels/CampaignOptions";
import { Activity, ArrowLeft, CalendarClock, CheckCircle2, Settings2, CircleCheck, Layers, Loader2, Mail, MessageSquare, MoreHorizontal, Pause, Play, Reply, Rocket, Save, Send, Trash2, Users } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { CAMPAIGN_STATUS, sequenceProblem, type LiAccount, type LiCampaign, type LiStep } from "@/lib/linkedin";
import { SequenceEditor } from "./SequenceEditor";
import { SaveFlowButton } from "@/components/channels/SaveFlowButton";
import { LinkedInLeadsTable } from "./LinkedInLeadsTable";
import { LinkedInActivity } from "./LinkedInActivity";
import { LeadsImportDialog } from "./LeadsImportDialog";
import { AccountAvatar } from "./LinkedInAccountCard";
import { MailboxSelect, useMailboxes } from "./MailboxSelect";
import { useWaAccounts, WaAccountSelect } from "@/components/whatsapp/WaAccountSelect";
import { WhatsAppGlyph } from "@/components/whatsapp/WhatsAppLogo";

export interface LiStats {
  campaign_id: string; total: number; queued: number; invited: number; accepted: number; replied: number;
  finished: number; not_accepted: number; failed: number; invites_sent: number; messages_sent: number; emails_sent: number; whatsapp_sent?: number;
  with_email?: number;
}
export const emptyStats = (id: string): LiStats => ({ campaign_id: id, total: 0, queued: 0, invited: 0, accepted: 0, replied: 0, finished: 0, not_accepted: 0, failed: 0, invites_sent: 0, messages_sent: 0, emails_sent: 0 });
export const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)} %` : "—");

function Kpi({ icon: Icon, label, value, sub }: { icon: typeof Users; label: string; value: string; sub?: string }) {
  return (
    <div className="flex items-start gap-2.5 rounded-2xl border bg-card px-3 py-3 shadow-sm sm:gap-3 sm:px-4 sm:py-4">
      <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary sm:h-11 sm:w-11"><Icon className="h-4 w-4 sm:h-5 sm:w-5" /></span>
      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-foreground/80">{label}</p>
        <p className="mt-0.5 text-2xl font-semibold leading-tight tabular-nums text-foreground">{value}</p>
        {sub && <p className="truncate text-xs text-muted-foreground">{sub}</p>}
      </div>
    </div>
  );
}

// Pestañas subrayadas (como el diseño): sin fondo, línea morada bajo la activa.
const TAB_LIST = "h-auto w-full justify-start gap-1 overflow-x-auto whitespace-nowrap rounded-none border-b bg-transparent p-0 [scrollbar-width:none]";
const TAB = "relative gap-2 rounded-none border-b-2 border-transparent bg-transparent px-4 pb-3 pt-1 text-[15px] font-medium text-muted-foreground shadow-none transition-colors hover:text-foreground data-[state=active]:border-primary data-[state=active]:bg-transparent data-[state=active]:text-primary data-[state=active]:shadow-none -mb-px";

const stepsKey = (s: LiStep[]) => JSON.stringify(s.map(({ kind, delay_days, body, subject }) => [kind, delay_days, body, subject || ""]));

export function LinkedInCampaignView({ campaign, accounts, stats, onBack, onChanged }: {
  campaign: LiCampaign; accounts: LiAccount[]; stats: LiStats; onBack: () => void; onChanged: () => void;
}) {
  const navigate = useNavigate();
  const [steps, setSteps] = useState<LiStep[] | null>(null);
  const [saved, setSaved] = useState("");
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState("secuencia");
  const [importOpen, setImportOpen] = useState(false);
  const [launchOpen, setLaunchOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState(campaign.name);
  const [refreshKey, setRefreshKey] = useState(0);
  const locked = !!campaign.launched_at;
  const st = CAMPAIGN_STATUS[campaign.status];
  const account = accounts.find((a) => a.id === campaign.account_id) || null;
  const okAccounts = accounts.filter((a) => a.status === "ok");
  const mailboxes = useMailboxes();
  const waAccounts = useWaAccounts();
  const [withEmail, setWithEmail] = useState<number | null>(null);

  const loadSteps = useCallback(async () => {
    const { data } = await (supabase as any).from("linkedin_steps").select("*").eq("campaign_id", campaign.id).order("step_order");
    const list = (data || []) as LiStep[];
    setSteps(list);
    setSaved(stepsKey(list));
  }, [campaign.id]);
  useEffect(() => { void loadSteps(); }, [loadSteps]);
  useEffect(() => { setName(campaign.name); }, [campaign.name]);

  // Mientras está activa, los números y la tabla se refrescan solos cada minuto.
  useEffect(() => {
    if (campaign.status !== "active") return;
    const t = setInterval(() => { if (!document.hidden) { onChanged(); setRefreshKey((k) => k + 1); } }, 60_000);
    return () => clearInterval(t);
  }, [campaign.status, onChanged]);

  const dirty = steps !== null && stepsKey(steps) !== saved;
  const problem = steps ? sequenceProblem(steps) : null;

  const update = async (patch: Partial<LiCampaign>) => {
    const { error } = await (supabase as any).from("linkedin_campaigns").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", campaign.id);
    if (error) throw new Error(error.message);
    onChanged();
  };

  const saveSteps = async (): Promise<boolean> => {
    if (!steps) return false;
    setSaving(true);
    try {
      if (!locked) {
        const { error: delErr } = await (supabase as any).from("linkedin_steps").delete().eq("campaign_id", campaign.id);
        if (delErr) throw new Error(delErr.message);
        if (steps.length) {
          const { error } = await (supabase as any).from("linkedin_steps").insert(steps.map((s, i) => ({ campaign_id: campaign.id, step_order: i, kind: s.kind, delay_days: s.delay_days, body: s.body, subject: s.kind === "email" ? (s.subject || "").slice(0, 250) : "" })));
          if (error) throw new Error(error.message);
        }
      } else {
        for (const s of steps) {
          const { error } = await (supabase as any).from("linkedin_steps").update({ body: s.body, delay_days: s.delay_days, ...(s.kind === "email" ? { subject: (s.subject || "").slice(0, 250) } : {}) }).eq("id", s.id);
          if (error) throw new Error(error.message);
        }
      }
      await loadSteps();
      toast.success("Secuencia guardada");
      return true;
    } catch (e) {
      toast.error(`No se pudo guardar: ${(e as Error).message}`);
      return false;
    } finally {
      setSaving(false);
    }
  };

  const hasInvite = (steps || []).some((s) => s.kind === "invite");
  const hasEmail = (steps || []).some((s) => s.kind === "email");
  const hasWa = (steps || []).some((s) => s.kind === "whatsapp");
  const waAccount = waAccounts?.find((a) => a.id === campaign.whatsapp_account_id) || null;
  const mailbox = mailboxes?.find((b) => b.id === campaign.email_account_id) || null;
  // Cuántos contactos tienen correo (para el paso "Correo").
  useEffect(() => {
    if (!hasEmail) return;
    let alive = true;
    void (supabase as any).from("linkedin_leads").select("id", { count: "exact", head: true }).eq("campaign_id", campaign.id).not("email", "is", null)
      .then(({ count }: { count: number | null }) => { if (alive) setWithEmail(count || 0); });
    return () => { alive = false; };
  }, [hasEmail, campaign.id, stats.total, refreshKey]);
  const daysToInviteAll = account && hasInvite ? Math.ceil(stats.queued / Math.max(1, account.daily_invites)) : null;
  const launchProblems = useMemo(() => {
    const p: string[] = [];
    if (!account) p.push("Elige la cuenta de LinkedIn que la envía.");
    else if (account.status !== "ok") p.push("La cuenta de LinkedIn no está conectada: reconéctala.");
    if (problem) p.push(problem);
    if (hasEmail && !mailbox) p.push("La secuencia tiene un correo: elige el buzón desde el que se envía.");
    if (hasWa && !waAccount) p.push("La secuencia tiene un WhatsApp: elige el número desde el que se envía.");
    if (stats.total === 0) p.push("Añade contactos.");
    return p;
  }, [account, problem, stats.total, hasEmail, mailbox, hasWa, waAccount]);

  const launch = async () => {
    setBusy(true);
    try {
      if (dirty && !(await saveSteps())) return;
      await update({ status: "active", ...(campaign.launched_at ? {} : { launched_at: new Date().toISOString() }) });
      toast.success(campaign.launched_at ? "Campaña reanudada" : "Campaña lanzada", { description: "Empieza en el próximo hueco del horario de la cuenta." });
      setLaunchOpen(false);
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const pause = async () => {
    setBusy(true);
    try { await update({ status: "paused" }); toast.success("Campaña pausada: no se enviará nada hasta que la reanudes"); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const remove = async () => {
    const { error } = await (supabase as any).from("linkedin_campaigns").delete().eq("id", campaign.id);
    if (error) { toast.error(error.message); return; }
    toast.success("Campaña eliminada");
    onChanged();
    onBack();
  };
  const saveName = async () => {
    const n = name.trim();
    if (!n || n === campaign.name) { setName(campaign.name); return; }
    try { await update({ name: n.slice(0, 120) }); } catch (e) { toast.error((e as Error).message); setName(campaign.name); }
  };

  return (
    <div className="space-y-5 rounded-3xl border bg-card/80 p-4 shadow-sm backdrop-blur sm:p-6">
      {/* Cabecera de la campaña */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 flex-1 items-start gap-2">
          <Button variant="ghost" size="icon" className="mt-0.5 h-9 w-9 flex-shrink-0 text-primary hover:bg-primary/10 hover:text-primary" onClick={onBack} aria-label="Volver a campañas"><ArrowLeft className="h-5 w-5" /></Button>
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-3">
              <Input value={name} onChange={(e) => setName(e.target.value)} onBlur={saveName} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
                aria-label="Nombre de la campaña" style={{ width: `${Math.min(28, Math.max(6, name.length + 2))}ch` }}
                className="h-10 max-w-full border-transparent bg-transparent px-1 text-xl font-semibold tracking-tight shadow-none hover:border-border focus-visible:border-border md:text-2xl" />
              <span className={`inline-flex items-center rounded-lg border px-2.5 py-1 text-xs font-medium ${campaign.status === "draft" ? "border-border bg-background text-foreground/80" : `border-transparent ${st.cls}`}`}>{st.label}</span>
              {campaign.start_at && Date.parse(campaign.start_at) > Date.now() && (
                <button type="button" onClick={() => setTab("opciones")} className="inline-flex items-center gap-1 rounded-lg bg-violet-100 px-2.5 py-1 text-xs font-medium text-violet-700 hover:bg-violet-200 dark:bg-violet-500/15 dark:text-violet-300">
                  <CalendarClock className="h-3.5 w-3.5" /> Empieza el {new Date(campaign.start_at).toLocaleString("es-ES", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
                </button>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-3 pl-1 text-sm text-muted-foreground">
              <span>Desde</span>
              <Select value={campaign.account_id || ""} onValueChange={(v) => void update({ account_id: v }).catch((e) => toast.error((e as Error).message))} disabled={campaign.status === "active"}>
                <SelectTrigger className="h-10 w-auto min-w-[220px] gap-2 rounded-xl bg-background text-sm font-medium text-foreground">
                  {account
                    ? <div className="flex min-w-0 items-center gap-2"><AccountAvatar account={account} size={26} /><div className="truncate">{account.name || account.username || "Cuenta de LinkedIn"}</div></div>
                    : <SelectValue placeholder="Elige cuenta de LinkedIn" />}
                </SelectTrigger>
                <SelectContent>
                  {okAccounts.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      <span className="flex items-center gap-2"><AccountAvatar account={a} size={20} />{a.name || a.username || "Cuenta de LinkedIn"}</span>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {hasEmail && (
                <>
                  <span>Correo desde</span>
                  <MailboxSelect value={campaign.email_account_id} boxes={mailboxes} className={`w-auto min-w-[220px] ${!mailbox ? "border-amber-400/70" : ""}`}
                    onChange={(v) => void update({ email_account_id: v }).then(() => toast.success("Buzón del correo guardado")).catch((e) => toast.error((e as Error).message))} />
                </>
              )}
              {hasWa && (
                <>
                  <span>WhatsApp desde</span>
                  <WaAccountSelect value={campaign.whatsapp_account_id} accounts={waAccounts} className={`w-auto min-w-[220px] ${!waAccount ? "border-amber-400/70" : ""}`}
                    onChange={(v) => void update({ whatsapp_account_id: v }).then(() => toast.success("WhatsApp de la campaña guardado")).catch((e) => toast.error((e as Error).message))} />
                </>
              )}
            </div>
          </div>
        </div>
        <div className="flex w-full items-center gap-2 sm:w-auto">
          {campaign.status === "active" ? (
            <Button variant="outline" className="h-11 flex-1 gap-2 rounded-xl px-5 sm:flex-none" onClick={pause} disabled={busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Pause className="h-4 w-4" />} Pausar</Button>
          ) : (
            <Button className="h-11 flex-1 gap-2 rounded-xl px-6 text-[15px] shadow-lg shadow-primary/25 sm:flex-none" onClick={() => setLaunchOpen(true)} disabled={busy}>
              {campaign.launched_at ? <Play className="h-4 w-4" /> : <Rocket className="h-4 w-4" />}{campaign.launched_at ? "Reanudar" : "Lanzar campaña"}
            </Button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger asChild><Button variant="outline" size="icon" className="h-11 w-11 rounded-xl" aria-label="Más opciones"><MoreHorizontal className="h-5 w-5" /></Button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => setDeleteOpen(true)} className="text-destructive focus:text-destructive"><Trash2 className="mr-2 h-4 w-4" />Eliminar campaña</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Números */}
      <div className="grid grid-cols-2 gap-2.5 sm:gap-3 lg:grid-cols-5">
        <Kpi icon={Users} label="Contactos" value={stats.total.toLocaleString("es-ES")} sub={`${stats.queued.toLocaleString("es-ES")} en cola`} />
        <Kpi icon={Send} label="Invitaciones" value={stats.invites_sent.toLocaleString("es-ES")} sub={stats.not_accepted ? `${stats.not_accepted} retiradas sin aceptar` : undefined} />
        <Kpi icon={CircleCheck} label="Aceptación" value={pct(stats.accepted, stats.invited)} sub={`${stats.accepted.toLocaleString("es-ES")} aceptadas`} />
        {hasWa || stats.whatsapp_sent
          ? <Kpi icon={Mail} label="LinkedIn, correo y WhatsApp" value={(stats.messages_sent + stats.emails_sent + (stats.whatsapp_sent || 0)).toLocaleString("es-ES")} sub={`${stats.messages_sent.toLocaleString("es-ES")} LinkedIn · ${stats.emails_sent.toLocaleString("es-ES")} correos · ${(stats.whatsapp_sent || 0).toLocaleString("es-ES")} WhatsApp`} />
          : hasEmail || stats.emails_sent
          ? <Kpi icon={Mail} label="Mensajes y correos" value={(stats.messages_sent + stats.emails_sent).toLocaleString("es-ES")} sub={`${stats.messages_sent.toLocaleString("es-ES")} LinkedIn · ${stats.emails_sent.toLocaleString("es-ES")} correos`} />
          : <Kpi icon={MessageSquare} label="Mensajes" value={stats.messages_sent.toLocaleString("es-ES")} />}
        <Kpi icon={Reply} label="Respuestas" value={pct(stats.replied, Math.max(stats.accepted, stats.replied))} sub={`${stats.replied.toLocaleString("es-ES")} contactos`} />
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList className={TAB_LIST}>
          <TabsTrigger value="secuencia" className={TAB}><Layers className="h-4 w-4" /> Secuencia</TabsTrigger>
          <TabsTrigger value="contactos" className={TAB}>
            <Users className="h-4 w-4" /> Contactos
            <span className="rounded-md bg-muted px-1.5 py-0.5 text-xs font-semibold tabular-nums text-foreground/70">{stats.total.toLocaleString("es-ES")}</span>
          </TabsTrigger>
          <TabsTrigger value="actividad" className={TAB}><Activity className="h-4 w-4" /> Actividad</TabsTrigger>
          <TabsTrigger value="opciones" className={TAB}><Settings2 className="h-4 w-4" /> Opciones</TabsTrigger>
        </TabsList>

        <TabsContent value="secuencia" className="mt-4">
          {steps === null ? (
            <div className="flex justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
          ) : (
            <div className="max-w-4xl">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <p className="text-sm text-muted-foreground">{steps.length ? `${steps.length} paso${steps.length === 1 ? "" : "s"}` : "Añade el primer paso de la campaña."}</p>
                <SaveFlowButton channel="linkedin" steps={steps} defaultName={campaign.name} problem={problem} />
              </div>
              <SequenceEditor steps={steps} onChange={setSteps} locked={locked} />
              <div className={`sticky bottom-3 z-10 mt-5 flex flex-wrap items-center gap-3 rounded-xl border bg-card/95 p-3 shadow-lg backdrop-blur transition-opacity ${dirty || problem ? "opacity-100" : "pointer-events-none opacity-0"}`}>
                <p className={`min-w-0 flex-1 text-xs ${problem ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground"}`}>{problem || "Tienes cambios sin guardar."}</p>
                {dirty && <Button variant="ghost" size="sm" onClick={() => void loadSteps()}>Descartar</Button>}
                {dirty && <Button size="sm" className="gap-1.5" onClick={() => void saveSteps()} disabled={saving}>{saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />} Guardar secuencia</Button>}
              </div>
            </div>
          )}
        </TabsContent>

        <TabsContent value="contactos" className="mt-4">
          <LinkedInLeadsTable campaignId={campaign.id} steps={steps || []} live={campaign.status === "active"} onAdd={() => setImportOpen(true)} refreshKey={refreshKey} onChanged={onChanged} />
        </TabsContent>

        <TabsContent value="actividad" className="mt-4">
          <LinkedInActivity campaignId={campaign.id} refreshKey={refreshKey} />
        </TabsContent>

        <TabsContent value="opciones" className="mt-4">
          <CampaignOptions table="linkedin_campaigns" channel="linkedin" campaign={campaign} queued={stats.queued} onSaved={onChanged}
            onEditAccount={() => navigate("/linkedin?v=cuentas")}
            account={account ? { name: account.name || "la cuenta", dailyNew: account.daily_invites, dailyNewLabel: "invitaciones", startHour: account.send_start_hour, endHour: account.send_end_hour, days: account.send_days } : null} />
        </TabsContent>
      </Tabs>

      <LeadsImportDialog open={importOpen} onOpenChange={setImportOpen} campaignId={campaign.id} onAdded={() => { onChanged(); setRefreshKey((k) => k + 1); }} />

      <Dialog open={launchOpen} onOpenChange={setLaunchOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{campaign.launched_at ? "Reanudar campaña" : "Lanzar campaña"}</DialogTitle>
            <DialogDescription>Revisa que esté todo antes de que empiece a escribir en LinkedIn.</DialogDescription>
          </DialogHeader>
          {launchProblems.length ? (
            <ul className="space-y-2">
              {launchProblems.map((p) => <li key={p} className="rounded-lg border border-amber-300/60 bg-amber-50 px-3 py-2 text-sm text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">{p}</li>)}
            </ul>
          ) : (
            <ul className="space-y-2 text-sm">
              <li className="flex gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 flex-shrink-0 text-emerald-600" /> <span><b>{stats.queued.toLocaleString("es-ES")}</b> contactos en cola, desde <b>{account?.name || "tu cuenta"}</b>.</span></li>
              <li className="flex gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 flex-shrink-0 text-emerald-600" /> <span>{(steps || []).length} pasos. Si alguien contesta, deja de recibir mensajes.</span></li>
              {hasWa && (
                <li className="flex gap-2"><WhatsAppGlyph className="mt-0.5 h-4 w-4 flex-shrink-0 text-[#1DA851]" /> <span>El WhatsApp sale desde <b>{waAccount?.name || "tu número"}</b> solo a quien no haya respondido, con los topes anti-bloqueo de ese número. Quien no tenga móvil se lo salta.</span></li>
              )}
              {hasEmail && (
                <li className="flex gap-2"><Mail className="mt-0.5 h-4 w-4 flex-shrink-0 text-amber-600" /> <span>El correo sale desde <b>{mailbox?.email}</b> a quien no haya respondido{withEmail !== null ? <>: <b>{withEmail.toLocaleString("es-ES")}</b> de {stats.total.toLocaleString("es-ES")} contactos tienen correo{withEmail < stats.total ? " (a los demás se les salta ese paso)" : ""}</> : ""}.</span></li>
              )}
              <li className="flex gap-2"><CheckCircle2 className="mt-0.5 h-4 w-4 flex-shrink-0 text-emerald-600" /> <span>Como mucho {account?.daily_invites} invitaciones y {account?.daily_messages} mensajes al día, de {account?.send_start_hour}:00 a {account?.send_end_hour}:00.{daysToInviteAll ? ` Invitar a todos llevará unos ${daysToInviteAll} días de envío.` : ""}</span></li>
              {dirty && <li className="flex gap-2"><Save className="mt-0.5 h-4 w-4 flex-shrink-0 text-primary" /> <span>Se guardan antes tus cambios en la secuencia.</span></li>}
            </ul>
          )}
          <DialogFooter>
            <Button variant="ghost" onClick={() => setLaunchOpen(false)}>Cancelar</Button>
            <Button onClick={launch} disabled={busy || launchProblems.length > 0} className="gap-1.5">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Rocket className="h-4 w-4" />}{campaign.launched_at ? "Reanudar" : "Lanzar"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Eliminar «{campaign.name}»?</AlertDialogTitle>
            <AlertDialogDescription>Se borran la campaña, sus {stats.total.toLocaleString("es-ES")} contactos y su actividad. Lo ya enviado en LinkedIn no se deshace. No se puede recuperar.</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={() => void remove()} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">Eliminar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
