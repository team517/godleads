// CRM (20-12-2026, diseño «CRM · Embudo de contactos» del Portal): los interesados de tus campañas
// entran solos desde Unibox y aquí los llevas hasta cliente. Embudo por etapas, valor con tu ticket
// medio, próximos pasos, llamadas y notas, reuniones de Google Calendar y follow-ups de Seguimiento.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { formatDistanceToNowStrict } from "date-fns";
import { es } from "date-fns/locale";
import { toast } from "sonner";
import { Columns3, List, Loader2, Plus, Search, Send, Settings2, Upload, X } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { useAppHref } from "@/components/leads/LeadsChrome";
import { gcalCall } from "@/components/settings/GoogleCalendarCard";
import {
  DEFAULT_SETTINGS, STAGES, applyFilter, displayName, meetingLive, money, nextOf, stageDef, totals, valueOf,
  type CrmContact, type CrmFilter, type CrmFollowupLite, type CrmMeeting, type CrmSettings, type CrmStage, type NextStep,
} from "@/lib/crm";
import {
  CrmNotReady, addActivity, createCampaignFromContacts, createContact, deleteContact, enrichFromLeads, importContacts, loadContacts, loadFollowups,
  loadMeetings, loadSettings, moveStage, saveSettings, updateContact,
} from "@/lib/crm-api";
import { BTN_GHOST, BTN_PRIMARY, CARD, CrmAvatar, MUTED, NextStepPill, SourceChip, StageChip } from "@/components/crm/CrmUi";
import { CrmDrawer } from "@/components/crm/CrmDrawer";
import { CrmDemoVideo } from "@/components/crm/CrmDemoVideo";
import { CampaignDialog, ImportDialog, NewContactDialog, ScheduleDialog, TicketDialog, type ScheduleResult } from "@/components/crm/CrmDialogs";

const FILTERS: { key: CrmFilter; label: string }[] = [
  { key: "todos", label: "Todos" },
  { key: "campanas", label: "De campañas" },
  { key: "importados", label: "Importados" },
  { key: "hoy", label: "Para hoy" },
  { key: "perdidos", label: "Perdidos" },
];

