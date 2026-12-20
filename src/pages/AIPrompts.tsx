import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useConfirm } from "@/hooks/useConfirm";
import { toast } from "sonner";
import { ReplyAgentEditor, type CampaignOption } from "@/components/reply-agent/ReplyAgentEditor";
import { ReplyAgentLog } from "@/components/reply-agent/ReplyAgentLog";
import { rowToAgent } from "@/components/reply-agent/ReplyAgentTab";
import type { ReplyAgent } from "@/components/reply-agent/types";
import {
  DIAS_DETALLE, DIAS_GRAFICA, agentesFunnyleads, tarjetasAsistente, tarjetasRespuesta,
  type AgentCard, type AgentLogRow, type BuiltinAgent, type PromptRow,
} from "@/lib/agents-view";
import { openChatbot } from "@/lib/chatbot-events";
import { AgentsList } from "@/components/agents/AgentsList";
import { AgentDetail, type DetailTab } from "@/components/agents/AgentDetail";
import { Glyph, P, useAgentAccess } from "@/components/agents/AgentParts";

/* Agentes IA con el diseño «Funnyleads rebranding» (paginas/Agentes.html, 18-12-2026): lista, crear
   (pasos Tipo › Comportamiento › Conocimiento › Integraciones) y detalle de cada agente.
   Hay dos tipos de agente propios de la cuenta:
     · Agente de respuestas (auto_reply_rules): contesta o deja borradores cuando un lead responde.
     · Asistente del Unibox (ai_prompts): sugiere respuestas en los buzones con sus etiquetas.
   Y los que ya trabajan dentro de Funnyleads (Funny, buscador, entregabilidad, LinkedIn, seguimiento,
   reuniones), que llevan a su pantalla real. Todo lo que se enseña sale de la base de datos.
   La vista va en la dirección: ?agente=<id> (detalle), ?crear=1, ?configurar=<id>&paso=N. */

/* ── Asistente del Unibox (ai_prompts): crear / editar ─────────────────────────────────── */
function AssistantDialog({ open, onOpenChange, editing, availableTags, onSaved }: {
  open: boolean; onOpenChange: (v: boolean) => void; editing: PromptRow | null; availableTags: string[]; onSaved: () => void;
}) {
  const { user } = useAuth();
  const [name, setName] = useState("");
  const [companyInfo, setCompanyInfo] = useState("");
  const [promptText, setPromptText] = useState("");
  const [tags, setTags] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (!open) return;
    setName(editing?.name || ""); setCompanyInfo(editing?.company_info || ""); setPromptText(editing?.prompt || ""); setTags(editing?.tags || []);
  }, [open, editing]);
  const save = async () => {
    if (!user || !name.trim()) { toast.error("Pon un nombre al asistente"); return; }
    setSaving(true);
    const row = { name: name.trim(), company_info: companyInfo, prompt: promptText, tags };
    const { error } = editing
      ? await supabase.from("ai_prompts").update(row).eq("id", editing.id)
      : await supabase.from("ai_prompts").insert({ user_id: user.id, ...row });
    setSaving(false);
    if (error) { toast.error(error.message); return; }
    toast.success(editing ? "Asistente actualizado" : "Asistente creado");
    onOpenChange(false);
    onSaved();
  };
  const toggle = (t: string) => setTags((p) => (p.includes(t) ? p.filter((x) => x !== t) : [...p, t]));
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="fl-agentes max-h-[90vh] max-w-lg overflow-y-auto rounded-[22px]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2.5 text-[20px] font-bold tracking-[-0.02em]">
            <span className="ag-ic" style={{ width: 36, height: 36, borderRadius: 11, background: "linear-gradient(135deg,var(--dk-b-6a1bfd),var(--dk-b-d001fb))" }}><Glyph d={P.inbox} size={18} sw={2} /></span>
            {editing ? "Configurar asistente del Unibox" : "Nuevo asistente del Unibox"}
          </DialogTitle>
        </DialogHeader>
        <p style={{ fontSize: 14, color: "var(--dk-f-71717a)", margin: 0 }}>Te sugiere respuestas en el Unibox para los mensajes que llegan a los buzones con estas etiquetas.</p>
        <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <label><span className="ag-label">Nombre</span><input className="ag-input" placeholder="Ej: Ventas Funnyleads" value={name} onChange={(e) => setName(e.target.value)} /></label>
          <label><span className="ag-label">Información de la empresa</span><textarea className="ag-input" rows={4} placeholder="Describe tu empresa, servicios…" value={companyInfo} onChange={(e) => setCompanyInfo(e.target.value)} /></label>
          <label><span className="ag-label">Instrucciones para la IA</span><textarea className="ag-input" rows={4} placeholder="Ej: Responde profesional y cercana…" value={promptText} onChange={(e) => setPromptText(e.target.value)} /></label>
          <div>
            <span className="ag-label">Etiquetas de buzón</span>
            {availableTags.length === 0 ? (
              <p style={{ fontSize: 14, color: "var(--dk-f-71717a)", margin: 0 }}>No hay etiquetas en tus cuentas de email.</p>
            ) : (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                {availableTags.map((t) => (
                  <button key={t} type="button" aria-pressed={tags.includes(t)} onClick={() => toggle(t)} className={`ag-pick${tags.includes(t) ? " on" : ""}`}><Glyph d={P.tag} size={13} />{t}</button>
                ))}
              </div>
            )}
          </div>
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, paddingTop: 4 }}>
            <button type="button" className="ag-ghost" onClick={() => onOpenChange(false)}>Cancelar</button>
            <button type="button" className="ag-btn" onClick={save} disabled={saving}><Glyph d={P.sparkle} size={16} />{editing ? "Guardar cambios" : "Crear asistente"}</button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ── Página ───────────────────────────────────────────────────────────────────────────── */
