// LinkedIn (18-12-2026): «Nueva campaña de LinkedIn» en 5 pasos (diseño LinkedInCuenta, LinkedInLeads,
// LinkedInWorkflow, LinkedInLimites y LinkedInRevisar). Al pulsar «Siguiente» en «Cuenta» la campaña
// se crea como borrador (los leads necesitan una campaña donde entrar); a partir de ahí cada paso
// guarda lo suyo al avanzar. También sirve para editar una campaña ya lanzada (con el workflow
// bloqueado: solo textos y esperas).
import { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { followsPerDay, renderText, SAMPLE_LEAD, type FlowTemplate, type LiAccount, type LiCampaign, type LiStep } from "@/lib/linkedin";
import { saveFlow } from "@/lib/saved-flows";
import { AccountAvatar, AccountLimitsDialog } from "./LinkedInAccountCard";
import { LeadsSourcePanel } from "./LeadsImportDialog";
import { MailboxSelect, useMailboxes } from "./MailboxSelect";
import { WorkflowCanvas } from "./WorkflowCanvas";
import { launchProblems } from "./LinkedInCampaignView";
import { Avatar, BackBtn, Ico, IC, LiImg, nf, Stepper } from "./design";
import { flowDays, flowName } from "./workflow-graph";

const STEPS = ["Cuenta", "Leads", "Workflow", "Horario y límites", "Revisar"];
const DAYS = ["L", "M", "X", "J", "V", "S", "D"];
const stepsKey = (s: LiStep[]) => JSON.stringify(s.map(({ kind, delay_days, body, subject }) => [kind, delay_days, body, subject || ""]));
const toLocalInput = (iso: string | null | undefined) => {
  if (!iso) return "";
  const d = new Date(iso); const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
const nextMorning = () => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0); return d.toISOString(); };

type Limits = { inv: number; msgs: number; days: number[]; from: number; to: number };
const limitsOf = (a: LiAccount | null): Limits | null => (a ? { inv: a.daily_invites, msgs: a.daily_messages, days: [...(a.send_days || [])], from: a.send_start_hour, to: a.send_end_hour } : null);

function Switch({ on, onClick, label }: { on: boolean; onClick: () => void; label: string }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} className={`lkd-sw ${on ? "on" : "off"}`} onClick={onClick}><i /></button>;
}

/** «Vista previa · primer mensaje» de la derecha. */
function PreviewCard({ account, steps, leads, inv }: { account: LiAccount | null; steps: LiStep[]; leads: number | null; inv: number | null }) {
  const first = steps.find((s) => s.kind === "invite" || s.kind === "message") || steps.find((s) => s.kind === "email");
  const isInvite = first?.kind === "invite";
  const text = first ? renderText(first.body, SAMPLE_LEAD) : "";
  const who = account?.name || "Tu cuenta de LinkedIn";
  return (
    <div style={{ background: "var(--dk-b-ffffff)", border: "1px solid var(--dk-l-e6e6ef)", borderRadius: 22, overflow: "hidden" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "14px 16px", borderBottom: "1px solid var(--dk-l-ececf2)" }}>
        <LiImg size={20} radius={4} /><b style={{ fontSize: 15 }}>Vista previa</b><span style={{ marginLeft: "auto", fontSize: 13, color: "var(--dk-f-71717a)" }}>primer mensaje</span>
      </div>
      <div style={{ padding: 16, background: "var(--dk-b-f4f2ee)" }}>
        <div style={{ background: "var(--dk-b-ffffff)", borderRadius: 14, padding: 14, boxShadow: "0 1px 3px var(--dk-s-00000014)" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
            {account ? <AccountAvatar account={account} size={40} /> : <Avatar name="Tú" size={40} />}
            <span style={{ minWidth: 0 }}><b style={{ display: "block", fontSize: 14.5 }}>{who}</b><span style={{ fontSize: 12.5, color: "var(--dk-f-71717a)" }}>{!first ? "Sin mensajes todavía" : isInvite ? "Te ha enviado una invitación" : first.kind === "email" ? "Email" : "Mensaje"}</span></span>
          </div>
          <div style={{ fontSize: 14.5, lineHeight: 1.55, marginTop: 12, whiteSpace: "pre-line", color: "var(--dk-f-27272a)" }}>
            {!first ? <span style={{ color: "var(--dk-f-a1a1aa)" }}>Añade una invitación o un mensaje en el workflow.</span> : text || <span style={{ color: "var(--dk-f-a1a1aa)" }}>{isInvite ? "Invitación sin nota." : "Mensaje vacío."}</span>}
          </div>
          {isInvite && (
            <div style={{ display: "flex", gap: 8, marginTop: 14 }} aria-hidden>
              <span style={{ flex: 1, textAlign: "center", border: "1px solid var(--dk-l-a1a1aa)", borderRadius: 999, padding: 7, fontSize: 14, fontWeight: 700, color: "var(--dk-f-52525b)" }}>Ignorar</span>
              <span style={{ flex: 1, textAlign: "center", border: "1.5px solid var(--dk-l-0a66c2)", borderRadius: 999, padding: 7, fontSize: 14, fontWeight: 700, color: "var(--dk-f-0a66c2)" }}>Aceptar</span>
            </div>
          )}
        </div>
      </div>
      <div style={{ padding: "14px 16px", display: "flex", flexDirection: "column", gap: 8, fontSize: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}><span style={{ color: "var(--dk-f-71717a)" }}>Cuenta</span><b style={{ textAlign: "right" }}>{account?.name || "Sin elegir"}</b></div>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}><span style={{ color: "var(--dk-f-71717a)" }}>Leads</span><b>{leads === null ? "—" : `${nf(leads)} leads`}</b></div>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}><span style={{ color: "var(--dk-f-71717a)" }}>Workflow</span><b>{steps.length} {steps.length === 1 ? "paso" : "pasos"}</b></div>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}><span style={{ color: "var(--dk-f-71717a)" }}>Límite</span><b>{inv === null ? "—" : `${inv} invitaciones/día`}</b></div>
      </div>
    </div>
  );
}

