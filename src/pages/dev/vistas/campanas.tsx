import { useState } from "react";
import { Route, Routes, useSearchParams } from "react-router-dom";
import { AppLayout } from "@/components/layout/AppLayout";
import CampaignDetail, { type CampaignTab } from "@/components/campaigns/CampaignDetail";
import CampaignsTable from "@/components/campaigns/CampaignsTable";
import CampaignCreateChooser from "@/components/campaigns/CampaignCreateChooser";
import "@/components/campaigns/campaigns-design.css";
import { supabase } from "@/integrations/supabase/client";

/* Sólo en desarrollo: Campañas de email con datos de ejemplo (inventados, como los del diseño) para
   compararlas con capturas/Crear.jpg, Editor.jpg, Opciones.jpg y Analitica.jpg.
   /_diseno/vista/campanas?v=lista | v=crear | v=detalle&tab=editor|analytics|leads|settings
   (los datos que cada pestaña pide al servidor salen vacíos sin sesión). */

const CAMPAIGNS = [
  { id: "d1", name: "SaaS Founders · Madrid", status: "active", created_at: "2026-11-20T10:00:00Z" },
  { id: "d2", name: "Agencias de marketing · Barcelona", status: "paused", timezone: "Europe/Madrid", created_at: "2026-11-02T09:30:00Z" },
  { id: "d3", name: "Reactivación · Q4", status: "draft", created_at: "2026-12-15T16:10:00Z" },
];
const METRICS: Record<string, any> = {
  d1: { sent: 3912, contacted: 1248, opened: 0, replied: 141, positive: 46, bounced: 31, sequences: 3 },
  d2: { sent: 1820, contacted: 760, opened: 0, replied: 52, positive: 12, bounced: 70, sequences: 4 },
  d3: { sent: 0, contacted: 0, opened: 0, replied: 0, positive: 0, bounced: 0, sequences: 2 },
};
const PROGRESS: Record<string, { sent: number; total: number }> = { d1: { sent: 1248, total: 2000 }, d2: { sent: 760, total: 900 }, d3: { sent: 0, total: 640 } };
const noop = () => {};
// «Programar campaña»: ?start=1 la enseña ya programada; ?start=mal, la que no pudo arrancar.
const soon = () => { const d = new Date(); d.setDate(d.getDate() + 7); d.setHours(9, 0, 0, 0); return d.toISOString(); };

/* Datos de ejemplo SÓLO para estas campañas de muestra (ids «d…»): se sirven en lugar de pedirlos al
   servidor, para ver el editor, la analítica y las opciones rellenos. El resto va al cliente de siempre. */
