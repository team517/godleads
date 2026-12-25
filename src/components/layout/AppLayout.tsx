import { permisoDe } from "@/lib/route-alias";
import { Outlet, Navigate, useLocation } from "react-router-dom";
import { AppSidebar } from "./AppSidebar";
import { Topbar } from "./Topbar";
import { MobileBottomNav } from "./MobileBottomNav";
import { Suspense, useEffect, useState } from "react";
import { useIsMobile } from "@/hooks/use-mobile";
import { KeepSessionBanner } from "@/components/KeepSessionBanner";
import { SessionExpiredBanner } from "@/components/SessionExpiredBanner";
import { useProfile } from "@/contexts/ProfileContext";
import { useAuth } from "@/contexts/AuthContext";
import { useUniboxUnreadWatcher } from "@/hooks/useUniboxUnreadWatcher";
import { PushPrompt } from "@/components/PushPrompt";
import { PlanUsageBanner } from "@/components/PlanUsageBanner";
import { DeferredExtras } from "@/components/layout/DeferredExtras";
import { useAgencyBrand } from "@/hooks/useAgencyBrand";
import { ensurePushSubscription } from "@/lib/push-notifications";
import { startVersionWatcher } from "@/lib/version-check";
import { brandStyleFor } from "@/lib/brandColor";
import { isInstalledApp, isPhoneDevice, mobileAppUrl, shouldOpenMobileApp, uniboxAllowed } from "@/lib/mobile-app";

/** Mientras baja el código de una sección, el menú sigue en su sitio: sólo espera el hueco de la página. */
const PageSpinner = () => (
  <div className="flex items-center justify-center py-20">
    <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
  </div>
);

