import { useEffect, useMemo, useState } from "react";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import {
  AlertTriangle,
  Building2,
  Clock,
  Copy,
  MessageSquareReply,
  Megaphone,
  Pause,
  Pencil,
  Play,
  Search,
  Send,
  Settings2,
  Shuffle,
  Smile,
  Trash2,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";
import { bounceBreakdownText, bounceRatePct, type BounceBreakdown } from "@/lib/campaign-metrics";
import {
  autoRepliesLabel, campaignHealthReason, healthChipClass, repliesView, sentTooltip, REPLIES_TOOLTIP,
  type CampaignHealthRow, type HealthReason,
} from "@/lib/campaign-health";
import CampaignProgressRing from "@/components/campaigns/CampaignProgressRing";
import BulkEditCampaigns from "@/components/campaigns/BulkEditCampaigns";
import "./campaigns-design.css";

export type CampaignMetrics = {
  sent: number;
  contacted: number;
  opened: number;
  replied: number;
  positive: number;
  bounced: number;
  senderBounced?: number;
  sequences?: number;
  /** Respuestas de personas / sólo automáticas (campaign_metrics_extra); ausentes si la función no existe. */
  repliedHuman?: number;
  repliedAuto?: number;
  /** Envíos dados por enviados sin confirmación final (timeout tras DATA). */
  sentUnconfirmed?: number;
};

export type CampaignManager = { id: string; name: string; color: string };

export type CampaignClient = { id: string; name: string };

export interface CampaignsTableProps {
  /** FULL list of campaigns (tab counts are always computed over this, never over the filtered view). */
  campaigns: any[];
  managers?: CampaignManager[];
  /** Clients of the account, loaded ONCE by the page — never one query per row. */
  clients?: CampaignClient[];
  /** leads emailed / total leads, per campaign id (already computed by the page, count-only queries). */
  progressMap: Record<string, { sent: number; total: number }>;
  /** Metrics resolver from the page (single RPC) — may return null/undefined while loading. */
  metricsFor: (id: string) => CampaignMetrics | null | undefined;
  /** Rebotes por causa de una campaña (tooltip de la celda); sin él, sólo el total. */
  bounceBreakdownFor?: (id: string) => BounceBreakdown | null;
  /** Salud de una campaña activa (campaign_health_mine); sin él no hay chip junto a "Activa". */
  healthFor?: (id: string) => CampaignHealthRow | null;
  onSelect: (id: string) => void;
  onToggleStatus: (campaign: any) => void;
  onDuplicate: (campaign: any) => void;
  onRemix: (campaign: any) => void;
  onDelete: (id: string) => void;
  /** Reload the campaigns list after a bulk edit writes to the DB. */
  onReload?: () => void;
}

/** Only the statuses the app actually writes/knows (see statusConfig in Campaigns.tsx). */
const TABS = [
  { key: "all", label: "Todas" },
  { key: "active", label: "Activas" },
  { key: "paused", label: "Pausadas" },
  { key: "draft", label: "Borradores" },
  { key: "completed", label: "Completadas" },
] as const;

type TabKey = (typeof TABS)[number]["key"];

/** Pastilla de estado del diseño "Primary" (DESIGN.md): radio 999px, 13px/600,
 *  fondo tintado con el texto de SU MISMO tono. Los tonos son TOKENS
 *  (`success`/`warning`/`info`/`muted`), que ya se aclaran en `.dark`, así que la
 *  pastilla sigue al tema sin necesidad de variantes `dark:`. */
const STATUS_PILL_BASE =
  "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-[3px] text-[13px] font-semibold leading-none";

const statusPill: Record<string, { label: string; className: string; dot: string }> = {
  active: {
    label: "Activa",
    className: "bg-success/12 text-success border-success/25",
    dot: "bg-success",
  },
  paused: {
    label: "Pausada",
    className: "bg-warning/15 text-warning border-warning/30",
    dot: "bg-warning",
  },
  draft: {
    label: "Borrador",
    className: "bg-muted text-muted-foreground border-border",
    dot: "bg-muted-foreground/60",
  },
  completed: {
    label: "Completada",
    className: "bg-info/12 text-info border-info/25",
    dot: "bg-info",
  },
};

/** Ring colour mirrors the state: green running, amber paused, blue done, grey draft. */
/** Color del estado en la fila (punto + texto), como en las tablas del diseño. */
const statusFg: Record<string, string> = { active: "var(--dk-f-16a34a)", paused: "var(--dk-f-d97706)", draft: "var(--dk-f-71717a)", completed: "var(--dk-f-1d33fd)" };

const ringColor: Record<string, string> = {
  // Tokens, not literals: each one is already lifted in `.dark` so the ring and its
  // centred % label keep their contrast on a dark row.
  active: "hsl(var(--success))",
  paused: "hsl(var(--warning))",
  completed: "hsl(var(--info))",
  draft: "hsl(var(--muted-foreground))",
};

/** Chip junto a "Activa": la primera razón por la que no está enviando (null = no se pinta). */
export function CampaignHealthChip({ reason, compact }: { reason: HealthReason | null; compact?: boolean }) {
  if (!reason) return null;
  const Icon = reason.tone === "warn" ? AlertTriangle : Clock;
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 whitespace-nowrap rounded-md border px-2 py-[2px] font-semibold leading-none",
        compact ? "text-[10.5px]" : "text-[11.5px]",
        healthChipClass(reason.tone),
      )}
      title={reason.title}
    >
      <Icon className="h-3 w-3" aria-hidden />
      {reason.label}
    </span>
  );
}

