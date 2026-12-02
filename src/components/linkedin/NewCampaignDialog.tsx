import { useEffect, useMemo, useState } from "react";
import { Bookmark, Loader2, Mail, Rocket, Tag, Target, UserRound } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { FLOW_TEMPLATES, type FlowTemplate, type LiAccount } from "@/lib/linkedin";
import { listSavedFlows, removeSavedFlow, SAVED_PREFIX, SCRATCH_ID, savedToTemplate, type SavedFlow } from "@/lib/saved-flows";

const CHANNEL = "linkedin" as const;
const BUILTIN = FLOW_TEMPLATES;
const DEFAULT_FLOW = FLOW_TEMPLATES[0].id;
/** Desde cero: la campaña nace vacía y los pasos (LinkedIn, correo o WhatsApp) se añaden dentro. */
const SCRATCH: FlowTemplate = {
  id: SCRATCH_ID, name: "Desde cero", badge: "A tu medida",
  description: "Crea la campaña vacía y añade dentro los pasos que quieras: LinkedIn, correo o WhatsApp.",
  steps: [],
};
import { AccountAvatar } from "./LinkedInAccountCard";
import { FlowTemplatePicker } from "./FlowTemplatePicker";
import { MailboxSelect, type Mailbox } from "./MailboxSelect";
import { useWaAccounts, WaAccountSelect } from "@/components/whatsapp/WaAccountSelect";
import { WhatsAppLogo } from "@/components/whatsapp/WhatsAppLogo";
import { LinkedInLogo } from "./LinkedInLogo";
import { MailMark, SparkMark } from "./BrandMarks";

/** Ilustración de la cabecera: LinkedIn, correo y el destello de Funnyleads sobre una órbita. */
function HeroArt() {
  return (
    <div className="pointer-events-none absolute right-10 top-4 hidden h-[230px] w-[380px] select-none lg:block xl:right-16" aria-hidden>
      <div className="absolute left-1/2 top-1/2 h-40 w-72 -translate-x-1/2 -translate-y-1/2 rounded-full bg-violet-400/25 blur-3xl" />
      <div className="absolute left-1/2 top-[54%] h-[120px] w-[370px] -translate-x-1/2 -translate-y-1/2 -rotate-[10deg] rounded-[50%] border-2 border-white/80 bg-gradient-to-b from-white/40 to-violet-200/30 shadow-[0_10px_40px_-10px_rgba(139,92,246,0.45)] dark:border-white/15 dark:from-white/5 dark:to-violet-500/10" />
      <div className="absolute left-[118px] top-[10px] -rotate-[8deg] rounded-[24px] shadow-[0_18px_30px_-10px_rgba(2,116,179,0.55)]">
        <LinkedInLogo size={88} className="rounded-[24px]" />
        <span className="absolute inset-0 rounded-[24px] bg-gradient-to-br from-white/35 via-transparent to-transparent" />
      </div>
      <div className="absolute right-[42px] top-[30px] flex h-[84px] w-[84px] rotate-[12deg] items-center justify-center rounded-[24px] bg-white shadow-[0_18px_30px_-12px_rgba(76,29,149,0.4)] ring-1 ring-white">
        <MailMark size={52} />
      </div>
      <div className="absolute left-[104px] top-[86px] flex h-[118px] w-[118px] items-center justify-center rounded-[30px] border border-white/90 bg-gradient-to-br from-white/95 to-violet-100/90 shadow-[0_24px_44px_-14px_rgba(109,40,217,0.55)] backdrop-blur dark:from-white/90 dark:to-violet-200/80">
        <SparkMark size={62} />
      </div>
    </div>
  );
}

