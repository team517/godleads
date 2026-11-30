import type { ReactNode } from "react";
import { ChannelHeader } from "@/components/channels/ChannelUI";
import { LinkedInLogo } from "./LinkedInLogo";

/** Cabecera del apartado LinkedIn (diseño de canales de 30-11-2026). */
export function LinkedInHeader({ action }: { action?: ReactNode }) {
  return (
    <ChannelHeader
      logo={<span className="block overflow-hidden rounded-[9px] shadow-lg shadow-[#0280BA]/30 sm:rounded-[10px]"><LinkedInLogo size={76} className="h-14 w-14 sm:h-[76px] sm:w-[76px]" /></span>}
      title="LinkedIn"
      subtitle="Invitaciones, mensajes y seguimiento por correo y WhatsApp, sin bloqueos."
      action={action}
    />
  );
}
