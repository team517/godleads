import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { daySlots, defaultStart, firstSend, loadStarts, longWhen, monthCells, myZone, sendSchedule, shortStart, startError, untilStart, zonedTime } from "@/lib/campaign-start";
import CampaignDetail from "@/components/campaigns/CampaignDetail";
import { StartLabel } from "@/components/campaigns/CampaignsTable";

vi.mock("@/components/campaigns/CampaignSequences", () => ({ default: () => <div>EDITOR</div> }));
vi.mock("@/components/campaigns/CampaignOptions", () => ({ default: (p: any) => <div>OPCIONES<button onClick={() => p.onTermsChange([true, true, true])}>ACEPTAR</button></div> }));
vi.mock("@/integrations/supabase/client", () => {
  const q: any = { select: () => q, eq: () => q, update: () => q, single: () => Promise.resolve({ data: { crm_enabled: false }, error: null }), maybeSingle: () => Promise.resolve({ data: { timezone: "Europe/Madrid", send_days: ["mon", "tue", "wed", "thu", "fri"], send_start_hour: 9, send_end_hour: 18 }, error: null }) };
  return { supabase: { from: () => q, rpc: () => Promise.resolve({ data: [], error: null }) } };
});
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/contexts/AuthContext", () => ({ useAuth: () => ({ user: { id: "u1", email: "a@b.test" } }) }));

const MAD = sendSchedule({ timezone: "Europe/Madrid", send_days: ["mon", "tue", "wed", "thu", "fri"], send_start_hour: 9, send_end_hour: 18 });
const NOW = Date.parse("2026-12-28T14:00:00Z"); // lunes, 15:00 en Madrid

