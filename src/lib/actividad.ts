/* Actividad (18-12-2026): lo que ha pasado en la cuenta, en un solo hilo y por días — respuestas de
   leads, reuniones del calendario y campañas. Puro (con prueba): la página sólo trae las filas. */

export type ActReply = { id: string; from_email: string; from_name: string | null; subject: string | null; received_at: string; labels: string[] | null; campaign_id: string | null };
export type ActMeeting = { id: string; summary: string | null; start_at: string; attendee_email: string; attendee_name: string | null; partstat: string; event_status: string; created_at: string };
export type ActCampaign = { id: string; name: string; status: string; created_at: string };

export type ActKind = "reply" | "meeting" | "campaign";
export type ActItem = {
  id: string; kind: ActKind; at: string;
  title: string; detail: string;
  /** Etiqueta corta (Interesado, Aceptada, Activa…) y su tono. */
  tag: string | null; tone: "green" | "blue" | "violet" | "amber" | "gray" | "red";
  email: string | null; to: string;
};

const INTEREST = ["Interesado", "Reunión", "Reunion"];

export function replyTag(labels: string[] | null): { tag: string | null; tone: ActItem["tone"] } {
  const l = labels ?? [];
  if (l.some((x) => INTEREST.some((k) => x.startsWith(k)))) return { tag: "Interesado", tone: "green" };
  if (l.includes("Pregunta")) return { tag: "Pregunta", tone: "blue" };
  if (l.includes("No interesado") || l.includes("No contactar")) return { tag: "No interesado", tone: "gray" };
  if (l.includes("Fuera / Auto")) return { tag: "Fuera de oficina", tone: "amber" };
  return { tag: null, tone: "gray" };
}

export function meetingTag(partstat: string, eventStatus: string): { tag: string; tone: ActItem["tone"] } {
  if (eventStatus === "cancelled") return { tag: "Cancelada", tone: "red" };
  const p = partstat.toUpperCase();
  if (p === "ACCEPTED") return { tag: "Aceptada", tone: "green" };
  if (p === "DECLINED") return { tag: "Rechazada", tone: "red" };
  if (p === "TENTATIVE") return { tag: "Quizá", tone: "amber" };
  return { tag: "Pendiente", tone: "violet" };
}

export function campaignTag(status: string): { tag: string; tone: ActItem["tone"] } {
  if (status === "active") return { tag: "Activa", tone: "green" };
  if (status === "paused") return { tag: "En pausa", tone: "amber" };
  if (status === "completed") return { tag: "Completada", tone: "blue" };
  if (status === "draft") return { tag: "Borrador", tone: "gray" };
  return { tag: status, tone: "gray" };
}

export function buildFeed(
  replies: ActReply[], meetings: ActMeeting[], campaigns: ActCampaign[],
  campaignName: (id: string | null) => string | null = () => null,
  /** Adónde lleva una reunión. Seguimiento sólo lo abre el dueño; el resto va al Unibox. */
  meetingTo = "/seguimiento",
): ActItem[] {
  const items: ActItem[] = [];
  for (const r of replies) {
    const who = (r.from_name || "").trim() || r.from_email;
    const camp = campaignName(r.campaign_id);
    const t = replyTag(r.labels);
    items.push({
      id: `r-${r.id}`, kind: "reply", at: r.received_at,
      title: `${who} ha respondido`, detail: [r.subject || "(sin asunto)", camp].filter(Boolean).join(" · "),
      tag: t.tag, tone: t.tone, email: r.from_email, to: "/unibox",
    });
  }
  for (const m of meetings) {
    const who = (m.attendee_name || "").trim() || m.attendee_email;
    const t = meetingTag(m.partstat, m.event_status);
    items.push({
      id: `m-${m.id}`, kind: "meeting", at: m.created_at,
      title: `Reunión con ${who}`, detail: [m.summary, fechaHora(m.start_at)].filter(Boolean).join(" · "),
      tag: t.tag, tone: t.tone, email: m.attendee_email, to: meetingTo,
    });
  }
  for (const c of campaigns) {
    const t = campaignTag(c.status);
    items.push({
      id: `c-${c.id}`, kind: "campaign", at: c.created_at,
      title: `Campaña creada: ${c.name}`, detail: "Campañas de email",
      tag: t.tag, tone: t.tone, email: null, to: "/campaigns",
    });
  }
  return items.sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0));
}

const DIAS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

function startOfDay(d: Date) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }

/** «Hoy», «Ayer» o «martes 15 de diciembre». */
export function dayLabel(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const diff = Math.round((startOfDay(now).getTime() - startOfDay(d).getTime()) / 86_400_000);
  if (diff === 0) return "Hoy";
  if (diff === 1) return "Ayer";
  return `${DIAS[d.getDay()]} ${d.getDate()} de ${MESES[d.getMonth()]}`;
}

export function horaCorta(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

export function fechaHora(iso: string): string {
  const d = new Date(iso);
  return `${DIAS[d.getDay()]} ${d.getDate()} de ${MESES[d.getMonth()]}, ${horaCorta(iso)}`;
}

/** Agrupa por día manteniendo el orden (más reciente primero). */
export function groupByDay(items: ActItem[], now = new Date()): { label: string; items: ActItem[] }[] {
  const out: { label: string; items: ActItem[] }[] = [];
  for (const it of items) {
    const label = dayLabel(it.at, now);
    const last = out[out.length - 1];
    if (last && last.label === label) last.items.push(it); else out.push({ label, items: [it] });
  }
  return out;
}
