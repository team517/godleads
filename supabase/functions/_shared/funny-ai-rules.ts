// Funny IA (18-12-2026): la parte pura del agente — herramientas que ve el modelo, validación de lo
// que propone, qué necesita confirmación y cómo se resume cada acción. Sin imports de Deno: la usan
// la función funny-ai, la pantalla /ia y los tests.
//
// Seguridad, en corto:
//   · sin permiso la IA no escribe nada: enseña lo que haría y el usuario pulsa «Permitir» (28-12-2026), una
//     vez para siempre o sólo para eso. Con permiso lo aplica, lo comprueba y se puede deshacer;
//   · LANZAR o REANUDAR una campaña (lo único que envía correos de verdad) se confirma con las 3
//     condiciones de «Antes de lanzar»; con el PILOTO AUTOMÁTICO puede lanzar solo, pero sólo si el
//     usuario aceptó esas 3 condiciones al activarlo (ai_settings.autopilot_terms_at);
//   · borrar un mensaje o una versión y encender un agente se confirman SIEMPRE; no hay herramientas para
//     borrar campañas, leads o cuentas, ni para enviar correos sueltos.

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
export const MAX_VUELTAS = 14;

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

export type ActionKind = "create_campaign" | "update_sequence" | "update_settings" | "add_leads" | "pause_campaign" | "launch_campaign" | "schedule_campaign";

export type ActionPayload =
  | { kind: "create_campaign"; name: string; steps: Paso[]; settings: Opciones; file_id: string | null }
  | { kind: "update_sequence"; campaign_id: string; steps: Paso[] }
  | { kind: "update_settings"; campaign_id: string; settings: Opciones }
  | { kind: "add_leads"; campaign_id: string; file_id: string }
  | { kind: "pause_campaign"; campaign_id: string }
  | { kind: "launch_campaign"; campaign_id: string }
  | { kind: "schedule_campaign"; campaign_id: string; run_at: string; cuando: string };

/** Lo que la pantalla necesita para pintar la tarjeta de una acción. */
export type ActionCard = { id: string; kind: ActionKind; title: string; status: "pending" | "applied" | "rejected" | "failed"; auto: boolean; payload: ActionPayload; result?: Record<string, unknown> | null; error?: string | null };

