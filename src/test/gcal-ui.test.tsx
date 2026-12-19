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
        if (body.action === "send") return { data: body.step ? { ok: true, step: "Insistir" } : { ok: true, kind: body.kind || "ask" }, error: null };
        if (body.action === "history") return { data: {
          attendee: { email: "laura@cliente.test", name: "Laura", partstat: "NEEDS-ACTION" },
          meeting: { summary: "Demo", start_at: new Date(Date.now() + 48 * 3_600_000).toISOString(), meeting_url: "https://meet.google.com/abc-defg-hij" },
          items: [
            { id: 1, at: new Date(Date.now() - 50 * 3_600_000).toISOString(), kind: "ask", name: null, from_email: "yo@miempresa.test", subject: "¿Te va bien el jueves?", body: "Hola Laura, acepta la invitación", approx: true, ok: true, error: null, manual: false, this_meeting: true, meeting: null },
            { id: 2, at: new Date(Date.now() - 2 * 3_600_000).toISOString(), kind: "flow", name: "Insistir", from_email: "yo@miempresa.test", subject: "¿Te llegó la invitación?", body: "Hola Laura, te escribo otra vez", approx: false, ok: true, error: null, manual: true, this_meeting: true, meeting: null },
          ],
          next: { id: "s3", name: "Recordatorio del día antes", at: new Date(Date.now() + 24 * 3_600_000).toISOString() },
        }, error: null };
        if (body.action === "settings") return { data: { ...fx.status, flow: body.flow ?? fx.status.flow, flow_custom: !!body.flow }, error: null };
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
  manual: over.partstat === "ACCEPTED" ? ["thanks", "r1d", "r30"] : [],
  ...(over.partstat === "ACCEPTED" ? {} : {
    next: null, next_step: null, manual_steps: [{ id: "s1", name: "Pedir que acepte" }, { id: "s2", name: "Insistir" }],
    flow: { done: [{ id: "s1", name: "Pedir que acepte", at: future(-30) }], next: { id: "s2", name: "Insistir", at: future(18) } },
  }),
  ...over,
});

beforeEach(() => { fx.calls = []; fx.status = { connected: false }; fx.meetings = []; fx.email = "hello@onepulso.blog"; });

