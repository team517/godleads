import { useEffect, useMemo, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useConfirm } from "@/hooks/useConfirm";
import { toast } from "sonner";
import { calendlyCall, type CalendlyStatus } from "@/components/settings/CalendlyCard";
import { gcalCall, type GcalStatus } from "@/components/settings/GoogleCalendarCard";
import { openChatbot } from "@/lib/chatbot-events";
import { BUSCADOR_HREF, type AgentAccess } from "@/lib/agents-view";
import { AgentTile, Chip, Glyph, GRAD, InfoTip, P, ReplyDemo, Switch } from "@/components/agents/AgentParts";
import {
  agentToDraft,
  emptyAgentDraft,
  GOAL_LABELS,
  LENGTH_OPTIONS,
  MAX_CONTEXT_CHARS,
  NEVER_REPLY_CATEGORIES,
  REPLYABLE_CATEGORIES,
  validateAgentDraft,
  type PrimaryGoal,
  type ReplyAgent,
  type ReplyAgentDraft,
  type ReplyLength,
  type ReplyMode,
  type ScopeType,
  type Tone,
} from "./types";

/* Crear / configurar un agente de respuestas con el diseño «Crear agente» (paginas/Agentes.html,
   vista «create», 18-12-2026): pasos Tipo › Comportamiento › Conocimiento › Integraciones y, a la
   derecha, la vista previa con el vídeo del agente. Guarda en auto_reply_rules exactamente lo mismo
   que el editor anterior (objetivo, alcance, categorías, modo, tono, longitud, ritmo, contexto,
   recursos y firma). Los otros tipos del paso 1 llevan a su pantalla real. */

export interface CampaignOption {
  id: string;
  name: string;
  status: string;
}

type Step = 1 | 2 | 3 | 4;
type TypeKey = "reply" | "assistant" | "find" | "follow" | "meet";

const STEPS = ["Tipo", "Comportamiento", "Conocimiento", "Integraciones"] as const;

const TONES: { value: Tone; label: string; d: string; ex: string }[] = [
  { value: "friendly", label: "Cercano", d: P.smile, ex: "¡Genial! Te dejo mi Calendly y elegimos un hueco que te venga bien." },
  { value: "casual", label: "Informal", d: P.coffee, ex: "¡Claro! Te cuento los precios por aquí y, si te encaja, lo vemos el jueves." },
  { value: "direct", label: "Directo", d: P.bolt, ex: "El plan cuesta 420 €/mes. ¿Jueves a las 10 para verlo?" },
  { value: "professional", label: "Profesional", d: P.briefcase, ex: "Será un placer mostrarle cómo podemos ayudarle a conseguir sus objetivos." },
];
const LENS: { value: ReplyLength; label: string; ex: string }[] = [
  { value: "short", label: "Breve", ex: "¿Jueves a las 10?" },
  { value: "medium", label: "Estándar", ex: "Te escribo para proponerte una llamada de seguimiento sobre la propuesta." },
  { value: "long", label: "Detallado", ex: "Te escribo para proponerte una llamada, repasar la propuesta punto por punto y resolver cualquier duda antes de empezar." },
];
const SCOPES: { value: ScopeType; label: string }[] = [
  { value: "account", label: "Toda la cuenta" },
  { value: "campaign", label: "Por campaña" },
  { value: "tags", label: "Por etiquetas" },
];

const STATUS_LABELS: Record<string, string> = { active: "Activa", paused: "Pausada", draft: "Borrador", completed: "Completada", stopped: "Detenida" };

interface TypeOption { k: TypeKey; name: string; desc: string; d: string; bg: string; cta?: string; where?: string }

/* ── Piezas ─────────────────────────────────────────────────────────────────────────── */

function Section({ title, desc, children }: { title: string; desc?: string; children?: ReactNode }) {
  return (
    <div className="ag-box" style={{ marginTop: 18 }}>
      <div style={{ fontSize: 15, fontWeight: 700 }}>{title}</div>
      {desc && <div style={{ fontSize: 14, color: "var(--dk-f-71717a)", marginTop: 2 }}>{desc}</div>}
      {children}
    </div>
  );
}

function Counter({ value, onChange, placeholder, rows = 4, label }: { value: string; onChange: (v: string) => void; placeholder?: string; rows?: number; label: string }) {
  return (
    <div style={{ marginTop: 10 }}>
      <textarea className="ag-input" aria-label={label} value={value} placeholder={placeholder} rows={rows} maxLength={MAX_CONTEXT_CHARS}
        onChange={(e) => onChange(e.target.value.slice(0, MAX_CONTEXT_CHARS))} />
      <div style={{ textAlign: "right", fontSize: 12, color: "var(--dk-f-a1a1aa)", marginTop: 4 }}>
        {value.length.toLocaleString("es-ES")} / {MAX_CONTEXT_CHARS.toLocaleString("es-ES")}
      </div>
    </div>
  );
}

