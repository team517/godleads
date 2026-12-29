import { Toaster } from "@/components/ui/toaster";
import { Toaster as Sonner } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { AuthProvider } from "@/contexts/AuthContext";
import { SubscriptionProvider } from "@/contexts/SubscriptionContext";
import { ProfileProvider } from "@/contexts/ProfileContext";
import { VerificationProvider } from "@/contexts/VerificationContext";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import { AppLayout } from "@/components/layout/AppLayout";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { ConfirmProvider } from "@/hooks/useConfirm";
import { Suspense } from "react";
import { lazyWithRetry } from "@/lib/lazy-retry";
import { ServiceWorkerBridge } from "@/components/ServiceWorkerBridge";
import MobileGate from "@/pages/mobile/MobileGate";
// The PulseBot bubble only: the chat itself (recharts, react-markdown, framer-motion) is
// downloaded on the first click — see ChatbotLauncher.
import { ChatbotLauncher } from "@/components/ChatbotLauncher";
// Cambio de cuenta del equipo: el aviso para volver, fuera de ProtectedRoute (siempre visible).
import { ImpersonationBanner } from "@/components/ImpersonationBanner";

const Landing = lazyWithRetry(() => import("./pages/Landing"));
const Auth = lazyWithRetry(() => import("./pages/Auth"));
const Empezar = lazyWithRetry(() => import("./pages/Empezar"));
const VerificarCuenta = lazyWithRetry(() => import("./pages/VerificarCuenta"));
const Restablecer = lazyWithRetry(() => import("./pages/Restablecer"));
const Dashboard = lazyWithRetry(() => import("./pages/Dashboard"));
const Zapmail = lazyWithRetry(() => import("./pages/Zapmail"));
const LinkedIn = lazyWithRetry(() => import("./pages/LinkedIn"));
const FunnyTeam = lazyWithRetry(() => import("./pages/FunnyTeam"));
const FunnyPro = lazyWithRetry(() => import("./pages/FunnyPro"));
const CuentasEmail = lazyWithRetry(() => import("./pages/CuentasEmail"));
const BuzonesRedirect = lazyWithRetry(() => import("./pages/CuentasEmail").then((m) => ({ default: m.BuzonesRedirect })));
const CuentasCorreo = lazyWithRetry(() => import("./pages/CuentasCorreo"));
const FunnyCoins = lazyWithRetry(() => import("./pages/FunnyCoins"));
const Campaigns = lazyWithRetry(() => import("./pages/Campaigns"));
const Leads = lazyWithRetry(() => import("./pages/Leads"));
const LeadsProcesamiento = lazyWithRetry(() => import("./pages/LeadsProcesamiento"));
// Solo en desarrollo: vista para comparar la tabla de Contactos con la referencia de diseño.
const ContactosDiseno = import.meta.env.DEV ? lazyWithRetry(() => import("./pages/dev/ContactosDiseno")) : null;
const UniboxContactoDiseno = import.meta.env.DEV ? lazyWithRetry(() => import("./pages/dev/UniboxContactoDiseno")) : null;
const BuscadorDiseno = import.meta.env.DEV ? lazyWithRetry(() => import("./pages/dev/BuscadorDiseno")) : null;
const MarcaDiseno = import.meta.env.DEV ? lazyWithRetry(() => import("./pages/dev/MarcaDiseno")) : null;
const ContactosPaginaDiseno = import.meta.env.DEV ? lazyWithRetry(() => import("./pages/Leads")) : null;
const VistaDiseno = import.meta.env.DEV ? lazyWithRetry(() => import("./pages/dev/VistaDiseno")) : null;
const Clientes = lazyWithRetry(() => import("./pages/Clientes"));
const Unibox = lazyWithRetry(() => import("./pages/Unibox"));
const Stats = lazyWithRetry(() => import("./pages/Stats"));
const Actividad = lazyWithRetry(() => import("./pages/Actividad"));
const FunnyIA = lazyWithRetry(() => import("./pages/FunnyIA"));
const Empresas = lazyWithRetry(() => import("./pages/Empresas"));
const Verificar = lazyWithRetry(() => import("./pages/Verificar"));
const Personalizacion = lazyWithRetry(() => import("./pages/Personalizacion"));
const DeliverabilityTest = lazyWithRetry(() => import("./pages/DeliverabilityTest"));
const SettingsPage = lazyWithRetry(() => import("./pages/SettingsPage"));
const AIPrompts = lazyWithRetry(() => import("./pages/AIPrompts"));
const AdminPanel = lazyWithRetry(() => import("./pages/AdminPanel"));
const ClientPortal = lazyWithRetry(() => import("./pages/ClientPortal"));
const AccesoCliente = lazyWithRetry(() => import("./pages/AccesoCliente"));
const NotFound = lazyWithRetry(() => import("./pages/NotFound"));
const Reunion = lazyWithRetry(() => import("./pages/Reunion"));
const Reuniones = lazyWithRetry(() => import("./pages/Reuniones"));
const Install = lazyWithRetry(() => import("./pages/Install"));
const Community = lazyWithRetry(() => import("./pages/Community"));
const Onboarding = lazyWithRetry(() => import("./pages/Onboarding"));
const OnboardingPortal = lazyWithRetry(() => import("./pages/OnboardingPortal"));
const ModificacionesIA = lazyWithRetry(() => import("./pages/ModificacionesIA"));
const CopyClientes = lazyWithRetry(() => import("./pages/CopyClientes"));
const Peticiones = lazyWithRetry(() => import("./pages/Peticiones"));
const AutomationFlow = lazyWithRetry(() => import("./pages/AutomationFlow"));
const Seguimiento = lazyWithRetry(() => import("./pages/Seguimiento"));
const CRM = lazyWithRetry(() => import("./pages/CRM"));
const GodTube = lazyWithRetry(() => import("./pages/GodTube"));
const Partners = lazyWithRetry(() => import("./pages/Partners"));
const Metrics = lazyWithRetry(() => import("./pages/Metrics"));
const Welcome = lazyWithRetry(() => import("./pages/Welcome"));

