import { FunnyMini, SecuenciaFunny, TextoFunny, TintaFunny } from "@/components/funny-escribe/FunnyEscribe";
import { lazy, Suspense, useState, useEffect, useRef, useReducer } from "react";
import { createPortal } from "react-dom";
import { contarColumnas, corregirVariablesEnTexto, type EstadisticaColumna } from "@/lib/variable-resolver";
import { textToHtmlBody, htmlToPlainText } from "@/lib/mime-headers";
import { replaceVariables } from "@/lib/personalize";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useConfirm } from "@/hooks/useConfirm";
import {
  addVariantTo, disableA, disableAll, disableSlot, enableAll, enableSlot, hasLiveVariants,
  promotableSlot, readState, removeA, removeSlot, versionsOf, writeSlot, type VariantState,
} from "@/lib/step-variants";
import { hayReparto, leerRemitentes, repartoDe, type Remitentes } from "@/lib/version-senders";
import { QuienEnvia, QuienEnviaDialog, gruposDeCuentas, type CuentaCampana, type VersionReparto } from "./VersionSenders";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { toast } from "sonner";
import { Copy, MessageCircle, MoreHorizontal, Users, Plus, Trash2, GitBranch, Monitor, Smartphone, Zap, Eye, SendHorizonal, Loader2, Bold, Italic, Underline, List, ListOrdered, Braces, PowerOff, Save, FileText, Link2, Sparkles, WandSparkles, ShieldCheck, Tag, Maximize2, Paperclip, Type, Image as ImageIcon, CalendarDays } from "lucide-react";
import "./campaigns-design.css";

const PanelFunny = lazy(() => import("@/components/funny-ia/PanelFunny").then((m) => ({ default: m.PanelFunny })));

interface Props {
  campaignId: string;
  campaignName?: string;
  /** Funny ha cambiado la campaña: que la página la vuelva a leer. */
  onCampaignChanged?: () => void;
  /** Vista previa controlada desde la barra de la campaña. */
  preview?: boolean;
  onPreviewChange?: (v: boolean) => void;
  /** Órdenes del menú ⋮ de la campaña (cada una con su número para repetirla). */
  command?: { type: "undo" | "redo" | "fix" | "generate" | "test" | "save"; n: number } | null;
  /** Se llama al ejecutar un mando: el padre lo borra para que no se repita al volver a esta pestaña. */
  onCommandHandled?: () => void;
}
interface Variant { subject: string; body: string; tag_filter?: string | null; senders?: Remitentes | null }

/* La corrección de {{variables}} vive en src/lib/variable-resolver.ts (probada aparte). */

// Variable replacement — the SAME function the engine and send-email use, so the preview
// shows exactly what the lead receives (fallbacks included, never a raw {{placeholder}}).
const renderVariables = (text: string, fields: Record<string, string>) => replaceVariables(text || "", fields);

/** Variables que rellena el motor con el BUZÓN que envía cada correo (no salen del CSV de leads). */
const SENDER_VARS = [
  { label: "Nombre de quien envía", tag: "{{SenderFirstName}}" },
  { label: "Apellido de quien envía", tag: "{{SenderLastName}}" },
  { label: "Email de quien envía", tag: "{{SenderEmail}}" },
];

/** The copy preview renders the author's own HTML, which carries ITS OWN colours
 *  (dark text, grey signatures, branded links) written for a white email client.
 *  So the preview is always a sheet of white paper with dark text — in BOTH
 *  themes — otherwise the message is invisible in dark mode. Deliberately has no
 *  `dark:` variants; `[color-scheme:light]` also keeps form controls light. */
/* ── Ayudas del editor con el diseño de Funnyleads (18-12-2026) ── */
const escHtml = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
/** El texto con cada {{variable}} marcada: se pinta DETRÁS del campo (mismo tipo de letra y
 *  medidas), así la variable se ve resaltada sin cambiar lo que se escribe. */
const highlightVars = (t: string) => escHtml(t).replace(/\{\{[^{}\n]{1,60}\}\}/g, (m) => `<mark>${m}</mark>`);
/** Palabras que suelen mandar un correo frío a spam (es/en). */
const SPAM_WORDS = ["gratis", "gratuito", "100%", "garantizado", "sin compromiso", "oferta exclusiva", "urgente", "dinero fácil", "gana dinero", "promoción", "descuento", "haz clic", "click aquí", "clic aquí", "compra ya", "free", "guarantee", "act now", "limited time", "winner", "cash", "$$$", "€€€"];
function bodyMeta(body: string): { words: number; read: string; spam: string[] } {
  const plain = (/<\/?[a-z][^>]*>/i.test(body) ? body.replace(/<[^>]+>/g, " ") : body).replace(/\{\{[^}]*\}\}/g, "x");
  const words = plain.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
  const secs = Math.max(words ? 5 : 0, Math.round((words / 230) * 60));
  const read = secs < 60 ? `${secs} s` : `${Math.floor(secs / 60)} min${secs % 60 ? ` ${secs % 60} s` : ""}`;
  const low = ` ${plain.toLowerCase()} `;
  const spam = SPAM_WORDS.filter((w) => (/^[\p{L} ]+$/u.test(w) ? new RegExp(`[^\\p{L}]${w}[^\\p{L}]`, "u").test(low) : low.includes(w)));
  return { words, read, spam };
}

const PAPER =
  "rounded-lg border border-zinc-200 dark:border-[#323C52] bg-white dark:bg-[#161B2A] text-zinc-900 dark:text-[#EFF1F5] shadow-sm [color-scheme:light] [&_a]:text-blue-700 [&_a]:underline";

/* ── Piezas de la secuencia ───────────────────────────────────────────────────────────
   Diseño del propietario (30-09-2026): número del paso a la izquierda, una tarjeta por correo
   (asunto + cuerpo, con sus botones de IA), "Esperar n días" entre correos, las versiones A/B
   con su interruptor a la derecha y una barra de herramientas flotante abajo. Los estilos
   viven en campaigns-design.css (.fc-*), con el diseño de Funnyleads del 18-12-2026. */

function SeqTool({ Icon, label, onClick, disabled, spin, badge, danger }: {
  Icon: typeof Bold; label: string; onClick: () => void; disabled?: boolean; spin?: boolean; badge?: number; danger?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      title={label}
      aria-label={label}
      className={`relative text-[#131938] transition-colors disabled:pointer-events-none disabled:opacity-40 dark:text-foreground ${
        danger ? "hover:text-destructive" : "hover:text-primary"
      }`}
    >
      <Icon className={`h-[18px] w-[18px] ${spin ? "animate-spin" : ""}`} />
      {badge ? <span className="absolute -right-2 -top-1.5 grid h-3.5 min-w-[14px] place-items-center rounded-full bg-primary px-1 text-[9px] font-bold text-primary-foreground">{badge}</span> : null}
    </button>
  );
}

