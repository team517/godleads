import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useState } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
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

import { FunnySecuencia, PasoCorreo, Pasos, type SetFollow } from "@/components/reuniones/Seguimiento";
import { matches } from "@/components/reuniones/Citas";
import { Who } from "@/components/reuniones/ui";
import { Preguntas } from "@/components/reuniones/Preguntas";
import { ProtectedRoute } from "@/components/ProtectedRoute";
import Reunion, { pageLang } from "@/pages/Reunion";
import Reuniones, { splitMeetings } from "@/pages/Reuniones";
import { BookingError, type AdminApi, type Home, type PublicApi, type PublicBooking, type PublicInfo } from "@/lib/booking-api";
import { type MeetItem } from "../../supabase/functions/_shared/booking";
import { bookingLink, bookingSource, whenForGuest } from "../../supabase/functions/_shared/gcal";
import { tzCity } from "../../supabase/functions/_shared/booking";
import { type BookingLink, mergeAi, needEnglish, newLink, withEnglish } from "../../supabase/functions/_shared/booking-links";

const SLOT = "2027-01-12T16:00:00.000Z";
const info: PublicInfo = { active: true, type: "turnos", title: "Demo", description: "Hola", timezone: "Europe/Madrid", minutes: 30, place: "meet", address: null, max_days: 30, when: "antes", ask_phone: false, hosts: [{ name: "Marc", photo: null }], questions: [] };
const booking: PublicBooking = { token: "t", name: "Emma Clarke", email: "emma@example.com", timezone: "Europe/London", start_at: SLOT, end_at: "2027-01-12T16:30:00.000Z", status: "confirmed", meeting_url: "https://meet.google.com/x", minutes: 30, past: false, confirmed: false, title: "Demo", type: "turnos", place: "meet", address: null, host_timezone: "Europe/Madrid", hosts: [{ name: "Marc", photo: null }] };
const api = (o: Partial<PublicApi> = {}): PublicApi => ({
  info: async () => info, slots: async () => ({ slots: [SLOT] }), book: async () => ({ booking }), manage: async () => ({ booking, can_move: true, slug: "" }), confirm: async () => ({ ...booking, confirmed: true }), rsvp: async () => booking, move: async () => booking, cancel: async () => ({ ...booking, status: "cancelled" }), ...o,
});
const open = (a: PublicApi, url = "/reunion") => render(<MemoryRouter initialEntries={[url]}><Routes><Route path="/reunion/:slug?" element={<Reunion api={a} />} /></Routes></MemoryRouter>);
const es = async () => { fireEvent.click(await screen.findByRole("button", { name: "Español" })); };
const type = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const fill = () => { type(/^Nombre/, "Emma"); type(/^Apellidos/, "Clarke"); type(/^Email$/, "emma@example.com"); };
beforeEach(() => { vi.useFakeTimers({ now: Date.parse("2027-01-11T08:00:00Z"), toFake: ["Date"] }); });
afterEach(() => { vi.useRealTimers(); });

