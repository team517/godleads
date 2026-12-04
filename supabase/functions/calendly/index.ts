// Calendly (04-12-2026). Conecta el Calendly del usuario con un token personal y, desde el Unibox,
// agenda la reunión directamente con quien la pide (sin que tenga que abrir el enlace):
//   · status / connect / settings / disconnect — la tarjeta de Configuración › Perfil;
//   · plan  — propone hueco, invitados y respuestas a las preguntas para un mensaje del Unibox;
//   · book  — reserva en Calendly (POST /invitees) y deja en el Unibox el correo para que acepte la
//             invitación como BORRADOR: sale solo cuando el usuario pulsa Enviar;
//   · cron  — con «Agendar solo» activado, hace lo mismo con las respuestas nuevas que piden reunión.
// El token NUNCA vuelve al navegador ni se escribe en los registros.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.2";
import { cronOrServiceAuthorised, userFromRequest, unauthorized } from "../_shared/cron-auth.ts";
import { replyTextForClassification } from "../_shared/reply-text.ts";
import {
  confirmationEmail, fillAnswers, guestsFrom, localToUtc, parseAiPlan, pickLocation, pickSlot, replySubject,
  type AiPlan, type CalendlyQuestion,
} from "../_shared/calendly.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });
const API = "https://api.calendly.com";
const RUN_BUDGET_MS = 45_000;

type Conn = {
  user_id: string; token: string; calendly_user_uri: string; calendly_email: string | null; calendly_name: string | null;
  timezone: string | null; scheduling_url: string | null; event_type_uri: string | null; event_type_name: string | null; auto_book: boolean;
};

async function cal(token: string, path: string, init: RequestInit = {}): Promise<{ ok: boolean; status: number; data: any }> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 15_000);
  try {
    const r = await fetch(path.startsWith("http") ? path : `${API}${path}`, {
      ...init, signal: ctrl.signal,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers || {}) },
    });
    const data = await r.json().catch(() => ({}));
    return { ok: r.ok, status: r.status, data };
  } catch (e) {
    return { ok: false, status: 0, data: { message: String((e as Error)?.message || e) } };
  } finally { clearTimeout(t); }
}
/** Mensaje de error de Calendly en castellano y sin datos sensibles. */
function calErr(r: { status: number; data: any }): string {
  const msg = [r.data?.title, r.data?.message, ...(Array.isArray(r.data?.details) ? r.data.details.map((d: any) => d?.message) : [])].filter(Boolean).join(" · ");
  if (r.status === 401) return "Calendly no acepta el token (caducado o revocado). Vuelve a conectarlo.";
  if (r.status === 403) return /payment|paid|plan|upgrade/i.test(msg) ? "Tu plan de Calendly no permite agendar por API (hace falta Standard o superior)." : `Calendly no da permiso: ${msg || "revisa los permisos del token"}`;
  return `Calendly (${r.status || "sin respuesta"}): ${msg || "error desconocido"}`.slice(0, 300);
}

async function eventTypes(token: string, userUri: string) {
  const r = await cal(token, `/event_types?user=${encodeURIComponent(userUri)}&active=true&count=100&sort=name:asc`);
  if (!r.ok) throw new Error(calErr(r));
  return (r.data?.collection || []).map((e: any) => ({
    uri: e.uri, name: e.name || e.slug || "Evento", duration: e.duration, scheduling_url: e.scheduling_url,
    kind: e.kind, pooling_type: e.pooling_type, is_paid: !!e.is_paid, booking_method: e.booking_method,
    locations: e.locations || [], custom_questions: e.custom_questions || [],
  }));
}

async function availableSlots(token: string, eventType: string, fromMs: number, days = 21): Promise<string[]> {
  const out: string[] = [];
  let start = Math.max(fromMs, Date.now() + 5 * 60_000);
  const end = start + days * 86400_000;
  while (start < end) {
    const stop = Math.min(end, start + 7 * 86400_000);
    const r = await cal(token, `/event_type_available_times?event_type=${encodeURIComponent(eventType)}&start_time=${new Date(start).toISOString()}&end_time=${new Date(stop).toISOString()}`);
    if (!r.ok) throw new Error(calErr(r));
    for (const s of r.data?.collection || []) if (s?.status === "available" && s.start_time) out.push(s.start_time);
    start = stop;
  }
  return out;
}

