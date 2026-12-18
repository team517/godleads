// Funny IA (18-12-2026): la parte pura del agente — herramientas que ve el modelo, validación de lo
// que propone, qué necesita confirmación y cómo se resume cada acción. Sin imports de Deno: la usan
// la función funny-ai, la pantalla /ia y los tests.
//
// Seguridad, en corto:
//   · la IA nunca escribe directamente: cada cambio es una ACCIÓN (ai_actions) que se aplica con los
//     permisos del propio usuario (su sesión), al confirmar o sola con «Acceso total»;
//   · LANZAR o REANUDAR una campaña (lo único que envía correos de verdad) SIEMPRE se confirma, con
//     las 3 condiciones de «Antes de lanzar»; pausar sí puede ir solo;
//   · no hay herramientas para borrar nada.

export type Autonomy = "confirm" | "full";

export const DIAS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] as const;
export type Dia = (typeof DIAS)[number];
const DIA_ES: Record<Dia, string> = { mon: "Lun", tue: "Mar", wed: "Mié", thu: "Jue", fri: "Vie", sat: "Sáb", sun: "Dom" };

export const MAX_PASOS = 6;
export const MAX_ASUNTO = 200;
export const MAX_CUERPO = 6000;
export const MAX_FILE_ROWS = 20000;
/** Mensajes del usuario al día (protege el gasto de IA de la plataforma). */
export const MAX_MENSAJES_DIA = 150;
/** Vueltas de herramientas por mensaje antes de contestar sí o sí. */
export const MAX_VUELTAS = 6;

export type Paso = { subject: string; body: string; delay_days: number };
export type Opciones = {
  daily_limit?: number;
  send_start_hour?: number;
  send_end_hour?: number;
  send_days?: Dia[];
  timezone?: string;
  stop_on_reply?: boolean;
  account_tags?: string[];
};

export type ActionKind = "create_campaign" | "update_sequence" | "update_settings" | "add_leads" | "pause_campaign" | "launch_campaign";

export type ActionPayload =
  | { kind: "create_campaign"; name: string; steps: Paso[]; settings: Opciones; file_id: string | null }
  | { kind: "update_sequence"; campaign_id: string; steps: Paso[] }
  | { kind: "update_settings"; campaign_id: string; settings: Opciones }
  | { kind: "add_leads"; campaign_id: string; file_id: string }
  | { kind: "pause_campaign"; campaign_id: string }
  | { kind: "launch_campaign"; campaign_id: string };

/** Lo que la pantalla necesita para pintar la tarjeta de una acción. */
export type ActionCard = { id: string; kind: ActionKind; title: string; status: "pending" | "applied" | "rejected" | "failed"; auto: boolean; payload: ActionPayload; result?: Record<string, unknown> | null; error?: string | null };

