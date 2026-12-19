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

export default function CuentasEmail() {
  const [params, setParams] = useSearchParams();
  const vista: Vista = params.get("vista") === FUNNYMAIL_VISTA ? FUNNYMAIL_VISTA : "cuentas";
  const setVista = (v: Vista) => {
    const next = new URLSearchParams();
    if (v === FUNNYMAIL_VISTA) next.set("vista", FUNNYMAIL_VISTA);
    setParams(next, { replace: false });
    window.scrollTo({ top: 0 });
  };

  const tabs: { k: Vista; label: string; hint: string }[] = [
    { k: "cuentas", label: "Cuentas conectadas", hint: "Tus buzones, su salud y su configuración" },
    { k: FUNNYMAIL_VISTA, label: "FunnyMail", hint: "Compra buzones listos para enviar" },
  ];

  return (
    <div>
      <div role="tablist" aria-label="Cuentas email" className="mb-5 inline-flex rounded-2xl border border-[#E6E6EF] bg-white p-1 shadow-[0_2px_10px_rgba(11,11,30,.04)] dark:border-border dark:bg-card">
        {tabs.map((t) => (
          <button
            key={t.k} type="button" role="tab" aria-selected={vista === t.k} aria-label={t.label} title={t.hint}
            onClick={() => vista !== t.k && setVista(t.k)}
            className={cn(
              "inline-flex items-center gap-2 rounded-xl px-4 py-2 text-[14.5px] font-semibold transition-colors",
              vista === t.k
                ? "bg-gradient-to-r from-[#1D33FD] to-[#6A1BFD] text-white shadow-[0_8px_18px_rgba(29,51,253,.25)]"
                : "text-[#52525B] hover:bg-[#F4F4F8] hover:text-[#18181B] dark:text-muted-foreground dark:hover:bg-muted",
            )}
          >
            {t.label}
            {t.k === FUNNYMAIL_VISTA && (
              <span className={cn("rounded-full px-1.5 py-px text-[10.5px] font-bold uppercase tracking-wide", vista === t.k ? "bg-white/20 text-white" : "bg-[#EEF0FF] text-[#1D33FD] dark:bg-primary/15 dark:text-primary")}>Comprar</span>
            )}
          </button>
        ))}
      </div>

      {vista === "cuentas" ? (
        <EmailAccounts />
      ) : (
        <div className="-mt-2">
          <Suspense fallback={<p className="flex items-center justify-center gap-2 py-20 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Cargando FunnyMail…</p>}>
            <CuentasCorreo embedded onShowAccounts={() => setVista("cuentas")} />
          </Suspense>
        </div>
      )}
    </div>
  );
}
