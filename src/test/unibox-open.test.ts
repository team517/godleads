// Unibox · abrir una respuesta de la pestaña Campañas carga su conversación (03-12-2026).
// La ficha abierta y la carga del hilo buscaban el mensaje en listas distintas: una respuesta de
// campaña que no estaba en la ventana de 500 mensajes se abría vacía (sin el hilo ni el HTML).
import { describe, expect, it } from "vitest";
import { findOpenMessage } from "@/lib/unibox-open";

const row = (id: string, extra: Record<string, unknown> = {}) => ({ id, account_id: "acc-1", from_email: "lead@ejemplo.test", ...extra });

describe("findOpenMessage", () => {
  it("encuentra una respuesta que sólo está en las filas de la campaña elegida", () => {
    const ventana = [row("m-1"), row("m-2")];
    const campaignItems = [row("m-2")];
    const campaignFeed = [row("m-vieja", { body_text: "Hola" })];
    const hit = findOpenMessage("m-vieja", [ventana, null, [], [], campaignItems, campaignFeed]);
    expect(hit?.id).toBe("m-vieja");
    expect(hit?.account_id).toBe("acc-1");
  });

  it("encuentra una respuesta que sólo está en la pestaña Campañas (mobile_inbox_feed)", () => {
    expect(findOpenMessage("m-9", [[row("m-1")], null, [], [], [row("m-9")], undefined])?.id).toBe("m-9");
  });

  it("la primera lista manda (la ventana viva gana a una copia anterior)", () => {
    const viva = row("m-1", { is_read: true });
    const vieja = row("m-1", { is_read: false });
    expect(findOpenMessage("m-1", [[viva], [vieja]])).toBe(viva);
  });

  it("sin id o sin coincidencia devuelve null", () => {
    expect(findOpenMessage(null, [[row("m-1")]])).toBeNull();
    expect(findOpenMessage("", [[row("m-1")]])).toBeNull();
    expect(findOpenMessage("nada", [[row("m-1")], null, undefined])).toBeNull();
  });
});
