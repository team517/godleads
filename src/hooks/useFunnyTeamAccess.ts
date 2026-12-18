import { useSubscription } from "@/contexts/SubscriptionContext";

/** ¿Puede esta cuenta usar Funny Team / Funny Pro? Solo los admins (antes: clientes con suscripción
 *  activa y el equipo). */
export function useFunnyTeamAccess(): { allowed: boolean; loading: boolean } {
  // 18-12-2026: Funny Team y Funny Pro quedan ocultos; solo los ven los admins.
  const { isAdmin, loading } = useSubscription();
  return { allowed: isAdmin, loading };
}
