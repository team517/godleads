import { useState, useEffect, useMemo, useRef, lazy, Suspense, type ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import { Progress } from "@/components/ui/progress";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { useConfirm } from "@/hooks/useConfirm";
import { campaignsUsingAccounts } from "@/lib/account-usage";
import { Sparkles, Trash2, Loader2, TrendingUp, BarChart3, RefreshCw, Upload, Check, Minus, Plus, Search } from "lucide-react";
import { effectiveDailyLimit, sendDaysMap } from "@/lib/warmup";
import { LeadMixControl, type LeadMixValue } from "@/components/campaigns/LeadMixControl";
import { OooOptions } from "@/components/campaigns/OooOptions";
import { LAUNCH_TERMS } from "@/lib/launch-terms";
import { openChatbot } from "@/lib/chatbot-events";
import { cn } from "@/lib/utils";
import "./campaigns-design.css";

const CampaignEmailAccounts = lazy(() => import("./CampaignEmailAccounts"));

/* Opciones de la campaña con el diseño de Funnyleads (18-12-2026): secciones plegables (Cuentas de
   envío · Horario y límites · Seguimiento y entregabilidad · Respuestas y paradas · Pruebas A/B ·
   Avanzado), «Antes de lanzar» y, a la derecha, el resumen de envío y la salud de entrega calculados
   con la configuración real. Todo lo de antes sigue aquí (también el horario, que era otra pestaña). */

interface Props {
  campaignId: string;
  /** «Guardar» de la cabecera de la campaña: cada cambio del número guarda. */
  saveSignal?: number;
  /** «Antes de lanzar»: las 3 condiciones (las guarda la ficha, que es la que bloquea «Lanzar»). */
  terms?: boolean[];
  onTermsChange?: (next: boolean[]) => void;
  /** Sólo en borradores se insiste en aceptarlas (las campañas ya lanzadas no se bloquean). */
  launchHint?: boolean;
}

// Paleta para los responsables — un color bonito y distinto por nombre, asignado al crearlo.
const MANAGER_COLORS = ["#7A5AF8", "#0EA5E9", "#10B981", "#F59E0B", "#EF4444", "#EC4899", "#14B8A6", "#F97316", "#6366F1", "#84CC16"];

const DAYS = [
  { value: "mon", label: "L" }, { value: "tue", label: "M" }, { value: "wed", label: "X" }, { value: "thu", label: "J" },
  { value: "fri", label: "V" }, { value: "sat", label: "S" }, { value: "sun", label: "D" },
];
const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri"];

const TIMEZONES: { tz: string; city: string }[] = [
  { tz: "Europe/Madrid", city: "Madrid, Barcelona" },
  { tz: "Atlantic/Canary", city: "Canarias" },
  { tz: "Europe/London", city: "Londres" },
  { tz: "Europe/Lisbon", city: "Lisboa" },
  { tz: "Europe/Paris", city: "París" },
  { tz: "Europe/Berlin", city: "Berlín" },
  { tz: "UTC", city: "UTC" },
  { tz: "America/New_York", city: "Nueva York" },
  { tz: "America/Chicago", city: "Chicago" },
  { tz: "America/Denver", city: "Denver" },
  { tz: "America/Los_Angeles", city: "Los Ángeles" },
  { tz: "America/Mexico_City", city: "Ciudad de México" },
  { tz: "America/Bogota", city: "Bogotá" },
  { tz: "America/Lima", city: "Lima" },
  { tz: "America/Santiago", city: "Santiago de Chile" },
  { tz: "America/Argentina/Buenos_Aires", city: "Buenos Aires" },
  { tz: "America/Sao_Paulo", city: "São Paulo" },
  { tz: "Asia/Dubai", city: "Dubái" },
  { tz: "Asia/Tokyo", city: "Tokio" },
  { tz: "Asia/Shanghai", city: "Shanghái" },
  { tz: "Australia/Sydney", city: "Sídney" },
];

/** «(UTC+01:00) Madrid, Barcelona» con el desfase de HOY (cambia con el horario de verano). */
function tzLabel(tz: string): string {
  const city = TIMEZONES.find((t) => t.tz === tz)?.city || tz;
  try {
    const part = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "shortOffset" }).formatToParts(new Date()).find((p) => p.type === "timeZoneName")?.value || "GMT";
    const m = /GMT([+-])?(\d{1,2})?(?::(\d{2}))?/.exec(part);
    const sign = m?.[1] === "-" ? "−" : "+";
    const hh = String(m?.[2] || "0").padStart(2, "0");
    const mm = m?.[3] || "00";
    return `(UTC${sign}${hh}:${mm}) ${city}`;
  } catch { return city; }
}
const miles = (n: number) => String(Math.round(Number(n) || 0)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
const fmtH = (h: number) => `${String(h).padStart(2, "0")}:00`;

/* ── Piezas del diseño ─────────────────────────────────────────────────── */

const ICONS = {
  mail: "M3 6h18v12H3zM3 7l9 6 9-6",
  clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2",
  target: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 11.5a.5.5 0 1 0 0 1 .5.5 0 0 0 0-1z",
  stop: "M7 3h10l4 4v10l-4 4H7l-4-4V7zM9 9h6v6H9z",
  ab: "M4 18l4-12 4 12M5.5 14h5M15 6h3a3 3 0 0 1 0 6h-3zM15 12h3.5a3 3 0 0 1 0 6H15z",
  sliders: "M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0M14 4v4M8 10v4M16 16v4",
};

function Svg({ d, size = 18, sw = 2, color = "currentColor" }: { d: string; size?: number; sw?: number; color?: string }) {
  return <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke={color} strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={d} /></svg>;
}

function Section({ id, open, onToggle, icon, grad, title, sub, chip, children }: {
  id: string; open: boolean; onToggle: () => void; icon: string; grad: string; title: string; sub: string; chip?: ReactNode; children: ReactNode;
}) {
  return (
    <div className={cn("fc-sec", open && "on")} data-section={id}>
      <button type="button" className="fc-sec-h" onClick={onToggle} aria-expanded={open}>
        <span className="fc-sec-ic" style={{ background: grad }}><Svg d={icon} /></span>
        <span style={{ minWidth: 0 }}>
          <b style={{ display: "block", fontSize: 17, fontWeight: 600 }}>{title}</b>
          <span style={{ fontSize: 14, color: "var(--dk-f-71717a)" }}>{sub}</span>
        </span>
        {chip}
        <span className="fc-sec-cv"><Svg d="M6 9l6 6 6-6" /></span>
      </button>
      {open && <div className="fc-sec-b">{children}</div>}
    </div>
  );
}

function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} className={cn("fc-sw", on && "on")} onClick={() => onChange(!on)}><i /></button>
  );
}

function Toggle({ title, desc, on, onChange, children, warn }: { title: string; desc: ReactNode; on: boolean; onChange: (v: boolean) => void; children?: ReactNode; warn?: ReactNode }) {
  return (
    <div className="fc-tog" data-tour-row={title}>
      <span style={{ flex: 1, minWidth: 0 }}>
        <b>{title}</b>
        <span className="d">{desc}</span>
        {warn && <div className="fc-warn"><Svg d="M12 4l9 16H3zM12 10v4M12 17h.01" size={16} /><span>{warn}</span></div>}
        {children && <div style={{ marginTop: 12 }}>{children}</div>}
      </span>
      <Switch on={on} onChange={onChange} label={title} />
    </div>
  );
}

/** − valor + como en el diseño (también se puede escribir el número). */
function Stepper({ value, onChange, min = 0, max, step = 1, label, display }: { value: number; onChange: (v: number) => void; min?: number; max?: number; step?: number; label: string; display?: string }) {
  const clamp = (v: number) => { let n = Number.isFinite(v) ? v : min; n = Math.max(min, n); if (max != null) n = Math.min(max, n); return n; };
  return (
    <span className="fc-stp">
      <button type="button" aria-label={`Menos: ${label}`} disabled={value <= min} onClick={() => onChange(clamp(value - step))}>−</button>
      {display != null ? <b aria-label={label}>{display}</b> : (
        <input type="number" aria-label={label} value={value} onChange={(e) => onChange(clamp(parseInt(e.target.value, 10)))} />
      )}
      <button type="button" aria-label={`Más: ${label}`} disabled={max != null && value >= max} onClick={() => onChange(clamp(value + step))}>+</button>
    </span>
  );
}

function Seg<T extends string | number>({ value, options, onChange, label }: { value: T; options: { v: T; t: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="fc-seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={String(o.v)} type="button" role="radio" aria-checked={value === o.v} className={value === o.v ? "on" : ""} onClick={() => onChange(o.v)}>{o.t}</button>
      ))}
    </div>
  );
}

function Check2({ on, disabled }: { on: boolean; disabled?: boolean }) {
  return <span className={cn("fc-cb", on && "on", disabled && "dis")}><Svg d="M5 12l5 5L20 7" size={13} sw={3} /></span>;
}

function MailLogo({ email }: { email: string }) {
  const dom = String(email || "").split("@")[1] || "";
  const google = /gmail|googlemail/i.test(dom);
  const ms = /outlook|hotmail|live\.|office365|onmicrosoft/i.test(dom);
  if (google) return <img src="/brand/gmail.png" alt="" onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = "none"; }} style={{ width: 14, height: 14, objectFit: "contain" }} />;
  return (
    <span style={{ width: 14, height: 14, borderRadius: 4, background: ms ? "var(--dk-b-0a64d8)" : "var(--dk-b-1d33fd)", display: "inline-flex", alignItems: "center", justifyContent: "center", flex: "none" }}>
      <Svg d="M6 8h12v9H6zM6 8.5l6 4.5 6-4.5" size={10} sw={2.4} color="#FFFFFF" />
    </span>
  );
}

