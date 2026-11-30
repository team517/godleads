import type { ReactNode } from "react";
import { WhatsAppLogo } from "./WhatsAppLogo";

/** Cabecera del apartado WhatsApp: logo, título y una forma suave detrás (como la de LinkedIn). */
export function WhatsAppHeader({ action }: { action?: ReactNode }) {
  return (
    <div className="relative">
      <div aria-hidden className="pointer-events-none absolute -top-20 right-4 h-56 w-[32rem] max-w-[75%] rounded-t-full bg-gradient-to-b from-green-400/20 via-primary/10 to-transparent blur-2xl" />
      <div className="relative flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <span className="flex-shrink-0 overflow-hidden rounded-2xl shadow-lg shadow-[#25D366]/30">
            <WhatsAppLogo size={60} className="h-14 w-14 sm:h-16 sm:w-16" />
          </span>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">WhatsApp</h1>
            <p className="text-sm text-muted-foreground sm:text-base">Campañas por WhatsApp con seguimiento por correo, sin bloqueos.</p>
          </div>
        </div>
        {action}
      </div>
    </div>
  );
}
