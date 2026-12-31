import { useEffect, useState } from "react";
import { Route, Routes } from "react-router-dom";
import { AppLayout } from "@/components/layout/AppLayout";
import { SegHeader } from "@/components/seguimiento/SegUi";
import { EsquemasPanel } from "@/components/esquemas/Esquemas";
import type { ApiEsquemas } from "@/lib/esquemas-api";
import { demo } from "@/test/esquemas-demo";

/* Sólo en desarrollo: los esquemas con gente inventada y el motor de verdad, sin que salga ningún correo.
   /_diseno/vista/esquemas (?vacio=1 para verlo recién estrenado) */
function Vista() {
  const [api, setApi] = useState<ApiEsquemas | null>(null), [n, setN] = useState(0);
  useEffect(() => { void demo({ vacio: new URLSearchParams(window.location.search).has("vacio") }).then((d) => setApi({ ...d.api, pide: (async (a, b) => { if (a === "entiende") await new Promise((r) => setTimeout(r, 1500)); return d.api.pide(a, b); }) as ApiEsquemas["pide"] })); }, []);
  return (
    <div className="seg-root">
      <SegHeader mailbox="xavi@funny-demo.test" host="imap.gmail.com" agoMin={2} tab="esquemas" onTab={() => undefined} esquemas counts={{ esquemas: n || null, followups: 7, reuniones: 7, embudo: 25 }} />
      {api && <EsquemasPanel api={api} onEspera={setN} />}
    </div>
  );
}
export default function EsquemasVista() { return <Routes><Route element={<AppLayout />}><Route path="*" element={<Vista />} /></Route></Routes>; }
