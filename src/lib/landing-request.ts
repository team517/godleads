// Formulario «Get started» de la landing (17-12-2026): sustituye a la tabla de planes de pago. El
// diseño vive en landing-src/funnyleads/index.html (form[data-fl-request]); aquí, desde fuera del
// marco como el resto de enlaces (ver Landing.tsx), se valida y se manda al equipo con la misma
// petición que «Hablar con el equipo» del chat (chat-hub → team_requests + aviso a team@).

export type LandingRequest = {
  name: string;
  email: string;
  company: string;
  /** A quién vende (opcional). */
  audience: string;
  /** Lo que más quiere (beneficios marcados). */
  goals: string[];
  /** Clientes nuevos que quiere al mes (1–5, 5–10…). */
  clients: string;
  message: string;
  /** Campo trampa: los bots lo rellenan, las personas no lo ven. */
  trap: string;
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const limpio = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

export function leerFormulario(form: HTMLFormElement): LandingRequest {
  const fd = new FormData(form);
  return {
    name: limpio(fd.get("name"), 120),
    email: limpio(fd.get("email"), 200).toLowerCase(),
    company: limpio(fd.get("company"), 160),
    audience: limpio(fd.get("audience"), 200),
    goals: fd.getAll("goal").map((g) => limpio(g, 60)).filter(Boolean),
    clients: limpio(fd.get("clients"), 40),
    message: String(fd.get("message") ?? "").trim().slice(0, 1500),
    trap: limpio(fd.get("fax"), 200),
  };
}

/** Error para el visitante (en inglés, como la landing) y el campo a marcar, o null si vale. */
export function validarSolicitud(r: LandingRequest): { field: "name" | "email"; error: string } | null {
  if (r.name.length < 2) return { field: "name", error: "Please tell us your name." };
  if (!EMAIL_RE.test(r.email)) return { field: "email", error: "That email doesn't look right." };
  return null;
}

/** El mensaje que le llega al equipo: todo lo elegido, legible de un vistazo. */
export function mensajeSolicitud(r: LandingRequest): string {
  const lineas = [
    "Solicitud desde el formulario de la landing (Get started).",
    r.clients ? `Clientes nuevos que quiere al mes: ${r.clients}` : "",
    r.goals.length ? `Lo que más quiere: ${r.goals.join(", ")}` : "",
    r.audience ? `Vende a: ${r.audience}` : "",
    r.message ? `\nMensaje:\n${r.message}` : "",
  ];
  return lineas.filter(Boolean).join("\n");
}

export function cuerpoSolicitud(r: LandingRequest, visitorId: string | null) {
  return {
    action: "create_request",
    visitor_id: visitorId,
    name: r.name,
    email: r.email,
    company: r.company || null,
    topic: "Landing · Get started",
    message: mensajeSolicitud(r),
  };
}

type Enviar = (body: Record<string, unknown>) => Promise<unknown>;

/** Engancha el formulario de la landing. Escucha en el propio Document (en captura), no en el
 *  formulario: la página puede volver a pintar su contenido después de cargar. */
export function engancharFormulario(doc: Document, enviar: Enviar, visitorId: () => string | null): void {
  // Los oyentes se ponen una vez; leen siempre la última configuración.
  const d = doc as Document & { __flRequest?: { enviar: Enviar; visitorId: () => string | null } };
  const yaEstaba = !!d.__flRequest;
  d.__flRequest = { enviar, visitorId };
  if (yaEstaba) return;
  const partes = (form: HTMLFormElement) => ({
    box: form.closest<HTMLElement>("[data-fl-request-box]"),
    err: form.querySelector<HTMLElement>("[data-fl-request-error]"),
    btn: form.querySelector<HTMLButtonElement>("button[type=submit]"),
    label: form.querySelector<HTMLElement>("[data-fl-request-label]"),
  });
  const marcar = (form: HTMLFormElement, campo: string | null) => {
    form.querySelectorAll("input[aria-invalid]").forEach((i) => i.removeAttribute("aria-invalid"));
    if (campo) form.querySelector(`[name="${campo}"]`)?.setAttribute("aria-invalid", "true");
  };
  doc.addEventListener("input", (e) => {
    const form = (e.target as Element | null)?.closest?.("form[data-fl-request]") as HTMLFormElement | null;
    if (!form) return;
    const { err } = partes(form);
    if (err?.textContent) { err.textContent = ""; marcar(form, null); }
  }, true);
  doc.addEventListener("submit", async (e) => {
    const form = (e.target as Element | null)?.closest?.("form[data-fl-request]") as HTMLFormElement | null;
    if (!form) return;
    e.preventDefault();
    const { box, err, btn, label } = partes(form);
    if (btn?.disabled) return;
    const r = leerFormulario(form);
    const mal = validarSolicitud(r);
    if (mal) {
      if (err) err.textContent = mal.error;
      marcar(form, mal.field);
      (form.querySelector(`[name="${mal.field}"]`) as HTMLInputElement | null)?.focus();
      return;
    }
    marcar(form, null);
    if (err) err.textContent = "";
    const hecho = () => {
      const n = box?.querySelector("[data-fl-request-name]"); if (n) n.textContent = r.name.split(" ")[0];
      const m = box?.querySelector("[data-fl-request-email]"); if (m) m.textContent = r.email;
      box?.setAttribute("data-state", "done");
    };
    if (r.trap) { hecho(); return; } // bot: se le da por enviado y no se guarda nada
    if (btn) btn.disabled = true;
    const textoBoton = label?.textContent || "";
    if (label) label.textContent = "Sending…";
    try {
      const cfg = d.__flRequest!;
      await cfg.enviar(cuerpoSolicitud(r, cfg.visitorId()));
      hecho();
    } catch {
      if (err) err.textContent = "We couldn't send it right now. Try again in a moment or book a demo below.";
    } finally {
      if (btn) btn.disabled = false;
      if (label) label.textContent = textoBoton;
    }
  }, true);
}