export default function CampaignOptions({ campaignId, saveSignal, terms, onTermsChange, launchHint }: Props) {
  const confirm = useConfirm();
  const navigate = useNavigate();
  const { user } = useAuth();
  const [loaded, setLoaded] = useState(false);
  const [accounts, setAccounts] = useState<any[]>([]);
  // Buzón → nombres de las OTRAS campañas donde ya envía (directo o por etiqueta), para no
  // repetir un buzón en dos campañas sin darse cuenta.
  const [usedElsewhere, setUsedElsewhere] = useState<Record<string, string[]>>({});
  const [selectedAccounts, setSelectedAccounts] = useState<string[]>([]);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const [stopOnReply, setStopOnReply] = useState(true);
  // Fuera de oficina con fecha: esperar a que vuelva (10-11-2026). Activado por defecto.
  const [oooReschedule, setOooReschedule] = useState(true);
  // 12-11-2026: margen tras la vuelta y qué hacer si no dice cuándo vuelve (0 y 0 = como antes).
  const [oooDelay, setOooDelay] = useState(0);
  const [oooNoDate, setOooNoDate] = useState(0);
  const [includeUnsubscribe, setIncludeUnsubscribe] = useState(false);
  const [unsubAll, setUnsubAll] = useState(true);
  const [unsubAccountIds, setUnsubAccountIds] = useState<string[]>([]);
  const [unsubTags, setUnsubTags] = useState<string[]>([]);
  const [dailyLimit, setDailyLimit] = useState(50);
  const [saved, setSaved] = useState(true);
  const [savedTags, setSavedTags] = useState<string[]>([]);
  const [slowRampEnabled, setSlowRampEnabled] = useState(false);
  const [slowRampMax, setSlowRampMax] = useState(2);
  const [slowRampIncrement, setSlowRampIncrement] = useState(2);
  // Horario (antes era la pestaña «Horario»): se guarda junto con el resto.
  const [sendDays, setSendDays] = useState<string[]>(WEEKDAYS);
  const [sendStartHour, setSendStartHour] = useState(9);
  const [sendEndHour, setSendEndHour] = useState(18);
  const [timezone, setTimezone] = useState("Europe/Madrid");
  const [campaignFirstSentAt, setCampaignFirstSentAt] = useState<string | null>(null);
  // AB Testing
  const [abTestEnabled, setAbTestEnabled] = useState(false);
  const [abSteps, setAbSteps] = useState<any[]>([]);
  const [abSelectedStep, setAbSelectedStep] = useState<string>("");
  const [abStats, setAbStats] = useState<any[]>([]);
  const [abLoading, setAbLoading] = useState(false);
  const [abOptimizing, setAbOptimizing] = useState(false);
  const [abRemoving, setAbRemoving] = useState(false);
  const [textOnlyEmails, setTextOnlyEmails] = useState(false);
  const [firstEmailTextOnly, setFirstEmailTextOnly] = useState(false);
  const [prioritizeNewLeads, setPrioritizeNewLeads] = useState(false);
  // Reparto del día entre primeros correos y seguimientos (mix_mode / new_lead_pct).
  const [leadMix, setLeadMix] = useState<LeadMixValue>({ mode: "off", pct: 35 });
  const [domainLimitEnabled, setDomainLimitEnabled] = useState(false);
  const [domainDailyLimit, setDomainDailyLimit] = useState(3);
  const [providerMatching, setProviderMatching] = useState(false);
  const [expertRotation, setExpertRotation] = useState(false);
  const [deduping, setDeduping] = useState(false);
  const [signatureHtml, setSignatureHtml] = useState("");
  const [sigImgUploading, setSigImgUploading] = useState(false);
  const sigImgInputRef = useRef<HTMLInputElement | null>(null);
  const [showSignaturePreview, setShowSignaturePreview] = useState(false);
  const [breakThreadAfter, setBreakThreadAfter] = useState(0);
  // Leads de la campaña para el resumen: total, sin primer correo y en secuencia.
  const [leadCounts, setLeadCounts] = useState<{ total: number; pending: number; inProgress: number } | null>(null);
  // Secciones abiertas (todas, como en el diseño) y desplegables.
  const [open, setOpen] = useState<Record<string, boolean>>({ cuentas: true, horario: true, track: true, resp: true, ab: true, adv: true });
  const toggleSec = (k: string) => setOpen((o) => ({ ...o, [k]: !o[k] }));
  const [accOpen, setAccOpen] = useState(false);
  const [accQuery, setAccQuery] = useState("");
  const [tzOpen, setTzOpen] = useState(false);
  const [showPerAccount, setShowPerAccount] = useState(false);
  const accBoxRef = useRef<HTMLDivElement>(null);
  const tzBoxRef = useRef<HTMLDivElement>(null);

  // Cerrar los desplegables al pulsar fuera.
  useEffect(() => {
    if (!accOpen && !tzOpen) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (accOpen && accBoxRef.current && !accBoxRef.current.contains(t)) setAccOpen(false);
      if (tzOpen && tzBoxRef.current && !tzBoxRef.current.contains(t)) setTzOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    return () => document.removeEventListener("mousedown", onDown);
  }, [accOpen, tzOpen]);

  // Upload an image to Storage and insert a hosted <img> into the campaign signature HTML. A hosted
  // https URL renders in email (Gmail blocks data: URIs); the campaign engine keeps signature images
  // (sanitizeSignatureRich) so the logo lands as designed at the end of every email of this campaign.
  const uploadSigImage = async (file: File) => {
    if (!file.type.startsWith("image/")) { toast.error("Sube una imagen (PNG, JPG…)"); return; }
    if (file.size > 2 * 1024 * 1024) { toast.error(`"${file.name}" supera 2 MB — usa una imagen más pequeña`); return; }
    setSigImgUploading(true);
    try {
      const safe = file.name.replace(/[^\w.\-]+/g, "_").slice(0, 80) || "logo";
      const path = `signatures/${crypto.randomUUID()}-${safe}`;
      const { error: upErr } = await supabase.storage.from("godtube-media").upload(path, file, { contentType: file.type, upsert: false });
      if (upErr) throw upErr;
      const url = supabase.storage.from("godtube-media").getPublicUrl(path).data.publicUrl;
      const imgTag = `<img src="${url}" alt="" style="max-width:180px;height:auto;display:block;margin-top:8px" />`;
      setSignatureHtml(prev => (prev.trim() ? `${prev}\n${imgTag}` : imgTag)); markDirty();
      toast.success("Imagen añadida a la firma");
    } catch (e: any) { toast.error(`No se pudo subir la imagen: ${e?.message || e}`); }
    finally { setSigImgUploading(false); if (sigImgInputRef.current) sigImgInputRef.current.value = ""; }
  };

  const handleCrossCampaignDedup = async () => {
    if (!user) return;
    setDeduping(true);
    try {
      // Get ALL leads in this campaign (paged — a single select is capped at 1000 rows, so a
      // big campaign only ever deduped an arbitrary ~10% slice).
      const thisLeads: { id: string; lead_id: string }[] = [];
      for (let off = 0; ; off += 1000) {
        const { data } = await supabase.from("campaign_leads").select("id, lead_id").eq("campaign_id", campaignId).range(off, off + 999);
        if (!data?.length) break;
        thisLeads.push(...(data as any[]));
        if (data.length < 1000) break;
      }
      if (!thisLeads.length) { toast.info("No hay leads en esta campaña"); setDeduping(false); return; }

      // Which of THOSE lead_ids also appear in another campaign? Query by this campaign's ids in
      // chunks (bounded) instead of pulling EVERY other campaign_leads row (also 1000-capped).
      const otherLeadIds = new Set<string>();
      const thisLeadIds = [...new Set(thisLeads.map((l) => l.lead_id))];
      for (let i = 0; i < thisLeadIds.length; i += 300) {
        const chunk = thisLeadIds.slice(i, i + 300);
        const { data } = await supabase.from("campaign_leads").select("lead_id").neq("campaign_id", campaignId).in("lead_id", chunk);
        for (const r of (data || [])) otherLeadIds.add((r as any).lead_id);
      }
      const duplicates = thisLeads.filter(cl => otherLeadIds.has(cl.lead_id));

      if (!duplicates.length) {
        toast.success("No se encontraron leads duplicados entre campañas");
        setDeduping(false);
        return;
      }

      const ok = await confirm({
        title: "Eliminar leads duplicados",
        description: `Se encontraron ${duplicates.length} lead(s) que están en otras campañas. ¿Eliminarlos de ESTA campaña?`,
        confirmText: "Eliminar",
        destructive: true,
      });
      if (!ok) {
        setDeduping(false);
        return;
      }

      const ids = duplicates.map(d => d.id);
      for (let i = 0; i < ids.length; i += 500) {
        await supabase.from("campaign_leads").delete().in("id", ids.slice(i, i + 500));
      }
      toast.success(`${duplicates.length} leads duplicados eliminados de esta campaña`);
    } catch (err: any) {
      toast.error(err.message);
    }
    setDeduping(false);
  };

  // ── Responsables ("quién se encarga") ──
  const [managers, setManagers] = useState<{ id: string; name: string; color: string }[]>([]);
  const [managerId, setManagerId] = useState<string | null>(null);
  const [newManagerName, setNewManagerName] = useState("");
  const [creatingManager, setCreatingManager] = useState(false);

  // ── Cliente al que pertenece la campaña ──
  // Los clientes se crean en /clientes (consumen plaza de plan); aquí solo se elige
  // uno. `client_id` se guarda con el resto de opciones (update normal, la RLS de
  // campaigns ya permite al dueño editar su campaña).
  const [clients, setClients] = useState<{ id: string; name: string }[]>([]);
  const [clientId, setClientId] = useState<string | null>(null);

  const createManager = async () => {
    const name = newManagerName.trim();
    if (!name || !user) return;
    if (managers.some((m) => m.name.toLowerCase() === name.toLowerCase())) { toast.error("Ese nombre ya existe"); return; }
    setCreatingManager(true);
    const color = MANAGER_COLORS[managers.length % MANAGER_COLORS.length];
    const { data, error } = await (supabase as any).from("campaign_managers")
      .insert({ user_id: user.id, name, color }).select("id, name, color").single();
    setCreatingManager(false);
    if (error) { toast.error("No se pudo crear: " + error.message); return; }
    setManagers((prev) => [...prev, data].sort((a, b) => a.name.localeCompare(b.name)));
    setNewManagerName("");
    // Asignarlo directamente a esta campaña — es lo que se espera al crearlo desde aquí.
    setManagerId(data.id);
    markDirty();
    toast.success("Responsable «" + name + "» creado");
  };

  const deleteManager = async (id: string) => {
    const m = managers.find((x) => x.id === id);
    const { error } = await (supabase as any).from("campaign_managers").delete().eq("id", id);
    if (error) { toast.error("No se pudo eliminar: " + error.message); return; }
    setManagers((prev) => prev.filter((x) => x.id !== id));
    if (managerId === id) { setManagerId(null); markDirty(); }
    toast.success("«" + (m?.name || "Responsable") + "» eliminado");
  };

  const allTags = useMemo(() => {
    const tags = new Set<string>();
    savedTags.forEach((t) => tags.add(t));               // tags creados en Cuentas de email
    accounts.forEach(a => (a.tags || []).forEach((t: string) => tags.add(t)));
    return Array.from(tags).sort();
  }, [accounts, savedTags]);

  const tagAccountIds = useMemo(() => {
    const ids = new Set<string>();
    accounts.forEach(a => {
      if ((a.tags || []).some((t: string) => selectedTags.includes(t))) ids.add(a.id);
    });
    return ids;
  }, [accounts, selectedTags]);

  useEffect(() => {
    const load = async () => {
      if (!user) return;
      const [accRes, caRes, campRes, stepsRes, tagsRes, mgrRes, cliRes, otherCampRes] = await Promise.all([
        // warmup_day = el envío del día 1 de la rampa. Sin él, la capacidad se calculaba como si cada
        // cuenta empezara en 1 al día (11-11-2026: "Hoy la capacidad de tus cuentas es 7" con 7
        // buzones que empiezan en 29).
        supabase.from("email_accounts").select("id, email, status, tags, sent_today, daily_limit, warmup_enabled, warmup_started_at, warmup_day, warmup_increment, warmup_limit").eq("user_id", user.id),
        supabase.from("campaign_accounts").select("account_id").eq("campaign_id", campaignId),
        supabase.from("campaigns").select("*").eq("id", campaignId).single(),
        supabase.from("campaign_steps").select("id, step_order, subject").eq("campaign_id", campaignId).order("step_order"),
        supabase.from("email_tags").select("name").eq("user_id", user.id).order("name"),
        (supabase as any).from("campaign_managers").select("id, name, color").eq("user_id", user.id).order("name"),
        (supabase as any).from("clients").select("id, name").eq("owner_user_id", user.id).is("archived_at", null).order("name"),
        supabase.from("campaigns").select("id, name, status, account_tags").eq("user_id", user.id).neq("id", campaignId),
      ]);
      const otherCampaigns = (otherCampRes.data || []) as { id: string; name: string; status: string; account_tags: string[] | null }[];
      setSavedTags((tagsRes.data || []).map((t: any) => t.name));
      {
        // En qué otras campañas está cada buzón: asignación directa (campaign_accounts, en tandas
        // de 100 campañas para no pasar el límite de la URL) + por etiqueta (tags ∩ account_tags).
        const ids = otherCampaigns.map((c) => c.id);
        const links: { campaign_id: string; account_id: string }[] = [];
        for (let i = 0; i < ids.length; i += 100) {
          const { data } = await supabase.from("campaign_accounts").select("campaign_id, account_id").in("campaign_id", ids.slice(i, i + 100));
          links.push(...((data || []) as { campaign_id: string; account_id: string }[]));
        }
        setUsedElsewhere(campaignsUsingAccounts((accRes.data || []) as any[], otherCampaigns, links));
      }
      setManagers((mgrRes.data as any) || []);
      setClients((cliRes.data as any) || []);
      {
        // Días de envío REALES por cuenta (misma cuenta que el motor); se adjuntan
        // a cada cuenta para que el warm-up no se calcule por calendario.
        let realDays: Record<string, number> = {};
        try {
          const { data: sd } = await (supabase as any).rpc("my_account_sending_days");
          realDays = sendDaysMap(sd);
        } catch { /* si falla, se asume 0 días: el escalón inicial */ }
        // TODAS las cuentas, también las que ahora no funcionan (15-10-2026): se pueden añadir a
        // la campaña igual y empiezan a enviar en cuanto se reconectan. Las que funcionan, primero.
        const rank = (a: any) => (a.status === "connected" ? 0 : 1);
        setAccounts((accRes.data || [])
          .map((a: any) => ({ ...a, _sendDays: realDays[a.id] ?? 0 }))
          .sort((a: any, b: any) => rank(a) - rank(b) || String(a.email).localeCompare(String(b.email))));
      }
      setSelectedAccounts((caRes.data || []).map((r: any) => r.account_id));
      const steps = stepsRes.data || [];
      setAbSteps(steps);
      if (steps.length && !abSelectedStep) setAbSelectedStep(steps[0].id);
      if (campRes.data) {
        const d = campRes.data as any;
        setDailyLimit(d.daily_limit && d.daily_limit > 0 ? d.daily_limit : 0); // 0 = auto
        setStopOnReply(d.stop_on_reply ?? true);
        setOooReschedule(d.ooo_reschedule ?? true);
        setOooDelay(Number(d.ooo_delay_days ?? 0) || 0);
        setOooNoDate(Number(d.ooo_no_date_days ?? 0) || 0);
        setIncludeUnsubscribe(d.include_unsubscribe ?? false);
        setUnsubAll(d.unsubscribe_all ?? true);
        setUnsubAccountIds(d.unsubscribe_account_ids || []);
        setUnsubTags(d.unsubscribe_account_tags || []);
        setSelectedTags(d.account_tags || []);
        setSlowRampEnabled(d.slow_ramp_enabled ?? false);
        setSlowRampMax(d.slow_ramp_max ?? 2);
        setSlowRampIncrement(d.slow_ramp_increment ?? 2);
        setSendDays(d.send_days || WEEKDAYS);
        // First actual send anchors the campaign slow ramp (same as the backend).
        supabase.from("sent_emails").select("sent_at").eq("campaign_id", campaignId).eq("status", "sent")
          .order("sent_at", { ascending: true }).limit(1)
          .then(({ data }) => setCampaignFirstSentAt(data?.[0]?.sent_at || null));
        setSendStartHour(d.send_start_hour ?? 9);
        setSendEndHour(d.send_end_hour ?? 18);
        setTimezone(d.timezone || "UTC");
        setAbTestEnabled(d.ab_test_enabled ?? false);
        setTextOnlyEmails(d.text_only_emails ?? false);
        setFirstEmailTextOnly(d.first_email_text_only ?? false);
        setPrioritizeNewLeads(d.prioritize_new_leads ?? false);
        setLeadMix({
          mode: d.mix_mode === "auto" || d.mix_mode === "manual" ? d.mix_mode : "off",
          pct: Number.isFinite(Number(d.new_lead_pct)) ? Number(d.new_lead_pct) : 35,
        });
        setDomainLimitEnabled(d.domain_limit_enabled ?? false);
        setDomainDailyLimit(d.domain_daily_limit ?? 3);
        setProviderMatching(d.provider_matching ?? false);
        setExpertRotation(d.expert_rotation ?? false);
        setSignatureHtml(d.signature_html ?? "");
        setBreakThreadAfter(d.break_thread_after ?? 0);
        setManagerId(d.manager_id ?? null);
        setClientId(d.client_id ?? null);
      }
      setSaved(true);
      setLoaded(true); // ya hay datos reales: a partir de aquí «Guardar» no pisa nada con valores por defecto
      // Recuentos para el resumen (sólo COUNT, sin bajar filas).
      const cnt = (q: any) => q.then((r: any) => (r.error ? null : r.count ?? 0));
      const base = () => supabase.from("campaign_leads").select("id", { count: "exact", head: true }).eq("campaign_id", campaignId);
      const [total, pending, inProgress] = await Promise.all([cnt(base()), cnt(base().eq("status", "pending")), cnt(base().eq("status", "in_progress"))]);
      if (total != null) setLeadCounts({ total, pending: pending ?? 0, inProgress: inProgress ?? 0 });
    };
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaignId, user]);

  const toggleAccount = async (accountId: string) => {
    if (selectedAccounts.includes(accountId)) {
      const { error } = await supabase.from("campaign_accounts").delete().eq("campaign_id", campaignId).eq("account_id", accountId);
      if (error) { toast.error(`No se pudo quitar la cuenta: ${error.message}`); return; }
      setSelectedAccounts(prev => prev.filter(a => a !== accountId));
    } else {
      const { error } = await supabase.from("campaign_accounts").insert({ campaign_id: campaignId, account_id: accountId });
      if (error) { toast.error(`No se pudo añadir la cuenta: ${error.message}`); return; }
      setSelectedAccounts(prev => [...prev, accountId]);
    }
  };

  const selectAllAccounts = async () => {
    const missing = accounts.filter((a) => !selectedAccounts.includes(a.id) && !tagAccountIds.has(a.id)).map((a) => a.id);
    if (!missing.length) return;
    const { error } = await supabase.from("campaign_accounts").insert(missing.map((id) => ({ campaign_id: campaignId, account_id: id })));
    if (error) { toast.error(`No se pudieron añadir las cuentas: ${error.message}`); return; }
    setSelectedAccounts((prev) => [...prev, ...missing]);
  };

  const toggleTag = (tag: string) => {
    setSelectedTags(prev => prev.includes(tag) ? prev.filter(t => t !== tag) : [...prev, tag]);
    setSaved(false);
  };

  const markDirty = () => setSaved(false);

  const save = async () => {
    // Antes de cargar la campaña, el estado tiene valores por defecto: guardar ahí la pisaría.
    if (!loaded) { toast.message("Espera un momento: aún se están cargando las opciones."); return; }
    const { error } = await supabase.from("campaigns").update({
      // Persist as-is: >0 = manual ceiling, 0 = AUTO (backend tracks account capacity).
      daily_limit: dailyLimit > 0 ? dailyLimit : 0,
      stop_on_reply: stopOnReply,
      ooo_reschedule: oooReschedule,
      ooo_delay_days: oooDelay,
      ooo_no_date_days: oooNoDate,
      include_unsubscribe: includeUnsubscribe,
      unsubscribe_all: unsubAll,
      unsubscribe_account_ids: unsubAccountIds,
      unsubscribe_account_tags: unsubTags,
      account_tags: selectedTags,
      slow_ramp_enabled: slowRampEnabled,
      slow_ramp_max: slowRampMax,
      slow_ramp_increment: slowRampIncrement,
      ab_test_enabled: abTestEnabled,
      text_only_emails: textOnlyEmails,
      first_email_text_only: firstEmailTextOnly,
      prioritize_new_leads: prioritizeNewLeads,
      mix_mode: leadMix.mode,
      new_lead_pct: Math.max(0, Math.min(100, Math.round(leadMix.pct))),
      domain_limit_enabled: domainLimitEnabled,
      domain_daily_limit: domainDailyLimit,
      provider_matching: providerMatching,
      expert_rotation: expertRotation,
      signature_html: signatureHtml,
      break_thread_after: breakThreadAfter,
      manager_id: managerId,
      client_id: clientId,
      // Horario (antes en su propia pestaña).
      send_start_hour: sendStartHour,
      send_end_hour: sendEndHour,
      timezone,
      send_days: sendDays,
    } as any).eq("id", campaignId);
    // Only confirm when the DB actually accepted the update — otherwise a failed
    // save used to still show "guardadas" and the options were silently lost.
    if (error) {
      toast.error(`No se pudieron guardar las opciones: ${error.message}`);
      return;
    }
    setSaved(true);
    toast.success("Opciones guardadas");
  };

  // «Guardar» de la cabecera.
  const lastSignal = useRef(saveSignal ?? 0);
  useEffect(() => {
    if (saveSignal == null || saveSignal === lastSignal.current) return;
    lastSignal.current = saveSignal;
    void save();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saveSignal]);

  const abCall = async (action: "get_stats" | "optimize" | "remove_worst", stepId: string) => {
    const { data: { session } } = await supabase.auth.getSession();
    const resp = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/ab-test-optimize`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${session?.access_token}` },
      body: JSON.stringify({ campaign_id: campaignId, step_id: stepId, action }),
    });
    return resp.json();
  };

  const loadAbStats = async (stepId: string) => {
    if (!stepId) return;
    setAbLoading(true);
    try {
      const result = await abCall("get_stats", stepId);
      if (result.error) toast.error(result.error);
      else setAbStats(result.variantStats || []);
    } catch (e: any) { toast.error(e.message); }
    setAbLoading(false);
  };

  const handleOptimize = async () => {
    if (!abSelectedStep) return;
    setAbOptimizing(true);
    try {
      const result = await abCall("optimize", abSelectedStep);
      if (result.error) toast.error(result.error);
      else {
        toast.success(`${result.added} variante(s) nueva(s) creada(s) con IA`);
        loadAbStats(abSelectedStep);
      }
    } catch (e: any) { toast.error(e.message); }
    setAbOptimizing(false);
  };

  const handleRemoveWorst = async () => {
    if (!abSelectedStep) return;
    setAbRemoving(true);
    try {
      const result = await abCall("remove_worst", abSelectedStep);
      if (result.error) toast.error(result.error);
      else {
        toast.success(result.message);
        loadAbStats(abSelectedStep);
      }
    } catch (e: any) { toast.error(e.message); }
    setAbRemoving(false);
  };

  useEffect(() => {
    if (abSelectedStep && abTestEnabled) loadAbStats(abSelectedStep);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [abSelectedStep, abTestEnabled]);

  const rampInfo = (() => {
    if (!slowRampEnabled) return null;
    // Anchor to first ACTUAL send (matches backend rampDaysActive). Never sent → day 0.
    // Count only SENDING days (skip weekends / non-send days) and EXCLUDE today —
    // exactly like the backend's countSendingDays — so the shown limit matches what
    // actually gets sent (a raw calendar-day count over-counted weekends).
    const anchor = campaignFirstSentAt ? new Date(campaignFirstSentAt) : null;
    let days = 0;
    if (anchor) {
      const DAY_ABBR = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
      const active = sendDays.length ? sendDays : WEEKDAYS;
      const d = new Date(anchor); d.setHours(0, 0, 0, 0);
      const end = new Date(); end.setHours(0, 0, 0, 0);
      let guard = 0;
      while (d < end && guard++ < 400) {
        if (active.includes(DAY_ABBR[d.getDay()])) days++;
        d.setDate(d.getDate() + 1);
      }
    }
    return { days, eff: slowRampMax + days * slowRampIncrement };
  })();

  // Accounts actually used by this campaign (selected directly or via tag).
  const usedAccounts = useMemo(
    () => accounts.filter((a: any) => selectedAccounts.includes(a.id) || tagAccountIds.has(a.id)),
    [accounts, selectedAccounts, tagAccountIds],
  );

  // Límite diario efectivo por cuenta = el menor entre el daily_limit, el warm-up de
  // la cuenta y el arranque lento de la campaña. Calca process-campaign-queue.
  // getEffectiveLimit: el warm-up sube por DÍAS DE ENVÍO REALES (acc._sendDays del
  // RPC), no por calendario — sin campaña activa o en día sin envío, no sube.
  const effLimitFor = (acc: any) => {
    const r = effectiveDailyLimit(acc, acc?._sendDays);
    let limit = r.limit;
    if (rampInfo) limit = Math.min(limit, rampInfo.eff);
    return { limit, accRampDay: r.accRampDay, warming: r.warming };
  };
  // Capacidad: sólo las que envían de verdad (el motor no usa las que no están conectadas).
  const liveUsedAccounts = usedAccounts.filter((a: any) => a.status === "connected");
  const downUsedAccounts = usedAccounts.filter((a: any) => a.status !== "connected");
  const sentTodayTotal = liveUsedAccounts.reduce((s: number, a: any) => s + (a.sent_today || 0), 0);
  const capacityToday = liveUsedAccounts.reduce((s: number, a: any) => s + effLimitFor(a).limit, 0);

  // Sending rhythm — same formula the backend uses to pace this campaign.
  const windowMinutes = Math.max(60, (sendEndHour - sendStartHour) * 60);
  const quotaPerAccount = usedAccounts.length > 0 ? capacityToday / usedAccounts.length : 0;
  const intervalPerAccountMin = quotaPerAccount > 0 ? Math.round(windowMinutes / quotaPerAccount) : 0;
  const fmtInterval = (m: number) => (m <= 0 ? "—" : m < 60 ? `${m} min` : `${Math.floor(m / 60)}h ${m % 60 ? (m % 60) + "min" : ""}`.trim());

  // AUTO (dailyLimit <= 0): sigue la capacidad de las cuentas. MANUAL: tope fijo que nunca se pasa.
  const autoLimit = !(dailyLimit > 0);
  const capDay = autoLimit ? capacityToday : Math.min(dailyLimit, capacityToday);

  // «Termina en»: estimación con los leads que faltan (sin primer correo × pasos, y los que están
  // en secuencia × la mitad de los pasos que quedan), al ritmo de hoy y en días de envío.
  const stepsN = Math.max(1, abSteps.length);
  const remainingSends = leadCounts ? leadCounts.pending * stepsN + leadCounts.inProgress * Math.ceil((stepsN - 1) / 2) : null;
  const sendDaysN = Math.max(1, sendDays.length);
  const endDays = remainingSends == null ? null : remainingSends === 0 ? 0 : capDay > 0 ? Math.ceil((remainingSends / capDay) * (7 / sendDaysN)) : null;

  // Modo del horario: Horario de oficina (L–V 9–18), Todo el día (todos los días 0–23) o Personalizado.
  const isOffice = sendStartHour === 9 && sendEndHour === 18 && sendDays.length === 5 && WEEKDAYS.every((d) => sendDays.includes(d));
  const isAllDay = sendStartHour === 0 && sendEndHour === 23 && sendDays.length === 7;
  const sendMode: "office" | "all" | "custom" = isOffice ? "office" : isAllDay ? "all" : "custom";
  const pickMode = (m: "office" | "all" | "custom") => {
    if (m === "office") { setSendStartHour(9); setSendEndHour(18); setSendDays(WEEKDAYS); }
    else if (m === "all") { setSendStartHour(0); setSendEndHour(23); setSendDays(DAYS.map((d) => d.value)); }
    else if (sendMode !== "custom") { setSendStartHour(8); setSendEndHour(14); }
    markDirty();
  };
  const sendHint = sendMode === "office" ? "De lunes a viernes en horario laboral, en la zona horaria elegida."
    : sendMode === "all" ? "Envía a cualquier hora, todos los días (no recomendado en B2B)."
    : "Tú decides días y horas.";

  // Salud de entrega: con la configuración real (sin inventar nada que no exista en la campaña).
  const perAccount = liveUsedAccounts.length ? capDay / liveUsedAccounts.length : 0;
  const warmingUsed = liveUsedAccounts.filter((a: any) => effLimitFor(a).warming);
  let score = 100;
  if (usedAccounts.length === 0) score -= 30;
  if (downUsedAccounts.length) score -= Math.min(20, 10 * downUsedAccounts.length);
  if (!includeUnsubscribe) score -= 8;
  if (!textOnlyEmails && !firstEmailTextOnly) score -= 4;
  if (!stopOnReply) score -= 6;
  if (perAccount > 45) score -= 8;
  score = Math.max(30, score);
  const scoreColor = score >= 85 ? "var(--dk-f-16a34a)" : score >= 70 ? "var(--dk-f-d97706)" : "var(--dk-f-dc2626)";
  const scoreTxt = score >= 85 ? "Excelente" : score >= 70 ? "Mejorable" : "En riesgo";
  const tips: { t: string; c: string }[] = [];
  if (usedAccounts.length === 0) tips.push({ t: "Elige al menos una cuenta de envío.", c: "var(--dk-f-dc2626)" });
  if (downUsedAccounts.length) tips.push({ t: `${downUsedAccounts.length === 1 ? downUsedAccounts[0].email + " no funciona" : downUsedAccounts.length + " cuentas no funcionan"} ahora: revísalas en Cuentas de email.`, c: "var(--dk-f-d97706)" });
  if (warmingUsed.length) tips.push({ t: `${warmingUsed.length === 1 ? warmingUsed[0].email + " aún se está calentando" : warmingUsed.length + " cuentas aún se están calentando"}: envían menos cada día hasta su límite.`, c: "var(--dk-f-d97706)" });
  if (perAccount > 45) tips.push({ t: `Unos ${Math.round(perAccount)} emails por cuenta al día: mejor no pasar de 40.`, c: "var(--dk-f-d97706)" });
  if (!includeUnsubscribe) tips.push({ t: "Activa el enlace de baja: lo piden en España y la UE.", c: "var(--dk-f-dc2626)" });
  if (includeUnsubscribe) tips.push({ t: "Enlace de baja incluido.", c: "var(--dk-f-16a34a)" });
  if (textOnlyEmails) tips.push({ t: "Texto plano: parece escrito a mano.", c: "var(--dk-f-16a34a)" });
  else if (firstEmailTextOnly) tips.push({ t: "Primer email en texto plano: entra mejor en la bandeja.", c: "var(--dk-f-16a34a)" });
  if (stopOnReply) tips.push({ t: "La secuencia para cuando el lead responde.", c: "var(--dk-f-16a34a)" });
  const tipsShown = tips.slice(0, 4);
  const nLive = liveUsedAccounts.length;
  const advice = nLive === 0
    ? "elige al menos una cuenta conectada para que la campaña pueda enviar."
    : `con ${nLive} ${nLive === 1 ? "cuenta" : "cuentas"}, no pases de ${nLive * 40} emails al día (40 por cuenta).`;

  const termsList = terms ?? LAUNCH_TERMS.map(() => false);
  const termsAccepted = termsList.filter(Boolean).length;

  const q = accQuery.trim().toLowerCase();
  const accountsShown = q ? accounts.filter((a) => String(a.email).toLowerCase().includes(q)) : accounts;

  return (
    <div className="fc-px" style={{ paddingTop: 22, paddingBottom: 40, display: "flex", gap: 24, alignItems: "flex-start", flexWrap: "wrap" }}>
      <div style={{ flex: "1 1 560px", minWidth: 0, maxWidth: 900, display: "flex", flexDirection: "column", gap: 14 }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 26, fontWeight: 700, letterSpacing: "-.02em" }}>Opciones de la campaña</h1>
          <div style={{ fontSize: 15, color: "var(--dk-f-71717a)", marginTop: 2 }}>Configura cómo, cuándo y desde dónde se envía antes de lanzar</div>
        </div>

        {/* ── CUENTAS DE ENVÍO ── */}
        <Section id="cuentas" open={open.cuentas} onToggle={() => toggleSec("cuentas")} icon={ICONS.mail} grad="linear-gradient(135deg,#1D33FD,#4F5BFF)"
          title="Cuentas de envío" sub="Elige desde qué cuentas salen los emails"
          chip={<span className="fc-chip" style={{ marginLeft: 8 }}>{usedAccounts.length} {usedAccounts.length === 1 ? "cuenta" : "cuentas"}</span>}>
          <div style={{ position: "relative" }} ref={accBoxRef}>
            <div role="button" tabIndex={0} className="fc-sel" aria-expanded={accOpen} aria-label="Elegir cuentas de envío"
              onClick={() => { setAccOpen((v) => !v); setTzOpen(false); }}
              onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); setAccOpen((v) => !v); } }}>
              {usedAccounts.map((a: any) => {
                const viaTag = tagAccountIds.has(a.id) && !selectedAccounts.includes(a.id);
                return (
                  <span key={a.id} className="fc-tag" title={viaTag ? "Incluida por su etiqueta" : a.status !== "connected" ? "Ahora no puede enviar: envía en cuanto se reconecte" : undefined}
                    style={a.status !== "connected" ? { background: "var(--dk-b-fff4e5)", borderColor: "var(--dk-l-fde2b8)", color: "var(--dk-f-92400e)" } : undefined}>
                    <MailLogo email={a.email} />
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{a.email}</span>
                    {viaTag ? <span style={{ fontSize: 11, fontWeight: 600, opacity: .7 }}>etiqueta</span> : (
                      <button type="button" className="fc-tag-x" aria-label={`Quitar ${a.email}`} onClick={(e) => { e.stopPropagation(); void toggleAccount(a.id); }}>
                        <Svg d="M6 6l12 12M18 6L6 18" size={13} sw={2.4} />
                      </button>
                    )}
                  </span>
                );
              })}
              {usedAccounts.length === 0 && <span style={{ color: "var(--dk-f-a1a1aa)" }}>{accounts.length ? "Elige una o varias cuentas para enviar" : "Aún no tienes cuentas de email conectadas"}</span>}
              <span style={{ marginLeft: "auto", color: "var(--dk-f-71717a)", display: "flex" }}><Svg d="M6 9l6 6 6-6" /></span>
            </div>
            {accOpen && (
              <div className="fc-dd">
                <div style={{ display: "flex", alignItems: "center", gap: 8, border: "1px solid var(--dk-l-e4e4ef)", borderRadius: 10, padding: "8px 10px", margin: "4px 4px 6px", color: "var(--dk-f-71717a)" }}>
                  <Search className="h-4 w-4 shrink-0" />
                  <input autoFocus value={accQuery} onChange={(e) => setAccQuery(e.target.value)} placeholder="Buscar cuenta" aria-label="Buscar cuenta"
                    style={{ flex: 1, minWidth: 0, border: 0, outline: "none", font: "inherit", fontSize: 14, background: "transparent", color: "var(--dk-f-18181b)" }} />
                  <button type="button" onClick={() => void selectAllAccounts()} style={{ marginLeft: "auto", border: 0, background: "transparent", font: "inherit", fontSize: 13, fontWeight: 700, color: "var(--dk-f-1d33fd)", cursor: "pointer" }}>Todas</button>
                </div>
                {accountsShown.length === 0 && <p style={{ padding: "10px 12px", fontSize: 13.5, color: "var(--dk-f-71717a)" }}>{accounts.length ? "Ninguna cuenta coincide." : "No hay cuentas. Conéctalas en Cuentas de email."}</p>}
                {accountsShown.map((acc: any) => {
                  const fromTag = tagAccountIds.has(acc.id);
                  const checked = selectedAccounts.includes(acc.id) || fromTag;
                  const { limit, warming } = effLimitFor(acc);
                  const ok = acc.status === "connected";
                  const hc = !ok ? "var(--dk-f-dc2626)" : warming ? "var(--dk-f-d97706)" : "var(--dk-f-16a34a)";
                  const others = usedElsewhere[acc.id] || [];
                  return (
                    <button key={acc.id} type="button" className="fc-opt" disabled={fromTag} onClick={() => void toggleAccount(acc.id)}
                      title={fromTag ? "Incluida por una etiqueta elegida: quita la etiqueta para quitarla" : others.length ? `Este buzón ya envía en: ${others.join(", ")}` : undefined}>
                      <Check2 on={checked} disabled={fromTag} />
                      <MailLogo email={acc.email} />
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <b style={{ display: "block", fontSize: 14.5, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{acc.email}</b>
                        <span style={{ fontSize: 12.5, color: "var(--dk-f-71717a)" }}>
                          {limit} emails/día{fromTag ? " · por etiqueta" : ""}{others.length ? ` · también en ${others.join(", ")}` : ""}{(acc.tags || []).length ? ` · ${(acc.tags || []).join(", ")}` : ""}
                        </span>
                      </span>
                      <span style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, fontWeight: 700, color: hc, whiteSpace: "nowrap" }}>
                        <span style={{ width: 8, height: 8, borderRadius: 99, background: hc, display: "block" }} />
                        {!ok ? (acc.status === "error" || acc.status === "auth_failed" ? "Con error" : "Sin conectar") : warming ? "Calentando" : "Lista"}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          {allTags.length > 0 && (
            <div>
              <span className="fc-lbl">Por etiqueta</span>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {allTags.map((tag) => {
                  const inTag = accounts.filter((a) => (a.tags || []).includes(tag));
                  const live = inTag.filter((a) => a.status === "connected").length;
                  const on = selectedTags.includes(tag);
                  return (
                    <button key={tag} type="button" className={cn("fc-add", on && "on")} style={{ padding: "6px 11px", fontSize: 13 }} onClick={() => toggleTag(tag)}
                      title={live < inTag.length ? `${inTag.length} cuentas · ${live} funcionando ahora` : undefined}>
                      {on && <Check className="h-3.5 w-3.5" />}{tag} <span style={{ color: "var(--dk-f-71717a)", fontWeight: 500 }}>({inTag.length}{live < inTag.length ? ` · ${live} activas` : ""})</span>
                    </button>
                  );
                })}
              </div>
              {selectedTags.some((t) => accounts.filter((a) => (a.tags || []).includes(t)).length === 0) && (
                <span className="fc-note" style={{ color: "var(--dk-f-92400e)" }}>Esa etiqueta no está en ninguna cuenta todavía. Asígnala en Cuentas de email para que se incluyan aquí.</span>
              )}
            </div>
          )}

          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
            <button type="button" className="fc-add" onClick={() => openChatbot("Quiero conseguir más cuentas de envío para mis campañas.")}>
              <Svg d="M12 5v14M5 12h14" size={16} />Conseguir más cuentas
            </button>
            <button type="button" className="fc-add" onClick={() => navigate("/email-accounts")}>
              <Svg d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" size={16} />Conectar cuenta propia
            </button>
            <span style={{ marginLeft: "auto", fontSize: 13.5, color: "var(--dk-f-71717a)" }}>Capacidad: {capacityToday} emails/día entre {liveUsedAccounts.length} {liveUsedAccounts.length === 1 ? "cuenta" : "cuentas"}</span>
          </div>

          <Toggle title="Rotar las cuentas automáticamente" desc="Funny reparte los envíos entre dominios y cuentas según su salud para mantener alta la reputación de todas."
            on={expertRotation} onChange={(v) => { setExpertRotation(v); markDirty(); }} />

          <div>
            <button type="button" className="fc-add" onClick={() => setShowPerAccount((v) => !v)} aria-expanded={showPerAccount}>
              <BarChart3 className="h-4 w-4" /> {showPerAccount ? "Ocultar envíos por cuenta" : "Ver envíos por cuenta"}
            </button>
            {showPerAccount && (
              <div style={{ marginTop: 14 }}>
                <Suspense fallback={<div className="py-6 text-center text-sm text-muted-foreground">Cargando…</div>}>
                  <CampaignEmailAccounts campaignId={campaignId} />
                </Suspense>
              </div>
            )}
          </div>
        </Section>

        {/* ── HORARIO Y LÍMITES ── */}
        <Section id="horario" open={open.horario} onToggle={() => toggleSec("horario")} icon={ICONS.clock} grad="linear-gradient(135deg,#F59E0B,#FBBF24)"
          title="Horario y límites" sub="Cuándo y a qué ritmo se envían">
          <div className="fc-card" data-tour="opt-schedule">
            <div>
              <span className="fc-lbl">Enviar</span>
              <Seg value={sendMode} label="Cuándo enviar" onChange={pickMode} options={[{ v: "office", t: "Horario de oficina" }, { v: "all", t: "Todo el día" }, { v: "custom", t: "Personalizado" }]} />
              <span className="fc-note">{sendHint}</span>
            </div>
            <div style={{ position: "relative" }} ref={tzBoxRef}>
              <span className="fc-lbl">Zona horaria</span>
              <button type="button" className="fc-sel" aria-expanded={tzOpen} onClick={() => { setTzOpen((v) => !v); setAccOpen(false); }}>
                <Svg d="M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18" />
                <span>{tzLabel(timezone)}</span>
                <span style={{ marginLeft: "auto", color: "var(--dk-f-71717a)", display: "flex" }}><Svg d="M6 9l6 6 6-6" /></span>
              </button>
              {tzOpen && (
                <div className="fc-dd" role="listbox" aria-label="Zona horaria">
                  {(TIMEZONES.some((t) => t.tz === timezone) ? TIMEZONES : [{ tz: timezone, city: timezone }, ...TIMEZONES]).map((z) => (
                    <button key={z.tz} type="button" role="option" aria-selected={z.tz === timezone} className="fc-opt" onClick={() => { setTimezone(z.tz); setTzOpen(false); markDirty(); }}>
                      <span style={{ flex: 1 }}>{tzLabel(z.tz)}</span>
                      {z.tz === timezone && <span style={{ color: "var(--dk-f-1d33fd)", display: "flex" }}><Svg d="M5 12l5 5L20 7" /></span>}
                    </button>
                  ))}
                </div>
              )}
            </div>
            <div data-tour="opt-days">
              <span className="fc-lbl">Días</span>
              <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                {DAYS.map((d) => {
                  const on = sendDays.includes(d.value);
                  return (
                    <button key={d.value} type="button" aria-pressed={on} aria-label={d.value} className={cn("fc-day", on && "on")}
                      onClick={() => { setSendDays((prev) => (on ? prev.filter((x) => x !== d.value) : [...prev, d.value])); markDirty(); }}>{d.label}</button>
                  );
                })}
              </div>
              {sendDays.length === 0 && <span className="fc-note" style={{ color: "var(--dk-f-b91c1c)" }}>Elige al menos un día: sin días no se envía nada.</span>}
            </div>
            <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
              <div style={{ flex: "1 1 180px" }}>
                <span className="fc-lbl">Desde</span>
                <Stepper label="Hora de inicio" value={sendStartHour} min={0} max={Math.max(0, sendEndHour - 1)} display={fmtH(sendStartHour)} onChange={(v) => { setSendStartHour(v); markDirty(); }} />
              </div>
              <div style={{ flex: "1 1 180px" }}>
                <span className="fc-lbl">Hasta</span>
                <Stepper label="Hora de fin" value={sendEndHour} min={Math.min(23, sendStartHour + 1)} max={23} display={fmtH(sendEndHour)} onChange={(v) => { setSendEndHour(v); markDirty(); }} />
              </div>
            </div>
          </div>

          <div style={{ fontSize: 15, fontWeight: 700, marginTop: 4 }}>Límites de envío</div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(230px, 100%), 1fr))", gap: 16 }}>
            <div data-tour="opt-daily-limit">
              <span className="fc-lbl">Límite diario de la campaña</span>
              <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
                {autoLimit
                  ? <span className="fc-stp"><b style={{ minWidth: 92, padding: "0 12px", lineHeight: "40px" }}>{capacityToday}</b></span>
                  : <Stepper label="Límite diario de la campaña" value={dailyLimit} min={10} step={10} onChange={(v) => { setDailyLimit(v); markDirty(); }} />}
                <span style={{ fontSize: 14, color: "var(--dk-f-71717a)" }}>emails</span>
              </span>
              <label style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 8, fontSize: 13, color: "var(--dk-f-52525b)" }}>
                <button type="button" role="switch" aria-checked={autoLimit} aria-label="Límite automático" className={cn("fc-sw fc-sw-sm", autoLimit && "on")}
                  onClick={() => { setDailyLimit(autoLimit ? (capacityToday || 30) : 0); markDirty(); }}><i /></button>
                Automático
              </label>
              <span className="fc-note">{autoLimit ? "Sube solo cada día con el calentamiento de tus cuentas." : `Tope fijo: al llegar, para. Hoy tus cuentas dan ${capacityToday}.`}</span>
            </div>
            <div>
              <span className="fc-lbl">Máximo por empresa al día</span>
              <span style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <Stepper label="Máximo de emails por empresa al día" value={domainDailyLimit} min={1} onChange={(v) => { setDomainDailyLimit(v); markDirty(); }} />
                <span style={{ fontSize: 14, color: "var(--dk-f-71717a)" }}>emails</span>
              </span>
              <label style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 8, fontSize: 13, color: "var(--dk-f-52525b)" }}>
                <button type="button" role="switch" aria-checked={domainLimitEnabled} aria-label="Limitar emails por empresa" className={cn("fc-sw fc-sw-sm", domainLimitEnabled && "on")}
                  onClick={() => { setDomainLimitEnabled(!domainLimitEnabled); markDirty(); }}><i /></button>
                Limitar por dominio
              </label>
              <span className="fc-note">Evita escribir a demasiadas personas de la misma empresa el mismo día.</span>
            </div>
          </div>

          <div className="fc-tog" style={{ display: "block" }} data-tour="opt-mix">
            <b>Leads nuevos y seguimientos</b>
            <span className="d">Qué parte de los envíos de cada día son primeros correos y qué parte seguimientos. El total del día no cambia.</span>
            <div style={{ marginTop: 12 }}>
              <LeadMixControl campaignId={campaignId} capacityToday={capDay} value={leadMix} onChange={(v) => { setLeadMix(v); markDirty(); }} />
            </div>
          </div>
          {leadMix.mode === "off" && (
            <Toggle title="Priorizar leads nuevos" desc="Si el cupo no da para todo, primero el email 1 a leads nuevos y después los seguimientos."
              on={prioritizeNewLeads} onChange={(v) => { setPrioritizeNewLeads(v); markDirty(); }} />
          )}
          <Toggle title="Aumento gradual" desc="Sube poco a poco el volumen diario por cuenta para calentar los buzones."
            on={slowRampEnabled} onChange={(v) => { setSlowRampEnabled(v); markDirty(); }}>
            {slowRampEnabled && (
              <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
                <div style={{ display: "flex", gap: 20, flexWrap: "wrap" }}>
                  <div><span className="fc-lbl" style={{ fontSize: 13 }}>Inicio (emails/cuenta/día)</span><Stepper label="Inicio del aumento gradual" value={slowRampMax} min={1} onChange={(v) => { setSlowRampMax(v); markDirty(); }} /></div>
                  <div><span className="fc-lbl" style={{ fontSize: 13 }}>Incremento diario</span><Stepper label="Incremento diario" value={slowRampIncrement} min={1} onChange={(v) => { setSlowRampIncrement(v); markDirty(); }} /></div>
                </div>
                {rampInfo && (
                  <span className="fc-note" style={{ marginTop: 0 }}>
                    <TrendingUp className="mr-1 inline h-3 w-3" /> Día {rampInfo.days + 1} de campaña → límite efectivo hoy: <b style={{ color: "var(--dk-f-18181b)" }}>{rampInfo.eff} emails/cuenta</b>{dailyLimit > 0 && <> (máx. global: {dailyLimit})</>}
                  </span>
                )}
              </div>
            )}
          </Toggle>

          {/* Ritmo de hoy, por cuenta */}
          <div className="fc-card" style={{ gap: 10 }}>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
              <b style={{ fontSize: 15 }}>Hoy</b>
              <span style={{ fontSize: 14, color: "var(--dk-f-52525b)" }}><b style={{ color: "var(--dk-f-18181b)" }}>{sentTodayTotal}</b> enviados de {capacityToday} de capacidad</span>
            </div>
            {usedAccounts.length === 0 ? (
              <span className="fc-note" style={{ marginTop: 0 }}>Elige cuentas para ver el ritmo de esta campaña.</span>
            ) : (
              <>
                <span className="fc-note" style={{ marginTop: 0 }}>
                  Aprox. <b style={{ color: "var(--dk-f-18181b)" }}>1 correo por cuenta cada {fmtInterval(intervalPerAccountMin)}</b> (~{Math.round(quotaPerAccount)}/cuenta/día) entre las {fmtH(sendStartHour)} y las {fmtH(sendEndHour)}.
                  {slowRampEnabled && rampInfo ? ` Aumento gradual: día ${rampInfo.days + 1}, hoy ${rampInfo.eff} emails/cuenta.` : ""}
                </span>
                <div style={{ display: "flex", flexDirection: "column", gap: 10, maxHeight: 260, overflowY: "auto" }}>
                  {usedAccounts.map((acc: any) => {
                    const { limit, accRampDay } = effLimitFor(acc);
                    const pct = Math.min(((acc.sent_today || 0) / Math.max(1, limit)) * 100, 100);
                    return (
                      <div key={acc.id} style={{ fontSize: 13 }}>
                        <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{acc.email}</span>
                          <span style={{ display: "flex", gap: 6, alignItems: "center", flex: "none", color: "var(--dk-f-52525b)" }}>
                            {acc.warmup_enabled && accRampDay && <span className="fc-chip" style={{ padding: "1px 8px", fontSize: 11 }}>Día {accRampDay}</span>}
                            <b style={{ color: "var(--dk-f-18181b)" }}>{acc.sent_today || 0}/{limit}</b>
                          </span>
                        </div>
                        <span className="fc-bar" style={{ marginTop: 5 }}><i style={{ width: `${pct}%` }} /></span>
                      </div>
                    );
                  })}
                </div>
              </>
            )}
          </div>
        </Section>

        {/* ── SEGUIMIENTO Y ENTREGABILIDAD ── */}
        <Section id="track" open={open.track} onToggle={() => toggleSec("track")} icon={ICONS.target} grad="linear-gradient(135deg,#03C8F0,#1D33FD)"
          title="Seguimiento y entregabilidad" sub="Todo lo que ayuda a llegar a la bandeja principal">
          <Toggle title="Enviar como texto plano" desc="Sin formato HTML: llega como un email escrito a mano." on={textOnlyEmails} onChange={(v) => { setTextOnlyEmails(v); markDirty(); }} />
          <Toggle title="Primer email en texto plano" desc="El primer contacto, sin formato: entra más fácil en la bandeja principal." on={firstEmailTextOnly} onChange={(v) => { setFirstEmailTextOnly(v); markDirty(); }} />
          <Toggle title="Incluir enlace de baja" desc="Un pequeño enlace al final del email. Si lo pulsan, no se les vuelve a escribir desde ninguna campaña. Recomendado en España y la UE."
            on={includeUnsubscribe} onChange={(v) => { setIncludeUnsubscribe(v); markDirty(); }}>
            {includeUnsubscribe && (
              <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14 }}>
                  <button type="button" role="switch" aria-checked={unsubAll} aria-label="En todas las cuentas" className={cn("fc-sw fc-sw-sm", unsubAll && "on")} onClick={() => { setUnsubAll(!unsubAll); markDirty(); }}><i /></button>
                  En todas las cuentas
                </label>
                {!unsubAll && (
                  <>
                    <span className="fc-note" style={{ marginTop: 0 }}>Elige por etiqueta o cuentas sueltas que llevarán el enlace de baja.</span>
                    {allTags.length > 0 && (
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                        {allTags.map((tag) => {
                          const sel = unsubTags.includes(tag);
                          return <button key={tag} type="button" className={cn("fc-add", sel && "on")} style={{ padding: "5px 10px", fontSize: 13 }} onClick={() => { setUnsubTags((p) => (sel ? p.filter((t) => t !== tag) : [...p, tag])); markDirty(); }}>{tag}</button>;
                        })}
                      </div>
                    )}
                    <div style={{ maxHeight: 220, overflowY: "auto", border: "1px solid var(--dk-l-eeeef4)", borderRadius: 12, padding: 4 }}>
                      {accounts.length === 0 ? <p className="fc-note" style={{ padding: 8 }}>No hay cuentas.</p> : accounts.map((acc) => {
                        const viaTag = (acc.tags || []).some((t: string) => unsubTags.includes(t));
                        const checked = unsubAccountIds.includes(acc.id) || viaTag;
                        return (
                          <button key={acc.id} type="button" className="fc-opt" disabled={viaTag} style={{ padding: "7px 8px" }}
                            onClick={() => { setUnsubAccountIds((p) => (p.includes(acc.id) ? p.filter((i) => i !== acc.id) : [...p, acc.id])); markDirty(); }}>
                            <Check2 on={checked} disabled={viaTag} /><span style={{ fontSize: 14 }}>{acc.email}</span>
                            {viaTag && <span className="fc-chip" style={{ padding: "1px 8px", fontSize: 11 }}>por etiqueta</span>}
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>
            )}
          </Toggle>
          <Toggle title="Emparejar proveedor" desc="Gmail envía a Gmail y Outlook a Outlook cuando es posible." on={providerMatching} onChange={(v) => { setProviderMatching(v); markDirty(); }} />
          <div className="fc-tog" style={{ display: "block" }}>
            <b>Romper hilo</b>
            <span className="d">Desde qué seguimiento deja de salir como respuesta y se envía como email nuevo.</span>
            <div style={{ marginTop: 12, display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button type="button" className={cn("fc-add", breakThreadAfter === 0 && "on")} style={{ padding: "7px 12px", fontSize: 13.5 }} onClick={() => { setBreakThreadAfter(0); markDirty(); }}>Mantener hilo siempre</button>
              {abSteps.slice(1).map((step: any, idx: number) => {
                const n = idx + 1;
                return <button key={step.id} type="button" className={cn("fc-add", breakThreadAfter === n && "on")} style={{ padding: "7px 12px", fontSize: 13.5 }} onClick={() => { setBreakThreadAfter(n); markDirty(); }}>Romper en seguimiento {n}</button>;
              })}
            </div>
            <span className="fc-note">
              {abSteps.length <= 1 ? "Añade al menos un seguimiento en la Secuencia para poder romper el hilo." : breakThreadAfter === 0 ? "Todos los seguimientos siguen en el mismo hilo." : `El seguimiento ${breakThreadAfter} y los siguientes salen como mensaje nuevo.`}
            </span>
          </div>
        </Section>

        {/* ── RESPUESTAS Y PARADAS ── */}
        <Section id="resp" open={open.resp} onToggle={() => toggleSec("resp")} icon={ICONS.stop} grad="linear-gradient(135deg,#6A1BFD,#9B5CFF)"
          title="Respuestas y paradas" sub="Qué pasa cuando un lead contesta">
          <Toggle title="Parar la secuencia cuando el lead responda" desc="No se enviarán más pasos a quien ya te ha contestado." on={stopOnReply} onChange={(v) => { setStopOnReply(v); markDirty(); }} />
          <Toggle title="Fuera de la oficina: esperar a que vuelva" desc="Si responde que está fuera hasta una fecha, no se le escribe mientras tanto y, a su vuelta, recibe el siguiente correo en el mismo hilo. La fecha se lee sola en cualquier idioma."
            on={oooReschedule} onChange={(v) => { setOooReschedule(v); markDirty(); }}>
            {oooReschedule && (
              <OooOptions campaignId={campaignId} delay={oooDelay} noDate={oooNoDate} onDelay={(v) => { setOooDelay(v); markDirty(); }} onNoDate={(v) => { setOooNoDate(v); markDirty(); }} />
            )}
          </Toggle>
        </Section>

        {/* ── PRUEBAS A/B ── */}
        <Section id="ab" open={open.ab} onToggle={() => toggleSec("ab")} icon={ICONS.ab} grad="linear-gradient(135deg,#D001FB,#F05BFF)"
          title="Pruebas A/B" sub="Cómo se elige la mejor variante">
          <Toggle title="Optimizar con IA" desc="Funny analiza tus versiones por respuestas y crea mejoras automáticamente (máx. 5)." on={abTestEnabled} onChange={(v) => { setAbTestEnabled(v); markDirty(); }} />
          {abTestEnabled && (
            <>
              {abSteps.length > 0 ? (
                <div>
                  <span className="fc-lbl">Paso que se optimiza</span>
                  <div className="fc-seg">
                    {abSteps.map((s: any) => (
                      <button key={s.id} type="button" className={abSelectedStep === s.id ? "on" : ""} onClick={() => setAbSelectedStep(s.id)} title={s.subject || "Sin asunto"}>
                        Paso {s.step_order}{s.subject ? `: ${String(s.subject).slice(0, 24)}` : ""}
                      </button>
                    ))}
                  </div>
                </div>
              ) : <span className="fc-note">Escribe la secuencia para poder optimizar sus versiones.</span>}

              {abLoading ? (
                <div className="flex items-center justify-center py-6"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
              ) : abStats.length > 0 ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <span className="fc-lbl" style={{ marginBottom: 0 }}>Rendimiento por versión · métrica: respuestas</span>
                  {abStats.map((v: any) => {
                    const maxRate = Math.max(...abStats.map((s: any) => s.replyRate), 1);
                    const isBest = v.replyRate === maxRate && v.sent >= 3;
                    const isWorst = v.replyRate === Math.min(...abStats.map((s: any) => s.replyRate)) && abStats.length > 1 && v.sent >= 3;
                    return (
                      <div key={v.index} className="fc-tog" style={{ display: "block", borderColor: isBest ? "var(--dk-l-86efac)" : isWorst ? "var(--dk-l-fecaca)" : undefined, background: isBest ? "var(--dk-b-f0fdf4)" : isWorst ? "var(--dk-b-fef2f2)" : undefined }}>
                        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                          <b style={{ display: "inline" }}>Versión {v.label}</b>
                          {isBest && <span className="fc-chip" style={{ background: "var(--dk-b-dcfce7)", color: "var(--dk-f-15803d)" }}>Mejor</span>}
                          {isWorst && <span className="fc-chip" style={{ background: "var(--dk-b-fee2e2)", color: "var(--dk-f-b91c1c)" }}>Peor</span>}
                          <span style={{ marginLeft: "auto", fontSize: 14, fontWeight: 700 }}>{v.replyRate}% respuestas</span>
                        </div>
                        <span className="d" style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{v.subject || "Sin asunto"} · {v.sent} enviados · {v.replied} respuestas</span>
                        <Progress value={maxRate > 0 ? (v.replyRate / maxRate) * 100 : 0} className="mt-2 h-1.5" />
                      </div>
                    );
                  })}
                </div>
              ) : abSelectedStep ? (
                <span className="fc-note">Aún no hay datos de envío. Lanza la campaña para empezar a comparar versiones.</span>
              ) : null}

              {abSelectedStep && (
                <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                  <button type="button" className="fc-btn" onClick={handleOptimize} disabled={abOptimizing} style={{ padding: "10px 14px", fontSize: 14 }}>
                    {abOptimizing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
                    {abOptimizing ? "Creando versiones con IA…" : "Crear versiones mejores con IA"}
                  </button>
                  <button type="button" className="fc-add" onClick={handleRemoveWorst} disabled={abRemoving || abStats.length < 2} style={{ color: "var(--dk-f-b91c1c)" }}>
                    {abRemoving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                    {abRemoving ? "Quitando…" : "Quitar la peor versión"}
                  </button>
                  <button type="button" className="fc-add" onClick={() => loadAbStats(abSelectedStep)}>
                    <RefreshCw className="h-4 w-4" /> Actualizar
                  </button>
                </div>
              )}
            </>
          )}
        </Section>

        {/* ── AVANZADO ── */}
        <Section id="adv" open={open.adv} onToggle={() => toggleSec("adv")} icon={ICONS.sliders} grad="linear-gradient(135deg,#52525B,#A1A1AA)"
          title="Avanzado" sub="Cliente, responsable, firma y duplicados">
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(260px, 100%), 1fr))", gap: 14 }}>
            <label>
              <span className="fc-lbl">Cliente</span>
              <select className="fc-in" aria-label="Cliente de la campaña" value={clientId ?? "none"} onChange={(e) => { setClientId(e.target.value === "none" ? null : e.target.value); markDirty(); }} style={{ appearance: "auto" }}>
                <option value="none">Sin cliente</option>
                {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <span className="fc-note">{clients.length === 0 ? "Aún no tienes clientes. Créalos en Clientes y vuelve aquí." : "Sus resultados se agrupan en Clientes."}</span>
            </label>
            <div>
              <span className="fc-lbl">Responsable de la campaña</span>
              <div style={{ display: "flex", gap: 8 }}>
                <input className="fc-in" value={newManagerName} onChange={(e) => setNewManagerName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void createManager(); } }}
                  placeholder="Crear nombre (p. ej. Lucía)…" aria-label="Nombre del nuevo responsable" />
                <button type="button" className="fc-add" disabled={creatingManager || !newManagerName.trim()} onClick={() => void createManager()}>
                  {creatingManager ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />} Crear
                </button>
              </div>
              <span className="fc-note">Se ve en la lista de campañas y junto a cada mensaje en el Unibox.</span>
            </div>
          </div>
          {managers.length > 0 && (
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button type="button" className={cn("fc-add", managerId === null && "on")} style={{ padding: "6px 11px", fontSize: 13 }} onClick={() => { setManagerId(null); markDirty(); }}>Sin responsable</button>
              {managers.map((m) => (
                <span key={m.id} className="group relative inline-flex">
                  <button type="button" className="fc-add" onClick={() => { setManagerId(managerId === m.id ? null : m.id); markDirty(); }}
                    style={{ padding: "5px 11px 5px 5px", fontSize: 13, ...(managerId === m.id ? { background: m.color, borderColor: m.color, color: "var(--dk-f-ffffff)" } : { color: m.color }) }}>
                    <span style={{ width: 20, height: 20, borderRadius: 99, background: managerId === m.id ? "var(--dk-b-ffffff40)" : m.color, color: "var(--dk-f-ffffff)", fontSize: 11, fontWeight: 700, display: "inline-flex", alignItems: "center", justifyContent: "center" }}>{m.name.charAt(0).toUpperCase()}</span>
                    {m.name}{managerId === m.id && <Check className="h-3.5 w-3.5" />}
                  </button>
                  <button type="button" title={"Eliminar " + m.name} aria-label={"Eliminar " + m.name} onClick={(e) => { e.stopPropagation(); void deleteManager(m.id); }}
                    className="absolute -right-1 -top-1 hidden h-4 w-4 items-center justify-center rounded-full bg-background text-muted-foreground shadow ring-1 ring-border group-hover:flex hover:text-red-500 dark:hover:text-[#F48080]">
                    <Minus className="h-2.5 w-2.5" />
                  </button>
                </span>
              ))}
            </div>
          )}
          <div>
            <span className="fc-lbl">Firma de email</span>
            <textarea className="fc-in" value={signatureHtml} onChange={(e) => { setSignatureHtml(e.target.value); markDirty(); }}
              placeholder='<p style="color:#555">— <br/>Tu nombre<br/>tu@empresa.com</p>' aria-label="Firma de email (HTML)"
              style={{ minHeight: 110, fontFamily: "ui-monospace, SFMono-Regular, Menlo, monospace", fontSize: 13, resize: "vertical" }} />
            <div style={{ display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", marginTop: 8 }}>
              <input ref={sigImgInputRef} type="file" accept="image/*" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void uploadSigImage(f); }} />
              <button type="button" className="fc-add" disabled={sigImgUploading} onClick={() => sigImgInputRef.current?.click()}>
                {sigImgUploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />} Subir imagen (logo)
              </button>
              {signatureHtml.trim() && (
                <button type="button" className="fc-add" onClick={() => setShowSignaturePreview(!showSignaturePreview)}>{showSignaturePreview ? "Ocultar vista previa" : "Ver vista previa"}</button>
              )}
              <span className="fc-note" style={{ marginTop: 0 }}>Se añade al final de cada email de esta campaña (imagen: máx. 2 MB).</span>
            </div>
            {showSignaturePreview && signatureHtml.trim() && (
              /* La firma es HTML del usuario pensado para un cliente de correo blanco: se previsualiza
                 sobre papel blanco en los dos temas. */
              <div className="mt-3 rounded-lg border border-zinc-200 dark:border-[#323C52] bg-white dark:bg-[#161B2A] p-3 text-zinc-900 dark:text-[#EFF1F5] [color-scheme:light] [&_a]:text-blue-700 [&_a]:underline">
                <div className="prose prose-sm max-w-none text-sm" dangerouslySetInnerHTML={{ __html: signatureHtml }} />
              </div>
            )}
          </div>
          <div className="fc-tog">
            <span style={{ flex: 1, minWidth: 0 }}>
              <b>Leads duplicados entre campañas</b>
              <span className="d">Busca y quita de aquí los leads que también están en otras campañas.</span>
            </span>
            <button type="button" className="fc-add" disabled={deduping} onClick={() => void handleCrossCampaignDedup()}>
              {deduping ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}{deduping ? "Buscando…" : "Buscar y quitar"}
            </button>
          </div>
        </Section>

        {/* ── ANTES DE LANZAR ── */}
        {onTermsChange && (
          <div className="fc-launch-box">
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span style={{ color: "var(--dk-f-6a1bfd)", display: "flex" }}><Svg d="M6 11h12v10H6zM9 11V7a3 3 0 0 1 6 0v4" /></span>
              <b style={{ fontSize: 17, fontWeight: 600 }}>Antes de lanzar</b>
              <span style={{ marginLeft: "auto", fontSize: 13.5, color: "var(--dk-f-71717a)" }}>{termsAccepted} de {LAUNCH_TERMS.length} aceptadas</span>
            </div>
            {!launchHint && <span className="fc-note">Esta campaña ya se lanzó; puedes revisarlas igualmente.</span>}
            <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 12 }}>
              {LAUNCH_TERMS.map((t, i) => (
                <button key={i} type="button" role="checkbox" aria-checked={!!termsList[i]} className="fc-opt" style={{ alignItems: "flex-start" }}
                  onClick={() => onTermsChange(termsList.map((x, j) => (j === i ? !x : x)))}>
                  <span style={{ marginTop: 1 }}><Check2 on={!!termsList[i]} /></span>
                  <span style={{ fontSize: 14.5, lineHeight: 1.45 }}>{t}</span>
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Cambios sin guardar */}
        {!saved && (
          <div className="fc-banner fc-banner-warn" style={{ position: "sticky", bottom: 12, zIndex: 20, justifyContent: "space-between", boxShadow: "0 12px 30px var(--dk-s-14143c1f)" }}>
            <span>Tienes cambios sin guardar.</span>
            <button type="button" className="fc-btn-solid" onClick={() => void save()}>Guardar cambios</button>
          </div>
        )}
      </div>

      {/* ── RESUMEN ── */}
      <aside style={{ flex: "0 1 330px", minWidth: 260, position: "sticky", top: 20, display: "flex", flexDirection: "column", gap: 14 }}>
        <div className="fc-summary">
          <div style={{ fontSize: 13, fontWeight: 700, opacity: .8, letterSpacing: ".04em" }}>RESUMEN DE ENVÍO</div>
          <div style={{ fontSize: 40, fontWeight: 700, letterSpacing: "-.03em", marginTop: 6, lineHeight: 1.15 }}>{miles(capDay)}</div>
          <div style={{ fontSize: 14, opacity: .85 }}>emails al día con esta configuración</div>
          <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginTop: 16 }}>
            <div className="fc-summary-tile"><div style={{ fontSize: 12, opacity: .8 }}>Leads</div><b style={{ fontSize: 18 }}>{leadCounts ? miles(leadCounts.total) : "—"}</b></div>
            <div className="fc-summary-tile" title="Estimación con los leads que faltan, al ritmo de hoy y en días de envío"><div style={{ fontSize: 12, opacity: .8 }}>Termina en</div><b style={{ fontSize: 18 }}>{endDays == null ? "—" : endDays === 0 ? "Hecho" : `~${endDays} ${endDays === 1 ? "día" : "días"}`}</b></div>
            <div className="fc-summary-tile"><div style={{ fontSize: 12, opacity: .8 }}>Cuentas</div><b style={{ fontSize: 18 }}>{usedAccounts.length}</b></div>
            <div className="fc-summary-tile"><div style={{ fontSize: 12, opacity: .8 }}>Horario</div><b style={{ fontSize: 18 }}>{fmtH(sendStartHour)}–{fmtH(sendEndHour)}</b></div>
          </div>
        </div>
        <div className="fc-panel" style={{ borderRadius: 22, padding: "18px 20px", borderColor: "var(--dk-l-e6e6ef)" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
            <span style={{ position: "relative", width: 58, height: 58, borderRadius: "50%", background: `conic-gradient(${scoreColor} ${Math.round(score * 3.6)}deg, var(--dk-b-eeeef4) 0)`, display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}>
              <span style={{ width: 46, height: 46, borderRadius: "50%", background: "var(--dk-b-ffffff)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 15, fontWeight: 700, color: "var(--dk-f-18181b)" }}>{score}</span>
            </span>
            <span><b style={{ display: "block", fontSize: 16, fontWeight: 600 }}>Salud de entrega</b><span style={{ fontSize: 13.5, color: scoreColor, fontWeight: 700 }}>{scoreTxt}</span></span>
          </div>
          <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 14 }}>
            {tipsShown.map((t, i) => (
              <div key={i} style={{ display: "flex", gap: 8, fontSize: 13.5, lineHeight: 1.4, color: "var(--dk-f-3f3f46)" }}>
                <span style={{ color: t.c, display: "flex", marginTop: 1, flex: "none" }}><Svg d={t.c === "var(--dk-f-16a34a)" ? "M5 12l5 5L20 7" : "M12 4l9 16H3zM12 10v4M12 17h.01"} size={15} /></span>{t.t}
              </div>
            ))}
          </div>
        </div>
        <div style={{ display: "flex", gap: 10, background: "var(--dk-b-f3f1ff)", borderRadius: 18, padding: "14px 16px", fontSize: 14, lineHeight: 1.45, color: "var(--dk-f-18181b)" }}>
          <img src="/brand/funny-icono-app.webp" alt="" style={{ width: 26, height: 26, borderRadius: 8, flex: "none" }} />
          <span><b>Consejo de Funny:</b> {advice}</span>
        </div>
      </aside>
    </div>
  );
}