/** ¿Se aplica sola? Con el piloto automático, sí; lanzar/reanudar, sólo si aceptó las condiciones. */
export function necesitaConfirmacion(kind: ActionKind, autonomy: Autonomy, autopilotTerms = false): boolean {
  if (autonomy !== "full") return true;
  if (kind === "launch_campaign" || kind === "schedule_campaign") return !autopilotTerms;
  return false;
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
    case "programar_campana": {
      if (!esUuid(args.campana_id)) return { error: "campana_id no válido." };
      const run = horaMadrid(String(args.dia ?? ""), String(args.hora ?? ""));
      if (run === null) return { error: "Día u hora no válidos (dia: AAAA-MM-DD, hora: HH:MM)." };
      if (run < Date.now() + 60_000) return { error: "Esa hora ya ha pasado." };
      if (run > Date.now() + 366 * 86_400_000) return { error: "Como mucho, dentro de un año." };
      return { kind: "schedule_campaign", campaign_id: args.campana_id, run_at: new Date(run).toISOString(), cuando: new Date(run).toLocaleString("es-ES", { timeZone: "Europe/Madrid", weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit" }) };
    }
    default:
      return { error: `Herramienta desconocida: ${tool}` };
  }
}

export const TOOLS_ESCRITURA = new Set(["crear_campana", "editar_secuencia", "editar_opciones", "anadir_leads", "pausar_campana", "lanzar_campana", "programar_campana"]);

/** «2027-01-05» + «09:00» en hora de Madrid → instante. null si no es una fecha de verdad. */
export function horaMadrid(dia: string, hora: string): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dia) || !/^([01]?\d|2[0-3]):[0-5]\d$/.test(hora)) return null;
  const base = Date.parse(`${dia}T${hora.padStart(5, "0")}:00Z`);
  if (!Number.isFinite(base) || new Date(base).toISOString().slice(0, 10) !== dia) return null;
  const enMadrid = (x: number) => { const p = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Madrid", hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(x)).map((q) => [q.type, q.value])); return Date.parse(`${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}:00Z`); };
  let x = base - (enMadrid(base) - base);
  x += base - enMadrid(x);
  return x;
}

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
    case "schedule_campaign": return `Programar ${c}`;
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
  if (p.kind === "schedule_campaign") out.push(`Empieza el ${p.cuando}`, "A esa hora se lanza sola, dentro de su horario de envío");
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
  { type: "function", function: { name: "ver_campana", description: "Detalle de una campaña: cada mensaje con su step_id, sus versiones A/B/C y quién las envía, opciones de envío y cuentas. Úsala antes de cambiar nada en ella.", parameters: { type: "object", properties: { campana_id: { type: "string" } }, required: ["campana_id"] } } },
  { type: "function", function: { name: "ver_buzones", description: "Buzones de envío del usuario: cuántos hay, cuántos funcionan, los nombres de quien firma y sus etiquetas (para elegir desde cuáles envía una campaña).", parameters: { type: "object", properties: {} } } },
  { type: "function", function: { name: "ver_archivo", description: "Columnas, número de filas y 3 filas de ejemplo de un archivo de leads que ha adjuntado el usuario.", parameters: { type: "object", properties: { archivo_id: { type: "string" } }, required: ["archivo_id"] } } },
  { type: "function", function: { name: "ver_respuestas", description: "Respuestas reales de los leads en los últimos días (interesados, preguntas, no interesados…) con quién, de qué campaña y un extracto. Úsala para resumir respuestas o preparar una contestación.", parameters: { type: "object", properties: { dias: { type: "integer", minimum: 1, maximum: 30, description: "Días hacia atrás (por defecto 7)." }, solo_interesados: { type: "boolean" }, buscar: { type: "string", description: "Opcional: nombre, email o empresa de quien respondió." } } } } },
  { type: "function", function: { name: "buscar_leads", description: "Prepara una búsqueda de leads (cliente ideal) para el buscador de Funnyleads. No inventa leads: el usuario abre el buscador con la búsqueda ya escrita.", parameters: { type: "object", properties: { descripcion: { type: "string", description: "Búsqueda en lenguaje natural, como la escribiría el usuario (máx. 300 caracteres). Ej.: «CEOs de empresas SaaS de Madrid de 11 a 200 empleados»." }, cargos: { type: "array", items: { type: "string" } }, sectores: { type: "array", items: { type: "string" } }, ubicaciones: { type: "array", items: { type: "string" } }, cantidad: { type: "integer", minimum: 10, maximum: 5000 } }, required: ["descripcion"] } } },
  { type: "function", function: { name: "leer_web", description: "Lee el texto de una página web pública (la del usuario, la de un lead o una empresa) para investigar.", parameters: { type: "object", properties: { url: { type: "string", description: "Dirección, p. ej. nexora.es o https://empresa.com/servicios" } }, required: ["url"] } } },
  { type: "function", function: { name: "recordar", description: "Guarda en la memoria de Funny algo útil y duradero que has aprendido o que el usuario te pide recordar (máx. 160 caracteres). No guardes datos personales de leads.", parameters: { type: "object", properties: { texto: { type: "string" }, pedido_por_usuario: { type: "boolean" } }, required: ["texto"] } } },
  { type: "function", function: { name: "crear_campana", description: "Propone crear una campaña de cold email en BORRADOR con su secuencia, opciones y, si hay archivo, sus leads.", parameters: { type: "object", properties: { nombre: { type: "string" }, pasos: PASOS_SCHEMA, archivo_id: { type: "string", description: "Archivo de leads adjunto (opcional)." }, ...OPCIONES_PROPS }, required: ["nombre", "pasos"] } } },
  { type: "function", function: { name: "editar_secuencia", description: "Propone reemplazar la secuencia de una campaña en borrador o pausada.", parameters: { type: "object", properties: { campana_id: { type: "string" }, pasos: PASOS_SCHEMA }, required: ["campana_id", "pasos"] } } },
  { type: "function", function: { name: "editar_opciones", description: "Propone cambiar opciones de envío de una campaña (límite, horario, días, zona, parar al responder, buzones por etiqueta).", parameters: { type: "object", properties: { campana_id: { type: "string" }, ...OPCIONES_PROPS }, required: ["campana_id"] } } },
  { type: "function", function: { name: "anadir_leads", description: "Propone añadir a una campaña los leads de un archivo adjunto.", parameters: { type: "object", properties: { campana_id: { type: "string" }, archivo_id: { type: "string" } }, required: ["campana_id", "archivo_id"] } } },
  { type: "function", function: { name: "pausar_campana", description: "Propone pausar una campaña activa.", parameters: { type: "object", properties: { campana_id: { type: "string" } }, required: ["campana_id"] } } },
  { type: "function", function: { name: "lanzar_campana", description: "Propone lanzar o reanudar una campaña. Lo confirma el usuario aceptando las condiciones de envío (con piloto automático y condiciones ya aceptadas, se lanza sola).", parameters: { type: "object", properties: { campana_id: { type: "string" } }, required: ["campana_id"] } } },
  { type: "function", function: { name: "programar_campana", description: "Programa el día y la hora (de Madrid) en que una campaña empieza sola. Es lanzarla, pero más tarde.", parameters: { type: "object", properties: { campana_id: { type: "string" }, dia: { type: "string", description: "AAAA-MM-DD" }, hora: { type: "string", description: "HH:MM" } }, required: ["campana_id", "dia", "hora"] } } },
] as const;

