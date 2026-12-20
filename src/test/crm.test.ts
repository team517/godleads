import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  applyFilter, buildImport, dueTone, freeSlots, googleCalendarUrl, guessField, isMissingTable, money, nextOf, parseCsv, parseMoney,
  defaultCampaignName, leadFieldsFor, segmentContacts, totals, valueOf, type CrmContact,
} from "@/lib/crm";
import { permisoDe } from "@/lib/route-alias";

/* CRM (20-12-2026): embudo, ticket medio, importar, próximos pasos y Google Calendar. */

const NOW = new Date(2026, 11, 20, 12, 0, 0);
const base = (o: Partial<CrmContact>): CrmContact => ({
  id: o.email || "x", email: "a@b.com", name: null, company: null, title: null, phone: null, linkedin: null, website: null, city: null,
  stage: "interesado", source: "campana", source_label: null, campaign_id: null, lead_id: null, value: null, next_step: null, next_step_at: null,
  won_at: null, last_activity_at: NOW.toISOString(), created_at: NOW.toISOString(), ...o,
});

describe("importes con el ticket medio", () => {
  it("un contacto sin valor propio vale el ticket; con valor propio, el suyo", () => {
    expect(valueOf({ value: null }, 1500)).toBe(1500);
    expect(valueOf({ value: 4000 }, 1500)).toBe(4000);
    expect(valueOf({ value: 0 }, 1500)).toBe(0);
  });

  it("interesados × ticket, en juego, previsión ponderada y ganado este mes", () => {
    const list = [
      base({ email: "1@x.com", stage: "interesado" }),
      base({ email: "2@x.com", stage: "interesado", value: 3000 }),
      base({ email: "3@x.com", stage: "propuesta" }),
      base({ email: "4@x.com", stage: "cliente", value: 5000, won_at: new Date(2026, 11, 3).toISOString() }),
      base({ email: "5@x.com", stage: "cliente", won_at: new Date(2026, 10, 3).toISOString() }),
      base({ email: "6@x.com", stage: "perdido" }),
    ];
    const t = totals(list, 1000, NOW);
    expect(t.interested).toBe(2);
    expect(t.interestedValue).toBe(4000);
    expect(t.open).toBe(5000); // 1000 + 3000 + 1000
    expect(t.forecast).toBeCloseTo(1000 * 0.2 + 3000 * 0.2 + 1000 * 0.6);
    expect(t.wonMonth).toBe(5000);
    expect(t.wonMonthCount).toBe(1);
    expect(t.clients).toBe(2);
  });

  it("los euros salen agrupados al estilo español", () => {
    expect(money(8400)).toBe("8.400 €");
    expect(money(950)).toBe("950 €");
    expect(money(1234567)).toBe("1.234.567 €");
    expect(money(245000, true)).toBe("245 k€");
    expect(money(-1200)).toBe("-1.200 €");
  });
});

describe("importar CSV", () => {
  it("detecta columnas en español e inglés", () => {
    expect(guessField("Correo electrónico")).toBe("email");
    expect(guessField("E-mail")).toBe("email");
    expect(guessField("Empresa")).toBe("company");
    expect(guessField("Teléfono")).toBe("phone");
    expect(guessField("First Name")).toBe("first_name");
    expect(guessField("Apellidos")).toBe("last_name");
    expect(guessField("Ticket")).toBe("value");
    expect(guessField("Color favorito")).toBe("ignore");
  });

  it("lee CSV con punto y coma, une nombre y apellidos, salta emails malos y repetidos", () => {
    const p = parseCsv("\uFEFFNombre;Apellidos;Email;Empresa;Valor\nMarta;Ruiz;MARTA@acme.es;Acme;7.800 €\nSin;Mail;;X;\nMarta;Ruiz;marta@acme.es;Acme;\nLuis;;luis@b.com;B;1200\n");
    expect(p.headers).toEqual(["Nombre", "Apellidos", "Email", "Empresa", "Valor"]);
    const plan = buildImport(p, p.headers.map(guessField));
    expect(plan.valid).toEqual([
      { name: "Marta Ruiz", email: "marta@acme.es", company: "Acme", value: 7800 },
      { name: "Luis", email: "luis@b.com", company: "B", value: 1200 },
    ]);
    expect(plan.invalid).toBe(1);
    expect(plan.duplicatesInFile).toBe(1);
  });

  it("entiende importes con miles y decimales", () => {
    expect(parseMoney("7.800 €")).toBe(7800);
    expect(parseMoney("7,800.50")).toBe(7800.5);
    expect(parseMoney("1.234,5")).toBe(1234.5);
    expect(parseMoney("99,90")).toBe(99.9);
    expect(parseMoney("abc")).toBeNull();
  });
});

