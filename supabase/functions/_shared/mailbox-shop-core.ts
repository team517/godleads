// Tienda de buzones (Cuentas de correo, 18-12-2026): precios, reglas y nombres.
// Código puro (sin Deno ni navegador): lo usan la función mailbox-shop —que es la que manda— y la
// pantalla, para enseñar el mismo precio que luego se cobra. Si cambias un precio, cámbialo aquí.

export type Provider = "google" | "microsoft" | "mix";
export type PackId = "single" | "pack15" | "pack30" | "pack60";

export const SHOP = {
  currency: "eur",
  /** Sueltas: de 1 a 10 buzones, a precio por buzón. */
  singleMax: 10,
  singleMailboxCents: 490,
  /** Dominio nuevo: registro, renovación anual y DNS, prorrateado al mes. */
  domainCents: 190,
  /** Pre-calentadas (dominios y buzones de Zapmail con semanas de calentamiento). */
  prewarmedMailboxCents: 990,
  prewarmedPackMailboxCents: 890,
  prewarmedSetupCents: 500,
  perDomainMax: 5,
  perDomainDefault: 3,
  /** Dominios por encima de este precio (premium) no se compran. */
  maxDomainUsd: 20,
  allowedTlds: ["com", "net", "org", "co"],
  safePerMailboxDay: 30,
  /** Días de calentamiento antes de meter un buzón nuevo en campañas (y de darlo por «listo»). */
  warmDays: 14,
  packs: [
    { id: "pack15" as const, name: "Pack 15", mailboxes: 15, cents: 6400 },
    { id: "pack30" as const, name: "Pack 30", mailboxes: 30, cents: 11900 },
    { id: "pack60" as const, name: "Pack 60", mailboxes: 60, cents: 22900 },
  ],
  /** Lo que nos cuesta en Zapmail (USD), para el margen del panel del equipo. */
  cost: { mailboxUsd: 3.0, domainUsdYear: 15.99, prewarmedMailboxUsd: 8, prewarmedFirstMonthDomainUsd: 39, usdToEur: 0.93 },
};

export const packOf = (id: string) => SHOP.packs.find((p) => p.id === id) || null;
export const isPackId = (id: string): id is PackId => id === "single" || !!packOf(id);

/** Buzones que pide el pedido: en sueltas los que elige; en un pack, los del pack. */
export function mailboxesFor(pack: PackId, quantity: number): number {
  const p = packOf(pack);
  return p ? p.mailboxes : Math.max(0, Math.floor(quantity || 0));
}

/** Dominios que hacen falta para N buzones con `per` por dominio (nunca más de 5 por dominio). */
export function domainsNeeded(mailboxes: number, per: number): number {
  const p = Math.min(SHOP.perDomainMax, Math.max(1, Math.floor(per || 1)));
  return mailboxes > 0 ? Math.ceil(mailboxes / p) : 0;
}

/** Reparte N buzones entre D dominios lo más igual posible: 10 en 4 → [3,3,2,2]. */
export function distribute(n: number, d: number): number[] {
  if (d <= 0) return [];
  const base = Math.floor(n / d), extra = n % d;
  return Array.from({ length: d }, (_, i) => base + (i < extra ? 1 : 0));
}

/** En «Mitad y mitad» los dominios se alternan: un dominio es de un solo proveedor. */
export function providerForDomain(provider: Provider, index: number): "google" | "microsoft" {
  if (provider === "mix") return index % 2 === 0 ? "google" : "microsoft";
  return provider;
}

// ---------- Dominios y nombres ----------

