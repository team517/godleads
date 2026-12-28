// Hablar con Funny viéndolo trabajar (28-12-2026): la función funny-ai manda una línea JSON por cada paso y aquí se
// leen. Si el navegador o la función no pueden contarlo en directo, contesta de una vez, como siempre.
import { supabase } from "@/integrations/supabase/client";
import type { AiMessage } from "@/lib/funny-ai";
import type { ActionCard } from "../../supabase/functions/_shared/funny-ai-rules";
import type { Escena, EventoFunny } from "../../supabase/functions/_shared/funny-hace";

export type { Escena, EventoFunny };
export type RespuestaFunny = { chat_id: string; messages: AiMessage[]; actions: ActionCard[] };
export type EstadoCambio = "applied" | "pending" | "undone" | "cancelled" | "failed" | string;

const URL_FUNNY = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/funny-ai`;
const SIN_CONEXION = "No se pudo conectar con Funny.";

export async function llamarFunny<T>(body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.functions.invoke("funny-ai", { body });
  if (error) {
    let msg = SIN_CONEXION;
    try { const j = await (error as any).context?.json?.(); if (j?.error) msg = j.error; } catch { /* sin cuerpo */ }
    throw new Error(msg);
  }
  if ((data as any)?.error) throw new Error((data as any).error);
  return data as T;
}

/** Va leyendo líneas JSON de una respuesta. Una línea a medias espera a su resto; una rota se salta. */
export async function leerLineas(cuerpo: ReadableStream<Uint8Array>, onEvento: (e: EventoFunny) => void): Promise<void> {
  const lector = cuerpo.getReader(), dec = new TextDecoder();
  let resto = "";
  const suelta = (l: string) => { if (!l.trim()) return; let e: EventoFunny; try { e = JSON.parse(l); } catch { return; } onEvento(e); };
  for (;;) {
    const { done, value } = await lector.read();
    if (done) break;
    resto += dec.decode(value, { stream: true });
    const ls = resto.split("\n");
    resto = ls.pop() || "";
    ls.forEach(suelta);
  }
  suelta(resto + dec.decode());
}

/** Se cortó la conexión pero Funny sigue trabajando en el servidor: se espera a que deje su respuesta. */
async function esperarRespuesta(chatId: string, desde: string): Promise<RespuestaFunny | null> {
  const db = supabase as any;
  for (let i = 0; i < 40; i++) {
    await new Promise((r) => setTimeout(r, 3000));
    const { data } = await db.from("ai_messages").select("id, role, content, cards, attachment, meta, feedback, created_at").eq("chat_id", chatId).eq("role", "assistant").eq("hidden", false).is("tool_calls", null).gt("created_at", desde).order("created_at", { ascending: false }).limit(1);
    if (!data?.length) continue;
    const ids = ((data[0].cards || []) as any[]).filter((c) => c.type === "action").map((c) => c.action_id);
    const { data: acts } = ids.length ? await db.from("ai_actions").select("*").in("id", ids) : { data: [] };
    return { chat_id: chatId, messages: data, actions: acts || [] };
  }
  return null;
}

/** Manda algo a Funny y va avisando de cada paso. Devuelve la respuesta completa. */
export async function hablarConFunny(body: Record<string, unknown>, onEvento: (e: EventoFunny) => void): Promise<RespuestaFunny> {
  const sesion = await (supabase as any).auth?.getSession?.().catch(() => null);
  const token: string | undefined = sesion?.data?.session?.access_token;
  if (!token || typeof ReadableStream === "undefined") return await llamarFunny<RespuestaFunny>(body);
  const desde = new Date(Date.now() - 2000).toISOString();
  let res: Response;
  try {
    res = await fetch(URL_FUNNY, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY },
      body: JSON.stringify({ ...body, stream: true }),
    });
  } catch { throw new Error(SIN_CONEXION); }
  if (!res.ok || !res.body || !/ndjson/.test(res.headers.get("content-type") || "")) {
    const j = await res.json().catch(() => null);
    if (!res.ok || !j || j.error) throw new Error(j?.error || SIN_CONEXION);
    return j as RespuestaFunny;
  }
  let chat = "", fin: RespuestaFunny | null = null, fallo = "";
  try {
    await leerLineas(res.body, (e) => {
      if (e.e === "inicio") chat = e.chat_id;
      else if (e.e === "fin") fin = e.datos as RespuestaFunny;
      else if (e.e === "error") fallo = e.error;
      onEvento(e);
    });
  } catch { /* se cortó: abajo se espera la respuesta */ }
  if (fallo) throw new Error(fallo);
  if (fin) return fin;
  const r = chat ? await esperarRespuesta(chat, desde) : null;
  if (!r) throw new Error("Se cortó la conexión con Funny. Abre el chat para ver hasta dónde llegó.");
  return r;
}
