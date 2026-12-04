import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

/* App del móvil (04-12-2026): bandejas de LinkedIn y WhatsApp y «Reservar Calendly» en el correo. */

const db = vi.hoisted(() => ({ calls: [] as any[], plan: null as any, booked: [] as any[] }));
vi.mock("@/integrations/supabase/client", () => {
  const q: any = {
    select: () => q, eq: () => q, in: () => q, order: () => q,
    limit: async () => ({ data: db.booked, error: null }),
  };
  return {
    supabase: {
      rpc: async () => ({ data: { connected: true }, error: null }),
      from: () => q,
      functions: {
        invoke: async (_fn: string, { body }: any) => {
          db.calls.push(body);
          if (body.action === "plan") return { data: db.plan, error: null };
          if (body.action === "book") return { data: { ok: true, start_time: body.start_time, moved: false, draft: "Hola Laura,\n\nacéptala…" }, error: null };
          return { data: null, error: null };
        },
      },
    },
  };
});

import { chatCounts, chatTitle, filterChats, type ChatRow } from "@/pages/mobile/useChatChannel";
import { chatTime } from "@/pages/mobile/ChatViews";
import { MobileCalendly } from "@/pages/mobile/MobileCalendly";
import { resetCalendlyCache } from "@/components/unibox/CalendlyBookPanel";

const row = (over: Partial<ChatRow>): ChatRow => ({
  id: "c", account_id: "a", chat_id: "x", attendee_name: null, lead_id: null, campaign_id: null,
  last_message_text: null, last_message_at: null, last_message_is_sender: false, unread_count: 0, hidden_at: null, ...over,
});

describe("filtros de las conversaciones de LinkedIn / WhatsApp", () => {
  const chats = [
    row({ id: "1", attendee_name: "Ana Ruiz", unread_count: 2, campaign_id: "k" }),
    row({ id: "2", attendee_name: "Pepe", last_message_text: "precio del plan" }),
    row({ id: "3", is_group: true, attendee_name: "Equipo" , unread_count: -1 }),
    row({ id: "4", attendee_phone: "34600112233", hidden_at: "2026-12-01T00:00:00Z" }),
  ];
  it("cuenta como en el ordenador (las ocultas aparte)", () => {
    expect(chatCounts(chats)).toEqual({ all: 3, unread: 2, campaigns: 1, groups: 1, hidden: 1 });
  });
  it("filtra por sin leer, campañas, grupos y ocultas", () => {
    expect(filterChats("whatsapp", chats, "unread", "").map((c) => c.id)).toEqual(["1", "3"]);
    expect(filterChats("whatsapp", chats, "campaigns", "").map((c) => c.id)).toEqual(["1"]);
    expect(filterChats("whatsapp", chats, "groups", "").map((c) => c.id)).toEqual(["3"]);
    expect(filterChats("whatsapp", chats, "hidden", "").map((c) => c.id)).toEqual(["4"]);
  });
  it("busca por nombre, texto y (en WhatsApp) número", () => {
    expect(filterChats("linkedin", chats, "all", "precio").map((c) => c.id)).toEqual(["2"]);
    expect(filterChats("whatsapp", chats, "hidden", "600 11").map((c) => c.id)).toEqual(["4"]);
    expect(filterChats("linkedin", chats, "hidden", "600 11")).toEqual([]);
  });
  it("nombre que se enseña", () => {
    expect(chatTitle("linkedin", row({}))).toBe("Contacto de LinkedIn");
    expect(chatTitle("whatsapp", row({ is_group: true }))).toBe("Grupo");
    expect(chatTitle("whatsapp", row({ attendee_phone: "34600112233" }))).toMatch(/600/);
  });
  it("hora corta de la lista", () => {
    const now = new Date("2026-12-04T18:00:00");
    expect(chatTime("2026-12-04T09:05:00", now)).toBe("09:05");
    expect(chatTime("2026-12-03T09:05:00", now)).toBe("Ayer");
    expect(chatTime(null, now)).toBe("");
  });
});

const basePlan = {
  event_type: { uri: "et1", name: "Llamada", duration: 30 }, timezone: "Europe/Madrid", wants_meeting: true,
  requested: { start: null, day: null }, language: "es", slot: "2026-12-09T09:00:00Z", how: "next",
  slots: ["2026-12-09T09:00:00Z", "2026-12-09T09:30:00Z"], invitee: { email: "laura@cliente.com", name: "Laura", first_name: "Laura" },
  guests: ["pepe@cliente.com"], answers: [{ question: "Objetivo", answer: "Más ventas", position: 0 }], missing: [] as string[], sender_name: "Xavi",
};

describe("Reservar Calendly en el móvil", () => {
  beforeEach(() => { db.calls = []; db.booked = []; db.plan = { ...basePlan }; resetCalendlyCache(); });

  it("un toque reserva y abre el correo para enviarlo (no lo envía)", async () => {
    const onDraft = vi.fn();
    const notify = vi.fn();
    render(<MobileCalendly messageId="m1" messageIds={["m1"]} notify={notify} onDraft={onDraft} />);
    fireEvent.click(await screen.findByRole("button", { name: /Reservar Calendly/ }));
    await waitFor(() => expect(onDraft).toHaveBeenCalledWith("Hola Laura,\n\nacéptala…"));
    expect(db.calls.map((c) => c.action)).toEqual(["plan", "book"]);
    expect(db.calls[1]).toMatchObject({ message_id: "m1", start_time: "2026-12-09T09:00:00Z", guests: ["pepe@cliente.com"] });
    expect(notify.mock.calls[0][0]).toMatch(/Reunión reservada/);
    expect(await screen.findByText(/Reunión agendada/)).toBeTruthy();
  });

  it("si falta una respuesta obligatoria abre la hoja y no reserva", async () => {
    db.plan = { ...basePlan, missing: ["Teléfono"] };
    const onDraft = vi.fn();
    render(<MobileCalendly messageId="m1" messageIds={["m1"]} notify={vi.fn()} onDraft={onDraft} />);
    fireEvent.click(await screen.findByRole("button", { name: /Reservar Calendly/ }));
    expect(await screen.findByText("Agendar reunión")).toBeTruthy();
    expect((screen.getByRole("button", { name: /^Reservar$/ }) as HTMLButtonElement).disabled).toBe(true);
    expect(db.calls.map((c) => c.action)).toEqual(["plan"]);
    expect(onDraft).not.toHaveBeenCalled();
  });

  it("con la reunión ya agendada sólo enseña la hora", async () => {
    db.booked = [{ start_time: "2026-12-09T09:00:00Z" }];
    render(<MobileCalendly messageId="m2" messageIds={["m1", "m2"]} notify={vi.fn()} onDraft={vi.fn()} />);
    expect(await screen.findByText(/Reunión agendada/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Reservar Calendly/ })).toBeNull();
  });
});