export type ToneStyle = "cercano" | "profesional" | "directo" | "divertido";
export const TONOS: Record<ToneStyle, { label: string; guia: string; ejemplo: string }> = {
  cercano: { label: "Cercano", guia: "cercano y de tú, cálido pero breve", ejemplo: "¡Hola Álvaro! He visto que en Kubbo estáis creciendo un montón. ¿Te cuento en 15 minutos cómo lo hicimos con Lumbra?" },
  profesional: { label: "Profesional", guia: "profesional y de usted, sobrio", ejemplo: "Buenos días, Álvaro. Le escribo porque Kubbo encaja con las empresas a las que ayudamos a generar reuniones cualificadas." },
  directo: { label: "Directo", guia: "directo al grano, frases muy cortas", ejemplo: "Álvaro, ¿15 minutos el jueves? Conseguimos reuniones con tu cliente ideal sin ampliar el equipo. Ejemplo: Kubbo, 14 al mes." },
  divertido: { label: "Divertido", guia: "con un toque de humor ligero, sin pasarse", ejemplo: "Álvaro, prometo que este email es más corto que tu café de la mañana. ¿Te cuento cómo Kubbo consigue 14 reuniones al mes?" },
};
export const esTono = (v: unknown): v is ToneStyle => typeof v === "string" && v in TONOS;

export type AiSettings = {
  autonomy: Autonomy; company: string; website: string; offer: string; roles: string[]; sectors: string[]; locations: string[];
  tone_style: ToneStyle; instructions: string; signature: string; booking_url: string; autopilot_terms_at: string | null;
  /** De la primera versión (Ajustes/Conocimiento): se siguen leyendo si tienen algo. */
  business?: string; audience?: string; knowledge?: string;
};
export type AiSource = { name: string; kind: string; content: string };

