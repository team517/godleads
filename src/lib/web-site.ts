/* Web pública de Funnyleads (18-12-2026): las páginas del diseño «Funnyleads rebranding».
   Cada una es un HTML propio en public/landing/web/ (ver scripts/build-landing.mjs) y aquí se decide
   qué dirección enseña cuál y qué se manda al equipo desde sus formularios. Todo puro, con prueba. */
import webManifest from "../../landing-src/web/manifest.json";
import rutasEn from "../../landing-src/web-en/rutas.json";
import type { WebLang } from "@/lib/web-lang";

export type WebPage = { path: string; file: string; title: string; description: string };

export const WEB_PAGES: WebPage[] = [
  { path: "/", file: "index.html", title: "Funnyleads · Reuniones con tu cliente ideal, en piloto automático",
    description: "Encuentra leads, escríbeles por email y LinkedIn y responde a los interesados. Todo desde una conversación con Funny o desde el portal." },
  { path: "/buscar-leads", file: "buscar-leads.html", title: "Buscar leads · Funnyleads",
    description: "Encuentra a tu cliente ideal en segundos: filtra por cargo, sector y señales de compra, o descríbeselo a Funny. Emails verificados." },
  { path: "/agentes-ia", file: "agentes-ia.html", title: "Agentes IA · Funnyleads",
    description: "Agentes especializados que buscan leads, lanzan campañas, responden y agendan reuniones." },
  { path: "/campanas", file: "campanas.html", title: "Campañas de email y LinkedIn · Funnyleads",
    description: "Secuencias de email y LinkedIn que llegan a la bandeja de entrada, con Funny respondiendo a los interesados." },
  // 20-12-2026: «/crm» es el CRM de la aplicación (con sesión); la página pública va en /crm-ventas.
  { path: "/crm-ventas", file: "crm.html", title: "CRM · Funnyleads",
    description: "Tus interesados entran solos desde tus campañas. Sube tus clientes, agenda con Google Calendar, haz seguimiento y crea campañas con ellos en dos clics." },
  { path: "/precios", file: "precios.html", title: "Precios · Funnyleads",
    description: "Un plan a tu medida, sin sorpresas: cuéntanos qué quieres conseguir y te enviamos una propuesta cerrada en menos de 24 horas." },
  { path: "/formacion", file: "formacion.html", title: "Formación · Funny Academy",
    description: "Rutas de vídeo y tres guías para aprender a conseguir clientes con cold email. La primera, Propuestas de 5M€, gratis en PDF." },
  // 21-12-2026: las tres guías de Formación (la primera gratis, con su PDF en /guias/; las otras, para clientes).
  { path: "/formacion/propuestas-5m", file: "guia-propuestas.html", title: "Propuestas de 5M€ · Guía gratis · Funnyleads",
    description: "Guía gratis en PDF: cómo crear propuestas tan claras y tan valiosas que tu cliente ideal quiera decir que sí. Con la historia de Xavi." },
  { path: "/formacion/maquina-de-ventas", file: "guia-maquina.html", title: "Crea una máquina de ventas · Guía · Funnyleads",
    description: "Monta un sistema que busque leads, escriba, responda y agende reuniones cada semana. Guía para clientes de Funnyleads." },
  { path: "/formacion/mejora-tu-vida", file: "guia-vida.html", title: "Mejora tu vida con Funnyleads · Guía · Funnyleads",
    description: "Delega lo repetitivo y recupera tiempo para lo que de verdad importa. Guía para clientes de Funnyleads." },
  { path: "/programa-partners", file: "partners.html", title: "Partners · Funnyleads",
    description: "Crece con nosotros y cobra por ello: afiliados, agencias partner y recomienda a un amigo." },
  { path: "/cuentas-de-correo", file: "cuentas-de-correo.html", title: "Cuentas de correo · Funnyleads",
    description: "Buzones de Google Workspace y Microsoft 365 listos para enviar: dominios, DNS y calentamiento incluidos. Pide presupuesto." },
  { path: "/funny-ia", file: "funny-ia.html", title: "Funny IA · Funnyleads",
    description: "La IA que entiende tu negocio y monta tus campañas: lee tu web, encuentra a tu cliente ideal, escribe la secuencia y tú solo apruebas." },
  { path: "/funny-verified", file: "funny-verified.html", title: "Funny Verified · Verificador de correos · Funnyleads",
    description: "Sube tu lista y Funny comprueba correo a correo cuáles existen. Descárgala limpia en CSV o Excel, o llévala directa a tu campaña." },
];

