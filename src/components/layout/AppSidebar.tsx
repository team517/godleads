import { permisoDe } from "@/lib/route-alias";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { useState, useEffect } from "react";
import { openCreditStore, useCreditStatus } from "@/lib/credits";
import { fmtNum, openCoinStore, useCoinStatus } from "@/lib/coins";
import {
  type LucideIcon, LayoutDashboard, Globe, Mail, Send, Users, Contact, Inbox, BarChart3, Settings, LogOut, Home, BotMessageSquare, Shield, ShieldCheck, Sparkles, Rocket, Bot, Workflow, CalendarClock, Loader2, FileText, Building2, ChevronDown, Briefcase, X, UsersRound, CalendarHeart, GraduationCap, Linkedin, MessageCircle } from "lucide-react";
import { FunnyMark } from "@/components/brand/FunnyMark";
import { GlobalSearch } from "@/components/layout/GlobalSearch";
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
import { puedeVerIaMod } from "@/lib/ia-mod-view";
import { clearKeepSession } from "@/components/KeepSessionBanner";
import { prefetchRoute, prefetchAllRoutesOnIdle } from "@/lib/route-prefetch";

type NavEntry = { icon?: LucideIcon; d?: string; label: string; path: string; exact?: boolean };
type NavGroup = { id: string; title: string | null; items: NavEntry[]; collapsible?: boolean };

/* Menú del diseño «Funnyleads rebranding» (18-12-2026): Inicio · Actividad · Unibox, «Encontrar y
   enriquecer» y «Conectar y automatizar», con los mismos iconos de trazo del diseño (d = trazado SVG).
   Lo que el diseño no trae (buzones, personalización, clientes, administración…) sigue en «Más», con
   el mismo estilo, para no perder nada. */
const D = {
  inicio: "M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z",
  actividad: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2",
  ia: "M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8zM19 3v4M17 5h4",
  unibox: "M22 12h-6l-2 3h-4l-2-3H2M5.5 5h13L22 12v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6z",
  buscar: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-3.5-3.5",
  listas: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01",
  empresas: "M3 21h18M5 21V7l7-4 7 4v14M9 9h1M14 9h1M9 13h1M14 13h1M9 17h1M14 17h1",
  campanas: "M3 11l18-8-8 18-2-8z",
  agentes: "M5 8h14v12H5zM12 8V4M9 13h.01M15 13h.01M9 17h6",
  linkedin: "M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-4 0v7h-4v-7a6 6 0 0 1 6-6zM2 9h4v12H2zM4 2a2 2 0 1 1 0 4 2 2 0 0 1 0-4z",
  seguimiento: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M12 13v3l2 1",
  analitica: "M3 3v18h18M8 17V10M13 17V6M18 17v-4",
  correo: "M4 5h16a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM3 7l9 6 9-6",
};

/** «Buscar leads» lleva al buscador si la cuenta lo tiene; si no, a pedir leads (Procesar). */
export const BUSCADOR_PATH = "/leads/contactos?tab=buscar";

const NAV_GROUPS: NavGroup[] = [
  { id: "main", title: null, items: [
    { d: D.inicio, label: "Inicio", path: "/dashboard" },
    { d: D.ia, label: "Funny IA", path: "/ia" },
    { d: D.actividad, label: "Actividad", path: "/actividad" },
    { d: D.unibox, label: "Unibox", path: "/unibox" },
  ] },
  { id: "find", title: "Encontrar y enriquecer", items: [
    { d: D.buscar, label: "Buscar leads", path: BUSCADOR_PATH },
    { d: D.listas, label: "Listas", path: "/leads/contactos" },
    { d: D.empresas, label: "Empresas", path: "/empresas" },
  ] },
  { id: "engage", title: "Conectar y automatizar", items: [
    { d: D.campanas, label: "Campañas", path: "/campaigns" },
    { d: D.agentes, label: "Agentes IA", path: "/ai-prompts" },
    { d: D.linkedin, label: "LinkedIn", path: "/linkedin" },
    { d: D.seguimiento, label: "Seguimiento", path: "/seguimiento" },
    { d: D.correo, label: "Cuentas de correo", path: "/buzones" },
    { d: D.analitica, label: "Analítica", path: "/stats" },
  ] },
  { id: "more", title: "Más", collapsible: true, items: [
    { icon: Mail, label: "Cuentas email", path: "/email-accounts" },
    { icon: Users, label: "Pedidos de leads", path: "/leads", exact: true },
    { icon: ShieldCheck, label: "Entregabilidad", path: "/deliverability" },
    { icon: Sparkles, label: "Personalización", path: "/personalizacion" },
    { icon: Workflow, label: "Automatización", path: "/automatizacion" },
    { icon: Bot, label: "Modificaciones IA", path: "/modificaciones-ia" },
    { icon: FileText, label: "Copy", path: "/copy" },
    { icon: Globe, label: "Zapmail", path: "/zapmail" },
    { icon: Building2, label: "Clientes", path: "/clientes" },
    { icon: Briefcase, label: "Portal de Clientes", path: "/admin/clients" },
    { icon: UsersRound, label: "Mensajes", path: "/peticiones" },
    { icon: Rocket, label: "Onboarding", path: "/onboarding" },
    { icon: CalendarHeart, label: "Funny Team", path: "/funny-team" },
    { icon: GraduationCap, label: "Funny Pro", path: "/funny-pro" },
    { icon: Shield, label: "Panel Admin", path: "/admin", exact: true },
  ] },
];

