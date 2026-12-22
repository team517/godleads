/* La página de reservas con la marca de cada enlace: logo, nombre y color. La usan /reunion y la vista previa. */
import { useState, type CSSProperties } from "react";
import type { Lang } from "../../../supabase/functions/_shared/booking";
import { accent, BRAND_COLOR, LOGO_MAX } from "../../../supabase/functions/_shared/booking-look";

/** Clase y variables para pintar todo lo de dentro con el color del enlace. Con el de Funnyleads no cambia nada. */
export function look(color?: string | null): { className: string; style: CSSProperties } {
  if (!color || color.toUpperCase() === BRAND_COLOR) return { className: "", style: {} };
  const a = accent(color);
  return { className: " rz-own", style: { "--ac-bg": a.bg, "--ac-on": a.on, "--ac-soft-l": a.soft, "--ac-line": a.line, "--ac-ink-l": a.ink, "--ac-ink-d": a.inkDark, "--ac-soft-d": a.softDark } as CSSProperties };
}

const plain = (s?: string | null) => (s || "").normalize("NFD").replace(/[^a-z0-9]/gi, "").toLowerCase();
/** ¿La página va con la marca de Funnyleads? Sí si no se ha puesto otra, o si se ha escrito «Funny Leads». Pura. */
export const isFunny = (brand?: string | null, logo?: string | null): boolean => (brand ? plain(brand) === "funnyleads" : !logo);
/** El título grande. Si es otra vez el nombre de la marca, que ya sale arriba, invita a hablar. Pura. */
export function headline(title: string, brand: string | null | undefined, minutes: number, lang: Lang): { text: string; auto: boolean } {
  const t = plain(title), auto = !t || t === "funnyleads" || t === plain(brand);
  return auto ? { auto, text: lang === "es" ? `Hablemos ${minutes} minutos` : `Let's talk for ${minutes} minutes` } : { auto, text: title };
}

/** El logo y el nombre, arriba del todo y una sola vez: si el logo es alargado ya lleva el nombre dentro. */
export function Marca({ logo, brand, big = false }: { logo?: string | null; brand?: string | null; big?: boolean }) {
  const [wide, setWide] = useState(false), funny = isFunny(brand, logo), name = funny ? "Funnyleads" : brand, src = funny ? "/brand/funnyleads-mark.svg" : logo;
  return (
    <span style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
      {src && <img src={src} alt={funny ? "" : brand || ""} className="rz-logo" onLoad={(e) => setWide(e.currentTarget.naturalWidth > e.currentTarget.naturalHeight * 1.8)} style={funny ? { width: big ? 32 : 26, height: "auto" } : { maxHeight: big ? 46 : 38, maxWidth: big ? 190 : 170 }} />}
      {name && (funny || !logo || !wide) && <b style={{ fontSize: big ? 21 : 17, fontWeight: 700, letterSpacing: "-.02em", minWidth: 0, overflowWrap: "anywhere" }}>{name}</b>}
    </span>
  );
}

/** El logo tal cual, sin recortarlo ni ponerle fondo, al tamaño justo para que la página cargue rápido. */
export async function smallLogo(file: File): Promise<string> {
  if (file.size > 15_000_000) throw new Error("Esa imagen pesa demasiado. Prueba con una de menos de 15 MB.");
  const url = URL.createObjectURL(file), bad = "Esa imagen no se puede abrir. Prueba con un PNG, JPG o SVG.";
  try {
    const img = await new Promise<HTMLImageElement>((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ko(new Error(bad)); i.src = url; });
    // Un SVG sin medidas dice 0: se dibuja a un tamaño cómodo.
    const w = img.naturalWidth || 480, h = img.naturalHeight || 200;
    for (const max of [1, .75, .5, .35]) {
      const vector = file.type === "image/svg+xml", k = Math.min((480 * max) / w, (200 * max) / h, vector ? Infinity : 1), c = document.createElement("canvas");
      c.width = Math.max(1, Math.round(w * k)); c.height = Math.max(1, Math.round(h * k));
      const g = c.getContext("2d");
      if (!g) throw new Error(bad);
      g.imageSmoothingQuality = "high"; g.drawImage(img, 0, 0, c.width, c.height);
      for (const [type, q] of [["image/png", 1], ["image/webp", .9]] as const) { const d = c.toDataURL(type, q); if (d.startsWith(`data:${type}`) && d.length <= LOGO_MAX) return d; }
    }
    throw new Error("No hemos podido reducir esa imagen. Prueba con otra más sencilla.");
  } finally { URL.revokeObjectURL(url); }
}
