import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { cronOrServiceAuthorised, unauthorized } from "../_shared/cron-auth.ts";
import { createClient } from "npm:@supabase/supabase-js@2.57.2";
import { reconectarCuentas } from "./reconectar.ts";
import { repasarConectadas } from "./repasar.ts";

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined;

// ─────────────────────────────────────────────────────────────────────────────
// HEALTH MONITOR — runs every 5 min (pg_cron). Reads a single SQL snapshot
// (health_metrics RPC), evaluates a handful of checks, and emails ONE alert to
// the owner ONLY when something is wrong. Debounced via health_monitor_state so
// the same ongoing problem re-alerts at most once/hour (no spam). When everything
// recovers it sends a single "todo recuperado" note. Cheap: 1 SQL call per run,
// email only on anomalies.
// ─────────────────────────────────────────────────────────────────────────────

const corsHeaders = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "authorization, content-type, apikey" };
// A problem alerts ONCE, when confirmed (failing on two consecutive runs), then
// stays quiet until it recovers. 08-11-2026 (decisión del dueño): sin recordatorio
// diario — "los avisos, una vez, no cada día" (p. ej. RENOVAR LEADS se repetía cada
// 24 h mientras la campaña seguía por encima del 80 %).

// Minimal SMTP sender (implicit TLS 465 or STARTTLS 587) — same scheme as notify-interested.
async function sendSmtpEmail(host: string, port: number, username: string, password: string, from: string, to: string, subject: string, html: string): Promise<{ ok: boolean; error?: string }> {
  try {
    let conn: Deno.Conn = port === 465 ? await Deno.connectTls({ hostname: host, port }) : await Deno.connect({ hostname: host, port });
    const read = async () => { const b = new Uint8Array(4096); const n = await conn.read(b); return new TextDecoder().decode(b.subarray(0, n || 0)); };
    const write = async (cmd: string) => { await conn.write(new TextEncoder().encode(cmd + "\r\n")); return await read(); };
    await read();
    if (port !== 465) {
      const ehlo = await write("EHLO monitor");
      if (ehlo.includes("STARTTLS")) { await conn.write(new TextEncoder().encode("STARTTLS\r\n")); await read(); conn = await Deno.startTls(conn as Deno.TcpConn, { hostname: host }); }
    }
    await write("EHLO monitor");
    const creds = btoa(`\0${username}\0${password}`);
    const auth = await write(`AUTH PLAIN ${creds}`);
    if (!auth.startsWith("235")) { try { conn.close(); } catch {} return { ok: false, error: `Auth failed: ${auth.trim()}` }; }
    await write(`MAIL FROM:<${from}>`);
    await write(`RCPT TO:<${to}>`);
    await write("DATA");
    const msg = `From: OnePulso Monitor <${from}>\r\nTo: ${to}\r\nSubject: ${subject}\r\nContent-Type: text/html; charset=utf-8\r\nMIME-Version: 1.0\r\n\r\n${html}\r\n.\r\n`;
    const resp = await write(msg);
    try { await write("QUIT"); } catch {}
    try { conn.close(); } catch {}
    return resp.includes("250") ? { ok: true } : { ok: false, error: `Send failed: ${resp.trim()}` };
  } catch (e) { return { ok: false, error: String((e as any)?.message || e) }; }
}

type Check = { key: string; failing: boolean; msg: string };

