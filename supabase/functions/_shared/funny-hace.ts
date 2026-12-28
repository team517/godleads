// Lo que Funny va haciendo, paso a paso (28-12-2026): el texto de cada paso y la «escena» que pinta la mini
// pantalla (un correo escribiéndose, cuentas recibiendo etiqueta, versiones repartidas…). Puro y sin imports: lo
// usan la función funny-ai (lo manda en directo) y la web (lo pinta).

export type Escena =
  | { t: "leer"; que: string }
  | { t: "correo"; campana: string; titulo: string; asunto: string; cuerpo: string; espera?: number }
  | { t: "secuencia"; campana: string; correos: { asunto: string; cuerpo: string }[] }
  | { t: "versiones"; campana: string; filas: { version: string; quien: string[] }[] }
  | { t: "cuentas"; campana?: string; poner: string[]; quitar: string[]; quienes: string }
  | { t: "ajustes"; campana: string; filas: { k: string; v: string; on?: boolean }[] }
  | { t: "carpeta"; nombre: string; campanas: string[] }
  | { t: "agente"; nombre: string; objetivo: string; texto: string }
  | { t: "contacto"; quien: string; etapa: string }
  | { t: "leads"; de: string; a: string; cuantos: string; filtros: string[]; pide?: boolean };

/** Lo que llega en directo, una línea JSON por evento. */
export type EventoFunny =
  | { e: "inicio"; chat_id: string }
  | { e: "pensando" }
  | { e: "paso"; id: string; texto: string; escena: Escena; escribe: boolean }
  | { e: "hecho"; id: string; ok: boolean; texto?: string; error?: string; campaign_id?: string | null; cambia?: boolean }
  | { e: "sigue" }
  | { e: "fin"; datos: Record<string, unknown> }
  | { e: "error"; error: string };

type A = Record<string, any>;
/** Lo que se sabe para nombrar las cosas: campañas por id y dónde está cada mensaje. */
export type Nombres = { campana?: string; posicion?: number; desde?: string };

const t = (v: unknown, n = 80) => { const s = String(v ?? "").replace(/\s+/g, " ").trim(); return s.length > n ? `${s.slice(0, n - 1)}…` : s; };
const lista = (v: unknown): string[] => (Array.isArray(v) ? v : v ? [v] : []).map((x) => String(x ?? "").trim()).filter(Boolean);
const y = (l: string[], max = 3) => (l.length <= 1 ? l.join("") : l.length <= max ? `${l.slice(0, -1).join(", ")} y ${l[l.length - 1]}` : `${l.slice(0, max).join(", ")} y ${l.length - max} más`);
const en = (n: Nombres) => (n.campana ? ` de «${t(n.campana, 40)}»` : "");
const DIA: Record<string, string> = { mon: "lun", tue: "mar", wed: "mié", thu: "jue", fri: "vie", sat: "sáb", sun: "dom" };

function aQuien(a: A): string {
  const que = lista(a.emails);
  if (que.length) return y(que, 2);
  if (a.con_etiqueta) return `cuentas con «${t(a.con_etiqueta, 30)}»`;
  if (a.de_campana) return "cuentas de la campaña";
  if (a.sin_etiqueta) return "cuentas sin etiqueta";
  return a.cantidad ? `${a.cantidad} cuentas` : "tus cuentas";
}

