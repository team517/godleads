import { describe, expect, it, vi } from "vitest";
import {
  buildConversations, deriveStatus, detailDate, displayName, editorToSource, effectiveStatus, EMPTY_FILTERS,
  filterConversations, isMobileReply, labelsForStatus, listDate, dayLabel, bubbleTime, quoteHeader, replySubject, statusCounts,
  statusFromCategory, retryOnce, FIRST_LOAD_RETRY_MS, SLOW_LOAD_NOTICE_MS, type InboxRow, type LeadStatus,
} from "@/lib/mobile-inbox";
import { isMobileAppPath, mobileAppUrl, notificationTarget, shouldOpenMobileApp, uniboxAllowed } from "@/lib/mobile-app";

let n = 0;
const row = (o: Partial<InboxRow>): InboxRow => ({
  id: `m${++n}`, account_id: "a1", lead_id: "l1", campaign_id: "c1", from_email: "x@empresa.es",
  subject: "Re: hola", body_text: "texto", received_at: "2026-10-02T10:00:00Z", is_read: false, labels: [], ...o,
});

describe("estados del contacto", () => {
  it("cada categoría del clasificador va a su estado de Instantly", () => {
    expect(statusFromCategory("interested")).toBe("interested");
    expect(statusFromCategory("question")).toBe("interested");
    expect(statusFromCategory("not_interested")).toBe("not_interested");
    expect(statusFromCategory("no_contactar")).toBe("not_interested");
    expect(statusFromCategory("derivado")).toBe("wrong_person");
    expect(statusFromCategory("out_of_office")).toBe("out_of_office");
    expect(statusFromCategory("neutral")).toBe("lead");
  });

  it("un fuera de la oficina DESPUÉS de un interesado no le quita el interés", () => {
    const msgs = [
      row({ labels: ["Fuera / Auto"], received_at: "2026-10-03T10:00:00Z" }),
      row({ labels: ["Interesado"], received_at: "2026-10-01T10:00:00Z" }),
    ];
    expect(deriveStatus(msgs)).toBe("interested");
    expect(deriveStatus([row({ labels: ["Fuera / Auto"] })])).toBe("out_of_office");
  });

  it("lo elegido a mano manda sobre lo deducido", () => {
    const [c] = buildConversations([row({ labels: ["Interesado"] })]);
    expect(effectiveStatus(c, new Map())).toBe("interested");
    expect(effectiveStatus(c, new Map<string, LeadStatus>([["x@empresa.es", "meeting_booked"]]))).toBe("meeting_booked");
  });

  it("las etiquetas del escritorio siguen al estado elegido en el móvil", () => {
    expect(labelsForStatus(["Interesado", "IA"], "not_interested")).toEqual(["IA", "No interesado"]);
    expect(labelsForStatus(["No interesado", "Importante"], "meeting_booked")).toEqual(["Importante", "Interesado"]);
    expect(labelsForStatus(["Interesado"], "closed")).toBeNull(); // ya está
    expect(labelsForStatus(["No contactar"], "not_interested")).toBeNull(); // más fuerte, se respeta
    expect(labelsForStatus(["Pregunta"], "lead")).toBeNull(); // Lead no toca nada
    expect(labelsForStatus([], "wrong_person")).toEqual(["Derivado"]);
    expect(labelsForStatus(null, "out_of_office")).toEqual(["Fuera / Auto"]);
  });
});

