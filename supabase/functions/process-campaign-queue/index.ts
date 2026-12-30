import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { hasHtmlMarkup, encodeMimeHeaderFolded, foldHeader, textToHtmlBody } from "../_shared/mime-headers.ts";
import { replaceVariables, detectTemplateLanguage } from "../_shared/personalize.ts";
import { sendableVariantIdx } from "../_shared/pm-guard.ts";
import { firmaDeCuenta, hayReparto, versionesDeCuenta } from "../_shared/version-senders.ts";
import { plainTextBody } from "../_shared/text-only.ts";
import { fixBlockedLinks } from "../_shared/link-guard.ts";
import { backoffMinutes, BACKOFF_MAX_LEVEL, inBackoff, chunkIds, paceWindow, perTickCampaignCap, sortBySentToday, zonedMidnightIso } from "../_shared/engine-scale.ts";
import { apuntarEnvioEmpresa, CUPO_EMPRESA_DIA, esEmpresa, HUECO_EMPRESA_MIN, puedeEscribirEmpresa, type EstadoEmpresa } from "../_shared/company-pace.ts";
import { cronOrServiceAuthorised, unauthorized } from "../_shared/cron-auth.ts";
import { assertPublicMailHost } from "../_shared/host-guard.ts";
import { domainAcceptsMail } from "../_shared/recipient-check.ts";
import { blankStepIndexes, isBlankText } from "../_shared/blank-step.ts";
import { isAuthStorm, isIonosHost, isIonosTempAuthError, isLaneStorm, laneStormKey, pauseActive, pauseUntilIso, STORM_FLAG_KEY, STORM_WINDOW_MIN } from "../_shared/auth-storm.ts";
import { globalPerMin, laneFromBody, LANE_LOCK_RETRY_MS, laneLockRetries, laneRateNow, laneTickLimits, laneToday, lockNameFor, MAIN_LANE, MAIN_LANE_RATE, msToNextMinute, notInList, pendingFetchCap, resolveLaneScope, shouldRecordIncident, type LaneRow } from "../_shared/engine-lanes.ts";
import { allocateMix, interleave, laneAllowance, resolveNewPct, roomForNewLead, type MixPlan } from "../_shared/lead-mix.ts";
import { acquireEngineLock } from "../_shared/engine-lock.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

// ─── Helpers ───

// replaceVariables now lives in _shared/personalize.ts (imported above): a missing or
// blank value uses a natural Spanish fallback or is dropped, so a raw "{{city}}" can
// never reach a lead again (455 such emails went out in the week to 2026-09-11).


// textToHtml vive en _shared/mime-headers.ts (textToHtmlBody): decide por separado si el
// cuerpo YA esta maquetado (etiquetas de bloque) y si lleva formato en linea (<b>), para que
// un texto con saltos de linea y negritas conserve los parrafos en vez de llegar todo pegado.
const textToHtml = (text: string): string => textToHtmlBody(text);

// The text/html MIME part must be a complete document, not a bare fragment: clients
// (and spam filters) treat a headless fragment as suspicious and may guess the charset.
// Idempotent — never wraps content that is already a document.
function wrapHtmlDocument(html: string): string {
  const head = (html || "").trimStart().slice(0, 10).toLowerCase();
  if (head.startsWith("<!doctype") || head.startsWith("<html")) return html;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>${html}</body></html>`;
}

function hasExplicitHtml(text: string): boolean {
  return hasHtmlMarkup(text);
}

function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

// ─── Unsubscribe token (HMAC-signed, no DB lookup needed) ───
// Identifies (user, email) so the public /unsubscribe function can suppress them.
// Signed with the service-role key (never exposed; only the HMAC output travels).
function b64url(s: string): string {
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
async function hmacHex(message: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function makeUnsubToken(userId: string, email: string, secret: string): Promise<string> {
  const payload = b64url(`${userId}:${email.toLowerCase()}`);
  const sig = await hmacHex(payload, secret);
  return `${payload}.${sig}`;
}

function getDayAbbr(date: Date, tz: string): string {
  try {
    return date.toLocaleString("en-US", { timeZone: tz, weekday: "short" }).toLowerCase().slice(0, 3);
  } catch {
    const days = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"];
    return days[date.getUTCDay()];
  }
}

// Count how many SENDING days elapsed between `start` and today (today excluded):
// only dates whose weekday is in the campaign's send_days count. So the slow-ramp
// advances one step per day it ACTUALLY sends and PAUSES on non-sending days
// (weekends / days the user didn't enable) — Monday resumes where Friday left off,
// not +3 for the calendar weekend. Bounded loop (warm-up spans weeks, not years).
function countSendingDays(start: Date, now: Date, sendDays: string[], tz: string): number {
  const d = new Date(start); d.setUTCHours(0, 0, 0, 0);
  const end = new Date(now); end.setUTCHours(0, 0, 0, 0);
  let count = 0, guard = 0;
  while (d < end && guard++ < 400) {
    if (sendDays.includes(getDayAbbr(d, tz))) count++;
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return count;
}

function randomString(length: number): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  let output = "";
  for (let i = 0; i < length; i++) {
    output += alphabet[Math.floor(Math.random() * alphabet.length)];
  }
  return output;
}

// Encode body as Quoted-Printable (RFC 2045) — universal compatibility, less spam-flagging
// than 8bit, supports any UTF-8 content. Used by Gmail, Outlook, Apple Mail.
function quotedPrintableEncode(input: string): string {
  const bytes = new TextEncoder().encode(input.replace(/\r\n/g, "\n").replace(/\r/g, "\n"));
  let out = "";
  let lineLen = 0;
  const flush = (chunk: string) => {
    // Soft-wrap at 76 chars per RFC 2045
    if (lineLen + chunk.length > 75) {
      out += "=\r\n";
      lineLen = 0;
    }
    out += chunk;
    lineLen += chunk.length;
  };
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b === 0x0a) {
      out += "\r\n";
      lineLen = 0;
      continue;
    }
    // Printable ASCII except '=' and trailing whitespace handling
    if (b === 0x09 || (b >= 0x20 && b <= 0x7e && b !== 0x3d)) {
      flush(String.fromCharCode(b));
    } else {
      flush("=" + b.toString(16).toUpperCase().padStart(2, "0"));
    }
  }
  // Trailing whitespace on a line must be encoded
  return out.replace(/[ \t]+(\r\n|$)/g, (m) => {
    const ws = m.replace(/\r\n$/, "");
    const enc = Array.from(ws)
      .map((c) => "=" + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0"))
      .join("");
    return enc + (m.endsWith("\r\n") ? "\r\n" : "");
  });
}

function formatSmtpDate(date: Date): string {
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const pad = (value: number) => value.toString().padStart(2, "0");

  return `${days[date.getUTCDay()]}, ${pad(date.getUTCDate())} ${months[date.getUTCMonth()]} ${date.getUTCFullYear()} ${pad(date.getUTCHours())}:${pad(date.getUTCMinutes())}:${pad(date.getUTCSeconds())} +0000`;
}

function normalizeSmtpEndpoint(host: string, port: number): { host: string; port: number } {
  const normalizedHost = host.trim().toLowerCase();

  if (/(^|\.)smtp\.gmail\.com$|(^|\.)gmail\.com$|googlemail/.test(normalizedHost)) {
    return { host: "smtp.gmail.com", port: port === 465 ? 465 : 587 };
  }

  if (/office365|outlook|hotmail|live\.com|microsoft/.test(normalizedHost)) {
    return { host: "smtp.office365.com", port: 587 };
  }

  return { host: host.trim(), port };
}

function generateMessageId(domain: string): string {
  const now = new Date();
  const stamp = `${now.getUTCFullYear()}${(now.getUTCMonth() + 1).toString().padStart(2, "0")}${now.getUTCDate().toString().padStart(2, "0")}.${now.getUTCHours().toString().padStart(2, "0")}${now.getUTCMinutes().toString().padStart(2, "0")}${now.getUTCSeconds().toString().padStart(2, "0")}`;
  return `<${stamp}.${randomString(10)}.${randomString(6)}@${domain}>`;
}

function stripHtml(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function htmlToPlainText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n\n")
    .replace(/<\/div>/gi, "\n")
    .replace(/<a[^>]*href=["']([^"']+)["'][^>]*>(.*?)<\/a>/gi, (_m, href, text) => {
      const label = stripHtml(text || "").trim();
      return label ? `${label} (${href})` : href;
    })
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function removeUrlsAndTracking(text: string): string {
  return text
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/gi, "$1")
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/www\.\S+/gi, "")
    .replace(/\b(?:utm_[a-z_]+|fbclid|gclid)=[^\s)]+/gi, "")
    .replace(/[ \t]{2,}/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function wrapPlainTextNaturally(text: string, targetWidth = 68 + Math.floor(Math.random() * 11)): string {
  // Preserve EVERY line break the copy already has (greeting, each sentence/
  // paragraph, sign-off, signature). We only soft-wrap lines that are genuinely
  // too long for a mail client. The old version split on \n\n only and flattened
  // single \n into spaces — which turned a nicely structured email into one giant
  // run-on blob. Single \n is an intentional line break and must be kept.
  const wrapLong = (line: string): string => {
    const t = line.replace(/[ \t]+/g, " ").trim();
    if (t.length <= targetWidth) return t;
    const words = t.split(" ").filter(Boolean);
    const out: string[] = [];
    let cur = "";
    for (const w of words) {
      const cand = cur ? `${cur} ${w}` : w;
      if (cand.length > targetWidth && cur) { out.push(cur); cur = w; }
      else cur = cand;
    }
    if (cur) out.push(cur);
    return out.join("\n");
  };
  return text
    .split("\n")
    .map(wrapLong)
    .join("\n")
    .replace(/\n{3,}/g, "\n\n") // collapse runs of blank lines to at most one
    .trim();
}

function sanitizeHtmlForDelivery(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|iframe|object|embed|svg|video|audio|canvas)[\s\S]*?<\/\1>/gi, "")
    .replace(/<(img|picture|source)[^>]*>/gi, "")
    // Keep inline `style` (margin/line-height/etc.) so personalized HTML renders with
    // its intended paragraph spacing. Only strip fingerprint-y attributes.
    .replace(/\s(?:class|id|data-[\w-]+|width|height|role|dir)=("[^"]*"|'[^']*')/gi, "")
    .replace(/<a[^>]*href=("[^"]*"|'[^']*')[^>]*>([\s\S]*?)<\/a>/gi, "<a href=$1>$2</a>")
    .replace(/<(\/?)div\b/gi, "<$1p")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// Render a signature as a TIGHT block: collapse paragraph breaks into single <br>
// line breaks so the email client's default ~16px <p> margins don't blow the
// signature apart (the "no llega bien la firma" gaps).
// A signature is the sender's OWN branded HTML (logo image, colours, links). The body sanitizer
// (sanitizeHtmlForDelivery) STRIPS <img>, which killed any logo in the signature. Keep the
// signature RICH — images, inline styles, tables, links — removing ONLY genuinely unsafe bits
// (scripts, event handlers, forms, javascript: urls). Signature images should use a HOSTED https
// URL (uploaded from the app), which every client renders; data: URIs are blocked by Gmail.
function sanitizeSignatureRich(html: string): string {
  return (html || "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|iframe|object|embed|form|input|textarea|noscript)[\s\S]*?<\/\1>/gi, "")
    .replace(/<(script|iframe|object|embed|form|input|meta|link|base)[^>]*>/gi, "")
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, '$1="#"')
    .trim();
}

// Calculates the spacing between sends for a campaign so that each account
// reaches its daily target within the configured sending window.
//
//   target_sends_per_day = numAccounts * dailyCapPerAccount
//   window_seconds = (send_end_hour - send_start_hour) * 3600
//   ideal_delay = window_seconds / target_sends_per_day
//
// Then we clamp to [30s, 600s] for safety and add ±25% jitter for naturalness.
function calculateHumanizedDelayMs(
  numAccounts: number = 1,
  dailyCapPerAccount: number = 30,
  windowHours: number = 9,
): number {
  const targetSendsPerDay = Math.max(1, numAccounts * dailyCapPerAccount);
  const windowSeconds = Math.max(1, windowHours * 3600);
  let idealDelaySec = windowSeconds / targetSendsPerDay;

  // Clamp: never faster than 30s (deliverability), never slower than 600s.
  idealDelaySec = Math.max(30, Math.min(600, idealDelaySec));

  // ±25% jitter so the cadence doesn't look mechanical.
  const jitter = 0.75 + Math.random() * 0.5;
  return Math.round(idealDelaySec * jitter * 1000);
}

// Dot-stuff message content per RFC 5321 §4.5.2 — EVERY line that begins with "."
// gets an extra ".", including the very first line of the message (offset 0), which
// the old `/\r\n\./g`-only version missed.
function dotStuff(content: string): string {
  return content.replace(/^\./, "..").replace(/\r\n\./g, "\r\n..");
}

function toBase64Utf8(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  const chunkSize = 0x8000;

  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }

  return btoa(binary);
}

// ─── Attachment helpers (for campaign_steps attachments → multipart/mixed) ───
// Wrap an already-base64 string into 76-char CRLF lines (RFC 2045).
function wrapB64Lines(b64: string): string {
  return ((b64 || "").replace(/\s+/g, "").match(/.{1,76}/g) || []).join("\r\n");
}
// Raw bytes → base64, chunked to avoid call-stack limits on large files.
function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  return btoa(binary);
}
// Safe filename for the Content-Disposition header (no CRLF/quotes/path).
function safeAttachmentName(name: string): string {
  return String(name || "adjunto").replace(/[\r\n"\\]/g, "").replace(/^.*[\/\\]/, "").slice(0, 200) || "adjunto";
}
// Resolve a step's stored attachments ([{name, path, mime, size}]) into MIME-ready
// {filename, mime, base64} parts by downloading each file from Storage (service-role).
// Cached by storage path so a step's file is fetched once, not once per lead.
const _attachmentCache = new Map<string, { filename: string; mime: string; base64: string }>();
async function resolveStepAttachments(adminClient: any, step: any, campaign: { id: string; user_id: string }): Promise<{ filename: string; mime: string; base64: string }[]> {
  const list = Array.isArray(step?.attachments) ? step.attachments : [];
  if (!list.length) return [];
  if (_attachmentCache.size > 100) _attachmentCache.clear();
  const out: { filename: string; mime: string; base64: string }[] = [];
  for (const a of list) {
    // Sólo archivos de ESTA campaña (06-10-2026): con la clave de servicio se descargaba
    // cualquier ruta que alguien escribiera en attachments (archivos de otros clientes).
    const src = attachmentSource(a, campaign);
    if (!src) {
      if (a?.path) console.warn(`Adjunto ignorado en la campaña ${campaign.id}: ruta fuera de la campaña (${String(a.path).slice(0, 120)})`);
      continue;
    }
    const cacheKey = `${src.bucket}/${src.path}`;
    let cached = _attachmentCache.get(cacheKey);
    if (!cached) {
      try {
        const { data, error } = await adminClient.storage.from(src.bucket).download(src.path);
        if (error || !data) continue;
        const buf = new Uint8Array(await data.arrayBuffer());
        if (buf.byteLength > 8 * 1024 * 1024) continue; // 8MB raw cap — provider limits + protect the SMTP session
        cached = { filename: safeAttachmentName(a?.name || "adjunto"), mime: String(a?.mime || "application/octet-stream").replace(/[\r\n]/g, ""), base64: bytesToBase64(buf) };
        _attachmentCache.set(cacheKey, cached);
      } catch { continue; }
    }
    out.push(cached);
  }
  return out;
}

function normalizeMimeText(value: string): string {
  return value.replace(/\r?\n/g, "\r\n");
}



function encodeMimeHeader(value: string): string {
  // A bare \r is a header-injection vector too — /\r?\n/ never matched it.
  const normalized = value.replace(/[\r\n]+/g, " ").trim();
  return /[^\x20-\x7E]/.test(normalized)
    ? encodeMimeHeaderFolded(normalized)
    : normalized;
}

function formatMailbox(name: string | undefined, email: string): string {
  if (!name?.trim()) return email;

  const normalized = name.replace(/[\r\n]+/g, " ").trim();
  const encodedName = /[^\x20-\x7E]/.test(normalized)
    ? encodeMimeHeader(normalized)
    : `"${normalized.replace(/(["\\])/g, "\\$1")}"`;

  return `${encodedName} <${email}>`;
}

// ─── Error classification (Instantly-style) ───
// Returns: 'hard' = permanent failure (do not retry, mark as bounced)
//          'soft' = temporary (retry later, keep as failed)
//          'auth' = credential problem (mark account disconnected)
//          'rate' = rate-limited (backoff this account)
function classifySmtpError(err: string): 'hard' | 'soft' | 'auth' | 'rate' | 'unknown' {
  const e = (err || '').toLowerCase();
  // 503 / "bad sequence" / "out of order" = a broken or throttled SMTP *session*
  // (commands arriving out of order, or IONOS resetting a slow/overloaded socket
  // mid-conversation). This is NEVER a real recipient bounce — it MUST be retried
  // with an account backoff, not burned. Kept FIRST so it wins over the generic
  // "recipient rejected" hard match below (our RCPT error wraps the raw 503 reply
  // in that phrase). \b503\b matches only a standalone 503 — 550/551/553/554 hard
  // bounces are unaffected. This is the exact fault that stalled the whole engine
  // (IONOS threw "503 Bad sequence" in a storm → retried forever, zero sends).
  if (/\b503\b|bad sequence|out of sequence|out of order|sequence of commands/i.test(e)) return 'rate';
  // TRANSIENT first — many of these mention "auth" but are NOT credential failures
  // and must NOT disconnect the account (that froze all its leads forever). E.g.
  // "Authentication temporarily unavailable", "too many auth attempts", greylisting.
  if (/421|450|451|452|throttle|rate limit|too many|temporar|try again|greylist|exceeded|4\.7\./i.test(e)) return 'rate';
  // "530 must issue STARTTLS" is a config/handshake issue, not bad credentials.
  if (/must issue a? ?starttls|starttls (command )?first|530 5\.7\.0/i.test(e)) return 'soft';
  // PERMANENT credential failures ONLY → disconnect the account.
  if (/535|534|authentication failed|invalid login|bad credentials|invalid credentials|password (in)?correct|auth\w* (failed|invalid|denied|rejected)/i.test(e)) return 'auth';
  // Hard bounces — recipient permanently invalid
  // 556 (RFC 7504, "domain does not accept mail" = MX nulo) añadido el 06-10-2026: quedaba
  // 'unknown' y la dirección se reintentaba hasta el tope.
  if (/550|551|553|554|\b556\b|does not accept mail|5\.1\.[0-9]|5\.7\.1|mailbox unavailable|user unknown|does not exist|no such user|invalid recipient|address rejected|recipient rejected/i.test(e)) return 'hard';
  // Connection / TLS / DNS — soft errors
  if (/connection|timeout|timed out|econnrefused|enotfound|tls|certificate|network|reset/i.test(e)) return 'soft';
  return 'unknown';
}

// Classify a failure that happened BEFORE we ever addressed the recipient — the
// greeting, EHLO, STARTTLS or MAIL FROM stage. Such a failure is a SENDER-side or
// transport problem (a sending domain with a broken MX/DNS record, the server
// throttling the connection, etc.), NEVER a recipient bounce. It must NOT map to
// 'hard': that would suppress a perfectly good lead (blocklist + status=bounced)
// just because OUR sending mailbox was broken — e.g. "550 invalid DNS MX record"
// from a mis-configured sending domain wrongly burned every recipient it touched.
// Downgrade 'hard' → 'rate' so the ACCOUNT backs off for the run and the lead is
// retried from a healthy mailbox; the recipient is left untouched.
function senderStageClass(err: string): 'hard' | 'soft' | 'auth' | 'rate' | 'unknown' {
  const c = classifySmtpError(err);
  return c === 'hard' ? 'rate' : c;
}

// A 5xx at the RECIPIENT stage (RCPT / after DATA) is a real hard bounce ONLY when it
// names an invalid mailbox. Reputation / policy / spam / relay refusals there
// ("550 …blocked using Spamhaus", "554 5.7.1 message rejected as spam", "550 5.7.1 not
// authorized to relay") are SENDER-side: blocklisting the recipient then burns a
// perfectly valid prospect during an IP-reputation incident (every attempted lead lost).
// Positive invalid-mailbox wording keeps 'hard' (suppress); reputation → 'rate' (back the
// account off, retry later); content/policy → 'soft' (retry the lead). Ambiguous stays as
// classified (unchanged behaviour).
const RECIPIENT_INVALID_RE = /user unknown|unknown user|does not exist|doesn'?t exist|no such user|no such recipient|no such mailbox|mailbox unavailable|mailbox not found|invalid recipient|recipient unknown|user not found|address (unknown|not found|does not exist)|5\.1\.[0-9]|no mailbox|account (that you tried to reach )?does not exist|recipient address rejected|does not accept mail|\b556\b/i;
const REPUTATION_RE = /spamhaus|spamcop|barracuda|proofpoint|senderscore|\brbl\b|\bdnsbl\b|black\s*list|block\s*list|blocklist|blacklist|blocked\b|listed (in|at|by|on)|poor reputation|bad reputation|reputation of|ip .*reputation/i;
const POLICY_SPAM_RE = /spam|unsolicited|\bbulk\b|not authoriz|unauthoriz|policy|5\.7\.[0-9]|rejected due to|message rejected|content|denied/i;
function recipientStageClass(err: string): 'hard' | 'soft' | 'auth' | 'rate' | 'unknown' {
  const base = classifySmtpError(err);
  if (base !== 'hard') return base;
  const e = (err || '').toLowerCase();
  if (RECIPIENT_INVALID_RE.test(e)) return 'hard';   // genuinely invalid mailbox → suppress
  if (REPUTATION_RE.test(e)) return 'rate';          // our IP/domain is the problem → back off
  if (POLICY_SPAM_RE.test(e)) return 'soft';         // content/policy → retry, don't burn
  return 'hard';                                      // ambiguous → unchanged
}

// After this many TRANSIENT send failures to the SAME recipient on the SAME
// step, the lead is parked as undeliverable instead of retried forever.
const MAX_SEND_ATTEMPTS_PER_STEP = 5;

