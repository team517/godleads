import { Link, useLocation, useNavigate } from "react-router-dom";
import { useState, useEffect } from "react";
import creditImg from "@/assets/credit-coin.webp";
import { openCreditStore, useCreditStatus } from "@/lib/credits";
import { fmtNum, openCoinStore, useCoinStatus } from "@/lib/coins";
import coinSmImg from "@/assets/coin-funny-sm.webp";
import {
  type LucideIcon, LayoutDashboard, Globe, Mail, Send, Users, Contact, Inbox, BarChart3, Settings, LogOut, Home, BotMessageSquare, Shield, ShieldCheck, Sparkles, Rocket, Bot, Workflow, CalendarClock, Loader2, FileText, Building2, ChevronDown, Briefcase, X, UsersRound, CalendarHeart, GraduationCap, Linkedin, MessageCircle } from "lucide-react";
import { Wordmark } from "@/components/Wordmark";
import { SparkMark } from "@/components/SparkMark";
import { CoBrand } from "@/components/clients/CoBrand";
import { useAgencyBrand } from "@/hooks/useAgencyBrand";
import { cn } from "@/lib/utils";
import { useAuth } from "@/contexts/AuthContext";
import { useProfile } from "@/contexts/ProfileContext";
import { useSubscription } from "@/contexts/SubscriptionContext";
import { supabase } from "@/integrations/supabase/client";
import { readCachedUniboxUnread, subscribeUniboxUnread } from "@/lib/uniboxBadge";
import { canUseFunnyTeam, isAgencyAccount } from "@/lib/access";
import { canUseZapmail } from "@/lib/zapmail";
import { canUseLinkedIn } from "@/lib/linkedin";
import { useLinkedInUnread } from "@/lib/linkedin-unread";
import { useWhatsAppUnread } from "@/lib/whatsapp-unread";
import { puedeVerIaMod } from "@/lib/ia-mod-view";
import { clearKeepSession } from "@/components/KeepSessionBanner";
import { prefetchRoute, prefetchAllRoutesOnIdle } from "@/lib/route-prefetch";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

type NavEntry = { icon: LucideIcon; label: string; path: string; exact?: boolean };
type NavGroup = { id: string; title: string | null; items: NavEntry[] };

// El menú se agrupa por lo que se hace, no por "principal / herramientas": cada sección se
// pliega por su cuenta y recuerda su estado, como en cualquier programa de escritorio.
const NAV_GROUPS: NavGroup[] = [
  { id: "main", title: null, items: [
    { icon: LayoutDashboard, label: "Dashboard", path: "/dashboard" },
    { icon: Send, label: "Campañas", path: "/campaigns" },
    { icon: Linkedin, label: "LinkedIn", path: "/linkedin" },
    { icon: MessageCircle, label: "WhatsApp", path: "/whatsapp" },
    { icon: Inbox, label: "Unibox", path: "/unibox" },
    { icon: Mail, label: "Cuentas Email", path: "/email-accounts" },
    { icon: Users, label: "Leads", path: "/leads", exact: true },
    { icon: Contact, label: "Contactos", path: "/leads/contactos" },
  ] },
  { id: "ai", title: "Equipo IA", items: [
    { icon: Sparkles, label: "Personalización", path: "/personalizacion" },
    { icon: BotMessageSquare, label: "Agentes", path: "/ai-prompts" },
    { icon: Workflow, label: "Automatización", path: "/automatizacion" },
    { icon: Bot, label: "Modificaciones IA", path: "/modificaciones-ia" },
    { icon: FileText, label: "Copy", path: "/copy" },
  ] },
  { id: "health", title: "Salud de envío", items: [
    { icon: ShieldCheck, label: "Entregabilidad", path: "/deliverability" },
    { icon: Globe, label: "Zapmail", path: "/zapmail" },
  ] },
  { id: "clients", title: "Clientes", items: [
    { icon: Building2, label: "Clientes", path: "/clientes" },
    { icon: Briefcase, label: "Portal de Clientes", path: "/admin/clients" },
    { icon: UsersRound, label: "Mensajes", path: "/peticiones" },
    { icon: Rocket, label: "Onboarding", path: "/onboarding" },
    { icon: CalendarClock, label: "Seguimiento", path: "/seguimiento" },
  ] },
  { id: "support", title: "Soporte", items: [
    { icon: CalendarHeart, label: "Funny Team", path: "/funny-team" },
    { icon: GraduationCap, label: "Funny Pro", path: "/funny-pro" },
  ] },
  { id: "perf", title: "Rendimiento", items: [
    { icon: BarChart3, label: "Estadísticas", path: "/stats" },
  ] },
  { id: "admin", title: "Admin", items: [
    { icon: Shield, label: "Panel Admin", path: "/admin", exact: true },
  ] },
];

