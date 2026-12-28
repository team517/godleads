import { useMemo } from "react";
import { supabase } from "@/integrations/supabase/client";
import { AuthContext } from "@/contexts/AuthContext";
import { PanelFunny } from "@/components/funny-ia/PanelFunny";
import FunnyIA from "@/pages/FunnyIA";

/* Sólo desarrollo: Funny IA con capturas, sin IA ni sesión y sin guardar nada. /_diseno/vista/funny-capturas (?panel=1: «Editar con Funny») */
const w = window as any, aqui = () => location.pathname.includes("/_diseno/vista/funny-capturas");
const enc = new TextEncoder();
let n = 0;
const contesta = (body: any) => new Response(new ReadableStream({
  async start(c) {
    const di = (e: any) => c.enqueue(enc.encode(`${JSON.stringify(e)}\n`)), ms = (x: number) => new Promise((r) => setTimeout(r, x));
    const m = (role: string, content: string, x: any = {}) => ({ id: `v${++n}`, role, content, cards: null, attachment: null, created_at: new Date().toISOString(), ...x });
    di({ e: "inicio", chat_id: "demo" }); di({ e: "pensando" }); await ms(2200);
    di({ e: "fin", datos: { chat_id: "demo", actions: [], messages: [
      m("user", body.text || "", { attachment: body.images ? { imagenes: body.images } : null }),
      m("assistant", "(Respuesta de muestra) Es la pestaña **Secuencia** de «Clínicas · Madrid»: el primer correo está escrito y el seguimiento está vacío. Si quieres, te escribo el segundo.", { meta: { ms: 4200, steps: body.images ? ["Miré tu captura"] : [] } }),
    ] } });
    c.close();
  },
}), { headers: { "Content-Type": "application/x-ndjson" } });

if (import.meta.env.DEV && !w.__capturasPega) {
  w.__capturasPega = true;
  const pide = window.fetch.bind(window), sb = supabase as any, from = sb.from.bind(sb), sesion = sb.auth.getSession.bind(sb.auth), st = sb.storage.from.bind(sb.storage);
  window.fetch = ((u: any, o: any) => (aqui() && String(u).endsWith("/functions/v1/funny-ai") ? Promise.resolve(contesta(JSON.parse(o?.body || "{}"))) : pide(u, o))) as any;
  sb.auth.getSession = async () => (aqui() ? { data: { session: { access_token: "muestra" } }, error: null } : sesion());
  sb.storage.from = (b: string) => (aqui() ? { upload: async () => ({ error: null }), remove: async () => ({}), createSignedUrl: async () => ({ data: null }) } : st(b));
  sb.from = (t: string) => {
    if (!aqui() || !/^ai_/.test(t)) return from(t);
    const q: any = new Proxy({}, { get: (_t, k) => (k === "then" ? (r: any) => Promise.resolve({ data: [], error: null, count: 0 }).then(r) : k === "maybeSingle" ? async () => ({ data: null, error: null }) : () => q) });
    return q;
  };
}

export default function FunnyCapturasVista() {
  const auth = useMemo(() => ({ user: { id: "muestra", email: "muestra@ejemplo.test", user_metadata: { full_name: "Marta" } }, session: null, loading: false, signOut: async () => {} }) as any, []);
  return (
    <AuthContext.Provider value={auth}>
      {location.search.includes("panel") ? <PanelFunny campaignId="muestra" nombre="Clínicas · Madrid" correos={2} personas={["Carla", "Carol"]} onCambio={() => {}} onClose={() => {}} />
        : <div className="p-[10px] md:px-8 md:py-7"><FunnyIA /></div>}
    </AuthContext.Provider>
  );
}
