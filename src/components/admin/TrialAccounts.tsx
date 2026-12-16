import { useState } from "react";
import { Eye, EyeOff, Gift, Loader2, RefreshCw, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

/* Cuentas de prueba GRATIS desde el panel admin (04-12-2026): correo + contraseña + plan + días.
   La cuenta queda confirmada (entra al momento) y con el plan regalado, sin Stripe: nunca se cobra.
   Al acabar los días vuelve sola al plan gratuito. */

export const PLANES_PRUEBA = [
  { id: "starter", label: "Starter" },
  { id: "growth", label: "Growth" },
  { id: "scale", label: "Business (Scale)" },
] as const;
const DURACIONES = [7, 14, 30, 60, 90, 180, 365];

export async function adminCall<T = any>(body: Record<string, unknown>): Promise<T> {
  const { data: { session } } = await supabase.auth.getSession();
  const resp = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/admin-users`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${session?.access_token}` },
    body: JSON.stringify(body),
  });
  const result = await resp.json().catch(() => ({}));
  if (!resp.ok || result?.error) throw new Error(result?.error || `Error ${resp.status}`);
  return result as T;
}

/** Contraseña aleatoria legible (sin 0/O/l/1). */
export function randomPassword(len = 12): string {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const buf = new Uint32Array(len);
  crypto.getRandomValues(buf);
  return Array.from(buf, (n) => abc[n % abc.length]).join("");
}