describe("conversaciones", () => {
  it("se enseña todo lo de \"Todos\" (warm-up y rebotes incluidos); sólo se quita lo archivado", () => {
    expect(isMobileReply(row({}))).toBe(true);
    expect(isMobileReply(row({ lead_id: null, campaign_id: null, in_campaign: false, subject: "Factura de octubre", body_text: "Adjunto la factura." }))).toBe(true);
    expect(isMobileReply(row({ from_email: "mailer-daemon@ionos.es" }))).toBe(true);
    expect(isMobileReply(row({ is_archived: true }))).toBe(false);
    expect(isMobileReply(row({ in_campaign: false, from_email: "martina.ll@patagoniaconsultants.net", subject: "Lucy - coffee? | KK5XRDN 0396QKE", body_text: "Hey Lucy, Great presentation last week!" }))).toBe(true);
    expect(isMobileReply(row({ lead_id: null, campaign_id: null, in_campaign: false, is_warmup: true, subject: "RE: Q2 Project Plan", body_text: "Sounds good." }))).toBe(true);
  });

  it("agrupa por buzón + remitente, la más nueva arriba, con sus no leídos", () => {
    const list = buildConversations([
      row({ from_email: "Ana@Empresa.es", received_at: "2026-10-01T09:00:00Z", is_read: true }),
      row({ from_email: "ana@empresa.es", received_at: "2026-10-02T09:00:00Z", subject: "Re: segunda" }),
      row({ from_email: "luis@otra.es", received_at: "2026-10-01T12:00:00Z" }),
      row({ from_email: "ana@empresa.es", account_id: "a2", received_at: "2026-09-30T12:00:00Z" }),
    ]);
    expect(list.map((c) => c.key)).toEqual(["a1|ana@empresa.es", "a1|luis@otra.es", "a2|ana@empresa.es"]);
    expect(list[0].subject).toBe("Re: segunda");
    expect(list[0].messageIds).toHaveLength(2);
    expect(list[0].unreadIds).toHaveLength(1);
  });

  it("Primary = TODO lo de campaña (también fuera de la oficina); Others = lo que no es de campaña", () => {
    const [auto] = buildConversations([row({ auto_signal: "auto-submitted", subject: "Respuesta automática: Lucy" })]);
    expect(auto.tab).toBe("primary");
    const [autoOther] = buildConversations([row({ lead_id: null, campaign_id: null, in_campaign: false, auto_signal: "auto-submitted", subject: "Automatic reply: newsletter", body_text: "I am away" })]);
    expect(autoOther.tab).toBe("others");
    const [mixed] = buildConversations([
      row({ auto_signal: "auto-submitted", received_at: "2026-10-03T10:00:00Z" }),
      row({ body_text: "Me interesa, llámame", received_at: "2026-10-01T10:00:00Z" }),
    ]);
    expect(mixed.tab).toBe("primary");
    // Contesta citando un envío nuestro de campaña desde otro correo (su gmail) → Primary.
    const [otherAddress] = buildConversations([row({ in_campaign: true, match_why: "hilo", from_email: "ruth.asho@gmail.com", subject: "Re: una idea para ASHO", body_text: "Juli ya no está en la compañía" })]);
    expect(otherAddress.tab).toBe("primary");
    expect(otherAddress.inCampaign).toBe(true);
    // Pegado a una campaña pero ni lead, ni su dominio, ni cita un envío nuestro → no es de campaña.
    const [stuck] = buildConversations([row({ in_campaign: false, match_why: null, from_email: "alguien@otra.es", subject: "Re: hola", body_text: "Gracias" })]);
    expect(stuck.tab).toBe("others");
    expect(stuck.inCampaign).toBe(false);
    // Empresa que también está en la red de warm-up: hilo del pool por dominio → Others.
    expect(buildConversations([row({ in_campaign: true, match_why: "dominio", from_email: "ana.s@playmotiv.com", subject: "RE: Travel Expenses", body_text: "Sounds good" })])[0].tab).toBe("others");
    // …pero si cita un envío nuestro, es una respuesta aunque el asunto suene a oficina.
    expect(buildConversations([row({ in_campaign: true, match_why: "hilo", subject: "RE: Project Plan", body_text: "Me interesa" })])[0].tab).toBe("primary");
    // Un "Out of office" de un lead no es un hilo del pool: va a Primary como todo lo de campaña.
    const [ooo] = buildConversations([row({ in_campaign: true, match_why: "lead", subject: "Out of office Re: Samuel - IRISBOND", auto_signal: "auto-submitted", body_text: "I am out of the office" })]);
    expect(ooo.tab).toBe("primary");
    // Misma empresa con otra terminación: Primary; un hilo del pool desde ahí, no.
    expect(buildConversations([row({ lead_id: null, campaign_id: null, in_campaign: true, match_why: "marca", from_email: "leire@kurago.software", subject: "Respuesta automática: una idea para Kurago", auto_signal: "auto-submitted" })])[0].tab).toBe("primary");
    expect(buildConversations([row({ lead_id: null, campaign_id: null, in_campaign: true, match_why: "marca", subject: "RE: Project Review", body_text: "ok" })])[0].tab).toBe("others");
    // La etiqueta del warm-up en el asunto: nunca Primary (está en Others, como en "Todos").
    expect(buildConversations([row({ in_campaign: false, match_why: "warmup", subject: "Lucy - coffee? | KK5XRDN 0396QKE" })])[0].tab).toBe("others");
    // Warm-up enlazado a una campaña y que no es de ningún lead → Others.
    expect(buildConversations([row({ in_campaign: false, subject: "Lucy - coffee? | KK5XRDN 0396QKE", body_text: "Hey Lucy, Great presentation last week!" })])[0].tab).toBe("others");
    // Sin enlazar pero del dominio de un lead de campaña (un compañero) → Primary.
    const [colleague] = buildConversations([row({ lead_id: null, campaign_id: null, in_campaign: true, match_why: "dominio", from_email: "lucia@theofficeco.es", body_text: "Me lo pasa mi compañero, ¿hablamos?" })]);
    expect(colleague.tab).toBe("primary");
    // Correo normal que no es de campaña → Others.
    const [other] = buildConversations([row({ lead_id: null, campaign_id: null, in_campaign: false, from_email: "facturas@proveedor.es", subject: "Factura de octubre", body_text: "Adjunto la factura." })]);
    expect(other.tab).toBe("others");
  });

  it("nombre: el del remitente o Unknown (nunca un email ni '(sin asunto)')", () => {
    expect(displayName({ from_name: "Marta Ruiz" })).toBe("Marta Ruiz");
    expect(displayName({ from_name: null })).toBe("Unknown");
    expect(displayName({ from_name: "  " })).toBe("Unknown");
    expect(displayName({ from_name: "marta@x.es" })).toBe("Unknown");
    expect(displayName({ from_name: "=?UTF-8?Q?Mar=C3=ADa?=" })).toBe("María");
  });

  it("filtros: pestaña, estado, buzón, campaña, no leídos y búsqueda; contadores de las dos pestañas", () => {
    const list = buildConversations([
      row({ from_email: "a@a.es", labels: ["Interesado"], received_at: "2026-10-02T10:00:00Z" }),
      row({ from_email: "b@b.es", labels: ["No interesado"], is_read: true, campaign_id: "c2" }),
      row({ from_email: "c@c.es", auto_signal: "auto-submitted", labels: ["Fuera / Auto"], lead_id: null, campaign_id: null, in_campaign: false, subject: "Automatic reply", body_text: "Away" }),
    ]);
    const manual = new Map<string, LeadStatus>();
    expect(filterConversations(list, EMPTY_FILTERS, manual).map((c) => c.email)).toEqual(["a@a.es", "b@b.es"]);
    expect(filterConversations(list, { ...EMPTY_FILTERS, tab: "others" }, manual).map((c) => c.email)).toEqual(["c@c.es"]);
    expect(filterConversations(list, { ...EMPTY_FILTERS, status: "not_interested" }, manual).map((c) => c.email)).toEqual(["b@b.es"]);
    expect(filterConversations(list, { ...EMPTY_FILTERS, campaignId: "c2" }, manual).map((c) => c.email)).toEqual(["b@b.es"]);
    expect(filterConversations(list, { ...EMPTY_FILTERS, unreadOnly: true }, manual).map((c) => c.email)).toEqual(["a@a.es"]);
    expect(filterConversations(list, { ...EMPTY_FILTERS, search: "B.ES" }, manual).map((c) => c.email)).toEqual(["b@b.es"]);
    // Los contadores son los de la pestaña abierta: cuadran con lo que sale al tocar el estado.
    const counts = statusCounts(list, EMPTY_FILTERS, manual);
    expect(counts.interested).toEqual({ total: 1, unread: 1 });
    expect(counts.not_interested).toEqual({ total: 1, unread: 0 });
    expect(counts.out_of_office.total).toBe(0);
    const countsOthers = statusCounts(list, { ...EMPTY_FILTERS, tab: "others" }, manual);
    expect(countsOthers.out_of_office.total).toBe(1);
    expect(countsOthers.interested.total).toBe(0);
    for (const tab of ["primary", "others"] as const) {
      for (const s of ["interested", "not_interested", "out_of_office"] as const) {
        const f = { ...EMPTY_FILTERS, tab, status: s };
        expect(statusCounts(list, f, manual)[s].total).toBe(filterConversations(list, f, manual).length);
      }
    }
  });

  it("campaña de la conversación: la del envío y, si no la hay, la del lead que coincide", () => {
    const [linked] = buildConversations([row({ campaign_id: "c9", campaign_hint: "c1" })]);
    expect(linked.campaignId).toBe("c9");
    const [colleague] = buildConversations([row({ lead_id: null, campaign_id: null, in_campaign: true, campaign_hint: "c7", from_email: "lucia@theofficeco.es" })]);
    expect(colleague.campaignId).toBe("c7");
    expect(filterConversations([colleague], { ...EMPTY_FILTERS, campaignId: "c7" }, new Map())).toHaveLength(1);
  });
});