describe("confirmar que viene", () => {
  const pick = async () => { await es(); fireEvent.click(await screen.findByRole("button", { name: /1[67]:00/ })); fill(); fireEvent.click(screen.getByRole("button", { name: "Reservar" })); await screen.findByText("Nos vemos, Emma"); };
  const plain = { ...info, questions: [] } as PublicInfo;
  it("al reservar ya está hecha; el botón verde la confirma, y se puede cambiar o cancelar", async () => {
    const confirm = vi.fn(async () => ({ ...booking, confirmed: true }));
    open(api({ info: async () => plain, confirm })); await pick();
    expect(confirm).not.toHaveBeenCalled(); expect(screen.getByText("Tu hora ya está reservada. Así sabemos que cuentas con ella.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Cancelar reunión" }).getAttribute("href")).toContain("cancelar=1");
    fireEvent.click(screen.getByRole("button", { name: "Confirmar que voy" }));
    expect(await screen.findByText("Confirmado. ¡Nos vemos!")).toBeTruthy(); expect(confirm).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "Confirmar que voy" })).toBeNull(); expect(screen.getByRole("link", { name: "Cambiar hora" })).toBeTruthy();
  });
  it("después de confirmar, le lleva a decir «Sí» en su Google Calendar y se entera al volver", async () => {
    let said = false; const st = { ...booking, confirmed: true, in_cal: false, cal_url: "https://calendar.google.com/calendar/event?action=VIEW&eid=x" };
    open(api({ info: async () => plain, confirm: async () => st, rsvp: async () => ({ ...st, in_cal: said }) })); await pick();
    fireEvent.click(screen.getByRole("button", { name: "Confirmar que voy" }));
    expect(await screen.findByText("Te falta un clic: di «Sí» en tu calendario")).toBeTruthy();
    const go = screen.getByRole("link", { name: "Abrir Google Calendar" }); expect(go.getAttribute("href")).toBe(st.cal_url); fireEvent.click(go);
    fireEvent.click(screen.getByRole("button", { name: "Ya lo he hecho" })); expect(await screen.findByText(/Google aún no nos lo ha dicho/)).toBeTruthy();
    said = true; fireEvent(window, new Event("focus"));
    expect(await screen.findByText("Aceptada también en tu calendario")).toBeTruthy(); expect(screen.queryByText(/Te falta un clic/)).toBeNull();
  });
  it("desde el correo del calendario va directo a las indicaciones, y sin Google le manda a su invitación", async () => {
    const st = { ...booking, in_cal: false, cal_url: null };
    open(api({ manage: async () => ({ booking: st, can_move: true, slug: "" }), rsvp: async () => st }), "/reunion?cita=t&l=en&cal=1");
    expect(await screen.findByText("Open the invitation email you got from Google.")).toBeTruthy(); expect(screen.queryByRole("link", { name: /Google Calendar/ })).toBeNull(); expect(screen.queryByRole("button", { name: "Confirm I'm coming" })).toBeNull();
  });
  it("si falla, lo dice y deja volver a pulsar", async () => {
    open(api({ info: async () => plain, confirm: async () => { throw new BookingError("network", "x"); } })); await pick();
    fireEvent.click(screen.getByRole("button", { name: "Confirmar que voy" }));
    expect(await screen.findByRole("alert")).toBeTruthy(); expect(screen.getByRole("button", { name: "Confirmar que voy" })).toBeTruthy();
  });
  it("desde el botón del correo se confirma solo; abrir la reunión sin más, no", async () => {
    const confirm = vi.fn(async () => ({ ...booking, confirmed: true }));
    const r = open(api({ confirm }), "/reunion?cita=t&l=es"); await screen.findByText("Tu reunión"); await new Promise((x) => setTimeout(x, 1100)); expect(confirm).not.toHaveBeenCalled(); r.unmount();
    open(api({ confirm }), "/reunion?cita=t&l=es&ok=1"); expect(await screen.findByText("Confirmado. ¡Nos vemos!", {}, { timeout: 3000 })).toBeTruthy(); expect(confirm).toHaveBeenCalledTimes(1);
  });
  it("«Cancelar» pregunta antes de cancelar", async () => {
    open(api(), "/reunion?cita=t&l=es&cancelar=1"); expect(await screen.findByText("¿Seguro que quieres cancelarla?")).toBeTruthy();
  });
});