async function deepseekJson(system: string, user: string): Promise<string> {
  const key = Deno.env.get("DEEPSEEK_API_KEY") || "";
  if (!key) return "{}";
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 25_000);
  try {
    const r = await fetch("https://api.deepseek.com/chat/completions", {
      method: "POST", signal: ctrl.signal,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify({ model: "deepseek-chat", temperature: 0.3, max_tokens: 700, response_format: { type: "json_object" }, messages: [{ role: "system", content: system }, { role: "user", content: user }] }),
    });
    if (!r.ok) return "{}";
    const j = await r.json();
    return String(j?.choices?.[0]?.message?.content || "{}");
  } catch { return "{}"; } finally { clearTimeout(t); }
}

function nowText(tz: string) {
  return new Intl.DateTimeFormat("es-ES", { timeZone: tz, weekday: "long", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date());
}

/** La IA lee el correo: ¿quiere reunión?, ¿qué hora o día?, nombre, idioma, invitados y respuestas a las preguntas. */
async function aiPlan(msg: any, tz: string, questions: CalendlyQuestion[], ourLast: string): Promise<AiPlan> {
  const text = replyTextForClassification(msg.body_text, msg.body_html).slice(0, 3500);
  const qs = questions.filter((q) => q.enabled !== false).map((q) =>
    `- "${q.name}" (tipo ${q.type}${q.required ? ", obligatoria" : ""}${q.answer_choices?.length ? `, opciones: ${q.answer_choices.map((c) => `"${c}"`).join(" | ")}` : ""})`).join("\n");
  const system = [
    "Lees la respuesta de un prospecto a un correo comercial y preparas la reserva de una reunión en Calendly.",
    "Devuelve SOLO un JSON con estas claves:",
    '{"wants_meeting": bool, "start_local": "YYYY-MM-DDTHH:mm" | null, "day": "YYYY-MM-DD" | null, "first_name": string|null, "last_name": string|null, "company": string|null, "phone": string|null, "language": "es"|"en"|"ca"|..., "guests": [emails], "answers": {"<pregunta exacta>": "<respuesta>"}}',
    "Reglas:",
    "- wants_meeting = true solo si acepta o propone una llamada/reunión/demo o pide el enlace para agendar. Si dice que no, que más adelante sin concretar, o es un automático, false.",
    `- Fechas relativas ("mañana a las 10", "el jueves por la tarde") calculadas desde AHORA en la zona ${tz}. Si da hora, start_local; si solo da día, day y start_local null; "por la tarde" sin hora = 16:00, "por la mañana" = 10:00.`,
    "- guests: correos de otras personas que pide incluir en la reunión (no el suyo).",
    "- first_name / last_name: del nombre del remitente o la firma.",
    "- answers: responde cada pregunta del formulario como si fueras el prospecto, breve y coherente con la conversación y su empresa. Si no hay datos, inventa una respuesta razonable y genérica. En las de opciones, usa exactamente una de las opciones. Nunca inventes un teléfono: si no aparece, deja la respuesta vacía.",
  ].join("\n");
  const user = [
    `AHORA: ${nowText(tz)} (${tz})`,
    `Remitente: ${msg.from_name || ""} <${msg.from_email}>`,
    `Asunto: ${msg.subject || ""}`,
    ourLast ? `Nuestro último correo:\n${ourLast}` : "",
    `Su respuesta:\n${text}`,
    qs ? `Preguntas del formulario de Calendly:\n${qs}` : "El formulario no tiene preguntas.",
  ].filter(Boolean).join("\n\n");
  return parseAiPlan(await deepseekJson(system, user));
}

/** Todo lo necesario para agendar un mensaje: propuesta de hueco, invitados y respuestas. */
async function buildPlan(admin: any, conn: Conn, msg: any) {
  const tz = conn.timezone || "Europe/Madrid";
  const types = await eventTypes(conn.token, conn.calendly_user_uri);
  const et = types.find((e: any) => e.uri === conn.event_type_uri) || types.find((e: any) => !e.is_paid && e.kind === "solo") || types[0];
  if (!et) throw new Error("No hay ningún tipo de evento activo en tu Calendly.");
  if (et.is_paid) throw new Error("Ese tipo de evento cobra por adelantado: Calendly no deja agendarlo por API. Elige otro en Configuración.");

  const { data: accs } = await admin.from("email_accounts").select("email, first_name, last_name").eq("user_id", conn.user_id);
  const own = (accs || []).map((a: any) => String(a.email || "").toLowerCase());
  const account = (accs || []).find((a: any) => String(a.email || "").toLowerCase() === String(msg._account_email || "").toLowerCase());
  const { data: lastOut } = await admin.from("sent_emails").select("subject, body").eq("account_id", msg.account_id).eq("to_email", msg.from_email)
    .not("sent_at", "is", null).order("sent_at", { ascending: false }).limit(1).maybeSingle();
  const ourLast = lastOut ? `${lastOut.subject || ""}\n${replyTextForClassification(null, lastOut.body || "")}`.slice(0, 1000) : "";

  const ai = await aiPlan(msg, tz, et.custom_questions || [], ourLast);
  const pref = { start: ai.start_local ? localToUtc(ai.start_local, tz) : null, day: ai.day };
  const fromMs = pref.start ? Math.min(Date.parse(pref.start), Date.now() + 86400_000) - 86400_000 : Date.now();
  const slots = await availableSlots(conn.token, et.uri, fromMs, pref.start || pref.day ? 21 : 14);
  const pick = pickSlot(slots, pref, tz);
  const guests = guestsFrom([msg.to_emails, msg.cc_emails, ai.guests.join(", ")], [msg.from_email, ...own, conn.calendly_email || ""]);
  const { answers, missing } = fillAnswers(et.custom_questions || [], ai.answers, { company: ai.company, phone: ai.phone, lang: ai.language });
  const fromName = String(msg.from_name || "").replace(/["<>]/g, "").trim();
  const name = [ai.first_name, ai.last_name].filter(Boolean).join(" ") || (fromName && !fromName.includes("@") ? fromName : "") || String(msg.from_email).split("@")[0];
  return {
    event_type: { uri: et.uri, name: et.name, duration: et.duration, pooling_type: et.pooling_type, locations: et.locations },
    timezone: tz, wants_meeting: ai.wants_meeting, requested: pref, language: ai.language,
    slot: pick?.start || null, how: pick?.how || null,
    slots: [...new Set(slots)].filter((s) => Date.parse(s) > Date.now() + 15 * 60_000).slice(0, 60),
    invitee: { email: String(msg.from_email).toLowerCase(), name, first_name: ai.first_name || name.split(" ")[0] },
    guests, answers, missing,
    sender_name: [account?.first_name, account?.last_name].filter(Boolean).join(" ").trim() || conn.calendly_name || "",
  };
}

/** Reserva en Calendly y deja el correo de confirmación como borrador en el Unibox. */
async function book(admin: any, conn: Conn, msg: any, input: {
  event_type: string; start_time: string; name: string; first_name?: string; guests: string[]; answers: { question: string; answer: string; position: number }[];
  language?: string; sender_name?: string; how?: string | null; requested?: string | null; source: "manual" | "auto"; locations?: any[]; pooling_type?: string | null;
}) {
  const tz = conn.timezone || "Europe/Madrid";
  // Reclamar el mensaje: una fila por mensaje (índice único). Si ya está, no se reserva dos veces.
  const { data: claim, error: claimErr } = await admin.from("calendly_bookings").insert({
    user_id: conn.user_id, inbox_message_id: msg.id, to_email: String(msg.from_email).toLowerCase(), status: "pending", source: input.source,
    start_time: input.start_time, guests: input.guests,
  }).select("id").single();
  if (claimErr) {
    const { data: prev } = await admin.from("calendly_bookings").select("id, status").eq("inbox_message_id", msg.id).maybeSingle();
    if (prev && (prev.status === "failed" || prev.status === "skipped")) {
      await admin.from("calendly_bookings").update({ status: "pending", error: null, source: input.source, start_time: input.start_time, guests: input.guests }).eq("id", prev.id);
      return book2(admin, conn, msg, input, prev.id, tz);
    }
    throw new Error("Este mensaje ya tiene una reunión agendada.");
  }
  return book2(admin, conn, msg, input, claim.id, tz);
}

async function book2(admin: any, conn: Conn, msg: any, input: Parameters<typeof book>[3], rowId: string, tz: string) {
  const body: Record<string, unknown> = {
    event_type: input.event_type,
    start_time: new Date(input.start_time).toISOString(),
    invitee: { email: String(msg.from_email).toLowerCase(), name: input.name, timezone: tz },
  };
  const loc = pickLocation(input.locations, input.pooling_type);
  if (loc) body.location = loc;
  if (input.answers?.length) body.questions_and_answers = input.answers;
  if (input.guests?.length) body.event_guests = input.guests.slice(0, 10);

  let r = await cal(conn.token, "/invitees", { method: "POST", body: JSON.stringify(body) });
  let moved = input.how === "near" || input.how === "next" ? !!input.requested : false;
  // Hueco recién ocupado: se busca el siguiente libre y se intenta una vez más.
  if (!r.ok && (r.status === 404 || r.status === 409 || /slot|available|unavailable|time/i.test(JSON.stringify(r.data || {})))) {
    const slots = await availableSlots(conn.token, input.event_type, Date.parse(input.start_time), 14).catch(() => [] as string[]);
    const next = pickSlot(slots, { start: input.start_time }, tz);
    if (next && next.start !== body.start_time) {
      body.start_time = next.start; moved = true;
      r = await cal(conn.token, "/invitees", { method: "POST", body: JSON.stringify(body) });
    }
  }
  if (!r.ok) {
    const err = calErr(r);
    await admin.from("calendly_bookings").update({ status: "failed", error: err }).eq("id", rowId);
    throw new Error(err);
  }
  const inv = r.data?.resource || {};
  const start = String(body.start_time);
  const draft = confirmationEmail({ firstName: input.first_name || input.name, iso: start, tz, lang: input.language, guests: input.guests, senderName: input.sender_name, moved });
  await admin.from("calendly_bookings").update({
    status: "booked", start_time: start, event_uri: inv.event || null, invitee_uri: inv.uri || null,
    reschedule_url: inv.reschedule_url || null, cancel_url: inv.cancel_url || null, error: null,
  }).eq("id", rowId);
  // Con el botón del Unibox el correo va al cuadro de respuesta y lo envía el usuario con «Responder».
  // En el modo automático no hay nadie delante: queda como borrador en el Unibox, listo para Enviar.
  let draftId: string | null = null;
  if (input.source === "auto") {
    const { data: log } = await admin.from("auto_reply_log").insert({
      user_id: conn.user_id, rule_id: null, inbox_message_id: msg.id, to_email: msg.from_email,
      subject: msg.subject || "", draft_subject: replySubject(msg.subject), ai_response: draft, status: "draft", mode: "draft",
    }).select("id").single();
    draftId = log?.id || null;
  }
  return { start_time: start, moved, draft, draft_id: draftId };
}

async function loadMessage(admin: any, userId: string, id: string) {
  const { data: msg } = await admin.from("inbox_messages")
    .select("id, user_id, account_id, from_email, from_name, subject, body_text, body_html, to_emails, cc_emails, received_at, labels")
    .eq("id", id).eq("user_id", userId).maybeSingle();
  if (!msg) throw new Error("No encuentro ese mensaje.");
  const { data: acc } = await admin.from("email_accounts").select("email").eq("id", msg.account_id).maybeSingle();
  return { ...msg, _account_email: acc?.email || "" };
}

const ROBOT = /^(notifications?|no-?reply|donotreply|do-not-reply|postmaster|mailer-daemon|bounces?)[@+-]|@(?:[a-z0-9-]+\.)*(calendly\.com|hubspot\.com|google\.com|zoom\.us)$/i;

/** Cron: respuestas nuevas «Interesado» (juzgadas por el servidor) que piden reunión → reserva + borrador. */
async function runAuto(admin: any) {
  const started = Date.now();
  const stat = { users: 0, checked: 0, booked: 0, skipped: 0, failed: 0 };
  const { data: conns } = await admin.from("calendly_connections").select("*").eq("auto_book", true).not("event_type_uri", "is", null);
  for (const conn of (conns || []) as Conn[]) {
    if (Date.now() - started > RUN_BUDGET_MS) break;
    stat.users++;
    const since = new Date(Date.now() - 24 * 3600_000).toISOString();
    // Solo desde que se activó (connected/updated) para no agendar respuestas antiguas de golpe.
    const { data: c2 } = await admin.from("calendly_connections").select("auto_since").eq("user_id", conn.user_id).maybeSingle();
    const from = c2?.auto_since && c2.auto_since > since ? c2.auto_since : since;
    const { data: msgs } = await admin.from("inbox_messages")
      .select("id, user_id, account_id, from_email, from_name, subject, body_text, body_html, to_emails, cc_emails, received_at, labels")
      .eq("user_id", conn.user_id).eq("is_warmup", false).eq("is_archived", false)
      .gte("received_at", from).contains("labels", ["IA"]).overlaps("labels", ["Interesado"])
      .order("received_at", { ascending: true }).limit(15);
    if (!msgs?.length) continue;
    const { data: done } = await admin.from("calendly_bookings").select("inbox_message_id").in("inbox_message_id", msgs.map((m: any) => m.id));
    const seen = new Set((done || []).map((d: any) => d.inbox_message_id));
    const { data: accs } = await admin.from("email_accounts").select("id, email").eq("user_id", conn.user_id);
    const own = new Set((accs || []).map((a: any) => String(a.email || "").toLowerCase()));
    const accEmail = new Map((accs || []).map((a: any) => [a.id, a.email]));
    for (const m of msgs) {
      if (Date.now() - started > RUN_BUDGET_MS) break;
      if (seen.has(m.id)) continue;
      const sender = String(m.from_email || "").toLowerCase();
      const skip = async (why: string) => { stat.skipped++; await admin.from("calendly_bookings").insert({ user_id: conn.user_id, inbox_message_id: m.id, to_email: sender, status: "skipped", source: "auto", error: why }); };
      if (!sender || own.has(sender) || ROBOT.test(sender)) { await skip("remitente no válido"); continue; }
      stat.checked++;
      // Una persona ya contestó después: no se pisa.
      const { data: human } = await admin.from("sent_emails").select("id").eq("account_id", m.account_id).eq("to_email", m.from_email).gt("sent_at", m.received_at).limit(1);
      if (human?.length) { await skip("ya se le respondió"); continue; }
      // Ya tiene una reunión reservada (otro mensaje suyo en los últimos 14 días).
      const { data: prev } = await admin.from("calendly_bookings").select("id").eq("user_id", conn.user_id).eq("to_email", sender).eq("status", "booked")
        .gte("created_at", new Date(Date.now() - 14 * 86400_000).toISOString()).limit(1);
      if (prev?.length) { await skip("ya tiene reunión"); continue; }
      try {
        const plan = await buildPlan(admin, conn, { ...m, _account_email: accEmail.get(m.account_id) || "" });
        if (!plan.wants_meeting) { await skip("no pide reunión"); continue; }
        if (!plan.slot) { await skip("sin huecos libres"); continue; }
        if (plan.missing.length) { await skip(`faltan respuestas: ${plan.missing.join(", ")}`); continue; }
        await book(admin, conn, m, {
          event_type: plan.event_type.uri, start_time: plan.slot, name: plan.invitee.name, first_name: plan.invitee.first_name,
          guests: plan.guests, answers: plan.answers, language: plan.language, sender_name: plan.sender_name,
          how: plan.how, requested: plan.requested.start, source: "auto", locations: plan.event_type.locations, pooling_type: plan.event_type.pooling_type,
        });
        stat.booked++;
      } catch (e) {
        stat.failed++;
        const msg = String((e as Error)?.message || e).slice(0, 300);
        const { data: row } = await admin.from("calendly_bookings").select("id").eq("inbox_message_id", m.id).maybeSingle();
        if (row) await admin.from("calendly_bookings").update({ status: "failed", error: msg }).eq("id", row.id);
        else await admin.from("calendly_bookings").insert({ user_id: conn.user_id, inbox_message_id: m.id, to_email: sender, status: "failed", source: "auto", error: msg });
      }
    }
  }
  return stat;
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
  let body: any = {};
  try { body = await req.json(); } catch { body = {}; }

  if (cronOrServiceAuthorised(req, body)) {
    try { return json({ ok: true, ...(await runAuto(admin)) }); } catch (e) { return json({ error: String((e as Error)?.message || e) }, 500); }
  }
  const user = await userFromRequest(req);
  if (!user) return unauthorized(cors);
  const action = String(body.action || "status");

  try {
    const { data: row } = await admin.from("calendly_connections").select("*").eq("user_id", user.id).maybeSingle();
    const conn = row as Conn | null;
    const publicInfo = async (c: Conn) => ({
      connected: true, email: c.calendly_email, name: c.calendly_name, timezone: c.timezone, scheduling_url: c.scheduling_url,
      event_type_uri: c.event_type_uri, event_type_name: c.event_type_name, auto_book: c.auto_book,
      event_types: (await eventTypes(c.token, c.calendly_user_uri).catch(() => [])).map((e: any) => ({ uri: e.uri, name: e.name, duration: e.duration, is_paid: e.is_paid, kind: e.kind, questions: (e.custom_questions || []).filter((q: any) => q.enabled !== false).length })),
    });

    if (action === "status") return json(conn ? await publicInfo(conn) : { connected: false });

    if (action === "connect") {
      const token = String(body.token || "").trim();
      if (token.length < 20) return json({ error: "Pega el token personal de Calendly." }, 400);
      const me = await cal(token, "/users/me");
      if (!me.ok) return json({ error: calErr(me) }, 400);
      const u = me.data?.resource || {};
      const types = await eventTypes(token, u.uri).catch(() => []);
      const first = types.find((e: any) => !e.is_paid && e.kind === "solo") || types[0];
      const keep = conn && conn.calendly_user_uri === u.uri && conn.event_type_uri ? { event_type_uri: conn.event_type_uri, event_type_name: conn.event_type_name } : { event_type_uri: first?.uri || null, event_type_name: first?.name || null };
      const { error } = await admin.from("calendly_connections").upsert({
        user_id: user.id, token, calendly_user_uri: u.uri, calendly_email: u.email || null, calendly_name: u.name || null,
        timezone: u.timezone || "Europe/Madrid", scheduling_url: u.scheduling_url || null, ...keep,
        auto_book: conn?.auto_book ?? false, updated_at: new Date().toISOString(),
      }, { onConflict: "user_id" });
      if (error) throw error;
      const { data: fresh } = await admin.from("calendly_connections").select("*").eq("user_id", user.id).single();
      return json(await publicInfo(fresh as Conn));
    }

    if (!conn) return json({ error: "Conecta primero tu Calendly en Configuración › Perfil." }, 400);

    if (action === "settings") {
      const upd: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (typeof body.event_type_uri === "string") {
        const et = (await eventTypes(conn.token, conn.calendly_user_uri)).find((e: any) => e.uri === body.event_type_uri);
        if (!et) return json({ error: "Ese tipo de evento no existe o no está activo." }, 400);
        if (et.is_paid) return json({ error: "Ese tipo de evento cobra por adelantado y Calendly no deja agendarlo por API." }, 400);
        upd.event_type_uri = et.uri; upd.event_type_name = et.name;
      }
      if (typeof body.auto_book === "boolean") { upd.auto_book = body.auto_book; if (body.auto_book && !conn.auto_book) upd.auto_since = new Date().toISOString(); }
      const { error } = await admin.from("calendly_connections").update(upd).eq("user_id", user.id);
      if (error) throw error;
      const { data: fresh } = await admin.from("calendly_connections").select("*").eq("user_id", user.id).single();
      return json(await publicInfo(fresh as Conn));
    }

    if (action === "disconnect") {
      await admin.from("calendly_connections").delete().eq("user_id", user.id);
      return json({ connected: false });
    }

    if (action === "plan") {
      const msg = await loadMessage(admin, user.id, String(body.message_id || ""));
      return json(await buildPlan(admin, conn, msg));
    }

    if (action === "book") {
      const msg = await loadMessage(admin, user.id, String(body.message_id || ""));
      const start = String(body.start_time || "");
      if (!Number.isFinite(Date.parse(start)) || Date.parse(start) < Date.now()) return json({ error: "Elige una hora futura." }, 400);
      const types = await eventTypes(conn.token, conn.calendly_user_uri);
      const et = types.find((e: any) => e.uri === (body.event_type || conn.event_type_uri));
      if (!et) return json({ error: "El tipo de evento ya no está activo en Calendly." }, 400);
      const guests = guestsFrom([(Array.isArray(body.guests) ? body.guests : []).join(", ")], [msg.from_email, conn.calendly_email || ""]);
      const { answers, missing } = fillAnswers(et.custom_questions, Object.fromEntries((Array.isArray(body.answers) ? body.answers : []).map((a: any) => [a.question, a.answer])), { lang: body.language });
      if (missing.length) return json({ error: `Falta responder: ${missing.join(", ")}` }, 400);
      const res = await book(admin, conn, msg, {
        event_type: et.uri, start_time: start, name: String(body.name || msg.from_name || msg.from_email).slice(0, 120), first_name: body.first_name,
        guests, answers, language: body.language, sender_name: body.sender_name, how: body.how ?? null, requested: body.requested ?? null,
        source: "manual", locations: et.locations, pooling_type: et.pooling_type,
      });
      return json({ ok: true, ...res });
    }

    return json({ error: "Acción desconocida" }, 400);
  } catch (e) {
    return json({ error: String((e as Error)?.message || e).slice(0, 400) }, 400);
  }
});
