import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

// Unibox a pantalla completa (21-12-2026): la lista no puede desplazarse de lado (cortaba el
// logo y el nombre) y la página ocupa el alto exacto de la ventana.
const unibox = readFileSync("src/pages/Unibox.tsx", "utf8");
const layout = readFileSync("src/components/layout/AppLayout.tsx", "utf8");

describe("Unibox a pantalla completa", () => {
  it("la lista de respuestas no es más ancha que su columna", () => {
    const i = unibox.indexOf("{visibleRows.map((msg) => {");
    const scroll = unibox.slice(unibox.lastIndexOf("<ScrollArea", i), i);
    expect(scroll).toContain("[&_[data-radix-scroll-area-viewport]>div]:!block");
    expect(scroll).toContain("!overflow-x-hidden");
  });
  it("en escritorio el Unibox tiene márgenes mínimos y llena el alto de la ventana", () => {
    expect(layout).toContain('section === "unibox" ? "p-3"');
    expect(unibox).toContain("md:h-[calc(100dvh-var(--topbar-h)-24px)]");
  });
});

// Unibox con el diseño «Unibox · respuestas» (21-12-2026): 3 columnas a pantalla completa.
import { knowLines } from "@/components/unibox/UniboxSidePanel";
import type { UniboxContact } from "@/components/unibox/ContactIdentity";

describe("Unibox en 3 columnas como el diseño", () => {
  it("en escritorio la conversación se abre DENTRO de la página, al lado de la lista", () => {
    expect(unibox).toContain('window.matchMedia("(min-width: 1024px)")');
    expect(unibox).toContain("const readerInline = isDesktop && !readerExpanded;");
    expect(unibox).toContain("portalContainer={readerInline ? readingPaneRef.current : null}");
    expect(unibox).toContain("modal={!readerInline}");
    expect(unibox).toContain("onInteractOutside={(e) => { if (readerInline) e.preventDefault(); }}");
  });

  it("tiene la ficha de la derecha, la respuesta sugerida y el «Enviar» del diseño", () => {
    expect(unibox).toContain("<UniboxSidePanel");
    expect(unibox).toContain('variant="panel"');
    expect(unibox).toContain("Respuesta sugerida por Funny");
    expect(unibox).toContain("Otra versión");
    expect(unibox).toContain('placeholder="Escribe tu respuesta… o deja que Funny la escriba"');
    expect(unibox).toContain('{sending ? "Enviando…" : "Enviar"}');
  });

  it("las cifras de la cabecera salen de datos reales", () => {
    expect(unibox).toContain("Reuniones esta semana");
    expect(unibox).toContain("Tasa de respuesta");
    expect(unibox).toContain("loadBusy(from, addWeeks(from, 1))");
    expect(unibox).toContain("fetchCampaignTotals(");
    expect(unibox).toContain('{kpi.meetings ?? "—"}');
  });

  it("la lista conserva logos, filtros, carpetas y selección", () => {
    const i = unibox.indexOf("{visibleRows.map((msg) => {");
    const row = unibox.slice(i, unibox.indexOf("filtered.length > visibleRows.length", i));
    expect(row).toContain("<ContactMark email={msg.from_email}");
    expect(row).toContain("toggleBulk(msg.id)");
    expect(row).toContain("handleUnarchive(msg.id)");
    expect(unibox).toContain('data-tour="unibox-filters"');
    expect(unibox).toContain("folderPopoverOpen");
  });
});

describe("Lo que Funny sabe", () => {
  const c: UniboxContact = {
    email: "laura@nubelia.es", lead_id: "l1",
    custom_fields: { company: "Nubelia", title: "CEO", industry: "Software", city: "Barcelona" },
    verification_status: "valid", lead_status: "replied", list_name: "SaaS España",
    sent: 2, replied: 1, bounced: 0, failed: 0, campaigns: 1, received: 1, unsubscribed: false,
    first_sent_at: null, last_sent_at: null, last_replied_at: null, last_bounced_at: null, campaign_names: ["Agencias Q1"],
  };

  it("cuenta sólo lo que hay en la ficha", () => {
    const l = knowLines("laura@nubelia.es", "Laura Gómez", c, "Interesado");
    expect(l[0]).toBe("Funny ha leído su respuesta y la marca como «Interesado».");
    expect(l).toContain("CEO en Nubelia (sector software, en Barcelona).");
    expect(l).toContain("Le has enviado 2 correos (campaña «Agencias Q1»).");
    expect(l).toContain("Está en tu lista «SaaS España».");
  });

  it("sin ficha sólo dice lo que se sabe por el correo, sin inventar", () => {
    expect(knowLines("x@desconocida.com", null, null, null)).toEqual(["Trabaja en Desconocida."]);
    expect(knowLines("ana@gmail.com", "Ana", null, null)).toEqual(["Escribe desde un correo personal, no de empresa."]);
  });

  it("avisa de bajas y rebotes", () => {
    expect(knowLines("laura@nubelia.es", null, { ...c, unsubscribed: true }, null)).toContain("Se dio de baja de tus envíos.");
    expect(knowLines("laura@nubelia.es", null, { ...c, bounced: 2 }, null)).toContain("Su correo rebotó 2 veces.");
  });
});
