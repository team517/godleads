import { useEffect, useMemo, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { D, Ic } from "./SegUi";
import { gcalCall, type GcalStatus } from "@/components/settings/GoogleCalendarCard";
import { FLOW_MAX_STEPS, planFlow, type FlowAnchor, type FlowStep, type FlowUnit } from "../../../supabase/functions/_shared/gcal";

/* Flujo de seguimiento para los que no aceptan la invitación (09-12-2026, petición del dueño: «como crear
   una campaña con follow ups»). Pasos en orden, cada uno con cuándo sale, asunto y texto; se para solo en
   cuanto la persona acepta o rechaza. */

export const ANCHOR_LABEL: Record<FlowAnchor, string> = { booking: "después de agendar", previous: "después del paso anterior", before: "antes de la reunión" };
const UNIT_LABEL: Record<FlowUnit, [string, string]> = { min: ["minuto", "minutos"], hours: ["hora", "horas"], days: ["día", "días"] };

/** «2 días después del paso anterior», «30 minutos antes de la reunión»… */
export function whenText(s: Pick<FlowStep, "anchor" | "wait" | "unit">, labels: Partial<Record<FlowAnchor, string>> = ANCHOR_LABEL): string {
  const n = Number(s.wait) || 0;
  const L = { ...ANCHOR_LABEL, ...labels };
  if (n === 0 && s.anchor !== "before") return s.anchor === "booking" ? `Justo ${L.booking}` : "Justo después del paso anterior";
  return `${n} ${UNIT_LABEL[s.unit][n === 1 ? 0 : 1]} ${L[s.anchor]}`;
}

/** Los dos flujos que se editan igual: «sin aceptar» y «no-show». */
type FlowMode = "pending" | "noshow";
const MODE = {
  pending: {
    title: "Flujo de seguimiento · para los que no aceptan", stop: "se para solo en cuanto acepta o rechaza", key: "flow" as const,
    anchors: ANCHOR_LABEL, vars: ["nombre", "dia", "hora", "cuando", "titulo", "enlace"],
    newStep: { subject: "¿Pudiste ver la invitación del {{dia}}?", body: "Hola {{nombre}},\n\nSolo para asegurarme: ¿te va bien la reunión del {{dia}} a las {{hora}}? Si es así, acepta la invitación del calendario; si prefieres otro momento, respóndeme y lo cambiamos.\n\n¡Gracias!" },
  },
  noshow: {
    title: "Flujo de no-show · para que vuelva a agendar", stop: "se para solo en cuanto vuelve a agendar", key: "noshow_flow" as const,
    anchors: { booking: "después de marcar el no-show", previous: "después del paso anterior" } as Partial<Record<FlowAnchor, string>>,
    vars: ["nombre", "enlace_agenda", "dia", "hora", "titulo"],
    newStep: { subject: "¿Retomamos la conversación, {{nombre}}?", body: "Hola {{nombre}},\n\nTe dejo otra vez el enlace por si quieres que hablemos:\n\n{{enlace_agenda}}\n\n¡Un saludo!" },
  },
};

const newId = () => `s${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}`;
const fmt = (t: number) => new Date(t).toLocaleString("es-ES", { weekday: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });

/** Ejemplo de no-show: marcado hoy a las 12:00. */
function noShowPlan(steps: FlowStep[]) {
  const d = new Date(); d.setHours(12, 0, 0, 0);
  return { created: d.getTime(), start: d.getTime() + 60 * 86_400_000, at: planFlow(steps.filter((s) => s.anchor !== "before"), d.getTime(), d.getTime() + 60 * 86_400_000) };
}

/** Ejemplo fijo para enseñar el plan: se agenda un lunes a las 10:00 para el viernes a las 12:00. */
function examplePlan(steps: FlowStep[]) {
  const mon = new Date(); mon.setDate(mon.getDate() + ((8 - mon.getDay()) % 7 || 7)); mon.setHours(10, 0, 0, 0);
  const fri = new Date(mon); fri.setDate(mon.getDate() + 4); fri.setHours(12, 0, 0, 0);
  return { created: mon.getTime(), start: fri.getTime(), at: planFlow(steps, mon.getTime(), fri.getTime()) };
}

export function FlujoSinAceptar({ status, onSaved, mode = "pending", defaultOpen = false }: { status: GcalStatus; onSaved: (s: GcalStatus) => void; mode?: FlowMode; defaultOpen?: boolean }) {
  const M = MODE[mode];
  const source = (mode === "noshow" ? status.noshow_flow : status.flow) || [];
  const custom = mode === "noshow" ? status.noshow_custom : status.flow_custom;
  const [open, setOpen] = useState(defaultOpen);
  const [steps, setSteps] = useState<FlowStep[]>(source);
  const [edit, setEdit] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setSteps(source); }, [JSON.stringify(source)]); // eslint-disable-line react-hooks/exhaustive-deps

  const dirty = JSON.stringify(steps) !== JSON.stringify(source);
  const plan = useMemo(() => (mode === "noshow" ? noShowPlan(steps) : examplePlan(steps)), [steps, mode]);
  const active = steps.filter((s) => s.enabled !== false).length;

  const patch = (id: string, p: Partial<FlowStep>) => setSteps((xs) => xs.map((s) => (s.id === id ? { ...s, ...p } : s)));
  const move = (i: number, d: -1 | 1) => setSteps((xs) => { const a = [...xs]; [a[i], a[i + d]] = [a[i + d], a[i]]; return a; });
  const add = () => {
    const id = newId();
    setSteps((xs) => [...xs, { id, name: `Seguimiento ${xs.length + 1}`, anchor: "previous", wait: 1, unit: "days", enabled: true, ...M.newStep }]);
    setEdit(id);
  };
  const save = async (flow: FlowStep[] | null, msg: string) => {
    setBusy(true);
    try { const s = await gcalCall<GcalStatus>({ action: "settings", [M.key]: flow }); onSaved(s); toast.success(msg); setEdit(null); }
    catch (e: any) { toast.error(e.message); }
    finally { setBusy(false); }
  };

  const [first, ...more] = M.title.split(" · ");
  return (
    <div className="seg-card" style={{ overflow: "hidden" }}>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-expanded={open} style={{ display: "flex", alignItems: "center", gap: 14, width: "100%", border: 0, background: "transparent", font: "inherit", color: "var(--dk-f-18181b)", textAlign: "left", padding: "16px 18px", cursor: "pointer" }}>
        <span style={{ width: 42, height: 42, borderRadius: 13, background: "var(--dk-b-fff4e5)", color: "var(--dk-f-d97706)", display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}><Ic d={D.flow} size={20} /></span>
        <span style={{ flex: 1, minWidth: 0 }}>
          <b style={{ display: "block", fontSize: 16.5 }}>{first}{more.length ? ` · ${more.join(" · ")}` : ""}</b>
          <span style={{ fontSize: 14, color: "var(--dk-f-71717a)" }}>{active} correo{active === 1 ? "" : "s"} como máximo · {M.stop}{custom ? " · personalizado" : ""}</span>
        </span>
        <span style={{ color: "var(--dk-f-71717a)", display: "flex", transform: `rotate(${open ? 180 : 0}deg)`, transition: "transform .2s" }}><Ic d={D.down} size={20} /></span>
      </button>
      {open && (
        <div className="seg-view" style={{ padding: "0 18px 18px", display: "flex", flexDirection: "column", gap: 12 }}>
          <ol className="seg-mt-flow" style={{ listStyle: "none", margin: 0, padding: 0 }}>
            {steps.map((s, i) => {
              const off = s.enabled === false;
              const at = plan.at[i];
              const excerpt = (s.body || s.subject || "").replace(/\s+/g, " ").trim();
              return (
                <li key={s.id} className={`seg-mt-fs${edit === s.id ? " on" : ""}${off ? " off" : ""}`}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <span className="seg-num" style={off ? { background: "#D4D4DC" } : undefined}>{i + 1}</span>
                    <button type="button" onClick={() => setEdit(edit === s.id ? null : s.id)} title="Editar el paso" style={{ flex: 1, minWidth: 0, border: 0, background: "transparent", padding: 0, font: "inherit", fontSize: 14.5, fontWeight: 700, color: "var(--dk-f-18181b)", textAlign: "left", cursor: "pointer" }}>{s.name}</button>
                    <button type="button" role="switch" aria-checked={!off} aria-label={`Activar «${s.name}»`} className={`seg-sw ${off ? "off" : "on"}`} onClick={() => patch(s.id, { enabled: off })}><i /></button>
                  </div>
                  <span style={{ fontSize: 12.5, fontWeight: 700, color: "var(--dk-f-6a1bfd)" }}>{whenText(s, M.anchors)}</span>
                  <span style={{ fontSize: 13, color: "var(--dk-f-52525b)", lineHeight: 1.45, display: "-webkit-box", WebkitLineClamp: 3, WebkitBoxOrient: "vertical", overflow: "hidden" }}>«{excerpt}»</span>
                  <span style={{ display: "flex", alignItems: "center", gap: 2, marginTop: "auto", paddingTop: 4 }}>
                    <span style={{ flex: 1, fontSize: 11.5, color: "var(--dk-f-a1a1aa)" }}>{off ? "Desactivado" : at ? <>Ejemplo: {fmt(at)}</> : "En el ejemplo no saldría"}</span>
                    <button type="button" className="seg-x" style={{ padding: 4, color: "var(--dk-f-71717a)" }} aria-label={`Editar «${s.name}»`} onClick={() => setEdit(edit === s.id ? null : s.id)}><Ic d={D.edit} size={14} /></button>
                    <button type="button" className="seg-x" style={{ padding: 4, color: "var(--dk-f-71717a)" }} aria-label="Subir" disabled={i === 0} onClick={() => move(i, -1)}><Ic d={D.up} size={14} /></button>
                    <button type="button" className="seg-x" style={{ padding: 4, color: "var(--dk-f-71717a)" }} aria-label="Bajar" disabled={i === steps.length - 1} onClick={() => move(i, 1)}><Ic d={D.down} size={14} /></button>
                    <button type="button" className="seg-x" style={{ padding: 4, color: "var(--dk-f-dc2626)" }} aria-label={`Quitar «${s.name}»`} onClick={() => setSteps((xs) => xs.filter((x) => x.id !== s.id))}><Ic d={D.trash} size={14} /></button>
                  </span>
                </li>
              );
            })}
          </ol>

          {steps.filter((s) => s.id === edit).map((s) => (
            <div key={s.id} className="seg-view" style={{ border: "1px solid var(--dk-l-e6e6ef)", borderRadius: 16, padding: 14, display: "flex", flexDirection: "column", gap: 12, background: "var(--dk-b-fcfcfe)" }}>
              <div>
                <label htmlFor={`fl-n-${s.id}`} style={{ display: "block", fontSize: 13.5, fontWeight: 600, marginBottom: 6 }}>Nombre del paso</label>
                <input id={`fl-n-${s.id}`} className="seg-field" value={s.name} maxLength={60} onChange={(e) => patch(s.id, { name: e.target.value })} />
              </div>
              <div>
                <span style={{ display: "block", fontSize: 13.5, fontWeight: 600, marginBottom: 6 }}>Cuándo sale</span>
                <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                  <input type="number" min={0} max={1000} aria-label="Cuánto" className="seg-field" style={{ width: 84 }} value={s.wait} onChange={(e) => patch(s.id, { wait: Math.max(0, Math.round(Number(e.target.value) || 0)) })} />
                  <Select value={s.unit} onValueChange={(v) => patch(s.id, { unit: v as FlowUnit })}>
                    <SelectTrigger aria-label="Unidad" className="h-[42px] w-32 rounded-xl"><SelectValue /></SelectTrigger>
                    <SelectContent>{(Object.keys(UNIT_LABEL) as FlowUnit[]).map((u) => <SelectItem key={u} value={u}>{UNIT_LABEL[u][1]}</SelectItem>)}</SelectContent>
                  </Select>
                  <Select value={s.anchor} onValueChange={(v) => patch(s.id, { anchor: v as FlowAnchor })}>
                    <SelectTrigger aria-label="Desde cuándo" className="h-[42px] w-56 rounded-xl"><SelectValue /></SelectTrigger>
                    <SelectContent>{(Object.keys(M.anchors) as FlowAnchor[]).map((a) => <SelectItem key={a} value={a}>{M.anchors[a]}</SelectItem>)}</SelectContent>
                  </Select>
                </div>
              </div>
              <div>
                <label htmlFor={`fl-s-${s.id}`} style={{ display: "block", fontSize: 13.5, fontWeight: 600, marginBottom: 6 }}>Asunto</label>
                <input id={`fl-s-${s.id}`} className="seg-field" value={s.subject} maxLength={200} onChange={(e) => patch(s.id, { subject: e.target.value })} />
              </div>
              <textarea className="seg-ta" aria-label={`${s.name} · texto`} rows={7} value={s.body} onChange={(e) => patch(s.id, { body: e.target.value })} />
              <p style={{ margin: 0, fontSize: 12.5, color: "var(--dk-f-71717a)" }}>Variables: {M.vars.map((v) => <code key={v} style={{ marginRight: 6, background: "var(--dk-b-f1eeff)", color: "var(--dk-f-6a1bfd)", borderRadius: 6, padding: "1px 5px" }}>{`{{${v}}}`}</code>)}</p>
            </div>
          ))}

          <p style={{ margin: 0, fontSize: 13, color: "var(--dk-f-71717a)", lineHeight: 1.5 }}>
            {mode === "noshow"
              ? <>Se para solo en cuanto vuelve a agendar. Cada paso sale una vez, nunca dos correos en menos de 2 horas ni de 21:00 a 8:00. Ejemplo: un no-show marcado el {fmt(plan.created)} que no vuelve a agendar.</>
              : <>Se para solo en cuanto el invitado acepta o rechaza. Los correos salen desde tu cuenta con tu firma, nunca dos en menos de 2 horas (salvo los de 1 hora o menos antes de la reunión), nada de 21:00 a 8:00 ni después de la reunión. Ejemplo: agendada el {fmt(plan.created)} para el {fmt(plan.start)}, sin aceptar todo el rato.</>}
          </p>

          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button type="button" className="seg-add" onClick={add} disabled={steps.length >= FLOW_MAX_STEPS}><Ic d={D.plus} size={14} sw={2.2} />Añadir paso</button>
              {custom && <button type="button" className="seg-add" disabled={busy} onClick={() => void save(null, "Flujo de siempre recuperado")}><Ic d={D.undo} size={14} />Volver al de siempre</button>}
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              {dirty && <button type="button" className="seg-add" onClick={() => setSteps(source)} disabled={busy}>Descartar</button>}
              <button type="button" className="seg-btn" style={{ padding: "9px 14px", fontSize: 14 }} disabled={!dirty || busy} onClick={() => void save(steps, "Flujo guardado")}>
                {busy && <Loader2 className="h-4 w-4 animate-spin" />} Guardar flujo
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
