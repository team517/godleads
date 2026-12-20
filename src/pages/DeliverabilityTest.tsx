// Entregabilidad (19-12-2026): calcada 1:1 del diseño «Funnyleads-entregabilidad-portal», sobre el
// test real de siempre (función `placement-test`): se envía el copy desde la cuenta del cliente a los
// buzones de prueba de la plataforma y se mira en qué carpeta cae cada uno.
//
// Lo que es real: campañas y correos de la secuencia, cuentas para «Enviar desde», estado del dominio
// (tabla domain_auth), proveedores y número de buzones de prueba, el envío, el resultado por proveedor
// y el historial. El vídeo del hero es una ilustración con datos de ejemplo. El análisis en vivo es
// orientativo (reglas del README del diseño) y «Arreglar con Funny» sólo retoca el texto de la prueba:
// la campaña no se toca. El cliente nunca ve las direcciones de los buzones de prueba.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import DOMPurify from "dompurify";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { replaceVariables, variablesUsed } from "@/lib/personalize";
import { textToHtmlBody } from "@/lib/mime-headers";
import {
  contentHints, PLACEMENT_DAILY_CAP, sampleFieldsFor, summarizePlacement, type PlacementSummary, type SeedResult,
} from "@/lib/placement";
import { addGreeting, analyzeCopy, keepFirstLink, swapWord } from "@/components/entregabilidad/analysis";
import DeliverabilityVideo from "@/components/entregabilidad/DeliverabilityVideo";
import { D, FUNNY_ICON, Ico, ProviderLogo } from "@/components/entregabilidad/icons";
import "@/components/entregabilidad/entregabilidad.css";

type Account = { id: string; email: string; status: string; smtp_host: string | null; first_name: string | null; last_name: string | null };
type Seed = { id: string; email: string; provider: string | null; imap_host: string; imap_port: number };
type Campaign = { id: string; name: string; status: string | null };
type Variant = { subject?: string; body?: string };
type Step = { id: string; step_order: number; subject: string | null; body: string | null; variants: Variant[] | null };
type Access = { allowed: boolean; agency?: boolean; ready?: boolean; providers?: string[]; remaining?: number | null; reason?: string };
type HistoryRow = { id: string; from_email: string; subject: string; inbox: number | null; spam: number | null; missing: number | null; seeds: number | null; status: string; created_at: string; results?: unknown };
type AuthState = "pass" | "warn" | "fail" | null | undefined;
type DomainAuth = { spf: AuthState; dkim: AuthState; dmarc: AuthState } | null;
type Row = { provider: string; inbox: number; promotions: number; spam: number; missing: number; error: number };

const AUTO_CHECK_FIRST_MS = 40_000;
const AUTO_CHECK_EVERY_MS = 30_000;
const AUTO_CHECK_MAX = 8;
const NAME_VAR = "{{first_name}}";
const COMPANY_VAR = "{{company_name}}";
const PROVIDER_ORDER = ["Gmail", "Outlook", "Yahoo", "iCloud", "Zoho"];
const RING: Record<string, string> = { empty: "var(--dk-f-c4c4cf)", good: "var(--dk-f-16a34a)", fair: "var(--dk-f-f59e0b)", bad: "var(--dk-f-ef4444)" };

// Auto-detect IMAP host from the email domain for the big providers (gestor de buzones de la agencia).
function detectImap(email: string): { host: string; port: number; provider: string } {
  const d = (email.split("@")[1] || "").toLowerCase();
  if (/gmail|googlemail/.test(d)) return { host: "imap.gmail.com", port: 993, provider: "Gmail" };
  if (/outlook|hotmail|live|msn/.test(d)) return { host: "outlook.office365.com", port: 993, provider: "Outlook" };
  if (/yahoo|ymail/.test(d)) return { host: "imap.mail.yahoo.com", port: 993, provider: "Yahoo" };
  if (/zoho/.test(d)) return { host: "imap.zoho.com", port: 993, provider: "Zoho" };
  return { host: d ? `imap.${d}` : "", port: 993, provider: d || "otro" };
}

