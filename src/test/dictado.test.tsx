// El micrófono escucha hasta que lo paras (28-12-2026): el navegador corta con cada silencio y aquí se vuelve a encender.
import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
const aviso = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: { error: aviso } }));
import { useDictation } from "@/components/chatbot/useDictation";

class Voz {
  static todas: Voz[] = [];
  lang = ""; continuous = false; interimResults = false; parado = false; abortado = false;
  onresult: any; onend: any; onerror: any;
  lista: { isFinal: boolean; 0: { transcript: string } }[] = [];
  constructor() { Voz.todas.push(this); }
  start() {}
  stop() { this.parado = true; }
  abort() { this.abortado = true; }
  dice(texto: string, fin = true) {
    const u = this.lista[this.lista.length - 1];
    if (u && !u.isFinal) this.lista.pop();
    this.lista.push({ isFinal: fin, 0: { transcript: texto } });
    act(() => this.onresult?.({ resultIndex: this.lista.length - 1, results: this.lista }));
  }
  corta() { act(() => this.onend?.()); }
  falla(error: string) { act(() => this.onerror?.({ error })); }
}
const ultima = () => Voz.todas[Voz.todas.length - 1];
const pasa = (ms: number) => act(() => { vi.advanceTimersByTime(ms); });

beforeEach(() => { vi.useFakeTimers(); Voz.todas = []; aviso.mockClear(); (window as any).webkitSpeechRecognition = Voz; });
afterEach(() => { vi.useRealTimers(); delete (window as any).webkitSpeechRecognition; });
const monta = () => { const dicho: string[] = []; return { dicho, ...renderHook(() => useDictation((t) => dicho.push(t))) }; };

describe("el dictado sigue hasta que lo paras", () => {
  it("aguanta los silencios: cada vez que el navegador corta, vuelve a escuchar", () => {
    const { result, dicho } = monta();
    act(() => result.current.toggle());
    expect(ultima()).toMatchObject({ continuous: true, lang: "es-ES" });
    for (let i = 0; i < 20; i++) { pasa(8000); ultima().dice(`frase ${i}`); ultima().corta(); expect(result.current.listening).toBe(true); pasa(100); }
    expect(Voz.todas).toHaveLength(21);
    expect(dicho).toHaveLength(20);
    act(() => result.current.toggle());
    expect(result.current.listening).toBe(false);
    ultima().corta(); pasa(60_000);
    expect(Voz.todas).toHaveLength(21); // parado es parado
    expect(aviso).not.toHaveBeenCalled();
  });
  it("aguanta mucho rato en silencio sin decir nada", () => {
    const { result } = monta();
    act(() => result.current.toggle());
    for (let i = 0; i < 30; i++) { pasa(7000); ultima().falla("no-speech"); ultima().corta(); pasa(100); }
    expect(result.current.listening).toBe(true);
    expect(aviso).not.toHaveBeenCalled();
  });
  it("no repite frases y enseña lo que va oyendo", () => {
    const { result, dicho } = monta();
    act(() => result.current.toggle());
    ultima().dice("descarga", false); expect(result.current.oyendo).toBe("descarga");
    ultima().dice("descarga leads"); expect(result.current.oyendo).toBe("");
    ultima().dice("y crea una", false); ultima().dice("y crea una campaña");
    act(() => ultima().onresult({ resultIndex: 0, results: ultima().lista })); // hay navegadores que reenvían todo
    expect(dicho).toEqual(["descarga leads", "y crea una campaña"]);
  });
  it("al parar no se pierde lo último, ni si el navegador corta a media frase", () => {
    const { result, dicho } = monta();
    act(() => result.current.toggle());
    pasa(3000); ultima().dice("mil leads", false); ultima().corta(); pasa(100);
    ultima().dice("de Madrid", false);
    act(() => result.current.stop());
    expect(ultima().parado).toBe(true);
    ultima().dice("de Madrid"); ultima().corta();
    expect(dicho).toEqual(["mil leads", "de Madrid"]);
  });
  it("al enviar o salir se apaga sin escribir nada más", () => {
    const { result, dicho, unmount } = monta();
    act(() => result.current.toggle());
    const v = ultima(); v.dice("hola", false);
    act(() => result.current.cancel());
    v.dice("hola"); v.corta(); pasa(5000);
    expect(dicho).toEqual([]); expect(v.abortado).toBe(true); expect(Voz.todas).toHaveLength(1);
    act(() => result.current.toggle()); unmount(); expect(ultima().abortado).toBe(true); pasa(5000); expect(Voz.todas).toHaveLength(2);
  });
  it("sin permiso o sin micrófono se para y lo dice; si se corta sin parar de arrancar, también", () => {
    const { result } = monta();
    act(() => result.current.toggle());
    ultima().falla("not-allowed"); ultima().corta(); pasa(5000);
    expect(result.current.listening).toBe(false);
    expect(aviso.mock.calls[0][0]).toMatch(/permiso/);
    act(() => result.current.toggle());
    for (let i = 0; i < 10 && result.current.listening; i++) { ultima().falla("network"); ultima().corta(); act(() => { vi.advanceTimersToNextTimer(); }); }
    expect(result.current.listening).toBe(false);
    expect(aviso.mock.calls[1][0]).toMatch(/conexión/);
    expect(Voz.todas.length).toBeLessThan(10);
  });
  it("en Android va frase a frase (con «continuous» las repite)", () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (Linux; Android 14) Chrome/120");
    const { result } = monta();
    act(() => result.current.toggle());
    expect(ultima().continuous).toBe(false);
    vi.restoreAllMocks();
  });
});