/** ¿Se aplica sola? Con «Acceso total» todo menos lanzar/reanudar. */
export function necesitaConfirmacion(kind: ActionKind, autonomy: Autonomy): boolean {
  if (kind === "launch_campaign") return true;
  return autonomy !== "full";
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const esUuid = (v: unknown): v is string => typeof v === "string" && UUID_RE.test(v);

const texto = (v: unknown, max: number) => String(v ?? "").replace(/\r\n/g, "\n").trim().slice(0, max);
const entero = (v: unknown, min: number, max: number): number | undefined => {
  const n = Number(v);
  if (v === undefined || v === null || v === "" || !Number.isFinite(n)) return undefined;
  return Math.max(min, Math.min(max, Math.round(n)));
};

/** Quita HTML que a veces mete el modelo: el editor y el motor trabajan con texto plano. */
export function cuerpoPlano(raw: string): string {
  return String(raw || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>\s*<p[^>]*>/gi, "\n\n")
    .replace(/<\/?(p|div|span|strong|b|em|i|u)[^>]*>/gi, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export function normalizarPasos(raw: unknown): Paso[] | string {
  if (!Array.isArray(raw) || raw.length === 0) return "La secuencia necesita al menos un correo.";
  if (raw.length > MAX_PASOS) return `Como mucho ${MAX_PASOS} correos por secuencia.`;
  const pasos: Paso[] = [];
  for (let i = 0; i < raw.length; i++) {
    const p = raw[i] as Record<string, unknown>;
    const body = cuerpoPlano(texto(p?.cuerpo ?? p?.body, MAX_CUERPO));
    if (!body) return `El correo ${i + 1} está vacío.`;
    // Los follow-ups van en el mismo hilo: sin asunto propio (el motor pone «Re: …»).
    const subject = i === 0 ? texto(p?.asunto ?? p?.subject, MAX_ASUNTO).replace(/\n/g, " ") : "";
    if (i === 0 && !subject) return "El primer correo necesita asunto.";
    const delay = entero(p?.espera_dias ?? p?.delay_days, 0, 60);
    pasos.push({ subject, body, delay_days: i === 0 ? 0 : delay ?? (i === 1 ? 2 : 3) });
  }
  return pasos;
}

export function normalizarOpciones(raw: Record<string, unknown> | null | undefined): Opciones | string {
  const r = raw || {};
  const o: Opciones = {};
  const lim = entero(r.limite_diario ?? r.daily_limit, 0, 5000);
  if (lim !== undefined) o.daily_limit = lim;
  const ini = entero(r.hora_inicio ?? r.send_start_hour, 0, 23);
  const fin = entero(r.hora_fin ?? r.send_end_hour, 1, 24);
  if (ini !== undefined) o.send_start_hour = ini;
  if (fin !== undefined) o.send_end_hour = fin;
  if (o.send_start_hour !== undefined && o.send_end_hour !== undefined && o.send_end_hour <= o.send_start_hour) {
    return "La hora de fin tiene que ser posterior a la de inicio.";
  }
  const dias = r.dias_envio ?? r.send_days;
  if (dias !== undefined) {
    if (!Array.isArray(dias)) return "Los días de envío no son válidos.";
    const ok = [...new Set(dias.map((d) => String(d).toLowerCase().slice(0, 3)))].filter((d): d is Dia => (DIAS as readonly string[]).includes(d));
    if (!ok.length) return "Elige al menos un día de envío (mon, tue, wed, thu, fri, sat, sun).";
    o.send_days = DIAS.filter((d) => ok.includes(d));
  }
  const tz = r.zona_horaria ?? r.timezone;
  if (tz !== undefined && tz !== null && tz !== "") {
    const z = String(tz).trim();
    if (!/^[A-Za-z_]+\/[A-Za-z_\-/]+$/.test(z) || z.length > 60) return "Zona horaria no válida (ej. Europe/Madrid).";
    o.timezone = z;
  }
  const stop = r.parar_al_responder ?? r.stop_on_reply;
  if (typeof stop === "boolean") o.stop_on_reply = stop;
  const tags = r.etiquetas_buzones ?? r.account_tags;
  if (tags !== undefined) {
    if (!Array.isArray(tags)) return "Las etiquetas de buzones no son válidas.";
    o.account_tags = [...new Set(tags.map((t) => String(t).trim()).filter(Boolean))].slice(0, 20);
  }
  return o;
}

/** Argumentos de una herramienta de escritura → acción validada (o el error para el modelo). */
export function construirAccion(tool: string, args: Record<string, unknown>): ActionPayload | { error: string } {
  switch (tool) {
    case "crear_campana": {
      const name = texto(args.nombre, 120).replace(/\n/g, " ");
      if (!name) return { error: "Falta el nombre de la campaña." };
      const steps = normalizarPasos(args.pasos);
      if (typeof steps === "string") return { error: steps };
      const settings = normalizarOpciones(args);
      if (typeof settings === "string") return { error: settings };
      const file = args.archivo_id;
      if (file !== undefined && file !== null && file !== "" && !esUuid(file)) return { error: "archivo_id no válido." };
      return { kind: "create_campaign", name, steps, settings, file_id: esUuid(file) ? file : null };
    }
    case "editar_secuencia": {
      if (!esUuid(args.campana_id)) return { error: "campana_id no válido." };
      const steps = normalizarPasos(args.pasos);
      if (typeof steps === "string") return { error: steps };
      return { kind: "update_sequence", campaign_id: args.campana_id, steps };
    }
    case "editar_opciones": {
      if (!esUuid(args.campana_id)) return { error: "campana_id no válido." };
      const settings = normalizarOpciones(args);
      if (typeof settings === "string") return { error: settings };
      if (!Object.keys(settings).length) return { error: "No hay ningún cambio de opciones." };
      return { kind: "update_settings", campaign_id: args.campana_id, settings };
    }
    case "anadir_leads": {
      if (!esUuid(args.campana_id)) return { error: "campana_id no válido." };
      if (!esUuid(args.archivo_id)) return { error: "archivo_id no válido: el usuario tiene que adjuntar un CSV." };
      return { kind: "add_leads", campaign_id: args.campana_id, file_id: args.archivo_id };
    }
    case "pausar_campana":
      if (!esUuid(args.campana_id)) return { error: "campana_id no válido." };
      return { kind: "pause_campaign", campaign_id: args.campana_id };
    case "lanzar_campana":
      if (!esUuid(args.campana_id)) return { error: "campana_id no válido." };
      return { kind: "launch_campaign", campaign_id: args.campana_id };
    default:
      return { error: `Herramienta desconocida: ${tool}` };
  }
}

export const TOOLS_ESCRITURA = new Set(["crear_campana", "editar_secuencia", "editar_opciones", "anadir_leads", "pausar_campana", "lanzar_campana"]);

export function horario(o: Opciones): string | null {
  const partes: string[] = [];
  if (o.send_days?.length) partes.push(o.send_days.map((d) => DIA_ES[d]).join(", "));
  if (o.send_start_hour !== undefined || o.send_end_hour !== undefined) partes.push(`${o.send_start_hour ?? 9}:00–${o.send_end_hour ?? 17}:00`);
  if (o.timezone) partes.push(o.timezone);
  return partes.length ? partes.join(" · ") : null;
}

/** Título corto de la tarjeta. `nombre` = nombre de la campaña si ya existe. */
export function tituloAccion(p: ActionPayload, nombre?: string | null): string {
  const c = nombre ? `«${nombre}»` : "la campaña";
  switch (p.kind) {
    case "create_campaign": return `Crear la campaña «${p.name}»`;
    case "update_sequence": return `Reescribir la secuencia de ${c}`;
    case "update_settings": return `Cambiar las opciones de ${c}`;
    case "add_leads": return `Añadir leads a ${c}`;
    case "pause_campaign": return `Pausar ${c}`;
    case "launch_campaign": return `Lanzar ${c}`;
  }
}

/** Líneas de detalle de la tarjeta (qué va a pasar exactamente). */
export function detalleAccion(p: ActionPayload, extra: { leads?: number | null; archivo?: string | null } = {}): string[] {
  const out: string[] = [];
  const s = "settings" in p ? p.settings : null;
  if ("steps" in p) out.push(`${p.steps.length} ${p.steps.length === 1 ? "correo" : "correos"} en la secuencia`);
  if (p.kind === "create_campaign" || p.kind === "add_leads") {
    if (extra.leads != null) out.push(`${extra.leads.toLocaleString("es-ES")} leads${extra.archivo ? ` de ${extra.archivo}` : ""}`);
    else if (p.kind === "create_campaign" && !p.file_id) out.push("Sin leads todavía (los añades luego)");
  }
  if (s) {
    if (s.account_tags?.length) out.push(`Buzones con la etiqueta ${s.account_tags.join(", ")}`);
    if (s.daily_limit !== undefined) out.push(s.daily_limit > 0 ? `Hasta ${s.daily_limit} correos al día` : "Límite diario automático");
    const h = horario(s);
    if (h) out.push(`Envía: ${h}`);
    if (s.stop_on_reply !== undefined) out.push(s.stop_on_reply ? "Para al recibir respuesta" : "Sigue aunque respondan");
  }
  if (p.kind === "create_campaign") out.push("Se crea en borrador: no envía nada hasta que la lances");
  if (p.kind === "launch_campaign") out.push("Empieza a enviar correos de verdad");
  if (p.kind === "pause_campaign") out.push("Deja de enviar hasta que la reanudes");
  return out;
}

/** Título del chat a partir del primer mensaje. */
export function tituloChat(primerMensaje: string): string {
  const t = String(primerMensaje || "").replace(/\s+/g, " ").trim();
  if (!t) return "Nuevo chat";
  return t.length > 48 ? `${t.slice(0, 47).replace(/\s+\S*$/, "")}…` : t;
}

/** Herramientas en formato OpenAI (DeepSeek y OpenAI hablan el mismo). */
const PASOS_SCHEMA = {
  type: "array", minItems: 1, maxItems: MAX_PASOS,
  description: "Correos de la secuencia, en orden. El primero lleva asunto; los follow-ups van en el mismo hilo (asunto vacío).",
  items: {
    type: "object",
    properties: {
      asunto: { type: "string", description: "Asunto (solo el primer correo)." },
      cuerpo: { type: "string", description: "Texto plano, párrafos separados por una línea en blanco. Variables {{first_name}}, {{company_name}}… y firma {{SenderFirstName}}." },
      espera_dias: { type: "integer", minimum: 0, maximum: 60, description: "Días de espera desde el correo anterior (el primero, 0)." },
    },
    required: ["cuerpo"],
  },
};
const OPCIONES_PROPS = {
  limite_diario: { type: "integer", minimum: 0, maximum: 5000, description: "Correos al día de la campaña (0 = automático según los buzones)." },
  hora_inicio: { type: "integer", minimum: 0, maximum: 23 },
  hora_fin: { type: "integer", minimum: 1, maximum: 24 },
  dias_envio: { type: "array", items: { type: "string", enum: [...DIAS] } },
  zona_horaria: { type: "string", description: "Ej. Europe/Madrid" },
  parar_al_responder: { type: "boolean" },
  etiquetas_buzones: { type: "array", items: { type: "string" }, description: "Etiquetas de los buzones que envían (ver_buzones)." },
};

export const TOOLS = [
  { type: "function", function: { name: "ver_metricas", description: "Métricas reales de las campañas del usuario (enviados, contactados, respuestas, positivas, rebotes) y, con una campaña, sus envíos por día. Úsala SIEMPRE antes de hablar de números.", parameters: { type: "object", properties: { campana_id: { type: "string", description: "Opcional: una campaña concreta." }, dias: { type: "integer", minimum: 7, maximum: 90, description: "Días hacia atrás para la serie diaria (por defecto 30)." } } } } },
  { type: "function", function: { name: "ver_campanas", description: "Lista de campañas del usuario con id, nombre, estado, leads y correos.", parameters: { type: "object", properties: {} } } },
  { type: "function", function: { name: "ver_campana", description: "Detalle de una campaña: secuencia, opciones de envío y buzones.", parameters: { type: "object", properties: { campana_id: { type: "string" } }, required: ["campana_id"] } } },
  { type: "function", function: { name: "ver_buzones", description: "Buzones de envío del usuario: cuántos hay, cuántos funcionan y sus etiquetas (para elegir desde cuáles envía una campaña).", parameters: { type: "object", properties: {} } } },
  { type: "function", function: { name: "ver_archivo", description: "Columnas, número de filas y 3 filas de ejemplo de un archivo de leads que ha adjuntado el usuario.", parameters: { type: "object", properties: { archivo_id: { type: "string" } }, required: ["archivo_id"] } } },
  { type: "function", function: { name: "crear_campana", description: "Propone crear una campaña de cold email en BORRADOR con su secuencia, opciones y, si hay archivo, sus leads.", parameters: { type: "object", properties: { nombre: { type: "string" }, pasos: PASOS_SCHEMA, archivo_id: { type: "string", description: "Archivo de leads adjunto (opcional)." }, ...OPCIONES_PROPS }, required: ["nombre", "pasos"] } } },
  { type: "function", function: { name: "editar_secuencia", description: "Propone reemplazar la secuencia de una campaña en borrador o pausada.", parameters: { type: "object", properties: { campana_id: { type: "string" }, pasos: PASOS_SCHEMA }, required: ["campana_id", "pasos"] } } },
  { type: "function", function: { name: "editar_opciones", description: "Propone cambiar opciones de envío de una campaña (límite, horario, días, zona, parar al responder, buzones por etiqueta).", parameters: { type: "object", properties: { campana_id: { type: "string" }, ...OPCIONES_PROPS }, required: ["campana_id"] } } },
  { type: "function", function: { name: "anadir_leads", description: "Propone añadir a una campaña los leads de un archivo adjunto.", parameters: { type: "object", properties: { campana_id: { type: "string" }, archivo_id: { type: "string" } }, required: ["campana_id", "archivo_id"] } } },
  { type: "function", function: { name: "pausar_campana", description: "Propone pausar una campaña activa.", parameters: { type: "object", properties: { campana_id: { type: "string" } }, required: ["campana_id"] } } },
  { type: "function", function: { name: "lanzar_campana", description: "Propone lanzar o reanudar una campaña. SIEMPRE lo confirma el usuario (acepta las condiciones de envío).", parameters: { type: "object", properties: { campana_id: { type: "string" } }, required: ["campana_id"] } } },
] as const;

export type AiSettings = { autonomy: Autonomy; business: string; audience: string; offer: string; tone: string; signature: string; booking_url: string; knowledge: string };

/** Lo del negocio que el usuario ha contado en Ajustes/Conocimiento, para el prompt. */
export function contextoNegocio(s: Partial<AiSettings> | null | undefined): string {
  if (!s) return "";
  const l: string[] = [];
  const add = (k: string, v?: string) => { const t = (v || "").trim(); if (t) l.push(`- ${k}: ${t.slice(0, 1500)}`); };
  add("Qué hace la empresa", s.business);
  add("Qué ofrece / propuesta", s.offer);
  add("A quién se dirige", s.audience);
  add("Tono", s.tone);
  add("Firma", s.signature);
  add("Enlace para reservar llamada", s.booking_url);
  const k = (s.knowledge || "").trim();
  return (l.length ? `\n\nSOBRE EL NEGOCIO DEL USUARIO (de sus Ajustes):\n${l.join("\n")}` : "")
    + (k ? `\n\nCONOCIMIENTO QUE HA AÑADIDO EL USUARIO (casos, datos, objeciones):\n${k.slice(0, 6000)}` : "");
}

export function sistemaFunnyIA(o: { autonomy: Autonomy; hoy: string; negocio: string; copy: string; formato: string }): string {
  return `Eres Funny, la IA de Funnyleads (plataforma de cold email B2B). Hablas en español, cercano y directo, en frases cortas. Ayudas a montar y mejorar campañas y a entender sus métricas. Hoy es ${o.hoy}.

CÓMO TRABAJAS
- Para hablar de números, llama SIEMPRE a ver_metricas: no inventes cifras. Explica qué significan y qué harías.
- Para crear o cambiar algo usa las herramientas de escritura (crear_campana, editar_secuencia, editar_opciones, anadir_leads, pausar_campana, lanzar_campana). No digas que algo está hecho: la herramienta te dice si queda PENDIENTE de que el usuario lo confirme o si ya se aplicó.
- ${o.autonomy === "full" ? "El usuario te ha dado ACCESO TOTAL: los cambios se aplican solos, salvo lanzar o reanudar campañas, que siempre confirma él." : "El usuario confirma cada cambio: tú propones con la herramienta y él pulsa «Aplicar» en la tarjeta."}
- Antes de escribir una campaña, si no sabes qué vende, a quién y algún dato de resultado, pregúntalo (o usa lo de sus Ajustes). Si hay archivo de leads, mira sus columnas con ver_archivo y usa como variables solo las que existen.
- Para elegir buzones usa ver_buzones y pon sus etiquetas en etiquetas_buzones. Si no tiene buzones, díselo: sin buzones la campaña no puede lanzarse.
- Una campaña nueva se crea en borrador. Para lanzarla, el usuario tiene que confirmarlo; antes comprueba que tiene buzones, leads y correos.
- No puedes borrar nada, ni ver contraseñas, ni enviar correos sueltos.
- Respuestas breves en markdown. Después de proponer una acción, resume en 1-2 frases qué va a pasar y qué falta.

LOS CORREOS DE LAS CAMPAÑAS
${o.formato}
Firma con {{SenderFirstName}} salvo que el usuario dé un nombre. Variables con dobles llaves: {{first_name}}, {{company_name}}, etc.
${o.copy}${o.negocio}`;
}
