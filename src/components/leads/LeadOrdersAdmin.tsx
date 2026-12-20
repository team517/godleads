// Pedidos de leads para el equipo (02-12-2026), en Mensajes › Pedidos de leads. Cada pedido trae el
// cliente, el enlace de Apollo, cuántos leads y el nombre del archivo: se copia el enlace a Boomleads,
// se descarga el resultado y se sube aquí (CSV o Excel). Los leads entran en una carpeta del cliente y,
// al terminar, se le devuelven los créditos de los leads que no salieron. "No se pudo" devuelve todo.
// Bomleads (07-12-2026): con su clave guardada, todo eso lo hace solo (mandar, seguir, meter los leads y
// cerrar). Aquí solo queda lo raro: si Bomleads falla o su resultado no se puede leer.
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, Copy, ExternalLink, FileUp, KeyRound, Loader2, Play, RefreshCw, Send, XCircle, Zap } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { parseCSV } from "@/lib/csv-parser";
import { isXlsx, readContactsFile } from "@/lib/spreadsheet";
import { fmtNum } from "@/lib/coins";
import type { LeadJob } from "./LeadProcessing";

export interface ProviderInfo { status: string; sheet_url: string | null; error: string | null; external_id: string | null; sent_at: string | null; checked_at: string | null; import_offset: number; next_try_at: string | null }
type Order = LeadJob & { customer: { email: string; name: string | null; company: string | null } | null; handled_by: string | null; provider?: ProviderInfo | null };
interface ProviderConf { configured: boolean; enabled: boolean; key_hint: string | null }

const hhmm = (s: string) => new Date(s).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
/** Cómo va el pedido en Bomleads, en palabras. Puro. */
export function providerLabel(p: ProviderInfo): { text: string; tone: "ok" | "work" | "bad" } {
  switch (p.status) {
    case "pending": return { text: p.next_try_at ? `Bomleads no ha respondido · se reintenta a las ${hhmm(p.next_try_at)}` : "Mandando a Bomleads…", tone: p.next_try_at ? "bad" : "work" };
    case "queued": return { text: "En cola en Bomleads", tone: "work" };
    case "running": return { text: "Bomleads está sacando los leads", tone: "work" };
    case "completed": return { text: "Listo en Bomleads · metiendo los leads en la carpeta", tone: "work" };
    case "importing": return { text: `Metiendo los leads en la carpeta (${fmtNum(p.import_offset)} hasta ahora)…`, tone: "work" };
    case "imported": return { text: "Hecho solo por Bomleads", tone: "ok" };
    case "failed": return { text: "Bomleads no ha podido sacarlo", tone: "bad" };
    case "needs_review": return { text: "Bomleads pide revisarlo", tone: "bad" };
    case "rejected": return { text: "Bomleads no lo ha aceptado", tone: "bad" };
    case "import_error": return { text: "No se ha podido leer el resultado", tone: "bad" };
    default: return { text: `Bomleads: ${p.status}`, tone: "work" };
  }
}

