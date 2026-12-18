// LinkedIn (18-12-2026): la secuencia (lista de pasos con esperas) dibujada como el workflow del diseño.
// No inventa ramas: la única condición es la de la invitación, que es lo que hace el motor (si acepta
// sigue con los mensajes; si no acepta en `withdraw_after_days`, retira la invitación y sigue solo
// con los correos que haya).
import { FLOW_TEMPLATES, type FlowTemplate, type LiStep, type StepKind } from "@/lib/linkedin";
import { IC, GMAIL_LOGO, LI_LOGO } from "./design";

export type NodeType = "start" | "visit" | "invite" | "msg" | "email" | "follow" | "whatsapp" | "wait" | "cond" | "end";
export interface WfNode { id: string; t: NodeType; col: number; row: number; label: string; sub: string; step?: number }
export type WfEdge = [string, string, string?];

/** Aspecto de cada tipo de nodo (copiado del diseño: TM). */
export const NODE_META: Record<NodeType, { name: string; d: string; bg: string; img?: string; kind: string }> = {
  start: { name: "Nuevo lead", d: IC.users, bg: "#0A66C2", img: LI_LOGO, kind: "Inicio" },
  visit: { name: "Visitar perfil", d: IC.eye, bg: "linear-gradient(135deg,#0A66C2,#03C8F0)", kind: "Acción automática" },
  invite: { name: "Invitación", d: IC.invite, bg: "linear-gradient(135deg,#1D33FD,#4F5BFF)", kind: "Acción de LinkedIn" },
  msg: { name: "Mensaje", d: IC.msg, bg: "linear-gradient(135deg,#6A1BFD,#9B5CFF)", kind: "Acción de LinkedIn" },
  follow: { name: "Seguir perfil", d: IC.follow, bg: "linear-gradient(135deg,#D001FB,#F05BFF)", kind: "Acción automática" },
  whatsapp: { name: "WhatsApp", d: IC.msg, bg: "linear-gradient(135deg,#16A34A,#22C55E)", kind: "WhatsApp" },
  email: { name: "Email", d: IC.mail, bg: "#FFFFFF", img: GMAIL_LOGO, kind: "Email" },
  wait: { name: "Esperar", d: IC.clock, bg: "linear-gradient(135deg,#F59E0B,#FBBF24)", kind: "Espera" },
  cond: { name: "Condición", d: IC.cond, bg: "linear-gradient(135deg,#03C8F0,#1D33FD)", kind: "Condición" },
  end: { name: "Fin", d: IC.flag, bg: "linear-gradient(135deg,#71717A,#A1A1AA)", kind: "Final" },
};

export const KIND_NODE: Record<StepKind, NodeType> = { visit: "visit", invite: "invite", message: "msg", email: "email", follow: "follow", whatsapp: "whatsapp" };

const dias = (n: number) => (n === 1 ? "1 día" : `${n} días`);

/** Nombre del paso en el lienzo («Mensaje 2», «Invitación con nota»…). */
export function stepLabel(steps: LiStep[], i: number): string {
  const s = steps[i];
  const nth = (k: StepKind) => steps.slice(0, i + 1).filter((x) => x.kind === k).length;
  const total = (k: StepKind) => steps.filter((x) => x.kind === k).length;
  switch (s.kind) {
    case "visit": return "Visitar perfil";
    case "follow": return "Seguir perfil";
    case "invite": return s.body.trim() ? "Invitación con nota" : "Invitación sin nota";
    case "message": return total("message") > 1 ? `Mensaje ${nth("message")}` : "Mensaje";
    case "email": return total("email") > 1 ? `Email ${nth("email")}` : "Email";
    case "whatsapp": return "WhatsApp";
  }
}

/** Nodos y uniones del workflow a partir de los pasos. */
export function buildGraph(steps: LiStep[], opts: { withdrawDays: number; leadsSub?: string }): { nodes: WfNode[]; edges: WfEdge[]; tail: string; tailYes: boolean } {
  const nodes: WfNode[] = [{ id: "s", t: "start", col: 0, row: 0, label: "Nuevo lead", sub: opts.leadsSub || "Tu lista" }];
  const edges: WfEdge[] = [];
  let prev = "s", col = 1, row = 0, pending: string | undefined;
  const link = (id: string) => { edges.push(pending ? [prev, id, pending] : [prev, id]); pending = undefined; prev = id; };
  const inv = steps.findIndex((s) => s.kind === "invite");
  steps.forEach((s, i) => {
    if (s.delay_days > 0) {
      nodes.push({ id: `w${i}`, t: "wait", col, row, label: `Esperar ${dias(s.delay_days)}`, sub: i === 0 ? "tras lanzar" : i - 1 === inv ? "tras aceptar" : "", step: i });
      link(`w${i}`); col++;
    }
    nodes.push({ id: `p${i}`, t: KIND_NODE[s.kind], col, row, label: stepLabel(steps, i), sub: s.kind === "email" ? "Tu buzón" : "", step: i });
    link(`p${i}`); col++;
    if (i === inv) {
      nodes.push({ id: "c", t: "cond", col, row, label: "¿Acepta?", sub: `Hasta ${dias(opts.withdrawDays)}` });
      link("c");
      // Rama «No»: se retira la invitación y siguen solo los correos.
      nodes.push({ id: "x", t: "end", col: col + 1, row: row + 1, label: "Retirar invitación", sub: "" });
      edges.push(["c", "x", "No"]);
      let nPrev = "x", nCol = col + 2;
      steps.forEach((e, j) => {
        if (j <= i || e.kind !== "email") return;
        nodes.push({ id: `n${j}`, t: "email", col: nCol, row: row + 1, label: stepLabel(steps, j), sub: "Tu buzón", step: j });
        edges.push([nPrev, `n${j}`]); nPrev = `n${j}`; nCol++;
      });
      col++; row -= 1; pending = "Sí";
    }
  });
  return { nodes, edges, tail: prev, tailYes: pending === "Sí" };
}