describe("reservar siempre contesta", () => {
  const Q: PublicInfo = { ...info, when: "despues", title: "Llamada", description: "Te ayudamos", questions: [{ id: "a", kind: "opt", text: "¿Qué buscas?", options: ["Solo información", "Empezar ya"] }, { id: "b", kind: "txt", text: "¿Qué te frena?", options: [] }], en: { Llamada: "Intro call", "Te ayudamos": "We help you", "¿Qué buscas?": "What are you looking for?", "Solo información": "Just information", "Empezar ya": "Start now", "¿Qué te frena?": "What is holding you back?" } };
  const go = async () => { await es(); fireEvent.click(await screen.findByRole("button", { name: /1[67]:00/ })); fill(); fireEvent.click(screen.getByRole("button", { name: "Continuar" })); fireEvent.click(await screen.findByRole("button", { name: "Empezar ya" })); fireEvent.change(await screen.findByLabelText("¿Qué te frena?"), { target: { value: "x" } }); };
  const press = () => fireEvent.click(screen.getByRole("button", { name: "Reservar" }));
  it("no manda ninguna casilla escondida que el navegador pueda rellenar", async () => {
    const book = vi.fn(async () => ({ booking })); const r = open(api({ info: async () => Q, book })); await go();
    expect(r.container.querySelector("[name=website]")).toBeNull(); press(); await screen.findByText("Nos vemos, Emma");
    expect(Object.keys((book.mock.calls[0] as unknown[])[1] as object)).not.toContain("website");
  });
  it("si el servidor contesta sin reserva, lo dice y se puede volver a pulsar", async () => {
    let n = 0; open(api({ info: async () => Q, book: async () => (n++ ? { booking } : {}) })); await go(); press();
    expect((await screen.findByRole("alert")).textContent).toContain("Algo ha fallado"); press(); expect(await screen.findByText("Nos vemos, Emma")).toBeTruthy();
  });
  it("si se corta la conexión, lo repite solo", async () => {
    let n = 0; open(api({ info: async () => Q, book: async () => { if (!n++) throw new BookingError("network", "x"); return { booking }; } })); await go(); press();
    expect(await screen.findByText("Nos vemos, Emma", {}, { timeout: 4000 })).toBeTruthy(); expect(n).toBe(2);
  });
  it("si le quitan la hora, elige otra sin repetir las preguntas", async () => {
    let n = 0; open(api({ info: async () => Q, book: async () => { if (!n++) throw new BookingError("slot_taken", "x"); return { booking }; } })); await go(); press();
    await screen.findByText(/Alguien acaba de coger esa hora/); fireEvent.click(await screen.findByRole("button", { name: /1[67]:00/ })); fireEvent.click(await screen.findByRole("button", { name: "Continuar" }));
    expect(await screen.findByLabelText("¿Qué te frena?")).toHaveProperty("value", "x"); press(); expect(await screen.findByText("Nos vemos, Emma")).toBeTruthy();
  });
  it("en inglés no queda nada en español, y la respuesta llega como la escribiste", async () => {
    const book = vi.fn(async () => ({ booking })); const r = open(api({ info: async () => Q, book }), "/reunion?l=en"); const seen: string[] = [], look = () => seen.push(r.container.textContent || "");
    fireEvent.click(await screen.findByRole("button", { name: /1[67]:00/ })); look();
    type(/^First name/, "Emma"); type(/^Last name/, "Clarke"); type(/^Email$/, "emma@example.com"); look(); fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await screen.findByText("What are you looking for?"); look(); fireEvent.click(screen.getByRole("button", { name: "Start now" }));
    fireEvent.change(await screen.findByLabelText("What is holding you back?"), { target: { value: "x" } }); look(); fireEvent.click(screen.getByRole("button", { name: "Book" })); await screen.findByText("See you soon, Emma"); look();
    expect(seen.join(" ").replace(/Español/g, "")).not.toMatch(/[¿ñáéíóú]|Llamada|ayudamos|buscas|Reserv/); expect(seen[0]).toContain("Intro call");
    expect((book.mock.calls[0] as unknown[])[1]).toMatchObject({ lang: "en", answers: { a: "Empezar ya", b: "x" } });
  });
});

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
  it("un enlace propio cerrado lo dice, sin mandar a Calendly", async () => {
    open(api({ info: async () => ({ active: false }) }), "/reunion/demo"); await es();
    expect(await screen.findByText(/está cerrado/)).toBeTruthy();
    expect(document.querySelector("iframe")).toBeNull();
  });
  it("quien está en Londres ve su hora y reserva el hueco en UTC", async () => {
    const book = vi.fn(async () => ({ booking }));
    open(api({ book })); await es();
    fireEvent.change(await screen.findByLabelText("Tu zona horaria"), { target: { value: "Europe/London" } });
    const slot = await screen.findByRole("button", { name: /16:00/ });
    expect(screen.queryByRole("button", { name: /17:00/ })).toBeNull();
    fireEvent.click(slot);
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Reservar" }));
    await screen.findByText("Nos vemos, Emma");
    expect(screen.getByText(/16:00/).parentElement!.textContent).toContain("Hora de Londres (17:00 en Madrid)");
    expect(book).toHaveBeenCalledWith("", expect.objectContaining({ start: SLOT, timezone: "Europe/London", first: "Emma", last: "Clarke", name: "Emma Clarke", email: "emma@example.com", guests: [] }));
  });
  it("si le quitan el hueco mientras escribe, vuelve a elegir", async () => {
    open(api({ book: async () => { throw new BookingError("slot_taken", ""); } })); await es();
    fireEvent.click(await screen.findByRole("button", { name: /^\d\d:00/ }));
    fill();
    fireEvent.click(screen.getByRole("button", { name: "Reservar" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Alguien acaba de coger esa hora");
  });
  it("con preguntas, contesta antes de ver las horas y quien no encaja no reserva", async () => {
    const slots = vi.fn(async () => ({ slots: [], nofit: { kind: "gracias" as const, text: "Ahora no podemos ayudarte.", url: null } }));
    open(api({ info: async () => ({ ...info, questions: [{ id: "q1", kind: "opt", text: "¿Cuántos sois?", options: ["Más de 10", "Solo yo"] }] }), slots })); await es();
    const no = await screen.findByRole("button", { name: "Solo yo" });
    expect(slots).not.toHaveBeenCalled();
    fireEvent.click(no);
    expect(await screen.findByText("Ahora no podemos ayudarte.")).toBeTruthy();
    expect(slots).toHaveBeenCalledWith({ slug: "", answers: { q1: "Solo yo" } });
    fireEvent.click(screen.getByRole("button", { name: "Cambiar mis respuestas" }));
    expect(screen.getByRole("button", { name: "Solo yo" }).getAttribute("aria-pressed")).toBe("true");
  });
  const toForm = async (o: Partial<PublicInfo>, a: Partial<PublicApi> = {}) => { const r = open(api({ info: async () => ({ ...info, ...o }), ...a })); await es(); fireEvent.click(await screen.findByRole("button", { name: /^\d\d:00/ })); return r; };
  it("nombre, apellidos y email: si falta algo lo marca todo y no molesta al servidor", async () => {
    const book = vi.fn(async () => ({ booking }));
    await toForm({}, { book });
    fireEvent.click(screen.getByRole("button", { name: "Reservar" }));
    expect(screen.getByText("Escribe tu nombre.")).toBeTruthy(); expect(screen.getByText("Escribe tus apellidos.")).toBeTruthy(); expect(screen.getByText(/Revisa el correo/)).toBeTruthy();
    expect(book).not.toHaveBeenCalled();
    fill();
    expect(screen.queryByText("Escribe tu nombre.")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Reservar" }));
    await waitFor(() => expect(book).toHaveBeenCalledOnce());
  });
  it("añade invitados: pegando una lista, con comas, y lo que queda escrito también cuenta", async () => {
    const book = vi.fn(async () => ({ booking: { ...booking, guests: ["ana@acme.es"] } }));
    await toForm({ ask_guests: true }, { book }); fill();
    fireEvent.click(screen.getByRole("button", { name: "Añadir invitados" }));
    const box = screen.getByLabelText("Emails de tus invitados");
    fireEvent.paste(box, { clipboardData: { getData: () => "Ana Ruiz <ana@acme.es>; leo@acme.es" } });
    fireEvent.change(box, { target: { value: "mal@" } }); fireEvent.click(screen.getByRole("button", { name: "Reservar" }));
    expect(screen.getByText("«mal@» no parece un email. Revísalo.")).toBeTruthy(); expect(book).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Quitar a leo@acme.es" }));
    fireEvent.change(box, { target: { value: "eva@acme.es," } });
    fireEvent.change(box, { target: { value: "tom@acme.es" } }); fireEvent.click(screen.getByRole("button", { name: "Reservar" }));
    await waitFor(() => expect(book).toHaveBeenCalledWith("", expect.objectContaining({ guests: ["ana@acme.es", "eva@acme.es", "tom@acme.es"] })));
    expect(await screen.findByText("ana@acme.es")).toBeTruthy();
  });
  it("sin permiso para invitar no sale el botón, y se puede quitar empresa y comentario", async () => {
    await toForm({ ask_guests: false, ask_company: false, ask_notes: false });
    expect(screen.queryByRole("button", { name: "Añadir invitados" })).toBeNull();
    expect(document.querySelectorAll("form input:not([aria-hidden])")).toHaveLength(3); expect(document.querySelector("textarea")).toBeNull();
  });
  const DOS: Partial<PublicInfo> = { when: "despues", questions: [{ id: "b", kind: "opt", text: "¿Qué buscas?", options: ["Clientes", "Ahorrar"] }, { id: "a", kind: "txt", text: "¿Algo más?", options: [], optional: true }, { id: "c", kind: "opt", text: "¿Cuándo?", options: ["Ya", "Luego"] }] };
  const boton = (name: string) => fireEvent.click(screen.getByRole("button", { name }));
  it("preguntas de una en una: tocar contesta y sigue, y la última se confirma con «Reservar»", async () => {
    const book = vi.fn(async () => ({ booking }));
    await toForm(DOS, { book }); fill();
    expect(screen.queryByText("¿Qué buscas?")).toBeNull();
    boton("Continuar"); expect(screen.getByText("1 de 3")).toBeTruthy(); expect(screen.queryByText("¿Algo más?")).toBeNull();
    boton("Clientes"); expect(screen.getByText("2 de 3")).toBeTruthy();
    boton("Saltar"); boton("Reservar");
    expect(screen.getByText("Contesta a esta pregunta.")).toBeTruthy(); expect(book).not.toHaveBeenCalled();
    boton("Ya"); expect(book).not.toHaveBeenCalled(); boton("Reservar");
    await waitFor(() => expect(book).toHaveBeenCalledWith("", expect.objectContaining({ answers: { b: "Clientes", c: "Ya" }, first: "Emma" })));
    expect(await screen.findByText("Nos vemos, Emma")).toBeTruthy();
  });
  it("al ir atrás no se pierde nada de lo escrito", async () => {
    await toForm(DOS); fill(); boton("Continuar"); boton("Clientes"); boton("Atrás");
    expect(screen.getByRole("button", { name: "Clientes" }).getAttribute("aria-pressed")).toBe("true");
    boton("Atrás"); expect((screen.getByLabelText("Nombre") as HTMLInputElement).value).toBe("Emma");
  });
  it("si el servidor pide otra respuesta, vuelve a esa pregunta; si no encaja, puede cambiarlas", async () => {
    let n = 0;
    await toForm(DOS, { book: async () => { if (!n++) throw new BookingError("bad_answer", "", { question: "b" }); return { nofit: { kind: "gracias", text: null, url: null } }; } }); fill();
    boton("Continuar"); boton("Clientes"); boton("Saltar"); boton("Ya"); boton("Reservar");
    expect(await screen.findByText("1 de 3")).toBeTruthy(); expect(screen.getAllByText("Contesta a esta pregunta.").length).toBeGreaterThan(0);
    boton("Ahorrar"); boton("Saltar"); boton("Reservar");
    await screen.findByText("Gracias por contárnoslo"); boton("Cambiar mis respuestas");
    expect(screen.getByText("1 de 3")).toBeTruthy();
  });
  it("si le quitan la hora en la última pregunta, elige otra sin volver a escribir", async () => {
    await toForm(DOS, { book: async () => { throw new BookingError("slot_taken", ""); } }); fill();
    boton("Continuar"); boton("Clientes"); boton("Saltar"); boton("Ya"); boton("Reservar");
    expect((await screen.findByRole("alert")).textContent).toContain("Alguien acaba de coger esa hora");
    fireEvent.click(await screen.findByRole("button", { name: /^\d\d:00/ }));
    expect((screen.getByLabelText("Email") as HTMLInputElement).value).toBe("emma@example.com");
  });
  it("sale con el logo, el nombre y el color del enlace", async () => {
    open(api({ info: async () => ({ ...info, logo: "data:image/png;base64,AAAA", brand: "Clínica Brisa", color: "#EA580C", hosts: [] }) }));
    expect((await screen.findByAltText("Clínica Brisa")).getAttribute("src")).toBe("data:image/png;base64,AAAA");
    expect(document.querySelector(".pb")!.className).toContain("rz-own");
    expect(document.title).toBe("Demo · Clínica Brisa");
  });
  it("con nuestra marca, el nombre sale una sola vez y sin la «T» de «Tú»", async () => {
    open(api({ info: async () => ({ ...info, title: "Funnyleads", brand: "FunnyLeads", logo: "data:image/png;base64,AAAA", hosts: [{ name: "Tú", photo: null }] }) })); await es();
    expect(await screen.findByRole("heading", { name: "Hablemos 30 minutos" })).toBeTruthy();
    expect(document.body.textContent!.match(/funny ?leads/gi)).toHaveLength(1);
    expect(document.querySelector(".rz-face")).toBeNull(); expect(document.querySelector('img[src^="data:"]')).toBeNull();
    expect(document.title).toBe("Hablemos 30 minutos · Funnyleads");
  });
  it("idioma según el navegador", () => {
    expect([pageLang("es-MX"), pageLang("ca"), pageLang("en-GB"), pageLang("fr"), pageLang(undefined)]).toEqual(["es", "es", "en", "en", "en"]);
  });
});

describe("quién atiende cada una", () => {
  const item = (hosts: string[]) => ({ hosts }) as MeetItem;
  const home = { members: [{ id: "a", name: "Ana López", is_owner: true, photo: null }, { id: "b", name: "Marc", is_owner: false, photo: null }, { id: "c", name: "Clara", is_owner: false, photo: null }], links: [], mailboxes: [] } as unknown as Home;
  const see = (hosts: string[]) => { const { container } = render(<Who m={item(hosts)} home={home} />); return [...container.querySelectorAll(".rz-who")].map((x) => `${x.querySelector("b")!.textContent} ${x.className.replace("rz-who ", "")}`); };
  it("cada persona sale con su nombre y siempre con su color", () => {
    expect([see(["a"]), see(["b"]), see(["c", "a"])]).toEqual([["Tú rz-p0"], ["Marc rz-p1"], ["Clara rz-p2", "Tú rz-p0"]]);
  });
  it("lo que llega solo de tu calendario es tuyo; lo de alguien que ya no está, de nadie", () => {
    expect(see([])).toEqual(["Tú rz-p0"]); expect(see(["ya-no"])).toEqual([]); expect(see(["a", "b", "c"])).toEqual(["Tú rz-p0", "Marc rz-p1", "+1 rz-c-no"]);
  });
});

describe("portal", () => {
  const item = (x: Partial<MeetItem>): MeetItem => ({ key: "k", meeting_id: null, event_id: null, hosts: [], guests: [], inner: false, name: "A", email: "a@a.es", company: null, phone: null, notes: null, guest_tz: null, start_at: "2027-01-12T10:00:00Z", end_at: "2027-01-12T10:30:00Z", meeting_url: null, state: "pending", title: null, in_cal: false, booking: null, ...x });
  it("separa lo que viene de lo pasado", () => {
    const l = [item({ key: "p1", start_at: "2027-01-09T10:00:00Z", end_at: "2027-01-09T10:30:00Z", state: "show" }), item({ key: "p2", start_at: "2027-01-10T10:00:00Z", end_at: "2027-01-10T10:30:00Z", state: "to_mark" }), item({ key: "n" }), item({ key: "c", state: "cancelled" })];
    const r = splitMeetings(l, Date.now());
    expect([r.next.map((m) => m.key), r.past.map((m) => m.key)]).toEqual([["n"], ["c", "p2", "p1"]]);
  });
  it("con el servidor sin activar, lo dice y enseña igual las reuniones de Google", async () => {
    const a = { home: async () => { throw new BookingError("network", "x"); }, meetings: async () => ({ books: [], meets: [{ id: "m", event_uid: "u", attendee_email: "ana@acme.es", attendee_name: "Ana Ruiz", start_at: SLOT, end_at: null, summary: null, partstat: "ACCEPTED", event_status: "confirmed", outcome: null, meeting_url: null, booking_url: null }] }) } as unknown as AdminApi;
    render(<MemoryRouter><Reuniones api={a} /></MemoryRouter>);
    expect(await screen.findByText("Ana Ruiz")).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toContain("todavía no está activado");
  });
  const M = (id: string, name: string, is_owner: boolean): Home["members"][number] => ({ id, name, photo: null, is_owner, week: null, timezone: null, ready: true, bookings: 0, invite: null, calendars: [] });
  const home: Home = { members: [M("m2", "Marc", false), M("m1", "Lucía", true)], links: [{ ...newLink("turnos", { members: ["m1", "m2"], title: "Demo" }), id: "l1", active: true, is_main: true, url: "https://www.funnyleads.com/reunion", bookings: 3 }], mailboxes: [] };
  const admin = (o: Partial<AdminApi>) => ({ home: async () => home, meetings: async () => ({ books: [], meets: [] }), preview: async () => ({ slots: [SLOT], failed: [], busy: {} }), ...o }) as unknown as AdminApi;
  it("«No vino» lo apunta en el seguimiento", async () => {
    const outcome = vi.fn(async () => undefined);
    const a = admin({ outcome, meetings: async () => ({ books: [], meets: [{ id: "m", event_uid: "u", attendee_email: "ana@acme.es", attendee_name: "Ana Ruiz", start_at: "2027-01-10T10:00:00Z", end_at: "2027-01-10T10:30:00Z", summary: null, partstat: "ACCEPTED", event_status: "confirmed", outcome: null, meeting_url: null, booking_url: null }] }) });
    render(<MemoryRouter initialEntries={["/reuniones?tab=pasadas"]}><Reuniones api={a} /></MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: "Ana Ruiz no vino" }));
    await waitFor(() => expect(outcome).toHaveBeenCalledWith({ booking: null, meeting: "m", event: null }, "no_show"));
  });
  const meet = (id: string, name: string, start: string, o: object = {}) => ({ id, event_uid: id, attendee_email: `${id}@acme.es`, attendee_name: name, start_at: start, end_at: null, summary: null, partstat: "NEEDS-ACTION", event_status: "confirmed", outcome: null, meeting_url: null, booking_url: null, ...o });
  it("la pantalla de reuniones: próximas y pasadas por días, con filtros y buscador", async () => {
    const meets = [meet("a", "Ana Ruiz", "2027-01-11T15:00:00Z", { partstat: "ACCEPTED" }), meet("b", "Blas Gómez", "2027-01-12T10:00:00Z"), meet("c", "Carla Pons", "2027-01-08T10:00:00Z", { outcome: "show" }), meet("d", "Dani Vila", "2027-01-08T12:00:00Z", { outcome: "no_show" })];
    render(<MemoryRouter initialEntries={["/reuniones"]}><Reuniones api={admin({ meetings: async () => ({ books: [], meets: meets as never }) })} /></MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: /Ver todas las reuniones/ }));
    expect(await screen.findByText("Hoy")).toBeTruthy(); expect(screen.getByText("Mañana")).toBeTruthy(); expect(screen.queryByText("Carla Pons")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Sin confirmar · 1" })); expect(screen.queryByText("Ana Ruiz")).toBeNull(); expect(screen.getByText("Blas Gómez")).toBeTruthy();
    fireEvent.click(screen.getByRole("tab", { name: /Pasadas/ })); expect(await screen.findByText("Carla Pons")).toBeTruthy(); expect(screen.getByText("1 de 2")).toBeTruthy();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "vila" } }); expect(screen.queryByText("Carla Pons")).toBeNull(); expect(screen.getByText("Dani Vila")).toBeTruthy();
    fireEvent.change(screen.getByRole("searchbox"), { target: { value: "zzz" } }); fireEvent.click(screen.getByRole("button", { name: "Quitar filtros" })); expect(screen.getByText("Carla Pons")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Enlaces y equipo" })); expect(await screen.findByText("Próximas reuniones")).toBeTruthy();
  });
  it("busca sin tildes y por varias palabras", () => {
    const m = item({ name: "Íñigo Pérez", company: "Acme" }); expect([matches(m, "perez"), matches(m, "acme inigo"), matches(m, "acme luis")]).toEqual([true, true, false]);
  });
  it("un enlace por turnos nuevo te pone a ti primero", async () => {
    sessionStorage.clear();
    render(<MemoryRouter initialEntries={["/reuniones?v=tipos"]}><Reuniones api={admin({})} /></MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: /Por turnos/ }));
    await screen.findByLabelText("Pasos");
    expect(JSON.parse(sessionStorage.getItem("rz-borrador")!)).toMatchObject({ type: "turnos", mode: "prioridad", members: ["m1", "m2"] });
  });
});

