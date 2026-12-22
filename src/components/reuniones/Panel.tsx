/* Panel de Reuniones: tus enlaces, tu equipo con sus calendarios y las reuniones que vienen y las pasadas. */
import { useMemo, useState } from "react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import type { Home, LinkInfo } from "@/lib/booking-api";
import { dayIn, hourIn, inZone, realName, type MeetItem, type MeetState } from "../../../supabase/functions/_shared/booking";
import { LINK_TYPES } from "../../../supabase/functions/_shared/booking-links";
import { calText } from "./Equipo";
import { embedCode } from "./Inicio";
import { copyText, FaceImg, Faces, Ic, Spin, Sw, TYPE_LOOK } from "./ui";

/** Parte la lista: lo que viene (por orden) y lo pasado (lo último primero). Las canceladas futuras van a pasadas. Pura. */
export function splitMeetings(list: MeetItem[], now: number): { next: MeetItem[]; past: MeetItem[] } {
  const isNext = (m: MeetItem) => m.state !== "cancelled" && Date.parse(m.end_at || m.start_at) >= now;
  return { next: list.filter(isNext), past: list.filter((m) => !isNext(m)).reverse() };
}
export const STATE: Record<MeetState, { label: string; cls: string }> = {
  review: { label: "Por decidir", cls: "rz-c-vio" }, accepted: { label: "Confirmada", cls: "rz-c-ok" }, pending: { label: "Sin confirmar", cls: "rz-c-warn" }, declined: { label: "Rechazada", cls: "rz-c-bad" },
  to_mark: { label: "¿Vino?", cls: "rz-c-blue" }, show: { label: "Vino", cls: "rz-c-ok" }, no_show: { label: "No vino", cls: "rz-c-bad" }, cancelled: { label: "Cancelada", cls: "rz-c-no" },
};

