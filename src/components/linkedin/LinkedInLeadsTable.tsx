import { useCallback, useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { es } from "date-fns/locale";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { liCall, STEP_META, type LeadStatus, type LiLead, type LiStep } from "@/lib/linkedin";
import { formatPhone } from "../../../supabase/functions/_shared/whatsapp";
import { Avatar, Chip, Ico, IC, nf, type ChipTone } from "./design";
import { stepLabel } from "./workflow-graph";

const SENDABLE: string[] = ["pending", "active", "connected"];
const PAGE = 50;
const FILTERS: { key: string; label: string; statuses: LeadStatus[] | null }[] = [
  { key: "all", label: "Todos", statuses: null },
  { key: "queue", label: "En cola", statuses: ["pending", "active"] },
  { key: "invited", label: "Invitados", statuses: ["invited"] },
  { key: "connected", label: "Aceptadas", statuses: ["connected"] },
  { key: "replied", label: "Respondieron", statuses: ["replied"] },
  { key: "done", label: "Terminados", statuses: ["finished", "not_accepted"] },
  { key: "errors", label: "Errores", statuses: ["failed", "skipped"] },
];

const rel = (iso: string | null) => (iso ? formatDistanceToNow(new Date(iso), { addSuffix: true, locale: es }) : "");

function nextLine(l: LiLead, steps: LiStep[], live: boolean): string {
  if (l.status === "replied") return `Respondió ${rel(l.replied_at)}`;
  if (l.status === "finished") return "Ha recibido toda la secuencia";
  if (l.status === "not_accepted") return "No aceptó la invitación (retirada)";
  if (l.withdrawn_at && (l.status === "active" || l.status === "pending")) {
    const s0 = steps[l.current_step];
    if (s0) return `No aceptó · sigue por ${STEP_META[s0.kind].label.toLowerCase()} ${Date.parse(l.next_action_at) <= Date.now() ? (live ? "en cuanto le toque" : "cuando lances la campaña") : rel(l.next_action_at)}`;
  }
  if (l.status === "failed" || l.status === "skipped") return l.last_error || "No se pudo seguir";
  if (l.status === "invited") return `Invitado ${rel(l.invited_at)} · esperando que acepte`;
  const s = steps[l.current_step];
  if (!s) return "Ha recibido toda la secuencia";
  const when = Date.parse(l.next_action_at) <= Date.now() ? (live ? "en cuanto le toque" : "cuando lances la campaña") : rel(l.next_action_at);
  return `Paso ${l.current_step + 1} de ${steps.length}: ${STEP_META[s.kind].label.toLowerCase()} · ${when}`;
}

/** El chip del diseño para cada lead: lo último que ha pasado con él. */
export function leadChip(l: Pick<LiLead, "status" | "current_step">, steps: LiStep[]): { t: string; tone: ChipTone } {
  switch (l.status) {
    case "replied": return { t: "Respondió", tone: "magenta" };
    case "invited": return { t: "Invitación enviada", tone: "blue" };
    case "finished": return { t: "Secuencia hecha", tone: "gray" };
    case "not_accepted": return { t: "No aceptó", tone: "amber" };
    case "failed": return { t: "Error", tone: "red" };
    case "skipped": return { t: "Saltado", tone: "gray" };
  }
  const prev = l.current_step > 0 ? steps[l.current_step - 1] : undefined;
  if (l.status === "connected") return prev && prev.kind === "message" ? { t: `${stepLabel(steps, l.current_step - 1)} enviado`, tone: "violet" } : { t: "Aceptada", tone: "green" };
  if (!prev) return { t: "En cola", tone: "gray" };
  if (prev.kind === "visit") return { t: "Perfil visitado", tone: "gray" };
  if (prev.kind === "follow") return { t: "Perfil seguido", tone: "gray" };
  if (prev.kind === "message") return { t: `${stepLabel(steps, l.current_step - 1)} enviado`, tone: "violet" };
  if (prev.kind === "email") return { t: `${stepLabel(steps, l.current_step - 1)} enviado`, tone: "li" };
  if (prev.kind === "invite") return { t: "Invitación enviada", tone: "blue" };
  return { t: "En curso", tone: "gray" };
}

export function LinkedInLeadsTable({ campaignId, steps, live, onAdd, refreshKey, onChanged }: {
  campaignId: string; steps: LiStep[]; live: boolean; onAdd: () => void; refreshKey: number; onChanged?: () => void;
}) {
  const [filter, setFilter] = useState("all");
  const [q, setQ] = useState("");
  const [page, setPage] = useState(0);
  const [rows, setRows] = useState<LiLead[] | null>(null);
  const [count, setCount] = useState(0);
  const [total, setTotal] = useState<number | null>(null);

  const load = useCallback(async () => {
    let query = (supabase as any).from("linkedin_leads").select("*", { count: "exact" }).eq("campaign_id", campaignId);
    const f = FILTERS.find((x) => x.key === filter)!;
    if (f.statuses) query = query.in("status", f.statuses);
    const term = q.trim().replace(/[,%()]/g, " ");
    if (term) query = query.or(`first_name.ilike.%${term}%,last_name.ilike.%${term}%,company_name.ilike.%${term}%,public_identifier.ilike.%${term}%,email.ilike.%${term}%,phone.ilike.%${term.replace(/[^0-9]/g, "") || term}%`);
    const { data, count: c } = await query.order("created_at", { ascending: true }).range(page * PAGE, page * PAGE + PAGE - 1);
    setRows((data || []) as LiLead[]);
    setCount(c || 0);
    if (filter === "all" && !term) setTotal(c || 0);
  }, [campaignId, filter, q, page]);

  useEffect(() => { const t = setTimeout(() => void load(), q ? 250 : 0); return () => clearTimeout(t); }, [load, q, refreshKey]);
  useEffect(() => { setPage(0); }, [filter, q]);

  const [sendingId, setSendingId] = useState<string | null>(null);
  const sendNow = async (id: string) => {
    setSendingId(id);
    try {
      const r = await liCall<{ ok: boolean; message: string }>("send_now", { lead_id: id });
      if (r.ok) toast.success(r.message); else toast.warning(r.message);
      void load();
      onChanged?.();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setSendingId(null);
    }
  };
  const skip = async (l: LiLead) => {
    const { error } = await (supabase as any).from("linkedin_leads").update({ status: "skipped" }).eq("id", l.id);
    if (error) toast.error(error.message); else { toast.success("Lead saltado: no recibirá nada más"); void load(); }
  };
  const remove = async (l: LiLead) => {
    const { error } = await (supabase as any).from("linkedin_leads").delete().eq("id", l.id);
    if (error) toast.error(error.message); else { toast.success("Lead quitado de la campaña"); void load(); onChanged?.(); }
  };

  const pages = Math.max(1, Math.ceil(count / PAGE));

  return (
    <div style={{ background: "var(--dk-b-ffffff)", border: "1px solid var(--dk-l-e6e6ef)", borderRadius: 20, overflow: "hidden" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "16px 18px", borderBottom: "1px solid var(--dk-l-ececf2)", flexWrap: "wrap" }}>
        <b style={{ fontSize: 18 }}>Leads</b>
        <span style={{ marginLeft: "auto", fontSize: 13.5, color: "var(--dk-f-71717a)" }}>{total === null ? "" : `${nf(total)} en la campaña`}</span>
        <button type="button" className="lkd-add" style={{ padding: "6px 10px", fontSize: 13 }} onClick={onAdd}><Ico d={IC.plus} size={14} />Añadir leads</button>
      </div>
      {(total || 0) > 0 && (
        <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 18px", borderBottom: "1px solid var(--dk-l-f3f3f7)", flexWrap: "wrap", background: "var(--dk-b-fbfbfd)" }}>
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
            {FILTERS.map((f) => (
              <button key={f.key} type="button" aria-pressed={filter === f.key} className={`lkd-cat${filter === f.key ? " on" : ""}`} style={{ padding: "5px 11px", fontSize: 12.5 }} onClick={() => setFilter(f.key)}>{f.label}</button>
            ))}
          </div>
          <label style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 6, background: "var(--dk-b-ffffff)", border: "1px solid var(--dk-l-e4e4ef)", borderRadius: 10, padding: "6px 10px", color: "var(--dk-f-71717a)", minWidth: 180 }}>
            <Ico d={IC.search} size={14} />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar nombre o empresa" aria-label="Buscar leads" style={{ border: 0, outline: "none", font: "inherit", fontSize: 13, flex: 1, minWidth: 0, background: "transparent" }} />
          </label>
        </div>
      )}

      {rows === null ? (
        <div style={{ display: "flex", justifyContent: "center", padding: 40 }}><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>
      ) : rows.length === 0 ? (
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 8, padding: "34px 20px", textAlign: "center" }}>
          <span style={{ width: 44, height: 44, borderRadius: 14, background: "var(--dk-b-eef0ff)", color: "var(--dk-f-1d33fd)", display: "flex", alignItems: "center", justifyContent: "center" }}><Ico d={IC.users} size={22} /></span>
          <b style={{ fontSize: 15 }}>{count === 0 && filter === "all" && !q ? "Aún no hay leads" : "Nada con este filtro"}</b>
          {filter === "all" && !q && <button type="button" className="lkd-add" onClick={onAdd}><Ico d={IC.plus} size={15} />Añadir leads</button>}
        </div>
      ) : (
        <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
          {rows.map((l) => {
            const name = [l.first_name, l.last_name].filter(Boolean).join(" ") || l.public_identifier;
            const chip = leadChip(l, steps);
            const line = nextLine(l, steps, live);
            const extra = [l.email, l.phone ? formatPhone(l.phone) : ""].filter(Boolean).join(" · ");
            return (
              <li key={l.id} style={{ display: "flex", alignItems: "center", gap: 12, padding: "11px 18px", borderBottom: "1px solid var(--dk-l-f3f3f7)" }}>
                <Avatar name={name} src={l.picture_url} size={34} />
                <span style={{ flex: 1, minWidth: 0 }}>
                  <a href={l.linkedin_url} target="_blank" rel="noopener noreferrer" style={{ display: "block", fontSize: 14.5, fontWeight: 700, color: "var(--dk-f-18181b)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{name}</a>
                  <span style={{ display: "block", fontSize: 12.5, color: "var(--dk-f-71717a)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }} title={extra || undefined}>{[l.title, l.company_name].filter(Boolean).join(" · ") || extra || "—"}</span>
                  <span style={{ display: "block", fontSize: 12, color: l.last_error && (l.status === "failed" || l.status === "skipped") ? "var(--dk-f-dc2626)" : "var(--dk-f-a1a1aa)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }} title={line}>{line}</span>
                </span>
                {l.last_error && !["failed", "skipped"].includes(l.status) && (
                  <span title={`Último intento: ${l.last_error}`} style={{ color: "var(--dk-f-d97706)", display: "flex" }}><Ico d={IC.alert} size={15} /></span>
                )}
                {SENDABLE.includes(l.status) && (
                  <button type="button" className="lkd-add" style={{ padding: "5px 9px", fontSize: 12.5 }} disabled={sendingId === l.id} onClick={() => void sendNow(l.id)}
                    title="Hacer ya su siguiente paso (sin esperar al horario ni a su turno)">
                    {sendingId === l.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Ico d={IC.next} size={13} sw={2.4} />}Enviar ya
                  </button>
                )}
                <Chip tone={chip.tone}>{chip.t}</Chip>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button type="button" aria-label="Opciones del lead" style={{ border: 0, background: "transparent", color: "var(--dk-f-a1a1aa)", display: "flex", padding: 4, borderRadius: 8 }}><Ico d={IC.dots} size={18} sw={3} /></button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    {!["replied", "finished", "not_accepted", "failed", "skipped"].includes(l.status) && (
                      <DropdownMenuItem onClick={() => void skip(l)}>Saltar (no enviar nada más)</DropdownMenuItem>
                    )}
                    <DropdownMenuItem onClick={() => void remove(l)} className="text-destructive focus:text-destructive">Quitar de la campaña</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </li>
            );
          })}
        </ul>
      )}

      {count > PAGE && (
        <div style={{ display: "flex", alignItems: "center", justifyContent: "flex-end", gap: 8, padding: "10px 18px", fontSize: 12.5, color: "var(--dk-f-71717a)" }}>
          <span>{nf(page * PAGE + 1)}–{nf(Math.min(count, page * PAGE + PAGE))} de {nf(count)}</span>
          <button type="button" className="lkd-add" style={{ padding: "5px 8px" }} disabled={page === 0} onClick={() => setPage((p) => p - 1)} aria-label="Página anterior"><Ico d={IC.back} size={14} /></button>
          <button type="button" className="lkd-add" style={{ padding: "5px 8px" }} disabled={page >= pages - 1} onClick={() => setPage((p) => p + 1)} aria-label="Página siguiente"><Ico d={IC.next} size={14} /></button>
        </div>
      )}
    </div>
  );
}