// ¿Este fallo guardado cuenta contra el DESTINATARIO para el tope de 5? (antes iba en línea en
// el bucle; misma regla). 06-10-2026: los fallos del REMITENTE (MAIL FROM rechazado, servidor SMTP
// no permitido) ya no cuentan: con un buzón muerto el lead perdía sus 5 intentos sin culpa.
function countsAgainstRecipient(msg: string): boolean {
  const m = msg || "";
  if (/^(Sender rejected:|Servidor SMTP no permitido)/i.test(m)) return false;
  // Sender/account-side failures (throttling '451/rate', temporary 'auth') must NOT
  // burn the RECIPIENT's retry budget — otherwise an IONOS 503 storm or a briefly
  // throttled mailbox parks perfectly good leads as "undeliverable" forever.
  // En la fase del destinatario se clasifica igual que al enviar (recipientStageClass): un bloqueo
  // por reputación (Spamhaus…) es culpa de NUESTRA IP, no gasta los intentos del lead.
  const c = /^(Recipient rejected|Send failed|DATA rejected):/i.test(m) ? recipientStageClass(m) : classifySmtpError(m);
  if (c !== "rate" && c !== "auth") return true;
  // …but a 45x answered at RCPT TO for THIS recipient, while the same account keeps
  // sending to everyone else, is the recipient's problem, not throttling. IONOS says
  // "451 local error in processing" for an address it cannot route — forever. Left
  // uncounted, one dead address was retried every minute for two days (seen live:
  // 303, 255 and 191 attempts), each one eating that account's only slot per tick.
  // Real throttling / greylisting wording stays exempt.
  return /^Recipient rejected:\s*45[0-2]/i.test(m)
    && !/throttl|rate limit|too many|421|greylist|try again/i.test(m);
}

// Reintento CON ESPERA (06-10-2026): un 451 "local error in processing" se reintentaba en la
// pasada siguiente y a los 5 minutos el lead quedaba 'failed' (98 de 171 en 7 días). Ahora cada
// fallo pasajero del destinatario aplaza el lead: 10 min, 1 h, 4 h y 24 h; al 5.º, 'failed'.
const RETRY_BACKOFF_MS = [10 * 60_000, 60 * 60_000, 4 * 3600_000, 24 * 3600_000];
/** Qué hacer con el LEAD tras un fallo. priorCounted = fallos anteriores que ya contaban.
 *  null = nada (lo decide la clase: rebote, cuenta, remitente…), 'cap' = se marca 'failed'. */
function leadRetryPlan(errClass: string | undefined, msg: string, priorCounted: number):
  { kind: "retry"; delayMs: number } | { kind: "cap" } | null {
  if (errClass === "hard" || errClass === "auth" || errClass === "sender" || errClass === "sent_unconfirmed") return null;
  if (isDeadSenderError(msg)) return null;
  const counted = countsAgainstRecipient(msg);
  // Un 4xx del destinatario que NO cuenta (greylisting…) también espera, sin gastar intentos.
  const recipient4xx = /^(Recipient rejected|Send failed|DATA rejected):\s*4\d\d/i.test(msg || "");
  if (!counted && !recipient4xx) return null;   // problema de la cuenta: reintenta otra pasada
  const n = priorCounted + (counted ? 1 : 0);
  if (counted && n >= MAX_SEND_ATTEMPTS_PER_STEP) return { kind: "cap" };
  return { kind: "retry", delayMs: RETRY_BACKOFF_MS[Math.min(Math.max(n, 1) - 1, RETRY_BACKOFF_MS.length - 1)] };
}

// Buzón REMITENTE muerto (06-10-2026): senderStageClass rebaja todo fallo de MAIL FROM a 'rate',
// así que "Sender rejected: 550 mailbox unavailable" nunca marcaba la cuenta y seguía cogiendo
// leads cada pasada. Un 55x permanente en MAIL FROM (sin palabras de reputación ni de límite)
// pasa la cuenta a 'error'; health-monitor la vuelve a probar sola.
function isDeadSenderError(msg: string): boolean {
  const m = msg || "";
  if (!/^Sender rejected:\s*55[0-4]/i.test(m)) return false;
  if (REPUTATION_RE.test(m)) return false;
  return !/exceed|too many|\blimit|throttl|\brate\b|temporar|try again|\b503\b/i.test(m);
}

// Adjuntos permitidos (06-10-2026): sólo los de ESTA campaña. Legado: bucket público godtube-media
// con ruta "campaign-attachments/<campaña>/…"; nuevo: bucket privado campaign-attachments con ruta
// "<usuario>/<campaña>/<paso>/<archivo>". Cualquier otra cosa → null (no se descarga).
function attachmentSource(a: any, campaign: { id: string; user_id: string }): { bucket: string; path: string } | null {
  const path = String(a?.path || "").trim();
  if (!path || path.startsWith("/") || path.includes("..") || path.includes("\\")) return null;
  const bucket = String(a?.bucket || "").trim();
  if (bucket === "campaign-attachments") {
    return path.startsWith(`${campaign.user_id}/${campaign.id}/`) ? { bucket, path } : null;
  }
  if (bucket === "" || bucket === "godtube-media") {
    return path.startsWith(`campaign-attachments/${campaign.id}/`) ? { bucket: "godtube-media", path } : null;
  }
  return null;
}

// ¿Respuesta SMTP completa? (06-10-2026) Sólo si el texto acumulado acaba en CRLF y la última
// línea es "NNN " o "NNN" (RFC 5321). Antes valía un "250" a medias sin CRLF: si el paquete se
// cortaba en "250" y lo siguiente era "-PIPELINING…", se leía la respuesta incompleta y la
// sesión se desfasaba (respuestas de un comando atribuidas al siguiente).
function smtpReplyComplete(acc: string): boolean {
  if (!acc.endsWith("\r\n")) return false;
  const lines = acc.split("\r\n").filter((l) => l.length > 0);
  const last = lines[lines.length - 1] || "";
  return /^\d{3}(?: |$)/.test(last);
}

// Promise with timeout — prevents hung connections from killing the cron
function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`Timeout: ${label} (${ms}ms)`)), ms);
    promise.then(
      (v) => { clearTimeout(t); resolve(v); },
      (e) => { clearTimeout(t); reject(e); }
    );
  });
}

// ─── Instantly sender (preferred when account exists in Instantly workspace) ───
//
// Instantly API v2 reference:
//   - GET  /api/v2/accounts?search=<email>  → list accounts (use to verify the
//     sending mailbox is connected in the user's Instantly workspace)
//   - POST /api/v2/inbox/emails/reply       → send a reply via a connected account
//   - POST /api/v2/inbox/emails             → send a fresh outbound email via a
//     connected account (uses Instantly's own SMTP under the hood)
//
// We cache the "account exists in Instantly" check per worker run so that a
// single tick doesn't make hundreds of redundant API calls (this caused
// WORKER_RESOURCE_LIMIT crashes previously).

const INSTANTLY_API_KEY = Deno.env.get("INSTANTLY_API_KEY") || "";
const INSTANTLY_BASE = "https://api.instantly.ai/api/v2";

// Cache of email -> exists for the duration of this run
const _instantlyAccountCache = new Map<string, boolean>();
// Soft circuit-breaker: if Instantly returns 5xx / network error N times in a
// row, stop trying for the rest of this tick and fall back to SMTP. Prevents
// CPU exhaustion when Instantly is down.
let _instantlyConsecutiveFailures = 0;
const INSTANTLY_FAIL_THRESHOLD = 3;

function instantlyDisabledForRun(): boolean {
  return _instantlyConsecutiveFailures >= INSTANTLY_FAIL_THRESHOLD;
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 8000): Promise<Response> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(t);
  }
}

async function instantlyAccountExists(email: string): Promise<boolean> {
  if (!INSTANTLY_API_KEY) return false;
  if (instantlyDisabledForRun()) return false;
  const key = email.toLowerCase();
  const cached = _instantlyAccountCache.get(key);
  if (cached !== undefined) return cached;
  try {
    const r = await fetchWithTimeout(
      `${INSTANTLY_BASE}/accounts?search=${encodeURIComponent(email)}&limit=1`,
      { headers: { Authorization: `Bearer ${INSTANTLY_API_KEY}` } },
      6000,
    );
    if (!r.ok) {
      await r.text().catch(() => {});
      if (r.status >= 500) _instantlyConsecutiveFailures++;
      _instantlyAccountCache.set(key, false);
      return false;
    }
    _instantlyConsecutiveFailures = 0;
    const json: any = await r.json().catch(() => null);
    const items: any[] = Array.isArray(json?.items) ? json.items : Array.isArray(json?.data) ? json.data : [];
    const exists = items.some((it) => String(it?.email || "").toLowerCase() === key);
    _instantlyAccountCache.set(key, exists);
    return exists;
  } catch {
    _instantlyConsecutiveFailures++;
    _instantlyAccountCache.set(key, false);
    return false;
  }
}

async function sendInstantlyEmail(
  from: string,
  to: string,
  subject: string,
  htmlBody: string,
  opts: { inReplyTo?: string; references?: string } = {}
): Promise<{ ok: boolean; error?: string; messageId?: string; errorClass?: string }> {
  if (!INSTANTLY_API_KEY) return { ok: false, error: "INSTANTLY_API_KEY missing", errorClass: "auth" };
  if (instantlyDisabledForRun()) {
    return { ok: false, error: "Instantly disabled for this run (too many failures)", errorClass: "soft" };
  }

  const isReply = !!opts.inReplyTo;
  const endpoint = isReply
    ? `${INSTANTLY_BASE}/inbox/emails/reply`
    : `${INSTANTLY_BASE}/inbox/emails`;

  const payload: Record<string, unknown> = {
    eaccount: from,
    subject,
    body: { html: htmlBody },
    to: [{ email: to }],
  };
  if (opts.inReplyTo) payload.reply_to_uuid = opts.inReplyTo; // tolerated; primary headers preserved
  if (opts.inReplyTo) payload.in_reply_to = opts.inReplyTo;
  if (opts.references) payload.references = opts.references;

  try {
    const r = await fetchWithTimeout(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${INSTANTLY_API_KEY}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    }, 10000);

    const txt = await r.text().catch(() => "");
    if (!r.ok) {
      const cls = r.status === 401 || r.status === 403
        ? "auth"
        : r.status >= 500
          ? "soft"
          : "hard";
      if (cls === "soft") _instantlyConsecutiveFailures++;
      return { ok: false, error: `Instantly ${r.status}: ${txt.slice(0, 300)}`, errorClass: cls };
    }
    _instantlyConsecutiveFailures = 0;
    let mid: string | undefined;
    try {
      const j = JSON.parse(txt);
      mid = j?.message_id || j?.id || j?.uuid;
    } catch { /* ignore */ }
    return { ok: true, messageId: mid };
  } catch (e: any) {
    _instantlyConsecutiveFailures++;
    return { ok: false, error: `Instantly error: ${e?.message || e}`, errorClass: "soft" };
  }
}


// ─── SMTP sender with full deliverability headers ───

// Resultado de assertPublicMailHost por "host:puerto" (resuelve DNS: una vez, no en cada envío).
const _hostGuardCache = new Map<string, string | null>();

async function sendSmtpEmail(
  host: string, port: number, username: string, password: string,
  from: string, to: string, subject: string, htmlBody: string,
  opts: {
    messageId?: string;
    inReplyTo?: string;
    references?: string;
    firstName?: string;
    lastName?: string;
    signatureHtml?: string;
    textOnly?: boolean;
    userId?: string;
    campaignId?: string | null;
    unsubscribeUrl?: string;
    // One-click unsubscribe HEADER url. Gmail/Yahoo bulk-sender rules require the header
    // on EVERY message of a sequence, while the VISIBLE footer link (unsubscribeUrl) stays
    // on the first email only. Defaults to unsubscribeUrl when not given.
    unsubscribeHeaderUrl?: string;
    attachments?: { filename: string; mime: string; base64: string }[];
  } = {}
): Promise<{ ok: boolean; error?: string; messageId?: string; errorClass?: string }> {
  try {
    const endpoint = normalizeSmtpEndpoint(host, port);
    const fromDomain = from.split("@")[1] || "mail.local";
    const msgId = opts.messageId || generateMessageId(fromDomain);
    const isReply = !!opts.inReplyTo;

    const normalizedBody = opts.textOnly ? htmlBody : sanitizeHtmlForDelivery(htmlBody);
    // Keep the signature RICH (sanitizeSignatureRich preserves images + inline styles) instead of
    // running it through sanitizeHtmlForDelivery (which strips <img>, killing any logo) + the
    // flattening normalizer. Same treatment as send-email → the branded signature (with a hosted
    // logo image) lands identically in campaign emails and in Unibox replies.
    const signatureHtml = !opts.textOnly ? sanitizeSignatureRich(opts.signatureHtml?.trim() || "") : "";
    const fullHtml = !opts.textOnly && signatureHtml
      ? `${normalizedBody}<br><br>${signatureHtml}`
      : normalizedBody;

    const plainSignature = signatureHtml
      ? wrapPlainTextNaturally(htmlToPlainText(signatureHtml))
      : "";
    const plainText = [
      // HTML mode: the plain alternative must carry the SAME information as the HTML part —
      // stripHtml dropped every <a href> URL and kept only the anchor text, so the two
      // alternatives diverged materially (a documented spam signal). htmlToPlainText renders
      // "label (href)". The textOnly branch deliberately keeps removeUrlsAndTracking: a
      // "solo texto" campaign is link-free on purpose.
      // Sólo texto: el cuerpo ya viene convertido (plainTextBody); los enlaces se conservan
      // enteros (antes removeUrlsAndTracking los borraba todos, Calendly incluido).
      opts.textOnly ? wrapPlainTextNaturally(plainTextBody(normalizedBody)) : wrapPlainTextNaturally(htmlToPlainText(fullHtml)),
      // No "--" signature delimiter: Gmail treats it as a sig boundary and collapses
      // everything after it into the "•••" (show trimmed content) pill.
      // SÓLO en modo "solo texto": en modo HTML la firma YA va dentro de fullHtml, y añadirla
      // aquí la repetía DOS VECES en la parte de texto (visto en el test de cable el 23-09-2026;
      // 143 buzones tienen firma). Texto y HTML deben decir exactamente lo mismo.
      opts.textOnly ? (plainSignature || "") : "",
    ]
      .filter(Boolean)
      .join("\n\n");
    const displayParts = [opts.firstName, opts.lastName].filter(Boolean);
    const displayName = displayParts.length > 0 ? displayParts.join(" ") : undefined;
    const fromHeader = formatMailbox(displayName, from);
    const encodedSubject = encodeMimeHeader(subject);
    // Opt-out link (only when the campaign enabled it). Added AFTER URL stripping so
    // it survives the text-only sanitizer.
    const unsubText = opts.unsubscribeUrl
      ? `\n\nSi no deseas recibir más correos, date de baja aquí: ${opts.unsubscribeUrl}`
      : "";
    const unsubHtml = opts.unsubscribeUrl
      ? `<p style="font-size:12px;color:#888;margin-top:16px">Si no deseas recibir más correos, <a href="${opts.unsubscribeUrl}">date de baja aquí</a>.</p>`
      : "";
    const plainTextPart = normalizeMimeText(plainText + unsubText);
    const htmlPart = normalizeMimeText(wrapHtmlDocument(fullHtml + unsubHtml));

    // Human-looking boundary (Outlook/Apple Mail style) — avoids bot fingerprints
    const boundary = `--==_mimepart_${randomString(16)}_${randomString(12)}`;
    const dateHeader = formatSmtpDate(new Date());

    // ─── Minimal mailbox-style headers (Outlook/Apple Mail/Thunderbird look) ───
    // Only the headers a real desktop/web mailbox would send, PLUS the RFC 8058
    // one-click unsubscribe pair that Gmail/Yahoo require from bulk senders. Still
    // NO Feedback-ID and NO X-* — those remain the #1 cold-email fingerprint when the
    // domain is not pre-warmed and signed by an ESP. The IONOS server already adds
    // DKIM/Authentication-Results on the way out.
    const headers: string[] = [
      `MIME-Version: 1.0`,
      `Date: ${dateHeader}`,
      `Message-ID: ${msgId}`,
      foldHeader("Subject", encodedSubject),
      `From: ${fromHeader}`,
      `Reply-To: <${from}>`,
      `To: ${to}`,
    ];

    if (opts.inReplyTo) headers.push(`In-Reply-To: ${opts.inReplyTo}`);
    // References grows by one Message-ID per step and was emitted as one unbounded line.
    if (opts.references) headers.push(foldHeader("References", opts.references));
    // One-click unsubscribe (RFC 8058) — when the campaign enabled opt-out, on EVERY
    // message of the sequence (Gmail/Yahoo bulk rules), not just the first step.
    const unsubHeaderUrl = opts.unsubscribeHeaderUrl || opts.unsubscribeUrl;
    if (unsubHeaderUrl) {
      headers.push(`List-Unsubscribe: <${unsubHeaderUrl}>`);
      headers.push(`List-Unsubscribe-Post: List-Unsubscribe=One-Click`);
    }


    // Build the message content (text/plain or multipart/alternative) as a self-contained MIME
    // entity described by its own Content-Type line(s). With attachments, we wrap this entity +
    // each attachment inside a multipart/mixed envelope; without, it sits at the top level
    // (byte-for-byte identical to the previous behavior).
    let contentTypeLines: string[];
    let contentBody: string;
    if (opts.textOnly) {
      contentTypeLines = ["Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: quoted-printable"];
      contentBody = quotedPrintableEncode(plainTextPart);
    } else {
      contentTypeLines = [`Content-Type: multipart/alternative; boundary="${boundary}"`];
      const qpText = quotedPrintableEncode(plainTextPart);
      const qpHtml = quotedPrintableEncode(htmlPart);
      contentBody = `--${boundary}\r\nContent-Type: text/plain; charset=UTF-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n${qpText}\r\n--${boundary}\r\nContent-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n${qpHtml}\r\n--${boundary}--`;
    }

    const atts = (opts.attachments || []).filter((a) => a && a.base64);
    let body: string;
    if (atts.length === 0) {
      headers.push(...contentTypeLines);
      body = `\r\n${contentBody}`;
    } else {
      const mixed = `--==_mixed_${randomString(16)}_${randomString(12)}`;
      headers.push(`Content-Type: multipart/mixed; boundary="${mixed}"`);
      let b = `\r\n--${mixed}\r\n${contentTypeLines.join("\r\n")}\r\n\r\n${contentBody}\r\n`;
      for (const a of atts) {
        const nm = safeAttachmentName(a.filename);
        const mime = (a.mime || "application/octet-stream").replace(/[\r\n]/g, "");
        b += `--${mixed}\r\nContent-Type: ${mime}; name="${nm}"\r\nContent-Transfer-Encoding: base64\r\nContent-Disposition: attachment; filename="${nm}"\r\n\r\n${wrapB64Lines(a.base64)}\r\n`;
      }
      b += `--${mixed}--`;
      body = b;
    }


    // Dot-stuff content then append DATA terminator
    const rawContent = headers.join('\r\n') + '\r\n' + body;
    const fullMessage = dotStuff(rawContent) + '\r\n.\r\n';

    // Connect with a 25s timeout. Was 15s ("aggressive"), but slow-but-alive providers
    // (notably IONOS on :465) routinely take 15-25s to complete the TLS handshake, which
    // showed up as ~900 "Timeout: connect smtp.ionos.es" errors/day. 25s lets those succeed
    // on the first try instead of failing + retrying. The 90s tick deadline still bounds it.
    // Sólo servidores de correo PÚBLICOS (06-10-2026, SSRF): un smtp_host apuntando a una IP
    // interna (169.254.169.254, 10.x, localhost…) se conectaba tal cual desde el servidor. Clase
    // 'sender' = problema del BUZÓN: la cuenta pasa a 'error' y el lead no pierde nada (ni rebote
    // ni intento gastado). No es 'auth' porque las credenciales no tienen la culpa.
    const hostKey = `${endpoint.host.toLowerCase()}:${endpoint.port}`;
    let hostProblem = _hostGuardCache.get(hostKey);
    if (hostProblem === undefined) {
      hostProblem = await assertPublicMailHost(endpoint.host, endpoint.port);
      if (_hostGuardCache.size > 200) _hostGuardCache.clear();
      _hostGuardCache.set(hostKey, hostProblem);
    }
    if (hostProblem) {
      return { ok: false, error: `Servidor SMTP no permitido: ${hostProblem}`, errorClass: "sender" };
    }

    let conn: Deno.Conn;
    if (endpoint.port === 465) {
      conn = await withTimeout(Deno.connectTls({ hostname: endpoint.host, port: endpoint.port }), 25000, `connect ${endpoint.host}:${endpoint.port}`);
    } else {
      conn = await withTimeout(Deno.connect({ hostname: endpoint.host, port: endpoint.port }), 25000, `connect ${endpoint.host}:${endpoint.port}`);
    }

    const encoder = new TextEncoder();
    const decoder = new TextDecoder();

    // Read a complete SMTP response, handling multi-line responses. Wrapped in a
    // hard timeout — Deno's conn.read() blocks forever if the server accepts the
    // connection but then goes silent (rate-limited, mid-negotiation stall, etc.).
    // Without this, ONE unresponsive account hangs the whole cron invocation until
    // the platform kills it — and since that's an external kill (not a JS throw),
    // the job lock is only freed when it expires, stalling ALL sending meanwhile.
    const readResponseRaw = async (): Promise<string> => {
      let result = '';
      while (true) {
        const buf = new Uint8Array(4096);
        const n = await conn.read(buf);
        if (!n) break;
        result += decoder.decode(buf.subarray(0, n));
        // Completa sólo con CRLF final y última línea "NNN " (06-10-2026, ver smtpReplyComplete).
        if (smtpReplyComplete(result)) break;
      }
      return result;
    };
    const readResponse = (): Promise<string> => withTimeout(readResponseRaw(), 18000, `SMTP read ${endpoint.host}:${endpoint.port}`);

    const send = async (cmd: string): Promise<string> => {
      await conn.write(encoder.encode(cmd + "\r\n"));
      return await readResponse();
    };

    const writeRaw = async (data: string): Promise<string> => {
      const encoded = encoder.encode(data);
      let written = 0;
      while (written < encoded.length) {
        const n = await conn.write(encoded.subarray(written));
        written += n;
      }
      return await readResponse();
    };

    // Greeting — a REAL client validates it. Under load IONOS can answer the
    // connection with "421 too many connections" / "421 service unavailable"
    // instead of "220". Ignoring that and barreling into EHLO desyncs the whole
    // session and surfaces downstream as a bogus "503 bad sequence" (the exact
    // fault that stormed the engine). Bail cleanly + classify (421 → rate) so the
    // account backs off and the lead is retried, never burned.
    const greetResp = await readResponse();
    if (!greetResp.trim().startsWith("220")) {
      try { await send("QUIT"); } catch {}
      try { conn.close(); } catch {}
      return { ok: false, error: `No 220 greeting: ${greetResp.trim()}`, errorClass: senderStageClass(greetResp) };
    }

    // EHLO with the SMTP server hostname — this is what real mail clients do
    // (IONOS, Gmail, Outlook). Using the sender domain here can cause some
    // servers to reject as "EHLO doesn't match HELO PTR".
    const ehloHost = endpoint.host;

    if (endpoint.port !== 465) {
      const resp = await send(`EHLO ${ehloHost}`);
      if (!/STARTTLS/i.test(resp)) {
        try { await send("QUIT"); } catch {}
        try { conn.close(); } catch {}
        return { ok: false, error: `Server does not advertise STARTTLS: ${resp.trim()}`, errorClass: "soft" };
      }

        await conn.write(encoder.encode("STARTTLS\r\n"));
        const startTlsResp = await readResponse();
        if (!startTlsResp.startsWith("220")) {
          try { conn.close(); } catch {}
          return { ok: false, error: `STARTTLS failed: ${startTlsResp.trim()}`, errorClass: senderStageClass(startTlsResp) };
        }

        conn = await Deno.startTls(conn as Deno.TcpConn, { hostname: endpoint.host });

        const readTlsRaw = async (): Promise<string> => {
          let result = '';
          while (true) {
            const buf = new Uint8Array(4096);
            const n = await conn.read(buf);
            if (!n) break;
            result += decoder.decode(buf.subarray(0, n));
            if (smtpReplyComplete(result)) break;
          }
          return result;
        };
        const readTls = (): Promise<string> => withTimeout(readTlsRaw(), 18000, `SMTP read (TLS) ${endpoint.host}:${endpoint.port}`);

        const sendTls = async (cmd: string): Promise<string> => {
          await conn.write(encoder.encode(cmd + "\r\n"));
          return await readTls();
        };

        const writeRawTls = async (data: string): Promise<string> => {
          const encoded = encoder.encode(data);
          let written = 0;
          while (written < encoded.length) {
            const n = await conn.write(encoded.subarray(written));
            written += n;
          }
          return await readTls();
        };

        const tlsEhloResp = await sendTls(`EHLO ${ehloHost}`);
        if (!tlsEhloResp.startsWith("250")) {
          try { conn.close(); } catch {}
          return { ok: false, error: `EHLO after STARTTLS failed: ${tlsEhloResp.trim()}`, errorClass: senderStageClass(tlsEhloResp) };
        }
        const authLoginResp = await sendTls("AUTH LOGIN");
        if (!authLoginResp.startsWith("334")) {
          try { conn.close(); } catch {}
          return { ok: false, error: `Auth LOGIN failed: ${authLoginResp.trim()}`, errorClass: classifySmtpError(authLoginResp) };
        }
        const authUserResp = await sendTls(toBase64Utf8(username));
        if (!authUserResp.startsWith("334")) {
          try { conn.close(); } catch {}
          return { ok: false, error: `Auth username failed: ${authUserResp.trim()}`, errorClass: classifySmtpError(authUserResp) };
        }
        const authResp = await sendTls(toBase64Utf8(password));
        if (!authResp.startsWith("235")) {
          try { conn.close(); } catch {}
          return { ok: false, error: `Auth failed: ${authResp.trim()}`, errorClass: classifySmtpError(authResp) };
        }

        const mailResp = await sendTls(`MAIL FROM:<${from}>`);
        if (!mailResp.startsWith("250")) {
          try { await sendTls("QUIT"); } catch {}
          try { conn.close(); } catch {}
          // MAIL FROM refused / session out of sync. Bail BEFORE RCPT so a slow or
          // throttled server can't yield a misleading "503 bad sequence" on RCPT and
          // burn the lead — classify the REAL sender error and let it retry.
          return { ok: false, error: `Sender rejected: ${mailResp.trim()}`, errorClass: senderStageClass(mailResp) };
        }
        const rcptResp = await sendTls(`RCPT TO:<${to}>`);
        if (!rcptResp.startsWith("250")) {
          try { await sendTls("QUIT"); } catch {}
          try { conn.close(); } catch {}
          return { ok: false, error: `Recipient rejected: ${rcptResp.trim()}`, errorClass: recipientStageClass(rcptResp) };
        }

        // El servidor tiene que contestar 354 antes de recibir el mensaje (06-10-2026). Antes se
        // escribía el correo igualmente: si DATA se rechazaba, el cuerpo se leía como comandos.
        const dataCmdResp = await sendTls("DATA");
        if (!dataCmdResp.trim().startsWith("354")) {
          try { await sendTls("QUIT"); } catch {}
          try { conn.close(); } catch {}
          return { ok: false, error: `DATA rejected: ${dataCmdResp.trim()}`, errorClass: recipientStageClass(dataCmdResp) };
        }
        let dataResp: string;
        try {
          dataResp = await writeRawTls(fullMessage);
        } catch (e: any) {
          try { conn.close(); } catch {}
          // The full message (incl. terminating "\r\n.\r\n") was already written; only
          // the ACK read failed/timed out. The server may have queued it → treat as
          // POSSIBLY SENT (at-most-once): advance the step, never retry, so the
          // prospect is not emailed twice.
          return { ok: false, error: `Send unconfirmed post-DATA: ${e?.message || e}`, errorClass: "sent_unconfirmed" };
        }
        const dLinesTls = dataResp.trim().split(/\r?\n/);
        const sent = /^250[ -]/.test((dLinesTls[dLinesTls.length - 1] || "").trim());
        try { await sendTls("QUIT"); } catch {}
        try { conn.close(); } catch {}
        return sent
          ? { ok: true, messageId: msgId }
          : { ok: false, error: `Send failed: ${dataResp.trim()}`, errorClass: recipientStageClass(dataResp) };
    }

    const ehloResp = await send(`EHLO ${ehloHost}`);
    if (!ehloResp.trim().startsWith("250")) {
      try { await send("QUIT"); } catch {}
      try { conn.close(); } catch {}
      // EHLO refused (throttle / server busy). Bail before AUTH so the session
      // can't desync into a later "503 bad sequence".
      return { ok: false, error: `EHLO rejected: ${ehloResp.trim()}`, errorClass: senderStageClass(ehloResp) };
    }
    const authLoginResp = await send("AUTH LOGIN");
    if (!authLoginResp.startsWith("334")) {
      try { conn.close(); } catch {}
      return { ok: false, error: `Auth LOGIN failed: ${authLoginResp.trim()}`, errorClass: classifySmtpError(authLoginResp) };
    }
    const authUserResp = await send(toBase64Utf8(username));
    if (!authUserResp.startsWith("334")) {
      try { conn.close(); } catch {}
      return { ok: false, error: `Auth username failed: ${authUserResp.trim()}`, errorClass: classifySmtpError(authUserResp) };
    }
    const authResp = await send(toBase64Utf8(password));
    if (!authResp.startsWith("235")) {
      try { conn.close(); } catch {}
      return { ok: false, error: `Auth failed: ${authResp.trim()}`, errorClass: classifySmtpError(authResp) };
    }

    const mailResp = await send(`MAIL FROM:<${from}>`);
    if (!mailResp.startsWith("250")) {
      try { await send("QUIT"); } catch {}
      try { conn.close(); } catch {}
      // MAIL FROM refused / session out of sync — bail before RCPT (see STARTTLS path).
      return { ok: false, error: `Sender rejected: ${mailResp.trim()}`, errorClass: senderStageClass(mailResp) };
    }
    const rcptResp = await send(`RCPT TO:<${to}>`);
    if (!rcptResp.startsWith("250")) {
      try { await send("QUIT"); } catch {}
      try { conn.close(); } catch {}
      // Igual que en STARTTLS (06-10-2026): con classifySmtpError un "550 blocked using Spamhaus"
      // o "554 rejected as spam" en :465 (2.376 de 2.416 buzones) contaba como rebote del lead y
      // se suprimía una dirección buena. recipientStageClass lo deja en 'rate' (culpa de la IP).
      return { ok: false, error: `Recipient rejected: ${rcptResp.trim()}`, errorClass: recipientStageClass(rcptResp) };
    }

    const dataCmdResp = await send("DATA");
    if (!dataCmdResp.trim().startsWith("354")) {
      try { await send("QUIT"); } catch {}
      try { conn.close(); } catch {}
      return { ok: false, error: `DATA rejected: ${dataCmdResp.trim()}`, errorClass: recipientStageClass(dataCmdResp) };
    }
    let dataResp: string;
    try {
      dataResp = await writeRaw(fullMessage);
    } catch (e: any) {
      try { conn.close(); } catch {}
      // Body already fully written; ACK read failed/timed out → POSSIBLY SENT
      // (at-most-once): advance the step, never retry (avoids a duplicate email).
      return { ok: false, error: `Send unconfirmed post-DATA: ${e?.message || e}`, errorClass: "sent_unconfirmed" };
    }
    const dLines = dataResp.trim().split(/\r?\n/);
    const sent = /^250[ -]/.test((dLines[dLines.length - 1] || "").trim());
    try { await send("QUIT"); } catch {}
    try { conn.close(); } catch {}
    return sent
      ? { ok: true, messageId: msgId }
      : { ok: false, error: `Send failed: ${dataResp.trim()}`, errorClass: recipientStageClass(dataResp) };
  } catch (e) {
    const msg = e?.message || String(e);
    return { ok: false, error: `SMTP error: ${msg}`, errorClass: classifySmtpError(msg) };
  }
}