/** Título y descripción en inglés, por la dirección en español. Las direcciones, en landing-src/web-en/rutas.json. */
const EN: Record<string, [title: string, description: string]> = {
  "/": ["Funnyleads · Meetings with your ideal client, on autopilot",
    "Find leads, reach them by email and LinkedIn, and reply to the interested ones. All from a chat with Funny or from the portal."],
  "/buscar-leads": ["Find leads · Funnyleads",
    "Find your ideal client in seconds: filter by role, sector and buying signals, or describe them to Funny. Verified emails."],
  "/agentes-ia": ["AI agents · Funnyleads",
    "Specialised agents that find leads, launch campaigns, reply and book meetings."],
  "/campanas": ["Email and LinkedIn campaigns · Funnyleads",
    "Email and LinkedIn sequences that reach the inbox, with Funny replying to the interested leads."],
  "/crm-ventas": ["CRM · Funnyleads",
    "Interested leads come in on their own from your campaigns. Upload your clients, book with Google Calendar, follow up and create campaigns with them in two clicks."],
  "/precios": ["Pricing · Funnyleads",
    "A plan made for you, no surprises: tell us what you want to achieve and we'll send you a fixed proposal in under 24 hours."],
  "/formacion": ["Academy · Funny Academy",
    "Video courses and three guides to learn how to win clients with cold email. The first one, €5M Proposals, is a free PDF."],
  "/formacion/propuestas-5m": ["€5M Proposals · Free guide · Funnyleads",
    "Free PDF guide (in Spanish): how to create proposals so clear and so valuable that your ideal client wants to say yes. With Xavi's story."],
  "/formacion/maquina-de-ventas": ["Build a sales machine · Guide · Funnyleads",
    "Build a system that finds leads, writes, replies and books meetings every week. A guide for Funnyleads customers."],
  "/formacion/mejora-tu-vida": ["Improve your life with Funnyleads · Guide · Funnyleads",
    "Hand off the repetitive work and win back time for what really matters. A guide for Funnyleads customers."],
  "/programa-partners": ["Partners · Funnyleads",
    "Grow with us and get paid for it: affiliates, partner agencies and refer a friend."],
  "/cuentas-de-correo": ["Email accounts · Funnyleads",
    "Google Workspace and Microsoft 365 mailboxes ready to send: domains, DNS and warm-up included. Get a quote."],
  "/funny-ia": ["Funny AI · Funnyleads",
    "The AI that understands your business and builds your campaigns: it reads your website, finds your ideal client, writes the sequence and you just approve."],
  "/funny-verified": ["Funny Verified · Email verifier · Funnyleads",
    "Upload your list and Funny checks, one by one, which emails really exist. Download it clean as CSV or Excel, or send it straight to your campaign."],
};

export const WEB_PAGES_EN: WebPage[] = WEB_PAGES.map((w) => ({
  path: (rutasEn as Record<string, string>)[w.path], file: `en-${w.file}`, title: EN[w.path][0], description: EN[w.path][1],
}));

export const webPages = (lang: WebLang) => (lang === "en" ? WEB_PAGES_EN : WEB_PAGES);

/** La misma página en los dos idiomas (direcciones para las banderas y para Google). */
export function webAlternates(page: WebPage): { es: string; en: string } {
  const i = Math.max(WEB_PAGES.indexOf(page), WEB_PAGES_EN.indexOf(page));
  return { es: WEB_PAGES[i].path, en: WEB_PAGES_EN[i].path };
}

const norm = (p: string) => (p.length > 1 ? p.replace(/\/+$/, "") : p) || "/";

/** La página de la web para una dirección (sin «?» ni «#»), o null si no es de la web. */
export function webPageFor(pathname: string): WebPage | null {
  const p = norm(pathname.split(/[?#]/)[0] || "/");
  return WEB_PAGES.find((w) => w.path === p) ?? WEB_PAGES_EN.find((w) => w.path === p) ?? null;
}

export function isWebPath(pathname: string): boolean {
  return webPageFor(pathname) !== null;
}

/** Versión de una página: cambia si cambia ella o el archivo que la conecta (web.js). */
export function webPageVersion(file: string): string {
  const { files, en } = webManifest as { en: string; files: { path: string; sha256: string }[] };
  // La página en inglés sale de la española y de los diccionarios: cambia si cambia cualquiera de los dos.
  if (file.startsWith("en-")) return `${webPageVersion(file.slice(3))}${en.slice(0, 6)}`;
  const sha = (p: string) => files.find((f) => f.path === p)?.sha256 ?? "0";
  // La página del CRM carga además el vídeo empaquetado (crm-video.js/.css): si cambia, cambia la versión.
  const extra = file === "crm.html" ? `${sha("crm-video.js").slice(0, 4)}${sha("crm-video.css").slice(0, 2)}` : "";
  return `${sha(file).slice(0, 8)}${sha("web.js").slice(0, 4)}${extra}`;
}

export function webPageSrc(page: WebPage): string {
  return `/landing/web/${page.file}?v=${webPageVersion(page.file)}`;
}

/** Lo que manda web.js al enviar un formulario de la web. */
export type WebRequest = {
  page: string; name: string; email: string; company?: string; web?: string;
  select?: string; message?: string; chips?: string[];
};

const TOPICS: Record<string, string> = {
  precios: "Web · Pide tu propuesta",
  partners: "Web · Quiero ser partner",
};

/** Texto del mensaje para el equipo (en las mismas palabras que el formulario). */
export function mensajeWeb(r: WebRequest): string {
  const lines: string[] = [];
  const add = (label: string, v?: string) => { if (v && v.trim()) lines.push(`${label}: ${v.trim()}`); };
  add("Empresa", r.company);
  add("Web", r.web);
  if (r.page === "partners") {
    add("Programa", (r.chips ?? []).join(", "));
    add("Empresas a las que llega", r.select);
  } else {
    add("Tamaño del equipo comercial", r.select);
    add("Qué necesita", (r.chips ?? []).join(", "));
  }
  if (r.message && r.message.trim()) lines.push("", r.message.trim());
  return lines.join("\n");
}

/** Cuerpo para chat-hub (create_request): llega a Mensajes y por email al equipo. */
export function cuerpoSolicitudWeb(r: WebRequest, visitor: string) {
  return {
    action: "create_request",
    visitor_id: visitor,
    name: r.name.trim().slice(0, 120),
    email: r.email.trim().slice(0, 200),
    company: (r.company ?? "").trim().slice(0, 160),
    topic: TOPICS[r.page] ?? `Web · ${r.page || "formulario"}`,
    message: mensajeWeb(r).slice(0, 4000),
  };
}
