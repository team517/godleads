// LinkedIn (28-11-2026): lo que necesita el apartado /linkedin. Sólo las cuentas de ALLOWED.
// API V2 de Unipile (https://api.unipile.com/v2, sin DSN).
//
//   status                      → ¿hay clave?, cuentas conectadas
//   save_key {api_key}          → la comprueba contra Unipile, la guarda y crea el endpoint de avisos
//   remove_key                  → quita la clave y el endpoint de avisos (las campañas se quedan, paradas)
//   connect_link {reconnect?}   → enlace de Unipile para conectar (o reconectar) una cuenta de LinkedIn
//   sync_accounts               → trae de Unipile las cuentas de LinkedIn y su estado
//   remove_account {id}         → la desconecta en Unipile y la quita de aquí
//   lead_lists                  → listas de leads con enlace de LinkedIn
//   add_leads {campaign_id, list_id? | rows?}  → contactos a una campaña (sin repetir)
//
// La clave nunca vuelve al navegador: sólo se dice si está.
import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { userFromRequest } from "../_shared/cron-auth.ts";
import { publicIdFromUrl, profileUrl } from "../_shared/linkedin.ts";
import { unipile, UnipileError, unipileErrorText, type UnipileConfig } from "../_shared/unipile.ts";
import { saveAccount } from "../_shared/linkedin-db.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

export const ALLOWED = ["hello@onepulso.blog"];
const MAX_ROWS = 5000;
// Lo que avisa Unipile al instante (docs V2: webhooks-realtime-event-types).
const EVENTS = [
  "message.new", "relation.new",
  "account.add", "account.reconnect", "account.remove",
  "account.status.running", "account.status.errored", "account.status.disconnected", "account.status.degraded", "account.status.partial",
];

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
    return data as { api_key: string; webhook_secret: string; webhook_ids: string[]; validated_at: string | null } | null;
  };
  const cfgOf = (s: { api_key: string }): UnipileConfig => ({ apiKey: s.api_key });
  const webhookUrl = `${Deno.env.get("SUPABASE_URL")}/functions/v1/linkedin-webhook?u=${user.id}`;

  const syncAccounts = async (cfg: UnipileConfig) => {
    const items: any[] = [];
    for (let offset = 0; offset < 1000; offset += 100) {
      const page = await unipile<{ data?: any[]; has_more?: boolean }>(cfg, "GET", "/accounts/", { query: { provider: "linkedin", limit: "100", offset: String(offset) } });
      items.push(...(page?.data || []));
      if (!page?.has_more) break;
    }
    const linkedin = items.filter((a) => String(a?.provider || "").toLowerCase() === "linkedin");
    for (const a of linkedin) await saveAccount(admin, cfg, user.id, a);
    const seen = new Set(linkedin.map((a) => a.id));
    const { data: mine } = await admin.from("linkedin_accounts").select("id, unipile_account_id").eq("user_id", user.id);
    for (const m of (mine || []) as { id: string; unipile_account_id: string }[]) {
      if (!seen.has(m.unipile_account_id)) await admin.from("linkedin_accounts").update({ status: "deleted", updated_at: new Date().toISOString() }).eq("id", m.id);
    }
  };

  const dropWebhooks = async (cfg: UnipileConfig, ids: string[]) => {
    for (const id of ids || []) { try { await unipile(cfg, "DELETE", `/webhooks/endpoints/${encodeURIComponent(id)}`); } catch { /* ya no estaba */ } }
  };

  try {
    if (action === "status") {
      const s = await loadSettings();
      const { data: accounts } = await admin.from("linkedin_accounts").select("*").eq("user_id", user.id).neq("status", "deleted").order("created_at");
      return json({ configured: !!s, webhooks: s?.webhook_ids?.length || 0, validated_at: s?.validated_at || null, accounts: accounts || [] });
    }

    if (action === "save_key") {
      const apiKey = String(body?.api_key || "").trim();
      if (apiKey.length < 20 || apiKey.length > 400 || /\s/.test(apiKey)) return json({ error: "La clave no parece una clave de Unipile." }, 400);
      const cfg = { apiKey };
      try {
        await unipile(cfg, "GET", "/accounts/", { query: { limit: "1" } });
      } catch (e) {
        return json({ error: e instanceof UnipileError && (e.status === 401 || e.status === 403)
          ? "Unipile no acepta esa clave. Copia una clave de API de tu aplicación en dashboardv2.unipile.com › API Keys."
          : `No se pudo comprobar con Unipile: ${unipileErrorText(e)}` }, 400);
      }
      const prev = await loadSettings();
      if (prev?.webhook_ids?.length) await dropWebhooks(cfgOf(prev), prev.webhook_ids);
      // Un endpoint de avisos para todas las cuentas de la aplicación; su secreto firma cada aviso.
      let hookId: string | null = null, hookSecret: string | null = null, hookError: string | null = null;
      try {
        const w = await unipile<{ id: string; secret: string }>(cfg, "POST", "/webhooks/endpoints/", {
          json: { url: webhookUrl, trigger_events: EVENTS, description: "Funnyleads · campañas de LinkedIn" },
        });
        hookId = w?.id || null; hookSecret = w?.secret || null;
      } catch (e) { hookError = unipileErrorText(e); }
      const { error } = await admin.from("linkedin_settings").upsert({
        user_id: user.id, dsn: "api.unipile.com", api_key: apiKey, validated_at: new Date().toISOString(),
        webhook_ids: hookId ? [hookId] : [], ...(hookSecret ? { webhook_secret: hookSecret } : {}), updated_at: new Date().toISOString(),
      }, { onConflict: "user_id" });
      if (error) return json({ error: error.message }, 500);
      let accounts = 0;
      try {
        await syncAccounts(cfg);
        const { count } = await admin.from("linkedin_accounts").select("id", { count: "exact", head: true }).eq("user_id", user.id).neq("status", "deleted");
        accounts = count || 0;
      } catch { /* se puede sincronizar luego */ }
      return json({ ok: true, webhooks: hookId ? 1 : 0, webhook_errors: hookError ? [hookError] : [], accounts });
    }

    const settings = await loadSettings();
    if (!settings) return json({ error: "Primero conecta tu clave de Unipile." }, 400);
    const cfg = cfgOf(settings);

    if (action === "remove_key") {
      await dropWebhooks(cfg, settings.webhook_ids);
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
      const base = { expires_on: new Date(Date.now() + 60 * 60_000).toISOString(), redirect_uri: `${origin}/linkedin?unipile=1`, state: user.id };
      const r = await unipile<{ link?: string; url?: string }>(cfg, "POST", "/auth/link", {
        json: reconnect ? { ...base, account_id: reconnect } : { ...base, providers: ["linkedin"] },
      });
      const link = r?.link || r?.url;
      if (!link) return json({ error: "Unipile no ha devuelto el enlace." }, 502);
      return json({ url: link });
    }

    if (action === "sync_accounts") {
      await syncAccounts(cfg);
      const { data: accounts } = await admin.from("linkedin_accounts").select("*").eq("user_id", user.id).neq("status", "deleted").order("created_at");
      return json({ accounts: accounts || [] });
    }

    if (action === "remove_account") {
      const { data: acc } = await admin.from("linkedin_accounts").select("id, unipile_account_id").eq("id", String(body?.id || "")).eq("user_id", user.id).maybeSingle();
      if (!acc) return json({ error: "Cuenta no encontrada." }, 404);
      try { await unipile(cfg, "DELETE", `/accounts/${encodeURIComponent((acc as any).unipile_account_id)}`); } catch (e) {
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
