import { useState } from "react";
import { hueOf, initialsOf, logoUrl } from "@/lib/lead-score";

/** Logo de la empresa por dominio; si no hay (o es correo personal), iniciales con color fijo. */
export function CompanyLogo({ name, domain, personal, size = 22 }: { name: string; domain: string | null; personal?: boolean; size?: number }) {
  const [broken, setBroken] = useState(false);
  const showImg = !!domain && !personal && !broken;
  const hue = hueOf(domain || name || "?");
  return (
    <span className="relative inline-flex flex-shrink-0 items-center justify-center overflow-hidden rounded-md border border-border/60 bg-card" style={{ width: size, height: size }} aria-hidden>
      {showImg ? (
        <img src={logoUrl(domain!, size >= 32 ? 128 : 64)} alt="" width={size} height={size} loading="lazy" decoding="async" className="h-full w-full object-contain p-[2px]"
          onError={() => setBroken(true)}
          onLoad={(e) => { const img = e.currentTarget; if (img.naturalWidth <= 16 && size >= 32) img.style.imageRendering = "auto"; }} />
      ) : (
        <span className="flex h-full w-full items-center justify-center font-bold" style={{ background: `hsl(${hue} 60% 92%)`, color: `hsl(${hue} 55% 32%)`, fontSize: Math.max(9, size * 0.42) }}>
          {initialsOf(name)}
        </span>
      )}
    </span>
  );
}