describe("fechas y textos", () => {
  const now = new Date(2026, 9, 3, 13, 0);
  it("lista: hora hoy, Ayer, día de la semana y fecha corta antes", () => {
    expect(listDate(new Date(2026, 9, 3, 10, 24).toISOString(), now)).toBe("10:24");
    expect(listDate(new Date(2026, 9, 2, 20, 24).toISOString(), now)).toBe("Ayer");
    expect(listDate(new Date(2026, 9, 1, 8, 0).toISOString(), now)).toBe("jue");
    expect(listDate(new Date(2026, 8, 20, 8, 0).toISOString(), now)).toBe("20 sept");
    expect(listDate(new Date(2025, 11, 31, 8, 0).toISOString(), now)).toBe("31 dic 2025");
  });
  it("detalle: 'viernes, 2 de octubre de 2026 · 20:24'", () => {
    expect(detailDate(new Date(2026, 9, 2, 20, 24).toISOString())).toBe("viernes, 2 de octubre de 2026 · 20:24");
  });
  it("separador del hilo y hora de la burbuja", () => {
    expect(dayLabel(new Date(2026, 9, 3, 9, 0).toISOString(), now)).toBe("Hoy");
    expect(dayLabel(new Date(2026, 9, 2, 9, 0).toISOString(), now)).toBe("Ayer");
    expect(dayLabel(new Date(2026, 8, 29, 9, 0).toISOString(), now)).toBe("martes, 29 sept");
    expect(bubbleTime(new Date(2026, 9, 3, 9, 5).toISOString(), now)).toBe("09:05");
    expect(bubbleTime(new Date(2026, 8, 29, 18, 2).toISOString(), now)).toBe("29 sept, 18:02");
  });
  it("asunto de respuesta y cabecera de la cita", () => {
    expect(replySubject("Hola")).toBe("Re: Hola");
    expect(replySubject("RE: Hola")).toBe("RE: Hola");
    expect(quoteHeader({ from_email: "a@b.es", from_name: "Ana", received_at: new Date(2026, 9, 2, 20, 24).toISOString() }))
      .toMatch(/^El 2 oct 2026, 20:24, Ana <a@b\.es> escribió:$/);
  });
});

