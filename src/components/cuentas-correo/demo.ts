// SOLO en desarrollo (/_diseno/app/buzones, sin iniciar sesión): datos de ejemplo del diseño para
// revisar la pantalla y el flujo de compra. Nunca entra en el build de producción (import dinámico tras DEV).
import { candidateDomains, type AccountRow } from "@/lib/cuentas-correo";

const day = 86_400_000;
const iso = (msAgo: number) => new Date(Date.now() - msAgo).toISOString();
const acc = (email: string, host: string, extra: Partial<AccountRow> = {}): AccountRow => ({
  id: email, email, first_name: email.startsWith("marc") ? "Marc" : "Lucía", last_name: email.startsWith("marc") ? "Ferrer" : "Romero",
  smtp_host: host, status: "connected", daily_limit: 50, sent_today: 38, warmup_score: 99, warmup_status_instantly: 1, instantly_account_status: 1,
  warmup_started_at: iso(60 * day), instantly_synced_at: iso(60 * day), sending_paused_at: null, created_at: iso(60 * day), ...extra,
});
const G = "smtp.gmail.com", M = "smtp.office365.com";

export const DEMO_ROWS: AccountRow[] = [
  acc("lucia@nexora-mail.com", G, { sent_today: 41, warmup_score: 100 }),
  acc("l.romero@nexora-mail.com", G, { sent_today: 38 }),
  acc("lucia@getnexora.com", G, { sent_today: 44, warmup_score: 98 }),
  acc("lucia.romero@getnexora.com", G, { sent_today: 12, warmup_score: null, warmup_started_at: iso(10 * day) }),
  acc("lucia@nexora-team.com", M, { sent_today: 36, warmup_score: 97 }),
  acc("l.romero@nexora-team.com", M, { sent_today: 29, warmup_score: 96 }),
  acc("marc@nexora-mail.com", G, { sent_today: 8, warmup_score: null, warmup_started_at: iso(7 * day) }),
  acc("marc@trynexora.com", M, { sent_today: 0, warmup_score: 81, sending_paused_at: iso(day) }),
];

export const DEMO_BOOT = {
  ok: true,
  settings: { sales_enabled: true, microsoft_enabled: true, prewarmed_enabled: true, max_mailboxes_per_order: 100 },
  keyword: "nexora", reference: "nexora.es", team: [{ first: "Lucía", last: "Romero" }, { first: "Marc", last: "Ferrer" }],
  owned: [{ name: "nexorahq.com", provider: "google" as const, freeSlots: 2, usedNames: ["lucia", "l.romero", "marc"] }],
  isAdmin: true,
  recommendation: { mailboxes: 5, campaign: "CEOs SaaS Madrid", target: 600 },
};

export async function demoShop(action: string, extra: Record<string, unknown>): Promise<any> {
  await new Promise((r) => setTimeout(r, 350));
  if (action === "search_domains") {
    const kw = String(extra.q || "nexora");
    return { ok: true, keyword: kw, domains: candidateDomains(kw, 20).map((name, i) => ({ name, available: i % 7 !== 3 })) };
  }
  if (action === "search_prewarmed") {
    return { ok: true, domains: ["outreachpilot.com", "salesgrowthhq.com", "leadflowmail.com", "meetpipeline.com"].map((name, i) => ({
      domainId: `pw${i}`, name, mailboxes: [{ username: "anna", firstName: "Anna", lastName: "Smith" }, { username: "a.smith", firstName: "Anna", lastName: "Smith" }, { username: "anna.smith", firstName: "Anna", lastName: "Smith" }],
    })) };
  }
  if (action === "domains_overview") {
    return { ok: true, pending: 0, domains: [
      { name: "nexora-mail.com", mailboxes: 4, provider: "google", shop: true, renew: "2027-11-12", dns: { spf: true, dkim: true, dmarc: true } },
      { name: "getnexora.com", mailboxes: 3, provider: "google", shop: true, renew: "2027-11-12", dns: { spf: true, dkim: true, dmarc: true } },
      { name: "nexora-team.com", mailboxes: 3, provider: "microsoft", shop: true, renew: "2027-12-03", dns: { spf: true, dkim: true, dmarc: true } },
      { name: "trynexora.com", mailboxes: 2, provider: "microsoft", shop: false, renew: null, dns: { spf: true, dkim: null, dmarc: false } },
    ] };
  }
  if (action === "checkout") return { ok: false, error: "Modo demostración: aquí se abriría el pago de Stripe" };
  if (action === "admin_overview") {
    return { ok: true, spent24h: 0, zapmail: { ok: true, wallet: 0, autoRecharge: false, workspace: "demo" },
      settings: { sales_enabled: true, auto_fulfil: false, microsoft_enabled: false, prewarmed_enabled: false, max_mailboxes_per_order: 100, max_daily_spend_usd: 600 },
      orders: [{ id: "demo-1", status: "review", created_at: iso(3600_000), paid_at: iso(3500_000), provider: "google", pack: "pack15", prewarmed: false, mailbox_count: 15,
        monthly_cents: 6400, one_time_cents: 0, subscription_status: "active", last_error: null, client: "Nexora", domains: ["getnexora.com", "trynexora.com", "nexorahq.com", "meetnexora.com", "nexora-team.com"],
        cost_monthly_usd: 51.66, cost_upfront_usd: 109.95, warm_until: null }] };
  }
  return { ok: true, events: [] };
}
