// Conectar Google Calendar de cualquiera del equipo. Cada persona puede tener varias cuentas y, en cada una,
// varios calendarios. Un trabajador lo conecta desde su propio enlace, sin tener cuenta en Funnyleads.
import { unipile, type UnipileConfig } from "../_shared/unipile.ts";
import { unipileAccountEmail } from "../_shared/gcal.ts";
import { signOauthState, verifyOauthState } from "../_shared/signed-state.ts";
import { cfgOf, enc, Fail, forgetBusy, iso, SERVICE_ROLE, SUPABASE_URL, type Admin, type CalRow, type Member } from "./base.ts";

const APP_URL = "https://www.funnyleads.com";
const STATE_SECRET = `booking:${Deno.env.get("OAUTH_STATE_SECRET") || SERVICE_ROLE}`;
const SCOPES = ["https://www.googleapis.com/auth/calendar", "https://www.googleapis.com/auth/calendar.events"];
type UpCal = { id: string; name?: string; is_default?: boolean; is_owned_by_user?: boolean; is_read_only?: boolean; timezone?: string };

export const calendarsOf = async (cfg: UnipileConfig, acc: string): Promise<UpCal[]> => (await unipile<{ data?: UpCal[] }>(cfg, "GET", `/${enc(acc)}/calendars`, { query: { limit: 50 } }))?.data || [];

export async function connectUrl(admin: Admin, m: Member, invited: boolean): Promise<string> {
  const cfg = await cfgOf(admin);
  if (!cfg) throw new Fail("no_google", 400, "La conexión con Google aún no está configurada en el servidor.");
  const r = await unipile<{ link?: string; url?: string }>(cfg, "POST", "/auth/link", {
    json: {
      // Directo a Google y SOLO el calendario: sin esto se pediría también leer y enviar Gmail.
      providers: ["google"], config: { google: { oauth_scope: SCOPES } }, redirect_uri: `${SUPABASE_URL}/functions/v1/booking?via=${invited ? "equipo" : "panel"}`,
      expires_on: iso(Date.now() + 15 * 60_000), state: await signOauthState(m.id, STATE_SECRET),
    },
  });
  const link = r?.link || r?.url;
  if (!link) throw new Fail("google", 502, "No se ha podido preparar el inicio de sesión. Vuelve a intentarlo.");
  return link;
}

/** Guarda los calendarios de una cuenta para esa persona. El principal de la primera cuenta recibe sus reuniones. */
export async function saveAccount(admin: Admin, m: Member, acc: string, email: string | null, cals: UpCal[]): Promise<number> {
  const { data } = await admin.from("booking_calendars").select("*").eq("member_id", m.id);
  const had = (data || []) as CalRow[], mine = cals.filter((c) => c.is_owned_by_user !== false);
  const main = mine.find((c) => c.is_default) || mine[0];
  const target = had.some((c) => c.is_target);
  const rows = mine.filter((c) => !had.some((x) => x.account_id === acc && x.calendar_id === c.id)).map((c) => ({
    user_id: m.user_id, member_id: m.id, account_id: acc, account_email: email, calendar_id: c.id, name: (c.is_default ? email || c.name : c.name) || "Calendario", timezone: c.timezone || null,
    writable: c.is_read_only !== true, check_busy: true, is_target: !target && c.id === main?.id && c.is_read_only !== true,
  }));
  if (rows.length) { const { error } = await admin.from("booking_calendars").insert(rows); if (error) throw error; }
  await forgetBusy(admin, [m.id]);
  return rows.length;
}

export async function callback(admin: Admin, url: URL): Promise<Response> {
  const invited = url.searchParams.get("via") === "equipo";
  let back = `${APP_URL}/${invited ? "reunion" : "reuniones"}`;
  const go = (ok: boolean, why = "") => { const u = new URL(back); u.searchParams.set("gcal", ok ? "ok" : "error"); if (why) u.searchParams.set("motivo", why); return Response.redirect(u.toString(), 302); };
  // De quién es el calendario sale del «state» firmado por nosotros (15 minutos), nunca de un dato suelto.
  const id = await verifyOauthState(url.searchParams.get("state") || "", STATE_SECRET);
  const { data } = id ? await admin.from("booking_members").select("*").eq("id", id).eq("removed", false).maybeSingle() : { data: null };
  const m = data as Member | null;
  if (invited && m?.invite_token) back = `${APP_URL}/reunion?equipo=${m.invite_token}`;
  if (url.searchParams.get("error_title") || url.searchParams.get("error")) return go(false, "cancelado");
  const acc = url.searchParams.get("account_id") || "";
  if (!m) return go(false, "caducado");
  if (!/^acc_[\w-]+$/.test(acc)) return go(false, "enlace");
  try {
    const cfg = await cfgOf(admin);
    if (!cfg) return go(false, "config");
    // deno-lint-ignore no-explicit-any
    const a = await unipile<any>(cfg, "GET", `/accounts/${enc(acc)}`); // eslint-disable-line @typescript-eslint/no-explicit-any
    // Solo una cuenta recién conectada y que no sea ya de otro: nadie se queda el calendario de otra persona.
    const created = Date.parse(String(a?.created_at || ""));
    if (Number.isFinite(created) && Date.now() - created > 60 * 60_000) return go(false, "enlace");
    const [{ data: taken }, { data: other }] = await Promise.all([
      admin.from("booking_calendars").select("member_id").eq("account_id", acc), admin.from("gcal_connections").select("user_id").eq("unipile_account_id", acc).maybeSingle(),
    ]);
    if ((taken || []).some((x: { member_id: string }) => x.member_id !== m.id) || (other && other.user_id !== m.user_id)) return go(false, "enlace");
    const cals = await calendarsOf(cfg, acc);
    if (!cals.length) return go(false, "permiso");
    const email = unipileAccountEmail(a, cals);
    // Si vuelve a conectar la misma cuenta de Google, la nueva ocupa el sitio de la vieja y conserva sus ajustes.
    const { data: prev } = email ? await admin.from("booking_calendars").select("*").eq("member_id", m.id).eq("account_email", email) : { data: [] };
    const old = [...new Set(((prev || []) as CalRow[]).map((c) => c.account_id))].filter((x) => x !== acc);
    for (const o of old) {
      await admin.from("booking_calendars").update({ account_id: acc, last_error: null }).eq("account_id", o).eq("member_id", m.id);
      await admin.from("bookings").update({ account_id: acc }).eq("account_id", o);
      // Si era también la de Seguimiento, pasa a la nueva: la vieja deja de usarse del todo.
      if (m.is_owner) await admin.from("gcal_connections").update({ unipile_account_id: acc, last_error: null }).eq("user_id", m.user_id).eq("unipile_account_id", o);
      await dropAccount(admin, cfg, o);
    }
    await saveAccount(admin, m, acc, email, cals);
    return go(true);
  } catch (e) { console.error("booking: conectar", (e as Error)?.message || e); return go(false, "google"); }
}
/** Quita la cuenta de Unipile (deja de ocupar sitio), salvo que la use también Seguimiento. */
export async function dropAccount(admin: Admin, cfg: UnipileConfig, acc: string) {
  const { data } = await admin.from("gcal_connections").select("user_id").eq("unipile_account_id", acc).maybeSingle();
  if (data) return;
  try { await unipile(cfg, "DELETE", `/accounts/${enc(acc)}`); } catch { /* ya no estaba */ }
}