// Acotado a 100 %: nunca más respondidos que contactados.
const pctOf = (n: number, d: number) => (d > 0 ? `${((Math.min(n, d) / d) * 100).toFixed(1)}%` : null);

function HeadCell({
  icon: Icon,
  label,
  className,
  title,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  className?: string;
  title?: string;
}) {
  return (
    <th scope="col" title={title} className={className}>
      {label}
    </th>
  );
}

function Metric({
  value,
  pct,
  className,
  icon: Icon,
  warn,
  title,
  extra,
}: {
  value: number | null;
  pct?: string | null;
  className: string;
  icon?: React.ComponentType<{ className?: string }>;
  warn?: boolean;
  /** Explicación al pasar el ratón (p. ej. los rebotes por causa). */
  title?: string;
  /** Texto pequeño secundario junto a la cifra (p. ej. «+12 automáticas»). */
  extra?: string | null;
}) {
  return (
    <span className="inline-flex items-baseline gap-1 whitespace-nowrap" title={title}>
      {Icon && <Icon className={cn("h-3.5 w-3.5 self-center", className)} />}
      <span className="text-[15px] font-bold tabular-nums text-[#18181B] dark:text-foreground">{value === null ? "—" : value}</span>
      {value !== null && pct && <span className="text-[12.5px] font-semibold text-[#71717A] dark:text-muted-foreground">{pct}</span>}
      {value !== null && extra && <span className="text-[11.5px] font-medium text-muted-foreground">{extra}</span>}
      {warn && <AlertTriangle className="h-3.5 w-3.5 self-center text-warning" aria-label="Tasa de rebote alta" />}
    </span>
  );
}