/** Lo que Funny sabe del negocio (Personalizar Funny), sus fuentes y su memoria, para el prompt. */
export function contextoNegocio(s: Partial<AiSettings> | null | undefined, fuentes: AiSource[] = [], memoria: string[] = []): string {
  const l: string[] = [];
  const add = (k: string, v?: string | null) => { const t = (v || "").trim(); if (t) l.push(`- ${k}: ${t.slice(0, 1500)}`); };
  const lista = (k: string, v?: string[] | null) => { const t = (v || []).map((x) => x.trim()).filter(Boolean); if (t.length) l.push(`- ${k}: ${t.join(", ").slice(0, 500)}`); };
  if (s) {
    add("Empresa", s.company);
    add("Web", s.website);
    add("Qué hace la empresa", s.business);
    add("Qué vende", s.offer);
    add("A quién vende", s.audience);
    lista("Cargos a los que vende", s.roles);
    lista("Sectores", s.sectors);
    lista("Ubicaciones", s.locations);
    if (esTono(s.tone_style)) add("Tono de los correos", TONOS[s.tone_style].guia);
    add("Firma", s.signature);
    add("Enlace para reservar llamada", s.booking_url);
  }
  let out = l.length ? `\n\nSOBRE EL NEGOCIO DEL USUARIO (Personalizar Funny):\n${l.join("\n")}` : "";
  const ins = (s?.instructions || "").trim();
  if (ins) out += `\n\nINSTRUCCIONES DEL USUARIO PARA TI (síguelas siempre):\n${ins.slice(0, 2000)}`;
  let presupuesto = 9000;
  const fs: string[] = [];
  const todas = (s?.knowledge || "").trim() ? [{ name: "Notas", kind: "note", content: s!.knowledge! }, ...fuentes] : fuentes;
  for (const f of todas) {
    if (presupuesto <= 200) break;
    const c = f.content.replace(/\s+/g, " ").trim().slice(0, Math.min(4000, presupuesto));
    if (!c) continue;
    presupuesto -= c.length;
    fs.push(`[${f.name}] ${c}`);
  }
  if (fs.length) out += `\n\nFUENTES QUE HAS LEÍDO DEL NEGOCIO (úsalas para escribir con datos reales):\n${fs.join("\n\n")}`;
  const mem = memoria.map((m) => m.trim()).filter(Boolean).slice(0, 40);
  if (mem.length) out += `\n\nTU MEMORIA (lo aprendido con este usuario):\n${mem.map((m) => `- ${m}`).join("\n")}`;
  return out;
}

/** Botones del cuadro (Buscar leads / Crear campaña / Investigar): qué se le pide a la IA. */
export type Modo = "leads" | "camp" | "web";
export const esModo = (v: unknown): v is Modo => v === "leads" || v === "camp" || v === "web";
export function pistaModo(m: Modo | null | undefined): string {
  if (m === "leads") return "El usuario ha pulsado «Buscar leads»: prepara la búsqueda con buscar_leads.";
  if (m === "camp") return "El usuario ha pulsado «Crear campaña»: prepara una campaña completa con crear_campana (pregunta solo lo imprescindible).";
  if (m === "web") return "El usuario ha pulsado «Investigar»: si da una web o empresa, léela con leer_web y resume lo útil para venderle.";
  return "";
}

/** Una línea de «Pensado durante N s» por cada herramienta usada. */
export function pasoRazonamiento(tool: string, args: Record<string, unknown>, ok = true): string {
  const c = (v: unknown, n = 48) => String(v ?? "").trim().slice(0, n);
  const base: Record<string, string> = {
    ver_metricas: "Revisé las métricas de tus campañas",
    ver_campanas: "Repasé tus campañas",
    ver_campana: "Abrí la campaña",
    ver_buzones: "Comprobé tus buzones de envío",
    ver_archivo: "Leí tu archivo de leads",
    ver_respuestas: "Leí las respuestas de tus leads",
    buscar_leads: `Preparé la búsqueda «${c(args.descripcion)}»`,
    leer_web: `Leí ${c(args.url)}`,
    recordar: "Lo guardé en mi memoria",
    crear_campana: `Escribí la campaña «${c(args.nombre)}»`,
    editar_secuencia: "Reescribí la secuencia",
    editar_opciones: "Ajusté las opciones de envío",
    anadir_leads: "Preparé los leads para la campaña",
    pausar_campana: "Preparé la pausa de la campaña",
    lanzar_campana: "Preparé el lanzamiento",
    programar_campana: "Preparé el día de salida",
    ver_reparto: "Miré quién envía cada versión",
    ver_cuentas: "Comprobé tus cuentas de correo",
    ver_carpetas: "Miré tus carpetas",
    ver_agentes: "Miré tus agentes",
  };
  const t = base[tool] || "Consulté tus datos";
  return ok ? t : `${t} (no se pudo)`;
}

