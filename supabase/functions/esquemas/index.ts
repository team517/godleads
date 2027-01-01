// Esquemas de seguimiento (31-12-2026). La web llama con la sesión del usuario y el cron, con su secreto, repasa cada
// minuto. De momento sólo para las cuentas de CUENTAS_ESQUEMAS. Toda la lógica está en _shared/esquemas-motor.ts.
import { createClient } from "npm:@supabase/supabase-js@2.57.2";
import { resolveAiKeyForUser } from "../_shared/ai-key.ts";
import { cronOrServiceAuthorised, unauthorized, userFromRequest } from "../_shared/cron-auth.ts";
import { conEsquemas, CUBO_PDF, MAX_PDF } from "../_shared/esquemas.ts";
import { ACCIONES, type Entorno, repasa } from "../_shared/esquemas-motor.ts";
import { sendSmtpWithAttachments } from "../_shared/smtp.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};
const URL_ = Deno.env.get("SUPABASE_URL")!, SVC = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

/** A trozos: con un PDF entero de una vez se desborda la pila. */
function base64(u8: Uint8Array): string {
  let s = "";
  for (let i = 0; i < u8.length; i += 0x8000) s += String.fromCharCode(...u8.subarray(i, i + 0x8000));
  return btoa(s);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const di = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
  try {
    const b = await req.json().catch(() => ({}));
    const db = createClient(URL_, SVC, { auth: { persistSession: false } });
    const e: Entorno = {
      db,
      ahora: () => Date.now(),
      envia: ({ buzon: z, ...c }) => sendSmtpWithAttachments({
        host: z.smtp_host, port: Number(z.smtp_port) || 587, username: z.smtp_username, password: z.smtp_password, from: z.email, fromName: c.fromName,
        to: c.to, subject: c.subject, body: c.html, attachments: c.attachments, inReplyTo: c.inReplyTo, references: c.references, messageId: c.messageId,
      }),
      baja: async (ruta) => {
        const { data } = await db.storage.from(CUBO_PDF).download(ruta);
        if (!data || data.size > MAX_PDF) return null;
        const u8 = new Uint8Array(await data.arrayBuffer());
        return String.fromCharCode(...u8.slice(0, 5)) === "%PDF-" ? base64(u8) : null;
      },
      ia: async (owner, system, user, json) => {
        const { data } = await db.auth.admin.getUserById(owner);
        const k = await resolveAiKeyForUser(db, owner, data?.user?.email || "");
        if (k === "needs_key" || !k.apiKey) return null;
        const r = await fetch(`${k.baseUrl}/chat/completions`, {
          method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${k.apiKey}` }, signal: AbortSignal.timeout(25_000),
          body: JSON.stringify({ model: k.model, temperature: json ? 0 : 0.5, max_tokens: 600, ...(json ? { response_format: { type: "json_object" } } : {}), messages: [{ role: "system", content: system }, { role: "user", content: user }] }),
        });
        if (!r.ok) { console.error("esquemas ia", r.status); return null; }
        return String((await r.json())?.choices?.[0]?.message?.content || "") || null;
      },
      avisa: async (user_id, title, body, url) => {
        try { await fetch(`${URL_}/functions/v1/send-push`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${SVC}` }, body: JSON.stringify({ user_id, title, body, url }) }); } catch { /* el aviso es un extra */ }
      },
    };
    if (cronOrServiceAuthorised(req, b)) return di(200, { ok: true, ...await repasa(e) });
    const u = await userFromRequest(req);
    if (!u) return unauthorized(cors);
    if (!conEsquemas(u.email)) return di(403, { error: "Los esquemas todavía no están activos en tu cuenta." });
    // El buzón en vivo (IMAP), igual que Seguimiento › Follow-ups: con la sesión de la persona, así sólo ve sus buzones.
    e.buzon = async (que, body) => {
      const r = await fetch(`${URL_}/functions/v1/imap-conversations`, {
        method: "POST", signal: AbortSignal.timeout(que === "search" ? 30_000 : 50_000),
        headers: { "Content-Type": "application/json", Authorization: req.headers.get("Authorization") || "", apikey: req.headers.get("apikey") || Deno.env.get("SUPABASE_ANON_KEY") || "" },
        body: JSON.stringify({ ...body, action: que }),
      });
      const j = await r.json().catch(() => null);
      if (!r.ok || !j || j.error) throw new Error(String(j?.error || r.status));
      return j;
    };
    const accion = Object.hasOwn(ACCIONES, String(b.action)) ? ACCIONES[String(b.action)] : null;
    if (!accion) return di(400, { error: "Acción desconocida" });
    const r = await accion(e, u, b);
    return di(r.status, r.body);
  } catch (x) {
    console.error("esquemas", (x as Error)?.message);
    return di(500, { error: "Algo ha fallado. Prueba otra vez." });
  }
});
