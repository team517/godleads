// WhatsApp (30-11-2026): el motor de las campañas. Lo ejecuta el cron cada 2 minutos.
//
// Cada pasada, cada WhatsApp envía COMO MUCHO UN mensaje y espera de 4 a 12 minutos al azar hasta el
// siguiente (los envíos a ritmo fijo son lo que WhatsApp castiga). Sólo en su horario y días, con
// pocas conversaciones nuevas al día (rampa las dos primeras semanas) y un tope de mensajes al día.
// Los correos de la secuencia no cuentan como envío de WhatsApp: salen por la cola de correos.
//
//   pending/active → su paso actual: "whatsapp" (antes mira si ya contestó) o "email"
//   replied / finished / no_whatsapp / failed / skipped → nada más
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.2";
import { healDown, sweepUnlinked } from "../_shared/channel-cleanup.ts";
import { WHATSAPP_ENABLED } from "../_shared/whatsapp.ts";
import { cronOrServiceAuthorised, unauthorized } from "../_shared/cron-auth.ts";
import { channelsAllowedForUser } from "../_shared/channel-plans.ts";
import { inWindow, jitterMs, nextWindowStart, renderText, startOfLocalDay } from "../_shared/linkedin.ts";
import { loadPlatform } from "../_shared/linkedin-db.ts";
import type { UnipileConfig } from "../_shared/unipile.ts";
import {
  claimWaSlot, emailReplySince, lastReplyInChat, logWaSend, markWaReplied, pauseWaAccount, sendWa, waBudget, WaSendError, type WaAccountRow,
} from "../_shared/whatsapp-db.ts";

const corsHeaders = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const BUDGET_MS = 100_000;
const DAY = 86_400_000;
const EMAILS_PER_CAMPAIGN_DAY = 40;

/** Que la cola de correos salga ya (en "Enviar ahora"), sin esperar al minuto del cron. */
async function flushEmails() {
  try {
    await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/send-scheduled-replies`, {
      method: "POST", headers: { Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}`, "content-type": "application/json" }, body: "{}",
    });
  } catch { /* lo enviará el cron en menos de un minuto */ }
}

// deno-lint-ignore no-explicit-any
type Any = any;
interface Step { id: string; step_order: number; kind: "whatsapp" | "email"; delay_days: number; body: string; subject: string }

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const reqBody = await req.json().catch(() => ({}));
  if (!cronOrServiceAuthorised(req, reqBody)) return unauthorized(corsHeaders);
  // WhatsApp quitado de Funnyleads (05-12-2026): no se envía nada.
  if (!WHATSAPP_ENABLED) return json({ result: "whatsapp_off" });

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const started = Date.now();
  const nowIso = new Date().toISOString();

  // "Enviar ahora" de un contacto (desde whatsapp-api): sólo ese contacto, ya, fuera de horario y sin
  // esperar el turno de la cuenta (los topes del día sí cuentan).
  if (typeof reqBody?.force_lead === "string" && /^[0-9a-f-]{36}$/.test(reqBody.force_lead)) {
    const { data: lead } = await admin.from("whatsapp_leads").select("id, campaign_id").eq("id", reqBody.force_lead).maybeSingle();
    if (!lead) return json({ result: "no_lead" });
    const { data: camp } = await admin.from("whatsapp_campaigns").select("account_id").eq("id", (lead as Any).campaign_id).maybeSingle();
    const { data: acc } = camp?.account_id ? await admin.from("whatsapp_accounts").select("*").eq("id", camp.account_id).maybeSingle() : { data: null };
    if (!acc || (acc as WaAccountRow).status !== "ok") return json({ result: "no_account" });
    const platform0 = await loadPlatform(admin);
    if (!platform0) return json({ result: "no_key" });
    try {
      return json({ result: await runAccount(admin, acc as WaAccountRow, { apiKey: platform0.api_key }, { leadId: (lead as Any).id }) });
    } catch (e) { return json({ result: `error: ${(e as Error).message}` }); }
  }

  const { data: accs } = await admin.from("whatsapp_accounts").select("*")
    .eq("status", "ok").lte("next_action_at", nowIso)
    .or(`paused_until.is.null,paused_until.lte.${nowIso}`)
    .order("next_action_at").limit(40);
  const platform = await loadPlatform(admin);
  const cfg: UnipileConfig | null = platform ? { apiKey: platform.api_key } : null;

  // Cuentas desvinculadas (05-12-2026): se quitan de Unipile aunque no llegara el aviso.
  const dropped = await sweepUnlinked(admin, cfg, "whatsapp").catch(() => 0);
  // Marcadas como caídas pero que en Unipile funcionan: vuelven solas.
  const healed = await healDown(admin, cfg, "whatsapp").catch(() => 0);
  const summary: Record<string, string> = {};
  for (const acc of (accs || []) as WaAccountRow[]) {
    if (Date.now() - started > BUDGET_MS) break;
    try {
      summary[acc.id] = await runAccount(admin, acc, cfg);
    } catch (e) {
      summary[acc.id] = `error: ${(e as Error).message}`;
      await admin.from("whatsapp_accounts").update({ next_action_at: new Date(Date.now() + 10 * 60_000).toISOString() }).eq("id", acc.id);
    }
  }
  return json({ accounts: (accs || []).length, dropped, healed, summary });
});

