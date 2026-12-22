/* Portal › Reuniones (22-12-2026), solo admins: tu Calendly propio. El enlace para que te reserven, las
   reuniones que vienen, cuáles han venido y cuáles no, y tu horario. Las reservas crean el evento en Google
   Calendar y pasan por los mismos recordatorios y no-shows de Seguimiento. */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { AlertTriangle, Check, Copy, ExternalLink, Loader2, MoreHorizontal, Video } from "lucide-react";
import { toast } from "sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";
import { BTN_GHOST, BTN_PRIMARY, CARD, CrmAvatar, MUTED } from "@/components/crm/CrmUi";
import { GoogleCalendarMark } from "@/components/settings/GoogleCalendarCard";
import { Disponibilidad } from "@/components/reuniones/Disponibilidad";
import { adminApi, type AdminApi, type AdminSettings } from "@/lib/booking-api";
import { useAppHref } from "@/components/leads/LeadsChrome";
import { dayIn, differs, hourIn, inZone, manageUrl, mergeMeetings, tzCity, type MeetItem, type MeetState } from "../../supabase/functions/_shared/booking";

type Tab = "proximas" | "pasadas" | "horario";
const TABS: [Tab, string][] = [["proximas", "Próximas"], ["pasadas", "Pasadas"], ["horario", "Mi horario"]];
const STATE: Record<MeetState, { label: string; cls: string }> = {
  accepted: { label: "Aceptada", cls: "bg-[#E7F6EE] text-[#0C6B42] dark:bg-emerald-500/15 dark:text-emerald-300" },
  pending: { label: "Sin aceptar", cls: "bg-[#FFF4E5] text-[#92400E] dark:bg-amber-500/15 dark:text-amber-300" },
  declined: { label: "Rechazada", cls: "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300" },
  to_mark: { label: "¿Vino?", cls: "bg-[#EEF0FF] text-[#1D33FD] dark:bg-indigo-500/15 dark:text-indigo-300" },
  show: { label: "Vino", cls: "bg-[#E7F6EE] text-[#0C6B42] dark:bg-emerald-500/15 dark:text-emerald-300" },
  no_show: { label: "No vino", cls: "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300" },
  cancelled: { label: "Cancelada", cls: "bg-[#F4F4F8] text-[#52525B] dark:bg-white/10 dark:text-[#C9D0E0]" },
};


/** Parte la lista: lo que viene (por orden) y lo pasado (lo último primero). Las canceladas futuras van a pasadas. Pura. */
export function splitMeetings(list: MeetItem[], now: number): { next: MeetItem[]; past: MeetItem[] } {
  const isNext = (m: MeetItem) => m.state !== "cancelled" && Date.parse(m.end_at || m.start_at) >= now;
  return { next: list.filter(isNext), past: list.filter((m) => !isNext(m)).reverse() };
}