/** Conexión con Bomleads: la clave se pega una vez, se comprueba y no se vuelve a ver. */
function BomleadsConnect({ conf, onChange }: { conf: ProviderConf | null; onChange: (c: ProviderConf) => void }) {
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState(false);
  const save = async () => {
    setBusy(true);
    try { const r = await call<ProviderConf>({ action: "admin_provider_save", api_key: key.trim() }); onChange(r); setKey(""); setEdit(false); toast.success("Bomleads conectado", { description: "Los pedidos nuevos se mandan solos." }); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(false); }
  };
  const toggle = async (enabled: boolean) => {
    try { await call({ action: "admin_provider_toggle", enabled }); onChange({ ...(conf as ProviderConf), enabled }); toast.success(enabled ? "Los pedidos se mandan solos a Bomleads" : "Pausado: los pedidos nuevos se quedan aquí"); }
    catch (e) { toast.error((e as Error).message); }
  };
  const remove = async () => {
    if (!window.confirm("¿Quitar la clave de Bomleads? Los pedidos nuevos dejarán de mandarse solos.")) return;
    try { const r = await call<ProviderConf>({ action: "admin_provider_remove" }); onChange(r); toast.success(r.configured ? "Clave del panel quitada: se usa la de Supabase" : "Clave quitada"); }
    catch (e) { toast.error((e as Error).message); }
  };
  if (!conf) return null;
  if (conf.configured && !edit) {
    return (
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-emerald-500/30 bg-emerald-500/5 dark:bg-[rgba(16,185,129,0.075)] px-4 py-3">
        <Zap className="h-4 w-4 text-emerald-600 dark:text-[#6FF6CC]" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">Conectado a Bomleads <span className="font-normal text-muted-foreground">· clave {conf.key_hint}</span></p>
          <p className="text-xs text-muted-foreground">{conf.enabled ? "Cada pedido nuevo se manda solo; al acabar, los leads entran en la carpeta del cliente y el pedido se cierra solo." : "En pausa: los pedidos nuevos se quedan aquí para hacerlos a mano."}</p>
        </div>
        <label className="flex items-center gap-2 text-sm"><Switch checked={conf.enabled} onCheckedChange={(v) => void toggle(v)} aria-label="Mandar solos a Bomleads" /> Automático</label>
        <Button size="sm" variant="ghost" onClick={() => setEdit(true)}>Cambiar clave</Button>
        <Button size="sm" variant="ghost" className="text-destructive hover:text-destructive" onClick={() => void remove()}>Quitar</Button>
      </div>
    );
  }
  return (
    <div className="space-y-2 rounded-xl border border-dashed px-4 py-3">
      <p className="flex items-center gap-2 text-sm font-semibold"><KeyRound className="h-4 w-4" /> Conectar Bomleads</p>
      <p className="text-xs text-muted-foreground">Pega la clave de la API (app.bomleads.com › API, empieza por <code>bml_</code>). Se comprueba con Bomleads, se guarda solo en el servidor y no se vuelve a mostrar. También vale ponerla en Supabase › Edge Functions › Secrets como <code>BOMLEADS_API_KEY</code>.</p>
      <div className="flex flex-col gap-2 sm:flex-row">
        <Input type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder="bml_…" aria-label="Clave de la API de Bomleads" className="flex-1" />
        <Button onClick={() => void save()} disabled={busy || !key.trim()} className="gap-1.5">{busy && <Loader2 className="h-4 w-4 animate-spin" />} Conectar</Button>
        {conf.configured && <Button variant="ghost" onClick={() => { setEdit(false); setKey(""); }}>Cancelar</Button>}
      </div>
    </div>
  );
}

const EMAIL_HEADERS = ["email", "email_address", "work_email", "business_email", "correo", "correo_electronico", "e-mail", "e_mail", "personal_email", "contact_email"];
const EMAIL_RE = /^[^\s@,;<>"']+@[^\s@,;<>"']+\.[a-z]{2,}$/i;

/** Texto del archivo (CSV, o Excel ya pasado a tabuladores) → filas con `email`. Puro. */
export function resultRows(text: string, tabs: boolean): { rows: Record<string, string>[]; error?: string } {
  const table = tabs ? text.split(/\r?\n/).filter((l) => l.trim()).map((l) => l.split("\t")) : parseCSV(text);
  if (table.length < 2) return { rows: [], error: "El archivo está vacío." };
  const seen: Record<string, number> = {};
  const headers = table[0].map((h) => {
    const k = String(h || "").trim().toLowerCase().replace(/\s+/g, "_") || "columna";
    seen[k] = (seen[k] || 0) + 1;
    return seen[k] > 1 ? `${k}_${seen[k]}` : k;
  });
  const emailIdx = headers.findIndex((h) => EMAIL_HEADERS.includes(h));
  if (emailIdx < 0) return { rows: [], error: "No encuentro la columna del correo (email)." };
  headers[emailIdx] = "email";
  const rows = table.slice(1).map((vals) => {
    const o: Record<string, string> = {};
    headers.forEach((h, i) => { const v = String(vals[i] ?? "").trim(); if (v) o[h] = v; });
    return o;
  }).filter((r) => EMAIL_RE.test(String(r.email || "").replace(/^mailto:/i, "")));
  return rows.length ? { rows } : { rows: [], error: "No hay ninguna fila con un correo válido." };
}

async function call<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("lead-processing", { body });
  let msg = (data as { error?: string } | null)?.error;
  if (error && !msg) {
    try { const ctx = (error as { context?: Response }).context; const j = ctx ? await ctx.json() : null; msg = j?.error; } catch { /* */ }
    msg = msg || error.message;
  }
  if (msg) throw new Error(msg);
  return data as T;
}

