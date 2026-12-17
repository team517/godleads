// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { cuerpoSolicitud, engancharFormulario, leerFormulario, mensajeSolicitud, validarSolicitud } from "@/lib/landing-request";

const HTML = `
<div data-fl-request-box>
  <form data-fl-request novalidate>
    <input name="name"><input name="email"><input name="company"><input name="site">
    <input type="checkbox" name="goal" value="Cold email" checked>
    <input type="checkbox" name="goal" value="LinkedIn outreach">
    <input type="radio" name="volume" value="Up to 10k"><input type="radio" name="volume" value="10k–50k" checked>
    <textarea name="message"></textarea><input name="fax">
    <p data-fl-request-error></p>
    <button type="submit"><span data-fl-request-label>Send request</span></button>
  </form>
  <div><b data-fl-request-name></b><b data-fl-request-email></b></div>
</div>`;

function montar() {
  document.body.innerHTML = HTML;
  const form = document.querySelector("form") as HTMLFormElement;
  const set = (n: string, v: string) => { (form.querySelector(`[name="${n}"]`) as HTMLInputElement).value = v; };
  return { form, set, box: document.querySelector("[data-fl-request-box]") as HTMLElement };
}
const enviarForm = (form: HTMLFormElement) => form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
const esperar = () => new Promise((r) => setTimeout(r, 0));

describe("formulario Get started de la landing", () => {
  it("lee los campos, valida y monta el mensaje para el equipo", () => {
    const { form, set } = montar();
    set("name", "  Emma   Carter "); set("email", "Emma@Example.com"); set("company", "Voltera"); set("site", "voltera.example");
    (form.querySelector('[value="LinkedIn outreach"]') as HTMLInputElement).checked = true;
    set("message", "Vendemos a RR. HH.");
    const r = leerFormulario(form);
    expect(r).toMatchObject({ name: "Emma Carter", email: "emma@example.com", goals: ["Cold email", "LinkedIn outreach"], volume: "10k–50k", trap: "" });
    expect(validarSolicitud(r)).toBeNull();
    const m = mensajeSolicitud(r);
    expect(m).toContain("Quiere: Cold email, LinkedIn outreach");
    expect(m).toContain("Correos al mes: 10k–50k");
    expect(m).toContain("Web: voltera.example");
    expect(m).toContain("Vendemos a RR. HH.");
    expect(cuerpoSolicitud(r, "v123456789")).toMatchObject({ action: "create_request", visitor_id: "v123456789", company: "Voltera", topic: "Landing · Get started" });
  });

  it("pide nombre y un correo válido", () => {
    const base = { name: "Emma", email: "emma@example.com", company: "", site: "", goals: [], volume: "", message: "", trap: "" };
    expect(validarSolicitud({ ...base, name: "E" })?.field).toBe("name");
    expect(validarSolicitud({ ...base, email: "emma@" })?.field).toBe("email");
  });

  it("al enviar llama a chat-hub y enseña el aviso de enviado", async () => {
    const { form, set, box } = montar();
    const enviar = vi.fn().mockResolvedValue({ ok: true });
    engancharFormulario(document, enviar, () => "v123456789");
    set("name", "Emma Carter"); set("email", "emma@example.com");
    enviarForm(form);
    await esperar();
    expect(enviar).toHaveBeenCalledTimes(1);
    expect(enviar.mock.calls[0][0]).toMatchObject({ action: "create_request", name: "Emma Carter", email: "emma@example.com" });
    expect(box.getAttribute("data-state")).toBe("done");
    expect(box.querySelector("[data-fl-request-name]")?.textContent).toBe("Emma");
  });

  it("con datos mal no envía y marca el campo; si falla el envío, avisa sin perder el formulario", async () => {
    const { form, set, box } = montar();
    const enviar = vi.fn().mockRejectedValue(new Error("caído"));
    engancharFormulario(document, enviar, () => null);
    set("name", "Emma"); set("email", "no-es-correo");
    enviarForm(form);
    await esperar();
    expect(enviar).not.toHaveBeenCalled();
    expect(form.querySelector('[name="email"]')?.getAttribute("aria-invalid")).toBe("true");
    set("email", "emma@example.com");
    enviarForm(form);
    await esperar(); await esperar();
    expect(enviar).toHaveBeenCalledTimes(1);
    expect(box.getAttribute("data-state")).toBeNull();
    expect(form.querySelector("[data-fl-request-error]")?.textContent).toMatch(/couldn't send/);
  });

  it("el campo trampa relleno (bot) no manda nada", async () => {
    const { form, set, box } = montar();
    const enviar = vi.fn();
    engancharFormulario(document, enviar, () => null);
    set("name", "Bot"); set("email", "bot@example.com"); set("fax", "spam");
    enviarForm(form);
    await esperar();
    expect(enviar).not.toHaveBeenCalled();
    expect(box.getAttribute("data-state")).toBe("done");
  });
});