/** «Escribiendo la versión B del mensaje 1 de «Clínicas»»: lo que se lee mientras lo hace. */
export function textoPaso(tool: string, a: A, n: Nombres = {}): string {
  const msj = n.posicion ? `el mensaje ${n.posicion}` : "el mensaje";
  switch (tool) {
    case "ver_campanas": return "Mirando tus campañas";
    case "ver_campana": return `Leyendo la secuencia${en(n)}`;
    case "ver_reparto": return `Mirando quién envía${en(n)}`;
    case "ver_buzones": case "ver_cuentas": return "Mirando tus cuentas de correo";
    case "ver_metricas": return "Mirando tus números";
    case "ver_respuestas": return "Leyendo las respuestas de tus leads";
    case "ver_archivo": return "Leyendo tu archivo";
    case "ver_agentes": return "Mirando tus agentes";
    case "ver_carpetas": return "Mirando tus carpetas";
    case "leer_web": return `Leyendo ${t(a.url, 40)}`;
    case "buscar_leads": return "Preparando la búsqueda de leads";
    case "descargar_leads": return `Preparando la descarga «${t(a.nombre, 40)}»`;
    case "ver_listas": return "Mirando tus listas de leads";
    case "ver_leads": return `Mirando los leads${en(n)}`;
    case "mover_leads": return `Moviendo leads${n.desde ? ` de «${t(n.desde, 30)}»` : ""}${n.campana ? ` a «${t(n.campana, 30)}»` : ""}`;
    case "preparar_csv": return "Preparando el archivo";
    case "recordar": return "Guardándolo en mi memoria";
    case "crear_campana": return `Creando la campaña «${t(a.nombre, 40)}»`;
    case "crear_mensaje": return `Escribiendo un mensaje nuevo${en(n)}`;
    case "editar_mensaje": return a.asunto === undefined && a.cuerpo === undefined ? `Cambiando la espera de${msj.slice(1) ? "l" : ""} mensaje${n.posicion ? ` ${n.posicion}` : ""}${en(n)}` : `Escribiendo ${msj}${en(n)}`;
    case "crear_variante": return `Escribiendo una versión nueva de${msj.replace(/^el /, "l ")}${en(n)}`;
    case "editar_variante": return `Escribiendo la versión ${t(a.letra, 2).toUpperCase()} de${msj.replace(/^el /, "l ")}${en(n)}`;
    case "encender_variante": return `${a.encendida === false ? "Apagando" : "Encendiendo"} la versión ${t(a.letra, 2).toUpperCase()}${en(n)}`;
    case "eliminar_mensaje": return `Preparando el borrado de${msj.replace(/^el /, "l ")}${en(n)}`;
    case "eliminar_variante": return `Preparando el borrado de la versión ${t(a.letra, 2).toUpperCase()}${en(n)}`;
    case "asignar_version": return a.quitar ? `Quitando el reparto${en(n)}` : `Repartiendo las versiones${en(n)}`;
    case "organizar_cuentas": return `Organizando ${aQuien(a)}`;
    case "conectar_cuentas_campana": return `Conectando cuentas a ${n.campana ? `«${t(n.campana, 40)}»` : "la campaña"}`;
    case "slow_ramp_cuentas": return `${a.activar === false ? "Quitando" : "Activando"} la subida gradual en ${aQuien(a)}`;
    case "ajustar_campana": return `Cambiando las opciones${en(n)}`;
    case "renombrar_campana": return `Cambiando el nombre a «${t(a.nombre, 40)}»`;
    case "duplicar_campana": return `Copiando ${n.campana ? `«${t(n.campana, 40)}»` : "la campaña"}`;
    case "organizar_carpetas": return a.sacar ? "Sacando campañas de su carpeta" : `Ordenando la carpeta «${t(a.carpeta, 40)}»`;
    case "crear_agente": return `Creando el agente «${t(a.nombre, 40)}»`;
    case "editar_agente": return "Cambiando el agente";
    case "mover_contacto_crm": return `Actualizando a ${t(a.nombre || a.email, 40)} en el CRM`;
    case "anadir_leads": return `Añadiendo leads a ${n.campana ? `«${t(n.campana, 40)}»` : "la campaña"}`;
    case "pausar_campana": return `Pausando ${n.campana ? `«${t(n.campana, 40)}»` : "la campaña"}`;
    case "programar_campana": return `Programando ${n.campana ? `«${t(n.campana, 40)}»` : "la campaña"}`;
    case "lanzar_campana": return `Preparando el lanzamiento${en(n)}`;
    default: return "Trabajando en ello";
  }
}

const INFINITIVO: Record<string, string> = { Escribiendo: "Escribir", Repartiendo: "Repartir", "Añadiendo": "Añadir", Encendiendo: "Encender", Leyendo: "Leer", Moviendo: "Mover" };
/** «Escribiendo la versión B» → «Escribir la versión B»: así se pide permiso. */
export const enInfinitivo = (texto: string) => texto.replace(/^\S+/, (w) => INFINITIVO[w] || w.replace(/ando$/, "ar"));

const correo = (v: unknown, max = 900) => String(v ?? "").replace(/\r\n/g, "\n").replace(/<br\s*\/?>/gi, "\n").replace(/<[^>]+>/g, "").trim().slice(0, max);
const siNo = (k: string, v: unknown) => (typeof v === "boolean" ? [{ k, v: v ? "Sí" : "No", on: v }] : []);
const valor = (k: string, v: unknown, u = "") => (v === undefined || v === null || v === "" ? [] : [{ k, v: `${v}${u}` }]);

