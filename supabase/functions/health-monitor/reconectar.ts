// Reconexión automática de cuentas desconectadas (status "error" / "auth_failed").
// Se ejecuta en cada pasada del monitor de salud (cada 5 min): prueba unas pocas cuentas iniciando
// sesión en su servidor (sin enviar nada) y, si entran, las devuelve a "connected" para que el motor
// vuelva a usarlas. Las que siguen fallando se reintentan cada vez más espaciado (15 min → 6 h).
// Nunca registra contraseñas ni respuestas completas del servidor.
import { DOMINIO_CAIDO, dominioVivo, probarImap, probarSmtp } from "../_shared/mail-probe.ts";
import {
  A_LA_VEZ, ESTADOS_DESCONECTADOS, NUEVAS_POR_PASADA, POR_PASADA, RECHAZOS_NUEVAS_MAX,
  aProbar, esNueva, esTransitorio, olvidables, trasIntento, type Seguimiento,
} from "../_shared/reconnect.ts";
import { isIonosHost, pauseActive, STORM_FLAG_KEY } from "../_shared/auth-storm.ts";

const PRESUPUESTO_MS = 60_000;

export async function todas<T>(q: (desde: number, hasta: number) => PromiseLike<{ data: T[] | null; error: any }>): Promise<T[]> {
  const out: T[] = [];
  for (let desde = 0; desde < 20_000; desde += 1000) {
    const { data, error } = await q(desde, desde + 999);
    if (error) throw new Error(error.message);
    out.push(...(data || []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

export async function reconectarCuentas(admin: any): Promise<{ probadas: number; reconectadas: string[]; siguen: number }> {
  const inicio = Date.now();
  const ahora = Date.now();
  const desconectadas = await todas<{ id: string; status: string }>((a, b) =>
    admin.from("email_accounts").select("id, status").in("status", ESTADOS_DESCONECTADOS).not("smtp_host", "is", null).order("id").range(a, b));
  const seguimiento = await todas<Seguimiento>((a, b) =>
    admin.from("account_reconnect").select("account_id, intentos, next_at, reconectada_at, updated_at").order("account_id").range(a, b));

  // Limpieza: seguimientos de cuentas que ya no están caídas y llevan días bien.
  const caidas = new Set(desconectadas.map((c) => c.id));
  const sinCaer = seguimiento.filter((s) => !caidas.has(s.account_id)).map((s) => s.account_id);
  const olvidar = olvidables(seguimiento, new Set(sinCaer), ahora);
  for (let i = 0; i < olvidar.length; i += 200) {
    await admin.from("account_reconnect").delete().in("account_id", olvidar.slice(i, i + 200));
  }

  const previo = new Map(seguimiento.map((s) => [s.account_id, s]));
  const nuevas = new Set(desconectadas.filter((c) => esNueva(c, previo)).map((c) => c.id));
  const idsNuevas = aProbar([...nuevas], seguimiento, ahora, NUEVAS_POR_PASADA);
  const idsCaidas = aProbar([...caidas].filter((id) => !nuevas.has(id)), seguimiento, ahora, POR_PASADA);
  const ids = [...idsNuevas, ...idsCaidas];
  if (!ids.length) return { probadas: 0, reconectadas: [], siguen: 0 };

  const { data: cuentas } = await admin.from("email_accounts")
    .select("id, email, status, smtp_host, smtp_port, smtp_username, smtp_password, imap_host, imap_port, imap_username, imap_password")
    .in("id", ids);
  // Bloqueo de login de IONOS en curso (freno del motor, 19-10-2026): no se prueban sus buzones,
  // cada intento fallido alarga el bloqueo. Siguen "debidas" y se prueban al acabar la pausa.
  let ionosPausado = false;
  try {
    const { data: flag } = await admin.from("engine_flags").select("until").eq("key", STORM_FLAG_KEY).maybeSingle();
    ionosPausado = pauseActive((flag as { until?: string | null } | null)?.until ?? null);
  } catch { /* sin freno */ }
  const reconectadas: string[] = [];
  let probadas = 0, siguen = 0;

  const probables = [...(cuentas || [])].filter((c: any) => !(ionosPausado && isIonosHost(c.smtp_host)));
  let cola: any[] = probables.filter((c: any) => nuevas.has(c.id));
  let rechazos = 0, enNuevas = true;
  const trabajador = async () => {
    while (cola.length && Date.now() - inicio < PRESUPUESTO_MS && !(enNuevas && rechazos >= RECHAZOS_NUEVAS_MAX)) {
      const c = cola.shift()!;
      probadas++;
      // Entrar en el buzón no basta: si el dominio ya no existe, ni envía ni recibe (24-12-2026).
      const smtp = !(await dominioVivo(c.email)) ? { ok: false, error: DOMINIO_CAIDO } : await probarSmtp(c.smtp_host, Number(c.smtp_port) || 465, c.smtp_username || c.email, c.smtp_password || "");
      // "error" puede venir de la lectura (IMAP) y "pending" nunca se ha comprobado: si envía bien,
      // se comprueba también que lee.
      let res = smtp;
      if (smtp.ok && c.status !== "auth_failed" && c.imap_host) {
        res = await probarImap(c.imap_host, Number(c.imap_port) || 993, c.imap_username || c.email, c.imap_password || "");
      }
      const t = Date.now();
      const fila = trasIntento(previo.get(c.id), c.id, res.ok, res.error ?? null, t);
      await admin.from("account_reconnect").upsert({ ...fila, updated_at: new Date(t).toISOString() }, { onConflict: "account_id" });
      if (res.ok) {
        // Sólo si sigue caída (no pisar un cambio hecho entretanto a mano, p. ej. una pausa).
        const { data: upd } = await admin.from("email_accounts")
          .update({ status: "connected", last_health_check: new Date(t).toISOString() })
          .eq("id", c.id).in("status", ESTADOS_DESCONECTADOS).select("id");
        if (upd?.length) {
          reconectadas.push(c.email);
          await admin.from("account_reconnect_log").insert({
            account_id: c.id, email: c.email, resultado: "reconectada", detalle: `estaba "${c.status}", ${fila.intentos} intento(s) fallido(s) antes`,
          });
        }
      } else {
        siguen++;
        if (!esTransitorio(res.error)) rechazos++;
      }
    }
  };
  const vuelta = () => Promise.all(Array.from({ length: Math.min(A_LA_VEZ, cola.length) }, trabajador));
  await vuelta();
  // Luego las caídas de siempre, descontando los rechazos que ya ha habido en esta pasada.
  enNuevas = false;
  cola = probables.filter((c: any) => !nuevas.has(c.id)).slice(0, Math.max(POR_PASADA - rechazos, 0));
  await vuelta();

  // El registro sólo guarda un mes.
  await admin.from("account_reconnect_log").delete().lt("created_at", new Date(ahora - 30 * 24 * 3600_000).toISOString());
  if (reconectadas.length) console.log(`[reconectar] ${reconectadas.length} cuenta(s) reconectada(s) solas`);
  return { probadas, reconectadas, siguen };
}