describe("cuadro de respuesta → texto que manda send-email", () => {
  const html = (s: string) => { const d = document.createElement("div"); d.innerHTML = s; return d; };
  it("texto sin formato: tal cual, sin escapar (lo escapa el servidor)", () => {
    expect(editorToSource(html("Hola Marta &amp; equipo <br>¿qué tal?"))).toBe("Hola Marta & equipo\n¿qué tal?");
  });
  it("líneas de Chrome y de Safari (div por línea) sin saltos de más", () => {
    expect(editorToSource(html("uno<div>dos</div><div><br></div><div>cuatro</div>"))).toBe("uno\ndos\n\ncuatro");
    expect(editorToSource(html("<div>a</div><div>b</div>"))).toBe("a\nb");
  });
  it("negrita, cursiva, subrayado y enlaces se mantienen; el resto se escapa", () => {
    expect(editorToSource(html("Hola <b>Marta</b>, mira <a href=\"https://calendly.com/onepulso\">mi agenda</a> &lt;3")))
      .toBe("Hola <b>Marta</b>, mira <a href=\"https://calendly.com/onepulso\">mi agenda</a> &lt;3");
    expect(editorToSource(html("<i>a</i> <u>b</u> <span style=\"font-weight: bold\">c</span>"))).toBe("<i>a</i> <u>b</u> <b>c</b>");
  });
  it("enlaces peligrosos fuera, tamaño de letra como span", () => {
    expect(editorToSource(html("<a href=\"javascript:alert(1)\">x</a>"))).toBe("x");
    expect(editorToSource(html("<font size=\"5\">grande</font>"))).toBe("<span style=\"font-size:19px\">grande</span>");
  });
});