/** Días de espera de una secuencia (suma de esperas). */
export const flowDays = (steps: LiStep[]) => steps.reduce((a, s) => a + (Number(s.delay_days) || 0), 0);

// ── Geometría (la misma del diseño) ──────────────────────────────────────────────────────────────
export const GEO = { x0: 40, cx: 165, cy: 130, w: 120, t: 60 };
export const curve = (x1: number, y1: number, x2: number, y2: number) => { const mx = (x1 + x2) / 2; return `M${x1} ${y1} C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}`; };
export const NEG = ["No", "No responde"];

/** Miniatura de la tarjeta de plantilla (MINI del diseño). */
export function miniGraph(g: { nodes: WfNode[]; edges: WfEdge[] }) {
  const W = 330;
  const mc = Math.max(1, ...g.nodes.map((n) => n.col));
  const cx = Math.min(58, (W - 60) / mc);
  const ox = Math.max(18, (W - mc * cx - 30) / 2);
  const P = (n: WfNode) => ({ x: ox + n.col * cx, y: 60 + n.row * 40 });
  const byId = new Map(g.nodes.map((n) => [n.id, n]));
  const nodes = g.nodes.map((n) => ({ ...P(n), n }));
  const ed = g.edges.map((e) => { const a = byId.get(e[0]), b = byId.get(e[1]); if (!a || !b) return ""; const p = P(a), q = P(b); return curve(p.x + 30, p.y + 15, q.x, q.y + 15); }).join(" ");
  return { nodes, ed };
}

// ── Plantillas: cómo se enseñan (nombre, etiqueta y categoría del diseño) ─────────────────────────
export type TplCat = "conectar" | "multi" | "reactivar" | "seguidores" | "guardados";
export const TPL_CATS: [TplCat | "all", string][] = [["all", "Todas"], ["conectar", "Conectar"], ["multi", "Multicanal"], ["reactivar", "Reactivar"], ["seguidores", "Seguidores"], ["guardados", "Guardadas"]];
export const TPL_VIEW: Record<string, { name: string; tag: string; tone: "green" | "blue" | "amber" | "violet" | "magenta" | "li" | "gray"; desc: string; cat: TplCat }> = {
  conexion: { name: "Conectar y conversar", tag: "Más usado", tone: "green", desc: "Visita, invitación con nota y dos mensajes si acepta. El clásico que mejor funciona.", cat: "conectar" },
  multicanal: { name: "LinkedIn + Email", tag: "Multicanal", tone: "blue", desc: "Tres mensajes por LinkedIn y, si no responde o no acepta la invitación, Funny sigue por email.", cat: "multi" },
  "sin-nota": { name: "Invitación sin nota", tag: "Cuentas gratuitas", tone: "amber", desc: "LinkedIn gratis solo deja unas 5 notas al mes: invita sin nota y escribe en cuanto acepte.", cat: "conectar" },
  "solo-conectar": { name: "Solo conectar", tag: "Crecer tu red", tone: "violet", desc: "Visita e invita con nota. Para ganar contactos antes de escribir.", cat: "conectar" },
  seguidores: { name: "Seguidores", tag: "Nuevo", tone: "magenta", desc: "Sigue a la gente de tu lista un poco cada día, sin invitaciones ni mensajes: solo visibilidad.", cat: "seguidores" },
  contactos: { name: "Reactivar contactos", tag: "1.er grado", tone: "li", desc: "Para gente que ya es tu contacto: dos mensajes personales y un email si no responde.", cat: "reactivar" },
  "solo-correo": { name: "Solo email", tag: "Email", tone: "gray", desc: "Empieza la conversación directamente por email, con un seguimiento a los 4 días.", cat: "multi" },
};

/** Nombre con el que se enseña el flujo de una campaña: la plantilla si coincide, o «N pasos». */
export function flowName(steps: { kind: string; body?: string | null }[]): string {
  const sig = (s: { kind: string; body?: string | null }) => s.kind === "invite" ? `invite${(s.body || "").trim() ? "+" : "-"}` : s.kind;
  const t = FLOW_TEMPLATES.find((f) => f.steps.length === steps.length && f.steps.every((s, i) => sig(s) === sig(steps[i])));
  if (t) return TPL_VIEW[t.id]?.name || t.name;
  if (!steps.length) return "Desde cero";
  return `${steps.length} ${steps.length === 1 ? "paso" : "pasos"}`;
}

export const templateView = (t: FlowTemplate) => TPL_VIEW[t.id] || { name: t.name, tag: t.badge || "Guardada", tone: "violet" as const, desc: t.description, cat: "guardados" as TplCat };