function evaluate(m: any): Check[] {
  const bouncePct = m.sent_2h >= 30 ? (m.bounced_2h / m.sent_2h) * 100 : 0;
  // Core hours only, and only if the engine is TOTALLY dead (nothing sent in 2h).
  // The per-account cadence is personalised (slow ramp + cooldowns), so normal gaps
  // must NOT alert — this fires only when the whole engine is stuck, not per-account pacing.
  const coreHours = m.hour_madrid >= 10 && m.hour_madrid < 17;
  return [
    { key: "over_sending", failing: m.accounts_over_cap > 0 || m.campaigns_over_limit > 0,
      msg: `🚀 SE HA PASADO DE LO PROGRAMADO (riesgo de quemar dominios): ${
        [m.accounts_over_cap > 0 ? `cuentas por encima del tope diario → ${m.over_cap_detail}` : "",
         m.campaigns_over_limit > 0 ? `campañas por encima de su límite → ${m.over_limit_detail}` : ""].filter(Boolean).join(" · ")}` },
    // Only "dead" if a campaign is ACTUALLY supposed to be sending right now: today is
    // in its send_days AND we're inside its window. On weekends / non-send days
    // (m.campaigns_scheduled_now === 0) NOT sending is CORRECT, so we never alert —
    // no more "engine stopped" false alarms on a Saturday the campaigns are paused.
    { key: "engine_dead", failing: m.campaigns_scheduled_now > 0 && coreHours && m.pending_leads > 0 && (m.last_send_min_ago == null || m.last_send_min_ago > 120),
      msg: `⛔ El motor de envío parece PARADO: ${m.last_send_min_ago ?? "∞"} min sin ningún envío (con ${m.campaigns_scheduled_now} campaña(s) que deberían estar enviando ahora y ${m.pending_leads} leads pendientes).` },
    { key: "unibox_no_intake", failing: m.hour_madrid >= 9 && m.hour_madrid < 21 && m.inbox_last_hour === 0,
      msg: `📭 No ha entrado NINGÚN mensaje al Unibox en la última hora — la sincronización IMAP podría estar caída.` },
    // Only mailboxes IN AN ACTIVE CAMPAIGN, and only a REAL lag (>2h). Idle/unassigned
    // mailboxes are ignored (no more "263 de 818" spam), and the threshold fires only
    // when a big chunk of the ACTIVE fleet is stuck — normal IMAP cadence never alerts.
    { key: "accounts_out_of_sync", failing: m.accounts_stale_2h > Math.max(15, Math.round((m.accounts_in_use || 0) * 0.25)),
      msg: `🔌 ${m.accounts_stale_2h} de ${m.accounts_in_use} cuentas EN CAMPAÑA llevan >2h sin sincronizar.` },
    { key: "accounts_auth_failed", failing: m.accounts_auth_failed > 0,
      msg: `🔑 ${m.accounts_auth_failed} cuenta(s) desconectada(s) por fallo de credenciales (auth_failed).` },
    { key: "cron_failures", failing: m.cron_failures_15m > 0,
      msg: `⚙️ ${m.cron_failures_15m} ejecución(es) de cron fallidas en los últimos 15 min.` },
    { key: "zombie_locks", failing: m.zombie_locks > 0,
      msg: `🔒 ${m.zombie_locks} lock(s) atascado(s) >1h — el motor de envío podría estar bloqueado.` },
    { key: "campaign_auto_paused", failing: (Number(m.auto_paused_24h) || 0) > 0,
      // 04-11-2026: la pausa automática ya no es por rebotes de direcciones inexistentes, sino por
      // tormenta de errores del servidor de correo (login IONOS, timeouts); se reanuda sola al recuperarse.
      msg: `⏸️ ${m.auto_paused_24h} campaña(s) PAUSADA(S) AUTOMÁTICAMENTE por errores del servidor de correo en las últimas 24 h (se reanudan solas cuando sus buzones vuelven a conectar): ${m.auto_paused_detail}` },
    { key: "high_bounce", failing: bouncePct > 8,
      msg: `📈 Tasa de rebote ALTA: ${bouncePct.toFixed(1)}% en 2h (${m.bounced_2h}/${m.sent_2h}) — revisa deliverability.` },
    // El repaso nocturno (cron inbox-rescan-nightly) trae lo que la sincronización normal no trajo.
    // Más de 20 recuperados en un día = la sincronización está dejando correos atrás (06-10-2026).
    { key: "inbox_recovered", failing: (Number(m.recovered_24h) || 0) > 20,
      msg: `📥 El repaso de buzones ha recuperado ${m.recovered_24h} correos en 24 h que la sincronización normal NO había traído — revisa fetch-inbox (inbox_ingest_log, result = 'recuperado').` },
  ];
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const reqBody = await req.json().catch(() => ({}));
  if (!cronOrServiceAuthorised(req, reqBody)) return unauthorized(corsHeaders);
  try {
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

    // Reconexión automática: las cuentas caídas se vuelven a probar solas (antes de cualquier
    // guarda de avisos: reconectar no depende de que las alertas estén activas). Va en segundo
    // plano para no retrasar la respuesta al cron; con {"reconnect_only": true} se espera y se
    // devuelve el resultado (para comprobarlo a mano).
    const reconexion = reconectarCuentas(admin).catch((e) => {
      console.error("[reconectar] fallo:", String((e as any)?.message || e));
      return { probadas: 0, reconectadas: [], siguen: 0, error: String((e as any)?.message || e) };
    });
    if (reqBody?.reconnect_only) {
      const r = await reconexion;
      return new Response(JSON.stringify({ ok: true, reconexion: { ...r, reconectadas: r.reconectadas.length } }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    // Después, y también en segundo plano: unas pocas de las conectadas, para que el verde sea verdad.
    const repaso = reconexion.then(() => repasarConectadas(admin)).catch((e) => {
      console.error("[repaso] fallo:", String((e as any)?.message || e));
    });
    if (typeof EdgeRuntime !== "undefined") EdgeRuntime.waitUntil(repaso);

    const { data: metrics, error: mErr } = await admin.rpc("health_metrics");
    if (mErr) return new Response(JSON.stringify({ ok: false, error: mErr.message }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });

    // MASTER GUARDS — before any check/email:
    //  • Owner turned alerts OFF in their profile → send nothing.
    //  • Nothing is running (no active campaigns / no accounts in a campaign) → send
    //    nothing, not even errors ("si no hay envíos ni campañas, no avises").
    if (metrics && metrics.alerts_enabled === false) {
      return new Response(JSON.stringify({ ok: true, skipped: "alerts_disabled" }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }
    if (metrics && (Number(metrics.active_campaigns) === 0 || Number(metrics.accounts_in_use) === 0)) {
      return new Response(JSON.stringify({ ok: true, skipped: "nothing_running" }), { headers: { ...corsHeaders, "Content-Type": "application/json" } });
    }

    const checks = evaluate(metrics);

    // Rebotes por LISTA NEGRA, por campaña (02-10-2026). Un enlace que el proveedor de correo
    // marca hace que saque esos correos por servidores en lista negra: los seguimientos con
    // calendly.com/onepulso/30min rebotaron un 38% durante semanas sin que nadie lo viera. Con el
    // registro de rebotes (inbox_ingest_log) se ve en minutos: si una campaña junta 8 o más
    // rechazos "blocked using Spamhaus / listed by…" en hora y media, se avisa con su nombre.
    // Se mira la fecha en que llegó el rebote, no la de anotación: un repaso del histórico no avisa.
    try {
      const { data: malas, error: blErr } = await admin.rpc("health_blacklist_bounces", { p_minutes: 90, p_min: 8 });
      if (blErr) throw new Error(blErr.message);
      const filas = (malas || []) as { name: string; n: number }[];
      if (filas.length > 0) {
        checks.push({
          key: "blacklist_bounces", failing: true,
          msg: `🧱 Rebotes por LISTA NEGRA en la última hora y media: ${filas.map((f) => `${f.name} (${f.n})`).join(", ")}. Casi siempre es un ENLACE del correo que el proveedor ha marcado: quítalo o cámbialo en los pasos de esa campaña.`,
        });
      }
    } catch (e) {
      console.error("[blacklist_bounces] no se pudo comprobar:", String((e as any)?.message || e));
    }

    // RENOVAR LEADS (03-11-2026, petición del dueño): una campaña activa de un cliente del Portal
    // que ya ha contactado al 80 % o más de sus leads. Una clave por campaña → un aviso por campaña;
    // se da por resuelto cuando se le suben leads (baja del 80 %).
    try {
      const { data: bajos, error: lErr } = await admin.rpc("health_leads_running_out", { p_pct: 80, p_min_leads: 50 });
      if (lErr) throw new Error(lErr.message);
      for (const f of (bajos || []) as { campaign_id: string; name: string; client_email: string; company: string; leads_sent: number; leads_total: number; pct: number }[]) {
        checks.push({
          key: `leads_80:${f.campaign_id}`, failing: true,
          msg: `🧾 RENOVAR LEADS: la campaña «${f.name}» del cliente ${f.company} (${f.client_email}) ya ha contactado al ${f.pct} % de sus leads (${Number(f.leads_sent).toLocaleString("es-ES")} de ${Number(f.leads_total).toLocaleString("es-ES")}). Súbele leads nuevos antes de que se quede sin nadie a quien escribir.`,
        });
      }
    } catch (e) {
      console.error("[leads_80] no se pudo comprobar:", String((e as any)?.message || e));
    }

    const failing = checks.filter((c) => c.failing);
    const failingKeys = new Set(failing.map((c) => c.key));

    // ── Debounce state (edge-triggered: alert once, no hourly repeats) ──
    const { data: stateRows } = await admin.from("health_monitor_state").select("*");
    const state = new Map<string, any>((stateRows || []).map((r: any) => [r.check_key, r]));
    const nowIso = new Date().toISOString();
    const nowMs = Date.now();

    // Which failing checks do we actually email about this run?
    //   • CONFIRM: a check must be failing on TWO consecutive runs before it can
    //     alert — kills transient 5-min blips and flapping (no alert/recovery spam).
    //   • ONCE per episode; then silent until it recovers (sin recordatorio diario).
    const toNotify: Check[] = [];
    for (const c of failing) {
      const prev = state.get(c.key);
      if (!prev) {
        // First sighting — open the episode, do NOT alert yet (confirm next run).
        await admin.from("health_monitor_state").upsert(
          { check_key: c.key, failing: true, since: nowIso, last_notified: null },
          { onConflict: "check_key" },
        );
        continue;
      }
      const notYetAlerted = !prev.last_notified;                            // confirmed but never delivered
      if (notYetAlerted) toNotify.push(c);
      await admin.from("health_monitor_state").upsert(
        { check_key: c.key, failing: true, since: prev.since || nowIso, last_notified: prev.last_notified || null },
        { onConflict: "check_key" },
      );
    }

    // Recovered = had a row, no longer failing. Announce ONLY the ones the user was
    // actually alerted about (last_notified set); silently drop blips that never
    // got past the confirm step.
    const recoveredRows = (stateRows || []).filter((r: any) => !failingKeys.has(r.check_key));
    const recoveredAnnounce = recoveredRows.filter((r: any) => r.last_notified);
    // Las que nunca llegaron a avisarse se limpian ya; las avisadas, sólo después de mandar el
    // "resuelto" (si el correo falla, el estado sigue ahí y se reintenta en la pasada siguiente).
    const silentRecovered = recoveredRows.filter((r: any) => !r.last_notified);
    if (silentRecovered.length) {
      await admin.from("health_monitor_state").delete().in("check_key", silentRecovered.map((r: any) => r.check_key));
    }

    const wantEmail = toNotify.length > 0 || recoveredAnnounce.length > 0;
    let emailed = false;
    if (wantEmail) {
      // Sólo el buzón de la agencia: un aviso interno nunca sale por el buzón de un cliente.
      const { data: acc } = await admin.from("email_accounts")
        .select("email, smtp_host, smtp_port, smtp_username, smtp_password")
        .eq("email", Deno.env.get("ALERT_FROM") || "team@onepulso.online")
        .eq("status", "connected").not("smtp_host", "is", null).limit(1).maybeSingle();
      const to = Deno.env.get("ALERT_EMAIL") || "team@onepulso.online";
      if (acc?.smtp_host) {
        const problemRows = toNotify.map((c) => `<li style="margin:6px 0">${c.msg}</li>`).join("");
        const recoveredList = recoveredAnnounce.map((r: any) => `<li style="margin:6px 0">✅ Resuelto: <code>${r.check_key}</code></li>`).join("");
        const subject = toNotify.length
          ? `🚨 OnePulso: ${toNotify.length} problema(s) detectado(s)`
          : `✅ OnePulso: incidencia(s) resuelta(s)`;
        const sections =
          (toNotify.length ? `<h2 style="margin:0 0 10px">Problemas detectados</h2><ul style="padding-left:18px;margin:0 0 14px">${problemRows}</ul>` : "")
          + (recoveredAnnounce.length ? `<h2 style="margin:0 0 10px;font-size:15px">Recuperado</h2><ul style="padding-left:18px;margin:0 0 14px">${recoveredList}</ul>` : "");
        const html = `<div style="font-family:-apple-system,sans-serif;font-size:14px;color:#0a0d14">`
          + sections
          + `<p style="color:#667085;font-size:12px">Snapshot: ${metrics.active_campaigns} campañas activas · ${metrics.accounts_in_use} cuentas en campaña · ${metrics.inbox_last_hour} msgs/última hora · ${metrics.sent_2h} enviados/2h.</p>`
          + `<p style="color:#98a2b3;font-size:11px">Monitor automático · comprueba cada 5 min · te aviso UNA vez por incidencia y otra cuando se resuelve.</p></div>`;
        const r = await sendSmtpEmail(acc.smtp_host, acc.smtp_port || 465, acc.smtp_username, acc.smtp_password, acc.email, to, subject, html);
        emailed = r.ok;
        if (r.ok && recoveredAnnounce.length) {
          await admin.from("health_monitor_state").delete().in("check_key", recoveredAnnounce.map((r: any) => r.check_key));
        }
        if (r.ok && toNotify.length) {
          // Mark these as alerted so they stay quiet until recovery.
          for (const c of toNotify) await admin.from("health_monitor_state").update({ last_notified: nowIso }).eq("check_key", c.key);
        }
      }
    }

    return new Response(JSON.stringify({ ok: true, failing: failing.map((c) => c.key), notified: toNotify.map((c) => c.key), recovered: recoveredAnnounce.map((r: any) => r.check_key), emailed }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: String((e as any)?.message || e) }), { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
});