const domainOf = (email: string) => (email.split("@")[1] || "").trim().toLowerCase();
const listEs = (xs: string[]) => (xs.length <= 1 ? xs.join("") : `${xs.slice(0, -1).join(", ")} y ${xs[xs.length - 1]}`);
const buzones = (n: number) => `${n} ${n === 1 ? "buzón" : "buzones"} de prueba`;
const byOrder = (a: string, b: string) => {
  const ia = PROVIDER_ORDER.indexOf(a), ib = PROVIDER_ORDER.indexOf(b);
  return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b);
};
function whenEs(iso: string): string {
  const d = new Date(iso);
  const hm = d.toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
  const day = (x: Date) => x.toISOString().slice(0, 10);
  const now = new Date();
  if (day(d) === day(now)) return `hoy, ${hm}`;
  if (day(d) === day(new Date(now.getTime() - 86_400_000))) return `ayer, ${hm}`;
  return d.toLocaleString("es-ES", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}
/** Resultados guardados de una prueba (proveedor + carpeta, nunca direcciones). */
function storedItems(results: unknown): SeedResult[] {
  const raw = Array.isArray(results) ? results : (results && typeof results === "object" ? (results as { items?: unknown }).items : null);
  if (!Array.isArray(raw)) return [];
  return raw.filter((r) => r && typeof r === "object" && "folder" in r).map((r: any) => ({ provider: String(r.provider || "otro"), folder: r.folder }));
}

// ── Datos del diseño, sólo para /_diseno/app/entregabilidad (en desarrollo y sin sesión) ──────────
const DEMO = {
  access: { allowed: true, agency: false, ready: true, providers: ["Gmail", "Outlook", "Yahoo", "iCloud"], remaining: 10 } as Access,
  accounts: [
    { id: "a1", email: "lucia@nexora.es", status: "connected", smtp_host: "smtp.gmail.com", first_name: "Lucía", last_name: "Romero" },
    { id: "a2", email: "l.romero@nexorahq.com", status: "connected", smtp_host: "smtp.gmail.com", first_name: "Lucía", last_name: "Romero" },
    { id: "a3", email: "ventas@nexora-mail.com", status: "connected", smtp_host: "smtp.office365.com", first_name: "Lucía", last_name: "Romero" },
  ] as Account[],
  campaigns: [{ id: "c1", name: "SaaS Madrid · Q1", status: "active" }, { id: "c2", name: "Agencias Barcelona", status: "active" }] as Campaign[],
  steps: {
    c1: [
      { id: "s1", step_order: 1, subject: `Una idea para ${COMPANY_VAR}`, body: `Hola ${NAME_VAR},\n\nHe visto que ${COMPANY_VAR} está contratando comerciales. Ayudamos a equipos como el vuestro a conseguir reuniones con decisores sin ampliar plantilla.\n\nSi quieres, te preparo una prueba gratis con 20 leads de tu sector.\n\n¿Te encaja una llamada de 15 minutos el jueves?\n\nLucía`, variants: [] },
      { id: "s2", step_order: 2, subject: "¿Lo vemos el jueves?", body: `Hola ${NAME_VAR},\n\nTe escribo por si se perdió mi correo anterior. ¿Tiene sentido hablar 15 minutos esta semana?\n\nLucía`, variants: [] },
    ],
    c2: [{ id: "s3", step_order: 1, subject: `Más reuniones para ${COMPANY_VAR}`, body: `Hola ${NAME_VAR},\n\nTrabajamos con agencias como ${COMPANY_VAR} para llenar la agenda de reuniones cada semana.\n\n¿Te cuento cómo en una llamada corta?\n\nLucía`, variants: [] }],
  } as Record<string, Step[]>,
  lead: { first_name: "Álvaro", company_name: "Kubbo", email: "alvaro@kubbo.es" },
  results(spam: number, promo: number): SeedResult[] {
    const out: SeedResult[] = [];
    const per: Record<string, string[]> = { Gmail: [], Outlook: [], Yahoo: [], iCloud: [] };
    const order = ["iCloud", "Outlook", "Yahoo", "Gmail"];
    for (const p of order) while (spam > 0 && per[p].length < 3) { per[p].push("spam"); spam--; }
    for (const p of ["iCloud", "Yahoo"]) if (promo > 0) { per[p].push("promotions"); promo--; }
    for (const [p, xs] of Object.entries(per)) for (let i = 0; i < 6; i++) out.push({ provider: p, folder: (xs[i] as SeedResult["folder"]) || "inbox" });
    return out;
  },
};

export default function DeliverabilityTest() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const demo = import.meta.env.DEV && !user && window.location.pathname.startsWith("/_diseno/");
  const firstCheckMs = demo ? 2500 : AUTO_CHECK_FIRST_MS;

  const [access, setAccess] = useState<Access | null>(null);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [steps, setSteps] = useState<Step[]>([]);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [auth, setAuth] = useState<Record<string, DomainAuth>>({});

  const [mode, setMode] = useState<"campaign" | "paste">("campaign");
  const [campaignId, setCampaignId] = useState("");
  const [stepKey, setStepKey] = useState(""); // "<stepId>:<0 = original, 1.. = variante>"
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [leadFields, setLeadFields] = useState<Record<string, unknown> | null>(null);
  const [fieldEdits, setFieldEdits] = useState<Record<string, string>>({});
  const [fromId, setFromId] = useState("");
  const bodyRef = useRef<HTMLTextAreaElement>(null);

  const [sending, setSending] = useState(false);
  const [checking, setChecking] = useState(false);
  const [testId, setTestId] = useState<string | null>(null);
  const [testFrom, setTestFrom] = useState("");
  const [sentCount, setSentCount] = useState<number | null>(null);
  const [results, setResults] = useState<SeedResult[] | null>(null);
  const [summary, setSummary] = useState<PlacementSummary | null>(null);
  const [autoChecks, setAutoChecks] = useState(0);
  const timer = useRef<number | null>(null);
  const demoScore = useRef(100);

  // Gestor de buzones de prueba (sólo agencia)
  const [seeds, setSeeds] = useState<Seed[]>([]);
  const [nsEmail, setNsEmail] = useState("");
  const [nsHost, setNsHost] = useState("");
  const [nsPort, setNsPort] = useState(993);
  const [nsUser, setNsUser] = useState("");
  const [nsPass, setNsPass] = useState("");
  const [addingSeed, setAddingSeed] = useState(false);

  const senders = useMemo(() => accounts.filter((a) => a.status === "connected" && a.smtp_host), [accounts]);
  const sender = senders.find((a) => a.id === fromId) || null;
  const senderDomain = sender ? domainOf(sender.email) : "";

  /** La función `placement-test`; en la ruta de diseño responde con datos del diseño. */
  const invoke = useCallback(async (payload: Record<string, unknown>): Promise<{ data: any; error: any }> => {
    if (demo) {
      if (payload.action === "access") return { data: DEMO.access, error: null };
      if (payload.action === "run") { await new Promise((r) => setTimeout(r, 1800)); return { data: { ok: true, test_id: "demo", seeds: 24, sent: 24 }, error: null }; }
      const sc = demoScore.current;
      return { data: { ok: true, results: DEMO.results(sc >= 90 ? 0 : sc >= 80 ? 1 : sc >= 65 ? 3 : 7, sc >= 90 ? 1 : 2) }, error: null };
    }
    return supabase.functions.invoke("placement-test", { body: payload });
  }, [demo]);

  const loadHistory = useCallback(async () => {
    if (demo) {
      setHistory([{ id: "h1", from_email: "lucia@nexora.es", subject: `Una idea para ${COMPANY_VAR}`, inbox: 24, spam: 0, missing: 0, seeds: 24, status: "done",
        created_at: new Date(new Date().setHours(10, 42, 0, 0)).toISOString(), results: { v: 2, items: DEMO.results(0, 1) } }]);
      return;
    }
    if (!user) return;
    const { data } = await (supabase as any).from("placement_tests")
      .select("id, from_email, subject, inbox, spam, missing, seeds, status, created_at, results")
      .eq("user_id", user.id).order("created_at", { ascending: false }).limit(8);
    setHistory((data || []) as HistoryRow[]);
  }, [user, demo]);

  const loadSeeds = useCallback(async () => {
    if (!user) return;
    const { data } = await (supabase as any).from("placement_seeds").select("id, email, provider, imap_host, imap_port").eq("user_id", user.id);
    setSeeds((data || []) as Seed[]);
  }, [user]);

  const loadAccess = useCallback(async () => {
    const { data, error } = await invoke({ action: "access" });
    if (error || !data) { setAccess({ allowed: true, ready: true }); return; } // un fallo de red no debe enseñar el muro de pago
    setAccess(data as Access);
  }, [invoke]);

  useEffect(() => {
    if (!user && !demo) return;
    (async () => {
      let list: Account[]; let camps: Campaign[];
      if (demo) { list = DEMO.accounts; camps = DEMO.campaigns; }
      else {
        const [accRes, campRes] = await Promise.all([
          supabase.from("email_accounts").select("id, email, status, smtp_host, first_name, last_name").eq("user_id", user!.id).order("email"),
          supabase.from("campaigns").select("id, name, status").eq("user_id", user!.id).order("created_at", { ascending: false }),
        ]);
        list = (accRes.data || []) as Account[];
        camps = (campRes.data || []) as Campaign[];
      }
      setAccounts(list);
      setCampaigns(camps);
      setLoaded(true);
      const first = list.find((a) => a.status === "connected" && a.smtp_host);
      if (first) setFromId((cur) => cur || first.id);
      if (!camps.length) setMode("paste");
      else setCampaignId((cur) => cur || camps[0].id);
    })();
    loadAccess(); loadHistory(); loadSeeds();
  }, [user, demo, loadAccess, loadHistory, loadSeeds]);

  // Estado del dominio de la cuenta elegida (SPF · DKIM · DMARC), de la caché que llena Cuentas de correo.
  useEffect(() => {
    if (!senderDomain || senderDomain in auth) return;
    if (demo) { setAuth((p) => ({ ...p, [senderDomain]: { spf: "pass", dkim: "pass", dmarc: "pass" } })); return; }
    let cancelled = false;
    (async () => {
      let row: DomainAuth = null;
      try {
        const { data } = await (supabase as any).from("domain_auth").select("domain, spf, dkim, dmarc, checked_at").in("domain", [senderDomain]).limit(1);
        const r = (data || [])[0];
        if (r && (r.spf || r.dkim || r.dmarc)) row = { spf: r.spf ?? null, dkim: r.dkim ?? null, dmarc: r.dmarc ?? null };
      } catch { /* sin datos: estado neutro */ }
      if (!cancelled) setAuth((p) => ({ ...p, [senderDomain]: row }));
    })();
    return () => { cancelled = true; };
  }, [senderDomain, auth, demo]);

  // Campaña elegida → sus pasos + un lead real (el más completo) para rellenar las variables.
  useEffect(() => {
    if (!campaignId) { setSteps([]); setStepKey(""); setLeadFields(null); return; }
    let cancelled = false;
    (async () => {
      let st: Step[]; let richest: any = null;
      if (demo) { st = DEMO.steps[campaignId] || []; richest = { email: DEMO.lead.email, custom_fields: DEMO.lead }; }
      else {
        const [stepRes, leadRes] = await Promise.all([
          supabase.from("campaign_steps").select("id, step_order, subject, body, variants").eq("campaign_id", campaignId).order("step_order", { ascending: true }),
          supabase.from("campaign_leads").select("leads(email, custom_fields)").eq("campaign_id", campaignId).limit(25),
        ]);
        if (cancelled) return;
        st = (stepRes.data || []) as unknown as Step[];
        const filled = (cf: unknown) => Object.values((cf as Record<string, unknown>) || {}).filter((v) => v != null && String(v).trim() !== "").length;
        const leads = ((leadRes.data || []) as any[]).map((r) => r.leads).filter((l) => l && l.email);
        richest = leads.sort((a, b) => filled(b.custom_fields) - filled(a.custom_fields))[0] || null;
      }
      st = st.map((s) => ({ ...s, variants: Array.isArray(s.variants) ? s.variants : [] }));
      setSteps(st);
      setStepKey(st.length ? `${st[0].id}:0` : "");
      setLeadFields(richest ? { ...(richest.custom_fields || {}), email: richest.email, Email: richest.email } : null);
      setFieldEdits({});
    })();
    return () => { cancelled = true; };
  }, [campaignId, demo]);

  // Paso / variante elegida → carga su copy (editable: se puede retocar antes de probar).
  useEffect(() => {
    if (mode !== "campaign" || !stepKey) return;
    const [id, idx] = stepKey.split(":");
    const step = steps.find((s) => s.id === id);
    if (!step) return;
    const v = Number(idx) > 0 ? (step.variants || [])[Number(idx) - 1] : null;
    // Un asunto vacío en un paso de seguimiento significa "mismo hilo": hereda el del primer paso.
    const ownSubject = (v ? v.subject : step.subject) || "";
    setSubject(ownSubject.trim() ? ownSubject : (steps[0]?.subject || ""));
    setBody((v ? v.body : step.body) || "");
  }, [mode, stepKey, steps]);

  const variables = useMemo(() => variablesUsed(`${subject}\n${body}`).filter((v) => !/^sender/i.test(v.replace(/[_\-\s]/g, ""))), [subject, body]);
  const fields = useMemo(() => {
    const base = sampleFieldsFor(variables, mode === "campaign" ? leadFields : null);
    return { ...base, ...fieldEdits };
  }, [variables, leadFields, fieldEdits, mode]);
  const renderFields = useMemo(() => {
    const f: Record<string, string> = { ...fields };
    if (sender?.first_name) f["SenderFirstName"] = sender.first_name;
    if (sender?.last_name) f["SenderLastName"] = sender.last_name;
    if (sender?.email) f["SenderEmail"] = sender.email;
    return f;
  }, [fields, sender]);
  const previewSubject = useMemo(() => replaceVariables(subject, renderFields), [subject, renderFields]);
  const previewHtml = useMemo(() => DOMPurify.sanitize(textToHtmlBody(replaceVariables(body, renderFields).trim())), [body, renderFields]);
  const hints = useMemo(() => contentHints(previewSubject, replaceVariables(body, renderFields)), [previewSubject, body, renderFields]);
  const an = useMemo(() => analyzeCopy(subject, body), [subject, body]);
  demoScore.current = an.score;

  const stopTimer = () => { if (timer.current) { window.clearTimeout(timer.current); timer.current = null; } };
  useEffect(() => stopTimer, []);

  const checkTest = useCallback(async (id: string, attempt: number) => {
    setChecking(true);
    const { data, error } = await invoke({ action: "check", test_id: id });
    setChecking(false);
    if (error || data?.error) { toast.error(data?.error || error?.message || "Error al comprobar"); return; }
    const res = (data.results || []) as SeedResult[];
    const sum = (data.summary as PlacementSummary) || summarizePlacement(res);
    setResults(res); setSummary(sum); setAutoChecks(attempt);
    loadHistory();
    stopTimer();
    // Sigue mirando solo mientras falte alguno por llegar.
    if (sum.missing > 0 && attempt < AUTO_CHECK_MAX) {
      timer.current = window.setTimeout(() => checkTest(id, attempt + 1), AUTO_CHECK_EVERY_MS);
    }
  }, [loadHistory, invoke]);

  const runTest = async () => {
    if (!fromId) { toast.error("Elige la cuenta desde la que se envía"); return; }
    if (!subject.trim()) { toast.error("Escribe el asunto"); return; }
    if (!body.trim()) { toast.error("Escribe el cuerpo del correo"); return; }
    stopTimer();
    setSending(true); setResults(null); setSummary(null); setTestId(null); setAutoChecks(0); setSentCount(null);
    setTestFrom(sender?.email || "");
    const { data, error } = await invoke({
      action: "run", account_id: fromId, subject, body, fields, campaign_id: mode === "campaign" && campaignId ? campaignId : undefined,
    });
    setSending(false);
    let msg = data?.error as string | undefined;
    if (error && !msg) { try { msg = (await (error as any).context?.json?.())?.error; } catch { /* */ } }
    if (error || msg) { toast.error(msg || error?.message || "No se pudo enviar la prueba"); loadAccess(); return; }
    setTestId(data.test_id);
    setSentCount(typeof data.seeds === "number" ? data.seeds : null);
    toast.success("Prueba enviada. En menos de un minuto miramos dónde ha caído.");
    loadAccess();
    timer.current = window.setTimeout(() => checkTest(data.test_id, 1), firstCheckMs);
  };

  // ── Buzones de prueba (agencia) ──
  const onSeedEmail = (v: string) => { setNsEmail(v); const d = detectImap(v); setNsHost(d.host); setNsPort(d.port); if (!nsUser) setNsUser(v); };
  const addSeed = async () => {
    if (!user) return;
    if (!nsEmail || !nsHost || !nsUser || !nsPass) { toast.error("Rellena email, host IMAP, usuario y contraseña"); return; }
    setAddingSeed(true);
    const { error } = await (supabase as any).from("placement_seeds").insert({
      user_id: user.id, email: nsEmail.trim().toLowerCase(), provider: detectImap(nsEmail).provider,
      imap_host: nsHost.trim(), imap_port: nsPort, imap_user: (nsUser || nsEmail).trim(), imap_pass: nsPass,
    });
    setAddingSeed(false);
    if (error) { toast.error(error.message); return; }
    toast.success(`Buzón de prueba ${nsEmail} añadido`);
    setNsEmail(""); setNsHost(""); setNsUser(""); setNsPass(""); setNsPort(993);
    loadSeeds(); loadAccess();
  };
  const deleteSeed = async (id: string) => { await (supabase as any).from("placement_seeds").delete().eq("id", id); loadSeeds(); loadAccess(); };

  // ── Texto: variables y arreglos (sólo cambian el copy de la prueba, nunca la campaña) ──
  const insertVar = (v: string) => {
    const el = bodyRef.current;
    const start = el ? el.selectionStart : body.length;
    const end = el ? el.selectionEnd : body.length;
    const next = body.slice(0, start) + v + body.slice(end);
    setBody(next);
    requestAnimationFrame(() => { if (el) { el.focus(); el.setSelectionRange(start + v.length, start + v.length); } });
  };
  const setModeTo = (m: "campaign" | "paste") => {
    if (m === mode) return;
    setMode(m);
    if (m === "paste") { setSubject(""); setBody(""); }
  };

  // ── Lo que se pinta ──────────────────────────────────────────────────────────────────────────
  const providers = useMemo(() => [...(access?.providers || [])].sort(byOrder), [access]);
  const domAuth: DomainAuth | undefined = senderDomain ? auth[senderDomain] : undefined;
  const domState = (() => {
    if (!senderDomain) return null;
    if (domAuth === undefined) return { cls: "", icon: "…", st: "Comprobando SPF · DKIM · DMARC", ok: false, known: false, detail: "" };
    if (domAuth === null) return { cls: "", icon: "?", st: "SPF · DKIM · DMARC sin comprobar", ok: false, known: false, detail: "" };
    const parts = (["spf", "dkim", "dmarc"] as const).map((k) => [k.toUpperCase(), domAuth[k]] as const);
    const fail = parts.filter(([, v]) => v === "fail").map(([k]) => k);
    const revisar = parts.filter(([, v]) => v !== "pass" && v !== "fail").map(([k]) => k);
    if (!fail.length && !revisar.length) return { cls: "ok", icon: "✓", st: "SPF · DKIM · DMARC OK", ok: true, known: true, detail: "SPF, DKIM y DMARC bien configurados" };
    const detail = [fail.length ? `Falta ${listEs(fail)}` : "", revisar.length ? `revisar ${listEs(revisar)}` : ""].filter(Boolean).join(" · ");
    return { cls: "warn", icon: "!", st: detail.charAt(0).toUpperCase() + detail.slice(1), ok: false, known: true, detail };
  })();

  const checks: Array<{ k: "ok" | "warn" | "idle"; t: string; d: ReactNode }> = [];
  if (domState) {
    if (domState.ok) checks.push({ k: "ok", t: "Dominio verificado", d: domState.detail });
    else if (domState.known) checks.push({ k: "warn", t: "Dominio sin configurar del todo", d: <>{domState.st}. <Link to="/email-accounts">Arréglalo en Cuentas de correo</Link></> });
    else checks.push({ k: "idle", t: "Dominio sin comprobar", d: domAuth === undefined ? "Mirando SPF, DKIM y DMARC…" : <>Aún no hemos revisado {senderDomain}. <Link to="/email-accounts">Míralo en Cuentas de correo</Link></> });
  }
  if (an.level === "empty") checks.push({ k: "idle", t: "Contenido", d: "Lo revisamos en cuanto escribas" });
  else {
    checks.push(an.spam.length ? { k: "warn", t: "Palabras de spam", d: `Encontradas: ${an.spam.map(([w]) => `«${w}»`).join(", ")}` } : { k: "ok", t: "Sin palabras de spam", d: "Nada que active los filtros" });
    checks.push(an.links > 1 ? { k: "warn", t: "Demasiados enlaces", d: `${an.links} enlaces. Mejor 1 o ninguno en el primer correo` } : { k: "ok", t: "Enlaces", d: an.links ? "1 enlace, perfecto" : "Sin enlaces, ideal para el primer correo" });
    checks.push(an.lengthOff ? { k: "warn", t: "Longitud", d: `${an.words} palabras. Lo ideal es entre 50 y 125` } : { k: "ok", t: "Longitud", d: `${an.words} palabras, buen tamaño` });
    checks.push(an.subjectMissing || an.subjectLong || an.shouty ? { k: "warn", t: "Asunto", d: an.subjectMissing ? "Falta el asunto" : "Muy largo, en mayúsculas o con «!»" } : { k: "ok", t: "Asunto", d: "Corto y natural" });
    checks.push(an.personalized ? { k: "ok", t: "Personalizado", d: `Usa ${NAME_VAR}` } : { k: "warn", t: "Sin personalizar", d: `Añade ${NAME_VAR} para que parezca escrito a mano` });
    for (const h of hints) {
      if (/acortado/.test(h.text)) checks.push({ k: "warn", t: "Enlace acortado", d: h.text });
      else if (/imágenes/.test(h.text)) checks.push({ k: "warn", t: "Imágenes", d: h.text });
      else if (/exclamación/.test(h.text)) checks.push({ k: "warn", t: "Exclamaciones", d: h.text });
    }
  }
  const lvl = {
    empty: ["Esperando tu copy", "Escribe o pega el correo y lo analizamos al momento."],
    good: ["Excelente", "Tu correo tiene muy buena pinta para llegar a la bandeja de entrada."],
    fair: ["Mejorable", "Puede acabar en Promociones o Spam. Revisa los avisos."],
    bad: ["Riesgo de spam", "Hay varias cosas que harán que acabe en spam."],
  }[an.level];
  const ringC = RING[an.level];

  const tips: Array<{ t: string; d: string; fix: () => void }> = an.level === "empty" ? [] : [
    ...an.spam.map(([w, alt]) => ({ t: `Cambia «${w}» por «${alt}»`, d: "Es una palabra que los filtros asocian a spam.", fix: () => { setSubject((s) => swapWord(s, w, alt)); setBody((b) => swapWord(b, w, alt)); } })),
    ...(an.personalized ? [] : [{ t: "Añade el nombre del lead", d: `Empezar con ${NAME_VAR} mejora la entrega y las respuestas.`, fix: () => setBody((b) => addGreeting(b)) }]),
    ...(an.links > 1 ? [{ t: "Quita enlaces", d: "Deja como mucho 1 enlace en el primer correo.", fix: () => setBody((b) => keepFirstLink(b)) }] : []),
  ];

  // Resultado: la prueba en curso, o la última guardada.
  const lastRow = !testId && !sending ? history.find((h) => storedItems(h.results).length > 0) : undefined;
  const shown: PlacementSummary | null = summary || (lastRow ? summarizePlacement(storedItems(lastRow.results)) : null);
  const waiting = !!testId && !summary;
  const running = sending || waiting;
  const total = shown ? shown.total : sentCount;
  const fromShown = testId || sending ? testFrom : lastRow?.from_email || "";
  const stillMissing = !!summary && summary.missing > 0;
  const gaveUp = stillMissing && autoChecks >= AUTO_CHECK_MAX;
  const resSub = sending ? `Enviando a los buzones de prueba desde ${fromShown}…`
    : waiting ? `${sentCount ? `Enviado a ${buzones(sentCount)}` : "Enviado"} desde ${fromShown}. Miramos dónde ha caído…`
    : summary ? `Hace un momento · desde ${fromShown}${stillMissing ? (gaveUp ? ` · ${summary.missing} sin aparecer: puede que el servidor lo rechazara` : ` · ${summary.missing} sin llegar aún, seguimos mirando`) : ""}`
    : lastRow ? `Último test · ${whenEs(lastRow.created_at)} · desde ${fromShown}`
    : "Aquí verás, por proveedor, si llega a la bandeja de entrada, a Promociones o a Spam.";
  const located = shown ? shown.inbox + shown.promotions + shown.spam : 0;
  const head = shown && located > 0
    ? { cls: shown.verdict === "inbox" ? "ok" : shown.verdict === "spam" ? "bad" : "promo", txt: `${shown.inbox} de ${shown.total} en bandeja de entrada` }
    : shown && shown.verdict === "pending" ? { cls: "idle", txt: "Todavía no ha llegado" } : null;
  const pct = (n: number) => (total ? `${(n / total) * 100}%` : "0%");
  const rows: Row[] = shown
    ? [...shown.byProvider].sort((a, b) => byOrder(a.provider, b.provider))
    : running ? providers.map((p) => ({ provider: p, inbox: 0, promotions: 0, spam: 0, missing: 0, error: 0 })) : [];
  const rowCount = (r: Row) => {
    const n = r.inbox + r.promotions + r.spam + r.missing + r.error;
    if (n) return buzones(n);
    return providers.length === 1 && sentCount ? buzones(sentCount) : "Buzones de prueba";
  };
  const rowChip = (r: Row): ReactNode => {
    const n = r.inbox + r.promotions + r.spam + r.missing + r.error;
    if (!n) return <span className="en-chip idle"><span className="en-spin" />{sending ? "Enviando…" : "Esperando…"}</span>;
    if (r.spam) return <span className="en-chip bad">{r.spam} en Spam</span>;
    if (r.promotions) return <span className="en-chip promo">{r.inbox} bandeja · {r.promotions} promo</span>;
    if (r.inbox === n) return <span className="en-chip ok">✓ {r.inbox}/{n} bandeja</span>;
    if (r.inbox) return <span className="en-chip ok">{r.inbox}/{n} bandeja</span>;
    if (r.missing) return gaveUp || !summary ? <span className="en-chip idle">No ha llegado</span> : <span className="en-chip idle"><span className="en-spin" />Sin llegar aún</span>;
    return <span className="en-chip idle">No se pudo comprobar</span>;
  };

  const notReady = !!access?.allowed && access.ready === false;
  const outOfTests = access?.remaining === 0;
  const canRun = !running && !!body.trim() && senders.length > 0 && !notReady && !outOfTests;
  const cost = ["Gratis", typeof access?.remaining === "number" && !access.agency ? `te quedan ${access.remaining} ${access.remaining === 1 ? "prueba" : "pruebas"} hoy` : "", "tarda unos 2 min"].filter(Boolean).join(" · ");
  const heroText = `Enviamos tu copy desde tu cuenta a buzones reales de prueba${providers.length ? ` de ${listEs(providers)}` : ""}. En unos minutos sabes dónde cae y qué cambiar.`;
  const goodToGo = !running && tips.length === 0 && an.level !== "empty" && (!shown || shown.verdict === "inbox");
  const accountProblem = !running && tips.length === 0 && an.level !== "empty" && !!shown && (shown.verdict === "spam" || shown.verdict === "mixed");

  const header = (
    <div className="en-head">
      <span className="en-badge"><Ico d={D.shield} s={22} w={2.2} /></span>
      <div style={{ flex: 1, minWidth: 240 }}>
        <h1>Entregabilidad</h1>
        <div className="sub">Prueba tu copy antes de lanzarlo y mira si llega a la bandeja de entrada.</div>
      </div>
      {domState && access?.allowed !== false && (
        <div className={`en-dom ${domState.cls}`} title={domState.known ? undefined : "Lo comprobamos en Cuentas de correo"}>
          <span className="i">{domState.ok ? <Ico d={D.check} s={13} w={3} /> : domState.icon}</span>
          <b>Dominio {senderDomain}</b>
          <span className="st">{domState.st}</span>
        </div>
      )}
    </div>
  );
  const hero = (
    <div className="cs-hero">
      <div className="cs-l">
        <h2 className="cs-t">Que tu correo llegue. <em>No al spam.</em></h2>
        <div className="cs-s">{heroText}</div>
        {["Desde tu buzón real, como un envío normal", "Bandeja, Promociones o Spam, por proveedor", "Funny te arregla lo que falla en un clic"].map((t) => (
          <div key={t} className="cs-pt"><i><Ico d={D.check} s={12} w={3} /></i>{t}</div>
        ))}
      </div>
      <DeliverabilityVideo />
    </div>
  );

  if (access && !access.allowed) {
    return (
      <div className="en-page">
        {header}
        <div className="en-body">
          {hero}
          <div className="en-card en-lock">
            <span className="ic"><Ico d={D.lock} s={22} w={2} /></span>
            <h2>Incluido en los planes de pago</h2>
            <p>{access.reason || "El test de entregabilidad está incluido en los planes de pago."} Con él compruebas cada copy en buzones reales antes de enviarlo a tus leads.</p>
            <button type="button" className="en-go" style={{ marginTop: 8 }} onClick={() => navigate("/settings")}>Ver planes</button>
          </div>
        </div>
      </div>
    );
  }

  const fieldsCount = variables.length;

  return (
    <div className="en-page">
      {header}
      <div className="en-body">
        {hero}

        <div className="en-cols">
          {/* Formulario */}
          <div className="en-card en-form">
            <div className="en-seg" role="group" aria-label="Qué quieres probar">
              <button type="button" className={mode === "campaign" ? "on" : ""} aria-pressed={mode === "campaign"} onClick={() => setModeTo("campaign")}><Ico d={D.file} />Copy de una campaña</button>
              <button type="button" className={mode === "paste" ? "on" : ""} aria-pressed={mode === "paste"} onClick={() => setModeTo("paste")}><Ico d={D.pen} />Escribir o pegar mi copy</button>
            </div>

            {mode === "campaign" && (
              <div className="en-grid2">
                <div>
                  <div className="en-lab">Campaña</div>
                  <label className="en-dd">
                    <span className="ic"><Ico d={D.send} /></span>
                    <select aria-label="Campaña" value={campaignId} onChange={(e) => setCampaignId(e.target.value)}>
                      {!campaigns.length && <option value="">Aún no tienes campañas</option>}
                      {campaigns.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                    </select>
                    <span className="ch"><Ico d={D.chevron} /></span>
                  </label>
                </div>
                <div>
                  <div className="en-lab">Correo de la secuencia</div>
                  <label className="en-dd">
                    <span className="ic"><Ico d={D.mail} /></span>
                    <select aria-label="Correo de la secuencia" value={stepKey} onChange={(e) => setStepKey(e.target.value)} disabled={!steps.length}>
                      {!steps.length && <option value="">{campaignId ? "Esta campaña no tiene correos" : "—"}</option>}
                      {steps.flatMap((s, i) => {
                        const hasV = (s.variants || []).length > 0;
                        return [
                          <option key={`${s.id}:0`} value={`${s.id}:0`}>{`Correo ${i + 1} · ${hasV ? "versión A" : i === 0 ? "Primer contacto" : "Seguimiento"}`}</option>,
                          ...(s.variants || []).map((_, vi) => <option key={`${s.id}:${vi + 1}`} value={`${s.id}:${vi + 1}`}>{`Correo ${i + 1} · versión ${String.fromCharCode(66 + vi)}`}</option>),
                        ];
                      })}
                    </select>
                    <span className="ch"><Ico d={D.chevron} /></span>
                  </label>
                </div>
              </div>
            )}

            <div>
              <div className="en-lab">Enviar desde <small>Usamos tu buzón real para que el test sea fiable</small></div>
              <label className="en-dd">
                <span className="ic"><Ico d={D.users} /></span>
                <select aria-label="Enviar desde" value={fromId} onChange={(e) => setFromId(e.target.value)}>
                  {!senders.length && <option value="">No tienes cuentas conectadas</option>}
                  {senders.map((a) => <option key={a.id} value={a.id}>{a.email}</option>)}
                </select>
                <span className="ch"><Ico d={D.chevron} /></span>
              </label>
            </div>

            <div>
              <label className="en-lab" htmlFor="en-subject">Asunto <small>{subject.length} caracteres</small></label>
              <input id="en-subject" aria-label="Asunto" className="en-in" value={subject} onChange={(e) => setSubject(e.target.value)} placeholder={`Una idea para ${COMPANY_VAR}`} />
            </div>

            <div>
              <div className="en-lab" style={{ justifyContent: "space-between" }}>
                <label htmlFor="en-body">Cuerpo del correo</label>
                <span style={{ display: "flex", gap: 6 }}>
                  <button type="button" className="en-var" onClick={() => insertVar(NAME_VAR)} title="Añadir el nombre del lead">{NAME_VAR}</button>
                  <button type="button" className="en-var" onClick={() => insertVar(COMPANY_VAR)} title="Añadir la empresa del lead">{COMPANY_VAR}</button>
                </span>
              </div>
              <textarea id="en-body" ref={bodyRef} aria-label="Cuerpo del correo" className="en-in" value={body} onChange={(e) => setBody(e.target.value)}
                placeholder={`Hola ${NAME_VAR},\n\nEscribe o pega aquí tu copy. Puedes usar variables como ${COMPANY_VAR}.`} />
              {mode === "campaign" && campaignId && <div className="en-hint">Puedes retocar el texto para probar variaciones: la campaña no se cambia.</div>}
            </div>

            {(subject.trim() || body.trim()) && (
              <details className="en-prev">
                <summary>
                  <Ico d={D.eye} />Así lo recibe el lead
                  <small>{fieldsCount ? `La prueba sale con ${mode === "campaign" && leadFields ? "los datos de un lead real" : "datos de ejemplo"}. Puedes cambiarlos.` : "Tal cual lo ves."}</small>
                  <span className="ch"><Ico d={D.chevron} /></span>
                </summary>
                <div className="in">
                  {fieldsCount > 0 && (
                    <div className="en-fields">
                      {variables.map((v) => (
                        <div key={v}>
                          <label htmlFor={`en-var-${v}`}>{`{{${v}}}`}</label>
                          <input id={`en-var-${v}`} className="en-in" value={fields[v] ?? ""} onChange={(e) => setFieldEdits((p) => ({ ...p, [v]: e.target.value }))} />
                        </div>
                      ))}
                    </div>
                  )}
                  <div className="en-paper">
                    <div className="s"><span>Asunto: </span><b>{previewSubject || "—"}</b></div>
                    <div dangerouslySetInnerHTML={{ __html: previewHtml }} />
                  </div>
                </div>
              </details>
            )}

            <div className="en-foot">
              <span className="en-meta">{an.words} palabras</span>
              <span className="en-meta">{an.links} enlaces</span>
              <span className={`en-meta ${an.spam.length ? "warn" : "ok"}`}>{an.spam.length} {an.spam.length === 1 ? "palabra" : "palabras"} de spam</span>
              <span style={{ flex: 1 }} />
              <span className="en-cost">{cost}</span>
              <button type="button" className="en-go" onClick={runTest} disabled={!canRun}>
                <Ico d={D.shield} s={17} w={2.3} />{running ? "Probando…" : "Probar entregabilidad"}
              </button>
            </div>
            {!senders.length && loaded && (
              <div className="en-note"><Ico d={D.warn} s={15} w={2.2} /><span>Conecta primero una cuenta en <Link to="/email-accounts">Cuentas de correo</Link>.</span></div>
            )}
            {notReady && <div className="en-note"><Ico d={D.warn} s={15} w={2.2} /><span>{access?.agency ? "Añade al menos un buzón de prueba abajo." : "El test no está disponible ahora mismo. Inténtalo más tarde."}</span></div>}
            {outOfTests && <div className="en-note"><Ico d={D.warn} s={15} w={2.2} /><span>Ya has hecho las {PLACEMENT_DAILY_CAP} pruebas de hoy. Vuelve a intentarlo mañana.</span></div>}
          </div>

          {/* Análisis en vivo */}
          <div className="en-card en-live">
            <h3>Análisis en vivo</h3>
            <div className="sub">Se actualiza mientras escribes</div>
            <div className="en-score">
              <div className="en-ring" style={{ background: `conic-gradient(${ringC} ${an.score * 3.6}deg, var(--en-track) 0)` }}>
                <span><b>{an.level === "empty" ? "—" : an.score}</b><small>de 100</small></span>
              </div>
              <div>
                <div className="en-lvl" style={{ color: ringC }}>{lvl[0]}</div>
                <div className="en-lvl-t">{lvl[1]}</div>
              </div>
            </div>
            {checks.map((c) => (
              <div key={c.t} className="en-ck">
                <i className={c.k}>{c.k === "ok" ? <Ico d={D.check} s={11} w={3} /> : c.k === "warn" ? "!" : "·"}</i>
                <span><b>{c.t}</b><small>{c.d}</small></span>
              </div>
            ))}
          </div>
        </div>

        {/* Resultado del test */}
        <div className="en-card en-res">
          <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <div style={{ flex: 1, minWidth: 220 }}>
              <h2 className="cs-sec">Resultado del test</h2>
              <div className="cs-sub">{resSub}</div>
            </div>
            {head && <span className={`en-chip big ${head.cls}`}>{head.txt}</span>}
          </div>

          {(shown || running) ? (
            <>
              <div style={{ marginTop: 18 }}>
                <div className="en-bar">
                  <span style={{ width: shown ? pct(shown.inbox) : "0%", background: "var(--dk-b-16a34a)" }} />
                  <span style={{ width: shown ? pct(shown.promotions) : "0%", background: "var(--dk-b-f59e0b)" }} />
                  <span style={{ width: shown ? pct(shown.spam) : "0%", background: "var(--dk-b-ef4444)" }} />
                </div>
                <div className="en-legend">
                  <span><i style={{ background: "var(--dk-b-16a34a)" }} />Bandeja de entrada <b>{shown ? shown.inbox : "…"}</b></span>
                  <span><i style={{ background: "var(--dk-b-f59e0b)" }} />Promociones <b>{shown ? shown.promotions : "…"}</b></span>
                  <span><i style={{ background: "var(--dk-b-ef4444)" }} />Spam <b>{shown ? shown.spam : "…"}</b></span>
                  {!!shown && shown.missing + shown.error > 0 && <span><i style={{ background: "var(--dk-b-c4c4cf)" }} />Sin llegar <b>{shown.missing + shown.error}</b></span>}
                </div>
              </div>
              <div style={{ marginTop: 10 }}>
                {rows.map((r) => {
                  const n = r.inbox + r.promotions + r.spam + r.missing + r.error;
                  return (
                    <div key={r.provider} className="en-pr">
                      <span style={{ display: "flex" }}><ProviderLogo provider={r.provider} /></span>
                      <span><span className="n">{r.provider}</span><span className="c">{rowCount(r)}</span></span>
                      <span className="bar"><span className="en-bar" style={{ height: 8 }}><span style={{ width: n ? `${(r.inbox / n) * 100}%` : "0%", background: "var(--dk-b-16a34a)" }} /></span></span>
                      <span className="r">{rowChip(r)}</span>
                    </div>
                  );
                })}
              </div>
              {access?.agency && results && results.some((r) => r.email) && (
                <details className="en-detail">
                  <summary>Detalle por buzón de prueba (sólo lo ve la agencia)</summary>
                  <ul>{results.map((r, i) => <li key={i}><span style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{r.email}</span><span>{r.folder}</span></li>)}</ul>
                </details>
              )}
              {!!shown && shown.promotions > 0 && (
                <div className="en-small" style={{ marginTop: 12 }}>«Promociones» es una pestaña de la bandeja de Gmail, no spam; pero un correo en frío rinde mejor en Principal.</div>
              )}
            </>
          ) : (
            <div className="en-empty">
              <span className="ic"><Ico d={D.shield} s={18} w={2.1} /></span>
              <span>Aún no has hecho ninguna prueba. Pulsa <b>Probar entregabilidad</b> y en unos minutos verás dónde cae tu correo{providers.length ? ` en ${listEs(providers)}` : ""}.</span>
            </div>
          )}

          {!running && (tips.length > 0 || goodToGo || accountProblem) && (
            <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 16 }}>
              {tips.map((t) => (
                <div key={t.t} className="en-tip">
                  <span className="ic"><Ico d={D.warn} s={17} w={2.2} /></span>
                  <span className="t"><b>{t.t}</b><span>{t.d}</span></span>
                  <button type="button" className="en-fix" onClick={t.fix}><img src={FUNNY_ICON} alt="" />Arreglar con Funny</button>
                </div>
              ))}
              {accountProblem && (
                <div className="en-tip">
                  <span className="ic"><Ico d={D.warn} s={17} w={2.2} /></span>
                  <span className="t"><b>El copy está limpio: mira la cuenta</b><span>Repite la prueba desde otra cuenta. Si allí llega bien, el problema es la reputación de este dominio, no el texto.</span></span>
                </div>
              )}
              {goodToGo && (
                <div className="en-tip good">
                  <span className="ic"><Ico d={D.check} s={17} w={2.6} /></span>
                  <span className="t"><b>Todo listo para lanzar</b><span>Tu copy no tiene nada que lo mande a spam.</span></span>
                  <Link className="en-fix grad" to="/campaigns"><Ico d={D.send} s={15} w={2.2} />Lanzar campaña</Link>
                </div>
              )}
            </div>
          )}

          {testId && !demo && (
            <div style={{ marginTop: 16 }}>
              <button type="button" className="en-ghost" onClick={() => checkTest(testId, autoChecks + 1)} disabled={checking}>
                {checking ? <span className="en-spin" /> : <Ico d={D.refresh} s={15} w={2} />}{checking ? "Comprobando…" : "Comprobar ahora"}
              </button>
            </div>
          )}
        </div>

        {/* Pruebas anteriores */}
        {history.length > 0 && (
          <div className="en-card" style={{ padding: "20px 24px" }}>
            <h3 className="en-sec-t">Pruebas anteriores</h3>
            <div style={{ marginTop: 6 }}>
              {history.map((h) => {
                const inb = h.inbox || 0, sp = h.spam || 0, loc = inb + sp;
                const chip = loc === 0 ? <span className="en-chip idle">Sin resultado</span>
                  : sp === 0 ? <span className="en-chip ok">Bandeja</span>
                  : inb === 0 ? <span className="en-chip bad">Spam</span>
                  : <span className="en-chip promo">{Math.round((inb / loc) * 100)}% bandeja</span>;
                return (
                  <div key={h.id} className="en-hist">
                    <span style={{ color: "var(--en-muted3)", display: "flex" }}><Ico d={D.clock} s={16} /></span>
                    <span className="t"><b>{h.subject}</b><small>{h.from_email} · {whenEs(h.created_at)}</small></span>
                    {chip}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Buzones de prueba — sólo la agencia los gestiona; son los que usa toda la plataforma */}
        {access?.agency && (
          <div className="en-card" style={{ padding: "20px 24px" }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <h3 className="en-sec-t" style={{ flex: 1 }}>Buzones semilla de la plataforma</h3>
              <span className={`en-chip ${seeds.length ? "ok" : "idle"}`}>{seeds.length}</span>
            </div>
            <div className="en-small" style={{ marginTop: 4 }}>A estos buzones se envían las pruebas de todos los clientes. Ellos nunca ven las direcciones: sólo el resultado. No entran en el Unibox ni en el motor de envío.</div>
            {seeds.length > 0 && (
              <div style={{ marginTop: 8 }}>
                {seeds.map((s) => (
                  <div key={s.id} className="en-seed">
                    <ProviderLogo provider={s.provider || detectImap(s.email).provider} size={20} />
                    <span className="t">{s.email} <small>({s.provider} · {s.imap_host})</small></span>
                    <button type="button" onClick={() => deleteSeed(s.id)} aria-label={`Quitar ${s.email}`}><Ico d={D.trash} s={15} /></button>
                  </div>
                ))}
              </div>
            )}
            <div className="en-add">
              <div className="en-lab" style={{ margin: 0 }}><Ico d={D.plus} s={14} w={2.4} />Añadir buzón semilla <small>Gmail, Yahoo, Zoho…</small></div>
              <div className="en-fields">
                <input className="en-in" placeholder="email@gmail.com" aria-label="Email del buzón" value={nsEmail} onChange={(e) => onSeedEmail(e.target.value)} />
                <input className="en-in" placeholder="Host IMAP" aria-label="Host IMAP" value={nsHost} onChange={(e) => setNsHost(e.target.value)} />
                <input className="en-in" placeholder="Usuario IMAP (= email)" aria-label="Usuario IMAP" value={nsUser} onChange={(e) => setNsUser(e.target.value)} />
                <input className="en-in" placeholder="Contraseña de aplicación" aria-label="Contraseña de aplicación" type="password" value={nsPass} onChange={(e) => setNsPass(e.target.value)} autoComplete="new-password" />
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
                <input className="en-in" type="number" value={nsPort} onChange={(e) => setNsPort(parseInt(e.target.value) || 993)} style={{ width: 96, padding: "8px 11px" }} aria-label="Puerto IMAP" />
                <button type="button" className="en-ghost" onClick={addSeed} disabled={addingSeed}>
                  {addingSeed ? <span className="en-spin" /> : <Ico d={D.plus} s={15} w={2.2} />}Añadir semilla
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
