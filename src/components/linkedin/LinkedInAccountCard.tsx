import { useState } from "react";
import { AlertTriangle, Clock, Loader2, MoreHorizontal, RefreshCw, Settings2, Unplug } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ACCOUNT_STATUS, followsPerDay, type LiAccount } from "@/lib/linkedin";

const DAYS = [[1, "L"], [2, "M"], [3, "X"], [4, "J"], [5, "V"], [6, "S"], [7, "D"]] as const;

function Meter({ label, used, max }: { label: string; used: number; max: number }) {
  const pct = max > 0 ? Math.min(100, Math.round((used / max) * 100)) : 0;
  return (
    <div className="min-w-0">
      <div className="flex items-baseline justify-between gap-2 text-[11px] text-muted-foreground">
        <span className="truncate">{label}</span>
        <span className="tabular-nums"><b className="font-semibold text-foreground">{used}</b>/{max}</span>
      </div>
      <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-muted">
        <div className={`h-full rounded-full transition-all ${pct >= 100 ? "bg-amber-500" : "bg-primary"}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function AccountAvatar({ account, size = 44 }: { account: Pick<LiAccount, "name" | "picture_url">; size?: number }) {
  const initials = (account.name || "?").split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  return account.picture_url
    ? <img src={account.picture_url} alt="" className="flex-shrink-0 rounded-full object-cover ring-2 ring-background" style={{ width: size, height: size }} />
    : <span className="flex flex-shrink-0 items-center justify-center rounded-full bg-primary/10 font-semibold text-primary ring-2 ring-background" style={{ width: size, height: size, fontSize: size / 3 }}>{initials}</span>;
}

export function LinkedInAccountCard({ account, usage, onReconnect, onRemove, onSaved }: {
  account: LiAccount;
  usage: { invite: number; message: number; visit: number; inviteWeek: number; follow?: number; followWeek?: number };
  onReconnect: () => void;
  onRemove: () => void;
  onSaved: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(() => ({ ...account }));
  const [saving, setSaving] = useState(false);
  const st = ACCOUNT_STATUS[account.status] || { label: account.status, tone: "bad" as const };
  const paused = account.paused_until && Date.parse(account.paused_until) > Date.now();

  const save = async () => {
    if (form.send_end_hour <= form.send_start_hour) { toast.error("La hora de fin tiene que ser posterior a la de inicio."); return; }
    if (!form.send_days.length) { toast.error("Elige al menos un día."); return; }
    setSaving(true);
    const { error } = await (supabase as any).from("linkedin_accounts").update({
      daily_invites: form.daily_invites, daily_messages: form.daily_messages, daily_visits: form.daily_visits, daily_follows: form.daily_follows ?? 30, weekly_follows: form.weekly_follows ?? 100, weekly_invites: form.weekly_invites ?? 100,
      send_start_hour: form.send_start_hour, send_end_hour: form.send_end_hour, send_days: form.send_days, updated_at: new Date().toISOString(),
    }).eq("id", account.id);
    setSaving(false);
    if (error) { toast.error(/limits_chk/.test(error.message) ? "Revisa los topes: invitaciones de 1 a 50, mensajes de 1 a 100, visitas y seguir de 0 a 100, seguir por semana de 0 a 500." : error.message); return; }
    toast.success("Ajustes de la cuenta guardados");
    setOpen(false);
    onSaved();
  };
  const num = (k: "daily_invites" | "daily_messages" | "daily_visits" | "daily_follows" | "weekly_follows" | "weekly_invites" | "send_start_hour" | "send_end_hour") =>
    (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: Math.max(0, Math.round(Number(e.target.value) || 0)) }));

  return (
    <div className="rounded-xl border bg-card p-4 shadow-sm">
      <div className="flex items-start gap-3">
        <AccountAvatar account={account} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{account.name || "Cuenta de LinkedIn"}</p>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
            <span className={`inline-flex items-center gap-1 font-medium ${st.tone === "ok" ? "text-emerald-600 dark:text-emerald-400" : st.tone === "warn" ? "text-amber-600 dark:text-amber-400" : "text-destructive"}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${st.tone === "ok" ? "bg-emerald-500" : st.tone === "warn" ? "bg-amber-500" : "bg-destructive"}`} />{st.label}
            </span>
            {account.is_premium === true && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">Premium</span>}
            {account.is_premium === false && <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] font-semibold text-muted-foreground" title="LinkedIn gratuito: solo ~5 invitaciones con nota al mes; el resto salen sin nota">Gratuita</span>}
            {account.username && <span className="truncate text-muted-foreground">linkedin.com/in/{account.username}</span>}
          </div>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Opciones de la cuenta"><MoreHorizontal className="h-4 w-4" /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => { setForm({ ...account }); setOpen(true); }}><Settings2 className="mr-2 h-4 w-4" />Topes y horario</DropdownMenuItem>
            <DropdownMenuItem onClick={onReconnect}><RefreshCw className="mr-2 h-4 w-4" />Reconectar</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={onRemove} className="text-destructive focus:text-destructive"><Unplug className="mr-2 h-4 w-4" />Desconectar</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {account.status !== "ok" && (
        <button type="button" onClick={onReconnect} className="mt-3 flex w-full items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-left text-xs text-destructive hover:bg-destructive/10">
          <AlertTriangle className="h-3.5 w-3.5 flex-shrink-0" /> {account.pause_reason || "La cuenta no está activa."} <b className="ml-auto">Reconectar</b>
        </button>
      )}
      {account.status === "ok" && paused && (
        <p className="mt-3 flex items-start gap-2 rounded-lg border border-amber-300/60 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          <Clock className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" /> {account.pause_reason || "En pausa."}
        </p>
      )}

      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Meter label="Invitaciones hoy" used={usage.invite} max={account.daily_invites} />
        <Meter label="Esta semana" used={usage.inviteWeek} max={account.weekly_invites ?? 100} />
        <Meter label="Mensajes hoy" used={usage.message} max={account.daily_messages} />
        <Meter label="Visitas hoy" used={usage.visit} max={account.daily_visits} />
        <Meter label="Seguidos hoy" used={usage.follow || 0} max={followsPerDay(account)} />
        <Meter label="Seguir, semana" used={usage.followWeek || 0} max={account.weekly_follows ?? 100} />
      </div>
      <p className="mt-3 text-[11px] text-muted-foreground">
        Actúa de {account.send_start_hour}:00 a {account.send_end_hour}:00 · {DAYS.filter(([d]) => account.send_days.includes(d)).map(([, l]) => l).join(" ")} · entre 3 y 9 min al azar entre acciones
      </p>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Topes y horario</DialogTitle>
            <DialogDescription>LinkedIn vigila el volumen. Empieza bajo con cuentas nuevas y sube poco a poco.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label htmlFor="li-inv">Invitaciones/día</Label><Input id="li-inv" type="number" min={1} max={50} value={form.daily_invites} onChange={num("daily_invites")} /></div>
            <div className="space-y-1.5"><Label htmlFor="li-msg">Mensajes/día</Label><Input id="li-msg" type="number" min={1} max={100} value={form.daily_messages} onChange={num("daily_messages")} /></div>
            <div className="space-y-1.5"><Label htmlFor="li-vis">Visitas/día</Label><Input id="li-vis" type="number" min={0} max={100} value={form.daily_visits} onChange={num("daily_visits")} /></div>
            <div className="space-y-1.5"><Label htmlFor="li-fol">Seguir/día</Label><Input id="li-fol" type="number" min={0} max={100} value={form.daily_follows ?? 30} onChange={num("daily_follows")} /></div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label htmlFor="li-week">Invitaciones por semana</Label><Input id="li-week" type="number" min={1} max={200} value={form.weekly_invites ?? 100} onChange={num("weekly_invites")} /></div>
            <div className="space-y-1.5"><Label htmlFor="li-folw">Seguir por semana</Label><Input id="li-folw" type="number" min={0} max={500} value={form.weekly_follows ?? 100} onChange={num("weekly_follows")} /></div>
          </div>
          <div className="-mt-1 space-y-1 rounded-lg bg-muted/50 p-3 text-[11px] leading-relaxed text-muted-foreground">
            <p><b className="text-foreground">Recomendado:</b> 20 invitaciones al día y 100 a la semana con cuenta gratuita (LinkedIn deja ~150 sin nota); con Premium o Sales Navigator, hasta 25-30 al día y 150 a la semana (LinkedIn deja ~200). Mensajes, hasta 40-50 al día. Seguir, 20-30 al día y 100 a la semana (LinkedIn no publica tope; es la acción más suave, pero cuenta como actividad).</p>
            <p>Seguir va con ritmo humano: el tope semanal se reparte entre tus días de envío para agotarse el último día, y los de cada día se reparten por toda tu franja horaria, nunca de golpe.</p>
            <p>Automático: la 1.ª semana como mucho 10 invitaciones al día y la 2.ª 15, una acción cada 3-9 min al azar, solo en tu horario, y las invitaciones sin aceptar se retiran a los 21 días. Si LinkedIn avisa de límite, la cuenta para hasta el día siguiente.</p>
            {account.is_premium === false && <p className="text-amber-700 dark:text-amber-400">Tu cuenta es gratuita: LinkedIn solo deja poner nota en ~5 invitaciones al mes (200 caracteres). Las demás saldrán sin nota.</p>}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label htmlFor="li-from">Desde (hora)</Label><Input id="li-from" type="number" min={0} max={23} value={form.send_start_hour} onChange={num("send_start_hour")} /></div>
            <div className="space-y-1.5"><Label htmlFor="li-to">Hasta (hora)</Label><Input id="li-to" type="number" min={1} max={24} value={form.send_end_hour} onChange={num("send_end_hour")} /></div>
          </div>
          <div className="space-y-1.5">
            <Label>Días</Label>
            <div className="flex gap-1.5">
              {DAYS.map(([d, l]) => {
                const on = form.send_days.includes(d);
                return (
                  <button key={d} type="button" aria-pressed={on}
                    onClick={() => setForm((f) => ({ ...f, send_days: on ? f.send_days.filter((x) => x !== d) : [...f.send_days, d].sort() }))}
                    className={`h-9 w-9 rounded-full border text-sm font-medium transition-colors ${on ? "border-primary bg-primary text-primary-foreground" : "bg-background text-muted-foreground hover:bg-muted"}`}>{l}</button>
                );
              })}
            </div>
            <p className="text-[11px] text-muted-foreground">Hora de {account.timezone.replace("Europe/", "")}.</p>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)}>Cancelar</Button>
            <Button onClick={save} disabled={saving}>{saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}Guardar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