describe("ordenar y personalizar un enlace", () => {
  const Q: BookingLink["questions"] = [{ id: "a", kind: "txt", text: "A", options: [] }, { id: "b", kind: "opt", text: "B", options: [{ text: "uno", rule: "si" }, { text: "dos", rule: "no" }] }, { id: "c", kind: "num", text: "C", options: [] }];
  function Paso({ onLink }: { onLink: (l: BookingLink) => void }) {
    const [l, setL] = useState<BookingLink>({ ...newLink("turnos", { members: ["m1"] }), questions: Q });
    return <Preguntas l={l} by={new Map()} api={{} as AdminApi} set={(p) => setL((x) => { const n = { ...x, ...p }; onLink(n); return n; })} />;
  }
  const last = (f: ReturnType<typeof vi.fn>) => f.mock.calls.at(-1)![0] as BookingLink;
  it("con las flechas del teclado y con los botones", () => {
    const f = vi.fn(); render(<Paso onLink={f} />);
    fireEvent.keyDown(screen.getByRole("button", { name: /Mover la pregunta 1/ }), { key: "ArrowDown" });
    expect(last(f).questions.map((q) => q.id)).toEqual(["b", "a", "c"]);
    fireEvent.click(screen.getByRole("button", { name: "Subir la pregunta 3" }));
    expect(last(f).questions.map((q) => q.id)).toEqual(["b", "c", "a"]);
    fireEvent.keyDown(screen.getByRole("button", { name: /Mover la respuesta 2/ }), { key: "ArrowUp" });
    expect(last(f).questions[0].options).toEqual([{ text: "dos", rule: "no" }, { text: "uno", rule: "si" }]);
  });
  it("arrastrando: cae donde se suelta y con Escape se queda como estaba", () => {
    const f = vi.fn(); render(<Paso onLink={f} />);
    const cards = [...document.querySelectorAll<HTMLElement>("[data-pregunta]")];
    cards.forEach((c, i) => { c.getBoundingClientRect = () => ({ top: i * 110, height: 100 }) as DOMRect; });
    const ev = (t: string, y: number) => { const e = new MouseEvent(t, { bubbles: true, clientY: y, button: 0 }); Object.defineProperty(e, "pointerId", { value: 1 }); return e; };
    const grab = () => act(() => { screen.getByRole("button", { name: /Mover la pregunta 1/ }).dispatchEvent(ev("pointerdown", 50)); });
    grab(); act(() => { window.dispatchEvent(ev("pointermove", 260)); });
    expect(cards[0].style.transform).toBe("translateY(210px)"); expect(cards[2].style.transform).toBe("translateY(-110px)");
    act(() => { window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })); });
    expect(cards[0].style.transform).toBe(""); expect(f).not.toHaveBeenCalled();
    grab(); act(() => { window.dispatchEvent(ev("pointermove", 260)); }); act(() => { window.dispatchEvent(ev("pointerup", 260)); });
    expect(last(f).questions.map((q) => q.id)).toEqual(["b", "c", "a"]);
  });
  it("una pregunta que decide quién reserva no se puede hacer opcional", () => {
    const f = vi.fn(); render(<Paso onLink={f} />);
    expect(screen.queryByRole("switch", { name: "Pregunta 2 obligatoria" })).toBeNull();
    fireEvent.click(screen.getByRole("switch", { name: "Pregunta 1 obligatoria" }));
    expect(last(f).questions[0].optional).toBe(true);
  });
  it("un enlace nuevo hereda el logo y el color del principal", async () => {
    sessionStorage.clear();
    const h = { members: [{ id: "m1", name: "Lucía", photo: null, is_owner: true, week: null, timezone: null, ready: true, bookings: 0, invite: null, calendars: [] }], links: [{ ...newLink("uno", { members: ["m1"] }), id: "l1", is_main: true, active: true, url: "x", bookings: 0, logo: "data:image/png;base64,AAAA", brand: "Brisa", color: "#0B7A55" }], mailboxes: [] } as Home;
    render(<MemoryRouter initialEntries={["/reuniones?v=tipos"]}><Reuniones api={{ home: async () => h, meetings: async () => ({ books: [], meets: [] }), preview: async () => ({ slots: [], failed: [], busy: {} }) } as unknown as AdminApi} /></MemoryRouter>);
    fireEvent.click(await screen.findByRole("button", { name: /Uno a uno/ })); await screen.findByLabelText("Pasos");
    expect(JSON.parse(sessionStorage.getItem("rz-borrador")!)).toMatchObject({ logo: "data:image/png;base64,AAAA", brand: "Brisa", color: "#0B7A55" });
  });
});

