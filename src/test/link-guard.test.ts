import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { fixBlockedLinks } from "../../supabase/functions/_shared/link-guard";
import { calendlyHeight, REUNION_CALENDLY_URL, reunionEmbedUrl } from "@/pages/Reunion";

/* 06-10-2026: el enlace calendly.com/onepulso/30min vuelve a no entregar (IONOS lo enruta por un
   servidor en Spamhaus; 6 de 8 respuestas con él rebotaron; las pruebas del dueño a Gmail con la
   plantilla no llegaron). Se cambia por la URL de perfil, que entrega, y se avisa del cambio. */
describe("guardián de enlaces", () => {
  it("cambia /30min por la URL de perfil, en el texto y en el href", () => {
    const tpl = 'Buenas, te paso mi calendario\n<a href="https://calendly.com/onepulso/30min">https://calendly.com/onepulso/30min</a>\nsaludos';
    const r = fixBlockedLinks(tpl);
    expect(r.text).not.toContain("/30min");
    expect(r.text).toContain('<a href="https://calendly.com/onepulso">https://calendly.com/onepulso</a>');
    expect(r.fixes).toEqual([{ from: "calendly.com/onepulso/30min", to: "calendly.com/onepulso" }]);
    expect(r.blocked).toEqual([]);
  });
  it("también con www, barra final o parámetros", () => {
    const r = fixBlockedLinks("ver https://www.calendly.com/onepulso/30min/?month=2026-10 ya");
    expect(r.text).toBe("ver https://calendly.com/onepulso ya");
  });
  it("cualquier otro evento de esa cuenta de Calendly también va por el perfil", () => {
    const r = fixBlockedLinks('<a href="https://calendly.com/onepulso/15min">reserva</a> y https://calendly.com/onepulso/demo-rapida');
    expect(r.text).toBe('<a href="https://calendly.com/onepulso">reserva</a> y https://calendly.com/onepulso');
  });
  it("no toca lo que entrega", () => {
    for (const s of ["Hola, https://calendly.com/onepulso", "https://calendly.com/kingofleadsdigital/30min", "sin enlaces", ""]) {
      const r = fixBlockedLinks(s);
      expect(r.text).toBe(s);
      expect(r.fixes).toEqual([]);
      expect(r.blocked).toEqual([]);
    }
  });
  it("/funnyleads va a la página propia, directo al evento, con texto y destino iguales", () => {
    const to = "https://www.funnyleads.com/reunion";
    const r = fixBlockedLinks('Te paso mi agenda:\n<a href="https://calendly.com/onepulso/funnyleads">https://calendly.com/onepulso/funnyleads</a>');
    expect(r.text).toBe(`Te paso mi agenda:\n<a href="${to}">${to}</a>`);
    expect(r.fixes).toEqual([{ from: "calendly.com/onepulso/funnyleads", to: "www.funnyleads.com/reunion" }]);
    expect(fixBlockedLinks("https://calendly.com/onepulso/funnyleads?month=2026-12.").text).toContain(to);
    expect(fixBlockedLinks("https://calendly.com/onepulso/funnyleads/2026-12-28T10:00:00+01:00?month=2026-12 vale").text).toBe(`${to} vale`);
    // Otro evento que empieza igual no es ese evento.
    expect(fixBlockedLinks("https://calendly.com/onepulso/funnyleads-2").text).toBe("https://calendly.com/onepulso");
  });
  it("también los escritos sin https://, y respeta la puntuación de la frase", () => {
    expect(fixBlockedLinks("Reserva en calendly.com/onepulso/funnyleads.").text).toBe("Reserva en https://www.funnyleads.com/reunion.");
    expect(fixBlockedLinks("(www.calendly.com/onepulso/30min)").text).toBe("(https://calendly.com/onepulso)");
  });
  it("no toca trozos de otras direcciones ni el resultado de la propia regla", () => {
    for (const s of ["https://micalendly.com/onepulso/30min", "https://web.com/calendly.com/onepulso/30min", "https://www.funnyleads.com/reunion", "calendly.com/onepulso", "calendly.com/onepulso/"]) {
      expect(fixBlockedLinks(s).text).toBe(s);
    }
  });
  it("send-email pasa también la cita por el guardián", () => {
    const src = readFileSync(resolve(process.cwd(), "supabase/functions/send-email/index.ts"), "utf8");
    expect(src).toMatch(/quoteHtml:[^\n]*fixBlockedLinks\(String\(quote_html\)\)\.text/);
  });
  it("la página a la que apunta la regla existe y abre ese mismo evento", () => {
    expect(readFileSync(resolve(process.cwd(), "src/App.tsx"), "utf8")).toContain('path="/reunion/:slug?"');
    expect(REUNION_CALENDLY_URL).toBe("https://calendly.com/onepulso/funnyleads");
    expect(reunionEmbedUrl("www.funnyleads.com")).toBe("https://calendly.com/onepulso/funnyleads?embed_domain=www.funnyleads.com&embed_type=Inline");
  });
  it("la altura solo la manda Calendly", () => {
    const msg = { event: "calendly.page_height", payload: { height: "912px" } };
    expect(calendlyHeight("https://calendly.com", msg)).toBe(912);
    expect(calendlyHeight("https://otro.com", msg)).toBeNull();
    expect(calendlyHeight("https://calendly.com", { event: "calendly.date_and_time_selected" })).toBeNull();
  });
});
