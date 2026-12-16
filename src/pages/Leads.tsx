import { useState, useEffect, useRef, useCallback } from "react";
import { findEmailStatusColumn, rowEmailStatus } from "@/lib/email-status";
import { importInChunks } from "@/lib/lead-import-rows";
import { Button } from "@/components/ui/button";

import { useProfile } from "@/contexts/ProfileContext";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Progress } from "@/components/ui/progress";
import { Plus, Upload, Search, Users, Trash2, FolderPlus, Folder, FolderOpen, ArrowRight, Loader2, ShieldCheck, ShieldBan, ChevronDown, LayoutGrid, BarChart3, Layers, Mail, Check } from "lucide-react";
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Badge } from "@/components/ui/badge";
import { supabase } from "@/integrations/supabase/client";
import { addManualLead, blockedMessage } from "@/lib/manual-lead";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "sonner";
import { useConfirm } from "@/hooks/useConfirm";
import { Checkbox } from "@/components/ui/checkbox";
import { ScrollArea } from "@/components/ui/scroll-area";
import { parseCSVToObjects } from "@/lib/csv-parser";
import { useVerification } from "@/contexts/VerificationContext";
import { useSearchParams } from "react-router-dom";
import { useSubscription } from "@/contexts/SubscriptionContext";
import { LeadFinderInner } from "@/pages/LeadFinder";
import { cacheGet, cacheSet } from "@/lib/instant-cache";
import { normalizeLeadQuery } from "@/lib/campaign-metrics";
import { applyInChunks } from "@/lib/bulk-apply";
import { leadsCountKey, needsRecount } from "@/lib/leads-paging";
import { COSTE_VERIFICAR, fmtNum, openCoinStore, useCoinStatus } from "@/lib/coins";
import { ALL_COLS, COLUMNS, ContactsTable, type ColKey } from "@/components/leads/ContactsTable";
import { EMPTY_ACTIVITY, type LeadActivity } from "@/lib/lead-score";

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
  const [visibleCols, setVisibleCols] = useState<ColKey[]>(() => {
    try { const v = JSON.parse(localStorage.getItem("leads:cols") || "null"); return Array.isArray(v) && v.length ? v.filter((k: string) => (ALL_COLS as string[]).includes(k)) : ALL_COLS; } catch { return ALL_COLS; }
  });
  const toggleCol = (k: ColKey) => setVisibleCols((cs) => { const n = cs.includes(k) ? cs.filter((c) => c !== k) : ALL_COLS.filter((c) => c === k || cs.includes(c)); localStorage.setItem("leads:cols", JSON.stringify(n)); return n; });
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
    if (!user) return;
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
    toast.success("Carpeta creada");
    setShowList(false);
    setListName("");
    load();
  };

  const handleDeleteList = async (listId: string) => {
    const list = lists.find((l) => l.id === listId);
    const ok = await confirm({
      title: "Eliminar carpeta",
      description: `¿Eliminar la carpeta "${list?.name || listId}"? Sus leads no se borran: quedan en "Todos", sin carpeta.`,
      confirmText: "Eliminar",
      destructive: true,
    });
    if (!ok) return;
    // Unassign leads first. Both writes are checked: a failed unassign used to
    // leave the leads pointing at a deleted list while toasting success.
    const { error: unassignErr } = await supabase.from("leads").update({ list_id: null }).eq("list_id", listId);
    if (unassignErr) { toast.error(`No se pudo vaciar la carpeta: ${unassignErr.message}`); return; }
    const { error } = await supabase.from("lead_lists").delete().eq("id", listId);
    if (error) { toast.error(`No se pudo eliminar la carpeta: ${error.message}`); load(); return; }
    if (activeList === listId) setActiveList(null);
    toast.success("Carpeta eliminada");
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
    toast.success(`${selectedLeads.size} leads movidos`);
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
      description: `¿Eliminar TODOS los ${fmtNum(total)} leads${activeList ? " de esta carpeta" : ""}?`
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


  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-center gap-4">
          <span className="flex h-16 w-16 flex-shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary" aria-hidden><Users className="h-8 w-8" strokeWidth={1.8} /></span>
          <div>
            <h1 className="font-display text-2xl font-semibold tracking-[-0.03em] sm:text-[28px]">Contactos</h1>
            <p className="text-[15px] text-muted-foreground">{tab === "buscar" ? "Encuentra nuevos contactos por cargo, sector, ubicación y empresa." : "Gestiona tus contactos y carpetas."}</p>
          </div>
        </div>
        {tab === "mis" && <div className="flex flex-wrap gap-2.5">
          <label className="cursor-pointer">
            <input ref={fileRef} type="file" accept=".csv" onChange={handleCSV} className="hidden" />
            <Button variant="outline" className="h-11 gap-2 rounded-xl px-4 text-[15px] font-semibold" asChild><span><Upload className="h-[18px] w-[18px]" /> <span className="hidden sm:inline">Importar</span> CSV</span></Button>
          </label>
          <Dialog open={showList} onOpenChange={setShowList}>
            <DialogTrigger asChild><Button variant="outline" className="h-11 gap-2 rounded-xl px-4 text-[15px] font-semibold"><FolderPlus className="h-[18px] w-[18px]" /> <span className="hidden sm:inline">Nueva</span> Carpeta</Button></DialogTrigger>
            <DialogContent>
              <DialogHeader><DialogTitle>Crear carpeta</DialogTitle></DialogHeader>
              <div className="space-y-4">
                <div className="space-y-1"><Label>Nombre</Label><Input value={listName} onChange={e => setListName(e.target.value)} placeholder="SaaS Founders" /></div>
                <Button onClick={handleCreateList} className="w-full" disabled={!listName.trim()} variant={listName.trim() ? "default" : "secondary"}>Crear</Button>
              </div>
            </DialogContent>
          </Dialog>
          <Dialog open={showAdd} onOpenChange={setShowAdd}>
            <DialogTrigger asChild><Button className="h-11 gap-2 rounded-xl px-4 text-[15px] font-semibold shadow-md shadow-primary/25"><Plus className="h-[18px] w-[18px]" /> <span className="hidden sm:inline">Añadir</span> Lead</Button></DialogTrigger>
            <DialogContent>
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
                    <Label>Carpeta</Label>
                    <Select value={form.list_id} onValueChange={v => setForm({...form, list_id: v})}>
                      <SelectTrigger><SelectValue placeholder="Sin carpeta" /></SelectTrigger>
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
          <Button variant="outline" className="h-11 gap-2 rounded-xl border-success/40 px-4 text-[15px] font-semibold text-success hover:bg-success/5 hover:text-success" disabled={totalCount === 0 || verifying} onClick={openVerifyDialog}>
            {verifying ? <Loader2 className="h-[18px] w-[18px] animate-spin" /> : <ShieldCheck className="h-[18px] w-[18px]" />}
            <span className="hidden sm:inline">Verificar</span>
          </Button>
          <Button variant="outline" className="h-11 gap-2 rounded-xl border-destructive/40 px-4 text-[15px] font-semibold text-destructive hover:bg-destructive/5 hover:text-destructive" onClick={() => setShowRemove(true)}>
            <ShieldBan className="h-[18px] w-[18px]" /> <span className="hidden sm:inline">Eliminar/bloquear</span>
          </Button>
        </div>}
      </div>

      {canFind && (
        <div role="tablist" aria-label="Contactos" className="inline-flex rounded-xl border border-border/60 bg-muted/40 p-1">
          {([
            { id: "mis" as const, icon: Users, label: "Mis contactos", count: totalCount },
            { id: "buscar" as const, icon: Search, label: "Buscar", count: null },
          ]).map((t) => {
            const active = tab === t.id;
            return (
              <button key={t.id} type="button" role="tab" aria-selected={active} onClick={() => setTab(t.id)}
                className={`inline-flex h-10 items-center gap-2 rounded-lg px-4 text-[14.5px] font-semibold transition-all ${active ? "bg-card text-foreground shadow-sm ring-1 ring-border/60" : "text-muted-foreground hover:text-foreground"}`}>
                <t.icon className={`h-[17px] w-[17px] ${active ? "text-primary" : ""}`} />
                {t.label}
                {t.count != null && t.count > 0 && (
                  <span className={`rounded-full px-2 py-px text-[11.5px] font-bold ${active ? "bg-primary/10 text-primary" : "bg-muted text-muted-foreground"}`}>{fmtNum(t.count)}</span>
                )}
              </button>
            );
          })}
        </div>
      )}

      {tab === "buscar" ? <LeadFinderInner embedded /> : loading ? (
        <div className="flex items-center justify-center py-20"><div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" /></div>
      ) : (<>

      {/* Tarjetas */}
      {(kpis || totalCount > 0) && (() => {
        const k = kpis || { total: totalCount, quality: 0, companies: 0, valid: 0 };
        const pct = k.total ? Math.round((k.valid / k.total) * 1000) / 10 : 0;
        const CARDS: { icon: typeof Users; value: string; label: string; tone: string }[] = [
          { icon: Users, value: fmtNum(k.total), label: "Contactos totales", tone: "bg-primary/10 text-primary" },
          { icon: BarChart3, value: fmtNum(k.quality), label: "Calidad media/alta", tone: "bg-success/10 text-success" },
          { icon: Layers, value: fmtNum(k.companies), label: "Empresas únicas", tone: "bg-primary/10 text-primary" },
          { icon: Mail, value: fmtNum(k.valid), label: `Emails válidos (${pct.toLocaleString("es-ES")} %)`, tone: "bg-primary/10 text-primary" },
        ];
        return (
          <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
            {CARDS.map((c) => (
              <div key={c.label} className="flex items-center gap-4 rounded-2xl border border-border/60 bg-card px-5 py-4 shadow-rest">
                <span className={`flex h-14 w-14 flex-shrink-0 items-center justify-center rounded-2xl ${c.tone}`} aria-hidden><c.icon className="h-7 w-7" strokeWidth={1.8} /></span>
                <span className="min-w-0">
                  <span className="block font-display text-[26px] font-semibold leading-tight tracking-[-0.03em]">{c.value}</span>
                  <span className="block truncate text-[15px] text-muted-foreground">{c.label}</span>
                </span>
              </div>
            ))}
          </div>
        );
      })()}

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

      {/* Carpeta · buscador · columnas · eliminar todos */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" className="h-12 justify-between gap-2 rounded-xl border-primary/40 bg-primary/[0.04] px-4 text-[16px] font-semibold text-primary hover:bg-primary/[0.08] hover:text-primary lg:min-w-[240px]">
              <span className="flex items-center gap-2.5 truncate">
                {activeList === null ? <Folder className="h-5 w-5" /> : <FolderOpen className="h-5 w-5" />}
                <span className="truncate">{activeList === null ? "Todos" : (lists.find((l) => l.id === activeList)?.name || "Carpeta")} ({fmtNum(activeList === null ? totalCount : (lists.find((l) => l.id === activeList)?.leads?.[0]?.count ?? totalCount))})</span>
              </span>
              <ChevronDown className="h-4 w-4 flex-shrink-0 opacity-70" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-72">
            <DropdownMenuLabel className="text-xs text-muted-foreground">Carpetas</DropdownMenuLabel>
            <DropdownMenuItem className="gap-2.5" onClick={() => { setActiveList(null); setPage(0); setSelectedLeads(new Set()); }}>
              <Users className="h-4 w-4 text-muted-foreground" /><span className="flex-1">Todos</span>
              <span className="text-xs text-muted-foreground">{fmtNum(kpis && activeList === null ? kpis.total : totalCount)}</span>
              {activeList === null && <Check className="h-4 w-4 text-primary" />}
            </DropdownMenuItem>
            {lists.map((list) => (
              <DropdownMenuItem key={list.id} className="group/f gap-2.5" onClick={() => { setActiveList(list.id); setPage(0); setSelectedLeads(new Set()); }}>
                <Folder className="h-4 w-4 text-muted-foreground" /><span className="flex-1 truncate">{list.name}</span>
                <span className="text-xs text-muted-foreground">{fmtNum(list.leads?.[0]?.count || 0)}</span>
                {activeList === list.id && <Check className="h-4 w-4 text-primary" />}
                <button type="button" className="rounded p-0.5 text-destructive opacity-0 hover:bg-destructive/10 group-hover/f:opacity-100 focus-visible:opacity-100" aria-label={`Eliminar la carpeta ${list.name}`} title="Eliminar carpeta"
                  onClick={(e) => { e.stopPropagation(); e.preventDefault(); void handleDeleteList(list.id); }}>
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
            <DropdownMenuItem className="gap-2.5" onClick={() => setShowList(true)}><FolderPlus className="h-4 w-4 text-muted-foreground" /> Nueva carpeta</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <div className="relative flex-1">
          <Search className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
          <Input placeholder="Buscar por email, empresa o campaña…" className="h-12 rounded-xl pl-12 pr-10 text-[15px]" value={search} onChange={e => { setSearch(e.target.value); setSelectedLeads(new Set()); }} />
          {searching && <Loader2 className="absolute right-4 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-muted-foreground" />}
        </div>
        {selectedLeads.size > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm text-muted-foreground">{selectedLeads.size} sel.</span>
            <Button variant="outline" className="h-12 gap-2 rounded-xl px-4" onClick={() => { setMoveTargetList(""); setShowMoveDialog(true); }}>
              <ArrowRight className="h-4 w-4" /> Mover
            </Button>
            <Button variant="outline" className="h-12 gap-2 rounded-xl border-destructive/40 px-4 text-destructive hover:bg-destructive/5 hover:text-destructive" onClick={handleBulkDelete} disabled={deleting}>
              {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
              {deleting ? "…" : "Eliminar"}
            </Button>
          </div>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="outline" className="h-12 gap-2.5 rounded-xl px-4 text-[15px] font-semibold"><LayoutGrid className="h-5 w-5" /> Columnas <ChevronDown className="h-4 w-4 opacity-70" /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-60">
            <DropdownMenuLabel className="text-xs text-muted-foreground">Columnas visibles</DropdownMenuLabel>
            {COLUMNS.map((c) => (
              <DropdownMenuCheckboxItem key={c.key} checked={c.fixed || visibleCols.includes(c.key)} disabled={c.fixed} onCheckedChange={() => toggleCol(c.key)} onSelect={(e) => e.preventDefault()}>
                {c.label}
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        {totalCount > 0 && !inServerSearch && (
          <Button variant="destructive" className="h-12 gap-2 rounded-xl px-5 text-[15px] font-semibold shadow-md shadow-destructive/20" onClick={handleDeleteAll} disabled={deleting}>
            {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-[18px] w-[18px]" />}
            Eliminar todos
          </Button>
        )}
      </div>

      {/* Move Dialog */}
      <Dialog open={showMoveDialog} onOpenChange={setShowMoveDialog}>
        <DialogContent className="max-w-sm">
          <DialogHeader><DialogTitle>Mover {selectedLeads.size} leads</DialogTitle></DialogHeader>
          <div className="space-y-4">
            <Select value={moveTargetList} onValueChange={setMoveTargetList}>
              <SelectTrigger><SelectValue placeholder="Selecciona carpeta destino" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">Sin carpeta</SelectItem>
                {lists.map(l => <SelectItem key={l.id} value={l.id}>{l.name}</SelectItem>)}
              </SelectContent>
            </Select>
            <Button onClick={handleBulkMove} className="w-full" disabled={!moveTargetList} variant={moveTargetList ? "default" : "secondary"}>Mover</Button>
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
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
              Verificar al importar (1 moneda por correo)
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
            <DialogTitle className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-emerald-500" /> Verificar Leads</DialogTitle>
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
                      <span className={coinSt?.free ? "font-semibold text-success" : "font-semibold"}>{coinSt?.free ? "Gratis" : `${fmtNum(unverifiedTotalCount * COSTE_VERIFICAR)} monedas (1 por correo)`}</span>
                    </div>
                    <div className="flex justify-between gap-3">
                      <span className="text-muted-foreground">Tu saldo</span>
                      <span className="font-semibold tabular-nums">{!coinSt ? "…" : coinSt.free ? "∞" : fmtNum(coinSt.coins)} monedas</span>
                    </div>
                  </div>
                  {coinSt && !coinSt.free && coinSt.coins < unverifiedTotalCount * COSTE_VERIFICAR && (
                    <p className="text-[13.5px] text-destructive">
                      Con tu saldo se verificarán {fmtNum(coinSt.coins)} y el resto quedará pendiente.{" "}
                      <button type="button" className="font-semibold underline" onClick={() => openCoinStore()}>Comprar monedas</button>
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
        <div className="rounded-lg border bg-muted/30 p-3 space-y-2">
          <div className="flex items-center justify-between text-sm">
            <span className="flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /> Verificando leads...</span>
            <span>{verifyProgress.current} / {verifyProgress.total}</span>
          </div>
          <Progress value={verifyProgress.total > 0 ? (verifyProgress.current / verifyProgress.total) * 100 : 0} />
        </div>
      )}

      {inServerSearch && (
        <p className="text-[13px] text-muted-foreground" role="status">
          <b className="text-foreground">{searchTotal.toLocaleString("es-ES")}</b> {searchTotal === 1 ? "coincidencia" : "coincidencias"} en toda tu cuenta, incluidos los leads que están dentro de campañas
          {searchTotal > filtered.length ? ` · se muestran las ${filtered.length} más recientes (al eliminar, aparecen las siguientes)` : ""}.
        </p>
      )}
      {filtered.length === 0 ? (
        <Card>
          <CardContent className="p-12 text-center">
            <Users className="h-12 w-12 text-muted-foreground mx-auto mb-4" />
            <h3 className="font-display font-semibold mb-2">{search ? "Sin resultados" : "No tienes leads"}</h3>
            <p className="text-[15px] text-muted-foreground">{search ? (searching ? "Buscando…" : "Prueba con un email, una empresa o el nombre de una campaña.") : "Importa leads desde un CSV o añádelos manualmente."}</p>
          </CardContent>
        </Card>
      ) : (
        <Card className="overflow-hidden rounded-2xl border-border/60 shadow-rest">
          <CardContent className="p-0">
            <div className="overflow-x-auto">
              <ContactsTable rows={filtered} activity={activity} selected={selectedLeads} visible={visibleCols}
                onToggle={(id, on) => setSelectedLeads(prev => { const next = new Set(prev); on ? next.add(id) : next.delete(id); return next; })}
                onToggleAll={toggleSelectAll}
                onDelete={(row) => handleDelete(row.id, row.email)} />
            </div>
          </CardContent>
        </Card>
      )}

      {/* Pagination */}
      {totalPages > 1 && !inServerSearch && (
        <div className="flex items-center justify-between">
          <p className="text-[15px] text-muted-foreground">
            Mostrando {page * PAGE_SIZE + 1}–{Math.min((page + 1) * PAGE_SIZE, totalCount)} de {totalCount} leads
          </p>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" disabled={page === 0} onClick={() => { setPage(p => p - 1); setSelectedLeads(new Set()); }}>
              Anterior
            </Button>
            <Button variant="outline" size="sm" disabled={page >= totalPages - 1} onClick={() => { setPage(p => p + 1); setSelectedLeads(new Set()); }}>
              Siguiente
            </Button>
          </div>
        </div>
      )}
      </>)}
    </div>
  );
}