describe("cambiar la hora desde un correo", () => {
  it("se abre en su idioma y con las horas libres ya a la vista", async () => {
    open(api(), "/reunion?cita=abc&l=es&cambiar=1"); expect(await screen.findByText("Elige la nueva hora")).toBeTruthy();
  });
});

describe("editor del seguimiento", () => {
  const demo = { name: "Álvaro Méndez", company: "Kubbo", start_at: "2027-01-12T16:00:00Z", timezone: "Europe/Madrid", lang: "es" as const, host: "Lucía", host_tz: "Europe/Madrid", title: "Demo", minutes: 30, link: "https://meet.google.com/x" };
  let now: BookingLink, wake: () => void = () => {};
  const ai = {
    aiFollow: async (l: BookingLink) => { await new Promise<void>((r) => { wake = r; }); return mergeAi(l.follow, { steps: [{ when: "antes", mins: 2880, es: { subject: "Recuerda", body: "El {día}" }, en: { subject: "Remember", body: "On {day}" } }] })!; },
    aiEnglish: async (f: BookingLink["follow"]) => withEnglish(f, Object.fromEntries(needEnglish(f).map((id) => [id, { subject: "Hello", body: "Hi {nombre}" }]))),
  };
  function Todo() {
    const [l, setL] = useState<BookingLink>(newLink("turnos", { members: ["m1"] })), [sel, setSel] = useState("r24"); now = l;
    const set: SetFollow = (f) => setL((x) => ({ ...x, follow: typeof f === "function" ? f(x.follow) : f }));
    return <><Pasos l={l} sel={sel} onSel={setSel} set={set} demo={demo} />{sel !== "inv" && sel !== "crm" && <PasoCorreo key={sel} l={l} id={sel} set={set} demo={demo} host={{ name: "Lucía", photo: null }} api={ai} />}<FunnySecuencia l={l} api={ai} set={set} onSel={setSel} /></>;
  }
  const box = () => screen.getByLabelText("Mensaje") as HTMLTextAreaElement;
  it("borrar todo el texto lo deja vacío, no vuelve el original", () => {
    render(<Todo />);
    fireEvent.change(box(), { target: { value: "" } });
    expect(box().value).toBe(""); expect(screen.getAllByText("Escribe el mensaje.").length).toBeGreaterThan(0);
    fireEvent.change(box(), { target: { value: "Mío" } }); expect(box().value).toBe("Mío");
    fireEvent.click(screen.getByRole("button", { name: "Volver al texto original" })); expect(box().value).toContain("mañana a las {hora}");
  });
  it("Funny escribe la secuencia sin pisar lo que cambias mientras, y se puede deshacer", async () => {
    render(<Todo />);
    fireEvent.click(screen.getByRole("button", { name: "Que la escriba Funny" }));
    fireEvent.click(screen.getByRole("switch", { name: "Activar: 1 hora después" }));
    await act(async () => { wake(); });
    expect(now.follow.steps.map((s) => [s.when, s.mins, s.on])).toEqual([["antes", 2880, true], ["despues", 60, false], ["despues", 4320, false], ["novino", 15, true]]);
    expect(box().value).toBe("El {día}");
    fireEvent.click(screen.getByRole("button", { name: "Inglés" })); expect(box().value).toBe("On {día}");
  });
  it("cada idioma tiene su texto; si cambias el español, el inglés se vuelve a traducir", async () => {
    render(<Todo />);
    fireEvent.click(screen.getByRole("button", { name: "Inglés" })); expect(box().value).toContain("tomorrow at {hora}");
    fireEvent.click(screen.getByRole("button", { name: "Español" })); fireEvent.change(box(), { target: { value: "Mi texto" } });
    fireEvent.click(screen.getByRole("button", { name: "Inglés" })); expect(screen.queryByLabelText("Mensaje")).toBeNull();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Traducir ahora" })); });
    expect(box().value).toBe("Hi {nombre}");
    fireEvent.click(screen.getByRole("button", { name: "Español" })); fireEvent.change(box(), { target: { value: "Otro" } });
    expect(now.follow.steps[0].en).toBeUndefined();
    fireEvent.click(screen.getByRole("button", { name: "Inglés" })); await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Traducir ahora" })); });
    fireEvent.change(box(), { target: { value: "" } }); expect(box().value).toBe("");
    fireEvent.change(box(), { target: { value: "By hand" } });
    fireEvent.click(screen.getByRole("button", { name: "Español" })); fireEvent.change(box(), { target: { value: "Tercero" } });
    expect(now.follow.steps[0].en!.body).toBe("By hand");
  });
  it("la variable entra donde está el cursor", () => {
    render(<Todo />);
    fireEvent.change(box(), { target: { value: "Hola , nos vemos" } }); fireEvent.focus(box()); box().setSelectionRange(5, 5);
    fireEvent.click(screen.getByRole("button", { name: "Variables para mensaje" }));
    fireEvent.click(screen.getByRole("button", { name: /^Su nombre ?Álvaro$/ }));
    expect(box().value).toBe("Hola {nombre}, nos vemos");
    expect(screen.queryByRole("group", { name: "Elige una variable" })).toBeNull();
  });
  it("añade, cambia el momento y quita recordatorios", () => {
    render(<Todo />);
    fireEvent.click(screen.getByRole("button", { name: "Añadir recordatorio" })); fireEvent.click(screen.getByRole("button", { name: "Añadir recordatorio" }));
    const mins = () => now.follow.steps.filter((s) => s.when === "antes").map((s) => s.mins);
    expect(mins()).toEqual([2880, 1440, 60, 30]);
    fireEvent.change(screen.getByLabelText("Cantidad"), { target: { value: "3" } }); expect(mins()).toEqual([4320, 1440, 60, 30]);
    fireEvent.change(screen.getByLabelText("Cantidad"), { target: { value: "1" } }); expect(screen.getAllByText(/Ya tienes otro/).length).toBeGreaterThan(0);
    fireEvent.change(screen.getByLabelText("Unidad"), { target: { value: "60" } });
    fireEvent.change(screen.getByLabelText("Cantidad"), { target: { value: "5" } }); expect(mins()).toEqual([1440, 300, 60, 30]);
    fireEvent.click(screen.getByRole("button", { name: "Quitar: 5 horas antes" })); expect(mins()).toEqual([1440, 60, 30]);
    fireEvent.click(screen.getByRole("switch", { name: "Activar: 30 minutos antes" })); expect(now.follow.steps.find((s) => s.mins === 30)!.on).toBe(false);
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
