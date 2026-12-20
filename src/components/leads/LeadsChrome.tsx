// Piezas comunes de «Buscar leads», «Listas» y «Empresas» según el diseño (18-12-2026):
// barra de pestañas de arriba con la píldora de créditos, casilla azul del diseño y la pila de fotos
// decorativa de las tarjetas de sugerencias.
import { Link, useLocation } from "react-router-dom";
import { Check, Minus } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { FunnyBill } from "@/components/funny-coins/FunnyBill";
import { fmtNum, openCoinStore, useCoinStatus } from "@/lib/coins";
import alvaro from "@/assets/personas/alvaro.webp";
import clara from "@/assets/personas/clara.webp";
import david from "@/assets/personas/david.webp";
import javier from "@/assets/personas/javier.webp";
import lucia from "@/assets/personas/lucia.webp";
import marc from "@/assets/personas/marc.webp";
import marta from "@/assets/personas/marta.webp";
import pablo from "@/assets/personas/pablo.webp";
import sara from "@/assets/personas/sara.webp";
import "./leads-diseno.css";

/** Dentro de las vistas de desarrollo (/_diseno/app/…) los enlaces se quedan en ellas. */
export function useAppHref() {
  const { pathname } = useLocation();
  const base = pathname.startsWith("/_diseno/app") ? "/_diseno/app" : "";
  return (path: string) => `${base}${path}`;
}

/** «Créditos: 12.000» — saldo real; al pulsar se abre la tienda de créditos. */
export function CreditsPill() {
  const { user } = useAuth();
  const { status } = useCoinStatus(!!user);
  if (!status) return null;
  return (
    <button type="button" onClick={openCoinStore} title="Comprar coins"
      className="flex items-center gap-2 rounded-[10px] border border-[#E4E4E7] dark:border-[#323C52] bg-white dark:bg-[#161B2A] px-3 py-[7px] text-[14px] text-[#18181B] dark:text-[#EFF1F5] transition-colors hover:bg-[#FAFAFA] dark:hover:bg-[#111625]">
      <FunnyBill size={24} />
      {status.free ? "Coins ilimitados" : `${fmtNum(status.coins)} coins`}
    </button>
  );
}

/**
 * Pestañas «Buscar · Listas» de arriba. «Buscar» lleva al buscador si la cuenta lo tiene y, si no,
 * a pedir leads con créditos (/leads). «Visitas a tu web» no tiene servidor todavía: no se pinta.
 */
export function LeadsTopTabs({ active, canFind }: { active: "buscar" | "listas" | "pedidos"; canFind: boolean }) {
  const href = useAppHref();
  // Con buscador, pedir leads con créditos (/leads) es una pestaña aparte: «Pedidos».
  const tabs = [
    { id: "buscar", label: "Buscar", to: canFind ? "/leads/contactos?tab=buscar" : "/leads" },
    { id: "listas", label: "Listas", to: "/leads/contactos" },
    ...(canFind ? [{ id: "pedidos", label: "Pedidos", to: "/leads" }] : []),
  ];
  return (
    <nav className="lds-tabs flex-wrap" aria-label="Leads">
      {tabs.map((t) => (
        <Link key={t.id} to={href(t.to)} className="lds-tab" aria-current={active === t.id ? "page" : undefined}>{t.label}</Link>
      ))}
      <div className="ml-auto self-center"><CreditsPill /></div>
    </nav>
  );
}

/** Casilla del diseño (18 px, radio 5, azul con ✓). `mixed` = algunos marcados. */
export function DesignCheck({ checked, onChange, label }: { checked: boolean | "mixed"; onChange: (on: boolean) => void; label: string }) {
  return (
    <button type="button" role="checkbox" aria-checked={checked} aria-label={label} className="lds-check"
      onClick={(e) => { e.stopPropagation(); onChange(checked !== true); }}>
      {checked === true ? <Check className="h-3 w-3" strokeWidth={3.2} /> : checked === "mixed" ? <Minus className="h-3 w-3" strokeWidth={3.2} /> : null}
    </button>
  );
}

const PHOTOS = [alvaro, sara, javier, david, marta, pablo, clara, marc, lucia];

function hashOf(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** Tres fotos solapadas (decorativas) para una tarjeta. Con `index`, las de esa tarjeta del diseño
 *  (0 → Álvaro, Sara, Javier; 1 → David, Marta, Pablo; 2 → Clara, Marc, Lucía); si no, según la semilla. */
export function PhotoStack({ seed = "", index, size = 40, ring = "#F4F4F5" }: { seed?: string; index?: number; size?: number; ring?: string }) {
  const h = hashOf(seed || "x");
  const start = index != null ? (index * 3) % PHOTOS.length : h % PHOTOS.length;
  const picks = [0, 1, 2].map((i) => PHOTOS[index != null ? (start + i) % PHOTOS.length : (start + i * 3 + ((h >>> 8) % 2)) % PHOTOS.length]);
  return (
    <div className="flex flex-shrink-0" aria-hidden>
      {picks.map((src, i) => (
        <img key={i} src={src} alt="" width={size} height={size} loading="lazy" decoding="async"
          className="block rounded-full object-cover" style={{ width: size, height: size, border: `2px solid ${ring}`, marginLeft: i ? -12 : 0 }} />
      ))}
    </div>
  );
}
