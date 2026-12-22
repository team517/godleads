/* Equipo: cada persona con sus calendarios (los que quiera, de varias cuentas de Google). En cada uno se elige
   si lo que hay dentro le ocupa y en cuál se crean sus reuniones. Un trabajador puede conectarlos él mismo
   desde un enlace, sin tener cuenta en Funnyleads. */
import { useRef, useState } from "react";
import { toast } from "sonner";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import type { AdminApi, CalInfo, CalPatch, MemberInfo } from "@/lib/booking-api";
import { DEFAULT_PAGE, type Week } from "../../../supabase/functions/_shared/booking";
import { Horario } from "./Horario";
import { TzSelect } from "./SlotPicker";
import { copyText, Drawer, errText, FaceImg, GCAL, Ic, smallPhoto, Spin, Sw } from "./ui";

export const calText = (m: MemberInfo) => { const n = m.calendars.length; return m.calendars.some((c) => c.last_error) ? "Hay que volver a conectar" : !m.ready ? "Falta su calendario" : n === 1 ? "1 calendario" : `${n} calendarios`; };

/** Los calendarios de una persona, agrupados por cuenta de Google. */
export function Calendarios({ list, busy, onSet, onRemove, onAdd, own = false }: { list: CalInfo[]; busy: string | null; onSet: (id: string, p: CalPatch) => void; onRemove: (account: string) => void; onAdd: () => void; own?: boolean }) {
  const accounts = [...new Set(list.map((c) => c.account_id))];
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {accounts.map((a) => {
        const cals = list.filter((c) => c.account_id === a), err = cals.find((c) => c.last_error)?.last_error;
        return (
          <div key={a} className="rz-card" style={{ borderRadius: 18, overflow: "hidden" }}>
            <div className="rz-lineb" style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 6px 8px 14px" }}>
              <img src={GCAL} alt="" width={24} height={24} /><b style={{ flex: 1, minWidth: 0, fontSize: 15, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{cals[0].email || "Cuenta de Google"}</b>
              <button type="button" className="rz-icb s" aria-label={`Quitar la cuenta ${cals[0].email || ""}`} disabled={!!busy} onClick={() => onRemove(a)}>{busy === a ? <Spin /> : <Ic n="trash" s={17} />}</button>
            </div>
            {err && <p className="rz-err" role="alert" style={{ padding: "10px 14px 0" }}>{err}</p>}
            {cals.map((c) => (
              <div key={c.id} className="rz-cal" style={{ display: "flex", alignItems: "center", gap: 12, padding: "11px 14px", flexWrap: "wrap" }}>
                <span style={{ flex: "1 1 170px", minWidth: 0 }}>
                  <b style={{ display: "block", fontSize: 15, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{c.name === c.email ? "Calendario principal" : c.name}</b>
                  <span className="rz-mu" style={{ fontSize: 13.5 }}>{c.check_busy ? (own ? "Lo que hay aquí te ocupa" : "Lo que hay aquí le ocupa") : "No se mira"}</span>
                </span>
                {c.is_target ? <span className="ag-chip rz-c-ok">Aquí van las reuniones</span> : c.writable && <button type="button" className="rz-bare rz-blue" style={{ fontSize: 13.5, fontWeight: 700, minHeight: 40, textAlign: "left" }} disabled={!!busy} onClick={() => onSet(c.id, { is_target: true })}>Poner aquí las reuniones</button>}
                <Sw on={c.check_busy} disabled={!!busy} label={`Mirar si está ocupado en ${c.name}`} onChange={(v) => onSet(c.id, { check_busy: v })} />
              </div>
            ))}
          </div>
        );
      })}
      <button type="button" className={list.length ? "ag-ghost" : "ag-btn"} style={{ minHeight: 48, justifyContent: "center" }} disabled={!!busy} onClick={onAdd}>
        {busy === "connect" ? <Spin /> : list.length ? <Ic n="plus" w={2.4} /> : <span className="rz-gbox" style={{ width: 28, height: 28 }}><img src={GCAL} alt="" width={20} height={20} /></span>}{list.length ? "Añadir otra cuenta de Google" : "Conectar Google Calendar"}
      </button>
    </div>
  );
}

export function PersonaFicha({ m, api, onClose, onChanged }: { m: MemberInfo | null; api: AdminApi; onClose: () => void; onChanged: () => Promise<void> }) {
  const [name, setName] = useState(m?.name || ""), [photo, setPhoto] = useState<string | null>(m?.photo || null);
  const [week, setWeek] = useState<Week | null>(m?.week || null), [tz, setTz] = useState(m?.timezone || DEFAULT_PAGE.timezone);
  const [busy, setBusy] = useState<string | null>(null), [ask, setAsk] = useState<{ kind: "member" } | { kind: "account"; id: string } | null>(null), [invite, setInvite] = useState(m?.invite?.url || "");
  const file = useRef<HTMLInputElement>(null);
  const dirty = !m || name.trim() !== m.name || photo !== m.photo || JSON.stringify(week) !== JSON.stringify(m.week) || (!!week && tz !== (m.timezone || DEFAULT_PAGE.timezone));
  const go = async (k: string, f: () => Promise<unknown>, ok?: string) => {
    setBusy(k);
    try { await f(); if (ok) toast.success(ok); return true; } catch (e) { toast.error(errText(e)); return false; } finally { setBusy(null); }
  };
  const save = () => go("save", async () => { await api.saveMember({ id: m?.id, name, photo: photo?.startsWith("https:") ? undefined : photo, week, timezone: week ? tz : null }); await onChanged(); if (!m) onClose(); }, m ? "Guardado" : `${name.trim()} ya está en tu equipo`);
  const connect = () => go("connect", async () => { window.location.assign(await api.connect(m!.id)); });
  const mk = () => go("invite", async () => { const r = await api.invite(m!.id); setInvite(r.url); await copyText(r.url, "Enlace copiado: mándaselo"); await onChanged(); });
  const you = !!m?.is_owner;
  return (
    <Drawer label={m ? `Ficha de ${m.name}` : "Añadir a alguien"} onClose={onClose}>
      <div style={{ display: "flex", alignItems: "center" }}><span className="rz-mu" style={{ fontSize: 14, fontWeight: 600 }}>{you ? "Tú" : m ? "Tu equipo" : "Añadir a alguien"}</span><button type="button" className="rz-icb" aria-label="Cerrar" style={{ marginLeft: "auto" }} onClick={onClose}><Ic n="x" s={18} w={2.4} /></button></div>
      <div style={{ display: "flex", alignItems: "center", gap: 14, marginTop: 10 }}>
        <button type="button" className="rz-bare" aria-label="Cambiar la foto" onClick={() => file.current?.click()} style={{ position: "relative", borderRadius: "50%" }}><FaceImg f={{ name: name || "?", photo }} size={72} /><span className="rz-c-blue" style={{ position: "absolute", right: -4, bottom: -2, width: 28, height: 28, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center" }}><Ic n="edit" s={14} /></span></button>
        <input ref={file} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void smallPhoto(f).then(setPhoto, (x) => toast.error(errText(x))); }} />
        <label style={{ flex: 1, minWidth: 0 }}><span className="rz-lb">Nombre</span><input className="rz-in1" value={name} maxLength={60} placeholder="Marc" autoFocus={!m} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && dirty && name.trim().length > 1) void save(); }} /></label>
      </div>

      {m && <>
        <h3 style={{ margin: "26px 0 4px", fontSize: 17 }}>{you ? "Tus calendarios" : "Sus calendarios"}</h3>
        <p className="rz-mu" style={{ fontSize: 14, marginBottom: 12 }}>{you ? "Puedes tener varios. Si en uno tienes algo, esa hora no es para ti." : "Puede tener varios. Si en uno tiene algo, esa hora no es para esa persona."}</p>
        <Calendarios own={you} list={m.calendars} busy={busy} onAdd={() => void connect()} onRemove={(id) => setAsk({ kind: "account", id })} onSet={(id, p) => void go(id, async () => { await api.setCalendar(m.id, id, p); await onChanged(); })} />
        {!you && <div className="rz-soft" style={{ marginTop: 12 }}>
          <b style={{ display: "block", fontSize: 15.5 }}>¿Prefieres que lo conecte por su cuenta?</b>
          <span className="rz-t2" style={{ display: "block", fontSize: 14, marginTop: 3, lineHeight: 1.45 }}>Mándale su enlace. No necesita cuenta en Funnyleads y solo ve sus calendarios. Vale 7 días.</span>
          <span style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
            {invite ? <><button type="button" className="ag-ghost" style={{ minHeight: 44 }} onClick={() => void copyText(invite, "Enlace copiado: mándaselo")}><Ic n="copy" />Copiar su enlace</button><button type="button" className="ag-ghost" style={{ minHeight: 44 }} disabled={!!busy} onClick={() => void go("off", async () => { await api.inviteOff(m.id); setInvite(""); await onChanged(); }, "Ese enlace ya no funciona")}>Anularlo</button></>
              : <button type="button" className="ag-ghost" style={{ minHeight: 44 }} disabled={!!busy} onClick={() => void mk()}>{busy === "invite" ? <Spin /> : <Ic n="link" />}Crear su enlace</button>}
          </span>
        </div>}

        <h3 style={{ margin: "26px 0 10px", fontSize: 17 }}>{you ? "Tu horario" : "Su horario"}</h3>
        <div className="ag-seg">
          <button type="button" className={week ? "" : "on"} aria-pressed={!week} style={{ minHeight: 44 }} onClick={() => setWeek(null)}>El de cada enlace</button>
          <button type="button" className={week ? "on" : ""} aria-pressed={!!week} style={{ minHeight: 44 }} onClick={() => setWeek(week || structuredClone(m.week || DEFAULT_PAGE.week))}>{you ? "Uno propio" : "Uno suyo"}</button>
        </div>
        {week && <div style={{ marginTop: 12 }}><Horario week={week} onChange={setWeek} tz={tz} /><div style={{ marginTop: 12 }}><TzSelect tz={tz} onTz={setTz} lang="es" label="Su zona horaria" /></div></div>}
      </>}
      {!m && <p className="rz-mu" style={{ fontSize: 14.5, marginTop: 14, lineHeight: 1.5 }}>Cuando la guardes, abre su ficha para conectar sus calendarios o mandarle su enlace.</p>}

      <div style={{ display: "flex", gap: 10, marginTop: 26, flexWrap: "wrap" }}>
        <button type="button" className="ag-btn" style={{ minHeight: 48, flex: 1, justifyContent: "center" }} disabled={!!busy || !dirty || name.trim().length < 2} onClick={() => void save()}>{busy === "save" && <Spin />}{m ? "Guardar" : "Añadir"}</button>
        {m && !you && <button type="button" className="ag-ghost rz-danger" style={{ minHeight: 48 }} disabled={!!busy} onClick={() => setAsk({ kind: "member" })}>Quitar del equipo</button>}
      </div>

      <AlertDialog open={!!ask} onOpenChange={(o) => { if (!o) setAsk(null); }}>
        <AlertDialogContent className="z-[80]">
          <AlertDialogHeader>
            <AlertDialogTitle>{ask?.kind === "account" ? "¿Quitar esta cuenta de Google?" : `¿Quitar a ${m?.name} del equipo?`}</AlertDialogTitle>
            <AlertDialogDescription>{ask?.kind === "account" ? "Dejamos de mirar sus calendarios y de crear reuniones en ella. En Google no se borra nada." : "Deja de recibir reuniones y se desconectan sus calendarios. Las reuniones pasadas se quedan."}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>No, dejarlo</AlertDialogCancel>
            <AlertDialogAction className="bg-[#C8321F] text-white hover:bg-[#A82817]" onClick={() => {
              if (ask?.kind === "account") { const id = ask.id; void go(id, async () => { await api.removeAccount(m!.id, id); await onChanged(); }, "Cuenta quitada"); }
              else void go("rm", async () => { await api.removeMember(m!.id); await onChanged(); onClose(); }, `${m?.name} ya no está en el equipo`);
            }}>Sí, quitar</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Drawer>
  );
}
