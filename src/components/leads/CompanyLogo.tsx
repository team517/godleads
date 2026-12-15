import { useState } from "react";
import { hueOf, initialsOf, logoUrl } from "@/lib/lead-score";

/** Logo de la empresa por dominio; si no hay (o es correo personal), iniciales con color fijo. */
export function CompanyLogo({ name, domain, personal, size = 28 }: { name: string; domain: string | null; personal?: boolean; size?: number }) {
  const [broken, setBroken] = useState(false);
  const [tiny, setTiny] = useState(false);
  const showImg = !!domain && !personal && !broken && !tiny;
  const hue = hueOf(domain || name || "?");
  return (
    <span className="relative inline-flex flex-shrink-0 items-center justify-center overflow-hidden rounded-lg border border-border/50 bg-white shadow-sm" style={{ width: size, height: size }} aria-hidden>
      {showImg ? (
        <img src={logoUrl(domain!, 128)} alt="" width={size} height={size} loading="lazy" decoding="async" className="h-full w-full object-contain p-[3px]"
          onError={() => setBroken(true)}
          // Google devuelve un globo gris de 16 px cuando el dominio no tiene icono: mejor iniciales.
          onLoad={(e) => { if (e.currentTarget.naturalWidth <= 16) setTiny(true); }} />
      ) : (
        <span className="flex h-full w-full items-center justify-center font-bold" style={{ background: `hsl(${hue} 60% 92%)`, color: `hsl(${hue} 55% 32%)`, fontSize: Math.max(9, size * 0.4) }}>
          {initialsOf(name)}
        </span>
      )}
    </span>
  );
}

/** Avatar del contacto: iniciales sobre un degradado fijo por nombre. */
export function ContactAvatar({ name, size = 32 }: { name: string; size?: number }) {
  const hue = hueOf(name.toLowerCase());
  return (
    <span className="inline-flex flex-shrink-0 items-center justify-center rounded-full font-semibold text-white shadow-sm ring-2 ring-card" aria-hidden
      style={{ width: size, height: size, fontSize: Math.max(10, size * 0.38), background: `linear-gradient(135deg, hsl(${hue} 65% 58%), hsl(${(hue + 40) % 360} 60% 45%))` }}>
      {initialsOf(name)}
    </span>
  );
}