export function LinkedInWizard({ campaign, template, accounts, step, onStep, onBack, backLabel, onCreated, onChanged, onLaunched, onConnect, onChangeTemplate, connecting, sample }: {
  /** La campaña (borrador o lanzada); null = nueva, aún sin guardar. */
  campaign: LiCampaign | null;
  /** Plantilla de partida (solo para una campaña nueva). */
  template: FlowTemplate | null;
  accounts: LiAccount[];
  step: number; onStep: (n: number) => void;
  onBack: () => void; backLabel: string;
  onCreated: (id: string) => void | Promise<void>;
  onChanged: () => void | Promise<void>;
  onLaunched: (id: string) => void;
  onConnect: () => void;
  onChangeTemplate?: () => void;
  connecting?: boolean;
  /** Solo para las vistas de diseño (/_diseno/vista/linkedin): datos de ejemplo en vez de leerlos. */
  sample?: { steps: LiStep[]; leads: number; faces: { name: string; pic: string | null }[] };
}) {
  const { user } = useAuth();
  const isNew = !campaign;
  const locked = !!campaign?.launched_at;
  const okAccounts = accounts.filter((a) => a.status === "ok");
  const mailboxes = useMailboxes();

  // ── Paso 1 ──
  const [name, setName] = useState(campaign?.name || (template && template.steps.length ? flowName(template.steps) : ""));
  const [accountId, setAccountId] = useState<string>(campaign ? campaign.account_id || "" : okAccounts[0]?.id || "");
  const [mailbox, setMailbox] = useState<string>(campaign?.email_account_id || "");
  useEffect(() => { if (!mailbox && mailboxes?.length) setMailbox(mailboxes[0].id); }, [mailboxes, mailbox]);
  const account = accounts.find((a) => a.id === accountId) || null;

  // ── Paso 3 ──
  const [steps, setSteps] = useState<LiStep[] | null>(sample ? sample.steps : campaign ? null : (template?.steps || []).map((s, i) => ({ ...s, step_order: i })));
  const [savedKey, setSavedKey] = useState("");
  const [withdraw, setWithdraw] = useState(campaign?.withdraw_after_days ?? 21);
  const campaignId = sample ? undefined : campaign?.id;
  const loadSteps = useCallback(async () => {
    if (!campaignId) return;
    const { data } = await (supabase as any).from("linkedin_steps").select("*").eq("campaign_id", campaignId).order("step_order");
    const list = (data || []) as LiStep[];
    setSteps(list); setSavedKey(stepsKey(list));
  }, [campaignId]);
  useEffect(() => { void loadSteps(); }, [loadSteps]);
  const stepsDirty = !!campaign && steps !== null && stepsKey(steps) !== savedKey;
  // Cerrar o recargar la pestaña con el workflow sin guardar: el navegador pregunta antes.
  const unsaved = !sample && step === 3 && !!campaign && (stepsDirty || withdraw !== campaign.withdraw_after_days);
  useEffect(() => {
    if (!unsaved) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ""; };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [unsaved]);
  const hasEmail = (steps || []).some((s) => s.kind === "email");
  const hasInvite = (steps || []).some((s) => s.kind === "invite");

  // ── Paso 2 ──
  const [leadCount, setLeadCount] = useState<number | null>(sample ? sample.leads : campaign ? null : 0);
  const [leadFaces, setLeadFaces] = useState<{ name: string; pic: string | null }[]>(sample?.faces || []);
  const [queued, setQueued] = useState(sample?.leads || 0);
  const [leadsKey, setLeadsKey] = useState(0);
  useEffect(() => {
    if (!campaignId) return;
    let alive = true;
    void Promise.all([
      (supabase as any).from("linkedin_leads").select("first_name, last_name, public_identifier, picture_url", { count: "exact" }).eq("campaign_id", campaignId).order("created_at").limit(5),
      (supabase as any).from("linkedin_leads").select("id", { count: "exact", head: true }).eq("campaign_id", campaignId).in("status", ["pending", "active"]),
    ]).then(([a, q]: { data: { first_name: string | null; last_name: string | null; public_identifier: string; picture_url: string | null }[] | null; count: number | null }[]) => {
      if (!alive) return;
      setLeadCount(a.count || 0); setQueued(q.count || 0);
      setLeadFaces((a.data || []).map((l) => ({ name: [l.first_name, l.last_name].filter(Boolean).join(" ") || l.public_identifier, pic: l.picture_url })));
    });
    return () => { alive = false; };
  }, [campaignId, leadsKey]);

  // ── Paso 4 ──
  const [lim, setLim] = useState<Limits | null>(() => limitsOf(account));
  useEffect(() => { setLim(limitsOf(account)); }, [account]);
  const limDirty = !!account && !!lim && JSON.stringify(lim) !== JSON.stringify(limitsOf(account));
  const [startAt, setStartAt] = useState<string | null>(campaign?.start_at ?? null);
  const [dailyNew, setDailyNew] = useState<number | null>(campaign?.daily_new_leads ?? null);
  const [limitsOpen, setLimitsOpen] = useState(false);

  const [busy, setBusy] = useState(false);
  const [saveFlowOpen, setSaveFlowOpen] = useState(false);
  const [flowNameInput, setFlowNameInput] = useState("");

  // Guarda lo del paso en el que estás (al avanzar, retroceder o saltar a otro paso).
  const saveCurrent = async (): Promise<boolean> => {
    if (!campaign) return true;
    try {
      if (step === 1) {
        const patch: Record<string, unknown> = {};
        const n = name.trim().slice(0, 120);
        if (!n) { toast.error("Ponle un nombre a la campaña."); return false; }
        if (n !== campaign.name) patch.name = n;
        if ((accountId || null) !== campaign.account_id && campaign.status !== "active") patch.account_id = accountId || null;
        if (hasEmail && mailbox && mailbox !== campaign.email_account_id) patch.email_account_id = mailbox;
        if (Object.keys(patch).length) {
          const { error } = await (supabase as any).from("linkedin_campaigns").update({ ...patch, updated_at: new Date().toISOString() }).eq("id", campaign.id);
          if (error) throw new Error(error.message);
          await onChanged();
        }
      }
      if (step === 3 && steps) {
        // Si el workflow ahora tiene emails y la campaña no tiene buzón guardado, se guarda el elegido
        // (el de por defecto): sin él, el motor no puede mandar ningún email (no_mailbox).
        if (steps.some((s) => s.kind === "email") && !campaign.email_account_id && mailbox) {
          const { error } = await (supabase as any).from("linkedin_campaigns").update({ email_account_id: mailbox, updated_at: new Date().toISOString() }).eq("id", campaign.id);
          if (error) throw new Error(error.message);
          await onChanged();
        }
        if (stepsDirty) {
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
        }
        if (withdraw !== campaign.withdraw_after_days) {
          const { error } = await (supabase as any).from("linkedin_campaigns").update({ withdraw_after_days: withdraw, updated_at: new Date().toISOString() }).eq("id", campaign.id);
          if (error) throw new Error(error.message);
        }
        if (stepsDirty || withdraw !== campaign.withdraw_after_days) { toast.success("Workflow guardado"); await onChanged(); }
      }
      if (step === 4) {
        if (account && lim && limDirty) {
          if (lim.to <= lim.from) { toast.error("La hora de fin tiene que ser posterior a la de inicio."); return false; }
          if (!lim.days.length) { toast.error("Elige al menos un día de envío."); return false; }
          const { error } = await (supabase as any).from("linkedin_accounts").update({ daily_invites: lim.inv, daily_messages: lim.msgs, send_days: lim.days, send_start_hour: lim.from, send_end_hour: lim.to, updated_at: new Date().toISOString() }).eq("id", account.id);
          if (error) throw new Error(/limits_chk/.test(error.message) ? "Revisa los topes: invitaciones de 1 a 50 y mensajes de 1 a 100." : error.message);
        }
        if (startAt !== (campaign.start_at ?? null) || dailyNew !== (campaign.daily_new_leads ?? null)) {
          if (startAt && Number.isNaN(Date.parse(startAt))) { toast.error("La fecha de inicio no es válida."); return false; }
          const { error } = await (supabase as any).from("linkedin_campaigns").update({ start_at: startAt, daily_new_leads: dailyNew, updated_at: new Date().toISOString() }).eq("id", campaign.id);
          if (error) throw new Error(error.message);
        }
        if (limDirty || startAt !== (campaign.start_at ?? null) || dailyNew !== (campaign.daily_new_leads ?? null)) { toast.success("Horario y límites guardados"); await onChanged(); }
      }
      return true;
    } catch (e) {
      toast.error(`No se pudo guardar: ${(e as Error).message}`);
      return false;
    }
  };

  const create = async () => {
    if (!user || busy) return;
    const n = name.trim();
    if (!n) { toast.error("Ponle un nombre a la campaña."); return; }
    setBusy(true);
    try {
      const flowSteps = steps || [];
      const withMail = flowSteps.some((s) => s.kind === "email") || !flowSteps.length;
      const { data, error } = await (supabase as any).from("linkedin_campaigns")
        .insert({ user_id: user.id, name: n.slice(0, 120), account_id: accountId || null, email_account_id: withMail && mailbox ? mailbox : null })
        .select("id").single();
      if (error) throw new Error(error.message);
      if (flowSteps.length) {
        const { error: e2 } = await (supabase as any).from("linkedin_steps").insert(flowSteps.map((s, i) => ({ campaign_id: data.id, step_order: i, kind: s.kind, delay_days: s.delay_days, body: s.body, subject: s.subject || "" })));
        if (e2) { await (supabase as any).from("linkedin_campaigns").delete().eq("id", data.id); throw new Error(e2.message); }
      }
      toast.success("Campaña guardada como borrador", { description: "Ahora añade los leads." });
      await onCreated(data.id);
    } catch (e) {
      toast.error(`No se pudo crear la campaña: ${(e as Error).message}`);
    } finally { setBusy(false); }
  };

  const go = async (n: number) => {
    if (n === step) return;
    if (sample) { onStep(n); return; }
    if (isNew) { if (n > 1) await create(); return; }
    setBusy(true);
    const ok = await saveCurrent();
    setBusy(false);
    if (ok) onStep(n);
  };
  const back = async () => {
    if (!isNew && !sample) { setBusy(true); const ok = await saveCurrent(); setBusy(false); if (!ok) return; }
    onBack();
  };

  const daysCount = lim ? lim.days.length : account?.send_days.length || 5;
  // Campaña ya creada: sólo cuenta el buzón GUARDADO (el elegido por defecto en pantalla no lo usa el motor).
  const mb = mailboxes?.find((b) => b.id === (campaign ? campaign.email_account_id : mailbox)) || null;
  const problems = useMemo(() => (campaign ? launchProblems({ account: campaign.account_id ? accounts.find((a) => a.id === campaign.account_id) || null : null, accounts, steps: steps || [], mailbox: mb, total: leadCount || 0 }) : []), [campaign, accounts, steps, mb, leadCount]);
  const followOnly = (steps || []).some((s) => s.kind === "follow") && !hasInvite;
  const perDay = Math.max(1, Math.min(dailyNew ?? Infinity, account ? (hasInvite ? (lim?.inv ?? account.daily_invites) : followOnly ? followsPerDay(account) : (lim?.msgs ?? account.daily_messages)) : 20));
  const estDays = Math.ceil((queued || leadCount || 0) / (perDay * Math.max(1, daysCount) / 7)) + flowDays(steps || []);

  const launch = async () => {
    if (!campaign || problems.length) return;
    if (sample) { onLaunched(campaign.id); return; }
    setBusy(true);
    try {
      const { error } = await (supabase as any).from("linkedin_campaigns").update({ status: "active", ...(campaign.launched_at ? {} : { launched_at: new Date().toISOString() }), updated_at: new Date().toISOString() }).eq("id", campaign.id);
      if (error) throw new Error(error.message);
      toast.success(campaign.launched_at ? "Campaña reanudada" : "Campaña lanzada");
      await onChanged();
      onLaunched(campaign.id);
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };

  const doSaveFlow = async () => {
    if (!user || !steps?.length || !flowNameInput.trim()) return;
    try { await saveFlow(user.id, "linkedin", flowNameInput, steps); toast.success("Plantilla guardada", { description: "Te saldrá en «Guardadas» al crear una campaña." }); setSaveFlowOpen(false); }
    catch (e) { toast.error(`No se pudo guardar: ${(e as Error).message}`); }
  };

  const title = isNew || !locked ? "Nueva campaña de LinkedIn" : "Editar campaña de LinkedIn";
  const leadsLabel = leadCount === null ? undefined : leadCount ? `${nf(leadCount)} leads` : "Tu lista";

  const nav = (
    <div style={{ display: "flex", gap: 10, marginTop: step === 3 ? 16 : 24, justifyContent: "flex-end", flexWrap: "wrap" }}>
      <button type="button" className="lkd-ghost" onClick={() => void (step === 1 ? back() : go(step - 1))} disabled={busy}>{step === 1 ? backLabel : "Atrás"}</button>
      {step < 5 ? (
        <button type="button" className="lkd-btn" onClick={() => void go(step + 1)} disabled={busy || (step === 1 && !name.trim())}>
          {busy && <Loader2 className="h-4 w-4 animate-spin" />}Siguiente<Ico d={IC.next} size={16} sw={2.4} />
        </button>
      ) : campaign?.status === "active" ? (
        <button type="button" className="lkd-btn" onClick={() => onLaunched(campaign.id)} disabled={busy}><Ico d={IC.check} size={16} sw={2.4} />Listo</button>
      ) : (
        <button type="button" className="lkd-btn" onClick={() => void launch()} disabled={busy || problems.length > 0}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Ico d={campaign?.launched_at ? IC.play : IC.rocket} size={16} sw={2.2} />}{campaign?.launched_at ? "Reanudar campaña" : "Lanzar campaña"}
        </button>
      )}
    </div>
  );

  return (
    <div className="lkd-view lkd-pad" style={{ padding: "24px 36px" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <BackBtn label={backLabel} onClick={() => void back()} />
        <h1 style={{ margin: 0, fontSize: 24, fontWeight: 700, letterSpacing: "-.02em" }}>{title}</h1>
      </div>
      <nav aria-label="Pasos" style={{ display: "flex", gap: 6, marginTop: 18, flexWrap: "wrap", alignItems: "center", borderBottom: "1px solid var(--dk-l-ececf2)", paddingBottom: 12 }}>
        {STEPS.map((t, i) => {
          const n = i + 1;
          const cls = n === step ? "lkd-step on" : n < step ? "lkd-step done" : "lkd-step";
          return (
            <span key={t} style={{ display: "contents" }}>
              <button type="button" className={cls} aria-current={n === step ? "step" : undefined} disabled={busy || (isNew && n > 2)} onClick={() => void go(n)}>
                <b>{n < step ? <Ico d={IC.check} size={13} sw={3} /> : n}</b>{t}
              </button>
              <span style={{ color: "var(--dk-f-d4d4dc)", margin: "0 4px" }} aria-hidden>›</span>
            </span>
          );
        })}
      </nav>

      {step === 3 ? (
        <>
          {steps === null ? (
            <div style={{ display: "flex", justifyContent: "center", padding: 60 }}><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
          ) : (
            <WorkflowCanvas steps={steps} onChange={setSteps} locked={locked} withdrawDays={withdraw} onWithdrawDays={setWithdraw}
              title={flowName(steps)} leadsSub={leadsLabel} onChangeTemplate={!locked && campaign ? async () => { if (await saveCurrent()) onChangeTemplate?.(); } : undefined}
              tools={steps.length > 0 && (
                <button type="button" className="lkd-wf-tb" onClick={() => { setFlowNameInput(campaign?.name || ""); setSaveFlowOpen(true); }}><Ico d={IC.bookmark} size={14} />Guardar como plantilla</button>
              )} />
          )}
          {!sample && campaign && (stepsDirty || withdraw !== campaign.withdraw_after_days) && (
            <div role="status" style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", margin: "12px 0 0", padding: "10px 14px", borderRadius: 12, background: "var(--dk-b-f5f6ff)", border: "1px solid var(--dk-l-dde0ff)", fontSize: 14 }}>
              <span style={{ fontWeight: 600, color: "var(--dk-f-1d33fd)" }}>Cambios sin guardar en el workflow</span>
              <span style={{ color: "var(--dk-f-52525b)" }}>Se guardan al pasar de paso o con este botón.</span>
              <button type="button" className="lkd-btn" style={{ marginLeft: "auto", padding: "7px 14px", fontSize: 14 }} disabled={busy}
                onClick={async () => { setBusy(true); await saveCurrent(); setBusy(false); }}>
                {busy && <Loader2 className="h-4 w-4 animate-spin" />}Guardar
              </button>
            </div>
          )}
          {steps && hasEmail && !mb && !mailbox && (
            <p style={{ margin: "10px 0 0", fontSize: 13.5, color: "var(--dk-f-b45309)" }}>El workflow tiene emails: elige el buzón desde el que salen en el paso «Cuenta».</p>
          )}
          {nav}
        </>
      ) : (
        <div style={{ display: "flex", gap: 26, marginTop: 22, flexWrap: "wrap", alignItems: "flex-start" }}>
          <div style={{ flex: "1 1 540px", minWidth: 0 }}>
            {step === 1 && (
              <>
                <label style={{ display: "block" }}>
                  <span style={{ display: "block", fontSize: 14, fontWeight: 600, marginBottom: 7 }}>Nombre de la campaña</span>
                  <input className="lkd-in" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="Directores de operaciones · logística" autoFocus={isNew}
                    onKeyDown={(e) => { if (e.key === "Enter") void go(2); }} />
                </label>
                <div style={{ fontSize: 16, fontWeight: 700, marginTop: 22 }}>¿Desde qué cuenta de LinkedIn?</div>
                <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 10 }} role="radiogroup" aria-label="Cuenta de LinkedIn">
                  {accounts.length === 0 && (
                    <div style={{ border: "1.5px dashed var(--dk-l-e4e4ef)", borderRadius: 16, padding: "14px 16px", fontSize: 14, color: "var(--dk-f-71717a)", background: "var(--dk-b-ffffff)" }}>
                      Sin cuenta por ahora: puedes preparar la campaña y elegir la cuenta antes de lanzarla.
                    </div>
                  )}
                  {accounts.map((a) => {
                    const off = a.status !== "ok" || (campaign?.status === "active" && a.id !== campaign.account_id);
                    return (
                      <button key={a.id} type="button" role="radio" aria-checked={accountId === a.id} disabled={off} className={`lkd-pick${accountId === a.id ? " on" : ""}`} onClick={() => setAccountId(a.id)}>
                        <AccountAvatar account={a} size={44} />
                        <span style={{ minWidth: 0 }}>
                          <b style={{ display: "block", fontSize: 15.5 }}>{a.name || "Cuenta de LinkedIn"}</b>
                          <span style={{ fontSize: 13.5, color: "var(--dk-f-71717a)" }}>
                            {a.status !== "ok" ? "Hay que reconectarla" : [a.is_premium === true ? "Premium" : a.is_premium === false ? "Cuenta gratuita" : "", a.username ? `linkedin.com/in/${a.username}` : "", `${a.daily_invites} invitaciones/día`].filter(Boolean).join(" · ")}
                          </span>
                        </span>
                        <span className="rd" />
                      </button>
                    );
                  })}
                  {campaign?.status === "active" && <span style={{ fontSize: 13, color: "var(--dk-f-71717a)" }}>Para cambiar la cuenta, pausa antes la campaña.</span>}
                  <button type="button" className="lkd-add" style={{ alignSelf: "flex-start" }} onClick={onConnect} disabled={connecting}>
                    {connecting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Ico d={IC.plus} />}{accounts.length ? "Conectar otra cuenta" : "Conectar LinkedIn"}
                  </button>
                </div>
                {(hasEmail || (isNew && !(steps || []).length)) && (
                  <>
                    <div style={{ fontSize: 16, fontWeight: 700, marginTop: 22 }}>¿Desde qué buzón salen los emails?</div>
                    <div style={{ fontSize: 14, color: "var(--dk-f-71717a)", marginTop: 4 }}>Con tu firma, solo a quien no haya respondido. A los leads sin email se les salta ese paso.</div>
                    <MailboxSelect value={mailbox} onChange={setMailbox} boxes={mailboxes} className="mt-2.5 h-12 w-full rounded-xl border-[#E4E4EF] dark:border-[#323C52] bg-white dark:bg-[#161B2A] text-[15px]" />
                  </>
                )}
              </>
            )}

            {step === 2 && campaign && (
              <>
                <div style={{ fontSize: 16, fontWeight: 700, marginBottom: 10 }}>¿A quién quieres contactar?</div>
                <LeadsSourcePanel campaignId={campaign.id} onAdded={() => { setLeadsKey((k) => k + 1); void onChanged(); }} />
                <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 16, background: "var(--dk-b-ffffff)", border: "1px solid var(--dk-l-e6e6ef)", borderRadius: 18, padding: "14px 16px", flexWrap: "wrap" }}>
                  {leadFaces.length > 0 && (
                    <span style={{ display: "flex" }}>{leadFaces.map((f, i) => <Avatar key={i} name={f.name} src={f.pic} size={32} style={{ border: "2px solid var(--dk-l-ffffff)", marginLeft: i ? -10 : 0 }} />)}</span>
                  )}
                  <span style={{ flex: 1, minWidth: 0 }}>
                    <b style={{ display: "block" }}>{leadCount === null ? "…" : leadCount ? `${nf(leadCount)} leads en la campaña` : "Aún no hay leads"}</b>
                    <span style={{ fontSize: 13.5, color: "var(--dk-f-71717a)" }}>Quitamos duplicados y a quien ya está en otra campaña tuya</span>
                  </span>
                  {!!leadCount && <span className="lkd-chip" style={{ background: "var(--dk-b-e7f6ee)", color: "var(--dk-f-0c7a4b)" }}>✓ Listo</span>}
                </div>
              </>
            )}

            {step === 4 && (
              <>
                <div style={{ fontSize: 16, fontWeight: 700 }}>Horario y límites</div>
                <div style={{ fontSize: 15, color: "var(--dk-f-71717a)", marginTop: 4 }}>Funny reparte las acciones para que parezca un uso humano.</div>
                {account && lim ? (
                  <>
                    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(240px, 100%), 1fr))", gap: 12, marginTop: 16 }}>
                      <div className="lkd-row" style={{ flexDirection: "column", alignItems: "flex-start", gap: 10 }}>
                        <span style={{ fontWeight: 600 }}>Invitaciones al día</span>
                        <Stepper value={lim.inv} min={1} max={50} step={lim.inv < 5 ? 1 : 5} label="invitaciones al día" onChange={(v) => setLim({ ...lim, inv: v })} />
                        <span style={{ fontSize: 13, color: lim.inv > 30 ? "var(--dk-f-dc2626)" : "var(--dk-f-0c7a4b)", fontWeight: 600 }}>{lim.inv > 30 ? "Por encima de 30 aumenta el riesgo de bloqueo" : "Límite seguro"}</span>
                      </div>
                      <div className="lkd-row" style={{ flexDirection: "column", alignItems: "flex-start", gap: 10 }}>
                        <span style={{ fontWeight: 600 }}>Mensajes al día</span>
                        <Stepper value={lim.msgs} min={1} max={100} step={lim.msgs < 10 ? 1 : 10} label="mensajes al día" onChange={(v) => setLim({ ...lim, msgs: v })} />
                        <span style={{ fontSize: 13, color: lim.msgs > 60 ? "var(--dk-f-dc2626)" : "var(--dk-f-0c7a4b)", fontWeight: 600 }}>{lim.msgs > 60 ? "Por encima de 60 aumenta el riesgo de bloqueo" : "Recomendado: hasta 60"}</span>
                      </div>
                    </div>
                    <div style={{ fontSize: 15, fontWeight: 600, marginTop: 18 }}>Días de envío</div>
                    <div style={{ display: "flex", gap: 8, marginTop: 10, flexWrap: "wrap" }}>
                      {DAYS.map((t, i) => {
                        const d = i + 1, on = lim.days.includes(d);
                        return <button key={t} type="button" aria-pressed={on} className={`lkd-day${on ? " on" : ""}`} onClick={() => setLim({ ...lim, days: on ? lim.days.filter((x) => x !== d) : [...lim.days, d].sort() })}>{t}</button>;
                      })}
                    </div>
                    <div style={{ display: "flex", gap: 12, marginTop: 16, flexWrap: "wrap" }}>
                      <div className="lkd-row" style={{ flex: "1 1 220px", flexWrap: "wrap" }}>
                        <Ico d={IC.clock} size={18} />
                        <span style={{ flex: 1, display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                          De <select aria-label="Hora de inicio" value={lim.from} onChange={(e) => setLim({ ...lim, from: Number(e.target.value) })} style={SEL}>{Array.from({ length: 24 }, (_, h) => <option key={h} value={h}>{h}:00</option>)}</select>
                          a <select aria-label="Hora de fin" value={lim.to} onChange={(e) => setLim({ ...lim, to: Number(e.target.value) })} style={SEL}>{Array.from({ length: 24 }, (_, h) => <option key={h + 1} value={h + 1}>{h + 1}:00</option>)}</select>
                        </span>
                        <span style={{ color: "var(--dk-f-71717a)", fontSize: 13.5 }}>{account.timezone}</span>
                      </div>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 10, fontSize: 13.5, color: "var(--dk-f-71717a)", flexWrap: "wrap" }}>
                      <span>Son los de la cuenta {account.name || ""}: valen para todas sus campañas.</span>
                      <button type="button" className="lkd-wf-tb" style={{ color: "var(--dk-f-1d33fd)", padding: "2px 4px" }} onClick={() => setLimitsOpen(true)}>Más topes (visitas, seguir, por semana)</button>
                    </div>
                    <AccountLimitsDialog account={account} open={limitsOpen} onOpenChange={setLimitsOpen} onSaved={() => void onChanged()} />
                  </>
                ) : (
                  <div style={{ marginTop: 16, border: "1.5px dashed var(--dk-l-e4e4ef)", borderRadius: 16, padding: "14px 16px", fontSize: 14, color: "var(--dk-f-71717a)", background: "var(--dk-b-ffffff)" }}>
                    Elige una cuenta en el paso «Cuenta» para ajustar su horario y sus límites.
                  </div>
                )}
                <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 12 }}>
                  <div className="lkd-row"><span style={{ flex: 1 }}>Parar la secuencia cuando el lead responda</span><span className="lkd-chip" style={{ background: "var(--dk-b-e7f6ee)", color: "var(--dk-f-0c7a4b)" }}>Siempre</span></div>
                  <div className="lkd-row" style={{ flexWrap: "wrap" }}>
                    <span style={{ flex: 1 }}>Programar el inicio</span>
                    <span style={{ fontSize: 14, color: "var(--dk-f-71717a)", width: 26, textAlign: "right" }}>{startAt ? "Sí" : "No"}</span>
                    <Switch on={!!startAt} label="Programar el inicio" onClick={() => setStartAt(startAt ? null : nextMorning())} />
                    {startAt && (
                      <span style={{ flexBasis: "100%", display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                        <input type="datetime-local" aria-label="Fecha y hora de inicio" value={toLocalInput(startAt)} onChange={(e) => setStartAt(e.target.value ? new Date(e.target.value).toISOString() : null)} style={{ ...SEL, padding: "8px 10px" }} />
                        <span style={{ fontSize: 13, color: Date.parse(startAt) <= Date.now() ? "var(--dk-f-b45309)" : "var(--dk-f-71717a)" }}>{Date.parse(startAt) <= Date.now() ? "Esa fecha ya ha pasado: empezará en cuanto la lances." : "No escribirá a nadie antes de esa fecha."}</span>
                      </span>
                    )}
                  </div>
                  <div className="lkd-row" style={{ flexWrap: "wrap" }}>
                    <span style={{ flex: 1 }}>Limitar los leads nuevos al día</span>
                    {dailyNew !== null && <Stepper value={dailyNew} min={1} max={200} label="leads nuevos al día" onChange={setDailyNew} />}
                    <span style={{ fontSize: 14, color: "var(--dk-f-71717a)", width: 26, textAlign: "right" }}>{dailyNew !== null ? "Sí" : "No"}</span>
                    <Switch on={dailyNew !== null} label="Limitar los leads nuevos al día" onClick={() => setDailyNew(dailyNew === null ? 10 : null)} />
                  </div>
                </div>
              </>
            )}

            {step === 5 && campaign && (
              <>
                <div style={{ fontSize: 16, fontWeight: 700 }}>Revisa y lanza</div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(220px, 100%), 1fr))", gap: 12, marginTop: 14 }}>
                  {[
                    { k: "Cuenta", v: account?.name || "Sin cuenta", s: 1 },
                    { k: "Leads", v: leadCount ? `${nf(leadCount)} leads` : "Sin leads", s: 2 },
                    { k: "Workflow", v: `${flowName(steps || [])} · ${(steps || []).length} ${(steps || []).length === 1 ? "paso" : "pasos"}`, s: 3 },
                    { k: "Límites", v: account ? `${lim?.inv ?? account.daily_invites} invitaciones/día · ${daysCount} días/semana` : "Según la cuenta", s: 4 },
                  ].map((r) => (
                    <button key={r.k} type="button" className="lkd-card" onClick={() => void go(r.s)} style={{ padding: 16 }}>
                      <span style={{ fontSize: 13, color: "var(--dk-f-71717a)", fontWeight: 600 }}>{r.k}</span>
                      <b style={{ fontSize: 17, marginTop: 4 }}>{r.v}</b>
                      <span style={{ fontSize: 13, color: "var(--dk-f-1d33fd)", fontWeight: 700, marginTop: 8 }}>Editar</span>
                    </button>
                  ))}
                </div>
                {problems.length ? (
                  <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 14 }}>
                    {problems.map((p) => (
                      <div key={p} style={{ display: "flex", gap: 10, background: "var(--dk-b-fff4e5)", borderRadius: 16, padding: "12px 16px", fontSize: 14.5, color: "var(--dk-f-92400e)" }}><Ico d={IC.alert} size={18} style={{ flex: "none" }} /><span>{p}</span></div>
                    ))}
                  </div>
                ) : (
                  <div style={{ display: "flex", gap: 10, background: "var(--dk-b-e7f6ee)", borderRadius: 16, padding: "14px 16px", marginTop: 14, fontSize: 14.5, color: "var(--dk-f-0b5d35)" }}>
                    <Ico d={IC.check} size={18} sw={2.6} style={{ flex: "none" }} />
                    <span>Todo listo. Estimamos <b>{nf(estDays)} {estDays === 1 ? "día" : "días"}</b> para completar la secuencia con tus límites actuales.</span>
                  </div>
                )}
              </>
            )}
            {nav}
          </div>

          <div style={{ flex: "1 1 340px", minWidth: 0 }}>
            <PreviewCard account={account} steps={steps || []} leads={leadCount} inv={account ? (lim?.inv ?? account.daily_invites) : null} />
          </div>
        </div>
      )}

      <Dialog open={saveFlowOpen} onOpenChange={setSaveFlowOpen}>
        <DialogContent className="lkd-page max-w-md rounded-[22px] border-[#E6E6EF] dark:border-[#323C52] p-6">
          <DialogTitle style={{ fontSize: 20, fontWeight: 700 }}>Guardar como plantilla</DialogTitle>
          <DialogDescription style={{ fontSize: 14, color: "var(--dk-f-71717a)" }}>Se guardan los {(steps || []).length} pasos con sus textos y esperas. Te saldrá en «Guardadas» al crear una campaña.</DialogDescription>
          <input className="lkd-in" value={flowNameInput} onChange={(e) => setFlowNameInput(e.target.value)} maxLength={80} autoFocus placeholder="Nombre de la plantilla" aria-label="Nombre de la plantilla" onKeyDown={(e) => { if (e.key === "Enter") void doSaveFlow(); }} />
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
            <button type="button" className="lkd-ghost" onClick={() => setSaveFlowOpen(false)}>Cancelar</button>
            <button type="button" className="lkd-btn" onClick={() => void doSaveFlow()} disabled={!flowNameInput.trim()}><Ico d={IC.bookmark} size={15} />Guardar</button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

const SEL = { border: "1px solid #E4E4EF", borderRadius: 10, padding: "6px 8px", font: "inherit", fontSize: 15, background: "#FFFFFF", color: "#18181B" } as const;
