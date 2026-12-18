import { useCallback, useEffect, useRef, useState } from "react";

/* Dictado por voz del campo «Pregúntale a Funny…» (botón del micrófono del diseño). Usa el
   reconocimiento de voz del propio navegador (Chrome, Edge, Safari); donde no existe, `supported`
   es false y el botón no se pinta. Nada sale de la app: el texto reconocido se añade al campo. */

type Recognition = {
  lang: string; continuous: boolean; interimResults: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> }) => void) | null;
  onend: (() => void) | null; onerror: (() => void) | null;
  start: () => void; stop: () => void;
};

function recognitionCtor(): (new () => Recognition) | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

export function useDictation(onText: (text: string) => void) {
  const [listening, setListening] = useState(false);
  const recRef = useRef<Recognition | null>(null);
  const cbRef = useRef(onText);
  cbRef.current = onText;
  const supported = recognitionCtor() !== null;

  const stop = useCallback(() => { try { recRef.current?.stop(); } catch { /* ya parado */ } }, []);

  const toggle = useCallback(() => {
    if (recRef.current) { stop(); return; }
    const Ctor = recognitionCtor();
    if (!Ctor) return;
    const rec = new Ctor();
    rec.lang = "es-ES";
    rec.continuous = false;
    rec.interimResults = false;
    rec.onresult = (e) => {
      let texto = "";
      for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) texto += e.results[i][0].transcript;
      if (texto.trim()) cbRef.current(texto.trim());
    };
    rec.onend = () => { recRef.current = null; setListening(false); };
    rec.onerror = () => { recRef.current = null; setListening(false); };
    recRef.current = rec;
    try { rec.start(); setListening(true); } catch { recRef.current = null; setListening(false); }
  }, [stop]);

  useEffect(() => () => stop(), [stop]);

  return { supported, listening, toggle };
}
