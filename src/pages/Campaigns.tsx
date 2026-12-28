import { fetchBounceBreakdown, fetchCampaignMetrics, type BounceBreakdown } from "@/lib/campaign-metrics";
import { useState, useEffect } from "react";
import { campaignHealthReason, fetchCampaignHealth, fetchMetricsExtra, type CampaignHealthRow, type MetricsExtra } from "@/lib/campaign-health";
import { cacheGet, cacheSet } from "@/lib/instant-cache";
import { deleteCampaignOnServer, isCampaignRemoved, markCampaignRemoved, restoreCampaignAt, unmarkCampaignRemoved, withoutRemovedCampaigns } from "@/lib/campaign-delete";
import { errorText, isMissingRpc, num } from "@/lib/widget-state";
import RetryNotice from "@/components/RetryNotice";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Copy, Play, Pause, Trash2, Send, Pencil, Check, X, Shuffle, Loader2, AlertTriangle, RefreshCw, ChevronRight, Folder, FolderOpen, FolderPlus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { useConfirm } from "@/hooks/useConfirm";
import CampaignDetail, { type CampaignTab } from "@/components/campaigns/CampaignDetail";
import { useLocation } from "react-router-dom";
import CampaignCreateChooser, { type CreateMode, type CreateKind } from "@/components/campaigns/CampaignCreateChooser";
import "@/components/campaigns/campaigns-design.css";
import CampaignMetricsInline from "@/components/campaigns/CampaignMetricsInline";
import CampaignProgressRing from "@/components/campaigns/CampaignProgressRing";
import CampaignsTable, { CampaignHealthChip, StartLabel } from "@/components/campaigns/CampaignsTable";
import { FolderDialog, MoveIcon, MoveToFolderMenu, useOpenFolders, type FolderActions } from "@/components/campaigns/CampaignFolders";
import { useCampaignFolders } from "@/hooks/useCampaignFolders";
import { folderTotals, groupByFolder, type CampaignFolder } from "@/lib/campaign-folders";
import { cancelStart, loadStarts, longWhen, myZone, saveStart, type StartMap } from "@/lib/campaign-start";

/** Lo que la lista y sus acciones usan de cada campaña (tabla, tarjetas, duplicar, remix, ficha).
 *  Antes era `*`: cada visita bajaba también la firma HTML y toda la configuración de envío de
 *  cada campaña, que la ficha ya lee por su cuenta cuando se abre. */
const CAMPAIGN_LIST_COLS = "id, user_id, name, status, created_at, updated_at, manager_id, client_id, account_tags, daily_limit, send_start_hour, send_end_hour, timezone, send_days, stop_on_reply, auto_paused_at, auto_paused_reason, admin_paused";

const statusConfig: Record<string, { label: string; variant: "default" | "secondary" | "outline" | "destructive" }> = {
  active: { label: "Activa", variant: "default" },
  paused: { label: "Pausada", variant: "secondary" },
  draft: { label: "Borrador", variant: "outline" },
  completed: { label: "Completada", variant: "secondary" },
};

