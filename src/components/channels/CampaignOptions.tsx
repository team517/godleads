import { useEffect, useMemo, useState } from "react";
import { CalendarClock, Clock, Gauge, Loader2, Rocket, Save, Settings2, UserX } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

/* Opciones de una campaña de LinkedIn o WhatsApp (30-11-2026): cuándo empieza, cuántos contactos nuevos
   al día como mucho y (LinkedIn) a los cuántos días se retiran las invitaciones sin aceptar. El horario
   y los topes de envío son de la cuenta/número (se cambian allí). */

const DAYS = [[1, "L"], [2, "M"], [3, "X"], [4, "J"], [5, "V"], [6, "S"], [7, "D"]] as const;
const PRESETS = [5, 10, 15, 20, 30];

// "2026-12-03T09:00" en hora local ↔ ISO
const toLocalInput = (iso: string | null | undefined) => {
  if (!iso) return "";
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
};
const fromLocalInput = (v: string) => (v ? new Date(v).toISOString() : null);
const nextMorning = () => { const d = new Date(); d.setDate(d.getDate() + 1); d.setHours(9, 0, 0, 0); return d.toISOString(); };

export interface CampaignOptionsValue { start_at: string | null; daily_new_leads: number | null; withdraw_after_days?: number }

function Section({ icon: Icon, title, text, children }: { icon: typeof Clock; title: string; text: string; children: React.ReactNode }) {
  return (
    <div className="rounded-2xl border bg-card p-4 shadow-sm sm:p-5">
      <div className="flex items-start gap-3">
        <span className="flex h-10 w-10 flex-shrink-0 items-center justify-center rounded-xl bg-violet-100/70 text-violet-600 dark:bg-violet-500/15 dark:text-violet-300"><Icon className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-foreground">{title}</p>
          <p className="text-sm text-muted-foreground">{text}</p>
          <div className="mt-3">{children}</div>
        </div>
      </div>
    </div>
  );
}

const chip = (on: boolean) => `h-9 rounded-xl border px-3.5 text-sm font-medium transition-colors ${on ? "border-violet-500 bg-violet-600 text-white shadow-sm" : "bg-background text-foreground/80 hover:border-violet-300 dark:hover:border-[#46338F] hover:bg-violet-50 dark:hover:bg-violet-500/10"}`;

