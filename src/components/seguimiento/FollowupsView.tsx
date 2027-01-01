import { CuadroFunny } from "@/components/funny-escribe/FunnyEscribe";
import { useEffect, useMemo, useRef, useState, type DragEvent } from "react";
import { Loader2 } from "lucide-react";
import type { EnvioReciente } from "@/lib/seguimiento-log";
import { Av, D, Ic, SegHero } from "./SegUi";

/* Seguimiento › Follow-ups (18-12-2026), 1:1 con el diseño «Seguimiento» y «SeguimientoDetalle»: buscar
   en vivo, conversaciones encontradas, mis seguimientos con filtros, próximos envíos, cifras y el
   calendario del mes con arrastrar y su panel de edición. Solo pinta: la lógica está en la página. */

export interface SegFollowup {
  id: string; contact_email: string; contact_name?: string | null; subject?: string | null; body?: string | null;
  status: string; scheduled_at: string; sent_at?: string | null; note?: string | null; account_id?: string | null;
}
export interface SegThread { id: string; contact_email: string; contact_name?: string | null; subject?: string | null }
export interface SegSearchResult { contact_email: string; contact_name?: string | null; subject?: string | null; last_date?: string | number | null; count?: number }
export interface SegConvMsg { direction?: string; from?: string | null; date?: string | number | null; body_text?: string | null; body_html?: string | null }
export type SegTone = "breve" | "cercano" | "directo";

export const TONES: [SegTone, string][] = [["breve", "Breve"], ["cercano", "Cercano"], ["directo", "Directo"]];
/** Lo que se le pide a la IA con cada tono (va como «Indicación del usuario»). */
export const TONE_HINT: Record<SegTone, string> = {
  breve: "Tono BREVE: dos o tres frases cortas, directo al grano y con una sola pregunta al final.",
  cercano: "Tono CERCANO y cálido, como alguien que ya conoce a la persona: retoma lo último que hablasteis y propone un siguiente paso.",
  directo: "Tono DIRECTO: sin rodeos, propone un paso concreto (una llamada corta o cerrar el siguiente paso) en pocas frases.",
};
export const OTRA_VERSION = "Escribe OTRA versión distinta de la propuesta anterior: mismo objetivo, otras palabras y otra frase de entrada.";

const MES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const DOW = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const pad = (n: number) => String(n).padStart(2, "0");
export const hhmm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
/** «martes 22 de diciembre · 10:00» */
export const fmtLong = (iso: string) => { const d = new Date(iso); return `${DOW[d.getDay()]} ${d.getDate()} de ${MES[d.getMonth()]} · ${hhmm(d)}`; };
const dayStart = (d: Date) => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const inDays = (iso: string, now = new Date()) => {
  const n = Math.round((dayStart(new Date(iso)).getTime() - dayStart(now).getTime()) / 864e5);
  return n <= 0 ? "hoy" : n === 1 ? "mañana" : `en ${n} días`;
};
export const cleanBody = (h?: string | null) => (h || "").replace(/<br\s*\/?>/gi, "\n").replace(/<\/p>/gi, "\n").replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/[ \t]+/g, " ").replace(/\n\s*\n\s*\n+/g, "\n\n").trim();
const firstName = (f: { contact_name?: string | null; contact_email: string }) => (f.contact_name || f.contact_email || "").split(/[ @]/)[0];
const nameOf = (f: { contact_name?: string | null; contact_email: string }) => f.contact_name || f.contact_email;
const sentAt = (f: SegFollowup) => f.sent_at || f.scheduled_at;

type Kind = "prog" | "sent" | "replied" | "error";
const STS: Record<Kind, [string, string, string]> = {
  prog: ["Follow-up programado", "var(--dk-b-f1eeff)", "var(--dk-f-6a1bfd)"], sent: ["Enviado", "var(--dk-b-f1f1f5)", "var(--dk-f-52525b)"], replied: ["Respondió", "var(--dk-b-e7f6ee)", "var(--dk-f-0c7a4b)"], error: ["No se envió", "var(--dk-b-fdecec)", "var(--dk-f-b42318)"],
};

export interface FollowupsViewProps {
  now?: Date;
  followups: SegFollowup[];
  segThreads: SegThread[];
  respondio: Record<string, string>;
  registro: EnvioReciente[];
  // Buscar
  query: string; onQuery: (q: string) => void; onSearch: () => void; searching: boolean; searched: boolean;
  threads: SegSearchResult[]; onCloseResults: () => void; onImport: (t: SegSearchResult) => void;
  /** «Importar a un esquema»: sólo si la cuenta tiene esquemas. */
  onEsquema?: (t: SegSearchResult) => void;
  // Conversación importada
  active: SegSearchResult | null; conv: SegConvMsg[]; importing: boolean; onReimport: () => void; onBack: () => void;
  composer: {
    subject: string; setSubject: (v: string) => void; body: string; setBody: (v: string) => void;
    scheduleAt: string; setScheduleAt: (v: string) => void; aiLoading: boolean; onPropose: (hint?: string) => void;
    sending: boolean; onSendNow: () => void; onSchedule: () => void;
  };
  // Mis seguimientos
  onOpenThread: (t: SegThread) => void; onDeleteThread: (t: SegThread) => void;
  // Calendario y detalle
  month: { y: number; m: number }; onMonth: (m: { y: number; m: number }) => void; onRefresh: () => void;
  selId: string | null; onSelect: (id: string | null) => void;
  onMove: (f: SegFollowup, day: Date) => void;
  lastMsg: { subject: string | null; text: string } | null;
  onSaveBody: (f: SegFollowup, body: string) => Promise<boolean>;
  onShiftTime: (f: SegFollowup, mins: number) => void;
  onSendNow: (f: SegFollowup, body?: string) => void; fuSending: boolean;
  onCancel: (f: SegFollowup) => void;
  onTest: (f: SegFollowup) => void; fuTesting: boolean;
  onRetry: (f: SegFollowup) => void;
  onConversation: (f: SegFollowup) => void;
  onRegenerate: (f: SegFollowup, hint: string) => Promise<string | null>;
  // Últimos envíos
  reprogramando: string | null; onReprogramar: (e: EnvioReciente) => void;
}

