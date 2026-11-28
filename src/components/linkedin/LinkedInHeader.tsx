import type { ReactNode } from "react";
import { Linkedin } from "lucide-react";

/** Cabecera de la pestaña LinkedIn: baldosa "in" en degradado, título y una forma suave detrás. */
export function LinkedInHeader({ action }: { action?: ReactNode }) {
  return (
    <div className="relative">
      {/* forma decorativa (detrás, sin interceptar clics) */}
      <div aria-hidden className="pointer-events-none absolute -top-20 right-4 h-56 w-[32rem] max-w-[75%] rounded-t-full bg-gradient-to-b from-primary/25 via-primary/10 to-transparent blur-2xl" />
      <div className="relative flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <span className="flex h-14 w-14 flex-shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-[#8B5CF6] via-primary to-[#5B3FE0] text-white shadow-lg shadow-primary/30 sm:h-16 sm:w-16">
            <Linkedin className="h-7 w-7 sm:h-8 sm:w-8" strokeWidth={2.2} />
          </span>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">LinkedIn</h1>
            <p className="text-sm text-muted-foreground sm:text-base">Automatiza tus contactos, invitaciones y mensajes en LinkedIn.</p>
          </div>
        </div>
        {action}
      </div>
    </div>
  );
}