describe("tarjeta de Google Calendar", () => {
  it("sin conectar: «Iniciar sesión con Google» pide el enlace de Google y lleva allí", async () => {
    fx.status = { connected: false, oauth_ready: true };
    const assign = vi.fn();
    const orig = window.location;
    Object.defineProperty(window, "location", { configurable: true, value: { ...orig, assign, search: "" } });
    try {
      render(<MemoryRouter><GoogleCalendarCard /></MemoryRouter>);
      fireEvent.click(await screen.findByRole("button", { name: /Iniciar sesión con Google/ }));
      await waitFor(() => expect(assign).toHaveBeenCalledWith("https://accounts.google.test/auth?x=1"));
      expect(fx.calls.map((c) => c.action)).toEqual(["status", "connect_url"]);
      expect(screen.queryByLabelText(/iCal/)).toBeNull();
    } finally { Object.defineProperty(window, "location", { configurable: true, value: orig }); }
  });

  it("sin el acceso de Google configurado no enseña el botón", async () => {
    fx.status = { connected: false, oauth_ready: false };
    render(<MemoryRouter><GoogleCalendarCard /></MemoryRouter>);
    expect(await screen.findByText(/clave de Unipile/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Iniciar sesión con Google/ })).toBeNull();
  });

  it("si Google retira el permiso, ofrece volver a conectar", async () => {
    fx.status = { connected: true, oauth_ready: true, auth_type: "oauth", calendar: "yo@miempresa.test", auto_send: true, mailboxes: [], last_error: "Google ha retirado el permiso. Pulsa «Conectar con Google» otra vez.", templates: { ask_subject: "a", ask_body: "b", thanks_subject: "c", thanks_body: "d" } };
    render(<MemoryRouter><GoogleCalendarCard /></MemoryRouter>);
    expect(await screen.findByRole("button", { name: /Volver a conectar/ })).toBeTruthy();
    expect(screen.getByLabelText("Enviar los correos solo")).toBeTruthy();
  });

  it("cualquier usuario tiene Seguimiento › Reuniones (desde el 19-12-2026)", async () => {
    fx.email = "cliente@empresa.test";
    fx.status = { connected: true, auth_type: "oauth", calendar: "c@empresa.test", auto_send: true, mailboxes: [], templates: { ask_subject: "a", ask_body: "b", thanks_subject: "c", thanks_body: "d" } };
    render(<MemoryRouter><GoogleCalendarCard /></MemoryRouter>);
    expect(await screen.findByText(/Apagado, lo ves todo en/)).toBeTruthy();
    expect(screen.queryByText(/Apagado, no se envía nada/)).toBeNull();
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
    expect(await screen.findByText("Sin aceptar", { selector: "span.seg-mt-st" })).toBeTruthy();
    expect(screen.getByText("Aceptada", { selector: "span.seg-mt-st" })).toBeTruthy();
    expect(screen.getByText(/Gracias enviadas/)).toBeTruthy();
    expect(screen.getByText("Envío manual")).toBeTruthy();
    // Enviar a mano: menú con los correos que tienen sentido para su estado.
    const trigger = screen.getAllByRole("button", { name: /Enviar correo/ })[0];
    trigger.focus();
    fireEvent.keyDown(trigger, { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: /Insistir/ }));
    await waitFor(() => expect(fx.calls.find((c) => c.action === "send")).toMatchObject({ id: "m1", step: "s2" }));
    // A quien ya aceptó: gracias y recordatorios.
    const t2 = screen.getAllByRole("button", { name: /Enviar correo/ })[1];
    t2.focus();
    fireEvent.keyDown(t2, { key: "Enter" });
    fireEvent.click(await screen.findByRole("menuitem", { name: /Recordatorio del día antes/ }));
    await waitFor(() => expect(fx.calls.filter((c) => c.action === "send")[1]).toMatchObject({ id: "m2", kind: "r1d" }));
  });

  it("flujo para los que no aceptan: se edita como una campaña y se guarda", async () => {
    const step = (id: string, name: string, anchor: string, wait: number, unit: string) => ({ id, name, anchor, wait, unit, subject: `Asunto ${name}`, body: "Hola {{nombre}}", enabled: true });
    fx.status = { connected: true, calendar: "yo@miempresa.test", auto_send: true,
      flow: [step("s1", "Pedir que acepte", "booking", 20, "min"), step("s2", "Insistir", "previous", 2, "days"), step("s3", "Empezamos en 30 minutos", "before", 30, "min")] };
    fx.meetings = [meeting({})];
    render(<MemoryRouter><ReunionesPanel /></MemoryRouter>);
    expect(await screen.findByText(/Próximo: Insistir/)).toBeTruthy();   // con envío automático, se ve qué paso viene
    // Rediseño 18-12-2026: en Reuniones el flujo sale ya abierto, como en el diseño.
    expect(await screen.findByText(/Flujo de seguimiento · para los que no aceptan/)).toBeTruthy();
    expect(screen.getByText("20 minutos después de agendar")).toBeTruthy();
    expect(screen.getByText("2 días después del paso anterior")).toBeTruthy();
    expect(screen.getByText("30 minutos antes de la reunión")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Quitar «Insistir»/ }));
    fireEvent.click(screen.getByRole("button", { name: /Añadir paso/ }));
    fireEvent.change(screen.getByLabelText("Nombre del paso"), { target: { value: "Último aviso" } });
    fireEvent.click(screen.getByRole("button", { name: /Guardar flujo/ }));
    await waitFor(() => expect(fx.calls.find((c) => c.action === "settings")).toBeTruthy());
    const saved = fx.calls.find((c) => c.action === "settings").flow;
    expect(saved.map((x: any) => x.name)).toEqual(["Pedir que acepte", "Empezamos en 30 minutos", "Último aviso"]);
  });

  it("clic en el invitado: historial de los correos que se le han enviado", async () => {
    fx.status = { connected: true, calendar: "yo@miempresa.test", auto_send: true };
    fx.meetings = [meeting({})];
    render(<MemoryRouter><ReunionesPanel /></MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: /Laura/ }));
    await waitFor(() => expect(fx.calls.find((c) => c.action === "history")).toMatchObject({ id: "m1" }));
    expect(await screen.findByText("¿Te va bien el jueves?")).toBeTruthy();
    expect(screen.getByText("¿Te llegó la invitación?")).toBeTruthy();
    expect(screen.getByText("Hola Laura, te escribo otra vez")).toBeTruthy();   // el último, abierto
    expect(screen.getByText(/2 correos enviados/)).toBeTruthy();
    expect(screen.getByText(/a mano/)).toBeTruthy();
    fireEvent.click(screen.getByText("¿Te va bien el jueves?"));
    expect(screen.getByText("Hola Laura, acepta la invitación")).toBeTruthy();
    expect(screen.getByText(/Texto aproximado/)).toBeTruthy();
    expect(screen.getAllByText(/Recordatorio del día antes/).length).toBeGreaterThan(0);
  });

  it("sin conectar: lleva a Conexiones", async () => {
    render(<MemoryRouter><ReunionesPanel /></MemoryRouter>);
    const link = await screen.findByRole("link", { name: /Conexiones/ });
    expect(link.getAttribute("href")).toBe("/settings?tab=conexiones");
  });
});
