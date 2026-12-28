import { construirAccion, detalleAccion, tituloAccion, type ActionPayload } from "../../../../supabase/functions/_shared/funny-ai-rules";
import { CsvCardView, type Descarga } from "@/components/funny-ia/LeadCards";
import { DictadoVivo } from "@/components/chatbot/Dictado";
import { ActionCardView, D, LeadsCardView, MetricsCardView, NotaCard, RepliesCardView } from "@/components/funny-ia/AiCards";
import "@/components/funny-ia/funny-ia.css";

/* Sólo desarrollo: las tarjetas de Funny IA con datos de ejemplo (sin IA ni sesión). */
const CAMP = "22222222-2222-4222-8222-222222222222";
const noop = async () => {};
const STEPS = [
  { subject: "{{company_name}} está contratando comerciales", body: "Hola {{first_name}},\n\nhe visto que en {{company_name}} buscáis comerciales. Antes de sumar más gente, quizá te interese cómo conseguimos reuniones sin ampliar el equipo.\n\n¿Te cuento cómo en 15 minutos esta semana?\n\n{{SenderFirstName}}", delay_days: 0 },
  { subject: "", body: "¿Lo viste, {{first_name}}?", delay_days: 2 },
  { subject: "", body: "Último correo: ¿lo dejamos aquí?", delay_days: 3 },
];

const DESCARGA = construirAccion("descargar_leads", { nombre: "Clínicas dentales Madrid", cargos: ["CEO", "Gerente", "Director general", "Managing director", "Owner"], ubicaciones: ["Madrid, España"], sectores: ["clínica dental", "dental clinic"], empleados_min: 1, empleados_max: 50, cantidad: 2000, campana_id: CAMP }) as ActionPayload;
const J: Descarga = { status: "processing", requested: 2000, enriched: 0, campaign_id: CAMP, campaign_added: 0, cerrado_at: null, credits_refunded: 0, result_list_id: null, error: null, created_at: "2026-12-28T10:00:00Z" };
const DESCARGAS: (Descarga | null)[] = [null, J, { ...J, status: "completed", enriched: 1846 }, { ...J, status: "completed", enriched: 1846, campaign_added: 1846, credits_refunded: 154, result_list_id: CAMP, cerrado_at: "2026-12-28T18:00:00Z" }, { ...J, status: "failed", error: "Esta búsqueda no ha dado leads. Se te han devuelto los coins." }];

