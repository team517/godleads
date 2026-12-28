// Las herramientas que ve Funny IA (28-12-2026): las suyas (métricas, buscar leads, crear campaña, lanzar…) y las del
// motor de cambios de ia-modificaciones, que escribe, vuelve a leer para comprobarlo y guarda cómo deshacerlo.
// Aparte de funny-ai-rules.ts porque éste sólo lo carga el servidor.
import { ESCRITURAS, IA_MOD_TOOLS } from "./ia-mod.ts";
import { TOOLS, TOOLS_ESCRITURA } from "./funny-ai-rules.ts";

/** Del motor, lo que Funny usa. Lo que ya hace con herramientas propias (campañas, métricas, archivos) no se repite. */
export const DEL_MOTOR = new Set([
  "crear_mensaje", "editar_mensaje", "eliminar_mensaje", "crear_variante", "editar_variante", "eliminar_variante", "encender_variante",
  "ver_reparto", "asignar_version", "ver_cuentas", "organizar_cuentas", "conectar_cuentas_campana", "slow_ramp_cuentas", "ajustar_campana",
  "renombrar_campana", "duplicar_campana", "ver_carpetas", "organizar_carpetas", "ver_agentes", "crear_agente", "editar_agente", "mover_contacto_crm",
]);
/** Reemplazaban la secuencia o las opciones enteras, sin deshacer: ahora se cambia mensaje a mensaje y ajuste a ajuste. */
const RETIRADAS = new Set(["editar_secuencia", "editar_opciones"]);

export const TOOLS_FUNNY = [
  ...TOOLS.filter((t) => !RETIRADAS.has(t.function.name)),
  ...IA_MOD_TOOLS.filter((t) => DEL_MOTOR.has(t.function.name)),
];

/** ¿Cambia algo? (con las que sólo miran no hace falta permiso) */
export const cambiaAlgo = (tool: string) => (DEL_MOTOR.has(tool) && ESCRITURAS.has(tool)) || (TOOLS_ESCRITURA.has(tool) && !RETIRADAS.has(tool));
/** Ya se aprueba en su propia tarjeta (con lo que cuesta): no se pide además el permiso general. */
export const seApruebaSola = (tool: string) => tool === "descargar_leads";
/** Lo que se confirma siempre, aunque Funny tenga permiso: borrar y todo lo que el motor marca como delicado. */
export const siempreConfirma = (kind: string, sensible?: boolean) => !!sensible || kind === "step_delete" || kind === "variant_delete";