export function CampaignOptions({ table, campaign, queued, account, channel, onSaved, onEditAccount }: {
  table: "linkedin_campaigns" | "whatsapp_campaigns";
  campaign: { id: string; status: string; start_at?: string | null; daily_new_leads?: number | null; withdraw_after_days?: number };
  /** Contactos aún sin empezar (para estimar cuánto tarda). */
  queued: number;
  /** Lo que manda la cuenta/número: tope diario de "nuevos", horario y días. */
  account: { name: string; dailyNew: number; dailyNewLabel: string; startHour: number; endHour: number; days: number[] } | null;
  channel: "linkedin" | "whatsapp";
  onSaved: () => void;
  onEditAccount: () => void;
}) {
  const initial = useMemo<CampaignOptionsValue>(() => ({ start_at: campaign.start_at ?? null, daily_new_leads: campaign.daily_new_leads ?? null, withdraw_after_days: campaign.withdraw_after_days }), [campaign.start_at, campaign.daily_new_leads, campaign.withdraw_after_days]);
  const [v, setV] = useState<CampaignOptionsValue>(initial);
  const [saving, setSaving] = useState(false);
  useEffect(() => { setV(initial); }, [initial]);
  const dirty = JSON.stringify(v) !== JSON.stringify(initial);
  const scheduled = !!v.start_at;
  const custom = v.daily_new_leads !== null && !PRESETS.includes(v.daily_new_leads);

  const perDay = Math.max(1, Math.min(v.daily_new_leads ?? Infinity, account?.dailyNew ?? 20));
  const days = queued ? Math.ceil(queued / perDay) : 0;
  const startPast = v.start_at && Date.parse(v.start_at) <= Date.now();

  const save = async () => {
    if (v.start_at && Number.isNaN(Date.parse(v.start_at))) { toast.error("La fecha de inicio no es válida."); return; }
    if (channel === "linkedin" && v.withdraw_after_days !== undefined && (v.withdraw_after_days < 7 || v.withdraw_after_days > 60)) { toast.error("Las invitaciones se retiran entre 7 y 60 días."); return; }
    setSaving(true);
    const patch: Record<string, unknown> = { start_at: v.start_at, daily_new_leads: v.daily_new_leads, updated_at: new Date().toISOString() };
    if (channel === "linkedin" && v.withdraw_after_days !== undefined) patch.withdraw_after_days = v.withdraw_after_days;
    const { error } = await (supabase as any).from(table).update(patch).eq("id", campaign.id);
    setSaving(false);
    if (error) { toast.error(error.message); return; }
    toast.success("Opciones de la campaña guardadas");
    onSaved();
  };

  return (
    <div className="max-w-3xl space-y-4">
      <Section icon={CalendarClock} title="Cuándo empieza" text="La campaña empieza a escribir en cuanto la lanzas, o en la fecha y hora que elijas.">
        <div className="flex flex-wrap gap-2">
          <button type="button" className={chip(!scheduled)} onClick={() => setV((x) => ({ ...x, start_at: null }))}><Rocket className="mr-1.5 inline h-4 w-4" />Al lanzarla</button>
          <button type="button" className={chip(scheduled)} onClick={() => setV((x) => ({ ...x, start_at: x.start_at || nextMorning() }))}><CalendarClock className="mr-1.5 inline h-4 w-4" />Programar</button>
        </div>
        {scheduled && (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Input type="datetime-local" value={toLocalInput(v.start_at)} onChange={(e) => setV((x) => ({ ...x, start_at: fromLocalInput(e.target.value) }))} className="h-10 w-auto rounded-xl" />
            <span className={`text-xs ${startPast ? "text-amber-700 dark:text-amber-400" : "text-muted-foreground"}`}>
              {startPast ? "Esa fecha ya ha pasado: empezará en cuanto la lances." : campaign.status === "active" ? "Ya está lanzada: empezará a escribir en esa fecha." : "Lánzala cuando quieras: no escribirá a nadie antes de esa fecha."}
            </span>
          </div>
        )}
      </Section>

      <Section icon={Gauge} title="Contactos nuevos al día" text="Cuántas personas nuevas empieza esta campaña cada día. A quien ya empezó se le siguen enviando sus pasos.">
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className={chip(v.daily_new_leads === null)} onClick={() => setV((x) => ({ ...x, daily_new_leads: null }))}>Lo que deje la cuenta</button>
          {PRESETS.map((p) => <button key={p} type="button" className={chip(v.daily_new_leads === p)} onClick={() => setV((x) => ({ ...x, daily_new_leads: p }))}>{p}</button>)}
          <div className="flex items-center gap-1.5">
            <Input type="number" min={1} max={200} value={custom ? v.daily_new_leads ?? "" : ""} placeholder="Otro"
              onChange={(e) => { const n = Math.round(Number(e.target.value)); setV((x) => ({ ...x, daily_new_leads: n >= 1 ? Math.min(200, n) : null })); }}
              className={`h-9 w-20 rounded-xl text-center ${custom ? "border-violet-500 ring-1 ring-violet-500" : ""}`} aria-label="Otro número al día" />
            <span className="text-sm text-muted-foreground">al día</span>
          </div>
        </div>
        <p className="mt-3 rounded-xl bg-muted/50 px-3 py-2 text-xs leading-relaxed text-muted-foreground">
          {account
            ? <>Además, {account.name} no pasa de <b className="text-foreground">{account.dailyNew}</b> {account.dailyNewLabel} al día (con rampa las dos primeras semanas): manda el más bajo de los dos.{days > 0 && <> Con <b className="text-foreground">{queued.toLocaleString("es-ES")}</b> contactos por empezar, tardará unos <b className="text-foreground">{days}</b> día{days === 1 ? "" : "s"} de envío en llegar a todos.</>}</>
            : "Elige la cuenta de la campaña para ver su tope diario."}
        </p>
      </Section>

      {channel === "linkedin" && (
        <Section icon={UserX} title="Invitaciones sin aceptar" text="Si no acepta en estos días, se retira la invitación (LinkedIn penaliza tener muchas pendientes). Si la secuencia tiene correo o WhatsApp, sigue por ahí.">
          <div className="flex items-center gap-2">
            <span className="text-sm text-muted-foreground">Retirar a los</span>
            <Input type="number" min={7} max={60} value={v.withdraw_after_days ?? 21} onChange={(e) => setV((x) => ({ ...x, withdraw_after_days: Math.round(Number(e.target.value) || 0) }))} className="h-9 w-20 rounded-xl text-center" />
            <span className="text-sm text-muted-foreground">días</span>
          </div>
        </Section>
      )}

      <Section icon={Clock} title="Horario y ritmo" text={channel === "whatsapp" ? "De uno en uno, con 4 a 12 minutos al azar entre mensajes. Se ajusta en el número de WhatsApp." : "Una acción cada 3 a 9 minutos al azar. Se ajusta en la cuenta de LinkedIn."}>
        {account ? (
          <div className="flex flex-wrap items-center gap-3">
            <span className="rounded-xl bg-muted/60 px-3 py-2 text-sm">De <b>{account.startHour}:00</b> a <b>{account.endHour}:00</b> · {DAYS.filter(([d]) => account.days.includes(d)).map(([, l]) => l).join(" ")}</span>
            <Button variant="outline" size="sm" className="h-9 gap-1.5 rounded-xl" onClick={onEditAccount}><Settings2 className="h-4 w-4" /> Cambiar en {channel === "whatsapp" ? "Números" : "Cuentas"}</Button>
          </div>
        ) : <p className="text-sm text-muted-foreground">Elige la cuenta de la campaña.</p>}
      </Section>

      <div className={`sticky bottom-3 z-10 flex items-center justify-end gap-2 rounded-xl border bg-card/95 p-3 shadow-lg backdrop-blur transition-opacity ${dirty ? "opacity-100" : "pointer-events-none opacity-0"}`}>
        <span className="mr-auto text-xs text-muted-foreground">Tienes cambios sin guardar.</span>
        <Button variant="ghost" size="sm" onClick={() => setV(initial)}>Descartar</Button>
        <Button size="sm" className="gap-1.5" onClick={() => void save()} disabled={saving}>{saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Save className="h-3.5 w-3.5" />} Guardar opciones</Button>
      </div>
    </div>
  );
}
