// Tienda de buzones · Cuentas de correo (18-12-2026).
//
// El cliente elige proveedor, cantidad (sueltas 1–10 o packs 15/30/60), dominios y nombres; aquí se
// comprueba todo, se calcula el precio (el de _shared/mailbox-shop-core.ts, nunca el del navegador) y
// se abre un pago de Stripe (suscripción mensual). Con el pago confirmado por el webhook, el cron
// («tick», cada 2 min) monta el pedido en Zapmail paso a paso:
//   queued → buying_domains → creating → connecting → warming → done
// y cualquier cosa rara lo deja en needs_attention para el equipo (nunca se reintenta una compra a ciegas:
// la API de Zapmail no tiene idempotencia ni modo de pruebas).
// Al crearse, cada buzón entra en email_accounts del cliente, se prueba SMTP/IMAP y se da de alta en
// Instantly con el calentamiento encendido; pasado el calentamiento se añade a sus campañas activas.

import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import Stripe from "https://esm.sh/stripe@18.5.0";
import { createClient } from "npm:@supabase/supabase-js@2.57.2";
import { cronOrServiceAuthorised, userFromRequest } from "../_shared/cron-auth.ts";
import { probarImap, probarSmtp } from "../_shared/mail-probe.ts";
import { INSTANTLY_ACCOUNT_COLS, syncAccountToInstantly, type InstantlyAccountRow } from "../_shared/instantly.ts";
import {
  SHOP, candidateDomains, isBuyableName, isPackId, isValidUsername, keywordFrom, namesForDomain, normalizeDomain,
  providerForDomain, quote, type PackId, type Provider, type QuoteDomain, type TeamMember,
} from "../_shared/mailbox-shop-core.ts";
import {
  ZapError, assignPrewarmed, availableBulk, buyDomains, buyPrewarmedStarter, currentWorkspace, dnsCheck, findDomains,
  mailboxesOf, prewarmedDomains, provisionMailboxes, scheduleRemoval, walletBalance, zap,
} from "../_shared/zapmail-v3.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};
const json = (o: unknown, status = 200) => new Response(JSON.stringify(o), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
const OWNERS = ["hello@onepulso.blog", "support@onepulso.online"];
const APP = "funnyleads-mailboxes";
const nowIso = () => new Date().toISOString();
const inMin = (m: number) => new Date(Date.now() + m * 60_000).toISOString();
const WARM_DAYS = SHOP.warmDays;

// deno-lint-ignore no-explicit-any
type Any = any;
type Settings = { sales_enabled: boolean; auto_fulfil: boolean; microsoft_enabled: boolean; prewarmed_enabled: boolean; max_mailboxes_per_order: number; max_daily_spend_usd: number };
type ODomain = {
  name: string; provider: "google" | "microsoft"; owned: boolean; count: number; price_usd?: number | null;
  zap_id?: string | null; prewarmed_id?: string | null; status?: string | null; dns?: { spf: boolean; dkim: boolean; dmarc: boolean; mx: boolean } | null;
  expire_on?: string | null; buy_requested_at?: string | null; provision_at?: string | null;
};
type OMailbox = {
  username: string; domain: string; first_name: string; last_name: string; provider: "google" | "microsoft"; email: string;
  zap_id?: string | null; status?: string | null; account_id?: string | null; error?: string | null; tries?: number;
};

/** Buzones de ESE dominio (la búsqueda de Zapmail es «contiene»: getacme.com también sale con acme.com). */
async function boxesOn(domain: string) {
  return (await mailboxesOf(domain)).filter((z) => z.domain === domain);
}

/** Pre-calentados por nombre exacto, de uno en uno (la búsqueda no admite listas). */
async function prewarmedByName(names: string[]) {
  const out: Awaited<ReturnType<typeof prewarmedDomains>> = [];
  for (const n of names) out.push(...(await prewarmedDomains(n, 10)).filter((x) => x.domain === n));
  return out;
}

const admin = () => createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });

async function getSettings(db: Any): Promise<Settings> {
  const { data } = await db.from("mailbox_shop_settings").select("*").eq("id", 1).maybeSingle();
  return {
    sales_enabled: data?.sales_enabled ?? false, auto_fulfil: data?.auto_fulfil ?? false,
    microsoft_enabled: data?.microsoft_enabled ?? false, prewarmed_enabled: data?.prewarmed_enabled ?? false,
    max_mailboxes_per_order: data?.max_mailboxes_per_order ?? 100, max_daily_spend_usd: Number(data?.max_daily_spend_usd ?? 600),
  };
}

async function isAdmin(db: Any, user: { id: string; email: string }): Promise<boolean> {
  if (OWNERS.includes(user.email.toLowerCase())) {
    const { data } = await db.auth.admin.getUserById(user.id);
    if (data?.user?.email_confirmed_at) return true;
  }
  const { data } = await db.from("user_roles").select("role").eq("user_id", user.id).eq("role", "admin").maybeSingle();
  return !!data;
}

async function logEvent(db: Any, orderId: string, kind: string, message: string, extra: { spend_usd?: number; data?: unknown; actor?: string } = {}) {
  await db.from("mailbox_order_events").insert({ order_id: orderId, kind, message: message.slice(0, 500), spend_usd: extra.spend_usd ?? null, data: extra.data ?? null, actor: extra.actor ?? "sistema" });
}

