// Agentes IA (antes "IA"): cada agente de respuestas (auto_reply_rules) y cada asistente del Unibox
// (ai_prompts) es una tarjeta. Parte pura: estado, etiquetas, cifras y la gráfica de actividad,
// siempre con datos reales (nada inventado: un agente sin actividad enseña una línea plana).

export type AgentKind = "reply" | "assistant";
export type AgentStatus = "active" | "paused" | "draft";

export interface AgentCard {
  id: string;
  kind: AgentKind;
  name: string;
  description: string;
  status: AgentStatus;
  tags: string[];
  /** Actividad por día, del más viejo al de hoy. */
  series: number[];
  metricA: { value: number; label: string };
  metricB: { value: number; label: string };
}

export interface ReplyRule {
  id: string; name: string; is_active: boolean; reply_mode?: string | null; primary_goal?: string | null;
  custom_goal?: string | null; category_mode?: string | null; categories?: string[] | null;
}
export interface ReplyLogRow { rule_id: string | null; status: string; created_at: string }
export interface PromptRow { id: string; name: string; company_info?: string | null; prompt?: string | null; tags?: string[] | null }

export const DIAS_GRAFICA = 14;
const GOALS: Record<string, string> = {
  book_meeting: "Consigue reuniones",
  share_info: "Comparte información",
  qualify: "Cualifica a los leads",
  custom: "Objetivo personalizado",
};
const REPLYABLE = ["Interesado", "Pregunta", "Derivado"];

/** Cuántos registros hay por día en los últimos `dias` días (hoy incluido, hora local). */
export function serieDiaria(fechas: string[], ahora = new Date(), dias = DIAS_GRAFICA): number[] {
  const hoy = new Date(ahora); hoy.setHours(0, 0, 0, 0);
  const out = new Array(dias).fill(0);
  for (const f of fechas) {
    const d = new Date(f); d.setHours(0, 0, 0, 0);
    const idx = dias - 1 - Math.round((hoy.getTime() - d.getTime()) / 86_400_000);
    if (idx >= 0 && idx < dias) out[idx]++;
  }
  return out;
}

/** `logs` = actividad de los últimos días (gráfica y enviadas); `pendientes` = borradores sin
 *  revisar por agente (de toda la vida), si se tienen. */
export function tarjetasRespuesta(rules: ReplyRule[], logs: ReplyLogRow[], ahora = new Date(), pendientes?: Record<string, number>): AgentCard[] {
  return rules.map((r) => {
    const mine = logs.filter((l) => l.rule_id === r.id);
    const auto = r.reply_mode === "auto";
    const cats = r.category_mode === "all" ? REPLYABLE : (r.categories || []);
    const goal = r.primary_goal === "custom" && r.custom_goal ? r.custom_goal : GOALS[r.primary_goal || "book_meeting"] || GOALS.book_meeting;
    return {
      id: r.id,
      kind: "reply" as const,
      name: r.name || "Agente de respuestas",
      description: `${goal}. ${auto ? "Contesta solo a tus leads" : "Te deja borradores para revisar"} cuando responden.`,
      status: r.is_active ? "active" as const : "paused" as const,
      tags: [auto ? "Envío automático" : "Borradores", ...cats].slice(0, 3),
      series: serieDiaria(mine.map((l) => l.created_at), ahora),
      metricA: { value: mine.filter((l) => l.status === "sent").length, label: "Enviadas · 14 días" },
      metricB: { value: pendientes ? pendientes[r.id] || 0 : mine.filter((l) => l.status === "draft").length, label: "Borradores" },
    };
  });
}

export function tarjetasAsistente(prompts: PromptRow[], cuentasConTag: Record<string, number>): AgentCard[] {
  return prompts.map((p) => {
    const tags = p.tags || [];
    const cuentas = tags.reduce((n, t) => n + (cuentasConTag[t] || 0), 0);
    const info = String(p.company_info || p.prompt || "").replace(/\s+/g, " ").trim();
    return {
      id: p.id,
      kind: "assistant" as const,
      name: p.name || "Asistente del Unibox",
      description: info ? info.slice(0, 140) : "Sugiere respuestas en el Unibox para los buzones con sus etiquetas.",
      status: tags.length ? "active" as const : "draft" as const,
      tags: tags.length ? tags.slice(0, 3) : ["Sin etiquetas"],
      series: new Array(DIAS_GRAFICA).fill(0),
      metricA: { value: tags.length, label: tags.length === 1 ? "Etiqueta" : "Etiquetas" },
      metricB: { value: cuentas, label: cuentas === 1 ? "Buzón" : "Buzones" },
    };
  });
}

