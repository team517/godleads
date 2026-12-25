import { Suspense, useEffect, useState } from "react";
import { useProfile } from "@/contexts/ProfileContext";
import { lazyWithRetry } from "@/lib/lazy-retry";
import { OPEN_TOUR_EVENT } from "@/lib/tour-gate";

/* Lo que el panel monta DESPUÉS de pintarse (25-12-2026): el tutorial guiado y la bienvenida de las
 * cuentas de cliente. Antes bajaban con el primer JavaScript de todas las páginas, y con ellos la
 * librería de animaciones, aunque casi nadie los ve. */

const ProductTour = lazyWithRetry(() => import("@/components/tour/ProductTour").then((m) => ({ default: m.ProductTour })));
const ClientWelcome = lazyWithRetry(() => import("@/components/clients/ClientWelcome").then((m) => ({ default: m.ClientWelcome })));

/** Cuánto se espera a que la página termine de pintarse. */
export const EXTRAS_DELAY_MS = 1200;

/** Repite el «Ver el tutorial» que se pulsó antes de que el tutorial hubiera bajado. */
function ReplayTourEvent({ detail }: { detail: unknown }) {
  useEffect(() => { window.dispatchEvent(new CustomEvent(OPEN_TOUR_EVENT, { detail })); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

export function DeferredExtras() {
  const { profile } = useProfile();
  const [ready, setReady] = useState(false);
  const [missed, setMissed] = useState<{ detail: unknown } | null>(null);

  useEffect(() => {
    if (ready) return;
    const t = window.setTimeout(() => setReady(true), EXTRAS_DELAY_MS);
    const open = (e: Event) => { setMissed({ detail: (e as CustomEvent).detail }); setReady(true); };
    window.addEventListener(OPEN_TOUR_EVENT, open);
    return () => { window.clearTimeout(t); window.removeEventListener(OPEN_TOUR_EVENT, open); };
  }, [ready]);

  return (
    <>
      {/* Mini tutorial: se ofrece una vez a las cuentas nuevas con suscripción. */}
      {ready && (
        <Suspense fallback={null}>
          <ProductTour />
          {missed && <ReplayTourEvent detail={missed.detail} />}
        </Suspense>
      )}
      {/* Cuenta de un cliente: "Bienvenido a <agencia>" la primera vez que entra. */}
      {profile.client_login_of && <Suspense fallback={null}><ClientWelcome /></Suspense>}
    </>
  );
}