describe("fechas de «Programar campaña»", () => {
  it("la hora elegida es la de la zona de la campaña, en invierno y en verano", () => {
    expect(new Date(zonedTime("2027-01-04", "09:00", "Europe/Madrid")!).toISOString()).toBe("2027-01-04T08:00:00.000Z");
    expect(new Date(zonedTime("2027-07-05", "09:00", "Europe/Madrid")!).toISOString()).toBe("2027-07-05T07:00:00.000Z");
    expect(new Date(zonedTime("2027-01-04", "09:00", "America/New_York")!).toISOString()).toBe("2027-01-04T14:00:00.000Z");
    // El día del cambio de hora (28-03-2027), antes y después.
    expect(new Date(zonedTime("2027-03-28", "01:30", "Europe/Madrid")!).toISOString()).toBe("2027-03-28T00:30:00.000Z");
    expect(new Date(zonedTime("2027-03-28", "09:00", "Europe/Madrid")!).toISOString()).toBe("2027-03-28T07:00:00.000Z");
    expect(zonedTime("", "09:00", "UTC")).toBeNull();
    expect(zonedTime("2027-01-04", "", "UTC")).toBeNull();
  });
  it("se dice en palabras", () => {
    const t = zonedTime("2027-01-04", "09:00", "Europe/Madrid")!;
    expect(longWhen(t, "Europe/Madrid")).toBe("lunes 4 de enero a las 9:00");
    expect(shortStart(t, "Europe/Madrid", NOW)).toBe("lun 4 ene, 9:00");
    expect(shortStart(zonedTime("2027-10-04", "09:00", "Europe/Madrid")!, "Europe/Madrid", NOW)).toBe("lun 4 oct 2027, 9:00");
    expect(untilStart(t, "Europe/Madrid", NOW)).toBe("dentro de 7 días");
    expect(untilStart(NOW + 20 * 60_000, "Europe/Madrid", NOW)).toBe("dentro de 20 minutos");
    expect(untilStart(NOW + 5 * 3_600_000, "Europe/Madrid", NOW)).toBe("hoy, dentro de 5 horas");
    expect(untilStart(NOW + 18 * 3_600_000, "Europe/Madrid", NOW)).toBe("mañana");
  });
  it("no deja una hora pasada ni a más de un año", () => {
    expect(startError(null, NOW)).toMatch(/Elige/);
    expect(startError(NOW - 1000, NOW)).toMatch(/ya ha pasado/);
    expect(startError(NOW + 400 * 86_400_000, NOW)).toMatch(/un año/);
    expect(startError(NOW + 3_600_000, NOW)).toBeNull();
  });
  it("dice cuándo saldrán los primeros correos según el horario de envío", () => {
    const at = (d: string, h: string) => zonedTime(d, h, "Europe/Madrid")!;
    expect(firstSend(at("2027-01-04", "09:00"), MAD)).toBe(at("2027-01-04", "09:00"));
    expect(firstSend(at("2027-01-04", "07:00"), MAD)).toBe(at("2027-01-04", "09:00")); // antes de abrir
    expect(firstSend(at("2027-01-04", "18:00"), MAD)).toBe(at("2027-01-05", "09:00")); // ya cerrado
    expect(firstSend(at("2027-01-02", "10:00"), MAD)).toBe(at("2027-01-04", "09:00")); // sábado
    expect(firstSend(at("2027-01-08", "20:00"), MAD)).toBe(at("2027-01-11", "09:00")); // viernes noche
    expect(firstSend(at("2027-01-04", "09:00"), { ...MAD, days: [] })).toBeNull();
    expect(firstSend(at("2027-01-04", "20:00"), { ...MAD, days: ["mon"] })).toBe(at("2027-01-11", "09:00"));
  });
  it("propone el próximo día de envío y horas cada 30 minutos", () => {
    expect(defaultStart(MAD, "Europe/Madrid", NOW)).toEqual({ day: "2026-12-29", time: "09:00" });
    expect(defaultStart(MAD, "Europe/Madrid", Date.parse("2027-01-01T10:00:00Z"))).toEqual({ day: "2027-01-04", time: "09:00" }); // viernes → lunes
    expect(daySlots()).toHaveLength(48);
    expect([daySlots()[0], daySlots()[19], daySlots()[47]]).toEqual(["00:00", "09:30", "23:30"]);
    // Campaña en UTC (como salen de fábrica) vista desde Madrid: abre a las 9 UTC, que son las 10 aquí.
    expect(defaultStart(sendSchedule({ timezone: "UTC" }), "Europe/Madrid", NOW)).toEqual({ day: "2026-12-29", time: "10:00" });
    expect(monthCells("2027-01").slice(0, 5)).toEqual([null, null, null, null, "2027-01-01"]);
    expect(sendSchedule({ send_start_hour: 18, send_end_hour: 9 })).toMatchObject({ tz: "UTC", start: 9, end: 18 });
  });
  it("si la tabla no está o falla, null: la lista sigue y el botón no sale", async () => {
    const db = (r: any) => ({ from: () => ({ select: () => ({ eq: () => Promise.resolve(r) }) }) });
    expect(await loadStarts(db({ data: null, error: { code: "PGRST205" } }), "u1")).toBeNull();
    expect(await loadStarts(db({ data: [{ campaign_id: "c1", run_at: "x", status: "scheduled", error: null }], error: null }), "u1")).toHaveProperty("c1");
  });
});

const detail = (p: any = {}) => render(<CampaignDetail campaign={{ id: "c1", name: "Mi campaña", status: "paused", timezone: "Europe/Madrid", ...p.campaign }} nameSlot={<h1>Mi campaña</h1>} onBack={vi.fn()} onToggleStatus={vi.fn()}
  start={p.start ?? null} onSchedule={"onSchedule" in p ? p.onSchedule : vi.fn(async () => true)} onCancelStart={p.onCancelStart} />);