const STEPS = [
  { id: "st1", campaign_id: "d1", step_order: 1, delay_days: 0, subject: "Una idea para {{company_name}} en {{industry}}", body: "Hola {{first_name}},\n\nHe visto que en {{company_name}} estáis contratando comerciales y quería compartirte una idea.\n\nAyudamos a equipos de {{industry}} a conseguir reuniones con su cliente ideal cada semana: buscamos, contactamos y hacemos el seguimiento por vosotros.\n\nNo sustituye lo que ya hacéis: suma un canal más de captación sin cargar a tu equipo.\n\n¿Te encaja una llamada de 15 minutos esta semana?\n\nUn saludo,\nLucía", variants: [{ subject: "{{first_name}}, un caso como el vuestro", body: "Hola {{first_name}}, ..." }], variants_off: [], attachments: [] },
  { id: "st2", campaign_id: "d1", step_order: 2, delay_days: 3, subject: "", body: "Hola {{first_name}}, ¿pudiste verlo? Te dejo un caso de una empresa parecida a {{company_name}}.\n\nLucía", variants: [], variants_off: [], attachments: [] },
];
const DAILY = Array.from({ length: 56 }, (_, i) => {
  const d = new Date(); d.setDate(d.getDate() - (55 - i));
  const base = 40 + Math.round(i * 1.6 + 18 * Math.sin(i / 3));
  return { day: d.toISOString().slice(0, 10), sends: Math.max(0, base), replies: Math.max(0, Math.round(base / 28 + 2 * Math.sin(i))) };
});
const ACCOUNTS = [
  { id: "a1", email: "lucia@nexorahq.test", first_name: "Lucía", status: "connected", tags: ["Madrid"], sent_today: 14, daily_limit: 40, warmup_enabled: false, _sendDays: 30 },
  { id: "a2", email: "marc@nexorahq.test", first_name: "Marc", status: "connected", tags: ["Madrid"], sent_today: 9, daily_limit: 40, warmup_enabled: false, _sendDays: 30 },
];
const SAMPLE: Record<string, any[]> = {
  campaign_steps: STEPS, email_accounts: ACCOUNTS, campaign_accounts: [{ account_id: "a1", campaign_id: "d1" }, { account_id: "a2", campaign_id: "d1" }],
  campaigns: [{ id: "d1", name: "SaaS Founders · Madrid", status: "active", daily_limit: 0, send_start_hour: 9, send_end_hour: 18, timezone: "Europe/Madrid", send_days: ["mon", "tue", "wed", "thu", "fri"], include_unsubscribe: true, stop_on_reply: true, crm_enabled: false }],
};
const w = window as any;
/* «Editar con Funny» de muestra: contesta como la función de verdad (paso a paso) y cambia los correos inventados. */
let conPermiso = false, nCh = 0;
const enc = new TextEncoder();
const funnyDePega = (body: any) => {
  const st: any = STEPS[0], B = { subject: "¿Y si probamos otra cosa en {{company_name}}?", body: "Hola {{first_name}},\n\nVoy al grano: ayudamos a equipos como el de {{company_name}} a conseguir reuniones sin contratar a nadie más.\n\n¿Te enseño cómo en 10 minutos?\n\n{{SenderFirstName}}" };
  const pasos: any[] = [
    { texto: conPermiso || body.action === "permit" ? "Escribiendo una versión nueva del mensaje 1" : "Escribir una versión nueva del mensaje 1", escena: { t: "correo", campana: "SaaS Founders", titulo: "Mensaje 1 · versión nueva", asunto: B.subject, cuerpo: B.body } },
    { texto: conPermiso || body.action === "permit" ? "Repartiendo las versiones" : "Repartir las versiones", escena: { t: "versiones", campana: "SaaS Founders", filas: [{ version: "A", quien: ["Lucía"] }, { version: "B", quien: ["Marc"] }] } },
  ];
  const m = (id: string, role: string, content: string, cards: any = null) => ({ id, role, content, cards, attachment: null, created_at: new Date().toISOString() });
  return new Response(new ReadableStream({
    async start(c) {
      const di = (e: any) => c.enqueue(enc.encode(`${JSON.stringify(e)}\n`)), ms = (n: number) => new Promise((r) => setTimeout(r, n));
      const mios = body.action === "send" ? [m(`u${++nCh}`, "user", body.text)] : [];
      if (body.action === "permit") conPermiso = true;
      di({ e: "inicio", chat_id: "demo" }); di({ e: "pensando" }); await ms(1400);
      if (!conPermiso) { di({ e: "fin", datos: { chat_id: "demo", messages: [...mios, m(`a${++nCh}`, "assistant", "Lo tengo preparado. Dame permiso y lo hago.", [{ type: "permiso", estado: "pide", campana_id: "d1", pasos }])], actions: [] } }); c.close(); return; }
      for (const [i, p] of pasos.entries()) {
        di({ e: "paso", id: `p${i}`, escribe: true, ...p }); await ms(350);
        if (i === 0) st.variants = [B]; else { st.senders = { names: ["Lucía"] }; st.variants = [{ ...B, senders: { names: ["Marc"] } }]; }
        di({ e: "hecho", id: `p${i}`, ok: true, cambia: true, campaign_id: "d1" }); di({ e: "pensando" }); await ms(1500);
      }
      di({ e: "fin", datos: { chat_id: "demo", messages: [...mios, m(`a${++nCh}`, "assistant", "Listo. **Lucía** envía la versión A y **Marc** la B, sin mezclarse.", [
        { type: "cambio", change_id: `c${++nCh}`, campaign_id: "d1", summary: "Versión B creada en el mensaje 1", letra: "B", posicion: 1, asunto: B.subject, cuerpo: B.body },
        { type: "cambio", change_id: `c${++nCh}`, campaign_id: "d1", summary: "Cada cuenta envía su versión en el mensaje 1", lineas: ["Versión A: Lucía · 1 cuenta", "Versión B: Marc · 1 cuenta"] }])], actions: [] } });
      c.close();
    },
  }), { headers: { "Content-Type": "application/x-ndjson" } });
};
if (import.meta.env.DEV && !w.__fcVistaPatched) {
  w.__fcVistaPatched = true;
  if (location.pathname.includes("/_diseno/vista/campanas") && location.search.includes("funny=1")) {
    const pide = window.fetch.bind(window);
    window.fetch = ((u: any, o: any) => (String(u).endsWith("/functions/v1/funny-ai") ? Promise.resolve(funnyDePega(JSON.parse(o?.body || "{}"))) : pide(u, o))) as any;
    (supabase as any).auth.getSession = async () => ({ data: { session: { access_token: "muestra" } }, error: null });
  }
  const from = supabase.from.bind(supabase);
  const rpc = (supabase as any).rpc.bind(supabase);
  const fake = (rows: any[]) => {
    let single = false;
    const q: any = new Proxy({}, {
      get: (_t, k) => {
        if (k === "then") return (res: any, rej: any) => Promise.resolve({ data: structuredClone(single ? rows[0] ?? null : rows), error: null, count: rows.length }).then(res, rej);
        if (k === "single" || k === "maybeSingle") return () => { single = true; return q; };
        return () => q;
      },
    });
    return q;
  };
  (supabase as any).from = (t: string) => (location.pathname.includes("/_diseno/vista/campanas") && SAMPLE[t] ? fake(SAMPLE[t]) : from(t));
  (supabase as any).rpc = (fn: string, args: any) => {
    if (location.pathname.includes("/_diseno/vista/campanas")) {
      if (fn === "campaign_daily_sends") return Promise.resolve({ data: DAILY.slice(-(args?.p_days || 56)), error: null });
      if (fn === "campaign_step_stats") return Promise.resolve({ data: [{ campaign_step_id: "st1", sent: 1248, replied: 62 }, { campaign_step_id: "st2", sent: 1402, replied: 51 }], error: null });
    }
    return rpc(fn, args);
  };
}