export function FollowupsView(p: FollowupsViewProps) {
  const now = p.now || new Date();
  const [ff, setFf] = useState<"all" | "prog" | "replied">("all");
  const [picking, setPicking] = useState(false);
  const [over, setOver] = useState<number | null>(null);
  const dragId = useMemo(() => ({ current: null as string | null }), []);

  const byEmail = (e: string) => e.trim().toLowerCase();
  const scheduled = p.followups.filter((f) => f.status === "scheduled");
  const repliedAfter = (f: SegFollowup) => { const r = p.respondio[byEmail(f.contact_email)]; return !!r && Date.parse(r) > Date.parse(sentAt(f)); };
  const kindOf = (f: SegFollowup): Kind => (f.status === "scheduled" ? "prog" : f.status === "error" ? "error" : repliedAfter(f) ? "replied" : "sent");
  const sel = p.selId ? p.followups.find((f) => f.id === p.selId) || null : null;
  useEffect(() => { if (!sel) setPicking(false); }, [sel]);

  // Estado de cada seguimiento guardado: programado, respondió o enviado.
  const threadKind = (t: SegThread): Kind | null => {
    const k = byEmail(t.contact_email);
    const mine = p.followups.filter((f) => byEmail(f.contact_email) === k);
    if (mine.some((f) => f.status === "scheduled")) return "prog";
    const sent = mine.filter((f) => f.status === "sent").sort((a, b) => Date.parse(sentAt(b)) - Date.parse(sentAt(a)))[0];
    const reg = p.registro.find((e) => byEmail(e.ultimo.contact_email) === k);
    const last = sent || reg?.ultimo;
    if (last) { const r = p.respondio[k]; return r && Date.parse(r) > Date.parse(last.sent_at || last.scheduled_at) ? "replied" : "sent"; }
    return null;
  };
  const mine = p.segThreads.map((t) => ({ t, k: threadKind(t) })).filter((x) => ff === "all" || x.k === ff);
  const nextSends = scheduled.filter((f) => Date.parse(f.scheduled_at) >= now.getTime() - 60_000).sort((a, b) => Date.parse(a.scheduled_at) - Date.parse(b.scheduled_at)).slice(0, 4);
  const nRep = p.registro.filter((e) => { const r = p.respondio[byEmail(e.ultimo.contact_email)]; return !!r && Date.parse(r) > Date.parse(e.ultimo.sent_at || e.ultimo.scheduled_at); }).length;
  const rate = p.registro.length ? `${Math.round((nRep / p.registro.length) * 100)}%` : "—";

  const open = (f: SegFollowup) => { const d = new Date(f.scheduled_at); p.onSelect(f.id); setPicking(false); p.onMonth({ y: d.getFullYear(), m: d.getMonth() }); };
  const openThread = (t: SegThread) => {
    // Mismo contacto Y misma conversación (asunto sin «Re:»): otro hilo con otro asunto abre el suyo.
    const asunto = (x?: string | null) => (x || "").replace(/^\s*((re|rv|fw|fwd)\s*:\s*)+/i, "").trim().toLowerCase();
    const f = scheduled.filter((x) => byEmail(x.contact_email) === byEmail(t.contact_email) && asunto(x.subject) === asunto(t.subject)).sort((a, b) => Date.parse(a.scheduled_at) - Date.parse(b.scheduled_at))[0];
    if (f) open(f); else p.onOpenThread(t);
  };

  // Rejilla del mes (empieza en lunes): 5 o 6 semanas, como en el diseño.
  const base = new Date(p.month.y, p.month.m, 1);
  const off = (base.getDay() + 6) % 7;
  const nCells = off + new Date(p.month.y, p.month.m + 1, 0).getDate() > 35 ? 42 : 35;
  const start = new Date(base); start.setDate(1 - off);
  const today = dayStart(now).getTime();
  const cells = Array.from({ length: nCells }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return dayStart(d); });
  const evOn = (d: Date) => p.followups
    .filter((f) => dayStart(new Date(f.status === "sent" ? sentAt(f) : f.scheduled_at)).getTime() === d.getTime())
    .sort((a, b) => Date.parse(a.status === "sent" ? sentAt(a) : a.scheduled_at) - Date.parse(b.status === "sent" ? sentAt(b) : b.scheduled_at));
  const monthTitle = `${MES[p.month.m].charAt(0).toUpperCase()}${MES[p.month.m].slice(1)} de ${p.month.y}`;
  const shift = (n: number) => { const d = new Date(p.month.y, p.month.m + n, 1); p.onMonth({ y: d.getFullYear(), m: d.getMonth() }); };

  const dropOn = (e: DragEvent, d: Date) => {
    e.preventDefault(); setOver(null);
    const id = e.dataTransfer.getData("text/plain") || dragId.current; dragId.current = null;
    const f = p.followups.find((x) => x.id === id);
    if (f && f.status === "scheduled") p.onMove(f, d);
  };

  return (
    <div className="seg-body seg-view">
      <SegHero kind="fu" />

      <div style={{ display: "flex", gap: 18, flexWrap: "wrap", alignItems: "stretch" }}>
        <div style={{ flex: "1 1 560px", minWidth: 0, display: "flex", flexDirection: "column", gap: 14 }}>
          {/* Buscar */}
          <form className="seg-card" style={{ padding: 10, display: "flex", gap: 10, alignItems: "center" }} onSubmit={(e) => { e.preventDefault(); p.onSearch(); }}>
            <label style={{ flex: 1, display: "flex", alignItems: "center", gap: 10, border: "1px solid var(--dk-l-e4e4ef)", borderRadius: 14, padding: "11px 14px", color: "var(--dk-f-71717a)", minWidth: 0 }}>
              <Ic d={D.search} size={18} />
              <input className="seg-in" value={p.query} onChange={(e) => p.onQuery(e.target.value)} placeholder="Buscar por nombre o email (busca en vivo en tu bandeja)…" aria-label="Buscar por nombre o email" />
            </label>
            <button type="submit" className="seg-btn" disabled={p.searching}>{p.searching ? <Loader2 className="h-4 w-4 animate-spin" /> : <Ic d={D.search} />}Buscar</button>
          </form>

          {/* Conversaciones encontradas */}
          {(p.searching || p.searched) && (
            <div className="seg-card seg-view" style={{ padding: "14px 16px" }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <b style={{ fontSize: 15 }}>Conversaciones encontradas</b>
                <span style={{ fontSize: 13, color: "var(--dk-f-71717a)" }}>{p.searching ? "buscando en tu bandeja…" : `${p.threads.length} en tu bandeja`}</span>
                <button type="button" onClick={p.onCloseResults} style={{ marginLeft: "auto", border: 0, background: "transparent", cursor: "pointer", color: "var(--dk-f-71717a)", display: "flex" }} aria-label="Cerrar"><Ic d={D.x} /></button>
              </div>
              <div style={{ display: "flex", flexDirection: "column", gap: 8, marginTop: 10 }}>
                {p.searching ? (
                  <p style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, padding: 18, fontSize: 14, color: "var(--dk-f-71717a)", margin: 0 }}><Loader2 className="h-4 w-4 animate-spin" /> Buscando en el buzón…</p>
                ) : !p.threads.length ? (
                  <div className="seg-empty">Sin conversaciones para esa búsqueda.</div>
                ) : p.threads.map((t, i) => {
                  const has = scheduled.some((f) => byEmail(f.contact_email) === byEmail(t.contact_email));
                  const isActive = !!p.active && p.active.contact_email === t.contact_email && (p.active.subject || "") === (t.subject || "");
                  return (
                    <div key={i} style={{ display: "flex", alignItems: "center", gap: 12, border: `1px solid ${isActive ? "var(--dk-l-6a1bfd)" : "var(--dk-l-eeeef4)"}`, borderRadius: 14, padding: "10px 12px", flexWrap: "wrap" }}>
                      <Av name={t.contact_name} email={t.contact_email} size={34} />
                      <span style={{ flex: "1 1 220px", minWidth: 0 }}>
                        <b style={{ display: "block", fontSize: 14.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{t.contact_name || t.contact_email} <span style={{ fontWeight: 500, color: "var(--dk-f-71717a)" }}>· {t.contact_email}</span></b>
                        <span style={{ display: "block", fontSize: 13, color: "var(--dk-f-52525b)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                          {t.subject || "(sin asunto)"}{t.count ? ` — ${t.count} ${t.count === 1 ? "mensaje" : "mensajes"}` : ""}{t.last_date ? ` · ${new Date(t.last_date).toLocaleDateString("es-ES", { day: "numeric", month: "short" })}` : ""}
                        </span>
                      </span>
                      <button type="button" className={has || isActive ? "seg-add" : "seg-btn"} onClick={() => p.onImport(t)} style={{ padding: "8px 12px", fontSize: 13.5 }}>
                        {isActive ? "Abierta" : has ? "Ya en seguimiento" : "Importar y programar"}
                      </button>
                      {p.onEsquema && <button type="button" className="seg-add" onClick={() => p.onEsquema!(t)} style={{ padding: "8px 12px", fontSize: 13.5 }} title="Elige un esquema y su flujo sigue en esta conversación">
                        <Ic d={D.next} size={15} />Importar a un esquema</button>}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Conversación importada + responder */}
          {p.active && <ImportedThread {...p} />}

          {/* Mis seguimientos */}
          <div className="seg-card" style={{ padding: "16px 18px", flex: 1 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <span style={{ color: "var(--dk-f-6a1bfd)", display: "flex" }}><Ic d={D.chat} size={18} /></span>
              <b style={{ fontSize: 16 }}>Mis seguimientos</b>
              <span style={{ fontSize: 12.5, fontWeight: 700, background: "var(--dk-b-f1f1f5)", borderRadius: 999, padding: "2px 9px" }}>{p.segThreads.length}</span>
              <span style={{ marginLeft: "auto", display: "flex", gap: 6 }}>
                {([["all", "Todos"], ["prog", "Programados"], ["replied", "Respondieron"]] as const).map(([k, t]) => (
                  <button key={k} type="button" className={ff === k ? "seg-cat on" : "seg-cat"} onClick={() => setFf(k)} aria-pressed={ff === k} style={{ padding: "5px 11px", fontSize: 12.5 }}>{t}</button>
                ))}
              </span>
            </div>
            {!mine.length ? (
              <div className="seg-empty" style={{ marginTop: 12 }}>
                {p.segThreads.length ? "Nadie en este filtro." : "Busca a una persona e importa la conversación: aparecerá aquí para programarle follow-ups."}
              </div>
            ) : (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(min(250px, 100%), 1fr))", gap: 10, marginTop: 12 }}>
                {mine.map(({ t, k }) => {
                  const on = (!!sel && byEmail(sel.contact_email) === byEmail(t.contact_email)) || (!!p.active && p.active.contact_email === t.contact_email && (p.active.subject || "") === (t.subject || ""));
                  const chip = k === "prog" ? ["follow-up", "var(--dk-b-fff4e5)", "var(--dk-f-b45309)"] : k ? [STS[k][0], STS[k][1], STS[k][2]] : null;
                  return (
                    <div key={t.id} className={on ? "seg-fu on" : "seg-fu"} role="button" tabIndex={0} onClick={() => openThread(t)} onKeyDown={(e) => { if (e.key === "Enter") openThread(t); }}>
                      <Av name={t.contact_name} email={t.contact_email} />
                      <span style={{ flex: 1, minWidth: 0 }}>
                        <span style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                          <b style={{ fontSize: 14.5 }}>{t.contact_name || t.contact_email}</b>
                          {chip && <span className="seg-chip" style={{ background: chip[1], color: chip[2], padding: "2px 8px", fontSize: 11.5 }}>{chip[0]}</span>}
                        </span>
                        <span style={{ display: "block", fontSize: 11.5, fontWeight: 700, letterSpacing: ".04em", color: "var(--dk-f-71717a)", textTransform: "uppercase", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis", marginTop: 2 }}>{t.subject || t.contact_email}</span>
                      </span>
                      <button type="button" aria-label="Eliminar seguimiento" title="Eliminar seguimiento" onClick={(e) => { e.stopPropagation(); p.onDeleteThread(t); }} style={{ color: "var(--dk-f-a1a1aa)", display: "flex", padding: 4, border: 0, background: "transparent", cursor: "pointer" }}><Ic d={D.x} size={15} /></button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div style={{ flex: "0 1 360px", minWidth: 290, display: "flex", flexDirection: "column", gap: 14 }}>
          <div className="seg-card" style={{ padding: "16px 18px" }}>
            <b style={{ fontSize: 16 }}>Próximos envíos</b>
            <div style={{ display: "flex", flexDirection: "column", gap: 4, marginTop: 10 }}>
              {!nextSends.length ? <div className="seg-empty" style={{ padding: 16 }}>No hay follow-ups programados.</div> : nextSends.map((f) => (
                <button key={f.id} type="button" className="seg-opt" onClick={() => open(f)}>
                  <Av name={f.contact_name} email={f.contact_email} size={32} />
                  <span style={{ flex: 1, minWidth: 0 }}><b style={{ display: "block", fontSize: 14, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{nameOf(f)}</b><span style={{ fontSize: 12.5, color: "var(--dk-f-71717a)" }}>{fmtLong(f.scheduled_at)}</span></span>
                  <span style={{ fontSize: 12, fontWeight: 700, color: "var(--dk-f-6a1bfd)", background: "var(--dk-b-f3f1ff)", borderRadius: 999, padding: "3px 9px", whiteSpace: "nowrap" }}>{inDays(f.scheduled_at, now)}</span>
                </button>
              ))}
            </div>
          </div>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 10 }}>
            {[["Programados", String(scheduled.length)], ["Respondieron", String(nRep)], ["Tasa respuesta", rate]].map(([k, v]) => (
              <div key={k} className="seg-card" style={{ padding: "12px 14px", borderRadius: 18 }} title={k === "Tasa respuesta" ? "Personas que te han contestado después de tu último follow-up, sobre las que has escrito" : undefined}>
                <div style={{ fontSize: 12.5, color: "var(--dk-f-71717a)" }}>{k}</div><div style={{ fontSize: 22, fontWeight: 700, marginTop: 2 }}>{v}</div>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Calendario */}
      <div className="seg-card" style={{ padding: 18 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <span style={{ color: "var(--dk-f-6a1bfd)", display: "flex" }}><Ic d={D.cal} size={20} /></span>
          <b style={{ fontSize: 17 }}>Calendario de follow-ups</b>
          <span className="seg-chip" style={{ background: "var(--dk-b-f1eeff)", color: "var(--dk-f-6a1bfd)" }}>{scheduled.length} programados</span>
          <span style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <button type="button" className="seg-ghost" onClick={() => shift(-1)} style={{ padding: "7px 10px" }} aria-label="Mes anterior"><Ic d={D.prev} /></button>
            <b style={{ fontSize: 17, minWidth: "min(170px, 34vw)", textAlign: "center" }}>{monthTitle}</b>
            <button type="button" className="seg-ghost" onClick={() => shift(1)} style={{ padding: "7px 10px" }} aria-label="Mes siguiente"><Ic d={D.next} /></button>
            <button type="button" className="seg-ghost" onClick={() => p.onMonth({ y: now.getFullYear(), m: now.getMonth() })} style={{ padding: "7px 14px" }}>Hoy</button>
            <button type="button" className="seg-ghost" onClick={p.onRefresh} style={{ padding: "7px 10px" }} aria-label="Actualizar" title="Actualizar"><Ic d={D.sync} /></button>
          </span>
        </div>
        <div style={{ fontSize: 14, color: "var(--dk-f-71717a)", margin: "6px 0 14px" }}>Arrastra un follow-up a otro día para reprogramarlo (mantiene la hora). Se envían solos a su hora. Haz clic en uno para ver y editar el mensaje.</div>
        {picking && sel && (
          <div style={{ display: "flex", alignItems: "center", gap: 10, background: "var(--dk-b-f1eeff)", color: "var(--dk-f-4c1d95)", borderRadius: 12, padding: "10px 14px", marginBottom: 12, fontSize: 14.5, fontWeight: 600 }}>
            <Ic d={D.move} size={17} />Elige el nuevo día para el follow-up de {nameOf(sel)}
            <button type="button" className="seg-add" onClick={() => setPicking(false)} style={{ marginLeft: "auto", padding: "5px 10px", fontSize: 13 }}>Cancelar</button>
          </div>
        )}
        <div style={{ display: "flex", gap: 16, alignItems: "flex-start", flexWrap: "wrap" }}>
          <div style={{ flex: "1 1 520px", minWidth: 0, borderRadius: 16, overflow: "hidden" }}>
            <div className="seg-cal" role="grid" aria-label={`Calendario de ${monthTitle}`}>
              {["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"].map((w) => <div key={w} className="seg-dh">{w}</div>)}
              {cells.map((d, i) => {
                const t = d.getTime();
                const out = d.getMonth() !== p.month.m;
                const canPick = picking && !!sel && t >= today;
                const cls = ["seg-day", out && "out", t < today && "past", t === today && "today", canPick && "pick", over === t && "over"].filter(Boolean).join(" ");
                return (
                  <div key={i} className={cls} role="gridcell" aria-label={d.toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long" })}
                    onClick={() => { if (canPick && sel) { p.onMove(sel, d); setPicking(false); } }}
                    onDragOver={(e) => { if (t >= today) { e.preventDefault(); if (over !== t) setOver(t); } }}
                    onDragLeave={() => setOver((o) => (o === t ? null : o))}
                    onDrop={(e) => dropOn(e, d)}>
                    <span className="n">{d.getDate()}</span>
                    {evOn(d).map((f) => {
                      const k = kindOf(f);
                      const when = new Date(f.status === "sent" ? sentAt(f) : f.scheduled_at);
                      return (
                        <button key={f.id} type="button" className={`seg-ev ${k}${sel?.id === f.id ? " on" : ""}`} draggable={f.status === "scheduled"}
                          onDragStart={(e) => { dragId.current = f.id; e.dataTransfer.setData("text/plain", f.id); e.dataTransfer.effectAllowed = "move"; }}
                          onDragEnd={() => { setOver(null); }}
                          onClick={(e) => { e.stopPropagation(); p.onSelect(f.id); setPicking(false); }}
                          title={k === "error" ? `No se envió — ${f.note || "error"}` : `${nameOf(f)} · ${STS[k][0]}`}>
                          <Av name={f.contact_name} email={f.contact_email} size={16} />
                          <span className="t">{hhmm(when)} {firstName(f)}</span>
                        </button>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
          {sel && <FollowupDetail key={sel.id} f={sel} kind={kindOf(sel)} p={p} picking={picking} onPick={() => setPicking(true)} />}
        </div>
        <div style={{ display: "flex", gap: 16, marginTop: 12, fontSize: 13, color: "var(--dk-f-52525b)", flexWrap: "wrap" }}>
          {[["var(--dk-l-e2daff)", "Programado"], ["var(--dk-l-e4e4e7)", "Enviado"], ["var(--dk-l-bde5cf)", "Respondió"], ["var(--dk-l-f7caca)", "No se envió"]].map(([c, t]) => (
            <span key={t} style={{ display: "flex", alignItems: "center", gap: 6 }}><i style={{ width: 10, height: 10, borderRadius: 3, background: c, display: "block" }} />{t}</span>
          ))}
        </div>
      </div>

      {/* Últimos envíos → volver a programar */}
      <UltimosEnvios {...p} open={open} />
    </div>
  );
}

function FollowupDetail({ f, kind, p, picking, onPick }: { f: SegFollowup; kind: Kind; p: FollowupsViewProps; picking: boolean; onPick: () => void }) {
  const original = cleanBody(f.body);
  const [draft, setDraft] = useState(original);
  const [tone, setTone] = useState<SegTone | null>(null);
  const [gen, setGen] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => { setDraft(cleanBody(f.body)); }, [f.body]);
  const editable = f.status === "scheduled";
  const dirty = editable && draft.trim() !== original.trim();
  const regen = async (hint: string, t: SegTone | null) => {
    setGen(true); if (t) setTone(t);
    try { const r = await p.onRegenerate(f, hint); if (r) setDraft(r); } finally { setGen(false); }
  };
  const save = async () => { setSaving(true); try { await p.onSaveBody(f, draft); } finally { setSaving(false); } };
  const t = new Date(f.scheduled_at);
  const mins = t.getHours() * 60 + t.getMinutes();
  const [label, bg, fg] = STS[kind];

  return (
    <div className="seg-view" style={{ flex: "0 0 340px", maxWidth: "100%", border: "1px solid var(--dk-l-e6e6ef)", borderRadius: 20, overflow: "hidden", background: "var(--dk-b-ffffff)" }} role="region" aria-label={`Follow-up de ${nameOf(f)}`}>
      <div style={{ padding: "16px 18px", borderBottom: "1px solid var(--dk-l-ececf2)", display: "flex", alignItems: "center", gap: 12 }}>
        <Av name={f.contact_name} email={f.contact_email} size={44} />
        <span style={{ flex: 1, minWidth: 0 }}>
          <b style={{ display: "block", fontSize: 16.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{nameOf(f)}</b>
          <span style={{ fontSize: 13, color: "var(--dk-f-71717a)", display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.contact_email}</span>
        </span>
        <button type="button" className="seg-ghost" onClick={() => p.onSelect(null)} style={{ padding: "6px 8px", border: 0 }} aria-label="Cerrar"><Ic d={D.x} size={18} /></button>
      </div>
      <div style={{ padding: "14px 18px", display: "flex", flexDirection: "column", gap: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <span className="seg-chip" style={{ background: bg, color: fg }}>{label}</span>
          <span style={{ fontSize: 13.5, color: "var(--dk-f-52525b)" }}>{f.status === "sent" ? `Enviado el ${fmtLong(sentAt(f))}` : `Se envía el ${fmtLong(f.scheduled_at)}`}</span>
        </div>
        {kind === "error" && (
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", background: "var(--dk-b-fdecec)", color: "var(--dk-f-b42318)", borderRadius: 12, padding: "10px 12px", fontSize: 13.5 }}>
            <span style={{ flex: 1, minWidth: 160 }}><b>No se envió.</b> {f.note || "Error de envío"}</span>
            <button type="button" className="seg-add" style={{ padding: "6px 10px", fontSize: 13 }} onClick={() => p.onRetry(f)}>Reintentar ahora</button>
          </div>
        )}
        {p.lastMsg && (
          <div style={{ background: "var(--dk-b-f7f7fb)", borderRadius: 14, padding: 12 }}>
            <div style={{ fontSize: 12, fontWeight: 700, color: "var(--dk-f-71717a)", textTransform: "uppercase" }}>Último mensaje{p.lastMsg.subject ? ` · ${p.lastMsg.subject.replace(/^\s*((re|rv|fwd?)\s*:\s*)+/i, "")}` : ""}</div>
            <div style={{ fontSize: 14, lineHeight: 1.5, marginTop: 6, color: "var(--dk-f-27272a)", display: "-webkit-box", WebkitLineClamp: 4, WebkitBoxOrient: "vertical", overflow: "hidden" }}>«{p.lastMsg.text}»</div>
          </div>
        )}
        <div>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}><span style={{ color: "var(--dk-f-6a1bfd)", display: "flex" }}><Ic d={D.spark} size={15} /></span><b style={{ fontSize: 14 }}>{editable ? "Follow-up propuesto por Funny" : "Mensaje enviado"}</b></div>
          {editable && (
            <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap" }}>
              {TONES.map(([k, l]) => <button key={k} type="button" className={tone === k ? "seg-tone on" : "seg-tone"} disabled={gen} onClick={() => void regen(TONE_HINT[k], k)}>{l}</button>)}
              <button type="button" className="seg-tone" disabled={gen} onClick={() => void regen(`${OTRA_VERSION}${tone ? " " + TONE_HINT[tone] : ""}`, null)} style={{ color: "var(--dk-f-6a1bfd)", borderColor: "var(--dk-l-dcd5ff)" }}>
                {gen ? <Loader2 className="h-3 w-3 animate-spin" /> : <Ic d={D.sync} size={13} />} Otra versión
              </button>
            </div>
          )}
          <textarea className="seg-ta" style={{ marginTop: 8 }} value={draft} readOnly={!editable} onChange={(e) => setDraft(e.target.value)} aria-label="Mensaje del follow-up" />
          {dirty && (
            <div style={{ display: "flex", gap: 8, marginTop: 8, alignItems: "center", flexWrap: "wrap" }}>
              <button type="button" className="seg-add" style={{ color: "var(--dk-f-1d33fd)", borderColor: "var(--dk-l-dde0ff)", padding: "6px 10px", fontSize: 13 }} disabled={saving || !draft.trim()} onClick={() => void save()}>{saving ? <Loader2 className="h-3 w-3 animate-spin" /> : <Ic d={D.check} size={13} sw={2.4} />}Guardar cambios</button>
              <button type="button" className="seg-add" style={{ padding: "6px 10px", fontSize: 13 }} onClick={() => setDraft(original)}>Descartar</button>
              <span style={{ fontSize: 12.5, color: "var(--dk-f-71717a)" }}>Sin guardar</span>
            </div>
          )}
        </div>
        {editable && (
          <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
            <span style={{ fontSize: 14, fontWeight: 600 }}>Hora</span>
            <span className="seg-stp">
              <button type="button" aria-label="15 minutos antes" disabled={mins <= 7 * 60} onClick={() => p.onShiftTime(f, -15)}>−</button>
              <b>{hhmm(t)}</b>
              <button type="button" aria-label="15 minutos después" disabled={mins >= 21 * 60} onClick={() => p.onShiftTime(f, 15)}>+</button>
            </span>
            <span style={{ fontSize: 12.5, color: "var(--dk-f-71717a)" }}>tu hora</span>
          </div>
        )}
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {editable && (
            <>
              <button type="button" className="seg-btn" disabled={p.fuSending || !draft.trim()} onClick={() => p.onSendNow(f, dirty ? draft : undefined)} style={{ padding: "9px 14px", fontSize: 14 }}>
                {p.fuSending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Ic d={D.send} size={15} />}Enviar ahora
              </button>
              <button type="button" className={picking ? "seg-ghost seg-mt-send on" : "seg-ghost"} onClick={onPick} style={{ padding: "9px 12px", fontSize: 14 }}><Ic d={D.move} size={15} />Reprogramar</button>
            </>
          )}
          {(editable || kind === "error") && <button type="button" className="seg-ghost" onClick={() => p.onCancel(f)} style={{ padding: "9px 12px", fontSize: 14, color: "var(--dk-f-dc2626)" }}>Cancelar</button>}
        </div>
        <div style={{ display: "flex", gap: 14, flexWrap: "wrap", borderTop: "1px solid var(--dk-l-f0f0f5)", paddingTop: 10 }}>
          <button type="button" onClick={() => p.onConversation(f)} style={{ border: 0, background: "transparent", padding: 0, font: "inherit", fontSize: 13.5, fontWeight: 600, color: "var(--dk-f-6a1bfd)", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 6 }}><Ic d={D.mail} size={14} />Ver conversación</button>
          {editable && (
            <button type="button" disabled={p.fuTesting} onClick={() => p.onTest(dirty ? { ...f, body: draft } : f)} title="Te llega a ti para ver cómo queda: no se envía al cliente y el follow-up sigue programado" style={{ border: 0, background: "transparent", padding: 0, font: "inherit", fontSize: 13.5, fontWeight: 600, color: "var(--dk-f-6a1bfd)", cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 6 }}>
              {p.fuTesting ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Ic d={D.send} size={14} />}Enviar prueba
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function ImportedThread(p: FollowupsViewProps) {
  const a = p.active!;
  const c = p.composer;
  const [tone, setTone] = useState<SegTone | null>(null);
  return (
    <div className="seg-card seg-view" style={{ overflow: "hidden" }} role="region" aria-label={`Conversación con ${a.contact_name || a.contact_email}`}>
      <div style={{ padding: "14px 16px", borderBottom: "1px solid var(--dk-l-ececf2)", display: "flex", alignItems: "center", gap: 12 }}>
        <Av name={a.contact_name} email={a.contact_email} size={40} />
        <span style={{ flex: 1, minWidth: 0 }}>
          <b style={{ display: "block", fontSize: 15.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{a.contact_name || a.contact_email} <span style={{ fontWeight: 500, color: "var(--dk-f-71717a)" }}>· {a.contact_email}</span></b>
          <span style={{ display: "block", fontSize: 11.5, fontWeight: 700, letterSpacing: ".04em", color: "var(--dk-f-71717a)", textTransform: "uppercase", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{a.subject || "(sin asunto)"}</span>
        </span>
        <button type="button" className="seg-ghost" onClick={p.onReimport} style={{ padding: "7px 10px" }} aria-label="Reimportar" title="Reimportar"><Ic d={D.sync} /></button>
        <button type="button" className="seg-ghost" onClick={p.onBack} style={{ padding: "7px 12px", fontSize: 14 }}><Ic d={D.prev} size={15} />Volver</button>
      </div>
      <div style={{ padding: "12px 16px", background: "var(--dk-b-fcfcfe)" }}>
        {p.importing ? (
          <p style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, padding: 24, fontSize: 14, color: "var(--dk-f-71717a)", margin: 0 }}><Loader2 className="h-4 w-4 animate-spin" /> Importando este hilo…</p>
        ) : !p.conv.length ? (
          <div className="seg-empty">Hilo vacío. Puedes escribirle abajo.</div>
        ) : (
          <div style={{ maxHeight: "44vh", overflowY: "auto", display: "flex", flexDirection: "column", gap: 8, paddingRight: 4 }}>
            {p.conv.map((m, i) => {
              const out = m.direction === "outbound";
              return (
                <div key={i} style={{ display: "flex", justifyContent: out ? "flex-end" : "flex-start" }}>
                  <div className={out ? "seg-bubble-out" : "seg-bubble-in"} style={{ maxWidth: "82%", padding: "8px 12px", fontSize: 13.5, lineHeight: 1.5 }}>
                    <div style={{ fontSize: 11.5, fontWeight: 600, color: "var(--dk-f-71717a)", marginBottom: 2 }}>{out ? "Tú" : (m.from || a.contact_email)}{m.date ? ` · ${new Date(m.date).toLocaleString("es-ES", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}` : ""}</div>
                    <div style={{ whiteSpace: "pre-wrap", wordBreak: "break-word", color: "var(--dk-f-18181b)" }}>{(m.body_text || cleanBody(m.body_html)) || "(sin texto)"}</div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
      <div style={{ padding: "14px 16px", borderTop: "1px solid var(--dk-l-ececf2)", display: "flex", flexDirection: "column", gap: 10 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <span style={{ color: "var(--dk-f-6a1bfd)", display: "flex" }}><Ic d={D.spark} size={15} /></span><b style={{ fontSize: 14 }}>Follow-up propuesto por Funny</b>
          <span style={{ display: "flex", gap: 6, flexWrap: "wrap", marginLeft: "auto" }}>
            {TONES.map(([k, l]) => <button key={k} type="button" className={tone === k ? "seg-tone on" : "seg-tone"} disabled={c.aiLoading || p.importing} onClick={() => { setTone(k); c.onPropose(TONE_HINT[k]); }}>{l}</button>)}
            <button type="button" className="seg-tone" disabled={c.aiLoading || p.importing} onClick={() => c.onPropose(c.body.trim() ? `${OTRA_VERSION}${tone ? " " + TONE_HINT[tone] : ""}` : tone ? TONE_HINT[tone] : undefined)} style={{ color: "var(--dk-f-6a1bfd)", borderColor: "var(--dk-l-dcd5ff)" }}>
              {c.aiLoading ? <Loader2 className="h-3 w-3 animate-spin" /> : <Ic d={c.body.trim() ? D.sync : D.spark} size={13} />} {c.body.trim() ? "Otra versión" : "Proponer"}
            </button>
          </span>
        </div>
        <input className="seg-field" value={c.subject} onChange={(e) => c.setSubject(e.target.value)} placeholder="Asunto" aria-label="Asunto" />
        <CuadroFunny escribiendo={c.aiLoading} texto={c.body} capa="seg-ta">
          {(clase, para) => <textarea className={`seg-ta ${clase}`} value={c.body} onPointerDown={para} onChange={(e) => { para(); c.setBody(e.target.value); }} placeholder="Escribe el mensaje… o elige un tono y Funny te lo propone" aria-label="Mensaje" />}
        </CuadroFunny>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <button type="button" className="seg-btn" disabled={c.sending} onClick={c.onSendNow} style={{ padding: "9px 14px", fontSize: 14 }}>{c.sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Ic d={D.send} size={15} />}Enviar ahora</button>
          <span style={{ width: 1, height: 26, background: "var(--dk-b-ececf2)", margin: "0 2px" }} />
          <SegDateTime value={c.scheduleAt} onChange={c.setScheduleAt} />
          <button type="button" className="seg-ghost" disabled={c.sending || !c.scheduleAt} onClick={c.onSchedule} style={{ padding: "9px 12px", fontSize: 14 }}><Ic d={D.cal} size={15} />Programar</button>
        </div>
      </div>
    </div>
  );
}

/* Fecha y hora con icono de calendario visible: Safari no pinta el icono nativo del datetime-local,
   así que el nuestro abre el selector del navegador (showPicker) y se oculta el nativo. */
function SegDateTime({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  const open = () => {
    const el = ref.current;
    if (!el) return;
    el.focus();
    try { el.showPicker?.(); } catch { /* sin showPicker: queda el foco para escribir la fecha */ }
  };
  return (
    <span className="seg-dt">
      <button type="button" className="seg-dt-ic" onClick={open} aria-label="Elegir fecha y hora" title="Elegir fecha y hora"><Ic d={D.cal} size={16} /></button>
      <input ref={ref} type="datetime-local" className="seg-field" value={value} onChange={(e) => onChange(e.target.value)} onClick={open} aria-label="Fecha y hora del follow-up" />
    </span>
  );
}

function UltimosEnvios(p: FollowupsViewProps & { open: (f: SegFollowup) => void }) {
  return (
    <div className="seg-card" style={{ padding: 18 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <span style={{ color: "var(--dk-f-6a1bfd)", display: "flex" }}><Ic d={D.clock} size={19} /></span>
        <b style={{ fontSize: 17 }}>Últimos envíos</b>
        <span style={{ fontSize: 12.5, fontWeight: 700, background: "var(--dk-b-f1f1f5)", borderRadius: 999, padding: "2px 9px" }}>{p.registro.length}</span>
      </div>
      <div style={{ fontSize: 14, color: "var(--dk-f-71717a)", margin: "6px 0 12px" }}>A quién le has escrito por última vez. «Volver a programar» crea con Funny una variación del último mensaje y la pone en el calendario (3 días laborables después, a la misma hora y en el mismo hilo).</div>
      {!p.registro.length ? <div className="seg-empty">Todavía no has enviado ningún follow-up.</div> : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {p.registro.map((e) => {
            const u = e.ultimo;
            const r = p.respondio[u.contact_email.toLowerCase()];
            const contesto = !!r && Date.parse(r) > Date.parse(u.sent_at || u.scheduled_at);
            const fmt = (v: string) => new Date(v).toLocaleString("es-ES", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
            return (
              <div key={u.id} style={{ display: "flex", alignItems: "center", gap: 12, border: "1px solid var(--dk-l-eeeef4)", borderRadius: 16, padding: "11px 12px", flexWrap: "wrap" }}>
                <Av name={u.contact_name} email={u.contact_email} />
                <span style={{ flex: "1 1 320px", minWidth: 0 }}>
                  <span style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                    <b style={{ fontSize: 14.5 }}>{u.contact_name || u.contact_email}</b>
                    {u.contact_name && <span style={{ fontSize: 13, color: "var(--dk-f-71717a)" }}>{u.contact_email}</span>}
                    <span className="seg-chip" style={{ background: "var(--dk-b-f1f1f5)", color: "var(--dk-f-52525b)", padding: "2px 8px", fontSize: 11.5 }}>{e.enviados} {e.enviados === 1 ? "envío" : "envíos"}</span>
                    {contesto && <span className="seg-chip" style={{ background: "var(--dk-b-e7f6ee)", color: "var(--dk-f-0c7a4b)", padding: "2px 8px", fontSize: 11.5 }}>Respondió {fmt(r)}</span>}
                    {e.programado && <span className="seg-chip" style={{ background: "var(--dk-b-fff4e5)", color: "var(--dk-f-b45309)", padding: "2px 8px", fontSize: 11.5 }}>programado {fmt(e.programado.scheduled_at)}</span>}
                  </span>
                  <span style={{ display: "block", fontSize: 12.5, color: "var(--dk-f-71717a)", marginTop: 2, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>Enviado {fmt(u.sent_at || u.scheduled_at)} · {u.subject || "(sin asunto)"}</span>
                  <span style={{ display: "-webkit-box", WebkitLineClamp: 2, WebkitBoxOrient: "vertical", overflow: "hidden", fontSize: 13, color: "var(--dk-f-52525b)", marginTop: 2 }}>{cleanBody(u.body)}</span>
                </span>
                {e.programado ? (
                  <button type="button" className="seg-add" onClick={() => p.open(e.programado as SegFollowup)}><Ic d={D.cal} size={15} />Ver programado</button>
                ) : (
                  <button type="button" className="seg-btn" style={{ padding: "9px 14px", fontSize: 14 }} disabled={p.reprogramando !== null} onClick={() => p.onReprogramar(e)}>
                    {p.reprogramando === u.id ? <Loader2 className="h-4 w-4 animate-spin" /> : <Ic d={D.spark} size={15} />}Volver a programar follow-up
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