export default function CampaignsTable({
  campaigns,
  managers = [],
  clients = [],
  progressMap,
  metricsFor,
  bounceBreakdownFor,
  healthFor,
  onSelect,
  onToggleStatus,
  onDuplicate,
  onRemix,
  onDelete,
  onReload,
}: CampaignsTableProps) {
  const [tab, setTab] = useState<TabKey>("all");
  const [q, setQ] = useState("");
  // Bulk selection (Smartlead-style): pick several campaigns, edit their options at once.
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [bulkOpen, setBulkOpen] = useState(false);
  const [pageRaw, setPage] = useState(1);

  // Counts ALWAYS over the full list (not the filtered view).
  const counts = useMemo(() => {
    const c: Record<string, number> = { all: campaigns.length, active: 0, paused: 0, draft: 0, completed: 0 };
    for (const camp of campaigns) {
      const s = camp?.status && c[camp.status] !== undefined ? camp.status : "draft";
      c[s] = (c[s] || 0) + 1;
    }
    return c;
  }, [campaigns]);

  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return campaigns.filter((c) => {
      const status = statusPill[c?.status] ? c.status : "draft";
      if (tab !== "all" && status !== tab) return false;
      if (needle && !String(c?.name || "").toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [campaigns, tab, q]);

  // Keep the selection valid if the underlying list changes (deleted campaigns drop out).
  useEffect(() => {
    setSelected((prev) => {
      const ids = new Set(campaigns.map((c) => c.id));
      const next = new Set<string>();
      prev.forEach((id) => { if (ids.has(id)) next.add(id); });
      return next.size === prev.size ? prev : next;
    });
  }, [campaigns]);

  // 25 por pagina: con muchas campañas la tabla no se hace infinita.
  const PAGE_SIZE = 25;
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const page = Math.min(pageRaw, pageCount);

  // Al cambiar de pestaña, de búsqueda o de página se suelta la selección: si no, "Editar (12)"
  // seguía apuntando a campañas que ya no se ven y la edición masiva tocaba otras.
  useEffect(() => {
    setSelected((prev) => (prev.size ? new Set<string>() : prev));
  }, [tab, q, page]);
  const pageRows = useMemo(() => rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE), [rows, page]);
  const visibleIds = useMemo(() => pageRows.map((r) => r.id as string), [pageRows]);
  const allVisibleSelected = visibleIds.length > 0 && visibleIds.every((id) => selected.has(id));
  const someVisibleSelected = visibleIds.some((id) => selected.has(id));
  const toggleAll = () =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (allVisibleSelected) visibleIds.forEach((id) => next.delete(id));
      else visibleIds.forEach((id) => next.add(id));
      return next;
    });
  const toggleOne = (id: string) =>
    setSelected((prev) => { const next = new Set(prev); next.has(id) ? next.delete(id) : next.add(id); return next; });
  const clearSelection = () => setSelected(new Set());
  const selectedIds = useMemo(() => [...selected], [selected]);

  return (
    <div className="fc-root space-y-3">
      {/* Bulk action bar — appears when at least one campaign is selected. */}
      {selected.size > 0 && (
        <div className="fc-banner" style={{ background: "var(--dk-b-f3f5ff)", color: "var(--dk-f-18181b)", flexWrap: "wrap", fontSize: 14 }}>
          <span>{selected.size} seleccionada{selected.size === 1 ? "" : "s"}</span>
          <button type="button" className="fc-btn-solid" style={{ padding: "6px 12px", fontSize: 13.5 }} onClick={() => setBulkOpen(true)}>
            <Pencil className="h-3.5 w-3.5" /> Editar ({selected.size})
          </button>
          <button type="button" className="fc-add" style={{ padding: "6px 12px", fontSize: 13.5 }} onClick={clearSelection}>
            <X className="h-3.5 w-3.5" /> Quitar selección
          </button>
        </div>
      )}

      {/* Tabla con sus pestañas, como las tablas del diseño */}
      <div className="fc-panel" style={{ borderRadius: 22, borderColor: "var(--dk-l-e6e6ef)", overflow: "hidden" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 22, padding: "4px 18px 0", borderBottom: "1px solid var(--dk-l-ececf2)", flexWrap: "wrap" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 22, flexWrap: "wrap" }} role="tablist" aria-label="Filtrar campañas por estado">
            {TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={tab === t.key}
                aria-label={`${t.label} (${counts[t.key] ?? 0})`}
                onClick={() => { setTab(t.key); setPage(1); }}
                className={cn("fc-ltab", tab === t.key && "on")}
              >
                {t.label}<span className="n">{counts[t.key] ?? 0}</span>
              </button>
            ))}
          </div>
          <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8, padding: "8px 0", flexWrap: "wrap" }}>
            {/* Botón SIEMPRE visible: es la puerta de entrada a la edición masiva. Sin nada
                seleccionado edita TODAS las visibles; con selección, solo esas. */}
            <button
              type="button"
              className="fc-add"
              style={{ padding: "6px 12px", fontSize: 13 }}
              disabled={visibleIds.length === 0}
              onClick={() => {
                if (selected.size === 0) {
                  if (visibleIds.length === 0) return;
                  setSelected(new Set(visibleIds));
                }
                setBulkOpen(true);
              }}
              title="Edita las opciones de varias campañas a la vez"
            >
              <Pencil className="h-3.5 w-3.5" />
              {selected.size > 0 ? `Editar (${selected.size})` : "Editar en masa"}
            </button>
            <label style={{ display: "flex", alignItems: "center", gap: 8, border: "1px solid var(--dk-l-e4e4e7)", borderRadius: 10, padding: "6px 10px", color: "var(--dk-f-71717a)", background: "var(--dk-b-ffffff)" }} className="dark:!bg-card dark:!border-border">
              <Search className="h-4 w-4 shrink-0" />
              <input
                value={q}
                onChange={(e) => { setQ(e.target.value); setPage(1); }}
                placeholder="Buscar campaña…"
                aria-label="Buscar campaña"
                style={{ border: 0, outline: "none", background: "transparent", font: "inherit", fontSize: 13.5, width: 200, color: "inherit" }}
              />
            </label>
          </div>
        </div>
       <div className="overflow-x-auto">
        <table className="w-full min-w-[1000px] border-collapse text-[15px]">
          <thead>
            <tr className="fc-lth">
              <th scope="col" style={{ width: 44 }}>
                <Checkbox
                  checked={allVisibleSelected ? true : someVisibleSelected ? "indeterminate" : false}
                  onCheckedChange={toggleAll}
                  aria-label="Seleccionar todas las campañas visibles"
                />
              </th>
              <HeadCell icon={Megaphone} label="Campaña" className="min-w-[230px]" />
              <HeadCell icon={Users} label="Progreso" className="min-w-[140px]" />
              <HeadCell icon={Send} label="Enviados" title="Aceptados por el servidor de correo (no garantiza la entrega). Los rebotes confirmados salen aparte en «Rebotados»." />
              <HeadCell icon={UserCheck} label="Contactados" />
              <HeadCell icon={MessageSquareReply} label="Respondidos" title={REPLIES_TOOLTIP} />
              <HeadCell icon={Smile} label="Positivos" />
              <HeadCell icon={AlertTriangle} label="Rebotados" title="Direcciones que han rebotado (no existen o no aceptan correo). Los bloqueos del servidor emisor no cuentan aquí." />
              <HeadCell icon={Settings2} label="" className="text-right" />
            </tr>
          </thead>
          <tbody>
            {pageRows.length === 0 && (
              <tr>
                <td colSpan={9} className="px-4 py-14 text-center text-[14px] text-[#71717A] dark:text-[#9FA9C2]">
                  {q.trim()
                    ? `Ninguna campaña coincide con «${q.trim()}».`
                    : "No hay campañas en esta pestaña."}
                </td>
              </tr>
            )}
            {pageRows.map((campaign) => {
              const status = statusPill[campaign.status] ? campaign.status : "draft";
              const pill = statusPill[status];
              const prog = progressMap[campaign.id] || { sent: 0, total: 0 };
              const m = metricsFor(campaign.id) || null;
              const sent = m?.sent ?? 0;
              // "Respuestas" = personas; las automáticas van aparte (sin el desglose, la cifra de siempre).
              const rv = repliesView(m);
              const replied = rv.shown;
              const contacted = (m?.contacted ?? 0) || sent;
              const bounced = m?.bounced ?? 0;
              const bounceRate = bounceRatePct(bounced, sent);
              const steps = m?.sequences ?? 0;
              const mgr = campaign.manager_id ? managers.find((x) => x.id === campaign.manager_id) : null;
              const client = campaign.client_id ? clients.find((x) => x.id === campaign.client_id) : null;
              const created = campaign.created_at ? new Date(campaign.created_at) : null;

              return (
                <tr
                  key={campaign.id}
                  data-tour="campaign-row"
                  data-campaign-id={campaign.id}
                  onClick={() => onSelect(campaign.id)}
                  className={cn("fc-lrow dark:border-border/60", selected.has(campaign.id) && "sel")}
                >
                  {/* Selección */}
                  <td style={{ width: 44 }} onClick={(e) => e.stopPropagation()}>
                    <Checkbox
                      checked={selected.has(campaign.id)}
                      onCheckedChange={() => toggleOne(campaign.id)}
                      aria-label={`Seleccionar la campaña ${campaign.name}`}
                    />
                  </td>
                  {/* Campaña */}
                  <td>
                    <div className="flex items-center gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="block max-w-[220px] truncate text-[15px] font-bold text-[#18181B] dark:text-foreground" title={campaign.name}>{campaign.name}</span>
                          {/* Por qué una "Activa" no envía (sin buzones, fuera de horario, tope…). */}
                          <CampaignHealthChip reason={campaignHealthReason(campaign.status, healthFor?.(campaign.id))} />
                          {/* Cliente de la campaña — chip CUADRADO (6px), no pastilla. */}
                          {client && (
                            <span
                              className="inline-flex items-center gap-1 whitespace-nowrap rounded-md border border-border bg-accent px-2 py-[2px] text-[10.5px] font-semibold text-accent-foreground"
                              title={`Cliente: ${client.name}`}
                            >
                              <Building2 className="h-3 w-3" />
                              {client.name}
                            </span>
                          )}
                          {/* Manager colour is user data → tint/border/text derived from it with
                              color-mix, stronger + lighter under `dark:` so the chip reads on a
                              dark row. */}
                          {mgr && (
                            <span
                              className="inline-flex items-center gap-1.5 whitespace-nowrap rounded-md border py-0.5 pl-0.5 pr-2 text-[10.5px] font-semibold bg-[color-mix(in_srgb,var(--mgr)_9%,transparent)] border-[color-mix(in_srgb,var(--mgr)_22%,transparent)] text-[color:var(--mgr)] dark:bg-[color-mix(in_srgb,var(--mgr)_22%,transparent)] dark:border-[color-mix(in_srgb,var(--mgr)_42%,transparent)] dark:text-[color:color-mix(in_srgb,var(--mgr)_70%,white)]"
                              style={{ "--mgr": mgr.color } as any}
                              title={"Responsable: " + mgr.name}
                            >
                              <span
                                className="flex items-center justify-center rounded-full text-[9px] font-bold text-white"
                                style={{ backgroundColor: mgr.color, width: 16, height: 16 }}
                              >
                                {mgr.name.charAt(0).toUpperCase()}
                              </span>
                              {mgr.name}
                            </span>
                          )}
                        </div>
                        <p className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[12.5px]">
                          <span
                            className="inline-flex items-center gap-1.5 font-bold"
                            style={{ color: statusFg[status] }}
                            title={(campaign as any).admin_paused ? "Pausada por el administrador: sólo él puede reanudarla" : status === "paused" && (campaign as any).auto_paused_reason ? (campaign as any).auto_paused_reason : undefined}
                          >
                            <span className="h-[7px] w-[7px] rounded-full" style={{ background: statusFg[status] }} />
                            {(campaign as any).admin_paused ? "Pausada por el admin" : status === "paused" && (campaign as any).auto_paused_reason ? "Pausada automáticamente" : pill.label}
                          </span>
                          <span className="font-medium text-[#71717A] dark:text-muted-foreground">
                            · {steps} {steps === 1 ? "secuencia" : "secuencias"}
                            {created && !isNaN(created.getTime()) && (
                              <> · Creada {format(created, "d MMM, HH:mm", { locale: es })}</>
                            )}
                          </span>
                        </p>
                      </div>
                    </div>
                  </td>

                  {/* Numbers */}
                  <td>
                    {/* Progreso: parte de la lista ya contactada (barra) y el total de leads. */}
                    <span className="fc-bar" style={{ height: 7 }} title={prog.total > 0 ? `${Math.min(prog.sent, prog.total)} de ${prog.total} leads contactados` : undefined}>
                      <i style={{ width: `${prog.total > 0 ? Math.min(100, (prog.sent / prog.total) * 100) : 0}%` }} />
                    </span>
                    <span className="mt-1 inline-flex items-baseline gap-1 text-[12.5px] text-[#71717A] dark:text-muted-foreground">
                      <span className="font-bold text-[#18181B] dark:text-foreground">{prog.total}</span> leads
                    </span>
                  </td>
                  <td>
                    <Metric
                      value={m === null ? null : sent}
                      className="text-indigo-600 dark:text-indigo-400"
                      title={m === null ? undefined : sentTooltip(sent, m.sentUnconfirmed)}
                    />
                  </td>
                  <td>
                    {/* Contactados = leads distintos alcanzados (no cuenta los follow-ups),
                        con su cobertura sobre el total de leads de la campaña. */}
                    <Metric
                      value={m === null ? null : contacted}
                      pct={pctOf(contacted, prog.total)}
                      className="text-sky-600 dark:text-sky-400"
                    />
                  </td>
                  <td>
                    <Metric
                      value={m === null ? null : replied}
                      pct={pctOf(replied, contacted)}
                      className="text-teal-600 dark:text-teal-400"
                      extra={rv.split ? autoRepliesLabel(rv.auto) : null}
                      title={m === null ? undefined : REPLIES_TOOLTIP}
                    />
                  </td>
                  <td>
                    <Metric
                      value={m === null ? null : m.positive}
                      pct={pctOf(m?.positive ?? 0, replied)}
                      icon={Smile}
                      className="text-emerald-600 dark:text-emerald-400"
                    />
                  </td>
                  <td>
                    {/* El desglose por causa separa el bloqueo del servidor emisor (infraestructura:
                        el 2-10-2026 IONOS enrutó por un servidor en Spamhaus y rebotó el 42 %) del
                        buzón inexistente (lista). La cifra es la real; aquí se explica. */}
                    <Metric
                      value={m === null ? null : bounced}
                      pct={pctOf(bounced, sent + bounced)}
                      className="text-red-500 dark:text-red-400"
                      warn={m !== null && bounceRate > 2}
                      title={m === null ? undefined : bounceBreakdownText(bounced, bounceBreakdownFor?.(campaign.id) ?? null)}
                    />
                  </td>

                  {/* Acciones */}
                  <td>
                    <div className="flex items-center justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        className="fc-act"
                        aria-label={campaign.status === "active" ? `Pausar la campaña ${campaign.name}` : `Activar la campaña ${campaign.name}`}
                        title={campaign.admin_paused ? "Pausada por el administrador" : campaign.status === "active" ? "Pausar" : "Activar"}
                        disabled={!!campaign.admin_paused}
                        onClick={() => onToggleStatus(campaign)}
                      >
                        {campaign.status === "active" ? <Pause className="h-[17px] w-[17px]" /> : <Play className="h-[17px] w-[17px]" />}
                      </button>
                      <button type="button" className="fc-act" aria-label={`Duplicar la campaña ${campaign.name}`} title="Duplicar" onClick={() => onDuplicate(campaign)}>
                        <Copy className="h-[17px] w-[17px]" />
                      </button>
                      <button type="button" className="fc-act" aria-label={`Remix — fusionar otra campaña en ${campaign.name}`} title="Remix — fusionar otra campaña aquí" onClick={() => onRemix(campaign)}>
                        <Shuffle className="h-[17px] w-[17px]" />
                      </button>
                      <button type="button" className="fc-act danger" aria-label={`Eliminar la campaña ${campaign.name}`} title="Eliminar" onClick={() => onDelete(campaign.id)}>
                        <Trash2 className="h-[17px] w-[17px]" />
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
       </div>
      </div>

      {/* Pie: cuántas se ven y, si hacen falta, las páginas. */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-[13px] text-[#71717A] dark:text-muted-foreground">
        <span>
          Mostrando {pageRows.length} de {rows.length} {rows.length === 1 ? "campaña" : "campañas"}
          {rows.length !== campaigns.length && ` · ${campaigns.length} en total`}
        </span>
        {pageCount > 1 && (
          <div className="flex items-center gap-2">
            <button type="button" className="soft-page-btn" disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label="Página anterior">‹</button>
            {Array.from({ length: pageCount }).map((_, i) => (
              <button
                key={i}
                type="button"
                onClick={() => setPage(i + 1)}
                className={cn("soft-page-btn font-semibold", page === i + 1 && "soft-page-btn-on")}
                aria-current={page === i + 1 ? "page" : undefined}
              >
                {i + 1}
              </button>
            ))}
            <button type="button" className="soft-page-btn" disabled={page >= pageCount} onClick={() => setPage(page + 1)} aria-label="Página siguiente">›</button>
          </div>
        )}
      </div>

      <BulkEditCampaigns
        open={bulkOpen}
        onOpenChange={setBulkOpen}
        campaignIds={selectedIds}
        managers={managers}
        clients={clients}
        onDone={() => { clearSelection(); onReload?.(); }}
      />
    </div>
  );
}