function Vista() {
  const [sp] = useSearchParams();
  const v = sp.get("v") || "detalle";
  const id = sp.get("id") || "d1";
  const st0 = sp.get("start");
  const [start, setStart] = useState<any>(st0 ? { campaign_id: id, run_at: soon(), status: st0 === "mal" ? "failed" : "scheduled", error: st0 === "mal" ? "No tenía ningún lead." : null } : null);
  if (v === "crear") return <CampaignCreateChooser creating={false} onCreate={noop} onBack={noop} />;
  if (v === "lista") {
    return (
      <div className="fc-root fc-view space-y-5">
        <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
          <div>
            <h1 style={{ margin: 0, fontSize: 28, fontWeight: 700, letterSpacing: "-.02em" }}>Campañas</h1>
            <div style={{ fontSize: 15, color: "#71717A", marginTop: 2 }}>Todas tus campañas de email y sus resultados en un sitio</div>
          </div>
          <button type="button" className="fc-btn" style={{ marginLeft: "auto" }}>Crear campaña</button>
        </div>
        <CampaignsTable campaigns={CAMPAIGNS} progressMap={PROGRESS} metricsFor={(id) => METRICS[id]} onSelect={noop}
          starts={{ d2: { campaign_id: "d2", run_at: soon(), status: "scheduled", error: null }, d3: { campaign_id: "d3", run_at: soon(), status: "failed", error: "No tenía ningún lead." } }}
          onToggleStatus={noop} onDuplicate={noop} onRemix={noop} onDelete={noop} />
      </div>
    );
  }
  const c = CAMPAIGNS.find((x) => x.id === id) || CAMPAIGNS[0];
  return (
    <CampaignDetail
      campaign={c}
      nameSlot={<span style={{ color: "#18181B", fontWeight: 600 }}>{c.name}</span>}
      metrics={METRICS[c.id]}
      rawMetrics={METRICS[c.id]}
      progress={PROGRESS[c.id]}
      onBack={noop}
      onToggleStatus={noop}
      start={start}
      onSchedule={async (t) => { setStart({ campaign_id: id, run_at: new Date(t).toISOString(), status: "scheduled", error: null }); return true; }}
      onCancelStart={async () => { setStart(null); return true; }}
      initialTab={(sp.get("tab") as CampaignTab) || "editor"}
    />
  );
}

export default function CampanasVista() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route path="*" element={<Vista />} />
      </Route>
    </Routes>
  );
}
