import { describe, expect, it } from "vitest";
import { cleanBodyHtml, quotedMail, parseQuotedText, prettyQuoteDate } from "@/lib/unibox-text";

// Caso real (21-12-2026): la respuesta llegaba con «------ Mensaje original ------» y las líneas
// De/Para/Fecha/Asunto sin «:», y la Unibox lo enseñaba todo junto, como si fuera un solo mensaje.
const WEBMAIL = `<div>&nbsp;&nbsp; Buenas, disculpa</div><div>&nbsp;&nbsp; Se ha cortado y aqui no entra nadie. ¿ Todo está ok?</div>
<div><br></div><div>------ Mensaje original ------</div>
<table><tr><th>De</th><td>"Xavier falco" &lt;team@ejemplo.com&gt;</td></tr>
<tr><th>Para</th><td><a href="mailto:agarcia@cliente.es">agarcia@cliente.es</a></td></tr>
<tr><th>Fecha</th><td>21/12/2026 11:30:07</td></tr>
<tr><th>Asunto</th><td>[DE] Empezamos en 30 minutos</td></tr></table>
<div>Hola Alberto, te paso el enlace de la reunión.</div>`;

describe("Unibox — la cita va aparte y ordenada", () => {
  it("corta en «------ Mensaje original ------» y quita la sangría de espacios duros", () => {
    const body = cleanBodyHtml(WEBMAIL);
    expect(body).toContain("Buenas, disculpa");
    expect(body).toContain("Todo está ok?");
    expect(body).not.toMatch(/Mensaje original|Empezamos en 30 minutos|team@ejemplo/);
    expect(body).not.toMatch(/<div>(?:&nbsp;|\u00a0)/);
  });

  it("lee quién, a quién, cuándo y el asunto del mensaje citado", () => {
    const q = quotedMail({ body_html: WEBMAIL, body_text: "" });
    expect(q).toMatchObject({
      from: "Xavier falco", fromEmail: "team@ejemplo.com", to: "agarcia@cliente.es",
      date: "21 dic 2026, 11:30", subject: "[DE] Empezamos en 30 minutos",
    });
    expect(q?.body).toBe("Hola Alberto, te paso el enlace de la reunión.");
  });

  it("también con «De: / Enviado:» sin negrita y en texto plano", () => {
    const html = `<p>Perfecto, gracias.</p><p>De: Ana Ruiz &lt;ana@x.es&gt;<br>Enviado: lunes, 14 de septiembre de 2026 9:58<br>Asunto: Re: Propuesta</p><p>Texto viejo</p>`;
    expect(cleanBodyHtml(html)).not.toContain("Texto viejo");
    expect(quotedMail({ body_html: html })).toMatchObject({ from: "Ana Ruiz", fromEmail: "ana@x.es", subject: expect.stringContaining("Propuesta"), body: "Texto viejo" });
    const t = quotedMail({ body_html: null, body_text: "Vale, hablamos.\n\nEl jue, 21 dic 2026 a las 11:30, Xavier <x@y.com>\nescribió:\n> Hola Ana" });
    expect(t).toMatchObject({ from: "Xavier", fromEmail: "x@y.com", body: "Hola Ana" });
  });

  it("sin cita no inventa nada", () => {
    expect(quotedMail({ body_html: "<p>Solo esto, sin hilo citado.</p>" })).toBeNull();
    expect(quotedMail({ body_html: null, body_text: "Hola, me interesa." })).toBeNull();
    expect(parseQuotedText("")).toBeNull();
  });

  it("fechas: la española se ordena, lo demás se deja", () => {
    expect(prettyQuoteDate("21/12/2026 11:30:07")).toBe("21 dic 2026, 11:30");
    expect(prettyQuoteDate("lunes, 14 de septiembre de 2026 9:58")).toBe("lunes, 14 de septiembre de 2026 9:58");
  });
});
