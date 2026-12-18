import { ActionCardView, MetricsCardView } from "@/components/funny-ia/AiCards";
import "@/components/funny-ia/funny-ia.css";

/* Sólo desarrollo: las tarjetas de Funny IA con datos de ejemplo (sin IA ni sesión). */
const CAMP = "22222222-2222-4222-8222-222222222222";
const noop = async () => {};

export default function FunnyIaTarjetasVista() {
  return (
    <>
      <div className="fia-col" style={{ fontFamily: "Figtree, sans-serif" }}>
        <ActionCardView busy={false} onDecide={noop} detail={["3 correos en la secuencia", "1.250 leads de clinicas-madrid.csv", "Hasta 80 correos al día", "Envía: Lun, Mar, Mié, Jue, Vie · 9:00–14:00 · Europe/Madrid", "Se crea en borrador: no envía nada hasta que la lances"]}
          action={{ id: "a1", kind: "create_campaign", title: "Crear la campaña «Clínicas Madrid»", status: "pending", auto: false, payload: { kind: "create_campaign", name: "Clínicas Madrid", file_id: null, settings: {}, steps: [
            { subject: "Agenda de {{company_name}}", body: "Hola {{first_name}},\n\nAyudamos a clínicas como la tuya a llenar la agenda.\n\n¿Te cuento cómo en 15 minutos?\n\n{{SenderFirstName}}", delay_days: 0 },
            { subject: "", body: "¿Lo viste, {{first_name}}?", delay_days: 2 },
            { subject: "", body: "Último correo: ¿lo dejamos aquí?", delay_days: 3 },
          ] } }} />
        <ActionCardView busy={false} onDecide={noop} detail={["Empieza a enviar correos de verdad"]}
          action={{ id: "a2", kind: "launch_campaign", title: "Lanzar «Clínicas Madrid»", status: "pending", auto: false, payload: { kind: "launch_campaign", campaign_id: CAMP } }} />
        <ActionCardView busy={false} onDecide={noop} detail={["1.250 leads de clinicas-madrid.csv"]}
          action={{ id: "a3", kind: "add_leads", title: "Añadir leads a «Clínicas Madrid»", status: "applied", auto: true, payload: { kind: "add_leads", campaign_id: CAMP, file_id: CAMP }, result: { campaign_id: CAMP } }} />
        <MetricsCardView card={{ type: "metrics", campaign_id: null, serie: null,
          totales: { enviados: 12840, contactados: 5120, respuestas: 236, positivas: 61, rebotes: 140, tasa_respuesta: 4.6, tasa_rebote: 1.1 },
          campanas: [
            { id: "c1", nombre: "Clínicas Madrid", estado: "active", enviados: 8200, contactados: 3300, respuestas: 180, positivas: 50, rebotes: 60, tasa_respuesta: 5.5, tasa_rebote: 0.7 },
            { id: "c2", nombre: "Agencias Barcelona", estado: "paused", enviados: 4640, contactados: 1820, respuestas: 56, positivas: 11, rebotes: 80, tasa_respuesta: 3.1, tasa_rebote: 4.2 },
          ] }} />
      </div>
    </>
  );
}