describe("próximo paso", () => {
  const c = { next_step: "Llamar", next_step_at: new Date(2026, 11, 22, 10).toISOString() };
  const meet = (d: Date, extra = {}) => ({ attendee_email: "a@b.com", attendee_name: null, summary: "Demo", start_at: d.toISOString(), end_at: null, meeting_url: null, event_status: "confirmed", partstat: "accepted", ...extra });

  it("una reunión del calendario antes que la tarea pasa delante", () => {
    const n = nextOf(c, [meet(new Date(2026, 11, 21, 16))], [], NOW);
    expect(n.kind).toBe("reunion");
    expect(n.text).toBe("Reunión · Demo");
  });
  it("una tarea vencida manda aunque haya reunión", () => {
    const late = { next_step: "Enviar propuesta", next_step_at: new Date(2026, 11, 19, 10).toISOString() };
    expect(nextOf(late, [meet(new Date(2026, 11, 21, 16))], [], NOW).kind).toBe("tarea");
  });
  it("cuentan los follow-ups programados; no las reuniones canceladas", () => {
    const n = nextOf({ next_step: null, next_step_at: null }, [meet(new Date(2026, 11, 21, 9), { event_status: "cancelled" })], [{ contact_email: "a@b.com", scheduled_at: new Date(2026, 11, 23, 10).toISOString(), status: "scheduled", subject: null }], NOW);
    expect(n.kind).toBe("follow_up");
  });
  it("tonos: vencido, hoy, esta semana, más tarde", () => {
    expect(dueTone(new Date(2026, 11, 19).toISOString(), NOW)).toBe("late");
    expect(dueTone(new Date(2026, 11, 20, 18).toISOString(), NOW)).toBe("today");
    expect(dueTone(new Date(2026, 11, 23).toISOString(), NOW)).toBe("soon");
    expect(dueTone(new Date(2027, 0, 20).toISOString(), NOW)).toBe("later");
    expect(dueTone(null, NOW)).toBe("none");
  });
});

describe("filtros", () => {
  const list = [
    base({ email: "a@x.com", name: "Marta Ruiz", source: "campana" }),
    base({ email: "b@x.com", company: "Acme", source: "importado", next_step_at: new Date(2026, 11, 20, 9).toISOString() }),
    base({ email: "c@x.com", stage: "perdido" }),
  ];
  it("perdidos fuera salvo en su filtro; búsqueda por nombre o empresa", () => {
    expect(applyFilter(list, "todos", "", NOW).map((c) => c.email)).toEqual(["a@x.com", "b@x.com"]);
    expect(applyFilter(list, "perdidos", "", NOW).map((c) => c.email)).toEqual(["c@x.com"]);
    expect(applyFilter(list, "importados", "", NOW).map((c) => c.email)).toEqual(["b@x.com"]);
    expect(applyFilter(list, "hoy", "", NOW).map((c) => c.email)).toEqual(["b@x.com"]);
    expect(applyFilter(list, "todos", "acme", NOW).map((c) => c.email)).toEqual(["b@x.com"]);
    expect(applyFilter(list, "todos", "marta", NOW).map((c) => c.email)).toEqual(["a@x.com"]);
  });
});

describe("Google Calendar", () => {
  it("el enlace abre la reunión rellenada con el contacto invitado", () => {
    const url = new URL(googleCalendarUrl({ title: "Reunión con Marta", start: new Date(Date.UTC(2026, 11, 22, 9, 0)), minutes: 30, guest: "marta@acme.es", details: "Hola" }));
    expect(url.origin + url.pathname).toBe("https://calendar.google.com/calendar/render");
    expect(url.searchParams.get("action")).toBe("TEMPLATE");
    expect(url.searchParams.get("text")).toBe("Reunión con Marta");
    expect(url.searchParams.get("dates")).toBe("20261222T090000Z/20261222T093000Z");
    expect(url.searchParams.get("add")).toBe("marta@acme.es");
    expect(url.searchParams.get("details")).toBe("Hola");
  });
  it("los huecos libres evitan lo que ya hay en el calendario", () => {
    const day = new Date(2026, 11, 22);
    const busy = [{ start_at: new Date(2026, 11, 22, 10, 0).toISOString(), end_at: new Date(2026, 11, 22, 11, 0).toISOString() }];
    const slots = freeSlots(day, busy, 30, NOW).map((d) => `${d.getHours()}:${String(d.getMinutes()).padStart(2, "0")}`);
    expect(slots[0]).toBe("9:00");
    expect(slots).not.toContain("10:00");
    expect(slots).not.toContain("10:30");
    expect(slots).toContain("11:00");
    expect(slots[slots.length - 1]).toBe("18:30");
  });
});

