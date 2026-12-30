import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { replaceVariables, detectTemplateLanguage } from "../_shared/personalize.ts";
import { encodeMimeHeaderFolded, foldHeader, hasHtmlMarkup, htmlToPlainText, textToHtmlBody, threadHeaders } from "../_shared/mime-headers.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.2";
import { copiarAEnviados } from "../_shared/imap-append.ts";
import { fixBlockedLinks } from "../_shared/link-guard.ts";
import { assertPublicMailHost } from "../_shared/host-guard.ts";
import { makeBudget, readSmtpReply, sanitizeServerText, withTimeout } from "../_shared/smtp-wire.ts";
import { canResend, INLINE_RETRY_DELAYS_MS, MAX_RETRY_PAYLOAD_B64, sendRetryable } from "../_shared/reply-retry.ts";
import { bytesToBase64, cidsInHtml, dropMissingCidImages, planForwardParts, type StoredAttachment } from "../_shared/forward-parts.ts";

// Presupuesto total de una sesión SMTP (auditoría 06-10-2026).
const SEND_BUDGET_MS = 45_000;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

// replaceVariables lives in _shared/personalize.ts (imported above) — the SAME code the
// campaign engine runs, so a test email renders exactly like the real one.


// textToHtml vive en _shared/mime-headers.ts (textToHtmlBody): decide por separado si el
// cuerpo YA esta maquetado (etiquetas de bloque) y si lleva formato en linea (<b>), para que
// un texto con saltos de linea y negritas conserve los parrafos en vez de llegar todo pegado.
const textToHtml = (text: string): string => textToHtmlBody(text);

