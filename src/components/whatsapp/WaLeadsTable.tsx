import { useCallback, useEffect, useState } from "react";
import { AlertCircle, ChevronLeft, ChevronRight, Loader2, Mail, MoreHorizontal, Plus, Search, Send, SkipForward, Trash2, UserRound } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { es } from "date-fns/locale";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { LiStep } from "@/lib/linkedin";
import { formatPhone, waCall, WA_LEAD_STATUS, WA_STEP_META, type WaLead, type WaLeadStatus } from "@/lib/whatsapp";

const SENDABLE: string[] = ["pending", "active"];
import { WhatsAppGlyph } from "./WhatsAppLogo";

const PAGE = 50;
const FILTERS: { key: string; label: string; statuses: WaLeadStatus[] | null }[] = [
  { key: "all", label: "Todos", statuses: null },
  { key: "queue", label: "En cola", statuses: ["pending", "active"] },
  { key: "replied", label: "Respondieron", statuses: ["replied"] },
  { key: "done", label: "Terminados", statuses: ["finished"] },
  { key: "nowa", label: "Sin WhatsApp", statuses: ["no_whatsapp"] },
  { key: "errors", label: "Errores", statuses: ["failed", "skipped"] },
];

const rel = (iso: string | null) => (iso ? formatDistanceToNow(new Date(iso), { addSuffix: true, locale: es }) : "");

function nextLine(l: WaLead, steps: LiStep[], live: boolean): string {
  if (l.status === "replied") return `Respondió ${rel(l.replied_at)}`;
  if (l.status === "finished") return "Ha recibido toda la secuencia";
  if (l.status === "no_whatsapp") return "Ese número no tiene WhatsApp";
  if (l.status === "failed" || l.status === "skipped") return l.last_error || "No se pudo seguir";
  const s = steps[l.current_step];
  if (!s) return "Ha recibido toda la secuencia";
  const when = Date.parse(l.next_action_at) <= Date.now() ? (live ? "en cuanto le toque" : "cuando lances la campaña") : rel(l.next_action_at);
  return `Paso ${l.current_step + 1} de ${steps.length}: ${(WA_STEP_META[s.kind]?.label || s.kind).toLowerCase()} · ${when}`;
}