const STATE: Record<string, { label: string; cls: string }> = {
  queued: { label: "Pendiente", cls: "bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300" },
  processing: { label: "En proceso", cls: "bg-violet-50 text-violet-700 dark:bg-violet-500/10 dark:text-violet-300" },
  completed: { label: "Completado", cls: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300" },
  failed: { label: "No se pudo", cls: "bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300" },
};

export function LeadOrdersAdmin({ onPending }: { onPending?: (n: number) => void }) {
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [only, setOnly] = useState<"open" | "all">("open");
  const [busy, setBusy] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ id: string; done: number; total: number } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const target = useRef<Order | null>(null);
  const [conf, setConf] = useState<ProviderConf | null>(null);

  useEffect(() => { call<ProviderConf>({ action: "admin_provider" }).then(setConf).catch(() => setConf({ configured: false, enabled: true, key_hint: null })); }, []);

  const load = useCallback(async () => {
    try {
      const r = await call<{ jobs: Order[] }>({ action: "admin_list", status: only === "open" ? "open" : undefined });
      setOrders(r.jobs);
      if (only === "open") onPending?.(r.jobs.length);
    } catch (e) { toast.error((e as Error).message); setOrders([]); }
  }, [only, onPending]);
  useEffect(() => { void load(); }, [load]);
  // Mientras Bomleads trabaja, la lista se pone al día sola cada minuto.
  const live = (orders || []).some((o) => o.provider && ["pending", "queued", "running", "completed", "importing"].includes(o.provider.status) && (o.status === "queued" || o.status === "processing"));
  useEffect(() => { if (!live) return; const t = setInterval(() => void load(), 60_000); return () => clearInterval(t); }, [live, load]);

  const provider = async (o: Order, action: "admin_provider_retry" | "admin_provider_check") => {
    setBusy(o.id);
    try {
      const r = await call<{ job: Order }>({ action, id: o.id });
      replace(r.job);
      const l = r.job.provider ? providerLabel(r.job.provider) : null;
      if (l?.tone === "bad") toast.error(r.job.provider?.error || l.text); else toast.success(l?.text || "Hecho");
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(null); }
  };

  const replace = (job: Order) => setOrders((l) => (l || []).map((o) => (o.id === job.id ? { ...o, ...job, customer: o.customer } : o)));

  const setStatus = async (o: Order, status: "processing" | "queued") => {
    setBusy(o.id);
    try { const r = await call<{ job: Order }>({ action: "admin_status", id: o.id, status }); replace(r.job); toast.success(status === "processing" ? "Marcado en proceso" : "Vuelve a pendiente"); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(null); }
  };

  const upload = async (file: File | undefined) => {
    const o = target.current;
    if (!file || !o) return;
    setBusy(o.id);
    try {
      const text = await readContactsFile(file);
      const { rows, error } = resultRows(text, isXlsx(file));
      if (error) throw new Error(error);
      let added = 0;
      setProgress({ id: o.id, done: 0, total: rows.length });
      for (let i = 0; i < rows.length; i += 1000) {
        const r = await call<{ added: number; job: Order }>({ action: "admin_import", id: o.id, rows: rows.slice(i, i + 1000) });
        added += r.added; replace(r.job);
        setProgress({ id: o.id, done: Math.min(i + 1000, rows.length), total: rows.length });
      }
      toast.success(`${fmtNum(added)} leads nuevos en la carpeta «${o.file_name}» del cliente`, { description: rows.length > added ? `${fmtNum(rows.length - added)} no se añadieron (repetidos, ya subidos o bloqueados). Pulsa «Terminar» para cerrar el pedido.` : "Pulsa «Terminar» para cerrar el pedido." });
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(null); setProgress(null); }
  };

  const finish = async (o: Order) => {
    const devolver = Math.max(0, o.credits_charged - o.credits_refunded - Math.min(o.enriched, o.requested));
    if (!window.confirm(`¿Terminar el pedido «${o.file_name}»?\n\nLe llegan ${fmtNum(o.enriched)} leads (sin repetidos)${devolver ? ` y se le devuelven unos ${fmtNum(devolver)} coins` : ""}.`)) return;
    setBusy(o.id);
    try { const r = await call<{ job: Order; refunded: number }>({ action: "admin_finish", id: o.id }); replace(r.job); toast.success("Pedido completado", { description: r.refunded ? `${fmtNum(r.refunded)} coins devueltos.` : undefined }); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(null); }
  };

  const fail = async (o: Order) => {
    const reason = window.prompt("¿Por qué no se puede? (lo verá el cliente). Se le devuelven todos los coins y se borran los leads que se hubieran subido.", "No se ha podido procesar esta búsqueda. Revisa el enlace y vuelve a intentarlo.");
    if (reason === null) return;
    setBusy(o.id);
    try { const r = await call<{ job: Order; refunded: number }>({ action: "admin_fail", id: o.id, reason }); replace(r.job); toast.success("Pedido cerrado", { description: r.refunded ? `${fmtNum(r.refunded)} coins devueltos.` : undefined }); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(null); }
  };

  const fmtDate = (s: string) => new Date(s).toLocaleString("es-ES", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

  return (
    <div className="space-y-3">
      <input ref={fileRef} type="file" accept=".csv,.xlsx,text/csv" className="hidden" onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ""; }} />
      <BomleadsConnect conf={conf} onChange={setConf} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">{conf?.configured && conf.enabled
          ? "Bomleads los hace solos. Aquí solo tienes que mirar los que se queden atascados."
          : "Copia el enlace en Bomleads, descarga el resultado y súbelo aquí. Los leads entran en una carpeta del cliente con el nombre del archivo."}</p>
        <div className="flex items-center gap-1.5">
          <div className="flex gap-0.5 rounded-lg bg-muted p-0.5 text-sm">
            {(["open", "all"] as const).map((k) => (
              <button key={k} type="button" onClick={() => setOnly(k)} className={`rounded-md px-3 py-1 font-medium ${only === k ? "bg-background shadow-sm" : "text-muted-foreground"}`}>{k === "open" ? "Abiertos" : "Todos"}</button>
            ))}
          </div>
          <Button variant="ghost" size="sm" onClick={() => void load()} aria-label="Actualizar"><RefreshCw className="h-4 w-4" /></Button>
        </div>
      </div>

      {orders === null ? (
        <div className="flex justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
      ) : orders.length === 0 ? (
        <div className="rounded-xl border border-dashed py-14 text-center text-sm text-muted-foreground">{only === "open" ? "No hay pedidos pendientes." : "Aún no hay pedidos."}</div>
      ) : (
        <div className="space-y-3">
          {orders.map((o) => {
            const st = STATE[o.status];
            const open = o.status === "queued" || o.status === "processing";
            const working = busy === o.id;
            return (
              <div key={o.id} className="rounded-xl border bg-card p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold">{o.file_name}</p>
                      <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${st.cls}`}>{st.label}</span>
                      <span className="text-xs text-muted-foreground">{fmtDate(o.created_at)}</span>
                    </div>
                    <p className="mt-0.5 text-sm text-muted-foreground">
                      {o.customer?.name || o.customer?.company || "Cliente"}{o.customer?.email ? ` · ${o.customer.email}` : ""}
                    </p>
                  </div>
                  <div className="text-right text-sm">
                    <p><b className="text-lg tabular-nums">{fmtNum(o.requested)}</b> leads pedidos</p>
                    <p className="text-muted-foreground">{o.credits_charged ? `${fmtNum(o.credits_charged)} coins cobrados` : "Sin coste (cuenta del equipo)"}{o.credits_refunded ? ` · ${fmtNum(o.credits_refunded)} devueltos` : ""}</p>
                  </div>
                </div>

                <div className="mt-3 flex items-center gap-2 rounded-lg bg-muted/50 p-2">
                  <code className="min-w-0 flex-1 truncate text-xs" title={o.apollo_url}>{o.apollo_url}</code>
                  <Button size="sm" variant="outline" className="h-8 gap-1.5" onClick={() => { void navigator.clipboard?.writeText(o.apollo_url); toast.success("Enlace copiado"); }}><Copy className="h-3.5 w-3.5" /> Copiar</Button>
                  <Button size="sm" variant="ghost" className="h-8 gap-1.5" asChild><a href={o.apollo_url} target="_blank" rel="noreferrer"><ExternalLink className="h-3.5 w-3.5" /> Abrir</a></Button>
                </div>

                {o.provider && (() => {
                  const l = providerLabel(o.provider);
                  const cls = l.tone === "ok" ? "bg-emerald-500/10 dark:bg-[rgba(16,185,129,0.15)] text-emerald-700 dark:text-emerald-300" : l.tone === "bad" ? "bg-red-500/10 dark:bg-[rgba(239,68,68,0.15)] text-red-700 dark:text-red-300" : "bg-violet-500/10 dark:bg-[rgba(139,92,246,0.15)] text-violet-700 dark:text-violet-300";
                  return (
                    <div className={`mt-3 flex flex-wrap items-center gap-2 rounded-lg px-3 py-2 text-sm ${cls}`}>
                      {l.tone === "bad" ? <AlertTriangle className="h-4 w-4" /> : l.tone === "ok" ? <CheckCircle2 className="h-4 w-4" /> : <Loader2 className="h-4 w-4 animate-spin" />}
                      <span className="font-medium">{l.text}</span>
                      {o.provider.error && l.tone === "bad" && <span className="text-xs opacity-90">· {o.provider.error}</span>}
                      {o.provider.checked_at && <span className="text-xs opacity-70">· mirado a las {hhmm(o.provider.checked_at)}</span>}
                      <span className="flex-1" />
                      {o.provider.sheet_url && <a href={o.provider.sheet_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold underline">Ver resultado <ExternalLink className="h-3 w-3" /></a>}
                    </div>
                  );
                })()}

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {o.enriched > 0 && <span className="text-sm"><b className="tabular-nums">{fmtNum(o.enriched)}</b> leads subidos</span>}
                  {progress?.id === o.id && <span className="text-sm text-muted-foreground">Subiendo {fmtNum(progress.done)} / {fmtNum(progress.total)}…</span>}
                  {o.error && <span className="text-sm text-red-600 dark:text-[#EB8484]">{o.error}</span>}
                  {o.handled_by && <span className="text-xs text-muted-foreground">· {o.handled_by}</span>}
                  <span className="flex-1" />
                  {open && conf?.configured && !o.provider && <Button size="sm" variant="outline" className="gap-1.5" disabled={working} onClick={() => void provider(o, "admin_provider_retry")}><Send className="h-3.5 w-3.5" /> Mandar a Bomleads</Button>}
                  {open && conf?.configured && o.provider && ["failed", "needs_review", "rejected", "pending"].includes(o.provider.status) && <Button size="sm" variant="outline" className="gap-1.5" disabled={working} onClick={() => void provider(o, "admin_provider_retry")}><Send className="h-3.5 w-3.5" /> Reenviar a Bomleads</Button>}
                  {open && conf?.configured && o.provider?.status === "import_error" && <Button size="sm" variant="outline" className="gap-1.5" disabled={working} onClick={() => void provider(o, "admin_provider_retry")}><RefreshCw className="h-3.5 w-3.5" /> Volver a leer el resultado</Button>}
                  {open && conf?.configured && o.provider && ["queued", "running"].includes(o.provider.status) && <Button size="sm" variant="ghost" className="gap-1.5" disabled={working} onClick={() => void provider(o, "admin_provider_check")}><RefreshCw className="h-3.5 w-3.5" /> Comprobar ahora</Button>}
                  {open && o.status === "queued" && <Button size="sm" variant="outline" className="gap-1.5" disabled={working} onClick={() => void setStatus(o, "processing")}><Play className="h-3.5 w-3.5" /> En proceso</Button>}
                  {open && <Button size="sm" variant="outline" className="gap-1.5" disabled={working} onClick={() => { target.current = o; fileRef.current?.click(); }}>{working && progress ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileUp className="h-3.5 w-3.5" />} Subir resultados</Button>}
                  {open && <Button size="sm" className="gap-1.5" disabled={working || !o.result_list_id} title={!o.result_list_id ? "Sube antes el archivo de resultados" : undefined} onClick={() => void finish(o)}><CheckCircle2 className="h-3.5 w-3.5" /> Terminar</Button>}
                  {open && <Button size="sm" variant="ghost" className="gap-1.5 text-destructive hover:text-destructive" disabled={working} onClick={() => void fail(o)}><XCircle className="h-3.5 w-3.5" /> No se puede</Button>}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