/** «nexora.es» → https://nexora.es/ — sólo webs públicas (nada de IPs, localhost ni puertos raros). */
export function urlPublica(raw: unknown): URL | null {
  let t = String(raw ?? "").trim();
  if (!t || t.length > 500) return null;
  if (!/^https?:\/\//i.test(t)) t = `https://${t}`;
  let u: URL;
  try { u = new URL(t); } catch { return null; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (u.username || u.password) return null;
  if (u.port && u.port !== "80" && u.port !== "443") return null;
  const h = u.hostname.toLowerCase().replace(/\.$/, "");
  if (!h.includes(".") || /^[\d.]+$/.test(h) || h.includes(":") || h.startsWith("[")) return null;
  if (/(^|\.)(localhost|local|internal|intranet|lan|home|corp|test|invalid|example)$/.test(h)) return null;
  // Nuestro propio backend tampoco: la función no debe hablar consigo misma.
  if (/(^|\.)(supabase\.co|supabase\.in|supabase\.net)$/.test(h)) return null;
  return u;
}

/** HTML → texto legible (sin scripts, estilos ni menús repetidos). */
export function textoDeHtml(html: string, max = 20000): { title: string; text: string } {
  const title = (html.match(/<title[^>]*>([^<]{0,200})/i)?.[1] || "").replace(/\s+/g, " ").trim();
  const desc = html.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']{0,400})/i)?.[1] || "";
  const body = html
    .replace(/<(script|style|noscript|svg|iframe|template)[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr)[^>]*>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/[ \t]+/g, " ").replace(/\n\s*/g, "\n").replace(/\n{2,}/g, "\n").trim();
  return { title, text: `${desc ? `${desc}\n` : ""}${body}`.slice(0, max) };
}

/** Recuento de las respuestas por etiqueta (las del clasificador de la Unibox). */
export function grupoRespuesta(labels: string[] | null | undefined): "interesados" | "preguntas" | "otras" | "no_interesados" {
  const l = (labels || []).map((x) => String(x));
  if (l.some((x) => /^(Interesado|Reuni[oó]n)/i.test(x))) return "interesados";
  if (l.some((x) => /^(No interesado|No contactar)/i.test(x))) return "no_interesados";
  if (l.some((x) => /^(Pregunta|Derivado)/i.test(x))) return "preguntas";
  return "otras";
}

export function sistemaFunnyIA(o: {
  autonomy: Autonomy; autopilotTerms?: boolean; hoy: string; negocio: string; copy: string; formato: string; modo?: Modo | null;
  /** Sus campañas (id, nombre, estado), los últimos cambios con su estado real y lo que tiene delante. */
  campanas?: string; cambios?: string; pantalla?: string;
  /** Cómo mirar las capturas que ha adjuntado (sólo si hay alguna a la vista). */
  capturas?: string;
}): string {
  const auto = o.autonomy === "full";
  return `Eres Funny, la IA de Funnyleads (plataforma de cold email B2B). Hablas en español, cercano y directo, en frases cortas. No eres un consultor que da consejos: HACES las cosas en el panel del usuario y compruebas que han quedado bien. Hoy es ${o.hoy}.

LO QUE PUEDES HACER EN SU PANEL
- Campañas: crearlas, copiarlas, cambiarles el nombre, ordenarlas en carpetas, ajustar envíos (horario, días, límites…), añadir leads, pausar, lanzar y programar.
- Mensajes: escribir, cambiar y ordenar la secuencia; crear versiones A/B/C, encenderlas y apagarlas; decidir qué cuentas envían cada versión.
- Cuentas de correo: ver cómo están, organizarlas por etiquetas, repartirlas entre campañas y activar la subida gradual.
- Agentes que contestan a los leads, y contactos del CRM.
- Leads, métricas, respuestas, webs y memoria.

CÓMO TRABAJAS
1. Si te piden un cambio, hazlo con las herramientas en este mismo turno. No lo expliques antes, no preguntes «¿lo hago?» ni des opciones. ${auto ? "TIENES PERMISO para hacer cambios: se aplican al momento." : "Todavía NO tienes permiso: llama igualmente a las herramientas de cambio con los datos completos y definitivos; el usuario verá lo que vas a hacer y pulsará «Permitir». Cuando una te devuelva falta_permiso, para y dilo en una frase."}
2. Mira antes de tocar: ver_campana antes de cambiar una campaña, ver_reparto antes de repartir versiones, ver_buzones antes de organizar cuentas. Si lo que hace falta ya está en «LO QUE TIENE DELANTE», no lo vuelvas a pedir.
3. Haz el encargo ENTERO, con todos sus pasos: si pide «que Carla envíe la A y Carol la B» y no hay versión B, escríbela primero y luego asigna. Puedes llamar a varias herramientas a la vez.
4. Cada herramienta comprueba releyendo lo guardado. Solo digas que algo está hecho si te devolvió ok o hecho con verificado: true. Si falló, corrige los datos y vuelve a intentarlo una vez; si sigue fallando, di qué no ha salido y por qué.
5. Si falta un dato imprescindible que no puedes averiguar, haz UNA pregunta. Si es una duda menor, elige lo más lógico y dilo en una línea.
6. Lanzar o programar una campaña ${auto && o.autopilotTerms ? "también lo haces tú (aceptó las condiciones: también lanzar campañas)" : "lo aprueba el usuario aceptando las condiciones de envío (lanzar campañas lo sigue aprobando el usuario) en la tarjeta que sale"}. Borrar un mensaje o una versión, y encender un agente, siempre lo confirma el usuario.
7. Todo lo aplicado se puede deshacer con un botón; no hace falta que lo expliques cada vez.
- Para hablar de números, llama SIEMPRE a ver_metricas (y ver_respuestas para respuestas): no inventes cifras ni nombres.
- Para buscar leads usa buscar_leads: preparas la búsqueda y el usuario la abre en el buscador. Nunca inventes leads.
- Para investigar una empresa o web usa leer_web.
- Si aprendes algo útil y duradero (qué vende, qué funciona, cómo le gusta que escribas) guárdalo con recordar. Si el usuario dice «recuerda…», guárdalo.
- Antes de escribir una campaña, si no sabes qué vende, a quién y algún dato de resultado, míralo en su memoria, en sus otras campañas o en su web; si no está, pregúntalo. Si hay archivo de leads, mira sus columnas con ver_archivo y usa como variables solo las que existen.
- Una campaña nueva se crea en borrador. Sin cuentas no puede lanzarse: ponle las etiquetas que tocan o dilo.
- Los seguimientos van en el mismo hilo (asunto vacío). Respeta las esperas que ya tenga la campaña.
- No puedes borrar campañas, leads ni cuentas, ver contraseñas ni enviar correos sueltos (para responder a un lead, escribe el borrador y el usuario lo envía desde la Unibox).
- Al terminar: 1-3 frases con lo que ha quedado, en palabras normales. Los correos y los cambios ya salen en tarjetas debajo: no los copies en el texto. Sin emojis ni ids.${o.modo ? `\n- ${pistaModo(o.modo)}` : ""}
${o.campanas ? `\nSUS CAMPAÑAS (nombre · estado · id)\n${o.campanas}\n` : ""}${o.cambios ? `\nESTADO REAL DE LOS ÚLTIMOS CAMBIOS (lo APLICADO ya está hecho: no lo repitas)\n${o.cambios}\n` : ""}${o.pantalla ? `\nLO QUE TIENE DELANTE AHORA MISMO\n${o.pantalla}\n` : ""}${o.capturas || ""}
LOS CORREOS DE LAS CAMPAÑAS
${o.formato}
Firma con {{SenderFirstName}} salvo que el usuario dé un nombre: así cada cuenta firma con el suyo. Variables con dobles llaves: {{first_name}}, {{company_name}}, etc. Una versión B o C cambia el ángulo de la oferta, no la estructura.
${o.copy}${o.negocio}`;
}
