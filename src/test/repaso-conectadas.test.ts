import { beforeEach, describe, expect, it, vi } from "vitest";

const probe = vi.hoisted(() => ({ smtp: {} as Record<string, string>, muertos: new Set<string>() }));
vi.mock("../../supabase/functions/_shared/mail-probe.ts", () => ({
  DOMINIO_CAIDO: "dominio caído",
  dominioVivo: async (e: string) => !probe.muertos.has(e.split("@")[1]),
  probarSmtp: async (_h: string, _p: number, u: string) => (probe.smtp[u] ? { ok: false, error: probe.smtp[u] } : { ok: true }),
  probarImap: async () => ({ ok: true }),
}));
import { repasarConectadas } from "../../supabase/functions/health-monitor/repasar";

type Fila = Record<string, any>;
/** Base de datos de mentira: lo justo de supabase-js para este repaso. */
function base(cuentas: Fila[], pausa: string | null = null) {
  const seguimiento: Fila[] = [];
  const from = (tabla: string) => {
    const filas = tabla === "email_accounts" ? cuentas : tabla === "account_reconnect" ? seguimiento : pausa ? [{ key: "ionos_auth_pause", until: pausa }] : [];
    const f: ((r: Fila) => boolean)[] = []; let cambio: Fila | null = null; let rango: [number, number] | null = null;
    const q: any = {
      select: () => q, order: () => q, not: () => q,
      eq: (c: string, v: any) => (f.push((r) => r[c] === v), q), in: (c: string, v: any[]) => (f.push((r) => v.includes(r[c])), q),
      range: (a: number, b: number) => (rango = [a, b], q), update: (p: Fila) => (cambio = p, q),
      upsert: async (r: Fila) => { seguimiento.push(r); return { error: null }; },
      maybeSingle: async () => ({ data: filas.find((r) => f.every((x) => x(r))) ?? null }),
      then: (ok: any) => {
        let r = filas.filter((x) => f.every((y) => y(x)));
        if (cambio) r.forEach((x) => Object.assign(x, cambio)); else if (rango) r = r.slice(rango[0], rango[1] + 1);
        return Promise.resolve({ data: r, error: null }).then(ok);
      },
    };
    return q;
  };
  return { admin: { from }, seguimiento };
}
const cuenta = (n: string, extra: Fila = {}): Fila => ({ id: n, user_id: "u1", email: `${n}@${n}.es`, status: "connected", smtp_host: "smtp.ionos.es", smtp_username: n, last_send_at: null, last_health_check: null, ...extra });

describe("repaso de las conectadas, de punta a punta", () => {
  beforeEach(() => { probe.smtp = {}; probe.muertos.clear(); vi.spyOn(console, "log").mockImplementation(() => {}); });

  it("la buena se sella; la rechazada pasa a error con su motivo; la que no contesta se queda igual", async () => {
    probe.smtp = { mala: "SMTP auth failed: 535 Authentication credentials invalid", lenta: "SMTP error: read timeout" };
    const c = [cuenta("buena"), cuenta("mala"), cuenta("lenta")]; const b = base(c);
    expect(await repasarConectadas(b.admin)).toMatchObject({ probadas: 3, bien: 1, caidas: 1, bloqueo: false });
    expect(c.map((x) => x.status)).toEqual(["connected", "error", "connected"]);
    expect(c[0].last_health_check).toBeTruthy();
    expect(c[1].last_error).toContain("535");
    expect(b.seguimiento.map((s) => s.account_id).sort()).toEqual(["lenta", "mala"]);
  });

  it("si IONOS rechaza a varios clientes a la vez no se marca ninguno y se deja de insistir", async () => {
    const c = Array.from({ length: 20 }, (_, i) => cuenta(`b${i}`, { user_id: `u${i % 3}` }));
    c.forEach((x) => { probe.smtp[x.id] = "SMTP auth failed: 535"; });
    const r = await repasarConectadas(base(c).admin);
    expect(r.bloqueo).toBe(true);
    expect(r.probadas).toBeLessThan(10);
    expect(c.every((x) => x.status === "connected")).toBe(true);
  });

  it("con la pausa de IONOS activa no se prueba ningún buzón suyo", async () => {
    const c = [cuenta("a"), cuenta("g", { smtp_host: "smtp.gmail.com" })];
    expect((await repasarConectadas(base(c, new Date(Date.now() + 60_000).toISOString()).admin)).probadas).toBe(1);
  });

  it("dominio que ya no existe → error; si falla el DNS entero, no", async () => {
    probe.muertos.add("x.es");
    const c = [cuenta("x")];
    await repasarConectadas(base(c).admin);
    expect(c[0].status).toBe("error");
    probe.muertos.add("gmail.com");
    const d = [cuenta("x")];
    await repasarConectadas(base(d).admin);
    expect(d[0].status).toBe("connected");
  });
});
