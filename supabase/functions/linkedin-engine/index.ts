// LinkedIn (28-11-2026): el motor de las campañas. Lo ejecuta el cron cada 2 minutos.
//
// Cada pasada, cada cuenta de LinkedIn hace COMO MUCHO UNA acción (visitar, invitar, escribir o
// comprobar si alguien aceptó) y espera de 3 a 9 minutos al azar hasta la siguiente: LinkedIn
// detecta los ritmos regulares. Sólo en su horario y días, y con topes diarios por cuenta.
//
//   pending/active → ejecuta su paso actual (visit | invite | message)
//   invited        → espera a que acepte (aviso de Unipile o, si no llega, mirar su perfil cada
//                    ~12 h); pasado el plazo de la campaña, retira la invitación (no_accepted)
//   connected      → sigue con los mensajes; antes de cada uno mira si ya contestó
//   replied / finished / not_accepted / failed / skipped → nada más
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.2";
import { healDown, sweepUnlinked } from "../_shared/channel-cleanup.ts";
import { WHATSAPP_ENABLED } from "../_shared/whatsapp.ts";
import { cronOrServiceAuthorised, unauthorized } from "../_shared/cron-auth.ts";
import { channelsAllowedForUser } from "../_shared/channel-plans.ts";
import {
  classifyUnipileError, DAILY_FOLLOWS_DEFAULT, fitInviteNote, followShareToday, followSlot, FREE_NOTES_PER_MONTH, INVITE_NOTE_MAX, INVITE_NOTE_MAX_FREE, inWindow, invitesLeftToday, jitterMs,
  localClock, nextWindowStart, renderText, sendDaysLeftInWeek, startOfLocalDay, startOfLocalWeek, WEEKLY_FOLLOWS_DEFAULT, WEEKLY_INVITES_DEFAULT,
} from "../_shared/linkedin.ts";
import { loadPlatform, markAccepted, markReplied } from "../_shared/linkedin-db.ts";
import { unipile, UnipileError, unipileErrorText, type UnipileConfig } from "../_shared/unipile.ts";
import {
  claimWaSlot, emailReplySince, lastReplyInChat, logWaSend, pauseWaAccount, sendWa, waBudget, waCanSendNow, WaSendError, type WaAccountRow,
} from "../_shared/whatsapp-db.ts";

const corsHeaders = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const BUDGET_MS = 100_000;

/** Que la cola de correos salga ya (en "Enviar ahora"), sin esperar al minuto del cron. */
async function flushEmails() {
  try {
    await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/send-scheduled-replies`, {
      method: "POST", headers: { Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`, "content-type": "application/json" }, body: "{}",
    });
  } catch { /* lo enviará el cron en menos de un minuto */ }
}
const PROFILE_CAP = 100;            // consultas de perfil al día por cuenta (recomendación de Unipile)
// Si alguien aceptó lo dice el aviso de Unipile; mirar su perfil es sólo el respaldo, y espaciado.
const RECHECK_MIN_H = 36, RECHECK_MAX_H = 60;
const DAY = 86_400_000;

// deno-lint-ignore no-explicit-any
type Any = any;
interface Step { id: string; step_order: number; kind: "visit" | "invite" | "message" | "email" | "whatsapp" | "follow"; delay_days: number; body: string; subject: string }
interface Account {
  id: string; user_id: string; unipile_account_id: string; own_provider_id: string | null; status: string;
  daily_invites: number; daily_messages: number; daily_visits: number; daily_follows: number | null; weekly_follows: number | null; weekly_invites: number | null; is_premium: boolean | null;
  send_start_hour: number; send_end_hour: number; timezone: string; send_days: number[];
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const reqBody = await req.json().catch(() => ({}));
  if (!cronOrServiceAuthorised(req, reqBody)) return unauthorized(corsHeaders);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const started = Date.now();
  const nowIso = new Date().toISOString();

  // "Enviar ahora" de un contacto (desde linkedin-api): sólo ese contacto, ya, fuera de horario y sin
  // esperar el turno de la cuenta (los topes del día sí cuentan).
  if (typeof reqBody?.force_lead === "string" && /^[0-9a-f-]{36}$/.test(reqBody.force_lead)) {
    const { data: lead } = await admin.from("linkedin_leads").select("id, campaign_id").eq("id", reqBody.force_lead).maybeSingle();
    if (!lead) return json({ result: "no_lead" });
    const { data: camp } = await admin.from("linkedin_campaigns").select("account_id").eq("id", (lead as Any).campaign_id).maybeSingle();
    const { data: acc0 } = camp?.account_id ? await admin.from("linkedin_accounts").select("*").eq("id", camp.account_id).maybeSingle() : { data: null };
    if (!acc0 || (acc0 as Account).status !== "ok") return json({ result: "no_account" });
    const platform0 = await loadPlatform(admin);
    if (!platform0) return json({ result: "no_key" });
    try { return json({ result: await runAccount(admin, acc0 as Account, { apiKey: platform0.api_key }, { leadId: (lead as Any).id }) }); }
    catch (e) { return json({ result: `error: ${(e as Error).message}` }); }
  }

  const { data: accs } = await admin.from("linkedin_accounts").select("*")
    .eq("status", "ok").lte("next_action_at", nowIso)
    .or(`paused_until.is.null,paused_until.lte.${nowIso}`)
    .order("next_action_at").limit(40);

  // Una sola clave para toda la plataforma (la pone el administrador en /linkedin).
  const platform = await loadPlatform(admin);
  const platformCfg: UnipileConfig | null = platform ? { apiKey: platform.api_key } : null;
  const cfgFor = async (_userId: string) => platformCfg;

