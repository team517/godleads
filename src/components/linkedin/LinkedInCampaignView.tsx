// LinkedIn (18-12-2026): la campaña lanzada (diseño LinkedInDetalle): números, embudo, leads y actividad.
// Para cambiar el workflow, la cuenta o los límites, «Editar» abre el asistente en el paso que toca.
import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { sequenceProblem, followsPerDay, type LiAccount, type LiCampaign, type LiStep } from "@/lib/linkedin";
import { LinkedInLeadsTable } from "./LinkedInLeadsTable";
import { LinkedInActivity } from "./LinkedInActivity";
import { LeadsImportDialog } from "./LeadsImportDialog";
import { useMailboxes, type Mailbox } from "./MailboxSelect";
import { BackBtn, Chip, Ico, IC, nf, pct1, type ChipTone } from "./design";
import type { LiStats } from "./stats";

export { emptyStats, pct, type LiStats } from "./stats";

export const STATUS_CHIP: Record<LiCampaign["status"], { t: string; tone: ChipTone }> = {
  active: { t: "● Activa", tone: "green" },
  paused: { t: "● En pausa", tone: "amber" },
  completed: { t: "● Completada", tone: "blue" },
  draft: { t: "● Borrador", tone: "gray" },
};

/** Lo que falta para poder lanzar (o reanudar) una campaña. */
export function launchProblems({ account, accounts, steps, mailbox, total }: { account: LiAccount | null; accounts: LiAccount[]; steps: LiStep[]; mailbox: Mailbox | null; total: number }): string[] {
  const p: string[] = [];
  if (!account) p.push(accounts.some((a) => a.status === "ok") ? "Elige la cuenta de LinkedIn que la envía (paso «Cuenta»)." : "Conecta tu cuenta de LinkedIn y elígela en el paso «Cuenta».");
  else if (account.status !== "ok") p.push("La cuenta de LinkedIn no está conectada: reconéctala.");
  const problem = sequenceProblem(steps);
  if (problem) p.push(problem);
  if (steps.some((s) => s.kind === "email") && !mailbox) p.push("El workflow tiene emails: elige el buzón desde el que salen (paso «Cuenta»).");
  if (total === 0) p.push("Añade leads (paso «Leads»).");
  return p;
}

function Metric({ color, label, value, sub }: { color: string; label: string; value: string; sub?: string }) {
  return (
    <div className="lkd-metric">
      <div className="k"><i style={{ background: color }} />{label}</div>
      <div className="v">{value}</div>
      {sub && <div style={{ fontSize: 13, color: "var(--dk-f-71717a)" }}>{sub}</div>}
    </div>
  );
}

function Bar({ label, value, max, color }: { label: string; value: number; max: number; color: string }) {
  const w = max > 0 ? Math.max(value > 0 ? 2 : 0, Math.round((value / max) * 100)) : 0;
  return (
    <div>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 14 }}><span>{label}</span><b>{nf(value)}</b></div>
      <div style={{ height: 10, borderRadius: 99, background: "var(--dk-b-f1f1f5)", marginTop: 6, overflow: "hidden" }}><div style={{ height: "100%", width: `${w}%`, borderRadius: 99, background: color, transition: "width .4s" }} /></div>
    </div>
  );
}