export function normalizeDomain(raw: string): string | null {
  const d = String(raw || "").trim().toLowerCase()
    .replace(/^[a-z]+:\/\//, "").replace(/^www\./, "").replace(/[\/?#].*$/, "").replace(/\.+$/, "").replace(/^.*@/, "");
  return /^(?=.{4,63}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,24}$/.test(d) ? d : null;
}

export const tldOf = (d: string) => d.slice(d.lastIndexOf(".") + 1);
/** Solo dominios de primer nivel (nexora.com, no mail.nexora.com) con un TLD que vendemos. */
export const isBuyableName = (d: string) => {
  const n = normalizeDomain(d);
  return !!n && n.split(".").length === 2 && SHOP.allowedTlds.includes(tldOf(n));
};

const sinAcentos = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** «Nexora Labs S.L.» → «nexoralabs»; «nexora.es» → «nexora». Vacío si no queda nada usable. */
export function keywordFrom(raw: string): string {
  let s = sinAcentos(String(raw || "").toLowerCase()).trim();
  const dom = normalizeDomain(s);
  if (dom) s = dom.split(".")[0];
  s = s.replace(/\b(s\.?l\.?u?|s\.?a\.?|sl|sa|slu|inc|ltd|llc|gmbh|group|grupo)\b\.?/g, " ");
  s = s.replace(/[^a-z0-9]+/g, "");
  return s.slice(0, 24);
}

/** Dominios parecidos al del cliente para enviar desde ellos (nunca su dominio principal). */
export function candidateDomains(keyword: string, max = 20): string[] {
  const k = keywordFrom(keyword);
  if (k.length < 2) return [];
  const pre = ["get", "try", "meet", "hello", "use", "join", "go", "team"];
  const suf = ["hq", "-mail", "mail", "team", "-team", "app", "hub", "group", "labs", "now"];
  const out: string[] = [];
  const add = (n: string) => { const d = normalizeDomain(n); if (d && isBuyableName(d) && !out.includes(d)) out.push(d); };
  // Se intercalan prefijos y sufijos: así las primeras 20 ya son variadas.
  for (let i = 0; i < Math.max(pre.length, suf.length); i++) {
    if (suf[i]) add(`${k}${suf[i]}.com`);
    if (pre[i]) add(`${pre[i]}${k}.com`);
  }
  add(`${k}.co`);
  add(`${k}mail.net`);
  return out.slice(0, max);
}

export const USERNAME_RE = /^[a-z0-9]+([._-][a-z0-9]+)*$/;
export const isValidUsername = (u: string) => u.length >= 1 && u.length <= 40 && USERNAME_RE.test(u);

export type TeamMember = { first: string; last: string };

const slug = (s: string) => sinAcentos(String(s || "").toLowerCase()).replace(/[^a-z0-9]+/g, "");

/** Direcciones posibles de una persona: lucia, l.romero, lucia.romero, luciaromero, romero. */
export function usernameVariants(m: TeamMember): string[] {
  const f = slug(m.first), l = slug(m.last);
  const v = f && l ? [f, `${f[0]}.${l}`, `${f}.${l}`, `${f}${l}`, l, `${f}.${l[0]}`] : f ? [f, `${f}.team`, `hola.${f}`, `${f}1`] : ["equipo", "hola", "contacto", "info.equipo", "ventas"];
  return [...new Set(v.filter(isValidUsername))];
}

/**
 * Los nombres de los buzones de un dominio: primero las variantes de la primera persona del equipo,
 * luego las de las demás, y si no llega, «equipo», «hola»… Cada uno con su nombre y apellido.
 */
export function namesForDomain(team: TeamMember[], count: number, skip: string[] = []): { username: string; firstName: string; lastName: string }[] {
  const people = team.filter((t) => slug(t.first)).slice(0, 5);
  const pool: { username: string; firstName: string; lastName: string }[] = [];
  const seen = new Set<string>(skip);
  const push = (u: string, m: TeamMember) => { if (!seen.has(u)) { seen.add(u); pool.push({ username: u, firstName: m.first, lastName: m.last || m.first }); } };
  for (const m of people) for (const u of usernameVariants(m).slice(0, 3)) push(u, m);
  for (const m of people) for (const u of usernameVariants(m).slice(3)) push(u, m);
  const fb = people[0] || { first: "Equipo", last: "Ventas" };
  for (const u of ["equipo", "hola", "contacto", "ventas", "info.equipo", "equipo.ventas", "hola.equipo", "comercial", "ventas.equipo", "contacto.ventas"]) push(u, fb);
  return pool.slice(0, count);
}

// ---------- Precio ----------

export type QuoteDomain = { name: string; owned?: boolean; freeSlots?: number; count: number; prewarmedCount?: number };
export type QuoteInput = { provider: Provider; pack: PackId; quantity: number; prewarmed: boolean; domains: QuoteDomain[] };
export type QuoteLine = { key: string; label: string; qty: number; unitCents: number; recurring: boolean };
export type Quote = {
  ok: boolean; errors: string[]; mailboxes: number; newDomains: number; ownedDomains: number;
  lines: QuoteLine[]; monthlyCents: number; oneTimeCents: number; perMailboxCents: number;
  /** Coste aproximado en Zapmail (USD): al mes y lo que se gasta del saldo al montarlo. */
  costMonthlyUsd: number; costUpfrontUsd: number;
};

export function quote(input: QuoteInput, domainPricesUsd: Record<string, number> = {}): Quote {
  const errors: string[] = [];
  const pack = packOf(input.pack);
  const n = mailboxesFor(input.pack, input.quantity);
  if (!isPackId(input.pack)) errors.push("Elige sueltas o un pack");
  if (input.pack === "single" && (n < 1 || n > SHOP.singleMax)) errors.push(`Sueltas: de 1 a ${SHOP.singleMax} buzones. Para más, elige un pack.`);
  const doms = input.domains || [];
  const names = doms.map((d) => normalizeDomain(d.name) || "");
  if (names.some((x) => !x)) errors.push("Hay un dominio que no es válido");
  if (new Set(names).size !== names.length) errors.push("Hay un dominio repetido");
  const total = doms.reduce((s, d) => s + (Math.floor(d.count) || 0), 0);
  for (const d of doms) {
    const max = input.prewarmed ? (d.prewarmedCount || 0) : d.owned ? Math.min(SHOP.perDomainMax, d.freeSlots ?? 0) : SHOP.perDomainMax;
    if (d.count < 1 || d.count > max) {
      errors.push(d.owned ? `${d.name}: le quedan ${Math.max(0, max)} huecos` : input.prewarmed ? `${d.name}: trae ${max} buzones` : `${d.name}: de 1 a ${SHOP.perDomainMax} buzones por dominio`);
    }
  }
  const minDomains = Math.ceil(n / SHOP.perDomainMax);
  if (!input.prewarmed && doms.length < minDomains) errors.push(`Para ${n} buzones hacen falta al menos ${minDomains} dominios (máximo ${SHOP.perDomainMax} por dominio)`);
  if (doms.length && total !== n) errors.push(total < n ? `Faltan ${n - total} buzones por repartir: añade dominios` : `Sobran ${total - n} buzones: quita algún dominio`);
  if (!doms.length) errors.push("Elige al menos un dominio");
  if (input.prewarmed && input.provider === "mix") errors.push("Las pre-calentadas son de un solo proveedor");

  const owned = doms.filter((d) => d.owned).length;
  const newDomains = input.prewarmed ? 0 : doms.length - owned;
  const lines: QuoteLine[] = [];
  if (input.prewarmed) {
    const unit = pack ? SHOP.prewarmedPackMailboxCents : SHOP.prewarmedMailboxCents;
    lines.push({ key: "prewarmed", label: pack ? `${pack.name} pre-calentadas` : "Buzones pre-calentados", qty: n, unitCents: unit, recurring: true });
    lines.push({ key: "setup", label: "Alta de pre-calentadas (una vez)", qty: n, unitCents: SHOP.prewarmedSetupCents, recurring: false });
  } else if (pack) {
    lines.push({ key: "pack", label: `${pack.name} buzones`, qty: 1, unitCents: pack.cents, recurring: true });
    const included = Math.ceil(pack.mailboxes / SHOP.perDomainDefault);
    const extra = Math.max(0, newDomains - included);
    if (extra) lines.push({ key: "domains", label: "Dominios extra", qty: extra, unitCents: SHOP.domainCents, recurring: true });
  } else {
    lines.push({ key: "mailboxes", label: "Buzones", qty: n, unitCents: SHOP.singleMailboxCents, recurring: true });
    if (newDomains) lines.push({ key: "domains", label: "Dominios nuevos", qty: newDomains, unitCents: SHOP.domainCents, recurring: true });
  }
  const monthlyCents = lines.filter((l) => l.recurring).reduce((s, l) => s + l.qty * l.unitCents, 0);
  const oneTimeCents = lines.filter((l) => !l.recurring).reduce((s, l) => s + l.qty * l.unitCents, 0);

  const c = SHOP.cost;
  const domainUpfront = doms.filter((d) => !d.owned).reduce((s, d) => s + (domainPricesUsd[normalizeDomain(d.name) || ""] || 12.99), 0);
  const costMonthlyUsd = input.prewarmed ? n * c.prewarmedMailboxUsd : n * c.mailboxUsd + newDomains * (c.domainUsdYear / 12);
  const costUpfrontUsd = input.prewarmed ? doms.length * c.prewarmedFirstMonthDomainUsd : n * c.mailboxUsd + domainUpfront;
  return {
    ok: errors.length === 0, errors, mailboxes: n, newDomains, ownedDomains: owned, lines, monthlyCents, oneTimeCents,
    perMailboxCents: n ? Math.round(monthlyCents / n) : 0,
    costMonthlyUsd: Math.round(costMonthlyUsd * 100) / 100, costUpfrontUsd: Math.round(costUpfrontUsd * 100) / 100,
  };
}

export const eur = (cents: number) =>
  (cents / 100).toLocaleString("es-ES", { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 }) + " €";

// ---------- Estado del pedido ----------

export const ORDER_STATUSES = [
  "awaiting_payment", "review", "queued", "buying_domains", "creating", "connecting", "warming", "done",
  "needs_attention", "cancelled", "expired",
] as const;
export type OrderStatus = typeof ORDER_STATUSES[number];

/** Los 5 pasos del diseño («Pedido en marcha»): cuántos están hechos según el estado. */
export function stepsDone(status: string, flags: { dns?: boolean } = {}): number {
  switch (status) {
    case "buying_domains": return 0;
    case "creating": return flags.dns ? 2 : 1;
    // Buzones creados: el calentamiento (paso 4) está en curso hasta que se añaden a las campañas.
    case "connecting": return 3;
    case "warming": return 3;
    case "done": return 5;
    default: return 0;
  }
}
