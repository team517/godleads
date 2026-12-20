import { useState, useEffect, useRef, useCallback } from "react";
import { findEmailStatusColumn, rowEmailStatus } from "@/lib/email-status";
import { importInChunks } from "@/lib/lead-import-rows";
import { Button } from "@/components/ui/button";

import { useProfile } from "@/contexts/ProfileContext";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Progress } from "@/components/ui/progress";
import { Plus, Upload, Search, Users, Trash2, FolderPlus, Folder, Loader2, ShieldCheck, ShieldBan, ChevronDown, ChevronLeft, ChevronRight, Columns3, Check, MoreHorizontal, X } from "lucide-react";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { supabase } from "@/integrations/supabase/client";
import { addManualLead, blockedMessage } from "@/lib/manual-lead";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { useConfirm } from "@/hooks/useConfirm";
import { Checkbox } from "@/components/ui/checkbox";
import { ScrollArea } from "@/components/ui/scroll-area";
import { parseCSVToObjects } from "@/lib/csv-parser";
import { useVerification } from "@/contexts/VerificationContext";
import { Link, useSearchParams } from "react-router-dom";
import { useSubscription } from "@/contexts/SubscriptionContext";
import { LeadFinderInner } from "@/pages/LeadFinder";
import { cacheGet, cacheSet } from "@/lib/instant-cache";
import { normalizeLeadQuery } from "@/lib/campaign-metrics";
import { applyInChunks } from "@/lib/bulk-apply";
import { leadsCountKey, needsRecount } from "@/lib/leads-paging";
import { COSTE_VERIFICAR, fmtNum, openCoinStore, useCoinStatus } from "@/lib/coins";
import { ALL_COLS, COLUMNS, ContactsTable, DEFAULT_COLS, type ColKey } from "@/components/leads/ContactsTable";
import { EMPTY_ACTIVITY, type LeadActivity } from "@/lib/lead-score";
import { LeadsTopTabs, useAppHref } from "@/components/leads/LeadsChrome";
import { AddToCampaignDialog, ContactDrawer, type DrawerLead } from "@/components/leads/LeadDrawer";

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const DOMAIN_RE = /^[a-z0-9.-]+\.[a-z]{2,}$/;

// Accepts "lead@empresa.com" (email), "empresa.com" or "@empresa.com" (domain).
function parseRemoveInput(raw: string): { value: string; isDomain: boolean } | null {
  const v = raw.trim().toLowerCase();
  if (!v) return null;
  if (v.startsWith("@")) { const d = v.slice(1); return DOMAIN_RE.test(d) ? { value: d, isDomain: true } : null; }
  if (v.includes("@")) return EMAIL_RE.test(v) ? { value: v, isDomain: false } : null;
  return DOMAIN_RE.test(v) ? { value: v, isDomain: true } : null;
}

const FINAL_VERIFICATION_STATUSES = new Set(["valid", "risky", "invalid"]);

const isLeadPendingVerification = (verificationStatus: string | null | undefined) => {
  const s = typeof verificationStatus === "string" ? verificationStatus.trim().toLowerCase() : "";
  return !FINAL_VERIFICATION_STATUSES.has(s);
};