export interface Filtro { q: string; kind: AgentKind | "all"; status: AgentStatus | "all" }

export function filtrarAgentes(cards: AgentCard[], f: Filtro): AgentCard[] {
  const q = f.q.trim().toLowerCase();
  return cards.filter((c) =>
    (f.kind === "all" || c.kind === f.kind)
    && (f.status === "all" || c.status === f.status)
    && (!q || `${c.name} ${c.description} ${c.tags.join(" ")}`.toLowerCase().includes(q)));
}

/** Línea suave (y su área) para la mini gráfica de la tarjeta. Sin datos → línea plana abajo. */
export function curvaActividad(series: number[], w = 300, h = 56, pad = 6): { line: string; area: string; vacia: boolean } {
  const n = series.length;
  const max = Math.max(0, ...series);
  const vacia = max === 0;
  const pts = series.map((v, i) => {
    const x = n <= 1 ? 0 : (i / (n - 1)) * w;
    const y = vacia ? h - pad : h - pad - (v / max) * (h - pad * 2);
    return [Math.round(x * 10) / 10, Math.round(y * 10) / 10] as const;
  });
  if (!pts.length) return { line: "", area: "", vacia: true };
  let line = `M${pts[0][0]},${pts[0][1]}`;
  for (let i = 1; i < pts.length; i++) {
    const [x0, y0] = pts[i - 1];
    const [x1, y1] = pts[i];
    const cx = Math.round(((x0 + x1) / 2) * 10) / 10;
    line += ` C${cx},${y0} ${cx},${y1} ${x1},${y1}`;
  }
  const area = `${line} L${pts[pts.length - 1][0]},${h} L${pts[0][0]},${h} Z`;
  return { line, area, vacia };
}

/* ── Diseño «Funnyleads rebranding» (18-12-2026): detalle de un agente y catálogo de agentes ── */

export const DIAS_DETALLE = 30;

export interface AgentLogRow {
  id: string; rule_id: string | null; status: string; mode?: string | null;
  to_email?: string | null; created_at: string; error_message?: string | null;
}

/** Cifras reales del resumen de un agente de respuestas (últimos `DIAS_DETALLE` días). */
export function metricasAgente(logs: AgentLogRow[], pendientes: number) {
  const n = (s: string) => logs.filter((l) => l.status === s).length;
  const total = logs.length;
  const enviadas = n("sent");
  const sinRevision = logs.filter((l) => l.status === "sent" && l.mode === "auto").length;
  return {
    total,
    enviadas,
    borradores: n("draft"),
    descartadas: n("discarded"),
    fallidas: n("failed"),
    omitidas: n("skipped"),
    pendientes,
    /** % de lo generado que salió sin que nadie lo revisara (null si aún no hay nada). */
    sinTi: total ? Math.round((sinRevision / total) * 100) : null,
  };
}

/** Varias series en la MISMA escala (para la gráfica del detalle): `yBase` es el cero, `yTop` el máximo. */
export function curvasComunes(series: number[][], w: number, yBase: number, yTop: number): { line: string; area: string }[] {
  const max = Math.max(0, ...series.flat());
  return series.map((s) => {
    const n = s.length;
    if (!n) return { line: "", area: "" };
    const pts = s.map((v, i) => [
      Math.round((n <= 1 ? 0 : (i / (n - 1)) * w) * 10) / 10,
      Math.round((max ? yBase - (v / max) * (yBase - yTop) : yBase) * 10) / 10,
    ] as const);
    let line = `M${pts[0][0]},${pts[0][1]}`;
    for (let i = 1; i < pts.length; i++) {
      const [x0, y0] = pts[i - 1];
      const [x1, y1] = pts[i];
      const cx = Math.round(((x0 + x1) / 2) * 10) / 10;
      line += ` C${cx},${y0} ${cx},${y1} ${x1},${y1}`;
    }
    return { line, area: `${line} L${pts[pts.length - 1][0]},${yBase} L${pts[0][0]},${yBase} Z` };
  });
}

