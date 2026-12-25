import { ReactNode } from "react";
import { Navigate, useLocation } from "react-router-dom";
import { useAuth } from "@/contexts/AuthContext";
import { useSubscription } from "@/contexts/SubscriptionContext";
import { useProfile } from "@/contexts/ProfileContext";
import { PausedByAdminScreen } from "@/components/PausedByAdminScreen";
import { lazyWithRetry } from "@/lib/lazy-retry";
import { isAgencyAccount } from "@/lib/access";
import { useWelcomeGate } from "@/hooks/useWelcomeGate";
import { WELCOME_PATH, shouldShowWelcome } from "@/lib/first-run";
import { mobileAppAllowed } from "@/lib/mobile-app";
import { isImpersonating } from "@/lib/impersonation";

// Pantallas de alta y de cobro: traen el alta entera y la librería de animaciones. Bajan sólo si a la
// cuenta le toca verlas (el Suspense de App enseña el mismo círculo de carga mientras).
const TrialExpiredScreen = lazyWithRetry(() => import("@/components/TrialExpiredScreen").then((m) => ({ default: m.TrialExpiredScreen })));
const SubscriptionProblemScreen = lazyWithRetry(() => import("@/components/SubscriptionProblemScreen").then((m) => ({ default: m.SubscriptionProblemScreen })));
const ActivateTrialScreen = lazyWithRetry(() => import("@/components/signup/ActivateTrialScreen").then((m) => ({ default: m.ActivateTrialScreen })));

export function ProtectedRoute({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  const { loading: subLoading, trialExpired, subscribed, paymentProblem, needsCard, isAdmin } = useSubscription();
  const { profile, loading: profileLoading } = useProfile();
  const location = useLocation();
  const welcome = useWelcomeGate();

  if (loading || subLoading || profileLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    );
  }

  if (!user) return <Navigate to="/auth" replace />;

  // Todavía no se sabe si le toca la bienvenida: mejor esperar un instante que enseñarle el
  // panel y quitárselo. Con el dato en el navegador esto no llega ni a verse.
  if (welcome === "loading") {
    return (
      <div className="flex min-h-screen items-center justify-center">
        <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
      </div>
    );
  }

  // La cuenta de un cliente es una cuenta NORMAL de la plataforma: entra al mismo
  // producto, con sus propias campañas, buzones, leads y Unibox bajo su user_id
  // (RLS ya los aísla). Lo único que la acota son sus `allowed_routes`, que escribe
  // el servidor desde las secciones que le abre su dueño — ver más abajo.
  //
  // Nunca se topa con el muro de pago: paga su dueño. Eso lo garantiza
  // decideAccess (allowed_routes no vacío → "free", así que trialExpired es false);
  // está fijado en src/test/client-account-access.test.ts.

  // Alta con tarjeta (11-11-2026): un registro nuevo sin prueba con tarjeta ni plan no entra a nada
  // (ni a /settings): sólo ve "Activa tu plan". El acceso lo da el webhook de Stripe.
  if (needsCard && !subscribed) {
    return <ActivateTrialScreen />;
  }

  // Paywall: a NEW self-signup whose 5-day trial ended (and hasn't subscribed) must pay to continue.
  // Staff, admin-created clients, grandfathered accounts and subscribers never reach here — the
  // SubscriptionContext leaves trialExpired=false for all of them. /settings stays reachable so they
  // can manage their account. (subscribed is double-checked so a just-paid user is never blocked.)
  if (trialExpired && !subscribed && location.pathname !== "/settings") {
    return <TrialExpiredScreen />;
  }

  // Suscripción con problema (10-11-2026): impago → "no hemos podido cobrar"; terminada → elegir
  // plan. Sólo para registros de pago: el equipo y las cuentas gratis nunca tienen paymentProblem.
  if (paymentProblem && !subscribed && location.pathname !== "/settings") {
    return <SubscriptionProblemScreen kind={paymentProblem.kind} tier={paymentProblem.tier} lastPaymentError={paymentProblem.lastPaymentError} periodEnd={paymentProblem.periodEnd} />;
  }

  // Cuenta pausada por el administrador (03-11-2026): el cliente no entra a nada, ni a /settings.
  // El equipo (admin, gestores, support@…) nunca se bloquea a sí mismo.
  if (profile.paused_by_admin_at && !isAgencyAccount(user.email ?? null, !!profile.is_client_manager)) {
    return <PausedByAdminScreen reason={profile.paused_by_admin_reason} />;
  }


  // Primer acceso: antes que ninguna pantalla, la bienvenida (cuatro preguntas). Sólo la ve
  // quien nunca la ha hecho; las cuentas que ya existían se dieron por hechas al crear la tabla.
  if (!isImpersonating() && shouldShowWelcome({
        pathname: location.pathname,
        status: welcome,
        clientLogin: !!profile.client_login_of,
        trialExpired: trialExpired && !subscribed,
      })) {
    return <Navigate to={WELCOME_PATH} replace />;
  }

  // "Clientes" (gestión de clientes del usuario final) no es para la agencia:
  // support@, equipo@, el propietario y los gestores usan /admin/clients. Se
  // bloquea también por URL, no sólo se oculta del menú.
  // 18-12-2026: Clientes, Funny Team y Funny Pro quedan ocultos: solo admins, también por URL.
  // 22-12-2026: Reuniones (la página de reservas propia) también es solo de admins.
  if (!isAdmin && ["/clientes", "/funny-team", "/funny-pro", "/reuniones"].some((p) => location.pathname === p || location.pathname.startsWith(`${p}/`))) {
    return <Navigate to="/dashboard" replace />;
  }

  // Redirect restricted users to their first allowed route
  if (profile.allowed_routes && profile.allowed_routes.length > 0) {
    const currentPath = location.pathname;
    // /settings y la bienvenida están SIEMPRE permitidas: si no, un cliente con rutas
    // acotadas rebotaría entre su primera ruta y /bienvenida sin parar. La app del móvil (/m)
    // cuenta como la Unibox: si puede verla, puede abrirla en el teléfono (si no, el panel la
    // mandaba a /m y esto la devolvía a /unibox: otro bucle, el de la app instalada).
    const isAllowed = profile.allowed_routes.some(r => currentPath.startsWith(r))
      || currentPath === "/settings" || currentPath === WELCOME_PATH
      || mobileAppAllowed(currentPath, profile.allowed_routes);
    if (!isAllowed) {
      return <Navigate to={profile.allowed_routes[0]} replace />;
    }
  }

  return <>{children}</>;
}
