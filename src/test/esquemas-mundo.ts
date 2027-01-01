// Una base de datos de mentira y un correo que no sale: para probar el motor de los esquemas sin tocar nada real.
import type { Correo, Entorno } from "../../supabase/functions/_shared/esquemas-motor";
import { aUtc } from "../../supabase/functions/_shared/esquemas";
/* eslint-disable @typescript-eslint/no-explicit-any */
export const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
export const OWNER = { id: uuid(1), email: "support@onepulso.online" };
export const NOW = aUtc("2026-12-31", "11:00");
type Fila = Record<string, any>;

export function mundo() {
  let reloj = NOW, n = 1000;
  const nov: Fila[] = [];
  const t: Record<string, Fila[]> = {
    esquemas: [], esquemas_ajustes: [], esquema_personas: [], esquema_envios: [], sent_emails: [], blocklist: [], blocklist_excepciones: [], booking_links: [], profiles: [{ user_id: OWNER.id, full_name: "Xavi" }], crm_contacts: [],
    inbox_messages: [{ id: uuid(60), message_id: "m1@brumavel.es", user_id: OWNER.id, from_email: "ana@brumavel.es" }],
    email_accounts: [{ id: uuid(50), user_id: OWNER.id, email: "xavi@funny-demo.es", first_name: "Xavi", last_name: "R", smtp_host: "smtp.x.es", smtp_port: 587, status: "connected" }],
  };
  const DEF: Record<string, () => Fila> = {
    esquemas: () => ({ archivado_at: null, flujo: null }), esquema_envios: () => ({ intentos: 0, forzado: false, enviado_at: null, message_id: null, propio: false, caja: null }), esquema_personas: () => ({ historial: [], caja: null, acaba_at: null }),
  };
  const w: any = { t, enviados: [] as Correo[], avisos: [] as string[], respuesta: { ok: true }, roto: false, ia: (): string | null => null,
    iso: (mas = 0) => new Date(reloj + mas).toISOString(), ve: (d: string, h: string) => { reloj = aUtc(d, h); },
    hilos: ["ana@brumavel.es"] as string[],
    /** Varias conversaciones con alguien (si no, la de «Propuesta» de `hilos`). */
    conversas: {} as Record<string, { suyos: Fila[]; nuestros: Fila[] }>,
    novedad: (que: string, mensaje_id: string | null, cuando: string, email = "ana@brumavel.es") => { nov.push({ que, mensaje_id, cuando, email }); } };

  const q = (tabla: string) => {
    let op = "select", datos: any = null, uno = false, lim = 1e9; const f: ((r: Fila) => boolean)[] = [], ord: [string, boolean][] = [];
    const v = (r: Fila, c: string) => c.split(".").reduce((x: any, k) => x?.[k], r);
    const b: any = {
      select: () => b, insert: (d: any) => { op = "insert"; datos = [d].flat(); return b; }, update: (d: any) => { op = "update"; datos = d; return b; },
      eq: (c: string, x: any) => { f.push((r) => v(r, c) === x); return b; }, in: (c: string, x: any[]) => { f.push((r) => x.includes(v(r, c))); return b; }, is: (c: string, x: any) => { f.push((r) => (v(r, c) ?? null) === x); return b; },
      lt: (c: string, x: any) => { f.push((r) => v(r, c) < x); return b; }, lte: (c: string, x: any) => { f.push((r) => v(r, c) <= x); return b; },
      not: () => b, gte: () => b, overlaps: () => b, ilike: () => b,
      // «email.ilike.%ana%,name.ilike.%ana%»: basta con que una de las columnas lo tenga.
      or: (x: string) => { const c = x.split(",").map((y) => y.split(".ilike.")); f.push((r) => c.some(([k, y]) => String(r[k] || "").toLowerCase().includes(y.replace(/%/g, "").toLowerCase()))); return b; },
      order: (c: string, o?: any) => { ord.push([c, o?.ascending !== false]); return b; }, limit: (x: number) => { lim = x; return b; }, range: () => b, maybeSingle: () => { uno = true; return b; },
      then: (si: any, no: any) => Promise.resolve().then(() => {
        if (op === "insert") {
          if (tabla === "esquema_personas" && datos.some((d: Fila) => t[tabla].some((r) => r.email === d.email && r.owner_id === d.owner_id))) return { data: null, error: { message: "duplicate key" } };
          const x = datos.map((d: Fila) => ({ id: uuid(++n), updated_at: w.iso(), created_at: w.iso(), ...DEF[tabla]?.(), ...structuredClone(d) })); t[tabla].push(...x); return { data: structuredClone(x), error: null };
        }
        let r = t[tabla].map((x) => (tabla === "esquema_envios" ? Object.assign(Object.create({ persona: t.esquema_personas.find((p) => p.id === x.persona_id) }), x) : x));
        const pasa = (x: Fila) => f.every((g) => g(x)), reales = t[tabla].filter((_, i) => pasa(r[i]));
        if (op === "update") { reales.forEach((x) => Object.assign(x, structuredClone(datos))); return { data: structuredClone(reales), error: null }; }
        r = reales.map((x) => ({ ...structuredClone(x), ...(tabla === "esquema_envios" ? { persona: structuredClone(t.esquema_personas.find((p) => p.id === x.persona_id)) } : {}), ...(tabla === "esquema_personas" ? { envios: structuredClone(t.esquema_envios.filter((s) => s.persona_id === x.id)) } : {}) }));
        r.sort((a, c) => { for (const [k, asc] of ord) { if (a[k] === c[k]) continue; return (a[k] < c[k] ? -1 : 1) * (asc ? 1 : -1); } return 0; });
        r = r.slice(0, lim);
        return { data: uno ? r[0] ?? null : r, error: null };
      }).then(si, no),
    };
    return b;
  };
  const rpc = async (f: string, a: Fila) => {
    if (f === "esquemas_hilos") return { data: w.conversas[a.p_email] || { suyos: w.hilos.includes(a.p_email) ? [{ id: uuid(60), account_id: uuid(50), message_id: "m1@brumavel.es", ref_chain: "", subject: "Propuesta", from_name: "", received_at: w.iso(-864e5) }] : [], nuestros: [] }, error: null };
    if (f === "esquemas_hilo") return { data: w.hilos.includes(a.p_email) ? { suyo: { account_id: uuid(50), message_id: "m1@brumavel.es", ref_chain: "", subject: "Propuesta", body_text: "Hola", cuando: w.iso(-864e5) }, nuestro: null } : {}, error: null };
    if (w.roto) return { data: null, error: { message: "sin conexión" } };
    return { data: t.esquema_personas.filter((p) => ["activo", "esperando", "pausado"].includes(p.estado)).flatMap((p) => nov.filter((x) => x.email === p.email && x.cuando > p.visto_at).map((x) => ({ ...x, persona_id: p.id }))), error: null };
  };
  w.e = { db: { from: q, rpc }, ahora: () => reloj, envia: async (c: Correo) => { w.enviados.push(c); return w.respuesta; }, baja: async () => "JVBERi0=", ia: async (_o: string, sis: string, usu: string) => w.ia(sis, usu), avisa: async (_o: string, a: string) => { w.avisos.push(a); } } as Entorno;
  return w as { t: typeof t; e: Entorno; enviados: any[]; avisos: string[]; respuesta: any; roto: boolean; ia: (sistema: string, texto: string) => string | null; iso: (m?: number) => string; ve: (d: string, h: string) => void; hilos: string[]; conversas: Record<string, { suyos: Fila[]; nuestros: Fila[] }>; novedad: (q: string, m: string | null, c: string, email?: string) => void };
}
