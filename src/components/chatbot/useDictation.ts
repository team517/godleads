import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

/* Dictado por voz (botón del micrófono de Funny). Usa el reconocimiento de voz del propio navegador (Chrome, Edge,
   Safari); donde no existe, `supported` es false y el botón no se pinta.

   Escucha HASTA QUE LO PARAS (28-12-2026). El navegador corta por su cuenta con cada silencio o al minuto: mientras no
   se haya pulsado parar, se vuelve a poner en marcha solo. Sólo se para de verdad con el botón, al enviar, al salir de
   la pantalla o si no hay micrófono (y entonces se dice por qué). `oyendo` es lo que va entendiendo, aún sin escribir. */

type Resultado = { isFinal: boolean; 0: { transcript: string } };
type Recognition = {
  lang: string; continuous: boolean; interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<Resultado> }) => void) | null;
  onend: (() => void) | null; onerror: ((e?: { error?: string }) => void) | null;
  start: () => void; stop: () => void; abort?: () => void;
};

/** Con estos no sirve de nada volver a intentarlo. */
const SIN_REMEDIO: Record<string, string> = {
  "not-allowed": "El navegador no deja usar el micrófono: dale permiso en el candado de la barra de direcciones.",
  "service-not-allowed": "Este navegador no deja dictar. Prueba con Chrome, Edge o Safari.",
  "audio-capture": "No encuentro ningún micrófono.",
  "language-not-supported": "Este navegador no sabe dictar en español.",
};
/** Si se corta nada más arrancar varias veces seguidas (sin internet, otra pestaña lo tiene cogido), se deja. */
const CORTES_SEGUIDOS = 6;

function recognitionCtor(): (new () => Recognition) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function useDictation(onText: (text: string) => void, idioma: "es-ES" | "en-GB" = "es-ES") {
  const [listening, setListening] = useState(false);
  const [oyendo, setOyendo] = useState("");
  const recRef = useRef<Recognition | null>(null);
  const quiere = useRef(false), otra = useRef<number>(), cortes = useRef(0);
  const cbRef = useRef(onText);
  cbRef.current = onText;
  const supported = recognitionCtor() !== null;

  const apaga = useCallback(() => { quiere.current = false; clearTimeout(otra.current); setListening(false); setOyendo(""); }, []);

  const arranca = useCallback(() => {
    const Ctor = recognitionCtor();
    if (!Ctor || !quiere.current) return;
    const rec = new Ctor();
    const t0 = Date.now();
    let escritos = 0;   // hasta qué resultado se ha escrito ya: algunos navegadores repiten los anteriores
    let provisional = "";
    rec.lang = idioma;
    // En Chrome de Android «continuous» repite cada frase varias veces: allí va frase a frase y se vuelve a encender.
    rec.continuous = !/Android/i.test(navigator.userAgent);
    rec.interimResults = true;
    rec.onresult = (e) => {
      if (recRef.current !== rec) return;
      let texto = "", medio = "";
      for (let i = escritos; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal && i === escritos) { texto += `${r[0].transcript.trim()} `; escritos = i + 1; } else medio += r[0].transcript;
      }
      cortes.current = 0;
      provisional = medio.trim();
      if (texto.trim()) cbRef.current(texto.trim());
      setOyendo(quiere.current ? provisional : "");
    };
    rec.onerror = (e) => {
      const motivo = SIN_REMEDIO[e?.error || ""];
      if (motivo && quiere.current) { toast.error(motivo); apaga(); }
    };
    rec.onend = () => {
      if (recRef.current !== rec) return;
      recRef.current = null;
      // Lo último que oyó y no llegó a cerrar no se pierde.
      if (provisional) cbRef.current(provisional);
      setOyendo("");
      if (!quiere.current) { setListening(false); return; }
      cortes.current = Date.now() - t0 < 1000 ? cortes.current + 1 : 0;
      if (cortes.current >= CORTES_SEGUIDOS) { toast.error("El dictado se corta solo. Comprueba tu conexión y vuelve a pulsar el micrófono."); apaga(); return; }
      otra.current = window.setTimeout(arranca, cortes.current ? 300 * cortes.current : 60);
    };
    recRef.current = rec;
    try { rec.start(); } catch { recRef.current = null; apaga(); }
  }, [apaga]);

  /** Parar: lo que se estaba diciendo se escribe igualmente. */
  const stop = useCallback(() => {
    if (!quiere.current && !recRef.current) return;
    apaga();
    try { recRef.current?.stop(); } catch { /* ya parado */ }
  }, [apaga]);

  /** Dejarlo sin escribir nada más: al enviar o al salir (lo dicho hasta ahí ya va en el mensaje). */
  const cancel = useCallback(() => {
    const rec = recRef.current;
    recRef.current = null;
    apaga();
    try { if (rec?.abort) rec.abort(); else rec?.stop(); } catch { /* ya parado */ }
  }, [apaga]);

  const toggle = useCallback(() => {
    if (quiere.current) { stop(); return; }
    if (recRef.current) cancel();   // aún se estaba cerrando el anterior
    quiere.current = true; cortes.current = 0;
    setListening(true);
    arranca();
  }, [stop, cancel, arranca]);

  useEffect(() => cancel, [cancel]);

  return { supported, listening, oyendo, toggle, stop, cancel };
}
