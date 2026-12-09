import { useEffect, useMemo, useState } from "react";
import { ArrowDown, ArrowUp, ChevronDown, Clock, Loader2, Plus, RotateCcw, Trash2, Workflow } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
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

  return (
    <Card>
      <CardHeader className="space-y-0 p-0">
        <button type="button" onClick={() => setOpen((v) => !v)} className="flex w-full items-center gap-3 px-5 py-4 text-left">
          <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl bg-amber-500/10 text-amber-600"><Workflow className="h-4.5 w-4.5" /></span>
          <span className="min-w-0 flex-1">
            <CardTitle className="text-sm">{M.title}</CardTitle>
            <span className="block text-xs text-muted-foreground">{active} correo{active === 1 ? "" : "s"} como máximo · {M.stop}{custom ? " · personalizado" : ""}</span>
          </span>
          <ChevronDown className={cn("h-4 w-4 flex-shrink-0 transition-transform", open && "rotate-180")} />
        </button>
      </CardHeader>
      {open && (
        <CardContent className="space-y-4 border-t border-border pt-4">
          <p className="text-xs leading-relaxed text-muted-foreground">
            {mode === "noshow"
              ? <>Cuando marcas una reunión como <b>no-show</b>, le escribimos con el enlace para volver a agendar (el del calendario de donde vino la reunión). Cada paso sale una vez, nunca dos correos en menos de 2 horas ni de 21:00 a 8:00. </>
              : <>Como una campaña con follow-ups: cada paso sale a su hora y una sola vez. Si dos pasos tocan casi a la vez, sale solo el último. Nunca dos correos en menos de 2 horas
            (salvo los de 1 hora o menos antes de la reunión), nada de 21:00 a 8:00 y nada después de la reunión. </>}
            Variables: {M.vars.map((v) => <code key={v} className="mr-1">{`{{${v}}}`}</code>)}
          </p>

          <ol className="relative space-y-3">
            {steps.map((s, i) => {
              const off = s.enabled === false;
              const at = plan.at[i];
              return (
                <li key={s.id} className="relative pl-9">
                  {i < steps.length - 1 && <span className="absolute left-[13px] top-8 h-[calc(100%-12px)] w-px bg-border" aria-hidden />}
                  <span className={cn("absolute left-0 top-2 flex h-7 w-7 items-center justify-center rounded-full text-xs font-semibold", off ? "bg-muted text-muted-foreground" : "bg-primary text-primary-foreground")}>{i + 1}</span>
                  <div className={cn("rounded-xl border border-border", off && "opacity-60")}>
                    <div className="flex flex-wrap items-center gap-2 px-3 py-2">
                      <button type="button" className="min-w-0 flex-1 text-left" onClick={() => setEdit(edit === s.id ? null : s.id)}>
                        <p className="truncate text-sm font-medium">{s.name}</p>
                        <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                          <span className="inline-flex items-center gap-1"><Clock className="h-3 w-3" /> {whenText(s, M.anchors)}</span>
                          <span className="truncate">· {s.subject}</span>
                        </p>
                      </button>
                      <Switch aria-label={`Activar «${s.name}»`} checked={!off} onCheckedChange={(v) => patch(s.id, { enabled: v })} />
                      <Button size="icon" variant="ghost" className="h-7 w-7" aria-label="Subir" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp className="h-3.5 w-3.5" /></Button>
                      <Button size="icon" variant="ghost" className="h-7 w-7" aria-label="Bajar" disabled={i === steps.length - 1} onClick={() => move(i, 1)}><ArrowDown className="h-3.5 w-3.5" /></Button>
                      <Button size="icon" variant="ghost" className="h-7 w-7 text-muted-foreground hover:text-red-600" aria-label={`Quitar «${s.name}»`} onClick={() => setSteps((xs) => xs.filter((x) => x.id !== s.id))}><Trash2 className="h-3.5 w-3.5" /></Button>
                    </div>
                    {edit === s.id && (
                      <div className="space-y-3 border-t border-border px-3 py-3">
                        <div className="space-y-1.5">
                          <Label htmlFor={`fl-n-${s.id}`}>Nombre del paso</Label>
                          <Input id={`fl-n-${s.id}`} value={s.name} maxLength={60} onChange={(e) => patch(s.id, { name: e.target.value })} />
                        </div>
                        <div className="space-y-1.5">
                          <Label>Cuándo sale</Label>
                          <div className="flex flex-wrap items-center gap-2">
                            <Input type="number" min={0} max={1000} aria-label="Cuánto" className="w-20" value={s.wait} onChange={(e) => patch(s.id, { wait: Math.max(0, Math.round(Number(e.target.value) || 0)) })} />
                            <Select value={s.unit} onValueChange={(v) => patch(s.id, { unit: v as FlowUnit })}>
                              <SelectTrigger aria-label="Unidad" className="w-32"><SelectValue /></SelectTrigger>
                              <SelectContent>{(Object.keys(UNIT_LABEL) as FlowUnit[]).map((u) => <SelectItem key={u} value={u}>{UNIT_LABEL[u][1]}</SelectItem>)}</SelectContent>
                            </Select>
                            <Select value={s.anchor} onValueChange={(v) => patch(s.id, { anchor: v as FlowAnchor })}>
                              <SelectTrigger aria-label="Desde cuándo" className="w-56"><SelectValue /></SelectTrigger>
                              <SelectContent>{(Object.keys(M.anchors) as FlowAnchor[]).map((a) => <SelectItem key={a} value={a}>{M.anchors[a]}</SelectItem>)}</SelectContent>
                            </Select>
                          </div>
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor={`fl-s-${s.id}`}>Asunto</Label>
                          <Input id={`fl-s-${s.id}`} value={s.subject} maxLength={200} onChange={(e) => patch(s.id, { subject: e.target.value })} />
                        </div>
                        <Textarea aria-label={`${s.name} · texto`} rows={7} value={s.body} onChange={(e) => patch(s.id, { body: e.target.value })} />
                      </div>
                    )}
                  </div>
                  <p className="mt-1 pl-1 text-[11px] text-muted-foreground">
                    {off ? "Desactivado" : at ? <>Ejemplo: {fmt(at)}</> : "En el ejemplo no saldría (ya habría pasado o caería después de la reunión)"}
                  </p>
                </li>
              );
            })}
          </ol>

          <p className="rounded-lg bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
            {mode === "noshow"
              ? <>El ejemplo es un no-show marcado el {fmt(plan.created)} y una persona que no vuelve a agendar. Si agenda, el flujo se para.</>
              : <>El ejemplo es una reunión agendada el {fmt(plan.created)} para el {fmt(plan.start)}, con la persona sin aceptar todo el rato. Si acepta, el flujo se para y le llegan las gracias y los recordatorios.</>}
          </p>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-2">
              <Button variant="outline" size="sm" className="gap-1.5" onClick={add} disabled={steps.length >= FLOW_MAX_STEPS}><Plus className="h-3.5 w-3.5" /> Añadir paso</Button>
              {custom && (
                <Button variant="ghost" size="sm" className="gap-1.5" disabled={busy} onClick={() => void save(null, "Flujo de siempre recuperado")}><RotateCcw className="h-3.5 w-3.5" /> Volver al de siempre</Button>
              )}
            </div>
            <div className="flex gap-2">
              {dirty && <Button variant="ghost" size="sm" onClick={() => setSteps(source)} disabled={busy}>Descartar</Button>}
              <Button size="sm" className="gap-1.5" disabled={!dirty || busy} onClick={() => void save(steps, "Flujo guardado")}>
                {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Guardar flujo
              </Button>
            </div>
          </div>
        </CardContent>
      )}
    </Card>
  );
}
