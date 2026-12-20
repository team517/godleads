import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ACCOUNT_STATUS, followsPerDay, type LiAccount } from "@/lib/linkedin";
import { Chip, Ico, IC, LiImg } from "./design";

const DAYS = [[1, "L"], [2, "M"], [3, "X"], [4, "J"], [5, "V"], [6, "S"], [7, "D"]] as const;

export function AccountAvatar({ account, size = 44, badge = false }: { account: Pick<LiAccount, "name" | "picture_url">; size?: number; badge?: boolean }) {
  const initials = (account.name || "?").split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  const img = account.picture_url
    ? <img src={account.picture_url} alt="" style={{ width: size, height: size, borderRadius: "50%", objectFit: "cover", display: "block", flex: "none" }} />
    : <span aria-hidden style={{ width: size, height: size, borderRadius: "50%", background: "var(--dk-b-eef0ff)", color: "var(--dk-f-1d33fd)", fontWeight: 700, fontSize: Math.round(size / 2.8), display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}>{initials}</span>;
  if (!badge) return img;
  return (
    <span style={{ position: "relative", flex: "none" }}>
      {img}
      <LiImg size={18} radius={4} style={{ position: "absolute", right: -3, bottom: -3, border: "2px solid var(--dk-l-ffffff)", boxSizing: "content-box", width: 14, height: 14 }} />
    </span>
  );
}

/** Estado de la cuenta como chip del diseño («● Óptima»). */
export function accountHealth(a: LiAccount): { label: string; tone: "green" | "amber" | "red" } {
  if (a.status !== "ok") return { label: ACCOUNT_STATUS[a.status]?.tone === "warn" ? "● Conectando" : "● Reconectar", tone: ACCOUNT_STATUS[a.status]?.tone === "warn" ? "amber" : "red" };
  if (a.paused_until && Date.parse(a.paused_until) > Date.now()) return { label: "● En pausa", tone: "amber" };
  return { label: "● Óptima", tone: "green" };
}

function Meter({ label, used, max }: { label: string; used: number; max: number }) {
  const pct = max > 0 ? Math.min(100, Math.round((used / max) * 100)) : 0;
  return (
    <div style={{ minWidth: 0 }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8, fontSize: 12.5, color: "var(--dk-f-71717a)" }}>
        <span style={{ whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{label}</span>
        <span><b style={{ color: "var(--dk-f-18181b)" }}>{used}</b>/{max}</span>
      </div>
      <div style={{ marginTop: 6, height: 7, borderRadius: 99, background: "var(--dk-b-eeeef5)", overflow: "hidden" }}>
        <div style={{ height: "100%", width: `${pct}%`, borderRadius: 99, background: pct >= 100 ? "var(--dk-b-f59e0b)" : "linear-gradient(90deg, var(--dk-b-0a66c2), var(--dk-b-1d33fd))", transition: "width .3s" }} />
      </div>
    </div>
  );
}

const field = { width: "100%", boxSizing: "border-box", border: "1px solid #E4E4EF", borderRadius: 11, padding: "9px 12px", font: "inherit", fontSize: 14.5 } as const;

/** Topes y horario de una cuenta (lo de «Horario y límites», con todos los topes). */
export function AccountLimitsDialog({ account, open, onOpenChange, onSaved }: { account: LiAccount; open: boolean; onOpenChange: (o: boolean) => void; onSaved: () => void }) {
  const [form, setForm] = useState(() => ({ ...account }));
  const [saving, setSaving] = useState(false);
  useEffect(() => { if (open) setForm({ ...account }); }, [open, account]);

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
    onOpenChange(false);
    onSaved();
  };
  const num = (k: "daily_invites" | "daily_messages" | "daily_visits" | "daily_follows" | "weekly_follows" | "weekly_invites" | "send_start_hour" | "send_end_hour") =>
    (e: React.ChangeEvent<HTMLInputElement>) => setForm((f) => ({ ...f, [k]: Math.max(0, Math.round(Number(e.target.value) || 0)) }));
  const F = ({ id, label, k, min, max, fallback }: { id: string; label: string; k: Parameters<typeof num>[0]; min: number; max: number; fallback?: number }) => (
    <label htmlFor={id} style={{ display: "block" }}>
      <span style={{ display: "block", fontSize: 13, fontWeight: 600, color: "var(--dk-f-52525b)", marginBottom: 6 }}>{label}</span>
      <input id={id} type="number" min={min} max={max} value={(form[k] as number | undefined) ?? fallback ?? 0} onChange={num(k)} style={field} />
    </label>
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="lkd-page max-h-[calc(100dvh-2rem)] max-w-md overflow-y-auto rounded-[22px] border-[#E6E6EF] dark:border-[#323C52] p-6">
        <DialogTitle style={{ fontSize: 20, fontWeight: 700, letterSpacing: "-.02em" }}>Topes y horario</DialogTitle>
        <DialogDescription style={{ fontSize: 14, color: "var(--dk-f-71717a)" }}>LinkedIn vigila el volumen. Empieza bajo con cuentas nuevas y sube poco a poco.</DialogDescription>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          {F({ id: "li-inv", label: "Invitaciones/día", k: "daily_invites", min: 1, max: 50 })}
          {F({ id: "li-msg", label: "Mensajes/día", k: "daily_messages", min: 1, max: 100 })}
          {F({ id: "li-vis", label: "Visitas/día", k: "daily_visits", min: 0, max: 100 })}
          {F({ id: "li-fol", label: "Seguir/día", k: "daily_follows", min: 0, max: 100, fallback: 30 })}
          {F({ id: "li-week", label: "Invitaciones por semana", k: "weekly_invites", min: 1, max: 200, fallback: 100 })}
          {F({ id: "li-folw", label: "Seguir por semana", k: "weekly_follows", min: 0, max: 500, fallback: 100 })}
        </div>
        <div style={{ background: "var(--dk-b-f7f7fb)", borderRadius: 14, padding: 12, fontSize: 12.5, lineHeight: 1.55, color: "var(--dk-f-52525b)", display: "flex", flexDirection: "column", gap: 6 }}>
          <p style={{ margin: 0 }}><b style={{ color: "var(--dk-f-18181b)" }}>Recomendado:</b> 20 invitaciones al día y 100 a la semana con cuenta gratuita (LinkedIn deja ~150 sin nota); con Premium o Sales Navigator, hasta 25-30 al día y 150 a la semana (LinkedIn deja ~200). Mensajes, hasta 40-50 al día. Seguir, 20-30 al día y 100 a la semana (LinkedIn no publica tope; es la acción más suave, pero cuenta como actividad).</p>
          <p style={{ margin: 0 }}>Seguir va con ritmo humano: el tope semanal se reparte entre tus días de envío para agotarse el último día, y los de cada día se reparten por toda tu franja horaria, nunca de golpe.</p>
          <p style={{ margin: 0 }}>Automático: la 1.ª semana como mucho 10 invitaciones al día y la 2.ª 15, una acción cada 3-9 min al azar, solo en tu horario, y las invitaciones sin aceptar se retiran a los 21 días. Si LinkedIn avisa de límite, la cuenta para hasta el día siguiente.</p>
          {account.is_premium === false && <p style={{ margin: 0, color: "var(--dk-f-b45309)" }}>Tu cuenta es gratuita: LinkedIn solo deja poner nota en ~5 invitaciones al mes (200 caracteres). Las demás saldrán sin nota.</p>}
        </div>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
          {F({ id: "li-from", label: "Desde (hora)", k: "send_start_hour", min: 0, max: 23 })}
          {F({ id: "li-to", label: "Hasta (hora)", k: "send_end_hour", min: 1, max: 24 })}
        </div>
        <div>
          <span style={{ display: "block", fontSize: 13, fontWeight: 600, color: "var(--dk-f-52525b)", marginBottom: 8 }}>Días</span>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {DAYS.map(([d, l]) => {
              const on = form.send_days.includes(d);
              return (
                <button key={d} type="button" aria-pressed={on} className={`lkd-day${on ? " on" : ""}`}
                  onClick={() => setForm((f) => ({ ...f, send_days: on ? f.send_days.filter((x) => x !== d) : [...f.send_days, d].sort() }))}>{l}</button>
              );
            })}
          </div>
          <p style={{ margin: "8px 0 0", fontSize: 12.5, color: "var(--dk-f-71717a)" }}>Hora de {account.timezone.replace("Europe/", "")}.</p>
        </div>
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 10 }}>
          <button type="button" className="lkd-ghost" onClick={() => onOpenChange(false)}>Cancelar</button>
          <button type="button" className="lkd-btn" onClick={() => void save()} disabled={saving}>{saving && <Loader2 className="h-4 w-4 animate-spin" />}Guardar</button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function LinkedInAccountCard({ account, usage, campaigns = 0, onReconnect, onRemove, onSaved }: {
  account: LiAccount;
  usage: { invite: number; message: number; visit: number; inviteWeek: number; follow?: number; followWeek?: number };
  campaigns?: number;
  onReconnect: () => void;
  onRemove: () => void;
  onSaved: () => void;
}) {
  const [open, setOpen] = useState(false);
  const h = accountHealth(account);
  const paused = account.paused_until && Date.parse(account.paused_until) > Date.now();

  return (
    <div style={{ background: "var(--dk-b-ffffff)", border: "1px solid var(--dk-l-e6e6ef)", borderRadius: 22, padding: "18px 20px", display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
        <AccountAvatar account={account} size={42} badge />
        <span style={{ flex: 1, minWidth: 0 }}>
          <b style={{ display: "block", fontSize: 15, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{account.name || "Cuenta de LinkedIn"}</b>
          <span style={{ fontSize: 13, color: "var(--dk-f-71717a)" }}>
            {account.is_premium === true ? "Premium" : account.is_premium === false ? "Cuenta gratuita" : "LinkedIn"} · {campaigns} {campaigns === 1 ? "campaña" : "campañas"}
          </span>
        </span>
        <Chip tone={h.tone}>{h.label}</Chip>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button type="button" className="lkd-wf-tb" aria-label="Opciones de la cuenta" style={{ color: "var(--dk-f-a1a1aa)" }}><Ico d={IC.dots} size={20} sw={3} /></button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onClick={() => setOpen(true)}>Topes y horario</DropdownMenuItem>
            <DropdownMenuItem onClick={onReconnect}>Reconectar</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={onRemove} className="text-destructive focus:text-destructive">Desconectar</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      {account.status !== "ok" && (
        <button type="button" onClick={onReconnect} style={{ display: "flex", alignItems: "center", gap: 8, width: "100%", border: 0, background: "var(--dk-b-fdecec)", color: "var(--dk-f-b42318)", borderRadius: 12, padding: "10px 12px", fontSize: 13.5, textAlign: "left" }}>
          <Ico d={IC.alert} size={15} /> <span style={{ flex: 1 }}>{account.pause_reason || "La cuenta no está activa."}</span> <b>Reconectar</b>
        </button>
      )}
      {account.status === "ok" && paused && (
        <div style={{ display: "flex", gap: 8, background: "var(--dk-b-fff4e5)", color: "var(--dk-f-92400e)", borderRadius: 12, padding: "10px 12px", fontSize: 13.5 }}>
          <Ico d={IC.clock} size={15} style={{ flex: "none", marginTop: 2 }} /> {account.pause_reason || "En pausa."}
        </div>
      )}

      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(150px, 1fr))", gap: 14 }}>
        <Meter label="Invitaciones hoy" used={usage.invite} max={account.daily_invites} />
        <Meter label="Esta semana" used={usage.inviteWeek} max={account.weekly_invites ?? 100} />
        <Meter label="Mensajes hoy" used={usage.message} max={account.daily_messages} />
        <Meter label="Visitas hoy" used={usage.visit} max={account.daily_visits} />
        <Meter label="Seguidos hoy" used={usage.follow || 0} max={followsPerDay(account)} />
        <Meter label="Seguir, semana" used={usage.followWeek || 0} max={account.weekly_follows ?? 100} />
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "var(--dk-f-71717a)", flexWrap: "wrap" }}>
        <Ico d={IC.clock} size={15} />
        <span style={{ flex: 1 }}>De {account.send_start_hour}:00 a {account.send_end_hour}:00 · {DAYS.filter(([d]) => account.send_days.includes(d)).map(([, l]) => l).join(" ")} · entre 3 y 9 min al azar entre acciones</span>
        <button type="button" className="lkd-add" style={{ padding: "6px 10px", fontSize: 13 }} onClick={() => setOpen(true)}>Topes y horario</button>
      </div>

      <AccountLimitsDialog account={account} open={open} onOpenChange={setOpen} onSaved={onSaved} />
    </div>
  );
}
