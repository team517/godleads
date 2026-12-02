// Facturación (02-12-2026), en Ajustes › Plan: las facturas de Stripe (plan, monedas y créditos) con
// su PDF para descargar, y el acceso al portal de Stripe para cambiar la tarjeta.
import { useCallback, useEffect, useState } from "react";
import { CreditCard, Download, ExternalLink, FileText, Loader2, Receipt, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export interface Invoice { id: string; number: string | null; created: number; total: number; currency: string; status: string | null; description: string | null; pdf: string | null; url: string | null }

/** 30 € / $69 / 26,50 € según la moneda de la factura. */
export function fmtMoney(cents: number, currency: string): string {
  const cur = (currency || "eur").toUpperCase();
  try { return new Intl.NumberFormat("es-ES", { style: "currency", currency: cur, minimumFractionDigits: cents % 100 ? 2 : 0 }).format(cents / 100); }
  catch { return `${(cents / 100).toFixed(2)} ${cur}`; }
}

const STATUS: Record<string, { label: string; cls: string }> = {
  paid: { label: "Pagada", cls: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300" },
  open: { label: "Pendiente", cls: "bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300" },
  void: { label: "Anulada", cls: "bg-slate-100 text-slate-600 dark:bg-muted dark:text-muted-foreground" },
  uncollectible: { label: "Impagada", cls: "bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300" },
};

export function BillingInvoices() {
  const [invoices, setInvoices] = useState<Invoice[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [portal, setPortal] = useState(false);

  const load = useCallback(async () => {
    setError(null); setInvoices(null);
    const { data, error: err } = await supabase.functions.invoke("billing-invoices");
    let msg = (data as { error?: string } | null)?.error;
    if (err && !msg) { try { const ctx = (err as { context?: Response }).context; msg = ctx ? (await ctx.json())?.error : undefined; } catch { /* */ } msg = msg || err.message; }
    if (msg) { setError(msg); setInvoices([]); return; }
    setInvoices((data as { invoices: Invoice[] }).invoices || []);
  }, []);
  useEffect(() => { void load(); }, [load]);

  const openPortal = async () => {
    setPortal(true);
    try {
      const { data, error: err } = await supabase.functions.invoke("customer-portal");
      const url = (data as { url?: string } | null)?.url;
      if (err || !url) throw new Error((data as { error?: string } | null)?.error || "Aún no tienes pagos en Stripe.");
      window.open(url, "_blank", "noopener");
    } catch (e) { toast.error((e as Error).message); } finally { setPortal(false); }
  };

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-3 space-y-0 pb-3">
        <CardTitle className="flex items-center gap-2 text-base"><Receipt className="h-5 w-5 text-primary" /> Facturación</CardTitle>
        <div className="flex items-center gap-1.5">
          <Button variant="outline" size="sm" className="gap-1.5" onClick={() => void openPortal()} disabled={portal}>
            {portal ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CreditCard className="h-3.5 w-3.5" />} Método de pago
          </Button>
          <Button variant="ghost" size="sm" onClick={() => void load()} aria-label="Actualizar facturas"><RefreshCw className="h-4 w-4" /></Button>
        </div>
      </CardHeader>
      <CardContent>
        {invoices === null ? (
          <div className="flex justify-center py-8"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
        ) : error && !invoices.length ? (
          <p className="py-6 text-center text-sm text-muted-foreground">{error}</p>
        ) : !invoices.length ? (
          <div className="flex flex-col items-center gap-2 py-8 text-center">
            <FileText className="h-8 w-8 text-muted-foreground/60" />
            <p className="text-sm text-muted-foreground">Aún no tienes facturas. Aparecerán aquí tras tu primer pago (plan, monedas o créditos).</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[640px] text-left text-sm">
              <thead className="text-xs text-muted-foreground">
                <tr className="border-b"><th className="py-2 pr-3 font-semibold">Fecha</th><th className="py-2 pr-3 font-semibold">Factura</th><th className="py-2 pr-3 font-semibold">Concepto</th><th className="py-2 pr-3 font-semibold">Importe</th><th className="py-2 pr-3 font-semibold">Estado</th><th className="py-2" /></tr>
              </thead>
              <tbody>
                {invoices.map((i) => {
                  const st = STATUS[i.status || ""] || { label: i.status || "—", cls: "bg-muted text-muted-foreground" };
                  return (
                    <tr key={i.id} className="border-b last:border-0">
                      <td className="whitespace-nowrap py-2.5 pr-3">{new Date(i.created * 1000).toLocaleDateString("es-ES", { day: "2-digit", month: "short", year: "numeric" })}</td>
                      <td className="whitespace-nowrap py-2.5 pr-3 font-mono text-xs">{i.number || "—"}</td>
                      <td className="max-w-[260px] truncate py-2.5 pr-3" title={i.description || undefined}>{i.description || "—"}</td>
                      <td className="whitespace-nowrap py-2.5 pr-3 font-semibold tabular-nums">{fmtMoney(i.total, i.currency)}</td>
                      <td className="py-2.5 pr-3"><span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${st.cls}`}>{st.label}</span></td>
                      <td className="whitespace-nowrap py-2.5 text-right">
                        {i.pdf && <Button size="sm" variant="outline" className="h-8 gap-1.5" asChild><a href={i.pdf} target="_blank" rel="noreferrer"><Download className="h-3.5 w-3.5" /> PDF</a></Button>}
                        {i.url && <Button size="sm" variant="ghost" className="ml-1 h-8 gap-1.5" asChild><a href={i.url} target="_blank" rel="noreferrer" aria-label="Ver la factura"><ExternalLink className="h-3.5 w-3.5" /></a></Button>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
