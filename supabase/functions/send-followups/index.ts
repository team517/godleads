// send-followups — sends the follow-ups the owner scheduled in Seguimiento, at their time.
// Runs from a cron every 1-2 min: picks follow_ups with status='scheduled' and scheduled_at<=now,
// sends from the chosen mailbox (team@) THREADED to the conversation, marks them sent, and records
// the message in sent_emails so it shows in the conversation timeline.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { cronOrServiceAuthorised, userFromRequest, unauthorized } from "../_shared/cron-auth.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.2";
import { fixBlockedLinks } from "../_shared/link-guard.ts";

const corsHeaders = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type" };
const wrapId = (id: string) => { const t = (id || "").trim(); return !t ? "" : (t.startsWith("<") ? t : `<${t}>`); };
function toHtml(raw: string): string {
  // Guardián de enlaces (06-10-2026): nada sale con un enlace que IONOS enruta por su servidor en Spamhaus.
  const text = fixBlockedLinks(raw).text;
  if (/<(p|div|br|a)\b/i.test(text)) return text;
  return text.split(/\n\n+/).filter((p) => p.trim()).map((p) => `<p style="margin:0 0 10px">${p.replace(/\n/g, "<br>")}</p>`).join("") || `<p>${(text || "").replace(/\n/g, "<br>")}</p>`;
}
import { encodeMimeHeaderFolded, foldHeader, threadHeaders } from "../_shared/mime-headers.ts";
import { assertPublicMailHost } from "../_shared/host-guard.ts";
import { makeBudget, readSmtpReply, sanitizeServerText, withTimeout } from "../_shared/smtp-wire.ts";

/** Nombre visible del remitente: entre comillas si es ASCII; si lleva tildes, como encoded-word UTF-8. */
function displayName(name: string): string {
  return /^[\x20-\x7E]*$/.test(name) ? `"${name}"` : `=?UTF-8?B?${btoa(String.fromCharCode(...new TextEncoder().encode(name)))}?=`;
}