async function runAccount(admin: Any, acc: WaAccountRow, cfg: UnipileConfig | null, opts: { leadId?: string } = {}): Promise<string> {
  const now = new Date();
  const forced = !!opts.leadId;
  const setNext = (at: Date, extra: Record<string, unknown> = {}) =>
    admin.from("whatsapp_accounts").update({ next_action_at: at.toISOString(), updated_at: now.toISOString(), ...extra }).eq("id", acc.id);

  if (!cfg) { await setNext(new Date(now.getTime() + 60 * 60_000)); return "sin clave"; }
  // Plan (01-12-2026): si el dueño de la cuenta ya no tiene Growth/Scale (p. ej. bajó a Starter), no se envía nada.
  if (!(await channelsAllowedForUser(admin, acc.user_id))) { if (!forced) await setNext(new Date(now.getTime() + 6 * 60 * 60_000)); return "plan_sin_canales"; }
  if (!forced && !inWindow(acc, now)) { await setNext(new Date(nextWindowStart(acc, now).getTime() + jitterMs(0, 25))); return "fuera de horario"; }

  // Campañas activas que ya han empezado (las programadas esperan a su fecha).
  let campQ = admin.from("whatsapp_campaigns").select("id, launched_at, email_account_id, start_at, daily_new_leads");
  if (forced) {
    const { data: l0 } = await admin.from("whatsapp_leads").select("campaign_id").eq("id", opts.leadId).maybeSingle();
    campQ = campQ.eq("id", (l0 as Any)?.campaign_id || "00000000-0000-0000-0000-000000000000");
  } else campQ = campQ.eq("account_id", acc.id).eq("status", "active").or(`start_at.is.null,start_at.lte.${now.toISOString()}`);
  const { data: camps } = await campQ;
  const campaigns = new Map<string, { launched_at: string | null; email_account_id: string | null; start_at: string | null; daily_new_leads: number | null }>(((camps || []) as Any[]).map((c) => [c.id, c]));
  if (!campaigns.size) { if (!forced) await setNext(new Date(now.getTime() + 20 * 60_000)); return "sin campañas activas"; }

  const ids = [...campaigns.keys()];
  const { data: due } = forced
    ? await admin.from("whatsapp_leads").select("*").eq("id", opts.leadId).in("status", ["pending", "active"])
    : await admin.from("whatsapp_leads").select("*").in("campaign_id", ids).in("status", ["pending", "active"])
      .lte("next_action_at", now.toISOString()).order("next_action_at").limit(40);
  if (forced && !due?.length) return "no_pendiente";
  if (!due?.length) {
    // ¿Campañas sin nada más que hacer? Se marcan terminadas.
    for (const id of ids) {
      const { count } = await admin.from("whatsapp_leads").select("id", { count: "exact", head: true }).eq("campaign_id", id).in("status", ["pending", "active"]);
      if (!count) await admin.from("whatsapp_campaigns").update({ status: "completed", updated_at: now.toISOString() }).eq("id", id).eq("status", "active");
    }
    await setNext(new Date(now.getTime() + 15 * 60_000));
    return "nada pendiente";
  }

  const budget = await waBudget(admin, acc, now);
  // Recién conectado: 24 h sin escribir a nadie (guía de Unipile).
  if (budget.warmingUntil) {
    if (forced) return `calentando:${budget.warmingUntil}`;
    await setNext(new Date(Date.parse(budget.warmingUntil) + jitterMs(5, 60)));
    return "esperando 24 h tras conectar";
  }
  const stepsCache = new Map<string, Step[]>();
  const stepsOf = async (campaignId: string) => {
    if (!stepsCache.has(campaignId)) {
      const { data } = await admin.from("whatsapp_steps").select("*").eq("campaign_id", campaignId).order("step_order");
      stepsCache.set(campaignId, (data || []) as Step[]);
    }
    return stepsCache.get(campaignId)!;
  };
  const log = (lead: Any, kind: string, okFlag: boolean, extra: Record<string, unknown> = {}) =>
    admin.from("whatsapp_activity").insert({ user_id: acc.user_id, account_id: acc.id, campaign_id: lead.campaign_id, lead_id: lead.id, kind, ok: okFlag, ...extra });
  const updLead = (lead: Any, patch: Record<string, unknown>) =>
    admin.from("whatsapp_leads").update({ ...patch, last_action_at: now.toISOString() }).eq("id", lead.id);
  const advance = async (lead: Any, steps: Step[], patch: Record<string, unknown> = {}) => {
    const nextIdx = lead.current_step + 1;
    if (nextIdx >= steps.length) { await updLead(lead, { ...patch, current_step: nextIdx, status: "finished", last_error: null }); return; }
    const wait = (steps[nextIdx]?.delay_days || 0) * DAY + jitterMs(5, 90);
    await updLead(lead, { ...patch, current_step: nextIdx, status: "active", next_action_at: new Date(now.getTime() + wait).toISOString(), last_error: null });
  };

  /** ¿Ha contestado ya (WhatsApp o correo)? Si sí, se para su secuencia. */
  const repliedAlready = async (lead: Any): Promise<boolean> => {
    if (!lead.started_at) return false;
    const since = Date.parse(lead.started_at);
    if (lead.chat_id) {
      const last = await lastReplyInChat(cfg, acc.unipile_account_id, lead.chat_id, since);
      if (last) { await markWaReplied(admin, lead, last.text || null, last.id || null, new Date(last.timestamp)); return true; }
    }
    const mail = await emailReplySince(admin, acc.user_id, lead.email, lead.started_at);
    if (mail) { await markWaReplied(admin, lead, mail.text, null, new Date(mail.at), "email"); return true; }
    return false;
  };

  // ── Correo: a la cola de respuestas programadas (send-email, con firma y su hilo) ─────────────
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
      const { count } = await admin.from("whatsapp_activity").select("id", { count: "exact", head: true })
        .eq("campaign_id", lead.campaign_id).eq("kind", "email").eq("ok", true).gte("created_at", startOfLocalDay(now, acc.timezone).toISOString());
      emailsToday.set(lead.campaign_id, count || 0);
    }
    if ((emailsToday.get(lead.campaign_id) || 0) >= EMAILS_PER_CAMPAIGN_DAY) return "cap";
    let subject = renderText(step.subject || "", lead).replace(/\s+/g, " ").trim().slice(0, 250);
    const body = renderText(step.body, lead);
    const thread: Record<string, string> = {};
    const { count: before } = await admin.from("whatsapp_activity").select("id", { count: "exact", head: true }).eq("lead_id", lead.id).eq("kind", "email").eq("ok", true);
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
    const { error } = await admin.from("scheduled_replies").insert({ user_id: acc.user_id, account_id: box.id, to_email: to, subject, body_text: body, payload, send_at: now.toISOString() });
    if (error) throw new Error(`No se pudo poner el correo en cola: ${error.message}`);
    emailsToday.set(lead.campaign_id, (emailsToday.get(lead.campaign_id) || 0) + 1);
    await log(lead, "email", true, { text: `${subject}\n\n${body}`.slice(0, 4000) });
    return "queued";
  };

  // Contactos nuevos al día por campaña (opción de la campaña), además del tope de la cuenta.
  const startedToday = new Map<string, number>();
  const campaignFull = async (campaignId: string): Promise<boolean> => {
    const cap = campaigns.get(campaignId)?.daily_new_leads;
    if (!cap) return false;
    if (!startedToday.has(campaignId)) {
      const { count } = await admin.from("whatsapp_leads").select("id", { count: "exact", head: true })
        .eq("campaign_id", campaignId).gte("started_at", startOfLocalDay(now, acc.timezone).toISOString());
      startedToday.set(campaignId, count || 0);
    }
    return (startedToday.get(campaignId) || 0) >= cap;
  };

  let blockedByBudget = 0;
  let sentWa = false;
  for (const lead of due as Any[]) {
    if (sentWa) break;
    if (!forced && !lead.started_at && await campaignFull(lead.campaign_id)) {
      const tomorrow = nextWindowStart(acc, new Date(startOfLocalDay(now, acc.timezone).getTime() + DAY));
      await admin.from("whatsapp_leads").update({ next_action_at: new Date(tomorrow.getTime() + jitterMs(0, 120)).toISOString() }).eq("id", lead.id);
      continue;
    }
    const steps = await stepsOf(lead.campaign_id);
    if (lead.current_step >= steps.length) { await updLead(lead, { status: "finished" }); continue; }
    const step = steps[lead.current_step];

    // La espera del primer paso cuenta desde el lanzamiento (o desde que se añadió, si fue después).
    if (!forced && lead.status === "pending" && lead.current_step === 0 && step.delay_days > 0) {
      const from = Math.max(Date.parse(campaigns.get(lead.campaign_id)!.launched_at || lead.created_at), Date.parse(lead.created_at));
      const startAt = from + step.delay_days * DAY;
      if (startAt > now.getTime()) { await admin.from("whatsapp_leads").update({ next_action_at: new Date(startAt + jitterMs(0, 60)).toISOString() }).eq("id", lead.id); continue; }
    }

    // ── Correo ──────────────────────────────────────────────────────────────────────────────
    if (step.kind === "email") {
      try {
        if (await repliedAlready(lead)) { if (forced) return "ya_respondio"; continue; }
        const r = await queueEmail(lead, step, steps);
        if (r === "cap") { if (forced) return "cupo_correo"; blockedByBudget++; continue; }
        if (r === "no_mailbox") {
          if (forced) return "sin_buzon"; await updLead(lead, { last_error: "Elige el buzón de correo de la campaña para poder enviar el correo", next_action_at: new Date(now.getTime() + 6 * 3_600_000).toISOString() }); continue; }
        await advance(lead, steps, lead.started_at ? {} : { started_at: now.toISOString() });
        if (!lead.started_at) startedToday.set(lead.campaign_id, (startedToday.get(lead.campaign_id) || 0) + 1);
        if (r === "no_email") await admin.from("whatsapp_leads").update({ last_error: "Sin correo: se ha saltado el paso de correo" }).eq("id", lead.id);
        if (forced) {
          if (r === "queued") await flushEmails();
          return r === "queued" ? "correo" : r === "no_email" ? "sin_correo" : r;
        }
      } catch (e) {
        await updLead(lead, { last_error: (e as Error).message.slice(0, 300), next_action_at: new Date(now.getTime() + 2 * 3_600_000).toISOString() });
      }
      continue;
    }

    // ── WhatsApp ────────────────────────────────────────────────────────────────────────────
    const isNew = !lead.chat_id;
    if (budget.messages <= 0 || (isNew && budget.newChats <= 0)) { if (forced) return "cupo"; blockedByBudget++; continue; }
    try {
      if (await repliedAlready(lead)) { if (forced) return "ya_respondio"; continue; }
    } catch { /* si no se puede mirar, se mira en el próximo paso */ }
    if (forced) {
      await admin.from("whatsapp_accounts").update({ next_action_at: new Date(now.getTime() + jitterMs(4, 12)).toISOString(), last_action_at: now.toISOString() }).eq("id", acc.id);
    } else if (!(await claimWaSlot(admin, acc, now))) return "otro envío en curso";
    const text = renderText(step.body, lead);
    try {
      const r = await sendWa(cfg, acc.unipile_account_id, { chatId: lead.chat_id, phone: lead.phone, text });
      await logWaSend(admin, acc, { campaignId: lead.campaign_id, leadId: lead.id, ok: true, newChat: r.newChat, text, messageId: r.messageId });
      await advance(lead, steps, { chat_id: r.chatId, ...(r.providerId ? { provider_id: r.providerId } : {}), ...(lead.started_at ? {} : { started_at: now.toISOString() }) });
      sentWa = true;
      budget.messages--; if (r.newChat) budget.newChats--;
      if (forced) return r.newChat ? "enviado_nuevo" : "enviado";
      return r.newChat ? "conversación nueva" : "mensaje";
    } catch (e) {
      const k = e instanceof WaSendError ? e.kind : "retry";
      const why = (e as Error).message.slice(0, 300);
      await log(lead, "message", false, { error: why });
      if (k === "no_whatsapp") { await updLead(lead, { status: "no_whatsapp", last_error: "Ese número no tiene WhatsApp" }); if (forced) return "sin_whatsapp"; continue; }
      if (k === "rate" || k === "auth" || k === "banned") { await pauseWaAccount(admin, acc.id, k, now, { cfg, unipileId: acc.unipile_account_id }); await updLead(lead, { last_error: why }); return forced ? `pausada_${k}` : `cuenta pausada (${k})`; }
      await updLead(lead, { last_error: why, next_action_at: new Date(now.getTime() + 2 * 3_600_000).toISOString() });
      return forced ? `error: ${why}` : "reintento más tarde";
    }
  }
  if (forced) return "no_pendiente";

  if (blockedByBudget > 0) {
    const tomorrow = nextWindowStart(acc, new Date(startOfLocalDay(now, acc.timezone).getTime() + DAY));
    await setNext(new Date(Math.min(tomorrow.getTime(), now.getTime() + 3 * 3_600_000)));
    return "cupo del día gastado";
  }
  await setNext(new Date(now.getTime() + jitterMs(2, 6)));
  return "nada que enviar ahora";
}
