// LinkedIn (28-11-2026): lo que necesita el apartado /linkedin. Sólo las cuentas de ALLOWED.
//
//   status                      → ¿hay clave?, cuentas conectadas
//   save_key {dsn, api_key}     → la comprueba contra Unipile, la guarda y registra los webhooks
//   remove_key                  → quita la clave y los webhooks (las campañas se quedan, paradas)
//   connect_link {reconnect?}   → enlace de Unipile para conectar (o reconectar) una cuenta de LinkedIn
//   sync_accounts               → trae de Unipile las cuentas de LinkedIn y su estado
//   remove_account {id}         → la desconecta en Unipile y la quita de aquí
//   lead_lists                  → listas de leads con enlace de LinkedIn
//   add_leads {campaign_id, list_id? | rows?}  → contactos a una campaña (sin repetir)
//
// La clave nunca vuelve al navegador: sólo se dice si está y a qué DSN apunta.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { userFromRequest } from "../_shared/cron-auth.ts";
import { normalizeDsn, publicIdFromUrl, profileUrl } from "../_shared/linkedin.ts";
import { unipile, UnipileError, unipileErrorText, type UnipileConfig } from "../_shared/unipile.ts";
import { upsertAccount } from "../_shared/linkedin-db.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

export const ALLOWED = ["hello@onepulso.blog"];
const MAX_ROWS = 5000;

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const user = await userFromRequest(req);
  if (!user) return json({ error: "Unauthorized" }, 401);
  if (!ALLOWED.includes(user.email.toLowerCase())) return json({ error: "Este apartado no está disponible para tu cuenta." }, 403);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const body = await req.json().catch(() => ({}));
  const action = String(body?.action || "");

  const loadSettings = async () => {
    const { data } = await admin.from("linkedin_settings").select("*").eq("user_id", user.id).maybeSingle();
    return data as { dsn: string; api_key: string; webhook_secret: string; webhook_ids: string[]; validated_at: string | null } | null;
  };
  const cfgOf = (s: { dsn: string; api_key: string }): UnipileConfig => ({ dsn: s.dsn, apiKey: s.api_key });
  const webhookUrl = `${Deno.env.get("SUPABASE_URL")}/functions/v1/linkedin-webhook`;

  const syncAccounts = async (cfg: UnipileConfig) => {
    const list = await unipile<{ items: any[] }>(cfg, "GET", "/accounts", { query: { limit: 100 } });
    const items = (list?.items || []).filter((a) => String(a?.type || "").toUpperCase() === "LINKEDIN");
    for (const a of items) await upsertAccount(admin, cfg, user.id, a.id);
    const seen = new Set(items.map((a) => a.id));
    const { data: mine } = await admin.from("linkedin_accounts").select("id, unipile_account_id").eq("user_id", user.id);
    for (const m of (mine || []) as { id: string; unipile_account_id: string }[]) {
      if (!seen.has(m.unipile_account_id)) await admin.from("linkedin_accounts").update({ status: "deleted", updated_at: new Date().toISOString() }).eq("id", m.id);
    }
  };

  try {
    if (action === "status") {
      const s = await loadSettings();
      const { data: accounts } = await admin.from("linkedin_accounts").select("*").eq("user_id", user.id).neq("status", "deleted").order("created_at");
      return json({
        configured: !!s,
        dsn: s?.dsn || null,
        webhooks: s?.webhook_ids?.length || 0,
        validated_at: s?.validated_at || null,
        accounts: accounts || [],
      });
    }

    if (action === "save_key") {
      const dsn = normalizeDsn(body?.dsn);
      const apiKey = String(body?.api_key || "").trim();
      if (!dsn) return json({ error: "El DSN no es válido. Cópialo del panel de Unipile: algo como api8.unipile.com:13851." }, 400);
      if (apiKey.length < 20 || apiKey.length > 300 || /\s/.test(apiKey)) return json({ error: "La clave no parece una clave de Unipile." }, 400);
      const cfg = { dsn, apiKey };
      try {
        await unipile(cfg, "GET", "/accounts", { query: { limit: 1 } });
      } catch (e) {
        return json({ error: e instanceof UnipileError && (e.status === 401 || e.status === 403)
          ? "Unipile no acepta esa clave con ese DSN. Revisa que los dos sean de la misma cuenta."
          : `No se pudo comprobar con Unipile: ${unipileErrorText(e)}` }, 400);
      }
      const prev = await loadSettings();
      // Webhooks anteriores fuera, para no recibir los avisos dos veces.
      if (prev?.webhook_ids?.length) {
        for (const id of prev.webhook_ids) { try { await unipile(cfgOf(prev), "DELETE", `/webhooks/${id}`); } catch { /* ya no estaba */ } }
      }
      const { data: saved, error } = await admin.from("linkedin_settings").upsert({
        user_id: user.id, dsn, api_key: apiKey, validated_at: new Date().toISOString(), webhook_ids: [], updated_at: new Date().toISOString(),
      }, { onConflict: "user_id" }).select("webhook_secret").single();
      if (error) return json({ error: error.message }, 500);
      const secret = (saved as { webhook_secret: string }).webhook_secret;
      const hooks: string[] = [];
      const wanted = [
        { source: "messaging", name: "funnyleads-linkedin-mensajes", events: ["message_received"] },
        { source: "users", name: "funnyleads-linkedin-contactos", events: ["new_relation"] },
        { source: "account_status", name: "funnyleads-linkedin-cuentas" },
      ];
      const hookErrors: string[] = [];
      for (const w of wanted) {
        try {
          const r = await unipile<{ webhook_id: string }>(cfg, "POST", "/webhooks", {
            json: { request_url: webhookUrl, format: "json", headers: [{ key: "Unipile-Auth", value: secret }], ...w },
          });
          if (r?.webhook_id) hooks.push(r.webhook_id);
        } catch (e) { hookErrors.push(`${w.source}: ${unipileErrorText(e)}`); }
      }
      await admin.from("linkedin_settings").update({ webhook_ids: hooks }).eq("user_id", user.id);
      try { await syncAccounts(cfg); } catch { /* se puede sincronizar luego */ }
      return json({ ok: true, dsn, webhooks: hooks.length, webhook_errors: hookErrors });
    }

    const settings = await loadSettings();
    if (!settings) return json({ error: "Primero conecta tu clave de Unipile." }, 400);
    const cfg = cfgOf(settings);

    if (action === "remove_key") {
      for (const id of settings.webhook_ids || []) { try { await unipile(cfg, "DELETE", `/webhooks/${id}`); } catch { /* ya no estaba */ } }
      await admin.from("linkedin_campaigns").update({ status: "paused", updated_at: new Date().toISOString() }).eq("user_id", user.id).eq("status", "active");
      await admin.from("linkedin_settings").delete().eq("user_id", user.id);
      return json({ ok: true });
    }

    if (action === "connect_link") {
      let reconnect: string | null = null;
      if (body?.reconnect) {
        const { data: acc } = await admin.from("linkedin_accounts").select("unipile_account_id").eq("id", String(body.reconnect)).eq("user_id", user.id).maybeSingle();
        if (!acc) return json({ error: "Cuenta no encontrada." }, 404);
        reconnect = (acc as { unipile_account_id: string }).unipile_account_id;
      }
      const origin = /^https?:\/\/[^/]+$/.test(String(body?.origin || "")) ? String(body.origin) : "https://www.funnyleads.com";
      const r = await unipile<{ url: string }>(cfg, "POST", "/hosted/accounts/link", {
        json: {
          type: reconnect ? "reconnect" : "create",
          ...(reconnect ? { reconnect_account: reconnect } : { providers: ["LINKEDIN"] }),
          api_url: `https://${settings.dsn}`,
          expiresOn: new Date(Date.now() + 60 * 60_000).toISOString(),
          notify_url: `${webhookUrl}?auth=${encodeURIComponent(settings.webhook_secret)}`,
          name: user.id,
          success_redirect_url: `${origin}/linkedin?conectado=1`,
          failure_redirect_url: `${origin}/linkedin?conectado=0`,
        },
      });
      if (!r?.url) return json({ error: "Unipile no ha devuelto el enlace." }, 502);
      return json({ url: r.url });
    }

    if (action === "sync_accounts") {
      await syncAccounts(cfg);
      const { data: accounts } = await admin.from("linkedin_accounts").select("*").eq("user_id", user.id).neq("status", "deleted").order("created_at");
      return json({ accounts: accounts || [] });
    }

    if (action === "remove_account") {
      const { data: acc } = await admin.from("linkedin_accounts").select("id, unipile_account_id").eq("id", String(body?.id || "")).eq("user_id", user.id).maybeSingle();
      if (!acc) return json({ error: "Cuenta no encontrada." }, 404);
      try { await unipile(cfg, "DELETE", `/accounts/${(acc as any).unipile_account_id}`); } catch (e) {
        if (!(e instanceof UnipileError && e.status === 404)) return json({ error: `No se pudo desconectar en Unipile: ${unipileErrorText(e)}` }, 502);
      }
      await admin.from("linkedin_campaigns").update({ status: "paused", updated_at: new Date().toISOString() }).eq("account_id", (acc as any).id).eq("status", "active");
      await admin.from("linkedin_accounts").update({ status: "deleted", updated_at: new Date().toISOString() }).eq("id", (acc as any).id);
      return json({ ok: true });
    }

    if (action === "lead_lists") {
      const { data, error } = await admin.rpc("linkedin_lead_lists", { p_user: user.id });
      if (error) return json({ error: error.message }, 500);
      return json({ lists: data || [] });
    }

    if (action === "add_leads") {
      const campaignId = String(body?.campaign_id || "");
      const { data: camp } = await admin.from("linkedin_campaigns").select("id, status").eq("id", campaignId).eq("user_id", user.id).maybeSingle();
      if (!camp) return json({ error: "Campaña no encontrada." }, 404);

      type Row = { url: string; first_name?: string; last_name?: string; company_name?: string; title?: string; lead_id?: string };
      let rows: Row[] = [];
      if (body?.list_id) {
        const { data: leads } = await admin.from("leads").select("id, custom_fields")
          .eq("user_id", user.id).eq("list_id", String(body.list_id)).not("custom_fields->>linkedin_url", "is", null).limit(MAX_ROWS);
        rows = ((leads || []) as { id: string; custom_fields: Record<string, string> }[]).map((l) => ({
          url: l.custom_fields?.linkedin_url || "",
          first_name: l.custom_fields?.first_name, last_name: l.custom_fields?.last_name,
          company_name: l.custom_fields?.company_name, title: l.custom_fields?.title, lead_id: l.id,
        }));
      } else if (Array.isArray(body?.rows)) {
        rows = (body.rows as Row[]).slice(0, MAX_ROWS);
      }
      const clip = (v: unknown, n: number) => { const s = String(v ?? "").replace(/\s+/g, " ").trim(); return s ? s.slice(0, n) : null; };
      let invalid = 0;
      const byId = new Map<string, Record<string, unknown>>();
      for (const r of rows) {
        const pid = publicIdFromUrl(r?.url);
        if (!pid) { invalid++; continue; }
        if (byId.has(pid)) continue;
        byId.set(pid, {
          user_id: user.id, campaign_id: campaignId, public_identifier: pid, linkedin_url: profileUrl(pid),
          first_name: clip(r.first_name, 80), last_name: clip(r.last_name, 80), company_name: clip(r.company_name, 160), title: clip(r.title, 200),
          lead_id: typeof r.lead_id === "string" && /^[0-9a-f-]{36}$/.test(r.lead_id) ? r.lead_id : null,
        });
      }
      // Nadie recibe dos invitaciones: quien ya está en otra campaña tuya (sin acabar mal) no se repite.
      const ids = [...byId.keys()];
      const elsewhere = new Set<string>();
      for (let i = 0; i < ids.length; i += 500) {
        const { data: other } = await admin.from("linkedin_leads").select("public_identifier, campaign_id")
          .eq("user_id", user.id).in("public_identifier", ids.slice(i, i + 500)).neq("campaign_id", campaignId);
        for (const o of (other || []) as { public_identifier: string }[]) elsewhere.add(o.public_identifier);
      }
      const toInsert = [...byId.values()].filter((r) => !elsewhere.has(r.public_identifier as string));
      let added = 0;
      for (let i = 0; i < toInsert.length; i += 500) {
        const { data: ins, error } = await admin.from("linkedin_leads")
          .upsert(toInsert.slice(i, i + 500), { onConflict: "campaign_id,public_identifier", ignoreDuplicates: true }).select("id");
        if (error) return json({ error: error.message }, 500);
        added += (ins || []).length;
      }
      return json({ received: rows.length, added, invalid, duplicates: toInsert.length - added, in_other_campaigns: elsewhere.size });
    }

    return json({ error: "Acción no válida" }, 400);
  } catch (e) {
    return json({ error: unipileErrorText(e) }, e instanceof UnipileError && e.status >= 400 && e.status < 500 ? 400 : 500);
  }
});