function NumberRow({ label, value, min, max, suffix, onChange, tip }: { label: string; value: number; min: number; max: number; suffix?: string; onChange: (v: number) => void; tip?: string }) {
  const clamp = (v: number) => Math.min(max, Math.max(min, v));
  return (
    <div className="ag-row" style={{ flexWrap: "wrap" }}>
      <span style={{ flex: 1, minWidth: 180 }}>{label}</span>
      {tip && <InfoTip text={tip} />}
      <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <input type="number" inputMode="numeric" aria-label={label} min={min} max={max} value={value}
          onChange={(e) => onChange(clamp(parseInt(e.target.value) || min))}
          className="ag-input" style={{ width: 92, padding: "8px 10px", fontSize: 15, textAlign: "right" }} />
        {suffix && <span style={{ fontSize: 14, color: "var(--dk-f-71717a)" }}>{suffix}</span>}
      </span>
    </div>
  );
}

/* ── Editor ─────────────────────────────────────────────────────────────────────────── */

export function ReplyAgentEditor({
  agent,
  campaigns,
  availableTags,
  onClose,
  onSaved,
  initialStep,
  access,
  onPickAssistant,
  mailboxes,
}: {
  agent: ReplyAgent | null;
  campaigns: CampaignOption[];
  availableTags: string[];
  onClose: () => void;
  /** `id` del agente guardado y si quedó activo. */
  onSaved: (id?: string, active?: boolean) => void;
  initialStep?: Step;
  /** A qué otros agentes llega la cuenta (paso 1 al crear). Sin esto solo se ofrece el de respuestas. */
  access?: AgentAccess;
  /** Abre el asistente del Unibox (otro tipo de agente, con su propio formulario). */
  onPickAssistant?: () => void;
  /** Buzones conectados (para el paso «Integraciones»). */
  mailboxes?: number;
}) {
  const { user } = useAuth();
  const confirm = useConfirm();
  const navigate = useNavigate();
  const editing = !!agent;
  const [draft, setDraft] = useState<ReplyAgentDraft>(() => (agent ? agentToDraft(agent) : emptyAgentDraft()));
  const [step, setStep] = useState<Step>(initialStep || (editing ? 2 : 1));
  const [type, setType] = useState<TypeKey>("reply");
  const [saving, setSaving] = useState(false);
  const [campaignSearch, setCampaignSearch] = useState("");
  const [newRes, setNewRes] = useState({ name: "", url: "" });
  const [cal, setCal] = useState<CalendlyStatus | null>(null);
  const [gcal, setGcal] = useState<GcalStatus | null>(null);

  useEffect(() => { if (initialStep) setStep(initialStep); }, [initialStep]);

  // Estado real de Calendly y Google Calendar, solo al llegar a «Integraciones».
  const [checked, setChecked] = useState(false);
  useEffect(() => {
    if (step !== 4 || checked) return;
    setChecked(true);
    calendlyCall({ action: "status" }).then(setCal).catch(() => setCal({ connected: false }));
    gcalCall({ action: "status" }).then(setGcal).catch(() => setGcal({ connected: false }));
  }, [step, checked]);

  const set = <K extends keyof ReplyAgentDraft>(key: K, value: ReplyAgentDraft[K]) => setDraft((prev) => ({ ...prev, [key]: value }));
  const toggleIn = (key: "campaign_ids" | "account_tags" | "categories", v: string) =>
    set(key, draft[key].includes(v) ? draft[key].filter((x) => x !== v) : [...draft[key], v]);

  const campaignById = useMemo(() => Object.fromEntries(campaigns.map((c) => [c.id, c])), [campaigns]);
  const shownCampaigns = useMemo(() => {
    const q = campaignSearch.trim().toLowerCase();
    return q ? campaigns.filter((c) => c.name.toLowerCase().includes(q)) : campaigns;
  }, [campaigns, campaignSearch]);

  const types: TypeOption[] = useMemo(() => {
    const out: (TypeOption | false)[] = [
      { k: "reply", name: "Agente de respuestas", desc: "Contesta a los interesados, resuelve dudas y propone hora.", d: P.reply, bg: GRAD.reply },
      !!onPickAssistant && { k: "assistant", name: "Asistente del Unibox", desc: "Te sugiere respuestas en el Unibox para los buzones con sus etiquetas.", d: P.inbox, bg: GRAD.assistant, cta: "Crear asistente", where: "Se crea con su nombre, la información de tu empresa y las etiquetas de buzón." },
      !!access?.canLeads && { k: "find", name: "Agente buscador", desc: "Busca leads con tu perfil de cliente ideal.", d: P.search, bg: GRAD.find, cta: "Abrir el buscador", where: access.canFind ? "Vive en Buscar leads: describe a tu cliente ideal y Funny encuentra los contactos." : "Pide los leads que necesitas y el equipo los prepara para ti." },
      !!access?.canFollow && { k: "follow", name: "Agente de seguimiento", desc: "Persigue propuestas y reactiva leads que se enfriaron.", d: P.follow, bg: GRAD.follow, cta: "Ir a Seguimiento", where: "Trabaja en Seguimiento, con tu embudo y tus reuniones." },
      !!access?.canMeet && { k: "meet", name: "Agente de reuniones", desc: "Agenda en tu Calendly y confirma la reunión por ti.", d: P.calendar, bg: GRAD.meet, cta: "Conectar calendario", where: "Se activa al conectar Calendly o Google Calendar en Configuración › Conexiones." },
    ];
    return out.filter(Boolean) as TypeOption[];
  }, [access, onPickAssistant]);
  const selType = types.find((t) => t.k === type) || types[0];
  const isReply = type === "reply";

  const tone = TONES.find((t) => t.value === draft.tone) || TONES[3];
  const len = LENS.find((l) => l.value === draft.length) || LENS[1];
  const words = LENGTH_OPTIONS.find((l) => l.value === draft.length)?.description;
  const scopeText = draft.scope_type === "campaign"
    ? (draft.campaign_ids.length ? (draft.campaign_ids.length <= 2 ? draft.campaign_ids.map((id) => campaignById[id]?.name || "Campaña eliminada").join(", ") : `${draft.campaign_ids.length} campañas`) : "Sin campañas elegidas")
    : draft.scope_type === "tags"
      ? (draft.account_tags.length ? `Etiquetas: ${draft.account_tags.join(", ")}` : "Sin etiquetas elegidas")
      : "Todas las campañas y buzones";
  const agentName = draft.name.trim() || (isReply ? "Agente de respuestas" : selType.name);
  const calResource = cal?.scheduling_url ? draft.resources.some((r) => r.url.trim() === cal.scheduling_url) : false;

  /** Pasar a envío automático es irreversible de cara al lead: confirmar siempre. */
  const setMode = async (mode: ReplyMode) => {
    if (mode === "auto" && draft.reply_mode !== "auto") {
      const ok = await confirm({
        title: "Las respuestas se enviarán sin revisión. ¿Activar el piloto automático?",
        description: "El agente responderá a los leads por su cuenta, sin que tú apruebes cada mensaje. Puedes volver a la revisión humana cuando quieras.",
        confirmText: "Activar piloto automático",
      });
      if (!ok) return;
    }
    set("reply_mode", mode);
  };

  const addResource = (name: string, url: string) => {
    if (!url.trim()) { toast.error("Pon el enlace"); return false; }
    set("resources", [...draft.resources, { name: name.trim() || url.trim(), url: url.trim() }]);
    return true;
  };

  const save = async (activate: boolean) => {
    if (!user) return;
    const problem = validateAgentDraft(draft);
    if (problem) {
      toast.error(problem);
      setStep(/recurso/i.test(problem) ? 3 : 2);
      return;
    }
    setSaving(true);
    const payload = {
      name: draft.name.trim(),
      primary_goal: draft.primary_goal,
      custom_goal: draft.primary_goal === "custom" ? draft.custom_goal.trim() : "",
      scope_type: draft.scope_type,
      // account_ids/account_tags/campaign_ids se guardan tal cual: `scope_type` es quien manda,
      // así que cambiar de alcance no borra la selección anterior.
      account_ids: draft.account_ids,
      account_tags: draft.account_tags,
      campaign_ids: draft.campaign_ids,
      category_mode: draft.category_mode,
      categories: draft.category_mode === "specific" ? draft.categories : [...REPLYABLE_CATEGORIES],
      reply_mode: draft.reply_mode,
      tone: draft.tone,
      length: draft.length,
      delay_minutes: draft.delay_minutes,
      max_replies_per_day: draft.max_replies_per_day,
      style_prompt: draft.style_prompt,
      business_context: draft.business_context,
      objection_handling: draft.objection_handling,
      resources: draft.resources.filter((r) => r.name.trim() || r.url.trim()),
      signature_name: draft.signature_name.trim(),
    };
    if (agent) {
      const { error } = await supabase.from("auto_reply_rules").update(payload).eq("id", agent.id);
      setSaving(false);
      if (error) { toast.error(error.message); return; }
      toast.success("Agente actualizado");
      onSaved(agent.id, agent.is_active);
    } else {
      const { data, error } = await supabase
        .from("auto_reply_rules")
        .insert({ ...payload, user_id: user.id, is_active: activate })
        .select("id")
        .single();
      setSaving(false);
      if (error) { toast.error(error.message); return; }
      toast.success(activate ? "Agente activado" : "Agente guardado en pausa");
      onSaved((data as { id: string } | null)?.id, activate);
    }
  };

  const goOther = () => {
    if (type === "assistant") onPickAssistant?.();
    else if (type === "find") navigate(access?.canFind ? BUSCADOR_HREF : "/leads");
    else if (type === "follow") navigate("/seguimiento");
    else if (type === "meet") navigate("/settings?tab=conexiones");
  };

  const prev = () => (step === 1 || (editing && step === 2) ? onClose() : setStep((step - 1) as Step));
  const prevLabel = step === 1 || (editing && step === 2) ? "Cancelar" : "Atrás";

  return (
    <div className="fl-agentes ag-view ag-pad">
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <button type="button" className="ag-ghost" onClick={onClose} style={{ padding: "8px 12px" }}><Glyph d={P.chevLeft} size={16} />Agentes</button>
        <h1 style={{ margin: 0, fontSize: 24, fontWeight: 700, letterSpacing: "-.02em" }}>{editing ? "Configurar agente" : "Crear agente"}</h1>
      </div>

      {/* Pasos */}
      <nav aria-label="Pasos" style={{ display: "flex", gap: 6, marginTop: 18, flexWrap: "wrap", alignItems: "center", borderBottom: "1px solid var(--dk-l-ececf2)", paddingBottom: 12 }}>
        {STEPS.map((t, i) => {
          const n = (i + 1) as Step;
          const locked = (editing && n === 1) || (!isReply && n > 1);
          const cls = n === step ? "ag-step on" : n < step || (editing && n === 1) ? "ag-step done" : "ag-step";
          return (
            <span key={t} style={{ display: "contents" }}>
              <button type="button" className={cls} disabled={locked} aria-current={n === step ? "step" : undefined} onClick={() => setStep(n)}>
                <b>{n < step || (editing && n === 1) ? "✓" : n}</b>{t}
              </button>
              {i < STEPS.length - 1 && <span style={{ color: "var(--dk-f-d4d4dc)", margin: "0 4px" }}>›</span>}
            </span>
          );
        })}
      </nav>

      <div style={{ display: "flex", gap: 26, marginTop: 22, flexWrap: "wrap", alignItems: "flex-start" }}>
        <div style={{ flex: "1 1 520px", minWidth: 0 }}>
          {/* 1 · Tipo */}
          {step === 1 && (
            <>
              <div style={{ fontSize: 18, fontWeight: 700 }}>¿Qué quieres que haga tu agente?</div>
              <div style={{ fontSize: 15, color: "var(--dk-f-71717a)", marginTop: 4 }}>Puedes crear más agentes y combinarlos después.</div>
              <div role="radiogroup" aria-label="Tipo de agente" style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(230px, 100%), 1fr))", gap: 12, marginTop: 16 }}>
                {types.map((t) => (
                  <button key={t.k} type="button" role="radio" aria-checked={t.k === type} className={`ag-type${t.k === type ? " on" : ""}`} onClick={() => setType(t.k)}>
                    <span className="ag-ic" style={{ background: t.bg }}><Glyph d={t.d} size={20} sw={2} /></span>
                    <b style={{ fontSize: 16.5 }}>{t.name}</b>
                    <span style={{ fontSize: 14, color: "var(--dk-f-52525b)", lineHeight: 1.45 }}>{t.desc}</span>
                  </button>
                ))}
              </div>
              {!isReply && selType.where && (
                <div style={{ display: "flex", gap: 10, background: "var(--dk-b-f3f1ff)", border: "1px solid var(--dk-l-dcd5ff)", borderRadius: 16, padding: "14px 16px", fontSize: 14, lineHeight: 1.45, marginTop: 16 }}>
                  <span style={{ color: "var(--dk-f-6a1bfd)", display: "flex" }}><Glyph d={P.info} size={18} /></span>
                  <span><b>{selType.name} ya trabaja dentro de Funnyleads.</b> {selType.where}</span>
                </div>
              )}
            </>
          )}

          {/* 2 · Comportamiento */}
          {step === 2 && (
            <>
              <label style={{ display: "block" }}>
                <span className="ag-label">Nombre del agente</span>
                <input className="ag-input" autoFocus={!editing} value={draft.name} placeholder="Ej: Agente de respuestas · Funny" onChange={(e) => set("name", e.target.value)} />
              </label>

              <Section title="Tono de voz">
                <div className="ag-seg" role="radiogroup" aria-label="Tono de voz" style={{ marginTop: 10 }}>
                  {TONES.map((o) => (
                    <button key={o.value} type="button" role="radio" aria-checked={o.value === draft.tone} className={o.value === draft.tone ? "on" : ""} onClick={() => set("tone", o.value)}>
                      <Glyph d={o.d} size={16} sw={2} />{o.label}
                    </button>
                  ))}
                </div>
                <div style={{ fontSize: 14, color: "var(--dk-f-52525b)", fontStyle: "italic", marginTop: 10 }}>Ejemplo: “{tone.ex}”</div>
                <div style={{ fontSize: 15, fontWeight: 700, marginTop: 18 }}>Largo de las respuestas</div>
                <div className="ag-seg" role="radiogroup" aria-label="Largo de las respuestas" style={{ marginTop: 10 }}>
                  {LENS.map((o) => (
                    <button key={o.value} type="button" role="radio" aria-checked={o.value === draft.length} className={o.value === draft.length ? "on" : ""} onClick={() => set("length", o.value)}>{o.label}</button>
                  ))}
                </div>
                <div style={{ fontSize: 14, color: "var(--dk-f-52525b)", fontStyle: "italic", marginTop: 10 }}>Ejemplo: “{len.ex}”{words && <span style={{ fontStyle: "normal", color: "var(--dk-f-a1a1aa)" }}> · {words}</span>}</div>
              </Section>

              <Section title="Objetivo principal" desc="Hacia dónde empuja el agente cada conversación.">
                <div className="ag-seg" role="radiogroup" aria-label="Objetivo principal" style={{ marginTop: 10 }}>
                  {(Object.keys(GOAL_LABELS) as PrimaryGoal[]).map((g) => (
                    <button key={g} type="button" role="radio" aria-checked={g === draft.primary_goal} className={g === draft.primary_goal ? "on" : ""} onClick={() => set("primary_goal", g)}>{GOAL_LABELS[g]}</button>
                  ))}
                </div>
                {draft.primary_goal === "custom" && (
                  <textarea className="ag-input" style={{ marginTop: 10 }} rows={3} aria-label="Objetivo personalizado" value={draft.custom_goal}
                    placeholder="Describe qué debe conseguir el agente en cada conversación…"
                    onChange={(e) => set("custom_goal", e.target.value.slice(0, MAX_CONTEXT_CHARS))} />
                )}
              </Section>

              <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 18 }}>
                <div className="ag-row">
                  <span style={{ flex: 1 }}>Piloto automático: enviar sin revisión</span>
                  <InfoTip text="El agente responde solo, sin que apruebes cada mensaje." />
                  <span style={{ fontSize: 14, color: "var(--dk-f-71717a)", width: 26, textAlign: "right" }}>{draft.reply_mode === "auto" ? "Sí" : "No"}</span>
                  <Switch on={draft.reply_mode === "auto"} label="Piloto automático: enviar sin revisión" onChange={() => void setMode(draft.reply_mode === "auto" ? "draft" : "auto")} />
                </div>
                {draft.reply_mode !== "auto" && (
                  <div style={{ display: "flex", gap: 10, background: "var(--dk-b-f3f1ff)", border: "1px solid var(--dk-l-dcd5ff)", borderRadius: 16, padding: "14px 16px", fontSize: 14, lineHeight: 1.45 }}>
                    <span style={{ color: "var(--dk-f-6a1bfd)", display: "flex" }}><Glyph d={P.info} size={18} /></span>
                    <span><b>Revisión humana activada.</b> Funny prepara cada respuesta y tú la apruebas con un clic desde el Unibox.</span>
                  </div>
                )}
                <div className="ag-row">
                  <span style={{ flex: 1 }}>Responder a todo tipo de respuestas</span>
                  <InfoTip text={`${NEVER_REPLY_CATEGORIES.join(", ")} nunca reciben respuesta del agente, elijas lo que elijas.`} />
                  <span style={{ fontSize: 14, color: "var(--dk-f-71717a)", width: 26, textAlign: "right" }}>{draft.category_mode === "all" ? "Sí" : "No"}</span>
                  <Switch on={draft.category_mode === "all"} label="Responder a todo tipo de respuestas" onChange={() => set("category_mode", draft.category_mode === "all" ? "specific" : "all")} />
                </div>
                {draft.category_mode === "specific" && (
                  <div className="ag-row" style={{ flexWrap: "wrap" }}>
                    <span style={{ flex: "1 1 160px", fontSize: 14.5, color: "var(--dk-f-3f3f46)" }}>Solo responde a</span>
                    <span style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                      {REPLYABLE_CATEGORIES.map((c) => (
                        <button key={c} type="button" aria-pressed={draft.categories.includes(c)} className={`ag-pick${draft.categories.includes(c) ? " on" : ""}`} onClick={() => toggleIn("categories", c)}>{c}</button>
                      ))}
                    </span>
                  </div>
                )}
              </div>

              <Section title="Dónde responde" desc="A qué respuestas se aplica este agente.">
                <div className="ag-seg" role="radiogroup" aria-label="Alcance del agente" style={{ marginTop: 10 }}>
                  {SCOPES.map((o) => (
                    <button key={o.value} type="button" role="radio" aria-checked={o.value === draft.scope_type} className={o.value === draft.scope_type ? "on" : ""} onClick={() => set("scope_type", o.value)}>{o.label}</button>
                  ))}
                </div>
                {draft.scope_type === "campaign" && (
                  <div style={{ marginTop: 12 }}>
                    {campaigns.length > 8 && (
                      <input className="ag-input" style={{ padding: "9px 12px", fontSize: 14.5, marginBottom: 10 }} placeholder="Buscar campaña…" aria-label="Buscar campaña" value={campaignSearch} onChange={(e) => setCampaignSearch(e.target.value)} />
                    )}
                    {campaigns.length === 0 ? (
                      <div style={{ fontSize: 14, color: "var(--dk-f-71717a)" }}>Aún no tienes campañas.</div>
                    ) : (
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", maxHeight: 220, overflowY: "auto" }}>
                        {shownCampaigns.map((c) => (
                          <button key={c.id} type="button" aria-pressed={draft.campaign_ids.includes(c.id)} className={`ag-pick${draft.campaign_ids.includes(c.id) ? " on" : ""}`} onClick={() => toggleIn("campaign_ids", c.id)} title={STATUS_LABELS[c.status] || c.status}>
                            {draft.campaign_ids.includes(c.id) && <Glyph d={P.check} size={13} sw={2.6} />}{c.name}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
                {draft.scope_type === "tags" && (
                  <div style={{ marginTop: 12 }}>
                    {availableTags.length === 0 ? (
                      <div style={{ fontSize: 14, color: "var(--dk-f-71717a)" }}>No hay etiquetas en tus cuentas de email.</div>
                    ) : (
                      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                        {availableTags.map((t) => (
                          <button key={t} type="button" aria-pressed={draft.account_tags.includes(t)} className={`ag-pick${draft.account_tags.includes(t) ? " on" : ""}`} onClick={() => toggleIn("account_tags", t)}>
                            <Glyph d={P.tag} size={13} />{t}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </Section>

              <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 18 }}>
                <NumberRow label="Esperar antes de responder" value={draft.delay_minutes} min={0} max={1440} suffix="min" onChange={(v) => set("delay_minutes", v)} tip="Una respuesta al instante parece de robot: unos minutos de espera suenan más naturales." />
                <NumberRow label="Máximo de respuestas al día" value={draft.max_replies_per_day} min={1} max={1000} onChange={(v) => set("max_replies_per_day", v)} />
              </div>
            </>
          )}

          {/* 3 · Conocimiento */}
          {step === 3 && (
            <>
              <div style={{ fontSize: 18, fontWeight: 700 }}>Conocimiento</div>
              <div style={{ fontSize: 15, color: "var(--dk-f-71717a)", marginTop: 4 }}>Enlaces que el agente puede compartir y lo que debe saber de tu negocio.</div>
              <form
                onSubmit={(e) => { e.preventDefault(); if (addResource(newRes.name, newRes.url)) setNewRes({ name: "", url: "" }); }}
                style={{ display: "flex", gap: 12, marginTop: 16, flexWrap: "wrap", alignItems: "center", border: "1.5px dashed var(--dk-l-d6d3f5)", background: "var(--dk-b-fbfaff)", borderRadius: 18, padding: 18 }}
              >
                <span style={{ width: 42, height: 42, borderRadius: "50%", background: "var(--dk-b-ffffff)", border: "1px solid var(--dk-l-e6e6ef)", color: "var(--dk-f-1d33fd)", display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}><Glyph d={P.link} size={18} /></span>
                <input className="ag-input" style={{ flex: "1 1 150px", padding: "10px 12px", fontSize: 15 }} placeholder="Nombre (ej: Tarifas y planes)" aria-label="Nombre del recurso" value={newRes.name} onChange={(e) => setNewRes({ ...newRes, name: e.target.value })} />
                <input className="ag-input" style={{ flex: "2 1 220px", padding: "10px 12px", fontSize: 15 }} placeholder="https://…" aria-label="Enlace del recurso" value={newRes.url} onChange={(e) => setNewRes({ ...newRes, url: e.target.value })} />
                <button type="submit" className="ag-ghost" style={{ borderRadius: 14 }}><Glyph d={P.plus} size={17} />Añadir enlace</button>
              </form>
              <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 12 }}>
                {draft.resources.map((r, i) => (
                  <div key={i} className="ag-row">
                    <span style={{ width: 38, height: 38, borderRadius: 11, background: "var(--dk-b-e7f6ee)", color: "var(--dk-f-0c7a4b)", display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}><Glyph d={P.link} size={18} /></span>
                    <span style={{ flex: 1, minWidth: 0 }}>
                      <b style={{ display: "block", fontSize: 15 }}>{r.name || "Sin nombre"}</b>
                      <span style={{ fontSize: 13.5, color: r.url ? "var(--dk-f-71717a)" : "var(--dk-f-dc2626)", display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{r.url || "Falta el enlace"}</span>
                    </span>
                    <button type="button" aria-label={`Quitar ${r.name || "recurso"}`} onClick={() => set("resources", draft.resources.filter((_, idx) => idx !== i))}
                      style={{ color: "var(--dk-f-a1a1aa)", display: "flex", border: 0, background: "none", cursor: "pointer", padding: 4 }}><Glyph d={P.x} size={16} /></button>
                  </div>
                ))}
              </div>

              <Section title="Contexto y lógica de negocio" desc="Qué vendes, a quién, precios, plazos y reglas que el agente debe respetar.">
                <Counter label="Contexto y lógica de negocio" value={draft.business_context} onChange={(v) => set("business_context", v)} rows={5} placeholder="Ej: Somos una agencia de cold email; el plan base son 500 €/mes…" />
              </Section>
              <Section title="Estilo de comunicación" desc="Expresiones que usas, lo que nunca dirías…">
                <Counter label="Estilo de comunicación" value={draft.style_prompt} onChange={(v) => set("style_prompt", v)} placeholder="Ej: Tutea siempre, frases cortas, sin tecnicismos…" />
              </Section>
              <Section title="Referencia para objeciones" desc="Cómo responder a las dudas que más se repiten.">
                <Counter label="Referencia para objeciones" value={draft.objection_handling} onChange={(v) => set("objection_handling", v)} placeholder='Ej: "Ya tenemos proveedor" → propón una comparativa sin compromiso…' />
              </Section>
              <Section title="Firma" desc="Nombre con el que firma; si lo dejas vacío, usa el del buzón.">
                <input className="ag-input" style={{ marginTop: 10 }} aria-label="Firma" value={draft.signature_name} placeholder="Ej: Laura, del equipo comercial" onChange={(e) => set("signature_name", e.target.value)} />
              </Section>
            </>
          )}

          {/* 4 · Integraciones */}
          {step === 4 && (
            <>
              <div style={{ fontSize: 18, fontWeight: 700 }}>Integraciones</div>
              <div style={{ fontSize: 15, color: "var(--dk-f-71717a)", marginTop: 4 }}>Conecta tu agente con las apps que ya usas.</div>
              <div style={{ display: "flex", flexDirection: "column", gap: 12, marginTop: 16 }}>
                <div className="ag-box">
                  <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                    <img src="/brand/calendly.svg" alt="" style={{ width: 34, height: 34 }} />
                    <span style={{ flex: 1 }}><b style={{ display: "block" }}>Calendly</b><span style={{ fontSize: 14, color: "var(--dk-f-71717a)" }}>El agente ofrece tu enlace de reserva para agendar la reunión</span></span>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 12, flexWrap: "wrap" }}>
                    {cal === null ? (
                      <span style={{ fontSize: 14, color: "var(--dk-f-71717a)" }}>Comprobando la conexión…</span>
                    ) : cal.connected ? (
                      <>
                        {cal.scheduling_url && !calResource ? (
                          <button type="button" className="ag-btn" onClick={() => { addResource("Calendly", cal.scheduling_url || ""); toast.success("Calendly añadido", { description: "Guarda el agente para que empiece a ofrecerlo." }); }}>
                            <Glyph d={P.plus} size={16} sw={2.4} />Ofrecer mi Calendly
                          </button>
                        ) : (
                          <Link to="/settings?tab=conexiones" className="ag-ghost">✓ Calendly conectado</Link>
                        )}
                        <span style={{ fontSize: 13.5, color: "var(--dk-f-71717a)" }}>{calResource ? "El agente ya ofrece este enlace: " : ""}{cal.scheduling_url || cal.email || "Cuenta conectada"}</span>
                      </>
                    ) : (
                      <>
                        <Link to="/settings?tab=conexiones" className="ag-btn">+ Conectar Calendly</Link>
                        <span style={{ fontSize: 13.5, color: "var(--dk-f-71717a)" }}>Se conecta en Configuración › Conexiones.</span>
                      </>
                    )}
                  </div>
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(220px, 100%), 1fr))", gap: 12 }}>
                  <div className="ag-box" style={{ display: "flex", alignItems: "center", gap: 12, padding: 16, borderRadius: 18 }}>
                    <img src="/brand/gmail.png" alt="" style={{ width: 28, height: 28, objectFit: "contain" }} />
                    <span style={{ flex: 1 }}>
                      <b style={{ display: "block", fontSize: 15 }}>Buzones{typeof mailboxes === "number" ? ` · ${mailboxes.toLocaleString("es-ES")}` : ""}</b>
                      {mailboxes ? <span style={{ fontSize: 13, color: "var(--dk-f-0c7a4b)", fontWeight: 600 }}>● Conectados</span>
                        : <Link to="/email-accounts" style={{ fontSize: 13, fontWeight: 600 }}>Conectar un buzón</Link>}
                    </span>
                  </div>
                  <div className="ag-box" style={{ display: "flex", alignItems: "center", gap: 12, padding: 16, borderRadius: 18 }}>
                    <img src="/brand/google-calendar-icon.png" alt="" style={{ width: 28, height: 28, objectFit: "contain" }} />
                    <span style={{ flex: 1 }}>
                      <b style={{ display: "block", fontSize: 15 }}>Google Calendar</b>
                      {gcal === null ? <span style={{ fontSize: 13, color: "var(--dk-f-71717a)" }}>Comprobando…</span>
                        : gcal.connected ? <span style={{ fontSize: 13, color: "var(--dk-f-0c7a4b)", fontWeight: 600 }}>● Conectado</span>
                          : <Link to="/settings?tab=conexiones" style={{ fontSize: 13, fontWeight: 600 }}>Conectar</Link>}
                    </span>
                  </div>
                </div>
                <button type="button" onClick={() => openChatbot()} style={{ alignSelf: "flex-start", border: 0, background: "none", padding: 2, font: "inherit", fontSize: 14, color: "var(--dk-f-71717a)", cursor: "pointer" }}>
                  ¿Necesitas otra integración? <b style={{ color: "var(--dk-f-1d33fd)" }}>Pregúntale a Funny</b>
                </button>
              </div>
            </>
          )}

          {/* Botones */}
          <div style={{ display: "flex", gap: 10, marginTop: 24, justifyContent: "flex-end", flexWrap: "wrap" }}>
            <button type="button" className="ag-ghost" onClick={prev}>{prevLabel}</button>
            {!isReply ? (
              <button type="button" className="ag-btn" onClick={goOther}>{selType.cta}<Glyph d={P.chevRight} size={16} sw={2.4} /></button>
            ) : editing ? (
              <>
                {step < 4 && <button type="button" className="ag-ghost" onClick={() => setStep((step + 1) as Step)}>Siguiente<Glyph d={P.chevRight} size={16} sw={2.2} /></button>}
                <button type="button" className="ag-btn" disabled={saving} onClick={() => void save(false)}><Glyph d={P.check} size={16} sw={2.4} />{saving ? "Guardando…" : "Guardar cambios"}</button>
              </>
            ) : step < 4 ? (
              <button type="button" className="ag-btn" onClick={() => setStep((step + 1) as Step)}>Siguiente<Glyph d={P.chevRight} size={16} sw={2.4} /></button>
            ) : (
              <>
                <button type="button" className="ag-ghost" disabled={saving} onClick={() => void save(false)}>Guardar en pausa</button>
                <button type="button" className="ag-btn" disabled={saving} onClick={() => void save(true)}><Glyph d={P.bolt} size={16} sw={2.2} />{saving ? "Activando…" : "Activar agente"}</button>
              </>
            )}
          </div>
        </div>

        {/* Vista previa */}
        <div style={{ flex: "1 1 360px", minWidth: 0, position: "sticky", top: 20 }}>
          <div className="ag-box" style={{ borderRadius: 22 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              {isReply ? <AgentTile bg={GRAD.reply} size={36} radius={11} inner={20} /> : <AgentTile bg={selType.bg} size={36} radius={11} inner={20} icon={selType.d} />}
              <span style={{ flex: 1, minWidth: 0 }}>
                <b style={{ display: "block", fontSize: 15.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{agentName}</b>
                <span style={{ fontSize: 13, color: "var(--dk-f-71717a)" }}>{isReply ? `Agente de respuestas · tono ${tone.label.toLowerCase()}` : "Ya trabaja dentro de Funnyleads"}</span>
              </span>
              <Chip>Vista previa</Chip>
            </div>
            {isReply ? (
              <>
                <div style={{ marginTop: 14 }}><ReplyDemo reply={tone.ex} /></div>
                <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 14, fontSize: 14 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}><span style={{ color: "var(--dk-f-71717a)" }}>Modo</span><b>{draft.reply_mode === "auto" ? "Piloto automático" : "Revisión humana"}</b></div>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}><span style={{ color: "var(--dk-f-71717a)" }}>Respuestas</span><b>{len.label}</b></div>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}><span style={{ color: "var(--dk-f-71717a)" }}>Objetivo</span><b style={{ textAlign: "right" }}>{draft.primary_goal === "custom" ? draft.custom_goal.trim() || "Personalizado" : GOAL_LABELS[draft.primary_goal]}</b></div>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 12 }}><span style={{ color: "var(--dk-f-71717a)" }}>Campañas</span><b style={{ textAlign: "right", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" }}>{scopeText}</b></div>
                </div>
              </>
            ) : (
              <div style={{ marginTop: 14, fontSize: 14.5, color: "var(--dk-f-52525b)", lineHeight: 1.5 }}>{selType.desc}</div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

export default ReplyAgentEditor;