/** «hace 12 min», «hace 1 h», «ayer», «hace 3 días» o la fecha corta («12 dic»). */
export function haceCuanto(fecha: string, ahora = new Date()): string {
  const d = new Date(fecha);
  const min = Math.max(0, Math.floor((ahora.getTime() - d.getTime()) / 60_000));
  if (min < 1) return "ahora";
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  const hoy = new Date(ahora); hoy.setHours(0, 0, 0, 0);
  const dia = new Date(d); dia.setHours(0, 0, 0, 0);
  const dias = Math.round((hoy.getTime() - dia.getTime()) / 86_400_000);
  if (dias === 0) return `hace ${h} h`;
  if (dias === 1) return "ayer";
  if (dias < 7) return `hace ${dias} días`;
  return fechaCorta(d);
}

const MESES = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sept", "oct", "nov", "dic"];
export const fechaCorta = (d: Date) => `${d.getDate()} ${MESES[d.getMonth()]}`;

export type FeedKind = "sent" | "draft" | "failed" | "discarded" | "skipped";
/** Una línea de «Actividad» del detalle, con el texto del diseño. */
export function lineaActividad(l: AgentLogRow): { kind: FeedKind; text: string } {
  const a = l.to_email || "un lead";
  switch (l.status) {
    case "sent": return { kind: "sent", text: `Respuesta enviada a ${a}` };
    case "draft": return { kind: "draft", text: `Borrador listo para revisar: ${a}` };
    case "failed": return { kind: "failed", text: `No se pudo enviar a ${a}` };
    case "discarded": return { kind: "discarded", text: `Borrador descartado para ${a}` };
    default: return { kind: "skipped", text: `Sin respuesta para ${a} (omitida)` };
  }
}

/* Agentes que ya trabajan dentro de Funnyleads (los del menú «Agentes IA» de la web). Cada uno lleva a
   su pantalla real; los que la cuenta no puede usar no salen, y el que no existe aún sale «Próximamente». */
export type BuiltinKey = "funny" | "find" | "deliver" | "linkedin" | "follow" | "meet" | "web";
export interface BuiltinAgent { key: BuiltinKey; name: string; desc: string; href?: string; chat?: true; soon?: true }
export interface AgentAccess {
  canFind: boolean; canLeads: boolean; canDeliver: boolean; canLinkedIn: boolean;
  canFollow: boolean; canMeet: boolean;
}
export const BUSCADOR_HREF = "/leads/contactos?tab=buscar";
export function agentesFunnyleads(a: AgentAccess): BuiltinAgent[] {
  const out: (BuiltinAgent | false)[] = [
    { key: "funny", name: "Funny", desc: "Tu asistente de IA en Funnyleads", chat: true },
    a.canLeads && { key: "find", name: "Agente buscador", desc: "Encuentra prospectos con intención de compra", href: a.canFind ? BUSCADOR_HREF : "/leads" },
    a.canDeliver && { key: "deliver", name: "Agente de entregabilidad", desc: "Mantiene tus emails en bandeja de entrada", href: "/deliverability" },
    a.canLinkedIn && { key: "linkedin", name: "Agente de LinkedIn", desc: "Conecta y conversa por ti", href: "/linkedin" },
    a.canFollow && { key: "follow", name: "Agente de seguimiento", desc: "Persigue tus propuestas hasta cerrar", href: "/seguimiento" },
    a.canMeet && { key: "meet", name: "Agente de reuniones", desc: "Agenda en tu Calendly sin idas y vueltas", href: "/settings?tab=conexiones" },
    { key: "web", name: "Agente web", desc: "Convierte visitas en conversaciones", soon: true },
  ];
  return out.filter(Boolean) as BuiltinAgent[];
}