async function sendSmtp(host: string, port: number, username: string, password: string, from: string, fromName: string | null, to: string, subject: string, bodyHtml: string, opts?: { inReplyTo?: string; references?: string }): Promise<{ ok: boolean; error?: string; msgId?: string }> {
  let conn: Deno.Conn | null = null;
  try {
    // Header-injection guard: strip CR/LF from any value that lands in an email header, so a crafted
    // subject/recipient can never inject extra headers (defense-in-depth; these come from owner rows).
    subject = String(subject || "").replace(/[\r\n]+/g, " ").trim();
    to = String(to || "").replace(/[\r\n]+/g, "").trim();
    from = String(from || "").replace(/[\r\n]+/g, "").trim();
    fromName = fromName ? String(fromName).replace(/[\r\n"]+/g, " ").trim() : fromName;
    port = Number(port) || 587;
    // SSRF (auditoría 06-10-2026): el host SMTP lo elige el usuario; nunca se conecta a direcciones internas.
    const malHost = await assertPublicMailHost(host, port);
    if (malHost) return { ok: false, error: malHost };
    // Plazos: conexión 25 s, cada lectura 20 s, escritura 30 s y ~45 s en total; el socket se cierra siempre (finally).
    const budget = makeBudget(45_000);
    const connecting: Promise<Deno.Conn> = port === 465 ? Deno.connectTls({ hostname: host, port }) : Deno.connect({ hostname: host, port });
    let gaveUp = false;
    connecting.then((c) => { if (gaveUp) { try { c.close(); } catch { /* */ } } }, () => {});
    try { conn = await withTimeout(connecting, budget(25_000), "connect"); } catch (e) { gaveUp = true; throw e; }
    const read = () => readSmtpReply(() => conn!, { readMs: 20_000, budget });
    const enc = new TextEncoder();
    const send = async (cmd: string) => { await withTimeout(conn!.write(enc.encode(cmd + "\r\n")), budget(20_000), "write"); return await read(); };
    // Same threading rules as every other sender (shared, tested helper): ids bracketed once,
    // no duplicates, the answered id last, long chains trimmed and FOLDED under 998 chars.
    const thread = threadHeaders(opts?.inReplyTo, opts?.references);
    const threadHdrs = thread ? `In-Reply-To: ${thread.inReplyTo}\r\n${foldHeader("References", thread.references)}\r\n` : "";
    const ourId = `<${crypto.randomUUID()}@onepulso.online>`;
    const msg = () => `From: ${fromName ? `${displayName(fromName)} <${from}>` : from}\r\nTo: ${to}\r\nSubject: ${encodeMimeHeaderFolded(subject)}\r\nDate: ${new Date().toUTCString()}\r\nMessage-ID: ${ourId}\r\n${threadHdrs}Content-Type: text/html; charset=utf-8\r\nMIME-Version: 1.0\r\n\r\n${bodyHtml}\r\n.\r\n`;
    await read();
    if (port !== 465) {
      // Sin STARTTLS no se manda AUTH (usuario y clave irían en claro).
      const ehlo = await send("EHLO onepulso");
      if (!/STARTTLS/i.test(ehlo)) return { ok: false, error: "El servidor no ofrece conexión cifrada (TLS); usa el puerto 465 o 587 con STARTTLS" };
      const st = await send("STARTTLS");
      if (!st.startsWith("220")) return { ok: false, error: `starttls: ${sanitizeServerText(st, 60)}` };
      conn = await withTimeout(Deno.startTls(conn as Deno.TcpConn, { hostname: host }), budget(25_000), "STARTTLS");
    }
    await send("EHLO onepulso");
    const auth = await send(`AUTH PLAIN ${btoa(`\0${username}\0${password}`)}`);
    if (!auth.startsWith("235")) return { ok: false, error: `auth: ${sanitizeServerText(auth, 60)}` };
    const mf = await send(`MAIL FROM:<${from}>`);
    if (!mf.startsWith("250")) return { ok: false, error: `mail from: ${sanitizeServerText(mf, 60)}` };
    const rc = await send(`RCPT TO:<${to}>`);
    if (!/^25[01]/.test(rc)) return { ok: false, error: `rcpt: ${sanitizeServerText(rc, 60)}` };
    const dt = await send("DATA");
    if (!dt.startsWith("354")) return { ok: false, error: `data: ${sanitizeServerText(dt, 60)}` };
    const data = await send(msg());
    try { await send("QUIT"); } catch { /* */ }
    return /^250[ -]/m.test(data) ? { ok: true, msgId: ourId } : { ok: false, error: `send: ${sanitizeServerText(data, 60)}` };
  } catch (e) { return { ok: false, error: `smtp: ${sanitizeServerText((e as Error).message, 120)}` }; }
  finally { try { conn?.close(); } catch { /* */ } }
}

/** Quién firma el follow-up: el nombre del buzón (cada usuario el suyo); los de la agencia, OnePulso. */
function senderName(a: { email?: string; first_name?: string | null; last_name?: string | null }): string | null {
  if (/@onepulso\./i.test(a.email || "")) return "OnePulso"; // como siempre para los buzones de la agencia
  const n = [a.first_name, a.last_name].filter(Boolean).join(" ").trim();
  return n || null;
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const input = await req.json().catch(() => ({} as any));
  // Cron/servidor: todos los seguimientos vencidos. Usuario con sesión (botón de Seguimiento):
  // sólo los suyos. Sin ninguna de las dos cosas, nada (antes cualquiera disparaba envíos y
  // recibía en la respuesta los correos de los prospectos de todos los usuarios).
  let onlyOwner: string | null = null;
  if (!cronOrServiceAuthorised(req, input)) {
    const user = await userFromRequest(req);
    if (!user) return unauthorized(corsHeaders);
    onlyOwner = user.id;
  }
  const limit = Math.min(Number(input.limit) || 15, 40);

  // ── CANCEL-ON-REPLY ─────────────────────────────────────────────────────────────────────
  // If the contact has REPLIED since a follow-up was scheduled, cancel their remaining scheduled
  // follow-ups — sending more makes no sense once they answered. Runs every tick, so a reply on
  // Tuesday cancels the Wed/Thu follow-ups within ~a minute (already-SENT ones are never touched —
  // only status='scheduled').
  //
  // IMPORTANT (fix): we search the reply across ALL of the owner's mailboxes (user_id), NOT just
  // the mailbox the follow-up is sent FROM (team@). The contact usually replies to the ORIGINAL
  // cold-email mailbox (the maria@/other account that first wrote them), so their answer lands
  // there, not in team@. Scoping the check to the follow-up's account_id missed exactly that case
  // (real bug: a.casado/Idento replied and the follow-up was NOT canceled). `inbox_messages` has
  // user_id, so an owner-wide search catches the reply wherever it arrives. Match is a tolerant
  // contains (from_email is stored lowercased, but this also survives any "Name <email>" wrapping).
  let canceled = 0;
  const repliedSince = async (ownerId: string, contact: string, since: string): Promise<boolean> => {
    if (!ownerId || !contact) return false;
    const c = String(contact).trim().toLowerCase();
    if (!c) return false;
    const { data } = await admin.from("inbox_messages").select("id")
      .eq("user_id", ownerId).eq("is_sent", false).ilike("from_email", `%${c}%`).gt("received_at", since).limit(1);
    return !!(data && (data as any[]).length);
  };
  try {
    const { data: sched } = await admin.from("follow_ups").select("id, owner_id, account_id, contact_email, created_at").eq("status", "scheduled");
    for (const s of (sched || []) as any[]) {
      if (await repliedSince(s.owner_id, s.contact_email, s.created_at)) {
        const { data: c } = await admin.from("follow_ups").update({ status: "canceled", note: "cancelado: el contacto respondió", updated_at: new Date().toISOString() }).eq("id", s.id).eq("status", "scheduled").select("id");
        if (c && (c as any[]).length) canceled++;
      }
    }
  } catch { /* non-fatal */ }

  let dueQuery = admin.from("follow_ups").select("*").eq("status", "scheduled").lte("scheduled_at", new Date().toISOString()).order("scheduled_at", { ascending: true }).limit(limit);
  if (onlyOwner) dueQuery = dueQuery.eq("owner_id", onlyOwner);
  const { data: due } = await dueQuery;
  if (!due?.length) return new Response(JSON.stringify({ sent: 0, canceled }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });

  let sent = 0; const results: any[] = [];
  for (const f of due as any[]) {
    try {
      // Claim atomically so overlapping runs don't double-send.
      const { data: claimed } = await admin.from("follow_ups").update({ status: "sending", updated_at: new Date().toISOString() }).eq("id", f.id).eq("status", "scheduled").select("id");
      if (!claimed || !(claimed as any[]).length) continue;
      // CANCEL-WINS guard: the owner may hit "delete" between our claim and the actual SMTP send.
      // The frontend cancel flips scheduled/sending → 'canceled'. Re-read the row here; if it's no
      // longer 'sending' (i.e. it was canceled in this tiny window), abort WITHOUT sending. This is
      // what guarantees "deleted = never sent" for anything canceled before the mail goes out.
      const { data: fresh } = await admin.from("follow_ups").select("status").eq("id", f.id).maybeSingle();
      if ((fresh as any)?.status !== "sending") { results.push({ id: f.id, canceled: true }); continue; }
      // Last-moment guard: if the contact replied since this was scheduled (even a second ago),
      // cancel instead of sending — never message someone who already answered. Owner-wide (any mailbox).
      if (await repliedSince(f.owner_id, f.contact_email, f.created_at)) {
        await admin.from("follow_ups").update({ status: "canceled", note: "cancelado: el contacto respondió", updated_at: new Date().toISOString() }).eq("id", f.id);
        canceled++; results.push({ id: f.id, canceled: true }); continue;
      }
      // Sending mailbox: the follow-up's account_id, else team@, else the owner's first connected.
      const { data: accts } = await admin.from("email_accounts").select("id, email, first_name, last_name, smtp_host, smtp_port, smtp_username, smtp_password").eq("user_id", f.owner_id).eq("status", "connected");
      const acct = (accts || []).find((a: any) => a.id === f.account_id) || (accts || []).find((a: any) => /team@onepulso|support@onepulso/i.test(a.email)) || (accts || [])[0];
      if (!acct?.smtp_host) { await admin.from("follow_ups").update({ status: "error", note: "sin cuenta de envío" }).eq("id", f.id); results.push({ id: f.id, error: "no account" }); continue; }
      const subject = f.subject && f.subject.trim() ? f.subject : "Seguimiento";
      const r = await sendSmtp(acct.smtp_host, acct.smtp_port, acct.smtp_username, acct.smtp_password, acct.email, senderName(acct), f.contact_email, subject, toHtml(f.body || ""), { inReplyTo: f.in_reply_to || "", references: f.references_hdr || f.in_reply_to || "" });
      // Reset for retry ONLY if it's still 'sending' — never resurrect a follow-up the owner
      // canceled while the send was in flight (.eq status sending guards against that).
      if (!r.ok) {
        // Retry next minute, but not forever: a permanent SMTP failure (auth, blocked mailbox)
        // would otherwise hammer the server 1,440 times a day. After MAX_ATTEMPTS the follow-up
        // is parked as 'error' with the reason, where the owner can see it and retry by hand.
        const MAX_ATTEMPTS = 10;
        const attempt = (Number((String(f.note || "").match(/^reintento (\d+)/) || [])[1]) || 0) + 1;
        const reason = (r.error || "").slice(0, 150);
        if (attempt >= MAX_ATTEMPTS) {
          await admin.from("follow_ups").update({ status: "error", note: `error tras ${attempt} intentos: ${reason}`.slice(0, 200), updated_at: new Date().toISOString() }).eq("id", f.id).eq("status", "sending");
        } else {
          await admin.from("follow_ups").update({ status: "scheduled", note: `reintento ${attempt}: ${reason}`.slice(0, 200), updated_at: new Date().toISOString() }).eq("id", f.id).eq("status", "sending");
        }
        results.push({ id: f.id, error: r.error, attempt }); continue;
      }
      // sent_message_id: el siguiente follow-up ("Volver a programar") contesta a ESTE mensaje.
      await admin.from("follow_ups").update({ status: "sent", sent_at: new Date().toISOString(), updated_at: new Date().toISOString(), sent_message_id: r.msgId || null }).eq("id", f.id);
      // Record in sent_emails so it appears in the conversation timeline.
      try { await admin.from("sent_emails").insert({ user_id: f.owner_id, account_id: acct.id, to_email: f.contact_email, subject, body: toHtml(f.body || ""), status: "sent", sent_at: new Date().toISOString(), smtp_message_id: r.msgId || null }); } catch { /* non-fatal */ }
      sent++; results.push({ id: f.id, ok: true });
    } catch (e) { try { await admin.from("follow_ups").update({ status: "scheduled", note: String((e as Error).message).slice(0, 200) }).eq("id", f.id).eq("status", "sending"); } catch { /* */ } }
  }
  return new Response(JSON.stringify({ sent, canceled, results }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
});