export default function CRM() {
  const { user } = useAuth();
  const uid = user?.id || null;
  const navigate = useNavigate();
  const href = useAppHref();
  const [params, setParams] = useSearchParams();
  const [contacts, setContacts] = useState<CrmContact[]>([]);
  const [settings, setSettings] = useState<CrmSettings>(DEFAULT_SETTINGS);
  const [state, setState] = useState<"loading" | "ready" | "not-ready" | "error">("loading");
  const [meetings, setMeetings] = useState<CrmMeeting[]>([]);
  const [followups, setFollowups] = useState<CrmFollowupLite[]>([]);
  const [gcalConnected, setGcalConnected] = useState(false);
  const [view, setView] = useState<"board" | "list">(() => (typeof localStorage !== "undefined" && localStorage.getItem("crm-view") === "list" ? "list" : "board"));
  const [filter, setFilter] = useState<CrmFilter>("todos");
  const [q, setQ] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [scheduleFor, setScheduleFor] = useState<CrmContact | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [newOpen, setNewOpen] = useState(false);
  const [ticketOpen, setTicketOpen] = useState(false);
  const [campaignOpen, setCampaignOpen] = useState(false);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropOn, setDropOn] = useState<CrmStage | null>(null);
  const [tick, setTick] = useState(0);
  const autoMoved = useRef(new Set<string>());

  const ticket = settings.ticket_medio;
  const setViewSaved = (v: "board" | "list") => { setView(v); try { localStorage.setItem("crm-view", v); } catch { /* nada */ } };

  /* ---------- Carga ---------- */
  const load = useCallback(async (quiet = false) => {
    if (!uid) return;
    if (!quiet) setState("loading");
    try {
      const [list, s] = await Promise.all([loadContacts(), loadSettings()]);
      setContacts(list); setSettings(s); setState("ready");
      const emails = list.map((c) => c.email);
      void loadMeetings(emails).then(setMeetings);
      void loadFollowups(emails).then(setFollowups);
      // Completa empresa, cargo, teléfono… con lo que ya sabemos de cada lead de las campañas.
      void enrichFromLeads(list).then((changed) => {
        if (!changed.length) return;
        const by = new Map(changed.map((c) => [c.id, c]));
        setContacts((prev) => prev.map((c) => by.get(c.id) || c));
      });
    } catch (e) {
      if (e instanceof CrmNotReady) setState("not-ready");
      else if (!quiet) setState("error");
    }
  }, [uid]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    gcalCall<{ connected?: boolean }>({ action: "status" }).then((s) => setGcalConnected(!!s?.connected)).catch(() => setGcalConnected(false));
  }, []);
  // Al volver a la pestaña, se recogen los interesados nuevos que hayan entrado desde Unibox.
  useEffect(() => {
    const on = () => { if (document.visibilityState === "visible") void load(true); };
    document.addEventListener("visibilitychange", on);
    return () => document.removeEventListener("visibilitychange", on);
  }, [load]);

  // ?email= (desde Unibox «Ver en CRM») abre su ficha; con &agendar=1 («Agendar reunión» en la
  // ficha lateral del Unibox) abre además el diálogo para agendar.
  useEffect(() => {
    const want = (params.get("email") || "").trim().toLowerCase();
    if (!want || state !== "ready") return;
    const hit = contacts.find((c) => c.email === want);
    if (hit) { setOpenId(hit.id); if (params.get("agendar") === "1") setScheduleFor(hit); }
    const next = new URLSearchParams(params); next.delete("email"); next.delete("agendar"); setParams(next, { replace: true });
  }, [params, state, contacts, setParams]);

  const meetingsBy = useMemo(() => {
    const m = new Map<string, CrmMeeting[]>();
    for (const x of meetings) m.set(x.attendee_email, [...(m.get(x.attendee_email) || []), x]);
    return m;
  }, [meetings]);
  const fusBy = useMemo(() => {
    const m = new Map<string, CrmFollowupLite[]>();
    for (const x of followups) m.set(x.contact_email, [...(m.get(x.contact_email) || []), x]);
    return m;
  }, [followups]);
  const nextFor = useCallback((c: CrmContact): NextStep => nextOf(c, meetingsBy.get(c.email) || [], fusBy.get(c.email) || []), [meetingsBy, fusBy]);

  /* ---------- Acciones ---------- */
  const replace = (c: CrmContact) => setContacts((prev) => prev.map((x) => (x.id === c.id ? { ...x, ...c } : x)));

  const patch = useCallback(async (c: CrmContact, p: Partial<CrmContact>, okMsg?: string) => {
    try { const next = await updateContact(c.id, p); replace(next); if (okMsg) toast.success(okMsg); return next; }
    catch { toast.error("No se pudo guardar. Inténtalo otra vez."); return null; }
  }, []);

  const stage = useCallback(async (c: CrmContact, s: CrmStage) => {
    if (!uid || c.stage === s) return;
    const prev = c;
    replace({ ...c, stage: s });
    try {
      const next = await moveStage(uid, c, s, stageDef(c.stage).label, stageDef(s).label);
      replace(next); setTick((n) => n + 1);
      if (s === "cliente") toast.success(`Nuevo cliente: ${displayName(c)}`, { description: `+${money(valueOf(c, ticket))} ganados este mes` });
      else toast(`${displayName(c)} → ${stageDef(s).label}`);
    } catch { replace(prev); toast.error("No se pudo mover. Inténtalo otra vez."); }
  }, [uid, ticket]);

  // Si ya tienes una reunión en Google Calendar con un interesado, pasa solo a «Reunión».
  useEffect(() => {
    if (!uid || !meetings.length) return;
    for (const c of contacts) {
      if (c.stage !== "interesado" || autoMoved.current.has(c.id)) continue;
      const m = (meetingsBy.get(c.email) || []).find((x) => meetingLive(x) && new Date(x.start_at).getTime() > new Date(c.created_at).getTime() - 14 * 86_400_000);
      if (!m) continue;
      autoMoved.current.add(c.id);
      void moveStage(uid, c, "reunion", "Interesado", "Reunión (Google Calendar)").then(replace).catch(() => { /* se intenta en la próxima carga */ });
    }
  }, [contacts, meetings, meetingsBy, uid]);

  const remove = useCallback(async (c: CrmContact) => {
    try { await deleteContact(c.id); setContacts((p) => p.filter((x) => x.id !== c.id)); setOpenId(null); toast("Quitado del CRM"); }
    catch { toast.error("No se pudo quitar"); }
  }, []);

  const scheduled = useCallback(async (c: CrmContact, r: ScheduleResult) => {
    if (!uid) return;
    try {
      const first = displayName(c).split(/\s+/)[0];
      let next = await updateContact(c.id, { next_step: `${r.kindLabel} con ${first}`, next_step_at: r.start.toISOString() });
      await addActivity(uid, c.id, "reunion", `${r.title} · ${r.start.toLocaleString("es-ES", { weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" })}`, { minutes: r.minutes });
      if (r.moveToMeeting && c.stage === "interesado") next = await moveStage(uid, next, "reunion", "Interesado", "Reunión");
      replace(next); setTick((n) => n + 1);
      toast.success("Google Calendar abierto", { description: "Pulsa «Guardar» allí y le llega la invitación. Ya lo tienes como próximo paso." });
    } catch { toast.error("Se abrió Google Calendar, pero no se pudo guardar en el CRM"); }
  }, [uid]);

  const followup = (c: CrmContact) => navigate(href(`/seguimiento?tab=followups&email=${encodeURIComponent(c.email)}`));
  const unibox = (c: CrmContact) => navigate(href(`/unibox?q=${encodeURIComponent(c.email)}`));

  const saveTicket = async (s: CrmSettings) => {
    if (!user) return;
    try { await saveSettings(user.id, s); setSettings(s); toast.success("Ticket medio guardado"); }
    catch { toast.error("No se pudo guardar"); throw new Error("save"); }
  };

  /* ---------- Vista ---------- */
  const t = useMemo(() => totals(contacts, ticket), [contacts, ticket]);
  const shown = useMemo(() => {
    const list = applyFilter(contacts, filter, q, new Date(), (c) => nextFor(c).at);
    const due = (c: CrmContact) => { const n = nextFor(c); return n.at ? new Date(n.at).getTime() : Number.POSITIVE_INFINITY; };
    return [...list].sort((a, b) => due(a) - due(b) || new Date(b.last_activity_at).getTime() - new Date(a.last_activity_at).getTime());
  }, [contacts, filter, q, nextFor]);
  const open = contacts.find((c) => c.id === openId) || null;
  const upcomingMeetings = useMemo(() => {
    const now = Date.now(), lim = now + 14 * 86_400_000;
    return meetings.filter((m) => meetingLive(m) && new Date(m.start_at).getTime() >= now && new Date(m.start_at).getTime() <= lim).length;
  }, [meetings]);
  const interestedNoValue = contacts.filter((c) => c.stage === "interesado" && c.value == null).length;
  const counts = useMemo(() => ({ hoy: applyFilter(contacts, "hoy", "", new Date(), (c) => nextFor(c).at).length, perdidos: contacts.filter((c) => c.stage === "perdido").length }), [contacts, nextFor]);

  if (!user) return null;

  if (state === "not-ready") return (
    <div className="mx-auto mt-6 max-w-[1040px]" role="status">
      <CrmDemoVideo />
      <div className="mt-7 text-center">
        <h2 className="text-[22px] font-extrabold">Estamos activando tu CRM</h2>
        <p className={`mt-2 text-[15px] ${MUTED}`}>En unos minutos tendrás aquí a todos tus interesados. Vuelve a entrar en un rato.</p>
        <button type="button" className={`${BTN_GHOST} mt-5`} onClick={() => void load()}>Reintentar</button>
      </div>
    </div>
  );
  if (state === "error") return (
    <div className={`mx-auto mt-10 max-w-[520px] px-6 py-14 text-center ${CARD}`} role="alert">
      <h2 className="text-[18px] font-bold">No se pudo cargar el CRM</h2>
      <p className={`mt-1.5 text-[14.5px] ${MUTED}`}>Puede ser un corte momentáneo de conexión.</p>
      <button type="button" className={`${BTN_PRIMARY} mt-5`} onClick={() => void load()}>Reintentar</button>
    </div>
  );

  return (
    <div className="font-sans text-[#18181B] dark:text-[#EFF1F5]">
      {/* Cabecera */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[28px] font-extrabold leading-tight tracking-[-0.03em] sm:text-[32px]">CRM</h1>
          <p className={`mt-1 text-[15px] ${MUTED}`}>Tus interesados entran solos desde Unibox. Llévalos de la respuesta al cliente.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={BTN_GHOST} onClick={() => setTicketOpen(true)} title="Tu ticket medio por cliente">
            <Settings2 className="h-4 w-4" />Ticket {ticket ? <b>{money(ticket)}</b> : <span className="text-[#1D33FD] dark:text-[#8E9BFF]">sin poner</span>}
          </button>
          {contacts.length > 0 && (
            <button type="button" className={BTN_GHOST} onClick={() => setCampaignOpen(true)} title="Crea una campaña con tus interesados o tus clientes como leads">
              <Send className="h-4 w-4 text-[#6A1BFD] dark:text-[#B9A4FF]" />Crear campaña
            </button>
          )}
          <button type="button" className={BTN_GHOST} onClick={() => setImportOpen(true)}><Upload className="h-4 w-4" />Importar</button>
          <button type="button" className={BTN_PRIMARY} onClick={() => setNewOpen(true)}><Plus className="h-4 w-4" />Nuevo contacto</button>
        </div>
      </div>

      {/* Cifras (con el CRM vacío no se enseñan ceros: habla el vídeo) */}
      {(state === "loading" || contacts.length > 0) && <>
      <div className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        <Stat label="Contactos" value={String(contacts.filter((c) => c.stage !== "perdido").length)} sub={`${t.clients} cliente${t.clients === 1 ? "" : "s"}`} />
        <Stat label="Interesados" value={String(t.interested)} sub={ticket ? `Potencial ${money(t.interestedValue, true)}` : "Pon tu ticket para ver cuánto valen"} onClick={ticket ? undefined : () => setTicketOpen(true)} accent="#16A34A" />
        <Stat label="Reuniones" value={String(contacts.filter((c) => c.stage === "reunion").length)} sub={gcalConnected || upcomingMeetings > 0 ? `${upcomingMeetings} en tu calendario (14 días)` : meetings.length ? "De tu Google Calendar" : "Conecta Google Calendar"} accent="#1D33FD" />
        <Stat label="En juego" value={money(t.open, true)} sub={`Previsión ${money(t.forecast, true)}`} accent="#6A1BFD" />
        <Stat label="Ganado este mes" value={money(t.wonMonth, true)} sub={`${t.wonMonthCount} cliente${t.wonMonthCount === 1 ? "" : "s"} nuevo${t.wonMonthCount === 1 ? "" : "s"}`} accent="#0C7A4B" gradient />
      </div>

      {/* Barra */}
      <div className="mt-5 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1 sm:max-w-[320px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#A1A1AA]" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar nombre, empresa, email…" aria-label="Buscar en el CRM"
            className="w-full whitespace-nowrap rounded-[12px] border border-[#E4E4E7] bg-white py-2.5 pl-9 pr-8 text-[14px] outline-none focus:border-[#1D33FD] dark:border-[#323C52] dark:bg-[#161B2A]" />
          {q && <button type="button" onClick={() => setQ("")} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[#A1A1AA] hover:text-[#18181B]" aria-label="Borrar búsqueda"><X className="h-4 w-4" /></button>}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {FILTERS.filter((f) => f.key !== "perdidos" || counts.perdidos > 0).map((f) => (
            <button key={f.key} type="button" onClick={() => setFilter(f.key)} aria-pressed={filter === f.key}
              className={`rounded-full px-3.5 py-2 text-[13.5px] font-bold transition ${filter === f.key ? "bg-[#18181B] text-white dark:bg-white dark:text-[#18181B]" : "bg-white text-[#3F3F46] ring-1 ring-[#E4E4E7] hover:ring-[#C9CBF5] dark:bg-[#161B2A] dark:text-[#C9D0E0] dark:ring-[#323C52]"}`}>
              {f.label}
              {f.key === "hoy" && counts.hoy > 0 && <span className="ml-1.5 rounded-full bg-[#F59E0B] px-1.5 text-[11.5px] text-white">{counts.hoy}</span>}
              {f.key === "perdidos" && <span className="ml-1.5 opacity-60">{counts.perdidos}</span>}
            </button>
          ))}
        </div>
        <div className="ml-auto flex rounded-[12px] bg-[#F4F4F8] p-1 dark:bg-white/5" role="group" aria-label="Vista">
          {([["board", Columns3, "Embudo"], ["list", List, "Lista"]] as const).map(([k, I, l]) => (
            <button key={k} type="button" onClick={() => setViewSaved(k)} aria-pressed={view === k}
              className={`inline-flex items-center gap-1.5 rounded-[9px] px-3 py-1.5 text-[13px] font-bold transition ${view === k ? "bg-white text-[#18181B] shadow-sm dark:bg-[#232B3D] dark:text-white" : MUTED}`}>
              <I className="h-4 w-4" />{l}
            </button>
          ))}
        </div>
      </div>

      </>}

      {state === "loading" ? (
        <p className={`flex items-center justify-center gap-2 py-24 text-[14px] ${MUTED}`}><Loader2 className="h-4 w-4 animate-spin" />Cargando tu CRM…</p>
      ) : contacts.length === 0 ? (
        <Empty onImport={() => setImportOpen(true)} onNew={() => setNewOpen(true)} onUnibox={() => navigate(href("/unibox"))} />
      ) : view === "board" && filter !== "perdidos" ? (
        <div className="-mx-1 mt-4 overflow-x-auto px-1 pb-4">
          <div className="grid min-w-[1040px] grid-cols-5 gap-2.5">
            {STAGES.map((s) => {
              const col = shown.filter((c) => c.stage === s.key);
              const sum = col.reduce((a, c) => a + valueOf(c, ticket), 0);
              return (
                <section key={s.key} aria-label={s.label}
                  onDragOver={(e) => { if (dragId) { e.preventDefault(); setDropOn(s.key); } }}
                  onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setDropOn(null); }}
                  onDrop={(e) => { e.preventDefault(); const c = contacts.find((x) => x.id === dragId); setDropOn(null); setDragId(null); if (c) void stage(c, s.key); }}
                  className={`flex min-h-[420px] flex-col rounded-[18px] p-2 transition ${dropOn === s.key ? "bg-[#EEF0FF] ring-2 ring-[#1D33FD]/40 dark:bg-indigo-500/10" : "bg-[#F6F6FA] dark:bg-white/[.03]"}`}>
                  <header className="flex items-center justify-between px-2 pb-2.5 pt-1.5">
                    <span className="flex items-center gap-2 text-[14px] font-extrabold"><i className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />{s.label}<span className={`text-[13px] font-bold ${MUTED}`}>{col.length}</span></span>
                    <span className="text-[13px] font-extrabold" style={{ color: s.color }}>{money(sum, true)}</span>
                  </header>
                  <div className="flex flex-1 flex-col gap-2">
                    {col.map((c) => (
                      <Card key={c.id} c={c} ticket={ticket} next={nextFor(c)} dragging={dragId === c.id}
                        onOpen={() => setOpenId(c.id)} onDragStart={() => setDragId(c.id)} onDragEnd={() => { setDragId(null); setDropOn(null); }} />
                    ))}
                    {col.length === 0 && <p className={`rounded-[14px] border-2 border-dashed border-[#E4E4E7] px-3 py-6 text-center text-[12.5px] dark:border-[#2A3346] ${MUTED}`}>{dragId ? "Suelta aquí" : "Nadie aquí todavía"}</p>}
                  </div>
                </section>
              );
            })}
          </div>
        </div>
      ) : (
        <ListView rows={shown} ticket={ticket} nextFor={nextFor} onOpen={(c) => setOpenId(c.id)} onStage={stage} />
      )}

      <CrmDrawer contact={open} userId={user.id} ticket={ticket} meetings={meetings} followups={followups} gcalConnected={gcalConnected}
        onClose={() => setOpenId(null)} onPatch={patch} onStage={stage} onDelete={remove} onSchedule={(c) => setScheduleFor(c)}
        onFollowup={followup} onUnibox={unibox} activityTick={tick} />
      <ScheduleDialog contact={scheduleFor} gcalConnected={gcalConnected} onClose={() => setScheduleFor(null)} onDone={scheduled} />
      <ImportDialog open={importOpen} onClose={() => setImportOpen(false)} onImport={async ({ drafts, stage: st, fileName }) => {
        try {
          const r = await importContacts(user.id, drafts, st, fileName);
          toast.success(`${r.inserted} contacto${r.inserted === 1 ? "" : "s"} importado${r.inserted === 1 ? "" : "s"}`, { description: r.merged ? `${r.merged} ya estaban: se completaron sus datos` : undefined });
          await load(true);
        } catch { toast.error("No se pudo importar. Inténtalo otra vez."); throw new Error("import"); }
      }} />
      <NewContactDialog open={newOpen} onClose={() => setNewOpen(false)} onCreate={async (d) => {
        try {
          const { contact, existed } = await createContact(user.id, { ...d, source: "manual", note: d.note || null });
          if (existed) toast("Ya estaba en tu CRM", { description: "Te abro su ficha." });
          else { setContacts((p) => [contact, ...p]); toast.success("Añadido al CRM"); }
          setOpenId(contact.id);
          return true;
        } catch { toast.error("No se pudo añadir. Inténtalo otra vez."); return false; }
      }} />
      <CampaignDialog open={campaignOpen} contacts={contacts} onClose={() => setCampaignOpen(false)} onCreate={async (name, list, onProgress) => {
        try {
          const r = await createCampaignFromContacts(user.id, name, list, onProgress);
          toast.success(`Campaña creada con ${r.added} lead${r.added === 1 ? "" : "s"}`, { description: r.blocked ? `${r.blocked} no se añadieron porque están en Bloqueados.` : "Escribe la secuencia y lánzala cuando quieras." });
          setCampaignOpen(false);
          navigate(href("/campaigns"), { state: { abrir: r.campaignId, pestana: "editor" } });
        } catch { toast.error("No se pudo crear la campaña. Inténtalo otra vez."); }
      }} />
      <TicketDialog open={ticketOpen} settings={settings} interested={t.interested} interestedNoValue={interestedNoValue} onClose={() => setTicketOpen(false)} onSave={saveTicket} />
    </div>
  );
}

