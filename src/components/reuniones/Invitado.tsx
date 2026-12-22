/* /reunion?equipo=<código>: un trabajador conecta sus calendarios desde el enlace que le mandas. */
import { useEffect, useState } from "react";
import { toast } from "sonner";
import type { InviteApi, InviteInfo } from "@/lib/booking-api";
import { Calendarios } from "./Equipo";
import { errText, FaceImg, Ic, Spin } from "./ui";

export default function Invitado({ token, api }: { token: string; api: InviteApi }) {
  const [d, setD] = useState<InviteInfo | null>(null), [err, setErr] = useState(""), [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    const u = new URL(window.location.href), r = u.searchParams.get("gcal");
    if (r) {
      if (r === "ok") toast.success("Google Calendar conectado"); else toast.error("No se ha podido conectar", { description: u.searchParams.get("motivo") || "Inténtalo otra vez." });
      u.searchParams.delete("gcal"); u.searchParams.delete("motivo"); window.history.replaceState(null, "", u.pathname + u.search);
    }
    api.info(token).then(setD, () => setErr("Este enlace ya no funciona. Pide a quien te lo mandó que te cree otro."));
  }, [api, token]);
  const go = async (k: string, f: () => Promise<InviteInfo | void>) => { setBusy(k); try { const n = await f(); if (n) setD(n); } catch (e) { toast.error(errText(e)); } finally { setBusy(null); } };
  if (err) return <section className="pb-one" style={{ textAlign: "center" }}><h1 className="pb-h">Enlace caducado</h1><p className="rz-t2" style={{ marginTop: 10, fontSize: 16.5, lineHeight: 1.5 }}>{err}</p></section>;
  if (!d) return <p className="rz-t2" role="status" style={{ display: "flex", gap: 10 }}><Spin />Cargando…</p>;
  const ready = d.calendars.some((c) => c.is_target && !c.last_error);
  return (
    <section className="pb-one">
      <FaceImg f={d} size={72} />
      <h1 style={{ marginTop: 16, fontSize: "clamp(25px,4vw,31px)", fontWeight: 700, letterSpacing: "-.03em", lineHeight: 1.15 }}>{ready ? `Todo listo, ${d.name.split(" ")[0]}` : `Hola, ${d.name.split(" ")[0]}. Conecta tu calendario`}</h1>
      <p className="rz-t2" style={{ margin: "10px 0 22px", fontSize: 16.5, lineHeight: 1.5 }}>{ready ? "Las reuniones que te toquen aparecerán solas en tu Google Calendar. Ya puedes cerrar esta página." : "Las reuniones que te toquen aparecerán solas en él, y nunca te pondremos una cuando estés ocupado."}</p>
      <Calendarios own list={d.calendars} busy={busy} onAdd={() => void go("connect", async () => { window.location.assign(await api.connect(token)); })} onSet={(id, p) => void go(id, () => api.calendar(token, id, p))} onRemove={(a) => void go(a, () => api.remove(token, a))} />
      <p className="rz-mu" style={{ display: "flex", gap: 9, marginTop: 18, fontSize: 14, lineHeight: 1.45 }}><Ic n="shield" s={18} /><span>Puedes tener varios calendarios. Quien te invita ve sus nombres y cuándo estás ocupado, no lo que tienes apuntado.</span></p>
    </section>
  );
}
