import { useEffect, useMemo, useRef, useState } from "react";
import { readContactsFile, SPREADSHEET_ACCEPT } from "@/lib/spreadsheet";
import { AlertTriangle, CheckCircle2, FileUp, ListChecks, Loader2, PencilLine, Users } from "lucide-react";
import { emptyRows, RowsEditor, type Row, type RowCheck } from "@/components/channels/RowsEditor";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { liCall, parseLeadsText, publicIdFromUrl, type ColumnKey } from "@/lib/linkedin";
import { cleanCompanyName, cleanEmail, cleanFirstName } from "../../../supabase/functions/_shared/linkedin";
import { formatPhone, looksMobile, normalizePhone } from "../../../supabase/functions/_shared/whatsapp";

const mobileOf = (raw?: string) => { const p = normalizePhone(raw); return p && looksMobile(p) ? p : null; };

const COL_LABEL: Record<ColumnKey, string> = { url: "Perfil de LinkedIn", first_name: "Nombre", last_name: "Apellido", full_name: "Nombre completo", company_name: "Empresa", title: "Cargo", email: "Correo", phone: "Móvil" };

type LeadList = { id: string; name: string; total: number; with_url: number };

const LI_COLUMNS = [
  { key: "url", label: "Perfil de LinkedIn", placeholder: "linkedin.com/in/laura-martin", required: true, inputMode: "url" as const, className: "w-[30%]" },
  { key: "name", label: "Nombre", placeholder: "Laura Martín" },
  { key: "company", label: "Empresa", placeholder: "Transportes Iberia" },
  { key: "email", label: "Correo", placeholder: "opcional", inputMode: "email" as const },
  { key: "phone", label: "Móvil", placeholder: "opcional", inputMode: "tel" as const },
];
const checkLiRow = (r: Row): RowCheck => {
  if (!Object.values(r).some((v) => (v || "").trim())) return null;
  if (!publicIdFromUrl(r.url)) return { ok: false, reason: (r.url || "").trim() ? "No es un enlace de perfil (linkedin.com/in/…)" : "Falta el enlace del perfil" };
  if ((r.email || "").trim() && !cleanEmail(r.email)) return { ok: false, reason: "El correo no es válido" };
  if ((r.phone || "").trim() && !mobileOf(r.phone)) return { ok: false, reason: "El móvil no es válido (o es un fijo)" };
  return { ok: true, note: `/in/${publicIdFromUrl(r.url)}` };
};
type AddResult = { received: number; added: number; invalid: number; duplicates: number; in_other_campaigns: number };

