// Funny Verified (29-12-2026): verificar listas de correos. La web llama con la sesión del usuario
// (saldo · start · refresh · stop · delete) y el cron, con su secreto, repasa cada minuto las que están en marcha.
// La clave del proveedor es el secreto MILLIONVERIFIER_API_KEY: nunca sale del servidor ni se enseña.
import { createClient } from "npm:@supabase/supabase-js@2.57.2";
import { cronOrServiceAuthorised, unauthorized, userFromRequest } from "../_shared/cron-auth.ts";
import { borra, empieza, type Entorno, mira, para, proveedor, repasa, saldo } from "../_shared/funny-verified.ts";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-supabase-client-platform-version, x-supabase-client-runtime, x-supabase-client-runtime-version",
};
const URL_ = Deno.env.get("SUPABASE_URL")!, SVC = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: cors });
  const di = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
  try {
    const b = await req.json().catch(() => ({}));
    const clave = (Deno.env.get("MILLIONVERIFIER_API_KEY") || "").trim();
    const e: Entorno = {
      db: createClient(URL_, SVC, { auth: { persistSession: false } }),
      prov: clave ? proveedor(clave) : null,
      avisa: async (user_id, title, body, url) => {
        try { await fetch(`${URL_}/functions/v1/send-push`, { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${SVC}` }, body: JSON.stringify({ user_id, title, body, url }) }); } catch { /* el aviso es un extra */ }
      },
    };
    if (cronOrServiceAuthorised(req, b)) return di(200, { ok: true, listas: await repasa(e) });
    const u = await userFromRequest(req);
    if (!u) return unauthorized(cors);
    const id = String(b.id || "");
    const r = b.action === "start" ? await empieza(e, u, b) : b.action === "refresh" ? await mira(e, u.id, id) : b.action === "stop" ? await para(e, u.id, id)
      : b.action === "delete" ? await borra(e, u.id, id) : b.action === "saldo" ? await saldo(e, u) : { status: 400, body: { error: "Acción desconocida" } };
    return di(r.status, r.body);
  } catch (x) {
    console.error("funny-verified", (x as Error)?.message);
    return di(500, { error: "Algo ha fallado. Prueba otra vez." });
  }
});