export default function Leads() {
  const { user } = useAuth();
  const confirm = useConfirm();
  const { profile, refreshProfile } = useProfile();
  const { verifying, progress: verifyProgress, startVerification } = useVerification();
  // Monedas (13-11-2026): verificar cuesta 1 moneda por correo; el saldo lo da el servidor.
  const { status: coinSt, refresh: refreshCoinSt } = useCoinStatus();
  useEffect(() => { if (!verifying) void refreshCoinSt(); }, [verifying, refreshCoinSt]);
  // Instant re-entry: seed from session cache (default view), refresh in background.
  const [leads, setLeads] = useState<any[]>(() => cacheGet<any>("leads:first")?.leads || []);
  const [lists, setLists] = useState<any[]>(() => cacheGet<any>("leads:first")?.lists || []);
  const [loading, setLoading] = useState(() => !cacheGet<any>("leads:first"));
  const [searchParams, setSearchParams] = useSearchParams();
  // Pestañas (17-12-2026): «Mis contactos» y «Buscar» (buscador de Instantly). «Buscar» solo la
  // ven los admins y las cuentas con el buscador activado; la pestaña va en la URL (?tab=buscar).
  const { isAdmin } = useSubscription();
  // En desarrollo, ?dev_buscador=1 enseña la pestaña sin sesión (vista /_diseno/contactos-pagina); en producción no existe.
  const canFind = isAdmin || !!profile.lead_finder_enabled || (import.meta.env.DEV && searchParams.get("dev_buscador") === "1");
  const tab: "mis" | "buscar" = canFind && searchParams.get("tab") === "buscar" ? "buscar" : "mis";
  const setTab = (t: "mis" | "buscar") => setSearchParams((prev) => {
    const next = new URLSearchParams(prev);
    if (t === "buscar") next.set("tab", "buscar"); else next.delete("tab");
    return next;
  }, { replace: true });
  const [search, setSearch] = useState(searchParams.get("q") || "");
  // Búsqueda en el SERVIDOR, en toda la cuenta: también los leads que sólo viven dentro de una
  // campaña (is_campaign_only); desde el 15-12-2026 esta pantalla los lista también. null = no se está buscando.
  const SEARCH_LIMIT = 100;
  const [serverResults, setServerResults] = useState<any[] | null>(null);
  const [searchTotal, setSearchTotal] = useState(0);
  const [searching, setSearching] = useState(false);
  const [searchTick, setSearchTick] = useState(0);
  const searchSeq = useRef(0);
  const [showAdd, setShowAdd] = useState(false);
  const [adding, setAdding] = useState(false);
  const [showList, setShowList] = useState(false);
  const [showMoveDialog, setShowMoveDialog] = useState(false);
  const [form, setForm] = useState({ email: "", first_name: "", last_name: "", company: "", list_id: "" });
  const [listName, setListName] = useState("");
  // ?lista=… abre esa carpeta (p. ej. los leads que salen de un procesamiento).
  const [activeList, setActiveList] = useState<string | null>(() => searchParams.get("lista"));
  const [selectedLeads, setSelectedLeads] = useState<Set<string>>(new Set());
  const [moveTargetList, setMoveTargetList] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const [totalCount, setTotalCount] = useState(0);
  // Tarjetas de arriba (una RPC con cada recuento) y columnas visibles (se recuerdan en este navegador).
  const [kpis, setKpis] = useState<{ total: number; quality: number; companies: number; valid: number } | null>(() => cacheGet<any>("leads:kpis") || null);
  // Columnas del diseño (18-12-2026): clave nueva para que todos estrenen las columnas de «Resultados».
  const [visibleCols, setVisibleCols] = useState<ColKey[]>(() => {
    try { const v = JSON.parse(localStorage.getItem("leads:cols:v2") || "null"); return Array.isArray(v) && v.length ? v.filter((k: string) => (ALL_COLS as string[]).includes(k)) : DEFAULT_COLS; } catch { return DEFAULT_COLS; }
  });
  const toggleCol = (k: ColKey) => setVisibleCols((cs) => { const n = cs.includes(k) ? cs.filter((c) => c !== k) : ALL_COLS.filter((c) => c === k || cs.includes(c)); localStorage.setItem("leads:cols:v2", JSON.stringify(n)); return n; });
  // Ficha del contacto (panel lateral) y «Añadir a campaña».
  const [drawerLead, setDrawerLead] = useState<DrawerLead | null>(null);
  const [campaignIds, setCampaignIds] = useState<string[] | null>(null);
  const appHref = useAppHref();
  const [page, setPage] = useState(0);
  const PAGE_SIZE = 100;
  const [deleting, setDeleting] = useState(false);

  // Eliminar / bloquear por email o dominio
  const [showRemove, setShowRemove] = useState(false);
  const [removeInput, setRemoveInput] = useState("");
  const [removeBlock, setRemoveBlock] = useState(true);
  const [removeMatch, setRemoveMatch] = useState<number | null>(null);
  const [removeSearching, setRemoveSearching] = useState(false);
  const [removing, setRemoving] = useState(false);
  const removeParsed = parseRemoveInput(removeInput);

  const searchRemoveMatches = async () => {
    if (!user || !removeParsed) return;
    setRemoveSearching(true);
    setRemoveMatch(null);
    let q = supabase.from("leads").select("id", { count: "exact", head: true }).eq("user_id", user.id);
    q = removeParsed.isDomain ? q.ilike("email", `%@${removeParsed.value}`) : q.eq("email", removeParsed.value);
    const { count } = await q;
    setRemoveMatch(count || 0);
    setRemoveSearching(false);
  };

  const doRemove = async () => {
    if (!user || !removeParsed) return;
    setRemoving(true);
    try {
      const { data, error } = await (supabase as any).rpc("delete_leads_by_match", { p_value: removeParsed.value, p_is_domain: removeParsed.isDomain });
      if (error) throw error;
      const deleted = typeof data === "number" ? data : 0;
      if (removeBlock) {
        const { error: bErr } = await supabase.from("blocklist").upsert(
          { user_id: user.id, entry_type: removeParsed.isDomain ? "domain" : "email", value: removeParsed.value },
          { onConflict: "user_id,entry_type,value", ignoreDuplicates: true },
        );
        if (bErr) throw bErr;
      }
      const label = removeParsed.isDomain ? `@${removeParsed.value}` : removeParsed.value;
      toast.success(`${deleted.toLocaleString()} lead(s) de ${label} eliminados de todas las campañas${removeBlock ? " y bloqueados" : ""}.`);
      setShowRemove(false);
      setRemoveInput(""); setRemoveMatch(null); setRemoveBlock(true);
      setPage(0);
      load();
    } catch (e: any) {
      toast.error(e.message || "No se pudo eliminar");
    }
    setRemoving(false);
  };

  const [showVerify, setShowVerify] = useState(false);
  const [unverifiedTotalCount, setUnverifiedTotalCount] = useState(0);
  const [loadingUnverifiedCount, setLoadingUnverifiedCount] = useState(false);
  const [verifyAfterImport, setVerifyAfterImport] = useState(false);

  // CSV review state
  const [csvHeaders, setCsvHeaders] = useState<string[]>([]);
  const [csvRows, setCsvRows] = useState<Record<string, string>[]>([]);
  const [csvDeselected, setCsvDeselected] = useState<Set<number>>(new Set());
  const [showCsvReview, setShowCsvReview] = useState(false);
  const [csvImporting, setCsvImporting] = useState(false);
  const [csvParsing, setCsvParsing] = useState(false);
  const [csvPage, setCsvPage] = useState(0);
  const CSV_PAGE_SIZE = 100;
  const [importProgress, setImportProgress] = useState({ current: 0, total: 0, active: false });
  const [parseProgress, setParseProgress] = useState({ current: 0, total: 0, active: false });

  // Para qué (usuario, carpeta) se contó la última vez: pasar de página no vuelve a contar.
  const countedKeyRef = useRef<string | null>(null);

  /** `recount`: contar el total exacto y los leads de cada carpeta (caro con muchos leads). Por
   *  defecto sí — toda llamada tras un cambio (alta, borrado, importación) cuenta de nuevo; sólo
   *  el cambio de página (el efecto de abajo) lo salta cuando ya se contó para esta carpeta. */
  const load = async (opts?: { recount?: boolean }) => {
    // Vistas de desarrollo sin sesión (/_diseno/app/…): enseñar la pantalla vacía en vez del spinner.
    if (!user) { if (import.meta.env.DEV && window.location.pathname.startsWith("/_diseno")) setLoading(false); return; }
    const recount = opts?.recount !== false;
    const key = leadsCountKey(user.id, activeList);
    setSearchTick((t) => t + 1);
    const from = page * PAGE_SIZE;
    const to = from + PAGE_SIZE - 1;

    let query = supabase
      .from("leads")
      .select("*, lead_lists(name)", recount ? { count: "exact" as const } : undefined)
      .eq("user_id", user.id);
    if (activeList) query = query.eq("list_id", activeList);
    query = query.order("created_at", { ascending: false }).range(from, to);

    const [leadsRes, listsRes] = await Promise.all([
      query,
      recount ? supabase.from("lead_lists").select("*, leads(count)").eq("user_id", user.id) : Promise.resolve(null),
    ]);
    // Si la consulta falla (token caducado, red), se conserva lo que hay: vaciar la lista y
    // cachearla vacía hacía creer al usuario que había perdido sus leads.
    if (leadsRes.error) { setLoading(false); return; }
    setLeads(leadsRes.data || []);
    let listsNow = lists;
    if (recount) {
      setTotalCount(leadsRes.count || 0);
      countedKeyRef.current = key;
      void (supabase as any).rpc("leads_kpis", { p_list_id: activeList || null }).then(({ data }: { data: any[] | null }) => {
        const r = data?.[0]; if (!r) return;
        const k = { total: Number(r.total), quality: Number(r.quality), companies: Number(r.companies), valid: Number(r.valid) };
        setKpis(k); cacheSet("leads:kpis", k);
      });
      if (listsRes && !listsRes.error) { listsNow = listsRes.data || []; setLists(listsNow); }
    }
    // Cache only the default entry view (first page, all lists) for instant re-entry.
    if (page === 0 && !activeList) cacheSet("leads:first", { leads: leadsRes.data || [], lists: listsNow });
    setLoading(false);
  };

  useEffect(() => {
    load({ recount: needsRecount(countedKeyRef.current, leadsCountKey(user?.id, activeList), false) });
  }, [user, page, activeList]);

  useEffect(() => {
    const q = normalizeLeadQuery(search);
    if (!user || !q) { searchSeq.current++; setServerResults(null); setSearching(false); return; }
    const mine = ++searchSeq.current;
    setSearching(true);
    const t = setTimeout(async () => {
      const { data, error } = await (supabase as any).rpc("search_my_leads", { p_q: q, p_limit: SEARCH_LIMIT, p_offset: 0 });
      if (mine !== searchSeq.current) return; // llegó tarde: ya se está buscando otra cosa
      setSearching(false);
      // Si el servidor falla se cae al filtro local de siempre, nunca a una lista vacía engañosa.
      if (error || !Array.isArray(data)) { setServerResults(null); return; }
      setSearchTotal(Number(data[0]?.total || 0));
      setServerResults(data.map((r: any) => ({ ...r, lead_lists: r.list_name ? { name: r.list_name } : null })));
    }, 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [search, user, searchTick]);

  const fetchUnverifiedCount = useCallback(async () => {
    if (!user) return 0;
    let q = supabase
      .from("leads")
      .select("id", { count: "exact", head: true })
      .eq("user_id", user.id);
    if (activeList) q = q.eq("list_id", activeList);
    q = q.or("verification_status.is.null,verification_status.not.in.(valid,risky,invalid)");
    const { count } = await q;
    return count || 0;
  }, [user, activeList]);

  const openVerifyDialog = useCallback(async () => {
    setShowVerify(true);
    setLoadingUnverifiedCount(true);
    try {
      const count = await fetchUnverifiedCount();
      setUnverifiedTotalCount(count);
    } catch {
      setUnverifiedTotalCount(0);
    } finally {
      setLoadingUnverifiedCount(false);
    }
  }, [fetchUnverifiedCount]);

  const handleAddLead = async () => {
    // `adding` evita que un doble clic inserte el mismo lead dos veces.
    if (!user || !form.email.trim() || adding) return;
    const email = form.email.trim().toLowerCase();
    if (!EMAIL_RE.test(email)) { toast.error("Email no válido"); return; }
    const custom_fields: Record<string, string> = {};
    if (form.first_name.trim()) custom_fields.first_name = form.first_name.trim();
    if (form.last_name.trim()) custom_fields.last_name = form.last_name.trim();
    if (form.company.trim()) custom_fields.company = form.company.trim();

    setAdding(true);
    const res = await addManualLead(user.id, email, custom_fields, { list_id: form.list_id || null });
    setAdding(false);
    // Antes decía "Lead añadido" aunque Bloqueados lo hubiera descartado.
    if (res.kind === "blocked") { toast.error(blockedMessage(email, res.by)); return; }
    if (res.kind === "error") { toast.error(res.message); return; }
    toast.success("Lead añadido");
    setShowAdd(false);
    setForm({ email: "", first_name: "", last_name: "", company: "", list_id: "" });
    load();
  };

  const handleCreateList = async () => {
    if (!user || !listName.trim()) return;
    const { error } = await supabase.from("lead_lists").insert({ user_id: user.id, name: listName.trim() });
    if (error) { toast.error(error.message); return; }
    toast.success("Lista creada");
    setShowList(false);
    setListName("");
    load();
  };

  const handleDeleteList = async (listId: string) => {
    const list = lists.find((l) => l.id === listId);
    const ok = await confirm({
      title: "Eliminar lista",
      description: `¿Eliminar la lista "${list?.name || listId}"? Sus contactos no se borran: quedan en «Todas las listas», sin lista.`,
      confirmText: "Eliminar",
      destructive: true,
    });
    if (!ok) return;
    // Unassign leads first. Both writes are checked: a failed unassign used to
    // leave the leads pointing at a deleted list while toasting success.
    const { error: unassignErr } = await supabase.from("leads").update({ list_id: null }).eq("list_id", listId);
    if (unassignErr) { toast.error(`No se pudo vaciar la lista: ${unassignErr.message}`); return; }
    const { error } = await supabase.from("lead_lists").delete().eq("id", listId);
    if (error) { toast.error(`No se pudo eliminar la lista: ${error.message}`); load(); return; }
    if (activeList === listId) setActiveList(null);
    toast.success("Lista eliminada");
    load();
  };

  // Store full parsed data in a ref to avoid massive React state re-renders
  const parsedRowsRef = useRef<Record<string, string>[]>([]);

  const handleCSV = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;
    setCsvParsing(true);
    setParseProgress({ current: 0, total: 0, active: true });

    // Read as ArrayBuffer and transfer to worker (zero-copy, no memory duplication)
    const reader = new FileReader();
    reader.onload = (ev) => {
      const buffer = ev.target?.result as ArrayBuffer;
      const worker = new Worker(new URL("@/lib/csv-worker.ts", import.meta.url), { type: "module" });
      const allRows: Record<string, string>[] = [];
      let headers: string[] = [];
      // Throttle progress updates to max 1 per 200ms to avoid flooding React with re-renders
      let lastProgressUpdate = 0;
      let pendingProgress: { current: number; total: number } | null = null;
      let rafId: number | null = null;

      const flushProgress = () => {
        if (pendingProgress) {
          setParseProgress({ ...pendingProgress, active: true });
          pendingProgress = null;
        }
        rafId = null;
      };

      worker.onmessage = (msg) => {
        const data = msg.data;
        if (data.type === "error") {
          worker.terminate();
          if (rafId) cancelAnimationFrame(rafId);
          setCsvParsing(false);
          setParseProgress({ current: 0, total: 0, active: false });
          toast.error(data.error);
        } else if (data.type === "headers") {
          headers = data.headers;
          setParseProgress({ current: 0, total: data.totalRawRows, active: true });
        } else if (data.type === "chunk") {
          // Use Array.prototype.push with apply to avoid spread overhead on large arrays
          for (let j = 0; j < data.rows.length; j++) allRows.push(data.rows[j]);
          // Throttle UI updates — batch with requestAnimationFrame
          const now = performance.now();
          pendingProgress = { current: data.processed, total: data.total };
          if (now - lastProgressUpdate > 200) {
            lastProgressUpdate = now;
            if (rafId) cancelAnimationFrame(rafId);
            rafId = requestAnimationFrame(flushProgress);
          }
        } else if (data.type === "done") {
          worker.terminate();
          if (rafId) cancelAnimationFrame(rafId);
          setCsvParsing(false);
          setParseProgress({ current: 0, total: 0, active: false });
          if (!allRows.length) { toast.error("No se encontraron leads con email válido"); return; }
          parsedRowsRef.current = allRows;
          setCsvHeaders(headers);
          // Only keep first 500 in state for preview rendering
          setCsvRows(allRows.slice(0, 500));
          setCsvDeselected(new Set());
          setCsvPage(0);
          setShowCsvReview(true);
        }
      };
      worker.onerror = () => { worker.terminate(); if (rafId) cancelAnimationFrame(rafId); setCsvParsing(false); setParseProgress({ current: 0, total: 0, active: false }); toast.error("Error al procesar el CSV"); };
      // Transfer the ArrayBuffer (zero-copy) instead of copying a string
      worker.postMessage(buffer, [buffer]);
    };
    reader.readAsArrayBuffer(file);
    if (fileRef.current) fileRef.current.value = "";
  };

  const confirmCsvImport = async () => {
    if (!user) return;
    setCsvImporting(true);
    setShowCsvReview(false);
    const allRows = parsedRowsRef.current;
    // If user deselected some in the preview, filter them; for rows beyond preview, always include
    const selectedRows = allRows.filter((_, i) => !csvDeselected.has(i));
    if (!selectedRows.length) { toast.info("No se seleccionaron leads"); setCsvImporting(false); return; }


    setImportProgress({ current: 0, total: selectedRows.length, active: true });

    try {
      // Estado del email que trae la lista (Apollo "email_status"…): a leads.verification_status.
      const statusCol = findEmailStatusColumn(csvHeaders);
      const toRow = (r: Record<string, string>) => {
        const email = r.email.toLowerCase();
        const custom_fields: Record<string, string> = {};
        Object.entries(r).forEach(([key, value]) => {
          if (key !== "email" && value?.trim()) custom_fields[key] = value.trim();
        });
        const verification_status = rowEmailStatus(r, statusCol);
        return { user_id: user.id, email, custom_fields, list_id: activeList || null, ...(verification_status ? { verification_status } : {}) };
      };
      // RÁPIDO (20-10-2026): tandas de 1.000, tres a la vez (antes 500 de una en una). Una tanda que
      // falla se parte en dos y se reintenta: no se pierde ninguna fila buena. .select("id") cuenta lo
      // que ENTRÓ de verdad: los bloqueados los salta el trigger y no cuentan.
      const res = await importInChunks(selectedRows, async (chunk) => {
        const { data, error } = await supabase.from("leads").insert(chunk.map(toRow)).select("id");
        if (error) throw new Error(error.message);
        return { added: data?.length || 0, updated: 0 };
      }, {
        chunkSize: 1000, concurrency: 3,
        onProgress: (done) => setImportProgress({ current: Math.min(done, selectedRows.length), total: selectedRows.length, active: true }),
      });
      const imported = res.added;
      if (res.failed.length > 0) toast.error(`${res.failed.length} fila(s) no se pudieron importar: ${res.error || "error"}`, { duration: 15000 });

      const skipped = selectedRows.length - imported;
      const varNames = csvHeaders.filter(h => h !== "email");
      toast.success(`${imported.toLocaleString()} leads importados${skipped > 0 ? ` · ${skipped.toLocaleString()} omitidos (bloqueados o repetidos)` : ""}. Variables: ${varNames.map(v => `{{${v}}}`).join(", ")}`);
      setCsvRows([]);
      setCsvHeaders([]);
      parsedRowsRef.current = [];
      load();

      if (verifyAfterImport && imported > 0) {
        startVerification(activeList);
      }
    } catch (err: any) {
      toast.error(`Error: ${err.message}`);
    }
    setCsvImporting(false);
    setImportProgress({ current: 0, total: 0, active: false });
  };

  // Quita al instante de los resultados de búsqueda lo que se acaba de borrar (la búsqueda se
  // repite después contra el servidor y trae las siguientes coincidencias).
  const dropFromSearch = (ids: string[]) => {
    const gone = new Set(ids);
    setServerResults((prev) => (prev ? prev.filter((l) => !gone.has(l.id)) : prev));
    setSearchTotal((t) => Math.max(0, t - ids.length));
  };

  const handleDelete = async (id: string, email?: string) => {
    const ok = await confirm({
      title: "Eliminar lead",
      description: `¿Eliminar el lead ${email || id}? Saldrá de todas sus campañas (dejará de recibir correos). Los envíos hechos y sus respuestas se conservan en las estadísticas y la Unibox. No se puede deshacer.`,
      confirmText: "Eliminar",
      destructive: true,
    });
    if (!ok) return;
    const { error } = await supabase.rpc("bulk_delete_leads", { lead_ids: [id] });
    if (error) { toast.error(`Error: ${error.message}`); return; }
    toast.success("Lead eliminado");
    dropFromSearch([id]);
    setSelectedLeads(prev => { const n = new Set(prev); n.delete(id); return n; });
    load();
  };

  const handleBulkMove = async () => {
    if (selectedLeads.size === 0) return;
    const listId = moveTargetList === "__none__" ? null : moveTargetList;
    // Por tandas y comprobando el resultado: un fallo se anunciaba igual como "movidos".
    const res = await applyInChunks(
      Array.from(selectedLeads),
      async (batch) => await supabase.from("leads").update({ list_id: listId }).in("id", batch),
    );
    if (res.failed > 0) {
      toast.error(`No se pudieron mover ${res.failed} de ${res.total} lead(s). Vuelve a intentarlo.`);
      setShowMoveDialog(false);
      load();
      return;
    }
    toast.success(`${selectedLeads.size} contactos guardados en la lista`);
    setSelectedLeads(new Set());
    setShowMoveDialog(false);
    load();
  };

  const handleBulkDelete = async () => {
    if (selectedLeads.size === 0) return;
    const count = selectedLeads.size;
    const ok = await confirm({
      title: "Eliminar leads seleccionados",
      description: `¿Eliminar ${count} lead(s)? Saldrán de todas sus campañas (dejarán de recibir correos). Los envíos hechos y sus respuestas se conservan. No se puede deshacer.`,
      confirmText: "Eliminar",
      destructive: true,
    });
    if (!ok) return;
    const ids = Array.from(selectedLeads);

    // The spinner is owned here (it used to be switched on by the button BEFORE the
    // confirmation, so the button spun for as long as the dialog stayed open).
    setDeleting(true);
    // Por tandas de 500 (cada llamada borra también envíos y conversaciones del lead).
    for (let i = 0; i < ids.length; i += 500) {
      const chunk = ids.slice(i, i + 500);
      const { error } = await supabase.rpc("bulk_delete_leads", { lead_ids: chunk });
      if (error) { toast.error(`Error eliminando: ${error.message}`); setDeleting(false); return; }
    }
    setDeleting(false);

    toast.success(`${count} leads eliminados`);
    dropFromSearch(ids);
    setSelectedLeads(new Set());
    load();
  };

  const handleDeleteAll = async () => {
    if (totalCount === 0) return;
    // Resumen real antes de preguntar: cuántos son y cuántos están en campañas (activas).
    const { data: sumRows } = await (supabase as any).rpc("my_leads_summary", { p_list_id: activeList || null });
    const sum = (sumRows || [])[0] as { total: number; in_campaigns: number; in_active: number } | undefined;
    const total = Number(sum?.total ?? totalCount);
    const inCamp = Number(sum?.in_campaigns ?? 0), inActive = Number(sum?.in_active ?? 0);
    const ok = await confirm({
      title: "Eliminar todos los leads",
      description: `¿Eliminar TODOS los ${fmtNum(total)} leads${activeList ? " de esta lista" : ""}?`
        + (inCamp ? ` ${fmtNum(inCamp)} están en campañas${inActive ? ` (${fmtNum(inActive)} en campañas ACTIVAS, que dejarán de recibir correos)` : ""}.` : "")
        + " Los envíos hechos y sus respuestas se conservan en las estadísticas. No se puede deshacer.",
      confirmText: inActive ? `Eliminar ${fmtNum(total)} leads` : "Eliminar todos",
      destructive: true,
    });
    if (!ok) return;
    setDeleting(true);
    // El servidor borra por tandas de 2.000 (con su historial de envíos y conversaciones) y
    // dice cuántos quedan; aquí solo se repite y se enseña el progreso.
    const expected = total;
    let done = 0;
    const progressId = toast.loading(`Eliminando… 0 de ${fmtNum(expected)}`);
    try {
      let stalled = 0;
      while (true) {
        const { data, error } = await (supabase as any).rpc("delete_my_leads", { p_list_id: activeList || null, p_limit: 2000 });
        if (error) { toast.error(`Error eliminando: ${error.message}`, { id: progressId }); setDeleting(false); load(); return; }
        const row = (data || [])[0] as { deleted: number; remaining: number } | undefined;
        done += row?.deleted || 0;
        if (!row || row.remaining <= 0) break;
        if (!row.deleted && ++stalled >= 3) { toast.error("No se pudo seguir eliminando. Vuelve a intentarlo.", { id: progressId }); setDeleting(false); load(); return; }
        toast.loading(`Eliminando… ${fmtNum(done)} de ${fmtNum(Math.max(expected, done + row.remaining))}`, { id: progressId });
      }
      toast.success(done ? `${fmtNum(done)} leads eliminados` : "No hay leads que eliminar", { id: progressId });
      setSelectedLeads(new Set());
      setPage(0);
      load();
    } catch (err: any) {
      toast.error(err.message, { id: progressId });
    }
    setDeleting(false);
  };

  const handleVerifyAllLeads = async () => {
    setShowVerify(false);
    await startVerification(activeList);
    // Reload leads after verification completes
    load();
  };

  const inServerSearch = serverResults !== null;
  const filtered = serverResults ?? leads.filter(l => {
    if (!search) return true;
    return l.email.toLowerCase().includes(search.toLowerCase()) || JSON.stringify(l.custom_fields).toLowerCase().includes(search.toLowerCase());
  });

  const totalPages = Math.ceil(totalCount / PAGE_SIZE);

  // Historial por contacto (envíos, aperturas, respuestas, rebotes) para la puntuación. Se pide
  // solo para los leads en pantalla que aún no tenemos; se refresca al recargar la lista.
  const [activity, setActivity] = useState<Map<string, Omit<LeadActivity, "lead_id">>>(new Map());
  const activityReqRef = useRef<Set<string>>(new Set());
  const visibleIds = filtered.map((l) => l.id).join(",");
  useEffect(() => {
    if (!user || !visibleIds) return;
    const missing = visibleIds.split(",").filter((id) => !activity.has(id) && !activityReqRef.current.has(id));
    if (!missing.length) return;
    missing.forEach((id) => activityReqRef.current.add(id));
    let cancelled = false;
    (async () => {
      const { data, error } = await (supabase as any).rpc("lead_activity", { p_ids: missing });
      if (cancelled) return;
      if (error) { missing.forEach((id) => activityReqRef.current.delete(id)); return; }
      setActivity((m) => {
        const n = new Map(m);
        for (const id of missing) n.set(id, EMPTY_ACTIVITY);
        for (const a of (data || []) as LeadActivity[]) { const { lead_id, ...rest } = a; n.set(lead_id, { ...rest, sent: +rest.sent, opened: +rest.opened, replied: +rest.replied, bounced: +rest.bounced, failed: +rest.failed, campaigns: +rest.campaigns }); }
        return n;
      });
    })();
    return () => { cancelled = true; };
  }, [user, visibleIds, activity]);
  useEffect(() => { setActivity(new Map()); activityReqRef.current = new Set(); }, [searchTick]);

  const toggleSelectAll = () => {
    if (selectedLeads.size === filtered.length) {
      setSelectedLeads(new Set());
    } else {
      setSelectedLeads(new Set(filtered.map(l => l.id)));
    }
  };


  const listObj = activeList === null ? null : lists.find((l) => l.id === activeList) || null;
  const listCount = activeList === null ? totalCount : (listObj?.leads?.[0]?.count ?? totalCount);
  const selVerified = filtered.filter((l) => selectedLeads.has(l.id) && l.verification_status === "valid").length;
  const pageFrom = page * PAGE_SIZE + 1;
  const pageTo = Math.min((page + 1) * PAGE_SIZE, totalCount);
  const goPage = (p: number) => { setPage(p); setSelectedLeads(new Set()); };
  const pager = totalCount > 0 && !inServerSearch && (
    <div className="flex items-center gap-2.5">
      <span className="border-b border-dashed border-[#A1A1AA] dark:border-[#424E6C] text-[15px] text-[#52525B] dark:text-[#B9C0D2]">{fmtNum(pageFrom)}–{fmtNum(pageTo)} de {fmtNum(totalCount)}</span>
      <button type="button" className="lds-icon-btn" aria-label="Página anterior" disabled={page === 0} onClick={() => goPage(page - 1)}><ChevronLeft className="h-4 w-4" /></button>
      <button type="button" className="lds-icon-btn" aria-label="Página siguiente" disabled={page >= totalPages - 1} onClick={() => goPage(page + 1)}><ChevronRight className="h-4 w-4" /></button>
    </div>
  );
  const importButton = (
    <label className="lds-btn cursor-pointer">
      <input ref={fileRef} type="file" accept=".csv" onChange={handleCSV} className="hidden" />
      <Upload className="h-4 w-4" /> Importar CSV
    </label>
  );

  return (
    <div>
      {tab !== "buscar" && <LeadsTopTabs active="listas" canFind={canFind} />}

      {tab === "buscar" ? <LeadFinderInner embedded header={<LeadsTopTabs active="buscar" canFind={canFind} />} /> : loading ? (
        <div className="flex items-center justify-center py-20"><Loader2 className="h-7 w-7 animate-spin text-[#1D33FD] dark:text-[#7B87F7]" /></div>
      ) : (<div className="pt-5 font-sans text-[#18181B] dark:text-[#EFF1F5]">

      {/* Cabecera: cuántos hay, qué lista y páginas (diseño «Resultados») */}
      <div className="lds-rise flex flex-wrap items-end gap-4">
        <div className="min-w-0">
          <h1 className="text-[18px] font-normal">
            <b className="font-semibold">{fmtNum(inServerSearch ? searchTotal : listCount)}</b>{" "}
            {inServerSearch ? (searchTotal === 1 ? "coincidencia" : "coincidencias") : (listCount === 1 ? "contacto" : "contactos")}
          </h1>
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button type="button" className="inline-flex items-center gap-1 text-[15px] text-[#1D33FD] dark:text-[#7B87F7] transition-colors hover:text-[#0B0B1E] dark:hover:text-[#8F8FD6]">
                  {listObj ? listObj.name : activeList ? "Lista" : "Todas las listas"} <ChevronDown className="h-4 w-4" />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-72 font-sans">
                <DropdownMenuLabel className="text-xs text-muted-foreground">Listas</DropdownMenuLabel>
                <DropdownMenuItem className="gap-2.5" onClick={() => { setActiveList(null); setPage(0); setSelectedLeads(new Set()); }}>
                  <Users className="h-4 w-4 text-muted-foreground" /><span className="flex-1">Todas las listas</span>
                  <span className="text-xs text-muted-foreground">{fmtNum(kpis && activeList === null ? kpis.total : totalCount)}</span>
                  {activeList === null && <Check className="h-4 w-4 text-primary" />}
                </DropdownMenuItem>
                {lists.map((list) => (
                  <DropdownMenuItem key={list.id} className="group/f gap-2.5" onClick={() => { setActiveList(list.id); setPage(0); setSelectedLeads(new Set()); }}>
                    <Folder className="h-4 w-4 text-muted-foreground" /><span className="flex-1 truncate">{list.name}</span>
                    <span className="text-xs text-muted-foreground">{fmtNum(list.leads?.[0]?.count || 0)}</span>
                    {activeList === list.id && <Check className="h-4 w-4 text-primary" />}
                    <button type="button" className="rounded p-0.5 text-destructive opacity-0 hover:bg-destructive/10 group-hover/f:opacity-100 focus-visible:opacity-100" aria-label={`Eliminar la lista ${list.name}`} title="Eliminar lista"
                      onClick={(e) => { e.stopPropagation(); e.preventDefault(); void handleDeleteList(list.id); }}>
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuItem className="gap-2.5" onClick={() => setShowList(true)}><FolderPlus className="h-4 w-4 text-muted-foreground" /> Nueva lista</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            {kpis && kpis.total > 0 && !inServerSearch && (
              <span className="text-[14px] text-[#71717A] dark:text-[#9FA9C2]">
                · {fmtNum(kpis.companies)} empresas · {fmtNum(kpis.valid)} emails verificados ({(Math.round((kpis.valid / kpis.total) * 1000) / 10).toLocaleString("es-ES")} %) · {fmtNum(kpis.quality)} de calidad media o alta
              </span>
            )}
          </div>
        </div>
        <div className="ml-auto">{pager}</div>
      </div>

      {/* Buscar y acciones */}
      <div className="lds-rise lds-rise-1 mt-[18px] flex flex-wrap items-center gap-2.5">
        <div className="relative min-w-[240px] flex-1 sm:max-w-[420px]">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#71717A] dark:text-[#9FA9C2]" />
          <input placeholder="Buscar por email, empresa o campaña…" aria-label="Buscar contactos"
            className="h-10 w-full rounded-[10px] border border-[#E4E4E7] dark:border-[#323C52] bg-white dark:bg-[#161B2A] pl-10 pr-9 text-[15px] outline-none shadow-[0_1px_2px_rgba(0,0,0,.04)] placeholder:text-[#A1A1AA] dark:placeholder:text-[#7786A8] focus:border-[#C7CCFE] dark:focus:border-[#323B90] focus:shadow-[0_0_0_4px_rgba(29,51,253,.06)]"
            value={search} onChange={e => { setSearch(e.target.value); setSelectedLeads(new Set()); }} />
          {searching ? <Loader2 className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-[#A1A1AA] dark:text-[#7786A8]" />
            : search && <button type="button" aria-label="Borrar búsqueda" onClick={() => setSearch("")} className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded p-0.5 text-[#A1A1AA] dark:text-[#7786A8] hover:text-[#18181B] dark:hover:text-[#EFF1F5]"><X className="h-4 w-4" /></button>}
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className="lds-btn"><Columns3 className="h-4 w-4" /> Columnas <ChevronDown className="h-3.5 w-3.5 opacity-60" /></button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60 font-sans">
              <DropdownMenuLabel className="text-xs text-muted-foreground">Columnas visibles</DropdownMenuLabel>
              {COLUMNS.map((c) => (
                <DropdownMenuCheckboxItem key={c.key} checked={c.fixed || visibleCols.includes(c.key)} disabled={c.fixed} onCheckedChange={() => toggleCol(c.key)} onSelect={(e) => e.preventDefault()}>
                  {c.label}
                </DropdownMenuCheckboxItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          {importButton}
          <button type="button" className="lds-btn" disabled={totalCount === 0 || verifying} onClick={openVerifyDialog}>
            {verifying ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4 text-[#0C7A4B] dark:text-[#74F1BC]" />} Verificar
          </button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" className="lds-icon-btn" aria-label="Más acciones"><MoreHorizontal className="h-[18px] w-[18px]" /></button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64 font-sans">
              <DropdownMenuItem className="gap-2.5" onClick={() => setShowList(true)}><FolderPlus className="h-4 w-4 text-muted-foreground" /> Nueva lista</DropdownMenuItem>
              <DropdownMenuItem className="gap-2.5" onClick={() => setShowRemove(true)}><ShieldBan className="h-4 w-4 text-muted-foreground" /> Eliminar o bloquear por email o dominio</DropdownMenuItem>
              {totalCount > 0 && !inServerSearch && (<>
                <DropdownMenuSeparator />
                <DropdownMenuItem className="gap-2.5 text-destructive focus:text-destructive" disabled={deleting} onClick={() => void handleDeleteAll()}>
                  <Trash2 className="h-4 w-4" /> Eliminar todos{activeList ? " los de esta lista" : ""}
                </DropdownMenuItem>
              </>)}
            </DropdownMenuContent>
          </DropdownMenu>
          <button type="button" className="lds-btn-primary" onClick={() => setShowAdd(true)}><Plus className="h-4 w-4" strokeWidth={2.4} /> Añadir lead</button>
        </div>
      </div>

      {/* Crear lista */}
      <Dialog open={showList} onOpenChange={setShowList}>
        <DialogContent className="font-sans">
          <DialogHeader><DialogTitle>Nueva lista</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1"><Label>Nombre</Label><Input value={listName} onChange={e => setListName(e.target.value)} placeholder="SaaS Founders" onKeyDown={(e) => { if (e.key === "Enter") void handleCreateList(); }} /></div>
            <Button onClick={handleCreateList} className="w-full" disabled={!listName.trim()} variant={listName.trim() ? "default" : "secondary"}>Crear lista</Button>
          </div>
        </DialogContent>
      </Dialog>
      {/* Añadir lead */}
      <Dialog open={showAdd} onOpenChange={setShowAdd}>
        <DialogContent className="font-sans">
          <DialogHeader><DialogTitle>Añadir lead</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1"><Label>Email *</Label><Input value={form.email} onChange={e => setForm({...form, email: e.target.value})} placeholder="lead@empresa.com" /></div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1"><Label>Nombre</Label><Input value={form.first_name} onChange={e => setForm({...form, first_name: e.target.value})} placeholder="Juan" /></div>
              <div className="space-y-1"><Label>Apellido</Label><Input value={form.last_name} onChange={e => setForm({...form, last_name: e.target.value})} placeholder="García" /></div>
            </div>
            <div className="space-y-1"><Label>Empresa</Label><Input value={form.company} onChange={e => setForm({...form, company: e.target.value})} placeholder="Empresa S.L." /></div>
            {lists.length > 0 && (
              <div className="space-y-1">
                <Label>Lista</Label>
                <Select value={form.list_id} onValueChange={v => setForm({...form, list_id: v})}>
                  <SelectTrigger><SelectValue placeholder="Sin lista" /></SelectTrigger>
                  <SelectContent>
                    {lists.map(l => <SelectItem key={l.id} value={l.id}>{l.name}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            )}
            <Button onClick={handleAddLead} className="w-full" disabled={!form.email.trim() || adding} variant={form.email.trim() ? "default" : "secondary"}>{adding ? "Añadiendo…" : "Añadir"}</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Eliminar / bloquear por email o dominio */}
      <Dialog open={showRemove} onOpenChange={(o) => { setShowRemove(o); if (!o) { setRemoveInput(""); setRemoveMatch(null); } }}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><ShieldBan className="h-5 w-5 text-destructive" /> Eliminar / bloquear leads</DialogTitle>
            <DialogDescription>Escribe un email o un dominio: se eliminan de TODAS las campañas.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>Email o dominio</Label>
              <div className="flex gap-2">
                <Input
                  value={removeInput}
                  onChange={(e) => { setRemoveInput(e.target.value); setRemoveMatch(null); }}
                  placeholder="lead@empresa.com  o  empresa.com"
                  onKeyDown={(e) => { if (e.key === "Enter" && removeParsed) searchRemoveMatches(); }}
                />
                <Button variant="outline" size="icon" onClick={searchRemoveMatches} disabled={!removeParsed || removeSearching} title="Buscar cuántos coinciden">
                  {removeSearching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
                </Button>
              </div>
              {removeInput.trim() && !removeParsed && (
                <p className="text-xs text-destructive">Escribe un email válido (lead@empresa.com) o un dominio (empresa.com).</p>
              )}
              {removeParsed && (
                <p className="text-xs text-muted-foreground">
                  {removeParsed.isDomain
                    ? <>Dominio <b>@{removeParsed.value}</b> — se eliminan todos sus leads.</>
                    : <>Email <b>{removeParsed.value}</b>.</>}
                </p>
              )}
            </div>

            {removeMatch !== null && (
              <div className="rounded-lg border bg-muted/30 p-3 text-sm">
                {removeMatch > 0
                  ? <>Se encontraron <b>{removeMatch.toLocaleString()}</b> lead(s). Al eliminar, salen de todas las campañas.</>
                  : <>Ahora mismo no hay leads con ese {removeParsed?.isDomain ? "dominio" : "email"}{removeBlock ? ", pero se bloqueará para futuras subidas." : "."}</>}
              </div>
            )}

            <label className="flex cursor-pointer items-start gap-2 rounded-lg border p-3">
              <Checkbox checked={removeBlock} onCheckedChange={(v) => setRemoveBlock(!!v)} className="mt-0.5" />
              <span className="text-sm">
                <span className="font-medium">Bloquear también</span>
                <span className="block text-xs text-muted-foreground">
                  Cuando subas leads, este {removeParsed?.isDomain ? "dominio" : "email"} no se subirá (los demás sí). El motor tampoco le enviará.
                </span>
              </span>
            </label>

            <Button variant="destructive" className="w-full gap-2" disabled={!removeParsed || removing} onClick={doRemove}>
              {removing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
              {removeBlock ? "Eliminar y bloquear" : "Eliminar de todas las campañas"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Floating progress banners - fixed at bottom so user can keep navigating */}
      {csvParsing && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 w-[90vw] max-w-md bg-background border rounded-lg shadow-raised p-4 space-y-2">
          <div className="flex items-center gap-3">
            <Loader2 className="h-5 w-5 animate-spin text-primary" />
            <span className="text-sm font-medium">
              Procesando CSV… {parseProgress.total > 0
                ? `${parseProgress.current.toLocaleString()} / ${parseProgress.total.toLocaleString()} filas`
                : "leyendo archivo"}
            </span>
          </div>
          {parseProgress.total > 0 && (
            <Progress value={(parseProgress.current / parseProgress.total) * 100} className="h-2" />
          )}
        </div>
      )}

      {/* Move Dialog */}
      <Dialog open={showMoveDialog} onOpenChange={setShowMoveDialog}>
        <DialogContent className="max-w-sm font-sans">
          <DialogHeader>
            <DialogTitle>Guardar {fmtNum(selectedLeads.size)} contacto{selectedLeads.size === 1 ? "" : "s"} en una lista</DialogTitle>
            <DialogDescription>Cada contacto está en una sola lista: se moverán a la que elijas.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <Select value={moveTargetList} onValueChange={setMoveTargetList}>
              <SelectTrigger><SelectValue placeholder="Elige la lista" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">Sin lista</SelectItem>
                {lists.map(l => <SelectItem key={l.id} value={l.id}>{l.name}</SelectItem>)}
              </SelectContent>
            </Select>
            <Button onClick={handleBulkMove} className="w-full" disabled={!moveTargetList} variant={moveTargetList ? "default" : "secondary"}>Guardar en lista</Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* CSV Review Dialog */}
      <Dialog open={showCsvReview} onOpenChange={(o) => { setShowCsvReview(o); if (!o) { setCsvRows([]); setCsvHeaders([]); parsedRowsRef.current = []; } }}>
        <DialogContent className="max-w-[95vw] sm:max-w-4xl max-h-[85vh]">
          <DialogHeader>
            <DialogTitle>Revisar CSV — {parsedRowsRef.current.length.toLocaleString()} leads encontrados</DialogTitle>
          </DialogHeader>
          {parsedRowsRef.current.length > 500 && (
            <p className="text-xs text-muted-foreground">Mostrando vista previa de los primeros 500 leads. Los {parsedRowsRef.current.length.toLocaleString()} leads se importarán completos.</p>
          )}
          <div className="flex items-center gap-3 text-sm">
            <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => setCsvDeselected(new Set())}>
              Seleccionar todos
            </Button>
            <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => setCsvDeselected(new Set(parsedRowsRef.current.map((_, i) => i)))}>
              Deseleccionar todos
            </Button>
            <span className="text-muted-foreground ml-auto">{(parsedRowsRef.current.length - csvDeselected.size).toLocaleString()} / {parsedRowsRef.current.length.toLocaleString()} seleccionados</span>
          </div>
          <ScrollArea className="max-h-[50vh] rounded-lg border">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 sticky top-0">
                <tr>
                  <th className="p-2 w-10"></th>
                  {csvHeaders.map(h => (
                    <th key={h} className="text-left p-2 text-[13px] font-semibold text-muted-foreground capitalize whitespace-nowrap">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {csvRows.slice(csvPage * CSV_PAGE_SIZE, (csvPage + 1) * CSV_PAGE_SIZE).map((row, idx) => {
                  const i = csvPage * CSV_PAGE_SIZE + idx;
                  return (
                    <tr key={i} className={`border-t hover:bg-muted/20 ${!csvDeselected.has(i) ? "" : "opacity-40"}`}>
                      <td className="p-2">
                        <Checkbox
                          checked={!csvDeselected.has(i)}
                          onCheckedChange={(v) => {
                            setCsvDeselected(prev => {
                              const next = new Set(prev);
                              v ? next.delete(i) : next.add(i);
                              return next;
                            });
                          }}
                        />
                      </td>
                      {csvHeaders.map(h => (
                        <td key={h} className="p-2 text-muted-foreground truncate max-w-[180px]">{row[h] || "—"}</td>
                      ))}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </ScrollArea>
          {csvRows.length > CSV_PAGE_SIZE && (
            <div className="flex items-center justify-center gap-2 text-xs text-muted-foreground">
              <Button variant="outline" size="sm" className="h-6 text-xs" disabled={csvPage === 0} onClick={() => setCsvPage(p => p - 1)}>Ant.</Button>
              <span>{csvPage * CSV_PAGE_SIZE + 1}–{Math.min((csvPage + 1) * CSV_PAGE_SIZE, csvRows.length)} de {csvRows.length}</span>
              <Button variant="outline" size="sm" className="h-6 text-xs" disabled={(csvPage + 1) * CSV_PAGE_SIZE >= csvRows.length} onClick={() => setCsvPage(p => p + 1)}>Sig.</Button>
            </div>
          )}
          <div className="flex items-center justify-between pt-2">
            <label className="flex items-center gap-2 text-sm cursor-pointer">
              <Checkbox checked={verifyAfterImport} onCheckedChange={(v) => setVerifyAfterImport(!!v)} />
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-500 dark:text-[#77F3CA]" />
              Verificar al importar (1 coin por correo)
            </label>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => { setShowCsvReview(false); setCsvRows([]); setCsvHeaders([]); parsedRowsRef.current = []; }}>
                Cancelar
              </Button>
              <Button onClick={confirmCsvImport} disabled={(parsedRowsRef.current.length - csvDeselected.size) === 0 || csvImporting} variant={(parsedRowsRef.current.length - csvDeselected.size) === 0 ? "secondary" : "default"} className="gap-2">
                {csvImporting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Upload className="h-4 w-4" />}
                Importar {(parsedRowsRef.current.length - csvDeselected.size).toLocaleString()} leads
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Verify Dialog */}
      <Dialog open={showVerify} onOpenChange={setShowVerify}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-emerald-500 dark:text-[#77F3CA]" /> Verificar Leads</DialogTitle>
            <DialogDescription>
              Selecciona cuántos leads pendientes quieres verificar ahora.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-5">
            {loadingUnverifiedCount ? (
              <div className="flex items-center justify-center py-6"><Loader2 className="h-5 w-5 animate-spin" /></div>
            ) : unverifiedTotalCount === 0 ? (
              <p className="text-[15px] text-muted-foreground text-center py-4">Todos los leads ya están verificados.</p>
            ) : (
                <>
                  <div className="rounded-lg border bg-muted/30 p-4 space-y-2 text-sm">
                    <div className="flex justify-between gap-3">
                      <span className="text-muted-foreground">Leads pendientes en esta lista</span>
                      <span className="font-semibold tabular-nums">{unverifiedTotalCount}</span>
                    </div>
                    <div className="flex justify-between gap-3">
                      <span className="text-muted-foreground">Se verificarán</span>
                      <span className="font-semibold">Todos</span>
                    </div>
                    <div className="flex justify-between gap-3">
                      <span className="text-muted-foreground">Coste</span>
                      <span className={coinSt?.free ? "font-semibold text-success" : "font-semibold"}>{coinSt?.free ? "Gratis" : `${fmtNum(unverifiedTotalCount * COSTE_VERIFICAR)} coins (1 por correo)`}</span>
                    </div>
                    <div className="flex justify-between gap-3">
                      <span className="text-muted-foreground">Tu saldo</span>
                      <span className="font-semibold tabular-nums">{!coinSt ? "…" : coinSt.free ? "∞" : fmtNum(coinSt.coins)} coins</span>
                    </div>
                  </div>
                  {coinSt && !coinSt.free && coinSt.coins < unverifiedTotalCount * COSTE_VERIFICAR && (
                    <p className="text-[13.5px] text-destructive">
                      Con tu saldo se verificarán {fmtNum(coinSt.coins)} y el resto quedará pendiente.{" "}
                      <button type="button" className="font-semibold underline" onClick={() => openCoinStore()}>Comprar coins</button>
                    </p>
                  )}

                  <p className="text-[15px] text-muted-foreground">
                    Se procesarán absolutamente todos los leads pendientes de la lista actual y los no contactables se eliminarán automáticamente.
                  </p>
                  <Button
                    className="w-full gap-2"
                    disabled={unverifiedTotalCount === 0}
                    variant={unverifiedTotalCount === 0 ? "secondary" : "default"}
                    onClick={handleVerifyAllLeads}
                  >
                    <ShieldCheck className="h-4 w-4" /> Verificar los {unverifiedTotalCount} leads pendientes
                  </Button>
                </>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Import Progress - floating banner */}
      {importProgress.active && (
        <div className="fixed bottom-4 left-1/2 -translate-x-1/2 z-50 w-[90vw] max-w-md bg-background border rounded-lg shadow-raised p-4 space-y-2">
          <div className="flex items-center justify-between text-sm">
            <span className="flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin text-primary" /> Importando leads...</span>
            <span className="font-medium">{importProgress.current.toLocaleString()} / {importProgress.total.toLocaleString()}</span>
          </div>
          <Progress value={importProgress.total > 0 ? (importProgress.current / importProgress.total) * 100 : 0} className="h-2" />
        </div>
      )}

      {/* Verify Progress */}
      {verifying && (
        <div className="mt-3 space-y-2 rounded-[14px] border border-[#E4E4E7] dark:border-[#323C52] bg-white dark:bg-[#161B2A] px-[18px] py-3">
          <div className="flex items-center justify-between text-[14px]">
            <span className="flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin text-[#1D33FD] dark:text-[#7B87F7]" /> Verificando emails…</span>
            <span className="tabular-nums text-[#52525B] dark:text-[#B9C0D2]">{verifyProgress.current} / {verifyProgress.total}</span>
          </div>
          <Progress value={verifyProgress.total > 0 ? (verifyProgress.current / verifyProgress.total) * 100 : 0} className="h-1.5" />
        </div>
      )}

      {/* Selección (diseño: «3 seleccionados · 3 emails verificados») */}
      {selectedLeads.size > 0 && (
        <div className="lds-rise mt-3 flex flex-wrap items-center gap-3 rounded-[14px] border border-[#E4E4E7] dark:border-[#323C52] bg-white dark:bg-[#161B2A] py-2.5 pl-[18px] pr-3">
          <span className="text-[15px]"><b className="font-semibold">{fmtNum(selectedLeads.size)}</b> seleccionado{selectedLeads.size === 1 ? "" : "s"}</span>
          <span className="text-[14px] text-[#71717A] dark:text-[#9FA9C2]">· {fmtNum(selVerified)} email{selVerified === 1 ? "" : "s"} verificado{selVerified === 1 ? "" : "s"}</span>
          <button type="button" className="text-[14px] text-[#71717A] dark:text-[#9FA9C2] underline decoration-[#D4D4D8] dark:decoration-[#61739E] underline-offset-2 hover:text-[#18181B] dark:hover:text-[#EFF1F5]" onClick={() => setSelectedLeads(new Set())}>Quitar selección</button>
          <div className="ml-auto flex flex-wrap gap-2">
            <button type="button" className="lds-btn text-destructive" onClick={handleBulkDelete} disabled={deleting}>
              {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />} Eliminar
            </button>
            <button type="button" className="lds-btn" onClick={() => { setMoveTargetList(""); setShowMoveDialog(true); }}>Guardar en lista</button>
            <button type="button" className="lds-btn-primary" onClick={() => setCampaignIds(Array.from(selectedLeads))}>Añadir a campaña</button>
          </div>
        </div>
      )}

      {inServerSearch && (
        <p className="mt-3 text-[13.5px] text-[#71717A] dark:text-[#9FA9C2]" role="status">
          <b className="font-semibold text-[#18181B] dark:text-[#EFF1F5]">{searchTotal.toLocaleString("es-ES")}</b> {searchTotal === 1 ? "coincidencia" : "coincidencias"} en toda tu cuenta, incluidos los leads que están dentro de campañas
          {searchTotal > filtered.length ? ` · se muestran las ${filtered.length} más recientes (al eliminar, aparecen las siguientes)` : ""}.
        </p>
      )}
      {filtered.length === 0 ? (
        <div className="lds-rise lds-rise-2 mt-3 rounded-[14px] border border-[#E4E4E7] dark:border-[#323C52] bg-white dark:bg-[#161B2A] px-6 py-16 text-center">
          <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-[12px] bg-[#EEF0FF] dark:bg-[#1D234E] text-[#1D33FD] dark:text-[#7B87F7]" aria-hidden>
            {search ? <Search className="h-6 w-6" strokeWidth={1.9} /> : <Users className="h-6 w-6" strokeWidth={1.9} />}
          </span>
          <h3 className="mt-4 text-[18px] font-semibold">{search ? (searching ? "Buscando…" : "Sin resultados") : activeList ? "Esta lista está vacía" : "Aún no tienes contactos"}</h3>
          <p className="mx-auto mt-1 max-w-[440px] text-[15px] text-[#71717A] dark:text-[#9FA9C2]">
            {search ? (searching ? "" : "Prueba con un email, una empresa o el nombre de una campaña.") : "Importa un CSV, añádelos a mano o busca decisores nuevos que encajen con tu cliente ideal."}
          </p>
          {!search && (
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              <button type="button" className="lds-btn" onClick={() => fileRef.current?.click()}><Upload className="h-4 w-4" /> Importar CSV</button>
              <button type="button" className="lds-btn" onClick={() => setShowAdd(true)}><Plus className="h-4 w-4" /> Añadir lead</button>
              <Link to={appHref(canFind ? "/leads/contactos?tab=buscar" : "/leads")} className="lds-btn-primary"><Search className="h-4 w-4" strokeWidth={2.2} /> Buscar leads</Link>
            </div>
          )}
        </div>
      ) : (
        <div className="lds-rise lds-rise-2 mt-3 overflow-x-auto rounded-[14px] border border-[#E4E4E7] dark:border-[#323C52] bg-white dark:bg-[#161B2A]">
          <ContactsTable rows={filtered} activity={activity} selected={selectedLeads} visible={visibleCols}
            onToggle={(id, on) => setSelectedLeads(prev => { const next = new Set(prev); on ? next.add(id) : next.delete(id); return next; })}
            onToggleAll={toggleSelectAll}
            onOpen={(row) => setDrawerLead(row as DrawerLead)}
            onDelete={(row) => handleDelete(row.id, row.email)} />
        </div>
      )}

      {/* Páginas (abajo también, para listas largas) */}
      {totalPages > 1 && !inServerSearch && filtered.length > 0 && (
        <div className="mt-4 flex justify-end">{pager}</div>
      )}
      </div>)}

      {/* Ficha del contacto y «Añadir a campaña» */}
      <ContactDrawer lead={drawerLead} activity={drawerLead ? activity.get(drawerLead.id) : undefined}
        onClose={() => setDrawerLead(null)}
        onAddToCampaign={(ids) => setCampaignIds(ids)}
        onOpenLead={(l) => setDrawerLead(l)}
        onOpenCompany={(domain) => { setDrawerLead(null); setSearch(`@${domain}`); setSelectedLeads(new Set()); }}
        onDelete={(l) => { setDrawerLead(null); void handleDelete(l.id, l.email); }} />
      <AddToCampaignDialog leadIds={campaignIds} onOpenChange={(o) => { if (!o) setCampaignIds(null); }}
        onDone={() => { setSelectedLeads(new Set()); load(); }} />
    </div>
  );
}
