import { TalkToSales } from "@/components/pricing/TalkToSales";
import { useState, useEffect } from "react";
import { BillingInvoices } from "@/components/settings/BillingInvoices";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useProfile } from "@/contexts/ProfileContext";
import { useSubscription, PLAN_CONFIG, FREE_LIMITS, TRIAL_LIMITS, PlanTier, clientsFeature, emailsFeature } from "@/contexts/SubscriptionContext";
import { toast } from "sonner";
import { Check, Crown, Zap, Loader2, ExternalLink, XCircle, Camera, Shield } from "lucide-react";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  getSessionDuration,
  setSessionDuration,
  isSessionKept,
  activateKeepSession,
  clearKeepSession,
  getSessionExpiresAt,
  DURATION_LABELS,
  type SessionDuration,
} from "@/components/KeepSessionBanner";
import { useSearchParams } from "react-router-dom";
import { EmailDomainHealthCard } from "@/components/settings/EmailDomainHealthCard";
import { CalendlyCard } from "@/components/settings/CalendlyCard";
import { GoogleCalendarCard } from "@/components/settings/GoogleCalendarCard";
import { BlocklistCard } from "@/components/settings/BlocklistCard";
import { AiKeyCard } from "@/components/settings/AiKeyCard";
import { PushDeviceCard } from "@/components/settings/PushDeviceCard";
import { PlanUsageCard } from "@/components/settings/PlanUsageCard";
import { CustomPlanBuilder } from "@/components/pricing/CustomPlanBuilder";

const planCards: { tier: PlanTier; features: string[] }[] = [
  // Planes de Funnyleads (10-11-2026): los mismos que la landing y los enlaces de pago de Stripe.
  { tier: "starter", features: ["5.000 contactos", "Solo email (sin LinkedIn)", "Buzones y warm-up ilimitados", "Campañas ilimitadas", "Follow-ups automáticos", "Soporte por email"] },
  { tier: "growth", features: ["60.000 contactos", "Buzones y warm-up ilimitados", "A/B Testing", "Respuestas con IA", "Unibox centralizado", "Soporte prioritario"] },
  { tier: "scale", features: ["Contactos ilimitados", "Buzones y warm-up ilimitados", "Respuestas con IA", "Analíticas avanzadas", "Soporte 1:1", "Account manager dedicado"] },
];

