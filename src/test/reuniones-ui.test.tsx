import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const st = vi.hoisted(() => ({ isAdmin: false }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1", email: "x@acme.com" }, loading: false, signOut: vi.fn() }) }));
vi.mock("@/contexts/SubscriptionContext", async () => {
  const real = await vi.importActual<object>("@/contexts/SubscriptionContext");
  return { ...real, useSubscription: () => ({ loading: false, trialExpired: false, subscribed: true, paymentProblem: null, needsCard: false, status: "active", isAdmin: st.isAdmin, refreshSubscription: vi.fn() }) };
});
vi.mock("@/contexts/ProfileContext", () => ({ useProfile: () => ({ profile: { allowed_routes: null, is_client_manager: false, paused_by_admin_at: null }, loading: false }) }));
vi.mock("@/hooks/useWelcomeGate", () => ({ useWelcomeGate: () => "done" }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { functions: { invoke: vi.fn() }, auth: { signUp: vi.fn() }, from: vi.fn() } }));

import { ProtectedRoute } from "@/components/ProtectedRoute";
import Reunion, { pageLang } from "@/pages/Reunion";
import Reuniones, { splitMeetings } from "@/pages/Reuniones";
import { BookingError, type AdminApi, type PublicApi } from "@/lib/booking-api";
import { DEFAULT_PAGE, type MeetItem } from "../../supabase/functions/_shared/booking";
import { bookingLink, bookingSource, whenForGuest } from "../../supabase/functions/_shared/gcal";
import { tzCity } from "../../supabase/functions/_shared/booking";

const SLOT = "2027-01-12T16:00:00.000Z";
const booking = { token: "t", name: "Emma", email: "emma@example.com", timezone: "Europe/London", start_at: SLOT, end_at: "2027-01-12T16:30:00.000Z", status: "confirmed" as const, meeting_url: "https://meet.google.com/x", minutes: 30, past: false, host_name: "Funnyleads", host_timezone: "Europe/Madrid", title: "Reunión", title_en: "Meeting" };
const api = (o: Partial<PublicApi> = {}): PublicApi => ({
  info: async () => ({ active: true, title: "Reunión", title_en: "Meeting", host_name: "Funnyleads", description: "Hola", description_en: null, timezone: "Europe/Madrid", durations: [30], ask_phone: false, max_days: 30 }),
  slots: async () => [SLOT], book: async () => booking, manage: async () => ({ booking, can_move: true }), move: async () => booking, cancel: async () => ({ ...booking, status: "cancelled" }), ...o,
});
const open = (a: PublicApi, url = "/reunion") => render(<MemoryRouter initialEntries={[url]}><Routes><Route path="/reunion/:slug?" element={<Reunion api={a} />} /></Routes></MemoryRouter>);
beforeEach(() => { vi.useFakeTimers({ now: Date.parse("2027-01-11T08:00:00Z"), toFake: ["Date"] }); });
afterEach(() => { vi.useRealTimers(); });

describe("Reuniones es solo para admins", () => {
  const go = () => render(<MemoryRouter initialEntries={["/reuniones"]}><Routes><Route path="/reuniones" element={<ProtectedRoute><p>AGENDA</p></ProtectedRoute>} /><Route path="/dashboard" element={<p>INICIO</p>} /></Routes></MemoryRouter>);
  it("un cliente que escribe la dirección acaba en Inicio; un admin entra", () => {
    st.isAdmin = false; const r = go();
    expect(screen.getByText("INICIO")).toBeTruthy(); expect(screen.queryByText("AGENDA")).toBeNull();
    r.unmount(); st.isAdmin = true; go();
    expect(screen.getByText("AGENDA")).toBeTruthy();
  });
  it("en el menú, lo mismo", () => {
    const s = readFileSync(resolve(__dirname, "../components/layout/AppSidebar.tsx"), "utf8");
    expect(s).toMatch(/path === "\/reuniones"\) return isAdmin;/);
  });
});