const GROUPS_KEY = "sidebarGroupsClosed";
const readClosedGroups = (): Record<string, boolean> => {
  try { return JSON.parse(localStorage.getItem(GROUPS_KEY) || "{}") || {}; } catch { return {}; }
};

interface AppSidebarProps {
  isMobile?: boolean;
  isOpen?: boolean;
  onClose?: () => void;
  collapsed?: boolean;
}

export function AppSidebar({ isMobile, isOpen, onClose, collapsed }: AppSidebarProps) {
  const location = useLocation();
  const { signOut, user } = useAuth();
  const { profile: profileData } = useProfile();
  const agencyBrand = useAgencyBrand();
  const navigate = useNavigate();
  // Real relevant-unread count, published by the Unibox (matches what it shows).
  // Counting raw unread rows here showed a fake "99+" of warm-up noise.
  const [emailUnread, setUnreadCount] = useState(readCachedUniboxUnread());
  // The role was already read at boot by SubscriptionContext: no second user_roles query here.
  const { isAdmin, status: subStatus, tier: planTier } = useSubscription();
  // El número de la Unibox incluye las conversaciones de LinkedIn sin leer (apartado LinkedIn).
  const linkedInUnread = useLinkedInUnread(canUseLinkedIn(user?.email, planTier));
  // …y las de WhatsApp (apartado WhatsApp de la Unibox).
  const whatsAppUnread = useWhatsAppUnread(canUseLinkedIn(user?.email, planTier));
  const unreadCount = emailUnread + linkedInUnread + whatsAppUnread;
  // How many personalization jobs are generating right now → shows an "en curso" badge on the
  // Personalización item from ANY screen, so you always know a batch is still running.
  const [personalizing, setPersonalizing] = useState(0);
  const [closedGroups, setClosedGroups] = useState<Record<string, boolean>>(readClosedGroups);
  const isManager = !!profileData.is_client_manager;
  const allowedRoutes = profileData.allowed_routes;
  const { status: creditStatus } = useCreditStatus(!!user && !profileData.client_login_of);
  const { status: coinStatus } = useCoinStatus(!!user && !profileData.client_login_of);
  // Owner-only agency tools — never shown to clients/managers.
  const userEmail = (user?.email || "").toLowerCase();
  const isOwner = userEmail === "hello@onepulso.blog";
  // Automatización access: the owner PLUS equipo@onepulso.online (granted same access as support@
  // plus Automatización). Seguimiento stays owner-only.
  const canAutomation = isOwner || userEmail === "equipo@onepulso.online";
  // "Clientes" (gestión de clientes del usuario de pago) NO es para la agencia:
  // support@/equipo@/propietario/gestores tienen su propio Portal de Clientes.
  const isAgency = isAgencyAccount(userEmail, isManager) || isAdmin;

  /** Quién ve cada entrada. Las mismas reglas de siempre, en un solo sitio. */
  const canSee = (path: string): boolean => {
    // Admin / gestión: por rol, no por allowed_routes (un cliente nunca los tiene).
    if (path === "/admin") return isAdmin;
    if (path === "/admin/clients") return isAdmin || isManager;
    // Peticiones del chat (hablar con el equipo): la agencia (hello@, support@, equipo@, gestores, admins).
    if (path === "/peticiones") return isAgency;
    // Funny Team (reservar reunión con el equipo): clientes nuevos con suscripción activa o en prueba,
    // y el equipo. Los clientes del portal de la agencia no.
    if (path === "/funny-team") return canUseFunnyTeam(subStatus, isAgency);
    // Funny Pro (formación 1:1 de pago): quien ve Funny Team.
    if (path === "/funny-pro") return canUseFunnyTeam(subStatus, isAgency);
    // Una ruta hija (/leads/contactos) vale si su sección (/leads) está permitida.
    if (allowedRoutes && !allowedRoutes.some((r) => path === r || path.startsWith(`${r}/`))) return false;
    if (path === "/clientes") return !isAgency;
    if (path === "/automatizacion") return canAutomation;
    // Copy (enviar el copy de las campañas a cada cliente): agencia — owner, managers (support@) y equipo@.
    if (path === "/copy") return isOwner || isManager || userEmail === "equipo@onepulso.online";
    if (path === "/seguimiento") return isOwner;
    // Zapmail (pasar dominios de IONOS a Zapmail): sólo hello@ y support@.
    if (path === "/zapmail") return canUseZapmail(userEmail);
    // LinkedIn (campañas sobre Unipile): de momento sólo hello@.
    if (path === "/linkedin") return canUseLinkedIn(userEmail, planTier);
    // WhatsApp (campañas sobre Unipile): las mismas cuentas que LinkedIn.
    if (path === "/whatsapp") return canUseLinkedIn(userEmail, planTier);
    // Onboarding: the owner AND client-managers (e.g. support@).
    if (path === "/onboarding") return isOwner || isManager;
    // Modificaciones IA (chat sobre la cuenta de un cliente): sólo hello@, support@ y equipo@.
    if (path === "/modificaciones-ia") return puedeVerIaMod(userEmail);
    return true;
  };

  useEffect(() => {
    setUnreadCount(readCachedUniboxUnread());
    return subscribeUniboxUnread(setUnreadCount);
  }, []);

  // Poll for a personalization job in progress (light head+count). Only runs when the user can
  // actually see the Personalización item. It is only a badge: it does NOT re-query on every
  // screen change (that was one more request on every navigation); the minute poll is enough.
  useEffect(() => {
    if (!user) return;
    if (allowedRoutes && !allowedRoutes.includes("/personalizacion")) return;
    let alive = true;
    const check = async () => {
      const { count } = await (supabase as any)
        .from("personalization_csv_jobs")
        .select("id", { count: "exact", head: true })
        .eq("user_id", user.id)
        .in("status", ["pending", "running"]);
      if (alive) setPersonalizing(count || 0);
    };
    check();
    // Cada minuto, y sólo con la pestaña a la vista: antes era cada 15 s en TODAS las pantallas,
    // una petición constante de fondo para un contador que rara vez cambia.
    const t = setInterval(() => { if (!document.hidden) check(); }, 60_000);
    return () => { alive = false; clearInterval(t); };
  }, [user, allowedRoutes]);

  // Prefetch the common route chunks in the background, a few seconds after first render
  // (never on phones / data-saver — see route-prefetch.ts).
  useEffect(() => { prefetchAllRoutesOnIdle(); }, []);

  const handleSoftExit = () => {
    // Just navigate away without destroying the session
    navigate("/");
  };

  const handleSignOut = async () => {
    clearKeepSession();
    await signOut();
    navigate("/");
  };

  const handleNavClick = () => {
    if (isMobile && onClose) onClose();
  };

  const toggleGroup = (id: string) =>
    setClosedGroups((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      try { localStorage.setItem(GROUPS_KEY, JSON.stringify(next)); } catch { /* sin almacenamiento */ }
      return next;
    });

  const isActivePath = (item: NavEntry) =>
    item.exact ? location.pathname === item.path : location.pathname.startsWith(item.path);

  // En escritorio el menú vive DEBAJO de la barra superior (que va a todo el ancho). En móvil
  // es un cajón que la tapa, con su propia cabecera para cerrarlo.
  const sidebarClasses = cn(
    "soft-sidebar fixed left-0 z-40 flex flex-col text-sidebar-foreground transition-[transform,width] duration-200",
    isMobile
      ? "top-0 z-[60] h-[100dvh] w-[272px] shadow-modal"
      : "top-[calc(var(--topbar-h)+env(safe-area-inset-top))] h-[calc(100dvh-var(--topbar-h)-env(safe-area-inset-top))]",
    !isMobile && (collapsed ? "w-16" : "w-[270px]"),
    isMobile && !isOpen && "-translate-x-full",
    isMobile && isOpen && "translate-x-0"
  );

  const NavItem = ({ item }: { item: NavEntry }) => {
    const isActive = isActivePath(item);
    return (
      <Link
        to={item.path}
        onClick={handleNavClick}
        onMouseEnter={() => prefetchRoute(item.path)}
        onFocus={() => prefetchRoute(item.path)}
        title={collapsed ? item.label : undefined}
        aria-current={isActive ? "page" : undefined}
        className={cn(
          "soft-nav-item group",
          collapsed && "mx-auto w-10 justify-center px-0",
          isActive && "soft-nav-item-on",
        )}
      >
        <span className={cn("soft-nav-icon shrink-0", collapsed && "mr-0")}>
          <item.icon strokeWidth={1.8} className="h-[19px] w-[19px]" />
        </span>
        {!collapsed && <span className="truncate">{item.label}</span>}
        {item.path === "/unibox" && unreadCount > 0 && (
          collapsed ? (
            <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-destructive ring-2 ring-sidebar" />
          ) : (
            <span className="chip-pop soft-nav-badge ml-auto">
              {unreadCount > 99 ? "99+" : unreadCount}
            </span>
          )
        )}
        {item.path === "/personalizacion" && personalizing > 0 && (
          collapsed ? (
            <span className="live-dot absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-primary" />
          ) : (
            <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-primary/10 px-1.5 py-0.5 text-[9.5px] font-bold text-primary">
              <Loader2 className="h-2.5 w-2.5 animate-spin" /> en curso
            </span>
          )
        )}
      </Link>
    );
  };

  const groups = NAV_GROUPS
    .map((g) => ({ ...g, items: g.items.filter((it) => canSee(it.path)) }))
    .filter((g) => g.items.length > 0);

  const utilBtn = "flex h-8 flex-1 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-card hover:text-foreground hover:shadow-rest";

  return (
    <aside className={sidebarClasses} aria-label="Menú principal">
      {/* Cajón móvil: cabecera propia (la barra superior queda debajo). */}
      {isMobile && (
        <div className="flex h-[calc(3.5rem+env(safe-area-inset-top))] shrink-0 items-center justify-between border-b border-[#ebe8f8] bg-white px-4 pt-[env(safe-area-inset-top)] dark:border-border dark:bg-card">
          {profileData.client_login_of
            ? <CoBrand tone="dark" agency={agencyBrand} client={{ name: profileData.company_name || "Tu empresa", logo: profileData.logo_url, color: profileData.brand_color }} />
            : profileData.logo_url
              ? <span className="flex h-8 items-center rounded-md bg-white px-2"><img src={profileData.logo_url} alt={profileData.company_name || "Logo"} className="h-5 max-w-[130px] object-contain" /></span>
              : <span className="flex items-center gap-2.5"><SparkMark size={28} variant="star" /><Wordmark className="h-[20px]" colorClassName="text-[#0b1040] dark:text-white" /></span>}
          <button onClick={onClose} aria-label="Cerrar menú" className="flex h-9 w-9 items-center justify-center rounded-full text-[#3b3f6b] hover:bg-[#f3f1fd] hover:text-primary dark:text-white/80 dark:hover:bg-white/10">
            <X className="h-5 w-5" />
          </button>
        </div>
      )}

      <nav className={cn("relative z-[1] flex-1 overflow-y-auto overflow-x-hidden py-[18px]", collapsed ? "px-2" : "px-3.5")}>
        {groups.map((group, gi) => {
          // Una sección plegada no esconde la pantalla en la que estás.
          const hasActive = group.items.some(isActivePath);
          const open = collapsed || !group.title || !closedGroups[group.id] || hasActive;
          return (
            <div key={group.id} className={cn(gi > 0 && "mt-3.5 border-t border-[rgba(116,128,180,.12)] pt-3.5 dark:border-sidebar-border/70")}>
              {group.title && !collapsed && (
                <button type="button" onClick={() => toggleGroup(group.id)} aria-expanded={open} className="soft-nav-section">
                  <span>{group.title}</span>
                  <span className="soft-nav-arrow">
                    <ChevronDown className={cn("h-3.5 w-3.5 transition-transform duration-200", !open && "-rotate-90")} />
                  </span>
                </button>
              )}
              <div className="collapse-grid" data-open={open}>
                <div className="flex flex-col gap-1">
                  {group.items.map((item) => <NavItem key={item.path} item={item} />)}
                </div>
              </div>
            </div>
          );
        })}
      </nav>

      {/* Pie: cuenta + fila de utilidades en una sola pieza, como en un programa de escritorio. */}
      <div className={cn("shrink-0 border-t border-sidebar-border/70 safe-area-bottom", collapsed ? "p-2" : "p-3")}>
        {/* Saldos (02-12-2026), pequeño: créditos (dorados, para leads) y monedas (moradas, para IA y
            personalización). Cada fila abre su tienda. */}
        {!collapsed && !profileData.client_login_of && (
          <div className="mb-2 overflow-hidden rounded-xl border border-[#ebe8f8] bg-white text-[12.5px] dark:border-border dark:bg-card">
            {([
              { img: creditImg, label: "Créditos", hint: "para leads", value: creditStatus?.free ? "∞" : fmtNum(creditStatus?.credits ?? 0), open: openCreditStore, hover: "hover:bg-amber-50 dark:hover:bg-amber-500/10" },
              { img: coinSmImg, label: "Monedas", hint: "IA y personalización", value: coinStatus?.free || profileData.infiniteCoins ? "∞" : fmtNum(coinStatus?.coins ?? 0), open: openCoinStore, hover: "hover:bg-violet-50 dark:hover:bg-white/5" },
            ]).map((r, i) => (
              <button key={r.label} type="button" onClick={r.open} title={`${r.label} · ${r.hint}`}
                className={cn("flex w-full items-center gap-2 px-2.5 py-1.5 text-left transition-colors", r.hover, i > 0 && "border-t border-[#f1eff9] dark:border-border")}>
                <img src={r.img} alt="" className="h-[18px] w-[18px] shrink-0" />
                <span className="min-w-0 flex-1 truncate"><b className="font-semibold text-[#0b1040] dark:text-foreground">{r.label}</b> <span className="text-muted-foreground">· {r.hint}</span></span>
                <span className="shrink-0 font-bold tabular-nums text-[#0b1040] dark:text-foreground">{r.value}</span>
              </button>
            ))}
          </div>
        )}
        {!collapsed && (
          <Link
            to="/settings"
            onClick={handleNavClick}
            className="mb-2 flex items-center gap-2.5 rounded-md px-1.5 py-1.5 transition-colors hover:bg-sidebar-accent/70"
          >
            <Avatar className="h-8 w-8 shrink-0 ring-2 ring-primary/15">
              <AvatarImage src={profileData.avatar_url || `https://api.dicebear.com/9.x/notionists/svg?seed=${encodeURIComponent(user?.email || 'user')}&backgroundColor=b6e3f4,c0aede,d1f4a5,ffd5dc,ffdfbf`} />
              <AvatarFallback className="bg-primary/10 text-xs font-bold text-primary">
                {(profileData.full_name || user?.email || "U").charAt(0).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[13px] font-semibold text-foreground">{profileData.full_name || "Sin nombre"}</p>
              <p className="truncate text-[11.5px] text-muted-foreground">{user?.email}</p>
            </div>
          </Link>
        )}
        <div className={cn("flex gap-0.5 rounded-lg border border-sidebar-border/80 bg-secondary/70 p-0.5", collapsed && "flex-col")}>
          <Link
            to="/settings"
            onClick={handleNavClick}
            title="Configuración"
            aria-label="Configuración"
            className={cn(utilBtn, location.pathname.startsWith("/settings") && "bg-card text-primary shadow-rest")}
          >
            <Settings className="h-4 w-4" />
          </Link>
          {/* Home, no LogOut: "Salir" sólo vuelve al inicio sin cerrar la sesión. */}
          <button type="button" onClick={handleSoftExit} title="Salir al inicio (sin cerrar sesión)" aria-label="Salir al inicio" className={utilBtn}>
            <Home className="h-4 w-4" />
          </button>
          <button type="button" onClick={handleSignOut} title="Cerrar sesión" aria-label="Cerrar sesión" className={cn(utilBtn, "hover:!text-destructive")}>
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </aside>
  );
}
