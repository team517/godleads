/* La ficha de una reunión: cuándo es, quién la atiende, lo que contestó, su seguimiento y qué puedes hacer. */
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import type { AdminApi, Home } from "@/lib/booking-api";
import { dayIn, differs, hourIn, manageUrl, tzCity, type MeetItem } from "../../../supabase/functions/_shared/booking";
import { defaultFollow, stepAt, stepName, stepUntil, timeText } from "../../../supabase/functions/_shared/booking-links";
import { STATE } from "./Panel";
import { SlotPicker } from "./SlotPicker";
import { copyText, Drawer, errText, FaceImg, GCAL, Ic, MEET, Spin, Who } from "./ui";

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
type Row = { t: string; w: string; on: boolean };

/** Lo que ya ha salido y lo que falta por salir de una reserva. Pura. */
export function timeline(m: MeetItem, home: Home | null, tz: string): Row[] {
  const b = m.booking;
  if (!b) return [];
  const f = home?.links.find((l) => l.id === b.link_id)?.follow || defaultFollow();
  const when = (iso: string) => `${dayIn(iso, tz).split(" ").slice(1, 4).filter((x) => x !== "de").join(" ").replace(/([a-záéíóú]{3})[a-záéíóú]*$/i, "$1")}, ${hourIn(iso, tz)}`;
  const out: Row[] = [{ t: "Reserva hecha", w: when(b.created_at), on: true }];
  if (b.status !== "confirmed") return out;
  if (b.confirmed_at) out.push({ t: "Confirmó que viene", w: when(b.confirmed_at), on: true });
  const sent = Object.entries(b.follow_state || {}).filter((x): x is [string, { at: string }] => !!x[1] && !x[1].skipped).sort((x, y) => x[1].at.localeCompare(y[1].at)), next: [number, string][] = [];
  const name = (id: string) => { const s = f.steps.find((x) => x.id === id); return id === "conf" ? "Email de confirmación" : id === "cal" ? "Le pedimos que acepte en su calendario" : s ? stepName(s) : "Correo de seguimiento"; };
  for (const [id, s] of sent) out.push({ t: name(id), w: when(s.at), on: true });
  for (const id of ["conf", "cal", ...f.steps.map((s) => s.id)]) { const at = stepAt(f, b, id); if (at !== null && Date.now() <= stepUntil(f, b, id)) next.push([at, name(id)]); }
  for (const [at, t] of next.sort((x, y) => x[0] - y[0])) out.push({ t, w: at < Date.now() ? "Ahora" : when(new Date(at).toISOString()), on: false });
  if (!b.outcome) for (const s of f.steps) if (s.on && s.when === "despues") out.push({ t: stepName(s), w: "Si marcas que vino", on: false });
  return out;
}

