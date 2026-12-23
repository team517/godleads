/* Portal › Reuniones (22-12-2026), solo admins: enlaces de reserva propios, reparto entre tu equipo, preguntas
   de filtro y seguimiento. Diseño «Reuniones» del canvas. Las reservas crean el evento en Google Calendar.
   Vistas en la dirección: (nada) panel · ?v=tipos · ?v=enlace&paso=n · ?v=listo&id=… · ?v=reuniones (todas; con &tab=pasadas, las que ya han sido) */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { toast } from "sonner";
import { Asistente } from "@/components/reuniones/Asistente";
import { withIds } from "@/components/reuniones/Preguntas";
import { PersonaFicha } from "@/components/reuniones/Equipo";
import { Citas } from "@/components/reuniones/Citas";
import { Ficha } from "@/components/reuniones/Ficha";
import { Listo, Portada, Tipos } from "@/components/reuniones/Inicio";
import { Enlaces, EquipoCard, Reservas } from "@/components/reuniones/Panel";
import { errText, GCAL, Ic, Spin } from "@/components/reuniones/ui";
import { adminApi, BookingError, type AdminApi, type Home, type LinkInfo } from "@/lib/booking-api";
import { useAppHref } from "@/components/leads/LeadsChrome";
import { DEFAULT_PAGE, mergeMeetings, type MeetItem } from "../../supabase/functions/_shared/booking";
import { LINK_TYPES, needEnglish, newLink, readFollow, slugify, type BookingLink, type LinkType } from "../../supabase/functions/_shared/booking-links";
import { splitMeetings } from "@/components/reuniones/Panel";
export { splitMeetings };

// Conectar un calendario sale a Google y vuelve: lo que estabas creando y la ficha abierta se guardan aquí.
const KEEP = "rz-borrador", WHO = "rz-persona";
const keep = {
  get<T>(k: string): T | null { try { return JSON.parse(sessionStorage.getItem(k) || "null") as T | null; } catch { return null; } },
  set(k: string, v: unknown) { try { if (v === null) sessionStorage.removeItem(k); else sessionStorage.setItem(k, JSON.stringify(v)); } catch { /* sin sitio: no pasa nada */ } },
};

