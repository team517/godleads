// Cliente de la API v3 de Zapmail (docs.zapmail.ai), para la tienda de buzones (18-12-2026).
//
// Reglas de la API que condicionan todo lo demás:
// - Sin modo de pruebas ni claves de idempotencia: CADA compra es real. Antes de repetir una compra
//   que dio timeout o 5xx hay que mirar el estado (dominios, buzones, saldo), nunca reintentar a ciegas.
// - Límite por clave: 5 peticiones/segundo y 200/minuto; las de disponibilidad de dominios además
//   100 cada 30 minutos (por eso hay caché en zapmail_domain_cache).
// - Saldo insuficiente = 400; faltan datos de facturación = 425.
// La clave (ZAPMAIL_API_KEY) nunca sale de aquí ni se escribe en logs.

const BASE = "https://api.zapmail.ai/api/v3";

export class ZapError extends Error {
  status: number;
  errorId: string | null;
  constructor(status: number, message: string, errorId: string | null = null) {
    super(message);
    this.status = status;
    this.errorId = errorId;
  }
}

type Opts = { method?: "GET" | "POST" | "PUT" | "DELETE"; body?: unknown; query?: Record<string, string | number | boolean | undefined>; workspace?: string; timeoutMs?: number };

let lastCall = 0;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Una llamada a la API v3. Reintenta SOLO lecturas (GET) ante 429/5xx; las escrituras nunca. */
export async function zap<T = any>(path: string, opts: Opts = {}): Promise<T> {
  const key = Deno.env.get("ZAPMAIL_API_KEY") || "";
  if (!key) throw new ZapError(500, "ZAPMAIL_API_KEY sin configurar");
  const method = opts.method || "GET";
  const qs = opts.query
    ? "?" + Object.entries(opts.query).filter(([, v]) => v !== undefined && v !== "").map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`).join("&")
    : "";
  const isRead = method === "GET" || path === "/domains" || path === "/mailboxes/list" || path === "/domains/dns/check" || path.startsWith("/domains/available");
  for (let attempt = 0; attempt < (isRead ? 3 : 1); attempt++) {
    // 5 por segundo como mucho: un respiro de 220 ms entre llamadas de esta instancia.
    const wait = lastCall + 220 - Date.now();
    if (wait > 0) await sleep(wait);
    lastCall = Date.now();
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), opts.timeoutMs ?? 25000);
    let r: Response;
    try {
      r = await fetch(`${BASE}${path}${qs}`, {
        method,
        headers: {
          "x-auth-zapmail": key,
          accept: "application/json",
          ...(opts.body !== undefined ? { "content-type": "application/json" } : {}),
          ...(opts.workspace ? { "x-workspace-key": opts.workspace } : {}),
        },
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
        signal: ctrl.signal,
      });
    } catch (e) {
      clearTimeout(t);
      // Una escritura que no llegó a responder puede haberse hecho: quien llama decide comprobando el estado.
      if (!isRead || attempt === 2) throw new ZapError(0, `Zapmail no respondió (${(e as Error)?.name === "AbortError" ? "timeout" : "red"})`);
      await sleep(1000 * 2 ** attempt);
      continue;
    }
    clearTimeout(t);
    const j = await r.json().catch(() => null);
    if (r.ok) return j as T;
    if (isRead && (r.status === 429 || r.status >= 500) && attempt < 2) {
      const ra = Number(r.headers.get("retry-after") || 0);
      await sleep(Math.min(8000, ra ? ra * 1000 : 1000 * 2 ** attempt));
      continue;
    }
    const msg = String(j?.message || j?.error || `HTTP ${r.status}`).slice(0, 300);
    throw new ZapError(r.status, msg, j?.errorId || null);
  }
  throw new ZapError(0, "Zapmail no respondió");
}

/** El cuerpo útil: unas respuestas vienen en {data}, otras planas. */
export const dataOf = (j: any) => (j && typeof j === "object" && "data" in j ? j.data : j);

// ---------- Lecturas ----------

export async function walletBalance(): Promise<{ balance: number; autoRecharge: boolean }> {
  const j = await zap("/wallet/balance");
  const d = j?.walletBalance !== undefined ? j : dataOf(j);
  return { balance: Number(d?.walletBalance ?? 0) || 0, autoRecharge: !!d?.autoRechargeEnabled };
}

export async function currentWorkspace(): Promise<{ id: string; name: string; role: string } | null> {
  const d = dataOf(await zap("/workspaces", { query: { page: 1, limit: 10 } }));
  const w = d?.currentWorkspace;
  return w?.id ? { id: String(w.id), name: String(w.name || ""), role: String(w.role || "") } : null;
}

export type ZapDomainAvail = { domainName: string; available: boolean; premium: boolean; priceUsd: number; renewUsd: number };

/** Disponibilidad de hasta 20 dominios (precio de 1 año). */
export async function availableBulk(names: string[]): Promise<ZapDomainAvail[]> {
  if (!names.length) return [];
  const d = dataOf(await zap("/domains/available-bulk", { method: "POST", body: { domainNames: names.slice(0, 20) } }));
  return (d?.domains || []).map((x: any) => ({
    domainName: String(x.domainName || "").toLowerCase(),
    available: String(x.status || "").toUpperCase() === "AVAILABLE",
    premium: !!x.isPremiumDomain,
    priceUsd: Number(x.domainPrice || 0) || 0,
    renewUsd: Number(x.renewPrice || 0) || 0,
  }));
}

export type ZapDomain = { id: string; domain: string; status: string; serviceProvider: string | null; expireOn: string | null; autoRenew: boolean | null };

/** Dominios de la cuenta que contienen este texto (búsqueda por nombre). */
export async function findDomains(contains: string, workspace?: string): Promise<ZapDomain[]> {
  const d = dataOf(await zap("/domains", { method: "POST", body: { contains, page: 1, limit: 50 }, workspace }));
  return (d?.domains || []).map((x: any) => ({
    id: String(x.id), domain: String(x.domain || "").toLowerCase(), status: String(x.status || "").toUpperCase(),
    serviceProvider: x.serviceProvider ? String(x.serviceProvider).toUpperCase() : null,
    expireOn: x.expireOn || null, autoRenew: typeof x.autoRenew === "boolean" ? x.autoRenew : null,
  }));
}

export type ZapMailboxFull = {
  id: string; email: string; username: string; firstName: string; lastName: string; status: string;
  serviceProvider: string | null; domain: string; password: string | null; appPassword: string | null;
};

/** Buzones de los dominios que contienen este texto, CON credenciales: no las devuelvas nunca al navegador. */
export async function mailboxesOf(contains: string, workspace?: string): Promise<ZapMailboxFull[]> {
  const out: ZapMailboxFull[] = [];
  for (let page = 1; page <= 10; page++) {
    const d = dataOf(await zap("/mailboxes/list", { method: "POST", query: { page, limit: 50 }, body: { contains }, workspace }));
    for (const dom of d?.domains || []) {
      for (const m of dom.mailboxes || []) {
        out.push({
          id: String(m.id), email: String(m.email || "").toLowerCase(), username: String(m.username || ""),
          firstName: String(m.firstName || ""), lastName: String(m.lastName || ""), status: String(m.status || "").toUpperCase(),
          serviceProvider: (m.serviceProvider || dom.serviceProvider) ? String(m.serviceProvider || dom.serviceProvider).toUpperCase() : null,
          domain: String(m.domain || dom.domain || "").toLowerCase(),
          password: m.password ? String(m.password) : null, appPassword: m.appPassword ? String(m.appPassword) : null,
        });
      }
    }
    if (!d?.totalPages || page >= Number(d.totalPages)) break;
  }
  return out;
}

export type DnsState = { spf: boolean; dkim: boolean; dmarc: boolean; mx: boolean };

export async function dnsCheck(domainIds: string[], workspace?: string): Promise<Map<string, DnsState>> {
  const map = new Map<string, DnsState>();
  if (!domainIds.length) return map;
  const d = dataOf(await zap("/domains/dns/check", { method: "POST", body: { domainIds }, workspace }));
  for (const x of Array.isArray(d) ? d : d?.domains || []) {
    map.set(String(x.domain || "").toLowerCase(), { spf: !!x.spfRecord, dkim: !!x.dkimRecords, dmarc: !!x.dmarcRecords, mx: !!x.mxRecords });
  }
  return map;
}

export type PrewarmedDomain = { domainId: string; domain: string; mailboxes: { username: string; firstName: string; lastName: string }[]; priceUsd: number };

export async function prewarmedDomains(contains = "", limit = 30): Promise<PrewarmedDomain[]> {
  const d = dataOf(await zap("/prewarmed-domains/get-domains", { query: { contains: contains || undefined, page: 1, limit } }));
  return (d?.domains || []).filter((x: any) => !x.isSold && x.domainId).map((x: any) => ({
    domainId: String(x.domainId), domain: String(x.domain || "").toLowerCase(), priceUsd: Number(x.price || 0) || 0,
    mailboxes: (x.preWarmedUpMailboxes || []).map((m: any) => ({ username: String(m.username || m.mailboxUsername || ""), firstName: String(m.firstName || ""), lastName: String(m.lastName || "") })),
  }));
}

// ---------- Compras (dinero real: quien llama guarda ANTES que lo ha pedido) ----------

export async function buyDomains(names: string[], workspace?: string): Promise<{ message: string; invoiceLink: string | null }> {
  const j = await zap("/domains/buy", { method: "POST", body: { domains: names.slice(0, 20).map((domainName) => ({ domainName, years: 1 })), useWallet: true }, workspace, timeoutMs: 45000 });
  return { message: String(j?.message || ""), invoiceLink: j?.invoiceLink || dataOf(j)?.invoiceLink || null };
}

export type ProvisionReq = { domainName: string; mailboxes: { mailboxUsername: string; firstName: string; lastName: string }[] };

export async function provisionMailboxes(domains: ProvisionReq[], serviceProvider: "GOOGLE" | "MICROSOFT" | undefined, workspace?: string) {
  const d = dataOf(await zap("/mailboxes/provision", { method: "POST", body: { domains, ...(serviceProvider ? { serviceProvider } : {}) }, workspace, timeoutMs: 60000 }));
  return {
    succeeded: (d?.succeeded || []).map((s: any) => ({ email: String(s.email || "").toLowerCase(), id: s.mailbox?.id ? String(s.mailbox.id) : null })),
    failed: (d?.failed || []).map((f: any) => ({ email: String(f.email || "").toLowerCase(), domain: String(f.domainName || "").toLowerCase(), reason: String(f.reason || "") })),
    slotsPurchased: Number(d?.slotsPurchased || 0) || 0,
  };
}

export async function buyPrewarmedStarter(): Promise<{ message: string }> {
  const j = await zap("/prewarmed-domains/purchase", { method: "POST", query: { planName: "starter" }, timeoutMs: 45000 });
  return { message: String(j?.message || "") };
}

export async function assignPrewarmed(domainIds: string[]) {
  const d = dataOf(await zap("/prewarmed-domains/assign", { method: "POST", body: { domainIds }, timeoutMs: 45000 }));
  return Array.isArray(d) ? d.length : 0;
}

/** Baja programada (al renovar) de los buzones de estos dominios. Destructivo: solo lo pide el equipo. */
export async function scheduleRemoval(domainIds: string[], remove: boolean, workspace?: string) {
  await zap("/mailboxes/scheduled-removal", { method: "PUT", body: { domainIds, remove }, workspace });
}
