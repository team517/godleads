import { useEffect, useRef, useState } from "react";

const traeArchivos = (e: DragEvent) => Array.from(e.dataTransfer?.types || []).includes("Files");

/**
 * Soltar archivos en CUALQUIER parte de la página mientras el componente está montado.
 * Se escucha en la ventana: si solo valiera un recuadro, soltar un poco fuera haría que el
 * navegador abriese el archivo y se saliera de la web. Devuelve si hay un archivo encima.
 */
export function useFileDrop(onFiles: (files: File[]) => void): boolean {
  const [over, setOver] = useState(false);
  const cb = useRef(onFiles);
  cb.current = onFiles;

  useEffect(() => {
    // `dragover` se repite sin parar mientras el archivo está encima: cuando deja de llegar, se ha ido.
    let t: ReturnType<typeof setTimeout> | undefined;
    const fuera = () => { clearTimeout(t); setOver(false); };
    const encima = (e: DragEvent) => {
      if (!traeArchivos(e)) return; // arrastrar texto o filas de la página no es subir un archivo
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
      setOver(true);
      clearTimeout(t);
      t = setTimeout(fuera, 600);
    };
    const soltar = (e: DragEvent) => {
      if (!traeArchivos(e)) return;
      e.preventDefault();
      fuera();
      const files = Array.from(e.dataTransfer?.files || []);
      if (files.length) cb.current(files);
    };
    window.addEventListener("dragenter", encima);
    window.addEventListener("dragover", encima);
    window.addEventListener("drop", soltar);
    return () => {
      clearTimeout(t);
      window.removeEventListener("dragenter", encima);
      window.removeEventListener("dragover", encima);
      window.removeEventListener("drop", soltar);
    };
  }, []);

  return over;
}