describe("cuándo se abre la app del móvil", () => {
  it("rutas", () => {
    expect(isMobileAppPath("/m")).toBe(true);
    expect(isMobileAppPath("/metrics")).toBe(false);
    expect(isMobileAppPath("/modificaciones-ia")).toBe(false);
  });
  it("teléfono con la app instalada: siempre; en el navegador: sólo la Unibox; ordenador: nunca", () => {
    expect(shouldOpenMobileApp({ pathname: "/dashboard", phone: true, installed: true, allowed: true })).toBe(true);
    expect(shouldOpenMobileApp({ pathname: "/dashboard", phone: true, installed: false, allowed: true })).toBe(false);
    expect(shouldOpenMobileApp({ pathname: "/unibox", phone: true, installed: false, allowed: true })).toBe(true);
    expect(shouldOpenMobileApp({ pathname: "/unibox", phone: false, installed: true, allowed: true })).toBe(false);
    expect(shouldOpenMobileApp({ pathname: "/unibox", phone: true, installed: true, allowed: false })).toBe(false);
  });
  it("cuentas de cliente: sólo si tienen la Unibox", () => {
    expect(uniboxAllowed(null)).toBe(true);
    expect(uniboxAllowed([])).toBe(true);
    expect(uniboxAllowed(["/campaigns"])).toBe(false);
    expect(uniboxAllowed(["/campaigns", "/unibox"])).toBe(true);
  });
  it("una notificación abre la conversación (en la app del móvil, dentro de /m)", () => {
    expect(mobileAppUrl("?c=abc")).toBe("/m?c=abc");
    expect(mobileAppUrl("")).toBe("/m");
    expect(notificationTarget("/unibox?c=abc", "/m")).toBe("/m?c=abc");
    expect(notificationTarget("/unibox?c=abc", "/dashboard")).toBe("/unibox?c=abc");
    expect(notificationTarget("/unibox", "/m")).toBe("/m");
  });
});

describe("primera carga: un reintento antes del error (retryOnce)", () => {
  it("si la primera llamada va bien, no se repite ni se espera", async () => {
    const fn = vi.fn(async () => "ok");
    const sleep = vi.fn(async () => {});
    expect(await retryOnce(fn, 3000, sleep)).toBe("ok");
    expect(fn).toHaveBeenCalledTimes(1);
    expect(sleep).not.toHaveBeenCalled();
  });
  it("si falla, espera el plazo y lo intenta otra vez", async () => {
    let n = 0;
    const fn = vi.fn(async () => { if (++n === 1) throw new Error("Failed to fetch"); return "ok"; });
    const sleep = vi.fn(async () => {});
    expect(await retryOnce(fn, 3000, sleep)).toBe("ok");
    expect(fn).toHaveBeenCalledTimes(2);
    expect(sleep).toHaveBeenCalledWith(3000);
  });
  it("si falla las dos veces, sale el SEGUNDO error (y no se intenta una tercera)", async () => {
    let n = 0;
    const fn = vi.fn(async () => { throw new Error(`fallo ${++n}`); });
    await expect(retryOnce(fn, 3000, async () => {})).rejects.toThrow("fallo 2");
    expect(fn).toHaveBeenCalledTimes(2);
  });
  it("los plazos: 3 s para repetir y 4 s para decir «tardando más de lo normal»", () => {
    expect(FIRST_LOAD_RETRY_MS).toBe(3000);
    expect(SLOW_LOAD_NOTICE_MS).toBe(4000);
  });
});
