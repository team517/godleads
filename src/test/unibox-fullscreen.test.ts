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
import { funnyKnows } from "@/components/unibox/UniboxSidePanel";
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

  it("enseña a qué se dedica la empresa, si decide y su tamaño (export de Apollo)", () => {
    const k = funnyKnows("laura@nubelia.es", "Laura Gómez", {
      ...c,
      custom_fields: {
        company: "Nubelia", title: "Head of Sales", seniority: "director", city: "Barcelona", industry: "software",
        "Company Short Description": "Nubelia hace software de nóminas para pymes.",
        "# Employees": "120", "Annual Revenue": "5000000", "Person Linkedin Url": "http://www.linkedin.com/in/laura",
      },
    });
    expect(k.description).toBe("Nubelia hace software de nóminas para pymes.");
    expect(k.decider).toBe(false);
    expect(k.facts).toEqual(["120 empleados", "Factura ~5 M $", "Software", "Barcelona"]);
    expect(k.linkedin).toBe("http://www.linkedin.com/in/laura");
    expect(k.warnings).toEqual([]);
  });

  it("marca a quien firma la compra", () => {
    expect(funnyKnows("laura@nubelia.es", null, c).decider).toBe(true);
    expect(funnyKnows("laura@nubelia.es", null, { ...c, custom_fields: { company: "Nubelia", seniority: "founder" } }).decider).toBe(true);
    expect(funnyKnows("laura@nubelia.es", null, { ...c, custom_fields: { company: "Nubelia", title: "Fundadora y directora" } }).decider).toBe(true);
    expect(funnyKnows("laura@nubelia.es", null, { ...c, custom_fields: { company: "Nubelia", title: "Account Executive" } }).decider).toBe(false);
  });

  it("si la ficha no trae nada útil, no se inventa nada (la caja no sale)", () => {
    expect(funnyKnows("x@desconocida.com", null, null)).toEqual({ description: null, decider: false, facts: [], linkedin: null, phone: null, title: "", warnings: [] });
    const gmail = funnyKnows("ana@gmail.com", "Ana", { ...c, email: "ana@gmail.com", custom_fields: { description: "Algo", "# employees": "50" } });
    expect(gmail.description).toBeNull();
    expect(gmail.facts).toEqual([]);
  });

  it("avisa de bajas y rebotes", () => {
    expect(funnyKnows("laura@nubelia.es", null, { ...c, unsubscribed: true }).warnings).toEqual(["Se dio de baja de tus envíos."]);
    expect(funnyKnows("laura@nubelia.es", null, { ...c, bounced: 2 }).warnings).toEqual(["Su correo rebotó 2 veces."]);
  });
});

// Firma de la respuesta (21-12-2026): teléfono, LinkedIn y cargo del contacto, nunca los nuestros.
import { replySignature } from "@/lib/reply-signature";

describe("Lo que Funny sabe lee la firma de su respuesta", () => {
  it("saca su teléfono, su LinkedIn y su cargo, y no el nuestro del hilo citado", () => {
    const body = "Hola Xavi, sí, nos interesa.\n\nUn saludo,\nLaura Gómez\nCEO · Nubelia\nTel. +34 612 345 678\nhttps://www.linkedin.com/in/laura-gomez\n\nEl lun, 15 dic 2026 a las 10:02, Xavi <x@f.test> escribió:\n> Mi móvil es +34 699 000 111\n> https://www.linkedin.com/in/xavi";
    expect(replySignature([{ body_text: body }], "Laura Gómez")).toEqual({
      phone: "+34 612 345 678", linkedin: "https://www.linkedin.com/in/laura-gomez", title: "CEO",
    });
  });

  it("acepta móviles españoles sin prefijo y no confunde fechas ni pedidos", () => {
    expect(replySignature([{ body_text: "Me interesa.\n\nAna Ruiz\nMóvil: 655 44 33 22" }], "Ana Ruiz").phone).toBe("655 44 33 22");
    expect(replySignature([{ body_text: "Pedido 2026-12-21 nº 123456789012\nGracias" }], "Ana").phone).toBeNull();
    expect(replySignature([{ body_text: "Vale, hablamos.\nPablo" }], "Pablo")).toEqual({ phone: null, linkedin: null, title: null });
  });

  it("el teléfono de la firma hace que salga la ficha aunque no haya datos del lead", () => {
    const k = funnyKnows("ana@gmail.com", "Ana", null, { phone: "655 44 33 22", linkedin: null, title: null });
    expect(k.phone).toBe("655 44 33 22");
    expect(funnyKnows("x@y.es", "X", null, { phone: null, linkedin: null, title: "Fundadora" }).decider).toBe(true);
  });
});

describe("Unibox en modo oscuro", () => {
  it("el correo va sobre papel oscuro con letra clara (antes: fondo crema y letra blanca)", () => {
    const i = unibox.indexOf("const MAIL_PAPER");
    const paper = unibox.slice(i, unibox.indexOf(";", i));
    expect(paper).toContain("dark:bg-[#161B2A]");
    expect(paper).toContain("dark:[&_*]:!text-[#E6E8EE]");
    expect(paper).not.toContain("dark:bg-[#f5f3ef]");
    expect(paper).not.toContain("dark:text-[#14131a]");
  });
});

// 21-12-2026: fuera la caja «Lo que Funny sabe» (casi nunca tenía nada que enseñar) y los filtros
// de la lista (Interesados, Preguntas…) se ven todos sin deslizar de lado.
describe("Unibox sin «Lo que Funny sabe» y con los filtros a la vista", () => {
  const panel = readFileSync("src/components/unibox/UniboxSidePanel.tsx", "utf8");
  it("la ficha de la derecha ya no tiene la caja", () => {
    expect(panel).not.toContain(">Lo que Funny sabe<");
    expect(panel).not.toContain("Decide la compra");
  });
  it("los filtros saltan de línea en vez de desplazarse de lado", () => {
    const i = unibox.indexOf('data-tour="unibox-filters"');
    const row = unibox.slice(unibox.lastIndexOf("<div", i), unibox.indexOf(">", i));
    expect(row).toContain("flex-wrap");
    expect(row).not.toContain("overflow-x-auto");
    expect(row).not.toContain("no-scrollbar");
  });
});