// Wrap the final HTML in a real document ONCE. A bare fragment as text/html makes
// clients guess the charset and the mobile scale; the <meta> pair fixes both.
function wrapHtmlDocument(html: string): string {
  const head = html.trimStart();
  if (/^<!doctype/i.test(head) || /^<html[\s>]/i.test(head)) return html;
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body>${html}</body></html>`;
}

function randomString(length: number): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
  let output = "";
  for (let i = 0; i < length; i++) output += alphabet[Math.floor(Math.random() * alphabet.length)];
  return output;
}

// Unsubscribe token (HMAC-signed, same scheme as process-campaign-queue / unsubscribe fn).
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

// Quoted-Printable encoder (RFC 2045) — used by Gmail/Outlook/Apple Mail.
// Universal compatibility, less spam-flagging than 8bit.
function quotedPrintableEncode(input: string): string {
  const bytes = new TextEncoder().encode(input.replace(/\r\n/g, "\n").replace(/\r/g, "\n"));
  let out = "";
  let lineLen = 0;
  const flush = (chunk: string) => {
    if (lineLen + chunk.length > 75) { out += "=\r\n"; lineLen = 0; }
    out += chunk; lineLen += chunk.length;
  };
  for (let i = 0; i < bytes.length; i++) {
    const b = bytes[i];
    if (b === 0x0a) { out += "\r\n"; lineLen = 0; continue; }
    // RFC 2049 §3: never let an encoded line START with "." — SMTP dot-stuffing then grows
    // it past 76 chars and some gateways mishandle it. Encode that one byte.
    if (b === 0x2e && (lineLen === 0 || lineLen + 1 > 75)) { flush("=2E"); continue; }
    if (b === 0x09 || (b >= 0x20 && b <= 0x7e && b !== 0x3d)) {
      flush(String.fromCharCode(b));
    } else {
      flush("=" + b.toString(16).toUpperCase().padStart(2, "0"));
    }
  }
  return out.replace(/[ \t]+(\r\n|$)/g, (m) => {
    const ws = m.replace(/\r\n$/, "");
    const enc = Array.from(ws).map((c) => "=" + c.charCodeAt(0).toString(16).toUpperCase().padStart(2, "0")).join("");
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
  if (/(^|\.)smtp\.gmail\.com$|(^|\.)gmail\.com$|googlemail/.test(normalizedHost)) return { host: "smtp.gmail.com", port: port === 465 ? 465 : 587 };
  if (/office365|outlook|hotmail|live\.com|microsoft/.test(normalizedHost)) return { host: "smtp.office365.com", port: 587 };
  return { host: host.trim(), port };
}

// Body sanitiser. This function also carries HUMAN mail (Unibox replies), where the
// user pastes a formatted answer with their own images and layout — stripping every
// <img> and every inline style silently destroyed that. So: keep <img> whose src is
// https:/cid:/data:image/ (any other scheme is dropped), keep the inline `style`
// attribute, and keep dropping everything genuinely unsafe: script/iframe/object/
// embed, on* handlers, javascript: URLs, plus class/id (they leak nothing useful to
// a mail client and are a tracking surface).
function sanitizeHtmlForDelivery(html: string): string {
  return html
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|iframe|object|embed|svg|video|audio|canvas)[\s\S]*?<\/\1>/gi, "")
    .replace(/<(script|iframe|object|embed|picture|source)[^>]*>/gi, "")
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, '$1="#"')
    // http: también (13-10-2026): muchas firmas antiguas cargan el logo por http y, al reenviar o
    // citar ese correo, la imagen desaparecía.
    .replace(/<img\b[^>]*>/gi, (tag) => {
      const m = tag.match(/\bsrc\s*=\s*("([^"]*)"|'([^']*)'|([^\s>]+))/i);
      const src = (m?.[2] ?? m?.[3] ?? m?.[4] ?? "").trim();
      return /^(?:https?:|cid:|data:image\/)/i.test(src) ? tag : "";
    })
    // width/height se QUEDAN (13-10-2026): son el tamaño de logos y columnas de tabla. Sin ellos un
    // logo de firma reenviado salía a su tamaño real (enorme) y las tablas se descolocaban.
    .replace(/\s(?:class|id|data-[\w-]+|role|dir)=("[^"]*"|'[^']*')/gi, "")
    .replace(/<a\b[^>]*>/gi, (tag) => {
      const href = tag.match(/\bhref\s*=\s*("[^"]*"|'[^']*')/i)?.[1];
      if (!href) return tag;
      const style = tag.match(/\bstyle\s*=\s*("[^"]*"|'[^']*')/i)?.[1];
      return `<a href=${href}${style ? ` style=${style}` : ""}>`;
    })
    // Los <div> se quedan como <div>. Convertirlos en <p> metía bloques (listas, tablas, otros
    // párrafos) DENTRO de un párrafo: HTML inválido que el cliente de correo cierra por su cuenta
    // y deja el correo "todo junto". Se vio reenviando un correo con lista y tabla (18-09-2026).
    .trim();
}

// Make a signature render as a TIGHT block. sanitizeHtmlForDelivery strips inline
// styles, so we can't control spacing with CSS — email clients then apply their
// default ~16px margin to every <p>, blowing the signature apart. Fix structurally:
// collapse paragraph breaks into single <br> line breaks so the block stays compact.
// A signature is the sender's OWN branded HTML (logo, colours, badge pills). Keep it
// RICH — inline styles, images, tables, divs, links — so it lands exactly like the
// in-app preview. Strip ONLY genuinely unsafe bits (scripts, event handlers, forms,
// javascript: urls). This is what makes a branded signature deliver as designed.
function sanitizeSignatureRich(html: string): string {
  return (html || "")
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/<(script|style|iframe|object|embed|form|input|textarea|noscript)[\s\S]*?<\/\1>/gi, "")
    .replace(/<(script|iframe|object|embed|form|input|meta|link|base)[^>]*>/gi, "")
    .replace(/\son\w+\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "")
    .replace(/(href|src)\s*=\s*(["'])\s*javascript:[^"']*\2/gi, '$1="#"')
    .trim();
}

// Gmail (and others) BLOCK `data:` image src in emails, so a base64-embedded logo shows
// broken. Pull those out, rewrite the <img src> to a `cid:` reference, and return the
// images so buildMessage can attach them as multipart/related INLINE parts → the logo
// then renders in every client.
function inlineDataUriImages(html: string): { html: string; inlineImages: { cid: string; mime: string; base64: string }[] } {
  const inlineImages: { cid: string; mime: string; base64: string }[] = [];
  let idx = 0;
  const out = html.replace(/(<img\b[^>]*?\bsrc\s*=\s*)(["'])(data:[^"']+)\2([^>]*>)/gi, (whole, pre, q, dataUri, post) => {
    const m = String(dataUri).match(/^data:([a-z0-9.+/-]+)?(?:;[^,]*)?;base64,(.+)$/i);
    if (!m) return whole;
    idx++;
    const cid = `sig${idx}${randomString(10)}@onepulso.local`;
    inlineImages.push({ cid, mime: (m[1] || "image/png").trim(), base64: m[2].replace(/\s+/g, "") });
    return `${pre}${q}cid:${cid}${q}${post}`;
  });
  return { html: out, inlineImages };
}

function normalizeSignatureHtml(sanitized: string): string {
  let s = (sanitized || "").trim();
  if (!s) return "";
  // Normalize EVERY line-break form (real newlines from a plain-text signature, block
  // ends </p></div>…, and <br>) to \n; strip block OPEN tags but keep inline (<a>…);
  // then one <br> per non-empty line → compact block, no default <p> margins.
  s = s
    .replace(/\r\n?/g, "\n")
    .replace(/<\s*br\s*\/?>/gi, "\n")
    .replace(/<\s*\/\s*(p|div|h[1-6]|li|tr)\s*>/gi, "\n")
    .replace(/<\s*(p|div|h[1-6]|ul|ol|li|table|tbody|tr|td)[^>]*>/gi, "")
    .replace(/\n{2,}/g, "\n")
    .trim();
  return s.split("\n").map((l) => l.trim()).filter(Boolean).join("<br>");
}


function toBase64Utf8(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  return btoa(binary);
}

function wrapMimeBase64(value: string): string {
  const encoded = toBase64Utf8(value);
  return encoded.match(/.{1,76}/g)?.join("\r\n") ?? "";
}

function normalizeMimeText(value: string): string {
  return value.replace(/\r?\n/g, "\r\n");
}

// NOTE: /[\r\n]+/ — NOT /\r?\n/, which does not match a BARE \r. A single \r is
// enough to inject a header on servers that treat it as a line break, and the
// subject here is never CR-collapsed anywhere else, so this is the only guard.
function encodeMimeHeader(value: string): string {
  const normalized = value.replace(/[\r\n]+/g, " ").trim();
  return /[^\x20-\x7E]/.test(normalized) ? `=?UTF-8?B?${toBase64Utf8(normalized)}?=` : normalized;
}

function formatMailbox(name: string | undefined, email: string): string {
  if (!name?.trim()) return email;
  const normalized = name.replace(/[\r\n]+/g, " ").trim();
  return `${/[^\x20-\x7E]/.test(normalized) ? encodeMimeHeader(normalized) : `"${normalized.replace(/(["\\])/g, "\\$1")}"`} <${email}>`;
}

function generateMessageId(domain: string): string {
  const now = new Date();
  const stamp = `${now.getUTCFullYear()}${(now.getUTCMonth() + 1).toString().padStart(2, "0")}${now.getUTCDate().toString().padStart(2, "0")}.${now.getUTCHours().toString().padStart(2, "0")}${now.getUTCMinutes().toString().padStart(2, "0")}${now.getUTCSeconds().toString().padStart(2, "0")}`;
  return `<${stamp}.${randomString(10)}.${randomString(6)}@${domain}>`;
}

function campaignMessageId(campaignId: string, leadId: string, stepIndex: number, domain: string): string {
  const raw = `${campaignId}:${leadId}:${stepIndex}`;
  let hash = 0;
  for (let i = 0; i < raw.length; i++) {
    hash = ((hash << 5) - hash + raw.charCodeAt(i)) | 0;
  }
  const hex = Math.abs(hash).toString(16).padStart(8, "0");
  return `<camp.${hex}.s${stepIndex}@${domain}>`;
}

// Dot-stuff message content per RFC 5321 §4.5.2. The leading "." at position 0 counts
// too (it is the first line of the DATA block): unstuffed, a body starting with "."
// swallows that line — and a lone "." would end DATA early and truncate the message.
function dotStuff(content: string): string {
  return content.replace(/^\./, '..').replace(/\r\n\./g, '\r\n..');
}

async function sendSmtpEmail(
  host: string,
  port: number,
  username: string,
  password: string,
  from: string,
  to: string,
  subject: string,
  body: string,
  opts?: { inReplyTo?: string; references?: string; fromName?: string; messageId?: string; unsubscribeUrl?: string; listUnsubscribeUrl?: string; signatureHtml?: string; quoteHtml?: string; quoteHeader?: string; attachments?: { filename: string; mime: string; base64: string }[]; cc?: string[]; inlineParts?: { cid: string; mime: string; base64: string }[] }
): Promise<{ ok: boolean; error?: string; messageId?: string; raw?: string }> {
  // Plazos (auditoría 06-10-2026): conexión 25 s, cada lectura 20 s, escritura del cuerpo 30 s y
  // un presupuesto total de ~45 s por envío. Sin ellos un servidor mudo colgaba la función y el
  // socket quedaba abierto en cada salida temprana: ahora se cierra SIEMPRE en el finally.
  const endpoint = normalizeSmtpEndpoint(host, port);
  // SSRF: el host/puerto los elige el usuario. Nada de direcciones internas ni puertos que no sean de correo.
  const hostProblem = await assertPublicMailHost(endpoint.host, endpoint.port);
  if (hostProblem) return { ok: false, error: hostProblem };
  const budget = makeBudget(SEND_BUDGET_MS);
  let conn: Deno.Conn | null = null;
  let stage: "connect" | "session" | "after_data" = "connect";
  let messageIdForError: string | undefined;
  try {
    const connecting: Promise<Deno.Conn> = endpoint.port === 465
      ? Deno.connectTls({ hostname: endpoint.host, port: endpoint.port })
      : Deno.connect({ hostname: endpoint.host, port: endpoint.port });
    // Si el plazo vence y la conexión llega después, se cierra en cuanto llegue (no se queda abierta).
    let gaveUp = false;
    connecting.then((c) => { if (gaveUp) { try { c.close(); } catch { /* */ } } }, () => {});
    try { conn = await withTimeout(connecting, budget(25_000), "connect"); } catch (e) { gaveUp = true; throw e; }
    stage = "session";

    const encoder = new TextEncoder();

    // Una respuesta SMTP ENTERA (multilínea incluida): sólo se da por completa cuando el buffer acaba
    // en CRLF y su última línea es "NNN " (ver _shared/smtp-wire.ts). `conn` se relee en cada lectura
    // porque tras STARTTLS pasa a ser otro objeto.
    const readResponse = (): Promise<string> => readSmtpReply(() => conn!, { readMs: 20_000, budget });

    const send = async (cmd: string) => {
      await withTimeout(conn!.write(encoder.encode(cmd + "\r\n")), budget(20_000), "write");
      return await readResponse();
    };

    // El cuerpo se escribe entero (write() puede ser parcial) con su propio plazo de 30 s.
    const writeAll = (data: string) => withTimeout((async () => {
      const encoded = encoder.encode(data);
      let written = 0;
      while (written < encoded.length) written += await conn!.write(encoded.subarray(written));
    })(), budget(30_000), "write body");

    await readResponse(); // greeting

    const fromDomain = from.split("@")[1] || "localhost";
    const fromHeader = formatMailbox(opts?.fromName, from);
    const messageId = opts?.messageId || generateMessageId(fromDomain);

    let rawEnviado = "";
    const buildMessage = () => {
      const normalizedBody = sanitizeHtmlForDelivery(body);
      // Per-account signature (HTML) appended BELOW the message body. Sanitized like
      // the body so it's safe, and mirrored into the plain-text alternative.
      // Signature keeps its RICH HTML (logo/colours/badges) — sanitized for safety only,
      // NOT flattened and NOT run through the strict body sanitizer.
      const sigHtml = sanitizeSignatureRich(opts?.signatureHtml?.trim() || "");
      const normalizedHtml = sigHtml
        ? `${normalizedBody}<br><br>${sigHtml}`
        : normalizedBody;
      // The two alternatives must SAY THE SAME THING: filters compare them, and a
      // text/plain with every link deleted (the old removeUrlsAndTracking pass) next
      // to an HTML part full of live links reads as cloaking. htmlToPlainText already
      // renders each link as `label (href)`.
      const bodyPlain = htmlToPlainText(normalizedBody);
      let plainText = sigHtml
        ? `${bodyPlain}\n\n${htmlToPlainText(sigHtml)}`
        : bodyPlain;
      // QUOTED ORIGINAL (replies only) — what every real mail client does: the answer, the
      // signature, then "El …, X escribió:" + the message being answered. A two-line reply
      // with a lone link from a cold domain, with NO quoted context, is the textbook shape
      // of junk for Gmail; with the quote it reads as the conversation it is. Both
      // alternatives carry the same quote so they keep saying the same thing.
      let htmlWithQuote = normalizedHtml;
      const quoteRaw = (opts?.inReplyTo && opts?.quoteHtml) ? sanitizeHtmlForDelivery(String(opts.quoteHtml)).slice(0, 60_000) : "";
      if (quoteRaw) {
        const header = String(opts?.quoteHeader || "").replace(/[\r\n]+/g, " ").trim().slice(0, 300);
        const escHeader = header.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
        htmlWithQuote = `${normalizedHtml}<br><br>${escHeader ? `<p style="margin:0 0 6px;color:#555555">${escHeader}</p>` : ""}<blockquote style="margin:0 0 0 .8ex;border-left:1px solid #cccccc;padding-left:1ex">${quoteRaw}</blockquote>`;
        const quotedPlain = htmlToPlainText(quoteRaw).split("\n").map((l) => `> ${l}`.trimEnd()).join("\n");
        plainText = `${plainText}\n\n${header ? `${header}\n` : ""}${quotedPlain}`;
      }
      // Human-style boundary, not bot fingerprint
      const boundary = `--==_mimepart_${randomString(16)}_${randomString(12)}`;
      const isReply = !!opts?.inReplyTo;

      const headers = [
        `MIME-Version: 1.0`,
        `Date: ${formatSmtpDate(new Date())}`,
        `Message-ID: ${messageId}`,
        `Subject: ${encodeMimeHeaderFolded(subject)}`,
        `From: ${fromHeader}`,
        // Extra people added to the conversation (Unibox "Añadir persona") go in the
        // SAME "To" so both show together as direct recipients ("los dos mails"),
        // not one in To + one in Cc. Each is also added as an SMTP RCPT below.
        // Folded: a handful of addresses already pass the 998-char hard line limit.
        foldHeader("To", [to, ...(opts?.cc || [])].join(", ")),
        `Reply-To: <${from}>`,
      ];

      // Threading (In-Reply-To + References) built by the shared, tested helper: ids
      // bracketed exactly once, no duplicates, the answered id always last, long chains
      // trimmed from the middle. A 20-message thread's References is one long line — fold it.
      const thread = threadHeaders(opts?.inReplyTo, opts?.references);
      if (thread) {
        headers.push(`In-Reply-To: ${thread.inReplyTo}`);
        headers.push(foldHeader("References", thread.references));
      }

      // Unsubscribe. RFC 8058 one-click REQUIRES an https URI: declaring
      // List-Unsubscribe-Post with only mailto: URIs is invalid, and the old fallback
      // pointed at unsubscribe+<random>@<our domain> — an address that does not exist,
      // so every opt-out attempt hard-bounced onto our own sending reputation.
      // Now we always sign the same HMAC token the engine uses (verified by the
      // /unsubscribe function) and pair it with a REAL mailto to the sender.
      const unsubUrl = opts?.unsubscribeUrl;
      const oneClickUrl = unsubUrl || (!isReply ? opts?.listUnsubscribeUrl : undefined);
      if (oneClickUrl) {
        headers.push(foldHeader("List-Unsubscribe", `<${oneClickUrl}>, <mailto:${from}?subject=unsubscribe>`));
        headers.push(`List-Unsubscribe-Post: List-Unsubscribe=One-Click`);
      } else if (!isReply) {
        // No signing secret available → mailto only, and NO one-click declaration.
        headers.push(`List-Unsubscribe: <mailto:${from}?subject=unsubscribe>`);
      }

      // Visible opt-out link at the bottom, in BOTH alternatives (only when the caller
      // enabled opt-out; the header one-click link above is always signed).
      const plainTextFinal = unsubUrl
        ? `${plainText}\n\nSi no deseas recibir más correos, date de baja aquí: ${unsubUrl}`
        : plainText;
      const htmlFinal = unsubUrl
        ? `${htmlWithQuote}<p style="font-size:12px;color:#888;margin-top:16px">Si no deseas recibir más correos, <a href="${unsubUrl}">date de baja aquí</a>.</p>`
        : htmlWithQuote;

      // Pull base64 data: images (logos) out of the HTML → inline CID parts, then wrap
      // the result in a real HTML document (once; never if it already is one).
      const { html: htmlInlined, inlineImages: dataUriImages } = inlineDataUriImages(htmlFinal);
      // + las imágenes incrustadas del correo reenviado, con su MISMO Content-ID (13-10-2026).
      const inlineImages = [...dataUriImages, ...(opts?.inlineParts || []).filter((p) => p && p.cid && p.base64)];
      const htmlForSend = wrapHtmlDocument(htmlInlined);

      const qpText = quotedPrintableEncode(normalizeMimeText(plainTextFinal));
      const qpHtml = quotedPrintableEncode(normalizeMimeText(htmlForSend));

      // The text/html body is always a multipart/alternative block.
      const altLines = [
        `--${boundary}`,
        "Content-Type: text/plain; charset=UTF-8",
        "Content-Transfer-Encoding: quoted-printable",
        "",
        qpText,
        `--${boundary}`,
        "Content-Type: text/html; charset=UTF-8",
        "Content-Transfer-Encoding: quoted-printable",
        "",
        qpHtml,
        `--${boundary}--`,
      ];

      const b64wrap = (b64: string) => (b64.replace(/[^A-Za-z0-9+/=]/g, "").match(/.{1,76}/g) || []).join("\r\n");

      // Inner block = multipart/alternative, wrapped in multipart/related when the
      // signature has inline (logo) images so they resolve via their Content-ID.
      const relatedB = `--==_related_${randomString(14)}_${randomString(8)}`;
      let innerType: string;
      let innerLines: string[];
      if (inlineImages.length > 0) {
        innerType = `multipart/related; type="multipart/alternative"; boundary="${relatedB}"`;
        innerLines = [
          `--${relatedB}`,
          `Content-Type: multipart/alternative; boundary="${boundary}"`,
          "",
          ...altLines,
        ];
        for (const img of inlineImages) {
          innerLines.push(
            `--${relatedB}`,
            `Content-Type: ${img.mime}`,
            "Content-Transfer-Encoding: base64",
            `Content-ID: <${img.cid}>`,
            "Content-Disposition: inline",
            "",
            b64wrap(img.base64),
          );
        }
        innerLines.push(`--${relatedB}--`);
      } else {
        innerType = `multipart/alternative; boundary="${boundary}"`;
        innerLines = [...altLines];
      }

      const attachments = (opts?.attachments || []).filter((a) => a && a.base64);
      let msgLines: string[];
      if (attachments.length > 0) {
        // multipart/mixed { inner(alternative|related) , attachment* }
        const mixed = `--==_mixed_${randomString(16)}_${randomString(10)}`;
        headers.push(`Content-Type: multipart/mixed; boundary="${mixed}"`);
        msgLines = [
          headers.join("\r\n"),
          "",
          `--${mixed}`,
          `Content-Type: ${innerType}`,
          "",
          ...innerLines,
        ];
        for (const att of attachments) {
          const safeName = encodeMimeHeader(att.filename || "adjunto");
          // Strip CR/LF: the mime type comes straight from the request JSON and lands
          // in a header — unstripped it is a header-injection vector.
          const safeMime = String(att.mime || "application/octet-stream").replace(/[\r\n]/g, "") || "application/octet-stream";
          msgLines.push(
            `--${mixed}`,
            `Content-Type: ${safeMime}; name="${safeName}"`,
            "Content-Transfer-Encoding: base64",
            `Content-Disposition: attachment; filename="${safeName}"`,
            "",
            b64wrap(att.base64),
          );
        }
        msgLines.push(`--${mixed}--`);
      } else {
        headers.push(`Content-Type: ${innerType}`);
        msgLines = [headers.join("\r\n"), "", ...innerLines];
      }
      // Dot-stuff content, then append DATA terminator
      const content = msgLines.join("\r\n");
      rawEnviado = content;   // el mismo correo, sin el punto final, para copiarlo a "Enviados"
      return dotStuff(content) + "\r\n.\r\n";
    };

    // Aviso corto y limpio del servidor (nunca su respuesta cruda).
    const why = (r: string) => sanitizeServerText(r, 160);

    if (endpoint.port !== 465) {
      const resp = await send(`EHLO ${fromDomain}`);
      if (!/STARTTLS/i.test(resp)) {
        return { ok: false, error: "El servidor no ofrece conexión cifrada (TLS); usa el puerto 465 o 587 con STARTTLS" };
      }
      const startTlsResp = await send("STARTTLS");
      if (!startTlsResp.startsWith("220")) return { ok: false, error: `STARTTLS failed: ${why(startTlsResp)}` };
      conn = await withTimeout(Deno.startTls(conn as Deno.TcpConn, { hostname: endpoint.host }), budget(25_000), "STARTTLS");
    }

    const ehloResp = await send(`EHLO ${fromDomain}`);
    if (!ehloResp.startsWith("250")) return { ok: false, error: `EHLO failed: ${why(ehloResp)}` };
    // AUTH sólo viaja por un canal cifrado: 465 ya lo es y en el resto se exige STARTTLS arriba.
    const creds = btoa(`\0${username}\0${password}`);
    const authResp = await send(`AUTH PLAIN ${creds}`);
    if (!authResp.startsWith("235")) return { ok: false, error: `Auth failed: ${why(authResp)}` };

    // Check EVERY step so a rejection is reported accurately instead of a
    // confusing DATA error (or, worse, a false "sent").
    const mailResp = await send(`MAIL FROM:<${from}>`);
    if (!mailResp.startsWith("250")) {
      return { ok: false, error: `El servidor rechazó el remitente (MAIL FROM): ${why(mailResp)}` };
    }
    const rcptResp = await send(`RCPT TO:<${to}>`);
    if (!rcptResp.startsWith("250") && !rcptResp.startsWith("251")) {
      return { ok: false, error: `El servidor rechazó al destinatario (RCPT TO): ${why(rcptResp)}` };
    }
    // Extra CC recipients — best-effort: a bad CC must NOT abort the send to
    // the main recipient (who always gets it).
    for (const c of (opts?.cc || [])) {
      try { const cr = await send(`RCPT TO:<${c}>`); if (!cr.startsWith("25")) console.warn(`CC rechazado ${c}: ${why(cr).slice(0, 80)}`); } catch { console.warn(`CC error RCPT ${c}`); }
    }
    // DATA: el servidor tiene que contestar 354 ANTES de mandarle el mensaje.
    const dataGo = await send("DATA");
    if (!dataGo.startsWith("354")) return { ok: false, error: `El servidor no aceptó DATA: ${why(dataGo)}` };
    const full = buildMessage();
    messageIdForError = messageId;
    stage = "after_data";
    await writeAll(full);
    const dataResp = await readResponse();
    // The reply to the message body itself must be a 250 (possibly multi-line). A bare
    // includes("250") also matched a REJECTION whose text or queue id contained "250".
    const sent = /^250[ -]/m.test(dataResp);
    try { await send("QUIT"); } catch { /* da igual: el correo ya está entregado o rechazado */ }
    return sent ? { ok: true, messageId, raw: rawEnviado } : { ok: false, error: `El servidor no confirmó el envío: ${why(dataResp)}`, messageId };
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    // Tras escribir el cuerpo, un fallo/plazo NO prueba que no saliera: se dice claro.
    if (stage === "after_data") return { ok: false, error: `SMTP error sin confirmar (el correo puede haber salido): ${sanitizeServerText(message, 160)}`, messageId: messageIdForError };
    return { ok: false, error: `SMTP error: ${sanitizeServerText(message, 160)}` };
  } finally {
    try { conn?.close(); } catch { /* ya cerrada */ }
  }
}

let warnedNoUnsubSecret = false;

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const adminClient = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!
    );
    const reqJson = await req.json().catch(() => ({}));

    // Reenvío automático (06-10-2026): fetch-inbox, con la clave de servicio, pide reenviar una
    // respuesta manual que rebotó por la IP de salida. Se reclama la copia guardada (una sola vez:
    // el update sólo pasa de 'armed' a 'used' una vez) y se envía como la mandó su dueño.
    const svcKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    const bearer = authHeader.replace(/^Bearer\s+/i, "");
    let userId: string;
    let input: Record<string, any> = reqJson && typeof reqJson === "object" ? reqJson : {};
    let resendAttempt = 0;
    if (svcKey && bearer === svcKey && typeof input.retry_of === "string") {
      const { data: claimed } = await adminClient.from("reply_retries")
        .update({ status: "used", used_at: new Date().toISOString() })
        .eq("sent_email_id", input.retry_of).eq("status", "armed")
        .select("user_id, payload, attempt").maybeSingle();
      const row = claimed as { user_id: string; payload: Record<string, any>; attempt: number } | null;
      if (!row || !canResend(row.attempt)) {
        return new Response(JSON.stringify({ skipped: true }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      userId = row.user_id;
      input = row.payload || {};
      resendAttempt = row.attempt + 1;
    } else if (svcKey && bearer === svcKey && typeof input.scheduled_id === "string") {
      // Respuesta programada del Unibox (27-11-2026): send-scheduled-replies pide enviar una que ya
      // ha vencido. Se reclama una sola vez (pending → sending) y se envía tal cual la dejó su dueño.
      const { data: claimed } = await adminClient.from("scheduled_replies")
        .update({ status: "sending", updated_at: new Date().toISOString() })
        .eq("id", input.scheduled_id).eq("status", "pending").lte("send_at", new Date().toISOString())
        .select("user_id, payload").maybeSingle();
      const row = claimed as { user_id: string; payload: Record<string, any> } | null;
      if (!row) {
        return new Response(JSON.stringify({ skipped: true }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      userId = row.user_id;
      const { retry_of: _r, scheduled_id: _s, ...saved } = row.payload || {};
      input = saved;
    } else {
      const supabase = createClient(
        Deno.env.get("SUPABASE_URL")!,
        Deno.env.get("SUPABASE_ANON_KEY")!,
        { global: { headers: { Authorization: authHeader } } }
      );
      const { data: { user }, error: authError } = await supabase.auth.getUser();
      if (authError || !user) {
        return new Response(JSON.stringify({ error: "Unauthorized" }), { status: 401, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      userId = user.id;
    }

    const {
      campaign_id: reqCampaignId,
      campaign_step_id: reqCampaignStepId,
      account_id,
      to_email,
      subject,
      body,
      lead_id: reqLeadId,
      custom_fields,
      is_test,
      in_reply_to,
      references,
      include_unsubscribe,
      attachments,
      signature_html,   // rich branded signature (from the Unibox reply)
      quote_html,       // the message being answered, quoted under the reply (Unibox)
      quote_header,     // "El 17 sept 2026 a las 9:13, X <x@y> escribió:"
      cc,               // extra people added to the thread (Unibox "Añadir persona")
      kind,             // "forward" cuando es un reenvío del Unibox
      forwarded_from,   // id del mensaje del Unibox que se reenvía (para enseñarlo en su hilo)
    } = input;
    const isForward = kind === "forward";

    // Auditoría 06-10-2026 (#24): campaign_id / lead_id / campaign_step_id vienen del cuerpo de la
    // petición. Con el service role se leían y se insertaban sin comprobar de quién eran: un usuario
    // podía colgar un envío de la campaña de otro, contar en su cuota o heredar su hilo. Sólo se
    // aceptan los que pertenecen al usuario; si no, se IGNORAN y el envío es manual (como una
    // respuesta del Unibox).
    let campaign_id: string | null = null;
    let campaign_step_id: string | null = null;
    let lead_id: string | null = null;
    if (reqCampaignId && typeof reqCampaignId === "string") {
      const { data: ownCampaign } = await adminClient.from("campaigns").select("id").eq("id", reqCampaignId).eq("user_id", userId).maybeSingle();
      if (ownCampaign) {
        campaign_id = reqCampaignId;
        if (reqCampaignStepId && typeof reqCampaignStepId === "string") {
          const { data: ownStep } = await adminClient.from("campaign_steps").select("id").eq("id", reqCampaignStepId).eq("campaign_id", reqCampaignId).maybeSingle();
          if (ownStep) campaign_step_id = reqCampaignStepId;
        }
      }
    }
    if (reqLeadId && typeof reqLeadId === "string") {
      const { data: ownLead } = await adminClient.from("leads").select("id").eq("id", reqLeadId).eq("user_id", userId).maybeSingle();
      if (ownLead) lead_id = reqLeadId;
    }
    if (!lead_id) campaign_step_id = null; // sin lead propio no hay paso de campaña que continuar

    // Clean the CC list: accept an array or a comma/;-separated string, extract a
    // valid address from each ("Name <a@b.com>" too), dedupe, and drop the main
    // recipient if it slipped in. Invalid entries are simply ignored (never fail).
    const cleanCc: string[] = Array.from(new Set(
      (Array.isArray(cc) ? cc : String(cc || "").split(/[,;]/))
        .map((raw: string) => (String(raw).match(/<\s*([^<>\s]+@[^<>\s]+)\s*>/)?.[1] || String(raw).match(/[^\s<>"@]+@[^\s<>"@]+\.[^\s<>"@]+/)?.[0] || "").trim().toLowerCase())
        .filter((e: string) => /^[^\s<>"@]+@[^\s<>"@]+\.[^\s<>"@]+$/.test(e))
    ));

    // Attachments: [{ filename, mime, base64 }]. Guard total size (~15 MB of
    // base64) so a huge payload can't blow the SMTP DATA / function memory.
    const safeAttachments = Array.isArray(attachments)
      ? attachments
          .filter((a: any) => a && typeof a.base64 === "string" && a.base64.length > 0)
          .map((a: any) => ({
            filename: String(a.filename || "adjunto").slice(0, 200),
            // CR/LF stripped here too (this value reaches a Content-Type header).
            mime: String(a.mime || "application/octet-stream").replace(/[\r\n]/g, "").slice(0, 120) || "application/octet-stream",
            base64: String(a.base64).replace(/\s+/g, ""),
          }))
          .slice(0, 10)
      : [];
    const totalB64 = safeAttachments.reduce((n, a) => n + a.base64.length, 0);
    if (totalB64 > 20_000_000) {
      return new Response(JSON.stringify({ error: "Los adjuntos superan el límite de tamaño (15 MB)." }), {
        status: 413, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Recipient sanitisation. `to_email` can arrive as "Name <email>" or — from older
    // inbox rows where a folded From header was mis-parsed — as just a display name
    // with NO address. Extract a real email; if none and we have a lead_id, use the
    // lead's actual address. Reject clearly otherwise: this is what turned a reply
    // into the cryptic SMTP 500 "command unrecognized" (RCPT TO:<a name>), and it
    // also blocks header injection.
    let cleanTo = String(to_email || "").match(/<\s*([^<>\s]+@[^<>\s]+)\s*>/)?.[1]
      || String(to_email || "").match(/[^\s<>"@]+@[^\s<>"@]+\.[^\s<>"@]+/)?.[0]
      || "";
    if (!cleanTo && lead_id) {
      // Scoped to the caller: adminClient bypasses RLS, and lead_id comes from the request body.
      const { data: leadRow } = await adminClient.from("leads").select("email").eq("id", lead_id).eq("user_id", userId).maybeSingle();
      if (leadRow?.email) cleanTo = leadRow.email;
    }
    cleanTo = cleanTo.trim().toLowerCase();
    if (!/^[^\s<>"@]+@[^\s<>"@]+\.[^\s<>"@]+$/.test(cleanTo)) {
      return new Response(JSON.stringify({ error: `Dirección de destino no válida: "${to_email}". No se pudo determinar un email al que responder.` }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    let resolvedAccountId = account_id as string;
    let resolvedInReplyTo = in_reply_to as string | undefined;
    let resolvedReferences = references as string | undefined;
    let resolvedMessageId: string | undefined;
    let forcedThreadSubject: string | null = null;

    if (campaign_id && lead_id && campaign_step_id) {
      const { data: campaignSteps } = await adminClient
        .from("campaign_steps")
        .select("id")
        .eq("campaign_id", campaign_id)
        .order("step_order", { ascending: true });

      const currentStepIndex = campaignSteps?.findIndex((step) => step.id === campaign_step_id) ?? -1;

      if (currentStepIndex > 0) {
        const { data: previousSent } = await adminClient
          .from("sent_emails")
          .select("account_id, smtp_message_id, subject")
          .eq("campaign_id", campaign_id)
          .eq("lead_id", lead_id)
          .eq("status", "sent")
          .order("sent_at", { ascending: true });

        if (previousSent?.length) {
          resolvedAccountId = previousSent[0].account_id || resolvedAccountId;

          if (!resolvedInReplyTo) {
            const lastSentWithMessageId = [...previousSent].reverse().find((sent: any) => sent.smtp_message_id);
            if (lastSentWithMessageId?.smtp_message_id) {
              resolvedInReplyTo = lastSentWithMessageId.smtp_message_id;
            }
          }

          if (!resolvedReferences) {
            const refs = previousSent
              .map((sent: any) => sent.smtp_message_id)
              .filter(Boolean);
            if (refs.length) {
              resolvedReferences = refs.join(" ");
            }
          }

          const firstSubject = previousSent[0].subject || subject || "";
          const baseSubject = firstSubject.replace(/^(Re:\s*)+/i, "").trim();
          forcedThreadSubject = baseSubject ? `Re: ${baseSubject}` : subject;
        }
      }
    }

    // UNIBOX REPLY THREADING SAFETY NET — a manual reply (no campaign context) that
    // arrives without an In-Reply-To would go out as a brand-new message. Recover the
    // thread server-side: point at the LATEST inbound from this contact that actually
    // has a Message-ID, and build References from its stored chain. Only for non-campaign
    // sends, so a genuine first-touch cold email is never wrongly threaded.
    // Un REENVÍO va a un tercero (un compañero, por ejemplo): recuperar "su" hilo por el
    // destinatario lo colgaría de otra conversación y le cambiaría el asunto por un
    // "Re: <cualquier otra cosa>" — es justo lo que pasó con los reenvíos de TCX del 18-09.
    // El asunto de un reenvío es el que manda el Unibox ("Fwd: …"), siempre.
    if (!campaign_id && !resolvedInReplyTo && cleanTo && !isForward) {
      const { data: lastInbound } = await adminClient
        .from("inbox_messages")
        .select("message_id, ref_chain, subject")
        .eq("user_id", userId)
        .eq("from_email", cleanTo)
        .not("message_id", "is", null)
        .order("received_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      if (lastInbound?.message_id) {
        resolvedInReplyTo = lastInbound.message_id;
        if (!resolvedReferences) {
          resolvedReferences = [lastInbound.ref_chain, lastInbound.message_id].filter(Boolean).join(" ").trim();
        }
        if (lastInbound.subject && !/^\s*re:/i.test(String(subject || ""))) {
          const base = String(lastInbound.subject).replace(/^(Re:\s*)+/i, "").trim();
          if (base) forcedThreadSubject = `Re: ${base}`;
        }
      }
    }

    // Lectura con el service role: las contraseñas SMTP/IMAP ya no son legibles con el JWT del usuario
    // (migración 20261006142000). La pertenencia se sigue exigiendo con eq("user_id", userId).
    const { data: account, error: accError } = await adminClient
      .from("email_accounts")
      .select("*")
      .eq("id", resolvedAccountId)
      .eq("user_id", userId)
      .single();

    if (accError || !account) {
      return new Response(JSON.stringify({ error: "Account not found" }), { status: 404, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // Daily limit applies ONLY to campaign sends. A manual Unibox reply/forward (no
    // campaign_id) is a human answer to a real conversation — it must ALWAYS go out,
    // never blocked by the campaign quota, and it does NOT increment sent_today.
    // A campaign send (manual "send step") still consumes and must respect the mailbox's daily
    // quota. Bug: `sent_today >= daily_limit` did nothing when daily_limit was null, and it never
    // enforced the 30/day hard cap the engine uses — so a warm-up mailbox could be pushed far past
    // its ramp by hand. Enforce the same HARD_DAILY_CAP=30 ceiling here. (Manual Unibox replies
    // have no campaign_id → always allowed, never counted.)
    if (campaign_id) {
      // El límite diario de la cuenta, como el motor (sin techo de plataforma desde el 11-11-2026).
      const effCap = account.daily_limit ?? 15;
      if ((account.sent_today ?? 0) >= effCap) {
        return new Response(JSON.stringify({ error: "Daily sending limit reached for this account" }), { status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
    }

    let fields: Record<string, string> = custom_fields || {};
    // Respuesta manual con {{variables}} (plantillas de la Unibox, 30-12-2026) sin datos del lead en la
    // petición (móvil, respuestas programadas, agente): se buscan aquí, en los leads de este usuario.
    // Sin esto las variables se quedaban en blanco («Hola ,»).
    if (!campaign_id && !isForward && Object.keys(fields).length === 0 && cleanTo && /\{\{\s*[\w.\- ]+\s*\}\}/.test(String(body ?? "") + String(subject ?? ""))) {
      try {
        const { data: leadRow } = await adminClient
          .from("leads").select("custom_fields")
          .eq("user_id", userId).eq("email", cleanTo)
          .order("created_at", { ascending: false }).limit(1).maybeSingle();
        const lf: Record<string, string> = {};
        for (const [k, v] of Object.entries((leadRow?.custom_fields as Record<string, unknown> | null) || {})) {
          if (v != null && typeof v !== "object") lf[k] = String(v);
        }
        if (!String(lf.first_name || lf.firstName || lf.nombre || "").trim()) {
          const { data: inb } = await adminClient
            .from("inbox_messages").select("from_name")
            .eq("user_id", userId).eq("from_email", cleanTo)
            .not("from_name", "is", null).order("received_at", { ascending: false }).limit(1).maybeSingle();
          const nm = String(inb?.from_name || "").replace(/["<>]/g, "").replace(/\S+@\S+/g, "").trim();
          if (nm) {
            const parts = nm.includes(",") ? nm.split(",").map((x) => x.trim()).reverse() : nm.split(/\s+/);
            lf.first_name = (parts[0] || "").split(/\s+/)[0] || "";
            if (!String(lf.last_name || "").trim()) lf.last_name = parts.slice(1).join(" ").trim();
          }
        }
        lf.email = lf.email || cleanTo;
        fields = lf;
      } catch (e) {
        console.warn("send-email: no se pudieron cargar los datos del lead para las variables", e instanceof Error ? e.message : String(e));
      }
    }
    const templateLang = detectTemplateLanguage(body);
    let finalSubject = replaceVariables(subject, fields, templateLang);
    if (forcedThreadSubject) {
      finalSubject = replaceVariables(forcedThreadSubject, fields, templateLang);
    }
    // Enlaces que IONOS enruta por un servidor en lista negra (Spamhaus): el SMTP contesta 250 y el
    // correo no llega nunca ("enviado" sin enviar, 03-10-2026). Se sustituyen por la versión que
    // sí entrega (y se avisa en la respuesta); sin sustituto conocido, se rechaza el envío.
    const guard = fixBlockedLinks(String(body ?? ""));
    const guardedSig = fixBlockedLinks(String(signature_html ?? ""));
    const guardedAccountSig = fixBlockedLinks(String((account as { signature_html?: string | null }).signature_html ?? ""));
    if (guard.blocked.length > 0 || guardedSig.blocked.length > 0) {
      const bad = [...guard.blocked, ...guardedSig.blocked][0];
      return new Response(JSON.stringify({ error: `El correo lleva un enlace que IONOS no entrega (${bad}). Cámbialo antes de enviar: el correo NO ha salido.` }), { status: 422, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    const linkFixes = [...guard.fixes, ...guardedSig.fixes, ...guardedAccountSig.fixes];
    // Un reenvío lleva el correo de OTRA persona tal cual: no se le sustituyen {{variables}} (si las
    // trae, son suyas) ni se le "arreglan" huecos.
    let finalBody = textToHtml((isForward ? guard.text : replaceVariables(guard.text, fields, templateLang)).trim());

    // Reenvío CON TODO (13-10-2026): las imágenes incrustadas (firma, capturas) y los adjuntos del
    // original, como se ven en el Unibox. Sólo del propio usuario; si algo falla, el reenvío sale
    // igual (sin esa parte) y la respuesta lo dice.
    let forwardInline: { cid: string; mime: string; base64: string }[] = [];
    const forwardFiles: { filename: string; mime: string; base64: string }[] = [];
    let forwardSkipped: { name: string; reason: string }[] = [];
    if (isForward && forwarded_from) {
      try {
        const { data: orig } = await adminClient.from("inbox_messages")
          .select("id, user_id, attachments").eq("id", String(forwarded_from)).maybeSingle();
        if (orig && (orig as { user_id: string }).user_id === userId) {
          let atts = Array.isArray((orig as { attachments?: unknown }).attachments) ? (orig as { attachments: StoredAttachment[] }).attachments : [];
          // Sin adjuntos guardados todavía (la sincronización sólo baja el principio del correo):
          // se piden al buzón una vez, igual que hace el Unibox al abrirlo.
          const needsFetch = atts.length === 0 || cidsInHtml(finalBody).some((c) => !atts.some((a) => String(a.cid || "").toLowerCase() === c.toLowerCase()));
          const cronSecret = Deno.env.get("REPORTS_CRON_SECRET") || "";
          if (needsFetch && cronSecret) {
            const ctl = new AbortController();
            const timer = setTimeout(() => ctl.abort(), 25_000);
            try {
              const r = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/inbox-attachments`, {
                method: "POST",
                headers: { "Content-Type": "application/json", Authorization: `Bearer ${Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")}` },
                body: JSON.stringify({ message_id: String(forwarded_from), secret: cronSecret }),
                signal: ctl.signal,
              });
              const j = await r.json().catch(() => null);
              if (Array.isArray(j?.attachments) && j.attachments.length) atts = j.attachments;
            } catch { /* sin respuesta del buzón: se reenvía con lo que haya */ } finally { clearTimeout(timer); }
          }
          const plan = planForwardParts(atts, finalBody, { maxBytes: Math.max(0, 14_000_000 - Math.floor(totalB64 * 0.75)), maxFiles: Math.max(0, 10 - safeAttachments.length) });
          forwardSkipped = plan.skipped;
          const load = async (path: string) => {
            const { data: blob, error } = await adminClient.storage.from("inbox-attachments").download(path);
            if (error || !blob) return null;
            return bytesToBase64(new Uint8Array(await blob.arrayBuffer()));
          };
          for (const a of plan.inline) {
            const b64 = await load(a.path);
            if (b64) forwardInline.push({ cid: a.cid.replace(/[\r\n<>]/g, ""), mime: String(a.mime || "image/png").replace(/[\r\n]/g, ""), base64: b64 });
          }
          for (const a of plan.files) {
            const b64 = await load(a.path);
            if (b64) forwardFiles.push({ filename: String(a.name || "adjunto").slice(0, 200), mime: String(a.mime || "application/octet-stream").replace(/[\r\n]/g, "").slice(0, 120), base64: b64 });
            else forwardSkipped.push({ name: String(a.name || "adjunto"), reason: "sin_guardar" });
          }
        }
      } catch (e) {
        console.warn(`send-email: reenvío sin partes del original: ${(e as Error)?.message || e}`);
      }
      // Una imagen "cid:" que no va en el correo se quita: nunca un icono roto.
      finalBody = dropMissingCidImages(finalBody, forwardInline.map((p) => p.cid));
      forwardInline = forwardInline.filter((p) => finalBody.toLowerCase().includes(`cid:${p.cid.toLowerCase()}`));
    }
    const senderName = [account.first_name, account.last_name].filter(Boolean).join(" ") || undefined;

    if (campaign_id && lead_id && campaign_step_id) {
      const fromDomain = account.email.split("@")[1] || "localhost";
      resolvedMessageId = generateMessageId(fromDomain);
    }

    // Signed one-click unsubscribe URL — the SAME token scheme the engine signs and the
    // /unsubscribe function verifies (b64url("userId:email") + "." + HMAC-SHA256 hex).
    // Built once: `unsubscribeUrl` also adds the VISIBLE opt-out line at the bottom of
    // the message (only when the caller asked for it), while `listUnsubUrl` feeds the
    // List-Unsubscribe header so one-click is never declared with a mailto-only value.
    const unsubSecret = Deno.env.get("UNSUB_SECRET") || Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
    if (!Deno.env.get("UNSUB_SECRET") && !warnedNoUnsubSecret) {
      warnedNoUnsubSecret = true;
      console.warn("send-email: UNSUB_SECRET no está definido; los enlaces de baja se firman con la clave de servicio. Define UNSUB_SECRET.");
    }
    const supabaseUrl = Deno.env.get("SUPABASE_URL") || "";
    let listUnsubUrl: string | undefined;
    if (unsubSecret && supabaseUrl) {
      const token = await makeUnsubToken(userId, cleanTo, unsubSecret);
      listUnsubUrl = `${supabaseUrl}/functions/v1/unsubscribe?t=${token}`;
    }
    // When the caller (campaign send / test) explicitly enables opt-out, always add it
    // (even on threaded follow-ups). Unibox replies simply don't pass the flag.
    const unsubscribeUrl: string | undefined = include_unsubscribe ? listUnsubUrl : undefined;

    const attemptSend = () => sendSmtpEmail(
      account.smtp_host,
      account.smtp_port,
      account.smtp_username,
      account.smtp_password,
      account.email,
      cleanTo,
      finalSubject,
      finalBody,
      {
        inReplyTo: resolvedInReplyTo,
        references: resolvedReferences,
        fromName: senderName,
        messageId: resolvedMessageId,
        unsubscribeUrl,
        listUnsubscribeUrl: listUnsubUrl,
        // Signature (kept RICH): the Unibox reply passes it explicitly; campaign sends
        // fall back to the account's stored signature. Appended server-side, once.
        signatureHtml: guardedSig.text.trim()
          || (campaign_id ? (guardedAccountSig.text.trim() || undefined) : undefined)
          || undefined,
        // Quoted original under the reply — manual replies only, never campaign sends.
        // La cita también pasa por el guardián (22-12-2026): si el lead contestó a un correo con el
        // enlace del evento, ese enlace viaja citado debajo y bastaba para que la respuesta no llegara.
        quoteHtml: !campaign_id && quote_html ? fixBlockedLinks(String(quote_html)).text : undefined,
        quoteHeader: !campaign_id && quote_header ? String(quote_header) : undefined,
        attachments: [...safeAttachments, ...forwardFiles],
        // Extra thread participants — drop the main recipient if it slipped in.
        cc: cleanCc.filter((e) => e !== cleanTo),
        inlineParts: forwardInline,
      }
    );
    // Un fallo pasajero (451 de IONOS, plazo de conexión) se reintenta aquí mismo, sin que quien
    // envía vea un error. Nunca tras "sin confirmar" (podría duplicarse) ni pasado un minuto.
    const sendStart = Date.now();
    let result = await attemptSend();
    for (const wait of INLINE_RETRY_DELAYS_MS) {
      if (result.ok || !sendRetryable(result.error) || Date.now() - sendStart > 60_000) break;
      console.warn(`send-email: reintento tras fallo pasajero (${account.email} → ${cleanTo}): ${String(result.error).slice(0, 120)}`);
      await new Promise((r) => setTimeout(r, wait));
      result = await attemptSend();
    }

    if (!is_test) {
      const { data: sentRow } = await adminClient.from("sent_emails").insert({
        user_id: userId,
        campaign_id: campaign_id || null,
        campaign_step_id: campaign_step_id || null,
        account_id: resolvedAccountId,
        lead_id: lead_id || null,
        to_email: cleanTo,
        subject: finalSubject,
        body: finalBody,
        status: result.ok ? "sent" : "failed",
        sent_at: result.ok ? new Date().toISOString() : null,
        error_message: result.error || null,
        smtp_message_id: result.messageId || resolvedMessageId || null,
        forwarded_from: isForward && forwarded_from ? String(forwarded_from) : null,
      }).select("id").maybeSingle();

      // Respuesta manual enviada: se guarda lo pedido para poder reenviarla tal cual si rebota por
      // la IP de salida (fetch-inbox → reenvío automático). Sin adjuntos grandes; 3 días como mucho.
      const sentId = (sentRow as { id?: string } | null)?.id;
      if (result.ok && !campaign_id && sentId && canResend(resendAttempt) && totalB64 <= MAX_RETRY_PAYLOAD_B64) {
        const { retry_of: _drop, ...payload } = input;
        const { error: armErr } = await adminClient.from("reply_retries").insert({ sent_email_id: sentId, user_id: userId, payload, attempt: resendAttempt });
        if (armErr) console.warn(`reply_retries: ${armErr.message}`);
        await adminClient.from("reply_retries").delete().lt("created_at", new Date(Date.now() - 3 * 86400_000).toISOString());
      }

      // Copia en la carpeta "Enviados" del buzón: así quien abra esa cuenta desde Outlook, el
      // móvil o el correo de IONOS ve lo que se respondió desde el Unibox (24-09-2026). Nunca
      // hace fallar el envío: el correo ya salió, esto es sólo la copia.
      // SSRF: el host IMAP también lo elige el usuario; si no es público, simplemente no se copia.
      const imapProblem = result.ok && result.raw && account.imap_host ? await assertPublicMailHost(account.imap_host, account.imap_port || 993) : null;
      if (imapProblem) console.warn(`No se copia a Enviados (${account.email}): ${imapProblem}`);
      if (result.ok && result.raw && account.imap_host && account.imap_password && !imapProblem) {
        try {
          const copia = await copiarAEnviados(
            { host: account.imap_host, port: account.imap_port, user: account.imap_username || account.email, pass: account.imap_password },
            result.raw,
          );
          if (!copia.ok) console.warn(`No se pudo copiar a Enviados (${account.email}): ${copia.motivo} ${copia.detalle || ""}`);
        } catch (e) {
          console.warn(`No se pudo copiar a Enviados (${account.email}):`, (e as Error).message);
        }
      }

      if (result.ok && campaign_id) {
        // Only CAMPAIGN sends consume the daily quota. A manual Unibox reply/forward
        // (no campaign_id) must NOT increment sent_today — replies have no limit.
        // Atomic increment (avoids stale read-modify-write across the daily reset).
        await adminClient.rpc("increment_account_sent", { p_account_id: resolvedAccountId });
      }
    }

    if (!result.ok) {
      return new Response(JSON.stringify({ error: result.error }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    return new Response(JSON.stringify({ success: true, message: "Email sent successfully", messageId: result.messageId || resolvedMessageId || null, link_fixes: linkFixes, ...(isForward ? { forward_parts: { images: forwardInline.length, files: forwardFiles.length, skipped: forwardSkipped } } : {}) }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
  } catch (e) {
    console.error("send-email error:", e);
    const message = e instanceof Error ? e.message : String(e);
    return new Response(JSON.stringify({ error: message }), { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});