function EditableCampaignName({ campaign, onSaved, compact }: { campaign: any; onSaved: () => void; compact?: boolean }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(campaign.name);
  const status = statusConfig[campaign.status] || statusConfig.draft;

  const save = async () => {
    if (!name.trim()) return;
    // supabase-js never throws - it returns { error }. Without this check a failed
    // rename (RLS, network) still showed "Nombre actualizado" and closed the input.
    const { error } = await supabase.from("campaigns").update({ name: name.trim() }).eq("id", campaign.id);
    if (error) { toast.error(error.message); return; }
    toast.success("Nombre actualizado");
    setEditing(false);
    onSaved();
  };

  if (editing) {
    return (
      <div className="flex items-center gap-2">
        <Input
          value={name}
          onChange={e => setName(e.target.value)}
          className="h-8 text-lg font-bold w-32 sm:w-48 md:w-64"
          autoFocus
          onKeyDown={e => { if (e.key === "Enter") save(); if (e.key === "Escape") { setName(campaign.name); setEditing(false); } }}
        />
        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={save}><Check className="h-4 w-4 text-primary" /></Button>
        <Button variant="ghost" size="icon" className="h-7 w-7" onClick={() => { setName(campaign.name); setEditing(false); }}><X className="h-4 w-4" /></Button>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-2 flex-wrap">
      <h1 className={compact ? "max-w-[46vw] truncate font-display text-[17px] font-semibold tracking-[-0.02em] sm:max-w-[320px] sm:text-[19px]" : "font-display text-lg sm:text-2xl font-semibold tracking-[-0.03em] truncate"}>{campaign.name}</h1>
      <Button variant="ghost" size="icon" className="h-7 w-7" aria-label="Cambiar el nombre" onClick={() => setEditing(true)}><Pencil className="h-4 w-4 text-muted-foreground" /></Button>
      {!compact && <Badge variant={status.variant}>{status.label}</Badge>}
    </div>
  );
}


export default function Campaigns() {
  const { user } = useAuth();
  const confirm = useConfirm();
  // Instant re-entry: paint the cached list immediately, refresh in background.
  const [campaigns, setCampaigns] = useState<any[]>(() => cacheGet<any[]>("campaigns:list") || []);
  const [managers, setManagers] = useState<{ id: string; name: string; color: string }[]>([]);
  // Clientes de la cuenta — UNA consulta para toda la lista (el chip de cada fila
  // sale de aquí; nunca una consulta por campaña).
  const [clients, setClients] = useState<{ id: string; name: string }[]>([]);
  const [loading, setLoading] = useState(() => !cacheGet<any[]>("campaigns:list"));
  // All campaigns' metrics from ONE server-side RPC → cards render instantly with
  // zero per-card queries (was: up to 5000 sent_emails rows downloaded PER card).
  const [metricsMap, setMetricsMap] = useState<Record<string, any>>(() => cacheGet<Record<string, any>>("campaigns:metrics") || {});
  // Rebotes por causa (tooltip de la celda "Rebotados"); llega después de las métricas.
  const [bounceMap, setBounceMap] = useState<Record<string, BounceBreakdown>>({});
  // Respuestas humanas vs automáticas y envíos sin confirmar (campaign_metrics_extra). Llega después
  // de las métricas; si la función no existe o falla, las pantallas caen a la cifra de siempre.
  const [extraMap, setExtraMap] = useState<Record<string, MetricsExtra>>(() => cacheGet<Record<string, MetricsExtra>>("campaigns:extra") || {});
  // Salud de las campañas ACTIVAS (campaign_health_mine): por qué una "Activa" no está enviando.
  // Sin caché a propósito: un chip de hace horas mentiría; sin dato, no hay chip.
  const [healthMap, setHealthMap] = useState<Record<string, CampaignHealthRow>>({});
  // Progress per campaign = leads already emailed / total leads (count-only queries).
  const [progressMap, setProgressMap] = useState<Record<string, { sent: number; total: number }>>(() => cacheGet<Record<string, { sent: number; total: number }>>("campaigns:progress") || {});
  // «Crear campaña» abre el selector del diseño («¿Qué quieres crear?»).
  // Desde Inicio («Nueva campaña») se llega con el selector ya abierto.
  const location = useLocation();
  const [showCreate, setShowCreate] = useState(() => !!(location.state as { crear?: boolean } | null)?.crear);
  const [creating, setCreating] = useState(false);
  // Desde Funny IA («Abrir campaña») se llega con la campaña ya elegida.
  const [selectedId, setSelectedId] = useState<string | null>(() => (location.state as { abrir?: string } | null)?.abrir ?? null);
  // Al abrir una campaña recién creada: en la Secuencia y, si la escribe Funny, con la IA lanzada.
  const [openWith, setOpenWith] = useState<{ id: string; tab: CampaignTab; command: "generate" | null } | null>(() => {
    // Desde el CRM («Crear campaña»): llega con sus leads ya dentro y abre en la Secuencia.
    const st = location.state as { abrir?: string; pestana?: CampaignTab } | null;
    return st?.abrir && st.pestana ? { id: st.abrir, tab: st.pestana, command: null } : null;
  });
  // Remix: fusionar otra campaña dentro de `remixDest`.
  const [remixDest, setRemixDest] = useState<any | null>(null);
  const [remixRunning, setRemixRunning] = useState(false);
  const [remixProgress, setRemixProgress] = useState<{ phase: string; current: number; total: number } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // «Programar campaña»: fecha de arranque por campaña. null = no se ha podido leer (sin botón).
  const [starts, setStarts] = useState<StartMap | null>(null);
  // Fallo de la RPC de métricas (timeout, token caducado): se dice y se ofrece reintentar en vez de
  // dejar las columnas en "—" o en ceros para siempre.
  const [metricsError, setMetricsError] = useState<string | null>(null);

  // Carpetas de campañas: arrastrar dentro (o «Mover a carpeta») y cifras sumadas.
  const cf = useCampaignFolders(user?.id);
  const [folderDialog, setFolderDialog] = useState<{ folder: CampaignFolder | null; ids: string[] } | null>(null);
  const [openFolders, toggleFolder] = useOpenFolders();
  const folderActions: FolderActions | undefined = cf.available ? {
    folders: cf.folders,
    folderOf: cf.folderOf,
    onMove: (ids, folderId) => { void cf.move(ids, folderId); },
    onNew: (ids) => setFolderDialog({ folder: null, ids }),
    onEdit: (folder) => setFolderDialog({ folder, ids: [] }),
    onDelete: async (folder) => {
      const n = campaigns.filter((c) => cf.folderOf[c.id] === folder.id).length;
      const ok = await confirm({
        title: `¿Eliminar la carpeta «${folder.name}»?`,
        description: n ? `Sólo se borra la carpeta. ${n === 1 ? "Su campaña no se borra: vuelve" : `Sus ${n} campañas no se borran: vuelven`} a la lista.` : "La carpeta está vacía.",
        cancelText: "Cancelar",
        confirmText: "Eliminar carpeta",
        destructive: true,
      });
      if (ok) await cf.remove(folder.id);
    },
  } : undefined;

  const load = async () => {
    if (!user) return;
    // Fallos de paso (sesión caducada al volver de suspensión, red que se corta, base ocupada): se
    // reintenta solo (renovando la sesión si hace falta) antes de enseñar el aviso (03-12-2026).
    const query = () => (supabase as any).from("campaigns").select(CAMPAIGN_LIST_COLS).eq("user_id", user.id).order("created_at", { ascending: false });
    let { data, error: listError } = await query();
    for (const wait of [800, 2500]) {
      if (!listError) break;
      if (/jwt|token|auth|401/i.test(`${listError.message || ""} ${listError.code || ""}`)) {
        await supabase.auth.refreshSession().catch(() => undefined);
      }
      await new Promise((r) => setTimeout(r, wait));
      ({ data, error: listError } = await query());
    }
    // Un fallo de la consulta (token caducado, red, base ocupada) NO es "no tienes campañas":
    // se conserva lo que hubiera en pantalla, se dice lo que pasa y se ofrece reintentar. Antes
    // se guardaba la lista VACÍA en el caché de disco, así que la pantalla seguía mintiendo en
    // las siguientes visitas aunque la conexión ya estuviera bien.
    if (listError) {
      setLoadError(listError.message || "No se pudieron cargar las campañas.");
      setLoading(false);
      return;
    }
    setLoadError(null);
    // Responsables ("quién se encarga") — para el badge de cada tarjeta.
    (supabase as any).from("campaign_managers").select("id, name, color").eq("user_id", user.id)
      .then(({ data: mgrs }: any) => setManagers(mgrs || []));
    (supabase as any).from("clients").select("id, name").eq("owner_user_id", user.id).is("archived_at", null)
      .then(({ data: cli }: any) => setClients(cli || []));
    // Una campaña recién eliminada (borrado aún en curso) no vuelve a aparecer con esta recarga.
    const rows = withoutRemovedCampaigns<any>(data || []);
    setCampaigns(rows);
    cacheSet("campaigns:list", rows);
    setLoading(false);
    void loadStarts(supabase as any, user.id).then(setStarts).catch(() => setStarts(null));
    await reloadMetrics(rows);
  };

  /** Métricas + progreso de TODAS las campañas: dos RPC en total, no 2 consultas por campaña.
   *  Se llama al cargar y cuando una ficha avisa de que cambió algo (p. ej. "Reiniciar analíticas"). */
  const reloadMetrics = async (list?: any[], force = false) => {
    if (!user) return;
    const camps: any[] = list ?? campaigns;
    // Metrics for ALL campaigns in a single RPC (numbers only, no row transfer). Precalculadas en el
    // servidor; `force` (tras "Reiniciar analíticas") las recalcula ya.
    const metricsP = fetchCampaignMetrics(supabase as any, user.id, { force }).then(({ data: rows, error }) => {
      if (error || !Array.isArray(rows)) { setMetricsError(errorText(error)); return; }
      setMetricsError(null);
      const map: Record<string, any> = {};
      for (const r of rows as any[]) {
        map[r.campaign_id] = {
          sent: num(r.sent),
          contacted: num(r.contacted),
          opened: num(r.opened),
          replied: num(r.replied),
          positive: num(r.positive),
          bounced: num(r.bounced),
          senderBounced: num(r.sender_bounced),
          sequences: num(r.sequences),
        };
      }
      setMetricsMap(map);
      cacheSet("campaigns:metrics", map);
      void fetchBounceBreakdown(supabase as any, user.id).then(setBounceMap).catch(() => { /* sin desglose: sólo el total */ });
      void fetchMetricsExtra(supabase as any).then((ex) => {
        if (!Object.keys(ex).length) return; // sin la función (o fallo): se conserva lo que hubiera
        setExtraMap(ex);
        cacheSet("campaigns:extra", ex);
      }).catch(() => { /* sin desglose: la cifra de siempre */ });
      void reloadHealth();
    });
    // Progress = leads emailed / total leads, per campaign — ONE RPC for all of them.
    const progressP = loadProgress(camps).then((progress) => {
      if (!progress) return; // fallo de red/servidor: se conserva lo que había en pantalla
      setProgressMap(progress);
      cacheSet("campaigns:progress", progress);
    });
    await Promise.all([metricsP, progressP]);
  };

  /** Salud de las activas: una RPC. Un fallo conserva lo que había (nunca inventa un chip). */
  const reloadHealth = async () => {
    if (!user) return;
    try {
      const h = await fetchCampaignHealth(supabase as any);
      setHealthMap(h);
    } catch { /* sin chips */ }
  };

  const loadProgress = async (camps: any[]): Promise<Record<string, { sent: number; total: number }> | null> => {
    const ids = camps.map((c) => c.id);
    if (!ids.length) return {};
    const { data, error } = await (supabase as any).rpc("campaign_lead_counts", { p_campaign_ids: ids });
    if (!error && Array.isArray(data)) {
      const progress: Record<string, { sent: number; total: number }> = {};
      for (const r of data as { campaign_id: string; leads_total: unknown; leads_sent: unknown }[]) {
        progress[r.campaign_id] = { total: num(r.leads_total), sent: num(r.leads_sent) };
      }
      return progress;
    }
    if (!isMissingRpc(error)) return null;
    // Migración aún sin aplicar: los recuentos de antes (2 por campaña), para no perder los anillos.
    const progress: Record<string, { sent: number; total: number }> = {};
    await Promise.all(camps.map(async (c: any) => {
      const [totalRes, sentRes] = await Promise.all([
        supabase.from("campaign_leads").select("id", { count: "exact", head: true }).eq("campaign_id", c.id),
        supabase.from("campaign_leads").select("id", { count: "exact", head: true }).eq("campaign_id", c.id).not("last_sent_at", "is", null),
      ]);
      progress[c.id] = { total: totalRes.count || 0, sent: sentRes.count || 0 };
    }));
    return progress;
  };

  useEffect(() => { load(); }, [user]);

  // La franja horaria y los topes cambian con el reloj: se recalcula la salud cada 5 min con la
  // pestaña visible (una sola RPC, sin tocar las métricas).
  useEffect(() => {
    if (!user) return;
    const t = setInterval(() => { if (!document.hidden) void reloadHealth(); }, 300_000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  // The reply rate must be over PEOPLE CONTACTED, not total emails (which include
  // follow-ups). `progressMap[id].sent` = campaign_leads already emailed = contacted
  // people — already computed (count-only), so we feed it as `contacted` with no extra
  // query and no SQL change needed. Falls back to the RPC's own contacted if progress
  // hasn't loaded yet.
  const metricsFor = (id: string) => {
    const base = metricsMap[id];
    if (!base) return base; // not loaded → component self-loads and computes contacted itself
    const ex = extraMap[id];
    // "replied" (la de siempre) mezcla autorrespuestas: con el desglose, repliedHuman/repliedAuto.
    const mm = ex ? { ...base, repliedHuman: ex.repliedHuman, repliedAuto: ex.repliedAuto, sentUnconfirmed: ex.sentUnconfirmed } : base;
    // Contactados = personas a las que ESTA campaña ha escrito, también las que ya se quitaron de
    // la campaña (20-10-2026): «Respondidos» cuenta sus respuestas, así que el % tiene que ir sobre
    // la misma gente. Con sólo los leads que siguen dentro, SEO Innova salía al 34 % (23 de 67) cuando
    // es 23 de 109. El mayor de los dos por si las métricas aún no han llegado.
    const c = progressMap[id]?.sent;
    const fromSends = Number((mm as { contacted?: unknown }).contacted) || 0;
    return c != null ? { ...mm, contacted: Math.max(c, fromSends) } : mm;
  };

  const handleCreate = async (mode: CreateMode, name: string, _kind: CreateKind) => {
    // `creating` evita que un doble clic cree dos campañas iguales.
    if (!user || !name.trim() || creating) return;
    setCreating(true);
    const { data, error } = await supabase.from("campaigns").insert({
      user_id: user.id, name: name.trim(), status: "draft",
    }).select().single();
    setCreating(false);
    if (error || !data) { toast.error(error?.message || "No se pudo crear la campaña"); return; }
    toast.success("Campaña creada");
    setShowCreate(false);
    // Se abre ya: en la Secuencia y, con «Que Funny la escriba», con la IA lista para escribirla.
    setCampaigns((prev) => [data as any, ...prev.filter((c) => c.id !== (data as any).id)]);
    setOpenWith({ id: (data as any).id, tab: "editor", command: mode === "ai" ? "generate" : null });
    setSelectedId((data as any).id);
    load();
  };

  const handleDuplicate = async (campaign: any) => {
    if (!user) return;
    const { data: newCamp, error } = await supabase.from("campaigns").insert({
      user_id: user.id, name: `${campaign.name} (copia)`, status: "draft",
      daily_limit: campaign.daily_limit, send_start_hour: campaign.send_start_hour,
      send_end_hour: campaign.send_end_hour, timezone: campaign.timezone,
      send_days: campaign.send_days, stop_on_reply: campaign.stop_on_reply,
      account_tags: campaign.account_tags,
    }).select().single();
    if (error) { toast.error(error.message); return; }

    // Copy steps with variants. La LECTURA también se comprueba: si falla, la copia saldría
    // sin pasos y se anunciaba "duplicada" igualmente.
    const { data: stps, error: stepsReadErr } = await supabase.from("campaign_steps").select("*").eq("campaign_id", campaign.id);
    if (stepsReadErr) { toast.error(`No se pudieron leer los pasos: ${stepsReadErr.message}`); load(); return; }
    if (stps?.length) {
      // Abort loudly: a half-copied campaign (no steps / no accounts) used to be
      // reported as "duplicated" and then failed to launch for no visible reason.
      const { error: stepsErr } = await supabase.from("campaign_steps").insert(
        stps.map((s: any) => ({
          campaign_id: newCamp.id, step_order: s.step_order,
          subject: s.subject, body: s.body, delay_days: s.delay_days,
          variants: s.variants, variants_off: s.variants_off ?? [], senders: s.senders ?? null,
        }))
      );
      if (stepsErr) { toast.error(`No se pudieron copiar los pasos: ${stepsErr.message}`); load(); return; }
    }

    // Copy account assignments
    const { data: accs, error: accsReadErr } = await supabase.from("campaign_accounts").select("account_id").eq("campaign_id", campaign.id);
    if (accsReadErr) { toast.error(`No se pudieron leer las cuentas: ${accsReadErr.message}`); load(); return; }
    if (accs?.length) {
      const { error: accErr } = await supabase.from("campaign_accounts").insert(
        accs.map((a: any) => ({ campaign_id: newCamp.id, account_id: a.account_id }))
      );
      if (accErr) { toast.error(`No se pudieron copiar las cuentas: ${accErr.message}`); load(); return; }
    }

    toast.success("Campaña duplicada");
    // La copia se queda en la misma carpeta que la original.
    const folderId = cf.folderOf[campaign.id];
    if (cf.available && folderId) void cf.move([newCamp.id], folderId, true);
    load();
  };

  /** Lo que le falta a la campaña para poder arrancar (cuentas, leads, mensajes). null = está lista. */
  const launchProblem = async (campaign: any): Promise<string | null> => {
    // Read account_tags FRESH from the DB. The in-memory campaign object comes
    // from the list load() and is NOT refreshed when the user changes the
    // sending accounts/tag in the Options tab (that saves to the DB directly),
    // so trusting campaign.account_tags here made a valid tag-only selection
    // fail launch with "Asigna al menos una cuenta…".
    // Cada comprobación es un COUNT (head:true): no se traen filas y, sobre todo, un fallo de
    // la consulta ya no se lee como "no hay cuentas/leads/pasos" (mensaje engañoso: lo que
    // pasaba era que no se pudo preguntar).
    const [freshRes, caRes, clRes, stRes] = await Promise.all([
      supabase.from("campaigns").select("account_tags").eq("id", campaign.id).single(),
      supabase.from("campaign_accounts").select("id", { count: "exact", head: true }).eq("campaign_id", campaign.id),
      supabase.from("campaign_leads").select("id", { count: "exact", head: true }).eq("campaign_id", campaign.id),
      supabase.from("campaign_steps").select("id", { count: "exact", head: true }).eq("campaign_id", campaign.id),
    ]);
    if (freshRes.error) return `No se pudo leer la campaña: ${freshRes.error.message}`;
    if (caRes.error) return `No se pudieron leer las cuentas asignadas: ${caRes.error.message}`;
    if (clRes.error) return `No se pudieron leer los leads: ${clRes.error.message}`;
    if (stRes.error) return `No se pudieron leer los pasos: ${stRes.error.message}`;

    // Cuentas directas o por tag, AUNQUE ahora no funcionen (15-10-2026): la campaña se puede
    // activar igual y empieza a enviar en cuanto alguna se reconecta (se avisa abajo).
    const accountTags: string[] = (freshRes.data?.account_tags as string[] | null) || [];
    let hasAccounts = (caRes.count || 0) > 0;
    if (!hasAccounts && accountTags.length > 0) {
      const { count, error: tagErr } = await supabase
        .from("email_accounts")
        .select("id", { count: "exact", head: true })
        .overlaps("tags", accountTags);
      if (tagErr) return `No se pudieron leer las cuentas del tag: ${tagErr.message}`;
      hasAccounts = (count || 0) > 0;
    }

    if (!hasAccounts) return "Asigna al menos una cuenta de email o un tag con cuentas";
    if (!(clRes.count || 0)) return "Asigna al menos un lead";
    if (!(stRes.count || 0)) return "Añade al menos un paso de email";
    return null;
  };

  // Programar: mismas comprobaciones que al lanzar (y el servidor las repite a la hora de arrancar).
  const handleSchedule = async (campaign: any, t: number): Promise<boolean> => {
    if (!user) return false;
    const problem = await launchProblem(campaign);
    if (problem) { toast.error(problem); return false; }
    const error = await saveStart(supabase as any, user.id, campaign.id, t);
    if (error) { toast.error(error); return false; }
    setStarts((m) => ({ ...(m || {}), [campaign.id]: { campaign_id: campaign.id, run_at: new Date(t).toISOString(), status: "scheduled", error: null } }));
    toast.success("Campaña programada", { description: `Empezará sola el ${longWhen(t, myZone())}.` });
    return true;
  };
  const handleCancelStart = async (campaign: any): Promise<boolean> => {
    const error = await cancelStart(supabase as any, campaign.id);
    if (error) { toast.error(error); return false; }
    setStarts((m) => { const next = { ...(m || {}) }; delete next[campaign.id]; return next; });
    toast.success("Programación quitada", { description: "La campaña ya no empezará sola." });
    return true;
  };

  // Con la pantalla abierta, cuando a la próxima le llega la hora se recarga: se ve pasar a «Activa».
  useEffect(() => {
    const due = Object.values(starts || {}).filter((s) => s.status === "scheduled").map((s) => Date.parse(s.run_at))
      .filter((t) => t > Date.now() - 5 * 60_000); // una atrasada de más no recarga en bucle
    if (!due.length) return;
    const wait = Math.max(20_000, Math.min(...due) + 65_000 - Date.now());
    if (wait > 86_400_000) return;
    const id = setTimeout(() => { void load(); }, wait);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [starts]);

  const handleStatusToggle = async (campaign: any) => {
    // Pausada por el administrador (Portal de Clientes): sólo él la reanuda. La base lo impide igual.
    if (campaign.admin_paused) { toast.error("Esta campaña está pausada por el administrador. Contacta con tu responsable de cuenta."); return; }
    const newStatus = campaign.status === "active" ? "paused" : "active";
    if (newStatus === "active") {
      const problem = await launchProblem(campaign);
      if (problem) { toast.error(problem); return; }
    }
    // Check the write: a rejected status change used to toast "activada" while the
    // campaign stayed paused (and the card flipped back on the next load()).
    const { error } = await supabase.from("campaigns").update({ status: newStatus }).eq("id", campaign.id);
    if (error) { toast.error(error.message); return; }
    toast.success(newStatus === "active" ? "Campaña activada" : "Campaña pausada");
    load();
  };

  const handleDelete = async (id: string) => {
    if (isCampaignRemoved(id)) return;
    const index = campaigns.findIndex((c) => c.id === id);
    const camp = index >= 0 ? campaigns[index] : null;
    // Se pregunta siempre (la papelera es un blanco pequeño); si está activa, se dice que deja de enviar.
    const ok = await confirm({
      title: `¿Eliminar la campaña «${camp?.name || id}»?`,
      description: "Se borra la campaña con su secuencia y sus leads de la campaña. No se puede deshacer."
        + (camp?.status === "active" ? "\n\nEstá activa: se dejará de enviar." : ""),
      cancelText: "Cancelar",
      confirmText: "Sí, eliminar",
      destructive: true,
    });
    if (!ok || isCampaignRemoved(id)) return;

    // Al momento: fuera de la lista (y del caché, para que una recarga no la pinte otra vez).
    markCampaignRemoved(id);
    setCampaigns((prev) => prev.filter((c) => c.id !== id));
    cacheSet("campaigns:list", (cacheGet<any[]>("campaigns:list") || []).filter((c) => c.id !== id));
    if (selectedId === id) setSelectedId(null);
    toast.success("Campaña eliminada");

    // El borrado real, detrás. Si falla, la campaña vuelve a su sitio y se dice por qué.
    const reason = await deleteCampaignOnServer(supabase, id);
    if (!reason) return;
    unmarkCampaignRemoved(id);
    if (camp) {
      setCampaigns((prev) => restoreCampaignAt(prev, camp, index));
      const cached = cacheGet<any[]>("campaigns:list");
      if (cached) cacheSet("campaigns:list", restoreCampaignAt(cached, camp, index));
    }
    toast.error(`No se pudo eliminar la campaña «${camp?.name || id}»: ${reason}`);
    // Pudo quedarse a medias (p. ej. sin pasos): se recarga para enseñar lo que hay de verdad.
    load();
  };

  // REMIX: fusiona la campaña `src` DENTRO de `dest`. Los mensajes de `src`
  // (base + variantes) se añaden como NUEVAS variantes a los steps de `dest`
  // (creando los steps que falten), todos sus leads se mueven a `dest`, y al
  // terminar al 100% se elimina `src`. Muestra progreso en cada fase.
  const runRemix = async (dest: any, src: any) => {
    if (!user || !dest || !src || dest.id === src.id) return;
    setRemixRunning(true);
    // supabase-js never throws on a failed query — it returns { error }. Every call
    // is checked here so a silent failure ABORTS before we delete the source (the
    // old code ignored all errors and deleted src regardless → permanent data loss).
    const must = <T,>(res: { data: T; error: any }, what: string): T => {
      if (res.error) throw new Error(`${what}: ${res.error.message || res.error}`);
      return res.data;
    };
    try {
      // 1) Verificando — cargamos steps de ambas
      setRemixProgress({ phase: "Verificando campañas…", current: 0, total: 0 });
      const srcSteps = must(await supabase.from("campaign_steps").select("*").eq("campaign_id", src.id).order("step_order"), "leer pasos origen") || [];
      const destSteps = must(await supabase.from("campaign_steps").select("*").eq("campaign_id", dest.id).order("step_order"), "leer pasos destino") || [];

      // 2) Mensajes → nuevas variantes en los steps de dest (crea steps faltantes).
      //    IDEMPOTENTE: no se añade un (subject,body) que ya exista en el step destino,
      //    así que reintentar el remix tras un fallo no duplica variantes.
      const steps = srcSteps;
      setRemixProgress({ phase: "Creando variantes con los mensajes…", current: 0, total: steps.length });
      const destByOrder = new Map<number, any>((destSteps || []).map((s: any) => [s.step_order, s]));
      const vkey = (v: any) => `${(v.subject || "").trim()} ${(v.body || "").trim()}`;
      let sdone = 0;
      for (const s of steps) {
        const msgs = [{ subject: s.subject || "", body: s.body || "" }, ...(Array.isArray(s.variants) ? s.variants : [])];
        const existing = destByOrder.get(s.step_order);
        if (existing) {
          const have = new Set<string>([vkey(existing), ...((Array.isArray(existing.variants) ? existing.variants : []).map(vkey))]);
          const fresh = msgs.filter((m) => !have.has(vkey(m)));
          if (fresh.length) {
            const merged = [...(Array.isArray(existing.variants) ? existing.variants : []), ...fresh];
            must(await supabase.from("campaign_steps").update({ variants: merged as any }).eq("id", existing.id).select("id"), "actualizar variantes");
          }
        } else {
          must(await supabase.from("campaign_steps").insert({
            campaign_id: dest.id, step_order: s.step_order, subject: s.subject, body: s.body,
            delay_days: s.delay_days, variants: (Array.isArray(s.variants) ? s.variants : []) as any, senders: s.senders ?? null,
          }).select("id"), "crear paso");
        }
        sdone++;
        setRemixProgress({ phase: "Creando variantes con los mensajes…", current: sdone, total: steps.length });
      }

      // 3) Cargar todos los leads de src CON su progreso (paginado, distinguiendo error de fin)
      setRemixProgress({ phase: "Cargando leads…", current: 0, total: 0 });
      const srcLeads: any[] = [];
      let offset = 0;
      while (true) {
        const rows = must(
          await supabase.from("campaign_leads")
            .select("lead_id, current_step, status, last_sent_at, assigned_account_id")
            .eq("campaign_id", src.id).order("id").range(offset, offset + 999),
          "leer leads origen",
        ) || [];
        srcLeads.push(...rows);
        if (rows.length < 1000) break;   // < page size ⇒ fin (un error habría lanzado arriba)
        offset += 1000;
      }

      // 3b) Exportar leads a dest CONSERVANDO su progreso (current_step/status/last_sent_at),
      //     para que un lead ya contactado o que respondió NO reciba el step 1 de nuevo.
      //     ignoreDuplicates: si el lead ya está en dest, se respeta su progreso allí.
      setRemixProgress({ phase: "Exportando leads…", current: 0, total: srcLeads.length });
      for (let i = 0; i < srcLeads.length; i += 500) {
        const batch = srcLeads.slice(i, i + 500);
        must(await supabase.from("campaign_leads").upsert(
          batch.map((r: any) => ({
            campaign_id: dest.id, lead_id: r.lead_id,
            current_step: r.current_step ?? 0,
            status: r.status ?? "pending",
            last_sent_at: r.last_sent_at ?? null,
            assigned_account_id: r.assigned_account_id ?? null,
          })),
          { onConflict: "campaign_id,lead_id", ignoreDuplicates: true }
        ).select("id"), "exportar leads");
        setRemixProgress({ phase: "Exportando leads…", current: Math.min(i + 500, srcLeads.length), total: srcLeads.length });
      }

      // 3c) Unir cuentas/tags (moverlo todo)
      const destTags: string[] = dest.account_tags || [];
      const mergedTags = Array.from(new Set([...destTags, ...((src.account_tags as string[]) || [])]));
      if (mergedTags.length !== destTags.length) {
        must(await supabase.from("campaigns").update({ account_tags: mergedTags }).eq("id", dest.id).select("id"), "unir tags");
      }
      const srcAccs = must(await supabase.from("campaign_accounts").select("account_id").eq("campaign_id", src.id), "leer cuentas origen") || [];
      const destAccs = must(await supabase.from("campaign_accounts").select("account_id").eq("campaign_id", dest.id), "leer cuentas destino") || [];
      const haveAcc = new Set((destAccs || []).map((a: any) => a.account_id));
      const newAccs = (srcAccs || []).filter((a: any) => !haveAcc.has(a.account_id));
      if (newAccs.length) {
        must(await supabase.from("campaign_accounts").insert(newAccs.map((a: any) => ({ campaign_id: dest.id, account_id: a.account_id }))).select("campaign_id"), "unir cuentas");
      }

      // 3d) SANITY antes de borrar: dest debe tener al menos tantos leads como movimos.
      const destLeadCount = (await supabase.from("campaign_leads").select("id", { count: "exact", head: true }).eq("campaign_id", dest.id)).count || 0;
      if (destLeadCount < srcLeads.length) {
        throw new Error(`verificación fallida (destino tiene ${destLeadCount} leads, se esperaban ≥ ${srcLeads.length}) — no se elimina el origen`);
      }

      // 4) Eliminar la campaña fusionada — SOLO si todo lo anterior terminó sin error.
      setRemixProgress({ phase: "Eliminando la campaña fusionada…", current: 0, total: 0 });
      must(await supabase.from("campaign_steps").delete().eq("campaign_id", src.id).select("id"), "borrar pasos origen");
      must(await supabase.from("campaign_accounts").delete().eq("campaign_id", src.id).select("campaign_id"), "borrar cuentas origen");
      must(await supabase.from("campaign_leads").delete().eq("campaign_id", src.id).select("id"), "borrar leads origen");
      must(await supabase.from("campaigns").delete().eq("id", src.id).select("id"), "borrar campaña origen");

      toast.success(`«${src.name}» fusionada en «${dest.name}» · ${srcLeads.length} leads · ${steps.length} pasos`);
      setRemixDest(null);
      setRemixProgress(null);
      if (selectedId === src.id) setSelectedId(null);
      await load();
    } catch (e: any) {
      toast.error(`Remix cancelado (no se borró nada): ${e?.message || e}`);
      setRemixProgress(null);
    } finally {
      setRemixRunning(false);
    }
  };

  if (loading) return <div className="flex items-center justify-center py-20"><div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" /></div>;

  const selectedCampaign = campaigns.find(c => c.id === selectedId);

  // Campaign detail view
  if (selectedCampaign) {
    const status = statusConfig[selectedCampaign.status] || statusConfig.draft;
    return (
      <CampaignDetail
        campaign={selectedCampaign}
        nameSlot={<EditableCampaignName campaign={selectedCampaign} onSaved={load} compact />}
        metrics={metricsFor(selectedCampaign.id)}
        health={healthMap[selectedCampaign.id] ?? null}
        rawMetrics={metricsMap[selectedCampaign.id]}
        progress={progressMap[selectedCampaign.id] ?? null}
        initialTab={openWith?.id === selectedCampaign.id ? openWith.tab : undefined}
        initialCommand={openWith?.id === selectedCampaign.id ? openWith.command : null}
        metricsError={metricsError}
        onRetryMetrics={() => { void reloadMetrics(); }}
        onBack={() => { setSelectedId(null); setOpenWith(null); }}
        onToggleStatus={() => handleStatusToggle(selectedCampaign)}
        start={starts?.[selectedCampaign.id] ?? null}
        onSchedule={starts ? (t) => handleSchedule(selectedCampaign, t) : undefined}
        onCancelStart={() => handleCancelStart(selectedCampaign)}
        onMetricsStale={() => { void reloadMetrics(undefined, true); }}
        onChanged={() => { void load(); }}
      />
    );
  }

  // «Crear campaña» y, sin campañas todavía, el propio selector del diseño hace de pantalla vacía.
  if (showCreate || (campaigns.length === 0 && !loadError)) {
    return (
      <CampaignCreateChooser
        creating={creating}
        onCreate={(mode, name, kind) => { void handleCreate(mode, name, kind); }}
        onBack={campaigns.length ? () => setShowCreate(false) : undefined}
      />
    );
  }

  // Móvil: tarjetas agrupadas por carpeta.
  const cardFolders = folderActions?.folders ?? [];
  const cardGroups = groupByFolder<any>(campaigns, cardFolders, cf.folderOf);
  const renderCard = (campaign: any) => {
    const status = statusConfig[campaign.status] || statusConfig.draft;
    return (
      <Card key={campaign.id} data-tour="campaign-row" data-campaign-id={campaign.id} className="hover:shadow-raised transition-shadow cursor-pointer" onClick={() => setSelectedId(campaign.id)}>
        <CardContent className="p-3 sm:p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-semibold text-[15px] line-clamp-2 break-words">{campaign.name}</h3>
                <Badge variant={status.variant} className="text-[10.5px] font-semibold">{status.label}</Badge>
                <StartLabel campaign={campaign} start={starts?.[campaign.id]} />
                <CampaignHealthChip reason={campaignHealthReason(campaign.status, healthMap[campaign.id])} compact />
                {(() => {
                  const mgr = (campaign as any).manager_id ? managers.find((m) => m.id === (campaign as any).manager_id) : null;
                  return mgr ? (
                    <span className="inline-flex items-center gap-1.5 rounded-full border py-0.5 pl-0.5 pr-2 text-[10.5px] font-semibold whitespace-nowrap bg-[color-mix(in_srgb,var(--mgr)_9%,transparent)] border-[color-mix(in_srgb,var(--mgr)_22%,transparent)] text-[color:var(--mgr)] dark:bg-[color-mix(in_srgb,var(--mgr)_22%,transparent)] dark:border-[color-mix(in_srgb,var(--mgr)_42%,transparent)] dark:text-[color:color-mix(in_srgb,var(--mgr)_70%,white)]"
                      style={{ "--mgr": mgr.color } as any}
                      title={"Responsable: " + mgr.name}>
                      <span className="flex items-center justify-center rounded-full text-[9px] font-bold text-white" style={{ backgroundColor: mgr.color, width: 16, height: 16 }}>
                        {mgr.name.charAt(0).toUpperCase()}
                      </span>
                      {mgr.name}
                    </span>
                  ) : null;
                })()}
              </div>
              <p className="text-[13px] text-muted-foreground mt-1">
                {new Date(campaign.created_at).toLocaleDateString("es")}
              </p>
            </div>
            {/* Progress ring — how far the campaign has gone (leads emailed / total) */}
            {(progressMap[campaign.id]?.total ?? 0) > 0 && (
              <CampaignProgressRing sent={progressMap[campaign.id].sent} total={progressMap[campaign.id].total} />
            )}
            {/* h-9/w-9 = 36px tap target on touch, plus a spoken name for each
                icon-only button (they were unlabelled squares to a screen reader). */}
            <div className="flex items-center shrink-0" onClick={e => e.stopPropagation()}>
              <Button variant="ghost" size="icon" className="h-9 w-9" aria-label={campaign.status === "active" ? `Pausar la campaña ${campaign.name}` : `Activar la campaña ${campaign.name}`} title={campaign.status === "active" ? "Pausar" : "Activar"} onClick={() => handleStatusToggle(campaign)}>
                {campaign.status === "active" ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
              </Button>
              <Button variant="ghost" size="icon" className="h-9 w-9 hidden sm:flex" aria-label={`Duplicar la campaña ${campaign.name}`} title="Duplicar" onClick={() => handleDuplicate(campaign)}>
                <Copy className="h-3.5 w-3.5" />
              </Button>
              <Button variant="ghost" size="icon" className="h-9 w-9" aria-label={`Remix — fusionar otra campaña en ${campaign.name}`} title="Remix — fusionar otra campaña aquí" onClick={() => setRemixDest(campaign)}>
                <Shuffle className="h-3.5 w-3.5 text-primary" />
              </Button>
              {folderActions && (
                <MoveToFolderMenu campaignIds={[campaign.id]} actions={folderActions}>
                  <Button variant="ghost" size="icon" className="h-9 w-9" aria-label={`Mover a una carpeta la campaña ${campaign.name}`} title="Mover a carpeta">
                    <MoveIcon className="h-3.5 w-3.5" />
                  </Button>
                </MoveToFolderMenu>
              )}
              <Button variant="ghost" size="icon" className="h-9 w-9" aria-label={`Eliminar la campaña ${campaign.name}`} title="Eliminar" onClick={() => handleDelete(campaign.id)}>
                <Trash2 className="h-3.5 w-3.5 text-destructive" />
              </Button>
            </div>
          </div>
          {/* Inline metrics */}
          <div className="mt-3 border-t border-border pt-3">
            <CampaignMetricsInline campaignId={campaign.id} metrics={metricsFor(campaign.id)} />
          </div>
        </CardContent>
      </Card>
    );
  };

  // Campaign list view
  return (
    <div className="fc-root fc-view space-y-5">
      <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
        <div>
          <h1 style={{ margin: 0, fontSize: 28, fontWeight: 700, letterSpacing: "-.02em", display: "flex", alignItems: "center", gap: 10 }}>Campañas</h1>
          <div style={{ fontSize: 15, color: "var(--dk-f-71717a)", marginTop: 2 }}>Todas tus campañas de email y sus resultados en un sitio</div>
        </div>
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        {folderActions && (
          <button type="button" className="fc-add" style={{ padding: "11px 16px", fontSize: 15 }} onClick={() => folderActions.onNew([])} title="Agrupa campañas y mira sus cifras sumadas">
            <FolderPlus className="h-[17px] w-[17px]" /> Crear carpeta
          </button>
        )}
        <button type="button" className="fc-btn" onClick={() => setShowCreate(true)}>
          <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg>
          Crear campaña
        </button>
        </div>
      </div>

      {loadError && (
        <Card className="border-destructive/30 bg-destructive/5">
          <CardContent className="flex flex-wrap items-center justify-between gap-3 p-4">
            <p className="flex items-center gap-2 text-[14px] font-medium text-destructive">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              No se pudieron cargar tus campañas. Tus datos siguen ahí; ha fallado la consulta.
            </p>
            <Button size="sm" variant="outline" className="gap-1.5" onClick={() => { setLoadError(null); load(); }}>
              <RefreshCw className="h-3.5 w-3.5" /> Reintentar
            </Button>
          </CardContent>
        </Card>
      )}

      {metricsError && campaigns.length > 0 && (
        <RetryNotice what="las métricas de las campañas" error={metricsError} onRetry={() => { void reloadMetrics(); }} stale={Object.keys(metricsMap).length > 0} />
      )}

      {campaigns.length === 0 ? null : (
        <>
        {/* Desktop (≥ md): Smartlead-style table. Mobile keeps the cards below. */}
        <div className="hidden md:block">
          <CampaignsTable
            campaigns={campaigns}
            managers={managers}
            clients={clients}
            progressMap={progressMap}
            metricsFor={metricsFor}
            bounceBreakdownFor={(id) => bounceMap[id] ?? null}
            healthFor={(id) => healthMap[id] ?? null}
            onSelect={setSelectedId}
            onToggleStatus={handleStatusToggle}
            starts={starts}
            onDuplicate={handleDuplicate}
            onRemix={(c) => setRemixDest(c)}
            onDelete={handleDelete}
            onReload={load}
            folderActions={folderActions}
          />
        </div>
        <div className="space-y-3 md:hidden">
          {cardFolders.map((f) => {
            const inside = cardGroups.byFolder[f.id];
            const open = openFolders.has(f.id);
            const totals = folderTotals(inside, metricsFor, progressMap);
            const Icon = open ? FolderOpen : Folder;
            return (
              <div key={f.id} className="space-y-3">
                <Card data-folder-id={f.id}>
                  <CardContent className="p-3 sm:p-5">
                    <div className="flex items-center gap-1">
                      <button type="button" className="flex min-w-0 flex-1 items-center gap-2.5 py-1 text-left" aria-expanded={open} aria-label={`${open ? "Cerrar" : "Abrir"} la carpeta ${f.name}`} onClick={() => toggleFolder(f.id)}>
                        <ChevronRight className={`h-4 w-4 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-90" : ""}`} />
                        <Icon className="h-[22px] w-[22px] shrink-0" style={{ color: f.color, fill: f.color, fillOpacity: 0.16 }} />
                        <span className="min-w-0">
                          <span className="block truncate text-[15px] font-semibold">{f.name}</span>
                          <span className="block text-[13px] text-muted-foreground">
                            {inside.length === 0 ? "Vacía" : `${inside.length} ${inside.length === 1 ? "campaña" : "campañas"} · ${totals.leads} leads`}
                          </span>
                        </span>
                      </button>
                      <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0" aria-label={`Editar la carpeta ${f.name}`} onClick={() => folderActions?.onEdit(f)}>
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button variant="ghost" size="icon" className="h-9 w-9 shrink-0" aria-label={`Eliminar la carpeta ${f.name}`} onClick={() => folderActions?.onDelete(f)}>
                        <Trash2 className="h-3.5 w-3.5 text-destructive" />
                      </Button>
                    </div>
                    <div className="mt-3 border-t border-border pt-3">
                      <CampaignMetricsInline metrics={totals.metrics} />
                    </div>
                  </CardContent>
                </Card>
                {open && inside.length > 0 && (
                  <div className="space-y-3 border-l-[3px] pl-3" style={{ borderColor: f.color }}>
                    {inside.map(renderCard)}
                  </div>
                )}
              </div>
            );
          })}
          {cardGroups.loose.map(renderCard)}
        </div>
        </>
      )}

      <FolderDialog
        open={!!folderDialog}
        folder={folderDialog?.folder ?? null}
        count={folderDialog?.ids.length ?? 0}
        onClose={() => setFolderDialog(null)}
        onSave={async (name, color) => (folderDialog?.folder
          ? cf.update(folderDialog.folder.id, name, color)
          : !!(await cf.create(name, color, folderDialog?.ids)))}
      />

      {/* Remix dialog */}
      <Dialog open={!!remixDest} onOpenChange={(o) => { if (!remixRunning && !o) { setRemixDest(null); setRemixProgress(null); } }}>
        <DialogContent className="max-w-md" onInteractOutside={(e) => { if (remixRunning) e.preventDefault(); }}>
          <DialogHeader>
            <DialogTitle className="font-display tracking-[-0.03em] flex items-center gap-2">
              <Shuffle className="h-4 w-4 text-primary" /> Remix — fusionar en «{remixDest?.name}»
            </DialogTitle>
          </DialogHeader>
          {!remixRunning ? (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">
                Elige una campaña. Sus mensajes se añadirán como <strong>nuevas variantes</strong> a los pasos de esta,
                todos sus <strong>leads</strong> se moverán aquí y, al terminar, <strong>esa campaña se eliminará</strong>.
              </p>
              <div className="space-y-1.5 max-h-72 overflow-auto">
                {campaigns.filter((c) => c.id !== remixDest?.id).map((c) => {
                  const st = statusConfig[c.status] || statusConfig.draft;
                  return (
                    <button
                      key={c.id}
                      onClick={() => runRemix(remixDest, c)}
                      className="w-full text-left rounded-md border border-border/60 p-3 hover:bg-muted/50 hover:border-primary/40 transition-colors flex items-center justify-between gap-2"
                    >
                      <span className="font-semibold text-[15px] truncate">{c.name}</span>
                      <Badge variant={st.variant} className="text-[10.5px] font-semibold shrink-0">{st.label}</Badge>
                    </button>
                  );
                })}
                {campaigns.filter((c) => c.id !== remixDest?.id).length === 0 && (
                  <p className="text-sm text-muted-foreground py-4 text-center">No hay otras campañas para fusionar.</p>
                )}
              </div>
            </div>
          ) : (
            <div className="space-y-3 py-3">
              <div className="flex items-center gap-2 text-sm font-medium">
                <Loader2 className="h-4 w-4 animate-spin text-primary" /> {remixProgress?.phase || "Procesando…"}
              </div>
              {remixProgress && remixProgress.total > 0 ? (
                <>
                  <Progress value={(remixProgress.current / Math.max(remixProgress.total, 1)) * 100} />
                  <p className="text-xs text-muted-foreground text-right font-mono">{remixProgress.current} / {remixProgress.total}</p>
                </>
              ) : (
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
                  <div className="h-full w-1/3 animate-pulse rounded-full bg-primary" />
                </div>
              )}
              <p className="text-[11px] text-muted-foreground">No cierres esta ventana — la campaña se eliminará solo cuando todo esté al 100%.</p>
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
