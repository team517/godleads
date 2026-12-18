import { ColdEmailChatbot } from "@/components/ColdEmailChatbot";

/* Sólo desarrollo: el chat de Funny abierto, para compararlo con «ChatWidget» del diseño. */
export default function FunnyChatVista() {
  return (
    <div style={{ minHeight: "100vh", background: "#FAFAFA" }}>
      {/* El botón global del lanzador quedaría debajo del panel: aquí sólo se ve el chat. */}
      <style>{`body > div .flc-dock{display:none}`}</style>
      <ColdEmailChatbot initialOpen />
    </div>
  );
}