function Stat({ label, value, sub, accent, gradient, onClick }: { label: string; value: string; sub: string; accent?: string; gradient?: boolean; onClick?: () => void }) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag type={onClick ? "button" : undefined} onClick={onClick} className={`${CARD} px-4 py-3.5 text-left ${onClick ? "transition hover:border-[#C9CBF5]" : ""}`}>
      <p className={`flex items-center gap-1.5 text-[12.5px] font-bold ${MUTED}`}>{accent && <i className="h-2 w-2 rounded-full" style={{ background: accent }} />}{label}</p>
      <p className={`mt-1 truncate text-[26px] font-extrabold leading-tight tracking-[-0.03em] ${gradient ? "bg-[linear-gradient(90deg,#0C7A4B,#16A34A)] bg-clip-text text-transparent" : ""}`}>{value}</p>
      <p className={`mt-0.5 truncate text-[12.5px] ${onClick ? "font-semibold text-[#1D33FD] dark:text-[#8E9BFF]" : MUTED}`}>{sub}</p>
    </Tag>
  );
}

function Card({ c, ticket, next, dragging, onOpen, onDragStart, onDragEnd }: { c: CrmContact; ticket: number; next: NextStep; dragging: boolean; onOpen: () => void; onDragStart: () => void; onDragEnd: () => void }) {
  return (
    <button type="button" draggable onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", c.id); onDragStart(); }} onDragEnd={onDragEnd} onClick={onOpen}
      className={`group w-full cursor-grab rounded-[14px] border border-[#E6E6EF] bg-white p-3 text-left shadow-[0_1px_2px_rgba(16,24,40,.04)] transition hover:-translate-y-px hover:border-[#C9CBF5] hover:shadow-[0_8px_20px_rgba(29,51,253,.10)] active:cursor-grabbing dark:border-[#2A3346] dark:bg-[#161B2A] ${dragging ? "opacity-40" : ""}`}>
      <div className="flex items-start gap-2.5">
        <CrmAvatar c={c} size={34} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[14px] font-bold leading-tight">{displayName(c)}</p>
          <p className={`truncate text-[12.5px] ${MUTED}`}>{[c.title, c.company].filter(Boolean).join(" · ") || c.email}</p>
        </div>
      </div>
      <div className="mt-2 flex items-center justify-between gap-2">
        <SourceChip c={c} />
        <b className={`shrink-0 text-[13.5px] ${c.value == null ? MUTED : ""}`} title={c.value == null ? "Ticket medio" : "Valor propio"}>{ticket || c.value != null ? money(valueOf(c, ticket)) : ""}</b>
      </div>
      <NextStepPill text={next.text} at={next.at} meeting={next.kind === "reunion"} stack className="mt-2" />
      <p className={`mt-1.5 text-[11.5px] ${MUTED}`}>{formatDistanceToNowStrict(new Date(c.last_activity_at), { locale: es, addSuffix: true })}</p>
    </button>
  );
}

