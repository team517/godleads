import { useEffect, useMemo, useRef, useState } from "react";
import { FileUp, ListChecks, Loader2, Users } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { liCall, parseLeadsText, publicIdFromUrl } from "@/lib/linkedin";

type LeadList = { id: string; name: string; total: number; with_url: number };
type AddResult = { received: number; added: number; invalid: number; duplicates: number; in_other_campaigns: number };

export function LeadsImportDialog({ open, onOpenChange, campaignId, onAdded }: {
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
    liCall<{ lists: LeadList[] }>("lead_lists")
      .then((r) => { setLists(r.lists); if (!r.lists.length) setTab("paste"); })
      .catch(() => setLists([]));
  }, [open, lists]);

  const parsed = useMemo(() => parseLeadsText(text), [text]);
  const valid = useMemo(() => new Set(parsed.map((r) => publicIdFromUrl(r.url)).filter(Boolean)).size, [parsed]);
  const invalidLines = useMemo(() => parsed.filter((r) => !publicIdFromUrl(r.url)).length, [parsed]);

  const readFile = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 5 * 1024 * 1024) { toast.error("El archivo pasa de 5 MB."); return; }
    setText(await f.text());
    setTab("paste");
  };

  const submit = async () => {
    setBusy(true);
    try {
      const r = await liCall<AddResult>("add_leads", tab === "list" ? { campaign_id: campaignId, list_id: listId } : { campaign_id: campaignId, rows: parsed });
      const extra = [
        r.duplicates ? `${r.duplicates} ya estaban` : "",
        r.in_other_campaigns ? `${r.in_other_campaigns} ya están en otra campaña` : "",
        r.invalid ? `${r.invalid} sin enlace de perfil válido` : "",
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

  const canSubmit = tab === "list" ? !!listId : valid > 0;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] max-w-2xl flex-col">
        <DialogHeader>
          <DialogTitle>Añadir contactos</DialogTitle>
          <DialogDescription>Cada contacto necesita su enlace de perfil (linkedin.com/in/…). Nadie se repite: quien ya está en otra campaña tuya no se añade.</DialogDescription>
        </DialogHeader>
        <Tabs value={tab} onValueChange={(v) => setTab(v as "list" | "paste")} className="min-h-0 flex-1">
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="list" className="gap-1.5"><ListChecks className="h-3.5 w-3.5" /> De una lista de leads</TabsTrigger>
            <TabsTrigger value="paste" className="gap-1.5"><FileUp className="h-3.5 w-3.5" /> Pegar o subir CSV</TabsTrigger>
          </TabsList>
          <TabsContent value="list" className="mt-3">
            {lists === null ? (
              <div className="flex justify-center py-10"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
            ) : lists.length === 0 ? (
              <div className="rounded-lg border border-dashed p-6 text-center text-sm text-muted-foreground">
                Ninguna de tus listas de leads trae enlace de LinkedIn. Sube un CSV con una columna <b className="text-foreground">linkedin_url</b> en la otra pestaña.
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
              placeholder={"Un enlace por línea:\nhttps://www.linkedin.com/in/laura-martin-123\nhttps://www.linkedin.com/in/pedro-gil\n\n…o un CSV con columnas linkedin_url, first_name, last_name, company_name, title"}
              className="font-mono text-xs" />
            <div className="flex flex-wrap items-center gap-2">
              <input ref={fileRef} type="file" accept=".csv,text/csv,text/plain" className="hidden" onChange={(e) => { void readFile(e.target.files?.[0]); e.target.value = ""; }} />
              <Button type="button" variant="outline" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => fileRef.current?.click()}><FileUp className="h-3.5 w-3.5" /> Subir CSV</Button>
              {text.trim() && (
                <span className="text-xs text-muted-foreground">
                  <b className="text-foreground">{valid.toLocaleString("es-ES")}</b> perfiles válidos{invalidLines > 0 ? ` · ${invalidLines} líneas sin perfil` : ""}
                </span>
              )}
            </div>
          </TabsContent>
        </Tabs>
        <DialogFooter>
          <Button variant="ghost" onClick={() => onOpenChange(false)}>Cancelar</Button>
          <Button onClick={submit} disabled={!canSubmit || busy} className="gap-1.5">
            {busy && <Loader2 className="h-4 w-4 animate-spin" />}
            {tab === "paste" && valid > 0 ? `Añadir ${valid.toLocaleString("es-ES")} contactos` : "Añadir contactos"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
