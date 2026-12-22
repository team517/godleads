/* El mini vídeo de la página de reservas (diseño «Quien reserva» del canvas, 22-12-2026): alguien elige una hora,
   aparece la videollamada y sale «Reservado». Es CSS: no pesa nada y, con «reducir movimiento», queda quieto en la
   videollamada. En el sitio de quien atiende sale su foto; si no hay, el icono de Funny (o el logo del enlace). */
import type { Lang } from "../../../supabase/functions/_shared/booking";
import type { Place } from "../../../supabase/functions/_shared/booking-links";
import type { Face } from "@/lib/booking-api";
import { isFunny } from "./marca";
import { FUNNY_ICON, GCAL, Ic, MEET } from "./ui";

const T = {
  es: { alt: "Eliges una hora y nos vemos", ok: "Reservado" },
  en: { alt: "Pick a time and we'll meet", ok: "Booked" },
} as const;
const FREE = [1, 3, 6, 7, 9, 11, 13], WAVES: [number, number][] = [[8, .2], [14, .7], [18, 1.3], [12, .4], [7, 1]];

export function Escena({ hosts, place, lang, logo, brand }: { hosts: Face[]; place: Place; lang: Lang; logo?: string | null; brand?: string | null }) {
  const t = T[lang], photo = hosts.find((h) => h.photo)?.photo, own = !isFunny(brand, logo) && logo;
  return (
    <div className="fv" role="img" aria-label={t.alt}>
      <div className="fv-a"><div className="fv-cal">
        <span style={{ display: "flex", alignItems: "center", gap: 9, marginBottom: 15 }}><img src={GCAL} alt="" width={22} height={22} /><i className="fv-line" /></span>
        <span className="fv-days">{Array.from({ length: 15 }, (_, i) => <span key={i} className={FREE.includes(i) ? "av" : undefined} style={i === 7 ? { zIndex: 2 } : undefined}>{i === 7 && <><i className="fv-t" /><svg className="fv-c" viewBox="0 0 24 24" width="26" height="26"><path d="M5 3l14 8-6.2 1.6L9.6 19z" fill="#18181B" stroke="#FFFFFF" strokeWidth="1.8" strokeLinejoin="round" /></svg></>}</span>)}</span>
      </div></div>
      <div className="fv-b"><div style={{ position: "relative", display: "flex", gap: 10 }}>
        <div className="fv-tile">{photo ? <img src={photo} alt="" style={{ width: "100%", height: "100%", objectFit: "cover" }} /> : own ? <img src={own} alt="" style={{ maxWidth: 84, maxHeight: 66, objectFit: "contain" }} /> : <img src={FUNNY_ICON} alt="" className="fv-f" style={{ width: 66, height: 66, borderRadius: 19 }} />}</div>
        <div className="fv-tile"><svg className="fv-you" viewBox="0 0 48 48" width="50" height="50"><circle cx="24" cy="24" r="24" opacity=".25" /><circle cx="24" cy="19" r="8" opacity=".9" /><path d="M9.5 43c1.300-8.500 7.400-13 14.500-13s13.200 4.500 14.500 13A24 24 0 0 1 24 48a24 24 0 0 1-14.500-5z" opacity=".9" /></svg><span style={{ display: "flex", alignItems: "center", gap: 3, height: 18 }}>{WAVES.map(([h, d]) => <i key={h} className="fv-w" style={{ height: h, animationDelay: `-${d}s` }} />)}</span></div>
        <span className="fv-badge">{place === "meet" ? <img src={MEET} alt="" width={22} height={18} /> : <span className="rz-blue" style={{ display: "flex" }}><Ic n={place === "tel" ? "phone" : "pin"} s={20} /></span>}</span>
        <span className="fv-ok"><span className="fv-k"><span><Ic n="check" s={13} w={3.4} /></span>{t.ok}</span></span>
      </div></div>
    </div>
  );
}
