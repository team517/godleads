import { useAuth } from "@/contexts/AuthContext";
import { Link } from "react-router-dom";
import { useCallback, useEffect, useRef, useState } from "react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { EmbudoPanel, type FunnelLead } from "@/components/seguimiento/EmbudoPanel";
import { ReunionesPanel, upcomingMeetings, type GcalMeeting } from "@/components/seguimiento/ReunionesPanel";
import { FollowupsView, cleanBody, type SegConvMsg, type SegFollowup, type SegSearchResult, type SegThread } from "@/components/seguimiento/FollowupsView";
import { D, Ic, SegHeader, type SegTab } from "@/components/seguimiento/SegUi";
import { EsquemasPanel, type Entra } from "@/components/esquemas/Esquemas";
import { ElegirEsquema } from "@/components/esquemas/ElegirEsquema";
import { conEsquemas } from "../../supabase/functions/_shared/esquemas";
import { gcalCall, type GcalStatus } from "@/components/settings/GoogleCalendarCard";
import { SegConnectCalendar } from "@/components/seguimiento/SegConnectCalendar";
import { stateMatchesUser, useImpersonation } from "@/lib/impersonation";
import { useSubscription } from "@/contexts/SubscriptionContext";
import { PISTA_VARIACION, fechaReprogramacion, hiloTrasUltimo, ultimosEnvios, type EnvioReciente, type FollowUp } from "@/lib/seguimiento-log";

