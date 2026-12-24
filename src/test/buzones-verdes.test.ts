import { describe, expect, it, vi } from "vitest";
import { aRepasar, caePorImap, NUNCA_DESCONECTAR, REPASO_POR_PASADA } from "../../supabase/functions/_shared/reconnect";
import { cabeEnProceso, esperaSegunda, HUECOS_PRIMERA, HUECOS_SEGUNDA, ordenDeLectura, repartoSegunda, repartoVentana, vivosDePasada } from "../../supabase/functions/_shared/inbox-window";
import { reloadDelay } from "../lib/unibox-text";
import { dominioVivo } from "../../supabase/functions/_shared/mail-probe";

const T = Date.parse("2026-12-24T12:00:00Z");
const hace = (h: number) => new Date(T - h * 3600_000).toISOString();
const noExiste = () => Promise.reject(Object.assign(new Error("no records"), { name: "NotFound" }));

describe("un buzón que no se puede leer deja de salir en verde", () => {
  it("al cuarto rechazo seguido, no antes", () => {
    expect([1, 2, 3, 4, 146].map((n) => caePorImap({ status: "connected", user_id: "u" }, n))).toEqual([false, false, false, true, true]);
  });
  it("no toca los que ya están desconectados ni los del cliente que nunca se desconecta", () => {
    expect(caePorImap({ status: "auth_failed", user_id: "u" }, 9)).toBe(false);
    expect(caePorImap({ status: "connected", user_id: [...NUNCA_DESCONECTAR][0] }, 9)).toBe(false);
  });
});

describe("repaso de las conectadas", () => {
  it("primero las que nunca han enviado; salta las que enviaron o se comprobaron hoy y las que esperan", () => {
    const c = [
      { id: "envio-hoy", last_send_at: hace(2) }, { id: "comprobada", last_send_at: null, last_health_check: hace(3) },
      { id: "vieja", last_send_at: hace(300) }, { id: "nunca", last_send_at: null, last_health_check: hace(900) },
      { id: "espera", last_send_at: null }, { id: "ayer", last_send_at: hace(30) },
    ];
    expect(aRepasar(c, [{ account_id: "espera", intentos: 1, next_at: hace(-1) }], T)).toEqual(["nunca", "vieja", "ayer"]);
  });
  it("no pasa del tope por pasada", () => {
    expect(aRepasar(Array.from({ length: 500 }, (_, i) => ({ id: `${i}` })), [], T)).toHaveLength(REPASO_POR_PASADA);
  });
});

describe("dominio del buzón", () => {
  it("caído sólo si el DNS dice dos veces que no hay ni MX ni A", async () => {
    const r = vi.fn(noExiste);
    expect(await dominioVivo("a@x.store", r, 0)).toBe(false);
    expect(r).toHaveBeenCalledTimes(6);
  });
  it("ante la duda, vivo", async () => {
    expect(await dominioVivo("a@x.es", () => Promise.reject(new Error("timeout")), 0)).toBe(true);
    expect(await dominioVivo("a@x.es", (_d, t) => (t === "A" ? Promise.resolve(["1.2.3.4"]) : noExiste()), 0)).toBe(true);
    let n = 0; // la primera vuelta falla y la segunda contesta bien
    expect(await dominioVivo("a@x.es", () => (n++ < 3 ? noExiste() : Promise.resolve([{ exchange: "mx.x.es." }])), 0)).toBe(true);
  });
});

describe("reparto de la ventana de lectura", () => {
  it("activos una vez por minuto y el resto para los parados, sin leer más buzones por pasada", () => {
    expect(repartoVentana(588, 220)).toEqual({ activos: 147, parados: 73 });
    expect(repartoVentana(2000, 220)).toEqual({ activos: 200, parados: 20 }); // con mucho envío, como antes
    expect(repartoVentana(0, 220)).toEqual({ activos: 1, parados: 219 });
  });
  it("las cuatro pasadas de un minuto cubren a todos los activos", () => {
    for (const activos of [1, 37, 588, 799]) {
      const { activos: b } = repartoVentana(activos, 220);
      const v = Math.max(1, Math.ceil(activos / b));
      const vistas = new Set([0, 0.25, 0.5, 0.75].map((r) => Math.floor(v * r) % v));
      expect(vistas.size).toBe(v);
    }
  });
});

describe("dos tandas por minuto", () => {
  it("la primera lee a todos los activos; la segunda es para conversaciones vivas y parados", () => {
    expect(repartoVentana(610, HUECOS_PRIMERA)).toEqual({ activos: 153, parados: 27 });
    expect(repartoSegunda(610, 29)).toEqual({ activos: 0, parados: HUECOS_SEGUNDA - 29 });
  });
  it("con muchísimos activos la segunda también los lee, sin dejar a cero a los parados", () => {
    expect(repartoSegunda(640, 0).activos).toBe(0);
    expect(repartoSegunda(1900, 40)).toEqual({ activos: 90, parados: 20 });
  });
  it("las cuatro pasadas se reparten los vivos sin repetir ni olvidar ninguno", () => {
    const ids = Array.from({ length: 115 }, (_, i) => `b${i}`);
    const partes = [0, 0.25, 0.5, 0.75].map((r) => vivosDePasada([...ids, ...ids, null], r));
    expect(partes.flat().sort()).toEqual([...ids].sort());
    expect(vivosDePasada(ids, NaN)).toEqual(partes[0]);
  });
  it("ninguna tanda entera llega al límite de CPU de un proceso, y si se acumulan paran antes los parados", () => {
    expect(4 * HUECOS_PRIMERA).toBeLessThan(820);
    expect(4 * HUECOS_SEGUNDA).toBeLessThan(680);
    expect([cabeEnProceso(679, true), cabeEnProceso(680, true), cabeEnProceso(680, false), cabeEnProceso(820, false)]).toEqual([true, false, true, false]);
  });
  it("arranca en el segundo 30, o ya si ha pasado", () => {
    expect(esperaSegunda(60_000 * 7 + 1_000)).toBe(29_000);
    expect(esperaSegunda(60_000 * 7 + 44_000)).toBe(0);
  });
  it("baraja dentro de cada grupo y mantiene el orden entre grupos", () => {
    const o = ordenDeLectura([[1, 2, 3], [], [10, 11, 12]], () => 0);
    expect(o.slice(0, 3).sort()).toEqual([1, 2, 3]);
    expect(o.slice(3).sort()).toEqual([10, 11, 12]);
  });
  it("el Unibox enseña lo nuevo en 1 s y no recarga más de una vez cada 8 s", () => {
    expect(reloadDelay(0, 1_000_000)).toBe(1000);
    expect(reloadDelay(1_000_000, 1_002_000)).toBe(6000);
    expect(reloadDelay(1_000_000, 1_020_000)).toBe(1000);
  });
});
