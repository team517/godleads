import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { sendSmtpWithAttachments } from "../../supabase/functions/_shared/smtp";

/* El envío de verdad contra un servidor de correo de mentira: se lee lo que saldría por el cable. */
const servidor = (corta = false) => {
  const cable = { texto: "" }, cola: Uint8Array[] = [], enc = new TextEncoder(), di = (s: string) => cola.push(enc.encode(`${s}\r\n`));
  let datos = false; di("220 hola");
  const conn = {
    read: async (b: Uint8Array) => { const x = cola.shift(); if (!x) return null; b.set(x); return x.length; },
    write: async (b: Uint8Array) => {
      const n = Math.min(b.length, 50_000), t = new TextDecoder().decode(b.subarray(0, n)); // escribe a trozos, como un servidor real
      cable.texto += t;
      if (datos) { if (cable.texto.endsWith("\r\n.\r\n")) { datos = false; if (!corta) di("250 ok"); } }
      else if (t.startsWith("DATA")) { datos = true; di("354 dale"); } else di(t.startsWith("AUTH") ? "235 ok" : t.startsWith("QUIT") ? "221 ok" : "250 ok");
      return n;
    },
    close: () => undefined,
  };
  (globalThis as unknown as { Deno: unknown }).Deno = { connectTls: async () => conn, connect: async () => conn, resolveDns: async () => ["93.184.216.34"] };
  return cable;
};
let antes: unknown;
beforeEach(() => { antes = (globalThis as { Deno?: unknown }).Deno; });
afterEach(() => { (globalThis as { Deno?: unknown }).Deno = antes; });

const pdf = Buffer.from(`%PDF-1.7\n${"á1".repeat(90_000)}`).toString("base64");
const envia = () => sendSmtpWithAttachments({
  host: "smtp.ionos.es", port: 465, username: "u", password: "p", from: "xavi@demo.test", fromName: "Xavi", to: "laura@brumavel.test", subject: "Re: Propuesta", body: "<p>Hola Laura, ¿qué te parece?</p>",
  attachments: [{ filename: "Caso de éxito.pdf", mime: "application/pdf", base64: pdf }], inReplyTo: "abc@brumavel.test", references: "<uno@x.test> <abc@brumavel.test>", messageId: "<nuevo@demo.test>",
});

describe("seguir un hilo con un PDF", () => {
  it("lleva las cabeceras de la conversación y el PDF entero", async () => {
    const c = servidor(); expect(await envia()).toMatchObject({ ok: true });
    const m = c.texto.replace(/\r\n[ \t]/g, " ");
    expect(m).toMatch(/^In-Reply-To: <abc@brumavel\.test>\r?$/m);
    expect(m).toMatch(/^References: <uno@x\.test> <abc@brumavel\.test>\r?$/m);
    expect(m.match(/^Message-ID: /gim)).toHaveLength(1);
    expect(m).toContain("Message-ID: <nuevo@demo.test>");
    expect(m).toContain("application/pdf");
    expect(c.texto.replace(/\r\n/g, "")).toContain(pdf);
  });
  it("si se corta después de enviarlo, lo dice: no se repite solo", async () => { servidor(true); expect(await envia()).toMatchObject({ ok: false, uncertain: true }); });
});
