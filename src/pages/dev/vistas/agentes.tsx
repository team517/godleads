import { useMemo, useState } from "react";
import { AgentsList } from "@/components/agents/AgentsList";
import { AgentDetail, type DetailTab } from "@/components/agents/AgentDetail";
import { ReplyAgentEditor } from "@/components/reply-agent/ReplyAgentEditor";
import { agentesFunnyleads, tarjetasAsistente, tarjetasRespuesta, type AgentLogRow } from "@/lib/agents-view";
import "@/components/agents/agentes.css";

/* Sólo desarrollo: /_diseno/vista/agentes?v=lista|detalle|crear con datos inventados (como los del
   diseño) para comparar con capturas/Agentes.jpg sin iniciar sesión. */

const AHORA = new Date();
const hace = (min: number) => new Date(AHORA.getTime() - min * 60_000).toISOString();
const EMAILS = ["sara@lumbra.io", "alvaro@kubbo.es", "marta@quadrant.es", "info@ovelo.es", "javier@tallio.co", "david@bitlane.io", "clara@ovelo.es", "pablo@ritmo.ai"];

function sampleLogs(): AgentLogRow[] {
  const out: AgentLogRow[] = [];
  const st = ["sent", "sent", "draft", "failed", "sent", "discarded", "sent", "sent"];
  [12, 25, 60, 120, 180, 300, 1500, 1600].forEach((m, i) => out.push({ id: `f${i}`, rule_id: "r1", status: st[i], mode: i % 2 ? "auto" : "draft", to_email: EMAILS[i], created_at: hace(m) }));
  for (let d = 0; d < 30; d++) {
    const n = d === 2 ? 9 : [0, 1, 0, 2, 0, 1, 0, 0, 3][d % 9];
    for (let k = 0; k < n; k++) out.push({ id: `s${d}-${k}`, rule_id: "r1", status: k % 3 ? "sent" : "draft", mode: "auto", to_email: EMAILS[k % EMAILS.length], created_at: hace(d * 1440 + 200 + k) });
  }
  return out;
}

export default function VistaAgentes() {
  const v = new URLSearchParams(window.location.search).get("v") || "lista";
  const [tab, setTab] = useState<DetailTab>("resumen");
  const logs = useMemo(sampleLogs, []);
  const cards = useMemo(() => [
    ...tarjetasRespuesta([
      { id: "r1", name: "Agente de respuestas · Funny", is_active: true, reply_mode: "auto", primary_goal: "book_meeting", category_mode: "all" },
      { id: "r2", name: "Seguimiento de propuestas", is_active: false, reply_mode: "draft", primary_goal: "qualify", category_mode: "specific", categories: ["Interesado"] },
    ], logs, AHORA, { r1: 2 }),
    ...tarjetasAsistente([{ id: "p1", name: "Ventas Nexora", tags: ["ventas", "nexora"] }], { ventas: 3, nexora: 1 }),
  ], [logs]);
  const all = { canFind: true, canLeads: true, canDeliver: true, canLinkedIn: true, canFollow: true, canMeet: true };

  return (
    <div className="fl-agentes" style={{ background: "#FAFAFA", minHeight: "100vh", padding: "28px 32px" }}>
      {v === "detalle" ? (
        <AgentDetail card={cards[0]} logs={logs} pending={2} tab={tab} onTab={setTab} onBack={() => {}} onToggle={() => {}} onConfigure={() => {}} justCreated now={AHORA} />
      ) : v === "crear" ? (
        <ReplyAgentEditor agent={null} campaigns={[{ id: "c1", name: "SaaS Madrid", status: "active" }, { id: "c2", name: "Logística", status: "paused" }]} availableTags={["ventas", "nexora"]}
          access={all} mailboxes={3} onPickAssistant={() => {}} onClose={() => {}} onSaved={() => {}}
          initialStep={(Number(new URLSearchParams(window.location.search).get("paso")) || 1) as 1 | 2 | 3 | 4} />
      ) : (
        <AgentsList cards={v === "vacia" ? [] : cards} loading={false} stats={{ sent30: 61, pending: 2 }} builtins={agentesFunnyleads(all)}
          onOpen={() => {}} onEdit={() => {}} onToggle={() => {}} onDelete={() => {}} onCreate={() => {}} onOpenLog={() => {}} onBuiltin={() => {}} />
      )}
    </div>
  );
}