// @tanstack/react-query: no useQuery/useMutation anywhere in src → the provider (and its 8 KB gz
// chunk on every page) is gone.

// En la portada (01-12-2026): la misma pantalla con el logo que se ve al abrir la web y dentro de la
// landing (public/brand/loader.css), para que no salga un spinner entre una y otra.
const PageLoader = () => (typeof window !== "undefined" && /^\/(en(\/|$)|$)/.test(window.location.pathname) ? (
  <div className="fl-ld-screen" aria-hidden="true">
    <div className="fl-ld">
      <div className="fl-ld-ring"><img src="/brand/funnyleads-logo.webp?v=4" alt="" width={92} height={92} /></div>
      <div className="fl-ld-name">Funnyleads</div>
      <div className="fl-ld-sub">Loading…</div>
    </div>
  </div>
) : (
  <div className="flex items-center justify-center py-20">
    <div className="h-8 w-8 animate-spin rounded-full border-4 border-primary border-t-transparent" />
  </div>
));

const App = () => (
  <ErrorBoundary>
    <TooltipProvider>
      <Toaster />
      <Sonner />
      {/* App-wide confirm() replacement — see @/hooks/useConfirm. */}
      <ConfirmProvider>
      <BrowserRouter>
        <AuthProvider>
        <ServiceWorkerBridge />
        <SubscriptionProvider>
        <ProfileProvider>
        <VerificationProvider>
          <Suspense fallback={<PageLoader />}>
            <Routes>
              <Route path="/" element={<Landing />} />
              {/* Web pública (18-12-2026): una página del diseño por dirección (src/lib/web-site.ts). */}
              <Route path="/buscar-leads" element={<Landing />} />
              <Route path="/agentes-ia" element={<Landing />} />
              <Route path="/campanas" element={<Landing />} />
              <Route path="/crm-ventas" element={<Landing />} />
              <Route path="/precios" element={<Landing />} />
              <Route path="/formacion" element={<Landing />} />
              <Route path="/formacion/propuestas-5m" element={<Landing />} />
              <Route path="/formacion/maquina-de-ventas" element={<Landing />} />
              <Route path="/formacion/mejora-tu-vida" element={<Landing />} />
              <Route path="/programa-partners" element={<Landing />} />
              <Route path="/cuentas-de-correo" element={<Landing />} />
              <Route path="/funny-ia" element={<Landing />} />
              <Route path="/funny-verified" element={<Landing />} />
              {/* La misma web en inglés: /en, /en/pricing… (landing-src/web-en/rutas.json). */}
              <Route path="/en/*" element={<Landing />} />
              <Route path="/reunion/:slug?" element={<Reunion />} />
              <Route path="/install" element={<Install />} />
              <Route path="/auth" element={<Auth />} />
              <Route path="/empezar" element={<Empezar />} />
              <Route path="/empezar/verificar" element={<VerificarCuenta />} />
              <Route path="/restablecer" element={<Restablecer />} />
              {/* Public client onboarding portal — client logs in with the
                  credentials the owner created and sees only their own progress. */}
              <Route path="/o/:slug" element={<OnboardingPortal />} />
              {/* Entrada del cliente: el mismo login, con una dirección que se le
                  puede mandar tal cual. Dentro usa la aplicación normal, acotada
                  por sus allowed_routes. */}
              <Route path="/acceso-cliente" element={<AccesoCliente />} />
              <Route path="/acceso/:slug" element={<AccesoCliente />} />
              {ContactosDiseno && <Route path="/_diseno/contactos" element={<ContactosDiseno />} />}
              {UniboxContactoDiseno && <Route path="/_diseno/unibox-contacto" element={<UniboxContactoDiseno />} />}
              {BuscadorDiseno && <Route path="/_diseno/buscador" element={<BuscadorDiseno />} />}
              {MarcaDiseno && <Route path="/_diseno/marca" element={<MarcaDiseno />} />}
              {VistaDiseno && <Route path="/_diseno/vista/:name?" element={<VistaDiseno />} />}
              {/* Sólo en desarrollo (18-12-2026): el portal con su menú, sin iniciar sesión, para revisar
                  el diseño pantalla a pantalla (los datos salen vacíos). */}
              {import.meta.env.DEV && (
                <Route path="/_diseno/app" element={<AppLayout />}>
                  <Route path="dashboard" element={<Dashboard />} />
                  <Route path="actividad" element={<Actividad />} />
                  <Route path="ia" element={<FunnyIA />} />
                  <Route path="empresas" element={<Empresas />} />
                  <Route path="verificar" element={<Verificar />} />
                  <Route path="campaigns" element={<Campaigns />} />
                  <Route path="leads" element={<LeadsProcesamiento />} />
                  <Route path="leads/contactos" element={<Leads />} />
                  <Route path="unibox" element={<Unibox />} />
                  <Route path="stats" element={<Stats />} />
                  <Route path="ai-prompts" element={<AIPrompts />} />
                  <Route path="seguimiento" element={<Seguimiento />} />
                  <Route path="crm" element={<CRM />} />
                  <Route path="buzones" element={<CuentasCorreo />} />
                  <Route path="cuentas-email" element={<CuentasEmail />} />
                  <Route path="creditos" element={<FunnyCoins />} />
                  <Route path="entregabilidad" element={<DeliverabilityTest />} />
                  <Route path="linkedin" element={<LinkedIn />} />
                  <Route path="settings" element={<SettingsPage />} />
                  {/* 20-12-2026: el resto del panel, para revisar el modo noche pantalla a pantalla. */}
                  <Route path="clientes" element={<Clientes />} />
                  <Route path="personalizacion" element={<Personalizacion />} />
                  <Route path="community" element={<Community />} />
                  <Route path="onboarding" element={<Onboarding />} />
                  <Route path="modificaciones-ia" element={<ModificacionesIA />} />
                  <Route path="copy" element={<CopyClientes />} />
                  <Route path="automatizacion" element={<AutomationFlow />} />
                  <Route path="zapmail" element={<Zapmail />} />
                  <Route path="funny-team" element={<FunnyTeam />} />
                  <Route path="funny-pro" element={<FunnyPro />} />
                  <Route path="godtube" element={<GodTube />} />
                  <Route path="partners" element={<Partners />} />
                  <Route path="admin" element={<AdminPanel />} />
                  <Route path="admin/clients" element={<ClientPortal />} />
                  <Route path="peticiones" element={<Peticiones />} />
                  <Route path="metrics" element={<Metrics />} />
                </Route>
              )}
              {ContactosPaginaDiseno && <Route path="/_diseno/contactos-pagina" element={<ContactosPaginaDiseno />} />}
              {/* Bienvenida del primer acceso: ocupa toda la pantalla, sin menú ni barra. */}
              <Route path="/bienvenida" element={<ProtectedRoute><Welcome /></ProtectedRoute>} />
              {/* La app del móvil: sólo la Unibox y la cuenta, a pantalla completa (sin menú). */}
              <Route path="/m" element={<ProtectedRoute><MobileGate /></ProtectedRoute>} />
              <Route element={<ProtectedRoute><AppLayout /></ProtectedRoute>}>
                <Route path="/dashboard" element={<Dashboard />} />
                <Route path="/actividad" element={<Actividad />} />
                <Route path="/ia" element={<FunnyIA />} />
                <Route path="/empresas" element={<Empresas />} />
                {/* Funny Verified: verificar listas de correos (29-12-2026). */}
                <Route path="/verificar" element={<Verificar />} />
                <Route path="/email-accounts" element={<CuentasEmail />} />
                {/* FunnyMail vive ahora como pestaña de Cuentas email (19-12-2026). */}
                <Route path="/buzones" element={<BuzonesRedirect />} />
                <Route path="/creditos" element={<FunnyCoins />} />
                <Route path="/funny-coins" element={<Navigate to="/creditos" replace />} />
                <Route path="/campaigns" element={<Campaigns />} />
                <Route path="/leads" element={<LeadsProcesamiento />} />
                <Route path="/leads/contactos" element={<Leads />} />
                <Route path="/leads/buscador" element={<Navigate to="/leads/contactos?tab=buscar" replace />} />
                <Route path="/clientes" element={<Clientes />} />
                <Route path="/unibox" element={<Unibox />} />
                <Route path="/stats" element={<Stats />} />
                <Route path="/personalizacion" element={<Personalizacion />} />
                <Route path="/deliverability" element={<DeliverabilityTest />} />
                <Route path="/ai-prompts" element={<AIPrompts />} />
                <Route path="/settings" element={<SettingsPage />} />
                <Route path="/community" element={<Community />} />
                <Route path="/onboarding" element={<Onboarding />} />
                <Route path="/modificaciones-ia" element={<ModificacionesIA />} />
                {/* "Automatizar campaña" se sustituyó por Modificaciones IA: los enlaces viejos llevan allí. */}
                <Route path="/client-campaigns" element={<Navigate to="/modificaciones-ia" replace />} />
                <Route path="/copy" element={<CopyClientes />} />
                <Route path="/automatizacion" element={<AutomationFlow />} />
                <Route path="/seguimiento" element={<Seguimiento />} />
                <Route path="/crm" element={<CRM />} />
                {/* Tu Calendly propio: solo admins (ProtectedRoute). */}
                <Route path="/reuniones" element={<Reuniones />} />
                <Route path="/zapmail" element={<Zapmail />} />
                <Route path="/linkedin" element={<LinkedIn />} />
                {/* WhatsApp quitado (05-12-2026): los enlaces viejos van a LinkedIn. */}
                <Route path="/whatsapp" element={<Navigate to="/linkedin" replace />} />
                <Route path="/funny-team" element={<FunnyTeam />} />
                <Route path="/funny-pro" element={<FunnyPro />} />
                <Route path="/godtube" element={<GodTube />} />
                <Route path="/partners" element={<Partners />} />
                <Route path="/admin" element={<AdminPanel />} />
                <Route path="/admin/clients" element={<ClientPortal />} />
                {/* Peticiones del chatbot (hablar con el equipo) e historial: sólo equipo. */}
                <Route path="/peticiones" element={<Peticiones />} />
                <Route path="/metrics" element={<Metrics />} />
              </Route>
              <Route path="*" element={<NotFound />} />
            </Routes>
          </Suspense>
          <ChatbotLauncher />
          <ImpersonationBanner />
        </VerificationProvider>
        </ProfileProvider>
        </SubscriptionProvider>
        </AuthProvider>
      </BrowserRouter>
      </ConfirmProvider>
    </TooltipProvider>
  </ErrorBoundary>
);

export default App;
