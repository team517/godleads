// Lo poco del tutorial guiado que necesita el panel al arrancar: a quién se ofrece, quién puede volver a
// verlo y cómo se abre. Va aparte de tour.ts (los pasos, 48 KB) para que esos pasos no bajen en cada
// carga. tour.ts lo vuelve a exportar todo.

import { isActiveSubscriberStatus } from "@/lib/access";
import { WELCOME_PATH } from "@/lib/first-run";

/** Lo que contestó la cuenta. null = aún no se le ha preguntado. */
export type TourState = "done" | "skipped" | null;

export interface TourOfferInput {
  /** useSubscription().status */
  subscriptionStatus: string | null | undefined;
  /** ¿Ya se sabe qué contestó? (false mientras carga o si la consulta falló) */
  stateLoaded: boolean;
  tourState: TourState;
  /** La bienvenida de primer acceso ya está hecha. */
  welcomeDone: boolean;
  /** Alguien del equipo dentro de la cuenta (cambio de cuenta): no se le pregunta en nombre del cliente. */
  impersonating: boolean;
  /** Cuenta de cliente creada por el equipo, con sus propias secciones (allowed_routes) y que entra
   *  con su propio correo (no el portal de solo lectura). No paga, pero usa la app: también se le ofrece. */
  ownAccount?: boolean;
  pathname: string;
}

/** ¿Hay que ofrecer el tutorial ahora? Sólo una vez, a suscriptores y a las cuentas de cliente que
 *  crea el equipo, y nunca a ciegas. */
export function shouldOfferTour(i: TourOfferInput): boolean {
  if (!isActiveSubscriberStatus(i.subscriptionStatus) && !i.ownAccount) return false; // portal de la agencia, staff, sin plan…
  if (!i.stateLoaded) return false;                                   // cargando, o la consulta falló: no molestar
  if (i.tourState !== null) return false;                             // ya contestó (sí o no)
  if (!i.welcomeDone) return false;                                   // primero la bienvenida
  if (i.impersonating) return false;
  if (i.pathname === WELCOME_PATH || i.pathname.startsWith("/m")) return false;
  return true;
}

/** ¿Puede volver a verlo desde el menú de la cuenta? Suscriptores, equipo y cuentas de cliente propias. */
export function canReplayTour(subscriptionStatus: string | null | undefined, isStaff: boolean, ownAccount = false): boolean {
  return isStaff || ownAccount || isActiveSubscriberStatus(subscriptionStatus);
}

/** Cuenta de cliente creada por el equipo que entra con su propio correo: tiene sus secciones
 *  (allowed_routes) y no es el acceso de solo lectura del portal (client_login_of). */
export function isOwnClientAccount(p: { allowed_routes?: string[] | null; client_login_of?: string | null } | null | undefined): boolean {
  return !!p && !!p.allowed_routes && p.allowed_routes.length > 0 && !p.client_login_of;
}

/** Evento global para abrir el tutorial desde cualquier sitio (menú de la cuenta, chip de seguir). */
export const OPEN_TOUR_EVENT = "funnyleads:open-tour";
export function openTour(detail?: { resume?: boolean; finish?: boolean }) {
  window.dispatchEvent(new CustomEvent(OPEN_TOUR_EVENT, { detail }));
}