  // Cuentas desvinculadas (05-12-2026): se quitan de Unipile aunque no llegara el aviso.
  const dropped = await sweepUnlinked(admin, platformCfg, "linkedin").catch(() => 0);
  const healed = await healDown(admin, platformCfg, "linkedin").catch(() => 0);
  const summary: Record<string, string> = {};
  for (const acc of (accs || []) as Account[]) {
    if (Date.now() - started > BUDGET_MS) break;
    try {
      summary[acc.id] = await runAccount(admin, acc, await cfgFor(acc.user_id));
    } catch (e) {
      summary[acc.id] = `error: ${(e as Error).message}`;
      await admin.from("linkedin_accounts").update({ next_action_at: new Date(Date.now() + 10 * 60_000).toISOString() }).eq("id", acc.id);
    }
  }
  return json({ accounts: (accs || []).length, dropped, healed, summary });
});

async function runAccount(admin: Any, acc: Account, cfg: UnipileConfig | null, opts: { leadId?: string } = {}): Promise<string> {
  const now = new Date();
  const forced = !!opts.leadId;
  const setNext = (at: Date, extra: Record<string, unknown> = {}) =>
    admin.from("linkedin_accounts").update({ next_action_at: at.toISOString(), updated_at: now.toISOString(), ...extra }).eq("id", acc.id);

  if (!cfg) { await setNext(new Date(now.getTime() + 60 * 60_000)); return "sin clave"; }
  // Plan (01-12-2026): si el dueño de la cuenta ya no tiene Growth/Scale (p. ej. bajó a Starter), no se envía nada.
  if (!(await channelsAllowedForUser(admin, acc.user_id))) { if (!forced) await setNext(new Date(now.getTime() + 6 * 60 * 60_000)); return "plan_sin_canales"; }
  if (!forced && !inWindow(acc, now)) { await setNext(new Date(nextWindowStart(acc, now).getTime() + jitterMs(0, 25))); return "fuera de horario"; }

  // ¿Premium o gratuita? Cambia el tamaño y el número de notas de las invitaciones. Si aún no se
  // sabe (nadie pulsó "Actualizar estado"), se mira una vez aquí.
  if (acc.is_premium === null || acc.is_premium === undefined) {
    try {
      const me = await unipile<Any>(cfg, "GET", `/${encodeURIComponent(acc.unipile_account_id)}/users/me`);
      const prem = me?.specifics?.is_premium ?? me?.is_premium;
      if (typeof prem === "boolean") { acc.is_premium = prem; await admin.from("linkedin_accounts").update({ is_premium: prem }).eq("id", acc.id); }
    } catch { /* se intenta en la siguiente pasada */ }
  }

  // Campañas activas que ya han empezado (las programadas esperan a su fecha).
  let campQ = admin.from("linkedin_campaigns").select("id, withdraw_after_days, launched_at, email_account_id, whatsapp_account_id, start_at, daily_new_leads");
  if (forced) {
    const { data: l0 } = await admin.from("linkedin_leads").select("campaign_id").eq("id", opts.leadId).maybeSingle();
    campQ = campQ.eq("id", (l0 as Any)?.campaign_id || "00000000-0000-0000-0000-000000000000");
  } else campQ = campQ.eq("account_id", acc.id).eq("status", "active").or(`start_at.is.null,start_at.lte.${now.toISOString()}`);
  const { data: camps } = await campQ;
  const campaigns = new Map<string, { withdraw_after_days: number; launched_at: string | null; email_account_id: string | null; whatsapp_account_id: string | null; daily_new_leads: number | null }>(((camps || []) as Any[]).map((c) => [c.id, c]));
  if (!campaigns.size) { if (!forced) await setNext(new Date(now.getTime() + 20 * 60_000)); return "sin campañas activas"; }

  // Lo hecho hoy (día local de la cuenta).
  const { data: today } = await admin.from("linkedin_activity").select("kind")
    .eq("account_id", acc.id).eq("ok", true).gte("created_at", startOfLocalDay(now, acc.timezone).toISOString())
    .in("kind", ["visit", "check", "invite", "message", "follow"]).limit(2000);
  const used = { visit: 0, check: 0, invite: 0, message: 0, follow: 0 } as Record<string, number>;
  for (const r of (today || []) as { kind: string }[]) used[r.kind] = (used[r.kind] || 0) + 1;
  // Anti-bloqueos: tope semanal, rampa las dos primeras semanas y notas de cuentas gratuitas.
  const [{ count: sentWeek }, { data: firstInv }, { count: notesMonth }, { count: followWeek }] = await Promise.all([
    admin.from("linkedin_activity").select("id", { count: "exact", head: true }).eq("account_id", acc.id).eq("ok", true).eq("kind", "invite")
      .gte("created_at", new Date(now.getTime() - 7 * DAY).toISOString()),
    admin.from("linkedin_activity").select("created_at").eq("account_id", acc.id).eq("ok", true).eq("kind", "invite").order("created_at").limit(1),
    admin.from("linkedin_activity").select("id", { count: "exact", head: true }).eq("account_id", acc.id).eq("ok", true).eq("kind", "invite")
      .not("text", "is", null).gte("created_at", new Date(now.getTime() - 30 * DAY).toISOString()),
    admin.from("linkedin_activity").select("id", { count: "exact", head: true }).eq("account_id", acc.id).eq("ok", true).eq("kind", "follow")
      .gte("created_at", startOfLocalWeek(now, acc.timezone).toISOString()),
  ]);
  // Seguir (13-12-2026): lo que toca hoy = parte del tope semanal que queda, repartida entre los días de
  // envío que faltan (hoy incluido), sin pasar del diario. Y repartido por toda la franja horaria.
  const clock = localClock(now, acc.timezone);
  const followShare = followShareToday({
    daily: acc.daily_follows ?? DAILY_FOLLOWS_DEFAULT, weekly: acc.weekly_follows ?? WEEKLY_FOLLOWS_DEFAULT,
    sentToday: used.follow, sentWeek: followWeek || 0, daysLeft: sendDaysLeftInWeek(clock.weekday, acc.send_days),
  });
  const followWindowMin = (acc.send_end_hour - acc.send_start_hour) * 60;
  const followMinutesInto = Math.max(0, (clock.hour - acc.send_start_hour) * 60 + clock.minute);
  let followWaitMin: number | null = null;   // minutos hasta el próximo hueco de "seguir", si hubo que esperar
  const first = (firstInv as { created_at: string }[] | null)?.[0];
  const invitesLeft = invitesLeftToday({
    daily: acc.daily_invites, weekly: acc.weekly_invites ?? WEEKLY_INVITES_DEFAULT, sentToday: used.invite, sentWeek: sentWeek || 0,
    daysSinceFirstInvite: first ? Math.floor((now.getTime() - Date.parse(first.created_at)) / DAY) : null,
  });
  const freeAccount = acc.is_premium === false;
  const notesLeft = freeAccount ? Math.max(0, FREE_NOTES_PER_MONTH - (notesMonth || 0)) : Infinity;
  const left = () => ({
    invite: invitesLeft,
    message: acc.daily_messages - used.message,
    visit: acc.daily_visits - used.visit,
    follow: followShare - used.follow,
    profile: PROFILE_CAP - used.visit - used.check,
  });

  // Primero lo que avanza la secuencia; las comprobaciones de "¿aceptó?" van detrás, para que nunca
  // tapen una invitación o un mensaje que toca.
  const ids = [...campaigns.keys()];
  const [{ data: moving }, { data: waiting }] = forced
    ? [await admin.from("linkedin_leads").select("*").eq("id", opts.leadId).in("status", ["pending", "active", "connected"]), { data: [] }]
    : await Promise.all([
      admin.from("linkedin_leads").select("*").in("campaign_id", ids).in("status", ["pending", "active", "connected"])
        .lte("next_action_at", now.toISOString()).order("next_action_at").limit(30),
      admin.from("linkedin_leads").select("*").in("campaign_id", ids).eq("status", "invited")
        .lte("next_action_at", now.toISOString()).order("next_action_at").limit(10),
    ]);
  const due = [...(moving || []), ...(waiting || [])];
  if (forced && !due.length) return "no_pendiente";
  if (!due.length) { await setNext(new Date(now.getTime() + 15 * 60_000)); return "nada pendiente"; }

  const stepsCache = new Map<string, Step[]>();
  const stepsOf = async (campaignId: string) => {
    if (!stepsCache.has(campaignId)) {
      const { data } = await admin.from("linkedin_steps").select("*").eq("campaign_id", campaignId).order("step_order");
      stepsCache.set(campaignId, (data || []) as Step[]);
    }
    return stepsCache.get(campaignId)!;
  };

  const log = (lead: Any, kind: string, okFlag: boolean, extra: Record<string, unknown> = {}) =>
    admin.from("linkedin_activity").insert({ user_id: acc.user_id, account_id: acc.id, campaign_id: lead.campaign_id, lead_id: lead.id, kind, ok: okFlag, ...extra });
  const updLead = (lead: Any, patch: Record<string, unknown>) =>
    admin.from("linkedin_leads").update({ ...patch, last_action_at: now.toISOString() }).eq("id", lead.id);

  // Contactos nuevos al día por campaña (opción de la campaña), además del tope de la cuenta.
  const startedToday = new Map<string, number>();
  const campaignFull = async (campaignId: string): Promise<boolean> => {
    const cap = campaigns.get(campaignId)?.daily_new_leads;
    if (!cap) return false;
    if (!startedToday.has(campaignId)) {
      const { count } = await admin.from("linkedin_leads").select("id", { count: "exact", head: true })
        .eq("campaign_id", campaignId).gte("started_at", startOfLocalDay(now, acc.timezone).toISOString());
      startedToday.set(campaignId, count || 0);
    }
    return (startedToday.get(campaignId) || 0) >= cap;
  };

  /** Siguiente paso: su espera cuenta desde ahora; sin más pasos, terminado. */
  const advance = async (lead: Any, steps: Step[], patch: Record<string, unknown> = {}) => {
    if (!lead.started_at) { patch = { ...patch, started_at: now.toISOString() }; startedToday.set(lead.campaign_id, (startedToday.get(lead.campaign_id) || 0) + 1); }
    const nextIdx = lead.current_step + 1;
    const status = (patch.status as string) || (lead.status === "pending" ? "active" : lead.status);
    if (nextIdx >= steps.length && status !== "invited") {
      await updLead(lead, { ...patch, current_step: nextIdx, status: "finished", last_error: null });
      return;
    }
    const nextStep = steps[nextIdx];
    const wait = status === "invited"
      ? 20 * 3_600_000 + jitterMs(0, 240)                                // primera comprobación de si aceptó
      : (nextStep?.delay_days || 0) * DAY + jitterMs(5, 60);
    await updLead(lead, { ...patch, current_step: nextIdx, status, next_action_at: new Date(now.getTime() + wait).toISOString(), last_error: null });
  };

  const A = `/${encodeURIComponent(acc.unipile_account_id)}`;

  /** Perfil del contacto (V2: GET /{acc}/users/{id}; vale el identificador público en LinkedIn clásico).
   *  Rellena lo que falte en la ficha. Con `visit`, además avisa de la visita (visit-profile + token). */
  const profile = async (lead: Any, visit: boolean) => {
    const id = lead.provider_id || lead.public_identifier;
    const p = await unipile<Any>(cfg, "GET", `${A}/users/${encodeURIComponent(id)}`, { query: { variant: "linkedin_classic" } });
    const sp = p?.specifics || {};
    const patch: Record<string, unknown> = {};
    if (p?.id && p.id !== lead.provider_id) patch.provider_id = p.id;
    if (!lead.first_name && p?.first_name) patch.first_name = String(p.first_name).slice(0, 80);
    if (!lead.last_name && p?.last_name) patch.last_name = String(p.last_name).slice(0, 80);
    if (!lead.title && p?.description) patch.title = String(p.description).slice(0, 200);
    if (p?.public_picture_url) patch.picture_url = p.public_picture_url;
    if (Object.keys(patch).length) { await admin.from("linkedin_leads").update(patch).eq("id", lead.id); Object.assign(lead, patch); }
    if (visit && sp.notify_visit_token) {
      await unipile(cfg, "POST", `${A}/users/visit-profile`, { query: { token: String(sp.notify_visit_token) } });
    }
    return {
      provider_id: p?.id as string | undefined,
      network_distance: sp.network_distance as string | undefined,
      // Invitación nuestra aún pendiente (V2: specifics.relation_request{,_status}).
      pending_invite: sp.relation_request_status === "PENDING" && (sp.relation_request?.type || "sent") === "sent",
      request_id: (sp.relation_request?.id as string | undefined) || null,
    };
  };

  // Si un error pausa la cuenta (límite, 429, desconectada), la siguiente acción NO la reprograma.
  let paused = false;

  /** Qué hacer con un error de Unipile. Devuelve el texto para el resumen. */
  const onError = async (lead: Any, e: unknown, kind: string): Promise<string> => {
    const status = e instanceof UnipileError ? e.status : 0;
    const type = e instanceof UnipileError ? e.type : null;
    const why = unipileErrorText(e).slice(0, 300);
    const k = classifyUnipileError(status, type, e instanceof UnipileError ? e.message : null);
    await log(lead, kind, false, { error: why });
    if (k === "limit") {
      // Tope de LinkedIn: esta cuenta no hace nada más hasta el próximo día de envío.
      const tomorrow = nextWindowStart(acc, new Date(startOfLocalDay(now, acc.timezone).getTime() + DAY));
      await setNext(tomorrow, { paused_until: tomorrow.toISOString(), pause_reason: "LinkedIn ha puesto un límite temporal a las invitaciones. Se sigue mañana." });
      await updLead(lead, { last_error: why, next_action_at: tomorrow.toISOString() });
      paused = true;
      return "límite de LinkedIn";
    }
    if (k === "rate") {
      const until = new Date(now.getTime() + Math.max(30 * 60_000, ((e as UnipileError).retryAfter || 0) * 1000));
      await setNext(until, { paused_until: until.toISOString(), pause_reason: "Demasiadas acciones seguidas. Se reanuda sola." });
      paused = true;
      return "esperando (429)";
    }
    if (k === "auth") {
      await setNext(new Date(now.getTime() + 60 * 60_000), { status: "credentials", pause_reason: "La cuenta de LinkedIn se ha desconectado. Reconéctala." });
      paused = true;
      return "cuenta desconectada";
    }
    if (k === "lead") { await updLead(lead, { status: "failed", last_error: why }); return "contacto no válido"; }
    await updLead(lead, { last_error: why, next_action_at: new Date(now.getTime() + 2 * 3_600_000).toISOString() });
    return "reintento más tarde";
  };

  const acted = async (what: string) => {
    if (paused) return forced ? `pausada: ${what}` : what;
    await setNext(new Date(now.getTime() + jitterMs(3, 9)), { last_action_at: now.toISOString(), paused_until: null, pause_reason: null });
    return what;
  };

  // ── Correo (paso "email" o si no acepta la invitación) ───────────────────────────────────────
  // Se pone en la cola de respuestas programadas (scheduled_replies): send-scheduled-replies lo envía
  // en menos de un minuto por send-email, con la firma del buzón, y queda en su hilo del Unibox.
  const EMAILS_PER_CAMPAIGN_DAY = 40;
  const mailboxCache = new Map<string, Any>();
  const emailsToday = new Map<string, number>();
  const queueEmail = async (lead: Any, step: Step, steps: Step[]): Promise<"queued" | "no_email" | "no_mailbox" | "cap"> => {
    const to = String(lead.email || "").trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(to)) return "no_email";
    const camp = campaigns.get(lead.campaign_id)!;
    if (!camp.email_account_id) return "no_mailbox";
    if (!mailboxCache.has(camp.email_account_id)) {
      const { data } = await admin.from("email_accounts").select("id, user_id, email, status, signature_html").eq("id", camp.email_account_id).maybeSingle();
      mailboxCache.set(camp.email_account_id, data || null);
    }
    const box = mailboxCache.get(camp.email_account_id);
    if (!box || box.user_id !== acc.user_id || box.status !== "connected") return "no_mailbox";
    if (!emailsToday.has(lead.campaign_id)) {
      const { count } = await admin.from("linkedin_activity").select("id", { count: "exact", head: true })
        .eq("campaign_id", lead.campaign_id).eq("kind", "email").eq("ok", true).gte("created_at", startOfLocalDay(now, acc.timezone).toISOString());
      emailsToday.set(lead.campaign_id, count || 0);
    }
    if ((emailsToday.get(lead.campaign_id) || 0) >= EMAILS_PER_CAMPAIGN_DAY) return "cap";
    let subject = renderText(step.subject || "", lead).replace(/\s+/g, " ").trim().slice(0, 250);
    const body = renderText(step.body, lead);
    // Seguimiento: si ya le llegó un correo de esta campaña, va en el mismo hilo (In-Reply-To) y,
    // si el paso no tiene asunto, con "Re: " + el asunto anterior.
    const thread: Record<string, string> = {};
    const { count: before } = await admin.from("linkedin_activity").select("id", { count: "exact", head: true })
      .eq("lead_id", lead.id).eq("kind", "email").eq("ok", true);
    if (before) {
      const { data: prev } = await admin.from("sent_emails").select("smtp_message_id, subject")
        .eq("account_id", box.id).eq("to_email", to).eq("status", "sent").order("sent_at", { ascending: false }).limit(1).maybeSingle();
      if (prev?.smtp_message_id) { thread.in_reply_to = prev.smtp_message_id; thread.references = prev.smtp_message_id; }
      if (!subject && prev?.subject) subject = /^re:/i.test(prev.subject) ? prev.subject : `Re: ${prev.subject}`;
    }
    if (!subject) {
      const first = steps.find((s) => s.kind === "email" && (s.subject || "").trim());
      subject = renderText(first?.subject || "", lead).replace(/\s+/g, " ").trim().slice(0, 250);
      if (before && subject) subject = `Re: ${subject}`;
    }
    const payload = { account_id: box.id, to_email: to, subject, body, ...thread, ...(box.signature_html ? { signature_html: box.signature_html } : {}) };
    const { error } = await admin.from("scheduled_replies").insert({
      user_id: acc.user_id, account_id: box.id, to_email: to, subject, body_text: body, payload, send_at: now.toISOString(),
    });
    if (error) throw new Error(`No se pudo poner el correo en cola: ${error.message}`);
    emailsToday.set(lead.campaign_id, (emailsToday.get(lead.campaign_id) || 0) + 1);
    await log(lead, "email", true, { text: `${subject}\n\n${body}`.slice(0, 4000) });
    return "queued";
  };

  // ── WhatsApp de la campaña y comprobación de respuestas por otros canales ─────────────────────
  const waCache = new Map<string, WaAccountRow | null>();
  const waBudgets = new Map<string, { newChats: number; messages: number; warmingUntil?: string; lowReplies?: boolean }>();
  const waAccountOf = async (campaignId: string): Promise<WaAccountRow | null> => {
    const id = campaigns.get(campaignId)?.whatsapp_account_id;
    if (!id) return null;
    if (!waCache.has(id)) {
      const { data } = await admin.from("whatsapp_accounts").select("*").eq("id", id).maybeSingle();
      waCache.set(id, data && (data as WaAccountRow).user_id === acc.user_id ? data as WaAccountRow : null);
    }
    return waCache.get(id) || null;
  };
  /** ¿Contestó por LinkedIn, al correo o por WhatsApp (y el aviso no llegó)? Si sí, se para. */
  const repliedElsewhere = async (lead: Any): Promise<boolean> => {
    const since = Date.parse(lead.connected_at || lead.invited_at || lead.created_at);
    if (lead.chat_id) {
      const msgs = await unipile<{ data?: Any[] }>(cfg, "GET", `${A}/chats/${encodeURIComponent(lead.chat_id)}/messages`, { query: { limit: 25 } });
      const theirs = (msgs?.data || []).filter((m: Any) => !m.is_sender && !m.is_event && Date.parse(m.timestamp) >= since - 60_000);
      if (theirs.length) {
        const last = theirs.sort((a: Any, b: Any) => Date.parse(b.timestamp) - Date.parse(a.timestamp))[0];
        await markReplied(admin, lead, last.text || null, last.id || null, new Date(last.timestamp));
        return true;
      }
    }
    const mail = await emailReplySince(admin, acc.user_id, lead.email, new Date(since).toISOString());
    if (mail) { await markReplied(admin, lead, `[correo] ${mail.text || ""}`.trim(), null, new Date(mail.at)); return true; }
    if (lead.wa_chat_id) {
      const wa = await waAccountOf(lead.campaign_id);
      if (wa) {
        const last = await lastReplyInChat(cfg, wa.unipile_account_id, lead.wa_chat_id, since).catch(() => null);
        if (last) { await markReplied(admin, lead, `[WhatsApp] ${last.text || ""}`.trim(), last.id || null, new Date(last.timestamp)); return true; }
      }
    }
    return false;
  };

  let blockedByBudget = 0;
  for (const lead of due as Any[]) {
    if (!forced && lead.status === "pending" && !lead.started_at && await campaignFull(lead.campaign_id)) {
      const tomorrow = nextWindowStart(acc, new Date(startOfLocalDay(now, acc.timezone).getTime() + DAY));
      await admin.from("linkedin_leads").update({ next_action_at: new Date(tomorrow.getTime() + jitterMs(0, 120)).toISOString() }).eq("id", lead.id);
      continue;
    }
    const steps = await stepsOf(lead.campaign_id);
    const L = left();

    // ── Esperando a que acepte ──────────────────────────────────────────────────────────────
    if (lead.status === "invited") {
      const camp = campaigns.get(lead.campaign_id)!;
      const invitedAt = lead.invited_at ? Date.parse(lead.invited_at) : now.getTime();
      if (now.getTime() - invitedAt > camp.withdraw_after_days * DAY) {
        if (lead.invitation_id) {
          try { await unipile(cfg, "POST", `${A}/users/me/relation-requests/${encodeURIComponent(lead.invitation_id)}/cancel`); } catch { /* ya no estaba */ }
        }
        await log(lead, "withdraw", true);
        // No aceptó, pero quizá conteste por otro canal: si la secuencia tiene correo o WhatsApp más
        // adelante, sigue por el primero de ellos (los mensajes de LinkedIn se saltan).
        const nextIdx = steps.findIndex((s, i) => i >= lead.current_step && (s.kind === "email" || s.kind === "whatsapp"));
        if (nextIdx >= 0) {
          await updLead(lead, { status: "active", current_step: nextIdx, withdrawn_at: now.toISOString(), next_action_at: new Date(now.getTime() + jitterMs(5, 60)).toISOString(), last_error: null });
        } else {
          await updLead(lead, { status: "not_accepted", withdrawn_at: now.toISOString(), last_error: null });
        }
        return acted("invitación retirada");
      }
      if (L.profile <= 0) { blockedByBudget++; continue; }
      try {
        const p = await profile(lead, false);
        await log(lead, "check", true);
        if (p?.network_distance === "FIRST_DEGREE") { await markAccepted(admin, lead, now); return acted("aceptó"); }
        await updLead(lead, { next_action_at: new Date(now.getTime() + RECHECK_MIN_H * 3_600_000 + jitterMs(0, (RECHECK_MAX_H - RECHECK_MIN_H) * 60)).toISOString() });
        return acted("aún sin aceptar");
      } catch (e) { return acted(await onError(lead, e, "check")); }
    }

    if (lead.current_step >= steps.length) { await updLead(lead, { status: "finished" }); continue; }
    const step = steps[lead.current_step];

    // La espera del primer paso cuenta desde el lanzamiento (o desde que se añadió, si fue después).
    if (!forced && lead.status === "pending" && lead.current_step === 0 && step.delay_days > 0) {
      const from = Math.max(Date.parse(campaigns.get(lead.campaign_id)!.launched_at || lead.created_at), Date.parse(lead.created_at));
      const startAt = from + step.delay_days * DAY;
      if (startAt > now.getTime()) { await admin.from("linkedin_leads").update({ next_action_at: new Date(startAt + jitterMs(0, 60)).toISOString() }).eq("id", lead.id); continue; }
    }

    // ── Visitar perfil ──────────────────────────────────────────────────────────────────────
    if (step.kind === "visit") {
      if (L.visit <= 0 || L.profile <= 0) { if (forced) return "cupo"; blockedByBudget++; continue; }
      try {
        await profile(lead, true);
        await log(lead, "visit", true);
        await advance(lead, steps);
        return acted("visita");
      } catch (e) { return acted(await onError(lead, e, "visit")); }
    }

    // ── Seguir (13-12-2026) ─────────────────────────────────────────────────────────────────
    // Seguir no pide ser contacto ni aceptación: cuenta como una acción más de la cuenta, con su
    // tope diario. Si ya lo seguía, se da por hecho y la secuencia sigue.
    if (step.kind === "follow") {
      if (L.follow <= 0) { if (forced) return "cupo"; blockedByBudget++; continue; }
      if (!lead.provider_id && L.profile <= 0) { if (forced) return "cupo"; blockedByBudget++; continue; }
      if (!forced) {
        const slot = followSlot({ share: followShare, sentToday: used.follow, minutesIntoWindow: followMinutesInto, windowMinutes: followWindowMin });
        if (!slot.due) { followWaitMin = followWaitMin === null ? slot.waitMin : Math.min(followWaitMin, slot.waitMin); continue; }
      }
      try {
        if (!lead.provider_id) { await profile(lead, false); await log(lead, "check", true); }
        if (!lead.provider_id) { await updLead(lead, { status: "failed", last_error: "No se encontró el perfil" }); continue; }
        try {
          await unipile(cfg, "POST", `${A}/users/me/follow/${encodeURIComponent(lead.provider_id)}`);
        } catch (e) {
          const d = e instanceof UnipileError ? `${e.type || ""} ${e.message || ""}`.toLowerCase() : "";
          const k = e instanceof UnipileError ? classifyUnipileError(e.status, e.type, e.message) : "retry";
          if (e instanceof UnipileError && e.status < 500 && k !== "rate" && k !== "auth" && k !== "limit" && /already/.test(d)) {
            await log(lead, "follow", true, { text: "ya lo seguía" });
            await advance(lead, steps);
            return acted("ya lo seguía");
          }
          throw e;
        }
        await log(lead, "follow", true);
        await advance(lead, steps);
        return acted("seguir");
      } catch (e) { return acted(await onError(lead, e, "follow")); }
    }

    // ── Invitación ──────────────────────────────────────────────────────────────────────────
    if (step.kind === "invite") {
      if (L.invite <= 0) { if (forced) return "cupo"; blockedByBudget++; continue; }
      if (!lead.provider_id && L.profile <= 0) { if (forced) return "cupo"; blockedByBudget++; continue; }
      try {
        if (!lead.provider_id || L.profile > 0) {
          const p = await profile(lead, false);
          await log(lead, "check", true);
          if (p?.network_distance === "FIRST_DEGREE") {
            await advance(lead, steps, { status: "connected", connected_at: now.toISOString() });
            return acted("ya era contacto");
          }
          if (p?.pending_invite) {
            await advance(lead, steps, { status: "invited", invited_at: lead.invited_at || now.toISOString(), invitation_id: lead.invitation_id || p.request_id });
            return acted("ya estaba invitado");
          }
        }
        if (!lead.provider_id) { await updLead(lead, { status: "failed", last_error: "No se encontró el perfil" }); continue; }
        // Cuenta gratuita: nota de 200 como mucho y sólo ~5 al mes; después la invitación sale sin nota.
        let note = notesLeft > 0 ? fitInviteNote(renderText(step.body, lead), freeAccount ? INVITE_NOTE_MAX_FREE : INVITE_NOTE_MAX) : "";
        const invite = (message: string) => unipile<{ id?: string }>(cfg, "POST", `${A}/users/me/relation-requests`, {
          json: { user_id: lead.provider_id, ...(message ? { message } : {}) },
        });
        let r: { id?: string };
        try { r = await invite(note); } catch (e) {
          // Cuentas gratuitas: la nota admite 200 caracteres, no 300. Un reintento recortada.
          if (note.length > INVITE_NOTE_MAX_FREE && e instanceof UnipileError && classifyUnipileError(e.status, e.type, e.message) === "note_too_long") {
            note = fitInviteNote(note, INVITE_NOTE_MAX_FREE);
            r = await invite(note);
          } else if (note && e instanceof UnipileError && classifyUnipileError(e.status, e.type, e.message) === "limit") {
            // Cuentas gratuitas: LinkedIn sólo deja ~5 notas al mes. Agotadas, la invitación sale SIN nota
            // (si también da límite, es el tope de invitaciones y la cuenta se pausa hasta mañana).
            r = await invite("");
            note = "";
            if (acc.is_premium !== true) { acc.is_premium = false; await admin.from("linkedin_accounts").update({ is_premium: false }).eq("id", acc.id); }
          } else throw e;
        }
        await log(lead, "invite", true, { text: note || null });
        await advance(lead, steps, { status: "invited", invited_at: now.toISOString(), invitation_id: r?.id || null });
        return acted("invitación");
      } catch (e) {
        const k = e instanceof UnipileError ? classifyUnipileError(e.status, e.type, e.message) : "retry";
        if (k === "already_invited") { await advance(lead, steps, { status: "invited", invited_at: lead.invited_at || now.toISOString() }); return acted("ya estaba invitado"); }
        if (k === "already_connected") { await advance(lead, steps, { status: "connected", connected_at: now.toISOString() }); return acted("ya era contacto"); }
        return acted(await onError(lead, e, "invite"));
      }
    }

    // ── Correo ──────────────────────────────────────────────────────────────────────────────
    // Sólo llega aquí quien NO ha respondido (al responder, la secuencia se para).
    if (step.kind === "email") {
      try {
        // ¿Contestó ya por LinkedIn, al correo anterior o por WhatsApp? Se mira antes de escribirle.
        if (await repliedElsewhere(lead)) { if (forced) return "ya_respondio"; continue; }
        const r = await queueEmail(lead, step, steps);
        if (r === "cap") { if (forced) return "cupo_correo"; blockedByBudget++; continue; }
        if (r === "no_mailbox") {
          if (forced) return "sin_buzon";
          await updLead(lead, { last_error: "Elige el buzón de correo de la campaña para poder enviar el correo", next_action_at: new Date(now.getTime() + 6 * 3_600_000).toISOString() });
          continue;
        }
        await advance(lead, steps);
        if (r === "no_email") await admin.from("linkedin_leads").update({ last_error: "Sin correo: se ha saltado el paso de correo" }).eq("id", lead.id);
        if (forced) { if (r === "queued") await flushEmails(); return r === "queued" ? "correo" : "sin_correo"; }
        continue;   // no toca LinkedIn: la cuenta puede hacer además su acción de LinkedIn
      } catch (e) {
        await updLead(lead, { last_error: (e as Error).message.slice(0, 300), next_action_at: new Date(now.getTime() + 2 * 3_600_000).toISOString() });
        continue;
      }
    }

    // ── WhatsApp ────────────────────────────────────────────────────────────────────────────
    // "Si no responde por LinkedIn ni al correo, un WhatsApp": sale por el WhatsApp de la campaña,
    // con SUS topes y su turno (compartidos con sus campañas de WhatsApp).
    if (step.kind === "whatsapp") {
      // WhatsApp quitado de Funnyleads (05-12-2026): el paso se salta, sin enviar nada.
      if (!WHATSAPP_ENABLED) {
        await advance(lead, steps);
        await admin.from("linkedin_leads").update({ last_error: "WhatsApp ya no está disponible: se ha saltado ese paso" }).eq("id", lead.id);
        if (forced) return "whatsapp_off";
        continue;
      }
      try {
        if (await repliedElsewhere(lead)) { if (forced) return "ya_respondio"; continue; }
        const phone = String(lead.phone || "");
        if (!phone) {
          await advance(lead, steps);
          await admin.from("linkedin_leads").update({ last_error: "Sin móvil: se ha saltado el WhatsApp" }).eq("id", lead.id);
          if (forced) return "sin_movil";
          continue;
        }
        const wa = await waAccountOf(lead.campaign_id);
        if (!wa) {
          await updLead(lead, { last_error: "Elige el WhatsApp de la campaña para poder enviar el WhatsApp", next_action_at: new Date(now.getTime() + 6 * 3_600_000).toISOString() });
          continue;
        }
        const waPaused = wa.status !== "ok" || (wa.paused_until && Date.parse(wa.paused_until) > now.getTime());
        if (forced ? waPaused : !waCanSendNow(wa, now)) { if (forced) return "wa_pausado"; await updLead(lead, { next_action_at: new Date(now.getTime() + jitterMs(15, 45)).toISOString() }); continue; }
        if (!waBudgets.has(wa.id)) waBudgets.set(wa.id, await waBudget(admin, wa, now));
        const b = waBudgets.get(wa.id)!;
        if (b.warmingUntil) { if (forced) return `calentando:${b.warmingUntil}`; await updLead(lead, { next_action_at: new Date(Date.parse(b.warmingUntil) + jitterMs(5, 90)).toISOString() }); continue; }
        if (b.messages <= 0 || (!lead.wa_chat_id && b.newChats <= 0)) { if (forced) return "cupo"; await updLead(lead, { next_action_at: new Date(now.getTime() + 3 * 3_600_000 + jitterMs(0, 60)).toISOString() }); continue; }
        if (forced) await admin.from("whatsapp_accounts").update({ next_action_at: new Date(now.getTime() + jitterMs(4, 12)).toISOString(), last_action_at: now.toISOString() }).eq("id", wa.id);
        else if (!(await claimWaSlot(admin, wa, now))) { await updLead(lead, { next_action_at: new Date(now.getTime() + jitterMs(10, 30)).toISOString() }); continue; }
        wa.next_action_at = new Date(now.getTime() + 60 * 60_000).toISOString();   // ya ha enviado en esta pasada
        const text = renderText(step.body, lead);
        try {
          const r = await sendWa(cfg, wa.unipile_account_id, { chatId: lead.wa_chat_id, phone, text });
          await logWaSend(admin, wa, { source: "linkedin", ok: true, newChat: r.newChat, text, messageId: r.messageId });
          await log(lead, "whatsapp", true, { text });
          b.messages--; if (r.newChat) b.newChats--;
          await advance(lead, steps, { wa_chat_id: r.chatId });
          if (forced) return "whatsapp";
        } catch (e) {
          const k = e instanceof WaSendError ? e.kind : "retry";
          await log(lead, "whatsapp", false, { error: (e as Error).message.slice(0, 300) });
          if (k === "no_whatsapp") { await advance(lead, steps); await admin.from("linkedin_leads").update({ last_error: "Su número no tiene WhatsApp: se ha saltado" }).eq("id", lead.id); if (forced) return "sin_whatsapp"; }
          else if (k === "rate" || k === "auth" || k === "banned") { await pauseWaAccount(admin, wa.id, k, now, { cfg, unipileId: wa.unipile_account_id }); await updLead(lead, { last_error: (e as Error).message.slice(0, 300), next_action_at: new Date(now.getTime() + 3 * 3_600_000).toISOString() }); }
          else await updLead(lead, { last_error: (e as Error).message.slice(0, 300), next_action_at: new Date(now.getTime() + 2 * 3_600_000).toISOString() });
        }
      } catch (e) {
        await updLead(lead, { last_error: (e as Error).message.slice(0, 300), next_action_at: new Date(now.getTime() + 2 * 3_600_000).toISOString() });
      }
      continue;   // no toca LinkedIn: la cuenta puede hacer además su acción de LinkedIn
    }

    // ── Mensaje ─────────────────────────────────────────────────────────────────────────────
    if (step.kind === "message") {
      // Invitación retirada (no aceptó): por LinkedIn ya no se le puede escribir; se salta.
      if (lead.withdrawn_at) { await advance(lead, steps); continue; }
      if (L.message <= 0) { if (forced) return "cupo"; blockedByBudget++; continue; }
      try {
        if (lead.status !== "connected") {
          // Secuencia sin invitación (a contactos que ya lo son): comprobarlo antes de escribir.
          const p = await profile(lead, false);
          await log(lead, "check", true);
          if (p?.network_distance !== "FIRST_DEGREE") {
            await updLead(lead, { status: "skipped", last_error: "No es contacto tuyo de primer grado y la secuencia no tiene invitación" });
            return acted("no es contacto");
          }
          await updLead(lead, { status: "connected", connected_at: lead.connected_at || now.toISOString() });
          lead.status = "connected";
        }
        if (!lead.provider_id) { const p = await profile(lead, false); await log(lead, "check", true); if (!p?.provider_id) throw new UnipileError(404, "not_found", "Perfil no encontrado"); }

        // ¿Ya contestó? (por si el aviso de Unipile no llegó)
        let chatId: string | null = lead.chat_id;
        if (!chatId) {
          const look = await unipile<{ data?: { chat_id: string }[] }>(cfg, "GET", `${A}/users/${encodeURIComponent(lead.provider_id)}/chat`);
          chatId = look?.data?.[0]?.chat_id || null;
        }
        if (chatId) {
          const since = Date.parse(lead.connected_at || lead.invited_at || lead.created_at);
          const msgs = await unipile<{ data?: Any[] }>(cfg, "GET", `${A}/chats/${encodeURIComponent(chatId)}/messages`, { query: { limit: 25 } });
          const theirs = (msgs?.data || []).filter((m: Any) => !m.is_sender && !m.is_event && Date.parse(m.timestamp) >= since - 60_000);
          if (theirs.length) {
            const last = theirs.sort((a: Any, b: Any) => Date.parse(b.timestamp) - Date.parse(a.timestamp))[0];
            await admin.from("linkedin_leads").update({ chat_id: chatId }).eq("id", lead.id);
            await markReplied(admin, lead, last.text || null, last.id || null, new Date(last.timestamp));
            return acted("ya había contestado");
          }
        }

        const text = renderText(step.body, lead);
        let messageId: string | null = null;
        if (chatId) {
          const r = await unipile<{ message_id?: string }>(cfg, "POST", `${A}/chats/${encodeURIComponent(chatId)}/messages/send`, { json: { text } });
          messageId = r?.message_id || null;
        } else {
          // LinkedIn usa bandejas: una conversación nueva se empieza desde la principal (CLASSIC_PRIMARY).
          // La referencia dice …/chats/send y la guía de migración …/chat: si la primera no existe (404/405),
          // se prueba la otra (un 404 no ha enviado nada).
          const startBody = { json: { users_ids: lead.provider_id, text } };
          let r: { chat_id?: string; message_id?: string | string[] | null };
          try { r = await unipile(cfg, "POST", `${A}/inboxes/CLASSIC_PRIMARY/chats/send`, startBody); }
          catch (e) {
            if (e instanceof UnipileError && (e.status === 404 || e.status === 405)) r = await unipile(cfg, "POST", `${A}/inboxes/CLASSIC_PRIMARY/chat`, startBody);
            else throw e;
          }
          chatId = r?.chat_id || null;
          messageId = (Array.isArray(r?.message_id) ? r.message_id[0] : r?.message_id) || null;
        }
        await log(lead, "message", true, { text, unipile_message_id: messageId });
        await advance(lead, steps, { chat_id: chatId });
        return acted("mensaje");
      } catch (e) {
        const k = e instanceof UnipileError ? classifyUnipileError(e.status, e.type, e.message) : "retry";
        if (k === "not_first_degree") {
          await log(lead, "message", false, { error: "Ya no es contacto tuyo" });
          await updLead(lead, { status: "skipped", last_error: "Ya no es contacto tuyo" });
          return acted("no es contacto");
        }
        return acted(await onError(lead, e, "message"));
      }
    }
  }

  if (forced) return "no_pendiente";
  // Nada que hacer ahora: o se acabó el cupo de hoy, o lo pendiente aún no toca, o el siguiente
  // "seguir" tiene su hueco más tarde (ritmo repartido por la franja).
  const followWake = followWaitMin !== null ? now.getTime() + followWaitMin * 60_000 + jitterMs(0, 2) : null;
  if (blockedByBudget > 0) {
    const tomorrow = nextWindowStart(acc, new Date(startOfLocalDay(now, acc.timezone).getTime() + DAY));
    await setNext(new Date(Math.min(tomorrow.getTime(), now.getTime() + 3 * 3_600_000, followWake ?? Infinity)));
    return followWake ? "esperando hueco para seguir" : "cupo del día gastado";
  }
  if (followWake !== null) { await setNext(new Date(Math.min(followWake, now.getTime() + 10 * 60_000))); return "esperando hueco para seguir"; }
  await setNext(new Date(now.getTime() + 10 * 60_000));
  return "nada que hacer";
}
