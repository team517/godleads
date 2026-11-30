import type { ReactNode } from "react";
import { ChannelHeader } from "@/components/channels/ChannelUI";
import { WhatsAppLogo } from "./WhatsAppLogo";

/** Cabecera del apartado WhatsApp (diseño de canales de 30-11-2026). */
export function WhatsAppHeader({ action }: { action?: ReactNode }) {
  return (
    <ChannelHeader
      logo={<span className="block overflow-hidden rounded-[20px] shadow-lg shadow-[#25D366]/30"><WhatsAppLogo size={76} className="h-14 w-14 sm:h-[76px] sm:w-[76px]" /></span>}
      title="WhatsApp"
      subtitle="Campañas por WhatsApp con seguimiento por correo, sin bloqueos."
      action={action}
    />
  );
}
