// Pedidos de leads para el equipo (02-12-2026), en Mensajes › Pedidos de leads. Cada pedido trae el
// cliente, el enlace de Apollo, cuántos leads y el nombre del archivo: se copia el enlace a Boomleads,
// se descarga el resultado y se sube aquí (CSV o Excel). Los leads entran en una carpeta del cliente y,
// al terminar, se le devuelven los créditos de los leads que no salieron. "No se pudo" devuelve todo.
import { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, Copy, ExternalLink, FileUp, Loader2, Play, RefreshCw, XCircle } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { parseCSV } from "@/lib/csv-parser";
import { isXlsx, readContactsFile } from "@/lib/spreadsheet";
import { fmtNum } from "@/lib/coins";
import type { LeadJob } from "./LeadProcessing";

type Order = LeadJob & { customer: { email: string; name: string | null; company: string | null } | null; handled_by: string | null };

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

  const load = useCallback(async () => {
    try {
      const r = await call<{ jobs: Order[] }>({ action: "admin_list", status: only === "open" ? "open" : undefined });
      setOrders(r.jobs);
      if (only === "open") onPending?.(r.jobs.length);
    } catch (e) { toast.error((e as Error).message); setOrders([]); }
  }, [only, onPending]);
  useEffect(() => { void load(); }, [load]);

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
    if (!window.confirm(`¿Terminar el pedido «${o.file_name}»?\n\nLe llegan ${fmtNum(o.enriched)} leads (sin repetidos)${devolver ? ` y se le devuelven unos ${fmtNum(devolver)} créditos` : ""}.`)) return;
    setBusy(o.id);
    try { const r = await call<{ job: Order; refunded: number }>({ action: "admin_finish", id: o.id }); replace(r.job); toast.success("Pedido completado", { description: r.refunded ? `${fmtNum(r.refunded)} créditos devueltos.` : undefined }); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(null); }
  };

  const fail = async (o: Order) => {
    const reason = window.prompt("¿Por qué no se puede? (lo verá el cliente). Se le devuelven todos los créditos y se borran los leads que se hubieran subido.", "No se ha podido procesar esta búsqueda. Revisa el enlace y vuelve a intentarlo.");
    if (reason === null) return;
    setBusy(o.id);
    try { const r = await call<{ job: Order; refunded: number }>({ action: "admin_fail", id: o.id, reason }); replace(r.job); toast.success("Pedido cerrado", { description: r.refunded ? `${fmtNum(r.refunded)} créditos devueltos.` : undefined }); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(null); }
  };

  const fmtDate = (s: string) => new Date(s).toLocaleString("es-ES", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

  return (
    <div className="space-y-3">
      <input ref={fileRef} type="file" accept=".csv,.xlsx,text/csv" className="hidden" onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ""; }} />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">Copia el enlace en Boomleads, descarga el resultado y súbelo aquí. Los leads entran en una carpeta del cliente con el nombre del archivo.</p>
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
                    <p className="text-muted-foreground">{o.credits_charged ? `${fmtNum(o.credits_charged)} créditos cobrados` : "Sin coste (cuenta del equipo)"}{o.credits_refunded ? ` · ${fmtNum(o.credits_refunded)} devueltos` : ""}</p>
                  </div>
                </div>

                <div className="mt-3 flex items-center gap-2 rounded-lg bg-muted/50 p-2">
                  <code className="min-w-0 flex-1 truncate text-xs" title={o.apollo_url}>{o.apollo_url}</code>
                  <Button size="sm" variant="outline" className="h-8 gap-1.5" onClick={() => { void navigator.clipboard?.writeText(o.apollo_url); toast.success("Enlace copiado"); }}><Copy className="h-3.5 w-3.5" /> Copiar</Button>
                  <Button size="sm" variant="ghost" className="h-8 gap-1.5" asChild><a href={o.apollo_url} target="_blank" rel="noreferrer"><ExternalLink className="h-3.5 w-3.5" /> Abrir</a></Button>
                </div>

                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {o.enriched > 0 && <span className="text-sm"><b className="tabular-nums">{fmtNum(o.enriched)}</b> leads subidos</span>}
                  {progress?.id === o.id && <span className="text-sm text-muted-foreground">Subiendo {fmtNum(progress.done)} / {fmtNum(progress.total)}…</span>}
                  {o.error && <span className="text-sm text-red-600">{o.error}</span>}
                  {o.handled_by && <span className="text-xs text-muted-foreground">· {o.handled_by}</span>}
                  <span className="flex-1" />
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