function ListView({ rows, ticket, nextFor, onOpen, onStage }: { rows: CrmContact[]; ticket: number; nextFor: (c: CrmContact) => NextStep; onOpen: (c: CrmContact) => void; onStage: (c: CrmContact, s: CrmStage) => Promise<void> }) {
  if (!rows.length) return <p className={`py-20 text-center text-[14px] ${MUTED}`}>Nadie coincide con este filtro.</p>;
  return (
    <div className={`mt-4 overflow-x-auto ${CARD}`}>
      <table className="w-full min-w-[920px] text-left text-[14px]">
        <thead><tr className={`border-b border-[#EEEEF3] text-[12px] font-extrabold uppercase tracking-[.06em] dark:border-[#232B3D] ${MUTED}`}>
          <th className="px-4 py-3">Contacto</th><th className="px-3 py-3">Etapa</th><th className="px-3 py-3 text-right">Valor</th><th className="px-3 py-3">Próximo paso</th><th className="px-3 py-3">Origen</th><th className="px-4 py-3">Última actividad</th>
        </tr></thead>
        <tbody>
          {rows.map((c) => {
            const n = nextFor(c);
            return (
              <tr key={c.id} onClick={() => onOpen(c)} className="cursor-pointer border-b border-[#F1F1F5] last:border-0 transition hover:bg-[#F8F8FC] dark:border-[#1E2536] dark:hover:bg-white/[.03]">
                <td className="px-4 py-2.5"><div className="flex items-center gap-2.5"><CrmAvatar c={c} size={32} /><div className="min-w-0"><p className="truncate font-bold">{displayName(c)}</p><p className={`truncate text-[12.5px] ${MUTED}`}>{c.company || c.email}</p></div></div></td>
                <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                  <label className="relative inline-flex cursor-pointer">
                    <StageChip stage={c.stage} />
                    <select className="absolute inset-0 cursor-pointer opacity-0" value={c.stage} onChange={(e) => void onStage(c, e.target.value as CrmStage)} aria-label={`Etapa de ${displayName(c)}`}>
                      {[...STAGES, stageDef("perdido")].map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                    </select>
                  </label>
                </td>
                <td className={`px-3 py-2.5 text-right font-bold ${c.value == null ? MUTED : ""}`} title={c.value == null && !ticket ? "Pon tu ticket medio para ver su valor" : undefined}>{c.value == null && !ticket ? "—" : money(valueOf(c, ticket))}</td>
                <td className="max-w-[260px] px-3 py-2.5"><NextStepPill text={n.text} at={n.at} meeting={n.kind === "reunion"} /></td>
                <td className="max-w-[180px] px-3 py-2.5"><SourceChip c={c} /></td>
                <td className={`whitespace-nowrap px-4 py-2.5 text-[13px] ${MUTED}`}>{formatDistanceToNowStrict(new Date(c.last_activity_at), { locale: es, addSuffix: true })}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Empty({ onImport, onNew, onUnibox }: { onImport: () => void; onNew: () => void; onUnibox: () => void }) {
  return (
    <div className="mx-auto mt-6 max-w-[1040px]">
      <CrmDemoVideo />
      <div className="mt-7 flex flex-col items-center text-center">
        <h2 className="text-[24px] font-extrabold tracking-[-0.02em] sm:text-[26px]">Tu CRM está listo</h2>
        <p className={`mt-2 max-w-[560px] text-[15px] ${MUTED}`}>Cada respuesta que se marque como «Interesado» en Unibox entra aquí sola. También puedes subir tus clientes actuales o añadir a alguien a mano.</p>
        <div className="mt-5 flex flex-wrap justify-center gap-2">
          <button type="button" className={BTN_PRIMARY} onClick={onImport}><Upload className="h-4 w-4" />Importar clientes</button>
          <button type="button" className={BTN_GHOST} onClick={onNew}><Plus className="h-4 w-4" />Nuevo contacto</button>
          <button type="button" className={BTN_GHOST} onClick={onUnibox}>Ir a Unibox</button>
        </div>
      </div>
    </div>
  );
}
