import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { isCertainWarmupSubject, isSharedMailDomain, isWarmupMessage } from "@/lib/inbox-filters";
import { blockedChecker } from "@/lib/mobile-inbox";

// 24-12-2026: "que entre el 100%" — lo que llega a un buzón (entrada o spam) se ve en el Unibox.
const suelto = (subject: string, body: string) => isWarmupMessage({ subject, body, fromEmail: "x@empresa.com", linked: false, senderKnown: false });

describe("calentamiento seguro", () => {
  it("lo es con el código detrás de la barra, al final o seguido de más texto", () => {
    for (const s of ["Need help? | 0396QKE Warming", "Lucy - coffee? | KK5XRDN 0396QKE", "Lucy | M3K6ABC"]) expect(isCertainWarmupSubject(s)).toBe(true);
  });
  it("no lo es un asunto normal", () => {
    for (const s of ["holA", "RE: PROPOSTA", "Factura 2026-114 | Enero", "Webinar | MARKETING", "Pedido 0396QKE", "", null]) expect(isCertainWarmupSubject(s)).toBe(false);
  });
});

describe("una persona que escribe en español o catalán no es calentamiento", () => {
  it("las dos respuestas reales que estaban marcadas", () => {
    expect(suelto("RE: PROPOSTA", "Hola Xavier, Finalment, hem decidit que no gestionarem les campanyes internament. De moment, no veiem la necessitat, gràcies. well-known market-place")).toBe(false);
    expect(suelto("Re: Coffee Meetup", "Hola, no había nadie en la reunión, ¿podemos hablar mañana por la tarde? Gracias")).toBe(false);
  });
  it("el código manda aunque el texto esté en español, y el pool en inglés sigue siéndolo", () => {
    expect(suelto("Hola | 0396QKE mailin", "Hola, gracias por la reunión de ayer, ¿hablamos para la propuesta?")).toBe(true);
    expect(suelto("Yoga Class", "Hi there, are you coming to the class with the team?")).toBe(true);
  });
});

describe("bloquear gmail.com no esconde a quien escribe desde Gmail", () => {
  const bloqueado = blockedChecker([{ entry_type: "domain", value: "gmail.com" }, { entry_type: "domain", value: "empresa.es" }, { entry_type: "email", value: "pesado@gmail.com" }]);
  it("sólo se esconde la dirección o la empresa bloqueada a mano", () => {
    expect(bloqueado("alguien@gmail.com")).toBe(false);
    expect(bloqueado("pesado@gmail.com")).toBe(true);
    expect(bloqueado("ana@empresa.es")).toBe(true);
  });
  it("distingue el correo compartido del de una empresa", () => {
    for (const d of ["gmail.com", "hotmail.es", "yahoo.co.uk", "telefonica.net"]) expect(isSharedMailDomain(d)).toBe(true);
    for (const d of ["chipsfinder.es", "gmail.empresa.com", "mailinblack.com", "accounts.google.com", ""]) expect(isSharedMailDomain(d)).toBe(false);
  });
});

describe("una sola regla en los tres sitios", () => {
  it("las dos copias del filtro son iguales y el escritorio usa la regla de la limpieza", () => {
    const leer = (p: string) => readFileSync(p, "utf8");
    expect(leer("supabase/functions/_shared/inbox-filters.ts")).toBe(leer("src/lib/inbox-filters.ts"));
    const web = /WARMUP_CODE_PG_RE = ("[^\n]*");/.exec(leer("src/pages/Unibox.tsx"))![1];
    expect(leer("supabase/migrations/20261224130000_unibox_entra_todo.sql")).toContain(`m.subject ~ '${JSON.parse(web)}'`);
  });
  it("fetch-inbox ya no tira los avisos automáticos", () => {
    expect(readFileSync("supabase/functions/fetch-inbox/index.ts", "utf8")).not.toContain("remitente_automatico_sin_relacion");
  });
});