export default function Reuniones({ api: raw = adminApi }: { api?: AdminApi }) {
  const href = useAppHref();
  const [params, setParams] = useSearchParams();
  const view = params.get("v") || "", step = Math.min(7, Math.max(1, Number(params.get("paso")) || 1)), tab = params.get("tab") === "pasadas" ? "pasadas" : "proximas";
  const [home, setHome] = useState<Home | null>(null), [homeErr, setHomeErr] = useState("");
  const [list, setList] = useState<MeetItem[] | null>(null), [listErr, setListErr] = useState(false);
  const [busy, setBusy] = useState<string | null>(null), [open, setOpen] = useState<string | null>(null), [person, setPerson] = useState<string | null | undefined>(undefined);
  const [draft, setDraftRaw] = useState<BookingLink | null>(() => { const l = keep.get<BookingLink>(KEEP); return l && { ...newLink(l.type, { members: [] }), ...l, follow: readFollow(l.follow) }; });
  const setDraft = useCallback((l: BookingLink | null) => { setDraftRaw(l); keep.set(KEEP, l); }, []);
  const api = useMemo<AdminApi>(() => ({ ...raw, connect: async (id) => { const url = await raw.connect(id); keep.set(WHO, id); keep.set("rz-vuelta", window.location.search); return url; } }), [raw]);

  const go = useCallback((q: Record<string, string>, replace = false) => { setParams(q, { replace }); if (!replace) window.scrollTo?.(0, 0); }, [setParams]);
  const loadHome = useCallback(async () => {
    try { setHome(await api.home()); setHomeErr(""); }
    catch (e) { setHomeErr(e instanceof BookingError && e.code !== "network" ? e.message : "El servidor de reservas todavía no está activado. Mientras tanto, tu enlace sigue enseñando Calendly."); }
  }, [api]);
  const loadList = useCallback(async () => {
    try { const { meets, books, events } = await api.meetings(); setList(mergeMeetings(meets, books, Date.now(), events)); setListErr(false); }
    catch { setListErr(true); setList((l) => l || []); }
  }, [api]);
  useEffect(() => {
    void loadHome(); void loadList();
    const t = setInterval(() => { if (!document.hidden) void loadList(); }, 60_000);
    return () => clearInterval(t);
  }, [loadHome, loadList]);

  // Vuelta de Google: aviso, y sigues justo donde estabas.
  useEffect(() => {
    const r = params.get("gcal");
    if (!r) return;
    if (r === "ok") toast.success("Google Calendar conectado"); else toast.error("No se ha podido conectar", { description: params.get("motivo") || "Inténtalo otra vez." });
    const back = new URLSearchParams(keep.get<string>("rz-vuelta") || ""), who = keep.get<string>(WHO);
    keep.set("rz-vuelta", null); keep.set(WHO, null);
    back.delete("gcal"); back.delete("motivo");
    setParams(back, { replace: true });
    if (who) setPerson(who);
  }, [params, setParams]);

  const owner = home?.members.find((m) => m.is_owner), ready = !!home?.members.some((m) => m.ready);
  const tz = owner?.timezone || home?.links[0]?.timezone || DEFAULT_PAGE.timezone;
  const act = async (k: string, f: () => Promise<unknown>, ok: string, more?: string) => {
    setBusy(k);
    try { await f(); toast.success(ok, more ? { description: more } : undefined); await loadHome(); } catch (e) { toast.error(errText(e)); } finally { setBusy(null); }
  };
  const free = (s: string) => { const used = new Set(home?.links.map((l) => l.slug)); let n = 2, x = s; while (used.has(x)) x = `${s.slice(0, 36)}-${n++}`; return x; };
  const start = (type: LinkType, over: Partial<BookingLink> = {}) => {
    const base = newLink(type, { members: home!.members.filter((m) => m.is_owner).concat(home!.members.filter((m) => !m.is_owner && m.ready)).map((m) => m.id), timezone: tz });
    // El diseño se hereda del enlace principal (o del último que tenga logo): no hay que subirlo cada vez.
    const from = home!.links.find((x) => x.is_main && x.logo) || [...home!.links].reverse().find((x) => x.logo) || home!.links.find((x) => x.is_main);
    const l = { ...base, ...(from ? { logo: from.logo, brand: from.brand, color: from.color, faces: from.faces } : {}), ...over };
    setDraft({ ...l, slug: free(l.slug) }); go({ v: "enlace", paso: "1" });
  };
  const ai = async (text: string) => {
    try {
      const r = await api.aiLink(text), type = r.type && r.type in LINK_TYPES ? (r.type as LinkType) : "turnos";
      start(type, { title: r.title, slug: slugify(r.slug || r.title) || LINK_TYPES[type].slug, description: r.description || null, minutes: r.minutes, place: r.place, questions: withIds(r.questions) });
      toast.success("Listo. Revísalo y cambia lo que quieras");
    } catch (e) { toast.error(errText(e)); }
  };
  const saved = async (l: LinkInfo, isNew: boolean) => {
    const was = home?.links.find((x) => x.id === l.id)?.active;
    setDraft(null); await loadHome();
    if (needEnglish(l.follow).length) toast.warning("Falta la versión en inglés", { description: "Funny no ha podido traducir algún correo. Vuelve a guardar en un rato; mientras, saldrá en español." });
    if (l.active && (isNew || !was)) go({ v: "listo", id: l.id }); else { toast.success(isNew ? "Guardado. Actívalo cuando quieras" : "Cambios guardados"); go({}); }
  };
  const connectMe = async () => { if (!owner) return; setBusy("connect"); try { window.location.assign(await api.connect(owner.id)); } catch (e) { toast.error(errText(e)); setBusy(null); } };

  const item = list?.find((m) => m.key === open), member = person ? home?.members.find((m) => m.id === person) : null, doneLink = home?.links.find((l) => l.id === params.get("id"));
  const drawers = <>
    {item && <Ficha key={item.key} m={item} home={home} tz={tz} api={api} href={href} onClose={() => setOpen(null)} onChanged={loadList} />}
    {home && person !== undefined && (person === null || member) && <PersonaFicha key={person || "nueva"} m={member || null} api={api} onClose={() => setPerson(undefined)} onChanged={loadHome} />}
  </>;

  if (view && view !== "reuniones" && !home && !homeErr) return <div className="rz"><p className="rz-pad rz-mu" style={{ display: "flex", gap: 10, alignItems: "center" }}><Spin />Cargando…</p></div>;
  if (home && view === "tipos") return <div className="rz"><Tipos onBack={() => go({})} onPick={(t) => (t ? start(t) : start("turnos", { title: "", slug: "reunion", questions: [] }))} onAi={ai} />{drawers}</div>;
  if (home && view === "enlace" && draft) return <div className="rz"><Asistente api={api} home={home} draft={draft} step={step} onStep={(n) => go({ v: "enlace", paso: String(n) })} onDraft={setDraft} onBack={() => go(draft.id ? {} : { v: "tipos" })} onSaved={(l, n) => void saved(l, n)} onPerson={setPerson} />{drawers}</div>;
  if (home && view === "listo" && doneLink) return <div className="rz"><Listo l={doneLink} onBack={() => go({})} />{drawers}</div>;

  const errs = home?.members.filter((m) => m.calendars.some((c) => c.last_error)) || [];
  const toList = (t: "proximas" | "pasadas", replace = false) => go(t === "pasadas" ? { v: "reuniones", tab: t } : { v: "reuniones" }, replace), all = view === "reuniones" || tab === "pasadas";
  const reservas = <Reservas list={list} home={home} tz={tz} onAll={toList} onOpen={(m) => setOpen(m.key)} error={listErr} onRetry={() => void loadList()} />;
  const soon = list ? splitMeetings(list, Date.now()).next.length : 0;
  return (
    <div className="rz"><div className="ag-view rz-pad">
      <div className={all ? "ci-top" : undefined} style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <div style={{ flex: "1 1 260px" }}><h1 className="rz-h1">Reuniones</h1><div className="rz-mu" style={{ fontSize: 15, marginTop: 2 }}>{all ? "Con quién has quedado, cuándo y quién ha confirmado" : home?.links.length ? "Tus enlaces y todo lo que te han reservado" : "Compartes un enlace, te reservan y la reunión aparece sola en tu calendario"}</div></div>
        {home && ready && <button type="button" className="ag-ghost" style={{ minHeight: 44, fontSize: 14 }} onClick={() => setPerson(owner?.id)}><img src={GCAL} alt="" width={20} height={20} />Google Calendar<span style={{ width: 8, height: 8, borderRadius: "50%", background: errs.length ? "#F59E0B" : "#22C55E" }} /></button>}
        {home && <button type="button" className={home.links.length ? "ag-btn" : "ag-ghost"} style={{ minHeight: 44 }} onClick={() => go({ v: "tipos" })}><Ic n="plus" s={17} w={2.4} />Crear enlace</button>}
      </div>
      {(all || !!home?.links.length || !!list?.length) && <nav className="ag-seg ci-tabs" aria-label="Apartados de Reuniones">{([[false, "Enlaces y equipo", "link"], [true, "Reuniones", "cal"]] as const).map(([k, t, ic]) => <button key={t} type="button" aria-current={all === k ? "page" : undefined} className={all === k ? "on" : ""} onClick={() => (k ? toList("proximas") : go({}))}><Ic n={ic} s={17} />{t}{k && soon > 0 && <span className="ag-chip rz-c-blue" style={{ padding: "2px 8px" }}>{soon}</span>}</button>)}</nav>}
      {homeErr && <div className="rz-note warn" role="alert" style={{ marginTop: 18, alignItems: "center", flexWrap: "wrap" }}><span style={{ flex: "1 1 260px" }}>{homeErr}</span><button type="button" className="ag-ghost" style={{ minHeight: 42 }} onClick={() => void loadHome()}>Reintentar</button></div>}
      {errs.map((m) => <div key={m.id} className="rz-note warn" style={{ marginTop: 14, alignItems: "center", flexWrap: "wrap" }}><span style={{ flex: "1 1 260px" }}><b>{m.is_owner ? "Un calendario tuyo" : `Un calendario de ${m.name}`} se ha desconectado.</b> Mientras tanto no {m.is_owner ? "te" : "le"} llegan reuniones.</span><button type="button" className="ag-ghost" style={{ minHeight: 42 }} onClick={() => setPerson(m.id)}>Arreglarlo</button></div>)}
      {all ? <Citas list={list} home={home} tz={tz} tab={tab} onTab={(t) => toList(t, true)} onOpen={(m) => setOpen(m.key)} api={api} onChanged={loadList} error={listErr} onRetry={() => void loadList()} /> : !home && !homeErr ? <p className="rz-mu" style={{ display: "flex", gap: 10, alignItems: "center", padding: "50px 0", justifyContent: "center" }}><Spin />Cargando…</p>
        : home?.links.length ? (
          <div style={{ display: "flex", gap: 18, marginTop: 20, flexWrap: "wrap", alignItems: "flex-start" }}>
            <div style={{ flex: "1.75 1 min(520px,100%)", minWidth: 0, display: "flex", flexDirection: "column", gap: 18 }}>
              <Enlaces home={home} busy={busy} onOpen={(l) => { setDraft(structuredClone(l)); go({ v: "enlace", paso: "1" }); }} onToggle={(l, v) => void act(l.id, () => api.toggleLink(l.id, v), v ? "Encendido: ya pueden reservar" : "Apagado: ya no se puede reservar")} onMain={(l) => void act(l.id, () => api.mainLink(l.id), "Hecho", "funnyleads.com/reunion abre ahora este enlace.")} onDelete={(l) => void act(l.id, () => api.deleteLink(l.id), "Enlace borrado")} />
              <EquipoCard home={home} onPerson={setPerson} />
            </div>
            <div className="rz-first-m" style={{ flex: "1 1 min(330px,100%)", minWidth: 0 }}>{reservas}</div>
          </div>
        ) : <>
          {home && <Portada ready={!!owner?.ready} busy={busy === "connect"} onConnect={() => void connectMe()} onCreate={() => go({ v: "tipos" })} />}
          {!!(homeErr || list?.length) && <div style={{ marginTop: 18, maxWidth: 760 }}>{reservas}</div>}
        </>}
    </div>{drawers}</div>
  );
}
