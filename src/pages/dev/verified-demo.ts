// Funny Verified con datos inventados: /_diseno/app/verificar. Sólo en desarrollo.
import { junta, tablaDeTexto, type Resultado, type Verificacion } from "@/lib/funny-verified";
import type { ApiVerified } from "@/lib/funny-verified-api";

const hace = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const v = (id: string, name: string, n: number, ok: number, d: number, x: number, min: number, m: Partial<Verificacion> = {}): Verificacion => ({ id, name, source: "file", list_id: null, email_column: "email", total_rows: n + 20, unique_emails: n, status: "done", percent: 100, seconds_left: 0,
  ok, catch_all: d, unknown: 0, invalid: x, disposable: 0, notify: true, coins_charged: n, coins_refunded: 0, error: null, created_at: hace(min + 5), finished_at: hace(min), ...m });
let todas = [v("a", "consultoras-madrid.csv", 4650, 2422, 259, 202, 0, { status: "running", percent: 62, seconds_left: 110, finished_at: null }), v("b", "clinicas-dentales-espana.csv", 8240, 7086, 701, 453, 200),
  v("c", "saas-barcelona.xlsx", 2150, 1892, 172, 86, 1500), v("d", "despachos-abogados.txt", 1480, 700, 733, 47, 9000, { status: "stopped", coins_refunded: 640 }), v("e", "prueba.csv", 90, 0, 0, 0, 12_000, { status: "error", coins_refunded: 90 })];
const N = ["Marta Ruiz", "Javier Gil", "Clara Font", "David Sanz", "Sara Prieto", "Lucía Romero", "Luis Prado", "Nil Serra", "Rosa Lema", "Pedro Vidal"], E = ["clinicasol.es", "tallio.com", "quadrant.es", "bitlane.io", "lumbra.io", "nexora.es", "norteobra.com", "veranda.cat"];
const T: Resultado[] = ["ok", "ok", "ok", "ok", "ok", "ok", "ok", "catch_all", "unknown", "invalid", "disposable"];
const sin = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const guardadas = new Map<string, string>(), espera = (ms = 250) => new Promise((r) => setTimeout(r, ms));

export const apiDemo: ApiVerified = {
  saldo: async () => ({ free: new URLSearchParams(location.search).has("gratis"), coins: 12_000, ready: !new URLSearchParams(location.search).has("sinclave") }),
  todas: async () => { await espera(); return todas; },
  async empieza(x) {
    await espera(900);
    guardadas.set(x.id, [x.tabla.cab, ...x.lista.filas].map((f) => f.join("\t")).join("\n"));
    const n = v(x.id, x.nombre, x.lista.correos.length, 0, 0, 0, 0, { status: "running", percent: 0, seconds_left: 30, email_column: x.columna, finished_at: null });
    todas = [n, ...todas]; return n;
  },
  async mira(id) {
    await espera(150); const f = todas.find((x) => x.id === id)!, p = Math.min(100, f.percent + 13), n = f.unique_emails, k = p / 100;
    const r = { ...f, percent: p, seconds_left: Math.round((100 - p) * 1.6), ok: Math.round(n * 0.84 * k), catch_all: Math.round(n * 0.09 * k), invalid: Math.round(n * 0.07 * k), ...(p >= 100 ? { status: "done" as const, finished_at: hace(0) } : {}) };
    todas = todas.map((x) => (x.id === id ? r : x)); return r;
  },
  async para(id) { await espera(700); const r = { ...todas.find((x) => x.id === id)!, status: "stopped" as const, coins_refunded: 1200, finished_at: hace(0) }; todas = todas.map((x) => (x.id === id ? r : x)); return r; },
  async borra(id) { todas = todas.filter((x) => x.id !== id); },
  async resultado(f) {
    await espera(400);
    const tabla = tablaDeTexto(guardadas.get(f.id) ?? ["nombre\tempresa\temail\tciudad", ...Array.from({ length: 220 }, (_, i) => `${N[i % 10]}\t${E[i % 8].split(".")[0]}\t${sin(N[i % 10]).replace(" ", ".")}${i > 9 ? i : ""}@${E[i % 8]}\tMadrid`)].join("\n"));
    return { tabla, res: new Map(junta(tabla, f.email_column, new Map()).map((s, i) => [s.correo, T[i % T.length]])) };
  },
  misListas: async () => { await espera(); return [{ id: "l1", name: "SaaS España", n: 1240 }, { id: "l2", name: "Clínicas de Valencia", n: 860 }, { id: "l3", name: "Vacía", n: 0 }]; },
  leeLista: async () => tablaDeTexto("email\tfirst_name\tcompany_name\nmarta@clinicasol.es\tMarta\tClínica Sol\njavier@tallio.com\tJavier\tTallio\nMARTA@clinicasol.es\tMarta\tClínica Sol\nclara@quadrant.es\tClara\tQuadrant"),
  misCampanas: async () => { await espera(); return [{ id: "k1", name: "Consultoras Madrid", status: "draft" }, { id: "k2", name: "SaaS Barcelona", status: "active" }]; },
  async aCampana(_d, _t, _c, s, paso) { paso(s.length / 2); await espera(700); return { id: "k1", entraron: s.length, fallaron: 0 }; },
  async aLista(_n, _t, _c, s, paso) { paso(s.length / 2); await espera(700); return { id: "l9", entraron: s.length, fallaron: 0 }; },
};
