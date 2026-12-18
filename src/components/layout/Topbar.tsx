import { AlertTriangle, Bell, BellOff, Clock, Menu, Volume2, Moon, Sun, Smartphone, PanelLeftClose, PanelLeftOpen, Sparkles, ChevronDown, Settings, LogOut, LifeBuoy, Building2, Undo2, PlayCircle, Home, Layers, Mail, Bot, BarChart3 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Slider } from "@/components/ui/slider";
import { useSubscription, PLAN_CONFIG } from "@/contexts/SubscriptionContext";
import { useAuth } from "@/contexts/AuthContext";
import { useProfile } from "@/contexts/ProfileContext";
import { supabase } from "@/integrations/supabase/client";
import { useState, useCallback, useEffect } from "react";
import { isPushSupported, subscribeToPush, unsubscribeFromPush, getPushState } from "@/lib/push-notifications";
import { usePlanUsageAlert } from "@/hooks/usePlanUsageAlert";
import { planAlertCopy } from "@/lib/plan-alerts";
import { clientLogoutPath } from "@/lib/client-access";
import { CoBrand } from "@/components/clients/CoBrand";
import { CLIENT_WELCOME_EVENT } from "@/components/clients/ClientWelcome";
import { useAgencyBrand } from "@/hooks/useAgencyBrand";
import { toast } from "sonner";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Wordmark } from "@/components/Wordmark";
import { SparkMark } from "@/components/SparkMark";
import { clearKeepSession } from "@/components/KeepSessionBanner";
import { prefetchRoute } from "@/lib/route-prefetch";
import { useTheme } from "@/hooks/use-theme";
import { GlobalSearch } from "@/components/layout/GlobalSearch";
import coinImg from "@/assets/coin-funny-sm.webp";
import creditImg from "@/assets/credit-coin.webp";
import { CreditStore } from "@/components/credits/CreditStore";
import { OPEN_CREDIT_STORE, useCreditStatus } from "@/lib/credits";
import { CoinStore } from "@/components/coins/CoinStore";
import { OPEN_COIN_STORE, fmtNum, useCoinStatus } from "@/lib/coins";
import { AccountSwitcherDialog } from "@/components/AccountSwitcherDialog";
import { canUseAccountSwitcher, returnToOwnAccount, stateMatchesUser, useCanEnterMyClients, useImpersonation } from "@/lib/impersonation";
import { canImpersonate } from "../../../supabase/functions/_shared/impersonation-rules";
import { canReplayTour, isOwnClientAccount, openTour } from "@/lib/tour";
import { openChatbot } from "@/lib/chatbot-events";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

// Global notification volume state
let _notifVolume = parseFloat(localStorage.getItem("notif_volume") ?? "0.3");
let _notifEnabled = localStorage.getItem("notif_enabled") !== "false";

export function getNotificationVolume() {
  return _notifEnabled ? _notifVolume : 0;
}
export function isNotificationEnabled() {
  return _notifEnabled;
}

interface TopbarProps {
  onMenuToggle?: () => void;
  isMobile?: boolean;
  /** Menú lateral plegado (sólo escritorio): el botón de la barra lo abre y lo cierra. */
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  /** "bar": la barra de arriba (móvil). "footer": el pie del menú lateral (escritorio). */
  variant?: "bar" | "footer";
}