export function Ficha({ m, home, tz, api, href, onClose, onChanged }: { m: MeetItem; home: Home | null; tz: string; api: AdminApi; href: (p: string) => string; onClose: () => void; onChanged: () => Promise<void> }) {
  const [busy, setBusy] = useState<string | null>(null), [mode, setMode] = useState<"view" | "move" | "pass">("view"), [ask, setAsk] = useState<"cancel" | "decline" | null>(null);
  const [slots, setSlots] = useState<string[] | null>(null), [pick, setPick] = useState<string | null>(null), [seeTz, setSeeTz] = useState(tz), [free, setFree] = useState<string[] | null>(null), [err, setErr] = useState("");
  const b = m.booking, id = b?.id || "", first = b?.first_name || m.name.split(" ")[0];
  const link = b && home?.links.find((l) => l.id === b.link_id);
  const live = m.state === "accepted" || m.state === "pending" || m.state === "declined", past = m.state === "to_mark" || m.state === "show" || m.state === "no_show";
  const go = async (k: string, f: () => Promise<unknown>, ok: string, more?: string, close = false) => {
    setBusy(k);
    try { await f(); toast.success(ok, more ? { description: more } : undefined); setMode("view"); setPick(null); await onChanged(); if (close) onClose(); } catch (e) { toast.error(errText(e)); } finally { setBusy(null); }
  };
  useEffect(() => {
    if (mode === "view") return;
    let off = false; setErr("");
    const p = mode === "move" ? api.moveSlots(id).then((r) => { if (!off) setSlots(r.slots); }) : api.freeHosts(id).then((r) => { if (!off) setFree(r); });
    p.catch((e) => { if (!off) setErr(errText(e)); });
    return () => { off = true; };
  }, [mode, id, api]);
  const other = link?.follow.steps.find((s) => s.on && s.when === "novino");
  const mark = (o: "show" | "no_show" | null) => void go("mark", () => api.outcome({ booking: b?.id || null, meeting: m.meeting_id, event: m.event_id }, o), o === "show" ? "Apuntado: vino" : o === "no_show" ? "Apuntado: no vino" : "Marca quitada", o === "no_show" && b && other ? `En ${timeText(other.mins)} le escribimos para proponerle otra hora.` : undefined);
  const two = !!m.guest_tz && differs(m.start_at, m.guest_tz, tz), rows = timeline(m, home, tz);
  const ghost = { justifyContent: "center", minHeight: 46 } as const;

  return (
    <Drawer label={m.inner ? m.name : `Reunión con ${m.name}`} onClose={onClose}>
      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        {mode !== "view" ? <button type="button" className="ag-ghost" style={{ minHeight: 44, padding: "8px 12px" }} onClick={() => { setMode("view"); setPick(null); }}><Ic n="back" />Volver</button> : <><span className="rz-mu" style={{ fontSize: 14, fontWeight: 600, minWidth: 0 }}>{m.title || "Tu Google Calendar"}</span><span className={`ag-chip ${STATE[m.state].cls}`} style={{ flex: "none" }}>{STATE[m.state].label}</span></>}
        <button type="button" className="rz-icb" aria-label="Cerrar" style={{ marginLeft: "auto" }} onClick={onClose}><Ic n="x" s={18} w={2.4} /></button>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 14, marginTop: 10 }}><FaceImg f={{ name: m.name, photo: null }} size={60} /><div style={{ minWidth: 0 }}><h2 style={{ fontSize: 22, fontWeight: 700, letterSpacing: "-.02em", overflowWrap: "anywhere" }}>{m.name}</h2><div className="rz-mu" style={{ fontSize: 14.5, overflowWrap: "anywhere" }}>{m.inner ? "Solo el equipo" : [m.company, m.email, m.phone].filter(Boolean).join(" · ")}</div></div></div>

      {mode === "move" && <div style={{ marginTop: 20 }}>
        <h3 style={{ fontSize: 18, marginBottom: 12 }}>¿A qué hora la pasamos?</h3>
        {err ? <p className="rz-err" role="alert">{err}</p> : !slots ? <p className="rz-mu" style={{ display: "flex", gap: 8, padding: "20px 0" }}><Spin />Mirando horas libres…</p> : <SlotPicker slots={slots} tz={seeTz} onTz={setSeeTz} hostTz={tz} lang="es" value={pick} onPick={setPick} stack />}
        {pick && <button type="button" className="ag-btn" disabled={!!busy} style={{ width: "100%", justifyContent: "center", minHeight: 50, marginTop: 18 }} onClick={() => void go("move", () => api.hostMove(id, pick), "Hora cambiada", `Google ha avisado a ${m.email}.`)}>{busy === "move" && <Spin />}Pasarla al {dayIn(pick, tz)}, {hourIn(pick, tz)}</button>}
      </div>}

      {mode === "pass" && <div style={{ marginTop: 20 }}>
        <h3 style={{ fontSize: 18, marginBottom: 12 }}>¿Quién la atiende?</h3>
        {err ? <p className="rz-err" role="alert">{err}</p> : !free ? <p className="rz-mu" style={{ display: "flex", gap: 8, padding: "20px 0" }}><Spin />Mirando quién está libre…</p>
          : <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>{home!.members.filter((x) => x.id !== b!.member_id).map((x) => { const ok = free.includes(x.id); return <button key={x.id} type="button" className="rz-fu" disabled={!ok || !!busy} onClick={() => void go(x.id, () => api.transfer(id, x.id), `Ahora la atiende ${x.name}`, `La invitación nueva le llega a ${m.email}.`)}><FaceImg f={x} size={42} /><span style={{ flex: 1 }}><b style={{ display: "block", fontSize: 15.5 }}>{x.name}</b><span className={ok ? "rz-ok" : "rz-mu"} style={{ fontSize: 13.5, fontWeight: 600 }}>{ok ? "Libre a esa hora" : x.ready ? "Ocupado a esa hora" : "Sin calendario"}</span></span>{busy === x.id && <Spin />}</button>; })}</div>}
      </div>}

      {mode === "view" && <>
        <div className="rz-soft" style={{ marginTop: 18 }}>
          <div style={{ fontSize: 19, fontWeight: 700 }}>{cap(dayIn(m.start_at, tz))}, {hourIn(m.start_at, tz)}{m.end_at && ` a ${hourIn(m.end_at, tz)}`}</div>
          {two && <div className="rz-t2" style={{ fontSize: 14, marginTop: 3 }}>Para {first}, las {hourIn(m.start_at, m.guest_tz!)} en {tzCity(m.guest_tz!)}{dayIn(m.start_at, m.guest_tz!) !== dayIn(m.start_at, tz) && ` del ${dayIn(m.start_at, m.guest_tz!)}`}</div>}
          {live && !m.inner && m.state !== "declined" && <div className={m.in_cal ? "rz-ok" : "rz-t2"} style={{ display: "flex", alignItems: "center", gap: 9, marginTop: 12, fontSize: 14, fontWeight: 600, lineHeight: 1.4 }}><img src={GCAL} alt="" width={20} height={20} />{m.in_cal ? "Aceptada en su calendario" : m.state === "accepted" ? "Te ha confirmado. Falta que pulse «Sí» en su calendario" : "Aún no la ha aceptado en su calendario"}</div>}
          <div className="rz-t3" style={{ display: "flex", alignItems: "center", flexWrap: "wrap", gap: 9, marginTop: 12, fontSize: 14 }}><span>{m.inner ? "Van" : "Atiende"}</span><Who m={m} home={home} max={6} /></div>
          {live && m.meeting_url && <a className="ag-btn" href={m.meeting_url} target="_blank" rel="noreferrer" style={{ marginTop: 14, width: "100%", boxSizing: "border-box", justifyContent: "center", minHeight: 48, textDecoration: "none" }}><span className="rz-gbox" style={{ padding: "4px 5px", borderRadius: 7 }}><img src={MEET} alt="" style={{ width: 20, height: 16 }} /></span>Entrar en la videollamada</a>}
          {m.state === "review" && <div style={{ display: "flex", gap: 10, marginTop: 14 }}><button type="button" className="ag-btn" disabled={!!busy} style={{ flex: 1, justifyContent: "center", minHeight: 48 }} onClick={() => void go("ok", () => api.approve(id), "Aceptada", `La invitación ya va para ${m.email}.`)}>{busy === "ok" ? <Spin /> : <Ic n="check" w={2.8} />}Aceptar</button><button type="button" className="ag-ghost" disabled={!!busy} style={{ flex: 1, ...ghost }} onClick={() => setAsk("decline")}>No aceptar</button></div>}
          {past && <div style={{ marginTop: 14 }}><div className="ag-seg">{([["show", "Vino"], ["no_show", "No vino"]] as const).map(([k, t]) => <button key={k} type="button" aria-pressed={m.state === k} className={m.state === k ? "on" : ""} disabled={!!busy} style={{ minHeight: 44 }} onClick={() => mark(m.state === k ? null : k)}>{t}</button>)}</div></div>}
        </div>
        {m.guests.length > 0 && <><h3 style={{ marginTop: 22, fontSize: 16 }}>También va{m.guests.length > 1 && "n"}</h3><div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 8, fontSize: 14.5 }}>{m.guests.map((g) => <span key={g} style={{ display: "flex", alignItems: "center", gap: 9, minWidth: 0 }}><span className="rz-blue" style={{ display: "flex" }}><Ic n="user" /></span><span style={{ overflowWrap: "anywhere" }}>{g}</span></span>)}</div></>}
        {m.notes && <><h3 style={{ marginTop: 22, fontSize: 16 }}>Te escribió</h3><p className="rz-t3" style={{ marginTop: 8, fontSize: 14.5, lineHeight: 1.5, whiteSpace: "pre-line", overflowWrap: "anywhere" }}>{m.notes}</p></>}
        {b && b.answers?.length > 0 && <><h3 style={{ marginTop: 22, fontSize: 16 }}>Lo que contestó</h3><div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 10 }}>{b.answers.map((a, i) => <div key={i} style={{ display: "flex", gap: 14, justifyContent: "space-between", fontSize: 14.5 }}><span className="rz-mu" style={{ flex: 1 }}>{a.q}</span><b style={{ textAlign: "right", maxWidth: "55%", overflowWrap: "anywhere" }}>{a.a}</b></div>)}</div></>}
        {b?.follow_error && <p className="rz-note warn" style={{ marginTop: 18 }}>El último correo no ha salido: {b.follow_error}</p>}
        {rows.length > 0 && <><h3 style={{ marginTop: 22, fontSize: 16 }}>Seguimiento</h3><div style={{ display: "flex", flexDirection: "column", marginTop: 10 }}>{rows.map((r, i) => <div key={i} className="rz-tl"><span style={{ display: "flex", flexDirection: "column", alignItems: "center", alignSelf: "stretch" }}><span className={`d${r.on ? " on" : ""}`}><Ic n={r.on ? "check" : "clock"} s={13} w={r.on ? 3 : 2.2} /></span>{i < rows.length - 1 && <span className="l" />}</span><span style={{ flex: 1, fontSize: 14.5, paddingTop: 2, fontWeight: 600 }}>{r.t}</span><span className="rz-mu" style={{ fontSize: 13.5, paddingTop: 3 }}>{r.w}</span></div>)}</div></>}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginTop: 18 }}>
          {b && live && link && <button type="button" className="ag-ghost" style={ghost} disabled={!!busy} onClick={() => setMode("move")}><Ic n="clock" />Cambiar hora</button>}
          {b && live && b.link_type !== "grupo" && b.link_type !== "equipo" && (home?.members.length || 0) > 1 && <button type="button" className="ag-ghost" style={ghost} disabled={!!busy} onClick={() => setMode("pass")}><Ic n="swap" />Pasar a otro</button>}
          {b && live && <button type="button" className="ag-ghost" style={ghost} onClick={() => void copyText(manageUrl(b.manage_token), "Copiado: con ese enlace puede cambiar la hora o cancelar")}><Ic n="link" />Su enlace</button>}
          {!m.inner && <Link className="ag-ghost" style={{ ...ghost, textDecoration: "none", color: "inherit" }} to={href(`/crm?email=${encodeURIComponent(m.email)}`)}><Ic n="users" />Ver en el CRM</Link>}
          {b && live && <button type="button" className="ag-ghost rz-danger" style={ghost} disabled={!!busy} onClick={() => setAsk("cancel")}><Ic n="x" />Cancelar reunión</button>}
        </div>
      </>}

      <AlertDialog open={!!ask} onOpenChange={(o) => { if (!o) setAsk(null); }}>
        <AlertDialogContent className="z-[80]">
          <AlertDialogHeader><AlertDialogTitle>{ask === "decline" ? `¿No aceptar a ${m.name}?` : `¿Cancelar la reunión con ${m.name}?`}</AlertDialogTitle>
            <AlertDialogDescription>{ask === "decline" ? "Le escribimos para darle las gracias y decirle que de momento no puede ser." : `Es el ${dayIn(m.start_at, tz)} a las ${hourIn(m.start_at, tz)}. Se quita de Google Calendar y Google avisa a ${m.email}.`}</AlertDialogDescription></AlertDialogHeader>
          <AlertDialogFooter><AlertDialogCancel>Volver</AlertDialogCancel><AlertDialogAction className="bg-[#C8321F] text-white hover:bg-[#A82817]" onClick={() => {
            if (ask === "decline") void go("no", async () => { const r = await api.decline(id); if (!r.mailed) toast.warning("No hemos podido escribirle: no hay correo desde el que enviar."); }, "Petición rechazada", undefined, true);
            else void go("cancel", () => api.hostCancel(id), "Reunión cancelada", `Google ha avisado a ${m.email}.`, true);
          }}>{ask === "decline" ? "Sí, no aceptar" : "Sí, cancelar"}</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Drawer>
  );
}