export function WaLeadsTable({ campaignId, steps, live, onAdd, refreshKey, onChanged }: {
  campaignId: string; steps: LiStep[]; live: boolean; onAdd: () => void; refreshKey: number; onChanged?: () => void;
}) {
  const [filter, setFilter] = useState("all");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<WaLead[] | null>(null);
  const [count, setCount] = useState(0);

  const load = useCallback(async () => {
    let query = (supabase as any).from("whatsapp_leads").select("*", { count: "exact" }).eq("campaign_id", campaignId);
    const f = FILTERS.find((x) => x.key === filter)!;
    if (f.statuses) query = query.in("status", f.statuses);
    const term = q.trim().replace(/[,%()]/g, " ");
    const digits = term.replace(/[^0-9]/g, "");
    if (term) query = query.or(`first_name.ilike.%${term}%,last_name.ilike.%${term}%,company_name.ilike.%${term}%,email.ilike.%${term}%${digits.length >= 3 ? `,phone.ilike.%${digits}%` : ""}`);
    const { data, count: c } = await query.order("created_at", { ascending: true }).range(page * PAGE, page * PAGE + PAGE - 1);
    setRows((data || []) as WaLead[]);
    setCount(c || 0);
  }, [campaignId, filter, q, page]);

  useEffect(() => { const t = setTimeout(() => void load(), q ? 250 : 0); return () => clearTimeout(t); }, [load, q, refreshKey]);
  useEffect(() => { setPage(0); }, [filter, q]);

  const [sendingId, setSendingId] = useState<string | null>(null);
  const sendNow = async (id: string) => {
    setSendingId(id);
    try {
      const r = await waCall<{ ok: boolean; message: string }>("send_now", { lead_id: id });
      if (r.ok) toast.success(r.message); else toast.warning(r.message);
      void load();
      onChanged?.();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSendingId(null);
    }
  };
  const skip = async (l: WaLead) => {
    const { error } = await (supabase as any).from("whatsapp_leads").update({ status: "skipped" }).eq("id", l.id);
    if (error) toast.error(error.message); else { toast.success("Contacto saltado: no recibirá nada más"); void load(); }
  };
  const remove = async (l: WaLead) => {
    const { error } = await (supabase as any).from("whatsapp_leads").delete().eq("id", l.id);
    if (error) toast.error(error.message); else { toast.success("Contacto quitado de la campaña"); void load(); }
  };

  const pages = Math.max(1, Math.ceil(count / PAGE));

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap gap-1">
          {FILTERS.map((f) => (
            <button key={f.key} type="button" onClick={() => setFilter(f.key)}
              className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${filter === f.key ? "bg-foreground text-background" : "bg-muted text-muted-foreground hover:text-foreground"}`}>
              {f.label}
            </button>
          ))}
        </div>
        <div className="relative ml-auto w-full sm:w-60">
          <Search className="absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar nombre, empresa o número" className="h-8 pl-8 text-xs" />
        </div>
        <Button size="sm" className="h-8 gap-1.5 text-xs" onClick={onAdd}><Plus className="h-3.5 w-3.5" /> Añadir contactos</Button>
      </div>

      <div className="overflow-hidden rounded-xl border bg-card">
        {rows === null ? (
          <div className="flex justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
            <UserRound className="h-8 w-8 text-muted-foreground/50" />
            <p className="text-sm font-medium">{count === 0 && filter === "all" && !q ? "Aún no hay contactos" : "Nada con este filtro"}</p>
            {filter === "all" && !q && <Button size="sm" variant="outline" className="mt-1 gap-1.5" onClick={onAdd}><Plus className="h-3.5 w-3.5" /> Añadir contactos</Button>}
          </div>
        ) : (
          <ul className="divide-y">
            {rows.map((l) => {
              const st = WA_LEAD_STATUS[l.status];
              const name = [l.first_name, l.last_name].filter(Boolean).join(" ") || formatPhone(l.phone);
              const initials = (l.first_name || l.last_name) ? name.split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase() : "#";
              const line = nextLine(l, steps, live);
              return (
                <li key={l.id} className="flex items-center gap-3 px-3 py-2.5 sm:px-4">
                  <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full bg-[#25D366]/12 text-xs font-semibold text-[#128C4A] dark:text-green-300">{initials}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{name}</p>
                    <p className="truncate text-xs text-muted-foreground">{[l.title, l.company_name].filter(Boolean).join(" · ") || "—"}</p>
                    <p className="flex min-w-0 items-center gap-2.5 text-[11px] text-muted-foreground/90">
                      <a href={`https://wa.me/${l.phone}`} target="_blank" rel="noopener noreferrer" className="flex flex-shrink-0 items-center gap-1 hover:text-[#128C4A] hover:underline"><WhatsAppGlyph className="h-3 w-3 text-[#1DA851]" />{formatPhone(l.phone)}</a>
                      {l.email && <span className="flex min-w-0 items-center gap-1"><Mail className="h-3 w-3 flex-shrink-0 text-amber-600" /><span className="truncate">{l.email}</span></span>}
                    </p>
                  </div>
                  <p className="hidden min-w-0 max-w-[40%] flex-shrink truncate text-xs text-muted-foreground md:block" title={line}>
                    {l.last_error && (l.status === "failed" || l.status === "skipped") ? <span className="text-destructive">{line}</span> : line}
                  </p>
                  {l.last_error && !["failed", "skipped", "no_whatsapp"].includes(l.status) && (
                    <Tooltip><TooltipTrigger asChild><AlertCircle className="h-3.5 w-3.5 flex-shrink-0 text-amber-500" /></TooltipTrigger><TooltipContent className="max-w-xs text-xs">Último intento: {l.last_error}</TooltipContent></Tooltip>
                  )}
                  {SENDABLE.includes(l.status) && (
                    <Button variant="outline" size="sm" className="h-7 flex-shrink-0 gap-1 px-2.5 text-xs" disabled={sendingId === l.id} onClick={() => void sendNow(l.id)}
                      title="Hacer ya su siguiente paso (sin esperar al horario ni a su turno)">
                      {sendingId === l.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Send className="h-3 w-3" />}<span className="hidden sm:inline">Enviar</span>
                    </Button>
                  )}
                  <span className={`inline-flex flex-shrink-0 items-center rounded-md px-2 py-0.5 text-[11px] font-semibold ${st.cls}`}>{st.label}</span>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild><Button variant="ghost" size="icon" className="h-7 w-7 flex-shrink-0" aria-label="Opciones del contacto"><MoreHorizontal className="h-4 w-4" /></Button></DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      {["pending", "active"].includes(l.status) && (
                        <DropdownMenuItem onClick={() => void skip(l)}><SkipForward className="mr-2 h-4 w-4" />Saltar (no enviar nada más)</DropdownMenuItem>
                      )}
                      <DropdownMenuItem onClick={() => void remove(l)} className="text-destructive focus:text-destructive"><Trash2 className="mr-2 h-4 w-4" />Quitar de la campaña</DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {count > PAGE && (
        <div className="flex items-center justify-end gap-2 text-xs text-muted-foreground">
          <span>{(page * PAGE + 1).toLocaleString("es-ES")}–{Math.min(count, page * PAGE + PAGE).toLocaleString("es-ES")} de {count.toLocaleString("es-ES")}</span>
          <Button variant="outline" size="icon" className="h-7 w-7" disabled={page === 0} onClick={() => setPage((p) => p - 1)} aria-label="Página anterior"><ChevronLeft className="h-3.5 w-3.5" /></Button>
          <Button variant="outline" size="icon" className="h-7 w-7" disabled={page >= pages - 1} onClick={() => setPage((p) => p + 1)} aria-label="Página siguiente"><ChevronRight className="h-3.5 w-3.5" /></Button>
        </div>
      )}
    </div>
  );
}
