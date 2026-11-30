import { useState } from "react";
import { AlertTriangle, Clock, Hourglass, Loader2, MoreHorizontal, RefreshCw, Settings2, Unplug } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ACCOUNT_STATUS } from "@/lib/linkedin";
import { formatPhone, type WaAccount } from "@/lib/whatsapp";
import { WhatsAppLogo } from "./WhatsAppLogo";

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
        <div className={`h-full rounded-full transition-all ${pct >= 100 ? "bg-amber-500" : "bg-[#25D366]"}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export function WaAvatar({ account, size = 44 }: { account: Pick<WaAccount, "name" | "picture_url">; size?: number }) {
  const initials = (account.name || "W").split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  return (
    <span className="relative flex-shrink-0" style={{ width: size, height: size }}>
      {account.picture_url
        ? <img src={account.picture_url} alt="" className="h-full w-full rounded-full object-cover ring-2 ring-background" />
        : <span className="flex h-full w-full items-center justify-center rounded-full bg-[#25D366]/15 font-semibold text-[#128C4A] ring-2 ring-background dark:text-green-300" style={{ fontSize: size / 3 }}>{initials}</span>}
      <span className="absolute -bottom-0.5 -right-0.5 overflow-hidden rounded-[5px] ring-2 ring-card"><WhatsAppLogo size={Math.max(14, Math.round(size * 0.38))} /></span>
    </span>
  );
}

/** Tope real de hoy en conversaciones nuevas (rampa: 10/día la 1.ª semana, 15 la 2.ª). */
export const rampCap = (account: WaAccount, firstNewChatAt: string | null) => {
  const days = firstNewChatAt ? Math.floor((Date.now() - Date.parse(firstNewChatAt)) / 86_400_000) : 0;
  return Math.min(account.daily_new_chats, days < 7 ? 10 : days < 14 ? 15 : account.daily_new_chats);
};

export function WhatsAppAccountCard({ account, usage, firstNewChatAt, onReconnect, onRemove, onSaved }: {
  account: WaAccount;
  usage: { newChats: number; messages: number };
  firstNewChatAt: string | null;
  onReconnect: () => void;
  onRemove: () => void;
  onSaved: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(() => ({ ...account }));
  const [saving, setSaving] = useState(false);
  const st = ACCOUNT_STATUS[account.status] || { label: account.status, tone: "bad" as const };
  const paused = account.paused_until && Date.parse(account.paused_until) > Date.now();
  const cap = rampCap(account, firstNewChatAt);
  // Unipile: tras conectar o reconectar, 24 h sin escribir a nadie.
  const warmUntil = account.connected_at ? Date.parse(account.connected_at) + 24 * 3_600_000 : 0;
  const warming = warmUntil > Date.now();

  const save = async () => {
    if (form.send_end_hour <= form.send_start_hour) { toast.error("La hora de fin tiene que ser posterior a la de inicio."); return; }
    if (!form.send_days.length) { toast.error("Elige al menos un día."); return; }
    setSaving(true);
    const { error } = await (supabase as any).from("whatsapp_accounts").update({
      daily_new_chats: form.daily_new_chats, daily_messages: form.daily_messages,
      send_start_hour: form.send_start_hour, send_end_hour: form.send_end_hour, send_days: form.send_days, updated_at: new Date().toISOString(),
    }).eq("id", account.id);
    setSaving(false);
    if (error) { toast.error(/limits_chk/.test(error.message) ? "Revisa los topes: conversaciones nuevas de 1 a 40 y mensajes de 1 a 200." : error.message); return; }
    toast.success("Ajustes del WhatsApp guardados");
    setOpen(false);
    onSaved();
  };
  const num = (k: "daily_new_chats" | "daily_messages" | "send_start_hour" | "send_end_hour") =>
    (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: Math.max(0, Math.round(Number(e.target.value) || 0)) }));

  return (
    <div className="rounded-xl border bg-card p-4 shadow-sm">
      <div className="flex items-start gap-3">
        <WaAvatar account={account} />
        <div className="min-w-0 flex-1">
          <p className="truncate font-medium">{account.name || "WhatsApp"}</p>
          <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
            <span className={`inline-flex items-center gap-1 font-medium ${st.tone === "ok" ? "text-emerald-600 dark:text-emerald-400" : st.tone === "warn" ? "text-amber-600 dark:text-amber-400" : "text-destructive"}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${st.tone === "ok" ? "bg-emerald-500" : st.tone === "warn" ? "bg-amber-500" : "bg-destructive"}`} />{st.label}
            </span>
            {account.phone && <span className="truncate text-muted-foreground">{formatPhone(account.phone)}</span>}
          </div>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="icon" className="h-8 w-8" aria-label="Opciones del WhatsApp"><MoreHorizontal className="h-4 w-4" /></Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => { setForm({ ...account }); setOpen(true); }}><Settings2 className="mr-2 h-4 w-4" />Topes y horario</DropdownMenuItem>
            <DropdownMenuItem onClick={onReconnect}><RefreshCw className="mr-2 h-4 w-4" />Volver a escanear el QR</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={onRemove} className="text-destructive focus:text-destructive"><Unplug className="mr-2 h-4 w-4" />Desconectar</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {account.status !== "ok" && (
        <button type="button" onClick={onReconnect} className="mt-3 flex w-full items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-left text-xs text-destructive hover:bg-destructive/10">
          <AlertTriangle className="h-3.5 w-3.5 flex-shrink-0" /> {account.pause_reason || "El WhatsApp no está activo."} <b className="ml-auto">Escanear QR</b>
        </button>
      )}
      {account.status === "ok" && warming && (
        <p className="mt-3 flex items-start gap-2 rounded-lg border border-sky-300/60 bg-sky-50 px-3 py-2 text-xs text-sky-900 dark:border-sky-500/30 dark:bg-sky-500/10 dark:text-sky-200">
          <Hourglass className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" />
          <span>Recién conectado: WhatsApp vigila los números que nada más conectarse escriben a gente nueva. Empieza a escribir el <b>{new Date(warmUntil).toLocaleString("es-ES", { weekday: "long", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}</b>. Mientras, usa el móvil con normalidad.</span>
        </p>
      )}
      {account.status === "ok" && paused && (
        <p className="mt-3 flex items-start gap-2 rounded-lg border border-amber-300/60 bg-amber-50 px-3 py-2 text-xs text-amber-900 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          <Clock className="mt-0.5 h-3.5 w-3.5 flex-shrink-0" /> {account.pause_reason || "En pausa."}
        </p>
      )}

      <div className="mt-4 grid grid-cols-2 gap-3">
        <Meter label="Conversaciones nuevas hoy" used={usage.newChats} max={cap} />
        <Meter label="Mensajes hoy" used={usage.messages} max={account.daily_messages} />
      </div>
      <p className="mt-3 text-[11px] text-muted-foreground">
        Envía de {account.send_start_hour}:00 a {account.send_end_hour}:00 · {DAYS.filter(([d]) => account.send_days.includes(d)).map(([, l]) => l).join(" ")} · de uno en uno, entre 4 y 12 min al azar
        {cap < account.daily_new_chats ? ` · rampa: hoy como mucho ${cap} nuevas` : ""}
      </p>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>Topes y horario</DialogTitle>
            <DialogDescription>WhatsApp cierra números que escriben a muchos desconocidos. Empieza bajo y sube poco a poco.</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label htmlFor="wa-new">Conversaciones nuevas/día</Label><Input id="wa-new" type="number" min={1} max={40} value={form.daily_new_chats} onChange={num("daily_new_chats")} /></div>
            <div className="space-y-1.5"><Label htmlFor="wa-msg">Mensajes/día (total)</Label><Input id="wa-msg" type="number" min={1} max={200} value={form.daily_messages} onChange={num("daily_messages")} /></div>
          </div>
          <div className="-mt-1 space-y-1 rounded-lg bg-muted/50 p-3 text-[11px] leading-relaxed text-muted-foreground">
            <p><b className="text-foreground">Recomendado:</b> 20 conversaciones nuevas al día (hasta 30-40 con un número con mucho uso y buenas respuestas) y 60 mensajes en total.</p>
            <p>Automático: 24 h sin escribir tras conectar, 10 nuevas/día la 1.ª semana y 15 la 2.ª, de uno en uno con 4-12 min al azar. Si en una semana casi nadie responde (menos del 5 %), ese día baja a 5 nuevas. Si WhatsApp limita el número, se pausa 48 h.</p>
            <p>Lo que más protege: un número con historial (no uno recién creado) y mensajes que inviten a responder. Los seguimientos a quien ya tiene conversación contigo cuentan en "mensajes", no en "nuevas".</p>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5"><Label htmlFor="wa-from">Desde (hora)</Label><Input id="wa-from" type="number" min={0} max={23} value={form.send_start_hour} onChange={num("send_start_hour")} /></div>
            <div className="space-y-1.5"><Label htmlFor="wa-to">Hasta (hora)</Label><Input id="wa-to" type="number" min={1} max={24} value={form.send_end_hour} onChange={num("send_end_hour")} /></div>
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