export function CreateTrialAccountButton({ onCreated }: { onCreated: () => void }) {
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [name, setName] = useState("");
  const [tier, setTier] = useState<string>("scale");
  const [days, setDays] = useState("30");
  const [saving, setSaving] = useState(false);

  const reset = () => { setEmail(""); setPassword(""); setShow(false); setName(""); setTier("scale"); setDays("30"); };
  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim()) && password.length >= 6;

  const create = async () => {
    if (!valid) return;
    setSaving(true);
    try {
      const r = await adminCall<{ until: string }>({ action: "create_trial_account", email: email.trim(), password, tier, days: Number(days), full_name: name.trim() });
      const plan = PLANES_PRUEBA.find((p) => p.id === tier)?.label.split(" (")[0];
      toast.success(`Cuenta creada: ${email.trim()} · ${plan} gratis hasta el ${new Date(r.until).toLocaleDateString("es-ES", { day: "numeric", month: "long" })}. Ya puede entrar.`);
      setOpen(false); reset(); onCreated();
    } catch (e: any) { toast.error(e.message); }
    finally { setSaving(false); }
  };

  return (
    <>
      <Button size="sm" className="gap-2" onClick={() => setOpen(true)}><UserPlus className="h-3.5 w-3.5" /> Crear cuenta de prueba</Button>
      <Dialog open={open} onOpenChange={(v) => { if (!saving) { setOpen(v); if (!v) reset(); } }}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2"><Gift className="h-5 w-5 text-primary" /> Crear cuenta de prueba gratis</DialogTitle>
            <DialogDescription>Queda confirmada (puede entrar ya con ese correo y contraseña) y con el plan elegido gratis. No se cobra nada; al acabar los días vuelve al plan gratuito.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="trial-email">Correo</Label>
              <Input id="trial-email" type="email" autoComplete="off" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="nombre@empresa.com" />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="trial-pass">Contraseña</Label>
              <div className="flex gap-2">
                <div className="relative flex-1">
                  <Input id="trial-pass" type={show ? "text" : "password"} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Mínimo 6 caracteres" className="pr-9" />
                  <button type="button" onClick={() => setShow((s) => !s)} className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground" aria-label={show ? "Ocultar contraseña" : "Ver contraseña"}>
                    {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                <Button type="button" variant="outline" size="icon" onClick={() => { setPassword(randomPassword()); setShow(true); }} title="Generar una" aria-label="Generar contraseña"><RefreshCw className="h-4 w-4" /></Button>
              </div>
              {password && password.length < 6 && <p className="text-xs text-destructive">Mínimo 6 caracteres.</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="trial-name">Nombre (opcional)</Label>
              <Input id="trial-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Nombre de la persona o empresa" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Plan</Label>
                <Select value={tier} onValueChange={setTier}>
                  <SelectTrigger aria-label="Plan"><SelectValue /></SelectTrigger>
                  <SelectContent>{PLANES_PRUEBA.map((p) => <SelectItem key={p.id} value={p.id}>{p.label}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Gratis durante</Label>
                <Select value={days} onValueChange={setDays}>
                  <SelectTrigger aria-label="Duración"><SelectValue /></SelectTrigger>
                  <SelectContent>{DURACIONES.map((d) => <SelectItem key={d} value={String(d)}>{d} días</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)} disabled={saving}>Cancelar</Button>
            <Button onClick={create} disabled={!valid || saving} className="gap-2">
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />} Crear cuenta
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** En la ficha de una cuenta: dar (o quitar) un plan gratis. No aparece si paga por Stripe. */
export function FreePlanControl({ userId, plan, onChanged }: {
  userId: string;
  plan: { tier: string; status: string; current_period_end: string | null; stripe_customer_id: string | null; granted_free?: boolean };
  onChanged: () => void;
}) {
  const [tier, setTier] = useState<string>(plan.granted_free ? plan.tier : "scale");
  const [days, setDays] = useState("30");
  const [busy, setBusy] = useState(false);
  const paysStripe = !!plan.stripe_customer_id && ["active", "trialing", "past_due"].includes(plan.status);
  if (paysStripe) return null;

  const run = async (t: string) => {
    if (t === "free" && !window.confirm("¿Quitar el plan gratis? La cuenta vuelve al plan gratuito.")) return;
    setBusy(true);
    try {
      await adminCall({ action: "grant_plan", user_id: userId, tier: t, days: Number(days) });
      toast.success(t === "free" ? "Plan gratis quitado" : "Plan gratis activado");
      onChanged();
    } catch (e: any) { toast.error(e.message); }
    finally { setBusy(false); }
  };

  return (
    <div className="space-y-2 border-t border-border/60 pt-3">
      <p className="text-[12px] font-medium text-muted-foreground">
        {plan.granted_free && plan.status === "active" ? `Plan gratis hasta el ${plan.current_period_end ? new Date(plan.current_period_end).toLocaleDateString("es-ES") : "—"}. Cambiar o alargar:` : "Dar un plan gratis (sin cobro):"}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Select value={tier} onValueChange={setTier}>
          <SelectTrigger className="h-8 w-[150px] text-xs" aria-label="Plan gratis"><SelectValue /></SelectTrigger>
          <SelectContent>{PLANES_PRUEBA.map((p) => <SelectItem key={p.id} value={p.id} className="text-xs">{p.label.split(" (")[0]}</SelectItem>)}</SelectContent>
        </Select>
        <Select value={days} onValueChange={setDays}>
          <SelectTrigger className="h-8 w-[100px] text-xs" aria-label="Días"><SelectValue /></SelectTrigger>
          <SelectContent>{DURACIONES.map((d) => <SelectItem key={d} value={String(d)} className="text-xs">{d} días</SelectItem>)}</SelectContent>
        </Select>
        <Button size="sm" className="h-8 gap-1.5 text-xs" onClick={() => run(tier)} disabled={busy}>
          {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Gift className="h-3.5 w-3.5" />} Aplicar
        </Button>
        {plan.granted_free && plan.status === "active" && (
          <Button size="sm" variant="ghost" className="h-8 text-xs text-destructive" onClick={() => run("free")} disabled={busy}>Quitar</Button>
        )}
      </div>
    </div>
  );
}

/** En la ficha de una cuenta: activar o quitar el Buscador de contactos (Instantly). */
export function LeadFinderControl({ userId, enabled, onChanged }: { userId: string; enabled: boolean; onChanged: () => void }) {
  const [on, setOn] = useState(enabled);
  const [busy, setBusy] = useState(false);
  const toggle = async (v: boolean) => {
    setBusy(true);
    try {
      await adminCall({ action: "set_lead_finder", user_id: userId, enabled: v });
      setOn(v);
      toast.success(v ? "Buscador activado en esta cuenta" : "Buscador quitado de esta cuenta");
      onChanged();
    } catch (e: any) { toast.error(e.message); }
    finally { setBusy(false); }
  };
  return (
    <div className="flex items-center justify-between gap-3 border-t border-border/60 pt-3">
      <div>
        <p className="text-[12px] font-medium text-foreground">Buscador de contactos</p>
        <p className="text-[11.5px] text-muted-foreground">Buscar y ver contactos (sin correos ni exportar).</p>
      </div>
      <Switch checked={on} disabled={busy} onCheckedChange={toggle} aria-label="Buscador de contactos" />
    </div>
  );
}