export default function CampaignSequences({ campaignId, campaignName, onCampaignChanged, preview, onPreviewChange, command, onCommandHandled }: Props) {
  const { user } = useAuth();
  const confirm = useConfirm();
  const [steps, setSteps] = useState<any[]>([]);
  const [selectedStepId, setSelectedStepId] = useState<string | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [expandOpen, setExpandOpen] = useState(false);
  const [correcting, setCorrecting] = useState(false);
  const [dynamicVars, setDynamicVars] = useState<{ label: string; tag: string }[]>([]);
  // Cuántos leads de ESTA campaña tienen algo en cada columna: el corrector elige la que más tiene.
  const [fieldStats, setFieldStats] = useState<EstadisticaColumna[]>([]);
  const [activeVariantIndex, setActiveVariantIndex] = useState(0);
  // Test email state
  const [showTestEmail, setShowTestEmail] = useState(false);
  const [testTo, setTestTo] = useState("");
  const [testSending, setTestSending] = useState(false);
  const [emailAccounts, setEmailAccounts] = useState<any[]>([]);
  const [testAccountId, setTestAccountId] = useState<string>("");
  const [campaignLeadEmails, setCampaignLeadEmails] = useState<string[]>([]);
  const [testLead, setTestLead] = useState<{ email: string; custom_fields: Record<string, string> } | null>(null);
  // Inbox-placement (spam) test state
  const [placTestId, setPlacTestId] = useState<string | null>(null);
  const [placRunning, setPlacRunning] = useState(false);
  const [placChecking, setPlacChecking] = useState(false);
  const [placResults, setPlacResults] = useState<any[] | null>(null);
  const [placPct, setPlacPct] = useState<number | null>(null);
  // Templates state
  const [showSaveTemplate, setShowSaveTemplate] = useState(false);
  const [showLoadTemplate, setShowLoadTemplate] = useState(false);
  const [templateName, setTemplateName] = useState("");
  const [templates, setTemplates] = useState<any[]>([]);
  const [savingTemplate, setSavingTemplate] = useState(false);
  // AI generation state
  const [showAiGenerate, setShowAiGenerate] = useState(false);
  const [aiContext, setAiContext] = useState("");
  const [aiSelectedVars, setAiSelectedVars] = useState<string[]>([]);
  const [aiNumSteps, setAiNumSteps] = useState("3");
  const [aiGenerating, setAiGenerating] = useState(false);
  const [autoBolding, setAutoBolding] = useState(false);
  const [generatingSubject, setGeneratingSubject] = useState(false);
  const [dragStepId, setDragStepId] = useState<string | null>(null);
  const [dragOverStepId, setDragOverStepId] = useState<string | null>(null);
  const [previewMobile, setPreviewMobile] = useState(false);
  // Cuentas de esta campaña: las añadidas a mano y las de sus etiquetas (como las elige el motor).
  const [campaignAccountIds, setCampaignAccountIds] = useState<string[]>([]);
  const [campaignTags, setCampaignTags] = useState<string[]>([]);
  const [releer, setReleer] = useState(0); // Funny ha podido conectar otras cuentas
  const [conFunny, setConFunny] = useState(false);
  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const ids: string[] = [];
        for (let off = 0; ; off += 1000) {
          const { data } = await supabase.from("campaign_accounts").select("account_id").eq("campaign_id", campaignId).order("account_id").range(off, off + 999);
          ids.push(...((data || []) as any[]).map((r) => r.account_id).filter(Boolean));
          if (!data || data.length < 1000) break;
        }
        const { data: camp } = await supabase.from("campaigns").select("account_tags").eq("id", campaignId).maybeSingle();
        if (alive) { setCampaignAccountIds(ids); setCampaignTags(((camp as any)?.account_tags || []) as string[]); }
      } catch { /* sin «desde»: el editor funciona igual */ }
    })();
    return () => { alive = false; };
  }, [campaignId, releer]);
  // El resaltado del asunto se desplaza con el texto cuando no cabe.
  const subjectHlRef = useRef<HTMLSpanElement | null>(null);
  const syncSubjectScroll = (el: HTMLInputElement) => { if (subjectHlRef.current) subjectHlRef.current.style.transform = `translateX(${-el.scrollLeft}px)`; };

  const load = async () => {
    // Primero se guarda lo que estuviera pendiente: si no, releer pisaria lo recien escrito.
    await flushSaves();
    const { data } = await supabase.from("campaign_steps").select("*").eq("campaign_id", campaignId).order("step_order");
    setSteps(data || []);
    if (data?.length && !selectedStepId) setSelectedStepId(data[0].id);
  };

  useEffect(() => { load(); loadVariables(); loadAccounts(); loadLeadEmails(); }, [campaignId]);

  // ── UNDO / REDO ─────────────────────────────────────────────────────────────────────────
  // The editor auto-saves every change straight to the DB, so an accidental delete is instantly
  // persisted. We keep an in-session history of full step snapshots; the back/forward arrows
  // RECONCILE the DB back to a previous snapshot (re-insert deleted steps with their original id,
  // update changed ones, drop added ones) and reload. Resets when you switch campaigns.
  const histStack = useRef<any[][]>([]);
  const histIdx = useRef(-1);
  const histApplying = useRef(false);
  const histPending = useRef<string | null>(null);
  const histTimer = useRef<any>(null);
  const [, bumpHist] = useReducer((x: number) => x + 1, 0);
  useEffect(() => { histStack.current = []; histIdx.current = -1; histPending.current = null; bumpHist(); }, [campaignId]);
  const commitSnap = () => {
    if (histTimer.current) { clearTimeout(histTimer.current); histTimer.current = null; }
    const snap = histPending.current; histPending.current = null;
    if (snap == null) return;
    const cur = histStack.current[histIdx.current];
    if (cur && JSON.stringify(cur) === snap) return; // no real change
    histStack.current = histStack.current.slice(0, histIdx.current + 1);
    histStack.current.push(JSON.parse(snap));
    if (histStack.current.length > 50) histStack.current.shift();
    histIdx.current = histStack.current.length - 1;
    bumpHist();
  };
  useEffect(() => {
    if (histApplying.current) { histApplying.current = false; return; }
    // Debounce so a burst of keystrokes becomes ONE history entry (not one per letter).
    histPending.current = JSON.stringify(steps);
    if (histTimer.current) clearTimeout(histTimer.current);
    histTimer.current = setTimeout(commitSnap, 600);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [steps]);
  const reconcileDb = async (target: any[]) => {
    const { data: cur } = await supabase.from("campaign_steps").select("id").eq("campaign_id", campaignId);
    const targetIds = new Set(target.map((s) => s.id));
    const toDelete = ((cur || []) as any[]).map((s) => s.id).filter((id) => !targetIds.has(id));
    if (toDelete.length) await supabase.from("campaign_steps").delete().in("id", toDelete);
    for (const s of target) {
      await supabase.from("campaign_steps").upsert({ id: s.id, campaign_id: campaignId, step_order: s.step_order, subject: s.subject ?? "", body: s.body ?? "", delay_days: s.delay_days ?? 0, variants: (s.variants ?? []) as any, variants_off: (s.variants_off ?? []) as any, attachments: (s.attachments ?? []) as any, senders: (s.senders ?? null) as any }, { onConflict: "id" });
    }
  };
  const canUndo = histIdx.current > 0;
  const canRedo = histIdx.current < histStack.current.length - 1;
  const undo = async () => {
    commitSnap(); // flush any pending (debounced) edit into history first
    if (histIdx.current <= 0) return;
    const target = histStack.current[histIdx.current - 1];
    histApplying.current = true;
    await reconcileDb(target);
    histIdx.current -= 1; bumpHist();
    await load();
    toast.success("Cambio deshecho");
  };
  const redo = async () => {
    commitSnap();
    if (histIdx.current >= histStack.current.length - 1) return;
    const target = histStack.current[histIdx.current + 1];
    histApplying.current = true;
    await reconcileDb(target);
    histIdx.current += 1; bumpHist();
    await load();
    toast.success("Cambio rehecho");
  };

  const loadVariables = async () => {
    // Get leads assigned to this campaign and extract all custom_field keys
    const { data: campaignLeads } = await supabase
      .from("campaign_leads")
      .select("lead_id, leads(email, custom_fields)")
      .eq("campaign_id", campaignId);

    const filas = (campaignLeads || []).map((cl: any) => (cl.leads?.custom_fields && typeof cl.leads.custom_fields === "object") ? cl.leads.custom_fields : null);
    const stats = contarColumnas(filas);
    const conEmail = (campaignLeads || []).filter((cl: any) => cl.leads?.email).length;
    setFieldStats([{ key: "email", llenos: conEmail }, ...stats.filter((x) => x.key !== "email")]);

    // En el desplegable de variables salen primero las columnas con más datos; las vacías, al final.
    const keySet = new Set<string>(["email", ...stats.map((x) => x.key)]);
    setDynamicVars(
      Array.from(keySet).map(k => ({ label: k, tag: `{{${k}}}` }))
    );
  };

  const loadAccounts = async () => {
    if (!user) return;
    // De mil en mil: hay equipos con más de 1.000 cuentas y la consulta se corta ahí.
    const data: any[] = [];
    for (let off = 0; ; off += 1000) {
      const { data: page } = await supabase.from("email_accounts").select("id, email, first_name, last_name, tags").eq("user_id", user.id).eq("status", "connected").order("email").range(off, off + 999);
      data.push(...(page || []));
      if (!page || page.length < 1000) break;
    }
    setEmailAccounts(data);
    if (data.length) setTestAccountId(data[0].id);
  };

  const loadLeadEmails = async () => {
    const { data } = await supabase
      .from("campaign_leads")
      .select("leads(email, custom_fields)")
      .eq("campaign_id", campaignId)
      .limit(25);
    const leads = (data || []).map((cl: any) => cl.leads).filter((l: any) => l?.email);
    setCampaignLeadEmails([...new Set(leads.map((l: any) => l.email))] as string[]);
    // Keep the richest lead (most NON-EMPTY fields) for the test-email preview.
    const filledCount = (cf: any) => Object.values(cf || {}).filter((v) => v != null && String(v).trim() !== "").length;
    const richest = [...leads].sort((a: any, b: any) => filledCount(b?.custom_fields) - filledCount(a?.custom_fields))[0];
    if (richest) setTestLead({ email: richest.email, custom_fields: (richest.custom_fields || {}) as Record<string, string> });
  };

  const sendTestEmail = async () => {
    if (!testTo || !testAccountId || !selectedStep) return;
    setTestSending(true);
    try {
      // Pull a handful of REAL leads and pick the richest one (most custom fields)
      // so the variables actually resolve to real data — a test with an empty lead
      // would just show {{variables}}, which is exactly what we're fixing.
      const { data: sampleLeads } = await supabase
        .from("campaign_leads")
        .select("leads(email, custom_fields)")
        .eq("campaign_id", campaignId)
        .limit(25);
      const candidates = (sampleLeads || [])
        .map((r: any) => r.leads)
        .filter((l: any) => l && l.email);
      const filledCount = (cf: any) => Object.values(cf || {}).filter((v) => v != null && String(v).trim() !== "").length;
      const richest = candidates.sort((a: any, b: any) => filledCount(b?.custom_fields) - filledCount(a?.custom_fields))[0];

      // Sender fields come from the sending account (SenderFirstName, etc.).
      const { data: sendAcc } = await supabase
        .from("email_accounts")
        .select("email, first_name, last_name")
        .eq("id", testAccountId)
        .maybeSingle();

      // Build the field set EXACTLY like process-campaign-queue does.
      const customFields = (richest?.custom_fields && typeof richest.custom_fields === "object"
        ? richest.custom_fields : {}) as Record<string, string>;
      const sampleFields: Record<string, string> = {
        ...customFields,
        Email: richest?.email || testTo,
        email: richest?.email || testTo,
      };
      if (sendAcc?.first_name) sampleFields["SenderFirstName"] = sendAcc.first_name;
      if (sendAcc?.last_name) sampleFields["SenderLastName"] = sendAcc.last_name;
      if (sendAcc?.email) sampleFields["SenderEmail"] = sendAcc.email;

      // Render on the client with the SAME logic as production, so the test is a
      // faithful copy of the real email (no reliance on any weaker replacer).
      const renderedSubject = renderVariables(getCurrentSubject(), sampleFields);
      const renderedBody = renderVariables(getCurrentBody(), sampleFields);

      // Mirror the campaign's unsubscribe setting so the test shows the baja link too.
      let includeUnsub = false;
      try {
        const { data: camp } = await (supabase as any).from("campaigns")
          .select("include_unsubscribe, unsubscribe_all, unsubscribe_account_ids, unsubscribe_account_tags")
          .eq("id", campaignId).single();
        if (camp?.include_unsubscribe) {
          if (camp.unsubscribe_all ?? true) {
            includeUnsub = true;
          } else if ((camp.unsubscribe_account_ids || []).includes(testAccountId)) {
            includeUnsub = true;
          } else if ((camp.unsubscribe_account_tags || []).length) {
            const { data: acc } = await supabase.from("email_accounts").select("tags").eq("id", testAccountId).single();
            includeUnsub = ((acc?.tags as string[]) || []).some((t) => (camp.unsubscribe_account_tags || []).includes(t));
          }
        }
      } catch { /* default false */ }

      // Carry THIS step's attachments so the test email is a faithful copy of the real send.
      const testAttachments = await resolveAttachmentsForSend();

      const { data, error } = await supabase.functions.invoke("send-email", {
        body: {
          account_id: testAccountId,
          to_email: testTo,
          subject: renderedSubject,
          body: renderedBody,
          // Already rendered above; pass fields too as a harmless safety net.
          custom_fields: sampleFields,
          is_test: true,
          include_unsubscribe: includeUnsub,
          attachments: testAttachments,
        },
      });

      if (error) throw error;
      if (data?.error) throw new Error(data.error);

      toast.success(`Email de prueba enviado a ${testTo}`);
      setShowTestEmail(false);
    } catch (e: any) {
      toast.error(`Error: ${e.message}`);
    } finally {
      setTestSending(false);
    }
  };

  // ── Inbox-placement (spam) test: sends THIS step's real subject+body from the
  // chosen account to the seed mailboxes, then checks by IMAP where each landed. ──
  const runPlacement = async () => {
    if (!testAccountId) { toast.error("Elige la cuenta de envío arriba"); return; }
    setPlacRunning(true); setPlacResults(null); setPlacPct(null); setPlacTestId(null);
    // Send REAL content (variables replaced with a real lead's data), so the spam
    // test measures a representative email — not a broken "{{personalized_message}}".
    const fields = getTestFields();
    const { data, error } = await supabase.functions.invoke("placement-test", {
      body: { action: "run", account_id: testAccountId, campaign_id: campaignId, subject: renderVariables(getCurrentSubject(), fields), body: renderVariables(getCurrentBody(), fields), fields },
    });
    setPlacRunning(false);
    if (error || data?.error) { toast.error(data?.error || error?.message || "Error al enviar la prueba"); return; }
    setPlacTestId(data.test_id);
    toast.success('Prueba enviada. Espera 1-2 min y pulsa "Comprobar dónde cayó".');
  };
  const checkPlacement = async () => {
    if (!placTestId) return;
    setPlacChecking(true);
    const { data, error } = await supabase.functions.invoke("placement-test", { body: { action: "check", test_id: placTestId } });
    setPlacChecking(false);
    if (error || data?.error) { toast.error(data?.error || error?.message || "Error al comprobar"); return; }
    setPlacResults(data.results); setPlacPct(data.inbox_pct);
  };

  // Link insertion state
  const [showLinkPopover, setShowLinkPopover] = useState(false);
  const [linkUrl, setLinkUrl] = useState("");
  const [linkText, setLinkText] = useState("");

  const insertLink = () => {
    if (!linkUrl) return;
    const el = document.getElementById("seq-body-editor") as HTMLTextAreaElement | null;
    if (!el) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const val = el.value;
    const selected = val.substring(start, end);
    const text = linkText || selected || linkUrl;
    const tag = `<a href="${linkUrl}">${text}</a>`;
    const newVal = val.substring(0, start) + tag + val.substring(end);
    setCurrentBody(newVal);
    setLinkUrl("");
    setLinkText("");
    setShowLinkPopover(false);
    setTimeout(() => { el.focus(); el.setSelectionRange(start + tag.length, start + tag.length); }, 0);
  };

  const loadTemplates = async () => {
    if (!user) return;
    const { data } = await supabase.from("email_templates").select("*").eq("user_id", user.id).order("created_at", { ascending: false });
    setTemplates(data || []);
  };

  const saveTemplate = async () => {
    if (!user || !selectedStep || !templateName) return;
    setSavingTemplate(true);
    const { error } = await supabase.from("email_templates").insert({
      user_id: user.id,
      name: templateName,
      subject: getCurrentSubject(),
      body: getCurrentBody(),
    });
    setSavingTemplate(false);
    if (error) { toast.error(error.message); return; }
    toast.success("Plantilla guardada");
    setShowSaveTemplate(false);
    setTemplateName("");
  };

  const applyTemplate = (tpl: any) => {
    if (!selectedStep) return;
    setCurrentSubject(tpl.subject);
    setCurrentBody(tpl.body);
    setShowLoadTemplate(false);
    toast.success(`Plantilla "${tpl.name}" aplicada`);
  };

  const deleteTemplate = async (id: string) => {
    await supabase.from("email_templates").delete().eq("id", id);
    loadTemplates();
    toast.success("Plantilla eliminada");
  };

  /** Lo que escribe la IA sigue el molde ({{first_name}}, {{company_name}}); si en los leads de
   *  esta campaña esas columnas se llaman distinto o están vacías, se apunta a la que tiene datos. */
  const ajustarVariablesIA = (subject: string, body: string) => {
    if (!fieldStats.some((x) => x.key !== "email" && x.llenos > 0)) return { subject, body };
    return { subject: corregirVariablesEnTexto(subject, fieldStats).text, body: corregirVariablesEnTexto(body, fieldStats).text };
  };

  const generateWithAI = async () => {
    if (!aiContext.trim()) { toast.error("Escribe el contexto de tu campaña"); return; }
    setAiGenerating(true);
    try {
      const { data, error } = await supabase.functions.invoke("generate-sequence", {
        body: { context: aiContext, variables: aiSelectedVars.length ? aiSelectedVars : dynamicVars.map((v) => v.label), numSteps: parseInt(aiNumSteps) },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);

      const aiSteps = data.steps;
      if (!Array.isArray(aiSteps) || aiSteps.length === 0) throw new Error("No se generaron pasos");

      // Se prepara TODA la secuencia antes de tocar nada y se guarda de una vez: si la IA devuelve
      // algo inservible o el guardado falla, la campaña no se queda sin correos ni a medias.
      const nuevos = aiSteps.map((st: any, i: number) => {
        const { subject, body } = ajustarVariablesIA(st.subject || "", st.body || "");
        return {
          campaign_id: campaignId,
          step_order: i + 1,
          subject,
          body,
          delay_days: st.delay_days ?? (i === 0 ? 0 : 3),
          variants: [] as any,
        };
      });
      if (nuevos.some((n: { body: string }) => !n.body.trim())) throw new Error("La IA ha devuelto un correo vacío. Vuelve a intentarlo.");
      await flushSaves();
      const anteriores = steps.map((x) => x.id);
      const { error: insErr } = await supabase.from("campaign_steps").insert(nuevos);
      if (insErr) throw insErr;
      if (anteriores.length) {
        const { error: delErr } = await supabase.from("campaign_steps").delete().in("id", anteriores);
        if (delErr) throw delErr;
      }

      toast.success(`${aiSteps.length} pasos generados con IA`);
      setSelectedStepId(null);
      await load();
      setShowAiGenerate(false);
      if (!showPreview) setEscribe(Object.fromEntries(nuevos.map((n: { subject: string }, i: number) => [i, n.subject.trim() ? "asunto-y-cuerpo" : "cuerpo"])));
    } catch (e: any) {
      toast.error(e.message || "Error al generar secuencia");
    } finally {
      setAiGenerating(false);
    }
  };

  /* «Funny escribiendo»: qué trozo se está escribiendo en cada correo (por su posición). El texto
     ya está guardado; esto sólo lo enseña apareciendo. En cuanto se toca un cuadro, se quita. */
  const [escribe, setEscribe] = useState<Record<number, "asunto" | "asunto-y-cuerpo" | "cuerpo">>({});
  const finEscribe = (i: number) => setEscribe((p) => {
    const { [i]: va, ...resto } = p;
    return va === "asunto-y-cuerpo" ? { ...resto, [i]: "cuerpo" } : resto;
  });
  const dejaDeEscribir = () => setEscribe((p) => (Object.keys(p).length ? {} : p));

  /* «Editar con Funny» acaba de cambiar algo: se relee la secuencia y lo nuevo se ve escribiéndose en su correo. */
  const stepsRef = useRef<any[]>([]);
  stepsRef.current = steps;
  const trasFunny = async () => {
    await flushSaves();
    const antes = new Map(stepsRef.current.map((s) => [s.id, s]));
    const { data, error } = await supabase.from("campaign_steps").select("*").eq("campaign_id", campaignId).order("step_order");
    if (error || !data) return;
    setSteps(data);
    setReleer((n) => n + 1);
    onCampaignChanged?.();
    const versionDe = (s: any, slot: number) => versionsOf(readState(s)).find((v) => v.slot === slot)?.variant;
    for (const [i, s] of (data as any[]).entries()) {
      const a: any = antes.get(s.id);
      const nuevo = !a, asunto = nuevo ? !!s.subject : a.subject !== s.subject, cuerpo = nuevo || a.body !== s.body;
      const v = nuevo ? undefined : versionsOf(readState(s)).find((x) => x.slot > 0 && x.variant && ((versionDe(a, x.slot)?.body ?? "") !== (x.variant.body ?? "") || (versionDe(a, x.slot)?.subject ?? "") !== (x.variant.subject ?? "")));
      if (!asunto && !cuerpo && !v) continue;
      setSelectedStepId(s.id);
      // Al cambiar de correo el editor vuelve a la A: la versión se elige justo después.
      setTimeout(() => {
        setActiveVariantIndex(!asunto && !cuerpo && v ? v.slot : 0);
        if (!showPreview) setEscribe({ [i]: !cuerpo && asunto ? "asunto" : asunto || (v && !cuerpo && v.variant?.subject) ? "asunto-y-cuerpo" : "cuerpo" });
      }, 30);
      return;
    }
    if (selectedStepId && !(data as any[]).some((s) => s.id === selectedStepId)) setSelectedStepId((data as any[])[0]?.id ?? null);
  };

  const selectedStep = steps.find(s => s.id === selectedStepId);

  // Reset active variant when switching steps
  useEffect(() => { setActiveVariantIndex(0); }, [selectedStepId]);

  const addStep = async () => {
    const order = steps.length + 1;
    const { data } = await supabase.from("campaign_steps").insert({
      campaign_id: campaignId, step_order: order,
      subject: "", body: "",
      delay_days: order === 1 ? 0 : 2,
      variants: [] as any,
    }).select("id").single();
    toast.success(`Paso ${order} añadido`);
    load().then(() => { if (data) setSelectedStepId(data.id); });
  };

  const deleteStep = async (id: string) => {
    // El motor sigue a cada lead por POSICIÓN (current_step = pasos ya enviados): borrar la fila a
    // secas dejaba a quien ya recibió este correo saltándose el siguiente. La RPC (sólo el dueño de
    // la campaña) borra, renumera 1..n y retrocede a esos leads, todo en una transacción.
    const { error } = await (supabase as any).rpc("campaign_step_delete", { p_step: id });
    if (error) { toast.error(error.message); return; }
    if (selectedStepId === id) setSelectedStepId(null);
    toast.success("Paso eliminado");
    load();
  };

  /** Guarda el estado de versiones de un paso: lo que se envia (`variants`) y lo apagado
   *  (`variants_off`, que el motor NO lee). Se pinta al momento y se guarda con el mismo respiro
   *  que el texto. */
  const applyVariantState = (step: any, next: VariantState) => {
    setSteps((prev) => prev.map((x) => (x.id === step.id ? { ...x, variants: next.variants, variants_off: next.off } : x)));
    queueSave(step.id, "variants", next.variants);
    queueSave(step.id, "variants_off", next.off);
  };

  /** Añade una versión nueva (B, C…) y devuelve su hueco. */
  const addVariant = async (step: any): Promise<number> => {
    const { state, slot } = addVariantTo(readState(step), {});
    applyVariantState(step, state);
    toast.success(`Variante ${String.fromCharCode(65 + slot)} añadida`);
    return slot;
  };



  /* ── Quién envía cada versión ── */
  const [quienOpen, setQuienOpen] = useState<{ stepId: string; slot: number } | null>(null);
  const cuentasCampana: CuentaCampana[] = emailAccounts.filter((a: any) => campaignAccountIds.includes(a.id) || (a.tags || []).some((t: string) => campaignTags.includes(t)));
  /** Las versiones que se envían de un correo, con sus remitentes. */
  const versionesReparto = (step: any): VersionReparto[] => versionsOf(readState(step)).filter((v) => v.slot === 0 || v.enabled).map((v) => ({
    slot: v.slot, label: v.label, body: v.slot === 0 ? step.body || "" : v.variant?.body || "",
    senders: v.slot === 0 ? leerRemitentes(step.senders) : leerRemitentes(v.variant?.senders, v.variant?.tag_filter),
  }));
  const quienStep = quienOpen ? steps.find((x) => x.id === quienOpen.stepId) : null;
  /** ¿Este otro correo tiene las mismas versiones encendidas? Sólo entonces se le puede copiar el reparto. */
  const mismasVersiones = (a: any, b: any) => { const x = versionesReparto(a).map((v) => v.slot), y = versionesReparto(b).map((v) => v.slot); return x.length > 1 && x.every((n) => y.includes(n)); };
  const otrosCorreos = { con: [] as number[], sin: [] as number[] };
  if (quienStep) steps.forEach((x, i) => { if (x.id !== quienStep.id) (mismasVersiones(quienStep, x) ? otrosCorreos.con : otrosCorreos.sin).push(i + 1); });

  const guardarReparto = async (vs: VersionReparto[], enTodos: boolean): Promise<boolean> => {
    if (!quienStep) return false;
    await flushSaves();
    const destino = steps.filter((x) => x.id === quienStep.id || (enTodos && mismasVersiones(quienStep, x)));
    const parches = destino.map((x) => {
      let st = readState(x);
      for (const v of vs) if (v.slot > 0) st = writeSlot(st, v.slot, { senders: v.senders, tag_filter: null });
      return { id: x.id, patch: { senders: vs.find((v) => v.slot === 0)?.senders ?? null, variants: st.variants, variants_off: st.off } };
    });
    // Se relee lo guardado: si no quedó igual, se dice (un reparto a medias enviaría lo que no toca).
    for (const { id, patch } of parches) {
      const { data, error } = await supabase.from("campaign_steps").update(patch as any).eq("id", id).select("senders, variants").maybeSingle();
      const mal = error?.message || (!data || JSON.stringify(versionesReparto({ ...patch, body: "" }).map((v) => v.senders)) !== JSON.stringify(versionesReparto({ ...(data as any), variants_off: patch.variants_off, body: "" }).map((v) => v.senders)) ? "no quedó como lo elegiste, vuelve a intentarlo" : "");
      if (mal) { toast.error(`No se pudo guardar quién envía cada versión: ${mal}`); await load(); return false; }
    }
    setSteps((prev) => prev.map((x) => { const p = parches.find((q) => q.id === x.id); return p ? { ...x, ...p.patch } : x; }));
    toast.success(vs.some((v) => v.senders) ? "Guardado: cada cuenta enviará solo su versión" : "Guardado: cualquier cuenta envía cualquier versión");
    return true;
  };

  /** Otra versión con el mismo texto que ésta, para cambiarle lo que haga falta. */
  const duplicarVersion = (step: any, slot: number) => {
    openStep(step);
    const st = readState(step), v = versionsOf(st).find((x) => x.slot === slot);
    const { state, slot: nueva } = addVariantTo(st, slot === 0 ? { subject: step.subject, body: step.body } : { subject: v?.variant?.subject, body: v?.variant?.body });
    applyVariantState(step, state);
    setTimeout(() => setActiveVariantIndex(nueva), 0);
    toast.success(`Versión ${String.fromCharCode(65 + nueva)} creada con el mismo texto`);
  };

  /** La papelera de una versión: esto SÍ borra lo escrito (apagarla no). */
  const removeVersion = async (step: any, slot: number) => {
    const ok = await confirm({
      title: `¿Eliminar la versión ${String.fromCharCode(65 + slot)}?`,
      description: "Se borra su texto. Si sólo quieres que deje de enviarse, apágala con el interruptor.",
      confirmText: "Eliminar",
      destructive: true,
    });
    if (!ok) return;
    applyVariantState(step, removeSlot(readState(step), slot));
    setActiveVariantIndex(0);
    toast.success("Versión eliminada");
  };

  /** Apagar o borrar la A: otra versión (normalmente la B) pasa a ser la A. Se guarda TODO de una
   *  vez (asunto, cuerpo y versiones) para que el motor nunca lea el paso a medio cambiar. */
  const turnOffOrRemoveA = async (step: any, mode: "off" | "remove") => {
    openStep(step);
    const state = readState(step);
    const slot = promotableSlot(state);
    if (slot === null) {
      toast.error("Para apagar o borrar la A tiene que haber otra versión encendida: esa pasará a ser la A.");
      return;
    }
    const L = String.fromCharCode(65 + slot);
    const ok = await confirm(mode === "off"
      ? {
          title: "¿Apagar la versión A?",
          description: `La ${L} pasa a ser la A y se envía en su lugar. El texto de la A actual se guarda apagado como ${L}: no se envía, y puedes volver a encenderlo.`,
          confirmText: "Apagar la A",
        }
      : {
          title: "¿Eliminar la versión A?",
          description: `Se borra el texto de la A actual y la ${L} pasa a ser la A. Las demás versiones suben una letra.`,
          confirmText: "Eliminar la A",
          destructive: true,
        });
    if (!ok) return;
    await flushSaves(); // lo que estuviera escribiéndose, antes de mover nada
    const fresh = steps.find((s) => s.id === step.id) || step;
    const base = { subject: fresh.subject || "", body: fresh.body || "", senders: leerRemitentes(fresh.senders) };
    const r = mode === "off" ? disableA(readState(fresh), base) : removeA(readState(fresh), base);
    if (!r) return;
    cancelSaves(step.id);
    const patch = { subject: r.base.subject, body: r.base.body, senders: r.base.senders ?? null, variants: r.state.variants, variants_off: r.state.off };
    const { error } = await supabase.from("campaign_steps").update(patch as any).eq("id", step.id);
    if (error) { toast.error(`No se pudo guardar: ${error.message}`); return; }
    setSteps((prev) => prev.map((x) => (x.id === step.id ? { ...x, ...patch } : x)));
    setActiveVariantIndex(0);
    toast.success(mode === "off"
      ? `La ${L} es ahora la A. La antigua A queda apagada como ${L}.`
      : `Versión A eliminada: la ${L} es ahora la A.`);
  };

  const updateStepField = async (id: string, field: string, value: any) => {
    const { error } = await supabase.from("campaign_steps").update({ [field]: value }).eq("id", id);
    // Surface silent auto-save failures (e.g. delay_days / subject / body) so a
    // lost change is visible instead of the user assuming it saved.
    if (error) toast.error(`No se pudo guardar el cambio: ${error.message}`);
  };

  /* ── Guardado con respiro ─────────────────────────────────────────────────────────────
     Antes se mandaba un guardado a la base de datos POR CADA TECLA: escribir un correo de 1.400
     caracteres eran 1.400 peticiones. Ahora se espera medio segundo sin escribir y se fuerza el
     guardado al salir del campo, al cambiar de paso y al cerrar la pantalla, asi que no se pierde
     nada y la escritura va suelta. */
  const SAVE_DELAY_MS = 500;
  const saveTimers = useRef<Record<string, ReturnType<typeof setTimeout>>>({});
  const pendingSaves = useRef<Record<string, { id: string; field: string; value: any }>>({});

  const runSave = (key: string) => {
    const job = pendingSaves.current[key];
    if (!job) return Promise.resolve();
    delete pendingSaves.current[key];
    clearTimeout(saveTimers.current[key]);
    delete saveTimers.current[key];
    return updateStepField(job.id, job.field, job.value);
  };
  const queueSave = (id: string, field: string, value: any) => {
    const key = `${id}:${field}`;
    pendingSaves.current[key] = { id, field, value };
    clearTimeout(saveTimers.current[key]);
    saveTimers.current[key] = setTimeout(() => runSave(key), SAVE_DELAY_MS);
  };
  const flushSaves = () => Promise.all(Object.keys(pendingSaves.current).map(runSave));
  /** Lo que estuviera esperando para guardarse de un paso que ya no existe. */
  const cancelSaves = (id: string) => {
    for (const key of Object.keys(pendingSaves.current)) {
      if (!key.startsWith(`${id}:`)) continue;
      clearTimeout(saveTimers.current[key]);
      delete saveTimers.current[key];
      delete pendingSaves.current[key];
    }
  };

  useEffect(() => { void flushSaves(); }, [selectedStepId]);
  useEffect(() => {
    const onLeave = () => { void flushSaves(); };
    window.addEventListener("beforeunload", onLeave);
    return () => { window.removeEventListener("beforeunload", onLeave); void flushSaves(); };
  }, []);

  /** El cuadro del correo crece con el texto: se lee el mensaje ENTERO, sin barra interior. */
  const bodyRef = useRef<HTMLTextAreaElement | null>(null);
  const growBody = (el: HTMLTextAreaElement | null) => {
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.max(195, el.scrollHeight + 2)}px`;
  };

  // ── Attachments (per step): uploaded to Storage, referenced from campaign_steps.attachments.
  // The engine (process-campaign-queue) downloads each file and sends it with EVERY email of
  // the step. Files live in the PRIVATE bucket `campaign-attachments` under `<user_id>/<campaign>/<step>/`
  // (auditoría 06-10-2026: antes iban al bucket público `godtube-media`, listable y descargable por cualquiera).
  // Los adjuntos antiguos conservan su bucket legado: el campo `bucket` decide dónde borrar/descargar. ──
  const attachInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadingAttach, setUploadingAttach] = useState(false);
  const MAX_ATTACH_BYTES = 5 * 1024 * 1024; // 5 MB per file (provider limits + keeps the SMTP session sane)
  const stepAttachments: any[] = selectedStep && Array.isArray(selectedStep.attachments) ? selectedStep.attachments : [];
  const fmtBytes = (n: number) => (n >= 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

  const ATTACH_BUCKET = "campaign-attachments";
  const attachBucket = (a: any): string => (a?.bucket === ATTACH_BUCKET ? ATTACH_BUCKET : "godtube-media");

  const uploadAttachment = async (file: File) => {
    if (!selectedStep || !user) return;
    if (file.size > MAX_ATTACH_BYTES) { toast.error(`"${file.name}" supera 5 MB — usa un archivo más pequeño`); return; }
    setUploadingAttach(true);
    try {
      const safe = file.name.replace(/[^\w.\- ]+/g, "_").slice(0, 120) || "archivo";
      const path = `${user.id}/${campaignId}/${selectedStep.id}/${crypto.randomUUID()}-${safe}`;
      const { error: upErr } = await supabase.storage.from(ATTACH_BUCKET).upload(path, file, { contentType: file.type || "application/octet-stream", upsert: false });
      if (upErr) throw upErr;
      const entry = { name: file.name, bucket: ATTACH_BUCKET, path, mime: file.type || "application/octet-stream", size: file.size };
      const next = [...stepAttachments, entry];
      await updateStepField(selectedStep.id, "attachments", next);
      setSteps((prev) => prev.map((s) => (s.id === selectedStep.id ? { ...s, attachments: next } : s)));
      toast.success(`Adjuntado: ${file.name}`);
    } catch (e: any) {
      toast.error(`No se pudo adjuntar: ${e?.message || e}`);
    } finally {
      setUploadingAttach(false);
      if (attachInputRef.current) attachInputRef.current.value = "";
    }
  };

  const removeAttachment = async (idx: number) => {
    if (!selectedStep) return;
    const target = stepAttachments[idx];
    const next = stepAttachments.filter((_, i) => i !== idx);
    await updateStepField(selectedStep.id, "attachments", next);
    setSteps((prev) => prev.map((s) => (s.id === selectedStep.id ? { ...s, attachments: next } : s)));
    if (target?.path) { try { await supabase.storage.from(attachBucket(target)).remove([target.path]); } catch { /* non-fatal orphan */ } }
    toast.success("Adjunto quitado");
  };

  // Download this step's attachments from Storage and base64-encode them for send-email
  // ([{filename, mime, base64}]) — used by the Test Email so a test faithfully carries the files.
  const resolveAttachmentsForSend = async (): Promise<{ filename: string; mime: string; base64: string }[]> => {
    const out: { filename: string; mime: string; base64: string }[] = [];
    for (const a of stepAttachments) {
      if (!a?.path) continue;
      try {
        const { data, error } = await supabase.storage.from(attachBucket(a)).download(a.path);
        if (error || !data) continue;
        const buf = new Uint8Array(await data.arrayBuffer());
        let binary = "";
        const chunk = 0x8000;
        for (let i = 0; i < buf.length; i += chunk) binary += String.fromCharCode(...buf.subarray(i, i + chunk));
        out.push({ filename: a.name || "adjunto", mime: a.mime || "application/octet-stream", base64: btoa(binary) });
      } catch { /* skip unreadable file */ }
    }
    return out;
  };

  // Review every step + variant and fix mistyped variables to match real lead fields.
  const correctAllVariables = async () => {
    // Engine-provided variables (process-campaign-queue fills these from the SENDING account /
    // lead email). They must be treated as valid so the fuzzy matcher never "corrects" them into
    // a lead field: "senderfirstname" CONTAINS "firstname" and was being rewritten to
    // {{first_name}} — the prospect's own name landed in the signature of every email.
    // (Las variables del remitente las excluye el propio corrector: _lib/variable-resolver_.)
    if (!fieldStats.some((x) => x.key !== "email" && x.llenos > 0)) {
      toast.error("Importa leads en esta campaña para poder corregir las variables");
      return;
    }
    setCorrecting(true);
    try {
      const allChanges: { from: string; to: string }[] = [];
      const updates: { id: string; subject: string; body: string; variants: Variant[]; variants_off: Variant[] }[] = [];
      for (const step of steps) {
        const subj = corregirVariablesEnTexto(step.subject || "", fieldStats);
        const body = corregirVariablesEnTexto(step.body || "", fieldStats);
        // Encendidas y apagadas, cada una en su lista: corregir no debe encender una apagada.
        const vivas: Variant[] = Array.isArray(step.variants) ? step.variants : [];
        const apagadas: Variant[] = Array.isArray(step.variants_off) ? step.variants_off : [];
        const variants = [...vivas, ...apagadas];
        const newVariants = variants.map((vr) => {
          const s = corregirVariablesEnTexto(vr.subject || "", fieldStats);
          const b = corregirVariablesEnTexto(vr.body || "", fieldStats);
          allChanges.push(...s.changes, ...b.changes);
          return { ...vr, subject: s.text, body: b.text };
        });
        allChanges.push(...subj.changes, ...body.changes);
        const changed = subj.text !== (step.subject || "") || body.text !== (step.body || "") || JSON.stringify(newVariants) !== JSON.stringify(variants);
        if (changed) updates.push({ id: step.id, subject: subj.text, body: body.text, variants: newVariants.slice(0, vivas.length), variants_off: newVariants.slice(vivas.length) });
      }
      for (const u of updates) {
        await supabase.from("campaign_steps").update({ subject: u.subject, body: u.body, variants: u.variants as any, variants_off: u.variants_off as any }).eq("id", u.id);
      }
      if (updates.length) {
        setSteps((prev) => prev.map((s) => {
          const u = updates.find((x) => x.id === s.id);
          return u ? { ...s, subject: u.subject, body: u.body, variants: u.variants, variants_off: u.variants_off } : s;
        }));
      }
      if (!allChanges.length) {
        toast.success("Todas las variables ya estaban correctas ✓");
      } else {
        const uniq = [...new Map(allChanges.map((c) => [c.from + ">" + c.to, c])).values()];
        toast.success(`${allChanges.length} variable(s) corregidas: ${uniq.slice(0, 3).map((c) => `{{${c.from}}}→{{${c.to}}}`).join(", ")}${uniq.length > 3 ? "…" : ""}`);
      }
    } catch (e: any) {
      toast.error(`Error al corregir: ${e.message || e}`);
    }
    setCorrecting(false);
  };

  const insertVariable = (tag: string, target: "body" | "subject" = "body") => {
    if (!selectedStep) return;
    void flushSaves();
    const elId = target === "subject" ? "seq-subject-editor" : "seq-body-editor";
    const el = document.getElementById(elId) as HTMLTextAreaElement | HTMLInputElement | null;
    if (el) {
      const start = el.selectionStart ?? el.value.length;
      const end = el.selectionEnd ?? el.value.length;
      const current = el.value;
      const newVal = current.substring(0, start) + tag + current.substring(end);
      el.value = newVal;

      if (target === "subject") {
        setCurrentSubject(newVal);
      } else if (activeVariantIndex === 0) {
        updateStepField(selectedStep.id, "body", newVal);
        setSteps(prev => prev.map(s => s.id === selectedStep.id ? { ...s, body: newVal } : s));
      } else {
        applyVariantState(selectedStep, writeSlot(readState(selectedStep), activeVariantIndex, { body: newVal }));
      }
      setTimeout(() => { el.focus(); el.setSelectionRange(start + tag.length, start + tag.length); }, 0);
    }
  };

  // Fields used for the test-email PREVIEW — same shape as the real send, built
  // from the richest real lead + the selected sending account.
  const getTestFields = (): Record<string, string> => {
    const acc = emailAccounts.find((a) => a.id === testAccountId);
    const fallback = testLead?.email || testTo || "ejemplo@empresa.com";
    return {
      ...((testLead?.custom_fields || {}) as Record<string, string>),
      Email: testLead?.email || fallback,
      email: testLead?.email || fallback,
      ...(acc?.first_name ? { SenderFirstName: acc.first_name } : {}),
      ...(acc?.last_name ? { SenderLastName: acc.last_name } : {}),
      ...(acc?.email ? { SenderEmail: acc.email } : {}),
    };
  };

  /** Vista previa con párrafos de verdad: convierte el texto (o respeta el HTML) y sustituye
   *  las variables por datos de ejemplo. Antes se pintaba con whitespace-pre-wrap, y un cuerpo
   *  guardado con <p> se veía todo junto (24-09-2026). */
  const previewHtml = (text: string) => textToHtmlBody(previewText(text));

  /** Resumen del paso cerrado: si el cuerpo es HTML lo pasa a texto para no enseñar etiquetas. */
  const plainSnippet = (text: string) => (/<\/?(p|div|br)/i.test(text) ? htmlToPlainText(text) : text);

  const previewText = (text: string) => {
    let result = text.replace(/\{\{(\w+)\}\}/g, (_, key) => {
      const map: Record<string, string> = {};
      dynamicVars.forEach(v => {
        const k = v.label;
        map[k] = `[${k}]`;
      });
      map["email"] = "ejemplo@empresa.com";
      return map[key] || `{{${key}}}`;
    });
    // Convert **bold** markdown to <b> tags
    result = result.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
    return result;
  };

  // Estado de versiones del paso abierto: lo que se envia + lo apagado, y la lista A, B, C...
  const vstate: VariantState = selectedStep ? readState(selectedStep) : { variants: [], off: [] };
  const versions = versionsOf(vstate);
  const activeVersion = versions.find((v) => v.slot === activeVariantIndex) || versions[0];

  // Get current subject/body based on active variant
  const getCurrentSubject = () => {
    if (!selectedStep) return "";
    if (activeVariantIndex === 0) return selectedStep.subject;
    return activeVersion?.variant?.subject || "";
  };

  const getCurrentBody = () => {
    if (!selectedStep) return "";
    if (activeVariantIndex === 0) return selectedStep.body;
    return activeVersion?.variant?.body || "";
  };

  const setCurrentSubject = (val: string) => {
    if (!selectedStep) return;
    if (activeVariantIndex === 0) {
      setSteps(prev => prev.map(s => s.id === selectedStep.id ? { ...s, subject: val } : s));
      queueSave(selectedStep.id, "subject", val);
    } else {
      applyVariantState(selectedStep, writeSlot(vstate, activeVariantIndex, { subject: val }));
    }
  };

  const setCurrentBody = (val: string) => {
    if (!selectedStep) return;
    if (activeVariantIndex === 0) {
      setSteps(prev => prev.map(s => s.id === selectedStep.id ? { ...s, body: val } : s));
      queueSave(selectedStep.id, "body", val);
    } else {
      applyVariantState(selectedStep, writeSlot(vstate, activeVariantIndex, { body: val }));
    }
  };



  /* ── Formato del cuerpo ──────────────────────────────────────────────────────────────
     El cuerpo es texto con etiquetas HTML sencillas (así lo envía el motor), de modo que
     negrita, cursiva y subrayado son envolver la selección, y las listas, prefijar líneas. */
  const bodyEl = () => document.getElementById("seq-body-editor") as HTMLTextAreaElement | null;

  const wrapSelection = (tag: "b" | "i" | "u") => {
    const el = bodyEl();
    if (!el) return;
    const start = el.selectionStart, end = el.selectionEnd, val = el.value;
    const sel = val.substring(start, end);
    const open = `<${tag}>`, close = `</${tag}>`;
    const already = sel.startsWith(open) && sel.endsWith(close);
    const replacement = already ? sel.slice(open.length, -close.length) : `${open}${sel}${close}`;
    const newVal = val.substring(0, start) + replacement + val.substring(end);
    setCurrentBody(newVal);
    setTimeout(() => { el.focus(); el.setSelectionRange(start, start + replacement.length); }, 0);
  };

  const insertAtCursor = (text: string) => {
    const el = bodyEl();
    if (!el) { setCurrentBody((getCurrentBody() || "") + text); return; }
    const start = el.selectionStart, end = el.selectionEnd, val = el.value;
    const newVal = val.substring(0, start) + text + val.substring(end);
    setCurrentBody(newVal);
    setTimeout(() => { el.focus(); el.setSelectionRange(start + text.length, start + text.length); }, 0);
  };

  /** Convierte en lista las líneas seleccionadas (o empieza una donde esté el cursor). */
  const insertList = (ordered: boolean) => {
    const el = bodyEl();
    if (!el) return;
    const val = el.value;
    const start = el.selectionStart, end = el.selectionEnd;
    const from = val.lastIndexOf("\n", start - 1) + 1;
    const toRaw = val.indexOf("\n", end);
    const to = toRaw === -1 ? val.length : toRaw;
    const block = val.substring(from, to);
    const lines = (block || "").split("\n");
    const marked = lines.map((l, i) => {
      const clean = l.replace(/^\s*(?:[•\-*]\s+|\d+[.)]\s+)/, "");
      return `${ordered ? `${i + 1}. ` : "• "}${clean}`;
    }).join("\n");
    const newVal = val.substring(0, from) + marked + val.substring(to);
    setCurrentBody(newVal);
    setTimeout(() => { el.focus(); el.setSelectionRange(from, from + marked.length); }, 0);
  };

  const EMOJIS = ["👋", "🙂", "🙌", "🚀", "✅", "📈", "💡", "🔧", "📩", "📞", "⏱️", "🎯", "🤝", "👀", "🔥", "⭐"];

  /* ── "Escribir con IA" de UN paso ────────────────────────────────────────────────────
     Rellena SOLO este correo (asunto + cuerpo) con el mismo generador de la secuencia,
     pidiéndole un único email. No toca los demás pasos. */
  const [aiOneOpen, setAiOneOpen] = useState(false);
  const [aiOneContext, setAiOneContext] = useState("");
  const [aiOneRunning, setAiOneRunning] = useState(false);

  const writeStepWithAI = async () => {
    if (!selectedStep) return;
    if (!aiOneContext.trim()) { toast.error("Cuéntale de qué va el correo"); return; }
    setAiOneRunning(true);
    try {
      const position = Math.max(0, steps.findIndex((s) => s.id === selectedStep.id)) + 1;
      const { data, error } = await supabase.functions.invoke("generate-sequence", {
        body: { context: aiOneContext.trim(), variables: dynamicVars.map((v) => v.label), numSteps: 1, stepPosition: position },
      });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      const one = Array.isArray(data?.steps) ? data.steps[0] : null;
      if (!one) throw new Error("La IA no ha devuelto ningún correo");
      const ajustado = ajustarVariablesIA(one.subject || "", one.body || "");
      if (position === 1 && ajustado.subject) setCurrentSubject(ajustado.subject);
      if (ajustado.body) setCurrentBody(ajustado.body);
      if (!showPreview && ajustado.body) setEscribe({ [position - 1]: position === 1 && ajustado.subject ? "asunto-y-cuerpo" : "cuerpo" });
      setAiOneOpen(false);
      setAiOneContext("");
      toast.success("Correo escrito con IA");
    } catch (e: any) {
      toast.error(e.message || "No se ha podido escribir el correo");
    } finally {
      setAiOneRunning(false);
    }
  };

  /** El interruptor de la tarjeta. NO borra nada:
   *   · en la versión A gobierna toda la prueba A/B (apaga o enciende B, C… de golpe);
   *   · en una variante, la apaga o la enciende sólo a ella.
   *  Una versión apagada se queda escrita pero NO se envía (sale de `variants`, que es lo
   *  único que lee el motor). Para borrarla de verdad está la papelera. */
  const toggleVersion = async (step: any, slot: number) => {
    setSelectedStepId(step.id);
    const state = readState(step);
    const versions = versionsOf(state);
    if (versions.length === 1) {                      // sólo existe la A: se crea la B
      const created = await addVariant(step);
      setActiveVariantIndex(created);
      return;
    }
    if (slot === 0) {
      const live = hasLiveVariants(state);
      applyVariantState(step, live ? disableAll(state) : enableAll(state));
      toast.success(live ? "Prueba A/B apagada: sólo se envía la A" : "Prueba A/B encendida");
      return;
    }
    const target = versions.find((v) => v.slot === slot);
    if (!target) return;
    applyVariantState(step, target.enabled ? disableSlot(state, slot) : enableSlot(state, slot));
    toast.success(target.enabled
      ? `Versión ${target.label} apagada: deja de enviarse`
      : `Versión ${target.label} encendida`);
  };

  /** Eliminar un correo de la secuencia: se pregunta, porque se lleva por delante lo escrito. */
  const askDeleteStep = async (step: any, index: number) => {
    const ok = await confirm({
      title: `¿Eliminar el paso ${index + 1}?`,
      description: "Se borra este correo y lo que hayas escrito en él, también sus variantes. Los pasos que queden se renumeran solos y la campaña sigue funcionando.",
      confirmText: "Eliminar",
      destructive: true,
    });
    if (!ok) return;
    cancelSaves(step.id);
    await deleteStep(step.id);
  };

  /** La espera de un paso en número + unidad, como en el diseño (2 días / 1 semana). */
  const delayParts = (days: number) => (days > 0 && days % 7 === 0 ? { n: days / 7, unit: "weeks" as const } : { n: days, unit: "days" as const });
  const setDelay = (step: any, n: number, unit: "days" | "weeks") => {
    const days = Math.max(0, Math.min(180, Math.round(n))) * (unit === "weeks" ? 7 : 1);
    setSteps((prev) => prev.map((s) => (s.id === step.id ? { ...s, delay_days: days } : s)));
    updateStepField(step.id, "delay_days", days);
  };

  const runAutoBold = async () => {
    const current = getCurrentBody();
    if (!current.trim()) return;
    setAutoBolding(true);
    try {
      const { data, error } = await supabase.functions.invoke("auto-bold", { body: { body: current } });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      if (data?.body) { setCurrentBody(data.body.replace(/\*\*(.+?)\*\*/g, '<b>$1</b>')); toast.success("Negritas aplicadas"); }
    } catch (err: any) {
      toast.error(err.message || "Error al aplicar negritas");
    } finally {
      setAutoBolding(false);
    }
  };

  // Mandos que llegan desde la barra de la campaña (menú ⋮ y "Vista previa").
  useEffect(() => { if (preview !== undefined) setShowPreview(preview); }, [preview]);
  useEffect(() => {
    if (!command) return;
    onCommandHandled?.();
    if (command.type === "undo") void undo();
    else if (command.type === "redo") void redo();
    else if (command.type === "fix") void correctAllVariables();
    else if (command.type === "generate") setShowAiGenerate(true);
    else if (command.type === "save") { void flushSaves().then(() => toast.success("Secuencia guardada")); }
    else if (command.type === "test") {
      if (!selectedStep) { toast.error("Crea primero un correo"); return; }
      if (!testTo || campaignLeadEmails.includes(testTo)) setTestTo(user?.email || "team@onepulso.online");
      setShowTestEmail(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [command?.n]);
  const togglePreview = () => { const v = !showPreview; setShowPreview(v); onPreviewChange?.(v); };

  /** Escribir en un paso que todavía no está abierto: se abre y el cambio va a su versión A. */
  const setFieldOf = (step: any, field: "subject" | "body", val: string) => {
    if (step.id === selectedStepId) { if (field === "subject") setCurrentSubject(val); else setCurrentBody(val); return; }
    setSelectedStepId(step.id);
    setSteps((prev) => prev.map((s) => (s.id === step.id ? { ...s, [field]: val } : s)));
    queueSave(step.id, field, val);
  };
  const openStep = (step: any) => { if (step.id !== selectedStepId) setSelectedStepId(step.id); };

  // Enlace de reserva (Calendly, Google Calendar…): se recuerda para no escribirlo cada vez.
  const [bookingUrl, setBookingUrl] = useState(() => { try { return localStorage.getItem("seq:booking-url") || ""; } catch { return ""; } });
  const [bookingText, setBookingText] = useState("Reserva una llamada de 10 minutos");
  const [bookingOpen, setBookingOpen] = useState(false);
  const insertBooking = () => {
    const url = bookingUrl.trim();
    if (!/^https?:\/\//i.test(url)) { toast.error("Pega el enlace completo, empezando por https://"); return; }
    try { localStorage.setItem("seq:booking-url", url); } catch { /* sin almacenamiento */ }
    insertAtCursor(`<a href="${url}">${bookingText.trim() || url}</a>`);
    setBookingOpen(false);
  };

  // «Email · desde …» encima de cada paso: las cuentas elegidas para esta campaña (conectadas).
  const senderEmails = cuentasCampana.map((a: any) => String(a.email));
  const personasCampana = gruposDeCuentas(cuentasCampana).nombres.slice(0, 3).map((n) => n.nombre);
  const fromText = senderEmails.length === 0 ? "" : senderEmails.length === 1 ? ` · desde ${senderEmails[0]}` : ` · desde ${senderEmails[0]} y ${senderEmails.length - 1} más`;

  return (
    <>
    <div className={`fc-root fc-seq relative ${conFunny ? "con-funny" : ""}`}>
      {conFunny && createPortal(
        <Suspense fallback={null}>
          <PanelFunny campaignId={campaignId} nombre={campaignName} correos={steps.length} personas={personasCampana} antes={flushSaves} onCambio={() => { void trasFunny(); }} onClose={() => setConFunny(false)} />
        </Suspense>, document.body)}
      {steps.length === 0 ? (
        <div className="fc-panel" style={{ maxWidth: 860, margin: "0 auto", padding: "56px 24px", textAlign: "center", borderRadius: 18 }}>
          <span style={{ margin: "0 auto", width: 56, height: 56, borderRadius: 16, background: "var(--dk-b-eef0ff)", color: "var(--dk-f-1d33fd)", display: "flex", alignItems: "center", justifyContent: "center" }}><GitBranch className="h-7 w-7" /></span>
          <p style={{ marginTop: 18, fontSize: 20, fontWeight: 600, color: "var(--dk-f-18181b)" }}>Todavía no hay ningún correo</p>
          <p style={{ marginTop: 4, fontSize: 15, color: "var(--dk-f-71717a)" }}>Empieza por el primer email y añade los seguimientos que quieras.</p>
          <div style={{ marginTop: 22, display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
            <button type="button" onClick={addStep} className="fc-btn-solid"><Plus className="h-[18px] w-[18px]" /> Crear primer paso</button>
            <button type="button" onClick={() => setShowAiGenerate(true)} className="fc-btn"><Sparkles className="h-[18px] w-[18px]" /> Que Funny la escriba</button>
            <button type="button" onClick={() => setConFunny(true)} className="fc-btn"><MessageCircle className="h-[18px] w-[18px]" /> Hablarlo con Funny</button>
          </div>
        </div>
      ) : (
        <div>
          {/* Correo (860) + versiones (250) + hueco: el conjunto, centrado en la pantalla */}
          <div style={{ maxWidth: 1138, margin: "0 auto" }}>
          {!showPreview && !conFunny && (
            <div className="fc-funny">
              <button type="button" className="fh-abrir" onClick={() => setConFunny(true)}><img src="/brand/funnyleads-mark.svg" alt="" />Editar con Funny</button>
            </div>
          )}
          {steps.map((step, i) => {
            const isSel = step.id === selectedStepId;
            const stepVersions = versionsOf(readState(step));
            const slotHere = isSel ? activeVariantIndex : 0;
            const isDragging = dragStepId === step.id;
            const isDragOver = dragOverStepId === step.id && dragStepId !== step.id;
            const body = isSel ? getCurrentBody() : (step.body || "");
            const subject = isSel ? getCurrentSubject() : (step.subject || "");
            const parts = delayParts(step.delay_days ?? 0);
            const meta = bodyMeta(body);
            const multi = stepVersions.length > 1;

            return (
              <div key={step.id} className="fc-step" style={{ animationDelay: `${Math.min(i, 6) * 50}ms` }}>
                {/* La espera entre este correo y el anterior */}
                {i > 0 && (
                  <div className="fc-wait" style={{ maxWidth: 860 }}
                    title={parts.n === 0 ? "Sin espera: saldrá el mismo día que el correo anterior." : "Deja un respiro entre correos: se responde más y se marca menos como spam."}>
                    <span className="fc-wait-line" />
                    <span style={{ fontSize: 15, color: "var(--dk-f-3f3f46)" }}>Esperar</span>
                    <input
                      type="number"
                      min={0}
                      max={180}
                      value={String(parts.n)}
                      onChange={(e) => setDelay(step, Number(e.target.value || 0), parts.unit)}
                      aria-label="Cuánto esperar"
                    />
                    <Select value={parts.unit} onValueChange={(u) => setDelay(step, parts.n, u as "days" | "weeks")}>
                      <SelectTrigger className="h-[38px] w-[120px] rounded-[10px] border-[#E4E4E7] bg-white px-3 text-[15px] text-[#52525B] dark:text-[#B9C0D2] dark:border-border dark:bg-card"><SelectValue /></SelectTrigger>
                      <SelectContent>
                        <SelectItem value="days">Días</SelectItem>
                        <SelectItem value="weeks">Semanas</SelectItem>
                      </SelectContent>
                    </Select>
                    <span style={{ fontSize: 14, color: "var(--dk-f-71717a)" }}>si no responde</span>
                    <span className="fc-wait-line" />
                  </div>
                )}

                {/* El correo */}
                <div
                  onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = "move"; setDragOverStepId(step.id); }}
                  onDragLeave={() => { if (dragOverStepId === step.id) setDragOverStepId(null); }}
                  onDrop={async (e) => {
                    e.preventDefault();
                    if (!dragStepId || dragStepId === step.id) { setDragStepId(null); setDragOverStepId(null); return; }
                    const fromIdx = steps.findIndex(s => s.id === dragStepId);
                    const toIdx = steps.findIndex(s => s.id === step.id);
                    if (fromIdx === -1 || toIdx === -1) { setDragStepId(null); setDragOverStepId(null); return; }
                    const reordered = [...steps];
                    const [moved] = reordered.splice(fromIdx, 1);
                    reordered.splice(toIdx, 0, moved);
                    setSteps(reordered);
                    setDragStepId(null);
                    setDragOverStepId(null);
                    for (let j = 0; j < reordered.length; j++) {
                      await supabase.from("campaign_steps").update({ step_order: j + 1 }).eq("id", reordered[j].id);
                    }
                    load();
                  }}
                  data-step-row
                  className={`group/step ${isDragging ? "opacity-40" : ""}`}
                  style={isDragOver ? { boxShadow: "0 -3px 0 #1D33FD", borderRadius: 4 } : undefined}
                >
                  {/* Cabecera del paso: número (se arrastra para reordenar), tipo y cuenta, eliminar */}
                  <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 12, fontSize: 14, color: "var(--dk-f-52525b)", maxWidth: 1138 }}>
                    {/* El paso se mueve SÓLO desde su número: si toda la tarjeta fuera arrastrable,
                        seleccionar texto del correo con el ratón arrastraba el paso entero. */}
                    <span
                      draggable
                      onDragStart={(e) => {
                        setDragStepId(step.id);
                        e.dataTransfer.effectAllowed = "move";
                        const fila = (e.currentTarget as HTMLElement).closest("[data-step-row]");
                        if (fila) e.dataTransfer.setDragImage(fila, 24, 24);
                      }}
                      onDragEnd={() => { setDragStepId(null); setDragOverStepId(null); }}
                      title={i === 0 ? "Paso 1 · email inicial (arrástralo para reordenar)" : `Paso ${i + 1} · seguimiento (arrástralo para reordenar)`}
                      className="fc-step-n"
                    >
                      {i + 1}
                    </span>
                    <span className="sr-only">Paso {i + 1}</span>
                    <span style={{ minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      <b style={{ color: "var(--dk-f-18181b)", fontWeight: 600, fontSize: 15 }}>Email</b>{i === 0 ? "" : " · seguimiento"}{fromText}
                    </span>
                    <button
                      type="button"
                      aria-label="Eliminar"
                      title="Eliminar este paso"
                      onClick={(e) => { e.stopPropagation(); void askDeleteStep(step, i); }}
                      className="fc-step-del"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  <div data-tour="step-card" onClick={() => openStep(step)} style={{ display: "flex", gap: 28, alignItems: "flex-start", flexWrap: "wrap", cursor: isSel ? undefined : "pointer" }}>
                    {/* Asunto + cuerpo */}
                    <div style={{ flex: "1 1 560px", maxWidth: 860, minWidth: 0 }}>
                      <div className={`fc-subject ${isSel ? "sel" : ""}`}>
                        <span className="fc-subject-in">
                          {generatingSubject && isSel
                            ? <span className="fe-capa"><TintaFunny lineas={1} /></span>
                            : (escribe[i] === "asunto" || escribe[i] === "asunto-y-cuerpo") && <TextoFunny texto={subject} size={18} espera={i * 180} onFin={() => finEscribe(i)} className="fe-capa fc-escribe-asunto" />}
                          <span className={`fc-subject-hl ${(generatingSubject && isSel) || escribe[i] === "asunto" || escribe[i] === "asunto-y-cuerpo" ? "fe-oculto" : ""}`} aria-hidden ref={isSel ? subjectHlRef : undefined} dangerouslySetInnerHTML={{ __html: highlightVars(subject || "") }} />
                          <input
                            id={isSel ? "seq-subject-editor" : undefined}
                            value={subject || ""}
                            className={(generatingSubject && isSel) || escribe[i] === "asunto" || escribe[i] === "asunto-y-cuerpo" ? "fe-cubierto" : undefined}
                            onPointerDown={dejaDeEscribir}
                            onFocus={() => openStep(step)}
                            onChange={(e) => { dejaDeEscribir(); setFieldOf(step, "subject", e.target.value); }}
                            onScroll={(e) => syncSubjectScroll(e.currentTarget)}
                            onKeyUp={(e) => syncSubjectScroll(e.currentTarget)}
                            onBlur={flushSaves}
                            placeholder={i === 0 ? "Asunto del correo" : "Déjalo vacío para usar el asunto del paso anterior"}
                          />
                        </span>
                        {/* Variable en el ASUNTO: entra donde esté el cursor. */}
                        <Popover>
                          <PopoverTrigger asChild>
                            <button
                              type="button"
                              title="Insertar una variable en el asunto"
                              aria-label="Insertar variable en el asunto"
                              disabled={!isSel}
                              onClick={(e) => e.stopPropagation()}
                              className="fc-var-btn disabled:opacity-0"
                            >
                              <Braces className="h-4 w-4" />
                            </button>
                          </PopoverTrigger>
                          <PopoverContent className="w-56 p-1" align="end" onClick={(e) => e.stopPropagation()}>
                            <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Variable en el asunto</p>
                            {dynamicVars.length === 0 && <p className="px-3 py-2 text-[12px] text-muted-foreground">Importa leads para ver sus variables.</p>}
                            {dynamicVars.map(v => (
                              <button key={v.tag} type="button" onClick={() => insertVariable(v.tag, "subject")}
                                className="flex w-full items-center justify-between rounded px-3 py-1.5 text-left text-sm transition-colors hover:bg-muted">
                                <span>{v.label}</span>
                                <code className="text-[10px] text-muted-foreground">{v.tag}</code>
                              </button>
                            ))}
                            <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Del buzón que envía</p>
                            {SENDER_VARS.map(v => (
                              <button key={v.tag} type="button" onClick={() => insertVariable(v.tag, "subject")}
                                className="flex w-full items-center justify-between gap-2 rounded px-3 py-1.5 text-left text-sm transition-colors hover:bg-muted">
                                <span>{v.label}</span>
                              </button>
                            ))}
                          </PopoverContent>
                        </Popover>
                        <button
                          type="button"
                          title="Generar el asunto con IA"
                          aria-label="Generar el asunto con IA"
                          disabled={generatingSubject || !body.trim()}
                          onClick={async (e) => {
                            e.stopPropagation();
                            openStep(step);
                            if (!body.trim()) { toast.error("Escribe el cuerpo del email primero"); return; }
                            setGeneratingSubject(true);
                            try {
                              const vars = dynamicVars.map(v => v.label);
                              const { data, error } = await supabase.functions.invoke("generate-subject", { body: { body, variables: vars } });
                              if (error) throw error;
                              if (data?.error) throw new Error(data.error);
                              if (data?.subject) { setFieldOf(step, "subject", data.subject); setEscribe({ [i]: "asunto" }); toast.success("Asunto generado con IA"); }
                            } catch (err: any) {
                              toast.error(err.message || "Error al generar asunto");
                            } finally {
                              setGeneratingSubject(false);
                            }
                          }}
                          className="fc-var-btn"
                          style={{ color: "var(--dk-f-1d33fd)" }}
                        >
                          {generatingSubject && isSel ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                        </button>
                        <span style={{ fontSize: 13, color: "var(--dk-f-71717a)", fontWeight: 500, paddingRight: 6 }}>Asunto</span>
                      </div>

                      {/* Versión apagada que se está mirando */}
                      {isSel && activeVariantIndex > 0 && activeVersion && !activeVersion.enabled && (
                        <div className="fc-banner fc-banner-warn" style={{ marginTop: 12, fontSize: 13.5, fontWeight: 500, flexWrap: "wrap" }}>
                          <PowerOff className="h-3.5 w-3.5" />
                          Esta versión está apagada: se guarda lo que escribas, pero no se envía.
                          <button type="button" className="fc-add" style={{ padding: "4px 10px", fontSize: 13 }} onClick={() => { void toggleVersion(step, activeVariantIndex); }}>
                            Encender
                          </button>
                        </div>
                      )}

                      {/* Cuerpo */}
                      <div className={`fc-body ${isSel ? "sel" : ""}`}>
                        {showPreview ? (
                          <div style={{ padding: "22px 64px 18px 30px", minHeight: 170 }}>
                            <div style={{ marginBottom: 12, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                              <p style={{ fontSize: 13, color: "var(--dk-f-71717a)" }}>Vista previa con datos de ejemplo{previewMobile ? " · móvil" : ""}:</p>
                              <button type="button" onClick={(e) => { e.stopPropagation(); openStep(step); setExpandOpen(true); }} title="Ver el email completo" className="fc-add" style={{ padding: "4px 10px", fontSize: 13 }}>
                                <Maximize2 className="h-3.5 w-3.5" /> Ampliar
                              </button>
                            </div>
                            <div className={PAPER + " p-4 text-sm leading-relaxed [&_p]:my-3 [&_p:first-child]:mt-0 [&_p:last-child]:mb-0"} style={previewMobile ? { maxWidth: 375, margin: "0 auto" } : undefined} dangerouslySetInnerHTML={{ __html: previewHtml(body) }} />
                          </div>
                        ) : (
                          <>
                            <div className={`fc-body-hl ${escribe[i] === "cuerpo" || escribe[i] === "asunto-y-cuerpo" ? "fe-oculto" : ""}`} aria-hidden dangerouslySetInnerHTML={{ __html: highlightVars(body) + "\n" }} />
                            {escribe[i] === "cuerpo" && <TextoFunny texto={body} size={24} onFin={() => finEscribe(i)} className="fc-body-hl fc-escribe-cuerpo" />}
                            <textarea
                              id={isSel ? "seq-body-editor" : undefined}
                              ref={(el) => { if (isSel) bodyRef.current = el; growBody(el); }}
                              value={body}
                              className={escribe[i] === "cuerpo" || escribe[i] === "asunto-y-cuerpo" ? "fe-cubierto" : undefined}
                              onPointerDown={dejaDeEscribir}
                              onFocus={() => openStep(step)}
                              onBlur={flushSaves}
                              onChange={(e) => { dejaDeEscribir(); setFieldOf(step, "body", e.target.value); growBody(e.target); }}
                              placeholder={isSel ? `Escribe tu email...\n\nVariables de tus leads: ${dynamicVars.map(v => v.tag).join(", ") || "importa leads para ver las variables disponibles"}` : "Escribe tu email..."}
                            />
                          </>
                        )}
                        <button
                          type="button"
                          title="Escribir este correo con IA"
                          aria-label="Escribir este correo con IA"
                          onClick={(e) => { e.stopPropagation(); openStep(step); setAiOneOpen(true); }}
                          className="fc-ai-sq"
                          style={{ position: "absolute", right: 14, top: 14 }}
                        >
                          <Sparkles className="h-[18px] w-[18px]" />
                        </button>
                        {!showPreview && (
                          <div className="fc-body-meta">
                            {meta.words === 0 ? null : meta.spam.length === 0
                              ? <span className="fc-meta-ok">✓ Sin palabras de spam</span>
                              : <span className="fc-meta-bad" title={`Palabras que pueden mandar el correo a spam: ${meta.spam.join(", ")}`}>⚠ {meta.spam.length === 1 ? `«${meta.spam[0]}» puede sonar a spam` : `${meta.spam.length} palabras de spam`}</span>}
                            <span className="fc-meta">{meta.words} {meta.words === 1 ? "palabra" : "palabras"}</span>
                            <span className="fc-meta">Lectura · {meta.read}</span>
                          </div>
                        )}
                      </div>

                      {/* Adjuntos */}
                      {isSel && stepAttachments.length > 0 && (
                        <div style={{ marginTop: 12, display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                          <span style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 12.5, color: "var(--dk-f-71717a)", fontWeight: 500 }}><Paperclip className="h-3 w-3" /> Adjuntos:</span>
                          {stepAttachments.map((a, ai) => (
                            <span key={a.path || ai} className="fc-tag" style={{ fontSize: 12.5, padding: "4px 10px" }}>
                              <FileText className="h-3 w-3" />
                              <span className="max-w-[160px] truncate" title={a.name}>{a.name}</span>
                              <span style={{ color: "var(--dk-f-71717a)" }}>· {fmtBytes(a.size || 0)}</span>
                              <button type="button" onClick={() => removeAttachment(ai)} className="fc-tag-x" title="Quitar adjunto" aria-label="Quitar adjunto">
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Versiones A / B: elegir, encender o apagar cada una, y añadir otra */}
                    <div style={{ flex: "0 1 250px", minWidth: 200, display: "flex", flexDirection: "column", gap: 12 }}>
                      {stepVersions.map((v) => {
                        const on = v.slot === 0 ? true : v.enabled;
                        const chosen = slotHere === v.slot && isSel;
                        const quien = v.slot === 0 ? leerRemitentes(step.senders) : leerRemitentes(v.variant?.senders, v.variant?.tag_filter);
                        const vSubject = v.slot === 0 ? (step.subject || "") : (v.variant?.subject || "");
                        return (
                          <div key={v.slot} className={`fc-ver ${chosen && multi ? "on" : ""}`} style={on ? undefined : { opacity: .7 }}>
                            <div style={{ display: "flex", alignItems: "center" }}>
                              <button type="button" className="fc-ver-h" aria-label={`Versión ${v.label}`} onClick={(e) => { e.stopPropagation(); openStep(step); setActiveVariantIndex(v.slot); }}>
                                Versión {v.label}
                                {chosen && multi && <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#1D33FD" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ marginLeft: "auto" }}><path d="M5 12l5 5L20 7" /></svg>}
                              </button>
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <button type="button" className="fc-act" style={{ marginRight: 8 }} aria-label={`Más opciones de la versión ${v.label}`} title="Más opciones" onClick={(e) => e.stopPropagation()}>
                                    <MoreHorizontal className="h-[18px] w-[18px]" />
                                  </button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="w-64" onClick={(e) => e.stopPropagation()}>
                                  {on && <DropdownMenuItem onSelect={() => setQuienOpen({ stepId: step.id, slot: v.slot })}><Users className="mr-2 h-4 w-4" /> Elegir qué cuentas la envían</DropdownMenuItem>}
                                  <DropdownMenuItem onSelect={() => duplicarVersion(step, v.slot)}><Copy className="mr-2 h-4 w-4" /> Duplicar en otra versión</DropdownMenuItem>
                                  {/* La A, con otras versiones, se puede borrar: la B pasa a ser la A. */}
                                  {(v.slot > 0 || multi) && (
                                    <>
                                      <DropdownMenuSeparator />
                                      <DropdownMenuItem className="text-destructive focus:text-destructive" aria-label={`Eliminar versión ${v.label}`}
                                        onSelect={() => { openStep(step); void (v.slot === 0 ? turnOffOrRemoveA(step, "remove") : removeVersion(step, v.slot)); }}>
                                        <Trash2 className="mr-2 h-4 w-4" /> Eliminar versión {v.label}
                                      </DropdownMenuItem>
                                    </>
                                  )}
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </div>
                            <div className="fc-ver-sub" title={vSubject || undefined}>{vSubject ? `Asunto: ${vSubject}` : i === 0 || v.slot > 0 ? "Sin asunto todavía" : "Mismo hilo que el anterior"}</div>
                            {on && (multi || quien) && (
                              <QuienEnvia slot={v.slot} senders={quien} repartida={hayReparto(step)} onClick={() => setQuienOpen({ stepId: step.id, slot: v.slot })}
                                total={cuentasCampana.length ? repartoDe(step, cuentasCampana).porVersion[v.slot === 0 ? 0 : v.index + 1]?.length ?? 0 : null} />
                            )}
                            <div className="fc-ver-row">
                              {multi ? (
                                <>
                                  {on ? "Activa" : "Apagada"}
                                  {v.slot === 0 ? (
                                    <button
                                      type="button"
                                      role="switch"
                                      aria-checked={true}
                                      title="Apagar la versión A: la B pasa a ser la A y esta se guarda apagada"
                                      onClick={(e) => { e.stopPropagation(); void turnOffOrRemoveA(step, "off"); }}
                                      className="fc-sw on"
                                      style={{ marginLeft: "auto" }}
                                    ><i /></button>
                                  ) : (
                                    <button
                                      type="button"
                                      role="switch"
                                      aria-checked={on}
                                      title={on ? `Apagar la versión ${v.label}: dejará de enviarse` : `Encender la versión ${v.label}`}
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        openStep(step);
                                        const st = readState(step);
                                        applyVariantState(step, on ? disableSlot(st, v.slot) : enableSlot(st, v.slot));
                                        toast.success(on ? `Versión ${v.label} apagada: deja de enviarse` : `Versión ${v.label} encendida`);
                                      }}
                                      className={`fc-sw ${on ? "on" : ""}`}
                                      style={{ marginLeft: "auto" }}
                                    ><i /></button>
                                  )}
                                </>
                              ) : (
                                <span style={{ fontSize: 13.5, color: "var(--dk-f-71717a)" }}>Única versión: se envía siempre</span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                      <button
                        type="button"
                        title="Añadir una variante (prueba A/B)"
                        aria-label="Añadir variante"
                        onClick={async (e) => { e.stopPropagation(); openStep(step); const created = await addVariant(step); setActiveVariantIndex(created); }}
                        className="fc-ver-add"
                      >
                        + Añadir versión
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}

          {/* Añadir otro correo */}
          <div style={{ display: "flex", justifyContent: "center", maxWidth: 860, marginTop: 24 }}>
            <button type="button" onClick={addStep} className="fc-add-step" aria-label="Añadir paso" title="Añadir paso">
              <Plus className="h-5 w-5" />
            </button>
          </div>
          </div>

          {/* Barra de herramientas: actúa sobre el correo abierto */}
          {selectedStep && (
            <div className="fc-toolbar">
              <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", justifyContent: "center" }}>
                <input ref={attachInputRef} type="file" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) uploadAttachment(f); }} />
                <Popover>
                  <PopoverTrigger asChild><button type="button" className="fc-tool" title="Formato del texto" aria-label="Formato"><Type className="h-[18px] w-[18px]" /></button></PopoverTrigger>
                  <PopoverContent side="top" className="w-auto p-2" align="center">
                    <div className="flex items-center gap-1">
                      <SeqTool Icon={Bold} label="Negrita" onClick={() => wrapSelection("b")} />
                      <SeqTool Icon={Italic} label="Cursiva" onClick={() => wrapSelection("i")} />
                      <SeqTool Icon={Underline} label="Subrayado" onClick={() => wrapSelection("u")} />
                      <SeqTool Icon={List} label="Lista" onClick={() => insertList(false)} />
                      <SeqTool Icon={ListOrdered} label="Lista numerada" onClick={() => insertList(true)} />
                    </div>
                    <div className="mt-2 grid grid-cols-8 gap-1 border-t border-border pt-2">
                      {EMOJIS.map((em) => (
                        <button key={em} type="button" onClick={() => insertAtCursor(em)} className="grid h-7 w-7 place-items-center rounded-[6px] text-[16px] transition-colors hover:bg-accent">{em}</button>
                      ))}
                    </div>
                  </PopoverContent>
                </Popover>
                <Popover>
                  <PopoverTrigger asChild><button type="button" className="fc-tool" title="Insertar variable del lead" aria-label="Insertar variable"><Braces className="h-[18px] w-[18px]" /></button></PopoverTrigger>
                  <PopoverContent side="top" className="max-h-[60vh] w-60 overflow-y-auto p-1" align="center">
                    <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Variable del lead</p>
                    {dynamicVars.length === 0 && <p className="px-3 py-2 text-[12px] text-muted-foreground">Importa leads para ver sus variables.</p>}
                    {dynamicVars.map(v => (
                      <button key={v.tag} onClick={() => insertVariable(v.tag, "body")}
                        className="flex w-full items-center justify-between rounded px-3 py-1.5 text-left text-sm transition-colors hover:bg-muted">
                        <span>{v.label}</span>
                        <code className="text-[10px] text-muted-foreground">{v.tag}</code>
                      </button>
                    ))}
                    <p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Del buzón que envía</p>
                    {SENDER_VARS.map(v => (
                      <button key={v.tag} onClick={() => insertVariable(v.tag, "body")}
                        className="flex w-full items-center justify-between gap-2 rounded px-3 py-1.5 text-left text-sm transition-colors hover:bg-muted">
                        <span>{v.label}</span>
                      </button>
                    ))}
                  </PopoverContent>
                </Popover>
                <Popover open={showLinkPopover} onOpenChange={setShowLinkPopover}>
                  <PopoverTrigger asChild><button type="button" className="fc-tool" title="Insertar enlace" aria-label="Insertar enlace"><Link2 className="h-[18px] w-[18px]" /></button></PopoverTrigger>
                  <PopoverContent side="top" className="w-64 space-y-3 p-3" align="center">
                    <div className="space-y-1">
                      <Label className="text-xs">URL</Label>
                      <Input value={linkUrl} onChange={e => setLinkUrl(e.target.value)} placeholder="https://ejemplo.com" className="h-8 text-xs" />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-xs">Texto (opcional)</Label>
                      <Input value={linkText} onChange={e => setLinkText(e.target.value)} placeholder="Haz clic aquí" className="h-8 text-xs" />
                    </div>
                    <Button size="sm" className="h-7 w-full text-xs" onClick={insertLink}>Insertar enlace</Button>
                  </PopoverContent>
                </Popover>
                <button type="button" className="fc-tool" title="Adjuntar archivo o imagen (máx. 5 MB)" aria-label="Adjuntar archivo" disabled={uploadingAttach} onClick={() => attachInputRef.current?.click()}>
                  {uploadingAttach ? <Loader2 className="h-[18px] w-[18px] animate-spin" /> : <ImageIcon className="h-[18px] w-[18px]" />}
                  {stepAttachments.length > 0 && <span className="absolute -right-1 -top-1 grid h-4 min-w-[16px] place-items-center rounded-full bg-[#1D33FD] px-1 text-[10px] font-bold text-white">{stepAttachments.length}</span>}
                </button>
                <Popover open={bookingOpen} onOpenChange={setBookingOpen}>
                  <PopoverTrigger asChild><button type="button" className="fc-tool" title="Insertar enlace para reservar una llamada" aria-label="Enlace de reserva"><CalendarDays className="h-[18px] w-[18px]" /></button></PopoverTrigger>
                  <PopoverContent side="top" className="w-72 space-y-3 p-3" align="center">
                    <p className="text-[12.5px] text-muted-foreground">Tu enlace de reserva (Calendly, Google Calendar…). Se recuerda para la próxima vez.</p>
                    <Input value={bookingUrl} onChange={(e) => setBookingUrl(e.target.value)} placeholder="https://calendly.com/tu-nombre/10min" className="h-8 text-xs" />
                    <Input value={bookingText} onChange={(e) => setBookingText(e.target.value)} placeholder="Texto del enlace" className="h-8 text-xs" />
                    <Button size="sm" className="h-7 w-full text-xs" onClick={insertBooking}>Insertar en el correo</Button>
                  </PopoverContent>
                </Popover>
                <Popover>
                  <PopoverTrigger asChild><button type="button" className="fc-tool" title="Atajos: plantillas, negritas y variables" aria-label="Atajos"><Zap className="h-[18px] w-[18px]" /></button></PopoverTrigger>
                  <PopoverContent side="top" className="w-60 p-1" align="center">
                    {[
                      { Icon: autoBolding ? Loader2 : WandSparkles, label: "Negritas automáticas", run: runAutoBold, off: autoBolding || !getCurrentBody().trim() },
                      { Icon: correcting ? Loader2 : ShieldCheck, label: "Corregir variables", run: () => { void correctAllVariables(); }, off: correcting },
                      { Icon: Save, label: "Guardar como plantilla", run: () => setShowSaveTemplate(true), off: false },
                      { Icon: FileText, label: "Cargar plantilla", run: () => { loadTemplates(); setShowLoadTemplate(true); }, off: false },
                    ].map(({ Icon, label, run, off }) => (
                      <button key={label} type="button" disabled={off} onClick={run}
                        className="flex w-full items-center gap-2.5 rounded-md px-3 py-2 text-left text-sm transition-colors hover:bg-muted disabled:opacity-50">
                        <Icon className="h-4 w-4 text-primary" /> {label}
                      </button>
                    ))}
                  </PopoverContent>
                </Popover>
                <span className="fc-tool-sep" />
                <button type="button" className="fc-tool" style={{ color: "var(--dk-f-1d33fd)" }} title="Escribir este correo con IA" aria-label="Escribir con IA" onClick={() => setAiOneOpen(true)}><Sparkles className="h-[18px] w-[18px]" /></button>
                <span className="fc-tool-pair" role="group" aria-label="Tamaño de la vista previa">
                  <button type="button" aria-label="Vista escritorio" title="Vista previa en escritorio" className={showPreview && !previewMobile ? "on" : ""} onClick={() => { setPreviewMobile(false); if (!showPreview) togglePreview(); }}><Monitor className="h-4 w-4" /></button>
                  <button type="button" aria-label="Vista móvil" title="Vista previa en móvil" className={showPreview && previewMobile ? "on" : ""} onClick={() => { setPreviewMobile(true); if (!showPreview) togglePreview(); }}><Smartphone className="h-4 w-4" /></button>
                </span>
                <span className="fc-tool-sep" />
                <button type="button" className={`fc-tool ${showPreview ? "on" : ""}`} title={showPreview ? "Volver a editar" : "Ver cómo queda (vista previa)"} aria-label="Vista previa" onClick={togglePreview}><Eye className="h-[18px] w-[18px]" /></button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>

    {quienStep && quienOpen && (
      <QuienEnviaDialog open onOpenChange={(v) => { if (!v) setQuienOpen(null); }} slot={quienOpen.slot}
        versiones={versionesReparto(quienStep)} cuentas={cuentasCampana} otros={otrosCorreos} onSave={guardarReparto} />
    )}

    {/* Escribir ESTE correo con IA */}
    <Dialog open={aiOneOpen} onOpenChange={setAiOneOpen}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Escribir este correo con IA</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <p className="text-[13px] text-muted-foreground">
            Se escribe calcando los correos que mejor funcionan (el inicial o su follow-up, según la posición de este paso). Cuéntale qué vendes, a quién, tu resultado típico, qué demo puedes enseñar y, si quieres, tu enlace de reserva y quién firma. Sólo se cambia ESTE paso.
          </p>
          {aiOneRunning && (
            <div className="fe-luz on" role="status" aria-label="Funny está escribiendo el correo">
              <div className="rounded-[14px] bg-card px-4 py-3.5">
                <b className="mb-1 block text-[14px] font-bold text-foreground">Funny está escribiendo…</b>
                <TintaFunny />
              </div>
            </div>
          )}
          <Textarea
            value={aiOneContext}
            onChange={(e) => setAiOneContext(e.target.value)}
            className={aiOneRunning ? "hidden" : undefined}
            rows={5}
            placeholder="Ej.: vendemos mantenimiento informático a talleres; conseguimos que no pierdan ni un día de trabajo por averías; demo: un plan de mantenimiento hecho para su taller; reserva: https://calendly.com/..."
          />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setAiOneOpen(false)}>Cancelar</Button>
          <Button onClick={writeStepWithAI} disabled={aiOneRunning} className="gap-1.5">
            {aiOneRunning ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />} {aiOneRunning ? "Escribiendo…" : "Escribir"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    {/* Test Email Dialog */}
    <Dialog open={showTestEmail} onOpenChange={setShowTestEmail}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Enviar email de prueba</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>Cuenta de envío</Label>
            <Select value={testAccountId} onValueChange={setTestAccountId}>
              <SelectTrigger>
                <SelectValue placeholder="Seleccionar cuenta" />
              </SelectTrigger>
              <SelectContent>
                {emailAccounts.map(acc => (
                  <SelectItem key={acc.id} value={acc.id}>{acc.email}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label>Enviar a</Label>
            <Input
              value={testTo}
              onChange={e => setTestTo(e.target.value)}
              placeholder="email@ejemplo.com"
            />
            <div className="flex flex-wrap items-center gap-1 mt-1">
              <span className="text-[10px] text-muted-foreground mr-1">Rápido:</span>
              {user?.email && (
                <button type="button" onClick={() => setTestTo(user.email!)} className="text-[10px] px-1.5 py-0.5 rounded bg-muted hover:bg-muted/80 text-muted-foreground transition-colors">{user.email}</button>
              )}
              <button type="button" onClick={() => setTestTo("team@onepulso.online")} className="text-[10px] px-1.5 py-0.5 rounded bg-muted hover:bg-muted/80 text-muted-foreground transition-colors">team@onepulso.online</button>
            </div>
            <p className="text-[10px] text-muted-foreground">La prueba se envía a TI (a este correo), nunca al prospecto/lead.</p>
          </div>
          <div className="rounded-md bg-muted/50 p-3 space-y-1">
            <p className="text-xs font-medium text-muted-foreground">Vista previa</p>
            <p className="text-sm font-medium">{renderVariables(getCurrentSubject(), getTestFields()) || "<Sin asunto>"}</p>
            <p className="text-xs text-muted-foreground whitespace-pre-wrap line-clamp-4">{renderVariables(getCurrentBody(), getTestFields())}</p>
            <p className="text-[10px] text-muted-foreground mt-1">
              {testLead
                ? "Variables reemplazadas con datos de un lead real de esta campaña."
                : "Aún sin leads con datos en esta campaña — las variables sin datos se mostrarán tal cual."}
            </p>
          </div>

          {/* ── Inbox-placement (spam) test: does THIS email land in inbox or spam? ── */}
          <div className="rounded-md border border-primary/20 bg-primary/5 p-3 space-y-2">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-primary" />
              <span className="text-sm font-medium">Verificar entregabilidad (spam / bandeja)</span>
            </div>
            <p className="text-[11px] text-muted-foreground">
              Manda ESTE correo, con las variables ya cambiadas, a buzones reales de prueba y mira si cae en bandeja o en spam. Tienes la versión completa en <strong>Entregabilidad</strong>.
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="secondary" className="h-7 gap-1.5 text-xs" onClick={runPlacement} disabled={placRunning || !testAccountId}>
                {placRunning ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5" />}
                {placRunning ? "Enviando…" : "Probar entregabilidad"}
              </Button>
              {placTestId && (
                <Button size="sm" variant="outline" className="h-7 gap-1.5 text-xs" onClick={checkPlacement} disabled={placChecking}>
                  {placChecking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Eye className="h-3.5 w-3.5" />}
                  {placChecking ? "Comprobando…" : "Comprobar dónde cayó"}
                </Button>
              )}
            </div>
            {placTestId && !placResults && (
              <p className="text-[11px] text-muted-foreground">Enviado. Espera 1-2 min (el correo tarda) y pulsa "Comprobar dónde cayó".</p>
            )}
            {placResults && (
              <div className="space-y-1.5 pt-1">
                <div className="text-center">
                  <span className="text-2xl font-bold text-foreground">{placPct}%</span>
                  <span className="text-xs text-muted-foreground"> en Bandeja</span>
                </div>
                {placResults.map((r: any, i: number) => (
                  <div key={i} className="flex items-center justify-between text-xs">
                    <span className="truncate">{r.email ? <>{r.email} <span className="text-muted-foreground">({r.provider})</span></> : r.provider}</span>
                    <span className={
                      r.folder === "inbox" || r.folder === "promotions" ? "text-emerald-600 dark:text-emerald-400 font-medium"
                      : r.folder === "spam" ? "text-red-600 dark:text-red-400 font-medium"
                      : "text-amber-600 dark:text-amber-400"
                    }>
                      {r.folder === "inbox" ? "Bandeja" : r.folder === "promotions" ? "Promociones" : r.folder === "spam" ? "Spam" : r.folder === "missing" ? "Aún no llegó" : "No se pudo comprobar"}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setShowTestEmail(false)}>Cancelar</Button>
          <Button onClick={sendTestEmail} disabled={!testTo || !testAccountId || testSending} variant={!testTo || !testAccountId ? "secondary" : "default"} className="gap-1.5">
            {testSending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <SendHorizonal className="h-3.5 w-3.5" />}
            Enviar prueba
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    {/* Save Template Dialog */}
    <Dialog open={showSaveTemplate} onOpenChange={setShowSaveTemplate}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader><DialogTitle>Guardar como plantilla</DialogTitle></DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1">
            <Label>Nombre de la plantilla</Label>
            <Input value={templateName} onChange={e => setTemplateName(e.target.value)} placeholder="Ej: Follow-up estándar" />
          </div>
          <div className="rounded-md bg-muted/50 p-3 space-y-1">
            <p className="text-xs font-medium">{getCurrentSubject() || "<Sin asunto>"}</p>
            <p className="text-[10px] text-muted-foreground line-clamp-3">{getCurrentBody()}</p>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setShowSaveTemplate(false)}>Cancelar</Button>
          <Button onClick={saveTemplate} disabled={!templateName || savingTemplate} variant={!templateName ? "secondary" : "default"} className="gap-1.5">
            <Save className="h-3.5 w-3.5" /> Guardar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    {/* Load Template Dialog */}
    <Dialog open={showLoadTemplate} onOpenChange={setShowLoadTemplate}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader><DialogTitle>Cargar plantilla</DialogTitle></DialogHeader>
        {templates.length === 0 ? (
          <p className="text-sm text-muted-foreground text-center py-6">No tienes plantillas guardadas</p>
        ) : (
          <div className="space-y-2 max-h-[300px] overflow-y-auto">
            {templates.map(tpl => (
              <div key={tpl.id} className="flex items-center justify-between p-3 rounded-md border hover:bg-muted/50 transition-colors">
                <button className="flex-1 text-left" onClick={() => applyTemplate(tpl)}>
                  <p className="text-sm font-medium">{tpl.name}</p>
                  <p className="text-[10px] text-muted-foreground truncate">{tpl.subject || "<Sin asunto>"}</p>
                </button>
                <Button variant="ghost" size="icon" className="h-7 w-7 shrink-0" onClick={() => deleteTemplate(tpl.id)}>
                  <Trash2 className="h-3.5 w-3.5 text-destructive" />
                </Button>
              </div>
            ))}
          </div>
        )}
      </DialogContent>
    </Dialog>

    {/* AI Generate Dialog */}
    <Dialog open={showAiGenerate} onOpenChange={setShowAiGenerate}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            {aiGenerating ? <FunnyMini size={20} /> : <Sparkles className="h-5 w-5 text-primary" />} {aiGenerating ? "Funny está escribiendo tu secuencia" : "Crear secuencia con IA"}
          </DialogTitle>
        </DialogHeader>
        {aiGenerating && <SecuenciaFunny correos={parseInt(aiNumSteps) || 3} />}
        <div className={aiGenerating ? "hidden" : "space-y-4"}>
          <div className="space-y-2">
            <Label>Contexto de tu campaña</Label>
            <Textarea
              value={aiContext}
              onChange={e => setAiContext(e.target.value)}
              placeholder="Ej: Hacemos SEO para empresas medianas con web pero poco tráfico. Con clientes similares conseguimos entre 30 y 50 contactos más al mes. Demo: una auditoría de su web. Reserva: https://calendly.com/... Firma: Laura"
              className="min-h-[120px] text-sm"
            />
            <p className="text-xs text-muted-foreground">
              Los correos se calcan de los que mejor funcionan: un primer correo cercano y dos follow-ups cortos con tu dato y tu demo. Si no dices quién firma, firma la persona de cada buzón que envía.
            </p>
          </div>

          <div className="space-y-2">
            <Label>Número de emails en la secuencia</Label>
            <Select value={aiNumSteps} onValueChange={setAiNumSteps}>
              <SelectTrigger className="w-32">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="2">2 emails</SelectItem>
                <SelectItem value="3">3 emails</SelectItem>
                <SelectItem value="4">4 emails</SelectItem>
                <SelectItem value="5">5 emails</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {dynamicVars.length > 0 && (
            <div className="space-y-2">
              <Label>Variables a incluir</Label>
              <p className="text-xs text-muted-foreground">Selecciona las variables del CSV que la IA debe usar en los emails</p>
              <div className="flex flex-wrap gap-2">
                {dynamicVars.map(v => (
                  <label key={v.label} className="flex items-center gap-1.5 text-sm cursor-pointer">
                    <Checkbox
                      checked={aiSelectedVars.includes(v.label)}
                      onCheckedChange={(checked) => {
                        setAiSelectedVars(prev =>
                          checked ? [...prev, v.label] : prev.filter(x => x !== v.label)
                        );
                      }}
                    />
                    <code className="text-xs bg-muted px-1.5 py-0.5 rounded">{v.tag}</code>
                  </label>
                ))}
              </div>
            </div>
          )}

          {steps.length > 0 && (
            <div className="rounded-md bg-destructive/10 p-3">
              <p className="text-xs text-destructive font-medium">Esto reemplazará los {steps.length} pasos actuales de la secuencia</p>
            </div>
          )}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => setShowAiGenerate(false)}>Cancelar</Button>
          <Button onClick={generateWithAI} disabled={aiGenerating || !aiContext.trim()} variant={!aiContext.trim() ? "secondary" : "default"} className="gap-1.5">
            {aiGenerating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
            {aiGenerating ? "Escribiendo…" : "Generar secuencia"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>

    {/* Ampliar: ver el email completo sin scroll apretado */}
    <Dialog open={expandOpen} onOpenChange={setExpandOpen}>
      <DialogContent className="max-w-2xl max-h-[88vh] overflow-y-auto">
        <DialogHeader><DialogTitle className="font-display tracking-[-0.03em] text-base">Email completo</DialogTitle></DialogHeader>
        <div className={PAPER + " p-5"}>
          <p className="mb-3 border-b border-zinc-200 dark:border-[#323C52] pb-2 text-sm">
            <span className="text-zinc-500 dark:text-[#9FA9C2]">Asunto: </span>
            <span className="font-medium" dangerouslySetInnerHTML={{ __html: previewText(getCurrentSubject()) }} />
          </p>
          <div
            className="text-sm leading-relaxed [&_b]:font-semibold [&_strong]:font-semibold [&_p]:my-3 [&_p:first-child]:mt-0 [&_p:last-child]:mb-0"
            dangerouslySetInnerHTML={{ __html: previewHtml(getCurrentBody()) }}
          />
        </div>
      </DialogContent>
    </Dialog>
    </>
  );
}
