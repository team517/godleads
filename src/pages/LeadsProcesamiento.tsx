// Leads (02-12-2026): la sección abre directamente el pedido de leads con créditos (búsquedas de Apollo).
// Diseño «Buscar» (18-12-2026): barra Buscar · Listas con los créditos y la portada «¿A quién quieres
// vender?». La lista de contactos de siempre vive en /leads/contactos («Listas»).
import { useNavigate } from "react-router-dom";
import { LeadProcessing } from "@/components/leads/LeadProcessing";
import { LeadsTopTabs, useAppHref } from "@/components/leads/LeadsChrome";
import { useProfile } from "@/contexts/ProfileContext";
import { useSubscription } from "@/contexts/SubscriptionContext";

export default function LeadsProcesamiento() {
  const navigate = useNavigate();
  const href = useAppHref();
  // Mismo criterio que Leads: el buscador solo para admins y cuentas con lead_finder_enabled.
  const { isAdmin } = useSubscription();
  const { profile } = useProfile();
  const canFind = isAdmin || !!profile.lead_finder_enabled;
  return (
    <div>
      {/* Sin buscador, «Buscar» es esta pantalla; con él, esta es la pestaña «Pedidos». */}
      <LeadsTopTabs active={canFind ? "pedidos" : "buscar"} canFind={canFind} />
      <LeadProcessing onOpenList={(id) => navigate(href(`/leads/contactos?lista=${encodeURIComponent(id)}`))} />
    </div>
  );
}
