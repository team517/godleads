// Leads (02-12-2026): la sección abre directamente el procesamiento de búsquedas de Apollo.
// La lista de contactos de siempre vive en /leads/contactos.
import { useNavigate } from "react-router-dom";
import { LeadProcessing } from "@/components/leads/LeadProcessing";

export default function LeadsProcesamiento() {
  const navigate = useNavigate();
  return <LeadProcessing onOpenList={(id) => navigate(`/leads/contactos?lista=${encodeURIComponent(id)}`)} />;
}