// Seguimiento — busca EN VIVO (IMAP) los distintos hilos con una persona, importa SOLO el que
// eliges, responde y programa follow-ups en un calendario del mes con arrastrar. Los follow-ups
// los envía solo el cron send-followups (desde team@, con hilo). La IA propone la respuesta.
// Rediseño 18-12-2026: 1:1 con el diseño «Seguimiento» (cabecera, pestañas con cifras, hero animado).
const TEAM_ACCOUNT = "a638362a-dff1-4d44-9d27-f2e7390d15fc"; // team@onepulso.online (buzón por defecto del dueño)
const OWNER_EMAIL = "hello@onepulso.blog";
const BOX_KEY = "seg-box";
/** Un buzón del usuario desde el que se buscan conversaciones y salen los follow-ups. */
type SegBox = { id: string; email: string; host: string; name: string };
const fmt = (v?: number | string) => v ? new Date(v).toLocaleString("es-ES", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : "";
type Tab = SegTab;
/** «2026-12-22T10:00» (para el campo de fecha y hora) de una fecha local. */
const localInput = (d: Date) => { const p = (n: number) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
/** Por defecto, el follow-up nuevo va 3 días laborables después a las 10:00 (como en el diseño). */
const defaultSchedule = () => { const d = fechaReprogramacion(null); d.setHours(10, 0, 0, 0); return localInput(d); };

export default function Seguimiento() {
  const { user } = useAuth();
  // Pestañas (07-12-2026): Follow-ups, Reuniones (Google Calendar) y Embudo. Se recuerda la última.
  const [tab, setTabState] = useState<Tab>(() => {
    try {
      const want = new URLSearchParams(window.location.search).get("tab") || localStorage.getItem("seg-tab");
      if (want === "esquemas") return conEsquemas(user?.email) ? want : "followups";
      return want === "reuniones" || want === "embudo" ? want : "followups";
    } catch { return "followups"; }
  });
  const setTab = (t: Tab) => { setTabState(t); try { localStorage.setItem("seg-tab", t); } catch { /* nada */ } };
  const [query, setQuery] = useState("");
  const [threads, setThreads] = useState<SegSearchResult[]>([]);
  // «Importar a un esquema»: la conversación elegida y, al escoger el esquema, con qué se abre.
  const [aEsquema, setAEsquema] = useState<SegSearchResult | null>(null), [entra, setEntra] = useState<Entra | null>(null);
  useEffect(() => { if (tab !== "esquemas") setEntra(null); }, [tab]);
  const [searched, setSearched] = useState(false);
  const [searching, setSearching] = useState(false);
  const [active, setActive] = useState<SegSearchResult | null>(null);
  const [conv, setConv] = useState<SegConvMsg[]>([]);
  const [importing, setImporting] = useState(false);
  const [refs, setRefs] = useState<{ inReplyTo: string; references: string }>({ inReplyTo: "", references: "" });
  const [subject, setSubject] = useState("");
  const [bodyText, setBodyText] = useState("");
  const [aiLoading, setAiLoading] = useState(false);
  const [sending, setSending] = useState(false);
  const [scheduleAt, setScheduleAt] = useState("");
  const [followups, setFollowups] = useState<SegFollowup[]>([]);
  const [segThreads, setSegThreads] = useState<SegThread[]>([]);
  const [selId, setSelId] = useState<string | null>(null); // follow-up abierto en el panel del calendario
  const [lastMsg, setLastMsg] = useState<{ subject: string | null; text: string } | null>(null);
  const [convPreview, setConvPreview] = useState<{ fu: SegFollowup; messages: SegConvMsg[] } | null>(null); // conversación + follow-up
  const [convLoading, setConvLoading] = useState(false);
  const [calMonth, setCalMonth] = useState(() => { const d = new Date(); return { y: d.getFullYear(), m: d.getMonth() }; });
  // 19-12-2026: Seguimiento es para todos. Cada uno trabaja con SUS buzones (el dueño, team@ por defecto)
  // y necesita su Google Calendar conectado (Reuniones y Embudo salen de ahí).
  const isOwner = (user?.email || "").toLowerCase() === OWNER_EMAIL;
  const [boxes, setBoxes] = useState<SegBox[] | null>(null);
  const [boxId, setBoxIdState] = useState<string | null>(() => { try { return localStorage.getItem(BOX_KEY); } catch { return null; } });
  const setBoxId = (id: string) => { setBoxIdState(id); try { localStorage.setItem(BOX_KEY, id); } catch { /* nada */ } };
  const box: SegBox | null = boxes ? (boxes.find((b) => b.id === boxId) || boxes.find((b) => b.id === TEAM_ACCOUNT) || boxes[0] || null) : null;
  const mailbox = { email: box?.email || "", host: box?.host || "" };
  const [gcal, setGcal] = useState<GcalStatus | null>(null);
  // El admin (y el equipo dentro de la cuenta de un cliente) entra siempre: no puede iniciar sesión en
  // el Google del cliente. Reuniones y Embudo enseñan entonces su propio aviso de «sin conectar».
  const { isAdmin } = useSubscription();
  const impersonation = useImpersonation();
  const hayEsquemas = conEsquemas(user?.email); // los esquemas no necesitan el calendario
  const skipCalendarGate = hayEsquemas || isAdmin || stateMatchesUser(impersonation, user?.id);
  const [syncedAt, setSyncedAt] = useState<number | null>(null);
  const [, setTick] = useState(0);
  const [counts, setCounts] = useState<{ mt: number | null; fn: number | null; es?: number }>({ mt: null, fn: null });
  // Cuántos clientes te esperan en Esquemas, aunque estés en otra pestaña (al abrirla ya lo lleva ella).
  useEffect(() => {
    if (!hayEsquemas || !user?.id || tab === "esquemas") return;
    let vivo = true;
    void (supabase as any).from("esquema_personas").select("id", { count: "exact", head: true }).eq("owner_id", user.id).eq("estado", "esperando") // eslint-disable-line @typescript-eslint/no-explicit-any
      .then(({ count }: { count: number | null }) => { if (vivo && count !== null) setCounts((c) => ({ ...c, es: count })); });
    return () => { vivo = false; };
  }, [hayEsquemas, user?.id, tab]);

  const callImap = async (payload: Record<string, unknown>, timeoutMs = 55000) => {
    // Race the invoke against a timeout so a stalled IMAP call can NEVER leave the spinner hanging.
    // The backend already bails to a DB rebuild at ~28s, so this only fires in a real network stall.
    if (!box) throw new Error("Elige un buzón");
    const invoke = supabase.functions.invoke("imap-conversations", { body: { ...payload, account_id: box.id } });
    const timeout = new Promise<never>((_, rej) => setTimeout(() => rej(new Error("La conexión tardó demasiado. Reintenta.")), timeoutMs));
    const { data, error } = await Promise.race([invoke, timeout]) as any;
    if (error) throw error;
    if ((data as any)?.error) throw new Error((data as any).error);
    return data as any;
  };

  const openFuConversation = async (f: SegFollowup) => {
    setConvPreview({ fu: f, messages: [] }); setConvLoading(true);
    try {
      const d = await callImap({ action: "import", contactEmail: f.contact_email, subject: f.subject || "" });
      setConvPreview({ fu: f, messages: (d.messages || []) as SegConvMsg[] });
    } catch (e: any) { toast.error(`No se pudo cargar: ${e?.message || e}`); }
    setConvLoading(false);
  };

  // ── Registro de últimos envíos + "Volver a programar follow-up" ──
  const [envios, setEnvios] = useState<FollowUp[]>([]);
  const [respondio, setRespondio] = useState<Record<string, string>>({}); // contacto → última respuesta
  const [reprogramando, setReprogramando] = useState<string | null>(null);
  const loadEnvios = async () => {
    try {
      const { data } = await (supabase as any).from("follow_ups").select("*").in("status", ["sent", "scheduled"]).order("updated_at", { ascending: false }).limit(400);
      const rows = ((data as FollowUp[]) || []);
      setEnvios(rows);
      // ¿Ha contestado alguien DESPUÉS de nuestro último envío? (en cualquier buzón del owner)
      const regs = ultimosEnvios(rows);
      const contactos = regs.map((e) => e.ultimo.contact_email.toLowerCase());
      if (!contactos.length) { setRespondio({}); return; }
      const desde = regs.reduce((min, e) => Math.min(min, Date.parse(e.ultimo.sent_at || e.ultimo.scheduled_at)), Date.now());
      const { data: resp } = await (supabase as any).from("inbox_messages").select("from_email, received_at")
        .eq("is_sent", false).in("from_email", contactos).gt("received_at", new Date(desde).toISOString())
        .order("received_at", { ascending: false }).limit(500);
      const map: Record<string, string> = {};
      for (const r of (resp as any[]) || []) { const k = String(r.from_email || "").toLowerCase(); if (!map[k]) map[k] = r.received_at; }
      setRespondio(map);
    } catch { /* */ }
  };
  const loadFollowups = async () => {
    // Los programados (futuro) salen primero en orden descendente; los enviados recientes, detrás.
    try {
      const { data } = await (supabase as any).from("follow_ups").select("*").in("status", ["scheduled", "sent", "error"]).order("scheduled_at", { ascending: false }).limit(300);
      setFollowups((data as SegFollowup[]) || []); setSyncedAt(Date.now());
    } catch { /* */ }
    void loadEnvios(); // el registro de últimos envíos se pone al día con el calendario
  };
  const loadSegThreads = async () => {
    try { const { data } = await (supabase as any).from("seg_threads").select("*").order("last_imported_at", { ascending: false }).limit(100); setSegThreads((data as SegThread[]) || []); } catch { /* */ }
  };
  const registro: EnvioReciente[] = ultimosEnvios(envios);
  const reprogramar = async (e: EnvioReciente) => {
    const u = e.ultimo;
    const k = u.contact_email.toLowerCase();
    const r = respondio[k];
    if (r && Date.parse(r) > Date.parse(u.sent_at || u.scheduled_at)
      && !window.confirm(`${u.contact_name || u.contact_email} ya te respondió el ${fmt(r)}. ¿Programar otro follow-up igualmente?`)) return;
    setReprogramando(u.id);
    try {
      const historial = [...e.anteriores].reverse().concat(u)
        .map((f) => ({ role: "assistant", text: cleanBody(f.body).slice(0, 900) }));
      const { data, error } = await supabase.functions.invoke("client-service-agent", {
        body: { action: "followup", strict: true, contact_name: u.contact_name || u.contact_email, history: historial, hint: PISTA_VARIACION, sender_name: box?.name || "" },
      });
      const cuerpo = String((data as any)?.reply || "").trim();
      if (error || !cuerpo) { toast.error((data as any)?.error || "La IA no pudo preparar la variación. Inténtalo otra vez."); return; }
      const cuando = fechaReprogramacion(u.sent_at);
      const hilo = hiloTrasUltimo(u);
      const { data: nuevo, error: insErr } = await (supabase as any).from("follow_ups").insert({
        account_id: (u as any).account_id || box?.id, contact_email: u.contact_email, contact_name: u.contact_name || null,
        subject: u.subject || "Seguimiento", body: cuerpo, scheduled_at: cuando.toISOString(),
        in_reply_to: hilo.inReplyTo || null, references_hdr: hilo.references || null,
      }).select("*").single();
      if (insErr || !nuevo) { toast.error(`No se pudo programar: ${insErr?.message || "error"}`); return; }
      toast.success(`Follow-up programado para ${fmt(cuando.toISOString())} (variación del último). Revísalo en el calendario.`);
      setCalMonth({ y: cuando.getFullYear(), m: cuando.getMonth() });
      await loadFollowups();
      setSelId(nuevo.id);
    } catch (err: any) { toast.error(`No se pudo programar: ${err?.message || err}`); }
    finally { setReprogramando(null); }
  };

  useEffect(() => {
    void loadFollowups(); void loadSegThreads();
    const iv = setInterval(() => { void loadFollowups(); void loadSegThreads(); }, 60000);
    const tk = setInterval(() => setTick((x) => x + 1), 30000);
    // Los buzones del usuario con IMAP (para buscar conversaciones) y SMTP (para enviar).
    if (user) {
      (supabase as any).from("email_accounts").select("id, email, imap_host, smtp_host, first_name, last_name, status")
        .eq("user_id", user.id).eq("status", "connected").not("imap_host", "is", null).not("smtp_host", "is", null).order("email").limit(1000)
        .then(({ data }: any) => setBoxes(((data as any[]) || []).map((a) => ({
          id: a.id, email: a.email, host: String(a.imap_host || ""), name: [a.first_name, a.last_name].filter(Boolean).join(" ").trim(),
        }))), () => setBoxes([]));
    }
    // Google Calendar (obligatorio) y las cifras de Reuniones y Embudo.
    gcalCall({ action: "status" }).then(async (s) => {
      setGcal(s);
      if (!s.connected) return;
      const [m, f] = await Promise.allSettled([gcalCall<{ meetings: GcalMeeting[] }>({ action: "meetings" }), gcalCall<{ leads: FunnelLead[] }>({ action: "funnel" })]);
      setCounts({ mt: m.status === "fulfilled" ? upcomingMeetings(m.value.meetings || []) : null, fn: f.status === "fulfilled" ? (f.value.leads || []).length : null });
    }, (e: any) => setGcal({ connected: false, error: e?.message } as GcalStatus));
    return () => { clearInterval(iv); clearInterval(tk); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Último mensaje que nos escribió la persona del follow-up abierto.
  const sel = selId ? followups.find((f) => f.id === selId) || null : null;
  const selEmail = sel?.contact_email?.toLowerCase() || "";
  useEffect(() => {
    setLastMsg(null);
    if (!selEmail) return;
    let off = false;
    (supabase as any).from("inbox_messages").select("subject, body_text, body_html, received_at").eq("is_sent", false).eq("from_email", selEmail)
      .order("received_at", { ascending: false }).limit(1)
      .then(({ data }: any) => {
        const m = (data as any[])?.[0];
        const text = m ? cleanBody(m.body_text || m.body_html).split(/\n\s*(El .{4,80} escribió:|On .{4,80} wrote:|-----)/)[0].replace(/\s+/g, " ").trim().slice(0, 280) : "";
        if (!off) setLastMsg(text ? { subject: m.subject || null, text } : null);
      }, () => undefined);
    return () => { off = true; };
  }, [selEmail]);

  const deleteSegThread = async (t: SegThread) => {
    try {
      await (supabase as any).from("seg_threads").delete().eq("id", t.id);
      // Cancel every pending follow-up for this contact (scheduled OR mid-send OR errored) so deleting
      // the thread never leaves one that still fires. 'sent' ones are untouched (already delivered).
      await (supabase as any).from("follow_ups").update({ status: "canceled", note: "cancelado: seguimiento eliminado", updated_at: new Date().toISOString() }).eq("contact_email", t.contact_email).in("status", ["scheduled", "sending", "error"]);
      setSegThreads((p) => p.filter((x) => x.id !== t.id)); void loadFollowups();
      toast.success("Seguimiento eliminado");
    } catch { toast.error("No se pudo eliminar"); }
  };

  const doSearch = async (q0?: string) => {
    const q = (q0 ?? query).trim();
    if (!q) { toast.error("Escribe un nombre o email"); return [] as SegSearchResult[]; }
    setSearching(true); setSearched(true); setThreads([]);
    try {
      const d = await callImap({ action: "search", query: q });
      setThreads(d.results || []);
      setSearching(false);
      return (d.results || []) as SegSearchResult[];
    } catch (e: any) { toast.error(`No se pudo buscar: ${e?.message || e}`); }
    setSearching(false);
    return [] as SegSearchResult[];
  };

  const openThread = async (t: SegSearchResult) => {
    setActive(t); setImporting(true); setConv([]);
    try {
      const d = await callImap({ action: "import", contactEmail: t.contact_email, subject: t.subject });
      const msgs = (d.messages || []) as any[];
      setConv(msgs);
      // Robust threading: In-Reply-To must point at the NEWEST message that actually has a
      // Message-ID, and References must carry the FULL chain of ids in the thread. Using only
      // msgs[last].message_id broke threading whenever the newest message was one of OUR sent
      // emails with a null smtp_message_id (common on older sends) → In-Reply-To ended up empty
      // and the follow-up went out as a NEW message instead of staying in the hilo. Walk back to
      // the newest id we DO have, and thread the whole conversation.
      const idChain = msgs.map((m: any) => m.message_id).filter(Boolean);
      const target = [...msgs].reverse().find((m: any) => m.message_id);
      setRefs({ inReplyTo: target?.message_id || "", references: idChain.join(" ") });
      setSubject(t.subject ? "Re: " + String(t.subject).replace(/^\s*((re|rv|fwd)\s*:\s*)+/i, "") : "Seguimiento");
      setBodyText(""); setScheduleAt(defaultSchedule());
      // Guarda este seguimiento (para verlo en "Mis seguimientos" con su nombre).
      try { await (supabase as any).from("seg_threads").upsert({ contact_email: t.contact_email, contact_name: t.contact_name || null, subject: t.subject || "", last_imported_at: new Date().toISOString() }, { onConflict: "owner_id,contact_email,subject" }); void loadSegThreads(); } catch { /* */ }
    } catch (e: any) { toast.error(`No se pudo importar: ${e?.message || e}`); }
    setImporting(false);
  };

  const proposeAI = async (hint?: string) => {
    if (!active) return;
    setAiLoading(true);
    try {
      const history = conv.map((c) => ({ role: c.direction === "inbound" ? "user" : "assistant", text: (c.body_text || cleanBody(c.body_html)).slice(0, 600) }));
      if (hint && bodyText.trim()) history.push({ role: "assistant", text: `(Propuesta anterior, sin enviar) ${bodyText.trim().slice(0, 600)}` });
      const { data } = await supabase.functions.invoke("client-service-agent", { body: { action: "followup", contact_name: active.contact_name || active.contact_email, history, ...(hint ? { hint } : {}), sender_name: box?.name || "" } });
      const reply = (data as any)?.reply;
      if (reply) { setBodyText(reply); toast.success("Propuesta lista — revísala antes de enviar"); }
      else toast.error("La IA no devolvió propuesta");
    } catch { toast.error("No se pudo generar la propuesta"); }
    setAiLoading(false);
  };

  const doSend = async (isNow: boolean) => {
    if (!active?.contact_email) { toast.error("Elige una conversación"); return; }
    if (!bodyText.trim()) { toast.error("Escribe el mensaje"); return; }
    if (!isNow && !scheduleAt) { toast.error("Elige fecha y hora"); return; }
    const whenISO = isNow ? new Date().toISOString() : new Date(scheduleAt).toISOString();
    if (!isNow && new Date(whenISO).getTime() < Date.now() - 60000) { toast.error("La fecha debe ser futura"); return; }
    setSending(true);
    try {
      const { data: nuevo, error } = await (supabase as any).from("follow_ups").insert({ account_id: box?.id, contact_email: active.contact_email, contact_name: active.contact_name || null, subject: subject || "Seguimiento", body: bodyText, scheduled_at: whenISO, in_reply_to: refs.inReplyTo || null, references_hdr: refs.references || null }).select("id").single();
      if (error) throw error;
      if (isNow) {
        await supabase.functions.invoke("send-followups", { body: { limit: 5 } });
        toast.success(`Enviado a ${active.contact_email}`);
        setBodyText(""); const a = active; setTimeout(() => { void openThread(a); }, 2500);
      } else {
        toast.success(`Follow-up programado · ${fmt(whenISO)}`); setBodyText("");
        const d = new Date(whenISO); setCalMonth({ y: d.getFullYear(), m: d.getMonth() });
        if (nuevo?.id) setSelId(nuevo.id);
      }
      void loadFollowups();
    } catch (e: any) { toast.error(`No se pudo: ${e?.message || e}`); }
    setSending(false);
  };

  const cancelFollowup = async (id: string) => {
    try {
      // Cancel ONLY if it hasn't gone out yet (scheduled/sending/error). We check the RESULT: if the
      // update touched a row, it's truly canceled and the cron will skip it. If it touched nothing, the
      // follow-up was already sent — so we DON'T pretend it's deleted (that was the old bug: optimistic
      // removal hid an already-sent follow-up). Include 'sending' so a delete during the send window
      // still aborts it (send-followups re-checks the status right before the SMTP send).
      const { data, error } = await (supabase as any).from("follow_ups")
        .update({ status: "canceled", note: "cancelado manualmente", updated_at: new Date().toISOString() })
        .eq("id", id).in("status", ["scheduled", "sending", "error"]).select("id");
      if (error) { toast.error("No se pudo cancelar el follow-up"); return; }
      if (!data || !(data as any[]).length) {
        toast.error("Ese follow-up ya se había enviado — no se pudo cancelar");
        void loadFollowups();
        return;
      }
      toast.success("Follow-up cancelado — no se enviará");
      setFollowups((p) => p.filter((f) => f.id !== id));
      setSelId((s) => (s === id ? null : s));
    } catch { toast.error("No se pudo cancelar el follow-up"); }
  };
  const saveBody = async (f: SegFollowup, body: string) => {
    const { data, error } = await (supabase as any).from("follow_ups").update({ body, updated_at: new Date().toISOString() }).eq("id", f.id).eq("status", "scheduled").select("id");
    if (error || !(data as any[])?.length) { toast.error("No se pudo guardar: puede que ya se haya enviado"); void loadFollowups(); return false; }
    setFollowups((p) => p.map((x) => (x.id === f.id ? { ...x, body } : x)));
    toast.success("Mensaje guardado");
    return true;
  };
  const [fuSending, setFuSending] = useState(false);
  const sendFollowNow = async (f: SegFollowup, body?: string) => {
    setFuSending(true);
    try {
      if (body !== undefined && !(await saveBody(f, body))) return;
      // Ponerlo "vencido" (ahora) para que el cron lo envíe ya, y disparar el envío al momento.
      await (supabase as any).from("follow_ups").update({ scheduled_at: new Date().toISOString() }).eq("id", f.id).eq("status", "scheduled");
      await supabase.functions.invoke("send-followups", { body: { limit: 5 } });
      toast.success(`Enviado ahora a ${f.contact_email}`);
      setSelId(null); void loadFollowups();
    } catch (e: any) { toast.error(`No se pudo enviar: ${e?.message || e}`); }
    finally { setFuSending(false); }
  };
  const [fuTesting, setFuTesting] = useState(false);
  // La prueba llega a uno mismo: el dueño, a team@ (como siempre); los demás, a su email de acceso.
  const testTo = isOwner ? "team@onepulso.online" : (user?.email || "");
  const sendFollowupTest = async (f: SegFollowup) => {
    // Send the SAME message to team@onepulso.online (to yourself), from team@, so you can SEE how it
    // arrives — WITHOUT sending anything to the real client and WITHOUT touching the follow-up (it
    // stays scheduled in the calendar; no status change, nothing consumed).
    setFuTesting(true);
    try {
      const { data, error } = await supabase.functions.invoke("send-email", {
        body: {
          account_id: f.account_id || box?.id,
          to_email: testTo,
          subject: `[PRUEBA] ${f.subject || "Seguimiento"}`,
          body: f.body || "",
          is_test: true,
        },
      });
      if (error) throw error;
      if ((data as any)?.error) throw new Error((data as any).error);
      toast.success(`Prueba enviada a ${testTo}: el follow-up sigue programado, no se ha enviado al cliente`);
    } catch (e: any) { toast.error(`No se pudo enviar la prueba: ${e?.message || e}`); }
    setFuTesting(false);
  };
  const retryFollowup = async (f: SegFollowup) => {
    await (supabase as any).from("follow_ups").update({ status: "scheduled", scheduled_at: new Date().toISOString(), note: null, updated_at: new Date().toISOString() }).eq("id", f.id).eq("status", "error");
    toast.success("Reprogramado: se reintenta en el próximo minuto");
    setSelId(null); void loadFollowups();
  };
  const setFollowupDate = async (f: SegFollowup, nd: Date) => {
    if (nd.getTime() < Date.now() - 60000) { toast.error("Esa hora ya pasó"); return; }
    const { data, error } = await (supabase as any).from("follow_ups").update({ scheduled_at: nd.toISOString() }).eq("id", f.id).eq("status", "scheduled").select("id");
    if (error || !(data as any[])?.length) { toast.error("No se pudo reprogramar: puede que ya se haya enviado"); void loadFollowups(); return; }
    setFollowups((p) => p.map((x) => (x.id === f.id ? { ...x, scheduled_at: nd.toISOString() } : x)));
    return true;
  };
  // Arrastrar (o «Reprogramar» y elegir día) → a ese día, misma hora.
  const moveToDay = async (f: SegFollowup, dayStart: Date) => {
    if (f.status !== "scheduled") return;
    const old = new Date(f.scheduled_at); const nd = new Date(dayStart); nd.setHours(old.getHours(), old.getMinutes(), 0, 0);
    if (nd.getTime() < Date.now() - 60000) { toast.error("Ese día ya pasó"); return; }
    if (await setFollowupDate(f, nd)) { toast.success(`Movido a ${fmt(nd.toISOString())}`); setSelId(f.id); }
  };
  const shiftTime = async (f: SegFollowup, mins: number) => {
    const nd = new Date(f.scheduled_at); nd.setMinutes(nd.getMinutes() + mins);
    const m = nd.getHours() * 60 + nd.getMinutes();
    if (m < 7 * 60 || m > 21 * 60) return;
    await setFollowupDate(f, nd);
  };
  // Nueva versión del follow-up con Funny: su último correo, lo que le hemos enviado y el texto actual.
  const regenerate = async (f: SegFollowup, hint: string): Promise<string | null> => {
    try {
      const email = f.contact_email.toLowerCase();
      const { data: ins } = await (supabase as any).from("inbox_messages").select("body_text, body_html, received_at").eq("is_sent", false).eq("from_email", email).order("received_at", { ascending: false }).limit(3);
      const sent = followups.filter((x) => x.status === "sent" && x.contact_email.toLowerCase() === email).map((x) => ({ at: Date.parse(x.sent_at || x.scheduled_at), role: "assistant", text: cleanBody(x.body).slice(0, 700) }));
      const inbound = ((ins as any[]) || []).map((m) => ({ at: Date.parse(m.received_at), role: "user", text: cleanBody(m.body_text || m.body_html).slice(0, 700) }));
      const history = [...sent, ...inbound].sort((a, b) => a.at - b.at).slice(-8).map(({ role, text }) => ({ role, text }));
      if (f.body) history.push({ role: "assistant", text: `(Follow-up programado, aún sin enviar) ${cleanBody(f.body).slice(0, 700)}` });
      const { data, error } = await supabase.functions.invoke("client-service-agent", { body: { action: "followup", strict: true, contact_name: f.contact_name || f.contact_email, history, hint, sender_name: box?.name || "" } });
      const reply = String((data as any)?.reply || "").trim();
      if (error || !reply) { toast.error((data as any)?.error || "Funny no pudo proponer otra versión. Inténtalo otra vez."); return null; }
      toast("Nueva versión lista: revísala y pulsa «Guardar cambios»");
      return reply;
    } catch { toast.error("No se pudo generar la propuesta"); return null; }
  };
  // Desde Reuniones o Embudo: «Follow-up» lleva aquí y busca a esa persona.
  const startFollowup = useCallback((email: string) => {
    setTab("followups"); setQuery(email); setActive(null); void doSearch(email);
    setTimeout(() => window.scrollTo({ top: 0, behavior: "smooth" }), 50);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // Desde el CRM («Follow-up», 20-12-2026): ?email= busca a esa persona y abre su conversación más
  // reciente, lista para programarle el follow-up.
  const fromCrm = useRef<string | null>((() => { try { return new URLSearchParams(window.location.search).get("email"); } catch { return null; } })());
  useEffect(() => {
    const email = (fromCrm.current || "").trim().toLowerCase();
    if (!email || !box) return;
    fromCrm.current = null;
    setTab("followups"); setQuery(email); setActive(null);
    void doSearch(email).then((r) => {
      const mine = r.filter((t) => (t.contact_email || "").toLowerCase() === email);
      if (mine.length) void openThread(mine[0]);
      else if (!r.length) toast("No hay conversación con este contacto en el buzón elegido", { description: "Cambia de buzón arriba o búscalo por su nombre." });
    });
  }, [box?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!user) return null;
  // Sin Google Calendar no se entra: Reuniones y Embudo salen de él.
  if (!gcal || boxes === null) return <div className="seg-root"><p className="flex items-center justify-center gap-2 p-16 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Cargando…</p></div>;
  if (!gcal.connected && !skipCalendarGate) return <SegConnectCalendar status={gcal} />;
  if (!box) {
    return (
      <div className="seg-root">
        <div className="seg-pad" style={{ textAlign: "center", padding: "70px 20px" }}>
          <h1 style={{ margin: 0, fontSize: 24, fontWeight: 700 }}>Conecta un buzón de correo</h1>
          <p style={{ margin: "8px auto 0", maxWidth: 460, color: "var(--dk-f-52525b)", fontSize: 15, lineHeight: 1.5 }}>Seguimiento busca tus conversaciones y envía los follow-ups desde tu propio buzón. Conecta uno (con IMAP y SMTP) en Cuentas email.</p>
          <Link to="/email-accounts" className="seg-btn" style={{ display: "inline-flex", marginTop: 18, padding: "10px 18px", fontSize: 14 }}>Ir a Cuentas email</Link>
        </div>
      </div>
    );
  }

  const nProg = followups.filter((f) => f.status === "scheduled").length;
  const ago = syncedAt === null ? null : Math.floor((Date.now() - syncedAt) / 60000);

  return (
    <div className="seg-root">
      <SegHeader mailbox={mailbox.email} host={mailbox.host} boxes={boxes} boxId={box.id} onBox={(id) => { setBoxId(id); setActive(null); setConv([]); setThreads([]); setSearched(false); }} agoMin={ago} tab={tab} onTab={setTab} esquemas={hayEsquemas} counts={{ esquemas: counts.es || null, followups: nProg, reuniones: counts.mt, embudo: counts.fn }} />

      {tab === "esquemas" && hayEsquemas ? <EsquemasPanel key="es" entra={entra} buzon={box?.id} onEspera={(n) => setCounts((c) => ({ ...c, es: n }))} />
        : tab === "embudo" ? <EmbudoPanel key="fn" onCount={(n) => setCounts((c) => ({ ...c, fn: n }))} onFollowup={startFollowup} />
        : tab === "reuniones" ? <ReunionesPanel key="mt" onCount={(n) => setCounts((c) => ({ ...c, mt: n }))} onFollowup={startFollowup} />
        : (
          <FollowupsView
            followups={followups} segThreads={segThreads} respondio={respondio} registro={registro}
            query={query} onQuery={setQuery} onSearch={() => void doSearch()} searching={searching} searched={searched}
            threads={threads} onCloseResults={() => { setSearched(false); setThreads([]); }} onImport={(t) => void openThread(t)}
            onEsquema={hayEsquemas ? setAEsquema : undefined}
            active={active} conv={conv} importing={importing} onReimport={() => { if (active) void openThread(active); }} onBack={() => { setActive(null); setConv([]); }}
            composer={{ subject, setSubject, body: bodyText, setBody: setBodyText, scheduleAt, setScheduleAt, aiLoading, onPropose: (h) => void proposeAI(h), sending, onSendNow: () => void doSend(true), onSchedule: () => void doSend(false) }}
            onOpenThread={(t) => void openThread(t)} onDeleteThread={(t) => void deleteSegThread(t)}
            month={calMonth} onMonth={setCalMonth} onRefresh={() => void loadFollowups()}
            selId={selId} onSelect={setSelId}
            onMove={(f, d) => void moveToDay(f, d)} lastMsg={lastMsg}
            onSaveBody={saveBody} onShiftTime={(f, m) => void shiftTime(f, m)}
            onSendNow={(f, b) => void sendFollowNow(f, b)} fuSending={fuSending}
            onCancel={(f) => void cancelFollowup(f.id)}
            onTest={(f) => void sendFollowupTest(f)} fuTesting={fuTesting}
            onRetry={(f) => void retryFollowup(f)} onConversation={(f) => void openFuConversation(f)}
            onRegenerate={regenerate}
            reprogramando={reprogramando} onReprogramar={(e) => void reprogramar(e)}
          />
        )}

      {/* Conversación + el follow-up abajo, como si formara parte del hilo */}
      <Dialog open={!!convPreview} onOpenChange={(o) => !o && setConvPreview(null)}>
        <DialogContent className="max-h-[88vh] max-w-2xl overflow-y-auto rounded-[22px] font-sans">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base"><Ic d={D.mail} size={16} style={{ color: "var(--dk-f-6a1bfd)" }} /> Conversación con {convPreview?.fu?.contact_name || convPreview?.fu?.contact_email}</DialogTitle>
          </DialogHeader>
          <div className="space-y-2 py-1">
            {convLoading ? (
              <p className="flex items-center justify-center gap-2 p-8 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Cargando la conversación…</p>
            ) : (
              <>
                {(convPreview?.messages || []).map((m, i) => (
                  <div key={i} className={`flex ${m.direction === "outbound" ? "justify-end" : "justify-start"}`}>
                    <div className={m.direction === "outbound" ? "seg-bubble-out" : "seg-bubble-in"} style={{ maxWidth: "82%", padding: "8px 12px", fontSize: 13.5, lineHeight: 1.5 }}>
                      <p style={{ fontSize: 11.5, fontWeight: 600, color: "var(--dk-f-71717a)", margin: "0 0 2px" }}>{m.direction === "outbound" ? "Tú" : (m.from || convPreview?.fu?.contact_email)} · {fmt(m.date || undefined)}</p>
                      <p style={{ whiteSpace: "pre-wrap", wordBreak: "break-word", margin: 0 }}>{(m.body_text || cleanBody(m.body_html)) || "(sin texto)"}</p>
                    </div>
                  </div>
                ))}
                {convPreview?.fu && (
                  <div className="flex justify-end">
                    <div style={{ maxWidth: "82%", padding: "8px 12px", fontSize: 13.5, lineHeight: 1.5, border: "1px dashed var(--dk-l-a9a3e6)", background: "var(--dk-b-f5f3ff)", borderRadius: "16px 16px 6px 16px" }}>
                      <p style={{ fontSize: 11.5, fontWeight: 700, color: "var(--dk-f-6a1bfd)", margin: "0 0 2px" }}>Tu follow-up · programado para {fmt(convPreview.fu.scheduled_at)}</p>
                      <p style={{ whiteSpace: "pre-wrap", wordBreak: "break-word", margin: 0 }}>{cleanBody(convPreview.fu.body) || "(vacío)"}</p>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
          <DialogFooter className="sm:justify-end">
            <button type="button" className="seg-btn" style={{ padding: "9px 16px", fontSize: 14 }} onClick={() => setConvPreview(null)}>Cerrar</button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {hayEsquemas && <ElegirEsquema persona={aEsquema && { email: aEsquema.contact_email, nombre: aEsquema.contact_name, asunto: aEsquema.subject }} cierra={() => setAEsquema(null)}
        crea={() => { setAEsquema(null); setEntra(null); setTab("esquemas"); }}
        elige={(id) => { const t = aEsquema; setAEsquema(null); if (!t) return; setEntra({ esquema_id: id, email: t.contact_email, nombre: t.contact_name || "", hilo: t.subject || undefined, buzon: box?.id, n: Date.now() }); setTab("esquemas"); }} />}
    </div>
  );
}