export default function SettingsPage() {
  const { user } = useAuth();
  const { updateProfile: updateGlobalProfile, refreshProfile, profile: globalProfile } = useProfile();
  // Cuenta de un cliente: el plan lo paga y lo gestiona su agencia → sin pestaña de plan.
  const clientLogin = !!globalProfile.client_login_of;
  const { tier, subscribed, subscriptionEnd, loading: subLoading, refreshSubscription, isTrialing, trialEnd, trialDaysLeft, status: subStatus, billable, cancelAtPeriodEnd, customPlan } = useSubscription();
  const [profile, setProfile] = useState({ full_name: "", company_name: "", contact_email: "", avatar_url: "" });
  const [loading, setLoading] = useState(true);
  const [billingPeriod, setBillingPeriod] = useState<"monthly" | "annual">("monthly");
  const [checkoutLoading, setCheckoutLoading] = useState<string | null>(null);
  const [portalLoading, setPortalLoading] = useState(false);
  const [cancelLoading, setCancelLoading] = useState(false);
  const [avatarUploading, setAvatarUploading] = useState(false);
  const [searchParams] = useSearchParams();

  useEffect(() => {
    if (searchParams.get("checkout") === "success") {
      toast.success("Pago recibido, comprobando tu suscripción…");
      // Stripe avisa por webhook en segundos; mientras, se comprueba directamente (dos veces).
      void refreshSubscription();
      const t = setTimeout(() => { void refreshSubscription(); }, 6000);
      return () => clearTimeout(t);
    }
    if (searchParams.get("checkout") === "cancel") {
      toast.info("Pago cancelado. Puedes elegir un plan cuando quieras.");
    }
    // Credit coins if returning from coin purchase
    if (searchParams.get("coins_purchased")) {
      supabase.functions.invoke("credit-coins").then(({ data }) => {
        if (data?.credited) {
          toast.success(`¡${data.coins_added} coins añadidos! Saldo: ${data.new_balance} coins`);
          refreshProfile();
        }
      });
    }
  }, [searchParams, refreshSubscription, refreshProfile]);

  useEffect(() => {
    if (!user) return;
    const load = async () => {
      const { data } = await supabase.from("profiles").select("*").eq("user_id", user.id).single();
      if (data) setProfile({ full_name: data.full_name || "", company_name: data.company_name || "", contact_email: data.contact_email || "", avatar_url: (data as any).avatar_url || "" });
      setLoading(false);
    };
    load();
  }, [user]);

  const handleSave = async () => {
    if (!user) return;
    const { error } = await supabase.from("profiles").update({
      full_name: profile.full_name,
      company_name: profile.company_name,
      contact_email: profile.contact_email,
      avatar_url: profile.avatar_url || null,
    } as any).eq("user_id", user.id);
    if (error) { toast.error(error.message); return; }
    updateGlobalProfile({ full_name: profile.full_name, avatar_url: profile.avatar_url || null });
    toast.success("Perfil actualizado");
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !user) return;
    setAvatarUploading(true);
    try {
      const ext = file.name.split(".").pop();
      const path = `avatars/${user.id}.${ext}`;
      const { error: uploadError } = await supabase.storage.from("godtube-media").upload(path, file, { upsert: true });
      if (uploadError) throw uploadError;
      const { data: urlData } = supabase.storage.from("godtube-media").getPublicUrl(path);
      const avatar_url = urlData.publicUrl + `?t=${Date.now()}`;
      await supabase.from("profiles").update({ avatar_url } as any).eq("user_id", user.id);
      setProfile(prev => ({ ...prev, avatar_url }));
      updateGlobalProfile({ avatar_url });
      toast.success("Avatar actualizado");
    } catch (err: any) {
      toast.error(err.message || "Error al subir avatar");
    }
    setAvatarUploading(false);
  };

  const handleCancel = async () => {
    setCancelLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("customer-portal");
      if (error) throw error;
      if (data?.url) window.open(data.url, "_blank");
    } catch (e: any) {
      toast.error(e.message || "Error al abrir portal de cancelación");
    }
    setCancelLoading(false);
  };

  const handleCheckout = async (priceId: string, planTier: string) => {
    setCheckoutLoading(planTier);
    try {
      const { data, error } = await supabase.functions.invoke("create-checkout", {
        body: { price_id: priceId },
      });
      if (error) throw error;
      if (data?.url) window.open(data.url, "_blank");
    } catch (e: any) {
      toast.error(e.message || "Error al crear checkout");
    }
    setCheckoutLoading(null);
  };

  const handlePortal = async () => {
    setPortalLoading(true);
    try {
      const { data, error } = await supabase.functions.invoke("customer-portal");
      if (error) throw error;
      if (data?.url) window.open(data.url, "_blank");
    } catch (e: any) {
      toast.error(e.message || "Error al abrir portal");
    }
    setPortalLoading(false);
  };

  const HealthAlertsCard = () => {
    const [enabled, setEnabled] = useState(true);
    const [loaded, setLoaded] = useState(false);
    useEffect(() => {
      if (!user) return;
      supabase.from("profiles").select("health_alerts_enabled").eq("user_id", user.id).single()
        .then(({ data }) => { setEnabled((data as any)?.health_alerts_enabled ?? true); setLoaded(true); });
    }, []);
    const toggle = async (v: boolean) => {
      if (!user) return;
      setEnabled(v);
      const { error } = await supabase.from("profiles").update({ health_alerts_enabled: v } as any).eq("user_id", user.id);
      if (error) { toast.error("No se pudo guardar"); setEnabled(!v); }
      else toast.success(v ? "Avisos del monitor activados" : "Avisos del monitor desactivados");
    };
    return (
      <Card>
        <CardHeader>
          <CardTitle className="font-display text-[17px] font-semibold tracking-[-0.02em]">Avisos del monitor</CardTitle>
          <CardDescription>Emails automáticos cuando detectamos un problema real en el envío (motor parado, rebotes altos, etc.). Si lo apagas, no recibirás ninguno. Aunque esté activo, no se avisa si no hay campañas activas ni cuentas enviando.</CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex items-center justify-between">
            <Label>Recibir avisos por email</Label>
            <Switch checked={enabled} onCheckedChange={toggle} disabled={!loaded} />
          </div>
        </CardContent>
      </Card>
    );
  };

  const KeepSessionCard = () => {
    const [keepEnabled, setKeepEnabled] = useState(isSessionKept());
    const [duration, setDuration] = useState<SessionDuration>(getSessionDuration());
    const [expiresAt, setExpiresAt] = useState<number | null>(getSessionExpiresAt());

    const refreshState = () => {
      setKeepEnabled(isSessionKept());
      setExpiresAt(getSessionExpiresAt());
    };

    const handleToggle = (checked: boolean) => {
      if (checked) {
        activateKeepSession();
        toast.success("Sesión mantenida activada");
      } else {
        clearKeepSession();
        toast.info("Sesión mantenida desactivada");
      }
      refreshState();
    };

    const handleDurationChange = (v: string) => {
      const newDur = v as SessionDuration;
      setDuration(newDur);
      setSessionDuration(newDur);
      if (isSessionKept()) {
        activateKeepSession();
      }
      refreshState();
      toast.success(`Duración actualizada a ${DURATION_LABELS[newDur]}`);
    };

    const formatExpiry = (ts: number) => {
      return new Date(ts).toLocaleString("es", { dateStyle: "medium", timeStyle: "short" });
    };

    return (
      <Card>
        <CardHeader>
          <CardTitle className="font-display text-[17px] font-semibold tracking-[-0.02em] flex items-center gap-2">
            <Shield className="h-4 w-4 text-primary" />
            Mantener sesión iniciada
          </CardTitle>
          <CardDescription>Accede directamente sin volver a iniciar sesión durante el tiempo configurado</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <Label>Sesión activa</Label>
              <p className="text-xs text-muted-foreground mt-0.5">
                {keepEnabled
                  ? expiresAt
                    ? `Activa hasta ${formatExpiry(expiresAt)}`
                    : "Tu sesión se mantendrá activa"
                  : "No estás manteniendo la sesión"}
              </p>
            </div>
            <Switch checked={keepEnabled} onCheckedChange={handleToggle} />
          </div>
          <div className="space-y-2 max-w-xs">
            <Label>Duración</Label>
            <Select value={duration} onValueChange={handleDurationChange}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(DURATION_LABELS) as SessionDuration[]).map((key) => (
                  <SelectItem key={key} value={key}>{DURATION_LABELS[key]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">Elige cuánto tiempo quieres mantener la sesión sin volver a iniciar sesión</p>
          </div>
        </CardContent>
      </Card>
    );
  };

  if (loading) return <div className="flex items-center justify-center py-20"><div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" /></div>;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[28px] font-bold leading-tight tracking-[-0.02em] text-[#18181B] dark:text-foreground">Configuración</h1>
        <p className="text-[15px] text-muted-foreground">{clientLogin ? "Gestiona tu perfil y tus preferencias" : "Gestiona tu perfil, plan y preferencias"}</p>
      </div>

      <Tabs defaultValue={!clientLogin && searchParams.get("tab") === "plan" ? "plan" : !clientLogin && searchParams.get("tab") === "conexiones" ? "connections" : "profile"}>
        <TabsList>
          <TabsTrigger value="profile">Perfil</TabsTrigger>
          {!clientLogin && <TabsTrigger value="plan">Plan</TabsTrigger>}
          <TabsTrigger value="sending">Envío</TabsTrigger>
          {!clientLogin && <TabsTrigger value="connections">Conexiones</TabsTrigger>}
        </TabsList>

        {!clientLogin && (
          <TabsContent value="connections" className="space-y-4 mt-4">
            <div className="px-1">
              <h2 className="font-display text-[17px] font-semibold tracking-[-0.02em] text-foreground">Conexiones</h2>
              <p className="text-sm text-muted-foreground">Conecta otras herramientas con Funnyleads.</p>
            </div>
            <CalendlyCard />
            <GoogleCalendarCard />
          </TabsContent>
        )}

        <TabsContent value="profile" className="space-y-4 mt-4">
          <Card>
            <CardHeader>
              <CardTitle className="font-display text-[17px] font-semibold tracking-[-0.02em]">Información de la cuenta</CardTitle>
            </CardHeader>
            <CardContent className="space-y-6">
              {/* Avatar section */}
              <div className="flex items-center gap-5">
                <div className="relative group">
                  <Avatar className="h-20 w-20 ring-2 ring-primary/20">
                    <AvatarImage src={profile.avatar_url || `https://api.dicebear.com/9.x/notionists/svg?seed=${encodeURIComponent(user?.email || 'user')}&backgroundColor=b6e3f4`} />
                    <AvatarFallback className="bg-primary/10 text-primary text-xl font-bold">
                      {(profile.full_name || user?.email || "U").charAt(0).toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                  <label className="absolute inset-0 flex items-center justify-center bg-black/50 rounded-full opacity-0 group-hover:opacity-100 transition-opacity cursor-pointer">
                    {avatarUploading ? <Loader2 className="h-5 w-5 text-white animate-spin" /> : <Camera className="h-5 w-5 text-white" />}
                    <input type="file" accept="image/*" className="hidden" onChange={handleAvatarUpload} disabled={avatarUploading} />
                  </label>
                </div>
                <div>
                  <p className="font-semibold text-lg">{profile.full_name || "Sin nombre"}</p>
                  <p className="text-[15px] text-muted-foreground">{user?.email}</p>
                  <p className="text-xs text-muted-foreground mt-1">Elige un avatar o sube tu propia foto</p>
                </div>
              </div>

              {/* Avatar picker grid */}
              <div className="space-y-2">
                <Label>Elige tu avatar</Label>
                <div className="grid grid-cols-6 sm:grid-cols-8 md:grid-cols-10 gap-2">
                  {[
                    { seed: "Aneka", bg: "b6e3f4" },
                    { seed: "Felix", bg: "d1f4a5" },
                    { seed: "Luna", bg: "ffd5dc" },
                    { seed: "Milo", bg: "ffdfbf" },
                    { seed: "Zoe", bg: "c0aede" },
                    { seed: "Leo", bg: "b6e3f4" },
                    { seed: "Nala", bg: "ffd5dc" },
                    { seed: "Max", bg: "d1f4a5" },
                    { seed: "Coco", bg: "ffdfbf" },
                    { seed: "Ruby", bg: "c0aede" },
                    { seed: "Kira", bg: "b6e3f4" },
                    { seed: "Sam", bg: "d1f4a5" },
                    { seed: "Pip", bg: "ffd5dc" },
                    { seed: "Jazz", bg: "ffdfbf" },
                    { seed: "Sky", bg: "c0aede" },
                    { seed: "Boo", bg: "b6e3f4" },
                    { seed: "Daisy", bg: "d1f4a5" },
                    { seed: "Bear", bg: "ffd5dc" },
                    { seed: "Sunny", bg: "ffdfbf" },
                    { seed: "Star", bg: "c0aede" },
                  ].map(({ seed, bg }) => {
                    const url = `https://api.dicebear.com/9.x/notionists/svg?seed=${seed}&backgroundColor=${bg}`;
                    const isSelected = profile.avatar_url === url;
                    return (
                      <button
                        key={seed}
                        type="button"
                        onClick={async () => {
                          setProfile(prev => ({ ...prev, avatar_url: url }));
                          await supabase.from("profiles").update({ avatar_url: url } as any).eq("user_id", user!.id);
                          updateGlobalProfile({ avatar_url: url });
                          toast.success("Avatar actualizado");
                        }}
                        className={`rounded-full p-0.5 transition-all hover:scale-110 ${isSelected ? "ring-2 ring-primary ring-offset-2 ring-offset-background" : "hover:ring-2 hover:ring-muted-foreground/30"}`}
                      >
                        <Avatar className="h-10 w-10">
                          <AvatarImage src={url} />
                        </Avatar>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label>Nombre completo</Label>
                  <Input value={profile.full_name} onChange={e => setProfile({...profile, full_name: e.target.value})} />
                </div>
                <div className="space-y-2">
                  <Label>Nombre de la empresa</Label>
                  <Input value={profile.company_name} onChange={e => setProfile({...profile, company_name: e.target.value})} />
                </div>
                <div className="space-y-2">
                  <Label>Email de contacto</Label>
                  <Input type="email" value={profile.contact_email} onChange={e => setProfile({...profile, contact_email: e.target.value})} />
                </div>
              </div>
              <Button onClick={handleSave}>Guardar cambios</Button>
            </CardContent>
          </Card>
        </TabsContent>

        {!clientLogin && <TabsContent value="plan" className="space-y-6 mt-4">
          {/* Current plan banner */}
          <Card className="border-primary/30 bg-primary/5">
            <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between py-4">
              <div className="flex items-center gap-3">
                <Crown className="h-5 w-5 text-primary" />
                <div>
                  <p className="font-semibold">
                    Plan actual: <span className="text-primary">{customPlan ? `A medida · nivel ${customPlan.level}` : tier === "free" ? "Gratuito" : PLAN_CONFIG[tier as keyof typeof PLAN_CONFIG]?.label}</span>
                    {isTrialing && <Badge variant="secondary" className="ml-2 text-xs">Prueba gratuita</Badge>}
                    {subStatus === "payment_failed" && <Badge variant="destructive" className="ml-2 text-xs">Pago pendiente</Badge>}
                    {subStatus === "canceled" && <Badge variant="destructive" className="ml-2 text-xs">Terminada</Badge>}
                    {cancelAtPeriodEnd && subStatus === "active" && <Badge variant="outline" className="ml-2 text-xs">Se cancela al final del periodo</Badge>}
                  </p>
                  {isTrialing && trialDaysLeft !== null && (
                    <p className="text-xs text-muted-foreground">Prueba gratuita · {trialDaysLeft} días restantes{subStatus === "trialing" ? " · después se cobra el plan" : ""}</p>
                  )}
                  {!isTrialing && subscriptionEnd && <p className="text-xs text-muted-foreground">{cancelAtPeriodEnd ? "Termina el" : "Se renueva el"} {new Date(subscriptionEnd).toLocaleDateString("es")}</p>}
                </div>
              </div>
              {subscribed && billable && (
                <div className="flex flex-wrap gap-2">
                  <Button variant="outline" size="sm" onClick={handlePortal} disabled={portalLoading} className="gap-2">
                    {portalLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ExternalLink className="h-3.5 w-3.5" />}
                    Gestionar suscripción
                  </Button>
                  <Button variant="destructive" size="sm" onClick={handleCancel} disabled={cancelLoading} className="gap-2">
                    {cancelLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <XCircle className="h-3.5 w-3.5" />}
                    Cancelar plan
                  </Button>
                </div>
              )}
            </CardContent>
          </Card>

          {/* Lo consumido del plan este mes — incluye las cuentas de los clientes,
              porque sus envíos gastan este mismo plan. Sólo informa: no bloquea. */}
          <PlanUsageCard tier={tier} isTrialing={isTrialing} />

          {/* Billing toggle */}
          <div className="flex items-center justify-center gap-3">
            <button onClick={() => setBillingPeriod("monthly")} className={`px-4 py-2 rounded-full text-sm font-medium transition-all ${billingPeriod === "monthly" ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}>Mensual</button>
            <button onClick={() => setBillingPeriod("annual")} className={`px-4 py-2 rounded-full text-sm font-medium transition-all ${billingPeriod === "annual" ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground"}`}>
              Anual <span className="text-xs opacity-80">(-17%)</span>
            </button>
          </div>

          {/* Plan cards */}
          <div className="grid gap-4 sm:gap-6 grid-cols-1 md:grid-cols-3">
            {planCards.map(({ tier: planTier, features }) => {
              const config = PLAN_CONFIG[planTier as keyof typeof PLAN_CONFIG];
              const isCurrentPlan = tier === planTier && !customPlan;
              const price = billingPeriod === "monthly" ? config.monthly.price : config.annual.price;
              const priceId = billingPeriod === "monthly" ? config.monthly.priceId : config.annual.priceId;
              const popular = planTier === "growth";
              // Los clientes incluidos salen de PLAN_CONFIG, igual que leads y cuentas.
              const feats = [
                ...features.slice(0, 2),
                emailsFeature(planTier as Exclude<PlanTier, "free">),
                clientsFeature(planTier as Exclude<PlanTier, "free">),
                ...features.slice(2),
              ];

              return (
                <Card key={planTier} className={`relative ${isCurrentPlan ? "border-primary ring-2 ring-primary/20" : popular ? "border-primary/40" : ""}`}>
                  {isCurrentPlan && <Badge className="absolute -top-2.5 left-4 bg-primary">Tu plan</Badge>}
                  {popular && !isCurrentPlan && <Badge className="absolute -top-2.5 left-4" variant="secondary">Popular</Badge>}
                  <CardHeader>
                    <CardTitle className="font-display text-[19px] font-semibold tracking-[-0.03em]">{config.label}</CardTitle>
                    <CardDescription>
                      <span className="text-3xl font-bold text-foreground">{billingPeriod === "monthly" ? price : config.annual.perMonth} €</span>
                      <span className="text-muted-foreground">/mes</span>
                      {billingPeriod === "annual" && <span className="block text-xs text-muted-foreground">Facturado {price} € al año</span>}
                      {"bonus" in config && <span className="mt-1 block text-[12px] font-medium text-primary">{config.bonus}</span>}
                    </CardDescription>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <ul className="space-y-2">
                      {feats.map(f => (
                        <li key={f} className="flex items-center gap-2 text-sm">
                          <Check className="h-4 w-4 text-primary flex-shrink-0" />
                          {f}
                        </li>
                      ))}
                    </ul>
                    {isCurrentPlan ? (
                      <Button variant="outline" className="w-full" disabled>Plan actual</Button>
                    ) : (
                      <Button className="w-full gap-2" onClick={() => handleCheckout(priceId, planTier)} disabled={checkoutLoading === planTier}>
                        {checkoutLoading === planTier ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />}
                        {checkoutLoading === planTier ? "Redirigiendo…" : "Elegir plan"}
                      </Button>
                    )}
                  </CardContent>
                </Card>
              );
            })}
          </div>

          {/* Plan a medida: la barra con envíos, contactos y clientes (11-11-2026). */}
          <CustomPlanBuilder />

          {/* Enterprise (03-12-2026): a medida, con ventas. */}
          <TalkToSales />

          {/* Facturación (02-12-2026): facturas de Stripe con su PDF. */}
          <div id="facturacion"><BillingInvoices /></div>
        </TabsContent>}

        <TabsContent value="sending" className="space-y-4 mt-4">
          <AiKeyCard />

          <EmailDomainHealthCard initialDomain={profile.contact_email.split("@")[1] || ""} />

          <BlocklistCard />

          <Card>
            <CardHeader>
              <CardTitle className="font-display text-[17px] font-semibold tracking-[-0.02em]">Configuración de envío global</CardTitle>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label>Delay entre emails</Label>
                  <Input disabled value="6-8 min (aleatorio)" />
                  <p className="text-xs text-muted-foreground">Delay aleatorio entre 6-8 minutos para evitar spam</p>
                </div>
              </div>
              <p className="text-[15px] text-muted-foreground">Los límites diarios y horarios de envío se configuran por cuenta y por campaña.</p>
            </CardContent>
          </Card>

          <PushDeviceCard />
          <HealthAlertsCard />

          <KeepSessionCard />
        </TabsContent>
      </Tabs>
    </div>
  );
}
