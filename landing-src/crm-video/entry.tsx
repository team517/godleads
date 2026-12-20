/* Vídeos del CRM para la web pública (20-12-2026).
   El vídeo es src/components/crm/CrmFilm.tsx (la interfaz del CRM animada, con cámara que sigue cada
   acción, fundidos y rótulo, como el vídeo de la portada), empaquetado aparte para landing-src/web/:
     node scripts/build-crm-video.mjs   →  landing-src/web/crm-video.js + crm-video.css
   Uso en una página:  <div data-crm-video="hero" data-clip="full"></div>
   `data-film="unibox"` pone el vídeo de Unibox al CRM (UniboxFilm) en vez del del CRM.
   `data-clip` elige el trozo (full, subelos, organizalos, seguimiento, campana, cierra) y `data-assets`
   (JSON, opcional) cambia las rutas de las fotos. `data-at` (ms) lo deja en pausa en ese instante y `data-photo` (ms) lo convierte en una foto fija.
   El motor de la web (funny-runtime.js) vuelve a pintar la página entera en cada cambio de estado
   (p. ej. al abrir el chat). Cada vídeo vive en un contenedor propio que se recoloca en su hueco
   nuevo, así no se reinicia. */
import { createRoot } from "react-dom/client";
import { UniboxFilm } from "@/components/crm/UniboxFilm";
import { CrmFilm, CLIPS, type CrmClip, type FilmAssets } from "@/components/crm/CrmFilm";

const hosts = new Map<string, HTMLDivElement>();

function mountAll() {
  document.querySelectorAll<HTMLElement>("[data-crm-video]").forEach((slot) => {
    const key = slot.dataset.crmVideo || "video";
    let host = hosts.get(key);
    if (!host) {
      host = document.createElement("div");
      host.className = "crmv-host";
      const clip = (slot.dataset.clip && slot.dataset.clip in CLIPS ? slot.dataset.clip : "full") as CrmClip;
      let assets: FilmAssets | undefined;
      try { assets = slot.dataset.assets ? JSON.parse(slot.dataset.assets) : undefined; } catch { assets = undefined; }
      const at = slot.dataset.at != null && slot.dataset.at !== "" ? Number(slot.dataset.at) : undefined;
      const photo = slot.dataset.photo ? Number(slot.dataset.photo) : undefined;
      const lab = slot.dataset.label || undefined;
      if (slot.dataset.film === "unibox") createRoot(host).render(<UniboxFilm label={lab} assets={assets} at={Number.isFinite(at) ? at : undefined} photo={Number.isFinite(photo) ? photo : undefined} />);
      else createRoot(host).render(<CrmFilm clip={clip} label={slot.dataset.label || undefined} assets={assets} at={Number.isFinite(at) ? at : undefined} photo={Number.isFinite(photo) ? photo : undefined} />);
      hosts.set(key, host);
    }
    if (host.parentNode !== slot) slot.appendChild(host);
  });
}

function start() {
  mountAll();
  const root = document.getElementById("dc-root");
  if (root && typeof MutationObserver !== "undefined") new MutationObserver(mountAll).observe(root, { childList: true });
}

if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start);
else start();
