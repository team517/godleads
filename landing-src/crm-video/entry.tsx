/* Vídeo y «capturas» del CRM para la web pública (20-12-2026).
   Es el MISMO componente que ve el cliente en su CRM vacío (src/components/crm/CrmDemoVideo.tsx),
   empaquetado aparte para las páginas de landing-src/web/. Se construye con:
     node scripts/build-crm-video.mjs   →  landing-src/web/crm-video.js + crm-video.css
   Uso en una página:  <div data-crm-video="hero"></div>  (vídeo)
                       <div data-crm-video="foto-ticket" data-at="7000" data-label="…"></div>  (foto fija)
   El motor de la web (funny-runtime.js) vuelve a pintar la página entera en cada cambio de estado
   (p. ej. al abrir el chat). Cada vídeo vive en un contenedor propio que se recoloca en su hueco
   nuevo, así no se reinicia. */
import { createRoot } from "react-dom/client";
import { CrmDemoVideo } from "@/components/crm/CrmDemoVideo";
import "./chips.css";

const hosts = new Map<string, HTMLDivElement>();

function mountAll() {
  document.querySelectorAll<HTMLElement>("[data-crm-video]").forEach((slot) => {
    const key = slot.dataset.crmVideo || "video";
    let host = hosts.get(key);
    if (!host) {
      host = document.createElement("div");
      host.className = "crmv-host";
      const at = slot.dataset.at ? Number(slot.dataset.at) : undefined;
      createRoot(host).render(<CrmDemoVideo at={Number.isFinite(at) ? at : undefined} label={slot.dataset.label || undefined} className={slot.dataset.class || ""} />);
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