export default function Reuniones({ api = adminApi }: { api?: AdminApi }) {
  const href = useAppHref();
  const [params, setParams] = useSearchParams();
  const tab = (TABS.find(([k]) => k === params.get("tab"))?.[0] || "proximas") as Tab;
  const [settings, setSettings] = useState<AdminSettings | null>(null);
  const [setErr, setSetErr] = useState<string | null>(null);
  const [list, setList] = useState<MeetItem[] | null>(null);
  const [listErr, setListErr] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [toCancel, setToCancel] = useState<MeetItem | null>(null);

  const load = useCallback(async () => {
    try { const { meets, books } = await api.meetings(); setList(mergeMeetings(meets, books, Date.now())); setListErr(false); }
    catch { setListErr(true); setList((l) => l || []); }
  }, [api]);
  useEffect(() => {
    void load();
    api.settings().then(setSettings, (e: Error & { code?: string }) => setSetErr(e.code && e.code !== "network" ? e.message : "El servidor de reservas todavía no está activado, así que la página sigue enseñando tu Calendly."));
    const t = setInterval(() => { if (!document.hidden) void load(); }, 60_000);
    return () => clearInterval(t);
  }, [api, load]);

  const tz = settings?.page.timezone || "Europe/Madrid";
  const { next, past } = useMemo(() => splitMeetings(list || [], Date.now()), [list]);
  const toMark = past.filter((m) => m.state === "to_mark" && m.meeting_id).length;
  const marked = past.filter((m) => m.state === "show" || m.state === "no_show"), came = marked.filter((m) => m.state === "show").length;

  const copy = async (text: string, what: string) => {
    try { await navigator.clipboard.writeText(text); toast.success(what); } catch { toast.error("No se ha podido copiar", { description: text }); }
  };
  const mark = async (m: MeetItem, o: "show" | "no_show" | null) => {
    if (!m.meeting_id) return;
    setBusy(m.key);
    try {
      await api.outcome(m.meeting_id, o);
      toast.success(o === "show" ? "Apuntado: vino" : o === "no_show" ? "Apuntado: no vino" : "Marca quitada", o === "no_show" ? { description: "Entra en tu flujo de no-shows, con el enlace para volver a reservar." } : undefined);
      await load();
    } catch (e) { toast.error((e as Error).message); } finally { setBusy(null); }
  };
  const cancel = async (m: MeetItem) => {
    if (!m.booking_id) return;
    setBusy(m.key);
    try { await api.hostCancel(m.booking_id); toast.success("Reunión cancelada", { description: `Google ha avisado a ${m.email}.` }); await load(); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(null); }
  };
  const toggle = async (active: boolean) => {
    if (!settings) return;
    setBusy("page");
    try { const r = await api.save({ ...settings.page, active }); setSettings({ ...settings, ...r, saved: true }); toast.success(active ? "Página abierta: ya te pueden reservar" : "Página cerrada", active ? undefined : { description: "Mientras tanto el enlace enseña tu Calendly." }); }
    catch (e) { toast.error((e as Error).message); } finally { setBusy(null); }
  };
  const connect = async () => {
    setBusy("connect");
    try { try { localStorage.setItem("gcal-back", "/reuniones"); } catch { /* nada */ } window.location.assign(await api.connect()); }
    catch (e) { toast.error((e as Error).message); setBusy(null); }
  };

  return (
    <div className="mx-auto w-full max-w-[1240px] px-4 pb-16 pt-6 text-[#18181B] dark:text-[#EFF1F5] sm:px-6">
      <h1 className="text-[28px] font-extrabold tracking-[-0.03em]">Reuniones</h1>
      <p className={`mt-1 text-[15px] ${MUTED}`}>Tu enlace para que te reserven y el seguimiento de cada reunión.</p>

      {/* Enlace */}
      <section className={`mt-5 ${CARD} p-4 sm:p-5`} aria-label="Tu enlace de reservas">
        {setErr ? <p role="alert" className="flex items-start gap-2.5 text-[14.5px]"><AlertTriangle className="mt-0.5 h-[18px] w-[18px] shrink-0 text-[#B45309]" />{setErr}</p>
          : !settings ? <p className={`flex min-h-[44px] items-center gap-2 text-[14px] ${MUTED}`}><Loader2 className="h-4 w-4 animate-spin" />Cargando…</p>
          : <>
            <div className="flex flex-wrap items-center gap-3">
              <span className="min-w-0 flex-1 basis-[240px] truncate text-[19px] font-bold tracking-[-0.01em]">{settings.url.replace("https://www.", "")}</span>
              <button type="button" className={BTN_PRIMARY} onClick={() => void copy(settings.url, "Enlace copiado")}><Copy className="h-4 w-4" />Copiar enlace</button>
              <a className={BTN_GHOST} href={settings.url} target="_blank" rel="noreferrer"><ExternalLink className="h-4 w-4" />Ver la página</a>
              <label className="flex min-h-[44px] items-center gap-2.5 text-[14.5px] font-bold">
                <Switch checked={settings.page.active} disabled={busy === "page" || (!settings.calendar.can_create && !settings.page.active)} onCheckedChange={(v) => void toggle(v)} />{settings.page.active ? "Abierta" : "Cerrada"}
              </label>
            </div>
            {!settings.calendar.can_create ? (
              <div className="mt-4 flex flex-wrap items-center gap-3 rounded-[14px] bg-[#FFF4E5] p-4 dark:bg-amber-500/10">
                <GoogleCalendarMark size={30} />
                <p className="min-w-0 flex-1 basis-[240px] text-[14.5px] text-[#7C2D12] dark:text-amber-200">{settings.calendar.connected ? "Tu Google Calendar está conectado solo para leer. Vuelve a conectarlo para que las reservas se creen solas." : "Conecta tu Google Calendar para que las reservas se creen solas, con su enlace de Meet."}</p>
                <button type="button" className={BTN_GHOST} disabled={busy === "connect"} onClick={() => void connect()}>{busy === "connect" && <Loader2 className="h-4 w-4 animate-spin" />}Conectar Google Calendar</button>
              </div>
            ) : (
              <p className={`mt-3 flex flex-wrap items-center gap-2 text-[14px] ${MUTED}`}><GoogleCalendarMark size={18} />Se apuntan en {settings.calendar.name || "tu Google Calendar"}{!settings.page.active && ". Mientras esté cerrada, el enlace enseña tu Calendly"}{settings.calendar.last_error && <span className="font-semibold text-rose-700 dark:text-rose-300">· {settings.calendar.last_error}</span>}</p>
            )}
          </>}
      </section>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Reuniones">
          {TABS.map(([k, l]) => (
            <button key={k} type="button" role="tab" aria-selected={tab === k} onClick={() => setParams(k === "proximas" ? {} : { tab: k }, { replace: true })}
              className={`min-h-[40px] rounded-full px-4 text-[14.5px] font-bold transition ${tab === k ? "bg-[#18181B] text-white dark:bg-white dark:text-[#18181B]" : "bg-white text-[#3F3F46] ring-1 ring-[#E4E4E7] hover:ring-[#C9CBF5] dark:bg-[#161B2A] dark:text-[#C9D0E0] dark:ring-[#323C52]"}`}>
              {l}{k === "proximas" && next.length > 0 && <span className="ml-1.5 opacity-70">{next.length}</span>}
              {k === "pasadas" && toMark > 0 && <span className="ml-1.5 rounded-full bg-[#F59E0B] px-1.5 text-[12px] text-[#18181B]" title="Falta decir si vinieron">{toMark}</span>}
            </button>
          ))}
        </div>
        {tab === "pasadas" && marked.length > 0 && <p className={`text-[14px] ${MUTED}`}>Han venido <b className="text-[#18181B] dark:text-white">{came} de {marked.length}</b> en los últimos 90 días</p>}
        {tab === "proximas" && <Link className="text-[14px] font-bold text-[#1D33FD] hover:underline dark:text-[#8E9BFF]" to={href("/seguimiento")}>Recordatorios y no-shows</Link>}
      </div>

      <div className="mt-4">
        {tab === "horario" ? (settings ? <Disponibilidad settings={settings} api={api} onSaved={setSettings} /> : <p className={`${CARD} px-5 py-12 text-center text-[14.5px] ${MUTED}`}>{setErr ? "Podrás poner tu horario en cuanto se active el servidor de reservas." : "Cargando tu horario…"}</p>)
          : list === null ? <p className={`flex items-center justify-center gap-2 py-16 text-[14px] ${MUTED}`}><Loader2 className="h-4 w-4 animate-spin" />Cargando tus reuniones…</p>
          : listErr && !list.length ? <div className={`${CARD} px-5 py-12 text-center`}><p className="text-[15px]">No se han podido cargar tus reuniones.</p><button type="button" className={`${BTN_GHOST} mt-4`} onClick={() => void load()}>Volver a intentarlo</button></div>
          : <Lista items={tab === "proximas" ? next : past} tz={tz} past={tab === "pasadas"} busy={busy} href={href} onMark={mark} onCancel={setToCancel} onCopy={copy} />}
      </div>

      <AlertDialog open={!!toCancel} onOpenChange={(o) => { if (!o) setToCancel(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Cancelar la reunión con {toCancel?.name}?</AlertDialogTitle>
            <AlertDialogDescription>{toCancel && `Es el ${dayIn(toCancel.start_at, tz)} a las ${hourIn(toCancel.start_at, tz)}. Se quita de tu Google Calendar y Google avisa a ${toCancel.email}.`}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>No, mantenerla</AlertDialogCancel>
            <AlertDialogAction className="bg-[#C8321F] text-white hover:bg-[#A82817]" onClick={() => { if (toCancel) void cancel(toCancel); }}>Sí, cancelar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function Lista({ items, tz, past, busy, href, onMark, onCancel, onCopy }: {
  items: MeetItem[]; tz: string; past: boolean; busy: string | null; href: (p: string) => string;
  onMark: (m: MeetItem, o: "show" | "no_show" | null) => void; onCancel: (m: MeetItem) => void; onCopy: (t: string, what: string) => void;
}) {
  const days = useMemo(() => {
    const out = new Map<string, MeetItem[]>();
    for (const m of items) { const d = inZone(Date.parse(m.start_at), tz).day; if (!out.has(d)) out.set(d, []); out.get(d)!.push(m); }
    return [...out.entries()];
  }, [items, tz]);
  if (!items.length) return <div className={`${CARD} px-5 py-14 text-center`}><p className="text-[16px] font-bold">{past ? "Aún no hay reuniones pasadas" : "No tienes reuniones próximas"}</p><p className={`mt-1 text-[14.5px] ${MUTED}`}>{past ? "Aquí apuntarás quién vino y quién no." : "Copia tu enlace y mándalo: en cuanto alguien reserve, sale aquí."}</p></div>;
  const today = inZone(Date.now(), tz).day, tomorrow = inZone(Date.now() + 86_400_000, tz).day;
  return (
    <div className="space-y-5">
      {days.map(([d, list]) => (
        <section key={d}>
          <h2 className="mb-2 px-1 text-[15px] font-extrabold first-letter:uppercase">{d === today ? "Hoy, " : d === tomorrow ? "Mañana, " : ""}{dayIn(list[0].start_at, tz)}</h2>
          <ul className={`${CARD} divide-y divide-[#F1F1F5] dark:divide-[#1E2536]`}>
            {list.map((m) => <Fila key={m.key} m={m} tz={tz} working={busy === m.key} href={href} onMark={onMark} onCancel={onCancel} onCopy={onCopy} />)}
          </ul>
        </section>
      ))}
    </div>
  );
}

function Fila({ m, tz, working, href, onMark, onCancel, onCopy }: { m: MeetItem; tz: string; working: boolean; href: (p: string) => string; onMark: (m: MeetItem, o: "show" | "no_show" | null) => void; onCancel: (m: MeetItem) => void; onCopy: (t: string, what: string) => void }) {
  const st = STATE[m.state], live = m.state === "accepted" || m.state === "pending" || m.state === "declined";
  const two = !!m.guest_tz && differs(m.start_at, m.guest_tz, tz);
  const otherDay = two && inZone(Date.parse(m.start_at), m.guest_tz!).day !== inZone(Date.parse(m.start_at), tz).day;
  const small = "inline-flex min-h-[40px] items-center gap-1.5 rounded-[10px] border border-[#E4E4E7] px-3 text-[14px] font-bold transition hover:border-[#C9CBF5] disabled:opacity-60 dark:border-[#323C52] dark:hover:border-[#4B5A80]";
  return (
    <li className={`flex flex-wrap items-center gap-x-4 gap-y-3 px-4 py-3.5 ${m.state === "cancelled" ? "opacity-65" : ""}`}>
      <div className="w-[124px] shrink-0 tabular-nums">
        <p className={`text-[17px] font-extrabold ${m.state === "cancelled" ? "line-through" : ""}`}>{hourIn(m.start_at, tz)}{m.end_at && <span className={`text-[14px] font-semibold ${MUTED}`}> – {hourIn(m.end_at, tz)}</span>}</p>
        {two && <p className="text-[13px] font-semibold text-[#1D33FD] dark:text-[#8E9BFF]">{hourIn(m.start_at, m.guest_tz!)} en {tzCity(m.guest_tz!)}{otherDay && <span className="block">el {dayIn(m.start_at, m.guest_tz!).split(" ").slice(0, 2).join(" ")}</span>}</p>}
      </div>
      <div className="flex min-w-0 flex-1 basis-[220px] items-center gap-3">
        <CrmAvatar c={m} size={38} />
        <div className="min-w-0">
          <p className="truncate text-[15px] font-bold">{m.name}{m.company && <span className={`font-medium ${MUTED}`}>, {m.company}</span>}</p>
          <p className={`truncate text-[13.5px] ${MUTED}`}>{m.email}{m.phone ? ` · ${m.phone}` : ""}</p>
          {m.notes && <p className="mt-1 line-clamp-2 max-w-[56ch] text-[13.5px] leading-snug" title={m.notes}>{m.notes}</p>}
        </div>
      </div>
      <span className={`shrink-0 rounded-full px-2.5 py-1 text-[13px] font-bold ${st.cls}`}>{st.label}</span>
      <div className="ml-auto flex shrink-0 items-center gap-2">
        {working && <Loader2 className="h-4 w-4 animate-spin" aria-label="Guardando" />}
        {live && m.meeting_url && <a className={small} href={m.meeting_url} target="_blank" rel="noreferrer"><Video className="h-4 w-4 text-[#1D33FD] dark:text-[#8E9BFF]" />Entrar</a>}
        {m.state === "to_mark" && m.meeting_id && <>
          <button type="button" className={small} disabled={working} onClick={() => onMark(m, "show")}><Check className="h-4 w-4 text-[#0C7A4B]" />Vino</button>
          <button type="button" className={small} disabled={working} onClick={() => onMark(m, "no_show")}>No vino</button>
        </>}
        <DropdownMenu>
          <DropdownMenuTrigger className="grid h-10 w-10 place-items-center rounded-full hover:bg-[#F4F4F8] dark:hover:bg-white/5" aria-label={`Más opciones de la reunión con ${m.name}`}><MoreHorizontal className="h-5 w-5" /></DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem asChild><Link to={href(`/crm?email=${encodeURIComponent(m.email)}`)}>Abrir en el CRM</Link></DropdownMenuItem>
            <DropdownMenuItem asChild><Link to={href(`/seguimiento?tab=followups&email=${encodeURIComponent(m.email)}`)}>Programar un follow-up</Link></DropdownMenuItem>
            {m.manage_token && live && <DropdownMenuItem onSelect={() => onCopy(manageUrl(m.manage_token!), "Copiado: con ese enlace puede cambiar la hora o cancelar")}>Copiar enlace para cambiar la hora</DropdownMenuItem>}
            {(m.state === "show" || m.state === "no_show") && <DropdownMenuItem onSelect={() => onMark(m, null)}>Quitar la marca</DropdownMenuItem>}
            {m.booking_id && live && <DropdownMenuItem className="text-rose-700 dark:text-rose-300" onSelect={() => onCancel(m)}>Cancelar la reunión</DropdownMenuItem>}
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </li>
  );
}