const providerName = (p: string) => (p === "mix" ? "Google + Microsoft" : p === "microsoft" ? "Microsoft 365" : "Google Workspace");
const cleanPerson = (s: unknown) => String(s || "").replace(/[^\p{L}\p{M}' -]/gu, "").replace(/\s+/g, " ").trim().slice(0, 40);

// ---------- Disponibilidad de dominios (con caché: Zapmail da 100 consultas cada 30 min) ----------

let searchesByUser = new Map<string, number[]>();

async function availability(db: Any, names: string[], maxAgeMin: number): Promise<Map<string, { available: boolean; premium: boolean; price: number }>> {
  const out = new Map<string, { available: boolean; premium: boolean; price: number }>();
  if (!names.length) return out;
  const since = new Date(Date.now() - maxAgeMin * 60_000).toISOString();
  const { data: cached } = await db.from("zapmail_domain_cache").select("domain, available, premium, price_usd").in("domain", names).gte("checked_at", since);
  for (const c of cached || []) out.set(c.domain, { available: c.available, premium: c.premium, price: Number(c.price_usd || 0) });
  const missing = names.filter((n) => !out.has(n));
  for (let i = 0; i < missing.length; i += 20) {
    // Freno global: nunca más de ~1.600 nombres consultados en 30 min (el límite de Zapmail es 100 llamadas).
    const { count } = await db.from("zapmail_domain_cache").select("domain", { count: "exact", head: true }).gte("checked_at", new Date(Date.now() - 30 * 60_000).toISOString());
    if ((count || 0) > 1600) throw new Error("Muchas búsquedas ahora mismo: prueba en unos minutos");
    const res = await availableBulk(missing.slice(i, i + 20));
    const rows = res.map((r) => ({ domain: r.domainName, available: r.available, premium: r.premium, price_usd: r.priceUsd, renew_usd: r.renewUsd, checked_at: nowIso() }));
    if (rows.length) await db.from("zapmail_domain_cache").upsert(rows, { onConflict: "domain" });
    for (const r of res) out.set(r.domainName, { available: r.available, premium: r.premium, price: r.priceUsd });
  }
  return out;
}

const buyable = (a: { available: boolean; premium: boolean; price: number } | undefined) => !!a && a.available && !a.premium && a.price > 0 && a.price <= SHOP.maxDomainUsd;

/** Dominios ya pedidos (por cualquiera) y no cancelados: no se pueden ofrecer a otro. */
async function takenDomains(db: Any, names: string[], exceptOrder?: string, userId?: string): Promise<Set<string>> {
  const taken = new Set<string>();
  const { data } = await db.from("mailbox_orders").select("id, user_id, status, created_at, domains")
    .not("status", "in", "(cancelled,expired)").gte("created_at", new Date(Date.now() - 400 * 86_400_000).toISOString()).limit(2000);
  for (const o of data || []) {
    if (o.id === exceptOrder) continue;
    if (o.status === "awaiting_payment" && Date.now() - new Date(o.created_at).getTime() > 3 * 3600_000) continue;
    // Sus propios pedidos sin pagar no le quitan el dominio a él mismo (puede volver a intentarlo).
    if (o.status === "awaiting_payment" && userId && o.user_id === userId) continue;
    for (const d of (o.domains || []) as ODomain[]) if (!d.owned && names.includes(d.name)) taken.add(d.name);
  }
  return taken;
}

// ---------- Datos del cliente ----------

async function clientContext(db: Any, userId: string) {
  const [{ data: prof }, { data: accs }] = await Promise.all([
    db.from("profiles").select("full_name, company_name, contact_email").eq("user_id", userId).maybeSingle(),
    db.from("email_accounts").select("email, first_name, last_name").eq("user_id", userId).limit(3000),
  ]);
  // Su dominio de referencia: el de su correo de contacto, o el más repetido de sus buzones.
  const freq = new Map<string, number>();
  for (const a of accs || []) { const d = String(a.email || "").split("@")[1]; if (d) freq.set(d, (freq.get(d) || 0) + 1); }
  const topDomain = [...freq.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || "";
  const contactDomain = String(prof?.contact_email || "").split("@")[1] || "";
  const generic = /^(gmail|googlemail|hotmail|outlook|yahoo|icloud|live|msn|proton|protonmail)\./;
  const reference = contactDomain && !generic.test(contactDomain) ? contactDomain : topDomain;
  const keyword = keywordFrom(prof?.company_name || "") || keywordFrom(reference);
  // El equipo: las personas que más firman sus buzones, y si no hay, su nombre.
  const people = new Map<string, { m: TeamMember; n: number }>();
  for (const a of accs || []) {
    const f = cleanPerson(a.first_name), l = cleanPerson(a.last_name);
    if (!f) continue;
    const k = `${f}|${l}`.toLowerCase();
    const cur = people.get(k);
    people.set(k, { m: { first: f, last: l }, n: (cur?.n || 0) + 1 });
  }
  let team = [...people.values()].sort((a, b) => b.n - a.n).map((x) => x.m).slice(0, 3);
  if (!team.length && prof?.full_name) {
    const parts = cleanPerson(prof.full_name).split(" ");
    team = [{ first: parts[0] || "Equipo", last: parts.slice(1).join(" ") || parts[0] || "Ventas" }];
  }
  return { keyword, reference: reference || null, team };
}

/** Dominios ya comprados aquí por el cliente y activos, con huecos libres (máx. 5 buzones por dominio). */
async function ownedDomains(db: Any, userId: string) {
  const { data } = await db.from("mailbox_orders").select("status, created_at, domains, mailboxes, prewarmed").eq("user_id", userId)
    .not("status", "in", "(cancelled,expired)");
  const used = new Map<string, number>();
  const names = new Map<string, string[]>();
  const info = new Map<string, { provider: "google" | "microsoft"; zap_id: string | null }>();
  for (const o of data || []) {
    if (o.prewarmed) continue;
    if (o.status === "awaiting_payment" && Date.now() - new Date(o.created_at).getTime() > 3 * 3600_000) continue;
    if (["creating", "connecting", "warming", "done"].includes(o.status)) {
      for (const d of (o.domains || []) as ODomain[]) if (d.zap_id && (d.status || "ACTIVE") === "ACTIVE") info.set(d.name, { provider: d.provider, zap_id: d.zap_id });
    }
    for (const m of (o.mailboxes || []) as OMailbox[]) if (m.status !== "FAILED") {
      used.set(m.domain, (used.get(m.domain) || 0) + 1);
      names.set(m.domain, [...(names.get(m.domain) || []), m.username]);
    }
  }
  return [...info.entries()].map(([name, v]) => ({ name, provider: v.provider, freeSlots: Math.max(0, SHOP.perDomainMax - (used.get(name) || 0)), usedNames: names.get(name) || [] }))
    .filter((d) => d.freeSlots > 0);
}

// ---------- Acciones del cliente ----------

async function bootstrap(db: Any, user: { id: string; email: string }) {
  const settings = await getSettings(db);
  const [ctx, owned, adminFlag, { data: camps }, { data: accs }] = await Promise.all([
    clientContext(db, user.id), ownedDomains(db, user.id), isAdmin(db, user),
    db.from("campaigns").select("name, daily_limit").eq("user_id", user.id).eq("status", "active").limit(200),
    db.from("email_accounts").select("id").eq("user_id", user.id).eq("status", "connected").is("sending_paused_at", null).limit(5000),
  ]);
  // Recomendación de Funny: lo que piden sus campañas activas frente a lo que aguantan sus buzones (30/día).
  const need = (camps || []).reduce((s: number, c: Any) => s + (Number(c.daily_limit) || 0), 0);
  const capacity = (accs || []).length * SHOP.safePerMailboxDay;
  const missing = Math.max(0, need - capacity);
  const top = [...(camps || [])].sort((a: Any, b: Any) => (b.daily_limit || 0) - (a.daily_limit || 0))[0];
  return {
    ok: true,
    settings: { sales_enabled: settings.sales_enabled, microsoft_enabled: settings.microsoft_enabled, prewarmed_enabled: settings.prewarmed_enabled, max_mailboxes_per_order: settings.max_mailboxes_per_order },
    keyword: ctx.keyword, reference: ctx.reference, team: ctx.team, owned, isAdmin: adminFlag,
    recommendation: missing > 0 ? { mailboxes: Math.ceil(missing / SHOP.safePerMailboxDay), campaign: top?.name || null, target: need } : null,
  };
}

async function searchDomains(db: Any, userId: string, q: string) {
  // Freno por persona: 12 búsquedas cada 10 minutos.
  const now = Date.now();
  const mine = (searchesByUser.get(userId) || []).filter((t) => now - t < 10 * 60_000);
  if (mine.length >= 12) return { ok: false, error: "Has buscado mucho seguido: espera un par de minutos" };
  mine.push(now); searchesByUser.set(userId, mine);
  if (searchesByUser.size > 5000) searchesByUser = new Map();

  const raw = String(q || "").trim().toLowerCase();
  let names: string[] = [];
  const exact = normalizeDomain(raw);
  if (exact && isBuyableName(exact)) names.push(exact);
  const kw = keywordFrom(raw) || (await clientContext(db, userId)).keyword;
  names = [...new Set([...names, ...candidateDomains(kw, 20)])].slice(0, 20);
  if (!names.length) return { ok: true, keyword: kw, domains: [] };
  const av = await availability(db, names, 6 * 60);
  const taken = await takenDomains(db, names, undefined, userId);
  return {
    ok: true, keyword: kw,
    domains: names.map((n) => ({ name: n, available: buyable(av.get(n)) && !taken.has(n) })),
  };
}

async function searchPrewarmed(db: Any, q: string) {
  const kw = keywordFrom(q);
  const list = await prewarmedDomains(kw.length >= 3 ? kw : "", 30);
  return { ok: true, domains: list.map((d) => ({ domainId: d.domainId, name: d.domain, mailboxes: d.mailboxes })) };
}

/** Autoprueba (solo con el secreto de los crons): todo de lectura, nunca compra ni guarda. Sin contraseñas en la salida. */
async function selftest(db: Any, req: Request, userId: string) {
  const out: Record<string, unknown> = {};
  const err = (e: unknown) => e instanceof ZapError ? `${e.status}: ${e.message}` : String(e instanceof Error ? e.message : e);
  try { const w = await walletBalance(); out.wallet = { balance: w.balance, autoRecharge: w.autoRecharge }; } catch (e) { out.wallet = err(e); }
  let first: { id: string; domain: string } | null = null;
  try {
    const d = await findDomains("");
    first = d.find((x) => x.status === "ACTIVE") || null;
    out.domains = { count: d.length, active: d.filter((x) => x.status === "ACTIVE").length, withExpiry: d.filter((x) => x.expireOn).length };
  } catch (e) { out.domains = err(e); }
  if (first) {
    try {
      const m = await mailboxesOf(first.domain);
      const mine = m.filter((x) => x.domain === first!.domain);
      out.mailboxes = {
        returned: m.length, onDomain: mine.length, statuses: [...new Set(mine.map((x) => x.status))], providers: [...new Set(mine.map((x) => x.serviceProvider))],
        withAppPassword: mine.filter((x) => x.appPassword).length, withPassword: mine.filter((x) => x.password).length,
        appPasswordLen: [...new Set(mine.map((x) => (x.appPassword || "").replace(/\s+/g, "").length))],
        emailsMatchDomain: mine.every((x) => x.email.endsWith("@" + first!.domain)), usernamesOk: mine.every((x) => x.email.startsWith(x.username + "@")),
      };
      const emails = mine.map((x) => x.email);
      if (emails.length) {
        const { data: ea } = await db.from("email_accounts").select("status, smtp_host, smtp_port, imap_host, warmup_status_instantly").in("email", emails);
        out.inPlatform = { rows: (ea || []).length, statuses: [...new Set((ea || []).map((r: Any) => r.status))], smtp: [...new Set((ea || []).map((r: Any) => `${r.smtp_host}:${r.smtp_port}`))], imap: [...new Set((ea || []).map((r: Any) => r.imap_host))], warming: (ea || []).filter((r: Any) => r.warmup_status_instantly === 1).length };
      }
    } catch (e) { out.mailboxes = err(e); }
    try { const dns = await dnsCheck([first.id]); out.dns = { size: dns.size, state: dns.get(first.domain) || [...dns.values()][0] || null }; } catch (e) { out.dns = err(e); }
  }
  try {
    const raw = await zap("/prewarmed-domains/get-domains", { query: { page: 1, limit: 3 } }) as Any;
    const d = raw && typeof raw === "object" && "data" in raw ? raw.data : raw;
    const list = Array.isArray(d) ? d : Array.isArray(d?.domains) ? d.domains : null;
    out.prewarmedRaw = { topKeys: raw && typeof raw === "object" ? Object.keys(raw) : typeof raw, dataKeys: d && typeof d === "object" && !Array.isArray(d) ? Object.keys(d) : Array.isArray(d) ? "array" : typeof d,
      items: list?.length ?? null, itemKeys: list?.[0] ? Object.keys(list[0]) : null, mailboxKeys: list?.[0]?.preWarmedUpMailboxes?.[0] ? Object.keys(list[0].preWarmedUpMailboxes[0]) : null, isSold: list?.[0]?.isSold ?? null };
  } catch (e) { out.prewarmedRaw = err(e); }
  try { const p = await prewarmedDomains("", 5); out.prewarmed = { count: p.length, mailboxesFirst: p[0]?.mailboxes.length ?? null, priceFirst: p[0]?.priceUsd ?? null, idOk: p.every((x) => !!x.domainId && x.domainId !== "undefined") }; } catch (e) { out.prewarmed = err(e); }

  // Stripe (solo lectura): la sesión de pago del último pedido y los eventos que recibe el webhook.
  try {
    const key = Deno.env.get("STRIPE_SECRET_KEY");
    if (key) {
      const stripe = new Stripe(key, { apiVersion: "2025-08-27.basil" });
      const { data: last } = await db.from("mailbox_orders").select("id, stripe_session_id, monthly_cents, one_time_cents").not("stripe_session_id", "is", null).order("created_at", { ascending: false }).limit(1).maybeSingle();
      if (last) {
        const ses = await stripe.checkout.sessions.retrieve(last.stripe_session_id, { expand: ["line_items"] });
        out.stripeSession = {
          mode: ses.mode, status: ses.status, payment_status: ses.payment_status, currency: ses.currency, amount_total: ses.amount_total,
          expectedFirstCharge: last.monthly_cents + last.one_time_cents, metadataApp: ses.metadata?.app, metadataOrderMatches: ses.metadata?.mailbox_order_id === last.id,
          lines: (ses.line_items?.data || []).map((l: Any) => ({ qty: l.quantity, amount: l.amount_total, recurring: !!l.price?.recurring })),
          success: (ses.success_url || "").replace(/^https?:\/\/[^/]+/, ""), expiresInMin: ses.expires_at ? Math.round((ses.expires_at * 1000 - Date.now()) / 60000) : null,
        };
      }
      const hooks = await stripe.webhookEndpoints.list({ limit: 20 });
      out.stripeWebhooks = hooks.data.filter((h: Any) => /stripe-webhook/.test(h.url)).map((h: Any) => ({
        status: h.status, all: (h.enabled_events || []).includes("*"),
        checkoutCompleted: (h.enabled_events || []).includes("checkout.session.completed") || (h.enabled_events || []).includes("*"),
        subUpdated: (h.enabled_events || []).includes("customer.subscription.updated") || (h.enabled_events || []).includes("*"),
        subDeleted: (h.enabled_events || []).includes("customer.subscription.deleted") || (h.enabled_events || []).includes("*"),
      }));
    }
  } catch (e) { out.stripe = err(e); }

  if (!userId) return out;
  const { data: au } = await db.auth.admin.getUserById(userId);
  const user = { id: userId, email: String(au?.user?.email || "") };
  try {
    const b = await bootstrap(db, user) as Any;
    out.bootstrap = { ok: b.ok, hasKeyword: !!b.keyword, hasReference: !!b.reference, team: b.team?.length, owned: b.owned?.length, isAdmin: b.isAdmin, recommendation: b.recommendation ? { mailboxes: b.recommendation.mailboxes } : null, settings: b.settings };
    const s = await searchDomains(db, userId, b.keyword || "") as Any;
    const free = (s.domains || []).filter((d: Any) => d.available).map((d: Any) => d.name);
    out.search = { ok: s.ok, error: s.error || null, total: s.domains?.length, available: free.length };
    if (free.length >= 3) {
      const team = b.team || [];
      const boxes = free.slice(0, 3).flatMap((d: string) => namesForDomain(team, 1).map((n) => ({ domain: d, username: n.username, first_name: n.firstName, last_name: n.lastName })));
      const base = { provider: "google", pack: "single", quantity: 3, prewarmed: false, add_to_campaigns: true, monthly_cents: 1 };
      out.checkoutOk = await checkout(db, req, user, { ...base, domains: free.slice(0, 3).map((n: string) => ({ name: n, count: 1 })), mailboxes: boxes }, true);
      out.checkoutTooManyPerDomain = await checkout(db, req, user, { ...base, quantity: 6, domains: [{ name: free[0], count: 6 }], mailboxes: Array.from({ length: 6 }, (_, i) => ({ domain: free[0], username: `prueba${i}`, first_name: "A", last_name: "B" })) }, true);
      out.checkoutMicrosoftOff = await checkout(db, req, user, { ...base, provider: "microsoft", domains: [], mailboxes: [] }, true);
      out.checkoutTakenDomain = await checkout(db, req, user, { ...base, quantity: 1, domains: [{ name: "google.com", count: 1 }], mailboxes: [{ domain: "google.com", username: "ventas", first_name: "A", last_name: "B" }] }, true);
      out.checkoutBadUsername = await checkout(db, req, user, { ...base, quantity: 1, domains: [{ name: free[0], count: 1 }], mailboxes: [{ domain: free[0], username: "Ventas!!", first_name: "A", last_name: "B" }] }, true);
    }
  } catch (e) { out.userFlow = err(e); }
  const { count } = await db.from("mailbox_orders").select("id", { count: "exact", head: true });
  out.ordersInDb = count;
  return out;
}

function originFrom(req: Request): string {
  const o = req.headers.get("origin") || "";
  if (/^https:\/\/([a-z0-9-]+\.)*funnyleads\.com$/i.test(o) || /^http:\/\/localhost:\d+$/i.test(o) || /^https:\/\/[a-z0-9-]+\.easypanel\.host$/i.test(o)) return o;
  return "https://www.funnyleads.com";
}

async function checkout(db: Any, req: Request, user: { id: string; email: string }, body: Any, dryRun = false) {
  const settings = await getSettings(db);
  if (!settings.sales_enabled) return { ok: false, error: "La compra de buzones está parada un momento. Escríbenos y te ayudamos." };
  const provider = String(body?.provider || "") as Provider;
  if (!["google", "microsoft", "mix"].includes(provider)) return { ok: false, error: "Elige un proveedor" };
  if (provider !== "google" && !settings.microsoft_enabled) return { ok: false, error: "Microsoft 365 aún no está disponible: elige Google Workspace" };
  const pack = String(body?.pack || "") as PackId;
  if (!isPackId(pack)) return { ok: false, error: "Elige sueltas o un pack" };
  const prewarmed = body?.prewarmed === true;
  if (prewarmed && !settings.prewarmed_enabled) return { ok: false, error: "Las pre-calentadas aún no están disponibles" };
  if (prewarmed && provider !== "google") return { ok: false, error: "Las pre-calentadas solo son de Google Workspace" };
  const quantity = Math.floor(Number(body?.quantity) || 0);

  // Freno: como mucho 3 pagos abiertos a la vez por cliente.
  const { count: open } = await db.from("mailbox_orders").select("id", { count: "exact", head: true })
    .eq("user_id", user.id).eq("status", "awaiting_payment").gte("created_at", new Date(Date.now() - 3 * 3600_000).toISOString());
  if ((open || 0) >= 3) return { ok: false, error: "Tienes pedidos sin pagar: termina o cancela uno antes de abrir otro" };

  const reqDomains: Any[] = Array.isArray(body?.domains) ? body.domains.slice(0, 120) : [];
  const reqBoxes: Any[] = Array.isArray(body?.mailboxes) ? body.mailboxes.slice(0, 600) : [];
  const domains: ODomain[] = [];
  const mailboxes: OMailbox[] = [];
  const prices: Record<string, number> = {};

  if (prewarmed) {
    // Pre-calentadas: los dominios y sus buzones los trae Zapmail; se comprueba que siguen libres.
    const names = reqDomains.map((d) => normalizeDomain(d?.name) || "").filter(Boolean);
    if (!names.length) return { ok: false, error: "Elige al menos un dominio pre-calentado" };
    const list = await prewarmedByName(names);
    for (const n of names) {
      const p = list.find((x) => x.domain === n);
      if (!p || !p.mailboxes.length) return { ok: false, error: `${n} ya no está disponible: elige otro` };
      domains.push({ name: n, provider: "google", owned: false, count: p.mailboxes.length, prewarmed_id: p.domainId });
      for (const m of p.mailboxes) mailboxes.push({ username: m.username, domain: n, first_name: m.firstName, last_name: m.lastName, provider: "google", email: `${m.username}@${n}` });
    }
  } else {
    const owned = await ownedDomains(db, user.id);
    const names = reqDomains.map((d) => normalizeDomain(d?.name) || "");
    if (names.some((n) => !n)) return { ok: false, error: "Hay un dominio que no es válido" };
    const fresh = names.filter((n) => !owned.find((o) => o.name === n));
    for (const n of fresh) if (!isBuyableName(n)) return { ok: false, error: `${n}: solo vendemos dominios .${SHOP.allowedTlds.join(", .")}` };
    const av = await availability(db, fresh, 30);
    const taken = await takenDomains(db, fresh, undefined, user.id);
    let newIndex = 0;
    for (const [i, n] of names.entries()) {
      const own = owned.find((o) => o.name === n);
      const count = Math.floor(Number(reqDomains[i]?.count) || 0);
      if (own) {
        if (provider !== "mix" && own.provider !== provider) return { ok: false, error: `${n} es de ${providerName(own.provider)}: elige ese proveedor o quítalo` };
        domains.push({ name: n, provider: own.provider, owned: true, count, zap_id: null });
      } else {
        if (!buyable(av.get(n)) || taken.has(n)) return { ok: false, error: `${n} ya no está disponible: elige otro` };
        prices[n] = av.get(n)!.price;
        domains.push({ name: n, provider: providerForDomain(provider, newIndex++), owned: false, count, price_usd: prices[n] });
      }
    }
    // Buzones: nombres que manda la pantalla (editables), validados uno a uno.
    for (const d of domains) {
      const boxes = reqBoxes.filter((b) => normalizeDomain(b?.domain) === d.name);
      if (boxes.length !== d.count) return { ok: false, error: `${d.name}: faltan nombres de buzón` };
      const seen = new Set<string>();
      for (const b of boxes) {
        const u = String(b?.username || "").trim().toLowerCase();
        if (!isValidUsername(u)) return { ok: false, error: `«${u || "(vacío)"}@${d.name}» no es un nombre válido (letras, números, punto, guion)` };
        if (seen.has(u)) return { ok: false, error: `${u}@${d.name} está repetido` };
        seen.add(u);
        const first = cleanPerson(b?.first_name) || "Equipo", last = cleanPerson(b?.last_name) || first;
        mailboxes.push({ username: u, domain: d.name, first_name: first, last_name: last, provider: d.provider, email: `${u}@${d.name}` });
      }
    }
    // En un dominio que ya es suyo, que no choque con lo que ya tiene.
    const { data: existing } = await db.from("email_accounts").select("email").eq("user_id", user.id).in("email", mailboxes.map((m) => m.email));
    if (existing?.length) return { ok: false, error: `${existing[0].email} ya existe en tu cuenta: cambia el nombre` };
  }

  const qd: QuoteDomain[] = domains.map((d) => ({
    name: d.name, owned: d.owned, count: d.count, prewarmedCount: prewarmed ? d.count : undefined,
    freeSlots: d.owned ? SHOP.perDomainMax : undefined,
  }));
  if (!prewarmed) {
    const owned = await ownedDomains(db, user.id);
    for (const q of qd) if (q.owned) q.freeSlots = owned.find((o) => o.name === q.name)?.freeSlots ?? 0;
  }
  const qt = quote({ provider, pack, quantity: prewarmed && pack === "single" ? mailboxes.length : quantity, prewarmed, domains: qd }, prices);
  if (!qt.ok) return { ok: false, error: qt.errors[0] };
  if (qt.mailboxes > settings.max_mailboxes_per_order) return { ok: false, error: `Como mucho ${settings.max_mailboxes_per_order} buzones por pedido: escríbenos para más` };

  // Autoprueba del servidor: valida y calcula, sin guardar el pedido ni tocar Stripe.
  if (dryRun) return { ok: true, dryRun: true, mailboxes: qt.mailboxes, newDomains: qt.newDomains, monthlyCents: qt.monthlyCents, oneTimeCents: qt.oneTimeCents, costMonthlyUsd: qt.costMonthlyUsd, costUpfrontUsd: qt.costUpfrontUsd };

  const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");
  if (!stripeKey) return { ok: false, error: "El pago no está disponible ahora mismo" };

  const { data: order, error: insErr } = await db.from("mailbox_orders").insert({
    user_id: user.id, status: "awaiting_payment", provider, pack, prewarmed, add_to_campaigns: body?.add_to_campaigns !== false,
    mailbox_count: qt.mailboxes, domains, mailboxes, monthly_cents: qt.monthlyCents, one_time_cents: qt.oneTimeCents, lines: qt.lines,
  }).select("id").single();
  if (insErr || !order) return { ok: false, error: "No se pudo guardar el pedido" };

  // Un pedido sin pagar con alguno de estos dominios nuevos queda sustituido por este (nunca dos pagos por el mismo dominio).
  {
    const fresh = domains.filter((d) => !d.owned).map((d) => d.name);
    const { data: prev } = await db.from("mailbox_orders").select("id, domains").eq("user_id", user.id).eq("status", "awaiting_payment").neq("id", order.id);
    for (const p of prev || []) {
      if (((p.domains || []) as ODomain[]).some((d) => !d.owned && fresh.includes(d.name))) await cancelUnpaid(db, user.id, p.id);
    }
  }

  try {
    const stripe = new Stripe(stripeKey, { apiVersion: "2025-08-27.basil" });
    const { data: known } = await db.from("user_entitlements").select("stripe_customer_id").eq("user_id", user.id).maybeSingle();
    let customerId: string | undefined = known?.stripe_customer_id || undefined;
    if (!customerId) {
      const found = await stripe.customers.list({ email: user.email, limit: 1 });
      if (found.data.length) customerId = found.data[0].id;
    }
    const md = { app: APP, mailbox_order_id: order.id, user_id: user.id };
    const origin = originFrom(req);
    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      customer: customerId,
      customer_email: customerId ? undefined : user.email,
      client_reference_id: user.id,
      line_items: qt.lines.map((l) => ({
        quantity: l.qty,
        price_data: {
          currency: SHOP.currency,
          unit_amount: l.unitCents,
          product_data: { name: `${l.label} · ${providerName(provider)}` },
          ...(l.recurring ? { recurring: { interval: "month" as const } } : {}),
        },
      })),
      payment_method_collection: "always",
      metadata: md,
      subscription_data: { metadata: md, description: `${qt.mailboxes} buzones (${providerName(provider)})` },
      expires_at: Math.floor(Date.now() / 1000) + 2 * 3600,
      success_url: `${origin}/email-accounts?vista=funnymail&pedido=${order.id}&pago=ok`,
      cancel_url: `${origin}/email-accounts?vista=funnymail&pedido=${order.id}&pago=cancelado`,
    });
    const { error: upErr } = await db.from("mailbox_orders").update({ stripe_session_id: session.id, checkout_url: session.url, stripe_customer_id: customerId || null, updated_at: nowIso() }).eq("id", order.id);
    if (upErr) {
      // Sin el id guardado el pago no se podría casar con el pedido: se anula la sesión.
      await stripe.checkout.sessions.expire(session.id).catch(() => {});
      throw new Error(`no se guardó la sesión: ${upErr.message}`);
    }
    await logEvent(db, order.id, "checkout", `Pago abierto: ${qt.mailboxes} buzones, ${(qt.monthlyCents / 100).toFixed(2)} €/mes`, { actor: user.email });
    return { ok: true, order_id: order.id, url: session.url };
  } catch (e) {
    console.error("[mailbox-shop] checkout:", (e as Any)?.type || "", (e as Error)?.message?.slice(0, 200));
    await db.from("mailbox_orders").update({ status: "cancelled", cancelled_at: nowIso(), last_error: "No se pudo abrir el pago" }).eq("id", order.id);
    return { ok: false, error: "No se pudo abrir el pago. Inténtalo de nuevo en un momento." };
  }
}

async function cancelUnpaid(db: Any, userId: string, id: string) {
  const { data: o } = await db.from("mailbox_orders").select("id, status, stripe_session_id").eq("id", id).eq("user_id", userId).maybeSingle();
  if (!o) return { ok: false, error: "Pedido no encontrado" };
  if (o.status !== "awaiting_payment") return { ok: false, error: "Este pedido ya está pagado: escríbenos para cambiarlo" };
  const key = Deno.env.get("STRIPE_SECRET_KEY");
  if (key && o.stripe_session_id) {
    try { await new Stripe(key, { apiVersion: "2025-08-27.basil" }).checkout.sessions.expire(o.stripe_session_id); } catch { /* ya caducado o pagado */ }
  }
  // Solo si sigue sin pagar (el webhook pudo llegar justo ahora).
  await db.from("mailbox_orders").update({ status: "cancelled", cancelled_at: nowIso(), updated_at: nowIso() }).eq("id", id).eq("status", "awaiting_payment");
  await logEvent(db, id, "cancel", "Cancelado por el cliente antes de pagar");
  return { ok: true };
}

// ---------- Pestaña Dominios: SPF / DKIM / DMARC ----------

async function doh(name: string, type: "TXT" | "MX" | "CNAME"): Promise<string[]> {
  try {
    const r = await fetch(`https://dns.google/resolve?name=${encodeURIComponent(name)}&type=${type}`, { headers: { accept: "application/dns-json" }, signal: AbortSignal.timeout(5000) });
    const j = await r.json();
    return (j?.Answer || []).map((a: Any) => String(a.data || "").replace(/^"|"$/g, "").replace(/" "/g, ""));
  } catch { return []; }
}

async function dnsOf(domain: string) {
  const [txt, dmarc, mx] = await Promise.all([doh(domain, "TXT"), doh(`_dmarc.${domain}`, "TXT"), doh(domain, "MX")]);
  let dkim: boolean | null = null;
  for (const sel of ["google", "selector1", "default", "s1-ionos", "s1"]) {
    const [t, c] = await Promise.all([doh(`${sel}._domainkey.${domain}`, "TXT"), doh(`${sel}._domainkey.${domain}`, "CNAME")]);
    if (t.some((x) => /v=DKIM1|p=/i.test(x)) || c.length) { dkim = true; break; }
  }
  return { spf: txt.some((x) => /^v=spf1/i.test(x)), dmarc: dmarc.some((x) => /^v=DMARC1/i.test(x)), mx: mx.length > 0, dkim };
}

async function domainsOverview(db: Any, userId: string) {
  const accs: Any[] = [];
  for (let off = 0; off < 6000; off += 1000) {
    const { data } = await db.from("email_accounts").select("email, smtp_host").eq("user_id", userId).range(off, off + 999);
    accs.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  const map = new Map<string, { name: string; mailboxes: number; provider: string; renew: string | null; shop: boolean; dns: Any }>();
  for (const a of accs) {
    const d = String(a.email || "").split("@")[1]?.toLowerCase();
    if (!d) continue;
    const h = String(a.smtp_host || "");
    const prov = /gmail|google/i.test(h) ? "google" : /office365|outlook/i.test(h) ? "microsoft" : "other";
    const cur = map.get(d) || { name: d, mailboxes: 0, provider: prov, renew: null, shop: false, dns: null };
    cur.mailboxes++;
    map.set(d, cur);
  }
  const { data: orders } = await db.from("mailbox_orders").select("domains, status").eq("user_id", userId).in("status", ["buying_domains", "creating", "connecting", "warming", "done"]);
  for (const o of orders || []) for (const d of (o.domains || []) as ODomain[]) {
    const cur = map.get(d.name) || { name: d.name, mailboxes: 0, provider: d.provider, renew: null, shop: true, dns: null };
    cur.shop = true; cur.renew = d.expire_on || cur.renew; cur.provider = d.provider;
    if (d.dns) cur.dns = { ...d.dns };
    map.set(d.name, cur);
  }
  const list = [...map.values()].sort((a, b) => Number(b.shop) - Number(a.shop) || b.mailboxes - a.mailboxes);
  // DNS: de la caché (24 h); como mucho 12 dominios nuevos por llamada (la pantalla vuelve a pedir).
  const names = list.map((d) => d.name);
  const cache = new Map<string, Any>();
  for (let i = 0; i < names.length; i += 300) {
    const { data } = await db.from("domain_dns_cache").select("*").in("domain", names.slice(i, i + 300)).gte("checked_at", new Date(Date.now() - 24 * 3600_000).toISOString());
    for (const c of data || []) cache.set(c.domain, c);
  }
  const todo = list.filter((d) => !d.dns && !cache.has(d.name)).slice(0, 12);
  const fresh = await Promise.all(todo.map(async (d) => ({ d: d.name, r: await dnsOf(d.name) })));
  if (fresh.length) await db.from("domain_dns_cache").upsert(fresh.map((f) => ({ domain: f.d, ...f.r, checked_at: nowIso() })), { onConflict: "domain" });
  for (const f of fresh) cache.set(f.d, f.r);
  const pending = list.filter((d) => !d.dns && !cache.has(d.name)).length;
  return {
    ok: true, pending,
    domains: list.map((d) => {
      const c = d.dns || cache.get(d.name) || null;
      return { name: d.name, mailboxes: d.mailboxes, provider: d.provider, shop: d.shop, renew: d.renew, dns: c ? { spf: c.spf ?? null, dkim: c.dkim ?? null, dmarc: c.dmarc ?? null } : null };
    }),
  };
}

// ---------- Montaje en Zapmail (cron) ----------

const CREDS = {
  google: { smtp_host: "smtp.gmail.com", smtp_port: 465, imap_host: "imap.gmail.com", imap_port: 993 },
  microsoft: { smtp_host: "smtp.office365.com", smtp_port: 587, imap_host: "outlook.office365.com", imap_port: 993 },
};

async function spentLast24h(db: Any): Promise<number> {
  const { data } = await db.from("mailbox_order_events").select("spend_usd").not("spend_usd", "is", null).gte("at", new Date(Date.now() - 24 * 3600_000).toISOString());
  return (data || []).reduce((s: number, e: Any) => s + Number(e.spend_usd || 0), 0);
}

type Step = { patch: Record<string, unknown>; next?: number };

async function attention(db: Any, o: Any, msg: string, data?: unknown): Promise<Step> {
  await logEvent(db, o.id, "attention", msg, { data });
  return { patch: { status: "needs_attention", last_error: msg.slice(0, 300) } };
}

/** queued → compra (dominios nuevos, o planes de pre-calentadas). */
async function stepQueued(db: Any, o: Any, s: Settings): Promise<Step> {
  const domains: ODomain[] = o.domains;
  let mailboxes: OMailbox[] = o.mailboxes;
  const toBuy = domains.filter((d) => !d.owned && !d.buy_requested_at);
  const estimate = o.prewarmed ? toBuy.length * SHOP.cost.prewarmedFirstMonthDomainUsd : toBuy.reduce((t, d) => t + (Number(d.price_usd) || 12.99), 0) + o.mailbox_count * SHOP.cost.mailboxUsd;
  const wallet = await walletBalance();
  if (wallet.balance < estimate) return attention(db, o, `Falta saldo en Zapmail: hay ${wallet.balance.toFixed(2)} $ y este pedido necesita unos ${estimate.toFixed(2)} $. Recarga el saldo y pulsa «Reintentar».`);
  const spent = await spentLast24h(db);
  if (spent + estimate > s.max_daily_spend_usd) return attention(db, o, `Tope diario de gasto en Zapmail (${s.max_daily_spend_usd} $): hoy van ${spent.toFixed(2)} $. Sube el tope o espera y pulsa «Reintentar».`);

  if (o.prewarmed) {
    // Siguen libres? (otro cliente de Zapmail pudo comprarlos)
    const list = await prewarmedByName(toBuy.map((d) => d.name));
    const gone = toBuy.filter((d) => !list.find((x) => x.domainId === d.prewarmed_id));
    if (gone.length) return attention(db, o, `Pre-calentados ya vendidos: ${gone.map((d) => d.name).join(", ")}. Habla con el cliente para elegir otros.`);
    for (const d of toBuy) {
      d.buy_requested_at = nowIso();
      await db.from("mailbox_orders").update({ domains, updated_at: nowIso() }).eq("id", o.id); // ANTES de comprar
      try {
        await buyPrewarmedStarter();
        await logEvent(db, o.id, "spend", `Plan pre-calentado (1 dominio, 3 buzones) para ${d.name}`, { spend_usd: SHOP.cost.prewarmedFirstMonthDomainUsd });
      } catch (e) {
        const ze = e as ZapError;
        if (ze.status >= 400 && ze.status < 500) d.buy_requested_at = null; // no se cobró
        await db.from("mailbox_orders").update({ domains }).eq("id", o.id);
        return attention(db, o, `Zapmail no vendió el plan pre-calentado (${ze.status || "sin respuesta"}): ${ze.message}`);
      }
    }
    try {
      await assignPrewarmed(domains.map((d) => d.prewarmed_id!).filter(Boolean));
      await logEvent(db, o.id, "assign", `Pre-calentados asignados: ${domains.map((d) => d.name).join(", ")}`);
    } catch (e) {
      return attention(db, o, `Planes comprados pero Zapmail no asignó los dominios: ${(e as Error).message}. Asígnalos en Zapmail y pulsa «Reintentar».`);
    }
    return { patch: { status: "creating", domains, provision_requested_at: nowIso() }, next: 3 };
  }

  // Dominios nuevos: se vuelve a mirar la disponibilidad (sin caché); si alguno se vendió, se cambia por uno parecido.
  if (toBuy.length) {
    const av = await availability(db, toBuy.map((d) => d.name), 0);
    const purchase: ODomain[] = [];
    for (const d of toBuy) {
      if (buyable(av.get(d.name))) { d.price_usd = av.get(d.name)!.price; purchase.push(d); continue; }
      const mine = (await findDomains(d.name)).find((x) => x.domain === d.name);
      if (mine) {
        d.zap_id = mine.id; d.status = mine.status; d.expire_on = mine.expireOn; d.buy_requested_at = nowIso();
        await logEvent(db, o.id, "warn", `${d.name} ya está en nuestro Zapmail: no se compra otra vez`);
        continue;
      }
      const alts = candidateDomains(keywordFrom(d.name), 20).filter((n) => !domains.find((x) => x.name === n));
      const avAlt = await availability(db, alts, 30);
      const taken = await takenDomains(db, alts, o.id);
      const alt = alts.find((n) => buyable(avAlt.get(n)) && !taken.has(n));
      if (!alt) return attention(db, o, `${d.name} ya no está libre y no encontré otro parecido. Elige uno a mano.`);
      await logEvent(db, o.id, "swap", `${d.name} se vendió: se cambia por ${alt}`);
      mailboxes = mailboxes.map((m) => (m.domain === d.name ? { ...m, domain: alt, email: `${m.username}@${alt}` } : m));
      d.name = alt; d.price_usd = avAlt.get(alt)!.price;
      purchase.push(d);
    }
    for (const d of purchase) d.buy_requested_at = nowIso();
    await db.from("mailbox_orders").update({ domains, mailboxes, updated_at: nowIso() }).eq("id", o.id); // ANTES de comprar
    for (let i = 0; i < purchase.length; i += 20) {
      const chunk = purchase.slice(i, i + 20);
      try {
        const r = await buyDomains(chunk.map((d) => d.name));
        await logEvent(db, o.id, "spend", `Dominios comprados: ${chunk.map((d) => d.name).join(", ")}`, {
          spend_usd: chunk.reduce((t, d) => t + (Number(d.price_usd) || 0), 0), data: { invoiceLink: r.invoiceLink, message: r.message },
        });
      } catch (e) {
        const ze = e as ZapError;
        if (ze.status >= 400 && ze.status < 500) {
          for (const d of chunk) d.buy_requested_at = null; // Zapmail lo rechazó: no hubo compra
          await db.from("mailbox_orders").update({ domains }).eq("id", o.id);
          const why = ze.status === 425 ? "faltan los datos de facturación en Zapmail" : ze.message;
          return attention(db, o, `Zapmail no compró los dominios (${ze.status}): ${why}`);
        }
        // Sin respuesta: la compra pudo hacerse. No se repite; el paso siguiente mira si aparecen.
        await logEvent(db, o.id, "warn", `Compra de dominios sin respuesta (${ze.message}); se comprueba si aparecen`);
      }
    }
  }
  return { patch: { status: "buying_domains", domains, mailboxes }, next: 2 };
}

/** buying_domains → todos ACTIVE en Zapmail. */
async function stepBuying(db: Any, o: Any): Promise<Step> {
  const domains: ODomain[] = o.domains;
  let pending = 0;
  for (const d of domains) {
    if (d.owned) continue;
    const found = (await findDomains(d.name)).find((x) => x.domain === d.name);
    if (found) { d.zap_id = found.id; d.status = found.status; d.expire_on = found.expireOn; }
    if (!found || found.status !== "ACTIVE") pending++;
    const since = d.buy_requested_at ? Date.now() - new Date(d.buy_requested_at).getTime() : 0;
    if (!found && since > 25 * 60_000) return attention(db, o, `${d.name} no aparece en Zapmail 25 min después de comprarlo. Mira si quedó una factura sin pagar en Zapmail y pulsa «Reintentar».`, { domains });
    if (found && found.status !== "ACTIVE" && since > 6 * 3600_000) return attention(db, o, `${d.name} lleva 6 h en estado ${found.status} en Zapmail.`, { domains });
  }
  if (pending) return { patch: { domains }, next: 3 };
  await logEvent(db, o.id, "domains", "Dominios activos en Zapmail");
  return { patch: { status: "creating", domains }, next: 0 };
}

/** creating → pide los buzones (una vez) y espera a que estén ACTIVE con su contraseña. */
async function stepCreating(db: Any, o: Any): Promise<Step> {
  const domains: ODomain[] = o.domains;
  const mailboxes: OMailbox[] = o.mailboxes;
  if (!o.provision_requested_at) {
    for (const d of domains.filter((x) => x.owned && !x.zap_id)) {
      const f = (await findDomains(d.name)).find((x) => x.domain === d.name);
      if (f) { d.zap_id = f.id; d.status = f.status; d.expire_on = f.expireOn; }
    }
    for (const prov of ["google", "microsoft"] as const) {
      const ds = domains.filter((d) => d.provider === prov && !d.provision_at);
      if (!ds.length) continue;
      for (const d of ds) d.provision_at = nowIso();
      await db.from("mailbox_orders").update({ domains, mailboxes, updated_at: nowIso() }).eq("id", o.id); // ANTES de pedir
      const reqs = ds.map((d) => ({
        domainName: d.name,
        mailboxes: mailboxes.filter((m) => m.domain === d.name).map((m) => ({ mailboxUsername: m.username, firstName: m.first_name, lastName: m.last_name })),
      }));
      try {
        const r = await provisionMailboxes(reqs, prov === "microsoft" ? "MICROSOFT" : "GOOGLE");
        await logEvent(db, o.id, "spend", `Buzones pedidos (${prov}): ${r.succeeded.length} bien, ${r.failed.length} con error`, {
          spend_usd: r.slotsPurchased * SHOP.cost.mailboxUsd, data: { failed: r.failed, slotsPurchased: r.slotsPurchased },
        });
        for (const s of r.succeeded) { const m = mailboxes.find((x) => x.email === s.email); if (m) { m.zap_id = s.id; m.status = "IN_PROGRESS"; } }
        for (const f of r.failed) {
          const m = mailboxes.find((x) => x.email === f.email);
          if (m && !/already exists/i.test(f.reason)) { m.status = "FAILED"; m.error = f.reason.slice(0, 200); }
        }
      } catch (e) {
        const ze = e as ZapError;
        if (ze.status === 409) {
          // Otro alta en curso en el workspace: no se cobró nada; solo este proveedor se vuelve a pedir en 2 minutos.
          for (const d of ds) d.provision_at = null;
          await db.from("mailbox_orders").update({ domains, mailboxes }).eq("id", o.id);
          return { patch: { mailboxes, domains }, next: 2 };
        }
        if (ze.status >= 400 && ze.status < 500) {
          for (const d of ds) d.provision_at = null;
          await db.from("mailbox_orders").update({ domains, mailboxes }).eq("id", o.id);
          return attention(db, o, `Zapmail no creó los buzones (${ze.status}): ${ze.message}`);
        }
        await logEvent(db, o.id, "warn", `Alta de buzones sin respuesta (${ze.message}); se comprueba si aparecen`);
      }
    }
    if (mailboxes.every((m) => m.status === "FAILED")) return attention(db, o, "Zapmail rechazó todos los buzones", { mailboxes });
    return { patch: { mailboxes, domains, provision_requested_at: nowIso() }, next: 3 };
  }
  // Esperar a que estén creados.
  let waiting = 0;
  for (const d of domains) {
    const list = await boxesOn(d.name);
    // Pre-calentados: los buzones son los que trae el dominio (se toman tal cual los da Zapmail).
    if (o.prewarmed && list.length) {
      for (const z of list) {
        if (!mailboxes.find((x) => x.email === z.email)) {
          mailboxes.push({ username: z.username || z.email.split("@")[0], domain: d.name, first_name: z.firstName, last_name: z.lastName, provider: "google", email: z.email });
        }
      }
      for (let i = mailboxes.length - 1; i >= 0; i--) {
        if (mailboxes[i].domain === d.name && !list.find((z) => z.email === mailboxes[i].email)) mailboxes.splice(i, 1);
      }
    }
    for (const m of mailboxes.filter((x) => x.domain === d.name && x.status !== "FAILED")) {
      const z = list.find((x) => x.email === m.email);
      if (!z) { waiting++; continue; }
      m.zap_id = z.id; m.status = z.status;
      const prov = z.serviceProvider === "MICROSOFT" ? "microsoft" : z.serviceProvider === "GOOGLE" ? "google" : m.provider;
      m.provider = prov;
      const hasCred = prov === "google" ? !!z.appPassword : !!z.password;
      if (z.status !== "ACTIVE" || !hasCred) waiting++;
    }
    if (!d.zap_id) { const f = (await findDomains(d.name)).find((x) => x.domain === d.name); if (f) { d.zap_id = f.id; d.expire_on = f.expireOn; } }
  }
  const since = Date.now() - new Date(o.provision_requested_at).getTime();
  // DNS (lo comprueba Zapmail en vivo): para el paso «DNS configurado».
  const ids = domains.map((d) => d.zap_id).filter(Boolean) as string[];
  if (ids.length) {
    try {
      const dns = await dnsCheck(ids);
      for (const d of domains) { const x = dns.get(d.name); if (x) d.dns = x; }
    } catch { /* se vuelve a mirar */ }
  }
  if (waiting) {
    if (since > 24 * 3600_000) return attention(db, o, `${waiting} buzones siguen sin crearse 24 h después`, { mailboxes });
    return { patch: { mailboxes, domains }, next: 3 };
  }
  await logEvent(db, o.id, "mailboxes", "Buzones creados en Zapmail");
  return { patch: { status: "connecting", mailboxes, domains }, next: 0 };
}

/** connecting → cada buzón entra en la plataforma, se prueba y se manda a calentar en Instantly. */
async function stepConnecting(db: Any, o: Any, deadline: number): Promise<Step> {
  const mailboxes: OMailbox[] = o.mailboxes;
  const byDomain = new Map<string, Awaited<ReturnType<typeof mailboxesOf>>>();
  let left = 0;
  for (const m of mailboxes) {
    if (m.status === "FAILED" || m.status === "CONNECTED") continue;
    if (Date.now() > deadline) { left++; continue; }
    if (!byDomain.has(m.domain)) byDomain.set(m.domain, await boxesOn(m.domain));
    const z = byDomain.get(m.domain)!.find((x) => x.email === m.email);
    const pass = z ? (m.provider === "google" ? String(z.appPassword || "").replace(/\s+/g, "") : String(z.password || "")) : "";
    // Cualquier fallo cuenta un intento: a los 40 (unas 2 h) el buzón se da por fallido y el pedido sigue.
    const giveUp = async (why: string) => {
      m.tries = (m.tries || 0) + 1; m.error = why.slice(0, 200);
      if (m.tries >= 40) {
        if (m.account_id) await db.from("email_accounts").update({ status: "error", last_error: m.error }).eq("id", m.account_id);
        m.status = "FAILED";
        await logEvent(db, o.id, "attention", `${m.email} no conecta: ${m.error}`);
      } else left++;
    };
    if (!z || !pass) { await giveUp(!z ? "Zapmail aún no lo muestra" : "Zapmail aún no da su contraseña"); continue; }
    const c = CREDS[m.provider];
    const row = {
      ...c, smtp_username: m.email, smtp_password: pass, imap_username: m.email, imap_password: pass,
      first_name: m.first_name, last_name: m.last_name, updated_at: nowIso(),
    };
    let accountId = m.account_id || null;
    if (!accountId) {
      const { data: ex } = await db.from("email_accounts").select("id, tags").eq("user_id", o.user_id).eq("email", m.email).maybeSingle();
      if (ex) {
        accountId = ex.id;
        await db.from("email_accounts").update({ ...row, tags: [...new Set([...(ex.tags || []), "zapmail", "funnyleads-buzones"])] }).eq("id", ex.id);
      } else {
        const { data: ins, error } = await db.from("email_accounts").insert({
          ...row, user_id: o.user_id, email: m.email, status: "pending", daily_limit: 15, tags: ["zapmail", "funnyleads-buzones"],
        }).select("id").single();
        if (error || !ins) { await giveUp(`No se pudo guardar el buzón: ${error?.message || ""}`); continue; }
        accountId = ins.id;
      }
      m.account_id = accountId;
    }
    // La prueba de siempre: SMTP e IMAP de verdad.
    const [smtp, imap] = await Promise.all([
      probarSmtp(c.smtp_host, c.smtp_port, m.email, pass).catch((e) => ({ ok: false, error: String(e?.message || e) })),
      probarImap(c.imap_host, c.imap_port, m.email, pass).catch((e) => ({ ok: false, error: String(e?.message || e) })),
    ]);
    if (!smtp.ok || !imap.ok) {
      // Google tarda a veces unos minutos en dejar entrar con la contraseña nueva: hasta 2 h de reintentos.
      await giveUp([smtp.ok ? "" : `SMTP: ${smtp.error}`, imap.ok ? "" : `IMAP: ${imap.error}`].filter(Boolean).join(" · "));
      continue;
    }
    await db.from("email_accounts").update({ status: "connected", last_error: null, last_health_check: nowIso(), instantly_requested_at: nowIso(), instantly_attempts: 0, instantly_retry_at: nowIso() }).eq("id", accountId);
    m.status = "CONNECTED"; m.error = null;
    // Calentamiento en Instantly (si falla, el cron instantly-sync lo retoma: lleva instantly_requested_at).
    const { data: acc } = await db.from("email_accounts").select(INSTANTLY_ACCOUNT_COLS).eq("id", accountId).maybeSingle();
    if (acc) {
      const r = await syncAccountToInstantly(db, acc as unknown as InstantlyAccountRow, { reconnect: true }).catch((e) => ({ ok: false, warming: false, error: String(e) }));
      if (!r.warming) await logEvent(db, o.id, "warn", `${m.email}: calentamiento pendiente (${(r as Any).error || "se reintenta solo"})`);
    }
  }
  if (left) {
    await db.from("mailbox_orders").update({ mailboxes }).eq("id", o.id);
    return { patch: { mailboxes }, next: 3 };
  }
  const ok = mailboxes.filter((m) => m.status === "CONNECTED").length;
  if (!ok) return attention(db, o, "Ningún buzón ha podido conectarse", { mailboxes });
  await logEvent(db, o.id, "connected", `${ok} buzones conectados y calentando en Instantly`);
  const failed = mailboxes.filter((m) => m.status === "FAILED").length;
  if (failed) {
    // El cliente paga por todos: que el equipo lo vea (reponerlos o devolver la parte).
    const msg = `${failed} de ${mailboxes.length} buzones no se pudieron montar: repónlos o devuelve la parte en Stripe`;
    await logEvent(db, o.id, "attention", msg);
    const warmUntil = o.prewarmed ? nowIso() : new Date(Date.now() + WARM_DAYS * 86_400_000).toISOString();
    return { patch: { status: "warming", mailboxes, connected_at: nowIso(), warm_until: warmUntil, last_error: msg }, next: o.prewarmed ? 0 : WARM_DAYS * 1440 };
  }
  const warmUntil = o.prewarmed ? nowIso() : new Date(Date.now() + WARM_DAYS * 86_400_000).toISOString();
  return { patch: { status: "warming", mailboxes, connected_at: nowIso(), warm_until: warmUntil }, next: o.prewarmed ? 0 : WARM_DAYS * 1440 };
}

/** warming → pasado el calentamiento, a sus campañas activas (si lo pidió) y listo. */
async function stepWarming(db: Any, o: Any): Promise<Step> {
  if (o.warm_until && Date.now() < new Date(o.warm_until).getTime()) return { patch: {}, next: Math.ceil((new Date(o.warm_until).getTime() - Date.now()) / 60_000) };
  const ids = (o.mailboxes as OMailbox[]).filter((m) => m.status === "CONNECTED" && m.account_id).map((m) => m.account_id!);
  let added = 0;
  if (o.add_to_campaigns && ids.length) {
    const { data: camps } = await db.from("campaigns").select("id").eq("user_id", o.user_id).eq("status", "active").limit(100);
    const rows = (camps || []).flatMap((c: Any) => ids.map((a) => ({ campaign_id: c.id, account_id: a })));
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await db.from("campaign_accounts").upsert(rows.slice(i, i + 500), { onConflict: "campaign_id,account_id", ignoreDuplicates: true });
      if (!error) added += rows.slice(i, i + 500).length;
    }
  }
  await logEvent(db, o.id, "done", o.add_to_campaigns ? `Listo: buzones añadidos a ${added ? "sus campañas activas" : "ninguna campaña (no tiene activas)"}` : "Listo");
  return { patch: { status: "done", completed_at: nowIso() } };
}

async function tick(db: Any) {
  const s = await getSettings(db);
  const deadline = Date.now() + 100_000;
  // Pagos abiertos que nadie terminó.
  await db.from("mailbox_orders").update({ status: "expired", updated_at: nowIso() }).eq("status", "awaiting_payment").lt("created_at", new Date(Date.now() - 3 * 3600_000).toISOString());
  const { data: due } = await db.from("mailbox_orders").select("*")
    .in("status", ["queued", "buying_domains", "creating", "connecting", "warming"]).lte("next_run_at", nowIso())
    .order("next_run_at").limit(6);
  const done: string[] = [];
  for (const o of due || []) {
    if (Date.now() > deadline) break;
    // Cerrojo: dos ticks a la vez nunca tocan el mismo pedido.
    const { data: lock } = await db.from("mailbox_orders").update({ locked_until: inMin(4) })
      .eq("id", o.id).eq("status", o.status).lte("next_run_at", nowIso()).or(`locked_until.is.null,locked_until.lt.${nowIso()}`).select("*");
    if (!lock?.length) continue;
    const fresh = lock[0];
    let step: Step;
    try {
      // Nada que cueste dinero si la suscripción de Stripe no está al día (baja o impago justo después de pagar).
      if (["queued", "buying_domains", "creating"].includes(fresh.status) && !["active", "trialing"].includes(fresh.subscription_status || "")) {
        step = await attention(db, fresh, `La suscripción de Stripe está «${fresh.subscription_status || "sin datos"}»: no se gasta nada en Zapmail hasta que esté al día.`);
      } else step = await runStep(db, fresh, s, deadline);
    } catch (e) {
      const msg = e instanceof ZapError ? `Zapmail ${e.status || ""}: ${e.message}` : String((e as Error)?.message || e);
      const attempts = (fresh.attempts || 0) + 1;
      if (attempts >= 8) step = await attention(db, fresh, `Fallo repetido: ${msg}`);
      else step = { patch: { attempts, last_error: msg.slice(0, 300) }, next: Math.min(30, 2 * attempts) };
    }
    const patch = { ...step.patch, locked_until: null, updated_at: nowIso(), next_run_at: inMin(step.next ?? 2), ...(step.patch.status && step.patch.status !== fresh.status ? { attempts: 0 } : {}) };
    // Solo si nadie (el equipo) lo ha cancelado mientras tanto.
    await db.from("mailbox_orders").update(patch).eq("id", fresh.id).eq("status", fresh.status);
    done.push(`${fresh.id.slice(0, 8)}:${fresh.status}→${(step.patch.status as string) || fresh.status}`);
  }
  return { ok: true, processed: done };
}

function runStep(db: Any, o: Any, s: Settings, deadline: number): Promise<Step> {
  if (o.status === "queued") return stepQueued(db, o, s);
  if (o.status === "buying_domains") return stepBuying(db, o);
  if (o.status === "creating") return stepCreating(db, o);
  if (o.status === "connecting") return stepConnecting(db, o, deadline);
  return stepWarming(db, o);
}

// ---------- Equipo ----------

async function adminOverview(db: Any) {
  const settings = await getSettings(db);
  let zap: Any = { ok: false };
  try {
    const [w, ws] = await Promise.all([walletBalance(), currentWorkspace()]);
    zap = { ok: true, wallet: w.balance, autoRecharge: w.autoRecharge, workspace: ws?.name || null, role: ws?.role || null };
  } catch (e) {
    zap = { ok: false, error: e instanceof ZapError ? `${e.status}: ${e.message}` : String((e as Error)?.message || e) };
  }
  const { data: orders } = await db.from("mailbox_orders").select("*").neq("status", "expired").order("created_at", { ascending: false }).limit(150);
  const userIds = [...new Set((orders || []).map((o: Any) => o.user_id))];
  const { data: profs } = userIds.length ? await db.from("profiles").select("user_id, full_name, company_name, contact_email").in("user_id", userIds) : { data: [] };
  const spent = await spentLast24h(db);
  return {
    ok: true, settings, zapmail: zap, spent24h: spent,
    orders: (orders || []).map((o: Any) => {
      const p = (profs || []).find((x: Any) => x.user_id === o.user_id);
      const q = quote({ provider: o.provider, pack: o.pack, quantity: o.mailbox_count, prewarmed: o.prewarmed, domains: (o.domains || []).map((d: ODomain) => ({ name: d.name, owned: d.owned, count: d.count, freeSlots: 5, prewarmedCount: d.count })) },
        Object.fromEntries((o.domains || []).map((d: ODomain) => [d.name, Number(d.price_usd) || 12.99])));
      return {
        id: o.id, status: o.status, created_at: o.created_at, paid_at: o.paid_at, provider: o.provider, pack: o.pack, prewarmed: o.prewarmed,
        mailbox_count: o.mailbox_count, monthly_cents: o.monthly_cents, one_time_cents: o.one_time_cents, subscription_status: o.subscription_status,
        last_error: o.last_error, client: p?.company_name || p?.full_name || p?.contact_email || o.user_id.slice(0, 8),
        domains: (o.domains || []).map((d: ODomain) => d.name), cost_monthly_usd: q.costMonthlyUsd, cost_upfront_usd: q.costUpfrontUsd,
        warm_until: o.warm_until,
      };
    }),
  };
}

async function adminOrder(db: Any, actor: string, id: string, op: string) {
  const { data: o } = await db.from("mailbox_orders").select("*").eq("id", id).maybeSingle();
  if (!o) return { ok: false, error: "Pedido no encontrado" };
  // Mientras el cron trabaja en él (compra en curso), nada de cancelar ni dar de baja: se pisarían.
  if (["cancel", "remove", "retry"].includes(op) && o.locked_until && new Date(o.locked_until).getTime() > Date.now()) {
    return { ok: false, error: "Se está procesando ahora mismo: prueba en un par de minutos" };
  }
  if (op === "approve") {
    if (o.status !== "review") return { ok: false, error: "Solo se aprueban pedidos pagados en revisión" };
    if (!["active", "trialing"].includes(o.subscription_status || "")) return { ok: false, error: `La suscripción de Stripe está «${o.subscription_status || "sin datos"}»: no se aprueba` };
    await db.from("mailbox_orders").update({ status: "queued", approved_at: nowIso(), next_run_at: nowIso(), updated_at: nowIso() }).eq("id", id).eq("status", "review");
    await logEvent(db, id, "approve", "Aprobado: se monta en Zapmail", { actor });
    return { ok: true };
  }
  if (op === "retry") {
    if (o.status !== "needs_attention") return { ok: false, error: "Solo se reintentan pedidos que necesitan atención" };
    // Vuelve al paso donde se quedó: lo deduce de lo que ya está hecho (nunca repite una compra hecha).
    const doms: ODomain[] = o.domains || [];
    const boxes: OMailbox[] = o.mailboxes || [];
    let back = "queued";
    if (boxes.some((m) => m.status === "CONNECTED") || o.connected_at) back = o.connected_at ? "warming" : "connecting";
    else if (o.provision_requested_at) back = "creating";
    else if (doms.filter((d) => !d.owned).every((d) => d.buy_requested_at)) back = doms.every((d) => d.owned || d.status === "ACTIVE") ? "creating" : "buying_domains";
    if (back === "connecting") {
      // Los que fallaron al conectar (ya tenían cuenta) vuelven a intentarlo desde cero.
      for (const m of boxes) if (m.status === "FAILED" && m.account_id) { m.status = "ACTIVE"; m.tries = 0; m.error = null; }
      for (const m of boxes) if (m.status !== "CONNECTED" && m.status !== "FAILED") m.tries = 0;
    }
    let extraPatch: Record<string, unknown> = {};
    if (back === "creating" && o.provision_requested_at && Date.now() - new Date(o.provision_requested_at).getTime() > 20 * 3600_000) {
      // Se le dan otras 24 h de espera (nunca se vuelve a pedir el alta: ya está pedida).
      extraPatch = { provision_requested_at: nowIso() };
    }
    if (o.prewarmed && back !== "warming" && back !== "connecting") {
      // Pre-calentadas: los planes ya comprados NO se vuelven a comprar (queued solo compra los que faltan y asigna).
      back = o.provision_requested_at ? "creating" : "queued";
    } else if (back === "buying_domains") {
      // Un dominio comprado que no aparece en Zapmail: si de verdad no está (la reserva sin pagar caduca a los
      // ~5 min), se olvida esa compra para pedirlo otra vez; si ya está, se sigue esperando a que se active.
      for (const d of doms.filter((x) => !x.owned && x.buy_requested_at && !x.zap_id)) {
        const f = (await findDomains(d.name)).find((x) => x.domain === d.name);
        if (f) { d.zap_id = f.id; d.status = f.status; d.buy_requested_at = nowIso(); }
        else { d.buy_requested_at = null; back = "queued"; }
      }
    }
    await db.from("mailbox_orders").update({ status: back, domains: doms, mailboxes: boxes, ...extraPatch, next_run_at: nowIso(), attempts: 0, last_error: null, updated_at: nowIso() }).eq("id", id).eq("status", "needs_attention");
    await logEvent(db, id, "retry", `Reintento desde «${back}»`, { actor });
    return { ok: true, status: back };
  }
  if (op === "cancel") {
    if (!["review", "needs_attention", "awaiting_payment", "queued"].includes(o.status)) return { ok: false, error: "Ya se ha empezado a montar: usa «Dar de baja»" };
    const spent = (o.domains || []).some((d: ODomain) => d.buy_requested_at) || !!o.provision_requested_at;
    if (spent) return { ok: false, error: "Ya se compró algo en Zapmail: usa «Dar de baja» para que deje de cobrarse" };
    await db.from("mailbox_orders").update({ status: "cancelled", cancelled_at: nowIso(), updated_at: nowIso() }).eq("id", id).eq("status", o.status);
    await logEvent(db, id, "cancel", "Cancelado por el equipo (si estaba pagado, devuelve el pago en Stripe)", { actor });
    return { ok: true };
  }
  if (op === "remove") {
    // Baja: deja de enviar ya y Zapmail los borra al renovar. Destructivo: solo el equipo y con confirmación.
    const boxes: OMailbox[] = o.mailboxes || [];
    // Un dominio que otro pedido vivo del cliente también usa no se borra entero: solo los buzones de este pedido.
    const { data: others } = await db.from("mailbox_orders").select("domains").eq("user_id", o.user_id).neq("id", id).not("status", "in", "(cancelled,expired)");
    const shared = new Set(((others || []) as Any[]).flatMap((x) => ((x.domains || []) as ODomain[]).map((d) => d.name)));
    const wholeDomain = (d: ODomain) => !d.owned && !!d.zap_id && !o.prewarmed && !shared.has(d.name);
    const doms = (o.domains || []).filter(wholeDomain).map((d: ODomain) => d.zap_id);
    const ownedBoxIds = boxes.filter((m) => m.zap_id && !(o.domains || []).find((d: ODomain) => d.name === m.domain && wholeDomain(d))).map((m) => m.zap_id!);
    const spentSomething = (o.domains || []).some((d: ODomain) => d.buy_requested_at) || !!o.provision_requested_at;
    if (spentSomething && !doms.length && !ownedBoxIds.length) {
      return { ok: false, error: "No encuentro en Zapmail qué dar de baja de este pedido: hazlo a mano en Zapmail" };
    }
    try {
      if (doms.length) await scheduleRemoval(doms, true);
      if (ownedBoxIds.length) {
        await zap("/mailboxes/scheduled-removal", { method: "PUT", body: { mailboxIds: ownedBoxIds, remove: true } });
      }
    } catch (e) {
      return { ok: false, error: `Zapmail: ${(e as Error).message}` };
    }
    const accIds = boxes.map((m) => m.account_id).filter(Boolean);
    if (accIds.length) await db.from("email_accounts").update({ sending_paused_at: nowIso() }).in("id", accIds);
    await db.from("mailbox_orders").update({ status: "cancelled", cancelled_at: nowIso(), updated_at: nowIso() }).eq("id", id);
    await logEvent(db, id, "remove", `Baja programada en Zapmail (${doms.length} dominios, ${ownedBoxIds.length} buzones sueltos) y buzones en pausa${o.prewarmed ? ". Pre-calentados: revisa también en Zapmail que el plan quede cancelado" : ""}`, { actor });
    return { ok: true };
  }
  return { ok: false, error: "Acción no válida" };
}

// ---------- Entrada ----------

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const body = await req.json().catch(() => ({}));
  const action = String(body?.action || "");
  const db = admin();
  try {
    if (action === "tick") {
      if (!cronOrServiceAuthorised(req, body)) return json({ error: "Unauthorized" }, 401);
      return json(await tick(db));
    }
    // Comprobación de solo lectura del acceso a la API v3 (saldo y workspace; nada de credenciales).
    if (action === "zap_status") {
      if (!cronOrServiceAuthorised(req, body)) return json({ error: "Unauthorized" }, 401);
      const out: Record<string, unknown> = {};
      try { out.wallet = await walletBalance(); } catch (e) { out.wallet_error = e instanceof ZapError ? `${e.status}: ${e.message}` : String(e); }
      try { out.workspace = await currentWorkspace(); } catch (e) { out.workspace_error = e instanceof ZapError ? `${e.status}: ${e.message}` : String(e); }
      try {
        const d = await findDomains("");
        out.domains = { sample: d.length, statuses: [...new Set(d.map((x) => x.status))], providers: [...new Set(d.map((x) => x.serviceProvider))] };
      } catch (e) { out.domains_error = e instanceof ZapError ? `${e.status}: ${e.message}` : String(e); }
      // Disponibilidad (solo consulta, no compra nada): una marca inventada y un dominio que seguro está cogido.
      try {
        const names = ["funnyleads-prueba-dispo-7319.com", "google.com"];
        out.availability = await availableBulk(names);
      } catch (e) { out.availability_error = e instanceof ZapError ? `${e.status}: ${e.message}` : String(e); }
      return json(out);
    }
    if (action === "selftest") {
      if (!cronOrServiceAuthorised(req, body)) return json({ error: "Unauthorized" }, 401);
      return json(await selftest(db, req, String(body?.user_id || "")));
    }
    const user = await userFromRequest(req);
    if (!user) return json({ error: "Unauthorized" }, 401);

    if (action === "bootstrap") return json(await bootstrap(db, user));
    if (action === "search_domains") return json(await searchDomains(db, user.id, String(body?.q || "")));
    if (action === "search_prewarmed") {
      const s = await getSettings(db);
      if (!s.prewarmed_enabled) return json({ ok: false, error: "No disponible" });
      return json(await searchPrewarmed(db, String(body?.q || "")));
    }
    if (action === "checkout") return json(await checkout(db, req, user, body));
    if (action === "cancel_order") return json(await cancelUnpaid(db, user.id, String(body?.id || "")));
    if (action === "domains_overview") return json(await domainsOverview(db, user.id));

    // Equipo
    if (!(await isAdmin(db, user))) return json({ error: "Sin acceso" }, 403);
    if (action === "admin_overview") return json(await adminOverview(db));
    if (action === "admin_events") {
      const { data } = await db.from("mailbox_order_events").select("at, kind, message, spend_usd, actor").eq("order_id", String(body?.id || "")).order("at", { ascending: false }).limit(100);
      return json({ ok: true, events: data || [] });
    }
    if (action === "admin_settings") {
      const p = body?.patch || {};
      const patch: Record<string, unknown> = { updated_at: nowIso(), updated_by: user.id };
      for (const k of ["sales_enabled", "auto_fulfil", "microsoft_enabled", "prewarmed_enabled"]) if (typeof p[k] === "boolean") patch[k] = p[k];
      if (Number.isFinite(Number(p.max_daily_spend_usd))) patch.max_daily_spend_usd = Math.max(0, Math.min(20000, Number(p.max_daily_spend_usd)));
      if (Number.isFinite(Number(p.max_mailboxes_per_order))) patch.max_mailboxes_per_order = Math.max(1, Math.min(500, Math.floor(Number(p.max_mailboxes_per_order))));
      await db.from("mailbox_shop_settings").update(patch).eq("id", 1);
      return json({ ok: true, settings: await getSettings(db) });
    }
    if (action === "admin_order") return json(await adminOrder(db, user.email, String(body?.id || ""), String(body?.op || "")));
    return json({ error: "Acción no válida" }, 400);
  } catch (e) {
    const msg = e instanceof ZapError ? `Zapmail ${e.status}: ${e.message}` : String((e as Error)?.message || e);
    console.error(`[mailbox-shop] ${action}:`, msg.slice(0, 300));
    return json({ ok: false, error: msg.startsWith("Muchas búsquedas") ? msg : "Algo ha fallado. Inténtalo de nuevo en un momento." }, 200);
  }
});