/** 12.000 → «12K», 1.250 → «1,3K», 840 → «840». */
export function compactNum(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 1).replace(".", ",")}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n % 1_000 === 0 || n >= 10_000 ? 0 : 1).replace(".", ",")}K`;
  return String(Math.max(0, Math.round(n)));
}

/** El anillo azul de la tarjeta de créditos del diseño. */
function CreditRing() {
  return (
    <svg viewBox="0 0 36 36" width="34" height="34" aria-hidden="true" className="shrink-0">
      <circle cx="18" cy="18" r="14" fill="none" stroke="#DCDCE0" strokeWidth="4" />
      <circle cx="18" cy="18" r="14" fill="none" stroke="#1D33FD" strokeWidth="4" strokeLinecap="round" strokeDasharray="88" strokeDashoffset="26" transform="rotate(-90 18 18)" />
    </svg>
  );
}

/** Botón de icono sobre la barra oscura. */
// Barra clara y flotante (12-11-2026, diseño del dueño): botones redondos en tinta oscura.
const TOPBAR_ICON = "relative flex h-10 w-10 items-center justify-center rounded-full text-[#3b3f6b] transition-colors hover:bg-[#f3f1fd] hover:text-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 dark:text-white/80 dark:hover:bg-white/10 dark:hover:text-white";

/** Accesos rápidos de la barra (en pantallas anchas). Sólo salen los que la cuenta puede abrir. */
const TOP_NAV = [
  { to: "/dashboard", label: "Inicio", icon: Home },
  { to: "/campaigns", label: "Campañas", icon: Layers },
  { to: "/email-accounts", label: "Buzones", icon: Mail },
  { to: "/ai-prompts", label: "Agentes IA", icon: Bot },
  { to: "/stats", label: "Reportes", icon: BarChart3 },
] as const;

export function Topbar({ onMenuToggle, isMobile, collapsed, onToggleCollapse, variant = "bar" }: TopbarProps) {
  const { isTrialing, trialDaysLeft, tier, subscribed, status: subStatus, isAdmin } = useSubscription();
  // Mini tutorial: suscriptores y equipo pueden volver a verlo (sin cambiar lo que contestaron).
  const { user, signOut } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const { profile: profileData } = useProfile();
  const tourReplay = canReplayTour(subStatus, subStatus === "staff" || isAdmin, isOwnClientAccount(profileData));
  const { theme, toggleTheme } = useTheme();
  const [notifyEnabled, setNotifyEnabled] = useState(_notifEnabled);
  const [volume, setVolume] = useState(_notifVolume);
  const [pushEnabled, setPushEnabled] = useState(false);
  const [pushLoading, setPushLoading] = useState(false);
  // Cambio de cuenta (sólo hello@ y equipo@): "Clientes" en el menú del perfil.
  const impersonation = useImpersonation();
  const insideClient = stateMatchesUser(impersonation, user?.id) ? impersonation : null;
  // Agencia con clientes con acceso (12-11-2026): también entra en los SUYOS sin contraseña.
  const agenciaPuede = useCanEnterMyClients(insideClient ? null : user?.id);
  const switcherEnabled = canUseAccountSwitcher(insideClient, user?.email, agenciaPuede);
  const switcherAgencia = !canImpersonate(insideClient?.actor.email ?? user?.email ?? null);
  const [switcherOpen, setSwitcherOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);

  // Check push status on mount. The permission alone lies: it stays "granted" after unsubscribing
  // and after the row was pruned, so we ask for the real subscription state.
  const refreshPushState = useCallback(async () => {
    setPushEnabled((await getPushState()) === "on");
  }, []);

  useEffect(() => {
    if (!isPushSupported() || !user) return;
    void refreshPushState();
  }, [user, refreshPushState]);

  const handlePushToggle = useCallback(async () => {
    if (!user) return;
    if (insideClient) {
      toast.info("Los avisos al dispositivo están desactivados mientras estás dentro de la cuenta de un cliente.");
      return;
    }
    setPushLoading(true);
    try {
      if (pushEnabled) {
        const ok = await unsubscribeFromPush(user.id);
        if (ok) toast.success("Notificaciones push desactivadas");
        else toast.error("No se pudieron desactivar las notificaciones. Inténtalo de nuevo.");
      } else {
        const success = await subscribeToPush(user.id);
        if (success) toast.success("¡Notificaciones push activadas!");
        else toast.error("No se pudieron activar las notificaciones. Revisa los permisos del navegador.");
      }
      // Re-read instead of assuming: the button must reflect what the browser really has.
      await refreshPushState();
    } catch {
      toast.error("Error al cambiar notificaciones push");
      await refreshPushState();
    }
    setPushLoading(false);
  }, [user, pushEnabled, refreshPushState, insideClient]);

  const handleToggle = useCallback(() => {
    const newVal = !notifyEnabled;
    setNotifyEnabled(newVal);
    _notifEnabled = newVal;
    localStorage.setItem("notif_enabled", String(newVal));
    toast.success(newVal ? "Notificaciones activadas" : "Notificaciones desactivadas");
  }, [notifyEnabled]);

  const handleVolumeChange = useCallback((val: number[]) => {
    const v = val[0];
    setVolume(v);
    _notifVolume = v;
    localStorage.setItem("notif_volume", String(v));
    const preview = new Audio("/notification.mp3");
    preview.volume = v;
    preview.play().catch(() => {});
  }, []);

  const currentPlanLabel = tier === "free"
    ? (isTrialing ? "Trial" : "Free")
    : PLAN_CONFIG[tier as keyof typeof PLAN_CONFIG]?.label || tier;

  // Tienda de monedas (13-11-2026): saldo del servidor (el de su agencia si es un acceso de cliente).
  const [coinStoreOpen, setCoinStoreOpen] = useState(false);
  const [coinReturn, setCoinReturn] = useState(false);
  const { status: coinStatus, refresh: refreshCoins } = useCoinStatus(!!user);
  const coinDisplay = coinStatus?.free || profileData.infiniteCoins ? "∞" : fmtNum(coinStatus?.coins ?? profileData.coins ?? 0);
  useEffect(() => {
    const abrir = () => { void refreshCoins(); setCoinStoreOpen(true); };
    window.addEventListener(OPEN_COIN_STORE, abrir);
    // Vuelta de Stripe tras comprar (?monedas=ok): se abre la tienda esperando la confirmación.
    const qs = new URLSearchParams(window.location.search);
    if (qs.get("monedas") === "ok") {
      qs.delete("monedas");
      const resto = qs.toString();
      window.history.replaceState(null, "", window.location.pathname + (resto ? `?${resto}` : "") + window.location.hash);
      setCoinReturn(true);
      setCoinStoreOpen(true);
    }
    return () => window.removeEventListener(OPEN_COIN_STORE, abrir);
  }, [refreshCoins]);

  // Créditos (02-12-2026): OTRA moneda (procesar leads), con su propia pastilla dorada y su tienda.
  const [creditStoreOpen, setCreditStoreOpen] = useState(false);
  const [creditReturn, setCreditReturn] = useState(false);
  const { status: creditStatus, refresh: refreshCredits } = useCreditStatus(!!user);
  const creditDisplay = creditStatus?.free ? "∞" : fmtNum(creditStatus?.credits ?? 0);
  useEffect(() => {
    const abrir = () => { void refreshCredits(); setCreditStoreOpen(true); };
    window.addEventListener(OPEN_CREDIT_STORE, abrir);
    // Vuelta de Stripe tras comprar créditos (?creditos=ok): se abre la tienda esperando la confirmación.
    const qs = new URLSearchParams(window.location.search);
    if (qs.get("creditos") === "ok") {
      qs.delete("creditos"); qs.delete("vista");
      const resto = qs.toString();
      window.history.replaceState(null, "", window.location.pathname + (resto ? `?${resto}` : "") + window.location.hash);
      setCreditReturn(true);
      setCreditStoreOpen(true);
    }
    return () => window.removeEventListener(OPEN_CREDIT_STORE, abrir);
  }, [refreshCredits]);

  const allowed = profileData.allowed_routes;
  const canSeeAI = !allowed || allowed.includes("/ai-prompts");
  // Cuenta de un cliente: su agencia paga y gestiona el plan → ni planes, ni monedas, ni tutorial.
  const clientLogin = !!profileData.client_login_of;
  // Marca doble: logo de la agencia × logo del cliente.
  const agencyBrand = useAgencyBrand();
  const planAlert = usePlanUsageAlert();
  const planAlertText = planAlert ? planAlertCopy(planAlert) : null;

  const handleSignOut = async () => {
    // Dentro de la cuenta de un cliente, "Cerrar sesión" primero devuelve al equipo a su cuenta
    // (nunca deja abierta la sesión del cliente) y no toca su preferencia de mantener la sesión.
    if (insideClient) { await returnToOwnAccount(); return; }
    clearKeepSession();
    // El cliente vuelve a la entrada de SU agencia, no a la web de Funnyleads.
    const back = clientLogin ? await clientLogoutPath() : "/";
    await signOut();
    navigate(back);
  };

  // Barra flotante clara (12-11-2026): una "píldora" blanca con sombra violeta, por encima del menú
  // lateral. Alto en --topbar-h (index.css); en iOS crece con el área segura.
  const topNav = TOP_NAV.filter((n) => !allowed || allowed.length === 0 || allowed.includes(n.to));
  const isActive = (to: string) => location.pathname === to || location.pathname.startsWith(to + "/");
  const notifBody = (<>
            <div className="space-y-4">
              {planAlert && planAlertText && (
                <Link to="/settings?tab=plan" className="block rounded-xl border border-[#F6D7A8] bg-[#FFF7EB] p-3 text-left transition-colors hover:bg-[#FFF1DC] dark:border-warning/40 dark:bg-warning/10">
                  <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-[#B45309] dark:text-warning">
                    <AlertTriangle className="h-3.5 w-3.5" /> Aviso de tu plan
                  </span>
                  <span className="mt-1 block text-[13.5px] font-semibold text-foreground">{planAlertText.title}</span>
                  <span className="mt-0.5 block text-[12.5px] text-muted-foreground">{planAlertText.text}</span>
                  <span className="mt-1.5 inline-block text-[12.5px] font-semibold text-primary">Mejorar plan →</span>
                </Link>
              )}
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">Sonido</span>
                <Button
                  variant={notifyEnabled ? "default" : "outline"}
                  size="sm"
                  className="h-7 text-xs"
                  onClick={handleToggle}
                >
                  {notifyEnabled ? "Activado" : "Desactivado"}
                </Button>
              </div>
              {notifyEnabled && (
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <Volume2 className="h-4 w-4 text-muted-foreground shrink-0" />
                    <Slider
                      min={0}
                      max={1}
                      step={0.05}
                      value={[volume]}
                      onValueChange={handleVolumeChange}
                      className="flex-1"
                    />
                  </div>
                  <p className="text-[11px] text-muted-foreground text-center">
                    Volumen: {Math.round(volume * 100)}%
                  </p>
                </div>
              )}

              {/* Push notifications */}
              {isPushSupported() && (
                <>
                  <div className="h-px bg-border" />
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <Smartphone className="h-4 w-4 text-muted-foreground" />
                      <span className="text-sm font-medium">Push</span>
                    </div>
                    <Button
                      variant={pushEnabled ? "default" : "outline"}
                      size="sm"
                      className="h-7 text-xs"
                      onClick={handlePushToggle}
                      disabled={pushLoading}
                    >
                      {pushLoading ? "..." : pushEnabled ? "Activado" : "Activar"}
                    </Button>
                  </div>
                  <p className="text-[10px] text-muted-foreground">
                    {pushEnabled
                      ? "Recibirás notificaciones aunque la app esté cerrada"
                      : "Activa para recibir alertas en tu dispositivo"}
                  </p>
                </>
              )}
            </div>
          </>);
  const accountBody = (<>
            <div className="border-b p-3.5">
              <p className="truncate text-[14px] font-semibold text-foreground">{profileData.full_name || "Sin nombre"}</p>
              <p className="truncate text-[12.5px] text-muted-foreground">{user?.email}</p>
              {clientLogin
                ? (profileData.company_name && <span className="mt-2 inline-flex items-center rounded-full bg-accent px-2 py-0.5 text-[10.5px] font-semibold text-accent-foreground">{profileData.company_name}</span>)
                : <span className="mt-2 inline-flex items-center rounded-full bg-accent px-2 py-0.5 text-[10.5px] font-semibold text-accent-foreground">Plan {currentPlanLabel}</span>}
            </div>
            {insideClient && (
              <div className="border-b bg-primary/5 px-3.5 py-2.5">
                <p className="text-[12px] text-muted-foreground">Estás dentro de</p>
                <p className="truncate text-[13.5px] font-semibold text-foreground">{insideClient.target.company || insideClient.target.email}</p>
                <button type="button" onClick={() => { setAccountMenuOpen(false); void returnToOwnAccount(); }}
                  className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-md border border-primary/30 bg-card px-2.5 py-1.5 text-[12.5px] font-semibold text-primary transition-colors hover:bg-primary/10">
                  <Undo2 className="h-3.5 w-3.5" /> Quitar y volver a mi cuenta
                </button>
              </div>
            )}
            <div className="p-1.5 text-[14px]">
              {switcherEnabled && (
                <button type="button" onClick={() => { setAccountMenuOpen(false); setSwitcherOpen(true); }}
                  className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 font-medium text-secondary-foreground transition-colors hover:bg-secondary hover:text-foreground">
                  <Building2 className="h-4 w-4 text-muted-foreground" /> {switcherAgencia ? "Entrar en un cliente" : "Clientes"}
                </button>
              )}
              <Link to="/settings" className="flex items-center gap-2.5 rounded-md px-2.5 py-2 font-medium text-secondary-foreground transition-colors hover:bg-secondary hover:text-foreground">
                <Settings className="h-4 w-4 text-muted-foreground" /> Configuración
              </Link>
              {clientLogin && (
                <button type="button" onClick={() => { setAccountMenuOpen(false); window.dispatchEvent(new Event(CLIENT_WELCOME_EVENT)); }}
                  className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 font-medium text-secondary-foreground transition-colors hover:bg-secondary hover:text-foreground">
                  <PlayCircle className="h-4 w-4 text-muted-foreground" /> Ver la bienvenida
                </button>
              )}
              {tourReplay && !clientLogin && (
                <button type="button" onClick={() => { setAccountMenuOpen(false); openTour(); }}
                  className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 font-medium text-secondary-foreground transition-colors hover:bg-secondary hover:text-foreground">
                  <PlayCircle className="h-4 w-4 text-muted-foreground" /> Ver el tutorial
                </button>
              )}
              {!clientLogin && (
                <a href="mailto:support@onepulso.online" className="flex items-center gap-2.5 rounded-md px-2.5 py-2 font-medium text-secondary-foreground transition-colors hover:bg-secondary hover:text-foreground">
                  <LifeBuoy className="h-4 w-4 text-muted-foreground" /> Ayuda
                </a>
              )}
              <button type="button" onClick={handleSignOut} className="flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 font-medium text-secondary-foreground transition-colors hover:bg-destructive/10 hover:text-destructive">
                <LogOut className="h-4 w-4" /> {insideClient ? "Salir del cliente" : "Cerrar sesión"}
              </button>
            </div>
          </>);
  const avatarSrc = profileData.avatar_url || `https://api.dicebear.com/9.x/notionists/svg?seed=${encodeURIComponent(user?.email || 'user')}&backgroundColor=b6e3f4`;

  /* Pie del menú lateral (diseño «Funnyleads rebranding», 18-12-2026): en escritorio no hay barra
     superior; los créditos van en la tarjeta gris del diseño y la cuenta (avisos, modo noche, ayuda,
     salir) en una fila con el avatar. Las tiendas y el cambio de cuenta siguen montados aquí. */
  if (variant === "footer") {
    const credits = creditStatus?.free ? "∞" : compactNum(creditStatus?.credits ?? 0);
    return (
      <div className={collapsed ? "flex flex-col items-center gap-2" : "space-y-2"}>
        {!clientLogin && (collapsed ? (
          <button type="button" onClick={() => setCreditStoreOpen(true)} title={`${credits} créditos`} aria-label={`Créditos: ${credits}. Comprar créditos`} className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#EFEFF1] dark:bg-card">
            <CreditRing />
          </button>
        ) : (
          <button type="button" onClick={() => setCreditStoreOpen(true)} aria-label={`Créditos: ${credits}. Comprar créditos`}
            className="flex w-full items-center gap-3 rounded-[14px] bg-[#EFEFF1] px-3.5 py-3 text-left transition-colors hover:bg-[#E8E8EC] dark:bg-card dark:hover:bg-secondary">
            <span className="min-w-0 flex-1">
              <span className="block text-[14px] font-semibold text-foreground">{credits} créditos</span>
              <span role="button" tabIndex={0} title="Monedas · verificar correos y personalizar con IA" onClick={(e) => { e.stopPropagation(); setCoinStoreOpen(true); }} onKeyDown={(e) => { if (e.key === "Enter") { e.stopPropagation(); setCoinStoreOpen(true); } }} className="block text-[13px] text-muted-foreground hover:text-primary">
                {isTrialing && trialDaysLeft !== null ? (trialDaysLeft === 0 ? "La prueba acaba hoy" : `Prueba: quedan ${trialDaysLeft} días`) : `${coinDisplay} monedas`}
              </span>
            </span>
            <CreditRing />
          </button>
        ))}
        <div className={collapsed ? "flex flex-col items-center gap-1" : "flex items-center gap-0.5"}>
          <Popover open={accountMenuOpen} onOpenChange={setAccountMenuOpen}>
            <PopoverTrigger asChild>
              <button type="button" aria-label="Cuenta" className={collapsed ? "rounded-full p-0.5 hover:bg-white" : "flex min-w-0 flex-1 items-center gap-2 rounded-[10px] px-1.5 py-1.5 text-left transition-colors hover:bg-white/70 dark:hover:bg-card/60"}>
                <Avatar className="h-7 w-7 shrink-0">
                  <AvatarImage src={avatarSrc} />
                  <AvatarFallback className="bg-primary/10 text-xs font-bold text-primary">{(profileData.full_name || user?.email || "U").charAt(0).toUpperCase()}</AvatarFallback>
                </Avatar>
                {!collapsed && <span className="min-w-0 flex-1 truncate text-[13.5px] font-semibold text-foreground">{profileData.full_name || user?.email || "Mi cuenta"}</span>}
                {!collapsed && <ChevronDown className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />}
              </button>
            </PopoverTrigger>
            <PopoverContent className="w-64 p-0" side="top" align="start">{accountBody}</PopoverContent>
          </Popover>
          <Popover>
            <PopoverTrigger asChild>
              <button type="button" aria-label="Notificaciones" className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-white hover:text-foreground dark:hover:bg-card">
                {notifyEnabled ? <Bell className="h-4 w-4" /> : <BellOff className="h-4 w-4" />}
                {planAlert && <span className="absolute right-1 top-1 h-2 w-2 rounded-full bg-[#F43F5E]" />}
              </button>
            </PopoverTrigger>
            <PopoverContent className="w-72 p-4" side="top" align="start">{notifBody}</PopoverContent>
          </Popover>
          <button type="button" onClick={toggleTheme} title={theme === "dark" ? "Modo claro" : "Modo noche"} aria-label={theme === "dark" ? "Modo claro" : "Modo noche"}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-white hover:text-foreground dark:hover:bg-card">
            {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          </button>
        </div>
        {!clientLogin && <>
          <CreditStore open={creditStoreOpen} onOpenChange={(v) => { setCreditStoreOpen(v); if (!v) setCreditReturn(false); }} status={creditStatus} refresh={refreshCredits} waitingFromReturn={creditReturn} />
          <CoinStore open={coinStoreOpen} onOpenChange={(v) => { setCoinStoreOpen(v); if (!v) setCoinReturn(false); }} status={coinStatus} refresh={refreshCoins} waitingFromReturn={coinReturn} />
        </>}
        {switcherEnabled && <AccountSwitcherDialog open={switcherOpen} onOpenChange={setSwitcherOpen} current={insideClient} agencia={switcherAgencia} />}
      </div>
    );
  }

  return (
    <header className="topbar-float fixed inset-x-0 top-0 z-50 h-[calc(var(--topbar-h)+env(safe-area-inset-top))] px-2 pb-1.5 pt-[calc(env(safe-area-inset-top)+8px)] text-[15px] font-medium md:px-4">
      <div className="topbar-pill relative flex h-full items-center justify-between gap-2 overflow-hidden rounded-[22px] border border-[#ebe8f8] bg-white/90 px-2 shadow-[0_14px_34px_-18px_rgba(110,88,241,.45),0_2px_6px_rgba(16,24,64,.04)] backdrop-blur-xl dark:border-border dark:bg-card/90 md:gap-3 md:px-3">
      <span className="topbar-wave pointer-events-none absolute inset-y-0 right-[18%] hidden w-[420px] lg:block" aria-hidden="true" />
      <div className="relative flex min-w-0 flex-1 items-center gap-1.5 md:gap-2.5">
        {isMobile ? (
          <button type="button" onClick={onMenuToggle} aria-label="Abrir menú" className={TOPBAR_ICON}>
            <Menu className="h-5 w-5" />
          </button>
        ) : (
          <button type="button" onClick={onToggleCollapse} aria-label={collapsed ? "Expandir menú" : "Plegar menú"} title={collapsed ? "Expandir menú" : "Plegar menú"} className={TOPBAR_ICON}>
            {collapsed ? <PanelLeftOpen className="h-[18px] w-[18px]" /> : <PanelLeftClose className="h-[18px] w-[18px]" />}
          </button>
        )}
        <Link to="/dashboard" className="flex shrink-0 items-center gap-2.5" aria-label="Ir al panel">
          {clientLogin ? (
            <CoBrand
              tone="dark"
              agency={agencyBrand}
              client={{ name: profileData.company_name || "Tu empresa", logo: profileData.logo_url, color: profileData.brand_color }}
            />
          ) : profileData.logo_url ? (
            <span className="flex h-8 items-center rounded-md bg-white px-2 shadow-rest">
              <img src={profileData.logo_url} alt={profileData.company_name || "Logo"} className="h-5 max-w-[120px] object-contain" />
            </span>
          ) : (
            <>
              <SparkMark size={40} boxed />
              <Wordmark className="hidden h-[22px] sm:inline-block" colorClassName="text-[#0b1040] dark:text-white" />
            </>
          )}
        </Link>
        {!isMobile && topNav.length > 0 && (
          <>
            <span className="mx-1 hidden h-7 w-px shrink-0 bg-[#e6e3f3] dark:bg-border 2xl:block" aria-hidden="true" />
            <nav aria-label="Accesos rápidos" className="hidden shrink-0 items-center gap-0.5 2xl:flex">
              {topNav.map(({ to, label, icon: Icon }) => {
                const on = isActive(to);
                return (
                  <Link
                    key={to}
                    to={to}
                    onMouseEnter={() => prefetchRoute(to)}
                    aria-current={on ? "page" : undefined}
                    className={`flex h-10 items-center gap-2 whitespace-nowrap rounded-xl px-3 text-[14.5px] font-semibold transition-colors ${on ? "bg-primary/10 text-primary" : "text-[#1b1f45] hover:bg-[#f5f3ff] hover:text-primary dark:text-foreground/85 dark:hover:bg-white/5"}`}
                  >
                    <Icon className={`h-[18px] w-[18px] ${on ? "" : "text-[#4b4f86] dark:text-muted-foreground"}`} strokeWidth={1.9} />
                    {label}
                  </Link>
                );
              })}
            </nav>
          </>
        )}
        {!isMobile && <span className="mx-1 hidden h-7 w-px shrink-0 bg-[#e6e3f3] dark:bg-border lg:block" aria-hidden="true" />}
        {!isMobile && <div className="hidden min-w-0 max-w-[400px] flex-1 lg:mr-2 lg:block"><GlobalSearch /></div>}
      </div>

      <div className="relative flex shrink-0 items-center gap-1 md:gap-1.5">
        {isTrialing && trialDaysLeft !== null && (
          <Badge
            variant="outline"
            className={`mr-1 gap-1.5 px-2 py-1 text-xs font-semibold md:px-3 md:text-[13px] ${
              trialDaysLeft < 1
                ? "border-red-300 bg-red-50 text-red-600 dark:border-red-500/40 dark:bg-red-500/15 dark:text-red-300"
                : "border-[#e3e0f5] bg-[#f6f4ff] text-[#4b3fc4] dark:border-white/15 dark:bg-white/10 dark:text-white/90"
            }`}
          >
            <Clock className="h-3 w-3 md:h-3.5 md:w-3.5" />
            {trialDaysLeft === 0 ? "Expira hoy" : `${trialDaysLeft}d`}
          </Badge>
        )}

        {canSeeAI && (
          <button
            type="button"
            onClick={() => openChatbot()}
            onMouseEnter={() => { void import("@/components/ColdEmailChatbot").catch(() => {}); }}
            className="topbar-ai ml-2 mr-1 hidden h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-4 text-[14px] font-semibold text-white shadow-[0_10px_22px_-10px_rgba(110,88,241,.8)] transition-all hover:-translate-y-px hover:brightness-110 active:translate-y-0 sm:inline-flex"
          >
            <Sparkles className="h-4 w-4" /> Pregunta a la IA
          </button>
        )}

        {/* Dark mode toggle */}
        <button
          type="button"
          onClick={toggleTheme}
          title={theme === "dark" ? "Modo claro" : "Modo noche"}
          aria-label={theme === "dark" ? "Modo claro" : "Modo noche"}
          className={TOPBAR_ICON}
        >
          {theme === "dark" ? <Sun className="h-[19px] w-[19px] text-amber-300" /> : <Moon className="h-[19px] w-[19px]" />}
        </button>

        {!clientLogin && (<>
        {/* Saldo (02-12-2026): créditos (dorados, procesar leads) y monedas (moradas, verificar y personalizar)
            en UNA pastilla de dos mitades, para no robar sitio al buscador. Cada mitad abre su tienda. */}
        <div className="hidden h-10 items-stretch overflow-hidden rounded-full border border-[#ebe8f8] bg-white text-[14px] font-semibold text-[#0b1040] shadow-[0_1px_2px_rgba(16,24,64,.05)] dark:border-border dark:bg-card dark:text-foreground sm:flex">
          <button type="button" onClick={() => setCreditStoreOpen(true)} title="Créditos · para procesar leads" aria-label={`Créditos: ${creditDisplay}. Comprar créditos`}
            className="flex items-center gap-1.5 bg-amber-50/80 pl-2 pr-2.5 transition-colors hover:bg-amber-100 dark:bg-amber-500/10 dark:hover:bg-amber-500/20">
            <img src={creditImg} alt="" className="h-6 w-6" /> {creditDisplay}
          </button>
          <span className="w-px bg-[#ebe8f8] dark:bg-border" aria-hidden="true" />
          <button type="button" onClick={() => setCoinStoreOpen(true)} title="Monedas · para verificar correos y personalizar con IA" aria-label={`Monedas: ${coinDisplay}. Abrir la tienda`}
            className="flex items-center gap-1.5 pl-2 pr-3 transition-colors hover:bg-violet-50 dark:hover:bg-white/5">
            <img src={coinImg} alt="" className="h-6 w-6" /> {coinDisplay}
          </button>
        </div>
        <CreditStore open={creditStoreOpen} onOpenChange={(v) => { setCreditStoreOpen(v); if (!v) setCreditReturn(false); }} status={creditStatus} refresh={refreshCredits} waitingFromReturn={creditReturn} />
        <button type="button" onClick={() => setCoinStoreOpen(true)} aria-label="Tienda de monedas" className={`${TOPBAR_ICON} sm:hidden`}>
          <img src={coinImg} alt="" className="h-6 w-6" />
        </button>
        <CoinStore open={coinStoreOpen} onOpenChange={(v) => { setCoinStoreOpen(v); if (!v) setCoinReturn(false); }} status={coinStatus} refresh={refreshCoins} waitingFromReturn={coinReturn} />
        </>)}

        {/* Notifications */}
        <Popover>
          <PopoverTrigger asChild>
            <Button variant="ghost" size="icon" className={TOPBAR_ICON} aria-label="Notificaciones">
              {notifyEnabled ? (
                <Bell className="!h-[19px] !w-[19px]" />
              ) : (
                <BellOff className="!h-[19px] !w-[19px] text-[#9aa0c4] dark:text-white/55" />
              )}
              {planAlert ? (
                <span className="absolute right-1.5 top-1.5 flex h-[15px] min-w-[15px] items-center justify-center rounded-full bg-[#F43F5E] px-1 text-[9.5px] font-bold text-white ring-2 ring-white dark:ring-card">1</span>
              ) : notifyEnabled && (
                <span className="absolute right-2 top-2 h-2.5 w-2.5 rounded-full bg-primary ring-2 ring-white dark:ring-card" />
              )}
            </Button>
          </PopoverTrigger>
          <PopoverContent className="w-72 p-4" align="end">{notifBody}</PopoverContent>
        </Popover>

        {/* Cuenta: avatar + desplegable, como en cualquier programa. */}
        <Popover open={accountMenuOpen} onOpenChange={setAccountMenuOpen}>
          <PopoverTrigger asChild>
            <button type="button" aria-label="Cuenta" className="ml-1 flex items-center gap-1.5 rounded-full py-0.5 pl-0.5 pr-2 transition-colors hover:bg-[#f3f1fd] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 dark:hover:bg-white/10">
              <span className="rounded-full border border-[#ebe8f8] bg-white p-[2px] shadow-[0_2px_6px_rgba(16,24,64,.08)] dark:border-border dark:bg-card"><Avatar className="h-9 w-9">
                <AvatarImage src={profileData.avatar_url || `https://api.dicebear.com/9.x/notionists/svg?seed=${encodeURIComponent(user?.email || 'user')}&backgroundColor=b6e3f4`} />
                <AvatarFallback className="bg-primary/10 text-sm font-bold text-primary">
                  {(profileData.full_name || user?.email || "U").charAt(0).toUpperCase()}
                </AvatarFallback>
              </Avatar></span>
              <ChevronDown className="hidden h-4 w-4 text-[#4b4f86] dark:text-white/70 sm:block" />
            </button>
          </PopoverTrigger>
          <PopoverContent className="w-64 p-0" align="end">{accountBody}</PopoverContent>
        </Popover>
        {switcherEnabled && <AccountSwitcherDialog open={switcherOpen} onOpenChange={setSwitcherOpen} current={insideClient} agencia={switcherAgencia} />}
      </div>
      </div>
    </header>
  );
}