/** Lee una consulta por páginas de 1000 (el tope del servidor), hasta `max` filas. */
async function todasLasFilas<T>(page: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>, max = 20000): Promise<{ data: T[]; error: { message: string } | null }> {
  const out: T[] = [];
  for (let from = 0; from < max; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error) return { data: out, error };
    const rows = (data || []) as T[];
    out.push(...rows);
    if (rows.length < 1000) break;
  }
  return { data: out, error: null };
}

export default function AIPrompts() {
  const { user } = useAuth();
  const confirm = useConfirm();
  const navigate = useNavigate();
  const access = useAgentAccess();
  const [params, setParams] = useSearchParams();
  const [loading, setLoading] = useState(true);
  const [rules, setRules] = useState<ReplyAgent[]>([]);
  const [prompts, setPrompts] = useState<PromptRow[]>([]);
  const [logs, setLogs] = useState<{ rule_id: string | null; status: string; created_at: string }[]>([]);
  const [pendientes, setPendientes] = useState<Record<string, number>>({});
  const [pendingTotal, setPendingTotal] = useState(0);
  const [tagCounts, setTagCounts] = useState<Record<string, number>>({});
  const [mailboxes, setMailboxes] = useState<number | undefined>(undefined);
  const [campaigns, setCampaigns] = useState<CampaignOption[]>([]);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [editingPrompt, setEditingPrompt] = useState<PromptRow | null>(null);
  const [logOpen, setLogOpen] = useState(false);
  const [detailLogs, setDetailLogs] = useState<AgentLogRow[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);

  const detailId = params.get("agente");
  const configId = params.get("configurar");
  const creating = params.get("crear") === "1";
  const paso = Number(params.get("paso")) as 1 | 2 | 3 | 4;
  const detailTab: DetailTab = params.get("pestana") === "conversaciones" ? "conversaciones" : "resumen";

  useEffect(() => { const prev = document.title; document.title = "Agentes IA · Funnyleads"; return () => { document.title = prev; }; }, []);

  const load = useCallback(async () => {
    if (!user) { setLoading(false); return; }
    const desde = new Date(); desde.setDate(desde.getDate() - DIAS_DETALLE); desde.setHours(0, 0, 0, 0);
    const [r, p, l, d, a, c] = await Promise.all([
      supabase.from("auto_reply_rules").select("*").eq("user_id", user.id).order("created_at", { ascending: false }),
      supabase.from("ai_prompts").select("*").eq("user_id", user.id).order("created_at", { ascending: false }),
      // El servidor devuelve como mucho 1000 filas por consulta: se pide por páginas, las más recientes primero.
      todasLasFilas<{ rule_id: string | null; status: string; created_at: string }>((from, to) =>
        supabase.from("auto_reply_log").select("rule_id, status, created_at").eq("user_id", user.id).gte("created_at", desde.toISOString())
          .order("created_at", { ascending: false }).range(from, to)),
      todasLasFilas<{ rule_id: string | null }>((from, to) =>
        supabase.from("auto_reply_log").select("rule_id").eq("user_id", user.id).eq("status", "draft")
          .order("created_at", { ascending: false }).range(from, to)),
      supabase.from("email_accounts").select("tags").eq("user_id", user.id),
      supabase.from("campaigns").select("id, name, status").eq("user_id", user.id).order("created_at", { ascending: false }),
    ]);
    const err = r.error || p.error || l.error;
    if (err) toast.error(`No se pudieron cargar los agentes: ${err.message}`);
    setRules(((r.data || []) as unknown as Record<string, unknown>[]).map(rowToAgent));
    setPrompts((p.data || []) as PromptRow[]);
    setLogs((l.data || []) as { rule_id: string | null; status: string; created_at: string }[]);
    const drafts = (d.data || []) as { rule_id: string | null }[];
    const pend: Record<string, number> = {};
    for (const row of drafts) if (row.rule_id) pend[row.rule_id] = (pend[row.rule_id] || 0) + 1;
    setPendientes(pend);
    setPendingTotal(drafts.length);
    const accounts = (a.data || []) as { tags: string[] | null }[];
    const tc: Record<string, number> = {};
    for (const acc of accounts) for (const t of acc.tags || []) tc[t] = (tc[t] || 0) + 1;
    setTagCounts(tc);
    setMailboxes(a.error ? undefined : accounts.length);
    setCampaigns((c.data || []) as CampaignOption[]);
    setLoading(false);
  }, [user]);
  useEffect(() => { void load(); }, [load]);

  // Actividad del agente abierto (30 días): cifras, gráfica y lista «Actividad».
  const loadDetail = useCallback(async () => {
    if (!user || !detailId) { setDetailLogs([]); return; }
    setDetailLoading(true);
    const desde = new Date(); desde.setDate(desde.getDate() - DIAS_DETALLE); desde.setHours(0, 0, 0, 0);
    const { data, error } = await todasLasFilas<AgentLogRow>((from, to) => supabase.from("auto_reply_log")
      .select("id, rule_id, status, mode, to_email, created_at, error_message")
      .eq("user_id", user.id).eq("rule_id", detailId).gte("created_at", desde.toISOString())
      .order("created_at", { ascending: false }).range(from, to), 3000);
    if (error) toast.error(`No se pudo cargar la actividad: ${error.message}`);
    setDetailLogs((data || []) as AgentLogRow[]);
    setDetailLoading(false);
  }, [user, detailId]);
  useEffect(() => { void loadDetail(); }, [loadDetail]);

  const cards = useMemo(() => {
    const desde = new Date(); desde.setDate(desde.getDate() - DIAS_GRAFICA); desde.setHours(0, 0, 0, 0);
    const recientes = logs.filter((l) => new Date(l.created_at) >= desde);
    return [...tarjetasRespuesta(rules, recientes, new Date(), pendientes), ...tarjetasAsistente(prompts, tagCounts)];
  }, [rules, logs, pendientes, prompts, tagCounts]);
  const availableTags = useMemo(() => Object.keys(tagCounts).sort((x, y) => x.localeCompare(y)), [tagCounts]);
  const builtins = useMemo(() => agentesFunnyleads(access), [access.canFind, access.canLeads, access.canDeliver, access.canLinkedIn, access.canFollow, access.canMeet]); // eslint-disable-line react-hooks/exhaustive-deps
  const stats = useMemo(() => ({ sent30: logs.filter((l) => l.status === "sent").length, pending: pendingTotal }), [logs, pendingTotal]);

  const go = (next: Record<string, string>) => setParams(next);
  const toList = () => go({});
  const openCard = (c: AgentCard) => {
    if (c.kind === "reply") go({ agente: c.id });
    else { setEditingPrompt(prompts.find((p) => p.id === c.id) || null); setAssistantOpen(true); }
  };
  const editCard = (c: AgentCard) => {
    if (c.kind === "reply") go({ configurar: c.id, paso: "2" });
    else { setEditingPrompt(prompts.find((p) => p.id === c.id) || null); setAssistantOpen(true); }
  };
  const toggle = async (id: string) => {
    const rule = rules.find((r) => r.id === id);
    if (!rule) return;
    const { error } = await supabase.from("auto_reply_rules").update({ is_active: !rule.is_active }).eq("id", rule.id);
    if (error) { toast.error(error.message); return; }
    toast.success(rule.is_active ? "Agente pausado" : "Agente activado");
    void load();
  };
  const remove = async (c: AgentCard) => {
    const ok = await confirm({
      title: `¿Eliminar "${c.name}"?`,
      description: c.kind === "reply" ? "Dejará de redactar y responder. No se puede deshacer." : "Dejará de sugerir respuestas en el Unibox. No se puede deshacer.",
      confirmText: "Eliminar",
      destructive: true,
    });
    if (!ok) return;
    const { error } = await supabase.from(c.kind === "reply" ? "auto_reply_rules" : "ai_prompts").delete().eq("id", c.id);
    if (error) { toast.error(error.message); return; }
    toast.success("Agente eliminado");
    if (detailId === c.id) toList();
    void load();
  };
  const openBuiltin = (b: BuiltinAgent) => {
    if (b.chat) openChatbot();
    else if (b.href) navigate(b.href);
  };
  const newAssistant = () => { setEditingPrompt(null); setAssistantOpen(true); };

  const configRule = configId ? rules.find((r) => r.id === configId) || null : null;
  const detailCard = detailId ? cards.find((c) => c.id === detailId && c.kind === "reply") || null : null;

  let body: JSX.Element;
  if (creating || (configId && configRule)) {
    body = (
      <ReplyAgentEditor
        key={configId || "nuevo"}
        agent={configRule}
        campaigns={campaigns}
        availableTags={availableTags}
        initialStep={paso >= 1 && paso <= 4 ? paso : undefined}
        access={access}
        mailboxes={mailboxes}
        onPickAssistant={newAssistant}
        onClose={() => (configId ? go({ agente: configId }) : toList())}
        onSaved={async (id, active) => {
          // Primero se recarga: si no, la ficha del agente recién creado aún no existe y se ve la lista un instante.
          await load();
          if (id) go(configRule ? { agente: id } : { agente: id, nuevo: active ? "1" : "pausa" });
          else toList();
        }}
      />
    );
  } else if (detailId && detailCard) {
    body = (
      <AgentDetail
        card={detailCard}
        logs={detailLogs}
        loading={detailLoading}
        pending={pendientes[detailCard.id] || 0}
        justCreated={!!params.get("nuevo")}
        tab={detailTab}
        onTab={(t) => go(t === "conversaciones" ? { agente: detailCard.id, pestana: t } : { agente: detailCard.id })}
        onBack={toList}
        onToggle={() => void toggle(detailCard.id)}
        onConfigure={(step) => go({ configurar: detailCard.id, paso: String(step) })}
      />
    );
  } else if ((detailId || configId) && loading) {
    body = <div className="ag-skel" style={{ height: 420 }} />;
  } else {
    body = (
      <AgentsList
        cards={cards}
        loading={loading}
        stats={stats}
        builtins={builtins}
        onOpen={openCard}
        onEdit={editCard}
        onToggle={(c) => void toggle(c.id)}
        onDelete={(c) => void remove(c)}
        onCreate={() => go({ crear: "1" })}
        onOpenLog={() => setLogOpen(true)}
        onBuiltin={openBuiltin}
      />
    );
  }

  return (
    <div className="fl-agentes">
      {body}
      <AssistantDialog open={assistantOpen} onOpenChange={setAssistantOpen} editing={editingPrompt} availableTags={availableTags}
        onSaved={() => { void load(); if (creating) toList(); }} />
      <Dialog open={logOpen} onOpenChange={setLogOpen}>
        <DialogContent className="fl-agentes max-h-[88vh] max-w-4xl overflow-y-auto rounded-[22px]">
          <DialogHeader><DialogTitle className="flex items-center gap-2 text-[20px] font-bold tracking-[-0.02em]"><Glyph d={P.log} size={20} /> Registro de actividad de los agentes</DialogTitle></DialogHeader>
          <ReplyAgentLog />
        </DialogContent>
      </Dialog>
    </div>
  );
}