export function NewCampaignDialog({ open, onOpenChange, accounts, mailboxes, onCreated }: {
  open: boolean; onOpenChange: (o: boolean) => void; accounts: LiAccount[]; mailboxes: Mailbox[] | null; onCreated: (id: string) => void | Promise<void>;
}) {
  const { user } = useAuth();
  const [name, setName] = useState("");
  const [account, setAccount] = useState("");
  const [flowId, setFlowId] = useState(FLOW_TEMPLATES[0].id);
  const [mailbox, setMailbox] = useState("");
  const waAccounts = useWaAccounts();
  const [waAccount, setWaAccount] = useState("");
  const [creating, setCreating] = useState(false);
  // Flujos guardados por el usuario (02-12-2026) y "Desde cero" (la campaña se crea y los pasos se añaden dentro).
  const [saved, setSaved] = useState<SavedFlow[] | null>(null);
  useEffect(() => { if (open) listSavedFlows(CHANNEL).then(setSaved).catch(() => setSaved([])); }, [open]);
  const removeSaved = async (tid: string) => {
    const id = tid.slice(SAVED_PREFIX.length);
    const f = saved?.find((x) => x.id === id);
    if (!f || !window.confirm(`¿Borrar el flujo guardado «${f.name}»?`)) return;
    try { await removeSavedFlow(id); setSaved((l) => (l || []).filter((x) => x.id !== id)); if (flowId === tid) setFlowId(DEFAULT_FLOW); toast.success("Flujo borrado"); }
    catch (e) { toast.error((e as Error).message); }
  };
  const allFlows = useMemo<FlowTemplate[]>(() => [...(saved || []).map(savedToTemplate), ...BUILTIN, SCRATCH], [saved]);
  const flow = allFlows.find((f) => f.id === flowId) || allFlows.find((f) => f.id === DEFAULT_FLOW)!;
  const isScratch = flow.id === SCRATCH_ID;
  const hasEmail = flow.steps.some((s) => s.kind === "email");
  const hasWa = flow.steps.some((s) => s.kind === "whatsapp");
  const acc = accounts.find((a) => a.id === account) || null;

  // Al abrir: primera cuenta y primer flujo; el buzón se recuerda entre aperturas.
  useEffect(() => {
    if (!open) return;
    setAccount((a) => (accounts.some((x) => x.id === a) ? a : accounts[0]?.id || ""));
    setFlowId(FLOW_TEMPLATES[0].id);
  }, [open, accounts]);
  useEffect(() => { if (mailboxes?.length) setMailbox((m) => (mailboxes.some((b) => b.id === m) ? m : mailboxes[0].id)); }, [mailboxes]);
  useEffect(() => { if (waAccounts?.length) setWaAccount((m) => (waAccounts.some((b) => b.id === m) ? m : waAccounts[0].id)); }, [waAccounts]);

  const create = async () => {
    if (!user || !name.trim() || creating) return;
    setCreating(true);
    try {
      const { data, error } = await (supabase as any).from("linkedin_campaigns")
        .insert({ user_id: user.id, name: name.trim().slice(0, 120), account_id: account || null, email_account_id: (hasEmail || isScratch) && mailbox ? mailbox : null, whatsapp_account_id: (hasWa || isScratch) && waAccount ? waAccount : null })
        .select("id").single();
      if (error) throw new Error(error.message);
      const { error: e2 } = !flow.steps.length ? { error: null } : await (supabase as any).from("linkedin_steps").insert(flow.steps.map((s, i) => ({
        campaign_id: data.id, step_order: i, kind: s.kind, delay_days: s.delay_days, body: s.body, subject: s.subject || "",
      })));
      if (e2) {
        await (supabase as any).from("linkedin_campaigns").delete().eq("id", data.id);
        throw new Error(e2.message);
      }
      onOpenChange(false);
      setName("");
      toast.success(isScratch ? "Campaña creada" : `Campaña creada con el flujo «${flow.name}»`, { description: isScratch ? "Añade los pasos en la secuencia y, si te gusta, pulsa «Guardar flujo»." : "Adapta los textos a tu mensaje y añade contactos." });
      await onCreated(data.id);
    } catch (e) {
      toast.error(`No se pudo crear la campaña: ${(e as Error).message}`);
    } finally {
      setCreating(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-h-[94vh] max-w-[1120px] gap-0 overflow-y-auto overflow-x-hidden rounded-[28px] border-white/80 bg-gradient-to-br from-[#f6f2ff] via-white to-[#efe8ff] p-0 shadow-[0_30px_80px_-20px_rgba(76,29,149,0.45)] dark:border-border dark:from-violet-950/50 dark:via-background dark:to-background sm:rounded-[28px] [&>button:last-child]:right-5 [&>button:last-child]:top-5 [&>button:last-child]:z-20 [&>button:last-child]:rounded-full [&>button:last-child]:p-1.5 [&>button:last-child]:opacity-80 [&>button:last-child>svg]:h-6 [&>button:last-child>svg]:w-6 sm:[&>button:last-child]:right-8 sm:[&>button:last-child]:top-8">
        <div className="relative px-5 pb-6 pt-6 sm:px-10 sm:pb-8 sm:pt-8">
          <HeroArt />

          <div className="relative flex items-center gap-2">
            <SparkMark size={30} />
            <span className="text-xl font-bold tracking-tight text-[#16122e] dark:text-foreground">Funnyleads</span>
          </div>

          <div className="relative mt-7 max-w-[520px]">
            <DialogTitle className="text-[28px] font-bold leading-tight tracking-tight text-[#16122e] dark:text-foreground sm:text-[40px]">Crear nueva campaña</DialogTitle>
            <DialogDescription className="mt-2 text-base leading-relaxed text-slate-600 dark:text-muted-foreground sm:text-lg">
              Elige un flujo ya preparado. Los textos y las esperas se pueden personalizar después.
            </DialogDescription>
          </div>

          <div className="relative mt-8 grid gap-5 md:grid-cols-2 md:gap-8">
            <div className="space-y-2">
              <label htmlFor="li-new-name" className="flex items-center gap-2 text-[15px] font-semibold text-[#16122e] dark:text-foreground"><Tag className="h-[18px] w-[18px]" /> Nombre de la campaña</label>
              <Input id="li-new-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} autoFocus
                placeholder="Directores de operaciones · logística" onKeyDown={(e) => { if (e.key === "Enter") void create(); }}
                className="h-12 rounded-xl border-violet-300 bg-white px-4 text-base shadow-sm placeholder:text-slate-500 focus-visible:border-violet-500 focus-visible:ring-4 focus-visible:ring-violet-300/40 focus-visible:ring-offset-0 dark:border-border dark:bg-background md:text-base" />
            </div>
            <div className="space-y-2">
              <span className="flex items-center gap-2 text-[15px] font-semibold text-[#16122e] dark:text-foreground"><UserRound className="h-[18px] w-[18px]" /> Cuenta principal</span>
              <Select value={account} onValueChange={setAccount}>
                <SelectTrigger aria-label="Cuenta de LinkedIn" className="h-12 rounded-xl border-slate-200 bg-white px-3 text-base shadow-sm focus:ring-4 focus:ring-violet-300/40 focus:ring-offset-0 dark:border-border dark:bg-background">
                  {acc
                    ? <div className="flex min-w-0 items-center gap-3"><AccountAvatar account={acc} size={32} /><div className="truncate font-medium text-[#16122e] dark:text-foreground">{acc.name || acc.username || "Cuenta de LinkedIn"}</div></div>
                    : <SelectValue placeholder="Elige la cuenta de LinkedIn" />}
                </SelectTrigger>
                <SelectContent>
                  {accounts.map((a) => (
                    <SelectItem key={a.id} value={a.id}><span className="flex items-center gap-2"><AccountAvatar account={a} size={22} />{a.name || a.username || "Cuenta de LinkedIn"}</span></SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          {saved && saved.length > 0 && (
            <>
              <h3 className="relative mt-8 flex items-center gap-2.5 text-xl font-bold tracking-tight text-[#16122e] dark:text-foreground sm:text-[22px]">
                <Bookmark className="h-6 w-6 text-violet-600" /> Tus flujos guardados
              </h3>
              <div className="relative mt-4">
                <FlowTemplatePicker value={flowId} onChange={setFlowId} templates={saved.map(savedToTemplate)} wide={[]} onRemove={(id) => void removeSaved(id)} />
              </div>
            </>
          )}

          <h3 className="relative mt-8 flex items-center gap-2.5 text-xl font-bold tracking-tight text-[#16122e] dark:text-foreground sm:text-[22px]">
            <Target className="h-6 w-6 text-violet-600" /> Elige un flujo de campaña
          </h3>
          <div className="relative mt-4">
            <FlowTemplatePicker value={flowId} onChange={setFlowId} templates={[...BUILTIN, SCRATCH]} wide={["omnicanal", SCRATCH_ID]} />
          </div>

          {hasEmail && (
            <div className="relative mt-5 flex flex-col gap-3 rounded-2xl border-2 border-violet-100/90 bg-white/75 p-4 dark:border-border dark:bg-card/70 sm:flex-row sm:items-center sm:p-5">
              <span className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl bg-white shadow-sm ring-1 ring-slate-200/70"><MailMark size={26} /></span>
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-[#16122e] dark:text-foreground">Buzón para los correos</p>
                <p className="text-[13px] leading-snug text-slate-600 dark:text-muted-foreground">Salen desde aquí, con tu firma, solo a quien no haya respondido. A los contactos sin correo se les salta ese paso.</p>
              </div>
              <MailboxSelect value={mailbox} onChange={setMailbox} boxes={mailboxes} className="h-12 w-full bg-white sm:w-[300px]" />
            </div>
          )}
          {hasWa && (
            <div className="relative mt-3 flex flex-col gap-3 rounded-2xl border-2 border-violet-100/90 bg-white/75 p-4 dark:border-border dark:bg-card/70 sm:flex-row sm:items-center sm:p-5">
              <span className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl bg-green-50 dark:bg-green-500/10"><WhatsAppLogo size={28} className="rounded-md" /></span>
              <div className="min-w-0 flex-1">
                <p className="font-semibold text-[#16122e] dark:text-foreground">WhatsApp para el último paso</p>
                <p className="text-[13px] leading-snug text-slate-600 dark:text-muted-foreground">Solo a quien no haya respondido ni por LinkedIn ni al correo, con los límites anti-bloqueo de tu número. Sin móvil, se salta.</p>
              </div>
              <WaAccountSelect value={waAccount} onChange={setWaAccount} accounts={waAccounts} className="h-12 w-full bg-white sm:w-[300px]" />
            </div>
          )}

          <div className="relative mt-8 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <Button variant="outline" onClick={() => onOpenChange(false)}
              className="h-12 rounded-xl border-slate-300 bg-white px-9 text-base font-semibold text-violet-700 hover:bg-violet-50 hover:text-violet-800 dark:bg-transparent">Cancelar</Button>
            <Button onClick={() => void create()} disabled={creating || !name.trim() || !account}
              className="h-12 gap-2.5 rounded-xl bg-gradient-to-r from-violet-600 to-purple-600 px-9 text-base font-semibold text-white shadow-lg shadow-violet-500/35 hover:from-violet-700 hover:to-purple-700">
              {creating ? <Loader2 className="h-5 w-5 animate-spin" /> : <Rocket className="h-5 w-5" />} Crear campaña
            </Button>
          </div>
          {hasWa && waAccounts !== null && !waAccounts.length && (
            <p className="relative mt-3 flex items-center justify-end gap-1.5 text-xs text-amber-700 dark:text-amber-400"><WhatsAppLogo size={14} className="rounded" /> No tienes WhatsApp conectado: conéctalo en el apartado WhatsApp y elígelo en la campaña.</p>
          )}
          {hasEmail && mailboxes !== null && !mailboxes.length && (
            <p className="relative mt-3 flex items-center justify-end gap-1.5 text-xs text-amber-700 dark:text-amber-400"><Mail className="h-3.5 w-3.5" /> No tienes buzones conectados: el correo no saldrá hasta que conectes uno y lo elijas en la campaña.</p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