/** Qué se ve en la mini pantalla mientras hace este paso. */
export function escenaDe(tool: string, a: A, n: Nombres = {}): Escena {
  const campana = n.campana || "";
  switch (tool) {
    case "crear_campana": return { t: "secuencia", campana: t(a.nombre, 60), correos: (Array.isArray(a.pasos) ? a.pasos : []).slice(0, 6).map((p: A) => ({ asunto: t(p?.asunto, 120), cuerpo: correo(p?.cuerpo, 500) })) };
    case "crear_mensaje": return { t: "correo", campana, titulo: "Mensaje nuevo", asunto: t(a.asunto, 160), cuerpo: correo(a.cuerpo), espera: Number(a.espera_dias) || undefined };
    case "editar_mensaje":
      if (a.asunto === undefined && a.cuerpo === undefined) return { t: "ajustes", campana, filas: [{ k: `Espera del mensaje ${n.posicion || ""}`.trim(), v: `${a.espera_dias} días` }] };
      return { t: "correo", campana, titulo: `Mensaje ${n.posicion || ""}${a.versiones && String(a.versiones).toUpperCase() !== "A" ? ` · versiones ${t(a.versiones, 12)}` : ""}`.trim(), asunto: t(a.asunto, 160), cuerpo: correo(a.cuerpo) };
    case "crear_variante": case "editar_variante":
      return { t: "correo", campana, titulo: `Mensaje ${n.posicion || ""} · ${tool === "crear_variante" ? "versión nueva" : `versión ${t(a.letra, 2).toUpperCase()}`}`, asunto: t(a.asunto, 160), cuerpo: correo(a.cuerpo) };
    case "asignar_version":
      return { t: "versiones", campana, filas: a.quitar ? [{ version: "A", quien: [] }] : (Array.isArray(a.repartos) ? a.repartos : []).slice(0, 5).map((r: A) => ({ version: t(r?.version, 1).toUpperCase(), quien: [...lista(r?.personas), ...lista(r?.etiquetas), ...lista(r?.cuentas)].slice(0, 6) })) };
    case "encender_variante": return { t: "ajustes", campana, filas: [{ k: `Versión ${t(a.letra, 2).toUpperCase()} del mensaje ${n.posicion || ""}`.trim(), v: a.encendida === false ? "Apagada" : "Encendida", on: a.encendida !== false }] };
    case "organizar_cuentas": return { t: "cuentas", poner: lista(a.poner_etiquetas), quitar: lista(a.quitar_etiquetas), quienes: aQuien(a) };
    case "conectar_cuentas_campana": return { t: "cuentas", campana, poner: [...lista(a.usar_etiquetas), ...lista(a.anadir_emails)].slice(0, 8), quitar: lista(a.quitar_emails).slice(0, 8), quienes: "cuentas de la campaña" };
    case "slow_ramp_cuentas": return { t: "ajustes", campana: aQuien(a), filas: [{ k: "Subida gradual", v: a.activar === false ? "No" : "Sí", on: a.activar !== false }, ...valor("Empieza en", a.inicio, " al día"), ...valor("Sube", a.incremento, " al día"), ...valor("Hasta", a.maximo, " al día")] };
    case "ajustar_campana": return {
      t: "ajustes", campana, filas: [
        ...valor("Límite diario", a.limite_diario),
        ...(a.hora_inicio !== undefined || a.hora_fin !== undefined ? [{ k: "Horario", v: `${a.hora_inicio ?? "…"}:00 – ${a.hora_fin ?? "…"}:00` }] : []),
        ...(lista(a.dias).length ? [{ k: "Días", v: lista(a.dias).map((d) => DIA[d.toLowerCase().slice(0, 3)] || d).join(", ") }] : []),
        ...siNo("Parar al responder", a.parar_al_responder), ...siNo("Subida gradual", a.slow_ramp), ...siNo("Solo texto", a.solo_texto), ...siNo("Primer correo solo texto", a.primer_email_solo_texto),
        ...siNo("Límite por empresa", a.limitar_por_empresa), ...siNo("Emparejar proveedor", a.emparejar_proveedor),
      ].slice(0, 7),
    };
    case "renombrar_campana": return { t: "ajustes", campana, filas: [{ k: "Nombre", v: t(a.nombre, 60) }] };
    case "duplicar_campana": return { t: "carpeta", nombre: "Copia en borrador", campanas: [t(a.nombre, 60) || `${campana} (copia)`] };
    case "organizar_carpetas": return { t: "carpeta", nombre: a.sacar ? "Fuera de carpeta" : t(a.carpeta, 60), campanas: [] };
    case "crear_agente": case "editar_agente": return { t: "agente", nombre: t(a.nombre, 60) || "Agente", objetivo: t(a.objetivo_texto || a.objetivo, 60), texto: correo(a.instrucciones || a.sobre_el_negocio, 420) };
    case "mover_contacto_crm": return { t: "contacto", quien: t(a.nombre || a.email, 60), etapa: t(a.etapa, 30) };
    case "programar_campana": return { t: "ajustes", campana, filas: [{ k: "Empieza", v: `${t(a.dia, 12)} · ${t(a.hora, 5)}` }] };
    case "pausar_campana": return { t: "ajustes", campana, filas: [{ k: "Envíos", v: "En pausa", on: false }] };
    case "lanzar_campana": return { t: "ajustes", campana, filas: [{ k: "Envíos", v: "Listos para salir", on: true }] };
    case "anadir_leads": return { t: "leads", de: a.lista_id ? "Tu lista" : "Tu archivo", a: campana || "La campaña", cuantos: "", filtros: [] };
    case "mover_leads": return { t: "leads", de: n.desde || "Una campaña", a: campana || "Otra campaña", cuantos: Number(a.cantidad) > 0 ? `${a.cantidad}` : "", filtros: a.contiene ? [t(a.contiene, 30)] : [] };
    case "descargar_leads": return { t: "leads", de: "Buscador", a: campana || "Tus listas", cuantos: `${Math.max(1, Math.ceil((Number(a.cantidad) || 1000) / 1000))}.000`, filtros: [...lista(a.cargos).slice(0, 3), ...lista(a.ubicaciones).slice(0, 2), ...lista(a.sectores).slice(0, 2)].map((x) => t(x, 26)), pide: true };
    default: return { t: "leer", que: textoPaso(tool, a, n) };
  }
}