export function Enlaces({ home, busy, onOpen, onToggle, onMain, onDelete }: { home: Home; busy: string | null; onOpen: (l: LinkInfo) => void; onToggle: (l: LinkInfo, v: boolean) => void; onMain: (l: LinkInfo) => void; onDelete: (l: LinkInfo) => void }) {
  const [del, setDel] = useState<LinkInfo | null>(null);
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(min(280px,100%),1fr))", gap: 14 }}>
      {home.links.map((l) => {
        const hosts = l.members.map((id) => home.members.find((m) => m.id === id)).filter((m): m is NonNullable<typeof m> => !!m), look = TYPE_LOOK[l.type];
        return (
          <article key={l.id} className="rz-link" aria-label={l.title}>
            <div className="rz-dots" style={{ position: "relative", height: 116, display: "flex", alignItems: "center", justifyContent: "center", gap: 14 }}>
              <span style={{ display: "flex", opacity: l.active ? 1 : .55 }}><Faces list={hosts} max={4} /></span>
              <span style={{ width: 38, height: 38, borderRadius: 12, color: "#FFFFFF", background: look.bg, display: "flex", alignItems: "center", justifyContent: "center", opacity: l.active ? 1 : .55 }}><Ic n={look.icon} s={19} w={2.1} /></span>
              <span style={{ position: "absolute", right: 14, top: 14 }}><Sw on={l.active} disabled={busy === l.id} label={`Activar o apagar ${l.title}`} onChange={(v) => onToggle(l, v)} /></span>
              {l.is_main && <span className="ag-chip rz-vio" style={{ position: "absolute", left: 12, top: 12, background: "#FFFFFF", boxShadow: "0 1px 4px rgba(20,20,60,.14)" }}>Principal</span>}
            </div>
            <div style={{ padding: "14px 12px 14px 16px" }}>
              <div style={{ display: "flex", alignItems: "flex-start", gap: 4 }}>
                <button type="button" className="rz-bare" onClick={() => onOpen(l)} style={{ flex: 1, minWidth: 0, minHeight: 44 }}><b style={{ display: "block", fontSize: 17, overflowWrap: "anywhere" }}>{l.title}</b><span className="rz-mu" style={{ fontSize: 14 }}>{LINK_TYPES[l.type].name} · {l.minutes} min{!l.active && " · apagado"}</span></button>
                <DropdownMenu>
                  <DropdownMenuTrigger className="rz-icb s" aria-label={`Más opciones de ${l.title}`}><span style={{ fontSize: 20, lineHeight: 1, letterSpacing: 1 }} aria-hidden="true">⋯</span></DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem onSelect={() => onOpen(l)}>Cambiar</DropdownMenuItem>
                    <DropdownMenuItem asChild><a href={l.url} target="_blank" rel="noreferrer">Ver la página</a></DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => void copyText(embedCode(l), "Código copiado: pégalo en tu web")}>Copiar código para tu web</DropdownMenuItem>
                    {!l.is_main && <DropdownMenuItem onSelect={() => onMain(l)}>Usar en funnyleads.com/reunion</DropdownMenuItem>}
                    <DropdownMenuSeparator />
                    <DropdownMenuItem className="text-rose-700 dark:text-rose-300" onSelect={() => setDel(l)}>Borrar</DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
              <div style={{ display: "flex", alignItems: "center", gap: 10, marginTop: 10, paddingRight: 4 }}><span className="rz-t3" style={{ fontSize: 14 }}><b style={{ fontSize: 17 }}>{l.bookings}</b> en 30 días</span><button type="button" className="li-add" onClick={() => void copyText(l.url, "Enlace copiado")} style={{ marginLeft: "auto", minHeight: 40 }}><Ic n="copy" s={15} />Copiar</button></div>
            </div>
          </article>
        );
      })}
      <AlertDialog open={!!del} onOpenChange={(o) => { if (!o) setDel(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>¿Borrar «{del?.title}»?</AlertDialogTitle><AlertDialogDescription>Quien tenga este enlace ya no podrá reservar. Las reuniones pasadas se quedan en tu lista. No se puede deshacer; si solo quieres pararlo, apágalo.</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>No, dejarlo</AlertDialogCancel><AlertDialogAction className="bg-[#C8321F] text-white hover:bg-[#A82817]" onClick={() => { if (del) onDelete(del); }}>Sí, borrar</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export function EquipoCard({ home, onPerson }: { home: Home; onPerson: (id: string | null) => void }) {
  const total = home.members.reduce((a, m) => a + m.bookings, 0);
  return (
    <section className="rz-card" style={{ padding: "20px 22px" }} aria-label="Tu equipo">
      <div style={{ display: "flex", alignItems: "baseline", gap: 10, flexWrap: "wrap" }}><h2 className="rz-h2">Tu equipo</h2><span className="rz-mu" style={{ fontSize: 14 }}>Reuniones de los últimos 30 días</span><button type="button" className="li-add" style={{ marginLeft: "auto", minHeight: 42 }} onClick={() => onPerson(null)}><Ic n="plus" s={14} w={2.4} />Añadir a alguien</button></div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(min(190px,100%),1fr))", gap: 8, margin: "12px -10px -6px" }}>
        {home.members.map((m) => {
          const bad = !m.ready || m.calendars.some((c) => c.last_error), pct = total ? Math.round((m.bookings / total) * 100) : 0;
          return (
            <button key={m.id} type="button" className="rz-mt" style={{ padding: 10 }} onClick={() => onPerson(m.id)}>
              <span style={{ width: 58, height: 58, flex: "none", borderRadius: "50%", background: `conic-gradient(#1D33FD ${pct}%, #E6E7F5 0)`, display: "flex", alignItems: "center", justifyContent: "center" }}><span className="rz-face" style={{ background: "#FFFFFF", padding: 2 }}><FaceImg f={m} size={46} /></span></span>
              <span style={{ minWidth: 0 }}><b style={{ display: "block", fontSize: 15.5, overflow: "hidden", textOverflow: "ellipsis" }}>{m.name}{m.is_owner && realName(m.name) && " (tú)"}</b><span className="rz-mu" style={{ display: "block", fontSize: 13.5 }}>{m.bookings} {m.bookings === 1 ? "reunión" : "reuniones"}</span><span className={bad ? "rz-warn" : "rz-ok"} style={{ fontSize: 13.5, fontWeight: 600 }}>{calText(m)}</span></span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

export function Reservas({ list, home, tz, tab, onTab, onOpen, error, onRetry }: { list: MeetItem[] | null; home: Home | null; tz: string; tab: "proximas" | "pasadas"; onTab: (t: "proximas" | "pasadas") => void; onOpen: (m: MeetItem) => void; error: boolean; onRetry: () => void }) {
  const [max, setMax] = useState(40);
  const { next, past } = useMemo(() => splitMeetings(list || [], Date.now()), [list]);
  const toMark = past.filter((m) => m.state === "to_mark").length, done = past.filter((m) => m.state === "show" || m.state === "no_show"), came = done.filter((m) => m.state === "show").length;
  const review = next.filter((m) => m.state === "review"), all = tab === "proximas" ? next.filter((m) => m.state !== "review") : past, items = all.slice(0, max);
  const today = inZone(Date.now(), tz).day, tomorrow = inZone(Date.now() + 86_400_000, tz).day;
  const head = (m: MeetItem) => { const d = inZone(Date.parse(m.start_at), tz).day; return d === today ? "Hoy" : d === tomorrow ? "Mañana" : dayIn(m.start_at, tz); };
  const row = (m: MeetItem) => {
    const host = m.booking && home?.members.find((x) => x.id === m.booking!.member_id), st = STATE[m.state], says = m.state === "accepted" || m.state === "pending";
    return (
      <button key={m.key} type="button" className="rz-mt rz-res" onClick={() => onOpen(m)} style={{ opacity: m.state === "cancelled" ? .65 : 1 }}>
        <span style={{ width: 46, flex: "none", fontSize: 15, fontWeight: 700, fontVariantNumeric: "tabular-nums" }}>{hourIn(m.start_at, tz)}</span>
        <span className="rz-hide-m" style={{ display: "flex" }}><FaceImg f={{ name: m.name, photo: null }} size={40} /></span>
        <span style={{ flex: 1, minWidth: 0 }}><b style={{ display: "block", fontSize: 15, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{m.name}</b><span className="rz-mu" style={{ display: "block", fontSize: 13, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{says && <><b className={m.state === "accepted" ? "rz-ok" : "rz-warn"} style={{ fontWeight: 600 }}>{m.state === "accepted" ? "✓ " : ""}{st.label}</b> · </>}{m.state === "review" ? head(m) : m.title || m.email}</span></span>
        {!says && <span className={`ag-chip ${st.cls}`} style={{ flex: "none" }}>{st.label}</span>}
        {host && home!.members.length > 1 && <span className="rz-ring" style={{ borderWidth: 2 }}><FaceImg f={host} size={24} title={`Atiende ${host.name}`} /></span>}
      </button>
    );
  };
  return (
    <section className="rz-card" style={{ padding: "16px 12px 12px" }} aria-label="Reuniones">
      <div className="ag-seg" role="tablist" style={{ margin: "0 4px" }}>
        {([["proximas", "Próximas", next.length, "rz-c-blue"], ["pasadas", "Pasadas", toMark, "rz-c-warn"]] as const).map(([k, t, n, c]) => <button key={k} type="button" role="tab" aria-selected={tab === k} className={tab === k ? "on" : ""} style={{ minHeight: 42 }} onClick={() => { onTab(k); setMax(40); }}>{t}{n > 0 && <span className={`ag-chip ${c}`} style={{ padding: "2px 8px" }} title={k === "pasadas" ? "Falta decir si vinieron" : undefined}>{n}</span>}</button>)}
      </div>
      {list === null ? <p className="rz-mu" style={{ display: "flex", gap: 8, alignItems: "center", justifyContent: "center", padding: "40px 0", fontSize: 14.5 }}><Spin />Cargando…</p>
        : error && !list.length ? <div style={{ textAlign: "center", padding: "34px 12px" }}><p style={{ fontSize: 15 }}>No se han podido cargar tus reuniones.</p><button type="button" className="ag-ghost" style={{ marginTop: 12, minHeight: 44 }} onClick={onRetry}>Volver a intentarlo</button></div>
        : <>
          {tab === "pasadas" && done.length > 0 && <p className="rz-t2" style={{ fontSize: 14, padding: "12px 12px 0" }}>Vinieron <b>{came} de {done.length}</b> en los últimos 90 días</p>}
          {tab === "proximas" && review.length > 0 && <div className="rz-soft" style={{ padding: "10px 4px 4px", marginTop: 12 }}><div style={{ fontSize: 13.5, fontWeight: 700, padding: "0 12px 2px" }}>Esperan que decidas</div>{review.map(row)}</div>}
          {!items.length && !(tab === "proximas" && review.length) && <div style={{ textAlign: "center", padding: "36px 16px 30px" }}><b style={{ fontSize: 16 }}>{tab === "proximas" ? "No tienes reuniones próximas" : "Aún no hay reuniones pasadas"}</b><p className="rz-mu" style={{ fontSize: 14.5, marginTop: 4, lineHeight: 1.45 }}>{tab === "proximas" ? "Copia tu enlace y mándalo: en cuanto alguien reserve, sale aquí." : "Aquí apuntarás quién vino y quién no."}</p></div>}
          {items.map((m, i) => { const h = head(m); return <div key={m.key}>{(!i || head(items[i - 1]) !== h) && <div className="rz-mu" style={{ fontSize: 13, fontWeight: 700, padding: "14px 12px 4px" }}>{h.charAt(0).toUpperCase() + h.slice(1)}</div>}{row(m)}</div>; })}
          {all.length > max && <button type="button" className="ag-ghost" style={{ width: "100%", justifyContent: "center", minHeight: 44, marginTop: 8 }} onClick={() => setMax(max + 40)}>Ver más</button>}
        </>}
    </section>
  );
}