export function AppLayout() {
  const isMobile = useIsMobile();
  const location = useLocation();
  const { profile } = useProfile();
  const { user } = useAuth();

  // Single owner of the realtime badge bump (see hook). Runs app-wide, once.
  useUniboxUnreadWatcher(user?.id);

  // Heals a "granted but undeliverable" push subscription (missing row / old VAPID key).
  // Never prompts: it is a no-op unless permission is already granted.
  useEffect(() => {
    // After every "Implementar" the open tab must pick up the new build by itself.
    startVersionWatcher();
    if (user?.id) void ensurePushSubscription(user.id);
  }, [user?.id]);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem("sidebarCollapsed") === "1");

  // Cuenta de un cliente: la pestaña del navegador lleva SU nombre, no el de Funnyleads.
  useEffect(() => {
    if (!profile.client_login_of || !profile.company_name) return;
    const name = profile.company_name;
    const apply = () => { if (!document.title.startsWith(name)) document.title = name; };
    apply();
    const obs = new MutationObserver(apply);
    const t = document.querySelector("title");
    if (t) obs.observe(t, { childList: true });
    return () => obs.disconnect();
  }, [profile.client_login_of, profile.company_name]);

  // Per-client branding: tint the accent color from brand_color. La cuenta de un cliente sin
  // color propio se pinta con el de SU agencia (nunca con el violeta de Funnyleads).
  const agencyBrand = useAgencyBrand();
  const brandHex = profile.brand_color || (profile.client_login_of ? agencyBrand?.color ?? null : null);
  const brandStyle = brandStyleFor(brandHex);

  // La marca se pone en <html>, no en el envoltorio: los diálogos, menús y avisos se pintan en
  // un portal FUERA de este árbol, y con la marca en un div interior salían con nuestro violeta
  // dentro de la cuenta de un cliente. Al salir del panel (o cambiar de cuenta) se retira.
  useEffect(() => {
    const root = document.documentElement;
    const vars = (brandStyle || {}) as Record<string, string>;
    const keys = Object.keys(vars);
    if (keys.length === 0) return;
    keys.forEach((k) => root.style.setProperty(k, vars[k]));
    root.setAttribute("data-brand", "");
    return () => {
      keys.forEach((k) => root.style.removeProperty(k));
      root.removeAttribute("data-brand");
    };
    // brand_color es lo único de lo que depende brandStyle.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brandHex]);

  // La cuenta de un cliente usa el MISMO envoltorio que cualquier otra: barra
  // lateral, barra superior y navegación inferior. Lo que ve dentro lo deciden sus
  // `allowed_routes` (las escribe el servidor), no una excusa de interfaz.

  // Access control: a client (allowed_routes set) can't reach a disallowed route by URL.
  const allowed = profile.allowed_routes;
  const restricted = !!allowed && allowed.length > 0;
  const pathAllowed = !restricted
    || location.pathname === "/"
    || location.pathname.startsWith("/settings")
    || allowed!.some((r) => permisoDe(location.pathname).startsWith(r));

  const toggleCollapsed = () =>
    setCollapsed((c) => {
      const next = !c;
      localStorage.setItem("sidebarCollapsed", next ? "1" : "0");
      return next;
    });

  const isCollapsed = !isMobile && collapsed;

  // La animación de entrada se dispara al cambiar de SECCIÓN (primer tramo de la ruta), no en
  // cada sub-ruta: así una página no se remonta al moverse por dentro de sí misma.
  const section = location.pathname.split("/")[1] || "";

  // En el teléfono la Unibox es la app del móvil (/m); con la app instalada, todo lo es.
  if (shouldOpenMobileApp({
    pathname: location.pathname,
    phone: isPhoneDevice(),
    installed: isInstalledApp(),
    allowed: uniboxAllowed(profile.allowed_routes),
  })) {
    return <Navigate to={mobileAppUrl(location.search)} replace />;
  }

  return (
    <div className="min-h-screen bg-background">
      {/* Diseño «Funnyleads rebranding»: en escritorio no hay barra superior (todo va en el menú). */}
      {isMobile && (
        <Topbar
          onMenuToggle={() => setSidebarOpen(true)}
          isMobile={isMobile}
          collapsed={isCollapsed}
          onToggleCollapse={toggleCollapsed}
        />
      )}

      {/* Overlay for mobile */}
      {isMobile && sidebarOpen && (
        <div
          className="fixed inset-0 z-[55] bg-[#15113C]/45 backdrop-blur-[2px]"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <AppSidebar
        isMobile={isMobile}
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        collapsed={isCollapsed}
        onToggleCollapse={toggleCollapsed}
        footer={isMobile ? null : <Topbar variant="footer" collapsed={isCollapsed} />}
      />

      <div
        className={`flex min-h-screen flex-col pt-[calc(var(--topbar-h)+env(safe-area-inset-top))] transition-[margin] duration-200 ${
          isMobile ? "ml-0" : isCollapsed ? "ml-16" : "ml-[248px]"
        }`}
      >
        {/* El Unibox ocupa toda la pantalla (21-12-2026): márgenes mínimos en escritorio para que la
            bandeja llene el alto exacto de la ventana, sin que la página haga scroll. */}
        <main className={`relative z-[1] flex-1 ${isMobile ? "p-2.5 pb-[calc(5rem+env(safe-area-inset-bottom))]" : section === "unibox" ? "p-3" : "px-8 py-7"}`}>
          {/* Aviso del 80 / 95 / 100 % de los envíos del mes (sólo el dueño del plan). */}
          <PlanUsageBanner />
          {pathAllowed
            ? <Suspense fallback={<PageSpinner />}><div key={section} className="page-enter"><Outlet /></div></Suspense>
            : <Navigate to={allowed![0]} replace />}
        </main>
      </div>

      {isMobile && <MobileBottomNav />}

      <KeepSessionBanner />
      {/* Token caducado: se dice en vez de enseñar listas vacías. */}
      <SessionExpiredBanner />
      <PushPrompt />
      <DeferredExtras />
    </div>
  );
}
