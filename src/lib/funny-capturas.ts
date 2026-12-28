// Capturas de pantalla para Funny (28-12-2026): se preparan en el navegador (tamaño justo para que se lea todo), se
// suben a un almacén privado y la función funny-ai se las enseña a la IA. Las reglas comunes están en
// supabase/functions/_shared/funny-capturas.ts.
import { supabase } from "@/integrations/supabase/client";
import { CUBO_CAPTURAS, MAX_BYTES_CAPTURA, type Captura } from "../../supabase/functions/_shared/funny-capturas";

export { MAX_CAPTURAS, type Captura } from "../../supabase/functions/_shared/funny-capturas";
export type CapturaLista = { id: string; url: string; blob: Blob; w: number; h: number; path: string | null };

/** Píxeles que se guardan: la IA mira hasta 1300×1300; con algo más, también se ve bien al ampliarla. */
const MAX_PIXELES = 2_600_000, MAX_LADO = 6000, MAX_ORIGINAL = 40 * 1024 * 1024, PESO_COMODO = 1_500_000;

export const esImagen = (f: File) => /^image\//.test(f.type) || /\.(png|jpe?g|webp|gif|heic|heif|bmp|avif)$/i.test(f.name);

/** Medidas finales: nunca agranda y mantiene la proporción. */
export function medidas(w: number, h: number): { w: number; h: number } {
  const k = Math.min(1, Math.sqrt(MAX_PIXELES / (w * h)), MAX_LADO / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

const aBlob = (c: HTMLCanvasElement, tipo: string, q: number) => new Promise<Blob | null>((r) => c.toBlob(r, tipo, q));

export async function prepararCaptura(f: File): Promise<CapturaLista | { error: string }> {
  if (!esImagen(f)) return { error: "Eso no es una imagen." };
  if (f.size > MAX_ORIGINAL) return { error: "La imagen pesa más de 40 MB." };
  const origen = URL.createObjectURL(f);
  try {
    const img = new Image();
    img.src = origen;
    await img.decode();
    const { w, h } = medidas(img.naturalWidth, img.naturalHeight);
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    const x = c.getContext("2d");
    if (!x || !w || !h) throw new Error();
    x.fillStyle = "#fff"; x.fillRect(0, 0, w, h); // una captura con transparencia no sale en negro
    x.imageSmoothingQuality = "high";
    x.drawImage(img, 0, 0, w, h);
    let b = await aBlob(c, "image/webp", 0.92);
    // Safari no sabe escribir WebP y devuelve un PNG; y una foto con mucho detalle se aprieta un poco más.
    for (const q of [0.9, 0.75]) if (!b || b.type === "image/png" || b.size > PESO_COMODO) b = await aBlob(c, "image/jpeg", q);
    if (!b || b.size > MAX_BYTES_CAPTURA) return { error: "La imagen es demasiado grande." };
    return { id: crypto.randomUUID(), url: URL.createObjectURL(b), blob: b, w, h, path: null };
  } catch {
    return { error: "No he podido abrir esa imagen. Prueba con PNG o JPG." };
  } finally { URL.revokeObjectURL(origen); }
}

/** Enlaces ya conocidos de cada captura: la recién enviada se ve al momento, sin volver a bajarla. */
const enlaces = new Map<string, { url: string; hasta: number }>();
const HORA = 3600;

/** Sube las que falten. Si una falla, las que ya subieron no se repiten al volver a enviar. */
export async function subirCapturas(uid: string, caps: CapturaLista[]): Promise<Captura[]> {
  return await Promise.all(caps.map(async (c) => {
    if (!c.path) {
      const path = `${uid}/${c.id}.${c.blob.type === "image/webp" ? "webp" : "jpg"}`;
      const { error } = await supabase.storage.from(CUBO_CAPTURAS).upload(path, c.blob, { contentType: c.blob.type });
      if (error && !/exists/i.test(error.message || "")) throw new Error("No se pudo subir la captura. Inténtalo de nuevo.");
      c.path = path;
      enlaces.set(path, { url: c.url, hasta: Infinity });
    }
    return { path: c.path, w: c.w, h: c.h };
  }));
}

export const enlaceConocido = (path: string) => { const e = enlaces.get(path); return e && e.hasta > Date.now() ? e.url : null; };

export async function enlaceCaptura(path: string): Promise<string | null> {
  const ya = enlaceConocido(path);
  if (ya) return ya;
  const { data } = await supabase.storage.from(CUBO_CAPTURAS).createSignedUrl(path, HORA);
  if (!data?.signedUrl) return null;
  enlaces.set(path, { url: data.signedUrl, hasta: Date.now() + (HORA - 120) * 1000 });
  return data.signedUrl;
}

/** Al borrar un chat, sus capturas se van con él. */
export async function borrarCapturas(paths: string[]): Promise<void> {
  if (paths.length) try { await supabase.storage.from(CUBO_CAPTURAS).remove(paths); } catch { /* el chat ya está borrado */ }
}