export function LinkedInCampaignView({ campaign, accounts, stats, onBack, onChanged, onEdit, justLaunched = false, sample }: {
  campaign: LiCampaign; accounts: LiAccount[]; stats: LiStats; onBack: () => void; onChanged: () => void;
  /** Abre el asistente en un paso (1 cuenta · 2 leads · 3 workflow · 4 límites · 5 revisar). */
  onEdit: (step: number) => void;
  justLaunched?: boolean;
  /** Solo para las vistas de diseño: pasos y contadores de ejemplo en vez de leerlos. */
  sample?: { steps: LiStep[]; visits: number; invToday: number };
}) {
  const [steps, setSteps] = useState<LiStep[] | null>(sample?.steps ?? null);
  const [importOpen, setImportOpen] = useState(false);
  const [resumeOpen, setResumeOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState(campaign.name);
  const [refreshKey, setRefreshKey] = useState(0);
  const [visits, setVisits] = useState<number | null>(sample?.visits ?? null);
  const [invToday, setInvToday] = useState<number | null>(sample?.invToday ?? null);
  const account = accounts.find((a) => a.id === campaign.account_id) || null;
  const mailboxes = useMailboxes();
  const mailbox = mailboxes?.find((b) => b.id === campaign.email_account_id) || null;

  const loadSteps = useCallback(async () => {
    if (sample) return;
    const { data } = await (supabase as any).from("linkedin_steps").select("*").eq("campaign_id", campaign.id).order("step_order");
    setSteps((data || []) as LiStep[]);
  }, [campaign.id, sample]);
  useEffect(() => { void loadSteps(); }, [loadSteps]);
  useEffect(() => { setName(campaign.name); }, [campaign.name]);

  // Visitas (en total) e invitaciones de hoy de esta campaña.
  useEffect(() => {
    if (sample) return;
    let alive = true;
    const midnight = new Date(); midnight.setHours(0, 0, 0, 0);
    const base = () => (supabase as any).from("linkedin_activity").select("id", { count: "exact", head: true }).eq("campaign_id", campaign.id).eq("ok", true);
    void Promise.all([base().eq("kind", "visit"), base().eq("kind", "invite").gte("created_at", midnight.toISOString())])
      .then(([v, i]: { count: number | null }[]) => { if (alive) { setVisits(v.count || 0); setInvToday(i.count || 0); } })
      .catch(() => undefined);
    return () => { alive = false; };
  }, [campaign.id, refreshKey, sample]);

  // Mientras está activa, los números y la tabla se refrescan solos cada minuto.
  useEffect(() => {
    if (campaign.status !== "active") return;
    const t = setInterval(() => { if (!document.hidden) { onChanged(); setRefreshKey((k) => k + 1); } }, 60_000);
    return () => clearInterval(t);
  }, [campaign.status, onChanged]);

  const list = useMemo(() => steps || [], [steps]);
  const hasInvite = list.some((s) => s.kind === "invite");
  const hasEmail = list.some((s) => s.kind === "email");
  const hasVisit = list.some((s) => s.kind === "visit");
  const followOnly = list.some((s) => s.kind === "follow") && !hasInvite;
  const problems = useMemo(() => launchProblems({ account, accounts, steps: list, mailbox, total: stats.total }), [account, accounts, list, mailbox, stats.total]);

  const update = async (patch: Partial<LiCampaign>) => {
    const { error } = await (supabase as any).from("linkedin_campaigns").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", campaign.id);
    if (error) throw new Error(error.message);
    onChanged();
  };
  const resume = async () => {
    setBusy(true);
    try { await update({ status: "active" }); toast.success("Campaña reanudada", { description: "Sigue en el próximo hueco del horario de la cuenta." }); setResumeOpen(false); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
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

  const st = STATUS_CHIP[campaign.status];
  const funnelMax = Math.max(stats.total, visits || 0, stats.invites_sent, stats.accepted, stats.replied, 1);
  const repliedBase = Math.max(stats.accepted, stats.replied);

  return (
    <div className="lkd-view lkd-pad" style={{ padding: "24px 36px" }}>
      {justLaunched && (
        <div style={{ display: "flex", alignItems: "center", gap: 10, background: "var(--dk-b-e7f6ee)", color: "var(--dk-f-0b5d35)", borderRadius: 14, padding: "12px 16px", marginBottom: 16, fontSize: 15, fontWeight: 600 }} role="status">
          <Ico d={IC.rocket} size={18} sw={2.2} />
          {campaign.start_at && Date.parse(campaign.start_at) > Date.now()
            ? `¡Campaña lanzada! Empieza el ${new Date(campaign.start_at).toLocaleString("es-ES", { day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}, dentro de tu horario.`
            : "¡Campaña lanzada! Las primeras acciones empiezan hoy dentro de tu horario."}
        </div>
      )}
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <BackBtn label="LinkedIn" onClick={onBack} />
        <span style={{ minWidth: 0 }}>
          <input value={name} onChange={(e) => setName(e.target.value)} onBlur={() => void saveName()} onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
            aria-label="Nombre de la campaña" style={{ display: "block", fontSize: 21, fontWeight: 700, border: "1px solid transparent", borderRadius: 8, padding: "0 4px", margin: "0 -5px", background: "transparent", color: "var(--dk-f-18181b)", outline: "none", width: `${Math.min(40, Math.max(8, name.length + 1))}ch`, maxWidth: "100%" }}
            onFocus={(e) => { e.currentTarget.style.borderColor = "var(--dk-l-e4e4ef)"; }} onBlurCapture={(e) => { e.currentTarget.style.borderColor = "transparent"; }} />
          <span style={{ fontSize: 14, color: "var(--dk-f-71717a)" }}>Desde {account?.name || "ninguna cuenta"} · {list.length} {list.length === 1 ? "paso" : "pasos"}</span>
        </span>
        <Chip tone={st.tone}>{st.t}</Chip>
        {campaign.start_at && Date.parse(campaign.start_at) > Date.now() && (
          <Chip tone="violet">Empieza el {new Date(campaign.start_at).toLocaleString("es-ES", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</Chip>
        )}
        <span style={{ marginLeft: "auto", display: "flex", gap: 8 }}>
          {campaign.status === "active" && <button type="button" className="lkd-ghost" onClick={() => void pause()} disabled={busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Ico d={IC.pause} size={15} sw={2.4} />}Pausar</button>}
          {campaign.status === "paused" && <button type="button" className="lkd-ghost" onClick={() => setResumeOpen(true)} disabled={busy}><Ico d={IC.play} size={15} />Reanudar</button>}
          <button type="button" className="lkd-ghost" onClick={() => onEdit(3)}><Ico d={IC.gear} />Editar</button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild><button type="button" className="lkd-ghost" aria-label="Más opciones" style={{ padding: "10px 11px" }}><Ico d={IC.dots} size={18} sw={3} /></button></DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onClick={() => onEdit(1)}>Cambiar cuenta o buzón</DropdownMenuItem>
              <DropdownMenuItem onClick={() => onEdit(4)}>Horario y límites</DropdownMenuItem>
              <DropdownMenuItem onClick={() => setDeleteOpen(true)} className="text-destructive focus:text-destructive">Eliminar campaña</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </span>
      </div>

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(170px, 100%), 1fr))", gap: 12, marginTop: 20 }}>
        <Metric color="#0A66C2" label="Perfiles visitados" value={visits === null ? "…" : nf(visits)} sub={`de ${nf(stats.total)} leads`} />
        {followOnly
          ? <Metric color="#1D33FD" label="Perfiles seguidos" value={nf(stats.follows_sent || 0)} sub={account ? `${followsPerDay(account)} al día, repartidos` : undefined} />
          : <Metric color="#1D33FD" label="Invitaciones" value={nf(stats.invites_sent)} sub={invToday === null ? undefined : `${nf(invToday)} hoy`} />}
        <Metric color="#16A34A" label="Aceptación" value={hasInvite ? pct1(stats.accepted, stats.invited) : "—"} sub={`${nf(stats.accepted)} aceptadas`} />
        <Metric color="#6A1BFD" label="Respuestas" value={nf(stats.replied)} sub={repliedBase ? `${Math.round((stats.replied / repliedBase) * 100)}% de aceptadas` : "aún sin respuestas"} />
        <Metric color="#D001FB" label="Mensajes" value={nf(stats.messages_sent + stats.emails_sent)} sub={hasEmail || stats.emails_sent ? `${nf(stats.messages_sent)} LinkedIn · ${nf(stats.emails_sent)} emails` : "por LinkedIn"} />
      </div>

      <div style={{ display: "flex", gap: 18, marginTop: 14, flexWrap: "wrap", alignItems: "flex-start" }}>
        <div style={{ flex: "1 1 380px", minWidth: 0, display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={{ background: "var(--dk-b-ffffff)", border: "1px solid var(--dk-l-e6e6ef)", borderRadius: 20, padding: 20 }}>
            <b style={{ fontSize: 18 }}>Embudo de la campaña</b>
            <div style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 16 }}>
              {(hasVisit || (visits || 0) > 0) && <Bar label="Perfiles visitados" value={visits || 0} max={funnelMax} color="#0A66C2" />}
              {followOnly
                ? <Bar label="Perfiles seguidos" value={stats.follows_sent || 0} max={funnelMax} color="#1D33FD" />
                : <Bar label="Invitaciones enviadas" value={stats.invites_sent} max={funnelMax} color="#1D33FD" />}
              {hasInvite && <Bar label="Aceptadas" value={stats.accepted} max={funnelMax} color="#16A34A" />}
              <Bar label="Respuestas" value={stats.replied} max={funnelMax} color="#6A1BFD" />
              {(hasEmail || stats.emails_sent > 0) && <Bar label="Emails enviados" value={stats.emails_sent} max={funnelMax} color="#D001FB" />}
            </div>
          </div>
          <div style={{ background: "var(--dk-b-ffffff)", border: "1px solid var(--dk-l-e6e6ef)", borderRadius: 20, overflow: "hidden" }}>
            <div style={{ display: "flex", alignItems: "center", padding: "16px 18px", borderBottom: "1px solid var(--dk-l-ececf2)" }}><b style={{ fontSize: 18 }}>Actividad</b><span style={{ marginLeft: "auto", fontSize: 13.5, color: "var(--dk-f-71717a)" }}>{campaign.status === "active" ? "Se actualiza sola" : ""}</span></div>
            <LinkedInActivity campaignId={campaign.id} refreshKey={refreshKey} />
          </div>
        </div>
        <div style={{ flex: "1 1 480px", minWidth: 0 }}>
          <LinkedInLeadsTable campaignId={campaign.id} steps={list} live={campaign.status === "active"} onAdd={() => setImportOpen(true)} refreshKey={refreshKey} onChanged={onChanged} />
        </div>
      </div>

      <LeadsImportDialog open={importOpen} onOpenChange={setImportOpen} campaignId={campaign.id} onAdded={() => { onChanged(); setRefreshKey((k) => k + 1); }} />

      <Dialog open={resumeOpen} onOpenChange={setResumeOpen}>
        <DialogContent className="lkd-page max-w-md rounded-[22px] border-[#E6E6EF] dark:border-[#323C52] p-6">
          <DialogTitle style={{ fontSize: 20, fontWeight: 700 }}>Reanudar campaña</DialogTitle>
          <DialogDescription style={{ fontSize: 14, color: "var(--dk-f-71717a)" }}>Revisa que esté todo antes de que vuelva a escribir en LinkedIn.</DialogDescription>
          {problems.length ? (
            <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 8 }}>
              {problems.map((p) => <li key={p} style={{ background: "var(--dk-b-fff4e5)", color: "var(--dk-f-92400e)", borderRadius: 12, padding: "10px 12px", fontSize: 14 }}>{p}</li>)}
            </ul>
          ) : (
            <div style={{ display: "flex", gap: 10, background: "var(--dk-b-e7f6ee)", borderRadius: 16, padding: "14px 16px", fontSize: 14.5, color: "var(--dk-f-0b5d35)" }}>
              <Ico d={IC.check} size={18} sw={2.6} style={{ flex: "none" }} /><span>Todo listo: {nf(stats.queued)} leads en cola, desde {account?.name || "tu cuenta"}.</span>
            </div>
          )}
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
            <button type="button" className="lkd-ghost" onClick={() => setResumeOpen(false)}>Cancelar</button>
            {problems.length > 0
              ? <button type="button" className="lkd-btn" onClick={() => { setResumeOpen(false); onEdit(5); }}>Revisar campaña</button>
              : <button type="button" className="lkd-btn" onClick={() => void resume()} disabled={busy}>{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Ico d={IC.play} size={15} />}Reanudar</button>}
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Eliminar «{campaign.name}»?</AlertDialogTitle>
            <AlertDialogDescription>Se borran la campaña, sus {nf(stats.total)} leads y su actividad. Lo ya enviado en LinkedIn no se deshace. No se puede recuperar.</AlertDialogDescription>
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
