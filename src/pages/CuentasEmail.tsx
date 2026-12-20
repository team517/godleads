// Cuentas email (19-12-2026): dos pestañas en una sola página.
//   · «Cuentas conectadas»: la gestión de siempre (EmailAccounts).
//   · «FunnyMail»: la tienda de buzones (comprar, dominios, pedidos), que antes era la página /buzones.
// La pestaña va en la dirección (?vista=funnymail) para que la vuelta de Stripe y los enlaces viejos
// a /buzones caigan directos en FunnyMail.
import { Suspense, lazy } from "react";
import { Navigate, useLocation, useSearchParams } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { cn } from "@/lib/utils";
import EmailAccounts from "@/pages/EmailAccounts";

const CuentasCorreo = lazy(() => import("@/pages/CuentasCorreo"));

export const FUNNYMAIL_VISTA = "funnymail";
type Vista = "cuentas" | typeof FUNNYMAIL_VISTA;

/** Las direcciones viejas de FunnyMail (/buzones?pedido=…&pago=ok) → la pestaña nueva, con todo. */
export function BuzonesRedirect() {
  const { search } = useLocation();
  const q = new URLSearchParams(search);
  q.set("vista", FUNNYMAIL_VISTA);
  return <Navigate to={`/email-accounts?${q.toString()}`} replace />;
}

const TABS: { k: Vista; label: string; hint: string }[] = [
  { k: "cuentas", label: "Cuentas conectadas", hint: "Tus buzones, su salud y su configuración" },
  { k: FUNNYMAIL_VISTA, label: "FunnyMail", hint: "Compra buzones listos para enviar" },
];

/** Selector de las dos pestañas. Una sola pieza (borde y fondo propios) para que se vea igual encima
 *  de «Cuentas conectadas» y dentro de la página blanca de FunnyMail. */
function VistaSwitch({ vista, onChange }: { vista: Vista; onChange: (v: Vista) => void }) {
  return (
    <div role="tablist" aria-label="Cuentas email" className="inline-flex max-w-full items-center gap-1 rounded-2xl border border-[#E6E6EF] dark:border-[#323C52] bg-white dark:bg-[#161B2A] p-1 shadow-[0_2px_10px_rgba(11,11,30,.05)]">
      {TABS.map((t) => {
        const on = vista === t.k;
        return (
          <button
            key={t.k} type="button" role="tab" aria-selected={on} aria-label={t.label} title={t.hint}
            onClick={() => !on && onChange(t.k)}
            className={cn(
              "inline-flex items-center gap-2 whitespace-nowrap rounded-xl px-4 py-2 text-[14.5px] font-semibold leading-5 transition-colors",
              on
                ? "bg-gradient-to-r from-[#1D33FD] to-[#6A1BFD] text-white shadow-[0_6px_14px_rgba(29,51,253,.22)]"
                : "text-[#52525B] dark:text-[#B9C0D2] hover:bg-[#F4F4F8] dark:hover:bg-[#232939] hover:text-[#18181B] dark:hover:text-[#EFF1F5]",
            )}
          >
            {t.k === FUNNYMAIL_VISTA && <img src="/brand/funny-app-icon.webp" alt="" className="h-5 w-5 rounded-md" />}
            {t.label}
          </button>
        );
      })}
    </div>
  );
}

export default function CuentasEmail() {
  const [params, setParams] = useSearchParams();
  const vista: Vista = params.get("vista") === FUNNYMAIL_VISTA ? FUNNYMAIL_VISTA : "cuentas";
  const setVista = (v: Vista) => {
    const next = new URLSearchParams();
    if (v === FUNNYMAIL_VISTA) next.set("vista", FUNNYMAIL_VISTA);
    setParams(next, { replace: false });
    window.scrollTo({ top: 0 });
  };
  const switcher = <VistaSwitch vista={vista} onChange={setVista} />;

  if (vista === "cuentas") {
    return (
      <div>
        <div className="mb-5">{switcher}</div>
        <EmailAccounts />
      </div>
    );
  }
  return (
    <Suspense fallback={<div><div className="mb-5">{switcher}</div><p className="flex items-center justify-center gap-2 py-20 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Cargando FunnyMail…</p></div>}>
      <CuentasCorreo embedded switcher={switcher} onShowAccounts={() => setVista("cuentas")} />
    </Suspense>
  );
}
