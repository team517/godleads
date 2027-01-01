// Lo que las pantallas de los esquemas piden al servidor. Aparte, para poder verlas con datos de ejemplo sin tocar nada real.
import { supabase } from "@/integrations/supabase/client";
import { CUBO_PDF, MAX_PDF, nombrePdf, type Datos, type Esquema, type Lectura, type Paso } from "../../supabase/functions/_shared/esquemas";

export * from "../../supabase/functions/_shared/esquemas";

export interface Pdf { ruta: string; nombre: string; bytes: number }
export interface Envio extends Omit<Paso, "id"> { id: string; persona_id: string; vuelta: number; orden: number; cuando: string; estado: "pendiente" | "enviando" | "enviado" | "hecho" | "saltado" | "cancelado" | "error"; nota: string | null; enviado_at: string | null; caja: string | null; propio: boolean }
export interface Antes { esquema_id: string | null; nombre: string; color: string; desde: string; hasta: string; motivo: string | null; dijo: string; enviados: number }
export interface Persona {
  id: string; account_id: string | null; email: string; nombre: string; empresa: string; datos: Datos; esquema_id: string | null; esquema_nombre: string; esquema_color: string;
  estado: "activo" | "esperando" | "pausado" | "cliente" | "fuera"; motivo: "respuesta" | "reunion" | "llamada" | "fin" | "error" | "yo" | null; aviso: string | null;
  respuesta: string | null; respuesta_at: string | null; respuesta_id: string | null; leida: boolean; lectura: Lectura | null; asunto: string; historial: Antes[]; desde: string; updated_at: string; caja: string | null; /** Sin mensajes por delante: cuándo se da por hecho que no contesta. */ acaba_at: string | null; envios: Envio[];
}
export interface Ajustes { mi_nombre: string; enlace: string }
export interface Todo { ajustes: Ajustes; esquemas: Esquema[]; personas: Persona[] }
/** `buzon`: encontrado en ese buzón en vivo (no sólo en lo guardado). */
export interface Hallado { email: string; nombre: string; empresa: string; asunto: string; dentro: string | null; buzon?: string }
/** Una conversación con esa persona (los mensajes con el mismo asunto). */
export interface HiloOpc { clave: string; asunto: string; cuando: string; mensajes: number; ultimo: { texto: string; cuando: string } | null }
/** Elegir «empezar una conversación nueva» en vez de seguir una. */
export const HILO_NUEVO = "__nueva__";
export interface Ficha {
  email: string; nombre: string; empresa: string; asunto: string; hay_hilo: boolean; ultimo: { texto: string; cuando: string } | null; buzon: string | null; buzones: { id: string; email: string }[];
  /** Todas sus conversaciones; `hilo`, la que se sigue; `no_encontrado`, si la pedida no estaba; `dentro`, si ya tiene un esquema en marcha. */
  hilos?: HiloOpc[]; hilo?: string | null; no_encontrado?: boolean; dentro?: string | null;
  /** En «no contactar»: él solo («correo», no se puede saltar) o todo su dominio («dominio», se puede permitir sólo a él). */
  bloqueo?: "correo" | "dominio" | null; dominio?: string;
}

export interface ApiEsquemas {
  /** Una acción de la función `esquemas`. Si algo no puede ser, falla con la frase que se enseña. */
  pide<T = unknown>(action: string, b?: Record<string, unknown>): Promise<T>;
  subePdf(f: File): Promise<Pdf>;
  abrePdf(ruta: string): Promise<string>;
}

/** Por qué no vale un archivo, o null. */
export function malPdf(f: { name: string; type?: string; size: number }): string | null {
  if (!/\.pdf$/i.test(f.name) && f.type !== "application/pdf") return "Tiene que ser un PDF.";
  if (f.size > MAX_PDF) return "Ese PDF pesa demasiado. El máximo son 10 MB.";
  return f.size ? null : "Ese PDF está vacío.";
}

export const apiReal: ApiEsquemas = {
  async pide<T>(action: string, b: Record<string, unknown> = {}) {
    const { data, error } = await supabase.functions.invoke("esquemas", { body: { ...b, action } });
    if (!error) return data as T;
    let d: { error?: string } | null = null;
    try { d = await (error as { context?: Response }).context?.json?.(); } catch { /* sin cuerpo */ }
    throw new Error(d?.error && d.error !== "Unauthorized" ? d.error : "No hemos podido conectar. Prueba otra vez.");
  },
  async subePdf(f) {
    const malo = malPdf(f);
    if (malo) throw new Error(malo);
    const { data } = await supabase.auth.getSession(), yo = data.session?.user.id;
    if (!yo) throw new Error("Vuelve a iniciar sesión.");
    const ruta = `${yo}/${crypto.randomUUID()}.pdf`;
    const { error } = await supabase.storage.from(CUBO_PDF).upload(ruta, f, { contentType: "application/pdf" });
    if (error) throw new Error("El PDF no ha terminado de subir. Prueba otra vez.");
    return { ruta, nombre: nombrePdf(f.name), bytes: f.size };
  },
  async abrePdf(ruta) {
    const { data, error } = await supabase.storage.from(CUBO_PDF).createSignedUrl(ruta, 300);
    if (error || !data) throw new Error("No encuentro ese PDF.");
    return data.signedUrl;
  },
};
