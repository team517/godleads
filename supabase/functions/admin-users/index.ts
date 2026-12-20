import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.2";
import { sendSmtpReply, sendSmtpWithAttachments } from "../_shared/smtp.ts";
import { zonedMidnightIso } from "../_shared/engine-scale.ts";
import { jsPDF } from "https://esm.sh/jspdf@2.5.1";
import { buildCopyDoc } from "../_shared/report/buildCopyPdf.ts";
import { ONEPULSO_LOGO_WHITE_DATAURL, ONEPULSO_LOGO_RATIO } from "../_shared/report/onepulsoLogoWhite.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const supabase = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    { auth: { persistSession: false } }
  );

  try {
    // Authenticate caller
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) throw new Error("No authorization header");
    const token = authHeader.replace("Bearer ", "");
    const { data: userData, error: userError } = await supabase.auth.getUser(token);
    if (userError) throw new Error(`Auth error: ${userError.message}`);
    const caller = userData.user;
    if (!caller) throw new Error("Not authenticated");

    // Verify access: full admin, OR a limited "client manager" (profiles.is_client_manager)
    // who can ONLY manage clients — not the full admin panel (users list / Stripe / roles).
    const { data: roleData } = await supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", caller.id)
      .single();
    const isAdmin = roleData?.role === "admin";
    const { data: callerProfile } = await supabase
      .from("profiles")
      .select("is_client_manager")
      .eq("user_id", caller.id)
      .single();
    const AGENCY_EMAILS = new Set(["hello@onepulso.blog", "support@onepulso.online", "equipo@onepulso.online"]);
    // El correo de la lista sólo cuenta si está CONFIRMADO: si no, quien se registrase con una de
    // esas direcciones (sin poder abrir su buzón) entraría como gestor de clientes.
    const agencyEmailVerified = !!(caller.email_confirmed_at || caller.confirmed_at)
      && AGENCY_EMAILS.has((caller.email || "").toLowerCase());
    const isManager = !!callerProfile?.is_client_manager || agencyEmailVerified;
    // A (non-admin) manager may only act on CLIENT accounts (users with allowed_routes). Without
    // this, update_client let a manager reset the ADMIN's password (full takeover) and the
    // read actions exposed any tenant's campaign copy / reports.
    const assertManagerTargetIsClient = async (targetUserId: string) => {
      if (isAdmin) return;
      if (targetUserId === caller.id) return;
      const { data: tgt } = await supabase.from("profiles").select("allowed_routes").eq("user_id", targetUserId).single();
      if (!tgt?.allowed_routes || (tgt.allowed_routes as string[]).length === 0) throw new Error("Forbidden: managers can only act on client accounts");
    };
    if (!isAdmin && !isManager) throw new Error("Forbidden: admin only");

    const body = await req.json().catch(() => ({}));
    const action = body.action || "list";

    // A client manager is restricted to client CRUD — never the full-admin actions.
    // NOTE: "delete" is deliberately NOT here — only a full admin can delete clients.
    // A client-manager (e.g. support@) can create/edit/list clients + campaigns, not delete.
    const MANAGER_ACTIONS = new Set(["list_clients", "create_user", "update_client", "list_client_accounts", "list_client_reports", "create_client_campaign", "client_campaign_copy", "send_copy"]);
    if (!isAdmin && !MANAGER_ACTIONS.has(action)) throw new Error("Forbidden: admin only");

    if (action === "list") {
      // TODOS los usuarios: equipo, clientes creados por la agencia y registros propios. Antes se
      // ocultaban los clientes y una lista fija de correos, y el plan se preguntaba a Stripe uno a
      // uno (sin clave en el servidor salía siempre "sin suscripción"). El plan sale ahora de
      // user_entitlements, que es lo que escribe el webhook de Stripe.
      const authList: any[] = [];
      for (let page = 1; page <= 50; page++) {
        const { data, error: authErr } = await supabase.auth.admin.listUsers({ page, perPage: 1000 });
        if (authErr) throw new Error(`List users error: ${authErr.message}`);
        const lote = data?.users || [];
        authList.push(...lote);
        if (lote.length < 1000) break;
      }

      const [{ data: profiles }, { data: roles }, { data: ents }, { data: clientRows }, { data: campRows }] = await Promise.all([
        supabase.from("profiles").select("user_id, full_name, company_name, contact_email, allowed_routes, is_client_manager, lead_finder_enabled"),
        supabase.from("user_roles").select("user_id, role"),
        supabase.from("user_entitlements").select("*"), // «*»: granted_free puede no existir aún
        supabase.from("clients").select("owner_user_id").is("archived_at", null),
        supabase.from("campaigns").select("id, user_id, name, status, created_at"),
      ]);
      // Campañas de cada usuario, y cuántos correos ha mandado HOY cada campaña activa (así se
      // ve si "activa" de verdad está enviando). Día de Madrid, como el motor.
      const hoyIso = zonedMidnightIso(new Date(), "Europe/Madrid");
      const activas = (campRows || []).filter((c: any) => c.status === "active");
      const enviadosHoy = new Map<string, number>();
      await Promise.all(activas.map(async (c: any) => {
        const { count } = await supabase.from("sent_emails").select("id", { count: "exact", head: true })
          .eq("campaign_id", c.id).gte("sent_at", hoyIso);
        enviadosHoy.set(c.id, count || 0);
      }));
      const ORDEN: Record<string, number> = { active: 0, paused: 1, draft: 2 };
      const campMap = new Map<string, any[]>();
      for (const c of campRows || []) {
        const lista = campMap.get((c as any).user_id) || [];
        lista.push({ id: c.id, name: c.name, status: c.status, created_at: c.created_at, sent_today: enviadosHoy.get(c.id) ?? null });
        campMap.set((c as any).user_id, lista);
      }
      for (const lista of campMap.values()) {
        lista.sort((a, b) => ((ORDEN[a.status] ?? 3) - (ORDEN[b.status] ?? 3)) || String(b.created_at).localeCompare(String(a.created_at)));
      }
      const profileMap = new Map((profiles || []).map((p: any) => [p.user_id, p]));
      const roleMap = new Map((roles || []).map((r: any) => [r.user_id, r.role]));
      const entMap = new Map((ents || []).map((e: any) => [e.user_id, e]));
      const clientCount = new Map<string, number>();
      for (const c of clientRows || []) clientCount.set((c as any).owner_user_id, (clientCount.get((c as any).owner_user_id) || 0) + 1);

      const { data: leadCounts } = await supabase.rpc("admin_lead_counts") as any;
      const leadCountMap = new Map((leadCounts || []).map((lc: any) => [lc.user_id, Number(lc.count) || 0]));
      const { data: accountCounts } = await supabase.rpc("admin_account_counts") as any;
      const accountCountMap = new Map((accountCounts || []).map((ac: any) => [ac.user_id, Number(ac.count) || 0]));

      const users = authList.map((u: any) => {
        const p: any = profileMap.get(u.id) || {};
        const e: any = entMap.get(u.id) || null;
        return {
          id: u.id,
          email: u.email || "",
          created_at: u.created_at,
          last_sign_in_at: u.last_sign_in_at || null,
          email_confirmed: !!(u.email_confirmed_at || u.confirmed_at),
          provider: u.app_metadata?.provider || null,
          full_name: p.full_name || u.user_metadata?.full_name || null,
          company_name: p.company_name || null,
          contact_email: p.contact_email || null,
          role: roleMap.get(u.id) || "client",
          is_client_manager: !!p.is_client_manager,
          allowed_routes: Array.isArray(p.allowed_routes) ? p.allowed_routes : null,
          lead_finder_enabled: !!p.lead_finder_enabled,
          leads_count: leadCountMap.get(u.id) || 0,
          accounts_count: accountCountMap.get(u.id) || 0,
          clients_count: clientCount.get(u.id) || 0,
          campaigns: campMap.get(u.id) || [],
          plan: {
            tier: e?.tier || "free",
            status: e?.status || "inactive",
            current_period_end: e?.current_period_end || null,
            stripe_customer_id: e?.stripe_customer_id || null,
            granted_free: !!e?.granted_free,
          },
        };
      }).sort((a: any, b: any) => String(b.created_at).localeCompare(String(a.created_at)));

      return new Response(JSON.stringify({ users }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "delete") {
      const targetUserId = body.user_id;
      if (!targetUserId) throw new Error("user_id required");
      if (targetUserId === caller.id) throw new Error("Cannot delete yourself");
      // A client manager may only delete CLIENT accounts (users with allowed_routes) — never
      // an admin or a regular user.
      if (!isAdmin) {
        const { data: tgt } = await supabase.from("profiles").select("allowed_routes").eq("user_id", targetUserId).single();
        if (!tgt?.allowed_routes || (tgt.allowed_routes as string[]).length === 0) throw new Error("Forbidden: managers can only delete clients");
      }

      const { error: delErr } = await supabase.auth.admin.deleteUser(targetUserId);
      if (delErr) throw new Error(`Delete error: ${delErr.message}`);
      
      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "set_role") {
      const targetUserId = body.user_id;
      const newRole = body.role;
      if (!targetUserId || !newRole) throw new Error("user_id and role required");
      if (!["admin", "client"].includes(newRole)) throw new Error("Invalid role");
      if (targetUserId === caller.id) throw new Error("Cannot change your own role");

      const { error: upsertErr } = await supabase
        .from("user_roles")
        .update({ role: newRole })
        .eq("user_id", targetUserId);
      if (upsertErr) throw new Error(`Role update error: ${upsertErr.message}`);

      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "create_user") {
      const { email, password, full_name, company_name, allowed_routes, logo_url, brand_color,
        report_enabled, report_from_account_id, report_low_contacts_threshold, report_to_email } = body;
      if (!email || !password) throw new Error("email and password required");

      const { data: newUser, error: createErr } = await supabase.auth.admin.createUser({
        email,
        password,
        email_confirm: true,
        user_metadata: { full_name: full_name || "" },
      });
      if (createErr) throw new Error(`Create user error: ${createErr.message}`);

      // Set the client's profile: access (allowed_routes) + branding + report config.
      if (newUser?.user) {
        // La contraseña NO se guarda en profiles: Supabase sólo guarda su huella cifrada. El cliente
        // elige la suya con el enlace de /restablecer que le llega en el correo de acceso.
        const upd: Record<string, unknown> = {};
        if (full_name) upd.full_name = full_name;
        if (company_name) upd.company_name = company_name;
        if (allowed_routes && allowed_routes.length > 0) upd.allowed_routes = allowed_routes;
        if (logo_url !== undefined) upd.logo_url = logo_url || null;
        if (brand_color !== undefined) upd.brand_color = brand_color || null;
        if (report_enabled !== undefined) upd.report_enabled = !!report_enabled;
        if (report_from_account_id !== undefined) upd.report_from_account_id = report_from_account_id || null;
        if (report_low_contacts_threshold !== undefined) upd.report_low_contacts_threshold = Number(report_low_contacts_threshold) || 200;
        if (report_to_email !== undefined) upd.report_to_email = report_to_email || null;
        if (Object.keys(upd).length > 0) {
          await supabase.from("profiles").update(upd).eq("user_id", newUser.user.id);
        }
      }

      return new Response(JSON.stringify({ success: true, user_id: newUser?.user?.id }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Plan regalado. Si la columna granted_free aún no existe (migración sin aplicar), se guarda sin ella.
    const regalarPlan = async (row: Record<string, unknown>) => {
      let { error } = await supabase.from("user_entitlements").upsert(row, { onConflict: "user_id" });
      if (error && /granted_free/i.test(error.message)) {
        const { granted_free: _g, ...sin } = row;
        ({ error } = await supabase.from("user_entitlements").upsert(sin, { onConflict: "user_id" }));
      }
      return error;
    };

    // Cuenta de prueba GRATIS (04-12-2026), solo admin: usuario ya confirmado (puede entrar con su
    // contraseña al momento) y el plan elegido regalado unos días. Sin cliente de Stripe: nunca se cobra.
    // La contraseña NO se guarda en ningún sitio (solo la tiene Supabase Auth, cifrada).
    if (action === "create_trial_account") {
      const email = String(body.email || "").trim().toLowerCase();
      const password = String(body.password || "");
      const tier = String(body.tier || "");
      const days = Math.round(Number(body.days) || 0);
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Correo no válido");
      if (password.length < 6) throw new Error("La contraseña necesita al menos 6 caracteres");
      if (!["starter", "growth", "scale"].includes(tier)) throw new Error("Plan no válido");
      if (days < 1 || days > 365) throw new Error("Duración entre 1 y 365 días");

      const { data: created, error: createErr } = await supabase.auth.admin.createUser({
        email, password, email_confirm: true,
        user_metadata: { full_name: String(body.full_name || "").trim(), cuenta_prueba: true },
      });
      if (createErr) {
        if (/already|registered|exists/i.test(createErr.message)) throw new Error("Ya existe una cuenta con ese correo: búscala en la lista y usa «Plan gratis» en su ficha.");
        throw new Error(`No se pudo crear la cuenta: ${createErr.message}`);
      }
      const uid = created!.user!.id;
      if (body.full_name) await supabase.from("profiles").update({ full_name: String(body.full_name).trim() }).eq("user_id", uid);
      const until = new Date(Date.now() + days * 86400_000).toISOString();
      const entErr = await regalarPlan({
        user_id: uid, tier, status: "active", granted_free: true, current_period_end: until,
        stripe_customer_id: null, stripe_subscription_id: null, updated_at: new Date().toISOString(),
      });
      if (entErr) throw new Error(`Cuenta creada, pero no se pudo dar el plan: ${entErr.message}`);
      return new Response(JSON.stringify({ success: true, user_id: uid, tier, until }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Buscador de contactos (16-12-2026): activarlo o quitarlo a una cuenta. Solo admin (no está en
    // MANAGER_ACTIONS); la columna la protege un disparador, así que el usuario no se lo pone solo.
    if (action === "set_lead_finder") {
      const uid = String(body.user_id || "");
      if (!uid) throw new Error("user_id required");
      const { error } = await supabase.from("profiles").update({ lead_finder_enabled: !!body.enabled }).eq("user_id", uid);
      if (error) throw new Error(`No se pudo guardar: ${error.message}`);
      return new Response(JSON.stringify({ success: true }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // Dar o quitar un plan gratis a una cuenta que ya existe. Nunca toca a quien paga por Stripe.
    if (action === "grant_plan") {
      const uid = String(body.user_id || "");
      const tier = String(body.tier || "");
      if (!uid) throw new Error("user_id required");
      const { data: ent } = await supabase.from("user_entitlements").select("*").eq("user_id", uid).maybeSingle();
      if (ent?.stripe_customer_id && ["active", "trialing", "past_due"].includes(String(ent.status))) {
        throw new Error("Esta cuenta paga por Stripe: cambia su plan desde Stripe, no aquí.");
      }
      if (tier === "free") {
        const error = await regalarPlan({ user_id: uid, tier: "free", status: "inactive", granted_free: false, current_period_end: null, updated_at: new Date().toISOString() });
        if (error) throw new Error(error.message);
        return new Response(JSON.stringify({ success: true }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
      }
      const days = Math.round(Number(body.days) || 0);
      if (!["starter", "growth", "scale"].includes(tier)) throw new Error("Plan no válido");
      if (days < 1 || days > 365) throw new Error("Duración entre 1 y 365 días");
      const until = new Date(Date.now() + days * 86400_000).toISOString();
      const error = await regalarPlan({
        user_id: uid, tier, status: "active", granted_free: true, current_period_end: until,
        stripe_customer_id: null, stripe_subscription_id: null, updated_at: new Date().toISOString(),
      });
      if (error) throw new Error(error.message);
      return new Response(JSON.stringify({ success: true, until }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    // Create a full campaign (steps + variants + leads) INSIDE a client's account, as a draft.
    if (action === "create_client_campaign") {
      const { client_user_id, name, options, steps, leads } = body;
      if (!client_user_id) throw new Error("client_user_id requerido");
      // Target must be a real client of this manager (has allowed_routes, not staff).
      const { data: tgt } = await supabase.from("profiles").select("allowed_routes, is_client_manager").eq("user_id", client_user_id).single();
      if (!tgt?.allowed_routes || (tgt.allowed_routes as string[]).length === 0 || tgt.is_client_manager) {
        throw new Error("El destino no es un cliente válido");
      }

      const opt = options || {};
      const { data: camp, error: campErr } = await supabase.from("campaigns").insert({
        user_id: client_user_id,
        name: String(name || "Nueva campaña").slice(0, 200),
        status: "draft",
        stop_on_reply: opt.stop_on_reply !== false,
        first_email_text_only: !!opt.first_email_text_only,
        text_only_emails: !!opt.text_only_emails,
        break_thread_after: Number.isFinite(opt.break_thread_after) ? Math.max(0, Math.floor(opt.break_thread_after)) : 0,
        include_unsubscribe: !!opt.include_unsubscribe,
        ab_test_enabled: Array.isArray(steps) && steps.some((s: any) => Array.isArray(s.variants) && s.variants.length > 0),
      }).select("id").single();
      if (campErr || !camp) throw new Error(`No se pudo crear la campaña: ${campErr?.message}`);
      const campaignId = camp.id;

      // Steps (+ variants + per-step delay). Drop empty steps/variants so nothing
      // broken reaches the campaign.
      const stepRows = (Array.isArray(steps) ? steps : [])
        .filter((s: any) => String(s?.subject || "").trim() && String(s?.body || "").trim())
        .map((s: any, i: number) => ({
          campaign_id: campaignId,
          step_order: i,
          subject: String(s?.subject || "").trim().slice(0, 500),
          body: String(s?.body || ""),
          delay_days: Math.max(0, Math.floor(Number(s?.delay_days) || 0)),
          variants: (Array.isArray(s?.variants) ? s.variants : [])
            .filter((v: any) => String(v?.subject || "").trim() && String(v?.body || "").trim())
            .map((v: any) => ({ subject: String(v?.subject || "").trim().slice(0, 500), body: String(v?.body || "") })),
        }));
      if (stepRows.length === 0) throw new Error("La campaña no tiene ningún mensaje válido");
      const { error: stepErr } = await supabase.from("campaign_steps").insert(stepRows);
      if (stepErr) throw new Error(`No se pudieron crear los steps: ${stepErr.message}`);

      // Leads: dedup by email; the BEFORE INSERT trigger silently skips blocklisted ones.
      let addedLeads = 0;
      const rawLeads = Array.isArray(leads) ? leads : [];
      const seen = new Set<string>();
      const clean = rawLeads
        .map((l: any) => ({ email: String(l?.email || "").trim().toLowerCase(), custom_fields: (l?.custom_fields && typeof l.custom_fields === "object") ? l.custom_fields : {} }))
        .filter((l) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(l.email) && !seen.has(l.email) && seen.add(l.email));

      for (let i = 0; i < clean.length; i += 500) {
        const batch = clean.slice(i, i + 500).map((l) => ({ user_id: client_user_id, email: l.email, custom_fields: l.custom_fields, is_campaign_only: true }));
        const { data: ins } = await supabase.from("leads").insert(batch).select("id");
        const ids = (ins || []).map((d: any) => d.id);
        if (ids.length) {
          await supabase.from("campaign_leads").upsert(
            ids.map((id: string) => ({ campaign_id: campaignId, lead_id: id })),
            { onConflict: "campaign_id,lead_id", ignoreDuplicates: true },
          );
          addedLeads += ids.length;
        }
      }

      return new Response(JSON.stringify({ success: true, campaign_id: campaignId, steps: stepRows.length, leads: addedLeads, leads_submitted: clean.length }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "list_clients") {
      const { data: authUsers } = await supabase.auth.admin.listUsers({ perPage: 1000 });
      const { data: profiles } = await supabase
        .from("profiles")
        .select("user_id, full_name, company_name, allowed_routes, logo_url, brand_color, created_at, is_client_manager, report_enabled, report_from_account_id, report_low_contacts_threshold, report_to_email, ai_reply_enabled, ai_reply_prompt, ai_reply_calendar_url, ai_reply_mode, onboarding_slug, onboarding_status, paused_by_admin_at");
      const pMap = new Map((profiles || []).map((p: any) => [p.user_id, p]));
      const clients = (authUsers?.users || [])
        .map((u: any) => {
          const p: any = pMap.get(u.id);
          if (!p || !p.allowed_routes || p.allowed_routes.length === 0) return null;
          if (p.is_client_manager) return null; // a client manager is staff, not a client
          return {
            paused_by_admin_at: p.paused_by_admin_at ?? null,
            id: u.id, email: u.email, created_at: u.created_at,
            full_name: p.full_name, company_name: p.company_name,
            allowed_routes: p.allowed_routes, logo_url: p.logo_url, brand_color: p.brand_color,
            report_enabled: !!p.report_enabled,
            report_from_account_id: p.report_from_account_id || null,
            report_low_contacts_threshold: p.report_low_contacts_threshold ?? 200,
            report_to_email: p.report_to_email || null,
            ai_reply_enabled: !!p.ai_reply_enabled,
            ai_reply_prompt: p.ai_reply_prompt || "",
            ai_reply_calendar_url: p.ai_reply_calendar_url || "",
            ai_reply_mode: p.ai_reply_mode || "rules",
            onboarding_slug: p.onboarding_slug || "",
            onboarding_status: Array.isArray(p.onboarding_status) ? p.onboarding_status : [],
          };
        })
        .filter(Boolean);
      return new Response(JSON.stringify({ clients }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "update_client") {
      const { user_id, allowed_routes, company_name, full_name, logo_url, brand_color, password,
        report_enabled, report_from_account_id, report_low_contacts_threshold, report_to_email,
        ai_reply_enabled, ai_reply_prompt, ai_reply_calendar_url, ai_reply_mode,
        onboarding_slug, onboarding_status } = body;
      if (!user_id) throw new Error("user_id required");
      await assertManagerTargetIsClient(user_id);
      const upd: Record<string, unknown> = {};
      if (allowed_routes !== undefined) upd.allowed_routes = allowed_routes || null;
      if (company_name !== undefined) upd.company_name = company_name || null;
      if (full_name !== undefined) upd.full_name = full_name || null;
      if (logo_url !== undefined) upd.logo_url = logo_url || null;
      if (brand_color !== undefined) upd.brand_color = brand_color || null;
      if (report_enabled !== undefined) upd.report_enabled = !!report_enabled;
      if (report_from_account_id !== undefined) upd.report_from_account_id = report_from_account_id || null;
      if (report_low_contacts_threshold !== undefined) upd.report_low_contacts_threshold = Number(report_low_contacts_threshold) || 200;
      if (report_to_email !== undefined) upd.report_to_email = report_to_email || null;
      if (ai_reply_enabled !== undefined) upd.ai_reply_enabled = !!ai_reply_enabled;
      if (ai_reply_prompt !== undefined) upd.ai_reply_prompt = ai_reply_prompt || null;
      if (ai_reply_calendar_url !== undefined) upd.ai_reply_calendar_url = ai_reply_calendar_url || null;
      if (ai_reply_mode !== undefined) upd.ai_reply_mode = ai_reply_mode || "rules";
      if (onboarding_slug !== undefined) upd.onboarding_slug = (onboarding_slug || "").toLowerCase().replace(/[^a-z0-9-]/g, "") || null;
      if (onboarding_status !== undefined) upd.onboarding_status = Array.isArray(onboarding_status) ? onboarding_status : [];
      if (Object.keys(upd).length > 0) {
        const { error } = await supabase.from("profiles").update(upd).eq("user_id", user_id);
        if (error) throw new Error(`Update error: ${error.message}`);
      }
      if (password) {
        const { error } = await supabase.auth.admin.updateUserById(user_id, { password });
        if (error) throw new Error(`Password error: ${error.message}`);
      }
      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "list_client_accounts") {
      // The email accounts a client can send its report FROM. Restricted to actual
      // clients (has allowed_routes), same as the other manager actions.
      const { user_id } = body;
      if (!user_id) throw new Error("user_id required");
      if (!isAdmin) {
        const { data: p } = await supabase.from("profiles").select("allowed_routes").eq("user_id", user_id).single();
        if (!p?.allowed_routes || (p.allowed_routes as string[]).length === 0) throw new Error("Forbidden: not a client");
      }
      const { data: accounts } = await supabase
        .from("email_accounts")
        .select("id, email, status")
        .eq("user_id", user_id)
        .order("email");
      return new Response(JSON.stringify({ accounts: accounts || [] }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "list_client_reports") {
      // Report history for the agency owner, with short-lived signed URLs to the PDFs
      // (the bucket is private; only the service role can mint these).
      const { user_id } = body;
      if (!user_id) throw new Error("user_id required");
      await assertManagerTargetIsClient(user_id);
      const { data: rows } = await supabase
        .from("client_reports")
        .select("id, kind, period_label, pdf_path, sent_to, sent_ok, error, created_at, message")
        .eq("user_id", user_id)
        .order("created_at", { ascending: false })
        .limit(30);
      const reports = await Promise.all((rows || []).map(async (r: any) => {
        let url: string | null = null;
        if (r.pdf_path) {
          const { data: s } = await supabase.storage.from("client-reports").createSignedUrl(r.pdf_path, 3600);
          url = s?.signedUrl || null;
        }
        return { ...r, url };
      }));
      return new Response(JSON.stringify({ reports }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "client_campaign_copy") {
      // All campaign COPY (subject + body of every step + variant) for a client, so the
      // owner can export a clean PDF to hand over. Plus one real lead's fields (data used)
      // and, if present, a personalized message (long text in custom_fields).
      const { user_id } = body;
      if (!user_id) throw new Error("user_id required");
      await assertManagerTargetIsClient(user_id);
      const { data: camps } = await supabase
        .from("campaigns")
        .select("id, name, status, created_at")
        .eq("user_id", user_id)
        .order("created_at", { ascending: false });
      const campaigns: any[] = [];
      for (const c of camps || []) {
        const { data: steps } = await supabase
          .from("campaign_steps")
          .select("step_order, subject, body, variants, delay_days")
          .eq("campaign_id", c.id)
          .order("step_order", { ascending: true });
        campaigns.push({ id: c.id, name: c.name, status: c.status, steps: steps || [] });
      }
      // Pick a sample lead — prefer one whose custom_fields hold a long text (a
      // personalized message) so the example shows real, filled-in copy.
      let sampleLead: any = null;
      const { data: leadRows } = await supabase
        .from("leads")
        .select("email, custom_fields")
        .eq("user_id", user_id)
        .not("custom_fields", "is", null)
        .limit(30);
      for (const l of leadRows || []) {
        const cf = l.custom_fields || {};
        if (!sampleLead) sampleLead = l;
        const hasLongText = Object.values(cf).some((v: any) => typeof v === "string" && v.length > 120);
        if (hasLongText) { sampleLead = l; break; }
      }
      // Effective sender for the Copy section: equipo@onepulso.online when that mailbox is
      // connected with SMTP; otherwise the client-facing support@ mailbox. Surfaced so the UI
      // can show "Se envía desde …" at the top (and flips to equipo@ the day it gets connected).
      const { data: sndRows } = await supabase.from("email_accounts")
        .select("email").in("email", ["equipo@onepulso.online", "support@onepulso.online"])
        .not("smtp_host", "is", null).eq("status", "connected");
      const senderEmails = (sndRows || []).map((r: any) => r.email);
      const sender_email = senderEmails.includes("equipo@onepulso.online") ? "equipo@onepulso.online"
        : (senderEmails[0] || "support@onepulso.online");
      return new Response(JSON.stringify({ campaigns, sampleLead, sender_email }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "send_copy") {
      // Email a client the COPY of their campaigns as a branded PDF ATTACHMENT (Copy section).
      // to_email is the destination chosen in the UI (defaults to the client's email). test:true
      // only prefixes the subject with [PRUEBA]; it still goes to to_email (so the agency can
      // send a test to its own address). If to_email is missing, it falls back to the client's
      // email (real send) or the caller's email (test).
      const { user_id, campaign_ids, to_email, note, test } = body;
      if (!user_id) throw new Error("user_id required");
      await assertManagerTargetIsClient(user_id);
      const { data: clientUser } = await supabase.auth.admin.getUserById(user_id);
      const clientEmail = test
        ? ((to_email || caller.email || "").trim())
        : ((to_email || clientUser?.user?.email || "").trim());
      if (!clientEmail || !clientEmail.includes("@")) throw new Error("destino sin email válido");
      const { data: prof } = await supabase.from("profiles").select("company_name, full_name").eq("user_id", user_id).single();
      const clientName = prof?.company_name || prof?.full_name || (clientUser?.user?.email || "cliente").split("@")[0];

      let q = supabase.from("campaigns").select("id, name, status").eq("user_id", user_id).order("created_at", { ascending: false });
      if (Array.isArray(campaign_ids) && campaign_ids.length > 0) q = q.in("id", campaign_ids);
      const { data: camps } = await q;
      if (!camps || camps.length === 0) throw new Error("el cliente no tiene campañas que enviar");

      // Build the branded PDF (same generator the reports/portal already use).
      const pdfCampaigns: any[] = [];
      for (const c of camps) {
        const { data: steps } = await supabase.from("campaign_steps")
          .select("step_order, subject, body, variants, delay_days")
          .eq("campaign_id", c.id).order("step_order", { ascending: true });
        pdfCampaigns.push({ name: c.name, status: c.status, steps: steps || [] });
      }
      const doc = buildCopyDoc(jsPDF, {
        clientName,
        generatedAtLabel: new Date().toLocaleDateString("es-ES", { day: "2-digit", month: "long", year: "numeric" }),
        campaigns: pdfCampaigns, sampleLead: null,
        agencyLogoDataUrl: ONEPULSO_LOGO_WHITE_DATAURL, agencyLogoRatio: ONEPULSO_LOGO_RATIO,
      });
      const pdfBytes = new Uint8Array(doc.output("arraybuffer"));
      let pdfBin = ""; const CH = 0x8000;
      for (let i = 0; i < pdfBytes.length; i += CH) pdfBin += String.fromCharCode.apply(null, Array.from(pdfBytes.subarray(i, i + CH)) as any);
      const pdfBase64 = btoa(pdfBin);
      const safeName = String(clientName).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "cliente";

      // Sender: PREFER equipo@onepulso.online when that mailbox exists; else support@. Gmail
      // DROPS a spoofed From (verified live), so we always send as the real mailbox address.
      let acctQ = supabase.from("email_accounts").select("email, user_id, smtp_host, smtp_port, smtp_username, smtp_password");
      acctQ = body.from_account_id
        ? acctQ.eq("id", body.from_account_id)
        : acctQ.in("email", ["equipo@onepulso.online", "support@onepulso.online"]).not("smtp_host", "is", null).eq("status", "connected");
      const { data: senders } = await acctQ.limit(5);
      const acct = (senders || []).find((a: any) => a.email === "equipo@onepulso.online") || (senders || [])[0];
      if (!acct?.smtp_host) throw new Error("no se encontró un buzón remitente conectado (equipo@ / support@)");
      // An explicit from_account_id must be an AGENCY mailbox or one the caller owns — it was
      // resolved with the service role and no scoping, so any tenant's SMTP could be used.
      if (body.from_account_id) {
        const agencyBox = ["equipo@onepulso.online", "support@onepulso.online", "hello@onepulso.blog"].includes(String(acct.email || "").toLowerCase());
        if (!agencyBox && acct.user_id !== caller.id) throw new Error("Forbidden: remitente no permitido");
      }

      const baseSubject = camps.length === 1 ? ("Copy de tu campaña: " + camps[0].name) : "Copy de tus campañas";
      const subject = (test ? "[PRUEBA] " : "") + baseSubject;
      const noteTxt = note ? String(note).trim() + "\n\n" : "";
      const bodyTxt = "Hola " + clientName + ",\n\n" + noteTxt
        + "Te adjuntamos en PDF el copy de " + (camps.length === 1 ? "tu campaña «" + camps[0].name + "»" : "tus " + camps.length + " campañas") + "."
        + "\n\nLas {{variables}} se rellenan automáticamente con los datos de cada contacto."
        + "\n\n¿Quieres cambiar algo del copy? Responde a este correo y lo ajustamos."
        + "\n\n— Equipo OnePulso";
      const result = await sendSmtpWithAttachments({
        host: acct.smtp_host, port: acct.smtp_port, username: acct.smtp_username, password: acct.smtp_password,
        from: acct.email, fromName: "Equipo OnePulso", to: clientEmail, subject, body: bodyTxt,
        attachments: [{ filename: "copy-" + safeName + ".pdf", mime: "application/pdf", base64: pdfBase64 }],
      });
      if (!result.ok) throw new Error("SMTP: " + (result.error || "fallo de envío"));
      return new Response(JSON.stringify({ ok: true, sent_to: clientEmail, sent_from: acct.email, campaigns: camps.length, test: !!test, pdf_kb: Math.round(pdfBytes.length / 1024) }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (action === "set_allowed_routes") {
      const { user_id, allowed_routes } = body;
      if (!user_id) throw new Error("user_id required");

      const { error: updateErr } = await supabase
        .from("profiles")
        .update({ allowed_routes: allowed_routes || null })
        .eq("user_id", user_id);
      if (updateErr) throw new Error(`Update error: ${updateErr.message}`);

      return new Response(JSON.stringify({ success: true }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    throw new Error(`Unknown action: ${action}`);
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return new Response(JSON.stringify({ error: msg }), {
      status: msg.includes("Forbidden") ? 403 : 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