describe("conexiones", () => {
  it("la tabla que aún no existe se reconoce (para no romper antes de la migración)", () => {
    expect(isMissingTable({ code: "42P01", message: "relation does not exist" })).toBe(true);
    expect(isMissingTable({ code: "PGRST205", message: "Could not find the table 'public.crm_contacts'" })).toBe(true);
    expect(isMissingTable({ code: "23505", message: "duplicate" })).toBe(false);
  });
  it("el permiso del CRM va con Unibox para las cuentas con rutas limitadas", () => {
    expect(permisoDe("/crm?email=a@b.com")).toBe("/unibox");
  });
  it("la migración protege cada tabla y solo mete interesados reales de Unibox", () => {
    const sql = readFileSync("supabase/migrations/20261220160000_crm.sql", "utf8");
    for (const t of ["crm_contacts", "crm_activities", "crm_settings"]) {
      expect(sql).toContain(`alter table public.${t} enable row level security`);
      expect(sql).toContain(`revoke all on public.${t} from anon`);
    }
    expect(sql).toMatch(/after insert or update of labels on public\.inbox_messages/);
    expect(sql).toMatch(/when \(new\.labels @> array\['Interesado'\]\)/);
    expect(sql).toMatch(/coalesce\(new\.is_sent, false\) or coalesce\(new\.is_warmup, false\)/);
    expect(sql).toMatch(/exception when others then/);
    expect(sql).toContain("on conflict (user_id, email) do nothing");
    expect(sql).toMatch(/tg_op = 'INSERT' and new\.source <> 'importado'/); // importar clientes no infla «Ganado este mes»
  });
});

describe("crear campaña desde el CRM", () => {
  const list = [
    base({ email: "marta@sonrisa.es", stage: "interesado", name: "Marta Ruiz Gil", company: "Clínica Sonrisa", title: "Gerente" }),
    base({ email: "MARTA@sonrisa.es ", stage: "interesado" }),
    base({ email: "pablo@inmo.es", stage: "reunion" }),
    base({ email: "sara@legalia.es", stage: "cliente" }),
    base({ email: "no@vale.es", stage: "perdido" }),
    base({ email: "sin-arroba", stage: "interesado" }),
  ];
  it("cada grupo coge sus etapas, sin repetidos, sin emails rotos y nunca los perdidos", () => {
    expect(segmentContacts(list, "interesados").map((c) => c.email)).toEqual(["marta@sonrisa.es"]);
    expect(segmentContacts(list, "clientes").map((c) => c.email)).toEqual(["sara@legalia.es"]);
    expect(segmentContacts(list, "en_juego").map((c) => c.email)).toEqual(["pablo@inmo.es"]);
    expect(segmentContacts(list, "abiertos").map((c) => c.email)).toEqual(["marta@sonrisa.es", "pablo@inmo.es"]);
  });
  it("los datos del contacto llegan al lead con los nombres de las plantillas", () => {
    expect(leadFieldsFor(list[0])).toEqual({ first_name: "Marta", last_name: "Ruiz Gil", company_name: "Clínica Sonrisa", title: "Gerente", crm_etapa: "Interesado" });
    expect(leadFieldsFor(list[2])).toEqual({ crm_etapa: "Reunión" });
    expect(leadFieldsFor(base({ email: "ana@x.com", name: "ana@x.com" })).first_name).toBeUndefined();
    expect(leadFieldsFor(base({ email: "iker@irudek.com", name: "Iker Yeregui - Irudek" }))).toMatchObject({ first_name: "Iker", last_name: "Yeregui" });
  });
  it("nombre por defecto con el grupo y la fecha", () => {
    expect(defaultCampaignName("clientes", NOW)).toMatch(/^Clientes del CRM · 20 dic/);
  });
});
