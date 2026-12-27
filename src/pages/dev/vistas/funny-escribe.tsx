import { useEffect, useState } from "react";
import { CasaFunny, CuadroFunny, FunnyPensando, RevelaFunny, SecuenciaFunny, TextoFunny, TintaFunny } from "@/components/funny-escribe/FunnyEscribe";
import { datosClave } from "@/components/funny-escribe/datos";
import ChatbotMarkdown from "@/components/chatbot/ChatbotMarkdown";
import "@/components/seguimiento/seguimiento.css";

/* Sólo en desarrollo: todas las piezas de «Funny escribiendo» en bucle, con textos inventados. */
const LEAD = "Hola, sí me interesa. Tenemos 3 clínicas y queremos llenar la agenda de enero. ¿Me cuentas cómo lo haríais?";
const RESP = "¡Genial, Marta! Con 3 clínicas, lo primero es llenar la agenda de enero sin dar más trabajo a tu equipo.\n\nTe enseño cómo lo haríamos en una llamada de 15 minutos. ¿Te va mejor el jueves a las 10:00 o el viernes a las 9:30?";
const CHAT = "He mirado tu campaña **Clínicas dentales**. Haría dos cosas:\n\n- Acortar el primer correo a 60 palabras\n- Añadir un segundo aviso a los **3 días**\n\n¿Quieres que lo escriba?";

export default function FunnyEscribeVista() {
  const [n, setN] = useState(0);
  const [fase, setFase] = useState<"lee" | "espera" | "escribe" | "lista">("lee");
  const [chat, setChat] = useState(false);
  useEffect(() => {
    setFase("lee"); setChat(false);
    const a = [window.setTimeout(() => setFase("espera"), 1500), window.setTimeout(() => { setFase("escribe"); setChat(true); }, 4700), window.setTimeout(() => setN((v) => v + 1), 10500)];
    return () => a.forEach((x) => window.clearTimeout(x));
  }, [n]);
  const espera = fase === "lee" || fase === "espera";
  return (
    <div className="grid min-h-screen grid-cols-1 gap-6 bg-background p-8 lg:grid-cols-2" data-fase={fase}>
      <div className="space-y-4">
        <div className="rounded-2xl border bg-card p-4 text-[14.5px]"><b>Marta Ruiz</b><p>{LEAD}</p></div>
        <div className={`fe-luz ${fase === "lista" ? "" : "on"}`}>
          <div className="rounded-[14px] bg-card px-4 py-3.5">
            <div className="mb-2 flex items-center gap-2">
              <CasaFunny fase={fase === "lee" ? "lee" : fase === "lista" ? "lista" : "fuera"} datos={datosClave(LEAD)} />
              <b className="text-[14px]">{fase === "lee" ? "Funny está leyendo a Marta…" : fase === "lista" ? "Respuesta sugerida por Funny" : "Funny está escribiendo…"}</b>
            </div>
            {espera ? <TintaFunny estado={fase === "lee" ? "vacia" : "escribe"} /> : <TextoFunny key={n} texto={RESP} onFin={() => setFase("lista")} className="whitespace-pre-wrap text-[14.5px] leading-[1.6]" />}
          </div>
        </div>
        <div className="rounded-2xl border bg-card p-4">{chat ? <RevelaFunny key={n} activo><ChatbotMarkdown>{CHAT}</ChatbotMarkdown></RevelaFunny> : <FunnyPensando />}</div>
        <CuadroFunny escribiendo={espera} texto={espera ? "" : RESP} capa="seg-ta">{(c, para) => <textarea className={`seg-ta ${c}`} value={espera ? "" : RESP} readOnly onPointerDown={para} aria-label="Mensaje" />}</CuadroFunny>
      </div>
      <SecuenciaFunny key={n} correos={3} />
    </div>
  );
}