// ─── Main handler ───

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  // Sólo el cron (secreto compartido) o el servidor: con la clave pública anon cualquiera podía
  // disparar pasadas del motor en bucle (22-09-2026).
  const reqBody = await req.json().catch(() => ({}));
  if (!cronOrServiceAuthorised(req, reqBody)) return unauthorized(corsHeaders);

  try {
    const adminClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );

    // ─── Global lock: only ONE queue run at a time ───
    // Stops overlapping cron ticks from double-sending follow-ups or overshooting
    // limits when a run takes longer than the cron interval (heavy multi-campaign load).
    // FAIL-CLOSED: never run without confirming we hold the lock. Two concurrent runs
    // would double-send follow-ups (which have no per-lead claim, unlike step 0). If
    // the lock RPC errors we skip this tick — the next cron tick (2 min) retries; a
    // 2-minute delay is far cheaper than a duplicate email to a prospect.
    // CARRIL (11-12-2026, ver _shared/engine-lanes.ts): el cron principal no manda "lane" → carril
    // «main», el de siempre. Un carril dedicado tiene su propio candado y su propio cron.
    const LANE = laneFromBody(reqBody);
    const LOCK_NAME = lockNameFor(LANE);
    // Con latido (23-12-2026, ver _shared/engine-lock.ts): dura 75 s y la pasada lo renueva mientras vive.
    // Si la plataforma la mata a mitad (tope de CPU), caduca solo y el motor sigue en un minuto o dos; con
    // el TTL fijo de 240 s de antes, cada corte dejaba a TODOS sin enviar entre 4 y 6 minutos.
    let candado = await acquireEngineLock(adminClient, LOCK_NAME);
    // Un carril propio espera unos segundos a que acabe su pasada anterior (30-12-2026); el principal, no.
    for (let i = laneLockRetries(LANE); !candado.lock && !candado.error && i > 0; i--) {
      await new Promise((r) => setTimeout(r, LANE_LOCK_RETRY_MS));
      candado = await acquireEngineLock(adminClient, LOCK_NAME);
    }
    const { lock, error: lockErr } = candado;
    if (!lock) {
      return new Response(JSON.stringify({ success: true, skipped: lockErr ? "lock_error" : "already_running" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    try {
    // Carriles y techo global. Si las tablas no existen aún, el motor sigue como siempre.
    let laneRows: LaneRow[] = [];
    let globalCeiling = 0; // 0 = sin reserva en la base (tablas no disponibles)
    try {
      const { data: lanes, error: lanesErr } = await adminClient.from("engine_lanes").select("*");
      if (!lanesErr) {
        laneRows = (lanes || []) as LaneRow[];
        const { data: cfg } = await adminClient.from("engine_config").select("value").eq("key", "global_rate").maybeSingle();
        globalCeiling = globalPerMin((cfg as { value?: { per_min?: number } } | null)?.value);
      } else if (LANE !== MAIN_LANE) {
        console.warn(`carril ${LANE}: engine_lanes no disponible (${lanesErr.message}); la pasada no hace nada`);
      }
    } catch (e) { console.warn("carriles no disponibles:", (e as Error).message); }
    const laneScope = resolveLaneScope(LANE, laneRows);
    if (laneScope.kind === "unknown" || (laneScope.kind === "lane" && laneScope.includeUsers.length === 0)) {
      return new Response(JSON.stringify({ success: true, lane: LANE, skipped: laneScope.kind === "unknown" ? "lane_unknown" : "lane_empty" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const laneRow = laneScope.kind === "lane" ? laneScope.row : null;
    // FAIRNESS: order active campaigns by least-recently-served first. Without an
    // ORDER BY they came back in arbitrary heap order, so the same campaign(s)
    // always went first and ate the whole per-run send budget — starving other
    // users' campaigns ("una campaña de otro usuario tira más"). Serving the
    // campaign with the oldest last_campaign_send_at first rotates fairly across
    // every campaign and every user, tick after tick.
    let campaignsQuery = adminClient
      .from("campaigns")
      .select("*")
      .eq("status", "active");
    // El principal deja fuera a los usuarios con carril propio; un carril sólo coge los suyos.
    if (laneScope.kind === "main" && laneScope.excludeUsers.length) campaignsQuery = campaignsQuery.not("user_id", "in", notInList(laneScope.excludeUsers));
    if (laneScope.kind === "lane") campaignsQuery = campaignsQuery.in("user_id", laneScope.includeUsers);
    const { data: campaigns, error: campError } = await campaignsQuery
      .order("last_campaign_send_at", { ascending: true, nullsFirst: true });

    if (campError || !campaigns) {
      return new Response(JSON.stringify({ error: campError?.message || "No campaigns" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    let totalSent = 0;
    let totalSkipped = 0;
    let newSentTotal = 0;
    let followupsSentTotal = 0;

    // Hard cap on real SMTP sends attempted in a SINGLE invocation, across every
    // campaign. Each send is a full synchronous network round-trip (connect + TLS +
    // AUTH + MAIL FROM + RCPT TO + DATA), realistically 1-5s even when everything
    // goes right. With many eligible accounts (e.g. right after activating a brand
    // new campaign, when every account has no last_send_at yet and all are eligible
    // at once), trying them all in one run reliably blows past the edge runtime's
    // execution budget (WORKER_RESOURCE_LIMIT) — killing the invocation mid-flight,
    // wasting the in-flight send, and leaving the job lock stuck until its TTL
    // expires. Capping keeps every run comfortably fast; the cron fires every 1-2
    // min, so throughput is unaffected — the same volume just spreads over more,
    // safer ticks instead of a single risky one.
    // RAISED 12 → 24: at 12 the WHOLE platform maxed out at ~360 sends/hour (12 × 30
    // ticks), a shared pool split across every tenant — so busy accounts sat far below
    // their own daily caps ("pocos envíos"). Per-account limits (1/tick, 30/day, 6–9min
    // cooldown) are UNCHANGED, so no mailbox sends faster — this just lets MORE distinct
    // mailboxes send per tick. The 90s deadline still bounds each run.
    //
    // SEND_CONCURRENCY (env, default 1) — how many SMTP handoffs overlap per batch.
    // At 1 the engine is byte-identical to the sequential version. Above 1, each tick
    // finishes its sends far faster, so we scale the per-tick budget with it to turn
    // that saved time into MORE emails/hour (otherwise a faster tick would still stop
    // at 24 and the 1-min cron would cap throughput). The 90s wall-clock deadline
    // below is the real safety net and still bounds every run regardless of these caps.
    const SEND_CONCURRENCY = Math.max(1, Math.min(8, Number(laneRow?.concurrency) || Number(Deno.env.get("SEND_CONCURRENCY")) || 1));
    // Ritmo de esta pasada: el principal, 45 como siempre; un carril, el que le toca hoy por su rampa.
    const RITMO_MINUTO = laneRow ? laneRateNow(laneRow) : MAIN_LANE_RATE;
    const laneLimits = laneTickLimits(LANE, RITMO_MINUTO, SEND_CONCURRENCY);
    const MAX_SENDS_PER_INVOCATION = laneLimits.maxSendsPerInvocation;
    // MAX_CONCURRENT_PER_HOST (env SMTP_HOST_CONCURRENCY, default 2) — hard ceiling on
    // how many SMTP handoffs to the SAME server (e.g. smtp.ionos.es) may overlap at
    // once. ~All accounts here live on ONE IONOS host, so THIS is the real IONOS-load
    // knob: parallelism only helps when it can spread across DIFFERENT servers, and
    // this keeps any single server from seeing a connection burst (the "503 bad
    // sequence" storm was IONOS-side under load). Clamped to [1, SEND_CONCURRENCY].
    // DEFAULT 1 = IONOS sees the EXACT one-at-a-time pattern it always had (zero added
    // load, provably safe). Raise via the SMTP_HOST_CONCURRENCY secret to allow a
    // gentle N concurrent per server once we've watched it behave.
    let MAX_CONCURRENT_PER_HOST = Math.max(1, Math.min(SEND_CONCURRENCY, Number(Deno.env.get("SMTP_HOST_CONCURRENCY")) || 1));
    // FRENO AUTOMÁTICO (22-09-2026): si en los últimos 10 min el SERVIDOR SMTP ha empezado a pedir
    // calma (503 bad sequence / 421 / throttle / too many), esta pasada vuelve a UNA conexión por
    // servidor —el patrón de siempre— hasta que se le pase. Así subir la concurrencia nunca puede
    // desencadenar una tormenta de IONOS. Los rechazos del DESTINATARIO (550, "Recipient rejected:
    // 451 local error") no cuentan: son del lead, no de IONOS.
    // (11-12-2026) La comprobación corre SIEMPRE que haya carriles o concurrencia por servidor: además
    // de bajar a una conexión, un aviso del servidor reinicia la rampa de todos los carriles
    // (engine_rate_incident). En el principal sin carriles ni concurrencia, como antes: nada.
    if (MAX_CONCURRENT_PER_HOST > 1 || laneRows.length > 0) {
      try {
        const { data: recentFails } = await adminClient
          .from("sent_emails")
          .select("error_message")
          .eq("status", "failed")
          .gte("created_at", new Date(Date.now() - 10 * 60_000).toISOString())
          .limit(200);
        const throttled = (recentFails || []).filter((r: any) => {
          const e = String(r.error_message || "");
          if (/^Recipient rejected:\s*(45\d|55\d)/i.test(e) && !/throttl|rate limit|too many|421/i.test(e)) return false;
          return /\b503\b|bad sequence|\b421\b|throttl|rate limit|too many (connections|messages|recipients)|try again later/i.test(e);
        }).length;
        if (throttled >= 5) {
          console.warn(`SMTP throttling detectado (${throttled} en 10 min): esta pasada usa 1 conexión por servidor.`);
          MAX_CONCURRENT_PER_HOST = 1;
          if (laneRows.length > 0 && laneRows.some((r) => r.enabled !== false && shouldRecordIncident(r.last_incident_at))) {
            await adminClient.rpc("engine_rate_incident", { p_reason: `${throttled} avisos del servidor (421/503/throttle) en 10 min` });
          }
        }
      } catch { /* si la comprobación falla, se sigue con el valor configurado */ }
    }
    // WALL-CLOCK DEADLINE — the real safety net. The attempt cap alone can't bound
    // a tick's duration (each attempt costs 2–15s, plus per-lead DB round-trips),
    // and an overrunning tick makes the NEXT cron fire hit the job lock and skip —
    // silently halving throughput for every tenant. Past the deadline we exit
    // cleanly; the next tick (≤2 min) continues where the rotation left off.
    // 90 s → 55 s (2026-09-21). El cron es de 1 minuto: una pasada de 85 s hacía que la
    // siguiente chocara con el candado y se saltara, así que a plena carga el motor trabajaba
    // 85 s de cada 120 (medido: 70 envíos en 81 s y luego un minuto en blanco). Cortando a 55 s
    // hay pasada TODOS los minutos: más correos por hora con el mismo ritmo por buzón. Las
    // pasadas normales (media 30 s, p90 39 s) ni se enteran.
    const TICK_DEADLINE_MS = 55_000;
    const tickStartMs = Date.now();
    // Sin candado seguro no se empieza ningún envío más: otra pasada podría estar ya enviando.
    const tickExpired = () => lock.lost() || (Date.now() - tickStartMs) > TICK_DEADLINE_MS;
    // FAIRNESS: hard cap per campaign per tick, so one behind-pace campaign (just
    // activated / window just opened) can't take the whole invocation budget and
    // make every other tenant wait N ticks. 12/tick ÷ 4 = at least 3 campaigns
    // interleave in every full tick.
    // DELIBERATELY NOT scaled by SEND_CONCURRENCY: a single campaign must keep the
    // EXACT same per-tick cadence as before (same slow-ramp / pacing / anti-spam
    // timing). The extra capacity from parallelism comes purely from serving MORE
    // campaigns per tick (bigger MAX_SENDS_PER_INVOCATION total), never from any one
    // campaign — or any one mailbox — sending faster.
    // 2026-09-21: el tope ya NO es un 4 fijo. Con 4, una campaña no pasaba de ~2.160/día
    // tuviera 40 buzones o 400 (una de 100k leads habría tardado meses). Ahora se calcula por
    // campaña con perTickCampaignCap(capacidad diaria, ventana): 4 como suelo —todas las
    // campañas de hoy siguen en 4— y hasta 24 (un tercio de la pasada) para las grandes. Lo de
    // arriba sigue siendo verdad: ningún BUZÓN envía más rápido (1 por pasada, 6–9 min, 30/día);
    // sólo pueden coincidir más buzones distintos de la misma campaña en un mismo minuto.
    // (MAX_SEND_ATTEMPTS_PER_STEP vive arriba, junto a countsAgainstRecipient / leadRetryPlan.)
    // ¿Existe ya campaign_leads.next_attempt_at? (migración 20261006140000). Si aún no se ha
    // aplicado, el motor funciona como antes: sin filtro ni esperas, nada se rompe (06-10-2026).
    let hasNextAttemptCol = false;
    {
      const { error: naErr } = await adminClient.from("campaign_leads").select("next_attempt_at").limit(1);
      hasNextAttemptCol = !naErr;
      if (naErr) console.warn(`campaign_leads.next_attempt_at no disponible (${naErr.message}): reintentos sin espera`);
    }
    // Filtro de la consulta de leads: fuera los que esperan su reintento.
    const notWaiting = (q: any) => hasNextAttemptCol
      ? q.or(`next_attempt_at.is.null,next_attempt_at.lte."${new Date().toISOString()}"`)
      : q;
    // Counts every real SMTP attempt (success AND failure/timeout). Capping on
    // this — not just successful sends — is what actually bounds worst-case
    // wall-clock: a string of failing/hung accounts would never trip a
    // successes-only counter, but each attempt still costs up to ~15s.
    let sendAttemptsThisRun = 0;
    let recentCheckWarned = false; // aviso único si falta user_emailed_recently
    // Dominio → ¿recibe correo? (DNS una vez por dominio y pasada; null = no se sabe).
    const mailDomainCache: Record<string, boolean | null> = {};

    // ═══ Cross-campaign account coordination (shared across ALL campaigns in
    // this invocation) ═══
    // These maps are declared ONCE here, not per campaign, so the SAME mailbox
    // used by two different campaigns is coordinated: it can't send twice in the
    // same tick, and its 6–9 min cooldown / daily cap are honoured no matter which
    // campaign it belongs to. (The account row's last_send_at + sent_today are the
    // cross-TICK source of truth; these maps cover the same-tick case.)
    const accountSendsThisTick: Record<string, number> = {};
    const accountCooldownMs: Record<string, number> = {};
    // Accounts that hit a rate/auth error THIS run — skipped for the rest of the
    // tick across ALL campaigns. Before this was per-campaign (splice from the
    // local array), so a second campaign sharing the mailbox re-attempted it in
    // the same tick and burned another global slot on a guaranteed throttle.
    const rateLimitedThisRun = new Set<string>();
    // Consecutive non-success failures per account THIS run. A throttled/desynced
    // mailbox (e.g. IONOS in a "503 bad sequence" storm) must not be retried
    // forever — after a few misses in a row we back it off for the rest of the run
    // so one bad server can't burn the whole tick achieving zero sends. Reset to 0
    // on every success. This is a class-agnostic safety net on top of the per-error
    // reactions below (it also catches 'unknown'/'soft' storms those don't).
    let leadHasReplyMissing = false; // lead_has_reply aún no aplicada → consulta de siempre
    const accountFailStreak: Record<string, number> = {};
    const MAX_ACCOUNT_FAIL_STREAK = 3;

    // FRENO ANTE UN BLOQUEO DE LOGIN DE IONOS (19-10-2026, ver _shared/auth-storm.ts): mientras dure
    // la pausa no se intenta ningún buzón de IONOS (cada intento fallido alarga su bloqueo) y nadie se
    // marca como caído. Si la tabla no existe o falla la lectura, se envía como siempre.
    let ionosPauseUntil: string | null = null;
    try {
      const { data: flag } = await adminClient.from("engine_flags").select("until").eq("key", STORM_FLAG_KEY).maybeSingle();
      ionosPauseUntil = (flag as { until?: string | null } | null)?.until ?? null;
      // Un carril propio tiene además su pausa: un bloqueo que sólo se ve en él no para a los demás clientes.
      if (LANE !== MAIN_LANE && !pauseActive(ionosPauseUntil)) {
        const { data: mia } = await adminClient.from("engine_flags").select("until").eq("key", laneStormKey(LANE)).maybeSingle();
        ionosPauseUntil = (mia as { until?: string | null } | null)?.until ?? ionosPauseUntil;
      }
    } catch { /* sin freno: como antes */ }
    const ionosPaused = () => pauseActive(ionosPauseUntil);
    if (ionosPaused()) console.warn(`[freno IONOS] pausa activa hasta ${ionosPauseUntil}: no se usan buzones de IONOS en esta pasada`);
    const MIN_GAP_BETWEEN_SENDS_MS = 1500; // pause when the same sending DOMAIN repeats back-to-back
    let lastSendDomain = ""; // sender domain of the previous send in this tick
    // RITMO DE ENVÍO POR RELOJ (22-10-2026). Antes cada envío esperaba 0,25–0,6 s fijos: ~19 de los
    // 55 s de la pasada eran pausas, y cuando el motor iba lento (revisando leads) esas pausas se
    // comían el tiempo de enviar → por la tarde la plataforma bajaba a un tercio. Ahora los envíos
    // se reparten por el minuto con un techo: como mucho RITMO_MINUTO por pasada (49 con la
    // ráfaga), lo mismo que ya se envía a las 9:00 y por debajo del máximo visto sin un solo 535
    // de IONOS (53/min). Si el motor va lento no espera; si va rápido, se frena hasta el ritmo.
    // (11-12-2026) RITMO_MINUTO se fija arriba, junto a la concurrencia: 45 en el principal; en un
    // carril, su ritmo de hoy. Y antes de cada ráfaga se RESERVA el hueco en el techo global por
    // minuto (engine_rate_claim, suma de todos los carriles): si el minuto está lleno se espera al
    // siguiente y la pasada no empieza más envíos (stop "techo_global"). Sin tablas: como antes.
    const ritmoPorMs = RITMO_MINUTO / TICK_DEADLINE_MS;
    let enviosConRitmo = 0;
    let techoAlcanzado = false;
    let esperaTechoMs = 0;
    // El principal se APUNTA en el techo pero nunca espera por él (sus clientes van igual que
    // siempre); el que cede es el carril dedicado: si el minuto está lleno espera al siguiente,
    // suelta la ráfaga ya preparada y la pasada termina (la siguiente sigue donde se quedó).
    const reservarTecho = async (n: number) => {
      if (!globalCeiling) return;
      const techoParaMi = LANE === MAIN_LANE ? 0 : globalCeiling;
      const { data: total, error } = await adminClient.rpc("engine_rate_claim", { p_lane: LANE, p_n: n, p_ceiling: techoParaMi });
      if (error) { console.warn("engine_rate_claim:", error.message); return; } // sin reserva: como antes
      if (Number(total) >= 0) return;
      techoAlcanzado = true;
      const ms = msToNextMinute();
      console.warn(`[techo global] ${globalCeiling}/min lleno: el carril ${LANE} espera ${Math.ceil(ms / 1000)} s y cierra la pasada`);
      esperaTechoMs += ms;
      await new Promise((r) => setTimeout(r, ms));
      await adminClient.rpc("engine_rate_claim", { p_lane: LANE, p_n: n, p_ceiling: 0 });
    };
    const esperarRitmo = async (n: number) => {
      const permitidos = SEND_CONCURRENCY + (Date.now() - tickStartMs) * ritmoPorMs;
      const falta = enviosConRitmo + n - permitidos;
      if (falta > 0) await new Promise((r) => setTimeout(r, Math.min(6000, Math.ceil(falta / ritmoPorMs))));
      enviosConRitmo += n;
      await reservarTecho(n);
    };

    // ═══ PARALLEL SEND (Smartlead-style) — controlled by SEND_CONCURRENCY ═══
    // Default 1 ⇒ BYTE-IDENTICAL to the old one-at-a-time path (zero-risk deploy,
    // instant revert by setting the SEND_CONCURRENCY secret back to 1).
    // When >1, ONLY the network handoff (sendSmtpEmail) runs concurrently, and only
    // across DISTINCT mailboxes: each account is reserved in accountSendsThisTick
    // BEFORE dispatch, so no mailbox is ever used twice in a tick (MAX_PER_ACCOUNT_
    // PER_TICK=1 still holds). Every state-mutating side-effect (counters, cooldown,
    // circuit breaker, DB writes, accounts.splice) runs STRICTLY SEQUENTIALLY after
    // the batch resolves → no races. A per-recipient guard (batchEmails) guarantees
    // two sends to the SAME address can never sit in one batch, so the dedup query
    // still catches duplicate leads exactly like the sequential path.
    // (SEND_CONCURRENCY itself is defined up top, next to MAX_SENDS_PER_INVOCATION.)
    type SmtpResult = { ok: boolean; error?: string; messageId?: string; errorClass?: string };
    type SendTask = { email: string; send: () => Promise<SmtpResult>; record: (r: SmtpResult) => Promise<void> };
    let sendBatch: SendTask[] = [];
    const batchEmails = new Set<string>();
    // In-flight tallies for the per-lead caps whose real counters only bump inside
    // record() (which runs at flush). Counting queued-but-not-yet-recorded sends here
    // keeps those caps exact under parallelism too — they'd otherwise overshoot by up
    // to SEND_CONCURRENCY-1. Reset on every flush. At SEND_CONCURRENCY=1 they stay
    // empty/0 (nothing is ever pushed), so the gates below are unchanged.
    let batchDomainCounts: Record<string, number> = {};
    // ═══ Ritmo por EMPRESA (25-09-2026) ═══ clave "cliente|dominio" → cuántos hoy y el último.
    // Suma TODAS las campañas del mismo cliente: airbus.com recibió 107 correos en un día desde
    // 6 campañas. Se carga una vez por cliente y pasada, y se apunta al ENCOLAR cada envío.
    const cupoEmpresa = Math.max(1, Number(Deno.env.get("COMPANY_DAILY_CAP")) || CUPO_EMPRESA_DIA);
    const huecoEmpresaMin = Math.max(0, Number(Deno.env.get("COMPANY_MIN_GAP_MIN") ?? HUECO_EMPRESA_MIN));
    const ritmoEmpresa = new Map<string, EstadoEmpresa>();
    const ritmoCargado = new Set<string>();   // "cliente|día" ya leído de la base
    let batchNewLeads = 0;
    let batchFollowups = 0;
    // Sending domains already represented in the current batch. Two mailboxes on the
    // SAME sending domain must never fire concurrently (that would be a burst on one
    // domain/IP → spam risk). We flush before queueing a repeat, so same-domain sends
    // keep their original inter-send spacing; only DISTINCT domains ever overlap. This
    // is what preserves the exact anti-spam timing while still absorbing more clients.
    const batchSendDomains = new Set<string>();
    // How many sends to each SMTP server are already in the current batch. Capped at
    // MAX_CONCURRENT_PER_HOST so no single server (≈all of IONOS here) gets a burst of
    // simultaneous connections. This is the guard that keeps IONOS healthy.
    let batchHostCounts: Record<string, number> = {};
    const resetBatchTallies = () => { batchEmails.clear(); batchDomainCounts = {}; batchNewLeads = 0; batchFollowups = 0; batchSendDomains.clear(); batchHostCounts = {}; };
    // MEDICIÓN (21-10-2026): en qué se va el tiempo de cada pasada. Sólo cuenta; no cambia nada.
    const tickStats = { batches: 0, smtpMs: 0, recordMs: 0, campaignMs: {} as Record<string, number>, stop: "fin", fases: {} as Record<string, number> };
    // Tiempo por tramo de cada campaña (22-10-2026): dónde se va la pasada. Sólo mide.
    let tFase = 0;
    const fase = (nombre: string) => { const t = Date.now(); if (tFase) tickStats.fases[nombre] = (tickStats.fases[nombre] || 0) + (t - tFase); tFase = t; };
    // Motivos de descarte por campaña y punto del código (21-10-2026): "Campaña|línea" → veces.
    const skipStats: Record<string, number> = {};
    let skipCampaign = "";
    const noteSkip = (line: number) => { const k = `${skipCampaign}|${line}`; skipStats[k] = (skipStats[k] || 0) + 1; };
    // Reparto calculado por campaña (22-10-2026): con qué números decide el motor. Sólo cuenta.
    const mixStats: Record<string, unknown> = {};
    const flushSendBatch = async () => {
      if (sendBatch.length === 0) { resetBatchTallies(); return; }
      const batch = sendBatch;
      sendBatch = [];
      resetBatchTallies();
      await esperarRitmo(batch.length);
      // Fire the SMTP handoffs concurrently — pure network, touches no shared state.
      const tSmtp = Date.now();
      const results = await Promise.all(batch.map(t =>
        t.send().catch((e): SmtpResult => ({ ok: false, error: String((e as Error)?.message || e), errorClass: 'unknown' }))
      ));
      tickStats.batches++; tickStats.smtpMs += Date.now() - tSmtp;
      const tRec = Date.now();
      // Apply side-effects one at a time → identical semantics to sequential sending.
      // Each record() is isolated so one failed bookkeeping write can't drop the
      // rest of the batch (the SMTP handoff already happened for all of them).
      for (let i = 0; i < batch.length; i++) {
        try {
          await batch[i].record(results[i]);
        } catch (recErr) {
          console.error(`record() failed for ${batch[i].email}:`, (recErr as Error)?.message || recErr);
        }
      }
      tickStats.recordMs += Date.now() - tRec;
    };

    // Blocklist ya cargada en esta pasada, por usuario (ver más abajo).
    const blocklistByUser = new Map<string, { emails: Set<string>; domains: Set<string> }>();

    for (const campaign of campaigns) {
      if (sendAttemptsThisRun >= MAX_SENDS_PER_INVOCATION || tickExpired() || techoAlcanzado) {
        tickStats.stop = techoAlcanzado ? "techo_global" : sendAttemptsThisRun >= MAX_SENDS_PER_INVOCATION ? "tope_pasada" : lock.lost() ? "candado" : "tiempo";
        break;
      }
      const tCampaign = Date.now();
      tFase = tCampaign; tickStats.fases.visitas = (tickStats.fases.visitas || 0) + 1;
      skipCampaign = String((campaign as any)?.name || "?").slice(0, 40);
      // ISOLATION: any unexpected throw while processing ONE campaign must never
      // abort the tick for every other tenant (it would re-throw every 2 min and
      // zero out the whole platform's sending). Log, skip, keep serving the rest.
      try {
      const now = new Date();
      const tz = campaign.timezone || "UTC";

      // Check send_days
      const sendDays: string[] = (campaign as any).send_days || ["mon", "tue", "wed", "thu", "fri"];
      const currentDay = getDayAbbr(now, tz);
      if (!sendDays.includes(currentDay)) continue;

      // Check sending window
      let currentHour: number;
      let currentMinute: number;
      try {
        const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, hour: "numeric", minute: "numeric", hourCycle: "h23" }).formatToParts(now);
        currentHour = parseInt(parts.find(p => p.type === "hour")?.value || "0");
        currentMinute = parseInt(parts.find(p => p.type === "minute")?.value || "0");
      } catch {
        currentHour = now.getUTCHours();
        currentMinute = now.getUTCMinutes();
      }

      let startHour = campaign.send_start_hour ?? 9;
      let endHour = campaign.send_end_hour ?? 18;
      // Defense against an invalid window (start>=end). The gate below would ALWAYS
      // be true → the campaign stays "active" but silently never sends, and the owner
      // (who "no revisa nada") never sees it. Fall back to the default 9–18 window.
      if (!(startHour < endHour)) {
        console.warn(`Campaign "${campaign.name}" has invalid window ${startHour}-${endHour}; using default 9-18`);
        startHour = 9; endHour = 18;
      }
      if (currentHour < startHour || currentHour >= endHour) continue;

      // Minutes left until the window closes today — used to pace sends evenly
      // across the whole window instead of bursting near the start.
      const remainingWindowMinutes = Math.max(1, endHour * 60 - (currentHour * 60 + currentMinute));

      const stopOnReply = (campaign as any).stop_on_reply ?? true;

      // Get campaign accounts
      // Paginado: un select sin rango se corta en 1.000 filas sin avisar.
      const campaignAccounts: any[] = [];
      for (let off = 0; ; off += 1000) {
        const { data: caPage } = await adminClient
          .from("campaign_accounts")
          .select("account_id")
          .eq("campaign_id", campaign.id)
          .order("account_id")
          .range(off, off + 999);
        campaignAccounts.push(...(caPage || []));
        if (!caPage || caPage.length < 1000) break;
      }

      const directAccountIds = campaignAccounts.map(ca => ca.account_id);

      const accountTags: string[] = (campaign as any).account_tags || [];
      let tagAccountIds: string[] = [];
      if (accountTags.length > 0) {
        for (let off = 0; ; off += 1000) {
          const { data: tagPage } = await adminClient
            .from("email_accounts")
            .select("id")
            .eq("user_id", campaign.user_id)
            .eq("status", "connected")
            .overlaps("tags", accountTags)
            .order("id")
            .range(off, off + 999);
          tagAccountIds.push(...(tagPage || []).map(a => a.id));
          if (!tagPage || tagPage.length < 1000) break;
        }
      }

      const allAccountIds = [...new Set([...directAccountIds, ...tagAccountIds])];
      if (!allAccountIds.length) continue;

      // TROCEADO: con ~900 ids en un solo `.in()` la URL pasa del límite de la API (medido:
      // 600 → 200, 900 → HTTP 400), `accounts` llegaba vacío y la campaña NO ENVIABA NADA sin
      // dar error. De 200 en 200 y se reordena como antes (menos enviados hoy, primero). Una
      // campaña normal (<200 buzones) sigue siendo una sola petición, idéntica a la de siempre.
      let accounts: any[] = [];
      let accountsFetchFailed = false;
      for (const idChunk of chunkIds(allAccountIds)) {
        const { data: accPage, error: accErr } = await adminClient
          .from("email_accounts")
          .select("*")
          .in("id", idChunk)
          .eq("status", "connected")
          .order("sent_today", { ascending: true });
        if (accErr) { accountsFetchFailed = true; console.error(`Campaign "${campaign.name}": accounts fetch failed:`, accErr.message); break; }
        accounts.push(...(accPage || []));
      }
      // Con media lista no se envía: el reparto entre buzones saldría torcido. La pasada siguiente reintenta.
      if (accountsFetchFailed) continue;
      // Pausa por bloqueo de login de IONOS: fuera sus buzones (los demás proveedores siguen).
      if (ionosPaused()) accounts = accounts.filter((a: any) => !isIonosHost(a.smtp_host));
      // Pausa automática por fallos del servidor (02-11-2026): el buzón vuelve solo cuando se cumple.
      accounts = accounts.filter((a: any) => !inBackoff(a));
      // «Activa» apagado en Cuentas de correo (18-12-2026): el buzón no envía campañas (sí recibe y calienta).
      accounts = accounts.filter((a: any) => !a.sending_paused_at);
      accounts = sortBySentToday(accounts);

      if (!accounts?.length) continue;

      const { data: steps } = await adminClient
        .from("campaign_steps")
        .select("*")
        .eq("campaign_id", campaign.id)
        .order("step_order", { ascending: true });

      if (!steps?.length) continue;

      // VERSIONES POR CUENTA (28-12-2026): «Carla solo la A, Carol solo la B». Si algún correo reparte
      // sus versiones, las cuentas que no tienen ninguna en el primer correo no cuentan para esta
      // campaña (ni cupo, ni rotación). Sin reparto no cambia nada.
      const reparto = steps.some((s: any) => hayReparto(s));
      const cuentasCampana = accounts;
      if (reparto) {
        accounts = accounts.filter((a: any) => versionesDeCuenta(steps[0], a).length > 0);
        if (!accounts.length) { console.warn(`Campaign "${campaign.name}": ninguna cuenta disponible tiene versión asignada; no envía`); continue; }
      }
      // Cuentas que ya no tienen versión en ningún seguimiento: sus leads esperan sin ocupar la ventana.
      const sinSeguimiento: string[] = reparto && steps.length > 1
        ? cuentasCampana.filter((a: any) => steps.slice(1).every((s: any) => versionesDeCuenta(s, a).length === 0)).map((a: any) => a.id)
        : [];
      // CORREOS VACÍOS (30-12-2026, _shared/blank-step.ts): un paso sin texto no se envía nunca. Sus leads
      // esperan —sin ocupar la ventana de lectura— hasta que se escriba o se borre.
      const pasosVacios = blankStepIndexes(steps);
      if (pasosVacios.length) console.warn(`Campaign "${campaign.name}": correo(s) ${pasosVacios.map((i) => i + 1).join(", ")} sin texto; no se envían hasta que se escriban`);
      const conSeguimiento = (q0: any) => {
        const q = sinSeguimiento.length ? q0.or(`assigned_account_id.is.null,assigned_account_id.not.in.(${sinSeguimiento.slice(0, 180).join(",")})`) : q0;
        return pasosVacios.length ? q.not("current_step", "in", `(${pasosVacios.join(",")})`) : q;
      };

      fase("a_ventana");
      // ═══ SELF-HEALING DAILY RESET ═══
      // The external 00:05 cron zeroes sent_today, but if that cron isn't running the
      // engine would carry YESTERDAY's count → the slow-ramp appears "stuck" (it only
      // sends the +increment delta instead of a full fresh batch each day). Guard here:
      // if an account's last send was on a PREVIOUS day (campaign tz), zero it NOW.
      // Idempotent — once it sends today, last_send_at becomes today and it won't reset.
      const todayStr = new Date().toLocaleDateString("en-CA", { timeZone: tz });
      const staleAccountIds: string[] = [];
      for (const acc of accounts) {
        if ((acc.sent_today || 0) <= 0) continue;
        const lastStr = acc.last_send_at ? new Date(acc.last_send_at).toLocaleDateString("en-CA", { timeZone: tz }) : null;
        if (lastStr !== todayStr) { acc.sent_today = 0; staleAccountIds.push(acc.id); }
      }
      if (staleAccountIds.length) {
        for (const staleChunk of chunkIds(staleAccountIds)) {
          await adminClient.from("email_accounts").update({ sent_today: 0 }).in("id", staleChunk);
        }
        console.log(`Daily self-reset: zeroed sent_today for ${staleAccountIds.length} account(s) (new day, cron backup).`);
      }

      // Warm-up ramp advances ONLY on days the account ACTUALLY sent — never on calendar
      // days when the account had no active campaign / didn't send. So an idle mailbox
      // keeps its ramp FROZEN (no sends → no ramp) and never "wakes up" at a high daily
      // cap. Pre-compute distinct prior sending days per warm-up account (one query).
      const accountPriorSendDays: Record<string, number> = {};
      {
        const warmupIds = accounts.filter((a: any) => a.warmup_enabled && a.warmup_started_at).map((a: any) => a.id);
        if (warmupIds.length) {
          const { data: sdRows } = await adminClient.rpc("account_sending_days", { p_account_ids: warmupIds, p_tz: tz });
          for (const r of (sdRows || []) as any[]) accountPriorSendDays[r.account_id] = Number(r.days) || 0;
        }
      }

      // ═══ Per-account effective daily limit (slow ramp aware) — computed ONCE
      // per campaign per tick, not per lead. This also drives the campaign's
      // OWN daily limit below, so it grows automatically as ramp progresses day
      // by day, or as more accounts get connected/selected — no manual number
      // to keep updating by hand. ═══
      // Sin techo de plataforma desde el 11-11-2026 (decisión del dueño: "que puedan haber más de 15
      // envíos al día, que no haya tope"). Antes 15 (17-10) y 30. Manda el límite diario de cada
      // cuenta; su warm-up y el slow ramp de la campaña siguen mandando cuando son menores.
      // 15 es sólo el valor por defecto de una cuenta sin límite puesto.
      const DEFAULT_DAILY_LIMIT = 15;
      let rampDaysActive = 0;
      if ((campaign as any).slow_ramp_enabled) {
        const { data: firstSent } = await adminClient
          .from("sent_emails")
          .select("sent_at")
          .eq("campaign_id", campaign.id)
          .eq("status", "sent")
          .order("sent_at", { ascending: true })
          .limit(1);
        if (firstSent && firstSent.length && firstSent[0].sent_at) {
          const startAt = new Date(firstSent[0].sent_at);
          // Count only SENDING days, so the ramp pauses on weekends / non-send days.
          rampDaysActive = countSendingDays(startAt, now, sendDays, tz);
        }
      }

      const getEffectiveLimit = (acc: any) => {
        let limit = acc.daily_limit ?? DEFAULT_DAILY_LIMIT;

        // Account-level slow ramp: ramps by warmup_increment per SENDING day up to
        // warmup_limit. Counting sending days (not calendar days) means the ramp
        // freezes over the weekend / non-send days and resumes Monday exactly where
        // Friday left off — never jumping ahead for idle days.
        if (acc.warmup_enabled && acc.warmup_started_at) {
          // Days the account ACTUALLY sent (not calendar sending days) → the ramp only
          // climbs on real send days. No campaign / no sends → days=0 → it stays frozen at
          // startBase and never jumps ahead for idle days.
          const days = accountPriorSendDays[acc.id] ?? 0;
          const inc = acc.warmup_increment || 2;
          const target = acc.warmup_limit || limit;
          // warmup_day (repurposed) = the STARTING daily limit (day 1). 0/absent →
          // start from `inc` (legacy: inc + days*inc = (days+1)*inc). Set e.g. to 18
          // to begin at 18/day and climb by `inc` each sending day up to `target`.
          const startBase = acc.warmup_day && acc.warmup_day > 0 ? acc.warmup_day : inc;
          const accRamp = Math.min(startBase + days * inc, target);
          // During warm-up the ramp value IS the day's cap: it climbs from startBase up to
          // `target` (warmup_limit = the intended daily max). Do NOT floor it by daily_limit —
          // if an account's daily_limit sits at/below the start (e.g. 18), Math.min(limit, ramp)
          // would freeze the ramp at 18 forever and it never climbs ("no sube al día siguiente").
          // accRamp is already capped at `target` (warmup_limit), the ramp's own ceiling.
          limit = accRamp;
        }

        // Campaign-level slow ramp — anchored to days of ACTUAL sending (rampDaysActive),
        // so a paused/never-sent campaign stays at the starting cap (rampMax).
        if ((campaign as any).slow_ramp_enabled) {
          const rampMax = (campaign as any).slow_ramp_max || 2;
          const rampIncrement = (campaign as any).slow_ramp_increment || 2;
          const rampLimit = rampMax + rampDaysActive * rampIncrement;
          limit = Math.min(limit, rampLimit);
        }

        return limit;
      };

      // Total capacity for THIS campaign today = sum of every selected/connected
      // account's effective limit. With slow ramp this rises day by day on its
      // own; without it, this is simply (per-account daily limit) × (number of
      // accounts) — exactly the auto-calculated total the campaign should use.
      const autoAccountCapTotal = accounts.reduce((s: number, acc: any) => s + getEffectiveLimit(acc), 0);

      // NOTE: We no longer apply a global per-campaign delay. Cadence is now
      // controlled per-account (each account waits a minimum of ~60s between
      // sends inside the same tick) so EVERY account can fully use its 30/day
      // capacity within the configured sending window.
      const windowHours = Math.max(1, endHour - startHour);

      // BOUNDED + DETERMINISTIC lead fetch. A single unbounded query hit PostgREST's
      // implicit 1000-row cap in NON-deterministic heap order — campaigns with 7k–12k
      // pending leads only ever saw an arbitrary ~10% slice, so follow-ups (and new
      // leads) beyond the slice could be delayed for weeks. We now fetch two ordered,
      // bounded windows: overdue FOLLOW-UPS first (oldest last_sent_at), then the
      // OLDEST new leads. Deterministic order → coverage advances monotonically.
      const LEAD_FETCH_CAP = 500; // ≥ each per-lane scan cap (follow-ups 300, new 200)
      // REPARTO nuevos / seguimientos (02-10-2026): si la campaña lo tiene activado, los
      // seguimientos se piden más abajo (sólo los que tocan AHORA y de buzones con sitio), cuando
      // ya se conoce el reparto del día. Con el reparto apagado todo sigue exactamente igual.
      const mixWanted = (campaign as any).mix_mode === "auto" || (campaign as any).mix_mode === "manual";
      const [followupRes, newRes] = await Promise.all([
        mixWanted ? Promise.resolve({ data: [] as any[] }) : conSeguimiento(notWaiting(adminClient
          .from("campaign_leads")
          .select("*, leads(*)")
          .eq("campaign_id", campaign.id)
          .eq("status", "in_progress")))
          .order("last_sent_at", { ascending: true, nullsFirst: true })
          .limit(LEAD_FETCH_CAP),
        notWaiting(adminClient
          .from("campaign_leads")
          .select("*, leads(*)")
          .eq("campaign_id", campaign.id)
          .eq("status", "pending"))
          .order("id", { ascending: true })
          .limit(pendingFetchCap(LANE)),
      ]);
      // LISTA AGRUPADA POR EMPRESA (20-10-2026): si los 500 pendientes más antiguos son de muy
      // pocas empresas (Francia: 500 leads de 10 empresas, Airbus/Orange/Safran), el tope de 3
      // primeros correos por empresa y día los salta casi todos y el resto de empresas no llega
      // nunca. En ese caso se coge el pendiente más antiguo DE CADA EMPRESA. Las campañas con la
      // lista variada siguen exactamente como antes (no se llama a la función).
      let newRows: any[] = pasosVacios.includes(0) ? [] : (newRes.data || []);
      if (newRows.length >= 100) {
        const doms = new Set(newRows.map((r: any) => String(r.leads?.email || "").toLowerCase().split("@")[1] || ""));
        if (doms.size < newRows.length / 5) {
          try {
            const { data: ids, error: idsErr } = await adminClient.rpc("pending_leads_by_company", { p_campaign: campaign.id, p_limit: LEAD_FETCH_CAP });
            if (!idsErr && Array.isArray(ids) && ids.length > doms.size) {
              const diverse: any[] = [];
              for (const part of chunkIds(ids as string[])) {
                const { data: rows } = await adminClient.from("campaign_leads").select("*, leads(*)").in("id", part);
                diverse.push(...(rows || []));
              }
              if (diverse.length > doms.size) {
                diverse.sort((a: any, b: any) => String(a.id).localeCompare(String(b.id)));
                console.log(`Campaign "${campaign.name}": pendientes agrupados (${doms.size} empresas en ${newRows.length}) → ${diverse.length} leads de empresas distintas`);
                newRows = diverse;
              }
            }
          } catch (e) { console.warn(`pending_leads_by_company (${campaign.name}): ${(e as Error).message}`); }
        }
      }
      let campaignLeads = [...(followupRes.data || []), ...newRows];

      if (!campaignLeads?.length && !mixWanted) continue;

      // PRIORIDAD DE ENVÍO: por defecto los follow-ups (current_step > 0) van ANTES que
      // los leads nuevos (current_step 0), para que los seguimientos nunca se retrasen.
      // El cupo que sobre tras los follow-ups se usa igualmente para leads nuevos.
      // Si la campaña tiene prioritize_new_leads = true, se invierte.
      const prioritizeNew = (campaign as any).prioritize_new_leads === true;
      if (!mixWanted) campaignLeads.sort((a: any, b: any) => {
        const aNew = (a.current_step || 0) === 0;
        const bNew = (b.current_step || 0) === 0;
        if (aNew === bNew) return 0;
        if (prioritizeNew) return aNew ? -1 : 1;   // nuevos primero
        return aNew ? 1 : -1;                       // follow-ups primero (por defecto)
      });
      // Tope opcional de leads nuevos por día (si la campaña lo define).
      const maxNewLeads = Number.isFinite(Number((campaign as any).max_new_leads))
        ? Number((campaign as any).max_new_leads) : null;
      let newLeadsSentThisRun = 0;
      // Per-campaign send counter for THIS run. The daily-limit gate must use this,
      // NOT the global totalSent (which sums other campaigns' sends in the same tick
      // and would cut this campaign off early).
      let sentThisCampaign = 0;

      // Campaign daily limit check
      let todayStart: string;
      try {
        // Medianoche en la zona de la CAMPAÑA (antes era medianoche UTC de esa fecha).
        todayStart = zonedMidnightIso(now, tz);
      } catch {
        todayStart = new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
      }
      // head:true → sólo el recuento. Antes se contaban las FILAS devueltas, que la API corta en
      // 1.000: a partir de 1.000 envíos/día el contador se quedaba clavado y ni el ritmo por horas
      // ni el límite diario de la campaña frenaban nada (sólo lo hacían los topes por buzón).
      const { count: sentTodayCount, error: sentTodayErr } = await adminClient
        .from("sent_emails")
        .select("id", { count: "exact", head: true })
        .eq("campaign_id", campaign.id)
        .gte("sent_at", todayStart);
      // Sin recuento fiable no se envía a ciegas: esta campaña espera a la pasada siguiente.
      if (sentTodayErr || sentTodayCount === null) {
        console.error(`Campaign "${campaign.name}": sent-today count failed:`, sentTodayErr?.message);
        continue;
      }

      const campaignSentToday = sentTodayCount || 0;
      // HARD CEILING = the LOWER of the campaign's configured daily_limit and what its
      // accounts can safely support today (autoAccountCapTotal, slow-ramp aware). The
      // old code used max(), so a campaign with daily_limit=50 whose accounts could do
      // 80 sent 80 — OVER the user's limit (CHIPSFINDER ITALIA hit 68/50). Now the
      // configured limit is respected as a true ceiling; the campaign STOPS when reached.
      const configuredLimit = (campaign.daily_limit && campaign.daily_limit > 0) ? campaign.daily_limit : autoAccountCapTotal;
      const campaignDailyLimit = Math.min(configuredLimit, autoAccountCapTotal);
      if (campaignSentToday >= campaignDailyLimit) continue;

      fase("b_buzones_y_recuento");
      // ═══ Hour-based pacing (self-regulating "token bucket") ═══
      // Spread the day's quota EVENLY across the sending window instead of firing
      // it all in the first few minutes. We compute how many emails "should" have
      // gone out by now if the daily quota were spread linearly across the window,
      // and only allow the campaign to catch up to that number this run. Result:
      //   • a smooth trickle all day long (no bursts, no multi-hour silences),
      //   • fully automatic — as the hour advances the allowance grows on its own,
      //   • self-healing — if it was paused/behind, it catches back up to pace,
      //   • window-aware — nothing before send_start_hour or after send_end_hour.
      // A small floor keeps things moving right after the window opens.
      const totalWindowMinutes = Math.max(1, (endHour - startHour) * 60);
      const elapsedWindowMinutes = Math.max(0, totalWindowMinutes - remainingWindowMinutes);
      // +1: lo que "toca" al ACABAR este minuto. Sin él, en la última pasada de la ventana (17:59)
      // tocaba el 99,8 % y el día cerraba 2–20 correos por debajo de su capacidad. Hasta ahora no
      // se notaba porque el recuento de enviados se clavaba en 1.000 y el ritmo dejaba de frenar.
      // Campaña activada a media franja (22-09-2026): el cupo se reparte desde su PRIMER envío de
      // hoy hasta el cierre, no desde la hora de apertura. Antes, activada a las 13:00 en 9-18,
      // "debía" ya el 44 % del día y lo soltaba de golpe (LUCY/SAMUEL/JAVI/ERIK SOFTWARE).
      // Si empezó a su hora (primeros 15 min) el cálculo es EXACTAMENTE el de siempre.
      let firstSendMinAgo: number | null = null;
      if (campaignSentToday > 0 && elapsedWindowMinutes > 15) {
        const { data: firstToday } = await adminClient
          .from("sent_emails")
          .select("sent_at")
          .eq("campaign_id", campaign.id)
          .gte("sent_at", todayStart)
          .order("sent_at", { ascending: true })
          .limit(1);
        const firstMs = firstToday?.[0]?.sent_at ? Date.parse(firstToday[0].sent_at) : NaN;
        // Sin dato fiable: como si hubiera empezado a su hora (el comportamiento de siempre).
        firstSendMinAgo = Number.isFinite(firstMs) ? Math.floor((now.getTime() - firstMs) / 60_000) : elapsedWindowMinutes;
      }
      const pace = paceWindow(totalWindowMinutes, elapsedWindowMinutes, firstSendMinAgo);
      const paceFraction = pace.fraction;
      const expectedByNow = Math.max(4, Math.ceil(campaignDailyLimit * paceFraction));
      const paceBudgetThisRun = Math.max(0, expectedByNow - campaignSentToday);
      if (paceBudgetThisRun <= 0) continue; // on pace for this hour — nothing due yet
      // Huecos de ESTA campaña en esta pasada, según lo que sus buzones pueden enviar hoy
      // en el tramo que le queda (toda la franja si empezó a su hora).
      const campaignTickCap = perTickCampaignCap(campaignDailyLimit, pace.spanMinutes, laneLimits.campaignCapMax);

      fase("c_ritmo_y_leads");
      // ═══ REPARTO DEL DÍA: primeros correos / seguimientos ═══
      // El total del día NO cambia (mismos topes por buzón, misma subida gradual): sólo la mezcla.
      // mix = null → reparto apagado o no disponible: el motor sigue como siempre (seguimientos primero).
      let mix: { plan: MixPlan; newAllowed: number; fuAllowed: number; fuSentByAcc: Record<string, number> } | null = null;
      let fuSentThisCampaign = 0;
      if (mixWanted) {
        const dayEndIso = new Date(now.getTime() + remainingWindowMinutes * 60_000).toISOString();
        const { data: st, error: stErr } = await adminClient.rpc("campaign_mix_state", {
          p_campaign: campaign.id, p_today_start: todayStart, p_day_end: dayEndIso,
        });
        // Si el reparto no se puede calcular, la campaña NO se para: envía como siempre
        // (seguimientos primero) y se vuelve a intentar en la pasada siguiente.
        const comoSiempre = async (motivo: string) => {
          console.error(`Campaign "${campaign.name}": reparto no disponible (${motivo}) — esta pasada envía como siempre`);
          const { data: legacy } = await conSeguimiento(notWaiting(adminClient
            .from("campaign_leads").select("*, leads(*)")
            .eq("campaign_id", campaign.id).eq("status", "in_progress")))
            .order("last_sent_at", { ascending: true, nullsFirst: true }).limit(LEAD_FETCH_CAP);
          campaignLeads = [...(legacy || []), ...newRows];
        };
        if (stErr || !st) {
          await comoSiempre(stErr?.message || "sin datos");
          if (!campaignLeads.length) continue;
        } else {
        const state = st as { new_pending: number; new_sent: number; fu_sent: number; fu_due: number; accounts: { id: string | null; fu_due: number; fu_sent: number; new_sent: number }[] };
        const byAcc = new Map<string, { fu_due: number; fu_sent: number }>();
        for (const r of state.accounts || []) if (r.id) byAcc.set(r.id, { fu_due: Number(r.fu_due) || 0, fu_sent: Number(r.fu_sent) || 0 });
        const pool = new Set(accounts.map((a: any) => a.id));
        const mixAccounts = accounts.map((a: any) => ({
          id: a.id as string, limit: getEffectiveLimit(a),
          fuDue: byAcc.get(a.id)?.fu_due || 0, fuSent: byAcc.get(a.id)?.fu_sent || 0,
        }));
        // Seguimientos de buzones que hoy no están disponibles (desconectados): saldrán prestados.
        const extraFuDue = (state.accounts || []).filter((r) => !r.id || !pool.has(r.id)).reduce((n, r) => n + (Number(r.fu_due) || 0), 0);
        const newSentToday = Number(state.new_sent) || 0;
        const fuSentToday = Number(state.fu_sent) || 0;
        const maxNewDay = Number((campaign as any).max_new_per_day);
        let newDemand = newSentToday + (Number(state.new_pending) || 0);
        if (Number.isFinite(maxNewDay) && maxNewDay > 0) newDemand = Math.min(newDemand, maxNewDay);
        const newPct = resolveNewPct({
          mode: (campaign as any).mix_mode, pct: (campaign as any).new_lead_pct, steps: steps.length,
          dailyLimit: campaignDailyLimit, followupsDueToday: fuSentToday + (Number(state.fu_due) || 0),
        });
        const plan = allocateMix({ dailyLimit: campaignDailyLimit, newPct: newPct ?? 0, newDemand, accounts: mixAccounts, extraFuDue });
        const newAllowed = laneAllowance(plan.newQuota, newSentToday, paceFraction);
        const fuAllowed = laneAllowance(plan.fuQuota, fuSentToday, paceFraction);
        // Seguimientos que tocan AHORA, sin los de buzones que hoy ya han enviado los suyos.
        let dueNow: any[] = [];
        let fuFallo = "";
        if (fuAllowed > 0) {
          const full = mixAccounts.filter((a) => a.fuSent >= (plan.fuTarget[a.id] ?? 0)).map((a) => a.id);
          const { data: fuRows, error: fuErr } = await adminClient
            .rpc("campaign_due_followups", { p_campaign: campaign.id, p_exclude: [...full, ...sinSeguimiento], p_limit: LEAD_FETCH_CAP })
            .select("*, leads(*)");
          if (fuErr) fuFallo = fuErr.message || "error";
          dueNow = fuRows || [];
        }
        if (fuFallo) {
          await comoSiempre(fuFallo);
        } else {
          mix = { plan, newAllowed, fuAllowed, fuSentByAcc: Object.fromEntries(mixAccounts.map((a) => [a.id, a.fuSent])) };
          try {
            const tg = Object.values(plan.fuTarget);
            const enPool = dueNow.filter((r: any) => r.assigned_account_id && pool.has(r.assigned_account_id));
            const llenos = enPool.filter((r: any) => (byAcc.get(r.assigned_account_id)?.fu_sent || 0) >= (plan.fuTarget[r.assigned_account_id] ?? 0)).length;
            mixStats[campaign.name] = {
              limite: campaignDailyLimit, buzones: accounts.length, pct: newPct, fuera: extraFuDue,
              fuQ: plan.fuQuota, newQ: plan.newQuota, fuAhora: fuAllowed, newAhora: newAllowed,
              fuHoy: fuSentToday, ventana: dueNow.length, ventanaPool: enPool.length, ventanaLlenos: llenos,
              tgtMin: tg.length ? Math.min(...tg) : null, tgtMax: tg.length ? Math.max(...tg) : null,
              tgtSuma: tg.reduce((x, y) => x + y, 0), limBuzon: mixAccounts.slice(0, 3).map((a) => a.limit),
            };
          } catch { /* sin medición */ }
          // Intercalados en la proporción de lo que le toca ahora a cada parte.
          campaignLeads = interleave(dueNow, newAllowed > 0 ? newRows : [], fuAllowed, newAllowed);
          console.log(`Campaign "${campaign.name}": reparto ${newPct}% nuevos · hoy ${plan.newQuota} nuevos + ${plan.fuQuota} seguimientos · ahora ${newAllowed} + ${fuAllowed}`);
        }
        if (!campaignLeads.length) continue;
        }
      }

      fase("d_reparto");
      // ═══ Blocklist check (load once per campaign) ═══
      // Paged: an unpaged select is silently capped at PostgREST's 1000 rows, and every hard
      // bounce + unsubscribe adds a row, so a busy tenant crosses 1000 within weeks — after which
      // an arbitrary subset of suppressed/unsubscribed addresses was NOT blocked and kept
      // receiving follow-ups (the async-bounce path is protected ONLY by this list).
      // Una sola carga por USUARIO y pasada: varias campañas del mismo usuario comparten lista
      // (hay quien tiene 14.000 entradas = 15 peticiones, antes repetidas por cada campaña).
      let blockSets = blocklistByUser.get(campaign.user_id);
      if (!blockSets) {
        blockSets = { emails: new Set<string>(), domains: new Set<string>() };
        for (let off = 0; ; off += 1000) {
          const { data: blPage } = await adminClient
            .from("blocklist")
            .select("value, entry_type")
            .eq("user_id", campaign.user_id)
            .order("id")
            .range(off, off + 999);
          for (const b of blPage || []) {
            if (b.entry_type === "domain") blockSets.domains.add(b.value.toLowerCase());
            else blockSets.emails.add(b.value.toLowerCase());
          }
          if (!blPage || blPage.length < 1000) break;
        }
        blocklistByUser.set(campaign.user_id, blockSets);
      }
      const blockedEmails = blockSets.emails;
      const blockedDomains = blockSets.domains;

      // Ritmo por empresa: lo que ya recibió hoy cada empresa de ESTE cliente (todas sus campañas).
      // Si la lectura falla, esta campaña espera a la pasada siguiente: sin la cuenta no se sabe
      // si ya se ha llenado el cupo de alguna empresa.
      {
        const claveDia = `${campaign.user_id}|${todayStart}`;
        if (!ritmoCargado.has(claveDia)) {
          const { data: hoyPorEmpresa, error: ritmoErr } = await adminClient
            .rpc("user_company_sends_today", { p_user: campaign.user_id, p_since: todayStart });
          if (ritmoErr) {
            console.error(`Campaign "${campaign.name}": ritmo por empresa no disponible:`, ritmoErr.message);
            continue;
          }
          for (const r of (hoyPorEmpresa || []) as { dom: string; n: number; ultimo: string }[]) {
            if (!r?.dom) continue;
            const k = `${campaign.user_id}|${r.dom}`;
            const previo = ritmoEmpresa.get(k);
            const ultimoMs = r.ultimo ? Date.parse(r.ultimo) : 0;
            ritmoEmpresa.set(k, { n: Math.max(Number(r.n) || 0, previo?.n || 0), ultimoMs: Math.max(ultimoMs, previo?.ultimoMs || 0) });
          }
          ritmoCargado.add(claveDia);
        }
      }

      // ═══ Domain daily limit tracking ═══
      const domainLimitEnabled = (campaign as any).domain_limit_enabled ?? false;
      const domainDailyLimit = (campaign as any).domain_daily_limit ?? 50;
      const domainSentCounts: Record<string, number> = {};

      if (domainLimitEnabled) {
        // Count how many emails were sent to each recipient domain today
        for (let off = 0; ; off += 1000) {
          const { data: sentPage } = await adminClient
            .from("sent_emails")
            .select("to_email")
            .eq("campaign_id", campaign.id)
            .eq("status", "sent")
            .gte("sent_at", todayStart)
            .order("id")
            .range(off, off + 999);
          for (const s of sentPage || []) {
            const d = s.to_email.split("@")[1]?.toLowerCase();
            if (d) domainSentCounts[d] = (domainSentCounts[d] || 0) + 1;
          }
          if (!sentPage || sentPage.length < 1000) break;
        }
      }

      // ═══ Per-account cadence control ═══
      // At most ONE email per account per tick (burst protection). accountSendsThisTick
      // is invocation-global (declared above the campaign loop) so this cap also spans
      // campaigns that share the same mailbox.
      const MAX_PER_ACCOUNT_PER_TICK = 1;

      // This campaign's OWN target spacing, computed independently from ITS accounts
      // and ITS slow-ramp-aware daily quota — so every campaign paces itself and none
      // affects another. "1 email per account roughly every N minutes":
      //   quota_per_account = (sum of effective daily limits) / (number of accounts)
      //   interval_per_account = window_minutes / quota_per_account
      const quotaPerAccount = accounts.length > 0 ? autoAccountCapTotal / accounts.length : 0;
      const intervalPerAccountMin = quotaPerAccount > 0 ? Math.round(totalWindowMinutes / quotaPerAccount) : 0;
      console.log(`Campaign "${campaign.name}": ${accounts.length} accounts · ~${Math.round(quotaPerAccount)}/account/day · pace ≈ 1 email per account every ${intervalPerAccountMin} min · budget this run: ${paceBudgetThisRun}`);

      // Per-account cooldown between consecutive sends: a flat random 6–9 min.
      // Pure deliverability floor so no single mailbox bursts — the OVERALL spread
      // across the day is handled by the hour-based pace budget above. accountCooldownMs
      // is invocation-global, so a shared mailbox keeps one consistent gap across campaigns.
      const cooldownFor = (acc: any) => {
        if (!accountCooldownMs[acc.id]) {
          accountCooldownMs[acc.id] = 6 * 60_000 + Math.floor(Math.random() * 3 * 60_000); // [6m, 9m)
        }
        return accountCooldownMs[acc.id];
      };
      const isAccountOnCooldown = (acc: any) => {
        if (!acc?.last_send_at) return false;
        const last = new Date(acc.last_send_at).getTime();
        return (now.getTime() - last) < cooldownFor(acc);
      };

      // Track the last send timestamp per account already in DB (sent_today
      // counter is enough for daily cap; this tick-level limit is just for
      // burst protection when many leads are pending).

      // SEPARATE scan budgets for follow-ups vs new leads. With a single shared cap,
      // a campaign with ≥cap in-sequence leads (e.g. SITUATE's 300 in_progress) burned
      // the ENTIRE budget skipping not-yet-due follow-ups and NEVER reached its new
      // leads → it sent 0 cold emails/day despite 9k pending. Independent lanes
      // guarantee new leads are always reached (Instantly sends follow-ups AND new
      // every day). continue (not break) so exhausting one lane still reaches the other.
      const MAX_FOLLOWUP_SCAN = 300;
      const MAX_NEW_LEAD_SCAN = 200;
      let followupsScanned = 0;
      // Atajo (02-11-2026): en cuanto un lead NUEVO se queda sin buzón libre en esta campaña, los demás
      // nuevos de esta pasada tampoco lo tendrán (los cupos sólo bajan): se saltan sin consultar la base.
      let sinBuzonParaNuevos = false;
      let newLeadsScanned = 0;

      fase("e_bloqueos_dominios");
      tickStats.fases.llegan_al_bucle = (tickStats.fases.llegan_al_bucle || 0) + 1;
      for (const cl of campaignLeads) {
        // sendBatch.length = sends already dispatched this campaign but not yet
        // recorded (their counters bump at flush). Counting them here keeps every
        // cap exact under parallelism; at SEND_CONCURRENCY=1 the batch is always
        // empty, so these are identical to the original checks.
        if (campaignSentToday + sentThisCampaign + sendBatch.length >= campaignDailyLimit) break;
        if (sentThisCampaign + sendBatch.length >= paceBudgetThisRun) break; // stay on the hourly pace
        // Per-tick fairness cap: leave slots for the OTHER campaigns in this tick.
        if (sentThisCampaign + sendBatch.length >= campaignTickCap) break;
        if (sendAttemptsThisRun >= MAX_SENDS_PER_INVOCATION || tickExpired() || techoAlcanzado) break;
        // Ritmo por EMPRESA, ANTES del tope de revisión: es una comprobación en memoria, así que un
        // lead de una empresa ya servida hoy no gasta el tope y el motor llega a las demás aunque
        // media campaña sea de la misma empresa.
        // Lead esperando su reintento (también los que llegan por campaign_due_followups).
        if ((cl as any).next_attempt_at && Date.parse((cl as any).next_attempt_at) > now.getTime()) {
          totalSkipped++; noteSkip(1959);
          continue;
        }
        {
          const dom0 = String(cl.leads?.email || "").split("@")[1]?.toLowerCase() || "";
          // Cupo diario por empresa sólo para PRIMEROS correos (06-10-2026); los seguimientos sólo
          // respetan el hueco de 90 min. Con el cupo, 482 seguimientos llevaban >7 días de retraso.
          const primerCorreo = (cl.current_step || 0) === 0;
          if (esEmpresa(dom0) && puedeEscribirEmpresa(ritmoEmpresa.get(`${campaign.user_id}|${dom0}`), now.getTime(), cupoEmpresa, huecoEmpresaMin, primerCorreo) !== "si") {
            totalSkipped++; noteSkip(1968);
            continue;
          }
        }
        // Per-lane scan cap — continue past an exhausted lane so the other is reached.
        if ((cl.current_step || 0) === 0) { if (++newLeadsScanned > MAX_NEW_LEAD_SCAN) continue; }
        else { if (++followupsScanned > MAX_FOLLOWUP_SCAN) continue; }

        const lead = cl.leads;
        if (!lead) continue;

        if (!isValidEmail(lead.email)) {
          console.warn(`Skipping lead ${lead.id}: invalid email "${lead.email}"`);
          await adminClient.from("campaign_leads").update({ status: "completed" }).eq("id", cl.id);
          continue;
        }

        // Blocklist check
        const leadEmail = lead.email.toLowerCase();
        const leadDomain = leadEmail.split("@")[1] || "";
        if (blockedEmails.has(leadEmail) || blockedDomains.has(leadDomain)) {
          await adminClient.from("campaign_leads").update({ status: "completed" }).eq("id", cl.id);
          continue;
        }

        // PARALLEL SAFETY: if a send to this exact recipient is already waiting in
        // the current batch, flush it first so this lead's dedup query below sees
        // the prior insert. Guarantees two emails to the same address never race
        // inside one batch (protects against duplicate leads). No-op at concurrency 1.
        if (SEND_CONCURRENCY > 1 && batchEmails.has(leadEmail)) {
          await flushSendBatch();
        }

        // STEP + DUE-DATE gate FIRST, before any per-lead DB query. A not-yet-due
        // follow-up is skipped with pure date math — previously the stop_on_reply
        // query ran for every scanned lead (incl. hundreds of not-due ones) each tick.
        const currentStepIndex = cl.current_step || 0;
        if (currentStepIndex >= steps.length) {
          await adminClient.from("campaign_leads").update({ status: "completed" }).eq("id", cl.id);
          continue;
        }
        const step = steps[currentStepIndex];
        if (pasosVacios.includes(currentStepIndex)) { totalSkipped++; noteSkip(2010); continue; }
        if (currentStepIndex > 0 && cl.last_sent_at) {
          const lastSent = new Date(cl.last_sent_at);
          const delayMs = (step.delay_days || 0) * 24 * 60 * 60 * 1000;
          if (now.getTime() - lastSent.getTime() < delayMs) {
            totalSkipped++; noteSkip(2014);
            continue;
          }
        }

        // Reparto: cada parte (primeros correos / seguimientos) tiene su cupo de AHORA. El lead
        // que no cabe no se pierde: sigue en cola y sale en una pasada posterior.
        if (mix) {
          if (currentStepIndex === 0) {
            if (newLeadsSentThisRun + batchNewLeads >= mix.newAllowed) { totalSkipped++; noteSkip(2023); continue; }
          } else if (fuSentThisCampaign + batchFollowups >= mix.fuAllowed) { totalSkipped++; noteSkip(2024); continue; }
        }

        // Domain daily limit check (+ in-flight sends to this domain queued in the batch)
        if (domainLimitEnabled) {
          const currentDomainCount = (domainSentCounts[leadDomain] || 0) + (batchDomainCounts[leadDomain] || 0);
          if (currentDomainCount >= domainDailyLimit) {
            totalSkipped++; noteSkip(2031);
            continue;
          }
        }

        // Ritmo por EMPRESA: no más de N correos al día a la misma empresa (todas las campañas del
        // cliente) y con horas entre medias. El lead no se pierde: sigue en cola y sale otro día u
        // otra hora. El correo personal (gmail, hotmail…) no cuenta como empresa.
        // (La comprobación del ritmo por empresa se hace al principio del bucle; aquí sólo la clave.)
        const claveEmpresa = `${campaign.user_id}|${leadDomain}`;

        // ATAJOS SIN BASE DE DATOS (02-11-2026). La consulta de abajo (¿ha respondido?) se hacía para cada
        // lead aunque después no hubiera buzón con cupo: campañas con los buzones llenos (SEO INNOVA GRANDE,
        // Genera 2026, PSICOLOGOS) revisaban 300 leads por pasada para nada y se comían el tiempo de las
        // demás (la tarde del 02-11 cada pasada sólo llegaba a 15 de 50 campañas). Mismo resultado, antes.
        {
          const asignado = (cl as any).assigned_account_id as string | null | undefined;
          if (currentStepIndex === 0 && !asignado && sinBuzonParaNuevos) { totalSkipped++; noteSkip(2258); continue; }
          if (currentStepIndex > 0 && asignado) {
            const propio = accounts.find((a: any) => a.id === asignado);
            if (propio && propio.sent_today >= getEffectiveLimit(propio)) {
              // Igual que abajo: sólo un seguimiento con >2 días de retraso puede salir de un buzón hermano.
              const dueMs0 = cl.last_sent_at ? Date.parse(cl.last_sent_at) + (step.delay_days || 0) * 86_400_000 : NaN;
              const overdue0 = Number.isFinite(dueMs0) && now.getTime() - dueMs0 > 2 * 86_400_000;
              if (!overdue0) { totalSkipped++; noteSkip(2213); continue; }
            }
          }
        }

        // Check stop_on_reply
        if (stopOnReply) {
          // Se mira por lead Y por DIRECCIÓN. Sólo por lead se escapaban seguimientos a gente que
          // ya había contestado: la respuesta podía estar atada a otra fila del mismo lead (hay
          // leads duplicados), a ninguna, o haberse enlazado después. Medido el 25-09-2026: 55
          // seguimientos en 30 días a personas que ya habían respondido. La consulta por correo va
          // por el índice idx_inbox_user_from_email.
          // Un FUERA DE OFICINA no es una respuesta (02-10-2026): quien estaba de vacaciones no ha
          // dicho ni que sí ni que no, y parar ahí la secuencia lo dejaba sin los seguimientos.
          // Sólo se descartan los correos que llevan cabecera de respuesta automática
          // (auto_signal, leída al sincronizar). Si un contestador da otro contacto o pide la baja,
          // el etiquetado marca al lead como respondido y la secuencia se para igual.
          // Una sola consulta con índice (lead_has_reply, 21-10-2026): antes dos, y la de la dirección
          // con ILIKE sin índice tardaba 778 ms por lead en support@. Sin la función, como antes.
          let replied: boolean | null = null;
          let replyErr = false;
          if (!leadHasReplyMissing) {
            const { data: hr, error: hrErr } = await adminClient.rpc("lead_has_reply", { p_user: campaign.user_id, p_lead: lead.id, p_email: leadEmail });
            if (hrErr && (hrErr.code === "PGRST202" || /could not find the function/i.test(hrErr.message || ""))) leadHasReplyMissing = true;
            else if (hrErr) replyErr = true;
            else replied = hr === true;
          }
          if (replied === null && !replyErr) {
            const [porLead, porCorreo] = await Promise.all([
              adminClient.from("inbox_messages").select("id").eq("lead_id", lead.id).is("auto_signal", null).limit(1),
              adminClient.from("inbox_messages").select("id").eq("user_id", campaign.user_id).ilike("from_email", leadEmail).is("auto_signal", null).limit(1),
            ]);
            if (porLead.error || porCorreo.error) replyErr = true;
            else replied = !!(porLead.data?.length || porCorreo.data?.length);
          }
          // Si la consulta falla no se asume "no ha contestado": se salta el lead y se reintenta
          // en la pasada siguiente. Mejor un seguimiento tarde que uno a quien ya te respondió.
          if (replyErr) { totalSkipped++; noteSkip(2060); continue; }
          if (replied) {
            await adminClient.from("campaign_leads").update({ status: "replied" }).eq("id", cl.id);
            continue;
          }
          if (cl.status === "replied") continue;
        }

        // (currentStepIndex, step and the due-date gate were resolved above.)

        // getEffectiveLimit / rampDaysActive are computed once per campaign per
        // tick (above, right after `accounts` is fetched) — not re-queried here
        // for every lead.

        // Expert rotation / account selection
        // forNew = se busca buzón para un lead NUEVO. Con reparto, sólo valen los buzones a los que
        // les queda sitio después de guardar el de sus seguimientos de hoy.
        const hasRoomForNew = (acc: any) => !mix || roomForNewLead(
          { limit: getEffectiveLimit(acc), sentToday: acc.sent_today || 0, fuSent: mix.fuSentByAcc[acc.id] || 0 },
          mix.plan.fuTarget[acc.id] ?? 0,
        );
        // Con reparto, `vale` deja sólo las cuentas que pueden enviar la versión de este lead.
        const selectAccount = (forNew = false, vale?: ((acc: any) => boolean) | null) => {
          if ((campaign as any).expert_rotation && accounts.length > 1) {
            const domainMap: Record<string, any[]> = {};
            for (const acc of accounts) {
              const domain = acc.email.split("@")[1] || "unknown";
              if (!domainMap[domain]) domainMap[domain] = [];
              domainMap[domain].push(acc);
            }
            const domains = Object.keys(domainMap);

            // Provider matching: prefer sender domain matching recipient domain
            const providerMatching = (campaign as any).provider_matching ?? false;

            const scored = accounts
              .filter(acc => acc.sent_today < getEffectiveLimit(acc) && (accountSendsThisTick[acc.id] || 0) < MAX_PER_ACCOUNT_PER_TICK && !isAccountOnCooldown(acc) && !rateLimitedThisRun.has(acc.id) && (!forNew || hasRoomForNew(acc)) && (!vale || vale(acc)))
              .map(acc => {
                const domain = acc.email.split("@")[1] || "unknown";
                const domainAccounts = domainMap[domain];
                const domainSentTotal = domainAccounts.reduce((s: number, a: any) => s + a.sent_today, 0);
                const domainCapacity = domainAccounts.reduce((s: number, a: any) => s + getEffectiveLimit(a), 0);
                const domainUsageRatio = domainCapacity > 0 ? domainSentTotal / domainCapacity : 1;
                const accUsageRatio = getEffectiveLimit(acc) > 0 ? acc.sent_today / getEffectiveLimit(acc) : 1;
                const warmupBonus = acc.warmup_enabled ? 0.1 : 0;
                const diversityBonus = domains.length > 1 ? (1 / domainAccounts.length) * 0.2 : 0;

                // Provider matching bonus
                let providerBonus = 0;
                if (providerMatching && leadDomain) {
                  const senderProvider = getEmailProvider(domain);
                  const recipientProvider = getEmailProvider(leadDomain);
                  if (senderProvider && senderProvider === recipientProvider) {
                    providerBonus = 0.3; // Significant bonus for matching providers
                  }
                }

                const score = (domainUsageRatio * 0.5) + (accUsageRatio * 0.4) - warmupBonus - diversityBonus - providerBonus;
                return { acc, score };
              });

            if (scored.length === 0) return null;
            // Sort primarily by sent_today (least used first) to guarantee true rotation,
            // then by expert score for tie-breaking. This ensures EVERY account is used.
            scored.sort((a, b) => {
              if (a.acc.sent_today !== b.acc.sent_today) return a.acc.sent_today - b.acc.sent_today;
              return (a.score + Math.random() * 0.05) - (b.score + Math.random() * 0.05);
            });
            return scored[0].acc;
          }

          // True round-robin: pick the account with the LEAST sent_today
          // so load is evenly distributed across all available accounts.
          const eligible = accounts.filter((acc: any) => acc.sent_today < getEffectiveLimit(acc) && (accountSendsThisTick[acc.id] || 0) < MAX_PER_ACCOUNT_PER_TICK && !isAccountOnCooldown(acc) && !rateLimitedThisRun.has(acc.id) && (!forNew || hasRoomForNew(acc)) && (!vale || vale(acc)));
          if (eligible.length === 0) return null;
          eligible.sort((a: any, b: any) => {
            if (a.sent_today !== b.sent_today) return a.sent_today - b.sent_today;
            // tie-break with random jitter for natural distribution
            return Math.random() - 0.5;
          });
          return eligible[0];
        };

        // Versiones de este correo (la A y las encendidas), con el texto que saldría de cada una.
        const variants: any[] = step.variants || [];
        const allVariants = [
          { subject: step.subject, body: step.body },
          ...variants.map((v: any) => ({ subject: v.subject || step.subject, body: v.body || step.body })),
        ];
        const enviables = (acc: any) => sendableVariantIdx(allVariants, versionesDeCuenta(step, acc), lead.custom_fields as Record<string, unknown>);
        // Con qué versión empezó este lead (una sola consulta, y sólo si hace falta).
        let primera: number | null | undefined;
        const primeraVersion = async (): Promise<number | null> => {
          if (primera !== undefined) return primera;
          const { data: firstSentVariant } = await adminClient
            .from("sent_emails")
            .select("variant_index")
            .eq("campaign_id", campaign.id)
            .eq("lead_id", lead.id)
            .eq("status", "sent")
            .order("sent_at", { ascending: true })
            .limit(1);
          primera = firstSentVariant?.length ? (firstSentVariant[0].variant_index ?? 0) : null;
          return primera;
        };
        // Un envío prestado sólo puede salir de una cuenta que envíe EXACTAMENTE lo mismo que la
        // suya: el hilo de Carla lo sigue otra cuenta de Carla, nunca Carol. null = sin reparto.
        const mismaVoz = async (id: string | null): Promise<((acc: any) => boolean) | null> => {
          if (!reparto) return null;
          let orig: any = id ? cuentasCampana.find((a: any) => a.id === id) : null;
          if (!orig && id) orig = (await adminClient.from("email_accounts").select("id, email, first_name, last_name, tags").eq("id", id).maybeSingle()).data;
          if (orig) {
            const firma = firmaDeCuenta(steps, orig);
            return (acc) => firmaDeCuenta(steps, acc) === firma && enviables(acc).length > 0;
          }
          const v0 = await primeraVersion();
          return (acc) => (v0 === null || versionesDeCuenta(steps[0], acc).includes(v0)) && enviables(acc).length > 0;
        };

        // ═══ STRICT ACCOUNT BINDING ═══
        // A lead is forever tied to the FIRST account assigned to it. The DB column is the
        // source of truth; sent_emails is a compatibility fallback for older campaign rows.
        let account: any = null;
        const assignedAccountId = (cl as any).assigned_account_id as string | null | undefined;
        let boundId: string | null = assignedAccountId || null;
        if (!boundId) {
          // Compatibility fallback for older rows only — when the column is set
          // (the common case) this query is skipped, saving up to 300 sequential
          // round-trips per campaign of pure scan overhead.
          const { data: anyPrior } = await adminClient
            .from("sent_emails")
            .select("account_id, status")
            .eq("campaign_id", campaign.id)
            .eq("lead_id", lead.id)
            .order("created_at", { ascending: true })
            .limit(1);
          boundId = anyPrior?.length ? anyPrior[0].account_id : null;
        }
        if (boundId) {
          account = accounts.find((a: any) => a.id === boundId);
          if (!account) {
            // Bound account not in current pool — fetch directly
            const { data: origAcc } = await adminClient
              .from("email_accounts")
              .select("*")
              .eq("id", boundId)
              .eq("status", "connected")
              .maybeSingle();
            account = origAcc && !inBackoff(origAcc) && !origAcc.sending_paused_at ? origAcc : null;
          }
          if (!account) {
            // Bound account is DISCONNECTED (auth_failed / paused). Preserving the original
            // sender "identity" forever froze this lead's follow-ups indefinitely, and — because
            // such a lead keeps the oldest last_sent_at — it re-sorted to the FRONT of the
            // follow-up lane every tick and starved the whole campaign's healthy leads out of the
            // 500-row fetch window. Re-bind to a healthy account so the sequence continues: a
            // follow-up from a sibling mailbox in the same campaign beats a lead frozen forever
            // behind a dead mailbox.
            //
            // PRESTADO, no reasignado (02-10-2026): este envío sale de un buzón hermano, pero el
            // lead SIGUE siendo de su buzón original. Antes el cambio se guardaba para siempre:
            // tras el bloqueo de IONOS de septiembre los buzones volvieron a conectarse y 364
            // leads siguieron recibiendo el "Re:" de un remitente que no conocían (233 de 1.823
            // seguimientos en un día). Ahora, en cuanto el buzón original vuelve, el siguiente
            // paso sale otra vez de él.
            account = selectAccount(false, await mismaVoz(boundId));
            if (!account) { totalSkipped++; noteSkip(2189); continue; }
            console.warn(`Lead ${lead.id}: buzón ${boundId} no disponible; este envío sale de ${account.email} (el lead sigue asignado al original)`);
          }
          // Skip accounts that already hit a rate/auth error this run
          if (rateLimitedThisRun.has(account.id)) {
            totalSkipped++; noteSkip(2194);
            continue;
          }
          // Reparto: este buzón ya ha enviado hoy los seguimientos que le tocan; el resto de su
          // día es para leads nuevos. (Un envío prestado por otro buzón no entra en esta cuenta.)
          // Sólo para buzones DEL REPARTO (22-10-2026). Un buzón que se quitó de la campaña no está en
          // fuTarget: "?? 0" descartaba sus seguimientos, que son los más antiguos y ocupaban los
          // primeros huecos de cada pasada → "dialogfy - b2b" sin un solo seguimiento desde el 19-10
          // (373 de esos delante de 1.424 buenos). Ese seguimiento sale de su buzón original con su
          // tope diario y su pausa de siempre (comprobaciones de abajo).
          if (mix && currentStepIndex > 0 && account.id === boundId
              && Object.prototype.hasOwnProperty.call(mix.plan.fuTarget, account.id)
              && (mix.fuSentByAcc[account.id] || 0) >= mix.plan.fuTarget[account.id]) {
            totalSkipped++; noteSkip(2201);
            continue;
          }
          // Respect daily caps even on the bound account
          if (account.sent_today >= getEffectiveLimit(account)) {
            // PRESTADO por saturación (06-10-2026): un seguimiento con MÁS DE 2 DÍAS de retraso
            // cuyo buzón llega lleno cada día sale de un buzón hermano, igual que cuando el buzón
            // está desconectado. El lead sigue asignado al original (no se toca assigned_account_id).
            const dueMs = cl.last_sent_at ? Date.parse(cl.last_sent_at) + (step.delay_days || 0) * 86_400_000 : NaN;
            const overdue2d = currentStepIndex > 0 && Number.isFinite(dueMs) && now.getTime() - dueMs > 2 * 86_400_000;
            const sibling = overdue2d && account.id === boundId ? selectAccount(false, await mismaVoz(boundId)) : null;
            if (!sibling) {
              totalSkipped++; noteSkip(2213);
              continue;
            }
            console.warn(`Lead ${lead.id}: buzón ${account.email} lleno y seguimiento con >2 días de retraso; este envío sale de ${sibling.email} (el lead sigue asignado al original)`);
            account = sibling;
          }
          // Respect 7–9 min cooldown on the bound account
          if (isAccountOnCooldown(account)) {
            totalSkipped++; noteSkip(2221);
            continue;
          }
        } else {
          // First touch (lead nuevo) — respeta el tope diario de leads nuevos si existe
          // (+ step-0 sends already queued in the batch but not yet recorded).
          if (maxNewLeads != null && (newLeadsSentThisRun + batchNewLeads) >= maxNewLeads) {
            totalSkipped++; noteSkip(2228);
            continue;
          }
          // pick via rotation and persist on the very first send
          account = selectAccount(true, reparto ? (currentStepIndex > 0 ? await mismaVoz(null) : (acc: any) => enviables(acc).length > 0) : null);
          // Con reparto: si a este lead no se le puede enviar ninguna versión (le falta su mensaje
          // personalizado), sale de la cola como siempre en vez de revisarse en cada pasada.
          if (!account && reparto && currentStepIndex === 0
              && !sendableVariantIdx(allVariants, allVariants.map((_, i) => i), lead.custom_fields as Record<string, unknown>).length) {
            await adminClient.from("campaign_leads").update({ status: "failed" }).eq("id", cl.id);
            totalSkipped++; noteSkip(2303);
            continue;
          }
          if (account) {
            const { data: claimedLead, error: claimErr } = await adminClient
              .from("campaign_leads")
              .update({ assigned_account_id: account.id })
              .eq("id", cl.id)
              // Si mientras tanto se ha movido a otra campaña, ya no es de ésta: no se le escribe desde aquí (28-12-2026).
              .eq("campaign_id", campaign.id)
              .is("assigned_account_id", null)
              .select("assigned_account_id")
              .maybeSingle();

            // Surface real query errors (bad column, permissions, etc.) instead of
            // silently treating them the same as "another tick already claimed this
            // lead" — that silent conflation is exactly what let a missing column
            // cause every single lead to be skipped with zero visible error.
            if (claimErr) {
              console.error(`assigned_account_id claim failed for lead ${lead.id}: ${claimErr.message}`);
            }
            if (!claimedLead) {
              totalSkipped++; noteSkip(2250);
              continue;
            }
          }
        }
        // Rotation pool empty → no NEW lead can send, but keep scanning: bound
        // follow-up leads further down fetch their account directly and may still
        // be sendable (breaking here silently skipped them for the whole tick).
        if (!account) {
          if (currentStepIndex === 0 && (!reparto || !selectAccount(true))) sinBuzonParaNuevos = true;
          totalSkipped++; noteSkip(2258); continue;
        }

        // Per-tick burst protection: don't allow a single account to send too
        // many emails in one cron invocation, even if it has remaining daily
        // capacity. Spreads load across cron ticks naturally.
        if ((accountSendsThisTick[account.id] || 0) >= MAX_PER_ACCOUNT_PER_TICK) {
          totalSkipped++; noteSkip(2264);
          continue;
        }

        // ═══ A/B variant selection ═══
        // For step 0: pick a random variant.
        // For follow-ups: REUSE the same variant_index that was used for this lead's
        // first email — so a lead that got variant A in step 1 keeps getting A in step 2, 3, etc.
        let finalSubjectTemplate = step.subject;
        let finalBodyTemplate = step.body;
        let variantIndex = 0;

        // ── VERSIONES DE ESTA CUENTA ────────────────────────────────────────────────
        // Una versión con remitentes (nombre, etiqueta o correo) SOLO la envían esas cuentas, y esas
        // cuentas sólo envían la suya. Si esta cuenta no tiene ninguna, este correo no sale de ella:
        // nunca se usa la versión de otra (_shared/version-senders.ts).
        const tagEligibleIdx = versionesDeCuenta(step, account);
        if (tagEligibleIdx.length === 0) { totalSkipped++; noteSkip(2441); continue; }
        // FRENO DEL {{personalized_message}} (05-10-2026, petición del dueño): si la variante usa
        // la variable y el lead no tiene un mensaje válido (vacío o "[ERROR: …]" de la IA), se envía
        // otra variante elegible que no la use; si no hay ninguna, a este lead no se le envía nada
        // y sale de la cola (si se quedara "pending" ocuparía sitio en cada pasada). Antes salieron
        // 32 correos con "[ERROR: fetch failed]" como cuerpo.
        let eligibleIdx = sendableVariantIdx(allVariants, tagEligibleIdx, lead.custom_fields as Record<string, unknown>);
        if (eligibleIdx.length === 0 && reparto
            && sendableVariantIdx(allVariants, allVariants.map((_, i) => i), lead.custom_fields as Record<string, unknown>).length) {
          // La versión de esta cuenta no le sirve a este lead, pero la de otra sí: se le devuelve a la
          // cola sin cuenta (primer correo) para que lo coja quien le toca.
          if (currentStepIndex === 0) await adminClient.from("campaign_leads").update({ assigned_account_id: null }).eq("id", cl.id).eq("current_step", 0).eq("status", "pending");
          totalSkipped++; noteSkip(2442);
          continue;
        }
        if (eligibleIdx.length === 0) {
          console.warn(`Lead ${lead.id} (${campaign.name}, paso ${currentStepIndex + 1}): el paso usa {{personalized_message}}, el lead no tiene uno válido y no hay otra variante → no se envía`);
          await adminClient.from("campaign_leads").update({ status: "failed" }).eq("id", cl.id);
          totalSkipped++; noteSkip(2303);
          continue;
        }

        // Una versión sin texto no se usa si hay otra escrita (30-12-2026). Si las de esta cuenta están todas
        // vacías, el lead espera hasta mañana: ni sale en blanco ni se pierde.
        if (!(Array.isArray(step.attachments) && step.attachments.length)) {
          const conTexto = eligibleIdx.filter((i) => !isBlankText(allVariants[i]?.body));
          if (conTexto.length === 0) {
            await adminClient.from("campaign_leads").update({ next_attempt_at: new Date(Date.now() + 24 * 3_600_000).toISOString() }).eq("id", cl.id);
            totalSkipped++; noteSkip(2578);
            continue;
          }
          eligibleIdx = conTexto;
        }

        if (currentStepIndex > 0) {
          // The variant_index used in the FIRST email to this lead in this campaign
          variantIndex = (await primeraVersion()) ?? 0;
          // If the reused variant doesn't exist in THIS step (this step has fewer variants
          // than the one the lead started on) OR it isn't eligible for this account's tags,
          // pick a RANDOM one of the variants this step DOES have (from the eligible pool)
          // — instead of always falling back to the base. So with 3 variants in step 1 and
          // 2 here, an overflow lead gets a random one of these 2, not always the first.
          if (variantIndex >= allVariants.length || !eligibleIdx.includes(variantIndex)) {
            variantIndex = eligibleIdx[Math.floor(Math.random() * eligibleIdx.length)];
          }
        } else if (allVariants.length > 1) {
          // First step: random pick across the variants ELIGIBLE for this account's tags.
          variantIndex = eligibleIdx[Math.floor(Math.random() * eligibleIdx.length)];
        }

        const picked = allVariants[variantIndex];
        finalSubjectTemplate = picked.subject;
        finalBodyTemplate = picked.body;

        // Replace variables
        const customFields = (lead.custom_fields || {}) as Record<string, string>;
        const fields: Record<string, string> = {
          ...customFields,
          Email: lead.email,
        };
        // Add sender fields
        if (account.first_name) fields["SenderFirstName"] = account.first_name;
        if (account.last_name) fields["SenderLastName"] = account.last_name;
        if (account.email) fields["SenderEmail"] = account.email;

        // El asunto es demasiado corto para deducir su idioma: usa el del cuerpo (un correo en
        // francés con la empresa vacía decía "Disponibilité pour tu empresa").
        const templateLang = detectTemplateLanguage(finalBodyTemplate);
        const finalSubject = replaceVariables(finalSubjectTemplate, fields, templateLang).replace(/\s+/g, " ").trim();

        // Determine text-only mode — honors the campaign's own Options toggles
        // ("Enviar emails como solo texto" / "Enviar primer email como solo texto").
        // Plain text without links is the highest-deliverability mode and reduces
        // spam classification, so it stays the recommended default in the UI —
        // but the user's explicit choice here is respected, not silently overridden.
        const isFirstStep = currentStepIndex === 0;
        const textOnlyEmails = (campaign as any).text_only_emails === true;
        const firstEmailTextOnly = (campaign as any).first_email_text_only === true;

        // Guardián de enlaces (06-10-2026): nada sale con un enlace que IONOS enruta por su servidor en Spamhaus.
        const personalizedBody = fixBlockedLinks(replaceVariables(finalBodyTemplate, fields, templateLang).trim()).text;
        // If the personalized body carries explicit HTML (e.g. a {{personalized_message}}
        // with <p>…</p> markup from the CSV), force HTML delivery so it renders with real
        // paragraph spacing. Sending HTML through the text-only path would leak raw tags.
        // "Sólo texto" (06-10-2026): antes bastaba una negrita <b> en el cuerpo para que el modo se
        // desactivara en silencio (592 de 594 envíos de support@ salieron en HTML con las campañas
        // marcadas "sólo texto"). Ahora el cuerpo con etiquetas se CONVIERTE a texto bien
        // estructurado (plainTextBody) y el modo se respeta siempre que la campaña lo pida.
        const forceTextOnly = textOnlyEmails || (isFirstStep && firstEmailTextOnly);
        // Signature: PREFER the per-account signature (set in Email Accounts → bulk
        // edit) and fall back to the campaign-level one. Appended on every HTML send;
        // a text-only cold email can't carry HTML so it stays clean.
        const accountSignature = ((account as any).signature_html || "").trim();
        const campaignSignature = ((campaign as any).signature_html || "").trim();
        const effectiveSignature = accountSignature || campaignSignature;
        const shouldIncludeSignature = !forceTextOnly && !!effectiveSignature;
        const signatureHtml = shouldIncludeSignature ? fixBlockedLinks(effectiveSignature).text : undefined;

        const finalBody = forceTextOnly
          ? plainTextBody(personalizedBody)
          : textToHtml(personalizedBody);

        // Última barrera: si lo que saldría no tiene nada que leer (p. ej. sólo una variable que este lead no
        // tiene), no se envía. El primer correo deja el lead como 'failed', igual que sin mensaje propio.
        if (isBlankText(finalBody) && !(Array.isArray(step.attachments) && step.attachments.length)) {
          console.warn(`Lead ${lead.id} (${campaign.name}, paso ${currentStepIndex + 1}): el correo saldría vacío → no se envía`);
          // Un seguimiento se aparta un día para no ocupar sitio en cada pasada.
          await adminClient.from("campaign_leads").update(currentStepIndex === 0
            ? { status: "failed" }
            : { next_attempt_at: new Date(Date.now() + 24 * 3_600_000).toISOString() }).eq("id", cl.id);
          totalSkipped++; noteSkip(2578);
          continue;
        }

        // ═══ Threading: use REAL Message-IDs from DB for proper threading ═══
        const fromDomain = account.email.split("@")[1] || "mail.local";
        let inReplyTo: string | undefined;
        let references: string | undefined;
        let threadSubject = finalSubject;
        
        // Generate a unique Message-ID for THIS email
        const thisMsgId = generateMessageId(fromDomain);

        const breakThreadAfter = (campaign as any).break_thread_after || 0;
        const shouldThread = currentStepIndex > 0 && (breakThreadAfter === 0 || currentStepIndex < breakThreadAfter);

        if (shouldThread) {
          // Look up the REAL smtp_message_id from previous sent emails to this lead
          const { data: previousSent } = await adminClient
            .from("sent_emails")
            .select("smtp_message_id, subject")
            .eq("campaign_id", campaign.id)
            .eq("lead_id", lead.id)
            .eq("status", "sent")
            .order("sent_at", { ascending: true });

          if (previousSent?.length) {
            // In-Reply-To: the most recent email in the thread
            const lastSent = previousSent[previousSent.length - 1];
            if (lastSent.smtp_message_id) {
              inReplyTo = lastSent.smtp_message_id;
            }

            // References: all previous emails in order (proper RFC 2822 threading)
            const refs = previousSent
              .map((s: any) => s.smtp_message_id)
              .filter(Boolean);
            if (refs.length) {
              references = refs.join(' ');
            }

            // Use Re: <original first subject> for thread grouping
            const firstSubject = previousSent[0].subject || finalSubject;
            const baseSubject = firstSubject.replace(/^(Re:\s*)+/i, '');
            threadSubject = `Re: ${baseSubject}`;
          }
        }
        // If breakThreadAfter > 0 and currentStepIndex >= breakThreadAfter,
        // this follow-up and the next ones are sent as fresh new messages

        // Instantly API v2 does NOT support outbound transactional sending — only
        // EMAIL-LEVEL DE-DUP. The same person can exist as several lead rows in one
        // campaign (imported twice) — leads has no unique (user_id, email). Without
        // this, each duplicate row gets the full sequence, so a prospect receives the
        // same cold email 2-3× (spam complaints, domain burn). If a sibling row for
        // the SAME email already received THIS step, advance this lead WITHOUT sending
        // (it shadows the primary and completes silently). Runs only for leads that
        // already passed every gate and are about to send — a handful per tick.
        let priorRecipientFailures = 0; // fallos previos que cuentan (para la espera del reintento)
        {
          const { data: priorRows } = await adminClient
            .from("sent_emails")
            .select("status, error_message")
            .eq("campaign_id", campaign.id)
            .eq("campaign_step_id", step.id)
            // Igualdad exacta (20-10-2026): to_email se guarda siempre en minúsculas (0 filas con
            // mayúsculas en 60 días) y leadEmail también; con idx_se_campaign_step_to_email va
            // directo a las filas de este email en este paso (antes un ilike recorría la campaña).
            .eq("to_email", leadEmail)
            .limit(200);
          const okAlready = (priorRows || []).some((r: any) => r.status === "sent" || r.status === "bounced");
          if (okAlready) {
            const advStep = currentStepIndex + 1;
            await adminClient.from("campaign_leads").update({
              current_step: advStep,
              last_sent_at: now.toISOString(),
              assigned_account_id: (cl as any).assigned_account_id || account.id,
              status: advStep >= steps.length ? "completed" : "in_progress",
            }).eq("id", cl.id);
            totalSkipped++; noteSkip(2461);
            continue;
          }
          // RETRY CAP: a recipient that keeps returning a TRANSIENT error (e.g. IONOS
          // "451 local error in processing", greylisting, an unreachable MX) would
          // otherwise be retried every cron cycle forever — one poisoned lead once
          // logged 101 `failed` rows in 5h, wrecking the campaign's Sender-Bounced %.
          // After MAX_SEND_ATTEMPTS_PER_STEP transient failures we give up on this
          // address for THIS step and park the lead as undeliverable (never re-queued).
          // (La regla de qué fallo cuenta vive en countsAgainstRecipient, arriba.)
          const failedAttempts = (priorRows || []).filter((r: any) =>
            r.status === "failed" && countsAgainstRecipient(r.error_message || "")).length;
          priorRecipientFailures = failedAttempts;
          if (failedAttempts >= MAX_SEND_ATTEMPTS_PER_STEP) {
            await adminClient.from("campaign_leads")
              .update({ status: "failed", last_sent_at: now.toISOString() })
              .eq("id", cl.id);
            console.warn(`RETRY CAP hit: ${leadEmail} failed ${failedAttempts}× on step ${currentStepIndex} → parked as undeliverable`);
            totalSkipped++; noteSkip(2479);
            continue;
          }
          // MISMA DIRECCIÓN DESDE OTRA CAMPAÑA (06-10-2026): una "(copia)" de campaña volvía a
          // mandar el primer correo a quien ya lo había recibido. Para el PRIMER correo se mira si
          // este cliente ya envió cualquier correo de campaña a esa dirección en los últimos 90
          // días (función user_emailed_recently, índice idx_se_user_to_email_lower). Si es así, el
          // lead se da por terminado ('completed', como un bloqueado) para que no vuelva cada pasada.
          if (currentStepIndex === 0) {
            const { data: yaEscrito, error: recErr } = await adminClient.rpc("user_emailed_recently", {
              p_user: campaign.user_id, p_email: leadEmail,
              p_since: new Date(now.getTime() - 90 * 86_400_000).toISOString(),
            });
            if (recErr) {
              // Sin la función (migración sin aplicar) se envía como antes; con otro error se
              // espera a la pasada siguiente en vez de arriesgar un duplicado.
              const sinFuncion = recErr.code === "PGRST202" || /could not find the function|does not exist/i.test(recErr.message || "");
              if (!sinFuncion) { totalSkipped++; noteSkip(2496); continue; }
              if (!recentCheckWarned) { recentCheckWarned = true; console.warn(`user_emailed_recently no disponible: ${recErr.message}`); }
            } else if (yaEscrito === true) {
              await adminClient.from("campaign_leads").update({ status: "completed" }).eq("id", cl.id);
              console.warn(`Lead ${lead.id} (${campaign.name}): ${leadEmail} ya recibió un correo de campaña de este cliente en los últimos 90 días → no se envía el primer correo`);
              totalSkipped++; noteSkip(2501);
              continue;
            }
          }
        }

        // DIRECCIONES QUE NO RECIBEN CORREO (06-10-2026, "que no salgan tantos rebotes"): antes de
        // escribir se mira si esa dirección ya rebotó como inexistente (en cualquier campaña o cliente:
        // tabla invalid_recipients) y, en el primer correo, si su dominio tiene servidor de correo
        // (DNS MX/A). Si no, el lead queda 'bounced' SIN enviar: un rebote seguro sólo daña al buzón.
        // Con cualquier duda (función sin aplicar, DNS que no contesta) se envía como siempre.
        {
          const { data: motivoMalo, error: badErr } = await adminClient.rpc("recipient_invalid_reason", { p_email: leadEmail });
          if (!badErr && typeof motivoMalo === "string" && motivoMalo) {
            await adminClient.from("campaign_leads").update({ status: "bounced" }).eq("id", cl.id);
            console.warn(`Lead ${lead.id} (${campaign.name}): ${leadEmail} ya rebotó antes como dirección inexistente → no se envía (${motivoMalo.slice(0, 80)})`);
            totalSkipped++; noteSkip(2517);
            continue;
          }
          // Lista que llegó con el email marcado como inválido (Apollo "email_status", verificación de la
          // app…): no se estrena con un rebote seguro (19-10-2026). Sólo el primer correo; a quien ya
          // se escribió se le deja seguir.
          if (currentStepIndex === 0 && String((lead as any).verification_status || "").toLowerCase() === "invalid") {
            await adminClient.from("campaign_leads").update({ status: "bounced" }).eq("id", cl.id);
            console.warn(`Lead ${lead.id} (${campaign.name}): ${leadEmail} viene marcado como inválido en su lista → no se envía`);
            totalSkipped++; noteSkip(2526);
            continue;
          }
          if (currentStepIndex === 0) {
            const dominio = leadEmail.split("@")[1] || "";
            if (!(dominio in mailDomainCache)) {
              mailDomainCache[dominio] = await domainAcceptsMail(dominio, (d, t) => Deno.resolveDns(d, t) as Promise<unknown[]>);
            }
            if (mailDomainCache[dominio] === false) {
              await adminClient.from("invalid_recipients").upsert(
                { address: `@${dominio}`, reason: "El dominio no tiene servidor de correo (sin registro MX ni A)" },
                { onConflict: "address", ignoreDuplicates: true },
              );
              await adminClient.from("campaign_leads").update({ status: "bounced" }).eq("id", cl.id);
              console.warn(`Lead ${lead.id} (${campaign.name}): el dominio de ${leadEmail} no recibe correo (sin MX) → no se envía`);
              totalSkipped++; noteSkip(2541);
              continue;
            }
          }
        }

        // Opt-out — when the campaign enabled it AND this sending account is in the
        // chosen scope. The RFC 8058 HEADER goes on EVERY step (Gmail/Yahoo bulk-sender
        // rules require it on every bulk message); the VISIBLE footer link stays on the
        // FIRST email only, so follow-ups keep the same thread without repeating it.
        let unsubscribeUrl: string | undefined;
        let unsubscribeHeaderUrl: string | undefined;
        if ((campaign as any).include_unsubscribe) {
          const unsubAll = (campaign as any).unsubscribe_all ?? true;
          const unsubIds: string[] = (campaign as any).unsubscribe_account_ids || [];
          const unsubTags: string[] = (campaign as any).unsubscribe_account_tags || [];
          const accTags: string[] = account.tags || [];
          const accountInScope = unsubAll
            || unsubIds.includes(account.id)
            || accTags.some((t: string) => unsubTags.includes(t));
          if (accountInScope) {
            const token = await makeUnsubToken(campaign.user_id, lead.email, Deno.env.get("UNSUB_SECRET") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
            unsubscribeHeaderUrl = `${Deno.env.get("SUPABASE_URL")}/functions/v1/unsubscribe?t=${token}`;
            if (currentStepIndex === 0) unsubscribeUrl = unsubscribeHeaderUrl;
          }
        }

        // Files attached to THIS step (from Storage, cached by path) ride along with every send.
        const stepAttachments = await resolveStepAttachments(adminClient, step, campaign);

        // RESERVA del seguimiento (06-10-2026): el paso 0 ya se reserva con assigned_account_id;
        // los seguimientos no tenían reserva. Se "toma" el lead moviendo last_sent_at a ahora SÓLO
        // si nadie lo ha tocado desde que se leyó; si otra pasada se adelantó, éste no se envía.
        // Si el envío falla, record() devuelve last_sent_at a su valor (el plazo no se mueve).
        let claimIso: string | null = null;
        if (currentStepIndex > 0) {
          const claimAt = now.toISOString();
          let claimQ = adminClient.from("campaign_leads").update({ last_sent_at: claimAt }).eq("id", cl.id);
          claimQ = cl.last_sent_at ? claimQ.eq("last_sent_at", cl.last_sent_at) : claimQ.is("last_sent_at", null);
          const { data: claimedFu, error: claimFuErr } = await claimQ.select("id").maybeSingle();
          if (claimFuErr) console.error(`follow-up claim failed for lead ${lead.id}: ${claimFuErr.message}`);
          if (!claimedFu) { totalSkipped++; noteSkip(2582); continue; }
          claimIso = claimAt;
        }

        // The SMTP handoff as a thunk — run inline (sequential) or dispatched with
        // a concurrent batch (parallel). All captured vars are already finalised here.
        const doSend = (): Promise<SmtpResult> => sendSmtpEmail(
          account.smtp_host, account.smtp_port,
          account.smtp_username, account.smtp_password,
          account.email, lead.email, threadSubject, finalBody,
          {
            messageId: thisMsgId,
            firstName: account.first_name || undefined,
            lastName: account.last_name || undefined,
            signatureHtml,
            textOnly: forceTextOnly,
            inReplyTo,
            references,
            userId: campaign.user_id,
            campaignId: campaign.id,
            unsubscribeUrl,
            unsubscribeHeaderUrl,
            attachments: stepAttachments,
          }
        );


        // All side-effects of ONE send (status decision + sent_emails insert +
        // counter/cooldown/breaker/domain updates + campaign_leads update) live in
        // this thunk so they can run strictly sequentially — inline at concurrency 1,
        // or one-by-one after a batch's network sends resolve. Zero shared-state races.
        const record = async (result: SmtpResult) => {
        // Determine final status based on error class (Instantly-style smart handling)
        const errClass = (result as any).errorClass as string | undefined;
        // A post-DATA timeout ('sent_unconfirmed') is treated as SENT: the message
        // was already handed to the server, so we advance the step and never retry
        // (at-most-once) — a duplicate cold email is worse than a possibly-missed one.
        const treatAsSent = result.ok || errClass === 'sent_unconfirmed';
        let finalStatus: string = treatAsSent ? "sent" : "failed";
        if (!result.ok && (errClass === 'hard')) {
          finalStatus = 'bounced'; // permanent — don't retry
        }

        const sentEmailPayload = {
          user_id: campaign.user_id, campaign_id: campaign.id,
          campaign_step_id: step.id, account_id: account.id,
          lead_id: lead.id, to_email: lead.email,
          subject: threadSubject, body: finalBody,
          status: finalStatus,
          sent_at: treatAsSent ? now.toISOString() : null,
          bounced_at: finalStatus === 'bounced' ? now.toISOString() : null,
          error_message: result.error || null,
          variant_index: variantIndex,
          smtp_message_id: thisMsgId,
        };
        // Sin "transport" (06-10-2026): la columna no existe en producción, así que CADA envío
        // hacía un insert fallido (42703) y otro sin ella, cuyo error nadie miraba.
        const { error: insErr } = await adminClient.from("sent_emails").insert(sentEmailPayload);
        if (insErr) {
          console.error(`sent_emails insert failed (${insErr.code || "?"}) lead=${lead.id} step=${step.id} status=${finalStatus}: ${insErr.message}`);
        }

        if (treatAsSent) {
          totalSent++;
          sentThisCampaign++;
          if (currentStepIndex === 0) { newSentTotal++; newLeadsSentThisRun++; }
          else {
            followupsSentTotal++; fuSentThisCampaign++;
            if (mix) mix.fuSentByAcc[account.id] = (mix.fuSentByAcc[account.id] || 0) + 1;
          }

          // ATOMIC increment (sent_today = sent_today + 1 in the DB). The old
          // read-modify-write wrote the in-memory value read minutes earlier, so if
          // the daily reset ran in between it could resurrect a stale count (account
          // "wakes up" at ~30 and sends nothing all day) or lose a concurrent bump.
          await adminClient.rpc("increment_account_sent", { p_account_id: account.id });
          account.sent_today++;
          account.last_send_at = now.toISOString();
          accountSendsThisTick[account.id] = (accountSendsThisTick[account.id] || 0) + 1;
          accountFailStreak[account.id] = 0; // healthy send → reset the breaker
          if (account.backoff_level) {
            account.backoff_level = 0; account.backoff_until = null;
            await adminClient.from("email_accounts").update({ backoff_level: 0, backoff_until: null }).eq("id", account.id);
          }

          // Update domain sent count
          if (domainLimitEnabled) {
            domainSentCounts[leadDomain] = (domainSentCounts[leadDomain] || 0) + 1;
          }

          const newStep = currentStepIndex + 1;
          await adminClient.from("campaign_leads").update({
            current_step: newStep, last_sent_at: now.toISOString(),
            // El buzón del lead es el de su PRIMER correo; un envío prestado por otro buzón
            // (el original estaba desconectado) no lo cambia.
            assigned_account_id: boundId || account.id,
            status: newStep >= steps.length ? "completed" : "in_progress",
            // Enviado: se acaba cualquier espera de reintento.
            ...(hasNextAttemptCol ? { next_attempt_at: null } : {}),
          }).eq("id", cl.id);

          await adminClient.from("campaigns").update({
            last_campaign_send_at: new Date().toISOString(),
          }).eq("id", campaign.id);

          // Pause between sends inside a tick. Consecutive sends almost always leave
          // from DIFFERENT mailboxes (MAX_PER_ACCOUNT_PER_TICK=1) — a long gap there
          // buys zero deliverability (receiving servers never see it) and only burns
          // shared wall-clock. Keep the long pause ONLY when the same sending domain
          // repeats back-to-back; otherwise a short jitter is plenty.
          const thisSendDomain = (account.email || "").split("@")[1] || "";
          // Entre dominios distintos ya no hay pausa fija: el ritmo lo marca esperarRitmo().
          const gapMs = thisSendDomain && thisSendDomain === lastSendDomain
            ? MIN_GAP_BETWEEN_SENDS_MS + Math.floor(Math.random() * 1500)
            : 0;
          lastSendDomain = thisSendDomain;
          if (gapMs) await new Promise(r => setTimeout(r, gapMs));
        } else {
          // Smart error reaction (Instantly behaviour)
          console.warn(`SMTP fail [${errClass}] account=${account.email} → ${lead.email}: ${result.error}`);

          // Seguimiento reservado y no enviado: last_sent_at vuelve a su valor (si nadie lo cambió).
          if (claimIso) {
            const { error: undoErr } = await adminClient.from("campaign_leads")
              .update({ last_sent_at: cl.last_sent_at ?? null })
              .eq("id", cl.id).eq("last_sent_at", claimIso);
            if (undoErr) console.error(`follow-up claim undo failed for lead ${lead.id}: ${undoErr.message}`);
          }

          // Class-agnostic circuit breaker: back a mailbox off for the rest of the
          // run after MAX_ACCOUNT_FAIL_STREAK consecutive misses, so a throttled or
          // desynced server (any error class, incl. 'unknown'/'soft') can't be
          // hammered lead after lead achieving zero sends.
          accountFailStreak[account.id] = (accountFailStreak[account.id] || 0) + 1;
          if (accountFailStreak[account.id] >= MAX_ACCOUNT_FAIL_STREAK && !rateLimitedThisRun.has(account.id)) {
            rateLimitedThisRun.add(account.id);
            const bidx = accounts.findIndex((a: any) => a.id === account.id);
            if (bidx >= 0) accounts.splice(bidx, 1);
            console.warn(`Circuit breaker: ${account.email} backed off for this run after ${accountFailStreak[account.id]} consecutive failures`);
            // PAUSA AUTOMÁTICA ENTRE PASADAS (02-11-2026, como Smartlead/Instantly): si los fallos son del
            // servidor (tiempo de espera, 4xx, remitente rechazado…), el buzón se aparta 15 min (luego 30,
            // 60, 120) y vuelve solo. Antes sólo se apartaba el resto de la pasada y a la siguiente volvía
            // a fallar 3 veces más. Un rebote del destinatario ('hard') o una contraseña mala ('auth')
            // no cuentan: tienen su propio trato.
            if (["rate", "soft", "unknown", "sender"].includes(String(errClass))) {
              const level = Math.min((Number(account.backoff_level) || 0) + 1, BACKOFF_MAX_LEVEL);
              const mins = backoffMinutes(level);
              const until = new Date(now.getTime() + mins * 60_000).toISOString();
              account.backoff_level = level; account.backoff_until = until;
              const { error: boErr } = await adminClient.from("email_accounts").update({
                backoff_until: until, backoff_level: level,
                last_error: `Pausa automática de ${mins} min tras ${accountFailStreak[account.id]} fallos seguidos del servidor: ${String(result.error || "").slice(0, 160)}`,
              }).eq("id", account.id);
              if (boErr) console.error(`backoff ${account.email}: ${boErr.message}`);
              else console.warn(`[pausa automática] ${account.email} ${mins} min (nivel ${level}) hasta ${until}`);
            }
          }

          // Special bypass: never disconnect Dekano accounts (keep campaigns running)
          const NEVER_DISCONNECT_USERS = new Set<string>([
            "e6d759aa-c8e0-4bc3-820f-2d64d88cda06", // eric@dekano-core.es
          ]);
          // BUZÓN REMITENTE INSERVIBLE (06-10-2026): MAIL FROM rechazado con un 55x permanente
          // ("Sender rejected: 550 mailbox unavailable") o servidor SMTP no permitido (clase
          // 'sender'). La cuenta pasa a 'error' con su motivo (health-monitor la vuelve a probar
          // sola) y el lead no pierde nada: un primer correo se suelta para que lo coja otro buzón;
          // un seguimiento sigue asignado y la pasada siguiente sale prestado de un hermano.
          const deadSender = errClass === 'sender' || (errClass === 'rate' && isDeadSenderError(result.error || ""));
          if (deadSender) {
            rateLimitedThisRun.add(account.id);
            const didx = accounts.findIndex((a: any) => a.id === account.id);
            if (didx >= 0) accounts.splice(didx, 1);
            if (!NEVER_DISCONNECT_USERS.has(account.user_id)) {
              const { error: deadErr } = await adminClient.from("email_accounts")
                .update({ status: "error", last_error: String(result.error || "").slice(0, 500) })
                .eq("id", account.id);
              if (deadErr) console.error(`could not mark ${account.email} as error: ${deadErr.message}`);
              else console.warn(`Buzón ${account.email} marcado 'error' (remitente rechazado): ${result.error}`);
            } else {
              console.warn(`[bypass] sender error on ${account.email} ignored — account kept active`);
            }
            if (currentStepIndex === 0) {
              await adminClient.from("campaign_leads")
                .update({ assigned_account_id: null })
                .eq("id", cl.id).eq("current_step", 0).eq("assigned_account_id", account.id);
            }
          } else if ((errClass === 'auth' || isIonosTempAuthError(result.error)) && isIonosHost(account.smtp_host) && (ionosPaused() || await (async () => {
            // ¿Bloqueo de IONOS? Muchos buzones de varios clientes con 535 (o el 454 "Temporary authentication
            // failure" del 02-11-2026) en pocos minutos.
            try {
              const { data: recent } = await adminClient.rpc("ionos_auth_failures", { p_minutes: STORM_WINDOW_MIN });
              const fails = [...((recent || []) as { account_id: string; user_id: string }[]), { account_id: account.id, user_id: account.user_id }];
              // General (varios clientes) o, en un carril propio, muchos buzones suyos a la vez: ésta sólo lo para a él.
              const general = isAuthStorm(fails);
              if (!general && !(laneScope.kind === "lane" && isLaneStorm(fails, laneScope.includeUsers))) return false;
              ionosPauseUntil = pauseUntilIso();
              await adminClient.from("engine_flags").upsert({
                key: general ? STORM_FLAG_KEY : laneStormKey(LANE), until: ionosPauseUntil, updated_at: new Date().toISOString(),
                reason: `login rechazado (535/454) en ${new Set(fails.map((f) => f.account_id)).size} buzones de ${new Set(fails.map((f) => f.user_id)).size} clientes`,
              }, { onConflict: "key" });
              // Un bloqueo de login de IONOS también devuelve la rampa de los carriles al inicio.
              if (laneRows.some((r) => r.enabled !== false && shouldRecordIncident(r.last_incident_at))) {
                try { await adminClient.rpc("engine_rate_incident", { p_reason: "tormenta de login IONOS (535/454)" }); } catch { /* sin rampa */ }
              }
              // Las que se marcaron justo antes por este mismo bloqueo vuelven a "connected".
              const victims = [...new Set(fails.map((f) => f.account_id).filter(Boolean))].filter((id) => id !== account.id);
              if (victims.length) {
                await adminClient.from("email_accounts").update({ status: "connected" })
                  .in("id", victims).eq("status", "auth_failed");
              }
              console.warn(`[freno IONOS] bloqueo de login detectado (${fails.length} fallos 535/454 en ${STORM_WINDOW_MIN} min): pausa hasta ${ionosPauseUntil}, ${victims.length} cuentas devueltas`);
              return true;
            } catch (e) {
              console.error("[freno IONOS] no se pudo comprobar:", (e as Error).message);
              return false;
            }
          })())) {
            // Bloqueo del proveedor, no contraseña mala: la cuenta NO se marca; fuera de esta pasada
            // ella y el resto de buzones de IONOS de esta campaña. El lead no pierde nada (como 'auth').
            rateLimitedThisRun.add(account.id);
            for (let i = accounts.length - 1; i >= 0; i--) {
              if (isIonosHost(accounts[i].smtp_host)) { rateLimitedThisRun.add(accounts[i].id); accounts.splice(i, 1); }
            }
          } else if (errClass === 'auth') {
            if (!NEVER_DISCONNECT_USERS.has(account.user_id)) {
              // Credential problem — disconnect account so it stops being used
              await adminClient.from("email_accounts")
                .update({ status: "auth_failed" })
                .eq("id", account.id);
              // Remove from in-memory rotation for the rest of this run
              const idx = accounts.findIndex((a: any) => a.id === account.id);
              if (idx >= 0) accounts.splice(idx, 1);
            } else {
              console.warn(`[bypass] auth error on ${account.email} ignored — account kept active`);
              // Still back it off for the REST OF THIS RUN so a broken bypass
              // account can't burn one global send slot per lead, every tick.
              rateLimitedThisRun.add(account.id);
            }
          } else if (errClass === 'hard') {
            // Permanent recipient failure — finish the lead, no more retries
            await adminClient.from("campaign_leads")
              .update({ status: "bounced" })
              .eq("id", cl.id);
            // GLOBAL suppression: blocklist the address + remove this lead from
            // EVERY list (campaign_leads cascade; sent_emails/inbox keep history)
            // so a dead mailbox is never emailed again for this client, anywhere.
            try {
              await adminClient.rpc("suppress_email_global", {
                p_user_id: campaign.user_id, p_email: lead.email, p_reason: "hard_bounce",
              });
            } catch (e) { console.error("suppress_email_global (hard) failed:", (e as Error).message); }
          } else if (errClass === 'rate') {
            // Account is being throttled — back off for the rest of the run,
            // GLOBALLY (the set spans campaigns; the splice below only covers the
            // current campaign's local pool).
            rateLimitedThisRun.add(account.id);
            const idx = accounts.findIndex((a: any) => a.id === account.id);
            if (idx >= 0) accounts.splice(idx, 1);
          }
          // 'soft' / 'unknown' → leave campaign_lead pending, will retry next cron cycle

          // Reintento CON ESPERA del lead (06-10-2026, ver leadRetryPlan): 10 min, 1 h, 4 h, 24 h;
          // al 5.º fallo que cuenta, 'failed'. Sin la columna next_attempt_at, como antes.
          const plan = deadSender ? null : leadRetryPlan(errClass, result.error || "", priorRecipientFailures);
          if (plan?.kind === "cap") {
            await adminClient.from("campaign_leads")
              .update({ status: "failed", last_sent_at: now.toISOString() })
              .eq("id", cl.id).in("status", ["pending", "in_progress"]);
            console.warn(`RETRY CAP hit: ${leadEmail} failed ${priorRecipientFailures + 1}× on step ${currentStepIndex} → parked as undeliverable`);
          } else if (plan?.kind === "retry" && hasNextAttemptCol) {
            const { error: naErr } = await adminClient.from("campaign_leads")
              .update({ next_attempt_at: new Date(Date.now() + plan.delayMs).toISOString() })
              .eq("id", cl.id);
            if (naErr) console.error(`next_attempt_at update failed for lead ${lead.id}: ${naErr.message}`);
          }
        }
        }; // ── end record() thunk ──

        // ─── Dispatch ───────────────────────────────────────────────────────────
        // Every real attempt (success OR failure) counts toward the invocation cap,
        // incremented BEFORE dispatch so the cap stays exact under parallelism.
        sendAttemptsThisRun++;
        if (esEmpresa(leadDomain)) apuntarEnvioEmpresa(ritmoEmpresa, claveEmpresa, now.getTime());
        if (SEND_CONCURRENCY <= 1) {
          // Sequential — byte-for-byte the original one-at-a-time behaviour.
          // (11-12-2026) Con carriles también aquí se respeta el ritmo y el techo global.
          if (laneRows.length > 0) await esperarRitmo(1);
          const seqResult = await doSend();
          await record(seqResult);
        } else {
          // Flush FIRST if adding this send would break either health guard:
          //  (a) same SENDING DOMAIN already in the batch → keep its inter-send spacing
          //      (recipient-side reputation; no domain ever bursts), OR
          //  (b) this SMTP SERVER already has MAX_CONCURRENT_PER_HOST sends in flight →
          //      protect the server (IONOS) from a burst of simultaneous connections.
          const sendDomain = (account.email || "").split("@")[1]?.toLowerCase() || "";
          const smtpHost = (account.smtp_host || "").toLowerCase();
          if (batchSendDomains.has(sendDomain) || (batchHostCounts[smtpHost] || 0) >= MAX_CONCURRENT_PER_HOST) {
            await flushSendBatch();
          }
          // Parallel — reserve THIS mailbox now (distinct-account invariant: no other
          // lead in the batch can pick it), remember the recipient + sending domain +
          // SMTP server, tally the in-flight caps, and queue the send.
          accountSendsThisTick[account.id] = (accountSendsThisTick[account.id] || 0) + 1;
          batchEmails.add(leadEmail);
          batchSendDomains.add(sendDomain);
          batchHostCounts[smtpHost] = (batchHostCounts[smtpHost] || 0) + 1;
          if (domainLimitEnabled) batchDomainCounts[leadDomain] = (batchDomainCounts[leadDomain] || 0) + 1;
          if (currentStepIndex === 0) batchNewLeads++; else batchFollowups++;
          sendBatch.push({ email: leadEmail, send: doSend, record });
          if (sendBatch.length >= SEND_CONCURRENCY) await flushSendBatch();
        }
      }
      } catch (campErr) {
        // One poisoned campaign (bad data, null field, crypto error…) must not
        // kill the tick for other tenants — log and move on to the next campaign.
        console.error(`Campaign "${(campaign as any)?.name}" (${(campaign as any)?.id}) threw this tick — skipped:`, campErr);
      } finally {
        // Always flush THIS campaign's queued sends before advancing — even if the
        // leads loop threw partway. Their record() closures capture this campaign's
        // `accounts`, so a leftover batch must never leak into the next iteration.
        try { await flushSendBatch(); } catch (fe) { console.error("flush on campaign exit failed:", (fe as Error)?.message || fe); }
        const cn = String((campaign as any)?.name || "?").slice(0, 40);
        tickStats.campaignMs[cn] = (tickStats.campaignMs[cn] || 0) + (Date.now() - tCampaign);
        fase("f_bucle_leads_y_envio"); tFase = 0;
      }
    }

    // Rampa del carril: apunta que HOY ha enviado (una vez al día). Así sube por días enviados, no de calendario.
    if (laneRow && totalSent > 0 && String(laneRow.ramp_day || "").slice(0, 10) !== laneToday()) {
      try { await adminClient.rpc("engine_lane_day", { p_lane: LANE, p_day: laneToday() }); } catch { /* sigue con el ritmo de hoy */ }
    }

    // Resumen de la pasada (se guarda 2 días): duración, envíos, tiempo en SMTP y apuntando, y las
    // campañas que más tiempo se llevaron. Si la tabla no existe, no pasa nada.
    try {
      const topCamp = Object.entries(tickStats.campaignMs).sort((a, b) => b[1] - a[1]).slice(0, 6);
      await adminClient.from("engine_tick_log").insert({
        duration_ms: Date.now() - tickStartMs, attempts: sendAttemptsThisRun, sent: totalSent,
        batches: tickStats.batches, smtp_ms: tickStats.smtpMs, record_ms: tickStats.recordMs,
        stop: tickStats.stop, campaigns: campaigns.length, top_campaigns: Object.fromEntries(topCamp),
        skips: Object.fromEntries(Object.entries(skipStats).sort((a, b) => b[1] - a[1]).slice(0, 30)),
        mix: { ...mixStats, _fases: { ...tickStats.fases, ...(esperaTechoMs ? { espera_techo_ms: esperaTechoMs } : {}) } },
        lane: LANE, rate_per_min: RITMO_MINUTO, global_per_min: globalCeiling || null,
      });
      if (Math.random() < 0.02) await adminClient.from("engine_tick_log").delete().lt("created_at", new Date(Date.now() - 2 * 86_400_000).toISOString());
    } catch { /* sin medición */ }

    return new Response(JSON.stringify({
      success: true, sent: totalSent, followups_sent: followupsSentTotal,
      new_sent: newSentTotal, skipped: totalSkipped,
      campaigns_processed: campaigns.length,
      concurrency: SEND_CONCURRENCY, // active parallel-send level (1 = sequential)
      lane: LANE, rate_per_min: RITMO_MINUTO, global_per_min: globalCeiling || null, stop: tickStats.stop,
    }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    } finally {
      await lock.release();
    }
  } catch (e) {
    console.error("process-campaign-queue error:", e);
    return new Response(JSON.stringify({ error: e.message }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});

// ─── Provider matching helper ───

function getEmailProvider(domain: string): string | null {
  const d = domain.toLowerCase();
  if (d === "gmail.com" || d === "googlemail.com" || d.endsWith(".google.com")) return "google";
  if (d === "outlook.com" || d === "hotmail.com" || d === "live.com" || d === "msn.com") return "microsoft";
  if (d === "yahoo.com" || d === "ymail.com") return "yahoo";
  // For custom domains, check MX pattern (simplified — would need DNS lookup for accuracy)
  return null;
}
