// Repaso de las cuentas CONECTADAS: que el verde sea verdad (24-12-2026).
// La lectura (IMAP) ya la comprueba fetch-inbox a todas horas; la salida (SMTP) sólo se comprobaba al
// enviar. Aquí, en cada pasada del monitor (cada 5 min), se inicia sesión en la salida de unas pocas
// que llevan más de un día sin enviar ni comprobarse, y se mira que su dominio exista. No envía nada.
// Si el servidor la rechaza de forma definitiva pasa a "error", con su motivo; reconectar.ts la sigue
// probando y la devuelve a "connected" en cuanto vuelva a entrar.
import { DOMINIO_CAIDO, dominioVivo, probarSmtp } from "../_shared/mail-probe.ts";
import {
  A_LA_VEZ, NUNCA_DESCONECTAR, aRepasar, esTransitorio, trasIntento, type Conectada, type Seguimiento,
} from "../_shared/reconnect.ts";
import { isAuthStorm, isIonosHost, pauseActive, STORM_FLAG_KEY } from "../_shared/auth-storm.ts";
import { todas } from "./reconectar.ts";

const PRESUPUESTO_MS = 60_000;

export async function repasarConectadas(admin: any): Promise<{ probadas: number; bien: number; caidas: number; bloqueo: boolean }> {
  const inicio = Date.now();
  const conectadas = await todas<Conectada>((a, b) =>
    admin.from("email_accounts").select("id, last_send_at, last_health_check").eq("status", "connected").not("smtp_host", "is", null).order("id").range(a, b));
  const seguimiento = await todas<Seguimiento>((a, b) =>
    admin.from("account_reconnect").select("account_id, intentos, next_at, reconectada_at, updated_at").order("account_id").range(a, b));
  const ids = aRepasar(conectadas, seguimiento, inicio);
  if (!ids.length) return { probadas: 0, bien: 0, caidas: 0, bloqueo: false };

  const { data: cuentas, error } = await admin.from("email_accounts")
    .select("id, user_id, email, smtp_host, smtp_port, smtp_username, smtp_password").in("id", ids);
  if (error) throw new Error(error.message);
  // Con IONOS bloqueando logins no se prueba nada suyo: cada intento alarga el bloqueo.
  const { data: flag } = await admin.from("engine_flags").select("until").eq("key", STORM_FLAG_KEY).maybeSingle();
  const ionosPausado = pauseActive((flag as { until?: string | null } | null)?.until ?? null);

  const cola = [...(cuentas || [])].filter((c: any) => !(ionosPausado && isIonosHost(c.smtp_host)));
  const previo = new Map(seguimiento.map((s) => [s.account_id, s]));
  const fallos: { c: any; error: string }[] = [];
  let probadas = 0, bien = 0, caidas = 0;
  // Bloqueo del proveedor (varios buzones de varios clientes a la vez): se deja de insistir.
  const bloqueo = () => isAuthStorm(fallos.filter((f) => f.error !== DOMINIO_CAIDO && isIonosHost(f.c.smtp_host)).map((f) => ({ account_id: f.c.id, user_id: f.c.user_id })));

  const trabajador = async () => {
    while (cola.length && Date.now() - inicio < PRESUPUESTO_MS && !bloqueo()) {
      const c = cola.shift()!;
      probadas++;
      const r = !(await dominioVivo(c.email)) ? { ok: false, error: DOMINIO_CAIDO }
        : await probarSmtp(c.smtp_host, Number(c.smtp_port) || 465, c.smtp_username || c.email, c.smtp_password || "");
      const t = Date.now();
      if (r.ok) {
        bien++;
        await admin.from("email_accounts").update({ last_health_check: new Date(t).toISOString() }).eq("id", c.id).eq("status", "connected");
        continue;
      }
      const motivo = r.error || "sin respuesta";
      // Se apunta el intento para no repetirlo en la pasada siguiente (15 min → 1 h → 3 h → 6 h).
      await admin.from("account_reconnect").upsert(
        { ...trasIntento(previo.get(c.id), c.id, false, motivo, t), updated_at: new Date(t).toISOString() }, { onConflict: "account_id" });
      if (!esTransitorio(motivo)) fallos.push({ c, error: motivo });
    }
  };
  await Promise.all(Array.from({ length: Math.min(A_LA_VEZ, cola.length) }, trabajador));

  const hayBloqueo = bloqueo();
  // Un dominio sólo se da por caído si el DNS funciona: con uno que existe seguro tiene que contestar.
  const dnsFiable = !fallos.some((f) => f.error === DOMINIO_CAIDO) || await dominioVivo("control@gmail.com");
  for (const { c, error: motivo } of fallos) {
    if (NUNCA_DESCONECTAR.has(c.user_id)) continue;
    if (motivo === DOMINIO_CAIDO && !dnsFiable) continue;
    if (hayBloqueo && motivo !== DOMINIO_CAIDO && isIonosHost(c.smtp_host)) continue; // no es su contraseña
    const { data: upd } = await admin.from("email_accounts")
      .update({ status: "error", last_error: `Comprobación automática: ${motivo}`.slice(0, 500) })
      .eq("id", c.id).eq("status", "connected").select("id");
    if (upd?.length) caidas++;
  }
  console.log(`[repaso] ${probadas} conectadas comprobadas: ${bien} bien, ${caidas} pasan a error${hayBloqueo ? " (bloqueo de IONOS: no se marcan)" : ""}`);
  return { probadas, bien, caidas, bloqueo: hayBloqueo };
}
