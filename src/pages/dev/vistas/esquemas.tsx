import { useEffect, useState } from "react";
import { Route, Routes } from "react-router-dom";
import { AppLayout } from "@/components/layout/AppLayout";
import { SegHeader } from "@/components/seguimiento/SegUi";
import { EsquemasPanel, type Entra } from "@/components/esquemas/Esquemas";
import { ElegirEsquema, type AEsquema } from "@/components/esquemas/ElegirEsquema";
import type { ApiEsquemas } from "@/lib/esquemas-api";
import { demo } from "@/test/esquemas-demo";
import { uuid } from "@/test/esquemas-mundo";

/* Sólo en desarrollo: los esquemas con gente inventada y el motor de verdad, sin que salga ningún correo.
   /_diseno/vista/esquemas (?vacio=1 para verlo recién estrenado; ?importa=1, como si vinieras de Seguimiento › «Importar a un esquema») */
const PABLO: AEsquema = { email: "pablo@ritmia.test", nombre: "Pablo Navarro", asunto: "Re: Propuesta" };
function Vista() {
  const [api, setApi] = useState<ApiEsquemas | null>(null), [n, setN] = useState(0), q = new URLSearchParams(window.location.search);
  const [pide, setPide] = useState<AEsquema | null>(null), [entra, setEntra] = useState<Entra | null>(null);
  useEffect(() => { void demo({ vacio: q.has("vacio") }).then((d) => {
    if (q.has("importa")) {
      d.w.conversas[PABLO.email] = { suyos: [
        { id: uuid(61), account_id: uuid(50), message_id: "enlace@ritmia.test", ref_chain: "", subject: "Re: Enlace de la reunión", from_name: "Pablo Navarro", received_at: "2026-12-30T10:00:00+00:00" },
        { id: uuid(60), account_id: uuid(50), message_id: "m1@ritmia.test", ref_chain: "", subject: "RE: Propuesta", from_name: "Pablo Navarro", received_at: "2026-12-20T10:00:00+00:00" },
      ], nuestros: [{ account_id: uuid(50), message_id: "n1@funny-demo.test", subject: "Re: Propuesta", cuando: "2026-12-21T10:00:00+00:00" }] };
      setPide(PABLO);
    }
    setApi({ ...d.api, pide: (async (a, b) => { if (a === "entiende") await new Promise((r) => setTimeout(r, 1500)); return d.api.pide(a, b); }) as ApiEsquemas["pide"] }); }); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="seg-root">
      <SegHeader mailbox="xavi@funny-demo.test" host="imap.gmail.com" agoMin={2} tab="esquemas" onTab={() => undefined} esquemas counts={{ esquemas: n || null, followups: 7, reuniones: 7, embudo: 25 }} />
      {api && <EsquemasPanel api={api} onEspera={setN} entra={entra} />}
      {api && <ElegirEsquema api={api} persona={pide} cierra={() => setPide(null)} crea={() => setPide(null)} elige={(id) => { setPide(null); setEntra({ esquema_id: id, email: PABLO.email, nombre: PABLO.nombre || "", hilo: PABLO.asunto || undefined, n: Date.now() }); }} />}
    </div>
  );
}
export default function EsquemasVista() { return <Routes><Route element={<AppLayout />}><Route path="*" element={<Vista />} /></Route></Routes>; }