export default function FunnyIaTarjetasVista() {
  return (
    <div className="gp" style={{ height: "auto", margin: 0, overflow: "visible" }}>
      <div className="gp-col" style={{ width: "100%" }}>
        <ActionCardView busy={false} onDecide={noop}
          card={{ type: "action", action_id: "a1", leads: 1250, archivo: "ceos-saas-madrid.csv", detail: ["3 correos en la secuencia", "1.250 leads de ceos-saas-madrid.csv", "Hasta 80 correos al día", "Envía: Lun, Mar, Mié, Jue, Vie · 9:00–14:00 · Europe/Madrid", "Se crea en borrador: no envía nada hasta que la lances"] }}
          action={{ id: "a1", kind: "create_campaign", title: "Crear la campaña «CEOs SaaS Madrid»", status: "pending", auto: false, payload: { kind: "create_campaign", name: "CEOs SaaS Madrid", file_id: null, settings: {}, steps: STEPS } }} />
        <ActionCardView busy={false} onDecide={noop} onAsk={() => {}}
          card={{ type: "action", action_id: "a4", previo: [142], detail: ["1 correo en la secuencia"] }}
          action={{ id: "a4", kind: "update_sequence", title: "Reescribir la secuencia de «CEOs SaaS Madrid»", status: "pending", auto: false, payload: { kind: "update_sequence", campaign_id: CAMP, steps: [STEPS[0]] } }} />
        <ActionCardView busy={false} onDecide={noop}
          card={{ type: "action", action_id: "a2", detail: ["Empieza a enviar correos de verdad"] }}
          action={{ id: "a2", kind: "launch_campaign", title: "Lanzar «CEOs SaaS Madrid»", status: "pending", auto: false, payload: { kind: "launch_campaign", campaign_id: CAMP } }} />
        <ActionCardView busy={false} onDecide={noop}
          card={{ type: "action", action_id: "a3", detail: ["1.250 leads de ceos-saas-madrid.csv"] }}
          action={{ id: "a3", kind: "add_leads", title: "Añadir leads a «CEOs SaaS Madrid»", status: "applied", auto: true, payload: { kind: "add_leads", campaign_id: CAMP, file_id: CAMP }, result: { campaign_id: CAMP } }} />
        {DESCARGAS.map((m, i) => (
          <ActionCardView key={i} busy={false} onDecide={noop} muestra={m || undefined} card={{ type: "action", action_id: `d${i}`, detail: detalleAccion(DESCARGA, { coins: { gratis: false, tiene: 5400 } }) }}
            action={{ id: `d${i}`, kind: "download_leads", title: tituloAccion(DESCARGA, "Clínicas · Madrid"), status: m ? "applied" : "pending", auto: false, payload: DESCARGA, result: m ? { campaign_id: CAMP, job_id: CAMP } : null }} />
        ))}
        <ActionCardView busy={false} onDecide={noop} card={{ type: "action", action_id: "mv", detail: ["500 leads de «Agencias Barcelona»", "Solo a los que aún no se ha escrito: el resto se queda donde está"] }}
          action={{ id: "mv", kind: "move_leads", title: "Mover leads a «CEOs SaaS Madrid»", status: "applied", auto: true, payload: { kind: "move_leads", campaign_id: CAMP, from_id: CAMP, cantidad: 500, campo: "", valor: "" }, result: { campaign_id: CAMP, move_id: CAMP } }} />
        <CsvCardView card={{ type: "csv", lista_id: CAMP, campana_id: null, nombre: "Clínicas dentales Madrid", total: 1846 }} />
        <DictadoVivo oyendo="" onParar={() => {}} />
        <DictadoVivo oyendo="quiero que me descargues mil leads de clínicas dentales de Madrid y los metas en una campaña nueva que se llame Clínicas" onParar={() => {}} />
        <RepliesCardView card={{ type: "replies", dias: 7, total: 14, recuento: { interesados: 5, preguntas: 4, otras: 3, no_interesados: 2 }, top: [
          { de: "Ana Ejemplo", empresa: "empresa-demo.com", campana: "CEOs SaaS Madrid", etiqueta: "Interesado", grupo: "interesados" },
          { de: "Luis Prueba", empresa: "demo-saas.es", campana: "CEOs SaaS Madrid", etiqueta: "Pregunta", grupo: "preguntas" },
        ] }} />
        <LeadsCardView canFind card={{ type: "leads", descripcion: "CEOs de empresas SaaS de Madrid de 11 a 200 empleados", cargos: ["CEO", "Fundador"], sectores: ["SaaS B2B"], ubicaciones: ["Madrid"], cantidad: 100 }} />
        <NotaCard d={D.globe} bg="linear-gradient(135deg,#03C8F0,#1D33FD)" t="Leí Ejemplo · Software B2B" s="https://example.org/" href="https://example.org/" />
        <NotaCard d={D.sparkle} bg="linear-gradient(135deg,#6A1BFD,#9B5CFF)" t="Lo guardé en mi memoria" s="Los CEOs responden más a emails cortos" />
        <MetricsCardView card={{ type: "metrics", campaign_id: null, serie: null,
          totales: { enviados: 12840, contactados: 5120, respuestas: 236, positivas: 61, rebotes: 140, tasa_respuesta: 4.6, tasa_rebote: 1.1 },
          campanas: [
            { id: "c1", nombre: "CEOs SaaS Madrid", estado: "active", enviados: 8200, contactados: 3300, respuestas: 180, positivas: 50, rebotes: 60, tasa_respuesta: 5.5, tasa_rebote: 0.7 },
            { id: "c2", nombre: "Agencias Barcelona", estado: "paused", enviados: 4640, contactados: 1820, respuestas: 56, positivas: 11, rebotes: 80, tasa_respuesta: 3.1, tasa_rebote: 4.2 },
          ] }} />
      </div>
    </div>
  );
}