/** El trazo de icono del diseño: 17 px, trazo 2, redondeado. */
function NavGlyph({ d, className }: { d: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <path d={d} />
    </svg>
  );
}

const GROUPS_KEY = "sidebarGroupsClosed";
const readClosedGroups = (): Record<string, boolean> => {
  try { return JSON.parse(localStorage.getItem(GROUPS_KEY) || '{"more":true}') || {}; } catch { return {}; }
};

interface AppSidebarProps {
  isMobile?: boolean;
  isOpen?: boolean;
  onClose?: () => void;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  /** El pie del menú (créditos y cuenta): lo pinta la barra de la cuenta (Topbar variant="footer"). */
  footer?: React.ReactNode;
}

export function AppSidebar({ isMobile, isOpen, onClose, collapsed, onToggleCollapse, footer }: AppSidebarProps) {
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
  const unreadCount = emailUnread + linkedInUnread;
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
    const permiso = permisoDe(path);
    if (allowedRoutes && !allowedRoutes.some((r) => permiso === r || permiso.startsWith(`${r}/`))) return false;
    if (path === "/clientes") return !isAgency;
    if (path === "/automatizacion") return canAutomation;
    // Copy (enviar el copy de las campañas a cada cliente): agencia — owner, managers (support@) y equipo@.
    if (path === "/copy") return isOwner || isManager || userEmail === "equipo@onepulso.online";
    if (path === "/seguimiento") return isOwner;
    // Zapmail (pasar dominios de IONOS a Zapmail): sólo hello@ y support@.
    if (path === "/zapmail") return canUseZapmail(userEmail);
    // LinkedIn (campañas sobre Unipile): de momento sólo hello@.
    if (path === "/linkedin") return canUseLinkedIn(userEmail, planTier);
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

  const handleNavClick = () => {
    if (isMobile && onClose) onClose();
  };

  const toggleGroup = (id: string) =>
    setClosedGroups((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      try { localStorage.setItem(GROUPS_KEY, JSON.stringify(next)); } catch { /* sin almacenamiento */ }
      return next;
    });

  // Diseño «Funnyleads rebranding» (18-12-2026): en escritorio el menú ocupa toda la altura (no hay
  // barra superior) con el logo arriba y la cuenta abajo. En móvil es un cajón con su cabecera.
  const sidebarClasses = cn(
    "fl-sidebar fixed left-0 top-0 z-40 flex h-[100dvh] flex-col text-sidebar-foreground transition-[transform,width] duration-200",
    isMobile ? "z-[60] w-[272px] shadow-modal" : collapsed ? "w-16" : "w-[248px]",
    isMobile && !isOpen && "-translate-x-full",
    isMobile && isOpen && "translate-x-0"
  );

  const canFind = isAdmin || !!profileData.lead_finder_enabled;
  const hrefOf = (item: NavEntry) => (item.path === BUSCADOR_PATH && !canFind ? "/leads" : item.path);
  const isActivePath = (item: NavEntry) => {
    const href = hrefOf(item);
    const [p, q] = href.split("?");
    if (p === "/leads/contactos") {
      const enBuscar = new URLSearchParams(location.search).get("tab") === "buscar";
      return location.pathname === p && (q ? enBuscar : !enBuscar);
    }
    if (href === "/leads" && item.path === BUSCADOR_PATH) return location.pathname === "/leads";
    if (item.path === "/leads" && !canFind) return false; // ya lo marca «Buscar leads»
    return item.exact ? location.pathname === p : location.pathname === p || location.pathname.startsWith(`${p}/`);
  };

  const NavItem = ({ item }: { item: NavEntry }) => {
    const isActive = isActivePath(item);
    const href = hrefOf(item);
    return (
      <Link
        to={href}
        onClick={handleNavClick}
        onMouseEnter={() => prefetchRoute(href.split("?")[0])}
        onFocus={() => prefetchRoute(href.split("?")[0])}
        title={collapsed ? item.label : undefined}
        aria-current={isActive ? "page" : undefined}
        className={cn("fl-nav-item group", collapsed && "mx-auto w-10 justify-center px-0", isActive && "fl-nav-item-on")}
      >
        {item.d ? <NavGlyph d={item.d} className="shrink-0" /> : item.icon ? <item.icon strokeWidth={2} className="h-[17px] w-[17px] shrink-0" /> : null}
        {!collapsed && <span className="min-w-0 flex-1 truncate">{item.label}</span>}
        {item.path === "/unibox" && unreadCount > 0 && (
          collapsed
            ? <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-primary ring-2 ring-sidebar" />
            : <span className="chip-pop fl-nav-badge">{unreadCount > 99 ? "99+" : unreadCount}</span>
        )}
        {item.path === "/personalizacion" && personalizing > 0 && (
          collapsed ? (
            <span className="live-dot absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-primary" />
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-1.5 py-0.5 text-[9.5px] font-bold text-primary">
              <Loader2 className="h-2.5 w-2.5 animate-spin" /> en curso
            </span>
          )
        )}
      </Link>
    );
  };

  const groups = NAV_GROUPS
    .map((g) => ({ ...g, items: g.items.filter((it) => canSee(it.path === BUSCADOR_PATH && !canFind ? "/leads" : it.path) && !(it.path === "/leads" && !canFind)) }))
    .filter((g) => g.items.length > 0);

  const brand = profileData.client_login_of
    ? <CoBrand tone="dark" agency={agencyBrand} client={{ name: profileData.company_name || "Tu empresa", logo: profileData.logo_url, color: profileData.brand_color }} />
    : profileData.logo_url
      ? <span className="flex h-8 items-center rounded-md bg-white px-2"><img src={profileData.logo_url} alt={profileData.company_name || "Logo"} className="h-5 max-w-[130px] object-contain" /></span>
      : <span className="flex items-center gap-2.5"><FunnyMark size={26} />{!collapsed && <span className="text-[17px] font-bold tracking-[-0.02em] text-foreground">Funnyleads</span>}</span>;

  return (
    <aside className={sidebarClasses} aria-label="Menú principal">
      <div className={cn("flex shrink-0 items-center gap-2.5 pt-[calc(16px+env(safe-area-inset-top))]", collapsed ? "flex-col px-2" : "px-[18px]")}>
        <Link to="/dashboard" onClick={handleNavClick} className="flex min-w-0 items-center" aria-label="Ir al inicio">{brand}</Link>
        {isMobile ? (
          <button onClick={onClose} aria-label="Cerrar menú" className="ml-auto flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-secondary hover:text-foreground">
            <X className="h-5 w-5" />
          </button>
        ) : onToggleCollapse && (
          <button type="button" onClick={onToggleCollapse} aria-label={collapsed ? "Expandir menú" : "Plegar menú"} title={collapsed ? "Expandir menú" : "Plegar menú"}
            className={cn("flex h-7 w-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground", !collapsed && "ml-auto")}>
            <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3" /><path d="M9 4v16" /></svg>
          </button>
        )}
      </div>

      {!collapsed && (
        <div className="mt-3.5 shrink-0 px-3" data-tour="sidebar-search">
          <GlobalSearch variant="sidebar" />
        </div>
      )}

      <nav className={cn("relative z-[1] mt-3 flex-1 overflow-y-auto overflow-x-hidden pb-3", collapsed ? "px-2" : "px-3")}>
        {groups.map((group) => {
          const hasActive = group.items.some(isActivePath);
          const open = collapsed || !group.collapsible || !closedGroups[group.id] || hasActive;
          return (
            <div key={group.id}>
              {group.title && !collapsed && (
                group.collapsible ? (
                  <button type="button" onClick={() => toggleGroup(group.id)} aria-expanded={open} className="fl-nav-section flex w-full items-center justify-between hover:text-foreground">
                    <span>{group.title}</span>
                    <ChevronDown className={cn("h-3.5 w-3.5 transition-transform duration-200", !open && "-rotate-90")} />
                  </button>
                ) : <div className="fl-nav-section">{group.title}</div>
              )}
              {collapsed && group.title && <div className="mx-auto my-2 h-px w-6 bg-sidebar-border" />}
              <div className="collapse-grid" data-open={open}>
                <div className="flex flex-col gap-0.5">
                  {group.items.map((item) => <NavItem key={item.path} item={item} />)}
                </div>
              </div>
            </div>
          );
        })}
      </nav>

      {/* Pie: créditos (la tarjeta del diseño) y la cuenta. */}
      <div className={cn("shrink-0 safe-area-bottom", collapsed ? "p-2" : "px-3 pb-3")}>
        {footer}
      </div>
    </aside>
  );
}
