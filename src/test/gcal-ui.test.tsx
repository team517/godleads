import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";

/* Google Calendar en Conexiones y Seguimiento › Reuniones (07-12-2026). */

const fx = vi.hoisted(() => ({ calls: [] as any[], status: { connected: false } as any, meetings: [] as any[], email: "hello@onepulso.blog" }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    functions: {
      invoke: async (_fn: string, { body }: any) => {
        fx.calls.push(body);
        if (body.action === "status") return { data: fx.status, error: null };
        if (body.action === "connect_url") return { data: { url: "https://accounts.google.test/auth?x=1" }, error: null };
        if (body.action === "meetings") return { data: { auto_send: fx.status.auto_send, last_sync_at: null, last_error: null, timezone: "Europe/Madrid", meetings: fx.meetings }, error: null };
        if (body.action === "send") return { data: { ok: true, kind: body.kind || "ask" }, error: null };
        return { data: { ok: true }, error: null };
      },
    },
  },
}));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1", email: fx.email } }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { GoogleCalendarCard } from "@/components/settings/GoogleCalendarCard";
import { groupMeetings, ReunionesPanel, type GcalMeeting } from "@/components/seguimiento/ReunionesPanel";

const T0 = Date.now();
const future = (h: number) => new Date(T0 + h * 3_600_000).toISOString();
const meeting = (over: Partial<GcalMeeting>): GcalMeeting => ({
  id: "m1", event_uid: "e1", summary: "Demo", start_at: future(48), end_at: null, attendee_email: "laura@cliente.test", attendee_name: "Laura",
  partstat: "NEEDS-ACTION", event_status: "confirmed", skip: false, ask_sent_at: null, thanks_sent_at: null, last_error: null, sent_from: null, next: "ask",
  manual: over.partstat === "ACCEPTED" ? ["thanks", "r1d", "r30"] : ["ask", "nudge", "r1d", "r30"], ...over,
});

beforeEach(() => { fx.calls = []; fx.status = { connected: false }; fx.meetings = []; fx.email = "hello@onepulso.blog"; });

describe("tarjeta de Google Calendar", () => {
  it("sin conectar: «Iniciar sesión con Google» pide el enlace de Google y lleva allí", async () => {
    fx.status = { connected: false, oauth_ready: true };
    const assign = vi.fn();
    const orig = window.location;
    Object.defineProperty(window, "location", { configurable: true, value: { ...orig, assign, search: "" } });
    try {
      render(<GoogleCalendarCard />);
      fireEvent.click(await screen.findByRole("button", { name: /Iniciar sesión con Google/ }));
      await waitFor(() => expect(assign).toHaveBeenCalledWith("https://accounts.google.test/auth?x=1"));
      expect(fx.calls.map((c) => c.action)).toEqual(["status", "connect_url"]);
      expect(screen.queryByLabelText(/iCal/)).toBeNull();
    } finally { Object.defineProperty(window, "location", { configurable: true, value: orig }); }
  });

  it("sin el acceso de Google configurado no enseña el botón", async () => {
    fx.status = { connected: false, oauth_ready: false };
    render(<GoogleCalendarCard />);
    expect(await screen.findByText(/clave de Unipile/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Iniciar sesión con Google/ })).toBeNull();
  });

  it("si Google retira el permiso, ofrece volver a conectar", async () => {
    fx.status = { connected: true, oauth_ready: true, auth_type: "oauth", calendar: "yo@miempresa.test", auto_send: true, mailboxes: [], last_error: "Google ha retirado el permiso. Pulsa «Conectar con Google» otra vez.", templates: { ask_subject: "a", ask_body: "b", thanks_subject: "c", thanks_body: "d" } };
    render(<GoogleCalendarCard />);
    expect(await screen.findByRole("button", { name: /Volver a conectar/ })).toBeTruthy();
    expect(screen.getByLabelText("Enviar los correos solo")).toBeTruthy();
  });

  it("a quien no es el dueño no le habla de Seguimiento (no lo tiene)", async () => {
    fx.email = "cliente@empresa.test";
    fx.status = { connected: true, auth_type: "oauth", calendar: "c@empresa.test", auto_send: true, mailboxes: [], templates: { ask_subject: "a", ask_body: "b", thanks_subject: "c", thanks_body: "d" } };
    render(<GoogleCalendarCard />);
    expect(await screen.findByText(/Apagado, no se envía nada/)).toBeTruthy();
    expect(screen.queryByText(/Seguimiento › Reuniones/)).toBeNull();
  });
});

describe("Seguimiento › Reuniones", () => {
  it("agrupa por día y por reunión", () => {
    const g = groupMeetings([meeting({ id: "a" }), meeting({ id: "b", attendee_email: "pepe@cliente.test" }), meeting({ id: "c", event_uid: "e2", start_at: future(80) })], "Europe/Madrid");
    expect(g.length).toBeGreaterThanOrEqual(1);
    expect(g[0].events[0].map((m) => m.id)).toEqual(["a", "b"]);
  });

  it("enseña quién ha aceptado y quién no, y deja pedir la confirmación a mano", async () => {
    fx.status = { connected: true, calendar: "yo@miempresa.test", auto_send: false };
    fx.meetings = [
      meeting({}),
      meeting({ id: "m2", attendee_email: "pepe@cliente.test", attendee_name: "Pepe", partstat: "ACCEPTED", next: null, thanks_sent_at: future(-1) }),
    ];
    render(<MemoryRouter><ReunionesPanel /></MemoryRouter>);
    expect(await screen.findByText("Sin aceptar", { selector: "span" })).toBeTruthy();
    expect(screen.getByText("Aceptada", { selector: "span" })).toBeTruthy();
    expect(screen.getByText(/Gracias enviadas/)).toBeTruthy();
    expect(screen.getByText("Envío manual")).toBeTruthy();
    // Enviar a mano: menú con los correos que tienen sentido para su estado.
    const trigger = screen.getAllByRole("button", { name: /Enviar correo/ })[0];
    trigger.focus();
    fireEvent.keyDown(trigger, { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: /Recordatorio del día antes/ }));
    await waitFor(() => expect(fx.calls.find((c) => c.action === "send")).toMatchObject({ id: "m1", kind: "r1d" }));
  });

  it("sin conectar: lleva a Conexiones", async () => {
    render(<MemoryRouter><ReunionesPanel /></MemoryRouter>);
    const link = await screen.findByRole("link", { name: /Conexiones/ });
    expect(link.getAttribute("href")).toBe("/settings?tab=conexiones");
  });
});