describe("página pública", () => {
  it("si la nuestra está cerrada o no contesta, sale Calendly", async () => {
    const r = open(api({ info: async () => ({ active: false }) }));
    await waitFor(() => expect(document.querySelector("iframe")?.src).toContain("calendly.com/onepulso/funnyleads"));
    r.unmount();
    open(api({ info: async () => { throw new BookingError("network", "x"); } }));
    await waitFor(() => expect(document.querySelector("iframe")).not.toBeNull());
  });
  it("quien está en Londres ve su hora y la de Madrid, y reserva el hueco en UTC", async () => {
    const book = vi.fn(async () => booking);
    open(api({ book }));
    fireEvent.click(await screen.findByRole("button", { name: "Español" }));
    fireEvent.change(await screen.findByLabelText("Tu zona horaria"), { target: { value: "Europe/London" } });
    const slot = await screen.findByRole("button", { name: /16:00/ });
    expect(slot.textContent).toContain("17:00 en Madrid");
    fireEvent.click(slot);
    fireEvent.change(screen.getByLabelText("Nombre y apellidos"), { target: { value: "Emma Clarke" } });
    fireEvent.change(screen.getByLabelText("Correo"), { target: { value: "emma@example.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Reservar" }));
    await screen.findByText("Reunión reservada");
    expect(book).toHaveBeenCalledWith("", expect.objectContaining({ start: SLOT, timezone: "Europe/London", minutes: 30, email: "emma@example.com" }));
  });
  it("si le quitan el hueco mientras escribe, vuelve a elegir", async () => {
    open(api({ book: async () => { throw new BookingError("slot_taken", ""); } }));
    fireEvent.click(await screen.findByRole("button", { name: "Español" }));
    fireEvent.click(await screen.findByRole("button", { name: /^\d\d:00/ }));
    fireEvent.click(screen.getByRole("button", { name: "Reservar" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Alguien acaba de coger esa hora");
  });
  it("idioma según el navegador", () => {
    expect([pageLang("es-MX"), pageLang("ca"), pageLang("en-GB"), pageLang("fr"), pageLang(undefined)]).toEqual(["es", "es", "en", "en", "en"]);
  });
});

describe("portal", () => {
  const item = (x: Partial<MeetItem>): MeetItem => ({ key: "k", booking_id: null, meeting_id: null, name: "A", email: "a@a.es", company: null, phone: null, notes: null, guest_tz: null, start_at: "2027-01-12T10:00:00Z", end_at: "2027-01-12T10:30:00Z", meeting_url: null, manage_token: null, state: "pending", own: true, title: null, ...x });
  it("separa lo que viene de lo pasado", () => {
    const l = [item({ key: "p1", start_at: "2027-01-09T10:00:00Z", end_at: "2027-01-09T10:30:00Z", state: "show" }), item({ key: "p2", start_at: "2027-01-10T10:00:00Z", end_at: "2027-01-10T10:30:00Z", state: "to_mark" }), item({ key: "n" }), item({ key: "c", state: "cancelled" })];
    const r = splitMeetings(l, Date.now());
    expect([r.next.map((m) => m.key), r.past.map((m) => m.key)]).toEqual([["n"], ["c", "p2", "p1"]]);
  });
  it("con el servidor sin activar, lo dice y enseña igual las reuniones de Google", async () => {
    const a = { settings: async () => { throw new BookingError("network", "x"); }, meetings: async () => ({ books: [], meets: [{ id: "m", event_uid: "u", attendee_email: "ana@acme.es", attendee_name: "Ana Ruiz", start_at: SLOT, end_at: null, summary: null, partstat: "ACCEPTED", event_status: "confirmed", outcome: null, meeting_url: null, booking_url: null }] }) } as unknown as AdminApi;
    render(<MemoryRouter><Reuniones api={a} /></MemoryRouter>);
    expect(await screen.findByText("Ana Ruiz")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("todavía no está activado");
  });
  it("«No vino» lo apunta en el seguimiento", async () => {
    const outcome = vi.fn(async () => undefined);
    const a = { settings: async () => ({ page: DEFAULT_PAGE, saved: true, is_main: true, url: "https://www.funnyleads.com/reunion", calendar: { connected: true, can_create: true, name: null, last_error: null } }), outcome,
      meetings: async () => ({ books: [], meets: [{ id: "m", event_uid: "u", attendee_email: "ana@acme.es", attendee_name: "Ana Ruiz", start_at: "2027-01-10T10:00:00Z", end_at: "2027-01-10T10:30:00Z", summary: null, partstat: "ACCEPTED", event_status: "confirmed", outcome: null, meeting_url: null, booking_url: null }] }) } as unknown as AdminApi;
    render(<MemoryRouter initialEntries={["/reuniones?tab=pasadas"]}><Reuniones api={a} /></MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: "No vino" }));
    await waitFor(() => expect(outcome).toHaveBeenCalledWith("m", "no_show"));
  });
});

describe("recordatorios en la hora de quien reservó", () => {
  it("a Londres le dice su hora; a España, la de siempre", () => {
    expect(whenForGuest(SLOT, "Europe/Madrid", "Europe/London", tzCity)).toEqual({ dia: "martes 12 de enero", hora: "16:00 (hora de Londres)", tz: "Europe/London" });
    expect(whenForGuest(SLOT, "Europe/Madrid", null, tzCity).hora).toBe("17:00");
    expect(whenForGuest(SLOT, "Europe/Madrid", "Europe/Paris", tzCity).hora).toBe("17:00");
  });
  it("a quien no viene se le manda nuestro enlace, sin el código de su cita", () => {
    const b = bookingLink("Cambiar la hora o cancelar: https://www.funnyleads.com/reunion?cita=abc");
    expect(b).toBe("https://www.funnyleads.com/reunion");
    expect(bookingSource(b)).toBe("Funnyleads");
  });
});
