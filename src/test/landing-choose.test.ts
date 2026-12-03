import { describe, expect, it } from "vitest";
import { destinoChoose, planesEnTexto, textoDeTarjeta } from "@/lib/landing-links";

describe("planesEnTexto", () => {
  it("reconoce el plan y el periodo por el precio", () => {
    expect(planesEnTexto("Starter $26 /month")).toEqual([{ tier: "starter", periodo: "month" }]);
    expect(planesEnTexto("Growth $54 per month, billed yearly")).toEqual([{ tier: "growth", periodo: "year" }]);
    expect(planesEnTexto("Business $420")).toEqual([{ tier: "scale", periodo: "month" }]);
  });
  it("no confunde otras cifras ni cantidades como 180,000", () => {
    expect(planesEnTexto("180,000 emails · $15 per extra client · $1,700")).toEqual([]);
  });
});

describe("destinoChoose", () => {
  it("sin enlace de pago creado todavía → registro con el plan anotado", () => {
    expect(destinoChoose("Growth $65 /month Choose")).toEqual({ kind: "route", to: "/empezar?plan=growth&periodo=month" });
    expect(destinoChoose("Business $349 /month billed yearly Choose")).toEqual({ kind: "route", to: "/empezar?plan=scale&periodo=year" });
  });
  it("una zona con precios de varios planes no es una tarjeta", () => {
    expect(destinoChoose("Starter $26 Growth $65 Business $420")).toBeNull();
    expect(destinoChoose("Start free today")).toBeNull();
  });
});

describe("textoDeTarjeta (DOM como el de la landing)", () => {
  document.body.innerHTML = `
    <section id="pricing">
      <div class="card"><h3>Starter</h3><p>$22</p><p>billed yearly</p><a id="c1" href="#signup">Choose</a></div>
      <div class="card"><h3>Growth</h3><p>$54</p><p>billed yearly</p><a id="c2" href="#signup">Choose</a></div>
      <div class="card"><h3>Business</h3><p>$349</p><p>billed yearly</p><a id="c3" href="#signup">Choose</a></div>
    </section>
    <header><a id="hero" href="#signup">Start free</a></header>`;
  it("cada Choose lee SU tarjeta", () => {
    expect(destinoChoose(textoDeTarjeta(document.getElementById("c1")))).toEqual({ kind: "route", to: "/empezar?plan=starter&periodo=year" });
    expect(destinoChoose(textoDeTarjeta(document.getElementById("c3")))).toEqual({ kind: "route", to: "/empezar?plan=scale&periodo=year" });
  });
  it("el botón de registro de arriba sigue yendo al registro normal", () => {
    expect(destinoChoose(textoDeTarjeta(document.getElementById("hero")))).toBeNull();
  });
});
