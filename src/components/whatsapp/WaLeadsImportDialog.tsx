import { useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle, CheckCircle2, FileUp, ListChecks, Loader2, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatPhone, looksMobile, normalizePhone, parseWaLeadsText, waCall, type WaColumnKey } from "@/lib/whatsapp";
import { cleanCompanyName, cleanEmail, cleanFirstName } from "../../../supabase/functions/_shared/linkedin";

const COL_LABEL: Record<WaColumnKey, string> = { phone: "Móvil", first_name: "Nombre", last_name: "Apellido", full_name: "Nombre completo", company_name: "Empresa", title: "Cargo", email: "Correo" };

type LeadList = { id: string; name: string; total: number; with_phone: number };
type AddResult = { received: number; added: number; invalid: number; landline: number; duplicates: number; in_other_campaigns: number };

export function WaLeadsImportDialog({ open, onOpenChange, campaignId, onAdded }: {
  open: boolean; onOpenChange: (o: boolean) => void; campaignId: string; onAdded: () => void;
}) {
  const [tab, setTab] = useState<"list" | "paste">("list");
  const [lists, setLists] = useState<LeadList[] | null>(null);
  const [listId, setListId] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open || lists) return;
    waCall<{ lists: LeadList[] }>("lead_lists")
      .then((r) => { setLists(r.lists); if (!r.lists.length) setTab("paste"); })
      .catch(() => { setLists([]); setTab("paste"); });
  }, [open, lists]);

  const parsedAll = useMemo(() => parseWaLeadsText(text), [text]);
  const counts = useMemo(() => {
    const ok = new Set<string>(); let landline = 0, invalid = parsedAll.skipped;
    for (const r of parsedAll.rows) {
      const p = normalizePhone(r.phone);
      if (!p) invalid++; else if (!looksMobile(p)) landline++; else ok.add(p);
    }
    return { valid: ok.size, landline, invalid };
  }, [parsedAll]);
  const noPhoneColumn = parsedAll.withHeader && !parsedAll.columns.phone;
  const preview = useMemo(() => parsedAll.rows.map((r) => ({ r, p: normalizePhone(r.phone) })).filter(({ p }) => p && looksMobile(p)).slice(0, 5).map(({ r, p }) => {
    const first = cleanFirstName(r.first_name) || cleanFirstName((r.full_name || "").split(" ")[0]);
    return { phone: p!, first, last: r.last_name || (r.first_name ? "" : (r.full_name || "").split(" ").slice(1).join(" ")), company: cleanCompanyName(r.company_name), title: r.title || "", email: cleanEmail(r.email) || "" };
  }), [parsedAll]);

  const readFile = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 20 * 1024 * 1024) { toast.error("El archivo pasa de 20 MB. Divídelo en varios."); return; }
    setText(await f.text());
    setTab("paste");
  };

  const submit = async () => {
    setBusy(true);
    try {
      const r = await waCall<AddResult>("add_leads", tab === "list" ? { campaign_id: campaignId, list_id: listId } : { campaign_id: campaignId, rows: parsedAll.rows });
      const extra = [
        r.duplicates ? `${r.duplicates} ya estaban` : "",
        r.in_other_campaigns ? `${r.in_other_campaigns} ya están en otra campaña de WhatsApp` : "",
        r.landline ? `${r.landline} fijos (sin WhatsApp)` : "",
        r.invalid ? `${r.invalid} sin móvil válido` : "",
      ].filter(Boolean).join(" · ");
      toast.success(`${r.added.toLocaleString("es-ES")} contactos añadidos`, { description: extra || undefined });
      setText(""); setListId(null);
      onAdded();
      onOpenChange(false);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const canSubmit = tab === "list" ? !!listId : counts.valid > 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] max-w-2xl flex-col">
        <DialogHeader>
          <DialogTitle>Añadir contactos</DialogTitle>
          <DialogDescription>Cada contacto necesita su móvil (sin prefijo se entiende +34). Nadie se repite: quien ya está en otra campaña de WhatsApp tuya no se añade.</DialogDescription>
        </DialogHeader>
        <Tabs value={tab} onValueChange={(v) => setTab(v as "list" | "paste")} className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="list" className="gap-1.5"><ListChecks className="h-3.5 w-3.5" /> De una lista de leads</TabsTrigger>
            <TabsTrigger value="paste" className="gap-1.5"><FileUp className="h-3.5 w-3.5" /> Pegar o subir CSV</TabsTrigger>
          </TabsList>
          <TabsContent value="list" className="mt-3">
            {lists === null ? (
              <div className="flex justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
            ) : lists.length === 0 ? (
              <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
                Ninguna de tus listas de leads trae móvil. Sube un CSV con una columna <b className="text-foreground">phone</b> o <b className="text-foreground">mobile</b> en la otra pestaña.
              </div>
            ) : (
              <div className="max-h-[45dvh] space-y-1.5 overflow-y-auto pr-1">
                {lists.map((l) => (
                  <button key={l.id} type="button" onClick={() => setListId(l.id)}
                    className={`flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors ${listId === l.id ? "border-primary bg-primary/5 ring-1 ring-primary" : "hover:bg-muted/50"}`}>
                    <Users className="h-4 w-4 flex-shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">{l.name}</span>
                    <span className="flex-shrink-0 text-xs text-muted-foreground"><b className="text-foreground">{Number(l.with_phone).toLocaleString("es-ES")}</b> con móvil de {Number(l.total).toLocaleString("es-ES")}</span>
                  </button>
                ))}
              </div>
            )}
          </TabsContent>
          <TabsContent value="paste" className="mt-3 space-y-2">
            <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={9} spellCheck={false}
              placeholder={"Un número por línea (y, si quieres, el nombre al lado):\n+34 600 11 22 33, Laura Martín\n611223344\n\n…o un CSV con columnas phone, first_name, last_name, company_name, title, email"}
              className="max-h-48 font-mono text-xs" />
            <div className="flex flex-wrap items-center gap-2">
              <input ref={fileRef} type="file" accept=".csv,text/csv,text/plain" className="hidden" onChange={(e) => { void readFile(e.target.files?.[0]); e.target.value = ""; }} />
              <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => fileRef.current?.click()}><FileUp className="h-3.5 w-3.5" /> Subir CSV</Button>
              {text.trim() && !noPhoneColumn && (
                <span className="text-xs text-muted-foreground">
                  <b className="text-foreground">{counts.valid.toLocaleString("es-ES")}</b> móviles válidos
                  {counts.landline > 0 ? ` · ${counts.landline} fijos (no se añaden)` : ""}{counts.invalid > 0 ? ` · ${counts.invalid} sin móvil` : ""}
                </span>
              )}
            </div>
            {noPhoneColumn && (
              <p className="flex items-start gap-2 rounded-lg border border-amber-300/70 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" /> No encuentro la columna del móvil. Llámala <b>phone</b> o <b>mobile</b> o comprueba que el CSV trae números.
              </p>
            )}
            {Object.keys(parsedAll.columns).length > 0 && !noPhoneColumn && (
              <div className="flex flex-wrap gap-1.5">
                {(Object.entries(parsedAll.columns) as [WaColumnKey, string][]).map(([k, col]) => (
                  <span key={k} className="inline-flex items-center gap-1 rounded-full border bg-muted/40 px-2.5 py-0.5 text-[11px] text-muted-foreground">
                    <CheckCircle2 className="h-3 w-3 text-emerald-600" /> {COL_LABEL[k]}: <b className="font-medium text-foreground">{col}</b>
                  </span>
                ))}
              </div>
            )}
            {preview.length > 0 && (
              <div className="overflow-hidden rounded-lg border">
                <table className="w-full text-xs">
                  <thead className="bg-muted/50 text-left text-[11px] text-muted-foreground">
                    <tr><th className="px-2.5 py-1.5 font-medium">Nombre</th><th className="px-2.5 py-1.5 font-medium">Móvil</th><th className="hidden px-2.5 py-1.5 font-medium sm:table-cell">Empresa</th>{parsedAll.columns.email && <th className="hidden px-2.5 py-1.5 font-medium md:table-cell">Correo</th>}</tr>
                  </thead>
                  <tbody>
                    {preview.map((p) => (
                      <tr key={p.phone} className="border-t">
                        <td className="px-2.5 py-1.5">{[p.first, p.last].filter(Boolean).join(" ") || <span className="text-muted-foreground">—</span>}{p.title && <span className="block truncate text-[10.5px] text-muted-foreground">{p.title}</span>}</td>
                        <td className="whitespace-nowrap px-2.5 py-1.5 tabular-nums">{formatPhone(p.phone)}</td>
                        <td className="hidden px-2.5 py-1.5 sm:table-cell">{p.company || <span className="text-muted-foreground">—</span>}</td>
                        {parsedAll.columns.email && <td className="hidden max-w-[170px] truncate px-2.5 py-1.5 md:table-cell">{p.email || <span className="text-muted-foreground">—</span>}</td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
                {counts.valid > preview.length && <p className="border-t bg-muted/30 px-2.5 py-1 text-[11px] text-muted-foreground">…y {(counts.valid - preview.length).toLocaleString("es-ES")} más</p>}
              </div>
            )}
          </TabsContent>
        </Tabs>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button onClick={submit} disabled={!canSubmit || busy} className="gap-1.5">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            {tab === "paste" && counts.valid > 0 ? `Añadir ${counts.valid.toLocaleString("es-ES")} contactos` : "Añadir contactos"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