describe("botón «Programar campaña»", () => {
  beforeEach(() => localStorage.clear());

  it("sale en pausada y en borrador; no en activa, completada, pausada por el admin ni sin la tabla", () => {
    for (const [campaign, on] of [[{ status: "paused" }, true], [{ status: "draft" }, true], [{ status: "active" }, false], [{ status: "completed" }, false], [{ status: "paused", admin_paused: true }, false]] as const) {
      const { unmount } = detail({ campaign });
      expect(!!screen.queryByRole("button", { name: "Programar campaña" })).toBe(on);
      unmount();
    }
    detail({ onSchedule: undefined });
    expect(screen.queryByRole("button", { name: "Programar campaña" })).toBeNull();
  });

  it("en un borrador también sale el calendario, y las 3 condiciones se aceptan ahí", async () => {
    const onSchedule = vi.fn(async () => true);
    detail({ campaign: { status: "draft" }, onSchedule });
    fireEvent.click(screen.getByRole("button", { name: "Programar campaña" }));
    expect(await screen.findByRole("button", { name: "Programar" })).toBeInTheDocument();
    expect(screen.getByText(/tengo un interés legítimo/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Programar" }));
    expect(onSchedule).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(/Márcalas/);
    fireEvent.click(screen.getByRole("checkbox", { name: /Acepto las 3 condiciones/ }));
    fireEvent.click(screen.getByRole("button", { name: "Programar" }));
    await waitFor(() => expect(onSchedule).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(JSON.parse(localStorage.getItem("fl:launch-terms:c1")!)).toEqual([true, true, true]);
  });

  it("si no se puede guardar, el calendario sigue abierto y las condiciones no se dan por aceptadas", async () => {
    const onSchedule = vi.fn(async () => false);
    detail({ campaign: { status: "draft" }, onSchedule });
    fireEvent.click(screen.getByRole("button", { name: "Programar campaña" }));
    fireEvent.click(await screen.findByRole("checkbox"));
    fireEvent.click(screen.getByRole("button", { name: "Programar" }));
    await waitFor(() => expect(onSchedule).toHaveBeenCalledTimes(1));
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(localStorage.getItem("fl:launch-terms:c1")).toBeNull();
  });

  it("elegir día y hora y guardarlo", async () => {
    const onSchedule = vi.fn(async () => true);
    detail({ onSchedule });
    fireEvent.click(screen.getByRole("button", { name: "Programar campaña" }));
    fireEvent.click(await screen.findByRole("button", { name: "Mes siguiente" }));
    fireEvent.click(screen.getByRole("button", { name: /^\S+ 15 de / }));
    fireEvent.click(screen.getByRole("button", { name: "10:30" }));
    expect(screen.getByText(/^Empieza el .* 15 de .* a las 10:30$/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Programar" }));
    await waitFor(() => expect(onSchedule).toHaveBeenCalledTimes(1));
    const t = (onSchedule.mock.calls as any)[0][0];
    expect(longWhen(t, myZone())).toMatch(/ 15 de .* a las 10:30$/);
    expect(t).toBeGreaterThan(Date.now());
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("ya programada: se ve la fecha y se puede quitar", async () => {
    const onCancelStart = vi.fn(async () => true);
    detail({ start: { campaign_id: "c1", run_at: new Date(Date.now() + 3 * 86_400_000).toISOString(), status: "scheduled", error: null }, onCancelStart });
    expect(screen.getByText(/^Empieza el/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Cambiar la fecha programada" }));
    fireEvent.click(await screen.findByRole("button", { name: "Quitar programación" }));
    await waitFor(() => expect(onCancelStart).toHaveBeenCalledTimes(1));
  });

  it("si a su hora no pudo empezar, lo dice y deja elegir otra fecha", () => {
    detail({ start: { campaign_id: "c1", run_at: "2026-12-28T08:00:00Z", status: "failed", error: "No tenía ningún lead." } });
    expect(screen.getByRole("alert")).toHaveTextContent(/no ha empezado: no tenía ningún lead/);
    expect(screen.getByRole("button", { name: "Elegir otra fecha" })).toBeInTheDocument();
  });

  it("la lista lo enseña junto al estado y no en las activas", () => {
    const start = { campaign_id: "c1", run_at: "2027-01-04T08:00:00Z", status: "scheduled" as const, error: null };
    const { container, rerender } = render(<StartLabel campaign={{ status: "paused", timezone: "Europe/Madrid" }} start={start} />);
    expect(container).toHaveTextContent(/Empieza el lun 4 ene/);
    rerender(<StartLabel campaign={{ status: "active" }} start={start} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("vigilante en la base de datos", () => {
  const sql = readFileSync("supabase/migrations/20261228150000_programar_campana.sql", "utf8");
  it("sólo arranca lo que toca, respeta la pausa del admin y no lo puede llamar un usuario", () => {
    expect(sql).toMatch(/s\.status = 'scheduled' and s\.run_at <= now\(\)/);
    expect(sql).toMatch(/when r\.admin_paused then/);
    expect(sql).toMatch(/revoke all on function public\.run_campaign_starts\(\) from public, anon, authenticated/);
    expect(sql).toMatch(/enable row level security/);
    expect(sql).not.toMatch(/\bdrop table\b/i);
  });
});
