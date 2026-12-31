// Los esquemas con gente inventada y el motor de verdad detrás, para verlos y probarlos sin que salga ni un correo.
import { ACCIONES, repasa } from "../../supabase/functions/_shared/esquemas-motor";
import type { ApiEsquemas, Pdf } from "@/lib/esquemas-api";
import type { Esquema } from "../../supabase/functions/_shared/esquemas";
import { mundo, OWNER, uuid } from "./esquemas-mundo";
/* eslint-disable @typescript-eslint/no-explicit-any */
const GENTE: Record<string, [string, string]> = {
  "laura@brumavel.test": ["Laura Ferrer", "Brumavel"], "marc@nortia.test": ["Marc Vidal", "Nortia"], "ines@calandria.test": ["Inés Robles", "Calandria"], "hugo@tresolmos.test": ["Hugo Peña", "Tres Olmos"],
  "nuria@albacor.test": ["Núria Soler", "Albacor"], "pablo@ritmia.test": ["Pablo Navarro", "Ritmia"], "clara@ovelia.test": ["Clara Pons", "Ovelia"], "david@bitlana.test": ["David Sanz", "Bitlana"],
};
export const pdf = (nombre: string): Pdf => ({ ruta: `${OWNER.id}/demo-${Math.random().toString(36).slice(2, 12)}00.pdf`, nombre, bytes: 240_000 });

export async function demo({ vacio = false, enlace = "https://www.funnyleads.com/reunion", hasta = ["2026-12-31", "11:00"] as [string, string] } = {}) {
  const w = mundo(), llamadas: [string, any][] = [];
  const pide = async (action: string, b: any = {}) => { llamadas.push([action, b]); const r = await ACCIONES[action](w.e, OWNER, structuredClone(b)); if (r.status !== 200) throw new Error(r.body.error); return structuredClone(r.body); };
  const api: ApiEsquemas = { pide: pide as ApiEsquemas["pide"], subePdf: async (f) => pdf(f.name), abrePdf: async () => "about:blank" };
  Object.entries(GENTE).forEach(([email, [name, company]], i) => w.t.crm_contacts.push({ id: uuid(300 + i), user_id: OWNER.id, email, name, company, last_activity_at: w.iso(-i * 36e5) }));
  w.t.inbox_messages = [];
  w.hilos.push(...Object.keys(GENTE).slice(0, 7));
  w.ve("2026-12-16", "09:30");
  const { esquemas: es } = await pide("carga") as { esquemas: Esquema[] };
  w.t.esquemas_ajustes[0].mi_nombre = "Xavi"; w.t.esquemas_ajustes[0].enlace = "https://www.funnyleads.com/reunion";
  if (!vacio) {
    w.t.esquemas.forEach((x) => x.pasos.forEach((p: any) => p.adjuntos.forEach((a: any) => { if (a.quien === "todos") Object.assign(a, pdf("Caso de éxito.pdf")); })));
    const entra = (email: string, i: number, d: object = {}, x: object = {}) => pide("empieza", { esquema_id: es[i].id, personas: [{ email, nombre: GENTE[email][0], empresa: GENTE[email][1], datos: d, pdfs: Object.fromEntries(es[i].pasos.map((p) => [p.id, pdf("Contrato.pdf")])) }], ...x });
    const corre = async (d: string) => { for (const h of ["10:00", "10:02", "10:04", "10:06", "10:08"]) { w.ve(d, h); await repasa(w.e); } };
    const dice = (email: string, texto: string, l: object | null) => { const id = uuid(700 + w.t.inbox_messages.length); w.t.inbox_messages.push({ id, user_id: OWNER.id, account_id: uuid(50), from_email: email, subject: "Re: Propuesta", body_text: texto, message_id: `${id}@x.test`, ref_chain: "", in_reply_to: "", received_at: w.iso(), created_at: w.iso(), auto_signal: null }); w.novedad("mensaje", id, w.iso(), email); w.ia = () => (l ? JSON.stringify({ seguro: true, ...l }) : null); };
    await entra("laura@brumavel.test", 1); await entra("nuria@albacor.test", 2);
    await corre("2026-12-18"); await corre("2026-12-21");
    await entra("marc@nortia.test", 0, { "Quién decide": "tu socio" }); await entra("hugo@tresolmos.test", 1);
    await corre("2026-12-23"); await corre("2026-12-24"); await corre("2026-12-28");
    await entra("ines@calandria.test", 3, {}, { inicio: "2027-02-01" }); await entra("clara@ovelia.test", 1);
    await corre("2026-12-29"); await corre("2026-12-30");
    w.ve("2026-12-30", "16:20"); dice("laura@brumavel.test", "Hola Xavi, la hemos visto y nos encaja bastante.\nTengo que hablarlo con Marta, que lleva las cuentas, y te digo algo.", { punto: "E1", cita: "Tengo que hablarlo con Marta", quien: "Marta" });
    await repasa(w.e);
  }
  w.t.esquemas_ajustes[0].enlace = enlace;
  w.ve(...hasta);
  w.ia = () => "Hola {Nombre},\n\n¿Pudiste comentarlo con {Quién decide}?\n\nUn saludo,\n{Mi nombre}";
  llamadas.length = 0;
  return { w, api, llamadas };
}