export function LeadsImportDialog({ open, onOpenChange, campaignId, onAdded }: {
  open: boolean; onOpenChange: (o: boolean) => void; campaignId: string; onAdded: () => void;
}) {
  const [tab, setTab] = useState<"rows" | "list" | "paste">("rows");
  const [rows, setRows] = useState<Row[]>(() => emptyRows(5));
  const rowsValid = useMemo(() => rows.filter((r) => checkLiRow(r)?.ok), [rows]);
  const [lists, setLists] = useState<LeadList[] | null>(null);
  const [listId, setListId] = useState<string | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open || lists) return;
    liCall<{ lists: LeadList[] }>("lead_lists")
      .then((r) => { setLists(r.lists); })
      .catch(() => setLists([]));
  }, [open, lists]);

  const parsedAll = useMemo(() => parseLeadsText(text), [text]);
  const parsed = parsedAll.rows;
  const valid = useMemo(() => new Set(parsed.map((r) => publicIdFromUrl(r.url)).filter(Boolean)).size, [parsed]);
  const invalidLines = useMemo(() => parsed.filter((r) => !publicIdFromUrl(r.url)).length + parsedAll.skipped, [parsed, parsedAll.skipped]);
  const noProfileColumn = parsedAll.withHeader && !parsedAll.columns.url;
  // Así quedarán (nombre de pila y empresa limpios, como en la nota de la invitación).
  const preview = useMemo(() => parsed.filter((r) => publicIdFromUrl(r.url)).slice(0, 5).map((r) => {
    const first = cleanFirstName(r.first_name) || cleanFirstName((r.full_name || "").split(" ")[0]);
    return { id: publicIdFromUrl(r.url)!, first, last: r.last_name || (r.first_name ? "" : (r.full_name || "").split(" ").slice(1).join(" ")), company: cleanCompanyName(r.company_name), title: r.title || "", email: cleanEmail(r.email) || "", phone: mobileOf(r.phone) };
  }), [parsed]);
  const withEmail = useMemo(() => parsed.filter((r) => publicIdFromUrl(r.url) && cleanEmail(r.email)).length, [parsed]);
  const withPhone = useMemo(() => parsed.filter((r) => publicIdFromUrl(r.url) && mobileOf(r.phone)).length, [parsed]);

  const readFile = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 20 * 1024 * 1024) { toast.error("El archivo pasa de 20 MB. Divídelo en varios."); return; }
    try { setText(await readContactsFile(f)); setTab("paste"); }
    catch (e) { toast.error((e as Error).message); }
  };

  const submit = async () => {
    setBusy(true);
    try {
      const payload = tab === "list" ? { campaign_id: campaignId, list_id: listId }
        : tab === "rows" ? { campaign_id: campaignId, rows: rowsValid.map((r) => ({ url: r.url, full_name: (r.name || "").trim() || undefined, company_name: (r.company || "").trim() || undefined, email: (r.email || "").trim() || undefined, phone: (r.phone || "").trim() || undefined })) }
        : { campaign_id: campaignId, rows: parsed };
      const r = await liCall<AddResult>("add_leads", payload);
      const extra = [
        r.duplicates ? `${r.duplicates} ya estaban` : "",
        r.in_other_campaigns ? `${r.in_other_campaigns} ya están en otra campaña` : "",
        r.invalid ? `${r.invalid} sin enlace de perfil válido` : "",
      ].filter(Boolean).join(" · ");
      toast.success(`${r.added.toLocaleString("es-ES")} contactos añadidos`, { description: extra || undefined });
      setText(""); setListId(null); setRows(emptyRows(5));
      onAdded();
      onOpenChange(false);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const canSubmit = tab === "list" ? !!listId : tab === "rows" ? rowsValid.length > 0 : valid > 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] max-w-4xl flex-col">
        <DialogHeader>
          <DialogTitle>Añadir contactos</DialogTitle>
          <DialogDescription>Cada contacto necesita su enlace de perfil (linkedin.com/in/…). Nadie se repite: quien ya está en otra campaña tuya no se añade.</DialogDescription>
        </DialogHeader>
        <Tabs value={tab} onValueChange={(v) => setTab(v as "rows" | "list" | "paste")} className="-mx-1 min-h-0 flex-1 overflow-y-auto px-1">
          <TabsList className="grid w-full grid-cols-3">
            <TabsTrigger value="rows" className="gap-1.5"><PencilLine className="h-3.5 w-3.5" /> Escribir</TabsTrigger>
            <TabsTrigger value="paste" className="gap-1.5"><FileUp className="h-3.5 w-3.5" /> Excel / CSV</TabsTrigger>
            <TabsTrigger value="list" className="gap-1.5"><ListChecks className="h-3.5 w-3.5" /> Lista de leads</TabsTrigger>
          </TabsList>
          <TabsContent value="rows" className="mt-3 space-y-2">
            <RowsEditor columns={LI_COLUMNS} rows={rows} onChange={setRows} check={checkLiRow} />
            <p className="text-xs text-muted-foreground">
              <b className="text-foreground">{rowsValid.length}</b> listo{rowsValid.length === 1 ? "" : "s"} para añadir. El correo y el móvil solo hacen falta si el flujo tiene pasos de correo o WhatsApp.
            </p>
          </TabsContent>
          <TabsContent value="list" className="mt-3">
            {lists === null ? (
              <div className="flex justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
            ) : lists.length === 0 ? (
              <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
                Ninguna de tus listas de leads trae enlace de LinkedIn. Sube un Excel o CSV con una columna <b className="text-foreground">linkedin_url</b> en la otra pestaña.
              </div>
            ) : (
              <div className="max-h-[45dvh] space-y-1.5 overflow-y-auto pr-1">
                {lists.map((l) => (
                  <button key={l.id} type="button" onClick={() => setListId(l.id)}
                    className={`flex w-full items-center gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors ${listId === l.id ? "border-primary bg-primary/5 ring-1 ring-primary" : "hover:bg-muted/50"}`}>
                    <Users className="h-4 w-4 flex-shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate text-sm font-medium">{l.name}</span>
                    <span className="flex-shrink-0 text-xs text-muted-foreground"><b className="text-foreground">{Number(l.with_url).toLocaleString("es-ES")}</b> con LinkedIn de {Number(l.total).toLocaleString("es-ES")}</span>
                  </button>
                ))}
              </div>
            )}
          </TabsContent>
          <TabsContent value="paste" className="mt-3 space-y-2">
            <Textarea value={text} onChange={(e) => setText(e.target.value)} rows={9} spellCheck={false}
              placeholder={"Un enlace por línea:\nhttps://www.linkedin.com/in/laura-martin-123\nhttps://www.linkedin.com/in/pedro-gil\n\n…o sube un Excel o CSV con columnas linkedin_url, first_name, last_name, company_name, title, email, phone"}
              className="max-h-48 font-mono text-xs" />
            <div className="flex flex-wrap items-center gap-2">
              <input ref={fileRef} type="file" accept={SPREADSHEET_ACCEPT} className="hidden" onChange={(e) => { void readFile(e.target.files?.[0]); e.target.value = ""; }} />
              <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => fileRef.current?.click()}><FileUp className="h-3.5 w-3.5" /> Subir Excel o CSV</Button>
              {text.trim() && !noProfileColumn && (
                <span className="text-xs text-muted-foreground">
                  <b className="text-foreground">{valid.toLocaleString("es-ES")}</b> perfiles válidos{invalidLines > 0 ? ` · ${invalidLines} sin enlace de perfil válido` : ""}
                </span>
              )}
            </div>
            {noProfileColumn && (
              <p className="flex items-start gap-2 rounded-lg border border-amber-300/70 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" /> No encuentro la columna con el enlace al perfil de cada persona (linkedin.com/in/…). Llámala <b>linkedin_url</b> o comprueba que el archivo la trae.
              </p>
            )}
            {Object.keys(parsedAll.columns).length > 0 && !noProfileColumn && (
              <div className="flex flex-wrap gap-1.5">
                {(Object.entries(parsedAll.columns) as [ColumnKey, string][]).map(([k, col]) => (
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
                    <tr><th className="px-2.5 py-1.5 font-medium">Nombre</th><th className="px-2.5 py-1.5 font-medium">Empresa</th>{parsedAll.columns.email && <th className="hidden px-2.5 py-1.5 font-medium sm:table-cell">Correo</th>}{parsedAll.columns.phone && <th className="hidden px-2.5 py-1.5 font-medium md:table-cell">Móvil</th>}<th className="hidden px-2.5 py-1.5 font-medium sm:table-cell">Perfil</th></tr>
                  </thead>
                  <tbody>
                    {preview.map((p) => (
                      <tr key={p.id} className="border-t">
                        <td className="px-2.5 py-1.5">{[p.first, p.last].filter(Boolean).join(" ") || <span className="text-muted-foreground">—</span>}{p.title && <span className="block truncate text-[10.5px] text-muted-foreground">{p.title}</span>}</td>
                        <td className="px-2.5 py-1.5">{p.company || <span className="text-muted-foreground">—</span>}</td>
                        {parsedAll.columns.email && <td className="hidden max-w-[170px] truncate px-2.5 py-1.5 sm:table-cell">{p.email || <span className="text-muted-foreground">—</span>}</td>}
                        {parsedAll.columns.phone && <td className="hidden whitespace-nowrap px-2.5 py-1.5 md:table-cell">{p.phone ? formatPhone(p.phone) : <span className="text-muted-foreground">—</span>}</td>}
                        <td className="hidden max-w-[180px] truncate px-2.5 py-1.5 text-muted-foreground sm:table-cell">/in/{p.id}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {(valid > preview.length || parsedAll.columns.email || parsedAll.columns.phone) && (
                  <p className="border-t bg-muted/30 px-2.5 py-1 text-[11px] text-muted-foreground">
                    {valid > preview.length ? `…y ${(valid - preview.length).toLocaleString("es-ES")} más` : ""}
                    {parsedAll.columns.email ? `${valid > preview.length ? " · " : ""}${withEmail.toLocaleString("es-ES")} con correo` : ""}
                    {parsedAll.columns.phone ? `${valid > preview.length || parsedAll.columns.email ? " · " : ""}${withPhone.toLocaleString("es-ES")} con móvil` : ""}
                  </p>
                )}
              </div>
            )}
          </TabsContent>
        </Tabs>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button onClick={submit} disabled={!canSubmit || busy} className="gap-1.5">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            {tab === "paste" && valid > 0 ? `Añadir ${valid.toLocaleString("es-ES")} contactos` : tab === "rows" && rowsValid.length > 0 ? `Añadir ${rowsValid.length} contacto${rowsValid.length === 1 ? "" : "s"}` : "Añadir contactos"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
